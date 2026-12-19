"""Zero-dependency threaded LAN Gallery 2.0 HTTP + REST API server."""

from __future__ import annotations

import json
import mimetypes
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from ..client import ImageAPIClient
from ..config import AppConfig, detect_lan_ip, load_config
from ..contracts.models import ArtifactKind, DEFAULT_GALLERY_PORT, DEFAULT_LAN_HOST, RunManifest, parse_delay_ms
from ..pipeline import GenerationPipeline
from ..storage.canvas import CanvasGraphBuilder
from ..storage.workspace import WorkspaceStore
from .tasks import StudioTaskManager

STATIC_DIR = Path(__file__).resolve().parent / "static"


def _run_version(store: WorkspaceStore, run_id: str) -> str:
    try:
        p = store.run_dir_for(run_id) / "manifest.json"
        return str(p.stat().st_mtime_ns)
    except OSError:
        return "0"


def _run_card_summary(manifest: RunManifest, version: str = "0") -> dict[str, Any]:
    """Return lightweight card payload (omits full prompts/jobs for fast overview at scale)."""
    arts = manifest.artifacts
    preview_arts: list[dict[str, Any]] = []
    if manifest.mode.value == "spirits-assets":
        picked = [a for a in arts if a.kind == ArtifactKind.SPRITE_ASSET][:6] or arts[:1]
    elif manifest.mode.value == "app-proto":
        frames = [a for a in arts if a.kind == ArtifactKind.PROTO_FRAME]
        screens = [a for a in frames if a.metadata.get("frame_role") == "screen"]
        blocks = [a for a in frames if a not in screens]
        picked = (screens[:1] + blocks[:2]) if screens else frames[:3] or arts[:1]
    elif manifest.mode.value == "spirits-gif":
        webp = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_WEBP), None)
        gif = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_GIF), None)
        picked = [webp or gif] if (webp or gif) else arts[:1]
    else:
        picked = [a for a in arts if a.kind == ArtifactKind.RAW][:1] or arts[:1]
    for a in picked:
        if a is not None:
            preview_arts.append(
                {
                    "id": a.id,
                    "kind": a.kind.value,
                    "path": a.path,
                    "label": a.label,
                    "width": a.width,
                    "height": a.height,
                    "review_status": a.review_status,
                    "metadata": a.metadata,
                }
            )

    counts: dict[str, int] = {}
    for a in arts:
        counts[a.kind.value] = counts.get(a.kind.value, 0) + 1

    return {
        "run_id": manifest.run_id,
        "mode": manifest.mode.value,
        "title": manifest.title,
        "group": manifest.group,
        "tags": manifest.tags,
        "starred": manifest.starred,
        "review_status": manifest.review_status,
        "archived": manifest.archived,
        "created_at": manifest.created_at,
        "mode_config": {
            k: manifest.mode_config[k]
            for k in ("delay", "delay_ms", "frames", "count", "design_system")
            if k in manifest.mode_config
        },
        "artifact_count": len(arts),
        "artifact_counts": counts,
        "previews": preview_arts,
        "parent_run_ids": list(dict.fromkeys(str(p.get("run_id")) for p in manifest.parent_refs if p.get("run_id"))),
        "version": version,
    }


class _ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


class GalleryServer:
    """Wraps ThreadingHTTPServer with WorkspaceStore, thumbnail cache, boards, and live reprocess."""

    def __init__(
        self,
        root_dir: str | Path,
        *,
        host: str = "0.0.0.0",
        port: int = DEFAULT_GALLERY_PORT,
        lan_ip: str = DEFAULT_LAN_HOST,
        config: AppConfig | None = None,
    ) -> None:
        self.config = config or load_config()
        self.client = ImageAPIClient(self.config)
        self.store = WorkspaceStore(root_dir)
        self.store.ensure_dirs()
        self.canvas_builder = CanvasGraphBuilder(self.store)
        self.task_manager = StudioTaskManager(self.store, client=self.client)
        self.host = host
        self.port = port
        self.lan_ip = lan_ip.strip() or self.config.gallery.lan_ip.strip() or detect_lan_ip()
        try:
            self.httpd = _ReusableThreadingHTTPServer((self.host, self.port), self._make_handler())
        except OSError as exc:
            if exc.errno == 98:
                raise OSError(
                    f"端口 {self.port} 已被占用，请改用其他端口，例如：genimages --gallery='{{\"port\": {self.port + 1}, \"dir\": \"{root_dir}\"}}'"
                ) from exc
            raise
        self.actual_port = self.httpd.server_address[1]

    def _make_handler(self) -> type[BaseHTTPRequestHandler]:
        store = self.store
        canvas_builder = self.canvas_builder
        task_manager = self.task_manager
        pipeline = GenerationPipeline(self.client, store)

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return

            def _send_json(self, data: Any, status: int = HTTPStatus.OK) -> None:
                body = json.dumps(data, ensure_ascii=False).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def _send_bytes(
                self,
                data: bytes,
                content_type: str,
                filename: str | None = None,
                cache_control: str | None = None,
            ) -> None:
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(data)))
                if filename:
                    self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                if cache_control:
                    self.send_header("Cache-Control", cache_control)
                self.end_headers()
                self.wfile.write(data)

            def _read_json_body(self) -> dict[str, Any]:
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length <= 0:
                    return {}
                raw = self.rfile.read(length)
                try:
                    parsed = json.loads(raw.decode("utf-8"))
                except (json.JSONDecodeError, UnicodeDecodeError) as exc:
                    raise ValueError(f"无效 JSON 请求体：{exc}") from exc
                if not isinstance(parsed, dict):
                    raise ValueError("请求体必须是 JSON 对象")
                return parsed

            def _serve_static(self, rel_path: str) -> None:
                clean = rel_path.lstrip("/") or "index.html"
                target = (STATIC_DIR / clean).resolve()
                if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                    return
                mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                if mime.startswith("text/") or mime == "application/javascript":
                    mime = f"{mime}; charset=utf-8"
                cache = "public, max-age=31536000, immutable" if clean.startswith("assets/") else "no-cache"
                self._send_bytes(target.read_bytes(), mime, cache_control=cache)

            def _serve_run_file(self, run_id: str, rel_path: str) -> None:
                try:
                    run_dir = store.run_dir_for(run_id)
                except ValueError:
                    self._send_json({"error": "Invalid run_id"}, HTTPStatus.BAD_REQUEST)
                    return
                target = (run_dir / unquote(rel_path)).resolve()
                if not str(target).startswith(str(run_dir.resolve())) or not target.is_file():
                    self._send_json({"error": "File not found"}, HTTPStatus.NOT_FOUND)
                    return
                mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                self._send_bytes(target.read_bytes(), mime, cache_control="public, max-age=300")

            def do_GET(self) -> None:  # noqa: N802
                parsed = urlparse(self.path)
                path = parsed.path
                query = parse_qs(parsed.query)
                try:
                    if path in ("/", "/index.html"):
                        self._serve_static("index.html")
                        return
                    if path.startswith("/static/"):
                        self._serve_static(path[len("/static/") :])
                        return
                    if path.startswith("/files/"):
                        parts = path[len("/files/") :].split("/", 1)
                        if len(parts) != 2:
                            self._send_json({"error": "Invalid file path"}, HTTPStatus.BAD_REQUEST)
                            return
                        self._serve_run_file(unquote(parts[0]), parts[1])
                        return
                    if path.startswith("/thumb/"):
                        parts = path[len("/thumb/") :].split("/", 1)
                        if len(parts) != 2:
                            self._send_json({"error": "Invalid thumb path"}, HTTPStatus.BAD_REQUEST)
                            return
                        w = int(query.get("w", ["480"])[0])
                        data, mime = store.get_or_build_thumbnail(unquote(parts[0]), unquote(parts[1]), max_width=w)
                        self._send_bytes(data, mime, cache_control="public, max-age=3600")
                        return
                    if path in ("/api", "/api/"):
                        self._send_json(
                            {
                                "service": "genimages-gallery",
                                "root_dir": str(store.root_dir),
                                "endpoints": [
                                    "GET /api/health",
                                    "GET /api/overview?page=1&limit=60&group=&mode=&status=&starred=&archived=&q=",
                                    "GET /api/media?group=&mode=&status=&starred=&archived=&q=&include_raw=0",
                                    "GET /api/canvas?group=&mode=&status=&starred=&archived=&q=",
                                    "POST /api/canvas/layout",
                                    "POST /api/canvas/pin",
                                    "GET /api/tasks",
                                    "PATCH /api/tasks/<task_id>",
                                    "POST /api/generate",
                                    "GET /api/runs/<run_id>",
                                    "PATCH /api/runs/<run_id>",
                                    "DELETE /api/runs/<run_id>",
                                    "POST /api/runs/<run_id>/reprocess",
                                    "GET /api/runs/<run_id>/download.zip",
                                    "GET /api/groups/<name>/download.zip",
                                    "POST /api/groups",
                                    "POST /api/boards",
                                    "GET /api/boards/<board_id>",
                                ],
                            }
                        )
                        return
                    if path == "/api/health":
                        self._send_json({"status": "ok", "root_dir": str(store.root_dir)})
                        return
                    if path == "/api/canvas":
                        f_group = query.get("group", [""])[0].strip()
                        f_mode = query.get("mode", [""])[0].strip()
                        f_status = query.get("status", [""])[0].strip()
                        f_starred = query.get("starred", ["0"])[0] in ("1", "true")
                        f_q = query.get("q", [""])[0].strip()
                        inc_arch = query.get("archived", ["0"])[0] in ("1", "true")
                        payload = canvas_builder.build(
                            group=f_group,
                            mode=f_mode,
                            status=f_status,
                            starred=f_starred,
                            q=f_q,
                            include_archived=inc_arch,
                            active_tasks=task_manager.active_tasks(),
                        )
                        self._send_json(payload)
                        return
                    if path == "/api/tasks":
                        self._send_json({"tasks": task_manager.list_tasks()})
                        return
                    if path == "/api/media":
                        include_archived = query.get("archived", ["0"])[0] in ("1", "true")
                        include_raw = query.get("include_raw", ["0"])[0] in ("1", "true")
                        all_with_archived = store.list_runs(include_archived=True)
                        filtered = (
                            [r for r in all_with_archived if r.archived]
                            if include_archived
                            else [r for r in all_with_archived if not r.archived]
                        )
                        f_mode = query.get("mode", [""])[0].strip()
                        f_group = query.get("group", [""])[0].strip()
                        f_status = query.get("status", [""])[0].strip()
                        f_starred = query.get("starred", ["0"])[0] in ("1", "true")
                        f_q = query.get("q", [""])[0].strip().lower()
                        if f_mode:
                            filtered = [r for r in filtered if r.mode.value == f_mode]
                        if f_group:
                            filtered = [r for r in filtered if r.group == f_group]
                        if f_status:
                            filtered = [r for r in filtered if r.review_status == f_status]
                        if f_starred:
                            filtered = [r for r in filtered if r.starred]
                        if f_q:
                            filtered = [
                                r
                                for r in filtered
                                if f_q in f"{r.title} {r.prompt} {r.context} {r.group} {' '.join(r.tags)}".lower()
                            ]
                        items: list[dict[str, Any]] = []
                        for r in filtered:
                            ver = _run_version(store, r.run_id)
                            run_dir = store.run_dir_for(r.run_id)
                            arts = r.artifacts
                            if include_raw:
                                ordered = list(arts)
                            elif r.mode.value == "app-proto":
                                frames = [a for a in arts if a.kind == ArtifactKind.PROTO_FRAME]
                                screens = [a for a in frames if a.metadata.get("frame_role") == "screen"]
                                blocks = [a for a in frames if a not in screens]
                                ds = [a for a in arts if a.kind == ArtifactKind.DESIGN_SYSTEM]
                                ordered = screens + blocks + ds or list(arts)
                            elif r.mode.value == "spirits-assets":
                                ordered = [a for a in arts if a.kind == ArtifactKind.SPRITE_ASSET] or list(arts)
                            elif r.mode.value == "spirits-gif":
                                anims = [a for a in arts if a.kind in (ArtifactKind.ANIMATION_WEBP, ArtifactKind.ANIMATION_GIF)]
                                ordered = anims[:1] or [a for a in arts if a.kind == ArtifactKind.GIF_FRAME] or list(arts)
                            else:
                                ordered = [a for a in arts if a.kind == ArtifactKind.RAW] or list(arts)
                            for a in ordered:
                                items.append(
                                    {
                                        "run_id": r.run_id,
                                        "run_title": r.title,
                                        "mode": r.mode.value,
                                        "group": r.group,
                                        "artifact_id": a.id,
                                        "kind": a.kind.value,
                                        "label": a.label or a.id,
                                        "path": a.path,
                                        "abs_path": str(run_dir / a.path),
                                        "width": a.width,
                                        "height": a.height,
                                        "review_status": a.review_status,
                                        "version": ver,
                                    }
                                )
                        self._send_json({"total": len(items), "items": items})
                        return
                    if path == "/api/overview":
                        include_archived = query.get("archived", ["0"])[0] in ("1", "true")
                        all_with_archived = store.list_runs(include_archived=True)
                        archived_count = sum(1 for r in all_with_archived if r.archived)
                        all_runs = [r for r in all_with_archived if r.archived] if include_archived else [r for r in all_with_archived if not r.archived]
                        groups = [g.to_dict() for g in store.list_groups()]
                        boards = [b.to_dict() for b in store.list_boards()]
                        mode_counts: dict[str, int] = {}
                        group_counts: dict[str, int] = {}
                        status_counts: dict[str, int] = {}
                        total_artifacts = 0
                        non_archived = [r for r in all_with_archived if not r.archived]
                        for r in non_archived:
                            mode_counts[r.mode.value] = mode_counts.get(r.mode.value, 0) + 1
                            if r.group:
                                group_counts[r.group] = group_counts.get(r.group, 0) + 1
                            status_counts[r.review_status] = status_counts.get(r.review_status, 0) + 1
                            total_artifacts += len(r.artifacts)

                        # Filter & paginate
                        filtered = all_runs
                        f_mode = query.get("mode", [""])[0].strip()
                        f_group = query.get("group", [""])[0].strip()
                        f_status = query.get("status", [""])[0].strip()
                        f_starred = query.get("starred", ["0"])[0] in ("1", "true")
                        f_q = query.get("q", [""])[0].strip().lower()
                        if f_mode:
                            filtered = [r for r in filtered if r.mode.value == f_mode]
                        if f_group:
                            filtered = [r for r in filtered if r.group == f_group]
                        if f_status:
                            filtered = [r for r in filtered if r.review_status == f_status]
                        if f_starred:
                            filtered = [r for r in filtered if r.starred]
                        if f_q:
                            filtered = [
                                r
                                for r in filtered
                                if f_q in f"{r.title} {r.prompt} {r.context} {r.group} {' '.join(r.tags)}".lower()
                            ]
                        page = max(1, int(query.get("page", ["1"])[0]))
                        limit = max(1, min(200, int(query.get("limit", ["60"])[0])))
                        start = (page - 1) * limit
                        paged = filtered[start : start + limit]

                        self._send_json(
                            {
                                "root_dir": str(store.root_dir),
                                "runs": [_run_card_summary(m, _run_version(store, m.run_id)) for m in paged],
                                "total_filtered": len(filtered),
                                "page": page,
                                "limit": limit,
                                "has_more": start + limit < len(filtered),
                                "groups": groups,
                                "boards": boards,
                                "stats": {
                                    "total_runs": len(non_archived),
                                    "archived": archived_count,
                                    "total_artifacts": total_artifacts,
                                    "by_mode": mode_counts,
                                    "by_group": group_counts,
                                    "by_status": status_counts,
                                    "starred": sum(1 for r in non_archived if r.starred),
                                },
                            }
                        )
                        return
                    if path == "/api/groups":
                        self._send_json({"groups": [g.to_dict() for g in store.list_groups()]})
                        return
                    if path.startswith("/api/groups/") and path.endswith("/download.zip"):
                        gname = unquote(path[len("/api/groups/") : -len("/download.zip")])
                        payload = store.build_group_zip(gname)
                        self._send_bytes(payload, "application/zip", filename=f"group-{gname}.zip")
                        return
                    if path == "/api/boards":
                        self._send_json({"boards": [b.to_dict() for b in store.list_boards()]})
                        return
                    if path.startswith("/api/boards/"):
                        rest = path[len("/api/boards/") :]
                        if rest.endswith("/download.zip"):
                            bid = unquote(rest[: -len("/download.zip")])
                            payload = store.build_board_zip(bid)
                            self._send_bytes(payload, "application/zip", filename=f"board-{bid}.zip")
                            return
                        bid = unquote(rest.strip("/"))
                        self._send_json(store.resolve_board(bid))
                        return
                    if path.startswith("/api/runs/"):
                        rest = path[len("/api/runs/") :]
                        if rest.endswith("/download.zip"):
                            run_id = unquote(rest[: -len("/download.zip")])
                            kinds_param = query.get("kinds", [])
                            kinds = set(kinds_param[0].split(",")) if kinds_param and kinds_param[0] else None
                            payload = store.build_run_zip(run_id, kinds=kinds)
                            self._send_bytes(payload, "application/zip", filename=f"{run_id}.zip")
                            return
                        run_id = unquote(rest.strip("/"))
                        run_dir, manifest = store.load_manifest(run_id)
                        data = manifest.to_dict()
                        data["run_dir"] = str(run_dir)
                        data["version"] = _run_version(store, run_id)
                        self._send_json(data)
                        return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_POST(self) -> None:  # noqa: N802
                parsed = urlparse(self.path)
                path = parsed.path
                try:
                    body = self._read_json_body()
                    if path == "/api/canvas/layout":
                        scope = str(body.get("scope", "all")).strip() or "all"
                        entry = canvas_builder.layout_store.update_scope(
                            scope,
                            positions=body.get("positions"),
                            viewport=body.get("viewport"),
                            reset=bool(body.get("reset", False)),
                        )
                        self._send_json({"scope": scope, **entry})
                        return
                    if path == "/api/canvas/pin":
                        scope = str(body.get("scope", "all")).strip() or "all"
                        nid = str(body.get("node_id", "")).strip()
                        if not nid:
                            raise ValueError("node_id 不能为空")
                        entry = canvas_builder.layout_store.toggle_pin(
                            scope,
                            nid,
                            pinned=bool(body.get("pinned", True)),
                            pos=body.get("pos"),
                        )
                        self._send_json({"scope": scope, **entry})
                        return
                    if path == "/api/generate":
                        task = task_manager.submit(body)
                        self._send_json(task.to_dict(), HTTPStatus.ACCEPTED)
                        return
                    if path == "/api/groups":
                        group = store.create_group(
                            str(body.get("name", "")),
                            description=str(body.get("description", "")),
                            color=body.get("color"),
                        )
                        self._send_json(group.to_dict(), HTTPStatus.CREATED)
                        return
                    if path == "/api/boards":
                        board = store.create_board(
                            str(body.get("name", "")),
                            description=str(body.get("description", "")),
                            color=body.get("color"),
                        )
                        self._send_json(board.to_dict(), HTTPStatus.CREATED)
                        return
                    if path.startswith("/api/boards/") and path.endswith("/items"):
                        bid = unquote(path[len("/api/boards/") : -len("/items")])
                        board = store.add_board_item(
                            bid,
                            str(body.get("run_id", "")),
                            str(body.get("artifact_id", "")),
                            note=str(body.get("note", "")),
                        )
                        self._send_json(board.to_dict())
                        return
                    if path == "/api/runs/batch-group":
                        run_ids = body.get("run_ids") or []
                        group_name = str(body.get("group", ""))
                        updated = [store.update_run_meta(str(rid), group=group_name).run_id for rid in run_ids]
                        self._send_json({"updated": updated, "group": group_name})
                        return
                    if path.startswith("/api/runs/") and path.endswith("/reprocess"):
                        run_id = unquote(path[len("/api/runs/") : -len("/reprocess")])
                        overrides: dict[str, Any] = {}
                        for key in (
                            "tolerance",
                            "padding",
                            "bg_color",
                            "align",
                            "remove_holes",
                            "ping_pong",
                            "disabled_frames",
                        ):
                            if key in body and body[key] is not None:
                                overrides[key] = body[key]
                        if "delay" in body and body["delay"] is not None:
                            overrides["delay_ms"] = parse_delay_ms(body["delay"])
                        elif "delay_ms" in body and body["delay_ms"] is not None:
                            overrides["delay_ms"] = parse_delay_ms(body["delay_ms"])
                        run_dir, manifest = pipeline.reprocess(run_id, overrides=overrides)
                        data = manifest.to_dict()
                        data["run_dir"] = str(run_dir)
                        data["version"] = _run_version(store, run_id)
                        self._send_json(data)
                        return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_PATCH(self) -> None:  # noqa: N802
                parsed = urlparse(self.path)
                path = parsed.path
                try:
                    body = self._read_json_body()
                    if path.startswith("/api/tasks/"):
                        tid = unquote(path[len("/api/tasks/") :].strip("/"))
                        if "x" not in body or "y" not in body:
                            raise ValueError("需要提供 x 和 y 坐标")
                        task = task_manager.update_position(tid, float(body["x"]), float(body["y"]))
                        self._send_json(task.to_dict())
                        return
                    if path.startswith("/api/runs/") and "/artifacts/" in path:
                        rest = path[len("/api/runs/") :]
                        run_part, art_part = rest.split("/artifacts/", 1)
                        manifest = store.update_artifact_meta(
                            unquote(run_part),
                            unquote(art_part.strip("/")),
                            starred=body.get("starred"),
                            review_status=body.get("review_status"),
                            disabled=body.get("disabled"),
                            notes=body.get("notes"),
                        )
                        data = manifest.to_dict()
                        data["run_dir"] = str(store.run_dir_for(manifest.run_id))
                        self._send_json(data)
                        return
                    if path.startswith("/api/runs/"):
                        run_id = unquote(path[len("/api/runs/") :].strip("/"))
                        manifest = store.update_run_meta(
                            run_id,
                            title=body.get("title"),
                            group=body.get("group"),
                            tags=body.get("tags"),
                            starred=body.get("starred"),
                            review_status=body.get("review_status"),
                            archived=body.get("archived"),
                            notes=body.get("notes"),
                        )
                        data = manifest.to_dict()
                        data["run_dir"] = str(store.run_dir_for(manifest.run_id))
                        self._send_json(data)
                        return
                    if path.startswith("/api/groups/"):
                        group_id = unquote(path[len("/api/groups/") :].strip("/"))
                        group = store.update_group(
                            group_id,
                            name=body.get("name"),
                            description=body.get("description"),
                            color=body.get("color"),
                        )
                        self._send_json(group.to_dict())
                        return
                    if path.startswith("/api/boards/"):
                        board_id = unquote(path[len("/api/boards/") :].strip("/"))
                        board = store.update_board(
                            board_id,
                            name=body.get("name"),
                            description=body.get("description"),
                            color=body.get("color"),
                        )
                        self._send_json(board.to_dict())
                        return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_DELETE(self) -> None:  # noqa: N802
                parsed = urlparse(self.path)
                path = parsed.path
                try:
                    if path.startswith("/api/groups/"):
                        group_id = unquote(path[len("/api/groups/") :].strip("/"))
                        store.delete_group(group_id)
                        self._send_json({"deleted": group_id})
                        return
                    if path.startswith("/api/boards/") and "/items/" in path:
                        rest = path[len("/api/boards/") :]
                        bid, item_rest = rest.split("/items/", 1)
                        run_id, art_id = item_rest.split("/", 1)
                        board = store.remove_board_item(unquote(bid), unquote(run_id), unquote(art_id))
                        self._send_json(board.to_dict())
                        return
                    if path.startswith("/api/boards/"):
                        bid = unquote(path[len("/api/boards/") :].strip("/"))
                        store.delete_board(bid)
                        self._send_json({"deleted": bid})
                        return
                    if path.startswith("/api/runs/"):
                        run_id = unquote(path[len("/api/runs/") :].strip("/"))
                        store.delete_run(run_id)
                        self._send_json({"deleted": run_id})
                        return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)

        return Handler

    def serve_forever(self) -> None:
        print("genimages gallery 2.0 已启动", file=sys.stderr)
        print(f"  目录: {self.store.root_dir}", file=sys.stderr)
        print(f"  局域网: http://{self.lan_ip}:{self.actual_port}", file=sys.stderr)
        print(f"  本机:   http://127.0.0.1:{self.actual_port}", file=sys.stderr, flush=True)
        try:
            self.httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            self.httpd.server_close()

    def close(self) -> None:
        self.task_manager.shutdown()
        self.httpd.shutdown()
        self.httpd.server_close()


def serve_gallery(
    root_dir: str | Path,
    *,
    port: int = DEFAULT_GALLERY_PORT,
    host: str = "0.0.0.0",
    lan_ip: str = DEFAULT_LAN_HOST,
    config: AppConfig | None = None,
) -> None:
    server = GalleryServer(root_dir, host=host, port=port, lan_ip=lan_ip, config=config)
    server.serve_forever()

"""Zero-dependency threaded LAN Gallery 2.0 HTTP + REST API server."""

from __future__ import annotations

import hashlib
import json
import mimetypes
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from ..agent_bridge import AgentRunStore, OpenCodeClient, OpenCodeEventRelay
from ..catalog import StyleCatalogStore
from ..client import ImageAPIClient
from ..config import AppConfig, detect_lan_ip, get_config_schema, load_config, update_config
from ..contracts.models import DEFAULT_GALLERY_PORT, DEFAULT_LAN_HOST
from ..contracts.product_project import RevisionConflictError
from ..doctor import run_doctor
from ..pipeline import GenerationPipeline
from ..storage.asset_index import AssetIndex
from ..storage.canvas import CanvasGraphBuilder
from ..storage.design_store import DesignSystemStore
from ..storage.product_store import ProductProjectStore
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from ..suite.product_service import ProductService
from .routes import (
    agent_routes,
    asset_routes,
    catalog_routes,
    design_routes,
    product_routes,
    reference_routes,
    walkthrough_routes,
)
from .routes.asset_routes import _run_card_summary, _run_version
from .tasks import StudioTaskManager

STATIC_DIR = Path(__file__).resolve().parent / "static"

_SPA_REJECT_EXTENSIONS = frozenset(
    {
        ".js",
        ".mjs",
        ".cjs",
        ".css",
        ".map",
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".gif",
        ".svg",
        ".ico",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".eot",
        ".json",
        ".xml",
        ".txt",
        ".pdf",
        ".zip",
        ".mp4",
        ".webm",
    }
)


def _is_spa_route_path(path: str) -> bool:
    """Return True if *path* should fall back to SPA index.html."""
    if path in ("/", "/index.html"):
        return True
    if path == "/api" or path.startswith(("/api/", "/static/", "/files/", "/thumb/")):
        return False
    last_segment = path.rsplit("/", 1)[-1]
    suffix = Path(last_segment).suffix.lower()
    return suffix not in _SPA_REJECT_EXTENSIONS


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
        self.design_store = DesignSystemStore(root_dir)
        self.product_store = ProductProjectStore(root_dir)
        self.reference_store = ReferenceStore(root_dir)
        self.catalog_store = StyleCatalogStore(self.store.root_dir / "_catalog")
        self.product_service = ProductService(
            self.product_store,
            self.store,
            self.design_store,
            self.reference_store,
            self.catalog_store,
        )
        self.asset_index = AssetIndex(self.store.root_dir)
        self.canvas_builder = CanvasGraphBuilder(self.store)
        self.task_manager = StudioTaskManager(self.store, client=self.client, config=self.config)
        self.pipeline = GenerationPipeline(self.client, self.store)
        self.opencode_client = OpenCodeClient()
        self.agent_run_store = AgentRunStore(self.store.root_dir)
        self.agent_event_relay = OpenCodeEventRelay(
            self.opencode_client,
            self.agent_run_store,
            directory=str(Path.cwd()),
            on_run_terminal=self._on_agent_run_terminal,
        )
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
        server_ref = self
        store = self.store
        canvas_builder = self.canvas_builder
        task_manager = self.task_manager

        def _config_payload(*, restart_required: bool = False) -> dict[str, Any]:
            return {
                "config": server_ref.config.to_redacted_dict(),
                "schema": get_config_schema(),
                "runtime": {
                    "lan_url": f"http://{server_ref.lan_ip}:{server_ref.actual_port}",
                    "local_url": f"http://127.0.0.1:{server_ref.actual_port}",
                    "root_dir": str(store.root_dir),
                    "active_max_workers": task_manager.max_workers,
                },
                "restart_required": restart_required,
            }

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
                etag: str | None = None,
            ) -> None:
                if etag and self.headers.get("If-None-Match") == etag:
                    self.send_response(HTTPStatus.NOT_MODIFIED)
                    self.send_header("ETag", etag)
                    if cache_control:
                        self.send_header("Cache-Control", cache_control)
                    self.end_headers()
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(data)))
                if filename:
                    self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                if cache_control:
                    self.send_header("Cache-Control", cache_control)
                if etag:
                    self.send_header("ETag", etag)
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)

            def do_HEAD(self) -> None:  # noqa: N802
                self.do_GET()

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

            def _serve_run_file(self, run_id: str, rel_path: str, versioned: bool = False) -> None:
                try:
                    run_dir = store.run_dir_for(run_id)
                except ValueError:
                    self._send_json({"error": "Invalid run_id"}, HTTPStatus.BAD_REQUEST)
                    return
                target = (run_dir / unquote(rel_path)).resolve()
                if not str(target).startswith(str(run_dir.resolve())) or not target.is_file():
                    self._send_json({"error": "File not found"}, HTTPStatus.NOT_FOUND)
                    return
                stat = target.stat()
                etag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
                cache = "public, max-age=86400" if versioned else "public, max-age=300"
                if self.headers.get("If-None-Match") == etag:
                    self.send_response(HTTPStatus.NOT_MODIFIED)
                    self.send_header("ETag", etag)
                    self.send_header("Cache-Control", cache)
                    self.end_headers()
                    return
                mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                self._send_bytes(target.read_bytes(), mime, cache_control=cache, etag=etag)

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
                        self._serve_run_file(unquote(parts[0]), parts[1], versioned=bool(query.get("v")))
                        return
                    if path.startswith("/thumb/"):
                        parts = path[len("/thumb/") :].split("/", 1)
                        if len(parts) != 2:
                            self._send_json({"error": "Invalid thumb path"}, HTTPStatus.BAD_REQUEST)
                            return
                        w = int(query.get("w", ["480"])[0])
                        data, mime = store.get_or_build_thumbnail(unquote(parts[0]), unquote(parts[1]), max_width=w)
                        etag = f'"{hashlib.sha1(data).hexdigest()[:16]}"'
                        cache = "public, max-age=86400" if query.get("v") else "public, max-age=3600"
                        self._send_bytes(data, mime, cache_control=cache, etag=etag)
                        return
                    if path in ("/api", "/api/"):
                        self._send_json(
                            {
                                "service": "genimages-gallery",
                                "root_dir": str(store.root_dir),
                                "endpoints": [
                                    "GET /api/health",
                                    "GET /api/doctor",
                                    "GET /api/config",
                                    "PATCH /api/config",
                                    "POST /api/config/test",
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
                                    "PATCH /api/groups/<group_id>",
                                    "DELETE /api/groups/<group_id>",
                                    "POST /api/boards",
                                    "PATCH /api/boards/<board_id>",
                                    "DELETE /api/boards/<board_id>",
                                    "POST /api/boards/<board_id>/items",
                                    "DELETE /api/boards/<board_id>/items/<run_id>/<artifact_id>",
                                    "GET /api/boards/<board_id>",
                                    "GET /api/products",
                                    "POST /api/products",
                                    "GET /api/products/<id>?view=full|summary&iteration=<iter_id>&sections=<list>",
                                    "GET /api/products/<id>/context?focus=<brief|screen:sid|feature:fid|entity:eid|slice:id>",
                                    "POST /api/products/<id>/changeset",
                                    "GET /api/products/<id>/verify",
                                    "GET /api/products/<id>/lint",
                                    "GET /api/products/<id>/impact?ref=<type>:<id>",
                                    "PATCH /api/products/<id>/meta",
                                    "PATCH /api/products/<id>/concept",
                                    "PATCH /api/products/<id>/flow",
                                    "POST /api/products/<id>/screens",
                                    "PATCH /api/products/<id>/screens/<screen_id>",
                                    "DELETE /api/products/<id>/screens/<screen_id>",
                                    "POST /api/products/<id>/components",
                                    "PATCH /api/products/<id>/components/<cid>",
                                    "DELETE /api/products/<id>/components/<cid>",
                                    "DELETE /api/products/<id>",
                                    "POST /api/products/<id>/iterations",
                                    "PATCH /api/products/<id>/iterations/<iter_id>",
                                    "DELETE /api/products/<id>/iterations/<iter_id>",
                                    "POST /api/products/<id>/feedbacks",
                                    "PATCH /api/products/<id>/feedbacks/<fb_id>",
                                    "DELETE /api/products/<id>/feedbacks/<fb_id>",
                                    "POST /api/products/<id>/feedbacks/<fb_id>/promote",
                                    "POST /api/products/<id>/explorations",
                                    "PATCH /api/products/<id>/explorations/<topic_id>",
                                    "DELETE /api/products/<id>/explorations/<topic_id>",
                                    "POST /api/products/<id>/explorations/<topic_id>/decide",
                                    "POST /api/products/<id>/features",
                                    "PATCH /api/products/<id>/features",
                                    "PATCH /api/products/<id>/features/<feat_id>",
                                    "DELETE /api/products/<id>/features/<feat_id>",
                                    "POST /api/products/<id>/entities",
                                    "PATCH /api/products/<id>/entities/<eid>",
                                    "DELETE /api/products/<id>/entities/<eid>",
                                    "POST /api/products/<id>/rules",
                                    "PATCH /api/products/<id>/rules/<rule_id>",
                                    "DELETE /api/products/<id>/rules/<rule_id>",
                                    "POST /api/products/<id>/journeys",
                                    "PATCH /api/products/<id>/journeys/<journey_id>",
                                    "DELETE /api/products/<id>/journeys/<journey_id>",
                                    "PATCH /api/products/<id>/architecture",
                                    "POST /api/products/<id>/threads",
                                    "POST /api/products/<id>/threads/<tid>/messages",
                                    "PATCH /api/products/<id>/threads/<tid>",
                                    "POST /api/products/<id>/decisions",
                                    "POST /api/products/<id>/proposals",
                                    "POST /api/products/<id>/proposals/<pid>/apply",
                                    "POST /api/products/<id>/proposals/<pid>/reject",
                                    "GET /api/products/<id>/export/types",
                                    "GET /api/products/<id>/export/build-pack.zip?slice=<sid>",
                                    "GET /api/products/<id>/briefs",
                                    "POST /api/products/<id>/briefs",
                                    "PATCH /api/products/<id>/briefs/<brief_id>",
                                    "DELETE /api/products/<id>/briefs/<brief_id>",
                                    "GET /api/resources/catalog?provider=all&q=",
                                    "GET /api/design",
                                    "GET /api/design/<group>/workspace",
                                    "PATCH /api/design/<group>/brief",
                                    "PATCH /api/design/<group>/screens/<screen_id>/wireframe",
                                    "POST /api/design/<group>/screens/<screen_id>/revisions",
                                    "POST /api/design/<group>/screens/<screen_id>/adopt",
                                    "GET /api/references?group=&kind=",
                                    "POST /api/references",
                                    "POST /api/references/upload",
                                    "PATCH /api/references/<ref_id>",
                                    "POST /api/references/<ref_id>/capture",
                                    "POST /api/references/<ref_id>/crop",
                                    "DELETE /api/references/<ref_id>",
                                    "GET /api/walkthrough/overview",
                                    "GET /api/agent/status",
                                    "GET /api/agent/agents",
                                    "GET /api/agent/runs",
                                    "GET /api/agent/runs/<run_id>",
                                    "POST /api/agent/dispatch",
                                    "POST /api/agent/runs/<run_id>/reply",
                                    "POST /api/agent/runs/<run_id>/interrupt",
                                ],
                                "workbenches": {
                                    "products": [
                                        "GET /api/products",
                                        "POST /api/products",
                                        "GET /api/products/<id>?view=full|summary&iteration=<iter_id>&sections=<list>",
                                        "GET /api/products/<id>/context?focus=<brief|screen:sid|feature:fid|entity:eid|slice:id>",
                                        "POST /api/products/<id>/changeset",
                                        "GET /api/products/<id>/verify",
                                        "GET /api/products/<id>/lint",
                                        "GET /api/products/<id>/impact?ref=<type>:<id>",
                                        "PATCH /api/products/<id>/meta",
                                        "PATCH /api/products/<id>/concept",
                                        "PATCH /api/products/<id>/flow",
                                        "POST /api/products/<id>/screens",
                                        "PATCH /api/products/<id>/screens/<screen_id>",
                                        "DELETE /api/products/<id>/screens/<screen_id>",
                                        "POST /api/products/<id>/components",
                                        "PATCH /api/products/<id>/components/<cid>",
                                        "DELETE /api/products/<id>/components/<cid>",
                                        "DELETE /api/products/<id>",
                                        "POST /api/products/<id>/iterations",
                                        "PATCH /api/products/<id>/iterations/<iter_id>",
                                        "DELETE /api/products/<id>/iterations/<iter_id>",
                                        "POST /api/products/<id>/feedbacks",
                                        "PATCH /api/products/<id>/feedbacks/<fb_id>",
                                        "DELETE /api/products/<id>/feedbacks/<fb_id>",
                                        "POST /api/products/<id>/feedbacks/<fb_id>/promote",
                                        "POST /api/products/<id>/explorations",
                                        "PATCH /api/products/<id>/explorations/<topic_id>",
                                        "DELETE /api/products/<id>/explorations/<topic_id>",
                                        "POST /api/products/<id>/explorations/<topic_id>/decide",
                                        "POST /api/products/<id>/features",
                                        "PATCH /api/products/<id>/features",
                                        "PATCH /api/products/<id>/features/<feat_id>",
                                        "DELETE /api/products/<id>/features/<feat_id>",
                                        "POST /api/products/<id>/entities",
                                        "PATCH /api/products/<id>/entities/<eid>",
                                        "DELETE /api/products/<id>/entities/<eid>",
                                        "POST /api/products/<id>/rules",
                                        "PATCH /api/products/<id>/rules/<rule_id>",
                                        "DELETE /api/products/<id>/rules/<rule_id>",
                                        "POST /api/products/<id>/journeys",
                                        "PATCH /api/products/<id>/journeys/<journey_id>",
                                        "DELETE /api/products/<id>/journeys/<journey_id>",
                                        "PATCH /api/products/<id>/architecture",
                                        "GET /api/products/<id>/export/types",
                                        "GET /api/products/<id>/export/build-pack.zip?slice=<sid>",
                                        "GET /api/products/<id>/briefs",
                                        "POST /api/products/<id>/briefs",
                                        "PATCH /api/products/<id>/briefs/<brief_id>",
                                        "DELETE /api/products/<id>/briefs/<brief_id>",
                                    ],
                                    "collab": [
                                        "POST /api/products/<id>/threads",
                                        "POST /api/products/<id>/threads/<tid>/messages",
                                        "PATCH /api/products/<id>/threads/<tid>",
                                        "POST /api/products/<id>/decisions",
                                        "POST /api/products/<id>/proposals",
                                        "POST /api/products/<id>/proposals/<pid>/apply",
                                        "POST /api/products/<id>/proposals/<pid>/reject",
                                    ],
                                    "design_system": [
                                        "GET /api/design",
                                        "GET /api/design/<group>/workspace",
                                        "PATCH /api/design/<group>/brief",
                                        "PATCH /api/design/<group>/screens/<screen_id>/wireframe",
                                        "POST /api/design/<group>/screens/<screen_id>/revisions",
                                        "POST /api/design/<group>/screens/<screen_id>/adopt",
                                    ],
                                    "resources": [
                                        "GET /api/resources/catalog?provider=all&q=&limit=60&offset=0",
                                        "GET /api/references?group=&kind=",
                                        "POST /api/references",
                                        "POST /api/references/upload",
                                        "DELETE /api/references/<ref_id>",
                                    ],
                                    "gallery": [
                                        "GET /api/overview?page=1&limit=60&group=&mode=&status=&starred=&archived=&q=",
                                        "GET /api/media?group=&mode=&status=&starred=&archived=&q=&include_raw=0",
                                        "GET /api/canvas?group=&mode=&status=&starred=&archived=&q=",
                                        "POST /api/generate",
                                    ],
                                    "walkthrough": [
                                        "GET /api/walkthrough/overview",
                                    ],
                                    "agent": [
                                        "GET /api/agent/status",
                                        "GET /api/agent/agents",
                                        "GET /api/agent/events?product_id=<pid>&run_id=<rid> (SSE)",
                                        "GET /api/agent/runs",
                                        "GET /api/agent/runs/<run_id>",
                                        "POST /api/agent/dispatch",
                                        "POST /api/agent/runs/<run_id>/reply",
                                        "POST /api/agent/runs/<run_id>/interrupt",
                                    ],
                                },
                                "bootstrap": {
                                    "recommended_entry": "GET /api/products",
                                    "create_product": "POST /api/products",
                                    "product_detail": "GET /api/products/<id>",
                                    "schema_cli": "genimages schema product-project",
                                },
                            }
                        )
                        return
                    if path == "/api/health":
                        self._send_json({"status": "ok", "root_dir": str(store.root_dir)})
                        return
                    if path == "/api/doctor":
                        strict = query.get("strict", ["0"])[0] in ("1", "true", "yes")
                        payload = run_doctor(
                            root_dir=store.root_dir,
                            config=server_ref.config,
                            opencode_client=server_ref.opencode_client,
                            strict=strict,
                        )
                        self._send_json(payload)
                        return
                    if path == "/api/config":
                        self._send_json(_config_payload())
                        return
                    if path == "/api/canvas":
                        payload = canvas_builder.build(
                            group=query.get("group", [""])[0].strip(),
                            mode=query.get("mode", [""])[0].strip(),
                            status=query.get("status", [""])[0].strip(),
                            starred=query.get("starred", ["0"])[0] in ("1", "true"),
                            q=query.get("q", [""])[0].strip(),
                            include_archived=query.get("archived", ["0"])[0] in ("1", "true"),
                            active_tasks=task_manager.active_tasks(),
                        )
                        self._send_json(payload)
                        return
                    if path == "/api/tasks":
                        self._send_json({"tasks": task_manager.list_tasks()})
                        return
                    for mod in (
                        agent_routes,
                        product_routes,
                        design_routes,
                        catalog_routes,
                        asset_routes,
                        reference_routes,
                        walkthrough_routes,
                    ):
                        if mod.handle_get(self, server_ref, path, query):
                            return
                    if _is_spa_route_path(path):
                        self._serve_static("index.html")
                        return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except (BrokenPipeError, ConnectionResetError):
                    self.close_connection = True
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except RevisionConflictError as exc:
                    self._send_json(
                        {
                            "error": str(exc),
                            "code": "revision_conflict",
                            "expected_rev": exc.expected_rev,
                            "current_rev": exc.current_rev,
                        },
                        HTTPStatus.CONFLICT,
                    )
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_POST(self) -> None:  # noqa: N802
                path = urlparse(self.path).path
                try:
                    body = self._read_json_body()
                    if path == "/api/config/test":
                        result = server_ref.client.test_connection(
                            base_url=body.get("base_url"),
                            api_key=body.get("api_key"),
                        )
                        self._send_json(result)
                        return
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
                    for mod in (agent_routes, product_routes, design_routes, catalog_routes, asset_routes, reference_routes):
                        if mod.handle_post(self, server_ref, path, body):
                            return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except RevisionConflictError as exc:
                    self._send_json(
                        {
                            "error": str(exc),
                            "code": "revision_conflict",
                            "expected_rev": exc.expected_rev,
                            "current_rev": exc.current_rev,
                        },
                        HTTPStatus.CONFLICT,
                    )
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_PATCH(self) -> None:  # noqa: N802
                path = urlparse(self.path).path
                try:
                    body = self._read_json_body()
                    if path == "/api/config":
                        updated, restart_required = update_config(
                            body,
                            current=server_ref.config,
                            config_path=server_ref.config.config_path,
                        )
                        server_ref.config = updated
                        server_ref.client.reconfigure(updated)
                        task_manager.reconfigure(updated, server_ref.client)
                        self._send_json(_config_payload(restart_required=restart_required))
                        return
                    if path.startswith("/api/tasks/"):
                        tid = unquote(path[len("/api/tasks/") :].strip("/"))
                        if "x" not in body or "y" not in body:
                            raise ValueError("需要提供 x 和 y 坐标")
                        task = task_manager.update_position(tid, float(body["x"]), float(body["y"]))
                        self._send_json(task.to_dict())
                        return
                    for mod in (product_routes, design_routes, asset_routes, reference_routes):
                        if mod.handle_patch(self, server_ref, path, body):
                            return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except RevisionConflictError as exc:
                    self._send_json(
                        {
                            "error": str(exc),
                            "code": "revision_conflict",
                            "expected_rev": exc.expected_rev,
                            "current_rev": exc.current_rev,
                        },
                        HTTPStatus.CONFLICT,
                    )
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def do_DELETE(self) -> None:  # noqa: N802
                path = urlparse(self.path).path
                try:
                    for mod in (product_routes, design_routes, asset_routes, reference_routes):
                        if mod.handle_delete(self, server_ref, path):
                            return
                    self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
                except FileNotFoundError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
                except RevisionConflictError as exc:
                    self._send_json(
                        {
                            "error": str(exc),
                            "code": "revision_conflict",
                            "expected_rev": exc.expected_rev,
                            "current_rev": exc.current_rev,
                        },
                        HTTPStatus.CONFLICT,
                    )
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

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

    def _on_agent_run_terminal(self, record: Any) -> None:
        if record.owns_brief:
            try:
                self.product_service.reconcile_brief_for_agent_run(
                    record.product_id,
                    record.brief_id,
                    run_id=record.run_id,
                    run_status=record.status,
                    expected_rev=record.expected_rev,
                )
            except Exception:
                pass

    def close(self) -> None:
        if hasattr(self, "agent_event_relay") and self.agent_event_relay is not None:
            self.agent_event_relay.close()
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


__all__ = ["GalleryServer", "STATIC_DIR", "_run_card_summary", "_run_version", "serve_gallery"]

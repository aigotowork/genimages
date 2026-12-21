#!/usr/bin/env python3
"""LAN Specimen Curation Workbench HTTP server.

Zero external dependencies (Python 3.10+ stdlib only).
Imports specimen_store directly as the single source of truth.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import specimen_store  # noqa: E402

ROOT = SCRIPTS_DIR.parent
WORKBENCH_DIR = ROOT / "workbench"
CATALOG_PATH = ROOT / "patterns" / "catalog.json"
ALLOWED_SPECIMEN_ASSET_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg", ".webp"})

_MD_INLINE_RE = re.compile(r"`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\([^)]+\)")


def _strip_md_inline(text: str) -> str:
    cleaned = _MD_INLINE_RE.sub(lambda m: m.group(1) or m.group(2) or m.group(3) or "", text)
    return re.sub(r"\s+", " ", cleaned).strip()


def parse_teardown_summary_fallback(teardown_md: str) -> dict[str, Any]:
    """Extract a compact structured summary from raw teardown.md when store metadata is absent."""
    if not teardown_md or not teardown_md.strip():
        return {"takeaways": [], "suggested_tags": [], "quality_verdict": ""}

    takeaways: list[str] = []
    suggested_tags: list[str] = []
    quality_verdict = ""

    lines = teardown_md.replace("\r\n", "\n").splitlines()
    in_priority_section = False
    fallback_bullets: list[str] = []

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            heading_text = line.lstrip("#").strip().lower()
            in_priority_section = any(
                kw in heading_text
                for kw in ("核心", "亮点", "结论", "总结", "takeaway", "借鉴", "摘要", "verdict", "一句话")
            )
            continue

        tag_match = re.match(r"^(?:[-*]\s*)?(?:建议标签|推荐标签|suggested[_\s]?tags|tags)\s*[:：]\s*(.+)$", line, re.I)
        if tag_match:
            raw_tags = _strip_md_inline(tag_match.group(1))
            for part in re.split(r"[,，、|/]", raw_tags):
                t = part.strip(" #`[]")
                if t and t not in suggested_tags and len(suggested_tags) < 6:
                    suggested_tags.append(t)
            continue

        verdict_match = re.match(
            r"^(?:[-*]\s*)?(?:质量判断|综合判断|质量评级|quality[_\s]?verdict|quality[_\s]?profile)\s*[:：]\s*(.+)$",
            line,
            re.I,
        )
        if verdict_match and not quality_verdict:
            quality_verdict = _strip_md_inline(verdict_match.group(1))[:120]
            continue

        if line.startswith(">") and not quality_verdict:
            q = _strip_md_inline(line.lstrip(">").strip())
            if q:
                quality_verdict = q[:120]
            continue

        bullet_match = re.match(r"^(?:[-*]|\d+\.)\s+(.+)$", line)
        if bullet_match:
            item = _strip_md_inline(bullet_match.group(1))
            if len(item) >= 6:
                clipped = item[:110] + ("…" if len(item) > 110 else "")
                if in_priority_section and len(takeaways) < 3:
                    takeaways.append(clipped)
                elif len(fallback_bullets) < 3:
                    fallback_bullets.append(clipped)

    if not takeaways:
        takeaways = fallback_bullets[:3]

    return {
        "takeaways": takeaways[:3],
        "suggested_tags": suggested_tags[:6],
        "quality_verdict": quality_verdict,
    }


def normalize_teardown_summary(raw: Any, teardown_md: str) -> dict[str, Any]:
    if isinstance(raw, dict):
        takeaways = [str(x).strip() for x in (raw.get("takeaways") or []) if str(x).strip()][:3]
        suggested_tags = [str(x).strip() for x in (raw.get("suggested_tags") or []) if str(x).strip()][:6]
        quality_verdict = str(raw.get("quality_verdict") or "").strip()
        if takeaways or suggested_tags or quality_verdict:
            return {
                "takeaways": takeaways,
                "suggested_tags": suggested_tags,
                "quality_verdict": quality_verdict,
            }
    return parse_teardown_summary_fallback(teardown_md)


def build_agent_brief(
    slug: str,
    summary: dict[str, Any],
    curation: dict[str, Any] | None,
    manifest: dict[str, Any] | None,
    teardown_summary: dict[str, Any],
    specimens_dir: Path,
) -> str:
    cur = curation or {}
    title = summary.get("title") or slug
    url = summary.get("url") or ""
    pool = cur.get("pool_decision") or "archive_only"
    notes = (cur.get("human_notes") or "").strip()
    patterns = cur.get("mapped_patterns") or []
    tags = cur.get("human_tags") or []

    try:
        rel_base = (specimens_dir / slug).resolve().relative_to(ROOT.resolve())
        base_prefix = str(rel_base)
    except ValueError:
        base_prefix = str((specimens_dir / slug).resolve())

    teardown_path = f"{base_prefix}/teardown.md" if summary.get("has_teardown") else "(未生成)"
    files = (manifest or {}).get("files") or {}
    fold1_rel = files.get("1440_fold_1")
    fold1_path = f"{base_prefix}/capture/{fold1_rel}" if fold1_rel else "(未采集)"

    lines = [
        f"### 参考标本：{title} (`{slug}`)",
        f"- URL: {url or '—'}",
        f"- 池状态: `{pool}`",
    ]
    if notes:
        lines.append(f"- 人工判断: {notes}")
    if tags:
        lines.append(f"- 人工标签: {', '.join(tags)}")
    if patterns:
        lines.append(f"- 关联模式: {', '.join(patterns)}")
    takeaways = teardown_summary.get("takeaways") or []
    if takeaways:
        lines.append(f"- 解剖要点: {'；'.join(takeaways[:2])}")
    lines.append(f"- 解剖文档: `{teardown_path}`")
    lines.append(f"- 首屏截图: `{fold1_path}`")
    return "\n".join(lines)


def load_catalog_patterns(catalog_path: Path = CATALOG_PATH) -> list[dict[str, Any]]:
    if not catalog_path.exists():
        return []
    try:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    out: list[dict[str, Any]] = []
    for p in data.get("patterns") or []:
        out.append(
            {
                "id": p.get("id", ""),
                "name": p.get("name", ""),
                "category": p.get("category", ""),
                "serves_stage": p.get("serves_stage") or [],
            }
        )
    return out


def compute_stats(inbox: list[dict[str, Any]], specimens: list[dict[str, Any]]) -> dict[str, int]:
    stats = {
        "inbox_pending": sum(1 for item in inbox if item.get("status") == "pending"),
        "inbox_failed": sum(1 for item in inbox if item.get("status") == "capture_failed"),
        "total_specimens": len(specimens),
        "in_pool": 0,
        "archive_only": 0,
        "anti_specimen": 0,
        "discarded": 0,
    }
    for sp in specimens:
        cur = sp.get("curation") or {}
        decision = cur.get("pool_decision")
        if decision in stats:
            stats[decision] += 1
    return stats


def build_specimen_detail(
    slug: str,
    specimens_dir: Path = specimen_store.SPECIMENS_DIR,
) -> dict[str, Any] | None:
    if not specimen_store.SLUG_RE.match(slug):
        return None
    sdir = specimens_dir / slug
    if not sdir.is_dir():
        return None
    summary = specimen_store.load_specimen_summary(slug, specimens_dir)
    if not (summary["has_curation"] or summary["has_capture"] or summary["has_teardown"]):
        return None

    semantics_path = sdir / "capture" / "semantics.json"
    semantics = None
    if semantics_path.exists():
        try:
            semantics = json.loads(semantics_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            semantics = None

    teardown_path = sdir / "teardown.md"
    teardown_md = teardown_path.read_text(encoding="utf-8") if teardown_path.exists() else ""

    rendered_path = sdir / "capture" / "rendered.html"
    rendered_html_bytes = rendered_path.stat().st_size if rendered_path.exists() else 0

    teardown_summary = normalize_teardown_summary(summary.get("teardown_summary"), teardown_md)
    teardown_stale = bool(summary.get("teardown_stale", False))
    agent_brief = build_agent_brief(
        slug,
        summary,
        summary["curation"],
        summary["manifest"],
        teardown_summary,
        specimens_dir,
    )

    return {
        "summary": summary,
        "curation": summary["curation"],
        "manifest": summary["manifest"],
        "semantics": semantics,
        "teardown_md": teardown_md,
        "rendered_html_bytes": rendered_html_bytes,
        "teardown_summary": teardown_summary,
        "teardown_stale": teardown_stale,
        "agent_brief": agent_brief,
    }


def resolve_confined_path(base_dir: Path, rel_parts: str) -> tuple[Path | None, bool]:
    """Resolve rel_parts inside base_dir.

    Returns (resolved_path, is_safe). If traversal or null byte is attempted, returns (None, False).
    """
    if "\x00" in rel_parts:
        return (None, False)
    decoded = unquote(rel_parts)
    if not decoded or "\x00" in decoded or decoded.startswith("/") or "\\" in decoded:
        return (None, False)
    parts = decoded.split("/")
    if any(p in ("", ".", "..") for p in parts):
        return (None, False)
    base_resolved = base_dir.resolve()
    target = (base_resolved / Path(*parts)).resolve()
    try:
        target.relative_to(base_resolved)
    except ValueError:
        return (None, False)
    return (target, True)


class WorkbenchServer(ThreadingHTTPServer):
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        *,
        workbench_dir: Path = WORKBENCH_DIR,
        specimens_dir: Path = specimen_store.SPECIMENS_DIR,
        inbox_path: Path = specimen_store.INBOX_PATH,
        catalog_path: Path = CATALOG_PATH,
    ) -> None:
        super().__init__(server_address, handler_class)
        self.workbench_dir = workbench_dir
        self.specimens_dir = specimens_dir
        self.inbox_path = inbox_path
        self.catalog_path = catalog_path


class WorkbenchHandler(BaseHTTPRequestHandler):
    server: WorkbenchServer

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        sys.stderr.write(f"[workbench] {self.address_string()} - {format % args}\n")

    def _send_bytes(
        self,
        status: int,
        data: bytes,
        content_type: str,
        *,
        cache_control: str = "no-cache",
        head_only: bool = False,
    ) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache_control)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            if not head_only:
                self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _send_json(self, status: int, payload: Any, *, head_only: bool = False) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(
            status,
            body,
            "application/json; charset=utf-8",
            cache_control="no-store",
            head_only=head_only,
        )

    def _send_file(self, path: Path, *, head_only: bool = False) -> None:
        if not path.exists() or not path.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"}, head_only=head_only)
            return
        ctype, _ = mimetypes.guess_type(str(path))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype = f"{ctype}; charset=utf-8"
        data = path.read_bytes()
        self._send_bytes(
            HTTPStatus.OK,
            data,
            ctype,
            cache_control="no-cache",
            head_only=head_only,
        )

    def _read_json_body(self) -> dict[str, Any]:
        raw_len = self.headers.get("Content-Length", "0")
        try:
            length = int(raw_len)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length") from exc
        if length <= 0:
            return {}
        if length > 4 * 1024 * 1024:
            raise ValueError("Request body too large")
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError(f"Invalid JSON body: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        return parsed

    def _current_stats(self) -> dict[str, int]:
        inbox = specimen_store.load_inbox(self.server.inbox_path)
        specimens = specimen_store.list_specimens(specimens_dir=self.server.specimens_dir)
        return compute_stats(inbox, specimens)

    def _dispatch_get(self, *, head_only: bool = False) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/":
            self._send_file(self.server.workbench_dir / "index.html", head_only=head_only)
            return

        if path.startswith("/static/"):
            rel = path[len("/static/") :]
            target, safe = resolve_confined_path(self.server.workbench_dir, rel)
            if not safe or target is None:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden path"}, head_only=head_only)
                return
            self._send_file(target, head_only=head_only)
            return

        if path.startswith("/specimen-asset/"):
            rest = path[len("/specimen-asset/") :]
            slash_idx = rest.find("/")
            if slash_idx <= 0:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden path"}, head_only=head_only)
                return
            slug = unquote(rest[:slash_idx])
            rel = rest[slash_idx + 1 :]
            if "\x00" in slug or not specimen_store.SLUG_RE.match(slug):
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Invalid specimen slug"}, head_only=head_only)
                return
            specimen_root = self.server.specimens_dir / slug
            target, safe = resolve_confined_path(specimen_root, rel)
            if not safe or target is None:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Path traversal forbidden"}, head_only=head_only)
                return
            if target.suffix.lower() not in ALLOWED_SPECIMEN_ASSET_EXTENSIONS:
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Forbidden asset type: only raster images (.png, .jpg, .jpeg, .webp) are allowed"},
                    head_only=head_only,
                )
                return
            self._send_file(target, head_only=head_only)
            return

        if path == "/api/state":
            inbox = specimen_store.load_inbox(self.server.inbox_path)
            specimens = specimen_store.list_specimens(specimens_dir=self.server.specimens_dir)
            patterns = load_catalog_patterns(self.server.catalog_path)
            stats = compute_stats(inbox, specimens)
            self._send_json(
                HTTPStatus.OK,
                {
                    "inbox": inbox,
                    "specimens": specimens,
                    "patterns": patterns,
                    "stats": stats,
                },
                head_only=head_only,
            )
            return

        if path.startswith("/api/specimens/"):
            slug = unquote(path[len("/api/specimens/") :]).strip("/")
            if "/" in slug or not slug:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"}, head_only=head_only)
                return
            detail = build_specimen_detail(slug, self.server.specimens_dir)
            if detail is None:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Specimen not found: {slug}"}, head_only=head_only)
                return
            self._send_json(HTTPStatus.OK, detail, head_only=head_only)
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"}, head_only=head_only)

    def do_HEAD(self) -> None:  # noqa: N802
        try:
            self._dispatch_get(head_only=True)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled HEAD error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
                head_only=True,
            )

    def do_GET(self) -> None:  # noqa: N802
        try:
            self._dispatch_get(head_only=False)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled GET error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
            )

    def _dispatch_post(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        if path == "/api/inbox":
            url = str(body.get("url") or "").strip()
            focus = str(body.get("focus") or "")
            note = str(body.get("note") or "")
            slug = str(body.get("slug") or "")
            try:
                record = specimen_store.add_inbox_item(
                    url,
                    focus=focus,
                    note=note,
                    slug=slug,
                    path=self.server.inbox_path,
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            self._send_json(HTTPStatus.CREATED, record)
            return

        if path == "/api/specimens/roll":
            try:
                count = int(body.get("count", 3))
            except (TypeError, ValueError):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "count must be an integer"})
                return
            pool = str(body.get("pool") or "in_pool")
            tag = body.get("tag") or None
            quality_profile = body.get("quality_profile") or None
            exclude_raw = body.get("exclude") or []
            exclude = {str(x).strip() for x in exclude_raw if str(x).strip()} if isinstance(exclude_raw, list) else set()
            if pool not in specimen_store.VALID_POOL_DECISIONS:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid pool '{pool}'"})
                return
            if quality_profile and quality_profile not in specimen_store.VALID_QUALITY_PROFILES:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid quality_profile '{quality_profile}'"})
                return
            items = specimen_store.roll_specimens(
                count=max(1, min(count, 20)),
                pool=pool,
                tag=str(tag) if tag else None,
                quality_profile=str(quality_profile) if quality_profile else None,
                exclude=exclude,
                specimens_dir=self.server.specimens_dir,
            )
            self._send_json(HTTPStatus.OK, {"items": items, "count": len(items)})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        try:
            self._dispatch_post()
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled POST error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
            )

    def _dispatch_patch(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        if path.startswith("/api/inbox/"):
            target = unquote(path[len("/api/inbox/") :]).strip("/")
            if not target or "/" in target:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid inbox target"})
                return
            status = str(body.get("status") or "").strip()
            force = bool(body.get("force", False))
            try:
                record = specimen_store.update_inbox_status(
                    target,
                    status,
                    path=self.server.inbox_path,
                    force=force,
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            self._send_json(HTTPStatus.OK, record)
            return

        if path.startswith("/api/specimens/") and path.endswith("/curation"):
            inner = path[len("/api/specimens/") : -len("/curation")]
            slug = unquote(inner).strip("/")
            if not slug or "/" in slug or not specimen_store.SLUG_RE.match(slug):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid specimen slug"})
                return

            kwargs: dict[str, Any] = {
                "specimens_dir": self.server.specimens_dir,
                "inbox_path": self.server.inbox_path,
            }
            for key in (
                "pool_decision",
                "lifecycle",
                "quality_profile",
                "allow_as_explore_ref",
                "human_tags",
                "human_notes",
                "mapped_patterns",
                "title",
            ):
                if key in body:
                    kwargs[key] = body[key]

            if "human_tags" in kwargs and not isinstance(kwargs["human_tags"], list):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "human_tags must be an array"})
                return
            if "mapped_patterns" in kwargs and not isinstance(kwargs["mapped_patterns"], list):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "mapped_patterns must be an array"})
                return

            try:
                record = specimen_store.update_curation(slug, **kwargs)
            except FileNotFoundError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            payload = {**record, "_stats": self._current_stats()}
            self._send_json(HTTPStatus.OK, payload)
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_PATCH(self) -> None:  # noqa: N802
        try:
            self._dispatch_patch()
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled PATCH error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
            )

    def _dispatch_put(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        if path.startswith("/api/inbox/"):
            target = unquote(path[len("/api/inbox/") :]).strip("/")
            if not target or "/" in target:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid inbox target"})
                return
            kwargs: dict[str, Any] = {"path": self.server.inbox_path}
            for key in ("url", "focus", "note", "status"):
                if key in body and body[key] is not None:
                    kwargs[key] = str(body[key])
            try:
                record = specimen_store.edit_inbox_item(target, **kwargs)
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            self._send_json(HTTPStatus.OK, record)
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_PUT(self) -> None:  # noqa: N802
        try:
            self._dispatch_put()
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled PUT error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
            )

    def _dispatch_delete(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/inbox/"):
            target = unquote(path[len("/api/inbox/") :]).strip("/")
            if not target or "/" in target:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid inbox target"})
                return
            try:
                deleted = specimen_store.delete_inbox_item(target, path=self.server.inbox_path)
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            self._send_json(
                HTTPStatus.OK,
                {
                    "deleted": deleted,
                    "stats": self._current_stats(),
                },
            )
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_DELETE(self) -> None:  # noqa: N802
        try:
            self._dispatch_delete()
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled DELETE error: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Internal server error: {exc}"},
            )


def resolve_runtime_paths() -> tuple[Path, Path]:
    env_data_dir = os.environ.get("PLAYBOOK_DATA_DIR", "").strip()
    if not env_data_dir:
        return specimen_store.SPECIMENS_DIR, specimen_store.INBOX_PATH
    base = Path(env_data_dir).expanduser().resolve()
    try:
        specimen_store.SPECIMENS_DIR.resolve().relative_to(base)
        return specimen_store.SPECIMENS_DIR, specimen_store.INBOX_PATH
    except ValueError:
        specimens_dir = base / "specimens"
        return specimens_dir, specimens_dir / "inbox.jsonl"


def create_server(
    host: str = "192.168.10.10",
    port: int = 8818,
    *,
    workbench_dir: Path = WORKBENCH_DIR,
    specimens_dir: Path = specimen_store.SPECIMENS_DIR,
    inbox_path: Path = specimen_store.INBOX_PATH,
    catalog_path: Path = CATALOG_PATH,
) -> WorkbenchServer:
    return WorkbenchServer(
        (host, port),
        WorkbenchHandler,
        workbench_dir=workbench_dir,
        specimens_dir=specimens_dir,
        inbox_path=inbox_path,
        catalog_path=catalog_path,
    )


def main() -> int:
    default_host = os.environ.get("WORKBENCH_HOST", "").strip() or "192.168.10.10"
    raw_port = os.environ.get("WORKBENCH_PORT", "").strip()
    try:
        default_port = int(raw_port) if raw_port else 8818
    except ValueError:
        default_port = 8818

    parser = argparse.ArgumentParser(description="LAN Specimen Curation Workbench Server")
    parser.add_argument("--host", default=default_host, help=f"Bind host (default: {default_host})")
    parser.add_argument("--port", type=int, default=default_port, help=f"Bind port (default: {default_port}; 0 for ephemeral)")
    parser.add_argument("--lan-ip", default="", help="Optional LAN IP to print in URL banner")
    args = parser.parse_args()

    specimens_dir, inbox_path = resolve_runtime_paths()

    try:
        server = create_server(
            host=args.host,
            port=args.port,
            specimens_dir=specimens_dir,
            inbox_path=inbox_path,
        )
    except OSError as exc:
        print(
            f"Error: failed to bind workbench server to {args.host}:{args.port}: {exc}\n"
            "Hint: check that the address/port is available or pass --host (e.g. --host 127.0.0.1 or --host 0.0.0.0) and --port.",
            file=sys.stderr,
        )
        return 1
    actual_host, actual_port = server.server_address[:2]
    display_host = args.lan_ip.strip() or actual_host
    print(f"URL: http://{display_host}:{actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""External Reference Library REST routes (V3 · ADR-015, V7 · ADR-019)."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...contracts.product_workbench import ExternalReference

ASSETS_ROUTE_PREFIX = "/api/references/assets/"


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/references":
        group = (query.get("group", [""])[0] or "").strip()
        kind = (query.get("kind", [""])[0] or "").strip().lower()
        refs = ctx.reference_store.list_references(group=group, kind=kind)
        handler._send_json({"total": len(refs), "references": [r.to_dict() for r in refs]})
        return True

    if path.startswith(ASSETS_ROUTE_PREFIX):
        raw_name = unquote(path[len(ASSETS_ROUTE_PREFIX) :])
        resolved = ctx.reference_store.resolve_asset_path(raw_name)
        if resolved is None:
            raise FileNotFoundError(f"未找到参考资源：{raw_name}")
        asset_path, mime_type = resolved
        stat = asset_path.stat()
        etag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
        handler._send_bytes(
            asset_path.read_bytes(),
            mime_type,
            cache_control="no-cache",
            etag=etag,
        )
        return True

    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if path == "/api/references":
        auto_capture = bool(body.get("auto_capture"))
        ref = ExternalReference.from_dict(body)
        if auto_capture and ref.url.strip() and not ref.image_url.strip():
            captured_url = ctx.reference_store.capture_reference_snapshot(ref.ref_id, ref.url)
            if captured_url:
                ref.image_url = captured_url
        saved = ctx.reference_store.upsert_reference(ref)
        handler._send_json(saved.to_dict(), HTTPStatus.CREATED)
        return True

    if path.startswith("/api/references/") and path.endswith("/capture"):
        inner = path[len("/api/references/") : -len("/capture")].strip("/")
        if inner and "/" not in inner:
            ref_id = unquote(inner)
            saved, captured = ctx.reference_store.capture_and_update(ref_id)
            payload = saved.to_dict()
            payload["captured"] = captured
            payload["reference"] = saved.to_dict()
            handler._send_json(payload, HTTPStatus.OK)
            return True

    if path.startswith("/api/references/") and path.endswith("/crop"):
        inner = path[len("/api/references/") : -len("/crop")].strip("/")
        if inner and "/" not in inner:
            ref_id = unquote(inner)
            bbox = body.get("bbox")
            result = ctx.reference_store.crop_reference(
                ref_id,
                bbox,
                label=str(body.get("label") or ""),
                takeaway=str(body.get("takeaway") or ""),
                save_as_new=bool(body.get("save_as_new", False)),
            )
            handler._send_json(result, HTTPStatus.CREATED)
            return True

    return False


def handle_patch(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if path.startswith("/api/references/"):
        ref_id = unquote(path[len("/api/references/") :]).strip("/")
        if not ref_id or "/" in ref_id or ref_id == "assets":
            return False
        updated = ctx.reference_store.update_reference(ref_id, body)
        handler._send_json(updated.to_dict(), HTTPStatus.OK)
        return True
    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    if path.startswith("/api/references/"):
        ref_id = unquote(path[len("/api/references/") :]).strip("/")
        if not ref_id or "/" in ref_id:
            return False
        removed = ctx.reference_store.delete_reference(ref_id)
        if not removed:
            raise FileNotFoundError(f"未找到外部参考：{ref_id}")
        handler._send_json({"deleted": ref_id})
        return True
    return False

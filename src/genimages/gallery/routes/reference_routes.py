"""External Reference Library REST routes (V3 · ADR-015)."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...contracts.product_workbench import ExternalReference


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/references":
        group = (query.get("group", [""])[0] or "").strip()
        kind = (query.get("kind", [""])[0] or "").strip().lower()
        refs = ctx.reference_store.list_references(group=group, kind=kind)
        handler._send_json({"total": len(refs), "references": [r.to_dict() for r in refs]})
        return True
    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if path == "/api/references":
        ref = ExternalReference.from_dict(body)
        saved = ctx.reference_store.upsert_reference(ref)
        handler._send_json(saved.to_dict(), HTTPStatus.CREATED)
        return True
    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    if path.startswith("/api/references/"):
        ref_id = unquote(path[len("/api/references/") :]).strip("/")
        removed = ctx.reference_store.delete_reference(ref_id)
        if not removed:
            raise FileNotFoundError(f"未找到外部参考：{ref_id}")
        handler._send_json({"deleted": ref_id})
        return True
    return False

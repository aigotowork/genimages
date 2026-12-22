"""External Reference Library REST routes (V3 · ADR-015, V7 · ADR-019)."""

from __future__ import annotations

import base64
import binascii
from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...contracts.product_workbench import ExternalReference
from ...suite.product_service import ProductService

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
    if path == "/api/references/upload":
        raw_b64 = str(body.get("image_base64") or "").strip()
        if not raw_b64:
            raise ValueError("缺少 image_base64 字段")
        if "," in raw_b64 and raw_b64.lower().startswith("data:"):
            raw_b64 = raw_b64.split(",", 1)[1].strip()
        try:
            raw_bytes = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError(f"无效的 base64 图片编码：{exc}") from exc
        saved = ctx.reference_store.upload_reference_image(
            raw_bytes,
            str(body.get("filename") or "upload.png"),
            title=str(body.get("title") or ""),
            group=str(body.get("group") or ""),
            pattern_type=str(body.get("pattern_type") or "visual"),
            notes=str(body.get("notes") or ""),
        )
        payload = saved.to_dict()
        pin_to_product_id = str(body.get("pin_to_product_id") or "").strip()
        pin_to_screen_id = str(body.get("pin_to_screen_id") or "").strip()
        if pin_to_product_id:
            svc = getattr(ctx, "product_service", None) or ProductService(
                ctx.product_store,
                ctx.store,
                ctx.design_store,
                ctx.reference_store,
                ctx.catalog_store,
            )
            pin_tags = [f"screen:{pin_to_screen_id}"] if pin_to_screen_id else []
            svc.pin_moodboard_item(
                pin_to_product_id,
                provider="references",
                resource_id=saved.ref_id,
                title=saved.title,
                image_url=saved.image_url,
                url=saved.url,
                note=saved.notes,
                tags=pin_tags,
            )
            payload["pinned_product_id"] = pin_to_product_id
            payload["pinned_screen_id"] = pin_to_screen_id
        handler._send_json(payload, HTTPStatus.CREATED)
        return True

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
            label = str(body.get("label") or "")
            takeaway = str(body.get("takeaway") or "")
            result = ctx.reference_store.crop_reference(
                ref_id,
                bbox,
                label=label,
                takeaway=takeaway,
                save_as_new=bool(body.get("save_as_new", False)),
            )
            pin_to_product_id = str(body.get("pin_to_product_id") or "").strip()
            pin_to_screen_id = str(body.get("pin_to_screen_id") or "").strip()
            if pin_to_product_id:
                svc = getattr(ctx, "product_service", None) or ProductService(
                    ctx.product_store,
                    ctx.store,
                    ctx.design_store,
                    ctx.reference_store,
                    ctx.catalog_store,
                )
                src_ref = ctx.reference_store.get_reference(ref_id)
                new_ref_dict = result.get("new_reference") if isinstance(result.get("new_reference"), dict) else None
                pin_res_id = str(new_ref_dict.get("ref_id") or "").strip() if new_ref_dict else ref_id
                pin_title = (
                    label.strip()
                    or (str(new_ref_dict.get("title") or "").strip() if new_ref_dict else "")
                    or (src_ref.title if src_ref is not None else "")
                    or str((result.get("annotation") or {}).get("label") or ref_id)
                )
                pin_url = (
                    str(new_ref_dict.get("url") or "").strip()
                    if new_ref_dict
                    else (src_ref.url if src_ref is not None else "")
                )
                pin_tags = [f"screen:{pin_to_screen_id}"] if pin_to_screen_id else []
                svc.pin_moodboard_item(
                    pin_to_product_id,
                    provider="references",
                    resource_id=pin_res_id,
                    title=pin_title,
                    image_url=str(result.get("crop_url") or ""),
                    url=pin_url,
                    note=takeaway.strip(),
                    tags=pin_tags,
                )
                result["pinned_product_id"] = pin_to_product_id
                result["pinned_screen_id"] = pin_to_screen_id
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

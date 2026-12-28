"""Style catalog, families, taxonomy, specimens, and cards REST routes for GalleryServer."""

from __future__ import annotations

import hashlib
import io
import mimetypes
import os
import tempfile
import threading
from http import HTTPStatus
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from ...annotation import save_tag_alias
from ...catalog.store import default_global_catalog_dir
from ...contracts.annotation import normalize_namespaced_tag
from ...contracts.design_system import ConceptWorld
from ...contracts.token_export import CodeRecipe


def _resolve_catalog_image_url(
    raw_ref: str,
    card_dirs: list[Path],
    ws_root: Path,
    *,
    thumb_w: int | None = 640,
) -> str:
    if not raw_ref:
        return ""
    if raw_ref.startswith("https://") or raw_ref.startswith("http://"):
        return raw_ref
    p_ref = Path(raw_ref).expanduser()
    if not p_ref.is_absolute() and raw_ref.startswith("cards/"):
        card_name = Path(raw_ref).name
        for cd in card_dirs:
            cand = (cd / card_name).resolve()
            if cand.parent == cd and cand.is_file():
                return f"/api/catalog/cards/{cand.name}"
        return ""
    if not p_ref.is_file():
        return ""
    rp = p_ref.resolve()
    for cd in card_dirs:
        if rp.parent == cd:
            return f"/api/catalog/cards/{rp.name}"
    try:
        rel = rp.relative_to(ws_root)
        suffix = f"&w={thumb_w}" if thumb_w else ""
        return f"/api/catalog/specimen?path={rel.as_posix()}{suffix}"
    except ValueError:
        return ""


def _attach_world_urls(
    w_dict: dict[str, Any] | None,
    card_dirs: list[Path],
    ws_root: Path,
    *,
    thumb_w: int | None = 640,
) -> None:
    if not isinstance(w_dict, dict):
        return
    for field_name, url_key in (("reference_image", "reference_image_url"), ("hero_image", "hero_image_url")):
        u = _resolve_catalog_image_url(str(w_dict.get(field_name) or "").strip(), card_dirs, ws_root, thumb_w=thumb_w)
        if u:
            w_dict[url_key] = u


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    catalog_store = ctx.catalog_store
    store = ctx.store
    asset_index = ctx.asset_index

    if path == "/api/catalog/worlds":
        card_dirs = [d.resolve() for d in catalog_store.card_search_dirs()]
        ws_root = store.root_dir.resolve()
        filtered = catalog_store.filter_worlds(
            mode=query.get("mode", [""])[0].strip() or None,
            lineage=query.get("lineage", [""])[0].strip() or None,
            emotion=query.get("emotion", [""])[0].strip() or None,
            polarity=query.get("polarity", [""])[0].strip() or None,
            topology=query.get("topology", [""])[0].strip() or None,
            lifecycle=query.get("lifecycle", [""])[0].strip() or None,
            q=query.get("q", [""])[0].strip() or None,
        )
        worlds_out = []
        for w in filtered:
            d = w.to_dict()
            _attach_world_urls(d, card_dirs, ws_root, thumb_w=640)
            worlds_out.append(d)
        handler._send_json(
            {
                "worlds": worlds_out,
                "compositions": [c.to_dict() for c in catalog_store.load_compositions()],
                "taxonomy": catalog_store.taxonomy_store().to_dict(),
            }
        )
        return True

    if path == "/api/catalog/taxonomy":
        handler._send_json(catalog_store.taxonomy_store().to_dict())
        return True

    if path == "/api/catalog/recipes":
        family_id = query.get("family", [""])[0].strip()
        world_id = query.get("world", [""])[0].strip()
        recipes = catalog_store.load_recipes(family_id=family_id, world_id=world_id)
        handler._send_json({"recipes": [r.to_dict() for r in recipes], "total": len(recipes)})
        return True

    if path == "/api/catalog/families":
        card_dirs = [d.resolve() for d in catalog_store.card_search_dirs()]
        ws_root = store.root_dir.resolve()
        tree = catalog_store.build_family_tree()
        for fam in tree:
            hu = _resolve_catalog_image_url(str(fam.get("hero_specimen") or ""), card_dirs, ws_root, thumb_w=640)
            if hu:
                fam["hero_specimen_url"] = hu
            for w in fam.get("worlds") or []:
                _attach_world_urls(w, card_dirs, ws_root, thumb_w=640)
        handler._send_json({"families": tree, "total_families": len(tree)})
        return True

    if path == "/api/catalog/gaps":
        if not asset_index.db_path.is_file():
            asset_index.rebuild_all(store.list_runs(include_archived=False))
        pending_cnt = asset_index.list_pending(limit=1)["total_pending"]
        gaps = catalog_store.compute_gaps(pending_review_artifacts=pending_cnt)
        card_dirs = [d.resolve() for d in catalog_store.card_search_dirs()]
        ws_root = store.root_dir.resolve()
        for row in gaps.get("matrix") or []:
            raw_ref = str(row.get("hero_specimen") or "").strip()
            u = _resolve_catalog_image_url(raw_ref, card_dirs, ws_root, thumb_w=640)
            if u:
                row["hero_specimen_url"] = u
        handler._send_json(gaps)
        return True

    if path == "/api/catalog/specimen":
        rel_path = unquote(query.get("path", [""])[0]).strip().lstrip("/")
        if not rel_path or ".." in rel_path:
            handler._send_json({"error": "Specimen not found"}, HTTPStatus.NOT_FOUND)
            return True
        ws_root = store.root_dir.resolve()
        candidate = (ws_root / rel_path).resolve()
        try:
            candidate.relative_to(ws_root)
        except ValueError:
            handler._send_json({"error": "Specimen not found"}, HTTPStatus.NOT_FOUND)
            return True
        if not candidate.is_file():
            handler._send_json({"error": "Specimen not found"}, HTTPStatus.NOT_FOUND)
            return True
        req_w = int(query.get("w", ["0"])[0] or "0")
        if req_w > 0:
            from PIL import Image

            max_w = store.quantize_thumb_width(req_w)
            cache_dir = store.root_dir / "_thumbs" / "specimens"
            cache_dir.mkdir(parents=True, exist_ok=True)
            sig = hashlib.sha1(f"{rel_path}:{candidate.stat().st_mtime_ns}:{max_w}".encode()).hexdigest()[:16]
            etag = f'"{sig}"'
            cached = cache_dir / f"{sig}.webp"
            if cached.is_file():
                handler._send_bytes(
                    cached.read_bytes(),
                    "image/webp",
                    cache_control="public, max-age=86400",
                    etag=etag,
                )
                return True
            with Image.open(candidate) as im:
                im.thumbnail((max_w, max_w * 2), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                im.save(buf, format="WEBP", quality=84, method=4)
                data_bytes = buf.getvalue()
            tmp = cache_dir / f".{sig}.{os.getpid()}.{threading.get_ident()}.tmp"
            try:
                tmp.write_bytes(data_bytes)
                os.replace(tmp, cached)
            except OSError:
                tmp.unlink(missing_ok=True)
            handler._send_bytes(
                data_bytes,
                "image/webp",
                cache_control="public, max-age=86400",
                etag=etag,
            )
            return True
        ctype, _ = mimetypes.guess_type(str(candidate))
        stat = candidate.stat()
        etag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
        handler._send_bytes(
            candidate.read_bytes(),
            ctype or "image/png",
            cache_control="public, max-age=3600",
            etag=etag,
        )
        return True

    if path == "/api/catalog/export":
        scope = query.get("scope", ["global"])[0].strip().lower() or "global"
        if scope not in ("global", "local"):
            handler._send_json({"error": f"无效 scope：{scope}（可选 global / local）"}, HTTPStatus.BAD_REQUEST)
            return True
        tmp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".tar.gz", delete=False) as tf:
                tmp_path = Path(tf.name)
            catalog_store.export_snapshot(tmp_path, scope=scope)
            archive_bytes = tmp_path.read_bytes()
        except (ValueError, OSError, RuntimeError) as exc:
            handler._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)
        handler._send_bytes(
            archive_bytes,
            "application/gzip",
            filename="genimages-catalog-snapshot.tar.gz",
        )
        return True

    if path.startswith("/api/catalog/cards/"):
        card_name = unquote(path[len("/api/catalog/cards/") :]).strip("/")
        if not card_name or "/" in card_name or ".." in card_name:
            handler._send_json({"error": "Card not found"}, HTTPStatus.NOT_FOUND)
            return True
        found_card: Path | None = None
        for cd in catalog_store.card_search_dirs():
            c_file = (cd / card_name).resolve()
            if c_file.parent == cd.resolve() and c_file.is_file():
                found_card = c_file
                break
        if found_card is None:
            handler._send_json({"error": "Card not found"}, HTTPStatus.NOT_FOUND)
            return True
        ctype, _ = mimetypes.guess_type(str(found_card))
        handler._send_bytes(found_card.read_bytes(), ctype or "image/webp")
        return True

    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    catalog_store = ctx.catalog_store
    design_store = ctx.design_store
    store = ctx.store

    if path == "/api/catalog/roll":
        mode = str(body.get("mode", "persuade")).strip()
        seed = body.get("seed")
        challengers = int(body.get("challengers", 1))
        source = str(body.get("source", "hybrid")).strip().lower() or "hybrid"
        register = str(body.get("register", "wide-spectrum")).strip().lower() or "wide-spectrum"
        emotions = [str(e).strip() for e in (body.get("emotions") or []) if str(e).strip()]
        group_name = str(body.get("group", "")).strip()
        product_md = ""
        if group_name:
            bundle = design_store.load_bundle(group_name)
            p = bundle.product
            product_md = (
                f"# Product: {p.title or p.group}\n\n"
                f"## Users\n{p.audience or 'Product builders and designers'}\n\n"
                f"## Core Jobs\n" + "\n".join(f"- {j}" for j in (p.core_jobs or ["Primary user workflow"])) + "\n"
            )
        res = catalog_store.roll(
            mode,
            seed=seed,
            challenger_count=challengers,
            source=source,
            register=register,
            emotions=emotions,
            product_md=product_md,
        )
        payload = res.to_dict()
        card_dirs = [d.resolve() for d in catalog_store.card_search_dirs()]
        ws_root = store.root_dir.resolve()
        _attach_world_urls(payload.get("lead"), card_dirs, ws_root, thumb_w=None)
        _attach_world_urls(payload.get("standing_exit"), card_dirs, ws_root, thumb_w=None)
        for item in payload.get("challengers") or []:
            _attach_world_urls(item, card_dirs, ws_root, thumb_w=None)
        for item in payload.get("upstream_challengers") or []:
            _attach_world_urls(item, card_dirs, ws_root, thumb_w=None)
        handler._send_json(payload)
        return True

    if path == "/api/catalog/synthesize":
        mode = str(body.get("mode", "experience")).strip()
        count = int(body.get("count", 5))
        register = str(body.get("register", "wide-spectrum")).strip().lower() or "wide-spectrum"
        emotions = [str(e).strip() for e in (body.get("emotions") or []) if str(e).strip()]
        seed = body.get("seed")
        synths = catalog_store.synthesize(mode, count=count, register=register, emotions=emotions, seed=seed)
        handler._send_json({"mode": mode, "register": register, "worlds": [w.to_dict() for w in synths]})
        return True

    if path == "/api/catalog/taxonomy":
        axis = str(body.get("axis", "")).strip()
        term = str(body.get("term", "")).strip()
        scope = str(body.get("scope", "global")).strip().lower()
        target_base = catalog_store.global_dir if scope == "global" else catalog_store.custom_dir
        if target_base is None:
            raise ValueError("未配置词表目录")
        axes = catalog_store.taxonomy_store().add_term(target_base / "taxonomy.json", axis, term)
        handler._send_json({"axes": axes}, HTTPStatus.CREATED)
        return True

    if path == "/api/catalog/worlds":
        scope = str(body.get("scope", "local")).strip().lower() or "local"
        world = ConceptWorld.from_dict(body)
        similar = catalog_store.find_similar_worlds(world)
        saved = catalog_store.add_world(world, scope="global" if scope == "global" else "local")
        handler._send_json(
            {"saved_path": str(saved), "world": world.to_dict(), "similar_worlds": similar},
            HTTPStatus.CREATED,
        )
        return True

    if path == "/api/catalog/ingest":
        img_path = str(body.get("image_path") or "").strip()
        if not img_path:
            raise ValueError("缺少 image_path")
        scope = str(body.get("scope", "global")).strip().lower() or "global"
        res = catalog_store.ingest_reference(img_path, body, scope="global" if scope == "global" else "local")
        handler._send_json(res, HTTPStatus.CREATED)
        return True

    if path == "/api/catalog/recipes":
        scope = str(body.get("scope", "global")).strip().lower() or "global"
        recipe = CodeRecipe.from_dict(body)
        saved = catalog_store.add_recipe(recipe, scope="global" if scope == "global" else "local")
        handler._send_json(
            {"saved_path": str(saved), "recipe": recipe.to_dict()},
            HTTPStatus.CREATED,
        )
        return True

    if path == "/api/catalog/tags/alias":
        raw_alias = str(body.get("alias", "")).strip()
        raw_canonical = str(body.get("canonical", "")).strip()
        if not raw_alias or not raw_canonical:
            raise ValueError("缺少 alias 或 canonical")
        scope = str(body.get("scope", "local")).strip().lower() or "local"
        if scope == "global":
            target_base = catalog_store.global_dir or default_global_catalog_dir()
        else:
            target_base = catalog_store.custom_dir
        if target_base is None:
            raise ValueError("未配置标签别名目录")
        aliases = save_tag_alias(target_base, raw_alias, raw_canonical)
        norm_alias = normalize_namespaced_tag(raw_alias, aliases={})
        norm_canonical = normalize_namespaced_tag(raw_canonical, aliases={})
        handler._send_json(
            {
                "alias": norm_alias,
                "canonical": norm_canonical,
                "saved_path": str(target_base / "tag_aliases.json"),
                "aliases": aliases,
            },
            HTTPStatus.CREATED,
        )
        return True

    return False

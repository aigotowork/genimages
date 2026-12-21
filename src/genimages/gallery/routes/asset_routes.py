"""Runs, media, overview, groups, boards, and asset annotation/search REST routes."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...annotation import annotate_run, load_tag_aliases
from ...catalog import default_global_catalog_dir
from ...contracts.models import ArtifactKind, RunManifest, parse_delay_ms
from ...storage.workspace import WorkspaceStore


def _run_version(store: WorkspaceStore, run_id: str) -> str:
    try:
        p = store.run_dir_for(run_id) / "manifest.json"
        return str(p.stat().st_mtime_ns)
    except OSError:
        return "0"


def _run_card_summary(
    manifest: RunManifest,
    version: str = "0",
    matched_artifact_id: str | None = None,
) -> dict[str, Any]:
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
    if matched_artifact_id:
        matched_art = next((a for a in arts if a.id == matched_artifact_id), None)
        if matched_art is not None:
            picked = [matched_art, *[a for a in picked if a is not None and a.id != matched_art.id]][: max(1, len(picked))]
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
        **({"matched_artifact_id": matched_artifact_id} if matched_artifact_id else {}),
    }


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    store = ctx.store
    asset_index = ctx.asset_index
    catalog_store = ctx.catalog_store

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
            indexed_hits = asset_index.matching_run_ids(f_q)
            filtered = [
                r
                for r in filtered
                if (r.run_id in indexed_hits)
                or (f_q in f"{r.title} {r.prompt} {r.context} {r.group} {' '.join(r.tags)}".lower())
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
        handler._send_json({"total": len(items), "items": items})
        return True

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
        matched_by_run: dict[str, list[str]] = {}
        if f_q:
            matched_by_run = asset_index.matching_artifacts_by_run(f_q)
            filtered = [
                r
                for r in filtered
                if (r.run_id in matched_by_run)
                or (f_q in f"{r.title} {r.prompt} {r.context} {r.group} {' '.join(r.tags)}".lower())
            ]
        page = max(1, int(query.get("page", ["1"])[0]))
        limit = max(1, min(200, int(query.get("limit", ["60"])[0])))
        start = (page - 1) * limit
        paged = filtered[start : start + limit]

        handler._send_json(
            {
                "root_dir": str(store.root_dir),
                "runs": [
                    _run_card_summary(
                        m,
                        _run_version(store, m.run_id),
                        matched_artifact_id=(matched_by_run.get(m.run_id) or [None])[0],
                    )
                    for m in paged
                ],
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
        return True

    if path == "/api/groups":
        handler._send_json({"groups": [g.to_dict() for g in store.list_groups()]})
        return True

    if path.startswith("/api/groups/") and path.endswith("/download.zip"):
        gname = unquote(path[len("/api/groups/") : -len("/download.zip")])
        payload = store.build_group_zip(gname)
        handler._send_bytes(payload, "application/zip", filename=f"group-{gname}.zip")
        return True

    if path == "/api/assets/pending":
        if not asset_index.db_path.is_file():
            asset_index.rebuild_all(store.list_runs(include_archived=False))
        res = asset_index.list_pending(
            max_source=query.get("max_source", ["auto-pixel"])[0].strip() or "auto-pixel",
            group=query.get("group", [""])[0].strip(),
            limit=int(query.get("limit", ["30"])[0]),
        )
        handler._send_json(res)
        return True

    if path == "/api/assets/search":
        if not asset_index.db_path.is_file():
            asset_index.rebuild_all(store.list_runs(include_archived=False))
        tags_q = [t for t in query.get("tag", []) if t.strip()]
        res = asset_index.search(
            q=query.get("q", [""])[0].strip(),
            tags=tags_q,
            namespace=query.get("namespace", [""])[0].strip(),
            polarity=query.get("polarity", [""])[0].strip(),
            group=query.get("group", [""])[0].strip(),
            mode=query.get("mode", [""])[0].strip(),
            limit=int(query.get("limit", ["60"])[0]),
        )
        handler._send_json(res)
        return True

    if path in ("/api/assets/tags", "/api/catalog/tags"):
        if not asset_index.db_path.is_file():
            asset_index.rebuild_all(store.list_runs(include_archived=False))
        grouped = asset_index.list_tags(
            namespace=query.get("namespace", [""])[0].strip(),
            limit=int(query.get("limit", ["120"])[0]),
        )
        aliases = load_tag_aliases(store.root_dir, default_global_catalog_dir())
        payload: dict[str, Any] = {"namespaces": grouped, "aliases": aliases}
        gov_flag = query.get("governance", [""])[0].strip().lower()
        if gov_flag in ("1", "true", "yes", "on"):
            min_count = int(query.get("min_count", ["3"])[0] or "3")
            payload["governance"] = asset_index.tag_governance_report(
                min_count=min_count,
                taxonomy=catalog_store.taxonomy_store().load(),
                aliases=aliases,
            )
        handler._send_json(payload)
        return True

    if path == "/api/reviews":
        if not asset_index.db_path.is_file():
            asset_index.rebuild_all(store.list_runs(include_archived=False))
        raw_min = query.get("min_score", [""])[0].strip()
        min_score = int(raw_min) if raw_min else None
        res = asset_index.list_reviews(
            group=query.get("group", [""])[0].strip(),
            decision=query.get("decision", [""])[0].strip(),
            min_score=min_score,
            limit=int(query.get("limit", ["30"])[0] or "30"),
        )
        handler._send_json(res)
        return True

    if path == "/api/boards":
        handler._send_json({"boards": [b.to_dict() for b in store.list_boards()]})
        return True

    if path.startswith("/api/boards/"):
        rest = path[len("/api/boards/") :]
        if rest.endswith("/download.zip"):
            bid = unquote(rest[: -len("/download.zip")])
            payload = store.build_board_zip(bid)
            handler._send_bytes(payload, "application/zip", filename=f"board-{bid}.zip")
            return True
        bid = unquote(rest.strip("/"))
        handler._send_json(store.resolve_board(bid))
        return True

    if path.startswith("/api/runs/"):
        rest = path[len("/api/runs/") :]
        if rest.endswith("/feedback"):
            run_id = unquote(rest[: -len("/feedback")]).strip("/")
            artifact_id = query.get("artifact_id", [""])[0].strip()
            fmt = query.get("format", ["json"])[0].strip().lower()
            pkt = store.build_feedback_packet(run_id, artifact_id, workspace_dir=str(store.root_dir))
            if fmt == "markdown":
                handler._send_bytes(pkt["markdown"].encode("utf-8"), "text/markdown; charset=utf-8")
            else:
                handler._send_json(pkt)
            return True
        if rest.endswith("/download.zip"):
            run_id = unquote(rest[: -len("/download.zip")])
            kinds_param = query.get("kinds", [])
            kinds = set(kinds_param[0].split(",")) if kinds_param and kinds_param[0] else None
            payload = store.build_run_zip(run_id, kinds=kinds)
            handler._send_bytes(payload, "application/zip", filename=f"{run_id}.zip")
            return True
        run_id = unquote(rest.strip("/"))
        run_dir, manifest = store.load_manifest(run_id)
        data = manifest.to_dict()
        data["run_dir"] = str(run_dir)
        data["version"] = _run_version(store, run_id)
        handler._send_json(data)
        return True

    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    store = ctx.store
    pipeline = ctx.pipeline

    if path == "/api/assets/annotations/batch":
        entries = body.get("items") if isinstance(body, dict) and isinstance(body.get("items"), list) else (body if isinstance(body, list) else [])
        if not entries:
            raise ValueError("请提供非空的 items 数组")
        aliases = load_tag_aliases(store.root_dir, default_global_catalog_dir())
        res = store.batch_update_annotations(
            entries,
            aliases=aliases,
            default_source=str(body.get("source", "agent-reviewed") if isinstance(body, dict) else "agent-reviewed"),
            default_actor=str(body.get("actor", "") if isinstance(body, dict) else ""),
            default_force=bool(body.get("force", False)) if isinstance(body, dict) else False,
        )
        handler._send_json(res)
        return True

    if path == "/api/groups":
        group = store.create_group(
            str(body.get("name", "")),
            description=str(body.get("description", "")),
            color=body.get("color"),
        )
        handler._send_json(group.to_dict(), HTTPStatus.CREATED)
        return True

    if path == "/api/boards":
        board = store.create_board(
            str(body.get("name", "")),
            description=str(body.get("description", "")),
            color=body.get("color"),
        )
        handler._send_json(board.to_dict(), HTTPStatus.CREATED)
        return True

    if path.startswith("/api/boards/") and path.endswith("/items"):
        bid = unquote(path[len("/api/boards/") : -len("/items")])
        board = store.add_board_item(
            bid,
            str(body.get("run_id", "")),
            str(body.get("artifact_id", "")),
            note=str(body.get("note", "")),
        )
        handler._send_json(board.to_dict())
        return True

    if path == "/api/runs/batch-group":
        run_ids = body.get("run_ids") or []
        group_name = str(body.get("group", ""))
        updated = [store.update_run_meta(str(rid), group=group_name).run_id for rid in run_ids]
        handler._send_json({"updated": updated, "group": group_name})
        return True

    if path.startswith("/api/runs/") and path.endswith("/annotate"):
        run_id = unquote(path[len("/api/runs/") : -len("/annotate")]).strip("/")
        rdir, manifest = store.load_manifest(run_id)
        aliases = load_tag_aliases(store.root_dir, default_global_catalog_dir())
        updated_count = annotate_run(rdir, manifest, aliases=aliases, force=bool(body.get("force", False)))
        store.save_manifest(rdir, manifest)
        data = manifest.to_dict()
        data["run_dir"] = str(rdir)
        data["version"] = _run_version(store, run_id)
        handler._send_json({"run_id": run_id, "updated_count": updated_count, "manifest": data})
        return True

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
        handler._send_json(data)
        return True

    return False


def handle_patch(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    store = ctx.store

    if path.startswith("/api/runs/") and "/artifacts/" in path and path.endswith("/review"):
        rest = path[len("/api/runs/") : -len("/review")]
        run_part, art_part = rest.split("/artifacts/", 1)
        run_id = unquote(run_part)
        artifact_id = unquote(art_part.strip("/"))
        manifest, art = store.update_artifact_review(
            run_id,
            artifact_id,
            score=body.get("score"),
            clear_score=bool(body.get("clear_score", False)),
            dimensions=body.get("dimensions"),
            decision=body.get("decision"),
            clear_decision=bool(body.get("clear_decision", False)),
            reason_tags=body.get("reason_tags"),
            add_reasons=body.get("add_reasons"),
            summary=body.get("summary"),
            add_comment=body.get("add_comment"),
            toggle_comment_id=body.get("toggle_comment_id"),
            delete_comment_id=body.get("delete_comment_id"),
            world_id=body.get("world_id"),
            sync_catalog=bool(body.get("sync_catalog", True)),
        )
        feedback = store.build_feedback_packet(manifest.run_id, art.id, workspace_dir=str(store.root_dir))
        handler._send_json({"run_id": manifest.run_id, "artifact": art.to_dict(), "feedback": feedback})
        return True

    if path.startswith("/api/runs/") and "/artifacts/" not in path and path.endswith("/review"):
        run_id = unquote(path[len("/api/runs/") : -len("/review")]).strip("/")
        manifest = store.update_run_review(
            run_id,
            score=body.get("score"),
            clear_score=bool(body.get("clear_score", False)),
            decision=body.get("decision"),
            clear_decision=bool(body.get("clear_decision", False)),
            reason_tags=body.get("reason_tags"),
            add_reasons=body.get("add_reasons"),
            summary=body.get("summary"),
            add_comment=body.get("add_comment"),
            toggle_comment_id=body.get("toggle_comment_id"),
            delete_comment_id=body.get("delete_comment_id"),
        )
        feedback = store.build_feedback_packet(manifest.run_id, workspace_dir=str(store.root_dir))
        handler._send_json({"run": manifest.to_dict(), "feedback": feedback})
        return True

    if path.startswith("/api/runs/") and "/artifacts/" in path and path.endswith("/annotation"):
        rest = path[len("/api/runs/") : -len("/annotation")]
        run_part, art_part = rest.split("/artifacts/", 1)
        aliases = load_tag_aliases(store.root_dir, default_global_catalog_dir())
        manifest, art = store.update_artifact_annotation(
            unquote(run_part),
            unquote(art_part.strip("/")),
            visual_summary=body.get("visual_summary"),
            tags=body.get("tags"),
            add_tags=body.get("add_tags"),
            remove_tags=body.get("remove_tags"),
            reuse_hints=body.get("reuse_hints"),
            facets=body.get("facets"),
            source=str(body.get("source", "human-edited")),
            aliases=aliases,
        )
        handler._send_json({"run_id": manifest.run_id, "artifact": art.to_dict()})
        return True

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
        handler._send_json(data)
        return True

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
        handler._send_json(data)
        return True

    if path.startswith("/api/groups/"):
        group_id = unquote(path[len("/api/groups/") :].strip("/"))
        group = store.update_group(
            group_id,
            name=body.get("name"),
            description=body.get("description"),
            color=body.get("color"),
        )
        handler._send_json(group.to_dict())
        return True

    if path.startswith("/api/boards/"):
        board_id = unquote(path[len("/api/boards/") :].strip("/"))
        board = store.update_board(
            board_id,
            name=body.get("name"),
            description=body.get("description"),
            color=body.get("color"),
        )
        handler._send_json(board.to_dict())
        return True

    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    store = ctx.store

    if path.startswith("/api/groups/"):
        group_id = unquote(path[len("/api/groups/") :].strip("/"))
        store.delete_group(group_id)
        handler._send_json({"deleted": group_id})
        return True

    if path.startswith("/api/boards/") and "/items/" in path:
        rest = path[len("/api/boards/") :]
        bid, item_rest = rest.split("/items/", 1)
        run_id, art_id = item_rest.split("/", 1)
        board = store.remove_board_item(unquote(bid), unquote(run_id), unquote(art_id))
        handler._send_json(board.to_dict())
        return True

    if path.startswith("/api/boards/"):
        bid = unquote(path[len("/api/boards/") :].strip("/"))
        store.delete_board(bid)
        handler._send_json({"deleted": bid})
        return True

    if path.startswith("/api/runs/"):
        run_id = unquote(path[len("/api/runs/") :].strip("/"))
        store.delete_run(run_id)
        handler._send_json({"deleted": run_id})
        return True

    return False

"""Product-centric V4 REST routes (`/api/products/*` & `/api/resources/catalog`)."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...contracts.collab import ActorRef, AgentProposal, CollabThread, DesignDecision
from ...storage.product_store import (
    build_hydrated_product_project,
    build_resource_catalog,
    sync_project_to_design_store,
)


def _hydrate(ctx: Any, project: Any) -> dict[str, Any]:
    return build_hydrated_product_project(
        project,
        wstore=ctx.store,
        design_store=ctx.design_store,
        reference_store=ctx.reference_store,
        catalog_store=ctx.catalog_store,
    )


def _require_project(ctx: Any, project_id: str) -> Any:
    proj = ctx.product_store.get_project(
        project_id,
        design_store=ctx.design_store,
        reference_store=ctx.reference_store,
    )
    if proj is None:
        raise FileNotFoundError(f"未找到产品项目：{project_id}")
    return proj


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/resources/catalog":
        provider = (query.get("provider", ["all"])[0] or "all").strip()
        q = (query.get("q", [""])[0] or "").strip()
        limit = int((query.get("limit", ["60"])[0] or "60").strip())
        offset = int((query.get("offset", ["0"])[0] or "0").strip())
        payload = build_resource_catalog(
            wstore=ctx.store,
            reference_store=ctx.reference_store,
            catalog_store=ctx.catalog_store,
            provider=provider,
            q=q,
            limit=limit,
            offset=offset,
        )
        handler._send_json(payload)
        return True

    if path == "/api/products":
        projects = ctx.product_store.list_projects(
            design_store=ctx.design_store,
            reference_store=ctx.reference_store,
        )
        items = []
        for p in projects:
            items.append(
                {
                    "id": p.id,
                    "title": p.title,
                    "tagline": p.tagline,
                    "visual_group": p.visual_group,
                    "live_base_url": p.live_base_url,
                    "screens_count": len(p.nodes),
                    "edges_count": len(p.edges),
                    "moodboard_count": len(p.concept.moodboard),
                    "open_threads": sum(1 for t in p.threads if t.status == "open"),
                    "pending_proposals": sum(1 for prop in p.proposals if prop.status == "pending"),
                    "updated_at": p.updated_at,
                }
            )
        handler._send_json({"total": len(items), "products": items})
        return True

    if path.startswith("/api/products/"):
        rest = path[len("/api/products/") :].strip("/")
        if "/" not in rest and rest:
            pid = unquote(rest)
            proj = _require_project(ctx, pid)
            handler._send_json(_hydrate(ctx, proj))
            return True
    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if path == "/api/products":
        title = str(body.get("title") or "").strip()
        if not title:
            raise ValueError("产品名称 title 不能为空")
        proj = ctx.product_store.create_project(
            title=title,
            tagline=str(body.get("tagline") or "").strip(),
            concept_md=str(body.get("concept_md") or ""),
            project_id=str(body.get("id") or "").strip(),
            visual_group=str(body.get("visual_group") or "").strip(),
            live_base_url=str(body.get("live_base_url") or "").strip(),
        )
        handler._send_json(_hydrate(ctx, proj), HTTPStatus.CREATED)
        return True

    if not path.startswith("/api/products/"):
        return False
    rest = path[len("/api/products/") :].strip("/")
    parts = [unquote(p) for p in rest.split("/")]
    if len(parts) < 2:
        return False
    pid = parts[0]
    action = parts[1]
    proj = _require_project(ctx, pid)

    # POST /api/products/<id>/threads
    if action == "threads" and len(parts) == 2:
        thread = CollabThread.from_dict(body, lenient=False)
        proj.threads.append(thread)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved), HTTPStatus.CREATED)
        return True

    # POST /api/products/<id>/threads/<tid>/messages
    if action == "threads" and len(parts) == 4 and parts[3] == "messages":
        tid = parts[2]
        thread = proj.get_thread(tid)
        if thread is None:
            raise FileNotFoundError(f"未找到讨论线程：{tid}")
        author = ActorRef.from_dict(body.get("author"), lenient=False)
        body_md = str(body.get("body_md") or body.get("body") or "")
        thread.add_message(author, body_md)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved), HTTPStatus.CREATED)
        return True

    # POST /api/products/<id>/decisions
    if action == "decisions" and len(parts) == 2:
        decision = DesignDecision.from_dict(body, lenient=False)
        proj.decisions.append(decision)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved), HTTPStatus.CREATED)
        return True

    # POST /api/products/<id>/proposals
    if action == "proposals" and len(parts) == 2:
        proposal = AgentProposal.from_dict(body, lenient=False)
        proj.proposals.append(proposal)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved), HTTPStatus.CREATED)
        return True

    # POST /api/products/<id>/proposals/<pid>/apply
    if action == "proposals" and len(parts) == 4 and parts[3] == "apply":
        prop_id = parts[2]
        proj.apply_proposal(prop_id)
        saved = ctx.product_store.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, ctx.design_store)
        handler._send_json(_hydrate(ctx, saved))
        return True

    # POST /api/products/<id>/proposals/<pid>/reject
    if action == "proposals" and len(parts) == 4 and parts[3] == "reject":
        prop_id = parts[2]
        proj.reject_proposal(prop_id)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved))
        return True

    return False


def handle_patch(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if not path.startswith("/api/products/"):
        return False
    rest = path[len("/api/products/") :].strip("/")
    parts = [unquote(p) for p in rest.split("/")]
    if len(parts) < 2:
        return False
    pid = parts[0]
    action = parts[1]
    proj = _require_project(ctx, pid)

    if action == "meta" and len(parts) == 2:
        proj.apply_meta_patch(body)
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "concept" and len(parts) == 2:
        proj.apply_concept_patch(body, merge=False)
        saved = ctx.product_store.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, ctx.design_store)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "flow" and len(parts) == 2:
        proj.apply_flow_patch(body)
        saved = ctx.product_store.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, ctx.design_store)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "screens" and len(parts) == 3:
        screen_id = parts[2].strip().lower()
        proj.apply_screen_patch(screen_id, body)
        saved = ctx.product_store.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, ctx.design_store)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "threads" and len(parts) == 3:
        tid = parts[2]
        thread = proj.get_thread(tid)
        if thread is None:
            raise FileNotFoundError(f"未找到讨论线程：{tid}")
        if "status" in body:
            thread.set_status(str(body.get("status") or ""))
        if "title" in body:
            t = str(body.get("title") or "").strip()
            if not t:
                raise ValueError("CollabThread.title 不能为空")
            thread.title = t
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved))
        return True

    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    if path.startswith("/api/products/"):
        rest = path[len("/api/products/") :].strip("/")
        if "/" not in rest and rest:
            pid = unquote(rest)
            removed = ctx.product_store.delete(pid)
            if not removed:
                raise FileNotFoundError(f"未找到产品项目：{pid}")
            handler._send_json({"deleted": pid})
            return True
    return False

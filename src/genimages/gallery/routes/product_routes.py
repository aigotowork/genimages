"""Product-centric V5 Iterative Design Graph REST routes (`/api/products/*` & `/api/resources/catalog`)."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from ...suite.build_pack import build_slice_pack_zip_bytes
from ...suite.product_service import ProductService


def _svc(ctx: Any) -> ProductService:
    svc = getattr(ctx, "product_service", None)
    if svc is not None:
        return svc
    return ProductService(
        ctx.product_store,
        ctx.store,
        ctx.design_store,
        ctx.reference_store,
        ctx.catalog_store,
    )


def _query_expected_rev(handler: Any) -> int | None:
    raw = parse_qs(urlparse(handler.path).query).get("expected_rev", [""])[0].strip()
    return int(raw) if raw else None


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    svc = _svc(ctx)
    if path == "/api/resources/catalog":
        provider = (query.get("provider", ["all"])[0] or "all").strip()
        q = (query.get("q", [""])[0] or "").strip()
        limit = int((query.get("limit", ["60"])[0] or "60").strip())
        offset = int((query.get("offset", ["0"])[0] or "0").strip())
        handler._send_json(svc.resource_catalog(provider=provider, q=q, limit=limit, offset=offset))
        return True

    if path == "/api/products":
        projects = svc.list_projects()
        items = []
        for p in projects:
            items.append(
                {
                    "id": p.id,
                    "title": p.title,
                    "tagline": p.tagline,
                    "visual_group": p.visual_group,
                    "live_base_url": p.live_base_url,
                    "rev": p.rev,
                    "active_iteration_id": p.active_iteration_id,
                    "screens_count": len(p.nodes),
                    "edges_count": len(p.edges),
                    "moodboard_count": len(p.concept.moodboard),
                    "features_count": len(p.feature_space.features),
                    "entities_count": len(p.architecture.entities),
                    "feedbacks_count": len(p.feedbacks),
                    "open_threads": sum(1 for t in p.threads if t.status == "open"),
                    "pending_proposals": sum(1 for prop in p.proposals if prop.status == "pending"),
                    "updated_at": p.updated_at,
                }
            )
        handler._send_json({"total": len(items), "products": items})
        return True

    if path.startswith("/api/products/"):
        rest = path[len("/api/products/") :].strip("/")
        parts = [unquote(p) for p in rest.split("/") if p]
        if len(parts) == 1:
            pid = parts[0]
            view = (query.get("view", ["full"])[0] or "full").strip().lower()
            iteration = (query.get("iteration", [""])[0] or "").strip()
            sections = (query.get("sections", [""])[0] or "").strip()
            handler._send_json(svc.show(pid, view=view, iteration=iteration, sections=sections or None))
            return True
        if len(parts) == 2 and parts[1] == "lint":
            handler._send_json(svc.lint(parts[0]))
            return True
        if len(parts) == 2 and parts[1] == "impact":
            ref = (query.get("ref", [""])[0] or "").strip()
            if not ref:
                raise ValueError("缺少查询参数 ref（例如 feature:<id>、entity:<id>、screen:<id>）")
            handler._send_json(svc.impact(parts[0], ref))
            return True
        if len(parts) == 2 and parts[1] == "context":
            focus = (query.get("focus", [""])[0] or "").strip()
            handler._send_json(svc.get_focused_context(parts[0], focus=focus))
            return True
        if len(parts) == 2 and parts[1] == "verify":
            handler._send_json(svc.verify_project(parts[0]))
            return True
        if len(parts) == 2 and parts[1] == "briefs":
            briefs = svc.list_briefs(parts[0])
            handler._send_json({"product_id": parts[0], "total": len(briefs), "briefs": [b.to_dict() for b in briefs]})
            return True
        if len(parts) == 3 and parts[1] == "export" and parts[2] == "types":
            handler._send_json(svc.export_typescript_types(parts[0]))
            return True
        if len(parts) == 3 and parts[1] == "export" and parts[2] == "build-pack.zip":
            slice_id = (query.get("slice", [""])[0] or "").strip()
            zip_bytes = build_slice_pack_zip_bytes(svc, parts[0], slice_id=slice_id)
            fname = f"{parts[0]}-{slice_id}-build-pack.zip" if slice_id else f"{parts[0]}-build-pack.zip"
            handler._send_bytes(zip_bytes, "application/zip", filename=fname, cache_control="no-store")
            return True
        if len(parts) == 4 and parts[1] == "screens" and parts[3] == "prototype.html":
            proj = svc.get_project(parts[0])
            node = proj.get_node(parts[2])
            if node is None or not node.prototype_html.strip():
                raise FileNotFoundError(f"页面 {parts[2]} 尚未编写活原型 HTML")
            handler._send_bytes(
                node.prototype_html.encode("utf-8"),
                "text/html; charset=utf-8",
                cache_control="no-store",
            )
            return True
        if len(parts) == 4 and parts[1] == "components" and parts[3] == "preview.html":
            proj = svc.get_project(parts[0])
            comp = next((c for c in proj.components if c.component_id == parts[2]), None)
            if comp is None or not comp.preview_html.strip():
                raise FileNotFoundError(f"组件 {parts[2]} 尚未编写活体预览 HTML")
            handler._send_bytes(
                comp.preview_html.encode("utf-8"),
                "text/html; charset=utf-8",
                cache_control="no-store",
            )
            return True
    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    svc = _svc(ctx)
    if path == "/api/products":
        title = str(body.get("title") or "").strip()
        if not title:
            raise ValueError("产品名称 title 不能为空")
        proj = svc.create_project(
            title=title,
            tagline=str(body.get("tagline") or "").strip(),
            concept_md=str(body.get("concept_md") or ""),
            project_id=str(body.get("id") or "").strip(),
            visual_group=str(body.get("visual_group") or "").strip(),
            live_base_url=str(body.get("live_base_url") or "").strip(),
        )
        handler._send_json(svc.hydrate(proj), HTTPStatus.CREATED)
        return True

    if not path.startswith("/api/products/"):
        return False
    rest = path[len("/api/products/") :].strip("/")
    parts = [unquote(p) for p in rest.split("/")]
    if len(parts) < 2:
        return False
    pid = parts[0]
    action = parts[1]
    exp_rev = body.get("expected_rev")

    # ---- Transactional ChangeSet (Intent-Level Agent Primitive) ----
    if action == "changeset" and len(parts) == 2:
        ops = body.get("ops")
        if not isinstance(ops, list) or not ops:
            raise ValueError("changeset 必须提供非空 ops 数组")
        result = svc.propose_changeset(
            pid,
            title=str(body.get("title") or "Agent ChangeSet"),
            rationale_md=str(body.get("rationale_md") or body.get("rationale") or ""),
            ops=ops,
            apply=bool(body.get("apply", False)),
            author_name=str(body.get("author_name") or "Agent"),
            author_kind=str(body.get("author_kind") or "agent"),
            expected_rev=exp_rev,
        )
        status = HTTPStatus.OK if result.get("applied") else HTTPStatus.CREATED
        handler._send_json(result, status)
        return True

    # ---- Screens ----
    if action == "screens" and len(parts) == 2:
        saved, _ = svc.upsert_screen(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    # ---- Components ----
    if action == "components" and len(parts) == 2:
        saved, _ = svc.upsert_component(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    # ---- Asset Briefs ----
    if action == "briefs" and len(parts) == 2:
        saved, brief = svc.create_brief(pid, body, expected_rev=exp_rev)
        handler._send_json(
            {"id": saved.id, "rev": saved.rev, "brief": brief.to_dict(), "product": svc.hydrate(saved)},
            HTTPStatus.CREATED,
        )
        return True

    # ---- Iterations ----
    if action == "iterations" and len(parts) == 2:
        saved, _ = svc.upsert_iteration(
            pid, body, set_active=bool(body.get("set_active")), expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    # ---- Feedbacks ----
    if action == "feedbacks" and len(parts) == 2:
        saved, _ = svc.upsert_feedback(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "feedbacks" and len(parts) == 4 and parts[3] == "promote":
        fb_id = parts[2]
        saved, created_ref = svc.promote_feedback(
            pid,
            fb_id,
            target=str(body.get("target") or "topic"),
            title=str(body.get("title") or ""),
            scope=str(body.get("scope") or "mvp"),
            iteration_id=str(body.get("iteration_id") or ""),
            expected_rev=exp_rev,
        )
        handler._send_json({"product": svc.hydrate(saved), "created_ref": created_ref}, HTTPStatus.CREATED)
        return True

    # ---- Explorations ----
    if action == "explorations" and len(parts) == 2:
        saved, _ = svc.upsert_exploration(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "explorations" and len(parts) == 4 and parts[3] == "decide":
        topic_id = parts[2]
        option_id = str(body.get("option_id") or "").strip()
        if not option_id:
            raise ValueError("decide 必须提供 option_id")
        promote_to_screen_id = str(body.get("promote_to_screen_id") or "").strip()
        saved, decision = svc.decide_exploration(
            pid,
            topic_id,
            option_id,
            rationale_md=str(body.get("rationale_md") or body.get("rationale") or ""),
            actor_name=str(body.get("actor_name") or "Product Lead"),
            actor_kind=str(body.get("actor_kind") or "human"),
            promote_to_screen_id=promote_to_screen_id,
            expected_rev=exp_rev,
        )
        topic = saved.get_exploration(topic_id)
        promo = getattr(decision, "_promotion_info", None) or {}
        handler._send_json(
            {
                "id": saved.id,
                "rev": saved.rev,
                "product": svc.hydrate(saved),
                "topic": topic.to_dict() if topic is not None else None,
                "decision": decision.to_dict(),
                "promoted_screen_id": str(promo.get("promoted_screen_id") or ""),
                "promoted_attachments_count": int(promo.get("promoted_attachments_count") or 0),
            }
        )
        return True

    # ---- Features ----
    if action == "features" and len(parts) == 2:
        saved, _ = svc.upsert_feature(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    # ---- Entities, Rules, Journeys ----
    if action == "entities" and len(parts) == 2:
        saved, _ = svc.upsert_entity(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "rules" and len(parts) == 2:
        saved, _ = svc.upsert_rule(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "journeys" and len(parts) == 2:
        saved, _ = svc.upsert_journey(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    # ---- Collab (Threads, Decisions, Proposals) ----
    if action == "threads" and len(parts) == 2:
        saved, _ = svc.add_thread(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "threads" and len(parts) == 4 and parts[3] == "messages":
        tid = parts[2]
        body_md = str(body.get("body_md") or body.get("body") or "")
        saved, _ = svc.reply_thread(pid, tid, author=body.get("author"), body_md=body_md, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "decisions" and len(parts) == 2:
        saved, _ = svc.add_decision(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "proposals" and len(parts) == 2:
        saved, _ = svc.add_proposal(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved), HTTPStatus.CREATED)
        return True

    if action == "proposals" and len(parts) == 4 and parts[3] == "apply":
        saved, _ = svc.apply_proposal(pid, parts[2], expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "proposals" and len(parts) == 4 and parts[3] == "reject":
        saved, _ = svc.reject_proposal(pid, parts[2], expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    return False


def handle_patch(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    svc = _svc(ctx)
    if not path.startswith("/api/products/"):
        return False
    rest = path[len("/api/products/") :].strip("/")
    parts = [unquote(p) for p in rest.split("/")]
    if len(parts) < 2:
        return False
    pid = parts[0]
    action = parts[1]
    exp_rev = body.get("expected_rev")

    if action == "meta" and len(parts) == 2:
        saved = svc.patch_meta(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "concept" and len(parts) == 2:
        saved, _ = svc.patch_concept(pid, body, merge=False, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "flow" and len(parts) == 2:
        saved = svc.patch_flow(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "screens" and len(parts) == 3:
        screen_id = parts[2].strip().lower()
        saved, _ = svc.patch_screen(pid, screen_id, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Components ----
    if action == "components" and len(parts) == 3:
        saved, _ = svc.upsert_component(
            pid, body, component_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Asset Briefs ----
    if action == "briefs" and len(parts) == 3:
        saved, brief = svc.patch_brief(pid, parts[2], body, expected_rev=exp_rev)
        handler._send_json({"id": saved.id, "rev": saved.rev, "brief": brief.to_dict(), "product": svc.hydrate(saved)})
        return True

    # ---- Iterations ----
    if action == "iterations" and len(parts) == 3:
        saved, _ = svc.upsert_iteration(
            pid,
            body,
            iteration_id=parts[2],
            set_active=bool(body.get("set_active")),
            require_existing=True,
            expected_rev=exp_rev,
        )
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Feedbacks ----
    if action == "feedbacks" and len(parts) == 3:
        saved, _ = svc.upsert_feedback(
            pid, body, feedback_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Explorations ----
    if action == "explorations" and len(parts) == 3:
        saved, _ = svc.upsert_exploration(
            pid, body, topic_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Features (bulk & single) ----
    if action == "features" and len(parts) == 2:
        saved, _ = svc.patch_features(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "features" and len(parts) == 3:
        saved, _ = svc.upsert_feature(
            pid, body, feature_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Entities, Rules, Journeys & Architecture ----
    if action == "entities" and len(parts) == 3:
        saved, _ = svc.upsert_entity(
            pid, body, entity_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "rules" and len(parts) == 3:
        saved, _ = svc.upsert_rule(
            pid, body, rule_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "journeys" and len(parts) == 3:
        saved, _ = svc.upsert_journey(
            pid, body, journey_id=parts[2], require_existing=True, expected_rev=exp_rev
        )
        handler._send_json(svc.hydrate(saved))
        return True

    if action == "architecture" and len(parts) == 2:
        saved, _ = svc.patch_architecture(pid, body, expected_rev=exp_rev)
        handler._send_json(svc.hydrate(saved))
        return True

    # ---- Threads ----
    if action == "threads" and len(parts) == 3:
        saved, _ = svc.toggle_thread(
            pid,
            parts[2],
            status=body.get("status") if "status" in body else None,
            title=body.get("title") if "title" in body else None,
            expected_rev=exp_rev,
        )
        handler._send_json(svc.hydrate(saved))
        return True

    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    svc = _svc(ctx)
    if not path.startswith("/api/products/"):
        return False
    rest = path[len("/api/products/") :].strip("/")
    parts = [unquote(p) for p in rest.split("/") if p]
    if len(parts) == 1:
        pid = parts[0]
        svc.delete_project(pid)
        handler._send_json({"deleted": pid})
        return True
    if len(parts) == 3:
        pid, action, item_id = parts[0], parts[1], parts[2]
        exp_rev = _query_expected_rev(handler)
        if action == "screens":
            saved = svc.delete_screen(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "components":
            saved = svc.delete_component(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "briefs":
            saved = svc.delete_brief(pid, item_id, expected_rev=exp_rev)
            handler._send_json({"id": saved.id, "rev": saved.rev, "deleted": item_id, "product": svc.hydrate(saved)})
            return True
        if action == "iterations":
            saved = svc.delete_iteration(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "feedbacks":
            saved = svc.delete_feedback(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "explorations":
            saved = svc.delete_exploration(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "features":
            saved = svc.delete_feature(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "entities":
            saved = svc.delete_entity(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "rules":
            saved = svc.delete_rule(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
        if action == "journeys":
            saved = svc.delete_journey(pid, item_id, expected_rev=exp_rev)
            handler._send_json(svc.hydrate(saved))
            return True
    return False

"""Product-centric V3.2 REST routes (`/api/products/*` & `/api/resources/catalog`)."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any
from urllib.parse import unquote

from ...contracts.product_project import (
    ComponentSpec,
    ConceptSpace,
    FlowEdge,
    ScreenNode,
    _parse_resource_refs,
)
from ...contracts.product_workbench import WireframeBlock, validate_safe_url
from ...storage.product_store import build_hydrated_product_project, build_resource_catalog


def _hydrate(ctx: Any, project: Any) -> dict[str, Any]:
    return build_hydrated_product_project(
        project,
        wstore=ctx.store,
        design_store=ctx.design_store,
        reference_store=ctx.reference_store,
        catalog_store=ctx.catalog_store,
    )


def _require_project(ctx: Any, project_id: str) -> Any:
    # Ensure legacy PRD bundles are migrated before lookup
    proj = ctx.product_store.load_raw(project_id)
    if proj is None:
        ctx.product_store.list_projects(design_store=ctx.design_store, reference_store=ctx.reference_store)
        proj = ctx.product_store.load_raw(project_id)
    if proj is None:
        raise FileNotFoundError(f"未找到产品项目：{project_id}")
    return proj


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/resources/catalog":
        provider = (query.get("provider", ["all"])[0] or "all").strip()
        q = (query.get("q", [""])[0] or "").strip()
        payload = build_resource_catalog(
            wstore=ctx.store,
            reference_store=ctx.reference_store,
            catalog_store=ctx.catalog_store,
            provider=provider,
            q=q,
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
            project_id=str(body.get("id") or "").strip(),
            visual_group=str(body.get("visual_group") or "").strip(),
            live_base_url=str(body.get("live_base_url") or "").strip(),
        )
        handler._send_json(_hydrate(ctx, proj), HTTPStatus.CREATED)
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
        if "title" in body:
            t = str(body.get("title") or "").strip()
            if not t:
                raise ValueError("产品名称 title 不能为空")
            proj.title = t
        if "tagline" in body:
            proj.tagline = str(body.get("tagline") or "").strip()
        if "visual_group" in body:
            proj.visual_group = str(body.get("visual_group") or "").strip()
        if "live_base_url" in body:
            raw_url = str(body.get("live_base_url") or "").strip()
            if raw_url:
                validate_safe_url(raw_url, field_name="live_base_url", allow_local_media=False)
            proj.live_base_url = raw_url
        if "ux_scene_graph_path" in body:
            proj.ux_scene_graph_path = str(body.get("ux_scene_graph_path") or "").strip()
        if "components" in body:
            raw_comps = body.get("components")
            if not isinstance(raw_comps, list):
                raise ValueError("components 必须是数组")
            proj.components = [ComponentSpec.from_dict(c) for c in raw_comps if isinstance(c, dict)]
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "concept" and len(parts) == 2:
        concept = ConceptSpace.from_dict(body, lenient=False)
        proj.concept = concept
        saved = ctx.product_store.save(proj)
        if saved.visual_group:
            try:
                ctx.design_store.save_brief(saved.visual_group, concept.to_brief())
            except Exception:
                pass
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "flow" and len(parts) == 2:
        # Supports full nodes/edges replacement OR targeted node_positions / add_node / add_edge / remove
        if "nodes" in body:
            raw_nodes = body.get("nodes")
            if not isinstance(raw_nodes, list):
                raise ValueError("nodes 必须是数组")
            proj.nodes = [ScreenNode.from_dict(n, lenient=False) for n in raw_nodes]
        if "edges" in body:
            raw_edges = body.get("edges")
            if not isinstance(raw_edges, list):
                raise ValueError("edges 必须是数组")
            proj.edges = [FlowEdge.from_dict(e, lenient=False) for e in raw_edges]
        if isinstance(body.get("node_positions"), dict):
            pos_map = body["node_positions"]
            for node in proj.nodes:
                if node.screen_id in pos_map and isinstance(pos_map[node.screen_id], dict):
                    pt = pos_map[node.screen_id]
                    if "x" in pt:
                        node.x = float(pt["x"])
                    if "y" in pt:
                        node.y = float(pt["y"])
        if isinstance(body.get("add_node"), dict):
            new_node = ScreenNode.from_dict(body["add_node"], lenient=False)
            if proj.get_node(new_node.screen_id) is not None:
                raise ValueError(f"页面已存在：{new_node.screen_id}")
            proj.nodes.append(new_node)
        if body.get("remove_node_id"):
            rid = str(body["remove_node_id"]).strip().lower()
            proj.nodes = [n for n in proj.nodes if n.screen_id != rid]
            proj.edges = [e for e in proj.edges if e.from_screen != rid and e.to_screen != rid]
        if isinstance(body.get("add_edge"), dict):
            new_edge = FlowEdge.from_dict(body["add_edge"], lenient=False)
            proj.edges.append(new_edge)
        if body.get("remove_edge_id"):
            eid = str(body["remove_edge_id"]).strip()
            proj.edges = [e for e in proj.edges if e.edge_id != eid]
        saved = ctx.product_store.save(proj)
        handler._send_json(_hydrate(ctx, saved))
        return True

    if action == "screens" and len(parts) == 3:
        screen_id = parts[2].strip().lower()
        node = proj.get_node(screen_id)
        if node is None:
            raise FileNotFoundError(f"产品 {pid} 中未找到页面：{screen_id}")
        if "title" in body:
            t = str(body.get("title") or "").strip()
            if not t:
                raise ValueError("页面标题不能为空")
            node.title = t
        if "route" in body:
            node.route = str(body.get("route") or "/").strip() or "/"
        if "role" in body:
            node.role = str(body.get("role") or "companion").strip().lower()
        if "summary" in body:
            node.summary = str(body.get("summary") or "").strip()
        if "user_goal" in body:
            node.user_goal = str(body.get("user_goal") or "").strip()
        if "live_path" in body:
            node.live_path = str(body.get("live_path") or "").strip()
        if "states" in body and isinstance(body["states"], list):
            node.states = [str(s).strip() for s in body["states"] if str(s).strip()] or ["default"]
        if "key_blocks" in body and isinstance(body["key_blocks"], list):
            node.key_blocks = [str(b).strip() for b in body["key_blocks"] if str(b).strip()]
        if "wireframe" in body or "wireframe_blocks" in body:
            raw_wf = body.get("wireframe") if "wireframe" in body else body.get("wireframe_blocks")
            if not isinstance(raw_wf, list):
                raise ValueError("wireframe 必须是数组")
            blocks = [WireframeBlock.from_dict(item, lenient=False) for item in raw_wf]
            node.wireframe = blocks
            if proj.visual_group:
                try:
                    ctx.design_store.save_screen_wireframe(proj.visual_group, node.screen_id, blocks)
                except Exception:
                    pass
        if "bound_assets" in body:
            node.bound_assets = _parse_resource_refs(body.get("bound_assets"))
        if "bound_components" in body:
            node.bound_components = _parse_resource_refs(body.get("bound_components"))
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

"""Design system and visual contract REST routes for GalleryServer."""

from __future__ import annotations

from http import HTTPStatus
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from ...contracts.design_system import DesignSystemSpec, ProductProfile, VisualBinding
from ...contracts.prd import ProductPRD
from ...contracts.product_workbench import ProductBrief, WireframeBlock
from ...contracts.token_export import export_design_tokens
from ...suite import audit_suite_consistency, build_product_workspace, plan_suite


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    design_store = ctx.design_store
    if path == "/api/design":
        handler._send_json(
            {
                "groups": [
                    {**b.to_dict(), "ssot_product_id": design_store.find_linked_product_id(b.group)}
                    for b in design_store.list_bundles()
                ]
            }
        )
        return True
    if path.startswith("/api/design/"):
        rest = path[len("/api/design/") :]
        if rest.endswith("/workspace"):
            group_name = unquote(rest[: -len("/workspace")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            handler._send_json(
                build_product_workspace(bundle, ctx.store, reference_store=getattr(ctx, "reference_store", None))
            )
            return True
        if rest.endswith("/design.md"):
            group_name = unquote(rest[: -len("/design.md")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            handler._send_bytes(
                bundle.design_system.project_design_md().encode("utf-8"),
                "text/markdown; charset=utf-8",
            )
            return True
        if rest.endswith("/prd.md"):
            group_name = unquote(rest[: -len("/prd.md")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            md_text = (
                bundle.prd.project_markdown()
                if bundle.prd is not None
                else f"# Product PRD — {group_name}\n\n(Not configured)\n"
            )
            handler._send_bytes(md_text.encode("utf-8"), "text/markdown; charset=utf-8")
            return True
        if rest.endswith("/prd"):
            group_name = unquote(rest[: -len("/prd")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            handler._send_json(bundle.prd.to_dict() if bundle.prd is not None else None)
            return True
        if rest.endswith("/suite/audit"):
            group_name = unquote(rest[: -len("/suite/audit")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            report = audit_suite_consistency(bundle, ctx.store.root_dir)
            handler._send_json(report.to_dict())
            return True
        if rest.endswith("/tokens"):
            group_name = unquote(rest[: -len("/tokens")]).strip("/")
            bundle = design_store.load_bundle(group_name)
            fmt = (query.get("format", ["css"])[0] or "css").strip().lower()
            content = export_design_tokens(bundle.design_system, fmt=fmt)
            raw_flag = (query.get("raw", ["0"])[0] or "0").strip().lower() in ("1", "true", "yes")
            if raw_flag:
                ctype = "application/json; charset=utf-8" if fmt == "w3c-json" else "text/css; charset=utf-8"
                handler._send_bytes(content.encode("utf-8"), ctype)
            else:
                handler._send_json({"group": group_name, "format": fmt, "content": content})
            return True
        group_name = unquote(rest.strip("/"))
        payload = design_store.load_bundle(group_name).to_dict()
        payload["ssot_product_id"] = design_store.find_linked_product_id(group_name)
        handler._send_json(payload)
        return True
    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    design_store = ctx.design_store
    if path.startswith("/api/design/") and "/screens/" in path and path.endswith("/revisions"):
        rest = path[len("/api/design/") : -len("/revisions")]
        group_part, screen_part = rest.split("/screens/", 1)
        group_name = unquote(group_part).strip("/")
        screen_id = unquote(screen_part).strip("/")
        bundle, rev = design_store.append_screen_revision(
            group_name,
            screen_id,
            str(body.get("platform") or "web"),
            str(body.get("state") or "default"),
            run_id=str(body.get("run_id") or ""),
            artifact_id=str(body.get("artifact_id") or ""),
            path=str(body.get("path") or ""),
            adopt=bool(body.get("adopt", False)),
            notes=str(body.get("notes") or ""),
            auto_bind_contract=bool(body.get("auto_bind_contract", True)),
        )
        workspace = build_product_workspace(
            bundle, ctx.store, reference_store=getattr(ctx, "reference_store", None)
        )
        handler._send_json({"revision": rev.to_dict(), "workspace": workspace}, HTTPStatus.CREATED)
        return True
    if path.startswith("/api/design/") and "/screens/" in path and path.endswith("/adopt"):
        rest = path[len("/api/design/") : -len("/adopt")]
        group_part, screen_part = rest.split("/screens/", 1)
        group_name = unquote(group_part).strip("/")
        screen_id = unquote(screen_part).strip("/")
        rev_id = str(body.get("revision_id") or body.get("revision") or "").strip()
        if not rev_id:
            raise ValueError("revision_id 不能为空")
        try:
            bundle, rev = design_store.adopt_screen_revision(
                group_name,
                screen_id,
                str(body.get("platform") or "web"),
                str(body.get("state") or "default"),
                rev_id,
            )
        except KeyError as exc:
            raise FileNotFoundError(str(exc)) from exc
        linked_pid = design_store.find_linked_product_id(group_name)
        if linked_pid and hasattr(ctx, "product_service"):
            try:
                ctx.product_service._mutate(
                    linked_pid,
                    lambda p: p.reconcile_brief_on_artifact(
                        brief_id=str(body.get("brief_id") or ""),
                        screen_id=screen_id,
                        gen_run_id=rev.run_id,
                        artifact_id=rev.artifact_id,
                        promoted_to_screen_id=screen_id,
                        target_status="adopted",
                    ),
                )
            except Exception:
                pass
        workspace = build_product_workspace(
            bundle, ctx.store, reference_store=getattr(ctx, "reference_store", None)
        )
        handler._send_json({"revision": rev.to_dict(), "workspace": workspace}, HTTPStatus.OK)
        return True
    if path.startswith("/api/design/") and path.endswith("/explore"):
        group_name = unquote(path[len("/api/design/") : -len("/explore")]).strip("/")
        bundle = design_store.load_bundle(group_name)
        p = bundle.product
        worlds_raw = body.get("worlds") if isinstance(body.get("worlds"), list) else []
        variant_entries: list[dict[str, Any]] = []
        for w in worlds_raw[:5]:
            if not isinstance(w, dict):
                continue
            w_name = str(w.get("name") or w.get("id") or "Direction")
            w_form = str(w.get("form") or "")
            w_pal = str((w.get("grammar") or {}).get("palette_material") or "")
            w_spark = str(w.get("spark") or "")
            spark_part = f" Creative spark: {w_spark}." if w_spark else ""
            ref_path = str(w.get("reference_image") or "").strip()
            vrefs = [ref_path] if (ref_path and Path(ref_path).is_file()) else []
            variant_entries.append(
                {
                    "name": w_name,
                    "desc": f"{w_form}. {w_pal}.{spark_part}".strip(),
                    "refs": vrefs,
                    "inspiration_only": True,
                }
            )
        if not variant_entries:
            raise ValueError("请至少提供一个探索视觉世界方向")
        jobs_text = "; ".join(p.core_jobs[:3]) if p.core_jobs else "clear primary user workflow"
        base_prompt = str(body.get("prompt") or "").strip() or (
            f"High-craft {p.platform} interface exploration for {p.title or group_name} "
            f"({p.surface_mode.value} surface, audience: {p.audience or 'discerning users'}). "
            f"Core jobs: {jobs_text}. Explore bold, distinctive visual art direction with generous breathing room and zero generic template tropes."
        )
        task = ctx.task_manager.submit(
            {
                "mode": "app_proto",
                "prompt": base_prompt,
                "group": group_name,
                "title": f"explore-{group_name}",
                "aspect_ratio": str(body.get("aspect_ratio") or ("16:9" if p.platform in {"web", "desktop"} else "9:16")),
                "options": {
                    "one_image_per_screen": True,
                    "platform": p.platform,
                    "aesthetic": "custom",
                    "screens": [f"{p.title or group_name} Primary Surface"],
                    "style_variants": variant_entries,
                },
            }
        )
        handler._send_json(task.to_dict(), HTTPStatus.ACCEPTED)
        return True
    if path.startswith("/api/design/") and path.endswith("/bindings"):
        group_name = unquote(path[len("/api/design/") : -len("/bindings")]).strip("/")
        binding = VisualBinding.from_dict(body)
        bundle = design_store.upsert_binding(group_name, binding)
        handler._send_json(bundle.visual_contract.to_dict(), HTTPStatus.CREATED)
        return True
    if path.startswith("/api/design/") and path.endswith("/suite/plan"):
        group_name = unquote(path[len("/api/design/") : -len("/suite/plan")]).strip("/")
        bundle = design_store.load_bundle(group_name)
        raw_platforms = body.get("platforms")
        if isinstance(raw_platforms, str):
            platforms = [p.strip() for p in raw_platforms.split(",") if p.strip()]
        elif isinstance(raw_platforms, list):
            platforms = [str(p).strip() for p in raw_platforms if str(p).strip()]
        else:
            plat_single = str(body.get("platform") or "").strip()
            platforms = [plat_single] if plat_single else None
        raw_screens = body.get("screen_ids") or body.get("screens")
        if isinstance(raw_screens, str):
            screen_ids = [s.strip() for s in raw_screens.split(",") if s.strip()]
        elif isinstance(raw_screens, list):
            screen_ids = [str(s).strip() for s in raw_screens if str(s).strip()]
        else:
            screen_ids = None
        plan = plan_suite(
            bundle,
            ctx.store.root_dir,
            platforms=platforms,
            screen_ids=screen_ids,
            only_missing=bool(body.get("only_missing", False)),
        )
        handler._send_json(plan.to_dict())
        return True
    if path.startswith("/api/design/") and path.endswith("/suite/run"):
        group_name = unquote(path[len("/api/design/") : -len("/suite/run")]).strip("/")
        bundle = design_store.load_bundle(group_name)
        raw_platforms = body.get("platforms")
        if isinstance(raw_platforms, str):
            platforms = [p.strip() for p in raw_platforms.split(",") if p.strip()]
        elif isinstance(raw_platforms, list):
            platforms = [str(p).strip() for p in raw_platforms if str(p).strip()]
        else:
            plat_single = str(body.get("platform") or "").strip()
            platforms = [plat_single] if plat_single else None
        raw_screens = body.get("screen_ids") or body.get("screens")
        if isinstance(raw_screens, str):
            screen_ids = [s.strip() for s in raw_screens.split(",") if s.strip()]
        elif isinstance(raw_screens, list):
            screen_ids = [str(s).strip() for s in raw_screens if str(s).strip()]
        else:
            screen_ids = None
        only_missing = bool(body.get("only_missing", True))
        dry_run = bool(body.get("dry_run", False))
        plan = plan_suite(
            bundle,
            ctx.store.root_dir,
            platforms=platforms,
            screen_ids=screen_ids,
            only_missing=only_missing,
        )
        if dry_run:
            handler._send_json({"dry_run": True, "plan": plan.to_dict()})
            return True
        pending_jobs = [j for j in plan.jobs if j.status == "pending"] if only_missing else list(plan.jobs)
        if not pending_jobs:
            handler._send_json({"dry_run": False, "plan": plan.to_dict(), "tasks": []})
            return True
        grouped: dict[tuple[str, str], list[Any]] = {}
        for j in pending_jobs:
            grouped.setdefault((j.platform, j.aspect_ratio), []).append(j)
        tasks_out: list[dict[str, Any]] = []
        for (plat, ratio), gjobs in grouped.items():
            options: dict[str, Any] = {
                "one_image_per_screen": True,
                "platform": plat,
                "aesthetic": "custom",
                "screens": [
                    {"id": f"{j.screen_id}-{j.state}", "title": f"{j.title} ({j.state})", "desc": j.prompt}
                    for j in gjobs
                ],
            }
            if plan.anchor_refs:
                options["style_ref"] = list(plan.anchor_refs)
            task = ctx.task_manager.submit(
                {
                    "mode": "app_proto",
                    "prompt": f"Multi-screen 4K product suite for {group_name} ({plat}). {bundle.design_system.to_prompt_context()}".strip(),
                    "group": group_name,
                    "title": f"suite-{group_name}-{plat}",
                    "image_size": "4K",
                    "aspect_ratio": ratio,
                    "options": options,
                }
            )
            tasks_out.append(task.to_dict())
        handler._send_json({"dry_run": False, "plan": plan.to_dict(), "tasks": tasks_out}, HTTPStatus.ACCEPTED)
        return True
    return False


def handle_patch(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    design_store = ctx.design_store
    if path.startswith("/api/design/") and path.endswith("/product"):
        group_name = unquote(path[len("/api/design/") : -len("/product")]).strip("/")
        payload = dict(body)
        payload["group"] = group_name
        bundle = design_store.save_product(ProductProfile.from_dict(payload))
        handler._send_json(bundle.to_dict())
        return True
    if path.startswith("/api/design/") and path.endswith("/system"):
        group_name = unquote(path[len("/api/design/") : -len("/system")]).strip("/")
        payload = dict(body)
        payload["group"] = group_name
        bundle = design_store.save_design_system(DesignSystemSpec.from_dict(payload))
        handler._send_json(bundle.to_dict())
        return True
    if path.startswith("/api/design/") and path.endswith("/brief"):
        group_name = unquote(path[len("/api/design/") : -len("/brief")]).strip("/")
        brief = ProductBrief.from_dict(body)
        if brief is None:
            raise ValueError("brief 请求体不能为空")
        bundle = design_store.save_brief(group_name, brief)
        handler._send_json(
            build_product_workspace(bundle, ctx.store, reference_store=getattr(ctx, "reference_store", None))
        )
        return True
    if path.startswith("/api/design/") and "/screens/" in path and path.endswith("/wireframe"):
        rest = path[len("/api/design/") : -len("/wireframe")]
        group_part, screen_part = rest.split("/screens/", 1)
        group_name = unquote(group_part).strip("/")
        screen_id = unquote(screen_part).strip("/")
        if "blocks" not in body or not isinstance(body.get("blocks"), list):
            raise ValueError("wireframe 请求体必须包含 blocks 数组")
        blocks = [WireframeBlock.from_dict(b) for b in body["blocks"]]
        bundle = design_store.save_screen_wireframe(group_name, screen_id, blocks)
        handler._send_json(
            build_product_workspace(bundle, ctx.store, reference_store=getattr(ctx, "reference_store", None))
        )
        return True
    if path.startswith("/api/design/") and path.endswith("/prd"):
        group_name = unquote(path[len("/api/design/") : -len("/prd")]).strip("/")
        payload = dict(body)
        payload["group"] = group_name
        prd = ProductPRD.from_dict(payload)
        if prd is None:
            raise ValueError("PRD 请求体不能为空")
        bundle = design_store.save_prd(prd)
        handler._send_json(bundle.to_dict())
        return True
    return False


def handle_delete(handler: Any, ctx: Any, path: str) -> bool:
    if path.startswith("/api/design/") and "/bindings/" in path:
        rest = path[len("/api/design/") :]
        group_part, bid_part = rest.split("/bindings/", 1)
        bundle, removed = ctx.design_store.remove_binding(
            unquote(group_part).strip("/"),
            unquote(bid_part).strip("/"),
        )
        handler._send_json({"removed": removed, "visual_contract": bundle.visual_contract.to_dict()})
        return True
    return False

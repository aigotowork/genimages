"""CLI handlers for `product` subcommand (V4 · ADR-016 / ADR-015 / ADR-012)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ..catalog import StyleCatalogStore
from ..contracts.collab import ActorRef, AgentProposal, CollabThread, DesignDecision
from ..contracts.models import parse_json_arg
from ..contracts.product_workbench import ProductBrief, WireframeBlock
from ..storage.design_store import DesignSystemStore
from ..storage.product_store import (
    ProductProjectStore,
    build_hydrated_product_project,
    sync_project_to_design_store,
)
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from ..suite import build_product_workspace


def _resolve_project_id(args: argparse.Namespace) -> str:
    pid = str(getattr(args, "project_id", "") or getattr(args, "project_id_opt", "") or "").strip()
    if not pid:
        raise ValueError("必须提供 project_id（位置参数或 --id）")
    return pid


def _require_project(
    pstore: ProductProjectStore,
    dstore: DesignSystemStore,
    rstore: ReferenceStore,
    project_id: str,
):
    proj = pstore.get_project(project_id, design_store=dstore, reference_store=rstore)
    if proj is None:
        raise FileNotFoundError(f"未找到产品项目：{project_id}")
    return proj


def handle_product(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    pstore = ProductProjectStore(args.dir)
    wstore = WorkspaceStore(args.dir)
    rstore = ReferenceStore(args.dir)
    cstore = StyleCatalogStore(wstore.root_dir / "_catalog")
    action = args.product_action or "list"

    if action == "list":
        projects = pstore.list_projects(design_store=dstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "total": len(projects),
                    "products": [
                        {
                            "id": p.id,
                            "title": p.title,
                            "tagline": p.tagline,
                            "visual_group": p.visual_group,
                            "live_base_url": p.live_base_url,
                            "screens_count": len(p.nodes),
                        }
                        for p in projects
                    ],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "create":
        proj = pstore.create_project(
            title=args.title,
            tagline=getattr(args, "tagline", "") or "",
            concept_md=getattr(args, "concept_md", "") or "",
            project_id=getattr(args, "project_id", "") or "",
            visual_group=getattr(args, "visual_group", "") or "",
            live_base_url=getattr(args, "live_base_url", "") or "",
        )
        hydrated = build_hydrated_product_project(
            proj, wstore=wstore, design_store=dstore, reference_store=rstore, catalog_store=cstore
        )
        print(json.dumps(hydrated, ensure_ascii=False, indent=2))
        return 0

    if action == "show":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        hydrated = build_hydrated_product_project(
            proj, wstore=wstore, design_store=dstore, reference_store=rstore, catalog_store=cstore
        )
        print(json.dumps(hydrated, ensure_ascii=False, indent=2))
        return 0

    if action == "set-concept":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        raw = parse_json_arg(args.payload, "--json")
        proj.apply_concept_patch(raw, merge=False)
        saved = pstore.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, dstore)
        print(json.dumps({"id": saved.id, "concept": saved.concept.to_dict()}, ensure_ascii=False, indent=2))
        return 0

    if action == "set-flow":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        raw = parse_json_arg(args.payload, "--json")
        proj.apply_flow_patch(raw)
        saved = pstore.save(proj)
        if saved.visual_group:
            sync_project_to_design_store(saved, dstore)
        print(
            json.dumps(
                {
                    "id": saved.id,
                    "screens_count": len(saved.nodes),
                    "edges_count": len(saved.edges),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "thread":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        if getattr(args, "reply_tid", ""):
            tid = str(args.reply_tid).strip()
            thread = proj.get_thread(tid)
            if thread is None:
                raise FileNotFoundError(f"未找到讨论线程：{tid}")
            author = ActorRef(kind=args.author_kind, name=args.author)
            thread.add_message(author, str(args.body or ""))
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "thread": thread.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        if getattr(args, "resolve_tid", ""):
            tid = str(args.resolve_tid).strip()
            thread = proj.get_thread(tid)
            if thread is None:
                raise FileNotFoundError(f"未找到讨论线程：{tid}")
            thread.set_status(str(getattr(args, "status", "resolved") or "resolved"))
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "thread": thread.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            if getattr(args, "payload", None):
                raw = parse_json_arg(args.payload, "--json")
            else:
                raw = {
                    "title": args.title,
                    "target_ref": args.target_ref,
                    "kind": args.kind,
                    "body_md": args.body,
                    "author": {"kind": args.author_kind, "name": args.author},
                }
            thread = CollabThread.from_dict(raw, lenient=False)
            proj.threads.append(thread)
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "thread": thread.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        print(json.dumps({"id": proj.id, "threads": [t.to_dict() for t in proj.threads]}, ensure_ascii=False, indent=2))
        return 0

    if action == "decision":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        if getattr(args, "add", False) or getattr(args, "payload", None):
            if getattr(args, "payload", None):
                raw = parse_json_arg(args.payload, "--json")
            else:
                raw = {
                    "title": args.title,
                    "status": args.status,
                    "rationale_md": args.rationale,
                    "affected_refs": list(args.affected or []),
                    "created_by": {"kind": args.author_kind, "name": args.author},
                }
            dec = DesignDecision.from_dict(raw, lenient=False)
            proj.decisions.append(dec)
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "decision": dec.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        print(json.dumps({"id": proj.id, "decisions": [d.to_dict() for d in proj.decisions]}, ensure_ascii=False, indent=2))
        return 0

    if action == "proposal":
        pid = _resolve_project_id(args)
        proj = _require_project(pstore, dstore, rstore, pid)
        if getattr(args, "apply_pid", ""):
            prop = proj.apply_proposal(str(args.apply_pid).strip())
            saved = pstore.save(proj)
            if saved.visual_group:
                sync_project_to_design_store(saved, dstore)
            print(json.dumps({"id": saved.id, "proposal": prop.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        if getattr(args, "reject_pid", ""):
            prop = proj.reject_proposal(str(args.reject_pid).strip())
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "proposal": prop.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            if getattr(args, "payload", None) and not getattr(args, "title", ""):
                raw = parse_json_arg(args.payload, "--json")
            else:
                patch_payload = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
                raw = {
                    "title": args.title,
                    "rationale_md": args.rationale,
                    "author": {"kind": args.author_kind, "name": args.author},
                    "target_stage": args.target_stage,
                    "patch_type": args.patch_type,
                    "patch_payload": patch_payload,
                }
            prop = AgentProposal.from_dict(raw, lenient=False)
            proj.proposals.append(prop)
            saved = pstore.save(proj)
            print(json.dumps({"id": saved.id, "proposal": prop.to_dict()}, ensure_ascii=False, indent=2))
            return 0
        print(json.dumps({"id": proj.id, "proposals": [p.to_dict() for p in proj.proposals]}, ensure_ascii=False, indent=2))
        return 0

    if action == "status":
        bundle = dstore.load_bundle(args.group)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(json.dumps(workspace, ensure_ascii=False, indent=2))
        return 0

    if action == "set-brief":
        raw = parse_json_arg(args.payload, "--json")
        brief = ProductBrief.from_dict(raw)
        if brief is None:
            raise ValueError("brief JSON 不能为空")
        bundle = dstore.save_brief(args.group, brief)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(json.dumps({"group": bundle.group, "brief": workspace["brief"], "has_prd": workspace["has_prd"]}, ensure_ascii=False, indent=2))
        return 0

    if action == "set-wireframe":
        raw_arg = str(args.payload or "").strip()
        if raw_arg.startswith("@"):
            raw_text = Path(raw_arg[1:]).expanduser().read_text(encoding="utf-8")
        else:
            raw_text = raw_arg
        try:
            raw = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"--json 不是有效的 JSON：{exc}") from exc
        raw_blocks = raw.get("blocks") if isinstance(raw, dict) else raw
        if not isinstance(raw_blocks, list):
            raise ValueError("wireframe JSON 必须包含 blocks 数组或本身为数组")
        blocks = [WireframeBlock.from_dict(b) for b in raw_blocks]
        bundle = dstore.save_screen_wireframe(args.group, args.screen, blocks)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        screen_out = next((s for s in workspace["screens"] if s["screen_id"] == args.screen), None)
        print(json.dumps({"group": bundle.group, "screen_id": args.screen, "wireframe_blocks": screen_out["wireframe_blocks"] if screen_out else []}, ensure_ascii=False, indent=2))
        return 0

    if action == "add-revision":
        bundle, rev = dstore.append_screen_revision(
            args.group,
            args.screen,
            args.platform,
            args.state,
            run_id=args.run_id,
            artifact_id=args.artifact_id,
            path=args.path,
            adopt=bool(args.adopt),
            notes=args.notes,
        )
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "group": bundle.group,
                    "screen_id": args.screen,
                    "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                    "revision": rev.to_dict(),
                    "readiness": workspace["readiness"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "adopt":
        try:
            bundle, rev = dstore.adopt_screen_revision(
                args.group,
                args.screen,
                args.platform,
                args.state,
                args.revision,
            )
        except KeyError as exc:
            raise ValueError(str(exc)) from exc
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "group": bundle.group,
                    "screen_id": args.screen,
                    "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                    "revision": rev.to_dict(),
                    "readiness": workspace["readiness"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    raise ValueError(f"未知 product 子命令: {action}")

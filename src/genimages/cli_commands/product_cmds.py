"""CLI handlers for `product` subcommand (V5 Iterative Design Graph · ADR-017 / ADR-016 / ADR-015)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from ..catalog import StyleCatalogStore
from ..contracts.collab import ActorRef
from ..contracts.models import parse_json_arg
from ..contracts.product_workbench import ProductBrief, WireframeBlock
from ..storage.design_store import DesignSystemStore
from ..storage.product_store import ProductProjectStore
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from ..suite import build_product_workspace
from ..suite.build_pack import export_slice_build_pack
from ..suite.product_service import ProductService


def _resolve_project_id(args: argparse.Namespace) -> str:
    pid = str(getattr(args, "project_id", "") or getattr(args, "project_id_opt", "") or "").strip()
    if not pid:
        raise ValueError("必须提供 project_id（位置参数或 --id）")
    return pid


def _opt_expected_rev(args: argparse.Namespace) -> int | None:
    raw = getattr(args, "expected_rev", None)
    return int(raw) if raw is not None else None


def _print_json(data: Any) -> None:
    print(json.dumps(data, ensure_ascii=False, indent=2))


def handle_product(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    pstore = ProductProjectStore(args.dir)
    wstore = WorkspaceStore(args.dir)
    rstore = ReferenceStore(args.dir)
    cstore = StyleCatalogStore(wstore.root_dir / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)
    action = args.product_action or "list"

    if action == "list":
        projects = svc.list_projects()
        _print_json(
            {
                "total": len(projects),
                "products": [
                    {
                        "id": p.id,
                        "title": p.title,
                        "tagline": p.tagline,
                        "visual_group": p.visual_group,
                        "live_base_url": p.live_base_url,
                        "rev": p.rev,
                        "active_iteration_id": p.active_iteration_id,
                        "screens_count": len(p.nodes),
                        "features_count": len(p.feature_space.features),
                        "entities_count": len(p.architecture.entities),
                        "feedbacks_count": len(p.feedbacks),
                    }
                    for p in projects
                ],
            }
        )
        return 0

    if action == "create":
        proj = svc.create_project(
            title=args.title,
            tagline=getattr(args, "tagline", "") or "",
            concept_md=getattr(args, "concept_md", "") or "",
            project_id=getattr(args, "project_id", "") or "",
            visual_group=getattr(args, "visual_group", "") or "",
            live_base_url=getattr(args, "live_base_url", "") or "",
        )
        _print_json(svc.hydrate(proj))
        return 0

    if action == "meta":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        patch: dict[str, Any] = {}
        if getattr(args, "title", None) is not None:
            patch["title"] = args.title
        if getattr(args, "tagline", None) is not None:
            patch["tagline"] = args.tagline
        if getattr(args, "visual_group", None) is not None:
            patch["visual_group"] = args.visual_group
        if getattr(args, "live_base_url", None) is not None:
            patch["live_base_url"] = args.live_base_url
        if not patch:
            raise ValueError("至少提供一个要更新的字段（--title / --tagline / --visual-group / --live-url）")
        saved = svc.patch_meta(pid, patch, expected_rev=exp_rev)
        _print_json(
            {
                "id": saved.id,
                "rev": saved.rev,
                "title": saved.title,
                "tagline": saved.tagline,
                "visual_group": saved.visual_group,
                "live_base_url": saved.live_base_url,
            }
        )
        return 0

    if action == "delete":
        pid = _resolve_project_id(args)
        svc.delete_project(pid)
        _print_json({"deleted": pid})
        return 0

    if action == "show":
        pid = _resolve_project_id(args)
        view = str(getattr(args, "view", "full") or "full").strip().lower()
        iteration = str(getattr(args, "iteration", "") or "").strip()
        sections = str(getattr(args, "sections", "") or "").strip()
        _print_json(svc.show(pid, view=view, iteration=iteration, sections=sections or None))
        return 0

    if action == "lint":
        pid = _resolve_project_id(args)
        _print_json(svc.lint(pid))
        return 0

    if action == "impact":
        pid = _resolve_project_id(args)
        _print_json(svc.impact(pid, args.ref))
        return 0

    if action == "context":
        pid = _resolve_project_id(args)
        focus = str(getattr(args, "focus", "") or "").strip()
        _print_json(svc.get_focused_context(pid, focus=focus))
        return 0

    if action == "propose":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        file_arg = str(getattr(args, "file", "") or "").strip()
        payload_arg = getattr(args, "payload", None)
        if file_arg:
            raw_text = Path(file_arg).expanduser().read_text(encoding="utf-8")
            try:
                raw = json.loads(raw_text)
            except json.JSONDecodeError as exc:
                raise ValueError(f"--file 不是有效的 JSON：{exc}") from exc
            if not isinstance(raw, dict):
                raise ValueError("--file JSON 根必须是对象")
        elif payload_arg:
            raw = parse_json_arg(payload_arg, "--json")
        else:
            raise ValueError("propose 必须提供 --file <path> 或 --json <JSON|@FILE>")
        ops = raw.get("ops")
        if not isinstance(ops, list) or not ops:
            raise ValueError("ChangeSet JSON 必须包含非空 ops 数组")
        title = str(getattr(args, "title", "") or raw.get("title") or "Agent ChangeSet").strip()
        rationale = str(getattr(args, "rationale", None) or raw.get("rationale_md") or raw.get("rationale") or "")
        author_name = str(getattr(args, "author", "") or raw.get("author_name") or "Agent").strip()
        author_kind = str(getattr(args, "author_kind", "") or raw.get("author_kind") or "agent").strip()
        result = svc.propose_changeset(
            pid,
            title=title,
            rationale_md=rationale,
            ops=ops,
            apply=bool(getattr(args, "apply", False) or raw.get("apply", False)),
            author_name=author_name,
            author_kind=author_kind,
            expected_rev=exp_rev if exp_rev is not None else raw.get("expected_rev"),
        )
        _print_json(result)
        return 0

    if action == "verify":
        pid = _resolve_project_id(args)
        report = svc.verify_project(pid)
        _print_json(report)
        if getattr(args, "strict", False) and not report.get("passed", False):
            return 2
        return 0

    if action == "export":
        pid = _resolve_project_id(args)
        slice_id = str(getattr(args, "slice_id", "") or "").strip()
        out_dir = str(getattr(args, "out", "") or "").strip()
        if not out_dir:
            raise ValueError("export 必须提供 --out <dir>")
        manifest = export_slice_build_pack(svc, pid, slice_id=slice_id, out_dir=out_dir)
        _print_json(manifest)
        return 0

    if action == "briefs":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            bid = str(args.delete_id).strip()
            saved = svc.delete_brief(pid, bid, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": bid})
            return 0
        if getattr(args, "update_id", ""):
            bid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "kind", ""):
                raw["kind"] = args.kind
            if getattr(args, "prompt", None) is not None:
                raw["prompt"] = args.prompt
            if getattr(args, "screen_id", ""):
                raw["screen_id"] = args.screen_id
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "platform", ""):
                raw["target_platform"] = args.platform
            saved, brief = svc.patch_brief(pid, bid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "brief": brief.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "brief_id", ""):
                raw["brief_id"] = args.brief_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "kind", ""):
                raw["kind"] = args.kind
            if getattr(args, "prompt", None) is not None:
                raw["prompt"] = args.prompt
            if getattr(args, "screen_id", ""):
                raw["screen_id"] = args.screen_id
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "platform", ""):
                raw["target_platform"] = args.platform
            saved, brief = svc.create_brief(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "brief": brief.to_dict()})
            return 0
        briefs = svc.list_briefs(pid)
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "total": len(briefs), "briefs": [b.to_dict() for b in briefs]})
        return 0

    if action == "screen":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            sid = str(args.delete_id).strip()
            saved = svc.delete_screen(pid, sid, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": sid})
            return 0
        if getattr(args, "update_id", ""):
            sid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "route", ""):
                raw["route"] = args.route
            if getattr(args, "role", ""):
                raw["role"] = args.role
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "user_goal", None) is not None:
                raw["user_goal"] = args.user_goal
            if getattr(args, "spec", None) is not None:
                raw["spec_md"] = args.spec
            if getattr(args, "prototype_html", None) is not None:
                phtml = str(args.prototype_html)
                raw["prototype_html"] = Path(phtml[1:]).expanduser().read_text(encoding="utf-8") if phtml.startswith("@") else phtml
            if getattr(args, "brief_id", ""):
                raw["brief_id"] = args.brief_id
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "implements", None):
                raw["implements_features"] = list(args.implements)
            if getattr(args, "touches", None):
                raw["touches_entities"] = list(args.touches)
            saved, node = svc.patch_screen(pid, sid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "screen": node.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "screen_id", ""):
                raw["screen_id"] = args.screen_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "route", ""):
                raw["route"] = args.route
            if getattr(args, "role", ""):
                raw["role"] = args.role
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "user_goal", None) is not None:
                raw["user_goal"] = args.user_goal
            if getattr(args, "spec", None) is not None:
                raw["spec_md"] = args.spec
            if getattr(args, "prototype_html", None) is not None:
                phtml = str(args.prototype_html)
                raw["prototype_html"] = Path(phtml[1:]).expanduser().read_text(encoding="utf-8") if phtml.startswith("@") else phtml
            if getattr(args, "brief_id", ""):
                raw["brief_id"] = args.brief_id
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "implements", None):
                raw["implements_features"] = list(args.implements)
            if getattr(args, "touches", None):
                raw["touches_entities"] = list(args.touches)
            saved, node = svc.upsert_screen(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "screen": node.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "screens": [n.to_dict() for n in proj.nodes]})
        return 0

    if action == "component":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            cid = str(args.delete_id).strip()
            saved = svc.delete_component(pid, cid, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": cid})
            return 0
        if getattr(args, "update_id", ""):
            cid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "name", ""):
                raw["name"] = args.name
            if getattr(args, "purpose", None) is not None:
                raw["purpose"] = args.purpose
            if getattr(args, "props_ts", None) is not None:
                raw["props_ts"] = args.props_ts
            if getattr(args, "preview_html", None) is not None:
                phtml = str(args.preview_html)
                raw["preview_html"] = Path(phtml[1:]).expanduser().read_text(encoding="utf-8") if phtml.startswith("@") else phtml
            if getattr(args, "brief_id", ""):
                raw["brief_id"] = args.brief_id
            saved, comp = svc.upsert_component(pid, raw, component_id=cid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "component": comp.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "component_id", ""):
                raw["component_id"] = args.component_id
            if getattr(args, "name", ""):
                raw["name"] = args.name
            if getattr(args, "purpose", None) is not None:
                raw["purpose"] = args.purpose
            if getattr(args, "props_ts", None) is not None:
                raw["props_ts"] = args.props_ts
            if getattr(args, "preview_html", None) is not None:
                phtml = str(args.preview_html)
                raw["preview_html"] = Path(phtml[1:]).expanduser().read_text(encoding="utf-8") if phtml.startswith("@") else phtml
            if getattr(args, "brief_id", ""):
                raw["brief_id"] = args.brief_id
            saved, comp = svc.upsert_component(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "component": comp.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "components": [c.to_dict() for c in proj.components]})
        return 0

    if action == "rule":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            rid = str(args.delete_id).strip()
            saved = svc.delete_rule(pid, rid, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": rid})
            return 0
        if getattr(args, "update_id", ""):
            rid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "scope", ""):
                raw["scope"] = args.scope
            if getattr(args, "severity", ""):
                raw["severity"] = args.severity
            if getattr(args, "rule_md", None) is not None:
                raw["rule_md"] = args.rule_md
            if getattr(args, "linked_refs", None):
                raw["linked_refs"] = list(args.linked_refs)
            saved, rule = svc.upsert_rule(pid, raw, rule_id=rid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "rule": rule.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "rule_id", ""):
                raw["rule_id"] = args.rule_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "scope", ""):
                raw["scope"] = args.scope
            if getattr(args, "severity", ""):
                raw["severity"] = args.severity
            if getattr(args, "rule_md", None) is not None:
                raw["rule_md"] = args.rule_md
            if getattr(args, "linked_refs", None):
                raw["linked_refs"] = list(args.linked_refs)
            saved, rule = svc.upsert_rule(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "rule": rule.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "rules": [r.to_dict() for r in proj.architecture.rules]})
        return 0

    if action == "journey":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            jid = str(args.delete_id).strip()
            saved = svc.delete_journey(pid, jid, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": jid})
            return 0
        if getattr(args, "update_id", ""):
            jid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "persona_id", ""):
                raw["persona_id"] = args.persona_id
            if getattr(args, "goal", None) is not None:
                raw["goal"] = args.goal
            if getattr(args, "narrative", None) is not None:
                raw["narrative_md"] = args.narrative
            if getattr(args, "linked_features", None):
                raw["linked_feature_ids"] = list(args.linked_features)
            saved, jrn = svc.upsert_journey(pid, raw, journey_id=jid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "journey": jrn.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "journey_id", ""):
                raw["journey_id"] = args.journey_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "persona_id", ""):
                raw["persona_id"] = args.persona_id
            if getattr(args, "goal", None) is not None:
                raw["goal"] = args.goal
            if getattr(args, "narrative", None) is not None:
                raw["narrative_md"] = args.narrative
            if getattr(args, "linked_features", None):
                raw["linked_feature_ids"] = list(args.linked_features)
            saved, jrn = svc.upsert_journey(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "journey": jrn.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "journeys": [j.to_dict() for j in proj.architecture.journeys]})
        return 0

    if action == "iteration":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "activate_id", ""):
            saved, it = svc.set_active_iteration(pid, str(args.activate_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "active_iteration_id": saved.active_iteration_id, "iteration": it.to_dict()})
            return 0
        if getattr(args, "delete_id", ""):
            saved = svc.delete_iteration(pid, str(args.delete_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": str(args.delete_id).strip()})
            return 0
        if getattr(args, "update_id", ""):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "goal", None) is not None:
                raw["goal_md"] = args.goal
            if getattr(args, "scope_notes", None) is not None:
                raw["scope_notes_md"] = args.scope_notes
            saved, it = svc.upsert_iteration(
                pid,
                raw,
                iteration_id=str(args.update_id).strip(),
                set_active=bool(getattr(args, "set_active", False)),
                expected_rev=exp_rev,
            )
            _print_json({"id": saved.id, "rev": saved.rev, "active_iteration_id": saved.active_iteration_id, "iteration": it.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "iter_id", ""):
                raw["iteration_id"] = args.iter_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "goal", None) is not None:
                raw["goal_md"] = args.goal
            if getattr(args, "scope_notes", None) is not None:
                raw["scope_notes_md"] = args.scope_notes
            saved, it = svc.upsert_iteration(
                pid,
                raw,
                set_active=bool(getattr(args, "set_active", False)),
                expected_rev=exp_rev,
            )
            _print_json({"id": saved.id, "rev": saved.rev, "active_iteration_id": saved.active_iteration_id, "iteration": it.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json(
            {
                "id": proj.id,
                "rev": proj.rev,
                "active_iteration_id": proj.active_iteration_id,
                "iterations": [it.to_dict() for it in proj.iterations],
            }
        )
        return 0

    if action == "feedback":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "promote_id", ""):
            fid = str(args.promote_id).strip()
            saved, created_ref = svc.promote_feedback(
                pid,
                fid,
                target=str(getattr(args, "target", "topic") or "topic"),
                title=str(getattr(args, "title", "") or ""),
                scope=str(getattr(args, "scope", "mvp") or "mvp"),
                iteration_id=str(getattr(args, "iteration", "") or ""),
                expected_rev=exp_rev,
            )
            fb = saved.get_feedback(fid)
            _print_json(
                {
                    "id": saved.id,
                    "rev": saved.rev,
                    "created_ref": created_ref,
                    "feedback": fb.to_dict() if fb else None,
                }
            )
            return 0
        if getattr(args, "delete_id", ""):
            saved = svc.delete_feedback(pid, str(args.delete_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": str(args.delete_id).strip()})
            return 0
        if getattr(args, "status_id", ""):
            fid = str(args.status_id).strip()
            patch: dict[str, Any] = {}
            if getattr(args, "status_value", ""):
                patch["status"] = args.status_value
            if getattr(args, "severity", ""):
                patch["severity"] = args.severity
            if getattr(args, "iteration", ""):
                patch["iteration_id"] = args.iteration
            saved, fb = svc.upsert_feedback(pid, patch, feedback_id=fid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "feedback": fb.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "feedback_id", ""):
                raw["feedback_id"] = args.feedback_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "body", None) is not None:
                raw["body_md"] = args.body
            if getattr(args, "source", ""):
                raw["source"] = args.source
            if getattr(args, "severity", ""):
                raw["severity"] = args.severity
            if getattr(args, "target_ref", ""):
                raw["target_ref"] = args.target_ref
            if getattr(args, "iteration", ""):
                raw["iteration_id"] = args.iteration
            saved, fb = svc.upsert_feedback(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "feedback": fb.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "feedbacks": [fb.to_dict() for fb in proj.feedbacks]})
        return 0

    if action == "explore":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "decide_id", ""):
            tid = str(args.decide_id).strip()
            option_id = str(getattr(args, "option_id", "") or "").strip()
            if not option_id:
                raise ValueError("--decide 必须配合 --option <option_id> 使用")
            saved, decision = svc.decide_exploration(
                pid,
                tid,
                option_id,
                rationale_md=str(getattr(args, "rationale", "") or ""),
                actor_name=str(getattr(args, "actor", "Product Lead") or "Product Lead"),
                actor_kind=str(getattr(args, "actor_kind", "human") or "human"),
                promote_to_screen_id=str(getattr(args, "promote_to_screen", "") or "").strip(),
                expected_rev=exp_rev,
            )
            topic = saved.get_exploration(tid)
            _print_json(
                {
                    "id": saved.id,
                    "rev": saved.rev,
                    "topic": topic.to_dict() if topic else None,
                    "decision": decision.to_dict(),
                }
            )
            return 0
        if getattr(args, "delete_id", ""):
            saved = svc.delete_exploration(pid, str(args.delete_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": str(args.delete_id).strip()})
            return 0
        if getattr(args, "update_id", ""):
            tid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "problem", None) is not None:
                raw["problem_md"] = args.problem
            if getattr(args, "iteration", ""):
                raw["iteration_id"] = args.iteration
            saved, topic = svc.upsert_exploration(pid, raw, topic_id=tid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "topic": topic.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "topic_id", ""):
                raw["topic_id"] = args.topic_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "problem", None) is not None:
                raw["problem_md"] = args.problem
            if getattr(args, "iteration", ""):
                raw["iteration_id"] = args.iteration
            saved, topic = svc.upsert_exploration(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "topic": topic.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json(
            {
                "id": proj.id,
                "rev": proj.rev,
                "topics": [t.to_dict() for t in proj.feature_space.topics],
            }
        )
        return 0

    if action == "feature":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            saved = svc.delete_feature(pid, str(args.delete_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": str(args.delete_id).strip()})
            return 0
        if getattr(args, "update_id", ""):
            fid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "category", ""):
                raw["category"] = args.category
            if getattr(args, "scope", ""):
                raw["scope"] = args.scope
            if getattr(args, "priority", ""):
                raw["priority"] = args.priority
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "description", None) is not None:
                raw["description_md"] = args.description
            if getattr(args, "iteration", ""):
                raw["iteration_id"] = args.iteration
            if getattr(args, "topic_id", ""):
                raw["topic_id"] = args.topic_id
            if getattr(args, "source_feedback_ids", None):
                raw["source_feedback_ids"] = list(args.source_feedback_ids)
            if getattr(args, "ac", None):
                raw["acceptance_criteria"] = list(args.ac)
            saved, feat = svc.upsert_feature(pid, raw, feature_id=fid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "feature": feat.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "feature_id", ""):
                raw["feature_id"] = args.feature_id
            if getattr(args, "title", ""):
                raw["title"] = args.title
            if getattr(args, "category", ""):
                raw["category"] = args.category
            if getattr(args, "scope", ""):
                raw["scope"] = args.scope
            if getattr(args, "priority", ""):
                raw["priority"] = args.priority
            if getattr(args, "status", ""):
                raw["status"] = args.status
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "description", None) is not None:
                raw["description_md"] = args.description
            if getattr(args, "iteration", ""):
                raw["iteration_id"] = args.iteration
            if getattr(args, "topic_id", ""):
                raw["topic_id"] = args.topic_id
            if getattr(args, "source_feedback_ids", None):
                raw["source_feedback_ids"] = list(args.source_feedback_ids)
            if getattr(args, "ac", None):
                raw["acceptance_criteria"] = list(args.ac)
            saved, feat = svc.upsert_feature(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "feature": feat.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json(
            {
                "id": proj.id,
                "rev": proj.rev,
                "features": [f.to_dict() for f in proj.feature_space.features],
            }
        )
        return 0

    if action == "entity":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "delete_id", ""):
            saved = svc.delete_entity(pid, str(args.delete_id).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "deleted": str(args.delete_id).strip()})
            return 0
        if getattr(args, "update_id", ""):
            eid = str(args.update_id).strip()
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "name", ""):
                raw["name"] = args.name
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "notes", None) is not None:
                raw["notes_md"] = args.notes
            saved, ent = svc.upsert_entity(pid, raw, entity_id=eid, require_existing=True, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "entity": ent.to_dict()})
            return 0
        if getattr(args, "add", False) or getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json") if getattr(args, "payload", None) else {}
            if getattr(args, "entity_id", ""):
                raw["entity_id"] = args.entity_id
            if getattr(args, "name", ""):
                raw["name"] = args.name
            if getattr(args, "summary", None) is not None:
                raw["summary"] = args.summary
            if getattr(args, "notes", None) is not None:
                raw["notes_md"] = args.notes
            saved, ent = svc.upsert_entity(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "entity": ent.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json(
            {
                "id": proj.id,
                "rev": proj.rev,
                "entities": [e.to_dict() for e in proj.architecture.entities],
            }
        )
        return 0

    if action == "set-features":
        pid = _resolve_project_id(args)
        raw = parse_json_arg(args.payload, "--json")
        saved, _ = svc.patch_features(pid, raw, expected_rev=_opt_expected_rev(args))
        _print_json({"id": saved.id, "rev": saved.rev, "feature_space": saved.feature_space.to_dict()})
        return 0

    if action == "set-architecture":
        pid = _resolve_project_id(args)
        raw = parse_json_arg(args.payload, "--json")
        saved, _ = svc.patch_architecture(pid, raw, expected_rev=_opt_expected_rev(args))
        _print_json({"id": saved.id, "rev": saved.rev, "architecture": saved.architecture.to_dict()})
        return 0

    if action == "set-concept":
        pid = _resolve_project_id(args)
        raw = parse_json_arg(args.payload, "--json")
        saved, _ = svc.patch_concept(pid, raw, merge=False, expected_rev=_opt_expected_rev(args))
        _print_json({"id": saved.id, "rev": saved.rev, "concept": saved.concept.to_dict()})
        return 0

    if action == "set-flow":
        pid = _resolve_project_id(args)
        raw = parse_json_arg(args.payload, "--json")
        saved = svc.patch_flow(pid, raw, expected_rev=_opt_expected_rev(args))
        _print_json(
            {
                "id": saved.id,
                "rev": saved.rev,
                "screens_count": len(saved.nodes),
                "edges_count": len(saved.edges),
            }
        )
        return 0

    if action == "thread":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "reply_tid", ""):
            tid = str(args.reply_tid).strip()
            author = ActorRef(kind=args.author_kind, name=args.author)
            saved, thread = svc.reply_thread(pid, tid, author=author, body_md=str(args.body or ""), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "thread": thread.to_dict()})
            return 0
        if getattr(args, "resolve_tid", ""):
            tid = str(args.resolve_tid).strip()
            saved, thread = svc.toggle_thread(
                pid, tid, status=str(getattr(args, "status", "resolved") or "resolved"), expected_rev=exp_rev
            )
            _print_json({"id": saved.id, "rev": saved.rev, "thread": thread.to_dict()})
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
            saved, thread = svc.add_thread(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "thread": thread.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "threads": [t.to_dict() for t in proj.threads]})
        return 0

    if action == "decision":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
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
            saved, dec = svc.add_decision(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "decision": dec.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "decisions": [d.to_dict() for d in proj.decisions]})
        return 0

    if action == "proposal":
        pid = _resolve_project_id(args)
        exp_rev = _opt_expected_rev(args)
        if getattr(args, "apply_pid", ""):
            saved, prop = svc.apply_proposal(pid, str(args.apply_pid).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "proposal": prop.to_dict()})
            return 0
        if getattr(args, "reject_pid", ""):
            saved, prop = svc.reject_proposal(pid, str(args.reject_pid).strip(), expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "proposal": prop.to_dict()})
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
            saved, prop = svc.add_proposal(pid, raw, expected_rev=exp_rev)
            _print_json({"id": saved.id, "rev": saved.rev, "proposal": prop.to_dict()})
            return 0
        proj = svc.get_project(pid)
        _print_json({"id": proj.id, "rev": proj.rev, "proposals": [p.to_dict() for p in proj.proposals]})
        return 0

    if action == "status":
        bundle = dstore.load_bundle(args.group)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        _print_json(workspace)
        return 0

    if action == "set-brief":
        raw = parse_json_arg(args.payload, "--json")
        brief = ProductBrief.from_dict(raw)
        if brief is None:
            raise ValueError("brief JSON 不能为空")
        bundle = dstore.save_brief(args.group, brief)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        _print_json({"group": bundle.group, "brief": workspace["brief"], "has_prd": workspace["has_prd"]})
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
        _print_json({"group": bundle.group, "screen_id": args.screen, "wireframe_blocks": screen_out["wireframe_blocks"] if screen_out else []})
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
        _print_json(
            {
                "group": bundle.group,
                "screen_id": args.screen,
                "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                "revision": rev.to_dict(),
                "readiness": workspace["readiness"],
            }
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
        _print_json(
            {
                "group": bundle.group,
                "screen_id": args.screen,
                "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                "revision": rev.to_dict(),
                "readiness": workspace["readiness"],
            }
        )
        return 0

    raise ValueError(f"未知 product 子命令: {action}")

#!/usr/bin/env python3
"""Build normalized WorkspaceData JSON + media bundle for the Product Taste Explorer.

Powered directly by `ui_ux_walkthrough` v7 (TasteEngine + KitCompiler) as Single Source of Truth.
Reads local heavy reference specimens from `data/subjects/` and `data/verdicts/`.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPTS_DIR.parent
DATA_DIR = ROOT_DIR / "data"
EXPLORER_DIR = ROOT_DIR / "explorer"
DEFAULT_OUT_DIR = EXPLORER_DIR / "data"

# Ensure ui_ux_walkthrough is importable whether installed in venv or run from monorepo
_UX_PKG_ROOT = ROOT_DIR.parent / "ui-ux-walkthrough"
if _UX_PKG_ROOT.exists() and str(_UX_PKG_ROOT) not in sys.path:
    sys.path.insert(0, str(_UX_PKG_ROOT))

from ui_ux_walkthrough import KitCompiler, TasteEngine  # noqa: E402
from ui_ux_walkthrough.taste.models import DIMENSIONS  # noqa: E402

IMAGE_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"})


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _load_json_safe(path: Path) -> Any | None:
    if not path.exists() or not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _copy_file_if_changed(src: Path, dst: Path) -> bool:
    if not src.exists() or not src.is_file():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        s_stat = src.stat()
        d_stat = dst.stat()
        if s_stat.st_size == d_stat.st_size and int(s_stat.st_mtime) == int(d_stat.st_mtime):
            return True
    shutil.copy2(src, dst)
    return True


def _copy_media(src: Path, dst: Path) -> bool:
    if not src.exists() or not src.is_file():
        return False
    if src.suffix.lower() not in IMAGE_EXTENSIONS:
        return False
    return _copy_file_if_changed(src, dst)


def _resolve_verdict_screenshot(raw_path: str, verdict_dir: Path) -> Path | None:
    cleaned = str(raw_path or "").strip()
    if not cleaned or "<TODO" in cleaned:
        return None
    candidate = Path(cleaned)
    if candidate.is_absolute():
        return candidate if candidate.exists() and candidate.is_file() else None
    for base in (verdict_dir, ROOT_DIR, ROOT_DIR.parent):
        resolved = (base / candidate).resolve()
        if resolved.exists() and resolved.is_file():
            return resolved
    return None


def _collect_verdicts(data_dir: Path, media_root: Path, taste: TasteEngine) -> list[dict[str, Any]]:
    verdicts_dir = data_dir / "verdicts"
    if not verdicts_dir.exists() or not verdicts_dir.is_dir():
        return []

    arch_cat = taste.load_archetypes()
    arch_map = {a.id: a for a in arch_cat.archetypes}
    results: list[dict[str, Any]] = []
    active_slugs: set[str] = set()

    for vdir in sorted(p for p in verdicts_dir.iterdir() if p.is_dir()):
        vpath = vdir / "verdict.json"
        raw = _load_json_safe(vpath)
        if not isinstance(raw, dict):
            continue
        slug = vdir.name
        active_slugs.add(slug)
        try:
            is_valid, summary = taste.check_verdict(vpath, verify_files=False)
        except Exception as exc:  # noqa: BLE001
            is_valid = False
            summary = {
                "valid": False,
                "mode": raw.get("mode", "audit"),
                "status": "DRAFT",
                "weighted_score": 0.0,
                "quality_bar": 80,
                "broken_dimensions": [],
                "mediocre_dimensions": [],
                "hard_taboo_failures": [],
                "must_have_failures": [],
                "proposals_count": 0,
                "errors": [str(exc)],
                "warnings": [],
            }

        arch_objs = [arch_map[aid] for aid in (raw.get("archetypes") or []) if aid in arch_map]
        blended_weights = taste.blend_weights(arch_objs) if arch_objs else {d: 12 for d in DIMENSIONS}

        artifacts = raw.get("evidence_artifacts") if isinstance(raw.get("evidence_artifacts"), dict) else {}
        raw_shots = artifacts.get("screenshots") or []
        mapped_shots: list[dict[str, Any]] = []
        seen_filenames: set[str] = set()

        for sp in raw_shots:
            resolved = _resolve_verdict_screenshot(str(sp), vdir)
            if resolved is not None:
                fname = resolved.name
                dst = media_root / "verdicts" / slug / fname
                if _copy_media(resolved, dst):
                    seen_filenames.add(fname)
                    mapped_shots.append({
                        "label": fname,
                        "filename": fname,
                        "raw_path": str(sp),
                        "media_url": f"data/media/verdicts/{slug}/{fname}",
                        "exists": True,
                    })
            elif str(sp).strip() and "<TODO" not in str(sp):
                mapped_shots.append({
                    "label": Path(str(sp)).name,
                    "filename": Path(str(sp)).name,
                    "raw_path": str(sp),
                    "media_url": None,
                    "exists": False,
                })

        for scan_dir in (vdir, vdir / "screenshots"):
            if scan_dir.exists() and scan_dir.is_dir():
                for img in sorted(scan_dir.iterdir()):
                    if img.is_file() and img.suffix.lower() in IMAGE_EXTENSIONS and img.name not in seen_filenames:
                        dst = media_root / "verdicts" / slug / img.name
                        if _copy_media(img, dst):
                            seen_filenames.add(img.name)
                            mapped_shots.append({
                                "label": img.name,
                                "filename": img.name,
                                "raw_path": str(img.relative_to(vdir)),
                                "media_url": f"data/media/verdicts/{slug}/{img.name}",
                                "exists": True,
                            })

        is_draft = not is_valid and any(
            "<TODO" in str(x)
            for x in [
                artifacts.get("url", ""),
                *(d.get("evidence", "") for d in (raw.get("dimension_scores") or []) if isinstance(d, dict)),
            ]
        )

        results.append({
            "id": slug,
            "slug": slug,
            "target": raw.get("target") or slug,
            "mode": raw.get("mode") or "audit",
            "archetypes": raw.get("archetypes") or [],
            "expectation_id": raw.get("expectation_id"),
            "benchmark_refs": raw.get("benchmark_refs") or [],
            "evidence_artifacts": {
                "url": artifacts.get("url") or "",
                "viewports": artifacts.get("viewports") or [],
                "screenshots": mapped_shots,
                "interactive_checks": artifacts.get("interactive_checks") or [],
            },
            "dimension_scores": raw.get("dimension_scores") or [],
            "expectation_checks": raw.get("expectation_checks") or [],
            "mediocrity_findings": raw.get("mediocrity_findings") or [],
            "upgrade_opportunities": raw.get("upgrade_opportunities") or [],
            "ledger_proposals": raw.get("ledger_proposals") or [],
            "teardown_synthesis": raw.get("teardown_synthesis"),
            "weights": blended_weights,
            "computed": {
                "valid": is_valid,
                "is_draft": is_draft,
                "status": "DRAFT" if is_draft else summary["status"],
                "engine_status": summary["status"],
                "weighted_score": summary["weighted_score"],
                "quality_bar": summary["quality_bar"],
                "broken_dimensions": summary["broken_dimensions"],
                "mediocre_dimensions": summary["mediocre_dimensions"],
                "hard_taboo_failures": summary["hard_taboo_failures"],
                "must_have_failures": summary["must_have_failures"],
                "errors": summary["errors"],
                "warnings": summary["warnings"],
            },
            "source_file": str(vpath.relative_to(ROOT_DIR)),
        })

    verdicts_media_root = media_root / "verdicts"
    if verdicts_media_root.exists() and verdicts_media_root.is_dir():
        for child in verdicts_media_root.iterdir():
            if child.is_dir() and child.name not in active_slugs:
                shutil.rmtree(child, ignore_errors=True)

    return results


def _resolve_subject_media_url(sid: str, raw_ref: Any, sdir: Path, subject_out_dir: Path) -> str | None:
    if not raw_ref:
        return None
    rel = Path(str(raw_ref))
    for src in (sdir / rel, sdir / "media" / rel.name):
        if src.exists() and src.is_file() and src.suffix.lower() in IMAGE_EXTENSIONS:
            dst = subject_out_dir / "media" / src.name
            if _copy_media(src, dst):
                return f"data/subjects/{sid}/media/{src.name}"
    return None


def _run_wireframe_jsx(layout_path: Path, root_dir: Path) -> str:
    exporter = root_dir / "scripts" / "export_wireframe_jsx.mjs"
    if not exporter.exists() or not layout_path.exists():
        return ""
    try:
        proc = subprocess.run(
            ["node", str(exporter), str(layout_path)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout
    except (OSError, subprocess.SubprocessError):
        pass
    return ""


def _collect_subjects(data_dir: Path, root_dir: Path, out_dir: Path) -> list[dict[str, Any]]:
    subjects_dir = data_dir / "subjects"
    subjects_out_root = out_dir / "subjects"
    subjects_out_root.mkdir(parents=True, exist_ok=True)

    if not subjects_dir.exists() or not subjects_dir.is_dir():
        return []

    results: list[dict[str, Any]] = []
    active_ids: set[str] = set()

    for sdir in sorted(p for p in subjects_dir.iterdir() if p.is_dir()):
        spath = sdir / "subject.json"
        meta = _load_json_safe(spath)
        if not isinstance(meta, dict):
            continue
        sid = str(meta.get("id") or sdir.name)
        active_ids.add(sid)
        subject_out_dir = subjects_out_root / sid
        subject_out_dir.mkdir(parents=True, exist_ok=True)

        src_media_dir = sdir / "media"
        if src_media_dir.exists() and src_media_dir.is_dir():
            for f in sorted(src_media_dir.iterdir()):
                if f.is_file() and f.suffix.lower() in IMAGE_EXTENSIONS:
                    _copy_media(f, subject_out_dir / "media" / f.name)

        facet_refs = meta.get("facets") if isinstance(meta.get("facets"), dict) else {}
        facets_out: dict[str, Any] = {}

        layout_rel = facet_refs.get("layout")
        if layout_rel:
            lpath = sdir / str(layout_rel)
            lraw = _load_json_safe(lpath)
            if isinstance(lraw, dict):
                jsx_text = _run_wireframe_jsx(lpath, root_dir)
                raw_canvas = lraw.get("canvas") if isinstance(lraw.get("canvas"), dict) else None
                canvas_out: dict[str, Any] | None = None
                full_image_url = None
                hero_image_url = None
                if raw_canvas:
                    full_image_url = _resolve_subject_media_url(sid, raw_canvas.get("full_image"), sdir, subject_out_dir)
                    hero_image_url = _resolve_subject_media_url(sid, raw_canvas.get("hero_image"), sdir, subject_out_dir)
                    canvas_out = {
                        "width": raw_canvas.get("width") or 1440,
                        "height": raw_canvas.get("height") or 900,
                        "full_image": raw_canvas.get("full_image"),
                        "full_image_url": full_image_url,
                        "hero_image": raw_canvas.get("hero_image"),
                        "hero_image_url": hero_image_url,
                    }
                else:
                    full_image_url = _resolve_subject_media_url(sid, "media/full-desktop.jpg", sdir, subject_out_dir)
                facets_out["layout"] = {
                    "human_surface": {
                        "title": lraw.get("title") or "",
                        "layout_summary": lraw.get("layout_summary") or "",
                        "surface_archetype": lraw.get("surface_archetype") or meta.get("product_type"),
                        "canvas": canvas_out,
                        "full_image": full_image_url,
                        "hero_image": hero_image_url,
                        "root": lraw.get("root") or {},
                        "navigation_graph": lraw.get("navigation_graph") or [],
                    },
                    "agent_payload": {"jsx": jsx_text, "blueprint_json": lraw},
                    "source_file": str(lpath.relative_to(root_dir)),
                }

        visual_rel = facet_refs.get("visual")
        if visual_rel:
            vpath = sdir / str(visual_rel)
            vraw = _load_json_safe(vpath)
            if isinstance(vraw, dict):
                va = dict(vraw.get("visual_anchor") or {})
                desktop_url = _resolve_subject_media_url(sid, va.get("desktop_crop"), sdir, subject_out_dir)
                mobile_url = _resolve_subject_media_url(sid, va.get("mobile_crop"), sdir, subject_out_dir)
                mapped_states = [
                    {
                        "state": st.get("state") or "state",
                        "image": st.get("image"),
                        "media_url": _resolve_subject_media_url(sid, st.get("image"), sdir, subject_out_dir),
                    }
                    for st in (va.get("states") or [])
                    if isinstance(st, dict)
                ]
                style_meta = dict(vraw.get("style_and_tokens") or {})
                skeleton_meta = dict(vraw.get("structure_skeleton") or {})
                facets_out["visual"] = {
                    "human_surface": {
                        "locator": vraw.get("locator") or {},
                        "intent_and_boundary": vraw.get("intent_and_boundary") or {},
                        "desktop_url": desktop_url,
                        "mobile_url": mobile_url,
                        "desktop_bbox": va.get("desktop_bbox"),
                        "mobile_bbox": va.get("mobile_bbox"),
                        "states": mapped_states,
                        "summary_tokens": style_meta.get("summary") or {},
                        "structure_summary": {
                            "node_count": skeleton_meta.get("node_count"),
                            "max_depth": skeleton_meta.get("max_depth"),
                            "layout_primitives": skeleton_meta.get("layout_primitives") or [],
                            "interactive_roles": skeleton_meta.get("interactive_roles") or [],
                        },
                    },
                    "agent_payload": {
                        "tokens": vraw.get("tokens") or style_meta.get("tokens") or {},
                        "skeleton_html": vraw.get("skeleton_html") or skeleton_meta.get("html") or "",
                        "transfer_guide": vraw.get("transfer_guide") or {"adaptation_rules": []},
                    },
                    "source_file": str(vpath.relative_to(root_dir)),
                }

        motion_rel = facet_refs.get("motion")
        if motion_rel:
            mpath = sdir / str(motion_rel)
            mdir = mpath.parent
            mraw = _load_json_safe(mpath)
            if isinstance(mraw, dict):
                sandbox_src = mdir / str(mraw.get("sandbox_file") or "sandbox.html")
                sandbox_url = (f"data/subjects/{sid}/sandbox.html" if _copy_file_if_changed(sandbox_src, subject_out_dir / "sandbox.html") else None)
                css_path = mdir / str(mraw.get("css_file") or "motion.css")
                css_text = css_path.read_text(encoding="utf-8") if css_path.exists() and css_path.is_file() else ""
                contact_sheet_url = _resolve_subject_media_url(sid, mraw.get("contact_sheet"), sdir, subject_out_dir)
                keyframes_out = [
                    {**kf, "media_url": _resolve_subject_media_url(sid, kf.get("file"), sdir, subject_out_dir)}
                    for kf in (mraw.get("keyframes") or [])
                    if isinstance(kf, dict)
                ]
                facets_out["motion"] = {
                    "human_surface": {
                        "mode": mraw.get("mode") or "scroll",
                        "captured_at": mraw.get("captured_at") or "",
                        "sandbox_url": sandbox_url,
                        "contact_sheet_url": contact_sheet_url,
                        "keyframes": keyframes_out,
                        "reduced_motion_rules_detected": int(mraw.get("reduced_motion_rules_detected") or 0),
                        "css_stats": mraw.get("css_stats") or {},
                        "animations_count": len(mraw.get("animations_detected") or []),
                        "choreography_groups": mraw.get("choreography_groups") or [],
                        "style_diffs_count": len(mraw.get("style_diffs") or []),
                    },
                    "agent_payload": {
                        "motion_css": css_text,
                        "animations_detected": mraw.get("animations_detected") or [],
                        "style_diffs": mraw.get("style_diffs") or [],
                        "spec_json": mraw,
                    },
                    "source_file": str(mpath.relative_to(root_dir)),
                }

        for facet_key, fields in (
            ("flows", ("title", "document_height_px", "nav_links", "hero_ctas", "flows")),
            ("copy", ("headline_formula", "value_claim", "contrast_and_proof", "microcopy_highlights", "tone_markers", "do_not_copy")),
            ("polish", ("highlights", "accessibility_and_motion", "tradeoffs")),
        ):
            rel = facet_refs.get(facet_key)
            if rel:
                fpath = sdir / str(rel)
                fraw = _load_json_safe(fpath)
                if isinstance(fraw, dict):
                    facets_out[facet_key] = {
                        "human_surface": {k: fraw.get(k) for k in fields},
                        "agent_payload": {f"{facet_key}_json": fraw},
                        "source_file": str(fpath.relative_to(root_dir)),
                    }

        results.append({
            "schema_version": meta.get("schema_version", 1),
            "id": sid,
            "name": meta.get("name") or sid,
            "domain": meta.get("domain") or "",
            "url": meta.get("url") or "",
            "product_type": meta.get("product_type") or "product-launch-site",
            "summary": meta.get("summary") or "",
            "why_benchmark": meta.get("why_benchmark") or "",
            "do_not_copy": meta.get("do_not_copy") or [],
            "tags": meta.get("tags") or [],
            "available_facets": list(facets_out.keys()),
            "facets": facets_out,
            "source_file": str(spath.relative_to(root_dir)),
        })

    for child in subjects_out_root.iterdir():
        if child.is_dir() and child.name not in active_ids:
            shutil.rmtree(child, ignore_errors=True)

    return results


def _collect_slices(data_dir: Path, out_dir: Path, compiler: KitCompiler) -> list[dict[str, Any]]:
    crops_dir = data_dir / "slices" / "crops"
    slices_out_crops = out_dir / "slices" / "crops"
    slices_out_crops.mkdir(parents=True, exist_ok=True)
    results: list[dict[str, Any]] = []
    active_crops: set[str] = set()
    for sl in compiler.load_slices():
        sl_dict = sl.model_dump()
        crop_url = None
        candidates = []
        if sl.crop_image:
            candidates.append(data_dir / "slices" / sl.crop_image)
            candidates.append(crops_dir / Path(sl.crop_image).name)
        candidates.append(crops_dir / f"{sl.id}.jpg")
        for src in candidates:
            if src.exists() and src.is_file() and src.suffix.lower() in IMAGE_EXTENSIONS:
                dst = slices_out_crops / src.name
                if _copy_media(src, dst):
                    active_crops.add(src.name)
                    crop_url = f"data/slices/crops/{src.name}"
                    break
        results.append({**sl_dict, "crop_url": crop_url})
    for f in slices_out_crops.iterdir():
        if f.is_file() and f.name not in active_crops:
            try:
                f.unlink()
            except OSError:
                pass
    return results


def build_workspace_data(
    *,
    root_dir: Path = ROOT_DIR,
    out_dir: Path = DEFAULT_OUT_DIR,
    state_dir: Path | None = None,
) -> dict[str, Any]:
    data_dir = root_dir / "data"
    media_root = out_dir / "media"
    media_root.mkdir(parents=True, exist_ok=True)

    taste = TasteEngine(state_dir=state_dir)
    compiler = KitCompiler(state_dir=state_dir, taste_engine=taste)

    arch_cat = taste.load_archetypes()
    presets_cat = taste.load_presets()
    anti_patterns = [e.model_dump() for e in taste.load_anti_patterns()]
    upgrade_patterns = [e.model_dump() for e in taste.load_upgrade_patterns()]
    proposals = [p.model_dump() for p in taste.load_proposals()]
    calibrations = [c.model_dump() for c in taste.load_calibrations()]

    verdicts = _collect_verdicts(data_dir, media_root, taste)
    subjects = _collect_subjects(data_dir, root_dir, out_dir)
    slices = _collect_slices(data_dir, out_dir, compiler)

    payload: dict[str, Any] = {
        "schema_version": 4,
        "engine": "ui-ux-walkthrough v7",
        "generated_at": _now_iso(),
        "counts": {
            "subjects": len(subjects),
            "slices": len(slices),
            "verdicts": len(verdicts),
            "archetypes": len(arch_cat.archetypes),
            "presets": len(presets_cat.presets),
            "anti_patterns": len(anti_patterns),
            "upgrade_patterns": len(upgrade_patterns),
            "proposals": len(proposals),
            "proposals_pending": sum(1 for p in proposals if p.get("status") == "proposed"),
            "calibrations": len(calibrations),
        },
        "subjects": subjects,
        "slices": slices,
        "verdicts": verdicts,
        "brain": {
            "dimensions": [d.model_dump() for d in arch_cat.dimensions],
            "archetypes": [a.model_dump() for a in arch_cat.archetypes],
            "presets": [p.model_dump() for p in presets_cat.presets],
            "anti_patterns": anti_patterns,
            "upgrade_patterns": upgrade_patterns,
            "proposals": proposals,
            "calibrations": calibrations,
        },
    }

    _atomic_write_json(out_dir / "workspace-data.json", payload)
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="Build WorkspaceData JSON for Product Taste Explorer (v7 SSOT).")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--state-dir", type=Path, default=None)
    args = parser.parse_args()
    payload = build_workspace_data(out_dir=args.out_dir, state_dir=args.state_dir)
    c = payload["counts"]
    print(
        f"Built {args.out_dir / 'workspace-data.json'} (v7 SSOT): "
        f"{c['subjects']} subjects, {c['slices']} slices, {c['verdicts']} verdicts, "
        f"{c['archetypes']} archetypes, {c['anti_patterns']} AP, {c['upgrade_patterns']} UP"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

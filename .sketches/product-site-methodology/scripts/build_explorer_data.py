#!/usr/bin/env python3
"""Build normalized WorkspaceData JSON + media bundle for the Product Taste Explorer.

Zero external dependencies (Python 3.10+ stdlib only).
Imports judgment/engine.py directly to compute deterministic verdict scores & statuses.
Reads unified 6-Facet Subject aggregates from data/subjects/<id>/subject.json.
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
JUDGMENT_DIR = ROOT_DIR / "judgment"
DATA_DIR = ROOT_DIR / "data"
EXPLORER_DIR = ROOT_DIR / "explorer"
DEFAULT_OUT_DIR = EXPLORER_DIR / "data"

if str(JUDGMENT_DIR) not in sys.path:
    sys.path.insert(0, str(JUDGMENT_DIR))

import engine  # noqa: E402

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


def _collect_verdicts(data_dir: Path, media_root: Path, bundle: dict[str, Any]) -> list[dict[str, Any]]:
    verdicts_dir = data_dir / "verdicts"
    if not verdicts_dir.exists() or not verdicts_dir.is_dir():
        return []

    arch_map = {a["id"]: a for a in bundle["archetypes_doc"]["archetypes"]}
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
            is_valid, summary = engine.check_verdict(vpath, base_dir=JUDGMENT_DIR, verify_files=False)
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

        arch_ids = [aid for aid in (raw.get("archetypes") or []) if aid in arch_map]
        blended_weights = engine.blend_weights([arch_map[aid] for aid in arch_ids]) if arch_ids else {
            d: 12 for d in engine.DIMENSIONS
        }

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

    # Remove stale verdict media directories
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
    candidates = [
        sdir / rel,
        sdir / "media" / rel.name,
    ]
    for src in candidates:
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

        # Copy all media files from subject/media/ into explorer/data/subjects/<id>/media/
        src_media_dir = sdir / "media"
        if src_media_dir.exists() and src_media_dir.is_dir():
            for f in sorted(src_media_dir.iterdir()):
                if f.is_file() and f.suffix.lower() in IMAGE_EXTENSIONS:
                    _copy_media(f, subject_out_dir / "media" / f.name)

        facet_refs = meta.get("facets") if isinstance(meta.get("facets"), dict) else {}
        facets_out: dict[str, Any] = {}

        # 1. Layout facet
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
                    full_image_url = _resolve_subject_media_url(
                        sid, raw_canvas.get("full_image"), sdir, subject_out_dir
                    )
                    hero_image_url = _resolve_subject_media_url(
                        sid, raw_canvas.get("hero_image"), sdir, subject_out_dir
                    )
                    canvas_out = {
                        "width": raw_canvas.get("width") or 1440,
                        "height": raw_canvas.get("height") or 900,
                        "full_image": raw_canvas.get("full_image"),
                        "full_image_url": full_image_url,
                        "hero_image": raw_canvas.get("hero_image"),
                        "hero_image_url": hero_image_url,
                    }
                else:
                    # Fallback if media/full-desktop.jpg exists even without canvas block
                    full_image_url = _resolve_subject_media_url(
                        sid, "media/full-desktop.jpg", sdir, subject_out_dir
                    )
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
                    "agent_payload": {
                        "jsx": jsx_text,
                        "blueprint_json": lraw,
                    },
                    "source_file": str(lpath.relative_to(root_dir)),
                }

        # 2. Visual facet
        visual_rel = facet_refs.get("visual")
        if visual_rel:
            vpath = sdir / str(visual_rel)
            vraw = _load_json_safe(vpath)
            if isinstance(vraw, dict):
                va = dict(vraw.get("visual_anchor") or {})
                desktop_url = _resolve_subject_media_url(sid, va.get("desktop_crop"), sdir, subject_out_dir)
                mobile_url = _resolve_subject_media_url(sid, va.get("mobile_crop"), sdir, subject_out_dir)
                mapped_states: list[dict[str, Any]] = []
                for st in va.get("states") or []:
                    if not isinstance(st, dict):
                        continue
                    mapped_states.append({
                        "state": st.get("state") or "state",
                        "image": st.get("image"),
                        "media_url": _resolve_subject_media_url(sid, st.get("image"), sdir, subject_out_dir),
                    })
                style_meta = dict(vraw.get("style_and_tokens") or {})
                tokens_full = vraw.get("tokens") or style_meta.get("tokens") or {}
                skeleton_meta = dict(vraw.get("structure_skeleton") or {})
                skeleton_html = vraw.get("skeleton_html") or skeleton_meta.get("html") or ""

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
                        "tokens": tokens_full,
                        "skeleton_html": skeleton_html,
                        "transfer_guide": vraw.get("transfer_guide") or {"adaptation_rules": []},
                    },
                    "source_file": str(vpath.relative_to(root_dir)),
                }

        # 3. Motion facet
        motion_rel = facet_refs.get("motion")
        if motion_rel:
            mpath = sdir / str(motion_rel)
            mdir = mpath.parent
            mraw = _load_json_safe(mpath)
            if isinstance(mraw, dict):
                sandbox_name = str(mraw.get("sandbox_file") or "sandbox.html")
                sandbox_src = mdir / sandbox_name
                sandbox_url = None
                if _copy_file_if_changed(sandbox_src, subject_out_dir / "sandbox.html"):
                    sandbox_url = f"data/subjects/{sid}/sandbox.html"

                css_name = str(mraw.get("css_file") or "motion.css")
                css_path = mdir / css_name
                css_text = css_path.read_text(encoding="utf-8") if css_path.exists() and css_path.is_file() else ""

                contact_sheet_url = _resolve_subject_media_url(sid, mraw.get("contact_sheet"), sdir, subject_out_dir)
                keyframes_out: list[dict[str, Any]] = []
                for kf in mraw.get("keyframes") or []:
                    if not isinstance(kf, dict):
                        continue
                    keyframes_out.append({
                        **kf,
                        "media_url": _resolve_subject_media_url(sid, kf.get("file"), sdir, subject_out_dir),
                    })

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

        # 4. Flows facet
        flows_rel = facet_refs.get("flows")
        if flows_rel:
            fpath = sdir / str(flows_rel)
            fraw = _load_json_safe(fpath)
            if isinstance(fraw, dict):
                facets_out["flows"] = {
                    "human_surface": {
                        "title": fraw.get("title") or meta.get("name") or sid,
                        "document_height_px": fraw.get("document_height_px"),
                        "nav_links": fraw.get("nav_links") or [],
                        "hero_ctas": fraw.get("hero_ctas") or [],
                        "flows": fraw.get("flows") or [],
                    },
                    "agent_payload": {
                        "flows_json": fraw,
                    },
                    "source_file": str(fpath.relative_to(root_dir)),
                }

        # 5. Copy facet
        copy_rel = facet_refs.get("copy")
        if copy_rel:
            cpath = sdir / str(copy_rel)
            craw = _load_json_safe(cpath)
            if isinstance(craw, dict):
                facets_out["copy"] = {
                    "human_surface": {
                        "headline_formula": craw.get("headline_formula") or {},
                        "value_claim": craw.get("value_claim") or {},
                        "contrast_and_proof": craw.get("contrast_and_proof") or [],
                        "microcopy_highlights": craw.get("microcopy_highlights") or [],
                        "tone_markers": craw.get("tone_markers") or [],
                        "do_not_copy": craw.get("do_not_copy") or [],
                    },
                    "agent_payload": {
                        "copy_json": craw,
                    },
                    "source_file": str(cpath.relative_to(root_dir)),
                }

        # 6. Polish facet
        polish_rel = facet_refs.get("polish")
        if polish_rel:
            ppath = sdir / str(polish_rel)
            praw = _load_json_safe(ppath)
            if isinstance(praw, dict):
                facets_out["polish"] = {
                    "human_surface": {
                        "highlights": praw.get("highlights") or [],
                        "accessibility_and_motion": praw.get("accessibility_and_motion") or {},
                        "tradeoffs": praw.get("tradeoffs") or [],
                    },
                    "agent_payload": {
                        "polish_json": praw,
                    },
                    "source_file": str(ppath.relative_to(root_dir)),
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

    # Clean up stale subject output directories
    for child in subjects_out_root.iterdir():
        if child.is_dir() and child.name not in active_ids:
            shutil.rmtree(child, ignore_errors=True)

    return results


def build_workspace_data(
    *, root_dir: Path = ROOT_DIR, out_dir: Path = DEFAULT_OUT_DIR
) -> dict[str, Any]:
    judgment_dir = root_dir / "judgment"
    data_dir = root_dir / "data"
    media_root = out_dir / "media"
    media_root.mkdir(parents=True, exist_ok=True)

    # Clean legacy fragmented media directories if present
    for legacy_name in ("packets", "motions"):
        legacy_dir = media_root / legacy_name
        if legacy_dir.exists() and legacy_dir.is_dir():
            shutil.rmtree(legacy_dir, ignore_errors=True)

    bundle = engine.load_bundle(judgment_dir)
    verdicts = _collect_verdicts(data_dir, media_root, bundle)
    subjects = _collect_subjects(data_dir, root_dir, out_dir)

    payload: dict[str, Any] = {
        "schema_version": 2,
        "generated_at": _now_iso(),
        "counts": {
            "subjects": len(subjects),
            "verdicts": len(verdicts),
            "archetypes": len(bundle["archetypes_doc"]["archetypes"]),
            "presets": len(bundle["presets_doc"]["presets"]),
            "anti_patterns": len(bundle["anti_doc"]["entries"]),
            "upgrade_patterns": len(bundle["upgrade_doc"]["entries"]),
            "proposals": len(bundle["proposals"]),
            "proposals_pending": sum(1 for p in bundle["proposals"] if p.get("status") == "proposed"),
            "calibrations": len(bundle["calibrations"]),
        },
        "subjects": subjects,
        "verdicts": verdicts,
        "brain": {
            "dimensions": bundle["archetypes_doc"]["dimensions"],
            "archetypes": bundle["archetypes_doc"]["archetypes"],
            "presets": bundle["presets_doc"]["presets"],
            "anti_patterns": bundle["anti_doc"]["entries"],
            "upgrade_patterns": bundle["upgrade_doc"]["entries"],
            "proposals": bundle["proposals"],
            "calibrations": bundle["calibrations"],
        },
    }

    out_path = out_dir / "workspace-data.json"
    _atomic_write_json(out_path, payload)
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build normalized WorkspaceData JSON and media bundle for the Product Taste Explorer."
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=DEFAULT_OUT_DIR,
        help=f"Output directory for workspace-data.json and media/ (default: {DEFAULT_OUT_DIR})",
    )
    args = parser.parse_args()
    payload = build_workspace_data(out_dir=args.out_dir)
    c = payload["counts"]
    print(
        f"Built {args.out_dir / 'workspace-data.json'}: "
        f"{c['subjects']} subjects, {c['verdicts']} verdicts, {c['archetypes']} archetypes, "
        f"{c['anti_patterns']} AP, {c['upgrade_patterns']} UP, {c['calibrations']} calibrations"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

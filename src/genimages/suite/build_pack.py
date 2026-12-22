"""Slice Build Pack exporter for handing off a self-contained engineering bundle (T-92 · ADR-025).

Generates:
  - README.md
  - slice-context.json
  - tokens.css
  - tokens.json
  - types.ts
  - visual-contract.json
  - briefs.json
  - prototypes/<sid>.prototype.html
  - components/<cid>.preview.html
  - assets/<filename> (real bound processed assets existing on disk)
"""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import unquote

from ..contracts.token_export import export_design_tokens

if TYPE_CHECKING:
    from .product_service import ProductService


def _resolve_disk_asset(svc: "ProductService", *, uri: str = "", raw_path: str = "", run_id: str = "", artifact_id: str = "") -> Path | None:
    """Resolve a bound asset reference to an existing file on disk under workspace or reference store."""
    if raw_path:
        candidate = Path(raw_path).expanduser()
        if not candidate.is_absolute():
            candidate = (svc.wstore.root_dir / candidate).resolve()
        if candidate.is_file():
            return candidate

    clean_uri = str(uri or "").strip().split("?", 1)[0]
    if clean_uri.startswith("/files/"):
        rel = clean_uri[len("/files/") :]
        parts = rel.split("/", 1)
        if len(parts) == 2:
            try:
                rdir = svc.wstore.run_dir_for(unquote(parts[0]))
                target = (rdir / unquote(parts[1])).resolve()
                if str(target).startswith(str(rdir.resolve())) and target.is_file():
                    return target
            except ValueError:
                pass
    elif clean_uri.startswith("/api/references/assets/"):
        fname = unquote(clean_uri[len("/api/references/assets/") :])
        resolved = svc.reference_store.resolve_asset_path(fname)
        if resolved is not None:
            return resolved[0]

    if run_id:
        try:
            rec = svc.wstore.load_run(run_id)
            rdir = svc.wstore.run_dir_for(run_id)
            for art in rec.artifacts:
                if artifact_id and art.artifact_id != artifact_id:
                    continue
                rel_p = str(getattr(art, "relative_path", "") or getattr(art, "path", "") or "").strip()
                if rel_p:
                    target = (rdir / rel_p).resolve()
                    if target.is_file():
                        return target
        except Exception:
            pass
    return None


def build_slice_pack_files(
    svc: "ProductService",
    product_id: str,
    slice_id: str = "",
) -> dict[str, bytes]:
    """Build all files for a product or slice build pack as `{relative_path: bytes}`."""
    project = svc.get_project(product_id)
    hydrated = svc.hydrate(project, view="full")

    clean_slice = str(slice_id or "").strip()
    node_ids = {n.screen_id for n in project.nodes}
    is_screen_scope = False
    if clean_slice.startswith("screen:"):
        focus_str = clean_slice
        clean_slice = clean_slice.split(":", 1)[1].strip()
        is_screen_scope = True
    elif clean_slice.startswith("slice:"):
        focus_str = clean_slice
        clean_slice = clean_slice.split(":", 1)[1].strip()
    elif clean_slice and clean_slice in node_ids:
        focus_str = f"screen:{clean_slice}"
        is_screen_scope = True
    elif clean_slice:
        focus_str = f"slice:{clean_slice}"
    else:
        focus_str = ""

    slice_ctx = svc.get_focused_context(project.id, focus=focus_str)
    types_payload = svc.export_typescript_types(project.id)

    tokens_css = f"/* No design system linked for product {project.id} */\n:root {{}}\n"
    tokens_json = json.dumps({"$description": f"No design tokens linked for {project.id}"}, ensure_ascii=False, indent=2) + "\n"
    visual_contract_dict: dict[str, Any] = {"group": project.visual_group, "bindings": []}
    bundle = None
    if project.visual_group:
        try:
            bundle = svc.design_store.load_bundle(project.visual_group)
            if bundle.design_system is not None:
                tokens_css = export_design_tokens(bundle.design_system, fmt="css")
                tokens_json = export_design_tokens(bundle.design_system, fmt="w3c-json")
            visual_contract_dict = bundle.visual_contract.to_dict()
        except Exception:
            bundle = None

    # Determine screens and components in scope
    if is_screen_scope and clean_slice:
        scoped_nodes = [n for n in project.nodes if n.screen_id == clean_slice]
        scoped_sids = [n.screen_id for n in scoped_nodes]
    elif clean_slice and isinstance((slice_ctx.get("focus_data") or {}).get("screens"), list):
        scoped_sids = [str(s.get("screen_id") or "") for s in slice_ctx["focus_data"]["screens"] if s.get("screen_id")]
        scoped_nodes = [n for n in project.nodes if n.screen_id in scoped_sids]
    else:
        scoped_nodes = list(project.nodes)
        scoped_sids = [n.screen_id for n in scoped_nodes]

    scoped_sid_set = set(scoped_sids)
    if clean_slice:
        scoped_components = [
            c
            for c in project.components
            if any(s in scoped_sid_set for s in c.used_by_screens)
            or any(rb.split("#", 1)[0].lower() in scoped_sid_set for rb in c.region_bindings)
            or not c.used_by_screens
        ]
    else:
        scoped_components = list(project.components)

    files: dict[str, bytes] = {}
    files["slice-context.json"] = (json.dumps(slice_ctx, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    files["tokens.css"] = tokens_css.encode("utf-8")
    files["tokens.json"] = tokens_json.encode("utf-8")
    files["types.ts"] = (types_payload.get("typescript") or "").encode("utf-8")
    files["visual-contract.json"] = (json.dumps(visual_contract_dict, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    files["briefs.json"] = (
        json.dumps([b.to_dict() for b in project.asset_briefs], ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    proto_files: list[str] = []
    for node in scoped_nodes:
        if node.prototype_html.strip():
            rel = f"prototypes/{node.screen_id}.prototype.html"
            files[rel] = node.prototype_html.encode("utf-8")
            proto_files.append(rel)

    comp_files: list[str] = []
    for comp in scoped_components:
        if comp.preview_html.strip():
            rel = f"components/{comp.component_id}.preview.html"
            files[rel] = comp.preview_html.encode("utf-8")
            comp_files.append(rel)

    # Collect real bound assets from visual contract, hydrated assets, and node.bound_assets
    asset_paths: list[tuple[str, Path]] = []
    seen_resolved: set[Path] = set()

    def _add_asset(label_hint: str, disk_path: Path | None) -> None:
        if disk_path is None or not disk_path.is_file():
            return
        resolved = disk_path.resolve()
        if resolved in seen_resolved:
            return
        seen_resolved.add(resolved)
        asset_paths.append((label_hint, resolved))

    if bundle is not None:
        for binding in bundle.visual_contract.bindings:
            p = _resolve_disk_asset(
                svc,
                raw_path=binding.path,
                run_id=binding.run_id,
                artifact_id=binding.artifact_id,
            )
            _add_asset(binding.binding_id, p)

    for asset_entry in hydrated.get("assets") or []:
        if not isinstance(asset_entry, dict):
            continue
        p = _resolve_disk_asset(
            svc,
            uri=str(asset_entry.get("url") or asset_entry.get("image_url") or ""),
            raw_path=str(asset_entry.get("path") or asset_entry.get("file_path") or ""),
            run_id=str(asset_entry.get("run_id") or ""),
            artifact_id=str(asset_entry.get("artifact_id") or ""),
        )
        _add_asset(str(asset_entry.get("binding_id") or asset_entry.get("id") or ""), p)

    for node in scoped_nodes:
        for ref in node.bound_assets:
            p = _resolve_disk_asset(
                svc,
                uri=ref.uri,
                raw_path=str(ref.metadata.get("path") or ""),
                run_id=str(ref.metadata.get("run_id") or ""),
                artifact_id=str(ref.metadata.get("artifact_id") or ""),
            )
            _add_asset(ref.resource_id or node.screen_id, p)

    asset_files: list[str] = []
    used_asset_names: set[str] = set()
    for hint, disk_path in asset_paths:
        fname = disk_path.name
        if fname in used_asset_names:
            stem = disk_path.stem
            suffix = disk_path.suffix
            prefix = (hint or "asset").replace("/", "-").replace(" ", "-")[:24]
            fname = f"{prefix}-{stem}{suffix}"
        idx = 2
        while fname in used_asset_names:
            fname = f"{disk_path.stem}-{idx}{disk_path.suffix}"
            idx += 1
        used_asset_names.add(fname)
        rel = f"assets/{fname}"
        files[rel] = disk_path.read_bytes()
        asset_files.append(rel)

    readme_lines = [
        f"# {project.title} — Slice Build Pack",
        "",
        f"- **Product ID**: `{project.id}`",
        f"- **Revision**: `{project.rev}`",
        f"- **Slice**: `{clean_slice or 'full-product'}`",
        f"- **Visual Group**: `{project.visual_group or '(none)'}`",
        "",
        "## Included Artifacts",
        "- `slice-context.json` — Focused vertical-slice design context",
        "- `tokens.css` / `tokens.json` — Design tokens (CSS Variables & W3C DTCG JSON)",
        "- `types.ts` — Generated TypeScript domain contracts",
        "- `visual-contract.json` — Visual contract bindings & region specs",
        f"- `briefs.json` — Asset briefs ({len(project.asset_briefs)} items)",
        f"- `prototypes/` — {len(proto_files)} interactive HTML prototype(s)",
        f"- `components/` — {len(comp_files)} live component preview(s)",
        f"- `assets/` — {len(asset_files)} bound visual asset file(s)",
        "",
        "## Screens in Scope",
    ]
    for node in scoped_nodes:
        readme_lines.append(f"- `{node.screen_id}` ({node.route}) — {node.title}")
    readme_lines.extend(
        [
            "",
            "## Verification Gate",
            f"```bash\n.venv/bin/genimages product verify {project.id}\n```",
            "",
        ]
    )
    files["README.md"] = "\n".join(readme_lines).encode("utf-8")
    return files


def build_slice_pack_zip_bytes(svc: "ProductService", product_id: str, slice_id: str = "") -> bytes:
    """Return an in-memory ZIP archive containing the Slice Build Pack."""
    files = build_slice_pack_files(svc, product_id, slice_id=slice_id)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel_path in sorted(files.keys()):
            zf.writestr(rel_path, files[rel_path])
    return buf.getvalue()


def export_slice_build_pack(
    svc: "ProductService",
    product_id: str,
    slice_id: str = "",
    *,
    out_dir: str | Path,
) -> dict[str, Any]:
    """Write all Slice Build Pack files to `out_dir` and return a manifest summary."""
    files = build_slice_pack_files(svc, product_id, slice_id=slice_id)
    target_dir = Path(out_dir).expanduser().resolve()
    target_dir.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    for rel_path, content in sorted(files.items()):
        dest = target_dir / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)
        total_bytes += len(content)
    return {
        "product_id": product_id,
        "slice_id": slice_id,
        "out_dir": str(target_dir),
        "files_count": len(files),
        "total_bytes": total_bytes,
        "files": sorted(files.keys()),
    }

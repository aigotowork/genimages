"""Group-scoped persistence for ProductProfile, DesignSystemSpec, and VisualContract.

Each group owns its own bundle under `<workspace>/_design/<group_slug>.json`,
eliminating the single repo-root PRODUCT.md / DESIGN.md bottleneck.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from ..contracts.design_system import (
    DesignSystemSpec,
    GroupDesignBundle,
    ProductProfile,
    VisualBinding,
    VisualContract,
    VisualRole,
)
from ..contracts.prd import VALID_PLATFORMS, VALID_STATES, PrdScreenSpec, ProductPRD
from ..contracts.product_workbench import ProductBrief, WireframeBlock
from ..contracts.resource_graph import (
    DesignRevision,
    RevisionStatus,
    compute_design_hash,
    compute_screen_hash,
)
from .workspace import slugify


class DesignSystemStore:
    """Persists per-group design profiles, visual worlds, and visual contracts."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.design_dir = self.root_dir / "_design"
        self.projection_dir = self.design_dir / "_projected"

    def ensure_dirs(self) -> None:
        self.design_dir.mkdir(parents=True, exist_ok=True)
        self.projection_dir.mkdir(parents=True, exist_ok=True)

    def _bundle_path(self, group: str) -> Path:
        slug = slugify(group, max_len=48)
        return self.design_dir / f"{slug}.json"

    @contextlib.contextmanager
    def _group_lock(self, group: str) -> Iterator[None]:
        self.ensure_dirs()
        lock_dir = self.design_dir / ".locks"
        lock_dir.mkdir(parents=True, exist_ok=True)
        lock_path = lock_dir / f"{slugify(group, max_len=48)}.lock"
        with lock_path.open("a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)

    def _atomic_write_json(self, path: Path, payload: dict[str, Any]) -> None:
        self.ensure_dirs()
        fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            os.replace(tmp_name, path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def find_linked_product_id(self, group: str) -> str | None:
        """Scan `_products/*/meta.json` (read-only) for a ProductProject linked to `group`."""
        name = group.strip()
        if not name:
            return None
        products_dir = self.root_dir / "_products"
        if not products_dir.is_dir():
            return None
        target_lower = name.lower()
        target_slug = slugify(name, max_len=48)
        for entry in sorted(products_dir.iterdir()):
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            meta_path = entry / "meta.json"
            if not meta_path.is_file():
                continue
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
            except Exception:
                continue
            if not isinstance(meta, dict):
                continue
            vg = str(meta.get("visual_group") or "").strip()
            if not vg:
                continue
            if vg.lower() == target_lower or slugify(vg, max_len=48) == target_slug:
                return str(meta.get("id") or entry.name).strip() or entry.name
        return None

    def load_bundle(self, group: str, *, reconcile_product: bool = True) -> GroupDesignBundle:
        name = group.strip()
        if not name:
            raise ValueError("group 名称不能为空")
        path = self._bundle_path(name)
        if not path.is_file():
            bundle = GroupDesignBundle.empty(name)
        else:
            data = json.loads(path.read_text(encoding="utf-8"))
            bundle = GroupDesignBundle.from_dict(data)
        if reconcile_product:
            pid = self.find_linked_product_id(name)
            if pid:
                from .product_store import ProductProjectStore, overlay_product_onto_bundle

                try:
                    project = ProductProjectStore(self.root_dir).load(pid)
                except Exception:
                    project = None
                if project is not None:
                    return overlay_product_onto_bundle(bundle, project)
        return bundle

    def save_bundle(self, bundle: GroupDesignBundle) -> Path:
        bundle.product.validate()
        bundle.design_system.validate()
        for binding in bundle.visual_contract.bindings:
            binding.validate()
        if bundle.prd is not None:
            bundle.prd.validate()
        path = self._bundle_path(bundle.group)
        self._atomic_write_json(path, bundle.to_dict())
        return path

    def list_bundles(self) -> list[GroupDesignBundle]:
        if not self.design_dir.is_dir():
            return []
        bundles: list[GroupDesignBundle] = []
        seen_slugs: set[str] = set()
        for path in sorted(self.design_dir.glob("*.json")):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if not isinstance(data, dict):
                    continue
                # Skip standalone exported contracts or arbitrary JSON files that are not GroupDesignBundles
                if "product" not in data and "design_system" not in data and "visual_contract" not in data:
                    continue
                bundle = GroupDesignBundle.from_dict(data)
                key = slugify(bundle.group, max_len=48)
                if key in seen_slugs:
                    continue
                seen_slugs.add(key)
                bundles.append(bundle)
            except Exception:
                continue
        return bundles

    def save_product(self, profile: ProductProfile) -> GroupDesignBundle:
        profile.validate()
        with self._group_lock(profile.group):
            bundle = self.load_bundle(profile.group, reconcile_product=False)
            bundle.product = profile
            self.save_bundle(bundle)
            return bundle

    def save_design_system(self, spec: DesignSystemSpec) -> GroupDesignBundle:
        spec.validate()
        with self._group_lock(spec.group):
            bundle = self.load_bundle(spec.group, reconcile_product=False)
            bundle.design_system = spec
            self.save_bundle(bundle)
            return bundle

    def save_prd(self, prd: ProductPRD, *, preserve_revisions: bool = True) -> GroupDesignBundle:
        prd.validate()
        with self._group_lock(prd.group):
            bundle = self.load_bundle(prd.group, reconcile_product=False)
            if preserve_revisions and bundle.prd is not None:
                if prd.brief is None and bundle.prd.brief is not None:
                    prd.brief = bundle.prd.brief
                old_by_id = {s.screen_id: s for s in bundle.prd.screens}
                for screen in prd.screens:
                    old = old_by_id.get(screen.screen_id)
                    if old is None:
                        continue
                    if not screen.revisions and old.revisions:
                        screen.revisions = {ck: list(chain) for ck, chain in old.revisions.items()}
                    if not screen.binding_ids and old.binding_ids:
                        screen.binding_ids = dict(old.binding_ids)
                    if not screen.wireframe_blocks and old.wireframe_blocks:
                        screen.wireframe_blocks = list(old.wireframe_blocks)
            bundle.prd = prd
            if prd.brief is not None:
                bundle.brief = prd.brief
            self.save_bundle(bundle)
            return bundle

    def save_brief(self, group: str, brief: ProductBrief) -> GroupDesignBundle:
        brief.validate()
        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            bundle.brief = brief
            if bundle.prd is not None:
                bundle.prd.brief = brief
            self.save_bundle(bundle)
            return bundle

    def save_screen_wireframe(
        self,
        group: str,
        screen_id: str,
        blocks: list[WireframeBlock],
    ) -> GroupDesignBundle:
        for b in blocks:
            b.validate()
        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            if bundle.prd is None:
                raise ValueError(f"Group {group} 尚未设置 ProductPRD")
            screen = bundle.prd.get_screen(screen_id)
            if screen is None:
                raise ValueError(f"ProductPRD({group}) 中找不到 screen_id: {screen_id}")
            screen.wireframe_blocks = list(blocks)
            self.save_bundle(bundle)
            return bundle

    def bind_prd_screen_cell(
        self,
        group: str,
        screen_id: str,
        platform: str,
        state: str,
        binding_id: str,
    ) -> GroupDesignBundle:
        bid = binding_id.strip()
        if not bid:
            raise ValueError("binding_id 不能为空")
        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            if bundle.prd is None:
                raise ValueError(f"Group {group} 尚未设置 ProductPRD")
            screen = bundle.prd.get_screen(screen_id)
            if screen is None:
                raise ValueError(f"ProductPRD({group}) 中找不到 screen_id: {screen_id}")
            cell_key = screen.cell_key(platform, state)
            screen.binding_ids[cell_key] = bid
            self.save_bundle(bundle)
            return bundle

    def _resolve_anchor_revision_id(
        self,
        bundle: GroupDesignBundle,
        *,
        exclude_screen_id: str = "",
    ) -> str:
        if bundle.prd is None:
            return ""
        for anchor in bundle.prd.anchor_screens():
            if exclude_screen_id and anchor.screen_id == exclude_screen_id:
                continue
            for plat in anchor.platforms:
                for st in anchor.states:
                    adopted = anchor.adopted_revision(plat, st)
                    if adopted is not None:
                        return adopted.revision_id
            for chain in anchor.revisions.values():
                for rev in chain:
                    if rev.status == RevisionStatus.ADOPTED:
                        return rev.revision_id
        return ""

    def _sync_slot_binding(
        self,
        bundle: GroupDesignBundle,
        screen: PrdScreenSpec,
        platform: str,
        state: str,
        rev: DesignRevision,
    ) -> str:
        cell_key = screen.cell_key(platform, state)
        binding_id = (
            screen.binding_ids.get(cell_key)
            or rev.binding_id
            or f"{screen.screen_id}-{platform.strip().lower()}-{state.strip().lower()}"
        )
        existing = next((b for b in bundle.visual_contract.bindings if b.binding_id == binding_id), None)
        if existing is not None:
            updated = VisualBinding(
                binding_id=binding_id,
                role=existing.role,
                run_id=rev.run_id,
                artifact_id=rev.artifact_id,
                path=rev.path,
                label=existing.label or f"{screen.title} ({cell_key})",
                scope=existing.scope,
                decision_ref=existing.decision_ref,
                criteria=list(existing.criteria),
                regions=list(existing.regions),
                notes=rev.notes or existing.notes,
            )
        else:
            updated = VisualBinding(
                binding_id=binding_id,
                role=VisualRole.INSPIRATION,
                run_id=rev.run_id,
                artifact_id=rev.artifact_id,
                path=rev.path,
                label=f"{screen.title} ({cell_key})",
                notes=rev.notes,
            )
        bundle.visual_contract.add_or_replace(updated)
        screen.binding_ids[cell_key] = binding_id
        rev.binding_id = binding_id
        return binding_id

    def append_screen_revision(
        self,
        group: str,
        screen_id: str,
        platform: str = "web",
        state: str = "default",
        *,
        run_id: str = "",
        artifact_id: str = "",
        path: str = "",
        adopt: bool = False,
        notes: str = "",
        auto_bind_contract: bool = True,
    ) -> tuple[GroupDesignBundle, DesignRevision]:
        plat = platform.strip().lower() or "web"
        st = state.strip().lower() or "default"
        if plat not in VALID_PLATFORMS:
            raise ValueError(f"不支持的 platform: {plat}（可选：{sorted(VALID_PLATFORMS)}）")
        if st not in VALID_STATES:
            raise ValueError(f"不支持的 state: {st}（可选：{sorted(VALID_STATES)}）")
        rid = run_id.strip()
        aid = artifact_id.strip()
        resolved_path = path.strip()

        if rid and aid and not resolved_path:
            from .workspace import WorkspaceStore

            try:
                ws = WorkspaceStore(self.root_dir)
                run_dir, manifest = ws.load_manifest(rid)
                art = next((a for a in manifest.artifacts if a.id == aid), None)
                if art is not None:
                    candidate = (run_dir / art.path).resolve()
                    if candidate.is_file():
                        resolved_path = str(candidate)
            except Exception:
                pass

        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            if bundle.prd is None:
                raise ValueError(f"Group {group} 尚未设置 ProductPRD")
            screen = bundle.prd.get_screen(screen_id)
            if screen is None:
                raise ValueError(f"ProductPRD({group}) 中找不到 screen_id: {screen_id}")

            screen_hash = compute_screen_hash(screen)
            design_hash = compute_design_hash(bundle.design_system)
            anchor_rev_id = self._resolve_anchor_revision_id(bundle, exclude_screen_id=screen.screen_id)

            rev = DesignRevision(
                run_id=rid,
                artifact_id=aid,
                path=resolved_path,
                prd_screen_hash=screen_hash,
                design_system_hash=design_hash,
                anchor_revision_id=anchor_rev_id,
                notes=notes.strip(),
            )
            screen.append_revision(plat, st, rev, adopt=adopt)
            if adopt and auto_bind_contract:
                self._sync_slot_binding(bundle, screen, plat, st, rev)
            self.save_bundle(bundle)
            return bundle, rev

    def adopt_screen_revision(
        self,
        group: str,
        screen_id: str,
        platform: str,
        state: str,
        revision_id: str,
    ) -> tuple[GroupDesignBundle, DesignRevision]:
        plat = platform.strip().lower() or "web"
        st = state.strip().lower() or "default"
        if plat not in VALID_PLATFORMS:
            raise ValueError(f"不支持的 platform: {plat}（可选：{sorted(VALID_PLATFORMS)}）")
        if st not in VALID_STATES:
            raise ValueError(f"不支持的 state: {st}（可选：{sorted(VALID_STATES)}）")
        rev_id = revision_id.strip()
        if not rev_id:
            raise ValueError("revision_id 不能为空")

        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            if bundle.prd is None:
                raise ValueError(f"Group {group} 尚未设置 ProductPRD")
            screen = bundle.prd.get_screen(screen_id)
            if screen is None:
                raise ValueError(f"ProductPRD({group}) 中找不到 screen_id: {screen_id}")

            rev = screen.adopt_revision(plat, st, rev_id)
            self._sync_slot_binding(bundle, screen, plat, st, rev)
            self.save_bundle(bundle)
            return bundle, rev

    def upsert_binding(self, group: str, binding: VisualBinding) -> GroupDesignBundle:
        binding.validate()
        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            bundle.visual_contract.add_or_replace(binding)
            self.save_bundle(bundle)
            return bundle

    def remove_binding(self, group: str, binding_id: str) -> tuple[GroupDesignBundle, bool]:
        with self._group_lock(group):
            bundle = self.load_bundle(group, reconcile_product=False)
            removed = bundle.visual_contract.remove(binding_id)
            if removed:
                self.save_bundle(bundle)
            return bundle, removed

    def _hydrate_binding_paths(self, contract: VisualContract) -> VisualContract:
        """Auto-resolve missing path from workspace manifests so exported contracts work standalone."""
        from .workspace import WorkspaceStore

        ws: WorkspaceStore | None = None
        for b in contract.bindings:
            if b.path or not (b.run_id and b.artifact_id):
                continue
            if ws is None:
                ws = WorkspaceStore(self.root_dir)
            try:
                run_dir, manifest = ws.load_manifest(b.run_id)
                art = next((a for a in manifest.artifacts if a.id == b.artifact_id), None)
                if art is not None:
                    resolved = (run_dir / art.path).resolve()
                    if resolved.is_file():
                        b.path = str(resolved)
            except Exception:
                continue
        return contract

    def export_visual_contract(self, group: str, out_path: str | Path | None = None) -> tuple[VisualContract, Path | None]:
        bundle = self.load_bundle(group)
        contract = self._hydrate_binding_paths(bundle.visual_contract)
        written: Path | None = None
        if out_path is not None:
            target = Path(out_path).expanduser().resolve()
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(
                json.dumps(contract.to_dict(), ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            written = target
        return contract, written

    def project_design_md(self, group: str, out_path: str | Path | None = None) -> Path:
        """Project a group's DesignSystemSpec to a standalone DESIGN.md file on demand."""
        self.ensure_dirs()
        bundle = self.load_bundle(group)
        md_text = bundle.design_system.project_design_md()
        if out_path is not None:
            target = Path(out_path).expanduser().resolve()
            target.parent.mkdir(parents=True, exist_ok=True)
        else:
            group_dir = self.projection_dir / slugify(group, max_len=48)
            group_dir.mkdir(parents=True, exist_ok=True)
            target = group_dir / "DESIGN.md"
        target.write_text(md_text, encoding="utf-8")
        return target

"""Infinite Canvas lineage graph builder and persistent spatial layout store."""

from __future__ import annotations

import json
import math
import threading
from pathlib import Path
from typing import Any

from ..contracts.models import ArtifactKind, ArtifactRecord, RunManifest
from .workspace import WorkspaceStore


def _node_id(run_id: str, artifact_id: str) -> str:
    return f"{run_id}::{artifact_id}"


def _pack_node_id(run_id: str, pack_key: str) -> str:
    return f"{run_id}::__pack__:{pack_key}"


def _default_node_size(kind: str, width: int, height: int, node_type: str = "artifact") -> tuple[int, int]:
    if node_type == "sprite_pack":
        return (300, 276)
    if node_type == "states_pack":
        return (300, 250)
    if kind == ArtifactKind.DESIGN_SYSTEM.value:
        return (360, 224)
    if kind == ArtifactKind.PROTO_FRAME.value:
        if height > width * 1.35:
            return (210, 410)
        return (260, 220)
    if kind in (ArtifactKind.ANIMATION_GIF.value, ArtifactKind.ANIMATION_WEBP.value):
        return (240, 250)
    if kind == ArtifactKind.SPRITE_ASSET.value:
        return (176, 198)
    if width > 0 and height > 0:
        ratio = width / max(1, height)
        if ratio >= 1.3:
            return (310, 210)
        if ratio <= 0.78:
            return (210, 340)
    return (250, 250)


def _split_column(
    ids: list[str],
    by_id: dict[str, dict[str, Any]],
    gap: float,
    max_h: float,
) -> list[list[str]]:
    """Break one lineage depth column into side-by-side sub-columns when it gets too tall."""
    if len(ids) <= 1:
        return [ids]
    total = sum(float(by_id[nid]["height"]) for nid in ids) + gap * (len(ids) - 1)
    if total <= max_h:
        return [ids]
    k = max(2, int(math.ceil(total / max_h)))
    target = total / k
    cols: list[list[str]] = [[]]
    cur_h = 0.0
    for nid in ids:
        h = float(by_id[nid]["height"])
        add = h if not cols[-1] else h + gap
        if cols[-1] and len(cols) < k and cur_h + add > target:
            cols.append([nid])
            cur_h = h
        else:
            cols[-1].append(nid)
            cur_h += add
    return cols


class CanvasLayoutStore:
    """Persists per-scope node positions, pinned sub-items, and viewport transform in canvas.json."""

    def __init__(self, root_dir: Path) -> None:
        self.canvas_file = root_dir / "canvas.json"
        self._lock = threading.Lock()

    def _load_all(self) -> dict[str, Any]:
        if not self.canvas_file.is_file():
            return {"scopes": {}}
        try:
            data = json.loads(self.canvas_file.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {"scopes": {}}
        except json.JSONDecodeError:
            return {"scopes": {}}

    def _write_all(self, data: dict[str, Any]) -> None:
        self.canvas_file.parent.mkdir(parents=True, exist_ok=True)
        self.canvas_file.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    def get_scope(self, scope: str) -> dict[str, Any]:
        with self._lock:
            data = self._load_all()
            scopes = data.get("scopes") or {}
            entry = scopes.get(scope) or {}
            return {
                "positions": dict(entry.get("positions") or {}),
                "pinned": list(entry.get("pinned") or []),
                "viewport": entry.get("viewport"),
            }

    def update_scope(
        self,
        scope: str,
        *,
        positions: dict[str, dict[str, float]] | None = None,
        viewport: dict[str, float] | None = None,
        reset: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            data = self._load_all()
            scopes = data.setdefault("scopes", {})
            prev = dict(scopes.get(scope) or {})
            entry = {"pinned": list(prev.get("pinned") or [])} if reset else prev
            pos_map = {} if reset else dict(entry.get("positions") or {})
            if positions:
                for nid, pt in positions.items():
                    if isinstance(pt, dict) and "x" in pt and "y" in pt:
                        pos_map[str(nid)] = {"x": round(float(pt["x"]), 1), "y": round(float(pt["y"]), 1)}
            entry["positions"] = pos_map
            if viewport is not None:
                entry["viewport"] = {
                    "x": round(float(viewport.get("x", 0)), 1),
                    "y": round(float(viewport.get("y", 0)), 1),
                    "zoom": round(float(viewport.get("zoom", 1)), 3),
                }
            scopes[scope] = entry
            self._write_all(data)
            return entry

    def toggle_pin(
        self,
        scope: str,
        node_id: str,
        *,
        pinned: bool = True,
        pos: dict[str, float] | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            data = self._load_all()
            scopes = data.setdefault("scopes", {})
            entry = dict(scopes.get(scope) or {})
            pin_list: list[str] = list(entry.get("pinned") or [])
            if pinned and node_id not in pin_list:
                pin_list.append(node_id)
            elif not pinned and node_id in pin_list:
                pin_list.remove(node_id)
            entry["pinned"] = pin_list
            if pinned and pos and "x" in pos and "y" in pos:
                pos_map = dict(entry.get("positions") or {})
                pos_map[node_id] = {"x": round(float(pos["x"]), 1), "y": round(float(pos["y"]), 1)}
                entry["positions"] = pos_map
            scopes[scope] = entry
            self._write_all(data)
            return entry


class CanvasGraphBuilder:
    """Builds a compact spatial lineage DAG (with sprite/state packs) across runs in a WorkspaceStore."""

    def __init__(self, store: WorkspaceStore) -> None:
        self.store = store
        self.layout_store = CanvasLayoutStore(store.root_dir)

    def resolve_lineage_refs(self, ref_paths: list[str]) -> list[dict[str, str]]:
        """Map local file paths inside runs_dir back to {run_id, artifact_id, path, relation}."""
        runs_root = self.store.runs_dir.resolve()
        resolved: list[dict[str, str]] = []
        seen: set[tuple[str, str]] = set()
        manifest_cache: dict[str, RunManifest] = {}
        for raw_p in ref_paths:
            if not raw_p or raw_p.startswith(("http://", "https://")):
                continue
            try:
                p = Path(raw_p).expanduser().resolve()
                rel_to_runs = p.relative_to(runs_root)
            except (OSError, ValueError):
                continue
            parts = rel_to_runs.parts
            if len(parts) < 2:
                continue
            run_id = parts[0]
            rel_inside = "/".join(parts[1:])
            if run_id not in manifest_cache:
                try:
                    _, manifest_cache[run_id] = self.store.load_manifest(run_id)
                except FileNotFoundError:
                    continue
            manifest = manifest_cache[run_id]
            matched_art = next((a for a in manifest.artifacts if a.path == rel_inside), None)
            if matched_art is None:
                matched_art = next((a for a in manifest.artifacts if a.source_raw == rel_inside), None)
            art_id = matched_art.id if matched_art else ""
            key = (run_id, art_id)
            if key in seen:
                continue
            seen.add(key)
            resolved.append({
                "run_id": run_id,
                "artifact_id": art_id,
                "path": rel_inside,
                "relation": "style-ref",
            })
        return resolved

    def build(
        self,
        *,
        group: str = "",
        mode: str = "",
        status: str = "",
        starred: bool = False,
        q: str = "",
        include_archived: bool = False,
        active_tasks: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        scope = f"group:{group}" if group else (f"mode:{mode}" if mode else "all")
        saved = self.layout_store.get_scope(scope)
        saved_pos: dict[str, dict[str, float]] = saved.get("positions") or {}
        pinned_set: set[str] = set(saved.get("pinned") or [])

        all_runs = self.store.list_runs(include_archived=True)
        runs = [r for r in all_runs if r.archived] if include_archived else [r for r in all_runs if not r.archived]
        if group:
            runs = [r for r in runs if r.group == group]
        if mode:
            runs = [r for r in runs if r.mode.value == mode]
        if status:
            runs = [r for r in runs if r.review_status == status]
        if starred:
            runs = [r for r in runs if r.starred]
        q_low = q.strip().lower()
        if q_low:
            runs = [
                r
                for r in runs
                if q_low in f"{r.title} {r.prompt} {r.context} {r.group} {' '.join(r.tags)}".lower()
            ]
        runs.sort(key=lambda r: r.created_at)
        group_color_map = {g.name: g.color for g in self.store.list_groups()}

        nodes: list[dict[str, Any]] = []
        edges: list[dict[str, Any]] = []
        node_by_id: dict[str, dict[str, Any]] = {}
        run_entry_nodes: dict[str, list[str]] = {}
        run_anchor_node: dict[str, str] = {}
        artifact_to_owner_node: dict[tuple[str, str], str] = {}
        raw_to_node_ids: dict[tuple[str, str], list[str]] = {}
        edge_seen: set[tuple[str, str, str]] = set()

        def _add_edge(src: str, dst: str, relation: str, label: str = "") -> None:
            if not src or not dst or src == dst:
                return
            if src not in node_by_id or dst not in node_by_id:
                return
            key = (src, dst, relation)
            if key in edge_seen:
                return
            edge_seen.add(key)
            edges.append({"id": f"{src}->{dst}:{relation}", "from": src, "to": dst, "relation": relation, "label": label})

        def _run_ver(run_dir: Path) -> str:
            try:
                return str((run_dir / "manifest.json").stat().st_mtime_ns)
            except OSError:
                return "0"

        def _art_item_dict(manifest: RunManifest, run_dir: Path, art: ArtifactRecord) -> dict[str, Any]:
            aid = _node_id(manifest.run_id, art.id)
            return {
                "node_id": aid,
                "run_id": manifest.run_id,
                "artifact_id": art.id,
                "kind": art.kind.value,
                "title": art.label or art.id,
                "path": art.path,
                "abs_path": str((run_dir / art.path).resolve()),
                "img_width": art.width,
                "img_height": art.height,
                "review_status": art.review_status or manifest.review_status,
                "starred": art.starred or manifest.starred,
                "pinned": aid in pinned_set,
                "version": _run_ver(run_dir),
            }

        def _make_artifact_node(
            manifest: RunManifest,
            run_dir: Path,
            art: ArtifactRecord,
            role: str,
            variant: str,
            stage: int,
            job_key: str,
            *, 
            from_pack: str = "",
        ) -> dict[str, Any]:
            nid = _node_id(manifest.run_id, art.id)
            w, h = _default_node_size(art.kind.value, art.width, art.height)
            return {
                "id": nid,
                "node_type": "artifact",
                "run_id": manifest.run_id,
                "artifact_id": art.id,
                "mode": manifest.mode.value,
                "kind": art.kind.value,
                "role": role,
                "variant": variant,
                "title": art.label or manifest.title,
                "run_title": manifest.title,
                "group": manifest.group,
                "path": art.path,
                "abs_path": str((run_dir / art.path).resolve()),
                "img_width": art.width,
                "img_height": art.height,
                "width": w,
                "height": h,
                "review_status": art.review_status or manifest.review_status,
                "starred": art.starred or manifest.starred,
                "created_at": manifest.created_at,
                "stage": stage,
                "job_key": job_key,
                "from_pack": from_pack,
                "pinned": nid in pinned_set,
                "version": _run_ver(run_dir),
            }

        def _register_node(node: dict[str, Any], run_nodes: list[str], source_raw: str | None = None) -> None:
            nid = node["id"]
            nodes.append(node)
            node_by_id[nid] = node
            run_nodes.append(nid)
            if node.get("artifact_id"):
                artifact_to_owner_node[(node["run_id"], node["artifact_id"])] = nid
            if source_raw:
                raw_to_node_ids.setdefault((node["run_id"], source_raw), []).append(nid)
            if node.get("path"):
                raw_to_node_ids.setdefault((node["run_id"], node["path"]), []).append(nid)

        for manifest in runs:
            run_dir = self.store.run_dir_for(manifest.run_id)
            job_by_raw: dict[str, Any] = {}
            for job in manifest.jobs:
                for rp in job.raw_paths:
                    job_by_raw[rp] = job

            run_nodes: list[str] = []
            m_mode = manifest.mode.value
            arts = manifest.artifacts

            if m_mode == "spirits-assets":
                sprites = [a for a in arts if a.kind == ArtifactKind.SPRITE_ASSET]
                if len(sprites) > 1:
                    pack_id = _pack_node_id(manifest.run_id, "sprites")
                    pw, ph = _default_node_size(ArtifactKind.SPRITE_ASSET.value, 0, 0, node_type="sprite_pack")
                    items = [_art_item_dict(manifest, run_dir, s) for s in sprites]
                    pack_node = {
                        "id": pack_id,
                        "node_type": "sprite_pack",
                        "run_id": manifest.run_id,
                        "artifact_id": sprites[0].id,
                        "mode": m_mode,
                        "kind": "sprite_pack",
                        "role": "sprite_pack",
                        "variant": "default",
                        "title": f"{manifest.title} ({len(sprites)})",
                        "run_title": manifest.title,
                        "group": manifest.group,
                        "path": sprites[0].path,
                        "abs_path": str((run_dir / sprites[0].path).resolve()),
                        "img_width": sprites[0].width,
                        "img_height": sprites[0].height,
                        "width": pw,
                        "height": ph,
                        "review_status": manifest.review_status,
                        "starred": manifest.starred,
                        "created_at": manifest.created_at,
                        "stage": 0,
                        "job_key": "sprites-pack",
                        "item_count": len(sprites),
                        "items": items,
                        "previews": items[:4],
                        "version": _run_ver(run_dir),
                    }
                    _register_node(pack_node, run_nodes, sprites[0].source_raw)
                    for s in sprites:
                        artifact_to_owner_node[(manifest.run_id, s.id)] = pack_id
                        if s.source_raw:
                            raw_to_node_ids.setdefault((manifest.run_id, s.source_raw), []).append(pack_id)
                        raw_to_node_ids.setdefault((manifest.run_id, s.path), []).append(pack_id)
                        # Pinned individual sprites surface as independent child nodes linked from pack
                        snid = _node_id(manifest.run_id, s.id)
                        if snid in pinned_set:
                            pnode = _make_artifact_node(
                                manifest, run_dir, s, "sprite_asset", "default", 1, "pinned", from_pack=pack_id
                            )
                            _register_node(pnode, run_nodes, s.source_raw)
                            artifact_to_owner_node[(manifest.run_id, s.id)] = snid
                            _add_edge(pack_id, snid, "pin", "已提取")
                else:
                    picked = sprites or [a for a in arts if a.kind == ArtifactKind.RAW]
                    for a in picked:
                        nd = _make_artifact_node(manifest, run_dir, a, a.kind.value, "default", 0, "")
                        _register_node(nd, run_nodes, a.source_raw)

            elif m_mode == "app-proto":
                frames = [a for a in arts if a.kind == ArtifactKind.PROTO_FRAME]
                ds_list = [a for a in arts if a.kind == ArtifactKind.DESIGN_SYSTEM]
                if not frames and not ds_list:
                    for a in [a for a in arts if a.kind == ArtifactKind.RAW]:
                        nd = _make_artifact_node(manifest, run_dir, a, "raw", "default", 0, "")
                        _register_node(nd, run_nodes, a.source_raw)
                else:
                    by_variant_states: dict[str, list[ArtifactRecord]] = {}
                    for a in frames:
                        job = job_by_raw.get(a.source_raw or a.path)
                        role = (
                            str(a.metadata.get("role") or "")
                            or (job.role if job else "")
                            or str(a.metadata.get("frame_role") or a.kind.value)
                        )
                        variant = str(a.metadata.get("variant") or (job.metadata.get("variant") if job else "") or "default")
                        if role in ("block_states", "block_state") or a.metadata.get("frame_role") == "block_state":
                            by_variant_states.setdefault(variant, []).append(a)
                        else:
                            nd = _make_artifact_node(
                                manifest, run_dir, a, role, variant, job.stage if job else 0, job.job_key if job else ""
                            )
                            _register_node(nd, run_nodes, a.source_raw)

                    # Fold multi-item component state frames per variant into a tidy states_pack
                    for variant, st_arts in by_variant_states.items():
                        if len(st_arts) > 1:
                            pack_id = _pack_node_id(manifest.run_id, f"states-{variant}")
                            pw, ph = _default_node_size(ArtifactKind.PROTO_FRAME.value, 0, 0, node_type="states_pack")
                            items = [_art_item_dict(manifest, run_dir, s) for s in st_arts]
                            pack_node = {
                                "id": pack_id,
                                "node_type": "states_pack",
                                "run_id": manifest.run_id,
                                "artifact_id": st_arts[0].id,
                                "mode": m_mode,
                                "kind": "states_pack",
                                "role": "block_states",
                                "variant": variant,
                                "title": f"组件状态 ({len(st_arts)})",
                                "run_title": manifest.title,
                                "group": manifest.group,
                                "path": st_arts[0].path,
                                "abs_path": str((run_dir / st_arts[0].path).resolve()),
                                "img_width": st_arts[0].width,
                                "img_height": st_arts[0].height,
                                "width": pw,
                                "height": ph,
                                "review_status": manifest.review_status,
                                "starred": manifest.starred,
                                "created_at": manifest.created_at,
                                "stage": 2,
                                "job_key": f"states-{variant}",
                                "item_count": len(st_arts),
                                "items": items,
                                "previews": items[:4],
                                "version": _run_ver(run_dir),
                            }
                            _register_node(pack_node, run_nodes, st_arts[0].source_raw)
                            for s in st_arts:
                                artifact_to_owner_node[(manifest.run_id, s.id)] = pack_id
                                snid = _node_id(manifest.run_id, s.id)
                                if snid in pinned_set:
                                    pnode = _make_artifact_node(
                                        manifest, run_dir, s, "block_state", variant, 3, "pinned", from_pack=pack_id
                                    )
                                    _register_node(pnode, run_nodes, s.source_raw)
                                    artifact_to_owner_node[(manifest.run_id, s.id)] = snid
                                    _add_edge(pack_id, snid, "pin", "已提取")
                        else:
                            a = st_arts[0]
                            job = job_by_raw.get(a.source_raw or a.path)
                            nd = _make_artifact_node(
                                manifest, run_dir, a, "block_state", variant, job.stage if job else 2, job.job_key if job else ""
                            )
                            _register_node(nd, run_nodes, a.source_raw)

                    for a in ds_list:
                        job = job_by_raw.get(a.source_raw or a.path)
                        role = str(a.metadata.get("role") or (job.role if job else "design_system")) or "design_system"
                        variant = str(a.metadata.get("variant") or (job.metadata.get("variant") if job else "") or "default")
                        nd = _make_artifact_node(
                            manifest, run_dir, a, role, variant, job.stage if job else 3, job.job_key if job else ""
                        )
                        _register_node(nd, run_nodes, a.source_raw)

                    # Intra-run app-proto edges per variant
                    by_variant: dict[str, list[dict[str, Any]]] = {}
                    for nid in run_nodes:
                        n = node_by_id[nid]
                        if n.get("from_pack"):
                            continue
                        by_variant.setdefault(n["variant"], []).append(n)
                    for v_nodes in by_variant.values():
                        explores = [n for n in v_nodes if n["role"] == "style_explore"]
                        anchors = [n for n in v_nodes if n["role"] == "screen_anchor"]
                        screens = [n for n in v_nodes if n["role"] == "screen"]
                        states = [n for n in v_nodes if n["role"] in ("block_states", "block_state")]
                        ds_nodes = [n for n in v_nodes if n["role"] == "design_system"]
                        if explores and anchors:
                            for a_nd in anchors:
                                _add_edge(explores[0]["id"], a_nd["id"], "style-explore", "风格定调")
                        primary_anchor = anchors[0] if anchors else (screens[0] if screens else None)
                        if primary_anchor:
                            for s_nd in screens:
                                if s_nd["id"] != primary_anchor["id"]:
                                    _add_edge(primary_anchor["id"], s_nd["id"], "anchor", "风格锚点")
                            for st_nd in states:
                                _add_edge(primary_anchor["id"], st_nd["id"], "states", "组件状态")
                            for ds_nd in ds_nodes:
                                targets = [primary_anchor, *screens[:2]] if screens else [primary_anchor]
                                for t_nd in targets:
                                    _add_edge(t_nd["id"], ds_nd["id"], "design-system", "设计系统")

            elif m_mode == "spirits-gif":
                webp = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_WEBP), None)
                gif = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_GIF), None)
                picked = [webp or gif] if (webp or gif) else [a for a in arts if a.kind == ArtifactKind.RAW]
                for a in picked:
                    if a is None:
                        continue
                    nd = _make_artifact_node(manifest, run_dir, a, a.kind.value, "default", 0, "")
                    _register_node(nd, run_nodes, a.source_raw)
            else:
                picked = [a for a in arts if a.kind == ArtifactKind.RAW] or arts
                for a in picked:
                    nd = _make_artifact_node(manifest, run_dir, a, a.kind.value, "default", 0, "")
                    _register_node(nd, run_nodes, a.source_raw)

            if not run_nodes:
                continue
            run_entry_nodes[manifest.run_id] = [nid for nid in run_nodes if not node_by_id[nid].get("from_pack")] or run_nodes
            anchor = next(
                (nid for nid in run_entry_nodes[manifest.run_id] if node_by_id[nid]["role"] in ("screen_anchor", "screen", "style_explore", "sprite_pack")),
                run_entry_nodes[manifest.run_id][0],
            )
            run_anchor_node[manifest.run_id] = anchor

        # Inter-run lineage edges
        for manifest in runs:
            r_nodes = run_entry_nodes.get(manifest.run_id) or []
            if not r_nodes:
                continue
            parent_refs = list(manifest.parent_refs) or self.resolve_lineage_refs(manifest.refs)
            if not parent_refs:
                continue
            min_stage = min(node_by_id[nid]["stage"] for nid in r_nodes)
            entry_nodes = [nid for nid in r_nodes if node_by_id[nid]["stage"] == min_stage][:4]
            for pref in parent_refs:
                prun = str(pref.get("run_id") or "")
                part = str(pref.get("artifact_id") or "")
                ppath = str(pref.get("path") or "")
                rel = str(pref.get("relation") or "style-ref")
                src_id = artifact_to_owner_node.get((prun, part), "")
                if src_id not in node_by_id and prun and ppath:
                    cands = raw_to_node_ids.get((prun, ppath)) or []
                    src_id = cands[0] if cands else ""
                if src_id not in node_by_id and prun in run_anchor_node:
                    src_id = run_anchor_node[prun]
                if src_id in node_by_id:
                    for dst_id in entry_nodes:
                        _add_edge(src_id, dst_id, rel, "风格参考" if rel == "style-ref" else "衍生")

        auto_pos = self._compute_auto_layout(nodes, edges)
        for n in nodes:
            pos = saved_pos.get(n["id"]) or auto_pos.get(n["id"]) or {"x": 80, "y": 80}
            n["x"] = pos["x"]
            n["y"] = pos["y"]

        # Build Group Section Frames around nodes sharing a project group
        by_grp: dict[str, list[dict[str, Any]]] = {}
        for n in nodes:
            gname = str(n.get("group") or "").strip()
            if gname:
                by_grp.setdefault(gname, []).append(n)
        group_frames: list[dict[str, Any]] = []
        for gname, gnodes in by_grp.items():
            pad_x, pad_top, pad_bot = 36.0, 56.0, 32.0
            min_x = min(n["x"] for n in gnodes) - pad_x
            min_y = min(n["y"] for n in gnodes) - pad_top
            max_x = max(n["x"] + n["width"] for n in gnodes) + pad_x
            max_y = max(n["y"] + n["height"] for n in gnodes) + pad_bot
            group_frames.append({
                "name": gname,
                "color": group_color_map.get(gname, "#6366F1"),
                "x": round(min_x, 1),
                "y": round(min_y, 1),
                "width": round(max_x - min_x, 1),
                "height": round(max_y - min_y, 1),
                "count": len(gnodes),
            })

        return {
            "scope": scope,
            "nodes": nodes,
            "edges": edges,
            "group_frames": group_frames,
            "pinned": list(pinned_set),
            "viewport": saved.get("viewport"),
            "active_tasks": active_tasks or [],
        }

    def place_run_at(self, scope: str, run_id: str, x: float, y: float) -> None:
        """Pin newly generated run's entry node(s) around (x, y) where the user placed the pending card."""
        try:
            _, manifest = self.store.load_manifest(run_id)
        except FileNotFoundError:
            return
        entry_ids = self.entry_node_ids_for_manifest(manifest)
        if not entry_ids:
            return
        patch: dict[str, dict[str, float]] = {}
        for idx, nid in enumerate(entry_ids):
            patch[nid] = {"x": round(x + idx * 250.0, 1), "y": round(y, 1)}
        self.layout_store.update_scope(scope, positions=patch)
        if scope != "all":
            self.layout_store.update_scope("all", positions=patch)

    @staticmethod
    def entry_node_ids_for_manifest(manifest: RunManifest) -> list[str]:
        arts = manifest.artifacts
        if manifest.mode.value == "spirits-assets":
            sprites = [a for a in arts if a.kind == ArtifactKind.SPRITE_ASSET]
            if len(sprites) > 1:
                return [_pack_node_id(manifest.run_id, "sprites")]
            return [_node_id(manifest.run_id, sprites[0].id)] if sprites else []
        if manifest.mode.value == "spirits-gif":
            webp = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_WEBP), None)
            gif = next((a for a in arts if a.kind == ArtifactKind.ANIMATION_GIF), None)
            chosen = webp or gif
            return [_node_id(manifest.run_id, chosen.id)] if chosen else []
        if manifest.mode.value == "app-proto":
            frames = [a for a in arts if a.kind == ArtifactKind.PROTO_FRAME]
            screens = [a for a in frames if a.metadata.get("frame_role") == "screen"] or frames[:1]
            return [_node_id(manifest.run_id, a.id) for a in screens[:4]]
        raws = [a for a in arts if a.kind == ArtifactKind.RAW] or arts
        return [_node_id(manifest.run_id, a.id) for a in raws[:4]]

    @staticmethod
    def _layout_subset(
        sub_nodes: list[dict[str, Any]],
        edges: list[dict[str, Any]],
    ) -> tuple[dict[str, dict[str, float]], float, float]:
        if not sub_nodes:
            return {}, 0.0, 0.0
        by_id = {n["id"]: n for n in sub_nodes}
        parents: dict[str, list[str]] = {n["id"]: [] for n in sub_nodes}
        children: dict[str, list[str]] = {n["id"]: [] for n in sub_nodes}
        adj: dict[str, set[str]] = {n["id"]: set() for n in sub_nodes}
        for e in edges:
            if e["from"] in by_id and e["to"] in by_id:
                children[e["from"]].append(e["to"])
                parents[e["to"]].append(e["from"])
                adj[e["from"]].add(e["to"])
                adj[e["to"]].add(e["from"])

        by_run: dict[str, list[str]] = {}
        for n in sub_nodes:
            by_run.setdefault(n["run_id"], []).append(n["id"])
        for r_nodes in by_run.values():
            for i in range(1, len(r_nodes)):
                adj[r_nodes[0]].add(r_nodes[i])
                adj[r_nodes[i]].add(r_nodes[0])

        visited: set[str] = set()
        components: list[list[str]] = []
        for n in sub_nodes:
            nid = n["id"]
            if nid in visited:
                continue
            comp: list[str] = []
            stack = [nid]
            visited.add(nid)
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for nb in sorted(adj[cur], reverse=True):
                    if nb not in visited:
                        visited.add(nb)
                        stack.append(nb)
            components.append(comp)

        col_gap = 100.0
        row_gap = 34.0
        comp_boxes: list[tuple[dict[str, dict[str, float]], float, float]] = []

        for comp in components:
            comp_set = set(comp)
            has_edges = any(any(ch in comp_set for ch in children[nid]) for nid in comp)
            local_pos: dict[str, dict[str, float]] = {}
            if not has_edges:
                sub_cols = min(4, max(1, int(round(len(comp) ** 0.5 + 0.4))))
                max_w = max(by_id[nid]["width"] for nid in comp)
                max_h = max(by_id[nid]["height"] for nid in comp)
                for idx, nid in enumerate(comp):
                    r_i, c_i = divmod(idx, sub_cols)
                    local_pos[nid] = {"x": c_i * (max_w + 28.0), "y": r_i * (max_h + 28.0)}
            else:
                depth: dict[str, int] = {}
                roots = [nid for nid in comp if not any(p in comp_set for p in parents[nid])] or [comp[0]]
                queue = list(roots)
                for r in roots:
                    depth[r] = 0
                while queue:
                    cur = queue.pop(0)
                    cur_d = depth[cur]
                    for ch in children[cur]:
                        if ch not in comp_set:
                            continue
                        if cur_d + 1 > depth.get(ch, -1) and cur_d < 12:
                            depth[ch] = cur_d + 1
                            queue.append(ch)
                for nid in comp:
                    depth.setdefault(nid, 0)
                cols: dict[int, list[str]] = {}
                for nid in comp:
                    cols.setdefault(depth[nid], []).append(nid)
                x_cursor = 0.0
                for col_idx in sorted(cols.keys()):
                    # Long lineage chains get wrapped into sub-columns so a group never turns into a tall tower.
                    sub_cols = _split_column(cols[col_idx], by_id, row_gap, 1180.0)
                    for sub_idx, sub_ids in enumerate(sub_cols):
                        if sub_idx > 0:
                            x_cursor += 48.0
                        col_w = max(by_id[nid]["width"] for nid in sub_ids)
                        y_cursor = 0.0
                        for nid in sub_ids:
                            local_pos[nid] = {"x": x_cursor, "y": y_cursor}
                            y_cursor += by_id[nid]["height"] + row_gap
                        x_cursor += col_w
                    x_cursor += col_gap
            cw = max(local_pos[nid]["x"] + by_id[nid]["width"] for nid in comp)
            ch = max(local_pos[nid]["y"] + by_id[nid]["height"] for nid in comp)
            comp_boxes.append((local_pos, cw, ch))

        # Pack components inside this group horizontally first with clean internal gaps
        inner_pos: dict[str, dict[str, float]] = {}
        inner_max_w = 1800.0
        ix, iy, irow_h = 0.0, 0.0, 0.0
        for lpos, cw, ch in comp_boxes:
            if ix > 0.0 and ix + cw > inner_max_w:
                ix = 0.0
                iy += irow_h + 72.0
                irow_h = 0.0
            for nid, pt in lpos.items():
                inner_pos[nid] = {"x": round(ix + pt["x"], 1), "y": round(iy + pt["y"], 1)}
            ix += cw + 80.0
            irow_h = max(irow_h, ch)
        total_w = max(inner_pos[nid]["x"] + by_id[nid]["width"] for nid in by_id)
        total_h = max(inner_pos[nid]["y"] + by_id[nid]["height"] for nid in by_id)
        return inner_pos, total_w, total_h

    @classmethod
    def _compute_auto_layout(cls, nodes: list[dict[str, Any]], edges: list[dict[str, Any]]) -> dict[str, dict[str, float]]:
        if not nodes:
            return {}
        # Partition nodes by project group first so ProjectGroup bounding boxes NEVER collide
        grouped_buckets: dict[str, list[dict[str, Any]]] = {}
        for n in nodes:
            gkey = str(n.get("group") or "").strip()
            grouped_buckets.setdefault(gkey, []).append(n)

        # Deterministic order: named groups first, ungrouped last
        ordered_keys = [k for k in grouped_buckets.keys() if k] + ([""] if "" in grouped_buckets else [])

        group_boxes: list[tuple[dict[str, dict[str, float]], float, float, bool]] = []
        for gkey in ordered_keys:
            sub = grouped_buckets[gkey]
            local_pos, gw, gh = cls._layout_subset(sub, edges)
            group_boxes.append((local_pos, gw, gh, bool(gkey)))

        positions: dict[str, dict[str, float]] = {}
        # Group frame outer padding (matches CanvasStudio frame padding: x=36, top=56, bot=32)
        pad_x, pad_top, pad_bot = 36.0, 56.0, 32.0
        group_gap_x = 120.0
        group_gap_y = 130.0
        # Target the usable stage area of a 1440x900 studio window (minus sidebar, HUD and composer),
        # and pick the packing that lets the whole board fit at the highest zoom.
        target_w, target_h = 1152.0, 640.0

        blocks: list[tuple[dict[str, dict[str, float]], float, float, bool]] = []
        for local_pos, gw, gh, is_named in group_boxes:
            outer_w = gw + (pad_x * 2 if is_named else 0.0)
            outer_h = gh + (pad_top + pad_bot if is_named else 0.0)
            blocks.append((local_pos, outer_w, outer_h, is_named))
        if not blocks:
            return positions

        Placement = dict[int, tuple[float, float]]
        Candidate = tuple[float, float, Placement]

        def _combine_h(wa: float, ha: float, pa: Placement, wb: float, hb: float, pb: Placement) -> Candidate:
            placed = dict(pa)
            for idx, (x, y) in pb.items():
                placed[idx] = (wa + group_gap_x + x, y)
            return wa + group_gap_x + wb, max(ha, hb), placed

        def _combine_v(wa: float, ha: float, pa: Placement, wb: float, hb: float, pb: Placement) -> Candidate:
            placed = dict(pa)
            for idx, (x, y) in pb.items():
                placed[idx] = (x, ha + group_gap_y + y)
            return max(wa, wb), ha + group_gap_y + hb, placed

        def _prune(cands: list[Candidate]) -> list[Candidate]:
            # Keep only Pareto-optimal (width, height) combinations.
            cands.sort(key=lambda c: (c[0], c[1]))
            out: list[Candidate] = []
            best_h = float("inf")
            for c in cands:
                if c[1] < best_h - 1e-6:
                    out.append(c)
                    best_h = c[1]
            return out

        def _pack_guillotine() -> list[Candidate]:
            n = len(blocks)
            full = (1 << n) - 1
            memo: dict[int, list[Candidate]] = {}
            for i in range(n):
                memo[1 << i] = [(blocks[i][1], blocks[i][2], {i: (0.0, 0.0)})]
            for mask in range(1, full + 1):
                if mask in memo:
                    continue
                cands: list[Candidate] = []
                low_bit = mask & -mask
                sub = (mask - 1) & mask
                while sub:
                    if sub & low_bit:
                        other = mask ^ sub
                        if other:
                            for wa, ha, pa in memo[sub]:
                                for wb, hb, pb in memo[other]:
                                    cands.append(_combine_h(wa, ha, pa, wb, hb, pb))
                                    cands.append(_combine_v(wa, ha, pa, wb, hb, pb))
                    sub = (sub - 1) & mask
                memo[mask] = _prune(cands)
            return memo[full]

        def _pack_shelf() -> list[Candidate]:
            n = len(blocks)
            orders: list[tuple[int, ...]] = []
            seen_orders: set[tuple[int, ...]] = set()
            for key in (
                lambda i: i,
                lambda i: -blocks[i][1] * blocks[i][2],
                lambda i: -blocks[i][2],
                lambda i: -blocks[i][1],
            ):
                order = tuple(sorted(range(n), key=key))
                if order not in seen_orders:
                    seen_orders.add(order)
                    orders.append(order)
            limits = {float(sum(blocks[i][1] for i in range(n)) + group_gap_x * (n - 1))}
            limits.update({target_w * f for f in (0.6, 0.8, 1.0, 1.25, 1.5, 1.8, 2.2, 2.8, 3.5)})
            limits.update(float(blocks[i][1]) for i in range(n))
            for i in range(n):
                for j in range(i + 1, n):
                    limits.add(float(blocks[i][1] + group_gap_x + blocks[j][1]))
            results: list[Candidate] = []
            for order in orders:
                for limit in sorted(limits):
                    placed: Placement = {}
                    cur_x, cur_y, row_h, max_w = 0.0, 0.0, 0.0, 0.0
                    for idx in order:
                        w, h = blocks[idx][1], blocks[idx][2]
                        if cur_x > 0.0 and cur_x + w > limit:
                            cur_x = 0.0
                            cur_y += row_h + group_gap_y
                            row_h = 0.0
                        placed[idx] = (cur_x, cur_y)
                        cur_x += w + group_gap_x
                        row_h = max(row_h, h)
                        max_w = max(max_w, cur_x - group_gap_x)
                    results.append((max_w, cur_y + row_h, placed))
            return results

        candidates = _pack_guillotine() if len(blocks) <= 8 else _pack_shelf()
        best = min(
            candidates,
            key=lambda c: max(c[0] / target_w, c[1] / target_h) + (c[0] * c[1]) * 1e-12,
        )
        placed_best = best[2]
        for idx, (local_pos, _, _, is_named) in enumerate(blocks):
            bx, by = placed_best[idx]
            ox = 80.0 + bx + (pad_x if is_named else 0.0)
            oy = 100.0 + by + (pad_top if is_named else 0.0)
            for nid, pt in local_pos.items():
                positions[nid] = {"x": round(ox + pt["x"], 1), "y": round(oy + pt["y"], 1)}
        return positions

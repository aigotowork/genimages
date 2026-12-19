"""Sprite/icon asset generation mode (auto-sharding >20, anchor style locking, smart chroma backdrop)."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from ..contracts.models import (
    ArtifactKind,
    ArtifactRecord,
    GenerationModeKind,
    GenerationRequest,
    JobRecord,
    PlannedJob,
    RunManifest,
    SpiritsAssetsSpec,
)
from ..contracts.policies import ChromaPolicy, GridLayout, GridLayoutPlanner, MattingPolicy
from ..processors.sprite_slicer import slice_sprite_sheet
from .base import GenerationMode, compose_prompt_sections


class SpiritsAssetsMode(GenerationMode):
    kind = GenerationModeKind.SPIRITS_ASSETS

    def __init__(self, matting: MattingPolicy | None = None) -> None:
        self.matting = matting

    def _resolve_matting(self, request: GenerationRequest) -> MattingPolicy:
        if self.matting is not None:
            return self.matting
        spec = request.spirits_assets or SpiritsAssetsSpec()
        bg = ChromaPolicy.choose_bg_color(request.prompt, spec.items)
        return MattingPolicy(bg_color=bg)

    def _plan_sheets(self, spec: SpiritsAssetsSpec) -> list[GridLayout]:
        return GridLayoutPlanner.plan_sheets(spec.count)

    def default_aspect_ratio(self, request: GenerationRequest) -> str:
        if request.aspect_ratio:
            return request.aspect_ratio
        spec = request.spirits_assets or SpiritsAssetsSpec()
        return self._plan_sheets(spec)[0].aspect_ratio

    def build_processing_policy(self, request: GenerationRequest) -> dict[str, Any]:
        spec = request.spirits_assets or SpiritsAssetsSpec()
        sheets = self._plan_sheets(spec)
        matting = self._resolve_matting(request)
        return {
            "grid": sheets[0].to_dict(),
            "sheets": [s.to_dict() for s in sheets],
            **matting.to_dict(),
        }

    def plan_jobs(self, request: GenerationRequest) -> list[PlannedJob]:
        spec = request.spirits_assets or SpiritsAssetsSpec()
        sheets = self._plan_sheets(spec)
        matting = self._resolve_matting(request)
        refs = list(dict.fromkeys([*spec.style_ref, *request.images]))
        bg = matting.bg_color

        jobs: list[PlannedJob] = []
        item_cursor = 0
        for sheet_idx, layout in enumerate(sheets, 1):
            is_anchor = sheet_idx == 1
            role = "sprite_sheet_anchor" if is_anchor else "sprite_sheet"
            ratio = request.aspect_ratio or layout.aspect_ratio
            sheet_items = spec.items[item_cursor : item_cursor + layout.total_items]
            item_cursor += layout.total_items

            constraints = [
                f"Arrange exactly {layout.total_items} distinct, self-contained game/UI icons in a mathematically even {layout.cols} columns x {layout.rows} rows orthographic grid.",
                f"Pure flat solid {bg} background across the entire canvas with zero gradients, zero ground shadows, zero grid lines, zero borders, and zero text or numbers.",
                "Center each icon cleanly inside its own grid cell with generous empty backdrop padding on all four sides so neighboring icons never touch or cross cell boundaries.",
                "Maintain uniform lighting direction, line weight, material rendering, and visual scale across every icon.",
                "Crisp, clean outer silhouettes optimized for automated alpha cutout slicing.",
            ]
            if layout.empty_cells > 0:
                constraints.append(
                    f"Leave the final {layout.empty_cells} trailing cell(s) at the bottom-right completely empty solid {bg}."
                )
            if spec.style_ref or not is_anchor:
                constraints.append(
                    "Strictly match the artistic style, palette, shading, and line weight of the attached reference image(s)."
                )

            brief_parts = [request.prompt.strip()] if request.prompt.strip() else []
            if len(sheets) > 1:
                brief_parts.append(f"Sheet {sheet_idx} of {len(sheets)}: design {layout.total_items} fresh, non-duplicate icons in the same collection.")
            if sheet_items:
                item_lines = [f"{i}. {desc}" for i, desc in enumerate(sheet_items, 1)]
                brief_parts.append("Icons in left-to-right, top-to-bottom order:\n" + "\n".join(item_lines))

            prompt = compose_prompt_sections(request.context, "\n\n".join(brief_parts), constraints)
            for c_idx in range(1, request.count + 1):
                suffix = f"-v{c_idx}" if request.count > 1 else ""
                jobs.append(
                    PlannedJob(
                        job_key=f"sprites-sheet-{sheet_idx:02d}{suffix}",
                        role=role,
                        stage=0 if is_anchor else 1,
                        prompt=prompt,
                        aspect_ratio=ratio,
                        refs=list(refs),
                        depends_on_roles=[] if is_anchor else ["sprite_sheet_anchor"],
                        metadata={
                            "count": layout.total_items,
                            "grid": layout.to_dict(),
                            "sheet_index": sheet_idx,
                            "items": list(sheet_items),
                        },
                    )
                )
        return jobs

    def process_outputs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        jobs: list[JobRecord],
        overrides: dict[str, Any] | None = None,
    ) -> list[ArtifactRecord]:
        count = int(manifest.mode_config.get("count", 16))
        all_items = tuple(manifest.mode_config.get("items") or ())
        base_matting = self.matting or MattingPolicy()
        merged = {**base_matting.to_dict(), **manifest.processing_policy}
        if overrides:
            merged.update({k: v for k, v in overrides.items() if v is not None})

        matting = MattingPolicy.from_dict(merged)
        sheets_meta = merged.get("sheets")
        default_layout = (
            GridLayout.from_dict(merged["grid"])
            if isinstance(merged.get("grid"), dict)
            else GridLayoutPlanner.plan(count)
        )
        manifest.processing_policy = {
            "grid": default_layout.to_dict(),
            **({"sheets": sheets_meta} if sheets_meta else {}),
            **matting.to_dict(),
        }

        sprites_dir = run_dir / "sprites"
        if sprites_dir.exists():
            shutil.rmtree(sprites_dir)

        all_artifacts: list[ArtifactRecord] = []
        sheet_idx = 0
        succeeded_jobs = [j for j in jobs if j.status == "succeeded"]
        multi_sheet = sum(len(j.raw_paths) for j in succeeded_jobs) > 1
        for job in succeeded_jobs:
            job_grid_raw = job.metadata.get("grid")
            layout = GridLayout.from_dict(job_grid_raw) if isinstance(job_grid_raw, dict) else default_layout
            job_items = tuple(job.metadata.get("items") or all_items)
            for raw_rel in job.raw_paths:
                raw_path = run_dir / raw_rel
                if not raw_path.is_file():
                    continue
                sheet_idx += 1
                target_dir = sprites_dir / f"sheet_{sheet_idx:02d}" if multi_sheet else sprites_dir
                prefix = f"s{sheet_idx}_sprite" if multi_sheet else "sprite"
                sliced, summary = slice_sprite_sheet(
                    raw_path,
                    target_dir,
                    run_dir,
                    cols=layout.cols,
                    lines=layout.rows,
                    bg_color=matting.bg_color,
                    tolerance=matting.tolerance,
                    padding=matting.padding,
                    remove_holes=matting.remove_holes,
                    items=job_items,
                    kind=ArtifactKind.SPRITE_ASSET,
                    max_count=layout.total_items,
                    file_prefix=prefix,
                )
                job.metadata["slice_summary"] = summary
                all_artifacts.extend(sliced)
        return all_artifacts

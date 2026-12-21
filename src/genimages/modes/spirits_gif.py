"""Sprite animation GIF mode (smart chroma backdrop, trajectory alignment, ping-pong & bad-frame exclusion)."""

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
    SpiritsGifSpec,
    parse_delay_ms,
)
from ..contracts.policies import AnimationPolicy, ChromaPolicy, GridLayout, GridLayoutPlanner, MattingPolicy
from ..processors.gif_composer import compose_gif_and_webp
from ..processors.sprite_slicer import slice_sprite_sheet
from .base import GenerationMode, compose_prompt_sections


class SpiritsGifMode(GenerationMode):
    kind = GenerationModeKind.SPIRITS_GIF

    def __init__(self, policy: AnimationPolicy | None = None) -> None:
        self.policy = policy

    def _resolve_policy(self, request: GenerationRequest) -> AnimationPolicy:
        if self.policy is not None:
            return self.policy
        bg = ChromaPolicy.choose_bg_color(request.prompt)
        return AnimationPolicy(matting=MattingPolicy(bg_color=bg))

    def _layout_for(self, spec: SpiritsGifSpec) -> GridLayout:
        return GridLayoutPlanner.plan(spec.frames)

    def default_aspect_ratio(self, request: GenerationRequest) -> str:
        if request.aspect_ratio:
            return request.aspect_ratio
        spec = request.spirits_gif or SpiritsGifSpec()
        return self._layout_for(spec).aspect_ratio

    def build_processing_policy(self, request: GenerationRequest) -> dict[str, Any]:
        spec = request.spirits_gif or SpiritsGifSpec()
        layout = self._layout_for(spec)
        policy = self._resolve_policy(request)
        return {"grid": layout.to_dict(), **policy.to_dict()}

    def plan_jobs(self, request: GenerationRequest) -> list[PlannedJob]:
        spec = request.spirits_gif or SpiritsGifSpec()
        layout = self._layout_for(spec)
        policy = self._resolve_policy(request)
        ratio = self.default_aspect_ratio(request)
        refs = list(dict.fromkeys([*spec.style_ref, *request.images]))
        bg = policy.matting.bg_color

        constraints = [
            f"Create a sequential 2D animation sprite sheet containing exactly {spec.frames} consecutive animation frames arranged left-to-right, top-to-bottom in a strict {layout.cols} columns x {layout.rows} rows uniform grid.",
            f"Pure flat solid {bg} background with zero gradients, zero ground shadows blending into the background, zero grid lines, zero borders, and zero frame numbers or text.",
            "Keep the subject's scale, proportions, camera angle, lighting, and ground baseline strictly consistent across every frame so motion plays smoothly without jitter.",
            "MOTION AMPLITUDE & KEYFRAME PROGRESSION: Make each frame show clear, unmistakable, progressive silhouette and posture change (distinct anticipation, wide peak deformation/extension at the middle frames, and smooth follow-through) — avoid near-static or overly subtle micro-movements.",
            "Keep each frame cleanly inside its own grid cell with empty margin around all sides so no pose crosses into adjacent cells.",
        ]
        if spec.same_first_last:
            constraints.append(
                f"SEAMLESS LOOP REQUIRED: Frame {spec.frames} must smoothly transition back into Frame 1 so the loop repeats continuously with zero jump."
            )
        if layout.empty_cells > 0:
            constraints.append(
                f"Leave the final {layout.empty_cells} trailing cell(s) at the bottom-right completely empty solid {bg}."
            )
        if spec.style_ref:
            constraints.append("Match the exact character/object design, colors, and art style of the attached reference image(s).")

        prompt = compose_prompt_sections(request.context, request.prompt.strip(), constraints)
        return [
            PlannedJob(
                job_key=f"gif-sheet-{idx:02d}",
                role="gif_sheet",
                stage=0,
                prompt=prompt,
                aspect_ratio=ratio,
                refs=refs,
                metadata={
                    "frames": spec.frames,
                    "delay_ms": spec.delay_ms,
                    "same_first_last": spec.same_first_last,
                    "grid": layout.to_dict(),
                },
            )
            for idx in range(1, request.count + 1)
        ]

    def process_outputs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        jobs: list[JobRecord],
        overrides: dict[str, Any] | None = None,
    ) -> list[ArtifactRecord]:
        frames_count = int(manifest.mode_config.get("frames", 16))
        delay_ms = int(manifest.mode_config.get("delay_ms", 50))
        base_policy = self.policy or AnimationPolicy()
        merged = {**base_policy.to_dict(), **manifest.processing_policy}
        if overrides:
            if overrides.get("delay") is not None:
                delay_ms = parse_delay_ms(overrides["delay"])
            elif overrides.get("delay_ms") is not None:
                delay_ms = parse_delay_ms(overrides["delay_ms"])
            for k, v in overrides.items():
                if v is not None and k not in ("delay", "delay_ms"):
                    merged[k] = v

        manifest.mode_config["delay_ms"] = delay_ms
        manifest.mode_config["delay"] = f"{delay_ms}ms"

        grid_raw = merged.get("grid")
        layout = GridLayout.from_dict(grid_raw) if isinstance(grid_raw, dict) else GridLayoutPlanner.plan(frames_count)
        anim_policy = AnimationPolicy.from_dict(merged)
        disabled_set = set(anim_policy.disabled_frames)
        if not set(range(min(frames_count, layout.cols * layout.rows))) - disabled_set:
            raise ValueError("至少保留 1 帧")
        manifest.processing_policy = {"grid": layout.to_dict(), **anim_policy.to_dict()}

        frames_dir = run_dir / "gif-frames"
        anim_dir = run_dir / "animations"
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
        if anim_dir.exists():
            shutil.rmtree(anim_dir)

        all_artifacts: list[ArtifactRecord] = []
        sheet_idx = 0
        for job in jobs:
            if job.status != "succeeded":
                continue
            for raw_rel in job.raw_paths:
                raw_path = run_dir / raw_rel
                if not raw_path.is_file():
                    continue
                sheet_idx += 1
                sub_frames = frames_dir if sheet_idx == 1 else frames_dir / f"sheet_{sheet_idx:02d}"
                sub_anim = anim_dir if sheet_idx == 1 else anim_dir / f"sheet_{sheet_idx:02d}"
                prefix = "frame" if sheet_idx == 1 else f"s{sheet_idx}_frame"
                frame_records, summary = slice_sprite_sheet(
                    raw_path,
                    sub_frames,
                    run_dir,
                    cols=layout.cols,
                    lines=layout.rows,
                    bg_color=anim_policy.matting.bg_color,
                    tolerance=anim_policy.matting.tolerance,
                    padding=anim_policy.matting.padding,
                    remove_holes=anim_policy.matting.remove_holes,
                    kind=ArtifactKind.GIF_FRAME,
                    max_count=frames_count,
                    file_prefix=prefix,
                    force_grid=True,
                )
                for rec in frame_records:
                    if rec.frame_index is not None and rec.frame_index in disabled_set:
                        rec.disabled = True
                job.metadata["slice_summary"] = summary
                all_artifacts.extend(frame_records)
                active_frames = [r for r in frame_records if not r.disabled]
                anim_records = compose_gif_and_webp(
                    active_frames,
                    run_dir,
                    sub_anim,
                    delay_ms=delay_ms,
                    loop=anim_policy.loop,
                    align=anim_policy.align,
                    padding=anim_policy.matting.padding,
                    ping_pong=anim_policy.ping_pong,
                )
                all_artifacts.extend(anim_records)
        return all_artifacts

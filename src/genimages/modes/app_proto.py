"""Mobile app prototype mode: Aesthetic Director prompts, anchor screen, style-ref, and multi-variant suites."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any

from PIL import Image

from ..contracts.models import (
    AppProtoSpec,
    ArtifactKind,
    ArtifactRecord,
    GenerationModeKind,
    GenerationRequest,
    JobRecord,
    PlannedJob,
    RunManifest,
    ScreenSpec,
)
from ..contracts.policies import ProtoPolicy
from ..processors.proto_slicer import slice_proto_frames
from .aesthetics import AESTHETIC_PROFILES, CUSTOM_CRAFT_PROFILE, AestheticProfile, resolve_aesthetic
from .base import GenerationMode, compose_prompt_sections

_STATE_VISUAL_HINTS: dict[str, str] = {
    "default": "resting default interactive state with balanced hierarchy",
    "active": "active/selected state with confident accent highlight and tactile elevation",
    "playing": "live active playback state with animated waveform/progress indicator and pause control",
    "loading": "refined skeleton shimmer loading state with soft placeholder bars",
    "empty": "graceful empty state with minimal bespoke illustration and single clear CTA",
    "error": "calm inline error state with subtle muted rose indicator and retry action",
    "disabled": "muted disabled state with reduced contrast",
}


def _describe_states(states: tuple[str, ...]) -> str:
    return ", ".join(_STATE_VISUAL_HINTS.get(s.lower(), f"{s} interactive state") for s in states)


def _safe_slug(text: str, max_len: int = 20) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+", "-", text.strip().lower()).strip("-")
    return (cleaned[:max_len].strip("-") or "style")


def _resolve_variants(
    spec: AppProtoSpec,
    prompt: str,
    context: str,
) -> list[tuple[str, str, AestheticProfile, str, tuple[str, ...], bool]]:
    """Return list of (variant_id, variant_label, aesthetic_profile, extra_style_prompt, variant_refs, inspiration_only)."""
    primary = resolve_aesthetic(spec.aesthetic, prompt, context)
    if not spec.style_variants and not spec.variant_specs:
        return [("", "", primary, "", (), False)]

    if len(spec.style_variants) == 1 and spec.style_variants[0].startswith("__auto_count__:"):
        n = int(spec.style_variants[0].split(":", 1)[1])
        start_keys = [primary.key] if primary.key in AESTHETIC_PROFILES else []
        ordered_keys = [*start_keys, *[k for k in AESTHETIC_PROFILES if k not in start_keys]]
        return [
            (f"v{idx}-{key}", AESTHETIC_PROFILES[key].title, AESTHETIC_PROFILES[key], "", (), False)
            for idx, key in enumerate(ordered_keys[:n], 1)
        ]

    if spec.variant_specs:
        resolved_specs: list[tuple[str, str, AestheticProfile, str, tuple[str, ...], bool]] = []
        for idx, vs in enumerate(spec.variant_specs, 1):
            key = vs.label.strip().lower()
            if vs.aesthetic:
                prof = resolve_aesthetic(vs.aesthetic, vs.desc, context, prefer_custom=True)
                extra = "" if key == vs.aesthetic else vs.desc
                resolved_specs.append((f"v{idx}-{_safe_slug(vs.label or vs.aesthetic)}", vs.label or prof.title, prof, extra, vs.refs, vs.inspiration_only))
            elif key in AESTHETIC_PROFILES:
                prof = AESTHETIC_PROFILES[key]
                resolved_specs.append((f"v{idx}-{key}", prof.title, prof, "", vs.refs, vs.inspiration_only))
            else:
                resolved_specs.append((f"v{idx}-{_safe_slug(vs.label)}", vs.label, CUSTOM_CRAFT_PROFILE, vs.desc or vs.label, vs.refs, vs.inspiration_only))
        return resolved_specs

    resolved: list[tuple[str, str, AestheticProfile, str, tuple[str, ...], bool]] = []
    for idx, raw_item in enumerate(spec.style_variants, 1):
        explicit_aes = ""
        item_text = raw_item.strip()
        if item_text.startswith("__aes__:") and "|" in item_text:
            aes_part, item_text = item_text[len("__aes__:") :].split("|", 1)
            explicit_aes = aes_part.strip().lower()
        key = item_text.strip().lower()
        if explicit_aes:
            prof = resolve_aesthetic(explicit_aes, item_text, context, prefer_custom=True)
            extra = "" if key == explicit_aes else item_text
            resolved.append((f"v{idx}-{_safe_slug(item_text or explicit_aes)}", item_text or prof.title, prof, extra, (), False))
        elif key in AESTHETIC_PROFILES:
            prof = AESTHETIC_PROFILES[key]
            resolved.append((f"v{idx}-{key}", prof.title, prof, "", (), False))
        else:
            resolved.append((f"v{idx}-{_safe_slug(item_text)}", item_text, CUSTOM_CRAFT_PROFILE, item_text, (), False))
    return resolved


class AppProtoMode(GenerationMode):
    kind = GenerationModeKind.APP_PROTO

    def __init__(self, policy: ProtoPolicy | None = None) -> None:
        self.policy = policy or ProtoPolicy()

    def default_aspect_ratio(self, request: GenerationRequest) -> str:
        spec = request.app_proto or AppProtoSpec()
        if request.aspect_ratio:
            return request.aspect_ratio
        if spec.is_desktop_canvas:
            return "16:9"
        return "9:16" if spec.one_image_per_screen else "16:9"

    def build_processing_policy(self, request: GenerationRequest) -> dict[str, Any]:
        spec = request.app_proto or AppProtoSpec()
        variants = _resolve_variants(spec, request.prompt, request.context)
        return {
            **self.policy.to_dict(),
            "resolved_aesthetic": variants[0][2].key,
            "variants": [{"id": v[0] or "default", "label": v[1] or v[2].title, "aesthetic": v[2].key} for v in variants],
        }

    def _screen_brief(self, screen: ScreenSpec, *, isolate_default_state: bool = False) -> str:
        title = screen.title or screen.id
        lines = [f"Screen: {title}. {screen.desc}" if screen.desc else f"Screen: {title}."]
        if screen.blocks:
            lines.append("Key content sections (render authentic real-world UI copy — NEVER print internal field names):")
            for idx, blk in enumerate(screen.blocks, 1):
                lines.append(f"  {idx}. {blk.desc}")
            if isolate_default_state:
                lines.append(
                    "State Isolation: Render ONLY the primary default/resting state of each section on this main screen "
                    "(do NOT mix error, empty, loading, low-confidence warning, or alternate state variants into this screen — alternate states are generated on dedicated component state sheets)."
                )
        return "\n".join(lines)

    def _canvas_constraints(
        self,
        spec: AppProtoSpec,
        profile: AestheticProfile,
        *,
        single_screen: bool,
        is_followup: bool = False,
        inspiration_only: bool = False,
        extra_style: str = "",
    ) -> list[str]:
        constraints = [*profile.to_director_lines()]
        if extra_style:
            constraints.insert(0, f"Specific Style Variant Direction: {extra_style}")
        if spec.is_desktop_canvas:
            constraints.extend([
                f"Logical desktop web viewport width: {spec.frame_width}px (widescreen 16:9 full-bleed browser canvas).",
                "Authentic, concise, real-world UI copy and numerals for THIS target product (zero placeholder gibberish, zero schema keys).",
                "Presentation framing: FULL-BLEED edge-to-edge desktop web page filling 100% of the canvas — ZERO white outer margin, ZERO rounded phone/tablet bezel, ZERO mobile bottom tab bar, ZERO browser window chrome.",
                "Use wide editorial desktop proportions, bold typographic hierarchy, asymmetric grid rhythm, and generous breathing room.",
            ])
        else:
            constraints.extend([
                f"Logical mobile viewport width: {spec.frame_width}px, natural full vertical height for all content.",
                "Authentic, concise, real-world UI copy and numerals in the user's language (zero placeholder gibberish, zero schema keys like 'hero' or 'quick_grid' printed on screen).",
            ])
            if single_screen:
                constraints.extend([
                    f"Presentation framing: ONE clean vertical mobile app screen centered on a pure solid {self.policy.bg_color} outer margin (about 6-8% clean white border on all sides for crisp extraction), with soft modern iOS corner radius (28px) and subtle hairline edge — NO physical phone hardware bezel, NO 3D tilt, NO hand holding a phone, NO text labels outside the screen.",
                    "Use the full vertical resolution for lush visual polish, real focal imagery/gradients, generous breathing room, and tactile depth inside the interface.",
                ])
            else:
                constraints.extend([
                    f"Board presentation: place each mobile screen / UI frame as a clean, well-separated rectangle on a pure solid {self.policy.bg_color} canvas with generous white gutter spacing (>= 8% of width) between frames.",
                    "NO physical phone hardware bezels, NO 3D perspective, NO floating captions or headings outside the rectangular frames.",
                ])
        if inspiration_only:
            constraints.append(
                "Inspiration Transfer Discipline: Use any attached reference card STRICTLY for surface materiality, color tension, lighting atmosphere, and typographic mood — NEVER copy its subject matter, domain words, or literal UI labels; invent 100% original layout and authentic copy for the target product."
            )
        elif is_followup:
            constraints.append(
                "Visual Continuity: STRICTLY inherit the exact color palette, surface language, typography style, icon craft, corner radii, and elevation language from the attached reference UI image(s)."
            )
            if single_screen and not spec.is_desktop_canvas:
                constraints.append(
                    "Navigation State Accuracy: If a bottom tab bar or navigation bar is shown, highlight ONLY the tab/item corresponding to THIS screen (never blindly copy the active tab state from the reference anchor screen)."
                )
        return constraints

    def _order_screens_with_anchor(self, screens: tuple[ScreenSpec, ...], anchor_id: str | None) -> list[ScreenSpec]:
        items = list(screens) or [ScreenSpec(id="home", title="Main Screen", desc="Primary flagship landing screen")]
        if not anchor_id:
            return items
        for i, s in enumerate(items):
            if s.id == anchor_id or s.title == anchor_id:
                return [items[i], *items[:i], *items[i + 1 :]]
        valid = ", ".join(s.id for s in items)
        raise ValueError(f"--app-proto.anchor-screen '{anchor_id}' 不在 screens 中（可选：{valid}）")

    def _plan_single_variant(
        self,
        request: GenerationRequest,
        spec: AppProtoSpec,
        variant_id: str,
        variant_label: str,
        profile: AestheticProfile,
        extra_style: str,
        variant_refs: tuple[str, ...] = (),
        inspiration_only: bool = False,
    ) -> list[PlannedJob]:
        prefix = f"{variant_id}-" if variant_id else ""
        base_refs = list(dict.fromkeys([*variant_refs, *spec.style_ref, *request.images]))
        has_external_ref = bool(variant_refs or spec.style_ref)
        variant_meta = {
            "variant": variant_id or "default",
            "variant_label": variant_label or profile.title,
            "aesthetic": profile.key,
            "desktop_canvas": spec.is_desktop_canvas,
        }
        planned: list[PlannedJob] = []
        stage_offset = 0
        explore_job_key: str | None = None

        if spec.style_explore:
            explore_job_key = f"{prefix}style-direction"
            explore_prompt = compose_prompt_sections(
                request.context,
                (
                    f"{request.prompt}\n\n"
                    "Create a high-craft Visual Style Direction & Moodboard (NOT a wireframe) to set the aesthetic standard for this flagship mobile app:\n"
                    "- Hero visual language & photography/gradient/material texture specimen\n"
                    "- Core color harmony swatches (canvas, surface, primary ink, secondary ink, signature accent with hex codes)\n"
                    "- Display & UI typography pairing with crisp hierarchy\n"
                    "- Two signature elevated UI card & button tactile specimens"
                ),
                [
                    *([] if not extra_style else [f"Specific Style Variant Direction: {extra_style}"]),
                    *profile.to_director_lines(),
                    "Editorial studio moodboard presentation on a clean, high-contrast artboard matching the chosen palette, rich visual craft, ultra-short labels only.",
                ],
            )
            planned.append(
                PlannedJob(
                    job_key=explore_job_key,
                    role="style_explore",
                    prompt=explore_prompt,
                    aspect_ratio="16:9",
                    stage=0,
                    refs=base_refs,
                    image_size_override="4K",
                    metadata=dict(variant_meta),
                )
            )
            stage_offset = 1

        screen_job_keys: list[str] = []
        if spec.one_image_per_screen:
            ordered_screens = self._order_screens_with_anchor(spec.screens, spec.anchor_screen)
            screen_ratio = request.aspect_ratio or "9:16"
            anchor_job_key: str | None = None

            for idx, screen in enumerate(ordered_screens, 1):
                is_anchor = idx == 1
                # If caller already gave style-ref, all screens can run concurrently in stage_offset!
                run_parallel_with_anchor = has_external_ref and not spec.anchor_screen
                job_key = f"{prefix}screen-{idx:02d}-{screen.id}"
                if is_anchor:
                    anchor_job_key = job_key
                screen_job_keys.append(job_key)

                dep_jobs: list[str] = []
                if explore_job_key:
                    dep_jobs.append(explore_job_key)
                if not is_anchor and not run_parallel_with_anchor and anchor_job_key:
                    dep_jobs.append(anchor_job_key)

                job_stage = stage_offset if (is_anchor or run_parallel_with_anchor) else stage_offset + 1
                screen_prompt = compose_prompt_sections(
                    request.context,
                    f"{request.prompt}\n\n{self._screen_brief(screen, isolate_default_state=spec.with_block_states)}",
                    self._canvas_constraints(
                        spec,
                        profile,
                        single_screen=True,
                        is_followup=bool(dep_jobs) or (has_external_ref and not inspiration_only),
                        inspiration_only=inspiration_only and bool(base_refs) and not dep_jobs,
                        extra_style=extra_style,
                    ),
                )
                planned.append(
                    PlannedJob(
                        job_key=job_key,
                        role="screen_anchor" if is_anchor else "screen",
                        prompt=screen_prompt,
                        aspect_ratio=screen_ratio,
                        stage=job_stage,
                        refs=base_refs,
                        depends_on_jobs=dep_jobs,
                        screen_id=screen.id,
                        metadata={**variant_meta, "is_anchor": is_anchor},
                    )
                )

            if spec.with_block_states:
                states_stage = max((j.stage for j in planned), default=0) + 1
                for idx, screen in enumerate(ordered_screens, 1):
                    if not screen.blocks:
                        continue
                    state_lines = []
                    expected_labels: list[str] = []
                    for b_idx, blk in enumerate(screen.blocks, 1):
                        states = blk.states or self.policy.default_block_states
                        state_lines.append(
                            f"Component {b_idx} ({blk.desc}): show {len(states)} distinct card frames — {_describe_states(states)}."
                        )
                        for st_name in states:
                            expected_labels.append(f"{blk.id} · {st_name}")
                    states_prompt = compose_prompt_sections(
                        request.context,
                        (
                            f"{request.prompt}\n\n"
                            "Design a clean UI Component State Sheet matching the exact visual craft of the reference screen.\n"
                            + "\n".join(state_lines)
                        ),
                        self._canvas_constraints(spec, profile, single_screen=False, is_followup=True, extra_style=extra_style),
                    )
                    planned.append(
                        PlannedJob(
                            job_key=f"{prefix}states-{idx:02d}-{screen.id}",
                            role="block_states",
                            prompt=states_prompt,
                            aspect_ratio="16:9",
                            stage=states_stage,
                            refs=base_refs,
                            depends_on_jobs=[screen_job_keys[idx - 1]],
                            screen_id=screen.id,
                            metadata={**variant_meta, "expected_labels": expected_labels},
                        )
                    )
        else:
            overview_ratio = request.aspect_ratio or "16:9"
            if spec.screens:
                screens_desc = "\n\n".join(self._screen_brief(s) for s in spec.screens)
                body = f"{request.prompt}\n\nShow all core mobile screens side-by-side on one clean artboard:\n{screens_desc}"
            else:
                body = f"{request.prompt}\n\nShow 3-4 complete flagship mobile app screens arranged side-by-side in a clean horizontal row."
            overview_key = f"{prefix}screens-overview"
            screen_job_keys.append(overview_key)
            planned.append(
                PlannedJob(
                    job_key=overview_key,
                    role="screen_anchor",
                    prompt=compose_prompt_sections(
                        request.context,
                        body,
                        self._canvas_constraints(
                            spec,
                            profile,
                            single_screen=False,
                            is_followup=bool(explore_job_key) or has_external_ref,
                            extra_style=extra_style,
                        ),
                    ),
                    aspect_ratio=overview_ratio,
                    stage=stage_offset,
                    refs=base_refs,
                    depends_on_jobs=[explore_job_key] if explore_job_key else [],
                    metadata=dict(variant_meta),
                )
            )

        if spec.design_system:
            ds_stage = max((j.stage for j in planned), default=0) + 1
            ds_prompt = compose_prompt_sections(
                request.context,
                (
                    f"{request.prompt}\n\n"
                    "Create a flagship UI Design System Specimen Sheet derived strictly from the attached reference screens. Organize into 4 crisp, high-breathing-room visual columns with ULTRA-CONCISE labels (2-4 words max per label, zero long paragraphs):\n"
                    "1. Color Palette Swatches: canvas, card surface, primary ink, secondary ink, signature accent with hex codes.\n"
                    "2. Typography Hierarchy: Display Title, Section Header, Body, Caption with font weight & pt specs.\n"
                    "3. Core Interactive Controls: Primary CTA, Secondary Pill, Active/Idle Chips, Toggle, Segmented Tab.\n"
                    "4. Signature Surface & Elevation Tokens: Hero Card specimen, Elevated Card shadow tiers, Bottom Tab Bar."
                ),
                [
                    *([] if not extra_style else [f"Specific Style Variant Direction: {extra_style}"]),
                    *profile.to_director_lines(),
                    "Clean editorial presentation on a cohesive artboard background matching the reference UI's visual polarity, generous whitespace, pixel-sharp typography, zero overlapping text.",
                    "STRICTLY match the exact colors, shadows, corner radii, and icon craft of the reference screen(s).",
                ],
            )
            planned.append(
                PlannedJob(
                    job_key=f"{prefix}design-system",
                    role="design_system",
                    prompt=ds_prompt,
                    aspect_ratio="16:9",
                    stage=ds_stage,
                    refs=base_refs,
                    depends_on_jobs=list(screen_job_keys),
                    image_size_override="4K",
                    metadata=dict(variant_meta),
                )
            )

        return planned

    def plan_jobs(self, request: GenerationRequest) -> list[PlannedJob]:
        spec = request.app_proto or AppProtoSpec()
        variants = _resolve_variants(spec, request.prompt, request.context)
        all_jobs: list[PlannedJob] = []
        for variant_id, variant_label, profile, extra_style, variant_refs, inspiration_only in variants:
            all_jobs.extend(
                self._plan_single_variant(
                    request,
                    spec,
                    variant_id,
                    variant_label,
                    profile,
                    extra_style,
                    variant_refs=variant_refs,
                    inspiration_only=inspiration_only,
                )
            )
        # Sort by stage so execution plan reads naturally across parallel variants
        all_jobs.sort(key=lambda j: j.stage)
        return all_jobs

    def process_outputs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        jobs: list[JobRecord],
        overrides: dict[str, Any] | None = None,
    ) -> list[ArtifactRecord]:
        overrides = overrides or {}
        policy = ProtoPolicy.from_dict({**manifest.processing_policy, **overrides})
        manifest.processing_policy = {**manifest.processing_policy, **policy.to_dict()}

        frames_dir = run_dir / "frames"
        ds_dir = run_dir / "design-system"
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
        if ds_dir.exists():
            shutil.rmtree(ds_dir)
        frames_dir.mkdir(parents=True, exist_ok=True)
        ds_dir.mkdir(parents=True, exist_ok=True)

        artifacts: list[ArtifactRecord] = []
        next_idx = 1
        multi_variant = len({j.metadata.get("variant", "default") for j in jobs}) > 1

        for job in jobs:
            if job.status != "succeeded":
                continue
            variant = str(job.metadata.get("variant") or "default")
            variant_label = str(job.metadata.get("variant_label") or "")
            if job.role in {"design_system", "style_explore"}:
                base_label = "Design System Specimen" if job.role == "design_system" else "Visual Style Direction"
                label = f"[{variant_label}] {base_label}" if (multi_variant and variant_label) else base_label
                for raw_rel in job.raw_paths:
                    src = run_dir / raw_rel
                    if not src.is_file():
                        continue
                    dst = ds_dir / src.name
                    shutil.copy2(src, dst)
                    with Image.open(dst) as im:
                        w, h = im.size
                    artifacts.append(
                        ArtifactRecord(
                            id=f"{job.job_key}_{len(artifacts) + 1:02d}",
                            kind=ArtifactKind.DESIGN_SYSTEM,
                            path=str(dst.relative_to(run_dir)),
                            width=w,
                            height=h,
                            file_size=dst.stat().st_size,
                            source_raw=raw_rel,
                            label=label,
                            metadata={"role": job.role, "variant": variant, "variant_label": variant_label},
                        )
                    )
            else:
                is_desktop_single = bool(job.metadata.get("desktop_canvas")) and job.role in {"screen_anchor", "screen"}
                for raw_rel in job.raw_paths:
                    src = run_dir / raw_rel
                    if not src.is_file():
                        continue
                    sid = f"{variant}_{job.screen_id}" if (multi_variant and job.screen_id) else job.screen_id
                    if is_desktop_single:
                        dst_name = f"{sid or 'desktop'}_frame_{next_idx:02d}{src.suffix or '.png'}"
                        dst = frames_dir / dst_name
                        shutil.copy2(src, dst)
                        with Image.open(dst) as im:
                            w, h = im.size
                        artifacts.append(
                            ArtifactRecord(
                                id=f"{sid or 'desktop'}_frame_{next_idx:02d}",
                                kind=ArtifactKind.PROTO_FRAME,
                                path=str(dst.relative_to(run_dir)),
                                width=w,
                                height=h,
                                file_size=dst.stat().st_size,
                                source_raw=raw_rel,
                                label=variant_label or sid or f"Desktop Frame {next_idx}",
                                metadata={
                                    "variant": variant,
                                    "variant_label": variant_label,
                                    "frame_role": "screen",
                                    "desktop_canvas": True,
                                },
                            )
                        )
                        next_idx += 1
                        continue
                    expected_labels = job.metadata.get("expected_labels") or None
                    sliced = slice_proto_frames(
                        src,
                        frames_dir,
                        run_dir,
                        bg_color=policy.bg_color,
                        tolerance=policy.slice_tolerance,
                        screen_id=sid,
                        start_index=next_idx,
                        frame_labels=expected_labels,
                    )
                    for rec in sliced:
                        rec.metadata["variant"] = variant
                        rec.metadata["variant_label"] = variant_label
                        if job.role == "block_states":
                            rec.metadata["frame_role"] = "block_state"
                        elif job.role in {"screen_anchor", "screen"} and len(sliced) == 1:
                            rec.metadata["frame_role"] = "screen"
                    artifacts.extend(sliced)
                    next_idx += len(sliced)

        return artifacts

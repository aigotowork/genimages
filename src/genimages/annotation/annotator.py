"""Zero-cost post-generation pixel & semantic annotator with provenance-safe merging."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from PIL import Image

from ..contracts.annotation import (
    DEFAULT_TAG_ALIASES,
    AnnotationProvenance,
    AnnotationSource,
    ArtifactAnnotation,
    ObservedPalette,
    dedupe_namespaced_tags,
    normalize_namespaced_tag,
)
from ..contracts.design_system import infer_style_facets
from ..contracts.models import ArtifactKind, ArtifactRecord, RunManifest

# High-signal element, structure, scene, material, and style extractors
_ELEMENT_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("wax-seal", ("wax seal", "wax-seal", "火漆")),
    ("place-card", ("place card", "place-card", "escort card", "席位卡")),
    ("book-spine", ("book spine", "book-spine", "stitched spine", "线装", "书脊")),
    ("brass-dial", ("brass dial", "rotary knob", "tempo dial", "旋钮", "黄铜")),
    ("music-box", ("music box", "music-box", "pin cylinder", "八音盒")),
    ("vinyl-platter", ("vinyl", "turntable", "黑胶", "唱机")),
    ("waveform", ("waveform", "audio bar", "声波", "波形")),
    ("sprocket-scrubber", ("sprocket", "35mm", "filmstrip", "齿孔")),
    ("contact-sheet", ("contact sheet", "contact-sheet", "接触印相")),
    ("pressed-flower", ("pressed flower", "pressed-flower", "herbarium", "压花", "植物标本")),
    ("chalkboard", ("chalkboard", "blackboard", "chalk tray", "chalk-drawn", "黑板", "粉笔")),
    ("floorplan", ("floorplan", "floor plan", "seating map", "banquet table", "平面图")),
    ("constellation-arc", ("constellation", "star chart", "star-chart", "星图", "星座")),
    ("stained-glass", ("stained glass", "stained-glass", "glasshouse", "mullion", "彩绘玻璃", "温室")),
    ("caliper-ruler", ("caliper", "ruler", "mm scale", "游标卡尺", "标尺")),
    ("cassette-jcard", ("cassette", "mixtape", "j-card", "卡带")),
    ("hanko-seal", ("hanko", "vermilion seal", "朱砂印")),
    ("keep-apart-arc", ("keep apart", "keep-apart", "conflict arc", "冲突")),
    ("cork-board", ("cork", "pinboard", "软木")),
    ("perfume-flacon", ("perfume", "flacon", "fragrance", "香水")),
]

_SCENE_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("wedding-seating", ("wedding", "banquet", "bride", "groom", "sweetheart table", "婚礼")),
    ("classroom-seating", ("classroom", "student", "students", "teacher", "iep", "教室", "课堂")),
    ("gift-music", ("gift music", "gift song", "song gift", "songkeep", "dedication", "lullaby", "送歌")),
    ("tattoo-design", ("tattoo", "stencil", "collarbone", "needle", "纹身")),
    ("acoustic-instruments", ("acoustic", "synthesizer", "kinetika", "kinetikalab", "resonance", "乐器", "声学")),
    ("editorial-reading", ("monograph", "editorial reader", "long-form", "docs", "阅读")),
    ("design-workbench", ("workbench", "inspector", "工作台")),
]

_STRUCTURE_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("book-spine-spread", ("book spine", "book-spine", "two-page", "spread", "chapter")),
    ("floating-dock", ("floating dock", "card dock", "bottom tray", "chalk tray", "悬浮槽")),
    ("horizontal-bands", ("horizontal band", "panoramic", "letterbox", "widescreen", "分带")),
    ("full-bleed-canvas", ("full-bleed", "floorplan", "overhead map", "全出血")),
    ("split-workbench", ("sidebar", "inspector", "right rail", "left panel", "三栏")),
    ("card-matrix", ("matrix", "grid", "pod", "tile", "矩阵")),
    ("constellation-graph", ("constellation", "orbital", "node graph", "关系图")),
    ("hardware-console", ("console", "deck", "knob", "synthesizer", "控制台")),
]


def load_tag_aliases(workspace_dir: Path | None = None, global_dir: Path | None = None) -> dict[str, str]:
    merged = dict(DEFAULT_TAG_ALIASES)
    for base in (global_dir, (workspace_dir / "_catalog" if workspace_dir else None)):
        if base is None:
            continue
        alias_file = base / "tag_aliases.json"
        if not alias_file.is_file():
            continue
        try:
            raw = json.loads(alias_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if isinstance(raw, dict):
            for k, v in raw.items():
                ks = str(k).strip().lower()
                vs = str(v).strip().lower()
                if ks and vs:
                    merged[ks] = vs
    return merged


def save_tag_alias(target_dir: Path, raw_from: str, raw_to: str) -> dict[str, str]:
    src = normalize_namespaced_tag(raw_from, aliases={})
    dst = normalize_namespaced_tag(raw_to, aliases={})
    if not src or not dst:
        raise ValueError("别名必须为合法的 namespace:value 格式")
    target_dir.mkdir(parents=True, exist_ok=True)
    alias_file = target_dir / "tag_aliases.json"
    existing: dict[str, str] = {}
    if alias_file.is_file():
        try:
            raw = json.loads(alias_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                existing = {str(k): str(v) for k, v in raw.items()}
        except json.JSONDecodeError:
            pass
    existing[src] = dst
    alias_file.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
    return {**DEFAULT_TAG_ALIASES, **existing}


def extract_observed_palette(image_path: Path, max_colors: int = 5) -> ObservedPalette:
    """Extract objective dominant hex palette, luminance, warmth, saturation, and polarity from pixels."""
    with Image.open(image_path) as im:
        rgb = im.convert("RGB")
        small = rgb.resize((128, 128), Image.Resampling.BILINEAR)
        pixels = list(small.get_flattened_data()) if hasattr(small, "get_flattened_data") else list(small.getdata())
        n = max(1, len(pixels))
        lum_sum = 0.0
        warm_sum = 0.0
        sat_sum = 0.0
        for r, g, b in pixels:
            lum_sum += (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            warm_sum += (r - b) / 255.0
            mx = max(r, g, b)
            mn = min(r, g, b)
            sat_sum += (mx - mn) / 255.0
        mean_lum = lum_sum / n
        warmth = warm_sum / n
        sat = sat_sum / n

        quant = small.quantize(colors=max(2, max_colors), method=Image.Quantize.MEDIANCUT)
        palette_data = quant.getpalette() or []
        counts = sorted(quant.getcolors() or [], key=lambda x: x[0], reverse=True)
        dominant: list[str] = []
        for _cnt, idx in counts[:max_colors]:
            base = idx * 3
            if base + 2 < len(palette_data):
                r, g, b = palette_data[base], palette_data[base + 1], palette_data[base + 2]
                hx = f"#{r:02X}{g:02X}{b:02X}"
                if hx not in dominant:
                    dominant.append(hx)

    if mean_lum < 0.34:
        polarity = "dark-warm" if warmth >= 0.03 else "dark-cool"
    elif sat > 0.30:
        polarity = "chromatic-bold"
    else:
        polarity = "light-warm" if warmth >= 0.015 else "light-cool"

    return ObservedPalette(
        dominant_hex=dominant,
        mean_luminance=mean_lum,
        warmth=warmth,
        saturation=sat,
        observed_polarity=polarity,
    )


def _resolve_job_prompt(manifest: RunManifest, artifact: ArtifactRecord) -> str:
    if artifact.source_raw:
        for job in manifest.jobs:
            if artifact.source_raw in job.raw_paths:
                return job.prompt
    for job in manifest.jobs:
        if job.job_key == artifact.label or (artifact.screen_id and job.screen_id == artifact.screen_id):
            return job.prompt
    return manifest.prompt


def _infer_reuse_hints(manifest: RunManifest, artifact: ArtifactRecord) -> list[str]:
    hints: list[str] = []
    if artifact.kind == ArtifactKind.PROTO_FRAME:
        hints.extend(["inspiration", "layout"])
        if artifact.review_status == "approved" or artifact.starred:
            hints.insert(0, "baseline")
    elif artifact.kind in (ArtifactKind.SPRITE_ASSET, ArtifactKind.GIF_FRAME, ArtifactKind.ANIMATION_GIF):
        hints.append("element")
    elif artifact.kind == ArtifactKind.DESIGN_SYSTEM:
        hints.extend(["palette", "inspiration"])
    else:
        hints.append("inspiration")
        if "plate" in f"{manifest.title} {artifact.label}".lower():
            hints.insert(0, "plate")
    return list(dict.fromkeys(hints))


_BOILERPLATE_RE = re.compile(
    r"(\[BACKGROUND CONTEXT[^\]]*\][^\n]*\n?[^\n]*|Structural staging inspiration:[^\n.]*\.?|Domain Translation Discipline:[^\n]*|UI Copy Language:[^\n]*|MOONSHOT AXIOM-INVERSION DISCIPLINE:[^\n]*|- Craft Standard:[^\n]*|- Visual Hierarchy[^\n]*|- Focal Craft[^\n]*|- Style Fidelity:[^\n]*|- Logical desktop web[^\n]*|- Authentic, concise[^\n]*|- Presentation framing:[^\n]*|- Use wide editorial[^\n]*)",
    re.IGNORECASE,
)


_NEGATION_WORDS = frozenset({"no", "not", "without", "zero", "avoid", "never", "except", "non"})
_CJK_NEGATION_CUES = ("禁止", "不要", "无")
_CLAUSE_BREAK_RE = re.compile(r"[.;\n。；]")


def _has_kw(blob: str, kw: str) -> bool:
    """Match keyword while skipping occurrences preceded within 4 words (same clause) by a negation cue."""
    if not blob or not kw:
        return False
    blob_low = blob.lower()
    kw_low = kw.lower()
    if kw_low.isascii():
        pattern = re.compile(rf"(?<![a-z0-9]){re.escape(kw_low)}(?![a-z0-9])")
    else:
        pattern = re.compile(re.escape(kw_low))

    for match in pattern.finditer(blob_low):
        prefix = blob_low[: match.start()]
        clause_prefix = _CLAUSE_BREAK_RE.split(prefix)[-1]
        words = re.findall(r"[a-z0-9]+", clause_prefix)
        if any(w in _NEGATION_WORDS for w in words[-4:]):
            continue
        if any(cue in clause_prefix[-12:] for cue in _CJK_NEGATION_CUES):
            continue
        return True
    return False


def _extract_scoped_texts(manifest: RunManifest, artifact: ArtifactRecord, raw_job_prompt: str) -> tuple[str, str]:
    """Split text into (scene_scope, style_scope) so shared product briefs never pollute variant styles and incidental variant metaphors never pollute business scenes."""
    cleaned = _BOILERPLATE_RE.sub(" ", raw_job_prompt or "")
    brief_m = re.search(r"\[PRIMARY VISUAL BRIEF\]\s*(.+?)(?:\n\n|Screen:|\[STRICT|$)", cleaned, re.IGNORECASE | re.DOTALL)
    var_m = re.search(r"Specific Style Variant Direction:\s*(.+?)(?:\n-\s+[A-Z]|$)", cleaned, re.IGNORECASE | re.DOTALL)

    brief_text = brief_m.group(1).strip() if brief_m else ""
    variant_text = var_m.group(1).strip() if var_m else ""

    # Scene scope: group + title + run tags + primary brief (or full cleaned prompt if no variant split)
    scene_parts = [manifest.group, manifest.title, " ".join(manifest.tags), brief_text or ("" if variant_text else cleaned)]
    scene_blob = " ".join(p for p in scene_parts if p).lower()

    # Style/element scope: artifact label + specific variant direction (never shared product brief when variant exists)
    if variant_text:
        style_blob = f"{artifact.label} {variant_text}".lower()
    else:
        style_blob = f"{artifact.label} {manifest.title} {cleaned}".lower()
    return scene_blob, style_blob


def annotate_artifact_auto(
    run_dir: Path,
    manifest: RunManifest,
    artifact: ArtifactRecord,
    *,
    aliases: dict[str, str] | None = None,
    force: bool = False,
) -> ArtifactAnnotation:
    """Build or update an artifact's auto-pixel annotation while protecting human/agent edits."""
    img_path = run_dir / artifact.path
    palette: ObservedPalette | None = None
    if img_path.is_file() and img_path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
        try:
            palette = extract_observed_palette(img_path)
        except Exception:  # noqa: BLE001
            palette = None

    raw_job_prompt = _resolve_job_prompt(manifest, artifact)
    scene_blob, style_blob = _extract_scoped_texts(manifest, artifact, raw_job_prompt)

    bg_hex = palette.dominant_hex[0] if (palette and palette.dominant_hex) else ""
    facets = infer_style_facets(
        world_id=artifact.label or manifest.title,
        form=style_blob[:450],
        palette_material=style_blob[:600],
        topology_navigation=style_blob[:600],
        tags=[],
        bg_hex=bg_hex,
    )
    observed_polarity = palette.observed_polarity if palette else facets.polarity

    raw_tags: list[str] = [
        f"style:{facets.lineage}",
        f"palette:{observed_polarity}",
        f"structure:{facets.topology}",
        f"medium:{manifest.mode.value}",
    ]
    for m in facets.medium:
        raw_tags.append(f"material:{m}")
    for e in facets.emotion:
        raw_tags.append(f"mood:{e}")
    if manifest.group:
        raw_tags.append(f"group:{manifest.group}")
    for t in manifest.tags:
        raw_tags.append(t if ":" in t else f"subject:{t}")
    for name, kws in _ELEMENT_KEYWORDS:
        if any(_has_kw(style_blob, k) for k in kws):
            raw_tags.append(f"element:{name}")
    for name, kws in _SCENE_KEYWORDS:
        if any(_has_kw(scene_blob, k) for k in kws):
            raw_tags.append(f"scene:{name}")
    for name, kws in _STRUCTURE_KEYWORDS:
        if any(_has_kw(style_blob, k) for k in kws):
            raw_tags.append(f"structure:{name}")

    tags = dedupe_namespaced_tags(raw_tags, aliases=aliases)
    reuse_hints = _infer_reuse_hints(manifest, artifact)

    # Build concise, factual post-generation summary (distinct from raw prompt)
    res_str = f"{artifact.width}x{artifact.height}" if artifact.width and artifact.height else manifest.image_size
    hex_str = ", ".join(palette.dominant_hex[:3]) if (palette and palette.dominant_hex) else observed_polarity
    elements = [t.split(":", 1)[1] for t in tags if t.startswith("element:")][:3]
    scenes = [t.split(":", 1)[1] for t in tags if t.startswith("scene:")][:2]
    parts = [
        f"{observed_polarity} {facets.lineage} ({facets.topology})",
        f"{res_str} [{hex_str}]",
    ]
    if scenes:
        parts.append(f"scene: {', '.join(scenes)}")
    if elements:
        parts.append(f"elements: {', '.join(elements)}")
    summary = " · ".join(parts)

    incoming = ArtifactAnnotation(
        visual_summary=summary,
        tags=tags,
        facets={**facets.to_dict(), "polarity": observed_polarity},
        palette=palette,
        reuse_hints=reuse_hints,
        provenance=AnnotationProvenance(
            source=AnnotationSource.AUTO_PIXEL,
            annotated_at=AnnotationProvenance.now_iso(),
            model_or_actor="genimages-auto-pixel-v1",
        ),
    )
    if artifact.annotation is not None:
        return artifact.annotation.merge_from(incoming, force=force, aliases=aliases)
    return incoming


def annotate_run(
    run_dir: Path,
    manifest: RunManifest,
    *,
    aliases: dict[str, str] | None = None,
    force: bool = False,
    include_raw: bool = False,
) -> int:
    """Annotate display artifacts (or raw if no derived) in a manifest. Returns updated count."""
    non_raw = [a for a in manifest.artifacts if a.kind != ArtifactKind.RAW and not a.disabled]
    targets = manifest.artifacts if (include_raw or not non_raw) else non_raw
    updated = 0
    for art in targets:
        if art.disabled:
            continue
        if art.annotation is not None and not force and art.annotation.provenance.source != AnnotationSource.AUTO_PIXEL:
            # Still fill missing observed palette if absent, without touching curated fields
            if art.annotation.palette is None:
                art.annotation = annotate_artifact_auto(run_dir, manifest, art, aliases=aliases, force=False)
                updated += 1
            continue
        if art.annotation is not None and not force:
            continue
        art.annotation = annotate_artifact_auto(run_dir, manifest, art, aliases=aliases, force=force)
        updated += 1
    return updated

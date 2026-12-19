"""Style-agnostic craft director and optional visual direction archetypes for app-proto mode."""

from __future__ import annotations

from dataclasses import dataclass

VALID_AESTHETICS = (
    "auto",
    "custom",
    "none",
    "organic-calm",
    "apple-craft",
    "editorial-swiss",
    "dark-studio",
    "bento-vibrant",
)

# Universal craft principles that elevate execution quality WITHOUT restricting aesthetic direction,
# color polarity (light vs dark), material language, or creative genre.
UNIVERSAL_CRAFT_LINES: tuple[str, ...] = (
    "Craft Standard: shipped flagship mobile product quality at Apple Design Award execution caliber — never a generic wireframe or flat template.",
    "Visual Hierarchy & Typography: crisp optical legibility, clear typographic scale and weight contrast, disciplined spacing rhythm, and clean tabular numerals.",
    "Focal Craft & Detailing: invest visual richness in authentic focal imagery, bespoke iconography, purposeful depth/layering, and tactile micro-details that serve the requested aesthetic world.",
    "Style Fidelity: strictly honor the user's stated visual direction, palette, atmosphere, and material language without overriding them with unrelated defaults.",
)


@dataclass(frozen=True)
class AestheticProfile:
    """Visual craft profile. When optional preset fields are empty, only universal style-neutral craft rules apply."""

    key: str
    title: str
    canvas_surface: str = ""
    color_system: str = ""
    typography: str = ""
    hero_craft: str = ""
    elevation_and_chrome: str = ""
    is_preset: bool = True

    def to_director_lines(self) -> list[str]:
        if not self.is_preset:
            return list(UNIVERSAL_CRAFT_LINES)
        return [
            f"Visual Direction ({self.title}): shipped flagship mobile app quality at Apple Design Award craft level.",
            f"Surface & Palette (60-30-10 rule): {self.canvas_surface} {self.color_system}",
            f"Typography & Contrast: {self.typography}",
            f"Hero Focal Craft: {self.hero_craft}",
            f"Depth & Detailing: {self.elevation_and_chrome}",
        ]


CUSTOM_CRAFT_PROFILE = AestheticProfile(
    key="custom",
    title="Custom Creative Direction",
    is_preset=False,
)

AESTHETIC_PROFILES: dict[str, AestheticProfile] = {
    "organic-calm": AestheticProfile(
        key="organic-calm",
        title="Organic Calm Wellness",
        canvas_surface="Warm alabaster paper background (#F8F7F4) with crisp pure-white (#FFFFFF) elevated cards.",
        color_system="Deep pine-charcoal primary ink (#14211B), muted stone secondary text (#5B6760), and ONE rich botanical emerald/sage accent (#2D5A43) reserved strictly for primary CTAs and active states.",
        typography="Refined editorial serif or crisp geometric sans display greeting in deep charcoal, strong weight hierarchy (Bold 28pt title vs Medium 15pt card heading vs Regular 12pt metadata), generous 8pt grid breathing room.",
        hero_craft="The primary hero card MUST feature a lush, atmospheric focal visual — soft sunlit botanical photography, serene misty nature landscape, or silky organic aurora mesh gradient with subtle frosted-glass pill overlay — NEVER a plain flat tinted box with a thin line icon.",
        elevation_and_chrome="Ultra-soft diffused ambient drop shadows (0 8px 24px rgba(20,33,27,0.06)), generous 20-24px rounded corners, translucent frosted-glass bottom tab bar, custom filled duotone micro-icons.",
    ),
    "apple-craft": AestheticProfile(
        key="apple-craft",
        title="Apple Native Craft",
        canvas_surface="Clean iOS system light canvas (#F5F5F7) with luminous pure-white (#FFFFFF) cards and subtle vibrancy layers.",
        color_system="Deep obsidian text (#111827), cool slate secondary text (#6B7280), and a single confident jewel-tone accent for primary actions.",
        typography="Crisp SF Pro Display / PingFang SC optical sizing, tight headline tracking, clear numeric tabular figures, strict 8pt spacing rhythm.",
        hero_craft="Rich focal artwork inside the hero card (photorealistic product render, tactile 3D glass object, or curated editorial photography) with crisp white overlay typography and frosted-glass CTA pill.",
        elevation_and_chrome="Multi-layered soft shadows, subtle inner highlights, translucent vibrancy tab bar, refined 18-22px squircle corners.",
    ),
    "editorial-swiss": AestheticProfile(
        key="editorial-swiss",
        title="Editorial Swiss Minimal",
        canvas_surface="Pure gallery white (#FFFFFF) and warm off-white (#F6F6F4) blocks separated by clean architectural whitespace.",
        color_system="High-contrast ink black (#0B0B0C), crisp neutral gray (#666666), and one vivid editorial accent (vermilion or cobalt) used sparingly.",
        typography="Bold oversized editorial headlines with dramatic scale contrast, disciplined grid alignment, crisp uppercase micro-labels.",
        hero_craft="Full-bleed magazine-grade photography or bold typographic poster card with sharp focal composition.",
        elevation_and_chrome="Razor-clean layout precision, minimal subtle dividers, zero visual clutter, confident negative space.",
    ),
    "dark-studio": AestheticProfile(
        key="dark-studio",
        title="Dark Studio Precision",
        canvas_surface="Deep obsidian charcoal canvas (#0B0D12) with layered elevated slate surfaces (#141822 and #1C2230).",
        color_system="Crisp off-white primary text (#F3F4F6), cool zinc secondary (#9CA3AF), and a luminous electric accent with subtle radial glow.",
        typography="Sharp geometric sans-serif with clean tabular numbers, crisp contrast ratios, compact information density.",
        hero_craft="Subtle luminous mesh gradient or precision glassmorphic data visualization focal card with fine specular top-edge highlight.",
        elevation_and_chrome="Subtle 1px luminous inner edge highlights (rgba(255,255,255,0.08)), deep ambient elevation, sleek dark translucent tab bar.",
    ),
    "bento-vibrant": AestheticProfile(
        key="bento-vibrant",
        title="Modern Bento Vibrant",
        canvas_surface="Bright crisp neutral backdrop (#F4F5F8) anchoring sculptural Bento-grid cards of varied proportions.",
        color_system="Deep graphite typography (#12141A) paired with harmonious curated pastel/saturated card surfaces and bold dark primary CTA buttons.",
        typography="Expressive bold display numerals and short punchy card titles with clear visual rhythm.",
        hero_craft="Tactile 3D clay/glass illustrations, expressive visual widgets, and strong figure-ground contrast inside every Bento tile.",
        elevation_and_chrome="Generous 22-26px rounded Bento tiles, tactile micro-shadows, crisp icon badges, playful yet disciplined spacing.",
    ),
}

# Signals that the user already authored a bespoke visual/material/palette direction — never overwrite it with a preset.
_CUSTOM_STYLE_SIGNALS: tuple[str, ...] = (
    "#", "rgb(", "hsl(", "hud", "铜版", "复古", "博物", "羊皮纸", "黄铜", "深渊", "生物荧光", "赛博", "蒸汽波",
    "水墨", "国风", "陶瓷", "瓷", "胶片", "像素", "手绘", "粘土", "玻璃拟态", "新拟态", "粗野主义", "孟菲斯",
    "bioluminescent", "victorian", "brass", "parchment", "porcelain", "brutalist", "pixel art", "watercolor",
    "steampunk", "retro", "vintage", "art deco", "bauhaus", "glassmorphism", "claymorphism", "ink wash",
)

_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("organic-calm", ("冥想", "正念", "睡眠", "瑜伽", "疗愈", "茶", "呼吸", "鼠尾草", "meditation", "mindful", "calm", "wellness", "sleep", "zen", "yoga")),
    ("dark-studio", ("深色", "暗黑", "夜间", "极客", "开发者", "量化", "交易", "电竞", "dark", "obsidian", "linear", "crypto")),
    ("editorial-swiss", ("杂志", "新闻", "时尚", "极简黑白", "editorial", "magazine", "swiss")),
    ("bento-vibrant", ("bento", "活力", "潮流", "打卡", "健身", "多巴胺", "vibrant", "fitness", "playful")),
]


def has_custom_style_direction(text: str) -> bool:
    low = text.lower()
    return any(sig in low for sig in _CUSTOM_STYLE_SIGNALS)


def resolve_aesthetic(
    aesthetic: str,
    prompt: str = "",
    context: str = "",
    *,
    prefer_custom: bool = False,
) -> AestheticProfile:
    """Resolve explicit preset or infer without ever overriding bespoke creative directions."""
    key = (aesthetic or "auto").strip().lower()
    if key in ("custom", "none"):
        return CUSTOM_CRAFT_PROFILE
    if key in AESTHETIC_PROFILES:
        return AESTHETIC_PROFILES[key]
    if prefer_custom:
        return CUSTOM_CRAFT_PROFILE
    haystack = f"{prompt} {context}".lower()
    if has_custom_style_direction(haystack):
        return CUSTOM_CRAFT_PROFILE
    for candidate, words in _KEYWORDS:
        if any(w in haystack for w in words):
            return AESTHETIC_PROFILES[candidate]
    # Default to style-neutral universal craft instead of forcing a light-mode preset
    return CUSTOM_CRAFT_PROFILE

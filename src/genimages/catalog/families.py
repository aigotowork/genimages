"""Foundational StyleFamily definitions, 4-layer family store, and family-to-scene tree builder."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ..contracts.annotation import StyleFamily
from ..contracts.design_system import ConceptWorld

BUILTIN_FAMILIES: list[dict[str, Any]] = [
    {
        "id": "wabi-sabi-print",
        "name": "和纸版画与静谧装帧 · Wabi-Sabi Print",
        "lineage": "wabi-sabi-print",
        "manifesto": "Deckled paper grain, stitched bindings, generous ma whitespace, and restrained vermilion seal accents.",
        "core_materials": ["washi-indigo", "linen-cloth", "cotton-paper"],
        "typography_dna": "Literary serif display with airy vertical rhythm and quiet tabular captions.",
        "color_dna": "Warm unbleached washi ground, deep indigo ink, single cinnabar seal accent.",
        "anti_patterns": ["neon glow", "heavy drop shadows", "crowded SaaS cards"],
        "signature_elements": ["book-spine", "hanko-seal", "deckled-edge", "woven-waveform"],
        "emotions": ["poetic", "serene-editorial", "tactile-warm"],
    },
    {
        "id": "botanical-herbarium",
        "name": "植物标本与暖阳手工艺 · Botanical Herbarium",
        "lineage": "botanical-herbarium",
        "manifesto": "Sunlit linen and pressed botanical specimens paired with tactile stationery mechanics and organic warmth.",
        "core_materials": ["linen-cloth", "cotton-paper", "wax-seal"],
        "typography_dna": "Calligraphic or high-contrast serif headlines with warm humanist sans metadata.",
        "color_dna": "Sunlit alabaster and oat linen, olive foliage, terracotta wax-seal accent.",
        "anti_patterns": ["cold corporate blue", "sterile gray grids", "hard industrial chrome"],
        "signature_elements": ["pressed-flower", "wax-seal", "place-card", "handwritten-note"],
        "emotions": ["romantic", "tactile-warm", "poetic"],
    },
    {
        "id": "stained-glass-atelier",
        "name": "温室彩绘玻璃工坊 · Stained-Glass Atelier",
        "lineage": "stained-glass-atelier",
        "manifesto": "Architectural conservatory mullions framing luminous translucent glass bands with jewel-tone clarity.",
        "core_materials": ["stained-glass", "optical-glass"],
        "typography_dna": "Architectural hairline sans paired with refined serif titles.",
        "color_dna": "Daylight glass ground, emerald/amber/rose translucent panes, charcoal leadlines.",
        "anti_patterns": ["muddy gradients", "opaque black modals", "generic glassmorphism blur"],
        "signature_elements": ["glass-mullion", "translucent-band", "conservatory-arch"],
        "emotions": ["romantic", "poetic", "serene-editorial"],
    },
    {
        "id": "tactile-chalkboard",
        "name": "石板黑板与课堂手绘 · Tactile Chalkboard",
        "lineage": "tactile-chalkboard",
        "manifesto": "Matte slate ground with crisp chalk-drawn spatial diagrams, physical chalk tray controls, and high-legibility cues.",
        "core_materials": ["chalk-slate", "cotton-paper"],
        "typography_dna": "Friendly geometric sans for data paired with chalk-stroke annotations.",
        "color_dna": "Matte hunter-slate dark ground, chalk white primary, butter-yellow and mint callouts.",
        "anti_patterns": ["glossy gradients", "tiny unreadable script", "cluttered toolbars"],
        "signature_elements": ["chalk-diagram", "chalk-tray", "keep-apart-arc"],
        "emotions": ["tactile-warm", "nocturnal-intimate", "playful-craft"],
    },
    {
        "id": "indie-cinema",
        "name": "独立电影胶片接触印相 · Indie 35mm Cinema",
        "lineage": "indie-cinema",
        "manifesto": "Widescreen 35mm film grain, golden-hour cinema framing, subtitle typography, and sprocket-hole temporal scrubbers.",
        "core_materials": ["35mm-film"],
        "typography_dna": "Cinema subtitle sans-serif and monospaced timecode/frame-number stamps.",
        "color_dna": "Warm charcoal darkroom ground, amber tungsten highlights, cinema subtitle yellow.",
        "anti_patterns": ["flat white SaaS headers", "generic media player bars", "stock icons"],
        "signature_elements": ["sprocket-waveform", "contact-sheet", "cinema-subtitle", "timecode"],
        "emotions": ["nostalgic-cinematic", "nocturnal-intimate", "poetic"],
    },
    {
        "id": "celestial-automaton",
        "name": "天文星图与黄铜机械 · Celestial Automaton",
        "lineage": "celestial-automaton",
        "manifesto": "Observatory night-sky star charts housing engraved brass mechanical instruments and orbital controls.",
        "core_materials": ["brass-automaton", "optical-glass"],
        "typography_dna": "Engraved astronomical serif paired with crisp hairline coordinate numerals.",
        "color_dna": "Deep observatory indigo, brushed antique brass, starlight ivory.",
        "anti_patterns": ["cyberpunk neon pink", "generic sci-fi glow", "flat plastic buttons"],
        "signature_elements": ["brass-dial", "star-chart", "pin-cylinder", "constellation-arc"],
        "emotions": ["poetic", "nocturnal-intimate", "romantic"],
    },
    {
        "id": "jazz-vinyl",
        "name": "中世纪爵士黑胶听音室 · Mid-Century Jazz Vinyl",
        "lineage": "jazz-vinyl",
        "manifesto": "1960s Blue Note modernist sleeve geometry, tactile vinyl turntable mechanics, and cream liner-note typography.",
        "core_materials": ["vinyl-sleeve", "cotton-paper"],
        "typography_dna": "Bold condensed modernist display with archival liner-note serif columns.",
        "color_dna": "Obsidian black, cobalt blue, warm ochre, and cream paper stock.",
        "anti_patterns": ["modern streaming dark-gray clones", "rounded pill spam"],
        "signature_elements": ["vinyl-platter", "liner-note-card", "sleeve-geometry"],
        "emotions": ["nostalgic-cinematic", "bold-avant-garde", "nocturnal-intimate"],
    },
    {
        "id": "brutalist-kinetic",
        "name": "新野兽派瑞士动态网格 · Brutalist Kinetic Grid",
        "lineage": "brutalist-kinetic",
        "manifesto": "Stark bone-white, pitch-black, and vermilion modular grids driven by oversized kinetic typography and zero fluff.",
        "core_materials": ["cotton-paper", "concrete-stone"],
        "typography_dna": "Oversized tight-tracked neo-grotesque display with rigid hairline tabular rules.",
        "color_dna": "Bone white ground, pitch black ink, razor-sharp vermilion signal red.",
        "anti_patterns": ["soft pastel blurs", "rounded bubble cards", "decorative gradients"],
        "signature_elements": ["modular-grid", "oversized-headline", "signal-waveform"],
        "emotions": ["bold-avant-garde", "technical-precision"],
    },
    {
        "id": "swiss-poster",
        "name": "瑞士国际主义排印 · Swiss Monograph",
        "lineage": "swiss-poster",
        "manifesto": "Mathematical 12-column grid discipline, objective typographic hierarchy, and hairline structural separators.",
        "core_materials": ["cotton-paper"],
        "typography_dna": "Precision neo-grotesque hierarchy with strict baseline grid and tabular numerals.",
        "color_dna": "Crisp paper white, carbon ink, single primary accent rule.",
        "anti_patterns": ["ornamental flourishes", "nested cards", "inconsistent margins"],
        "signature_elements": ["hairline-grid", "index-number", "editorial-ledger"],
        "emotions": ["technical-precision", "clinical-crisp", "serene-editorial"],
    },
    {
        "id": "industrial-hardware",
        "name": "精密触感硬件与控制台 · Industrial Hardware",
        "lineage": "industrial-hardware",
        "manifesto": "Dieter Rams & Teenage Engineering tactile instrument surfaces with anodized aluminum, physical dials, and dot-matrix readouts.",
        "core_materials": ["anodized-metal", "phosphor-crt"],
        "typography_dna": "Technical micro-labels, recessed monospace readouts, and precision tick scales.",
        "color_dna": "Brushed silver or warm matte graphite, safety orange and crisp cyan functional accents.",
        "anti_patterns": ["fake glossy skeuomorphism", "ambiguous flat links"],
        "signature_elements": ["rotary-knob", "dot-matrix-display", "tactile-switch", "status-led"],
        "emotions": ["technical-precision", "playful-craft", "clinical-crisp"],
    },
    {
        "id": "architectural-blueprint",
        "name": "建筑蓝图与制图台 · Architectural Blueprint",
        "lineage": "architectural-blueprint",
        "manifesto": "Calibrated drafting coordinates, orthogonal sightlines, technical dimension ticks, and high-contrast blueprint ink.",
        "core_materials": ["architectural-vellum"],
        "typography_dna": "Drafting monospace coordinates paired with clean technical sans headers.",
        "color_dna": "Deep Prussian cobalt ground, drafting white hairlines, amber annotation callouts.",
        "anti_patterns": ["blurry glows", "inconsistent scale grids"],
        "signature_elements": ["coordinate-ruler", "dimension-tick", "sightline-cone"],
        "emotions": ["technical-precision", "nocturnal-intimate"],
    },
    {
        "id": "optical-instrument",
        "name": "光学仪器与精密遥测 · Optical Instrument",
        "lineage": "optical-instrument",
        "manifesto": "Calibrated optical glass planes, crisp reticle hairlines, and high-contrast luminous telemetry readouts.",
        "core_materials": ["optical-glass", "anodized-metal"],
        "typography_dna": "Instrument serif or condensed technical sans with strict tabular readouts.",
        "color_dna": "Alabaster studio daylight or abyssal marine dark with cobalt/cyan optical signals.",
        "anti_patterns": ["blurry neon slop", "heavy SaaS chrome"],
        "signature_elements": ["optical-reticle", "lens-scrubber", "telemetry-rail"],
        "emotions": ["technical-precision", "clinical-crisp"],
    },
    {
        "id": "editorial-monograph",
        "name": "典藏画册与编辑部排印 · Editorial Monograph",
        "lineage": "editorial-monograph",
        "manifesto": "Museum-catalog pacing, authoritative serif headlines, generous breathing room, and tactile paper contrast.",
        "core_materials": ["cotton-paper", "linen-cloth"],
        "typography_dna": "High-contrast editorial serif paired with refined sans body and small-caps labels.",
        "color_dna": "Warm archival paper or deep espresso ink with antique brass or muted cobalt accents.",
        "anti_patterns": ["generic hero cards", "stock gradients"],
        "signature_elements": ["drop-cap", "editorial-folio", "index-rail"],
        "emotions": ["serene-editorial", "poetic", "tactile-warm"],
    },
    {
        "id": "nordic-craft",
        "name": "北欧自然手工艺 · Nordic Craft",
        "lineage": "nordic-craft",
        "manifesto": "Low-glare linen, warm birch wood, and terracotta clay surfaces emphasizing calm readability and human craft.",
        "core_materials": ["linen-cloth", "terracotta-clay", "cotton-paper"],
        "typography_dna": "Warm humanist sans and friendly editorial serif with relaxed line height.",
        "color_dna": "Oatmeal linen, soft birch, muted sage, terracotta accent.",
        "anti_patterns": ["harsh pure black #000", "cold neon accents"],
        "signature_elements": ["cork-strip", "linen-card", "terracotta-badge"],
        "emotions": ["tactile-warm", "serene-editorial", "playful-craft"],
    },
    {
        "id": "risograph-zine",
        "name": "孔版印独立志 · Risograph Zine",
        "lineage": "risograph-zine",
        "manifesto": "Tactile overprint soy inks, halftone paper texture, DIY cassette/zine energy, and expressive graphic color.",
        "core_materials": ["risograph-ink", "cotton-paper"],
        "typography_dna": "Expressive display type mixed with typewriter/handwritten tracklist notes.",
        "color_dna": "Uncoated cream paper with fluorescent pink, cobalt blue, and sunflower yellow overprints.",
        "anti_patterns": ["sterile flat vector icons", "corporate gray bars"],
        "signature_elements": ["halftone-grain", "cassette-jcard", "overprint-stamp"],
        "emotions": ["playful-craft", "bold-avant-garde", "nostalgic-cinematic"],
    },
    {
        "id": "bauhaus-pavilion",
        "name": "日光包豪斯展馆 · Bauhaus Pavilion",
        "lineage": "bauhaus-pavilion",
        "manifesto": "Sunlit travertine architecture, bold primary-color geometric forms, and crisp modernist spatial rhythm.",
        "core_materials": ["concrete-stone", "cotton-paper"],
        "typography_dna": "Geometric modernist sans headlines with asymmetric block alignment.",
        "color_dna": "Warm travertine stone, signal red, cobalt blue, ochre yellow, carbon black.",
        "anti_patterns": ["muddy dark mode", "ornate Victorian borders"],
        "signature_elements": ["geometric-sculpture", "primary-block", "architectural-shadow"],
        "emotions": ["bold-avant-garde", "playful-craft"],
    },
    {
        "id": "haute-perfumery",
        "name": "巴黎高定香氛与珠宝盒 · Haute Perfumery",
        "lineage": "haute-perfumery",
        "manifesto": "Faceted crystal glass, Art Deco brass borders, embossed paper labels, and intimate luxury pacing.",
        "core_materials": ["optical-glass", "cotton-paper", "brass-automaton"],
        "typography_dna": "High-fashion Didone serif with wide-tracked small-caps metadata.",
        "color_dna": "Champagne ivory, smoky quartz, champagne gold, deep velvet ink.",
        "anti_patterns": ["heavy dark toolbars", "cluttered badges"],
        "signature_elements": ["embossed-label", "crystal-flacon", "deco-border"],
        "emotions": ["romantic", "poetic", "serene-editorial"],
    },
    {
        "id": "archival-stationery",
        "name": "典藏信笺与活版印刷 · Archival Stationery",
        "lineage": "archival-stationery",
        "manifesto": "Letterpress debossed cotton stock, wax seals, ribbon dividers, and tactile ceremonial print craft.",
        "core_materials": ["cotton-paper", "wax-seal"],
        "typography_dna": "Classic letterpress serif with italic ceremonial notes and engraved rules.",
        "color_dna": "Warm parchment, charcoal engraving ink, crimson or forest wax seal.",
        "anti_patterns": ["flat neon pills", "crowded dashboard widgets"],
        "signature_elements": ["wax-seal", "letterpress-border", "escort-card"],
        "emotions": ["romantic", "tactile-warm", "serene-editorial"],
    },
    {
        "id": "minimal-standard",
        "name": "克制极简基线 · Minimal Standard",
        "lineage": "minimal-standard",
        "manifesto": "Restrained standing-exit baseline prioritizing content clarity, generous whitespace, and effortless utility.",
        "core_materials": ["porcelain-enamel", "cotton-paper"],
        "typography_dna": "Clean neutral sans with disciplined scale and effortless scanability.",
        "color_dna": "Pure porcelain ground, deep charcoal text, single calm teal or slate accent.",
        "anti_patterns": ["unearned decoration", "gratuitous animation"],
        "signature_elements": ["clean-canvas", "inline-popover"],
        "emotions": ["clinical-crisp", "serene-editorial"],
    },
]


class StyleFamilyStore:
    """Loads foundational StyleFamilies across builtin -> user-global -> workspace-local layers."""

    def __init__(self, *, global_dir: Path | None = None, custom_dir: Path | None = None) -> None:
        self.global_dir = global_dir
        self.custom_dir = custom_dir

    @staticmethod
    def _load_file(path: Path, default_source: str) -> list[StyleFamily]:
        if not path.is_file():
            return []
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return []
        items = raw.get("families", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        out: list[StyleFamily] = []
        for item in items:
            if isinstance(item, dict):
                item_copy = dict(item)
                item_copy.setdefault("source", default_source)
                try:
                    out.append(StyleFamily.from_dict(item_copy))
                except ValueError:
                    continue
        return out

    def load_families(self) -> list[StyleFamily]:
        by_id: dict[str, StyleFamily] = {}
        for item in BUILTIN_FAMILIES:
            fam = StyleFamily.from_dict({**item, "source": "builtin"})
            by_id[fam.id] = fam
        if self.global_dir is not None:
            for fam in self._load_file(self.global_dir / "families.json", "user-global"):
                by_id[fam.id] = fam
        if self.custom_dir is not None:
            for fam in self._load_file(self.custom_dir / "families.json", "local"):
                by_id[fam.id] = fam
        return list(by_id.values())

    def save_family(self, family: StyleFamily, *, scope: str = "global") -> Path:
        family.validate()
        base = self.global_dir if (scope == "global" and self.global_dir is not None) else self.custom_dir
        if base is None:
            raise ValueError("未配置家族存储目录")
        base.mkdir(parents=True, exist_ok=True)
        target = base / "families.json"
        existing = self._load_file(target, "user-global" if scope == "global" else "local")
        family.source = "user-global" if scope == "global" else "local"
        merged = [f for f in existing if f.id != family.id] + [family]
        target.write_text(
            json.dumps({"families": [f.to_dict() for f in merged]}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return target

    def build_family_tree(self, worlds: list[ConceptWorld]) -> list[dict[str, Any]]:
        """Group ConceptWorlds under their parent StyleFamily and compute scene coverage."""
        families = self.load_families()
        by_id: dict[str, StyleFamily] = {f.id: f for f in families}
        grouped: dict[str, list[ConceptWorld]] = {f.id: [] for f in families}

        for w in worlds:
            fid = (w.family_id or w.facets.lineage or "editorial-monograph").strip().lower()
            if fid not in by_id:
                # Auto-synthesize an ad-hoc family node so no world is orphaned
                by_id[fid] = StyleFamily(
                    id=fid,
                    name=fid.replace("-", " ").title(),
                    lineage=fid,
                    manifesto=w.form,
                    core_materials=list(w.facets.medium),
                    emotions=list(w.facets.emotion),
                    source=w.source,
                )
                grouped[fid] = []
            grouped[fid].append(w)

        result: list[dict[str, Any]] = []
        for fid, fam in by_id.items():
            attached = grouped.get(fid, [])
            scenes: list[str] = []
            for w in attached:
                if w.scene_domain and w.scene_domain not in scenes:
                    scenes.append(w.scene_domain)
                for m in w.modes:
                    if m.value not in scenes:
                        scenes.append(m.value)
            hero = fam.hero_specimen
            if not hero:
                for w in attached:
                    if w.reference_image or w.hero_image:
                        hero = w.reference_image or w.hero_image
                        break
            entry = fam.to_dict()
            entry["hero_specimen"] = hero
            entry["world_count"] = len(attached)
            entry["scene_coverage"] = scenes
            entry["worlds"] = [w.to_dict() for w in attached]
            result.append(entry)

        result.sort(key=lambda x: (-x["world_count"], x["id"]))
        return result

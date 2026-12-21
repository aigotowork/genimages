"""Contract tests for M13: StyleFamily, ArtifactAnnotation, namespaced tags, and provenance protection."""

from __future__ import annotations

import pytest

from genimages.contracts.annotation import (
    AnnotationProvenance,
    AnnotationSource,
    ArtifactAnnotation,
    ObservedPalette,
    StyleFamily,
    dedupe_namespaced_tags,
    group_tags_by_namespace,
    normalize_namespaced_tag,
)
from genimages.contracts.design_system import ConceptWorld, SurfaceMode, VisualGrammar
from genimages.contracts.models import ArtifactKind, ArtifactRecord


def test_namespaced_tag_normalization_and_alias_folding() -> None:
    assert normalize_namespaced_tag("Element: Wax Seal!") == "element:wax-seal"
    assert normalize_namespaced_tag("element:chalk") == "element:chalkboard"
    assert normalize_namespaced_tag("Wabi Sabi", default_namespace="style") == "style:wabi-sabi"
    assert normalize_namespaced_tag("custom_ns:Kinetic Origami") == "custom_ns:kinetic-origami"

    tags = dedupe_namespaced_tags(["element:chalk", "element:chalkboard", "scene:Wedding Seating", "material:washi-paper"])
    assert tags == ["element:chalkboard", "scene:wedding-seating", "material:washi-indigo"]
    assert group_tags_by_namespace(tags) == {
        "element": ["chalkboard"],
        "scene": ["wedding-seating"],
        "material": ["washi-indigo"],
    }


def test_artifact_annotation_provenance_protects_human_edits() -> None:
    human = ArtifactAnnotation(
        visual_summary="Hand-stitched indigo book spine with woven waveform",
        tags=["element:book-spine", "material:washi-indigo"],
        reuse_hints=["baseline", "element"],
        provenance=AnnotationProvenance(source=AnnotationSource.HUMAN_EDITED, annotated_at="2026-12-21T08:00:00Z"),
    )
    auto = ArtifactAnnotation(
        visual_summary="Generic auto summary",
        tags=["palette:light-warm", "element:book-spine"],
        palette=ObservedPalette(dominant_hex=["#F2ECE0", "#243B55"], mean_luminance=0.72, warmth=0.14, observed_polarity="light-warm"),
        reuse_hints=["inspiration"],
        provenance=AnnotationProvenance(source=AnnotationSource.AUTO_PIXEL, annotated_at="2026-12-21T08:05:00Z"),
    )
    merged = human.merge_from(auto)
    assert merged.visual_summary == human.visual_summary
    assert merged.provenance.source == AnnotationSource.HUMAN_EDITED
    assert "palette:light-warm" in merged.tags
    assert "element:book-spine" in merged.tags
    assert merged.palette is not None and merged.palette.dominant_hex[0] == "#F2ECE0"


def test_artifact_record_roundtrip_with_annotation() -> None:
    rec = ArtifactRecord(
        id="frame_01",
        kind=ArtifactKind.PROTO_FRAME,
        path="frames/v1.png",
        width=3840,
        height=2160,
        annotation=ArtifactAnnotation(
            visual_summary="Sunlit botanical linen wedding table planner",
            tags=["scene:wedding-seating", "element:place-card"],
            reuse_hints=["baseline"],
            provenance=AnnotationProvenance(source=AnnotationSource.AGENT_REVIEWED),
        ),
    )
    restored = ArtifactRecord.from_dict(rec.to_dict())
    assert restored.annotation is not None
    assert restored.annotation.visual_summary == "Sunlit botanical linen wedding table planner"
    assert "scene:wedding-seating" in restored.annotation.tags


def test_style_family_validation_and_concept_world_family_link() -> None:
    fam = StyleFamily(
        id="wabi-sabi-print",
        name="和纸版画与静谧装帧 · Wabi-Sabi Print",
        lineage="wabi-sabi-print",
        manifesto="Deckled paper grain, stitched bindings, restrained vermilion seal accents.",
        core_materials=["washi-indigo", "linen-cloth"],
    )
    fam.validate()
    assert StyleFamily.from_dict(fam.to_dict()).id == "wabi-sabi-print"

    with pytest.raises(ValueError):
        StyleFamily(id="Bad Id!", name="X", lineage="x", manifesto="x").validate()

    w = ConceptWorld(
        id="wabi-gift-song",
        name="Wabi Gift Song",
        tier="atmosphere",
        modes=[SurfaceMode.EXPERIENCE],
        form="Hand-stitched indigo folio for gifting songs",
        grammar=VisualGrammar(),
        family_id="wabi-sabi-print",
        scene_domain="gift-music",
    )
    d = w.to_dict()
    assert d["family_id"] == "wabi-sabi-print"
    assert d["scene_domain"] == "gift-music"

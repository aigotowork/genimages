"""Contract tests for M20 (ProductPRD / SuitePlan / lint) and M21 (Token export / CodeRecipe)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from genimages.contracts.design_system import ColorStrategy, DesignSystemSpec, DesignTokens
from genimages.contracts.prd import ( 
    PrdEntity,
    PrdScreenSpec,
    ProductPRD,
    ScreenRole,
    lint_prd_against_scene_graph,
)
from genimages.contracts.token_export import CodeRecipe, export_design_tokens


def test_prd_roundtrip_markdown_and_bidirectional_scene_lint(tmp_path: Path) -> None:
    sg = tmp_path / "ux-scene-graph.yaml"
    sg.write_text(
        "scenes:\n  - id: home-darkroom\n    title: Home\n  - id: vault\n    title: Vault\n",
        encoding="utf-8",
    )
    prd = ProductPRD(
        group="Songkeep",
        summary="A24 35mm cinema gift-song experience.",
        entities=[PrdEntity(name="GiftSong", fields=["id", "title", "audioUrl"], invariants=["title non-empty"])],
        journeys=["Discover gift -> Create song -> Share wax-sealed premiere"],
        screens=[
            PrdScreenSpec(
                screen_id="home",
                title="Darkroom Home",
                route="/",
                role=ScreenRole.ANCHOR,
                ux_scene_id="home-darkroom",
                platforms=["web", "mobile"],
                states=["default"],
                key_blocks=["35mm player", "12-frame contact sheet"],
                binding_ids={"web:default": "songkeep-home-baseline"},
            ),
            PrdScreenSpec(
                screen_id="create-studio",
                title="Create Studio",
                route="/create",
                role=ScreenRole.COMPANION,
                ux_scene_id="missing-scene",
                platforms=["web"],
                states=["default", "empty"],
                key_blocks=["5-step stepper"],
            ),
        ],
        ux_scene_graph_path=str(sg),
    )
    restored = ProductPRD.from_dict(prd.to_dict())
    assert restored is not None
    assert len(restored.screens) == 2
    md = restored.project_markdown()
    assert "# Product PRD — Songkeep" in md
    assert "1/2" in md

    lint_res = lint_prd_against_scene_graph(restored)
    assert lint_res["ok"] is False
    assert any("missing-scene" in e for e in lint_res["errors"])
    assert any("vault" in w for w in lint_res["warnings"])


def test_export_design_tokens_three_formats() -> None:
    spec = DesignSystemSpec(
        group="Songkeep",
        world_id="a24-cinema-contact-sheet",
        world_name="A24 Cinema",
        color_strategy=ColorStrategy.COMMITTED,
        tokens=DesignTokens(
            colors={"bg_dark": "#121110", "accent_gold": "#E7B84F"},
            fonts={"display": "'Newsreader', serif", "mono": "'JetBrains Mono', monospace"},
            radii={"card": "12px"},
            spacing={"section": "24px"},
        ),
    )
    css = export_design_tokens(spec, "css")
    assert ":root {" in css and "--color-bg-dark: #121110;" in css and "--radius-card: 12px;" in css

    tw = export_design_tokens(spec, "tailwind")
    assert "@theme {" in tw and "--spacing-section: 24px;" in tw

    w3c = json.loads(export_design_tokens(spec, "w3c-json"))
    assert w3c["color"]["accent-gold"]["$type"] == "color"
    assert w3c["color"]["accent-gold"]["$value"] == "#E7B84F"


def test_code_recipe_gate_requires_zero_hard_defects() -> None:
    with pytest.raises(ValueError, match="probe_hard_defects"):
        CodeRecipe.from_dict({
            "id": "bad-recipe",
            "title": "Unverified",
            "family_id": "indie-cinema",
            "verification_evidence": {"probe_hard_defects": 2},
        })
    good = CodeRecipe.from_dict({
        "id": "songkeep-a24-darkroom-v1",
        "title": "Songkeep A24 Darkroom",
        "family_id": "indie-cinema",
        "world_id": "a24-cinema-contact-sheet",
        "verification_evidence": {"probe_hard_defects": 0, "visual_diff_overall": 0.72},
    })
    assert good.id == "songkeep-a24-darkroom-v1"

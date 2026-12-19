"""Tests for intent-first contracts, strict key rejection, and internal GridLayoutPlanner."""

import pytest

from genimages.contracts.models import (
    AppProtoSpec,
    GenerationModeKind,
    GenerationRequest,
    SpiritsAssetsSpec,
    SpiritsGifSpec,
    normalize_hex_color,
    parse_delay_ms,
)
from genimages.contracts.policies import GridLayoutPlanner
from genimages.contracts.schemas import get_schema_document


def test_app_proto_one_image_per_screen_enables_block_states_by_default():
    spec = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "design-system": True,
            "screens": {
                "home": {"desc": "Home screen", "blocks": {"hero": "Hero card"}},
            },
        }
    )
    assert spec.one_image_per_screen is True
    assert spec.with_block_states is True
    assert spec.design_system is True
    assert len(spec.screens) == 1
    assert spec.screens[0].id == "home"
    assert spec.screens[0].blocks[0].id == "hero"


def test_app_proto_explicit_disable_block_states():
    spec = AppProtoSpec.from_dict({"one-image-per-screen": True, "with-block-states": False})
    assert spec.with_block_states is False


def test_internal_details_rejected_in_public_contracts():
    with pytest.raises(ValueError, match="不支持的参数"):
        SpiritsAssetsSpec.from_dict({"cols": 4, "lines": 4})
    with pytest.raises(ValueError, match="不支持的参数"):
        SpiritsGifSpec.from_dict({"frames": 16, "cols": 4, "lines": 4})
    with pytest.raises(ValueError, match="不支持的参数"):
        AppProtoSpec.from_dict({"slice-tolerance": 20})


def test_context_cannot_replace_prompt():
    req = GenerationRequest(mode=GenerationModeKind.STANDARD, prompt="", context="only context")
    with pytest.raises(ValueError, match="prompt"):
        req.validate()

    gif_req = GenerationRequest(
        mode=GenerationModeKind.SPIRITS_GIF,
        prompt="",
        context="only context",
        spirits_gif=SpiritsGifSpec(),
    )
    with pytest.raises(ValueError, match="prompt"):
        gif_req.validate()


def test_grid_planner_and_delay_parsing():
    assert parse_delay_ms("20ms") == 20
    assert parse_delay_ms("0.05s") == 50
    assert parse_delay_ms(40) == 40
    assert normalize_hex_color("#fff") == "#FFFFFF"
    assert normalize_hex_color("auto") == "auto"

    g30 = GridLayoutPlanner.plan(30)
    assert (g30.cols, g30.rows) == (6, 5)
    g16 = GridLayoutPlanner.plan(16)
    assert (g16.cols, g16.rows) == (4, 4)
    g10 = GridLayoutPlanner.plan(10)
    assert g10.capacity >= 10 and g10.cols >= g10.rows


def test_spirits_specs_and_schema_catalog():
    assets = SpiritsAssetsSpec.from_dict({"style-ref": "ref.png", "count": 20})
    assert assets.count == 20 and assets.style_ref == ("ref.png",)

    assets_by_items = SpiritsAssetsSpec.from_dict({"items": ["sword", "shield", "potion"]})
    assert assets_by_items.count == 3

    gif = SpiritsGifSpec.from_dict({"frames": 30, "same-first-last": True, "delay": "20ms"})
    assert gif.frames == 30 and gif.delay_ms == 20

    doc = get_schema_document()
    assert "cols" not in doc["modes"]["spirits-assets"]["properties"]
    assert "count" in doc["modes"]["spirits-assets"]["properties"]
    assert "cols" not in doc["modes"]["spirits-gif"]["properties"]

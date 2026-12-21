"""Tests for mode visual prompt translation, anchor locking, auto-sharding, and smart chroma backdrop."""

from genimages.contracts.models import (
    AppProtoSpec,
    GenerationModeKind,
    GenerationRequest,
    SpiritsAssetsSpec,
    SpiritsGifSpec,
)
from genimages.contracts.policies import ChromaPolicy, GridLayoutPlanner
from genimages.modes import get_mode


def test_app_proto_visual_translation_anchor_locking_and_4k_design_system():
    spec = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "design-system": True,
            "screens": {
                "home": {"desc": "Home dashboard", "blocks": {"hero": {"desc": "Featured banner", "states": ["default", "loading"]}}},
                "detail": {"desc": "Detail view"},
            },
        }
    )
    req = GenerationRequest(
        mode=GenerationModeKind.APP_PROTO,
        prompt="Clean iOS meditation wellness app",
        context="B2C daily mindfulness tracker",
        app_proto=spec,
    )
    mode = get_mode(req.mode)
    jobs = mode.plan_jobs(req)
    policy = mode.build_processing_policy(req)
    assert policy["resolved_aesthetic"] == "organic-calm"
    assert len(jobs) == 4
    assert [(j.role, j.stage, j.aspect_ratio) for j in jobs] == [
        ("screen_anchor", 0, "9:16"),
        ("screen", 1, "9:16"),
        ("block_states", 2, "16:9"),
        ("design_system", 3, "16:9"),
    ]
    assert jobs[1].depends_on_jobs == ["screen-01-home"]
    assert jobs[3].image_size_override == "4K"
    assert set(jobs[3].depends_on_jobs) == {"screen-01-home", "screen-02-detail"}
    # Visual translation must not leak internal schema keys into the prompt
    assert "hero:" not in jobs[0].prompt
    assert "Featured banner" in jobs[0].prompt
    assert "Apple Design Award" in jobs[0].prompt
    assert "skeleton shimmer loading" in jobs[2].prompt


def test_app_proto_style_explore_anchor_screen_and_multi_variants():
    # 1. Explicit anchor_screen puts 'player' first
    spec_anchor = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "with-block-states": False,
            "anchor-screen": "player",
            "screens": {"home": {"desc": "Home"}, "player": {"desc": "Player"}},
        }
    )
    jobs_a = get_mode(GenerationModeKind.APP_PROTO).plan_jobs(
        GenerationRequest(mode=GenerationModeKind.APP_PROTO, prompt="Meditation app", app_proto=spec_anchor)
    )
    assert [(j.job_key, j.stage) for j in jobs_a] == [("screen-01-player", 0), ("screen-02-home", 1)]
    assert jobs_a[1].depends_on_jobs == ["screen-01-player"]

    # 2. External style-ref allows all screens to run concurrently in Stage 0
    spec_ref = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "with-block-states": False,
            "style-ref": "./chosen_hero.png",
            "screens": {"home": {"desc": "Home"}, "player": {"desc": "Player"}},
        }
    )
    jobs_r = get_mode(GenerationModeKind.APP_PROTO).plan_jobs(
        GenerationRequest(mode=GenerationModeKind.APP_PROTO, prompt="Meditation app", app_proto=spec_ref)
    )
    assert [j.stage for j in jobs_r] == [0, 0]
    assert all("./chosen_hero.png" in j.refs for j in jobs_r)

    # 3. Multi-variant exploration builds isolated per-variant DAG chains
    spec_var = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "with-block-states": False,
            "design-system": True,
            "style-variants": ["organic-calm", "dark-studio"],
            "screens": {"home": {"desc": "Home"}, "player": {"desc": "Player"}},
        }
    )
    jobs_v = get_mode(GenerationModeKind.APP_PROTO).plan_jobs(
        GenerationRequest(mode=GenerationModeKind.APP_PROTO, prompt="Meditation app", app_proto=spec_var)
    )
    assert len(jobs_v) == 6
    by_key = {j.job_key: j for j in jobs_v}
    assert by_key["v1-organic-calm-screen-02-player"].depends_on_jobs == ["v1-organic-calm-screen-01-home"]
    assert by_key["v2-dark-studio-screen-02-player"].depends_on_jobs == ["v2-dark-studio-screen-01-home"]
    assert by_key["v1-organic-calm-design-system"].depends_on_jobs == [
        "v1-organic-calm-screen-01-home",
        "v1-organic-calm-screen-02-player",
    ]


def test_spirits_assets_auto_sharding_and_chroma_selection():
    assert ChromaPolicy.choose_bg_color("纯白雪花与云朵图标") == "#00E676"
    assert ChromaPolicy.choose_bg_color("红宝石魔法药水") == "#FFFFFF"

    sheets = GridLayoutPlanner.plan_sheets(36)
    assert len(sheets) == 2
    assert sum(s.total_items for s in sheets) == 36

    spec = SpiritsAssetsSpec.from_dict({"count": 36, "style-ref": "style.png"})
    req = GenerationRequest(
        mode=GenerationModeKind.SPIRITS_ASSETS,
        prompt="白色云朵与雪花徽章",
        spirits_assets=spec,
    )
    mode = get_mode(req.mode)
    jobs = mode.plan_jobs(req)
    policy = mode.build_processing_policy(req)
    assert len(jobs) == 2
    assert [(j.role, j.stage) for j in jobs] == [("sprite_sheet_anchor", 0), ("sprite_sheet", 1)]
    assert jobs[1].depends_on_roles == ["sprite_sheet_anchor"]
    assert policy["bg_color"] == "#00E676"
    assert "#00E676" in jobs[0].prompt


def test_spirits_gif_seamless_loop_prompt():
    spec = SpiritsGifSpec.from_dict({"frames": 12, "same-first-last": True, "delay": "30ms"})
    req = GenerationRequest(
        mode=GenerationModeKind.SPIRITS_GIF,
        prompt="Bouncing slime idle animation",
        spirits_gif=spec,
    )
    mode = get_mode(req.mode)
    jobs = mode.plan_jobs(req)
    policy = mode.build_processing_policy(req)
    assert len(jobs) == 1
    assert policy["grid"]["cols"] == 4 and policy["grid"]["rows"] == 3
    assert policy["align"] == "cell"
    assert "SEAMLESS LOOP REQUIRED" in jobs[0].prompt
    assert "MOTION AMPLITUDE & KEYFRAME PROGRESSION" in jobs[0].prompt


def test_style_engine_does_not_restrict_custom_directions_and_isolates_states():
    # 1. Bespoke dark/bioluminescent prompt must NOT inherit Apple Native Craft (#F5F5F7)
    spec = AppProtoSpec.from_dict(
        {
            "one-image-per-screen": True,
            "style-explore": True,
            "style-variants": [
                "深渊光学 HUD #040812 生物荧光青",
                {"name": "博物铜版", "desc": "维多利亚羊皮纸与黄铜载玻片", "aesthetic": "custom"},
            ],
            "screens": {
                "scanner": {
                    "desc": "Live optical scanner",
                    "blocks": {"hud": {"desc": "Scanner HUD", "states": ["scanning", "locked", "murky"]}},
                },
                "atlas": {"desc": "Depth atlas"},
            },
        }
    )
    req = GenerationRequest(
        mode=GenerationModeKind.APP_PROTO,
        prompt="Marine biology encyclopedia app",
        app_proto=spec,
    )
    jobs = get_mode(req.mode).plan_jobs(req)
    by_role = {}
    for j in jobs:
        by_role.setdefault(j.role, []).append(j)

    # Style explore defaults to 4K for uncompromising first-shot visual quality
    assert all(j.image_size_override == "4K" for j in by_role["style_explore"])
    # Custom variants must NEVER inject hardcoded #F5F5F7 / Apple Native Craft light-mode overrides
    for j in jobs:
        assert "#F5F5F7" not in j.prompt
        assert "Apple Native Craft" not in j.prompt
        assert "Style Fidelity" in j.prompt

    # Main screen isolates default state; followup screen enforces accurate active tab state
    assert any("State Isolation" in j.prompt for j in by_role["screen_anchor"])
    assert any("Navigation State Accuracy" in j.prompt for j in by_role["screen"])
    # Block states job carries semantic expected_labels for slicer
    assert by_role["block_states"][0].metadata["expected_labels"] == [
        "hud · scanning",
        "hud · locked",
        "hud · murky",
    ]

    # 2. Glow/translucent subjects pick high-contrast chroma backdrop instead of #FFFFFF
    assert ChromaPolicy.choose_bg_color("深海生物荧光水母图标") == "#FF00FF"
    assert ChromaPolicy.choose_bg_color("粉紫色发光水晶水母") == "#00E676"

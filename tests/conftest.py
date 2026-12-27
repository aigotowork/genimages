import pytest


@pytest.fixture
def live_probe_metadata():
    return {
        "mode": "live",
        "engines_used": ["dom-invariants", "axe-core", "stress-motion", "builtin-static", "impeccable-detect"],
        "viewports": ["1440x900", "390x844"],
        "stress_summary": {
            "enabled": True,
            "scenarios_run": ["long-text", "empty", "large-list", "cls", "reduced-motion"],
        },
    }

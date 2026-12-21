"""Multi-screen app-suite planner, runner, and cross-screen consistency auditor (M20 · ADR-010)."""

from .planner import (
    audit_suite_consistency,
    plan_suite,
    resolve_anchor_refs,
    run_suite,
)
from .workspace_graph import build_product_workspace

__all__ = [
    "audit_suite_consistency",
    "build_product_workspace",
    "plan_suite",
    "resolve_anchor_refs",
    "run_suite",
]

"""Modular domain CLI command handlers for genimages."""

from .annotate_cmds import handle_annotate, handle_search
from .asset_cmds import handle_asset
from .catalog_cmds import handle_catalog
from .comp_cmds import _nearest_aspect_ratio, handle_comp
from .design_cmds import (
    ANTI_HERO_GUARDRAIL,
    _build_explore_request,
    _detect_prompt_language,
    _parse_region_spec,
    _strip_cjk_prefix,
    handle_contract,
    handle_design,
)
from .doctor_cmds import handle_doctor
from .gen_cmds import (
    _build_generation_request,
    _format_run_output,
    handle_config,
    handle_gallery,
    handle_gen,
    handle_query,
    handle_reprocess,
    handle_resume,
    handle_runs,
)
from .hook_cmds import handle_hook
from .prd_cmds import handle_prd, handle_suite
from .product_cmds import handle_product
from .reference_cmds import handle_references
from .review_cmds import handle_review

__all__ = [
    "ANTI_HERO_GUARDRAIL",
    "_build_explore_request",
    "_build_generation_request",
    "_detect_prompt_language",
    "_format_run_output",
    "_nearest_aspect_ratio",
    "_parse_region_spec",
    "_strip_cjk_prefix",
    "handle_annotate",
    "handle_asset",
    "handle_catalog",
    "handle_comp",
    "handle_config",
    "handle_contract",
    "handle_design",
    "handle_doctor",
    "handle_gallery",
    "handle_gen",
    "handle_hook",
    "handle_prd",
    "handle_product",
    "handle_query",
    "handle_reprocess",
    "handle_resume",
    "handle_review",
    "handle_runs",
    "handle_search",
    "handle_suite",
]

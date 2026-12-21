"""Post-generation artifact annotation engine (pixel palette + semantic namespaced tags + provenance protection)."""

from .annotator import (
    annotate_artifact_auto,
    annotate_run,
    extract_observed_palette,
    load_tag_aliases,
    save_tag_alias,
)

__all__ = [
    "annotate_artifact_auto",
    "annotate_run",
    "extract_observed_palette",
    "load_tag_aliases",
    "save_tag_alias",
]

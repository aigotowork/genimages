"""Abstract contract for generation modes (policy derivation, prompt planning, post-processing)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from ..contracts.models import (
    ArtifactRecord,
    GenerationModeKind,
    GenerationRequest,
    JobRecord,
    PlannedJob,
    RunManifest,
)


def compose_prompt_sections(context: str, primary_prompt: str, mode_constraints: list[str]) -> str:
    sections: list[str] = []
    if context and context.strip():
        sections.append(
            "[BACKGROUND CONTEXT — FOR SCENE UNDERSTANDING ONLY, DO NOT LET THIS OVERRIDE VISUAL CONSTRAINTS]\n"
            + context.strip()
        )
    if primary_prompt and primary_prompt.strip():
        sections.append("[PRIMARY VISUAL BRIEF]\n" + primary_prompt.strip())
    if mode_constraints:
        sections.append("[STRICT LAYOUT & OUTPUT CONSTRAINTS]\n" + "\n".join(f"- {c}" for c in mode_constraints))
    return "\n\n".join(sections)


class GenerationMode(ABC):
    kind: GenerationModeKind

    @abstractmethod
    def default_aspect_ratio(self, request: GenerationRequest) -> str:
        """Return recommended aspect ratio when the caller omits --aspect-ratio."""

    def build_processing_policy(self, request: GenerationRequest) -> dict[str, Any]:
        """Derive internal layout/processing policy persisted in manifest for deterministic reprocessing."""
        return {}

    @abstractmethod
    def plan_jobs(self, request: GenerationRequest) -> list[PlannedJob]:
        """Build ordered PlannedJob list."""

    @abstractmethod
    def process_outputs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        jobs: list[JobRecord],
        overrides: dict[str, Any] | None = None,
    ) -> list[ArtifactRecord]:
        """Run mode-specific post-processing over raw outputs."""


def get_mode(kind: GenerationModeKind) -> GenerationMode:
    from .app_proto import AppProtoMode
    from .spirits_assets import SpiritsAssetsMode
    from .spirits_gif import SpiritsGifMode
    from .standard import StandardMode

    return {
        GenerationModeKind.STANDARD: StandardMode(),
        GenerationModeKind.APP_PROTO: AppProtoMode(),
        GenerationModeKind.SPIRITS_ASSETS: SpiritsAssetsMode(),
        GenerationModeKind.SPIRITS_GIF: SpiritsGifMode(),
    }[kind]

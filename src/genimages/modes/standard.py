"""Standard direct image generation mode."""

from __future__ import annotations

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
from .base import GenerationMode, compose_prompt_sections


class StandardMode(GenerationMode):
    kind = GenerationModeKind.STANDARD

    def default_aspect_ratio(self, request: GenerationRequest) -> str:
        return request.aspect_ratio or "1:1"

    def plan_jobs(self, request: GenerationRequest) -> list[PlannedJob]:
        prompt = compose_prompt_sections(request.context, request.prompt, [])
        ratio = self.default_aspect_ratio(request)
        jobs: list[PlannedJob] = []
        for idx in range(1, request.count + 1):
            jobs.append(
                PlannedJob(
                    job_key=f"gen-{idx:02d}",
                    role="primary",
                    prompt=prompt,
                    aspect_ratio=ratio,
                    refs=list(request.images),
                )
            )
        return jobs

    def process_outputs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        jobs: list[JobRecord],
        overrides: dict[str, Any] | None = None,
    ) -> list[ArtifactRecord]:
        # Standard mode keeps raw outputs as final artifacts
        return []

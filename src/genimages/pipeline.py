"""Staged concurrent generation pipeline with anchor-ref propagation, --ref-run, and resume."""

from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image

from .client import ImageAPIClient
from .contracts.models import (
    ArtifactKind,
    ArtifactRecord,
    GenerationRequest,
    JobRecord,
    PlannedJob,
    RunManifest,
)
from .modes import get_mode
from .storage.workspace import WorkspaceStore


class GenerationPipeline:
    """Coordinates staged concurrent generation, cross-stage anchor refs, resume, and post-processing."""

    def __init__(self, client: ImageAPIClient, store: WorkspaceStore, max_workers: int = 4) -> None:
        self.client = client
        self.store = store
        self.max_workers = max(1, int(max_workers))

    def _resolve_request_refs(self, request: GenerationRequest) -> GenerationRequest:
        if not request.ref_runs:
            return request
        extra: list[str] = []
        for rid in request.ref_runs:
            for path in self.store.resolve_ref_run_images(rid):
                if path not in extra:
                    extra.append(path)
        merged = tuple(dict.fromkeys([*extra, *request.images]))[:16]
        return GenerationRequest(**{**request.__dict__, "images": merged})

    def plan(self, request: GenerationRequest) -> list[PlannedJob]:
        resolved = self._resolve_request_refs(request)
        resolved.validate()
        mode = get_mode(resolved.mode)
        return mode.plan_jobs(resolved)

    def run(self, request: GenerationRequest, cli_command: str = "") -> tuple[Path, RunManifest]:
        resolved = self._resolve_request_refs(request)
        resolved.validate()
        mode = get_mode(resolved.mode)
        planned_jobs = mode.plan_jobs(resolved)
        aspect_ratio = mode.default_aspect_ratio(resolved)
        title = resolved.title.strip() or self._derive_title(resolved)
        run_id, run_dir = self.store.create_run_dir(resolved.mode.value, title)

        all_input_refs = list(resolved.images)
        if resolved.app_proto:
            if resolved.app_proto.style_ref:
                all_input_refs.extend(resolved.app_proto.style_ref)
            for vs in resolved.app_proto.variant_specs:
                all_input_refs.extend(vs.refs)
        if resolved.spirits_assets and resolved.spirits_assets.style_ref:
            all_input_refs.extend(resolved.spirits_assets.style_ref)
        if resolved.spirits_gif and resolved.spirits_gif.style_ref:
            all_input_refs.extend(resolved.spirits_gif.style_ref)
        all_input_refs = list(dict.fromkeys(all_input_refs))
        from .storage.canvas import CanvasGraphBuilder

        parent_refs = CanvasGraphBuilder(self.store).resolve_lineage_refs(all_input_refs)

        manifest = RunManifest(
            run_id=run_id,
            mode=resolved.mode,
            title=title,
            prompt=resolved.prompt,
            context=resolved.context,
            created_at=RunManifest.now_iso(),
            model=resolved.model,
            image_size=resolved.image_size,
            aspect_ratio=aspect_ratio,
            input_fidelity=resolved.input_fidelity,
            refs=all_input_refs,
            parent_refs=parent_refs,
            group=resolved.group.strip(),
            tags=list(resolved.tags),
            mode_config=resolved.mode_config_dict(),
            processing_policy=mode.build_processing_policy(resolved),
            planned_jobs=planned_jobs,
            cli_command=cli_command,
        )
        self.store.save_manifest(run_dir, manifest)
        return self._execute_planned_jobs(run_dir, manifest, mask=resolved.mask)

    def resume(self, run_id_or_dir: str | Path) -> tuple[Path, RunManifest]:
        """Resume an incomplete or partially failed run without re-running succeeded jobs."""
        run_dir, manifest = self.store.load_manifest(run_id_or_dir)
        if not manifest.planned_jobs:
            raise ValueError("该 run 没有 planned_jobs 记录，无法断点续跑")
        return self._execute_planned_jobs(run_dir, manifest, mask=None)

    def _execute_planned_jobs(
        self,
        run_dir: Path,
        manifest: RunManifest,
        *,
        mask: str | None,
    ) -> tuple[Path, RunManifest]:
        raw_dir = run_dir / "raw"
        raw_dir.mkdir(parents=True, exist_ok=True)
        mode = get_mode(manifest.mode)

        existing_by_key: dict[str, JobRecord] = {j.job_key: j for j in manifest.jobs if j.status == "succeeded"}
        outputs_by_role: dict[str, list[str]] = {}
        outputs_by_job: dict[str, list[str]] = {}
        for rec in existing_by_key.values():
            for rel in rec.raw_paths:
                p = run_dir / rel
                if p.is_file():
                    resolved = str(p.resolve())
                    outputs_by_role.setdefault(rec.role, []).append(resolved)
                    outputs_by_job.setdefault(rec.job_key, []).append(resolved)

        # Group planned jobs by execution stage (stage 0 -> stage 1 -> stage 2)
        stages = sorted({j.stage for j in manifest.planned_jobs})
        total_jobs = len(manifest.planned_jobs)
        order_index = {j.job_key: idx for idx, j in enumerate(manifest.planned_jobs, 1)}
        had_failure = False

        for stage in stages:
            stage_jobs = [j for j in manifest.planned_jobs if j.stage == stage and j.job_key not in existing_by_key]
            if not stage_jobs:
                continue

            def _run_one(job: PlannedJob) -> tuple[PlannedJob, JobRecord]:
                idx = order_index[job.job_key]
                effective_refs = list(job.refs)
                for dep_job in job.depends_on_jobs:
                    for dep_path in outputs_by_job.get(dep_job, []):
                        if dep_path not in effective_refs:
                            effective_refs.append(dep_path)
                for dep_role in job.depends_on_roles:
                    for dep_path in outputs_by_role.get(dep_role, []):
                        if dep_path not in effective_refs:
                            effective_refs.append(dep_path)
                effective_refs = effective_refs[:16]
                img_size = job.image_size_override or manifest.image_size
                print(
                    f"[{idx}/{total_jobs}] Stage {stage} 提交 {job.job_key} (role={job.role}, size={img_size}, ratio={job.aspect_ratio}, refs={len(effective_refs)})…",
                    file=sys.stderr,
                    flush=True,
                )
                remote = self.client.generate(
                    prompt=job.prompt,
                    model=manifest.model,
                    image_size=img_size,
                    aspect_ratio=job.aspect_ratio,
                    input_fidelity=manifest.input_fidelity,
                    output_dir=raw_dir,
                    prefix=f"{idx:02d}-{job.job_key}",
                    refs=effective_refs or None,
                    mask=mask,
                )
                rel_paths = [str(p.relative_to(run_dir)) for p in remote.saved_paths]
                rec = JobRecord(
                    job_key=job.job_key,
                    role=job.role,
                    stage=job.stage,
                    task_id=remote.task_id,
                    prompt=job.prompt,
                    aspect_ratio=job.aspect_ratio,
                    image_size_override=job.image_size_override,
                    refs=effective_refs,
                    depends_on_roles=list(job.depends_on_roles),
                    raw_paths=rel_paths,
                    screen_id=job.screen_id,
                    status="succeeded",
                    duration_ms=remote.duration_ms,
                    metadata=dict(job.metadata),
                )
                return job, rec

            stage_results: list[JobRecord] = []
            if len(stage_jobs) == 1 or self.max_workers == 1:
                for job in stage_jobs:
                    try:
                        _, rec = _run_one(job)
                        stage_results.append(rec)
                    except Exception as exc:  # noqa: BLE001
                        had_failure = True
                        stage_results.append(self._failed_record(job, str(exc)))
            else:
                workers = min(self.max_workers, len(stage_jobs))
                with ThreadPoolExecutor(max_workers=workers) as pool:
                    fut_map = {pool.submit(_run_one, job): job for job in stage_jobs}
                    for fut in as_completed(fut_map):
                        job = fut_map[fut]
                        try:
                            _, rec = fut.result()
                            stage_results.append(rec)
                        except Exception as exc:  # noqa: BLE001
                            had_failure = True
                            stage_results.append(self._failed_record(job, str(exc)))

            for rec in stage_results:
                existing_by_key[rec.job_key] = rec
                if rec.status == "succeeded":
                    for rel in rec.raw_paths:
                        p = run_dir / rel
                        if p.is_file():
                            resolved = str(p.resolve())
                            outputs_by_role.setdefault(rec.role, []).append(resolved)
                            outputs_by_job.setdefault(rec.job_key, []).append(resolved)

            # Persist checkpoint after every stage
            manifest.jobs = [
                existing_by_key[j.job_key]
                for j in manifest.planned_jobs
                if j.job_key in existing_by_key
            ]
            manifest.artifacts = self._collect_raw_artifacts(run_dir, manifest.jobs)
            self.store.save_manifest(run_dir, manifest)
            if had_failure:
                break

        raw_artifacts = self._collect_raw_artifacts(run_dir, manifest.jobs)
        derived_artifacts = mode.process_outputs(run_dir, manifest, manifest.jobs)
        manifest.artifacts = [*raw_artifacts, *derived_artifacts]
        try:
            from .annotation import annotate_run, load_tag_aliases
            from .catalog.store import default_global_catalog_dir

            aliases = load_tag_aliases(self.store.root_dir, default_global_catalog_dir())
            annotate_run(run_dir, manifest, aliases=aliases, force=False)
        except Exception:  # noqa: BLE001
            pass
        self.store.save_manifest(run_dir, manifest)

        if had_failure:
            failed_keys = [j.job_key for j in manifest.jobs if j.status != "succeeded"]
            raise RuntimeError(
                f"部分任务失败（{', '.join(failed_keys)}），已保存已完成结果。可执行 `genimages resume {manifest.run_id} --dir {self.store.root_dir}` 断点续跑。"
            )
        return run_dir, manifest

    def reprocess(self, run_id_or_dir: str | Path, overrides: dict[str, Any] | None = None) -> tuple[Path, RunManifest]:
        run_dir, manifest = self.store.load_manifest(run_id_or_dir)
        mode = get_mode(manifest.mode)
        # Preserve per-artifact review/star/annotation state by id across reprocess
        old_meta = {a.id: (a.starred, a.review_status, a.notes, a.annotation) for a in manifest.artifacts}
        raw_artifacts = [a for a in manifest.artifacts if a.kind == ArtifactKind.RAW]
        derived = mode.process_outputs(run_dir, manifest, manifest.jobs, overrides=overrides)
        for a in derived:
            if a.id in old_meta:
                a.starred, a.review_status, a.notes, a.annotation = old_meta[a.id]
        manifest.artifacts = [*raw_artifacts, *derived]
        self.store.save_manifest(run_dir, manifest)
        return run_dir, manifest

    @staticmethod
    def _failed_record(job: PlannedJob, err: str) -> JobRecord:
        return JobRecord(
            job_key=job.job_key,
            role=job.role,
            stage=job.stage,
            task_id="",
            prompt=job.prompt,
            aspect_ratio=job.aspect_ratio,
            image_size_override=job.image_size_override,
            refs=list(job.refs),
            depends_on_roles=list(job.depends_on_roles),
            screen_id=job.screen_id,
            status="failed",
            error=err,
            metadata=dict(job.metadata),
        )

    @staticmethod
    def _collect_raw_artifacts(run_dir: Path, jobs: list[JobRecord]) -> list[ArtifactRecord]:
        raws: list[ArtifactRecord] = []
        for job in jobs:
            if job.status != "succeeded":
                continue
            for rel in job.raw_paths:
                p = run_dir / rel
                if not p.is_file():
                    continue
                with Image.open(p) as im:
                    w, h = im.size
                raws.append(
                    ArtifactRecord(
                        id=f"raw_{len(raws) + 1:02d}",
                        kind=ArtifactKind.RAW,
                        path=rel,
                        width=w,
                        height=h,
                        file_size=p.stat().st_size,
                        label=job.job_key,
                        screen_id=job.screen_id,
                        metadata={"role": job.role, "task_id": job.task_id},
                    )
                )
        return raws

    @staticmethod
    def _derive_title(request: GenerationRequest) -> str:
        if request.prompt.strip():
            first_line = request.prompt.strip().splitlines()[0]
            return first_line[:48]
        if request.app_proto and request.app_proto.screens:
            names = ", ".join(s.id for s in request.app_proto.screens[:3])
            return f"App Proto ({names})"
        return f"{request.mode.value} run"

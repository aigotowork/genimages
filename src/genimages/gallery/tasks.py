"""Async background task manager for Canvas Studio UI-triggered generations."""

from __future__ import annotations

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from ..client import ImageAPIClient
from ..config import AppConfig, load_config
from ..contracts.models import (
    AppProtoSpec,
    DEFAULT_IMAGE_SIZE,
    DEFAULT_MODEL,
    GenerationModeKind,
    GenerationRequest,
    SpiritsAssetsSpec,
    SpiritsGifSpec,
)
from ..pipeline import GenerationPipeline
from ..storage.workspace import WorkspaceStore


@dataclass
class StudioTask:
    task_id: str
    mode: str
    prompt: str
    group: str = ""
    scope: str = "all"
    status: str = "queued"  # queued | running | succeeded | failed
    message: str = "排队中…"
    parent_node_ids: list[str] = field(default_factory=list)
    target_pos: dict[str, float] | None = None
    run_id: str = ""
    error: str = ""
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))
    updated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))

    def to_dict(self) -> dict[str, Any]:
        return {
            "task_id": self.task_id,
            "mode": self.mode,
            "prompt": self.prompt,
            "group": self.group,
            "scope": self.scope,
            "status": self.status,
            "message": self.message,
            "parent_node_ids": list(self.parent_node_ids),
            "target_pos": dict(self.target_pos) if self.target_pos else None,
            "run_id": self.run_id,
            "error": self.error,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class StudioTaskManager:
    """Runs UI-triggered GenerationPipeline jobs asynchronously while reporting live status."""

    def __init__(
        self,
        store: WorkspaceStore,
        client: ImageAPIClient | None = None,
        max_workers: int | None = None,
        config: AppConfig | None = None,
    ) -> None:
        self.store = store
        self.config = config or (client.config if client is not None else load_config())
        self.client = client or ImageAPIClient(self.config)
        workers = max(1, min(8, int(max_workers if max_workers is not None else self.config.gallery.max_workers)))
        self.max_workers = workers
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="studio-gen")
        self._lock = threading.Lock()
        self._tasks: dict[str, StudioTask] = {}

    def reconfigure(self, config: AppConfig, client: ImageAPIClient | None = None) -> None:
        """Hot-reload config, client, and worker pool size without dropping tracked tasks."""
        with self._lock:
            self.config = config
            if client is not None:
                self.client = client
            new_workers = max(1, min(8, int(config.gallery.max_workers)))
            if new_workers != self.max_workers:
                old_pool = self._pool
                self.max_workers = new_workers
                self._pool = ThreadPoolExecutor(max_workers=new_workers, thread_name_prefix="studio-gen")
                old_pool.shutdown(wait=False)

    def _build_request(self, payload: dict[str, Any]) -> tuple[GenerationRequest, list[str]]:
        defs = self.config.defaults
        prov = self.config.provider
        mode_str = str(payload.get("mode", "standard")).strip().lower()
        prompt = str(payload.get("prompt", "")).strip()
        context = str(payload.get("context", "")).strip()
        group = str(payload.get("group", "")).strip()
        title = str(payload.get("title", "")).strip()
        image_size = str(payload.get("image_size") or prov.default_image_size or DEFAULT_IMAGE_SIZE).strip().upper()
        raw_aspect = payload.get("aspect_ratio")
        aspect_ratio = str(raw_aspect).strip() if raw_aspect else None
        if aspect_ratio is None and mode_str == GenerationModeKind.STANDARD.value and defs.standard.aspect_ratio:
            aspect_ratio = defs.standard.aspect_ratio
        model = str(payload.get("model") or prov.resolved_model() or DEFAULT_MODEL).strip()
        default_std_count = defs.standard.count if mode_str == GenerationModeKind.STANDARD.value else 1
        count = max(1, min(4, int(payload.get("count", default_std_count))))

        # Resolve reference artifacts selected on the canvas -> local absolute paths
        ref_paths: list[str] = []
        parent_node_ids: list[str] = []
        for item in payload.get("ref_nodes") or []:
            if not isinstance(item, dict):
                continue
            rid = str(item.get("run_id") or "").strip()
            aid = str(item.get("artifact_id") or "").strip()
            nid = str(item.get("node_id") or "").strip()
            rel = str(item.get("path") or "").strip()
            if rid and rel:
                try:
                    run_dir = self.store.run_dir_for(rid)
                    fp = (run_dir / rel).resolve()
                    if str(fp).startswith(str(run_dir.resolve())) and fp.is_file():
                        ref_paths.append(str(fp))
                        if nid:
                            parent_node_ids.append(nid)
                        elif aid:
                            parent_node_ids.append(f"{rid}::{aid}")
                except ValueError:
                    continue
        for extra in payload.get("images") or []:
            if isinstance(extra, str) and extra.strip():
                ref_paths.append(extra.strip())
        if payload.get("inherit_design") and group:
            from ..storage.design_store import DesignSystemStore

            ds = DesignSystemStore(self.store.root_dir).load_bundle(group).design_system
            ds_ctx = ds.to_prompt_context()
            if ds_ctx:
                context = f"{ds_ctx}\n{context}".strip() if context else ds_ctx
            for anchor in ds.resolve_anchor_paths():
                if anchor not in ref_paths:
                    ref_paths.append(anchor)
        ref_paths = list(dict.fromkeys(ref_paths))[:16]

        mode_enum = GenerationModeKind(mode_str)
        app_proto = None
        spirits_assets = None
        spirits_gif = None
        options = payload.get("options") if isinstance(payload.get("options"), dict) else {}

        if mode_enum == GenerationModeKind.APP_PROTO:
            ap_def = defs.app_proto
            proto_raw: dict[str, Any] = {
                "one-image-per-screen": bool(options.get("one_image_per_screen", ap_def.one_image_per_screen)),
                "with-block-states": bool(options.get("with_block_states", ap_def.with_block_states)),
                "design-system": bool(options.get("design_system", ap_def.design_system)),
                "aesthetic": str(options.get("aesthetic") or ap_def.aesthetic),
                "platform": str(options.get("platform") or "mobile"),
            }
            if "frame_width" in options:
                proto_raw["frame-width"] = int(options["frame_width"])
            elif proto_raw["platform"] not in {"web", "desktop"}:
                proto_raw["frame-width"] = ap_def.frame_width
            if ref_paths:
                proto_raw["style-ref"] = ref_paths
            screens_raw = options.get("screens")
            if isinstance(screens_raw, list) and screens_raw:
                proto_raw["screens"] = screens_raw
            elif isinstance(screens_raw, str) and screens_raw.strip():
                lines = [ln.strip() for ln in screens_raw.splitlines() if ln.strip()]
                proto_raw["screens"] = lines
            if options.get("style_variants"):
                proto_raw["style-variants"] = options["style_variants"]
            app_proto = AppProtoSpec.from_dict(proto_raw)
        elif mode_enum == GenerationModeKind.SPIRITS_ASSETS:
            sa_def = defs.spirits_assets
            sa_raw: dict[str, Any] = {
                "count": int(options.get("count", sa_def.count)),
            }
            if ref_paths:
                sa_raw["style-ref"] = ref_paths
            items_raw = options.get("items")
            if isinstance(items_raw, list) and items_raw:
                sa_raw["items"] = items_raw
            elif isinstance(items_raw, str) and items_raw.strip():
                sa_raw["items"] = [x.strip() for x in items_raw.replace("，", ",").split(",") if x.strip()]
            spirits_assets = SpiritsAssetsSpec.from_dict(sa_raw)
        elif mode_enum == GenerationModeKind.SPIRITS_GIF:
            sg_def = defs.spirits_gif
            sg_raw: dict[str, Any] = {
                "frames": int(options.get("frames", sg_def.frames)),
                "same-first-last": bool(options.get("same_first_last", sg_def.same_first_last)),
                "delay": str(options.get("delay") or f"{sg_def.delay_ms}ms"),
            }
            if ref_paths:
                sg_raw["style-ref"] = ref_paths
            spirits_gif = SpiritsGifSpec.from_dict(sg_raw)

        req = GenerationRequest(
            mode=mode_enum,
            prompt=prompt,
            context=context,
            model=model,
            image_size=image_size,
            aspect_ratio=aspect_ratio,
            count=count,
            images=tuple(ref_paths) if mode_enum == GenerationModeKind.STANDARD else (),
            output_dir=str(self.store.root_dir),
            title=title,
            group=group,
            app_proto=app_proto,
            spirits_assets=spirits_assets,
            spirits_gif=spirits_gif,
        )
        req.validate()
        return req, parent_node_ids

    def submit(self, payload: dict[str, Any]) -> StudioTask:
        req, parent_node_ids = self._build_request(payload)
        task_id = f"ui_{uuid.uuid4().hex[:8]}"
        scope = str(payload.get("scope") or (f"group:{req.group}" if req.group else "all")).strip() or "all"
        raw_pos = payload.get("target_pos")
        target_pos: dict[str, float] | None = None
        if isinstance(raw_pos, dict) and "x" in raw_pos and "y" in raw_pos:
            target_pos = {"x": round(float(raw_pos["x"]), 1), "y": round(float(raw_pos["y"]), 1)}
        task = StudioTask(
            task_id=task_id,
            mode=req.mode.value,
            prompt=req.prompt,
            group=req.group,
            scope=scope,
            status="queued",
            message="已提交，等待生成…",
            parent_node_ids=parent_node_ids,
            target_pos=target_pos,
        )
        with self._lock:
            self._tasks[task_id] = task
        self._pool.submit(self._run_task, task_id, req)
        return task

    def update_position(self, task_id: str, x: float, y: float) -> StudioTask:
        with self._lock:
            task = self._tasks.get(task_id)
            if task is None:
                raise FileNotFoundError(f"未找到任务：{task_id}")
            task.target_pos = {"x": round(float(x), 1), "y": round(float(y), 1)}
            task.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            return task

    def _update(self, task_id: str, **kwargs: Any) -> None:
        with self._lock:
            task = self._tasks.get(task_id)
            if task is None:
                return
            for k, v in kwargs.items():
                setattr(task, k, v)
            task.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")

    def _run_task(self, task_id: str, req: GenerationRequest) -> None:
        self._update(task_id, status="running", message="模型生成与自动后处理中…")
        try:
            pipeline = GenerationPipeline(self.client, self.store)
            _, manifest = pipeline.run(req, cli_command="[Canvas Studio]")
            # Place new run right where the user positioned the pending placeholder
            with self._lock:
                task_obj = self._tasks.get(task_id)
                tpos = dict(task_obj.target_pos) if (task_obj and task_obj.target_pos) else None
                tscope = task_obj.scope if task_obj else "all"
            if tpos is not None:
                from ..storage.canvas import CanvasGraphBuilder

                CanvasGraphBuilder(self.store).place_run_at(tscope, manifest.run_id, tpos["x"], tpos["y"])
            self._update(
                task_id,
                status="succeeded",
                run_id=manifest.run_id,
                message=f"完成，产出 {len(manifest.artifacts)} 项资产",
            )
        except Exception as exc:  # noqa: BLE001
            self._update(task_id, status="failed", error=str(exc), message=f"失败：{exc}")

    def list_tasks(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            items = sorted(self._tasks.values(), key=lambda t: t.created_at, reverse=True)
            return [t.to_dict() for t in items[:limit]]

    def active_tasks(self) -> list[dict[str, Any]]:
        with self._lock:
            return [
                t.to_dict()
                for t in self._tasks.values()
                if t.status in ("queued", "running")
            ]

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False)

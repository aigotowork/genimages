"""Domain models and minimal intent-first input contracts for genimages."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any

from .annotation import ArtifactAnnotation
from .review import ArtifactReview, RunReview

VALID_MODELS = (
    "gemini-nano-banana-3",
    "gemini-3.0-pro-image",
    "gpt-image-2.6-flare",
    "gpt-image-2.5-sunburst",
)
VALID_IMAGE_SIZES = ("1K", "2K", "4K")
DEFAULT_MODEL = "gpt-image-2.6-flare"
DEFAULT_IMAGE_SIZE = "4K"
DEFAULT_OUTPUT_DIR = "output"
DEFAULT_LAN_HOST = ""
DEFAULT_GALLERY_PORT = 8765
MANIFEST_SCHEMA_VERSION = "2.2"


class GenerationModeKind(str, Enum):
    STANDARD = "standard"
    APP_PROTO = "app-proto"
    SPIRITS_ASSETS = "spirits-assets"
    SPIRITS_GIF = "spirits-gif"


class ArtifactKind(str, Enum):
    RAW = "raw"
    PROTO_FRAME = "proto_frame"
    DESIGN_SYSTEM = "design_system"
    SPRITE_ASSET = "sprite_asset"
    GIF_FRAME = "gif_frame"
    ANIMATION_GIF = "animation_gif"
    ANIMATION_WEBP = "animation_webp"


class ReviewStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


def _normalize_keys(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k).replace("-", "_"): _normalize_keys(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_normalize_keys(item) for item in obj]
    return obj


def _reject_unknown_keys(norm: dict[str, Any], allowed: set[str], label: str) -> None:
    unknown = set(norm) - allowed
    if unknown:
        raise ValueError(f"{label} 包含不支持的参数：{', '.join(sorted(unknown))}（允许：{', '.join(sorted(allowed))}）")


def parse_json_arg(raw: str | dict[str, Any] | None, label: str) -> dict[str, Any]:
    if raw is None:
        return {}
    if isinstance(raw, dict):
        return raw
    text = raw.strip()
    if text.startswith("@"):
        file_path = Path(text[1:]).expanduser()
        if not file_path.is_file():
            raise ValueError(f"{label} 引用文件不存在：{file_path}")
        text = file_path.read_text(encoding="utf-8")
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{label} 不是有效 JSON：{exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"{label} 必须是 JSON 对象")
    return parsed


def parse_delay_ms(value: int | float | str) -> int:
    if isinstance(value, bool):
        raise ValueError("delay 不能是布尔值")
    if isinstance(value, (int, float)):
        ms = int(round(value))
        if ms < 10:
            raise ValueError("delay 必须 >= 10ms")
        return ms
    text = str(value).strip().lower()
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(ms|s)?", text)
    if not match:
        raise ValueError(f"无效的 delay 格式：{value!r}（示例：'20ms'、'0.05s'、40）")
    amount = float(match.group(1))
    unit = match.group(2) or "ms"
    ms = int(round(amount * 1000 if unit == "s" else amount))
    if ms < 10:
        raise ValueError("delay 必须 >= 10ms")
    return ms


def normalize_hex_color(value: str | None, default: str = "#FFFFFF") -> str:
    if not value:
        return default
    text = value.strip()
    if text.lower() == "auto":
        return "auto"
    if not text.startswith("#"):
        text = "#" + text
    if len(text) == 4 and re.fullmatch(r"#[0-9a-fA-F]{3}", text):
        text = "#" + "".join(ch * 2 for ch in text[1:])
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", text):
        raise ValueError(f"无效颜色值：{value!r}（期望 #RRGGBB 或 'auto'）")
    return text.upper()


@dataclass(frozen=True)
class BoundingBox:
    x: int
    y: int
    width: int
    height: int
    canvas_width: int = 0
    canvas_height: int = 0

    def to_dict(self) -> dict[str, int]:
        return {
            "x": self.x,
            "y": self.y,
            "width": self.width,
            "height": self.height,
            "canvas_width": self.canvas_width,
            "canvas_height": self.canvas_height,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "BoundingBox":
        return cls(
            x=int(data["x"]),
            y=int(data["y"]),
            width=int(data["width"]),
            height=int(data["height"]),
            canvas_width=int(data.get("canvas_width", 0)),
            canvas_height=int(data.get("canvas_height", 0)),
        )


@dataclass(frozen=True)
class ScreenBlockSpec:
    id: str
    desc: str
    states: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "desc": self.desc, "states": list(self.states)}

    @classmethod
    def from_entry(cls, block_id: str, value: Any) -> "ScreenBlockSpec":
        if isinstance(value, str):
            return cls(id=block_id, desc=value.strip())
        if isinstance(value, dict):
            norm = _normalize_keys(value)
            desc = str(norm.get("desc") or norm.get("description") or "").strip()
            raw_states = norm.get("states") or ()
            if isinstance(raw_states, str):
                states = tuple(s.strip() for s in raw_states.split(",") if s.strip())
            elif isinstance(raw_states, list):
                states = tuple(str(s).strip() for s in raw_states if str(s).strip())
            else:
                states = ()
            return cls(id=block_id, desc=desc, states=states)
        raise ValueError(f"block '{block_id}' 必须是字符串或对象")


@dataclass(frozen=True)
class ScreenSpec:
    id: str
    desc: str
    blocks: tuple[ScreenBlockSpec, ...] = ()
    title: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title or self.id,
            "desc": self.desc,
            "blocks": [b.to_dict() for b in self.blocks],
        }

    @classmethod
    def parse_screens(cls, raw: Any) -> tuple["ScreenSpec", ...]:
        if raw is None:
            return ()
        screens: list[ScreenSpec] = []
        if isinstance(raw, dict):
            for sid, spec in raw.items():
                screens.append(cls._from_pair(str(sid), spec))
        elif isinstance(raw, list):
            for idx, item in enumerate(raw, 1):
                if isinstance(item, str):
                    screens.append(cls(id=f"screen_{idx:02d}", title=item.strip(), desc=item.strip()))
                elif isinstance(item, dict):
                    if "id" in item or "name" in item or "desc" in item or "description" in item:
                        norm = _normalize_keys(item)
                        sid = str(norm.get("id") or norm.get("name") or f"screen_{idx:02d}").strip()
                        screens.append(cls._from_pair(sid, norm))
                    elif len(item) == 1:
                        sid, spec = next(iter(item.items()))
                        screens.append(cls._from_pair(str(sid), spec))
                    else:
                        raise ValueError(f"screens[{idx - 1}] 缺少 id/name 或 desc 字段")
                else:
                    raise ValueError(f"screens[{idx - 1}] 必须是字符串或对象")
        else:
            raise ValueError("app-proto.screens 必须是对象或数组")
        return tuple(screens)

    @classmethod
    def _from_pair(cls, sid: str, spec: Any) -> "ScreenSpec":
        if isinstance(spec, str):
            return cls(id=sid, title=sid, desc=spec.strip())
        if not isinstance(spec, dict):
            raise ValueError(f"screen '{sid}' 必须是字符串或对象")
        norm = _normalize_keys(spec)
        desc = str(norm.get("desc") or norm.get("description") or "").strip()
        title = str(norm.get("title") or norm.get("name") or sid).strip()
        raw_blocks = norm.get("blocks")
        blocks: list[ScreenBlockSpec] = []
        if isinstance(raw_blocks, dict):
            for bid, bval in raw_blocks.items():
                blocks.append(ScreenBlockSpec.from_entry(str(bid), bval))
        elif isinstance(raw_blocks, list):
            for idx, bitem in enumerate(raw_blocks, 1):
                if isinstance(bitem, str):
                    blocks.append(ScreenBlockSpec(id=f"block_{idx:02d}", desc=bitem.strip()))
                elif isinstance(bitem, dict):
                    bnorm = _normalize_keys(bitem)
                    bid = str(bnorm.get("id") or bnorm.get("name") or f"block_{idx:02d}").strip()
                    blocks.append(ScreenBlockSpec.from_entry(bid, bnorm))
        elif raw_blocks is not None:
            raise ValueError(f"screen '{sid}'.blocks 必须是对象或数组")
        return cls(id=sid, title=title, desc=desc, blocks=tuple(blocks))


@dataclass(frozen=True)
class StyleVariantSpec:
    """One style variant in multi-direction exploration with isolated per-variant refs."""

    label: str
    desc: str = ""
    aesthetic: str = ""
    refs: tuple[str, ...] = ()
    inspiration_only: bool = False

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"label": self.label}
        if self.desc:
            out["desc"] = self.desc
        if self.aesthetic:
            out["aesthetic"] = self.aesthetic
        if self.refs:
            out["refs"] = list(self.refs)
        if self.inspiration_only:
            out["inspiration_only"] = True
        return out


@dataclass(frozen=True)
class AppProtoSpec:
    """Intent-only contract for mobile & web app prototyping & staged style exploration."""

    one_image_per_screen: bool = False
    with_block_states: bool = False
    design_system: bool = False
    style_explore: bool = False
    aesthetic: str = "auto"
    platform: str = "mobile"  # mobile | web | desktop | adaptive
    style_ref: tuple[str, ...] = ()
    anchor_screen: str | None = None
    style_variants: tuple[str, ...] = ()
    variant_specs: tuple[StyleVariantSpec, ...] = ()
    screens: tuple[ScreenSpec, ...] = ()
    frame_width: int = 390

    _ALLOWED_KEYS = frozenset(
        {
            "one_image_per_screen",
            "with_block_states",
            "design_system",
            "style_explore",
            "aesthetic",
            "platform",
            "style_ref",
            "anchor_screen",
            "style_variants",
            "screens",
            "frame_width",
        }
    )
    _VALID_AESTHETICS = frozenset({"auto", "custom", "none", "organic-calm", "apple-craft", "editorial-swiss", "dark-studio", "bento-vibrant"})
    _VALID_PLATFORMS = frozenset({"mobile", "ios", "android", "web", "desktop", "adaptive"})

    @property
    def is_desktop_canvas(self) -> bool:
        return self.platform in {"web", "desktop"} or self.frame_width >= 1024

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "AppProtoSpec":
        norm = _normalize_keys(raw)
        _reject_unknown_keys(norm, set(cls._ALLOWED_KEYS), "--app-proto")
        one_per = bool(norm.get("one_image_per_screen", False))
        with_states = bool(norm["with_block_states"]) if "with_block_states" in norm else one_per
        design_system = bool(norm.get("design_system", False))
        style_explore = bool(norm.get("style_explore", False))
        aesthetic = str(norm.get("aesthetic", "auto")).strip().lower() or "auto"
        if aesthetic not in cls._VALID_AESTHETICS:
            raise ValueError(f"--app-proto.aesthetic 仅支持：{', '.join(sorted(cls._VALID_AESTHETICS))}")
        platform = str(norm.get("platform", "mobile")).strip().lower() or "mobile"
        if platform not in cls._VALID_PLATFORMS:
            raise ValueError(f"--app-proto.platform 仅支持：{', '.join(sorted(cls._VALID_PLATFORMS))}")

        raw_ref = norm.get("style_ref")
        if isinstance(raw_ref, str) and raw_ref.strip():
            style_ref: tuple[str, ...] = (raw_ref.strip(),)
        elif isinstance(raw_ref, list):
            style_ref = tuple(str(x).strip() for x in raw_ref if str(x).strip())
        else:
            style_ref = ()

        anchor_raw = norm.get("anchor_screen")
        anchor_screen = str(anchor_raw).strip() if anchor_raw is not None and str(anchor_raw).strip() else None

        raw_variants = norm.get("style_variants")
        style_variants: tuple[str, ...] = ()
        variant_specs: tuple[StyleVariantSpec, ...] = ()
        if isinstance(raw_variants, int) and not isinstance(raw_variants, bool):
            if raw_variants < 2 or raw_variants > 5:
                raise ValueError("--app-proto.style_variants 数量必须在 2..5 之间")
            style_variants = (f"__auto_count__:{raw_variants}",)
        elif isinstance(raw_variants, list):
            cleaned: list[str] = []
            parsed_specs: list[StyleVariantSpec] = []
            for v in raw_variants:
                if isinstance(v, str) and v.strip():
                    s = v.strip()
                    cleaned.append(s)
                    parsed_specs.append(StyleVariantSpec(label=s, desc=s))
                elif isinstance(v, dict):
                    vnorm = _normalize_keys(v)
                    vname = str(vnorm.get("name") or vnorm.get("id") or vnorm.get("title") or vnorm.get("label") or "").strip()
                    vdesc = str(vnorm.get("desc") or vnorm.get("description") or vnorm.get("prompt") or "").strip()
                    vaes = str(vnorm.get("aesthetic") or "").strip().lower()
                    if vaes and vaes not in cls._VALID_AESTHETICS:
                        raise ValueError(f"style-variants[].aesthetic 无效：{vaes}")
                    raw_vrefs = vnorm.get("refs") or vnorm.get("style_ref") or ()
                    if isinstance(raw_vrefs, str) and raw_vrefs.strip():
                        vrefs: tuple[str, ...] = (raw_vrefs.strip(),)
                    elif isinstance(raw_vrefs, list):
                        vrefs = tuple(str(x).strip() for x in raw_vrefs if str(x).strip())
                    else:
                        vrefs = ()
                    insp_only = bool(vnorm.get("inspiration_only", False))
                    parts = [p for p in (vname, vdesc) if p]
                    if not parts and not vaes:
                        continue
                    label = ": ".join(parts) if parts else vaes
                    cleaned.append(f"__aes__:{vaes}|{label}" if vaes else label)
                    parsed_specs.append(
                        StyleVariantSpec(
                            label=vname or label,
                            desc=vdesc or label,
                            aesthetic=vaes,
                            refs=vrefs,
                            inspiration_only=insp_only,
                        )
                    )
            if len(cleaned) > 5:
                raise ValueError("--app-proto.style_variants 最多支持 5 种风格")
            style_variants = tuple(cleaned)
            variant_specs = tuple(parsed_specs)
        elif raw_variants is not None:
            raise ValueError("--app-proto.style_variants 必须是整数 (2..5) 或风格数组")

        screens = ScreenSpec.parse_screens(norm.get("screens"))
        default_fw = 1440 if platform in {"web", "desktop"} else 390
        frame_width = int(norm.get("frame_width", default_fw))
        if frame_width < 200 or frame_width > 2400:
            raise ValueError("frame_width 必须在 200..2400 之间")
        return cls(
            one_image_per_screen=one_per,
            with_block_states=with_states,
            design_system=design_system,
            style_explore=style_explore,
            aesthetic=aesthetic,
            platform=platform,
            style_ref=style_ref,
            anchor_screen=anchor_screen,
            style_variants=style_variants,
            variant_specs=variant_specs,
            screens=screens,
            frame_width=frame_width,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "one_image_per_screen": self.one_image_per_screen,
            "with_block_states": self.with_block_states,
            "design_system": self.design_system,
            "style_explore": self.style_explore,
            "aesthetic": self.aesthetic,
            "platform": self.platform,
            "style_ref": list(self.style_ref),
            "anchor_screen": self.anchor_screen,
            "style_variants": list(self.style_variants),
            "frame_width": self.frame_width,
            "screens": [s.to_dict() for s in self.screens],
        }


@dataclass(frozen=True)
class SpiritsAssetsSpec:
    """Intent-only contract for sprite/icon asset generation."""

    count: int = 16
    style_ref: tuple[str, ...] = ()
    items: tuple[str, ...] = ()

    _ALLOWED_KEYS = frozenset({"count", "style_ref", "items"})

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "SpiritsAssetsSpec":
        norm = _normalize_keys(raw)
        _reject_unknown_keys(norm, set(cls._ALLOWED_KEYS), "--spirits-assets")
        raw_items = norm.get("items") or ()
        if isinstance(raw_items, list):
            items = tuple(str(i).strip() for i in raw_items if str(i).strip())
        else:
            items = ()
        if "count" in norm and norm["count"] is not None:
            count = int(norm["count"])
        elif items:
            count = len(items)
        else:
            count = 16
        if count < 1 or count > 256:
            raise ValueError("count 必须在 1..256 之间")
        raw_ref = norm.get("style_ref")
        if isinstance(raw_ref, str) and raw_ref.strip():
            style_ref = (raw_ref.strip(),)
        elif isinstance(raw_ref, list):
            style_ref = tuple(str(r).strip() for r in raw_ref if str(r).strip())
        else:
            style_ref = ()
        return cls(count=count, style_ref=style_ref, items=items)

    def to_dict(self) -> dict[str, Any]:
        return {
            "count": self.count,
            "style_ref": list(self.style_ref),
            "items": list(self.items),
        }


@dataclass(frozen=True)
class SpiritsGifSpec:
    """Intent-only contract for animated sprite GIF generation."""

    frames: int = 16
    same_first_last: bool = True
    delay_ms: int = 50
    style_ref: tuple[str, ...] = ()

    _ALLOWED_KEYS = frozenset({"frames", "same_first_last", "delay", "delay_ms", "fps", "style_ref"})

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "SpiritsGifSpec":
        norm = _normalize_keys(raw)
        _reject_unknown_keys(norm, set(cls._ALLOWED_KEYS), "--spirits-gif")
        frames = int(norm.get("frames", 16))
        if frames < 2 or frames > 120:
            raise ValueError("frames 必须在 2..120 之间")
        same_first_last = bool(norm.get("same_first_last", True))
        if "delay" in norm:
            delay_ms = parse_delay_ms(norm["delay"])
        elif "delay_ms" in norm:
            delay_ms = parse_delay_ms(norm["delay_ms"])
        elif "fps" in norm:
            fps = float(norm["fps"])
            if fps <= 0:
                raise ValueError("fps 必须 > 0")
            delay_ms = max(10, int(round(1000.0 / fps)))
        else:
            delay_ms = 50
        raw_ref = norm.get("style_ref")
        if isinstance(raw_ref, str) and raw_ref.strip():
            style_ref = (raw_ref.strip(),)
        elif isinstance(raw_ref, list):
            style_ref = tuple(str(r).strip() for r in raw_ref if str(r).strip())
        else:
            style_ref = ()
        return cls(
            frames=frames,
            same_first_last=same_first_last,
            delay_ms=delay_ms,
            style_ref=style_ref,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "frames": self.frames,
            "same_first_last": self.same_first_last,
            "delay_ms": self.delay_ms,
            "delay": f"{self.delay_ms}ms",
            "style_ref": list(self.style_ref),
        }


@dataclass(frozen=True)
class GallerySpec:
    port: int = DEFAULT_GALLERY_PORT
    dir: str = DEFAULT_OUTPUT_DIR
    host: str = "0.0.0.0"
    lan_ip: str = DEFAULT_LAN_HOST

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "GallerySpec":
        norm = _normalize_keys(raw)
        port = int(norm.get("port", DEFAULT_GALLERY_PORT))
        if port < 1 or port > 65535:
            raise ValueError("port 必须在 1..65535 之间")
        directory = str(norm.get("dir") or norm.get("output_dir") or DEFAULT_OUTPUT_DIR).strip()
        host = str(norm.get("host") or "0.0.0.0").strip()
        lan_ip = str(norm.get("lan_ip") or DEFAULT_LAN_HOST).strip()
        return cls(port=port, dir=directory, host=host, lan_ip=lan_ip)


@dataclass(frozen=True)
class GenerationRequest:
    mode: GenerationModeKind
    prompt: str
    context: str = ""
    model: str = DEFAULT_MODEL
    image_size: str = DEFAULT_IMAGE_SIZE
    aspect_ratio: str | None = None
    input_fidelity: str = "high"
    count: int = 1
    images: tuple[str, ...] = ()
    ref_runs: tuple[str, ...] = ()
    mask: str | None = None
    output_dir: str = DEFAULT_OUTPUT_DIR
    title: str = ""
    group: str = ""
    tags: tuple[str, ...] = ()
    poll_interval: float = 10.0
    timeout: float = 1200.0
    dry_run: bool = False
    app_proto: AppProtoSpec | None = None
    spirits_assets: SpiritsAssetsSpec | None = None
    spirits_gif: SpiritsGifSpec | None = None

    def validate(self) -> None:
        if self.model not in VALID_MODELS:
            raise ValueError(f"不支持的模型：{self.model}（可选：{', '.join(VALID_MODELS)}）")
        if self.image_size not in VALID_IMAGE_SIZES:
            raise ValueError(f"image_size 必须为 {', '.join(VALID_IMAGE_SIZES)}")
        if self.count < 1:
            raise ValueError("count 必须 >= 1")
        if len(self.images) > 16:
            raise ValueError("参考图最多 16 项")
        if self.mode == GenerationModeKind.STANDARD and not self.prompt.strip():
            raise ValueError("prompt 不能为空（--context 仅作为背景信息，不能代替 prompt）")
        if self.mode == GenerationModeKind.APP_PROTO:
            if self.app_proto is None:
                raise ValueError("app-proto 模式缺少配置")
            if not self.prompt.strip() and not self.app_proto.screens:
                raise ValueError("app-proto 模式必须提供 prompt 或 screens 定义（--context 不能代替 prompt）")
        if self.mode == GenerationModeKind.SPIRITS_ASSETS:
            if self.spirits_assets is None:
                raise ValueError("spirits-assets 模式缺少配置")
            if not self.prompt.strip() and not self.spirits_assets.items:
                raise ValueError("spirits-assets 模式必须提供 prompt 或 items（--context 不能代替 prompt）")
        if self.mode == GenerationModeKind.SPIRITS_GIF:
            if self.spirits_gif is None:
                raise ValueError("spirits-gif 模式缺少配置")
            if not self.prompt.strip():
                raise ValueError("spirits-gif 模式必须提供 prompt 描述动画主体与动作（--context 不能代替 prompt）")

    def mode_config_dict(self) -> dict[str, Any]:
        if self.app_proto is not None:
            return self.app_proto.to_dict()
        if self.spirits_assets is not None:
            return self.spirits_assets.to_dict()
        if self.spirits_gif is not None:
            return self.spirits_gif.to_dict()
        return {}


@dataclass
class PlannedJob:
    job_key: str
    role: str
    prompt: str
    aspect_ratio: str
    stage: int = 0
    refs: list[str] = field(default_factory=list)
    depends_on_roles: list[str] = field(default_factory=list)
    depends_on_jobs: list[str] = field(default_factory=list)
    screen_id: str | None = None
    image_size_override: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_key": self.job_key,
            "role": self.role,
            "stage": self.stage,
            "prompt": self.prompt,
            "aspect_ratio": self.aspect_ratio,
            "image_size_override": self.image_size_override,
            "refs": list(self.refs),
            "depends_on_roles": list(self.depends_on_roles),
            "depends_on_jobs": list(self.depends_on_jobs),
            "screen_id": self.screen_id,
            "metadata": dict(self.metadata),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PlannedJob":
        return cls(
            job_key=str(data["job_key"]),
            role=str(data.get("role", "primary")),
            stage=int(data.get("stage", 0)),
            prompt=str(data.get("prompt", "")),
            aspect_ratio=str(data.get("aspect_ratio", "1:1")),
            image_size_override=data.get("image_size_override"),
            refs=list(data.get("refs", [])),
            depends_on_roles=list(data.get("depends_on_roles", [])),
            depends_on_jobs=list(data.get("depends_on_jobs", [])),
            screen_id=data.get("screen_id"),
            metadata=dict(data.get("metadata", {})),
        )


@dataclass
class JobRecord:
    job_key: str
    role: str
    task_id: str
    prompt: str
    aspect_ratio: str
    stage: int = 0
    refs: list[str] = field(default_factory=list)
    depends_on_roles: list[str] = field(default_factory=list)
    raw_paths: list[str] = field(default_factory=list)
    screen_id: str | None = None
    image_size_override: str | None = None
    status: str = "succeeded"
    error: str = ""
    duration_ms: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_key": self.job_key,
            "role": self.role,
            "stage": self.stage,
            "task_id": self.task_id,
            "prompt": self.prompt,
            "aspect_ratio": self.aspect_ratio,
            "image_size_override": self.image_size_override,
            "refs": self.refs,
            "depends_on_roles": self.depends_on_roles,
            "raw_paths": self.raw_paths,
            "screen_id": self.screen_id,
            "status": self.status,
            "error": self.error,
            "duration_ms": self.duration_ms,
            "metadata": self.metadata,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "JobRecord":
        return cls(
            job_key=str(data["job_key"]),
            role=str(data.get("role", "primary")),
            stage=int(data.get("stage", 0)),
            task_id=str(data.get("task_id", "")),
            prompt=str(data.get("prompt", "")),
            aspect_ratio=str(data.get("aspect_ratio", "1:1")),
            image_size_override=data.get("image_size_override"),
            refs=list(data.get("refs", [])),
            depends_on_roles=list(data.get("depends_on_roles", [])),
            raw_paths=list(data.get("raw_paths", [])),
            screen_id=data.get("screen_id"),
            status=str(data.get("status", "succeeded")),
            error=str(data.get("error", "")),
            duration_ms=int(data.get("duration_ms", 0)),
            metadata=dict(data.get("metadata", {})),
        )


@dataclass
class ArtifactRecord:
    id: str
    kind: ArtifactKind
    path: str
    width: int = 0
    height: int = 0
    file_size: int = 0
    source_raw: str | None = None
    label: str = ""
    screen_id: str | None = None
    bbox: BoundingBox | None = None
    grid_row: int | None = None
    grid_col: int | None = None
    frame_index: int | None = None
    starred: bool = False
    review_status: str = ReviewStatus.PENDING.value
    disabled: bool = False
    notes: str = ""
    annotation: ArtifactAnnotation | None = None
    review: ArtifactReview | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "id": self.id,
            "kind": self.kind.value,
            "path": self.path,
            "width": self.width,
            "height": self.height,
            "file_size": self.file_size,
            "label": self.label,
            "starred": self.starred,
            "review_status": self.review_status,
            "disabled": self.disabled,
        }
        if self.notes:
            data["notes"] = self.notes
        if self.source_raw is not None:
            data["source_raw"] = self.source_raw
        if self.screen_id is not None:
            data["screen_id"] = self.screen_id
        if self.bbox is not None:
            data["bbox"] = self.bbox.to_dict()
        if self.grid_row is not None:
            data["grid_row"] = self.grid_row
        if self.grid_col is not None:
            data["grid_col"] = self.grid_col
        if self.frame_index is not None:
            data["frame_index"] = self.frame_index
        if self.annotation is not None:
            data["annotation"] = self.annotation.to_dict()
        if self.review is not None:
            data["review"] = self.review.to_dict()
        if self.metadata:
            data["metadata"] = self.metadata
        return data

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ArtifactRecord":
        bbox_raw = data.get("bbox")
        ann_raw = data.get("annotation")
        rev_raw = data.get("review")
        return cls(
            id=str(data["id"]),
            kind=ArtifactKind(data["kind"]),
            path=str(data["path"]),
            width=int(data.get("width", 0)),
            height=int(data.get("height", 0)),
            file_size=int(data.get("file_size", 0)),
            source_raw=data.get("source_raw"),
            label=str(data.get("label", "")),
            screen_id=data.get("screen_id"),
            bbox=BoundingBox.from_dict(bbox_raw) if isinstance(bbox_raw, dict) else None,
            grid_row=data.get("grid_row"),
            grid_col=data.get("grid_col"),
            frame_index=data.get("frame_index"),
            starred=bool(data.get("starred", False)),
            review_status=str(data.get("review_status", ReviewStatus.PENDING.value)),
            disabled=bool(data.get("disabled", False)),
            notes=str(data.get("notes", "")),
            annotation=ArtifactAnnotation.from_dict(ann_raw) if isinstance(ann_raw, dict) else None,
            review=ArtifactReview.from_dict(rev_raw) if isinstance(rev_raw, dict) else None,
            metadata=dict(data.get("metadata", {})),
        )


@dataclass
class RunManifest:
    run_id: str
    mode: GenerationModeKind
    title: str
    prompt: str
    context: str
    created_at: str
    model: str
    image_size: str
    aspect_ratio: str
    input_fidelity: str
    mode_config: dict[str, Any]
    processing_policy: dict[str, Any] = field(default_factory=dict)
    refs: list[str] = field(default_factory=list)
    parent_refs: list[dict[str, str]] = field(default_factory=list)
    group: str = ""
    tags: list[str] = field(default_factory=list)
    starred: bool = False
    review_status: str = ReviewStatus.PENDING.value
    archived: bool = False
    notes: str = ""
    planned_jobs: list[PlannedJob] = field(default_factory=list)
    jobs: list[JobRecord] = field(default_factory=list)
    artifacts: list[ArtifactRecord] = field(default_factory=list)
    review: RunReview | None = None
    cli_command: str = ""
    schema_version: str = MANIFEST_SCHEMA_VERSION

    @staticmethod
    def now_iso() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "schema_version": self.schema_version,
            "run_id": self.run_id,
            "mode": self.mode.value,
            "title": self.title,
            "prompt": self.prompt,
            "context": self.context,
            "created_at": self.created_at,
            "model": self.model,
            "image_size": self.image_size,
            "aspect_ratio": self.aspect_ratio,
            "input_fidelity": self.input_fidelity,
            "refs": self.refs,
            "parent_refs": self.parent_refs,
            "group": self.group,
            "tags": self.tags,
            "starred": self.starred,
            "review_status": self.review_status,
            "archived": self.archived,
            "notes": self.notes,
            "mode_config": self.mode_config,
            "processing_policy": self.processing_policy,
            "planned_jobs": [p.to_dict() for p in self.planned_jobs],
            "jobs": [j.to_dict() for j in self.jobs],
            "artifacts": [a.to_dict() for a in self.artifacts],
            "cli_command": self.cli_command,
        }
        if self.review is not None:
            data["review"] = self.review.to_dict()
        return data

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "RunManifest":
        rev_raw = data.get("review")
        return cls(
            schema_version=str(data.get("schema_version", MANIFEST_SCHEMA_VERSION)),
            run_id=str(data["run_id"]),
            mode=GenerationModeKind(data.get("mode", "standard")),
            title=str(data.get("title", data["run_id"])),
            prompt=str(data.get("prompt", "")),
            context=str(data.get("context", "")),
            created_at=str(data.get("created_at", "")),
            model=str(data.get("model", DEFAULT_MODEL)),
            image_size=str(data.get("image_size", DEFAULT_IMAGE_SIZE)),
            aspect_ratio=str(data.get("aspect_ratio", "1:1")),
            input_fidelity=str(data.get("input_fidelity", "high")),
            refs=list(data.get("refs", [])),
            parent_refs=[dict(p) for p in data.get("parent_refs", []) if isinstance(p, dict)],
            group=str(data.get("group", "")),
            tags=list(data.get("tags", [])),
            starred=bool(data.get("starred", False)),
            review_status=str(data.get("review_status", ReviewStatus.PENDING.value)),
            archived=bool(data.get("archived", False)),
            notes=str(data.get("notes", "")),
            mode_config=dict(data.get("mode_config", {})),
            processing_policy=dict(data.get("processing_policy", {})),
            planned_jobs=[PlannedJob.from_dict(p) for p in data.get("planned_jobs", [])],
            jobs=[JobRecord.from_dict(j) for j in data.get("jobs", [])],
            artifacts=[ArtifactRecord.from_dict(a) for a in data.get("artifacts", [])],
            review=RunReview.from_dict(rev_raw) if isinstance(rev_raw, dict) else None,
            cli_command=str(data.get("cli_command", "")),
        )


@dataclass
class GroupRecord:
    id: str
    name: str
    description: str = ""
    color: str = "#6366F1"
    created_at: str = field(default_factory=RunManifest.now_iso)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "color": self.color,
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "GroupRecord":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]),
            description=str(data.get("description", "")),
            color=str(data.get("color", "#6366F1")),
            created_at=str(data.get("created_at", RunManifest.now_iso())),
        )


@dataclass
class BoardItem:
    run_id: str
    artifact_id: str
    note: str = ""
    added_at: str = field(default_factory=RunManifest.now_iso)

    def to_dict(self) -> dict[str, Any]:
        return {
            "run_id": self.run_id,
            "artifact_id": self.artifact_id,
            "note": self.note,
            "added_at": self.added_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "BoardItem":
        return cls(
            run_id=str(data["run_id"]),
            artifact_id=str(data["artifact_id"]),
            note=str(data.get("note", "")),
            added_at=str(data.get("added_at", RunManifest.now_iso())),
        )


@dataclass
class BoardRecord:
    """Cross-run curated delivery board holding cherry-picked individual artifacts."""

    id: str
    name: str
    description: str = ""
    color: str = "#EC4899"
    items: list[BoardItem] = field(default_factory=list)
    created_at: str = field(default_factory=RunManifest.now_iso)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "color": self.color,
            "items": [i.to_dict() for i in self.items],
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "BoardRecord":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]),
            description=str(data.get("description", "")),
            color=str(data.get("color", "#EC4899")),
            items=[BoardItem.from_dict(i) for i in data.get("items", [])],
            created_at=str(data.get("created_at", RunManifest.now_iso())),
        )

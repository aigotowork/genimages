"""Configuration contract, defaults, schema, and persistence for genimages (~/.config/genimages/config.toml)."""

from __future__ import annotations

import json
import os
import socket
import tempfile
import tomllib
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from .contracts.models import (
    DEFAULT_GALLERY_PORT,
    DEFAULT_IMAGE_SIZE,
    DEFAULT_MODEL,
    VALID_IMAGE_SIZES,
    VALID_MODELS,
    normalize_hex_color,
    parse_delay_ms,
)
from .modes.aesthetics import VALID_AESTHETICS

DEFAULT_CONFIG_DIR = Path.home() / ".config" / "genimages"
DEFAULT_CONFIG_PATH = DEFAULT_CONFIG_DIR / "config.toml"
ENV_CONFIG_PATH = "GENIMAGES_CONFIG"
ENV_BASE_URL = "GENIMAGES_BASE_URL"
ENV_API_KEY = "GENIMAGES_API_KEY"

VALID_ASPECT_RATIOS = ("", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3")
VALID_GIF_ALIGNS = ("cell", "bottom-center", "center")
VALID_BG_COLORS = ("auto", "#FFFFFF", "#00E676", "#FF00FF")

AESTHETIC_LABELS: dict[str, str] = {
    "auto": "自动 / 跟随参考",
    "custom": "完全自定义（通用工艺）",
    "none": "无预设",
    "organic-calm": "自然疗愈（Organic Calm）",
    "apple-craft": "苹果原生（Apple Craft）",
    "editorial-swiss": "瑞士杂志（Editorial Swiss）",
    "dark-studio": "深色工坊（Dark Studio）",
    "bento-vibrant": "活力便当（Bento Vibrant）",
}

ALIGN_LABELS: dict[str, str] = {
    "cell": "网格单元（保留位移）",
    "bottom-center": "底部居中（角色接地）",
    "center": "几何居中（悬浮图标）",
}

CONFIG_TEMPLATE = """# genimages configuration
# Location: ~/.config/genimages/config.toml

[provider]
# OpenAI-compatible async image generation endpoint, e.g. "https://api.example.com/v1"
base_url = ""
api_key = ""
# Optional overrides:
# default_model = "gpt-image-2.6-flare"
# default_image_size = "4K"
# poll_interval = 10.0
# timeout = 1200.0

[gallery]
host = "0.0.0.0"
port = 8765
# Leave empty to auto-detect local LAN IP
lan_ip = ""
max_workers = 3

[defaults.standard]
aspect_ratio = ""
count = 1

[defaults.app_proto]
aesthetic = "auto"
one_image_per_screen = true
with_block_states = false
design_system = false
frame_width = 390
slice_tolerance = 16

[defaults.spirits_assets]
count = 9
bg_color = "auto"
tolerance = 28
feather = 12
padding = 4
remove_holes = false

[defaults.spirits_gif]
frames = 8
delay_ms = 80
same_first_last = true
align = "bottom-center"
ping_pong = false
loop = 0
tolerance = 28
remove_holes = false
"""


def detect_lan_ip() -> str:
    """Best-effort detection of the local LAN IPv4 address without sending packets."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    return "127.0.0.1"


@dataclass(frozen=True)
class ProviderConfig:
    base_url: str = ""
    api_key: str = ""
    default_model: str | None = None
    default_image_size: str = DEFAULT_IMAGE_SIZE
    poll_interval: float = 10.0
    timeout: float = 1200.0

    def resolved_model(self) -> str:
        return (self.default_model or DEFAULT_MODEL).strip() or DEFAULT_MODEL

    def require_credentials(self, config_path: Path) -> None:
        missing: list[str] = []
        if not self.base_url:
            missing.append("provider.base_url (or GENIMAGES_BASE_URL)")
        if not self.api_key:
            missing.append("provider.api_key (or GENIMAGES_API_KEY)")
        if missing:
            raise ValueError(
                f"缺少生图服务配置：{', '.join(missing)}。"
                f"请运行 `genimages config init` 并编辑 {config_path}。"
            )


@dataclass(frozen=True)
class GalleryConfig:
    host: str = "0.0.0.0"
    port: int = DEFAULT_GALLERY_PORT
    lan_ip: str = ""
    max_workers: int = 3

    def resolved_lan_ip(self) -> str:
        return self.lan_ip.strip() or detect_lan_ip()


@dataclass(frozen=True)
class StandardDefaults:
    aspect_ratio: str = ""
    count: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "aspect_ratio": self.aspect_ratio,
            "count": self.count,
        }


@dataclass(frozen=True)
class AppProtoDefaults:
    aesthetic: str = "auto"
    one_image_per_screen: bool = True
    with_block_states: bool = False
    design_system: bool = False
    frame_width: int = 390
    slice_tolerance: int = 16

    def to_dict(self) -> dict[str, Any]:
        return {
            "aesthetic": self.aesthetic,
            "one_image_per_screen": self.one_image_per_screen,
            "with_block_states": self.with_block_states,
            "design_system": self.design_system,
            "frame_width": self.frame_width,
            "slice_tolerance": self.slice_tolerance,
        }


@dataclass(frozen=True)
class SpiritsAssetsDefaults:
    count: int = 9
    bg_color: str = "auto"
    tolerance: int = 28
    feather: int = 12
    padding: int = 4
    remove_holes: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "count": self.count,
            "bg_color": self.bg_color,
            "tolerance": self.tolerance,
            "feather": self.feather,
            "padding": self.padding,
            "remove_holes": self.remove_holes,
        }


@dataclass(frozen=True)
class SpiritsGifDefaults:
    frames: int = 8
    delay_ms: int = 80
    same_first_last: bool = True
    align: str = "bottom-center"
    ping_pong: bool = False
    loop: int = 0
    tolerance: int = 28
    remove_holes: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "frames": self.frames,
            "delay_ms": self.delay_ms,
            "same_first_last": self.same_first_last,
            "align": self.align,
            "ping_pong": self.ping_pong,
            "loop": self.loop,
            "tolerance": self.tolerance,
            "remove_holes": self.remove_holes,
        }


@dataclass(frozen=True)
class ModeDefaults:
    standard: StandardDefaults = field(default_factory=StandardDefaults)
    app_proto: AppProtoDefaults = field(default_factory=AppProtoDefaults)
    spirits_assets: SpiritsAssetsDefaults = field(default_factory=SpiritsAssetsDefaults)
    spirits_gif: SpiritsGifDefaults = field(default_factory=SpiritsGifDefaults)

    def to_dict(self) -> dict[str, Any]:
        return {
            "standard": self.standard.to_dict(),
            "app_proto": self.app_proto.to_dict(),
            "spirits_assets": self.spirits_assets.to_dict(),
            "spirits_gif": self.spirits_gif.to_dict(),
        }


@dataclass(frozen=True)
class AppConfig:
    provider: ProviderConfig = field(default_factory=ProviderConfig)
    gallery: GalleryConfig = field(default_factory=GalleryConfig)
    defaults: ModeDefaults = field(default_factory=ModeDefaults)
    config_path: Path = DEFAULT_CONFIG_PATH

    def to_redacted_dict(self) -> dict[str, Any]:
        key = self.provider.api_key
        masked = f"{key[:4]}...{key[-4:]}" if len(key) > 10 else ("***" if key else "")
        return {
            "config_path": str(self.config_path),
            "exists": self.config_path.is_file(),
            "provider": {
                "base_url": self.provider.base_url,
                "api_key": masked,
                "has_api_key": bool(key),
                "default_model": self.provider.default_model or DEFAULT_MODEL,
                "default_image_size": self.provider.default_image_size,
                "poll_interval": self.provider.poll_interval,
                "timeout": self.provider.timeout,
            },
            "gallery": {
                "host": self.gallery.host,
                "port": self.gallery.port,
                "lan_ip": self.gallery.lan_ip or detect_lan_ip(),
                "configured_lan_ip": self.gallery.lan_ip,
                "max_workers": self.gallery.max_workers,
            },
            "defaults": self.defaults.to_dict(),
        }


def get_config_schema() -> dict[str, Any]:
    """Authoritative enum and constraint metadata shared with Web UI and agents."""
    return {
        "models": list(VALID_MODELS),
        "default_model": DEFAULT_MODEL,
        "image_sizes": list(VALID_IMAGE_SIZES),
        "default_image_size": DEFAULT_IMAGE_SIZE,
        "aspect_ratios": [
            {"value": r, "label": "自动" if not r else r} for r in VALID_ASPECT_RATIOS
        ],
        "aesthetics": [
            {"value": a, "label": AESTHETIC_LABELS.get(a, a)} for a in VALID_AESTHETICS
        ],
        "aligns": [
            {"value": a, "label": ALIGN_LABELS.get(a, a)} for a in VALID_GIF_ALIGNS
        ],
        "bg_colors": [
            {"value": "auto", "label": "自动智能选底"},
            {"value": "#FFFFFF", "label": "纯白底 (#FFFFFF)"},
            {"value": "#00E676", "label": "薄荷绿幕 (#00E676)"},
            {"value": "#FF00FF", "label": "品红幕 (#FF00FF)"},
        ],
        "limits": {
            "max_workers": {"min": 1, "max": 8},
            "poll_interval": {"min": 1, "max": 60},
            "timeout": {"min": 30, "max": 3600},
            "standard_count": {"min": 1, "max": 4},
            "sprite_count": {"min": 1, "max": 64},
            "gif_frames": {"min": 2, "max": 64},
            "gif_delay_ms": {"min": 10, "max": 2000},
            "frame_width": {"min": 200, "max": 2000},
            "tolerance": {"min": 0, "max": 120},
            "feather": {"min": 0, "max": 48},
            "padding": {"min": 0, "max": 64},
        },
    }


def resolve_config_path(config_path: str | Path | None = None) -> Path:
    raw = config_path or os.environ.get(ENV_CONFIG_PATH) or DEFAULT_CONFIG_PATH
    return Path(raw).expanduser()


def _read_raw_config(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    text = path.read_text(encoding="utf-8")
    if path.suffix.lower() == ".json":
        data = json.loads(text)
    else:
        data = tomllib.loads(text)
    if not isinstance(data, dict):
        raise ValueError(f"配置文件格式无效（期望对象/表）：{path}")
    return data


def _clamp_int(value: Any, default: int, lo: int, hi: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, n))


def _parse_defaults(raw_defaults: Any) -> ModeDefaults:
    if not isinstance(raw_defaults, dict):
        return ModeDefaults()

    std_raw = raw_defaults.get("standard") if isinstance(raw_defaults.get("standard"), dict) else {}
    aspect_raw = str(std_raw.get("aspect_ratio") or "").strip()
    if aspect_raw not in VALID_ASPECT_RATIOS:
        aspect_raw = ""
    std = StandardDefaults(
        aspect_ratio=aspect_raw,
        count=_clamp_int(std_raw.get("count", 1), 1, 1, 4),
    )

    ap_raw = raw_defaults.get("app_proto") if isinstance(raw_defaults.get("app_proto"), dict) else {}
    aes_raw = str(ap_raw.get("aesthetic") or "auto").strip().lower()
    if aes_raw not in VALID_AESTHETICS:
        aes_raw = "auto"
    ap = AppProtoDefaults(
        aesthetic=aes_raw,
        one_image_per_screen=bool(ap_raw.get("one_image_per_screen", True)),
        with_block_states=bool(ap_raw.get("with_block_states", False)),
        design_system=bool(ap_raw.get("design_system", False)),
        frame_width=_clamp_int(ap_raw.get("frame_width", 390), 390, 200, 2000),
        slice_tolerance=_clamp_int(ap_raw.get("slice_tolerance", 16), 16, 0, 120),
    )

    sa_raw = raw_defaults.get("spirits_assets") if isinstance(raw_defaults.get("spirits_assets"), dict) else {}
    try:
        sa_bg = normalize_hex_color(str(sa_raw.get("bg_color") or "auto"), default="auto")
    except ValueError:
        sa_bg = "auto"
    sa = SpiritsAssetsDefaults(
        count=_clamp_int(sa_raw.get("count", 9), 9, 1, 64),
        bg_color=sa_bg,
        tolerance=_clamp_int(sa_raw.get("tolerance", 28), 28, 0, 120),
        feather=_clamp_int(sa_raw.get("feather", 12), 12, 0, 48),
        padding=_clamp_int(sa_raw.get("padding", 4), 4, 0, 64),
        remove_holes=bool(sa_raw.get("remove_holes", False)),
    )

    sg_raw = raw_defaults.get("spirits_gif") if isinstance(raw_defaults.get("spirits_gif"), dict) else {}
    align_raw = str(sg_raw.get("align") or "bottom-center").strip().lower()
    if align_raw not in VALID_GIF_ALIGNS:
        align_raw = "bottom-center"
    try:
        delay_val = parse_delay_ms(sg_raw.get("delay_ms", 80))
    except ValueError:
        delay_val = 80
    sg = SpiritsGifDefaults(
        frames=_clamp_int(sg_raw.get("frames", 8), 8, 2, 64),
        delay_ms=max(10, min(2000, delay_val)),
        same_first_last=bool(sg_raw.get("same_first_last", True)),
        align=align_raw,
        ping_pong=bool(sg_raw.get("ping_pong", False)),
        loop=_clamp_int(sg_raw.get("loop", 0), 0, 0, 100),
        tolerance=_clamp_int(sg_raw.get("tolerance", 28), 28, 0, 120),
        remove_holes=bool(sg_raw.get("remove_holes", False)),
    )
    return ModeDefaults(standard=std, app_proto=ap, spirits_assets=sa, spirits_gif=sg)


def load_config(
    config_path: str | Path | None = None,
    *,
    base_url: str | None = None,
    api_key: str | None = None,
    poll_interval: float | None = None,
    timeout: float | None = None,
) -> AppConfig:
    path = resolve_config_path(config_path)
    raw = _read_raw_config(path)
    prov = raw.get("provider") if isinstance(raw.get("provider"), dict) else {}
    gal = raw.get("gallery") if isinstance(raw.get("gallery"), dict) else {}

    resolved_url = (
        base_url
        or os.environ.get(ENV_BASE_URL)
        or os.environ.get("OPENAI_BASE_URL")
        or str(prov.get("base_url") or "")
    ).strip().rstrip("/")

    resolved_key = (
        api_key
        or os.environ.get(ENV_API_KEY)
        or os.environ.get("OPENAI_API_KEY")
        or str(prov.get("api_key") or "")
    ).strip()

    resolved_poll = float(poll_interval if poll_interval is not None else prov.get("poll_interval", 10.0))
    resolved_timeout = float(timeout if timeout is not None else prov.get("timeout", 1200.0))
    default_model = str(prov.get("default_model")).strip() if prov.get("default_model") else None
    raw_size = str(prov.get("default_image_size") or DEFAULT_IMAGE_SIZE).strip().upper()
    default_image_size = raw_size if raw_size in VALID_IMAGE_SIZES else DEFAULT_IMAGE_SIZE

    provider_cfg = ProviderConfig(
        base_url=resolved_url,
        api_key=resolved_key,
        default_model=default_model,
        default_image_size=default_image_size,
        poll_interval=max(1.0, resolved_poll),
        timeout=max(1.0, resolved_timeout),
    )
    gallery_cfg = GalleryConfig(
        host=str(gal.get("host") or "0.0.0.0").strip(),
        port=_clamp_int(gal.get("port", DEFAULT_GALLERY_PORT), DEFAULT_GALLERY_PORT, 1, 65535),
        lan_ip=str(gal.get("lan_ip") or "").strip(),
        max_workers=_clamp_int(gal.get("max_workers", 3), 3, 1, 8),
    )
    defaults_cfg = _parse_defaults(raw.get("defaults"))
    return AppConfig(provider=provider_cfg, gallery=gallery_cfg, defaults=defaults_cfg, config_path=path)


def _toml_value(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return f"{value:g}"
    return json.dumps(str(value), ensure_ascii=False)


def _serialize_toml(cfg: AppConfig) -> str:
    lines = [
        "# genimages configuration",
        f"# Location: {cfg.config_path}",
        "",
        "[provider]",
        f"base_url = {_toml_value(cfg.provider.base_url)}",
        f"api_key = {_toml_value(cfg.provider.api_key)}",
        f"default_model = {_toml_value(cfg.provider.resolved_model())}",
        f"default_image_size = {_toml_value(cfg.provider.default_image_size)}",
        f"poll_interval = {_toml_value(cfg.provider.poll_interval)}",
        f"timeout = {_toml_value(cfg.provider.timeout)}",
        "",
        "[gallery]",
        f"host = {_toml_value(cfg.gallery.host)}",
        f"port = {_toml_value(cfg.gallery.port)}",
        f"lan_ip = {_toml_value(cfg.gallery.lan_ip)}",
        f"max_workers = {_toml_value(cfg.gallery.max_workers)}",
        "",
        "[defaults.standard]",
        f"aspect_ratio = {_toml_value(cfg.defaults.standard.aspect_ratio)}",
        f"count = {_toml_value(cfg.defaults.standard.count)}",
        "",
        "[defaults.app_proto]",
        f"aesthetic = {_toml_value(cfg.defaults.app_proto.aesthetic)}",
        f"one_image_per_screen = {_toml_value(cfg.defaults.app_proto.one_image_per_screen)}",
        f"with_block_states = {_toml_value(cfg.defaults.app_proto.with_block_states)}",
        f"design_system = {_toml_value(cfg.defaults.app_proto.design_system)}",
        f"frame_width = {_toml_value(cfg.defaults.app_proto.frame_width)}",
        f"slice_tolerance = {_toml_value(cfg.defaults.app_proto.slice_tolerance)}",
        "",
        "[defaults.spirits_assets]",
        f"count = {_toml_value(cfg.defaults.spirits_assets.count)}",
        f"bg_color = {_toml_value(cfg.defaults.spirits_assets.bg_color)}",
        f"tolerance = {_toml_value(cfg.defaults.spirits_assets.tolerance)}",
        f"feather = {_toml_value(cfg.defaults.spirits_assets.feather)}",
        f"padding = {_toml_value(cfg.defaults.spirits_assets.padding)}",
        f"remove_holes = {_toml_value(cfg.defaults.spirits_assets.remove_holes)}",
        "",
        "[defaults.spirits_gif]",
        f"frames = {_toml_value(cfg.defaults.spirits_gif.frames)}",
        f"delay_ms = {_toml_value(cfg.defaults.spirits_gif.delay_ms)}",
        f"same_first_last = {_toml_value(cfg.defaults.spirits_gif.same_first_last)}",
        f"align = {_toml_value(cfg.defaults.spirits_gif.align)}",
        f"ping_pong = {_toml_value(cfg.defaults.spirits_gif.ping_pong)}",
        f"loop = {_toml_value(cfg.defaults.spirits_gif.loop)}",
        f"tolerance = {_toml_value(cfg.defaults.spirits_gif.tolerance)}",
        f"remove_holes = {_toml_value(cfg.defaults.spirits_gif.remove_holes)}",
        "",
    ]
    return "\n".join(lines)


def save_config(cfg: AppConfig) -> Path:
    """Atomically persist AppConfig to TOML (or JSON if .json) with 0600 permissions."""
    path = cfg.config_path
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix.lower() == ".json":
        content = json.dumps(
            {
                "provider": {
                    "base_url": cfg.provider.base_url,
                    "api_key": cfg.provider.api_key,
                    "default_model": cfg.provider.resolved_model(),
                    "default_image_size": cfg.provider.default_image_size,
                    "poll_interval": cfg.provider.poll_interval,
                    "timeout": cfg.provider.timeout,
                },
                "gallery": {
                    "host": cfg.gallery.host,
                    "port": cfg.gallery.port,
                    "lan_ip": cfg.gallery.lan_ip,
                    "max_workers": cfg.gallery.max_workers,
                },
                "defaults": cfg.defaults.to_dict(),
            },
            ensure_ascii=False,
            indent=2,
        )
    else:
        content = _serialize_toml(cfg)

    fd, tmp_name = tempfile.mkstemp(prefix=".config.", suffix=".tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return path


def update_config(
    patch: dict[str, Any],
    *,
    current: AppConfig | None = None,
    config_path: str | Path | None = None,
) -> tuple[AppConfig, bool]:
    """Validate and merge a partial config update, persisting to disk. Returns (new_config, restart_required)."""
    if not isinstance(patch, dict):
        raise ValueError("配置更新内容必须是 JSON 对象")
    base = current or load_config(config_path)
    prov = base.provider
    gal = base.gallery
    defs = base.defaults
    restart_required = False

    if "provider" in patch:
        p = patch["provider"]
        if not isinstance(p, dict):
            raise ValueError("provider 必须是对象")
        new_url = prov.base_url
        if "base_url" in p and p["base_url"] is not None:
            new_url = str(p["base_url"]).strip().rstrip("/")
        new_key = prov.api_key
        if p.get("clear_api_key") is True:
            new_key = ""
        elif "api_key" in p and p["api_key"] is not None:
            candidate = str(p["api_key"]).strip()
            if candidate:
                new_key = candidate
        new_model = prov.default_model
        if "default_model" in p and p["default_model"] is not None:
            m = str(p["default_model"]).strip()
            if m:
                if m not in VALID_MODELS:
                    raise ValueError(f"不支持的模型：{m}（可选：{', '.join(VALID_MODELS)}）")
                new_model = m
        new_size = prov.default_image_size
        if "default_image_size" in p and p["default_image_size"] is not None:
            s = str(p["default_image_size"]).strip().upper()
            if s not in VALID_IMAGE_SIZES:
                raise ValueError(f"default_image_size 必须为 {', '.join(VALID_IMAGE_SIZES)}")
            new_size = s
        new_poll = prov.poll_interval
        if "poll_interval" in p and p["poll_interval"] is not None:
            val = float(p["poll_interval"])
            if val < 1 or val > 60:
                raise ValueError("poll_interval 必须在 1..60 秒之间")
            new_poll = val
        new_timeout = prov.timeout
        if "timeout" in p and p["timeout"] is not None:
            val = float(p["timeout"])
            if val < 30 or val > 3600:
                raise ValueError("timeout 必须在 30..3600 秒之间")
            new_timeout = val
        prov = ProviderConfig(
            base_url=new_url,
            api_key=new_key,
            default_model=new_model,
            default_image_size=new_size,
            poll_interval=new_poll,
            timeout=new_timeout,
        )

    if "gallery" in patch:
        g = patch["gallery"]
        if not isinstance(g, dict):
            raise ValueError("gallery 必须是对象")
        new_host = gal.host
        if "host" in g and g["host"] is not None:
            h = str(g["host"]).strip()
            if not h:
                raise ValueError("gallery.host 不能为空")
            if h != gal.host:
                restart_required = True
            new_host = h
        new_port = gal.port
        if "port" in g and g["port"] is not None:
            port_val = int(g["port"])
            if port_val < 1 or port_val > 65535:
                raise ValueError("gallery.port 必须在 1..65535 之间")
            if port_val != gal.port:
                restart_required = True
            new_port = port_val
        new_lan = gal.lan_ip
        if "lan_ip" in g and g["lan_ip"] is not None:
            lan_val = str(g["lan_ip"]).strip()
            if lan_val != gal.lan_ip:
                restart_required = True
            new_lan = lan_val
        new_workers = gal.max_workers
        if "max_workers" in g and g["max_workers"] is not None:
            w_val = int(g["max_workers"])
            if w_val < 1 or w_val > 8:
                raise ValueError("gallery.max_workers 必须在 1..8 之间")
            new_workers = w_val
        gal = GalleryConfig(host=new_host, port=new_port, lan_ip=new_lan, max_workers=new_workers)

    if "defaults" in patch:
        d = patch["defaults"]
        if not isinstance(d, dict):
            raise ValueError("defaults 必须是对象")
        std = defs.standard
        if "standard" in d and isinstance(d["standard"], dict):
            s = d["standard"]
            ar = std.aspect_ratio
            if "aspect_ratio" in s and s["aspect_ratio"] is not None:
                ar_val = str(s["aspect_ratio"]).strip()
                if ar_val not in VALID_ASPECT_RATIOS:
                    raise ValueError(f"无效的画面比例：{ar_val}")
                ar = ar_val
            cnt = std.count
            if "count" in s and s["count"] is not None:
                cnt_val = int(s["count"])
                if cnt_val < 1 or cnt_val > 4:
                    raise ValueError("standard.count 必须在 1..4 之间")
                cnt = cnt_val
            std = StandardDefaults(aspect_ratio=ar, count=cnt)

        ap = defs.app_proto
        if "app_proto" in d and isinstance(d["app_proto"], dict):
            a = d["app_proto"]
            aes = ap.aesthetic
            if "aesthetic" in a and a["aesthetic"] is not None:
                aes_val = str(a["aesthetic"]).strip().lower()
                if aes_val not in VALID_AESTHETICS:
                    raise ValueError(f"无效的 aesthetic：{aes_val}")
                aes = aes_val
            fw = ap.frame_width
            if "frame_width" in a and a["frame_width"] is not None:
                fw_val = int(a["frame_width"])
                if fw_val < 200 or fw_val > 2000:
                    raise ValueError("app_proto.frame_width 必须在 200..2000 之间")
                fw = fw_val
            st = ap.slice_tolerance
            if "slice_tolerance" in a and a["slice_tolerance"] is not None:
                st_val = int(a["slice_tolerance"])
                if st_val < 0 or st_val > 120:
                    raise ValueError("app_proto.slice_tolerance 必须在 0..120 之间")
                st = st_val
            ap = AppProtoDefaults(
                aesthetic=aes,
                one_image_per_screen=bool(a["one_image_per_screen"]) if "one_image_per_screen" in a else ap.one_image_per_screen,
                with_block_states=bool(a["with_block_states"]) if "with_block_states" in a else ap.with_block_states,
                design_system=bool(a["design_system"]) if "design_system" in a else ap.design_system,
                frame_width=fw,
                slice_tolerance=st,
            )

        sa = defs.spirits_assets
        if "spirits_assets" in d and isinstance(d["spirits_assets"], dict):
            x = d["spirits_assets"]
            cnt = sa.count
            if "count" in x and x["count"] is not None:
                cnt_val = int(x["count"])
                if cnt_val < 1 or cnt_val > 64:
                    raise ValueError("spirits_assets.count 必须在 1..64 之间")
                cnt = cnt_val
            bg = sa.bg_color
            if "bg_color" in x and x["bg_color"] is not None:
                bg = normalize_hex_color(str(x["bg_color"]), default="auto")
            tol = sa.tolerance
            if "tolerance" in x and x["tolerance"] is not None:
                tol_val = int(x["tolerance"])
                if tol_val < 0 or tol_val > 120:
                    raise ValueError("spirits_assets.tolerance 必须在 0..120 之间")
                tol = tol_val
            fea = sa.feather
            if "feather" in x and x["feather"] is not None:
                fea_val = int(x["feather"])
                if fea_val < 0 or fea_val > 48:
                    raise ValueError("spirits_assets.feather 必须在 0..48 之间")
                fea = fea_val
            pad = sa.padding
            if "padding" in x and x["padding"] is not None:
                pad_val = int(x["padding"])
                if pad_val < 0 or pad_val > 64:
                    raise ValueError("spirits_assets.padding 必须在 0..64 之间")
                pad = pad_val
            sa = SpiritsAssetsDefaults(
                count=cnt,
                bg_color=bg,
                tolerance=tol,
                feather=fea,
                padding=pad,
                remove_holes=bool(x["remove_holes"]) if "remove_holes" in x else sa.remove_holes,
            )

        sg = defs.spirits_gif
        if "spirits_gif" in d and isinstance(d["spirits_gif"], dict):
            g = d["spirits_gif"]
            frames = sg.frames
            if "frames" in g and g["frames"] is not None:
                f_val = int(g["frames"])
                if f_val < 2 or f_val > 64:
                    raise ValueError("spirits_gif.frames 必须在 2..64 之间")
                frames = f_val
            delay_ms = sg.delay_ms
            if "delay_ms" in g and g["delay_ms"] is not None:
                delay_ms = parse_delay_ms(g["delay_ms"])
                if delay_ms > 2000:
                    raise ValueError("spirits_gif.delay_ms 不能超过 2000ms")
            align = sg.align
            if "align" in g and g["align"] is not None:
                a_val = str(g["align"]).strip().lower()
                if a_val not in VALID_GIF_ALIGNS:
                    raise ValueError(f"spirits_gif.align 仅支持：{', '.join(VALID_GIF_ALIGNS)}")
                align = a_val
            loop = sg.loop
            if "loop" in g and g["loop"] is not None:
                l_val = int(g["loop"])
                if l_val < 0 or l_val > 100:
                    raise ValueError("spirits_gif.loop 必须在 0..100 之间")
                loop = l_val
            tol = sg.tolerance
            if "tolerance" in g and g["tolerance"] is not None:
                t_val = int(g["tolerance"])
                if t_val < 0 or t_val > 120:
                    raise ValueError("spirits_gif.tolerance 必须在 0..120 之间")
                tol = t_val
            sg = SpiritsGifDefaults(
                frames=frames,
                delay_ms=delay_ms,
                same_first_last=bool(g["same_first_last"]) if "same_first_last" in g else sg.same_first_last,
                align=align,
                ping_pong=bool(g["ping_pong"]) if "ping_pong" in g else sg.ping_pong,
                loop=loop,
                tolerance=tol,
                remove_holes=bool(g["remove_holes"]) if "remove_holes" in g else sg.remove_holes,
            )

        defs = ModeDefaults(standard=std, app_proto=ap, spirits_assets=sa, spirits_gif=sg)

    updated = replace(base, provider=prov, gallery=gal, defaults=defs)
    save_config(updated)
    return updated, restart_required


def write_default_config(config_path: str | Path | None = None, *, force: bool = False) -> Path:
    path = resolve_config_path(config_path)
    if path.exists() and not force:
        raise FileExistsError(f"配置文件已存在：{path}（如需覆盖请加 --force）")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(CONFIG_TEMPLATE, encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path

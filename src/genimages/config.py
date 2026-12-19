"""Configuration contract and loader for genimages (~/.config/genimages/config.toml)."""

from __future__ import annotations

import json
import os
import socket
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_CONFIG_DIR = Path.home() / ".config" / "genimages"
DEFAULT_CONFIG_PATH = DEFAULT_CONFIG_DIR / "config.toml"
ENV_CONFIG_PATH = "GENIMAGES_CONFIG"
ENV_BASE_URL = "GENIMAGES_BASE_URL"
ENV_API_KEY = "GENIMAGES_API_KEY"

CONFIG_TEMPLATE = """# genimages configuration
# Location: ~/.config/genimages/config.toml

[provider]
# OpenAI-compatible async image generation endpoint, e.g. "https://api.example.com/v1"
base_url = ""
api_key = ""
# Optional overrides:
# default_model = "gpt-image-2.6-flare"
# poll_interval = 10.0
# timeout = 1200.0

[gallery]
host = "0.0.0.0"
port = 8765
# Leave empty to auto-detect local LAN IP
lan_ip = ""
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
    poll_interval: float = 10.0
    timeout: float = 1200.0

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
    port: int = 8765
    lan_ip: str = ""

    def resolved_lan_ip(self) -> str:
        return self.lan_ip.strip() or detect_lan_ip()


@dataclass(frozen=True)
class AppConfig:
    provider: ProviderConfig = field(default_factory=ProviderConfig)
    gallery: GalleryConfig = field(default_factory=GalleryConfig)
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
                "default_model": self.provider.default_model,
                "poll_interval": self.provider.poll_interval,
                "timeout": self.provider.timeout,
            },
            "gallery": {
                "host": self.gallery.host,
                "port": self.gallery.port,
                "lan_ip": self.gallery.lan_ip or detect_lan_ip(),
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

    provider_cfg = ProviderConfig(
        base_url=resolved_url,
        api_key=resolved_key,
        default_model=default_model,
        poll_interval=max(1.0, resolved_poll),
        timeout=max(1.0, resolved_timeout),
    )
    gallery_cfg = GalleryConfig(
        host=str(gal.get("host") or "0.0.0.0").strip(),
        port=int(gal.get("port", 8765)),
        lan_ip=str(gal.get("lan_ip") or "").strip(),
    )
    return AppConfig(provider=provider_cfg, gallery=gallery_cfg, config_path=path)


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

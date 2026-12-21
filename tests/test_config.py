"""Tests for ~/.config/genimages/config.toml loading, CLI config commands, and credential validation."""

import json
from pathlib import Path

import pytest

from genimages.cli import main as cli_main
from genimages.client import ImageAPIClient
from genimages.config import load_config, write_default_config


def test_config_init_load_and_redacted_show(tmp_path: Path, monkeypatch, capsys):
    cfg_file = tmp_path / "config.toml"
    monkeypatch.delenv("GENIMAGES_BASE_URL", raising=False)
    monkeypatch.delenv("GENIMAGES_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_BASE_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    rc = cli_main(["--config", str(cfg_file), "config", "init"])
    assert rc == 0
    assert cfg_file.is_file()
    capsys.readouterr()

    # Missing credentials fail cleanly with actionable message
    client = ImageAPIClient(config_path=cfg_file)
    with pytest.raises(ValueError, match="缺少生图服务配置"):
        client.query("task-1", tmp_path)

    # Write provider settings and verify load + redaction
    cfg_file.write_text(
        '[provider]\nbase_url = "https://api.example.com/v1/"\napi_key = "sk-secret-1234567890"\n'
        'default_model = "gemini-3.0-pro-image"\npoll_interval = 5\ntimeout = 300\n'
        '[gallery]\nhost = "127.0.0.1"\nport = 9001\nlan_ip = "10.0.0.5"\n',
        encoding="utf-8",
    )
    cfg = load_config(cfg_file)
    assert cfg.provider.base_url == "https://api.example.com/v1"
    assert cfg.provider.api_key == "sk-secret-1234567890"
    assert cfg.provider.default_model == "gemini-3.0-pro-image"
    assert cfg.provider.poll_interval == 5.0
    assert cfg.provider.timeout == 300.0
    assert cfg.gallery.port == 9001
    assert cfg.gallery.lan_ip == "10.0.0.5"

    rc = cli_main(["--config", str(cfg_file), "config", "show"])
    assert rc == 0
    shown = json.loads(capsys.readouterr().out)
    assert shown["provider"]["base_url"] == "https://api.example.com/v1"
    assert "123456" not in shown["provider"]["api_key"]
    assert shown["provider"]["api_key"].startswith("sk-s")

    # Environment variables override file values
    monkeypatch.setenv("GENIMAGES_BASE_URL", "https://override.example.com/v1/")
    monkeypatch.setenv("GENIMAGES_API_KEY", "env-key-override")
    over = load_config(cfg_file)
    assert over.provider.base_url == "https://override.example.com/v1"
    assert over.provider.api_key == "env-key-override"


def test_write_default_config_refuses_overwrite_without_force(tmp_path: Path):
    cfg_file = tmp_path / "config.toml"
    write_default_config(cfg_file)
    with pytest.raises(FileExistsError):
        write_default_config(cfg_file)
    write_default_config(cfg_file, force=True)


def test_update_config_persists_defaults_and_preserves_api_key(tmp_path: Path, monkeypatch):
    from genimages.config import get_config_schema, update_config

    monkeypatch.delenv("GENIMAGES_BASE_URL", raising=False)
    monkeypatch.delenv("GENIMAGES_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_BASE_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    cfg_file = tmp_path / "config.toml"
    updated, restart = update_config(
        {
            "provider": {
                "base_url": "https://api.test.local/v1/",
                "api_key": "sk-secret-key-99999",
                "default_model": "gemini-3.0-pro-image",
                "default_image_size": "2K",
                "poll_interval": 6,
                "timeout": 600,
            },
            "gallery": {"max_workers": 5},
            "defaults": {
                "standard": {"aspect_ratio": "16:9", "count": 2},
                "app_proto": {"aesthetic": "dark-studio", "design_system": True, "frame_width": 430},
                "spirits_assets": {"count": 12, "bg_color": "#00E676", "tolerance": 22, "remove_holes": True},
                "spirits_gif": {"frames": 10, "delay_ms": 60, "align": "center", "ping_pong": True},
            },
        },
        config_path=cfg_file,
    )
    assert not restart
    assert updated.provider.default_image_size == "2K"
    assert updated.gallery.max_workers == 5
    assert updated.defaults.app_proto.aesthetic == "dark-studio"
    assert updated.defaults.spirits_assets.bg_color == "#00E676"
    assert updated.defaults.spirits_gif.align == "center"

    # Empty api_key in patch preserves existing secret; changing port flags restart_required
    updated2, restart2 = update_config(
        {"provider": {"api_key": ""}, "gallery": {"port": 9988}},
        current=updated,
    )
    assert restart2
    assert updated2.provider.api_key == "sk-secret-key-99999"
    assert updated2.gallery.port == 9988

    reloaded = load_config(cfg_file)
    assert reloaded.provider.api_key == "sk-secret-key-99999"
    assert reloaded.defaults.standard.aspect_ratio == "16:9"
    assert reloaded.defaults.spirits_gif.ping_pong is True
    assert "dark-studio" in [a["value"] for a in get_config_schema()["aesthetics"]]


def test_gallery_config_api_get_patch_and_test(tmp_path: Path, monkeypatch):
    import urllib.request
    from genimages.gallery.server import GalleryServer

    monkeypatch.delenv("GENIMAGES_BASE_URL", raising=False)
    monkeypatch.delenv("GENIMAGES_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_BASE_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    cfg_file = tmp_path / "config.toml"
    cfg = load_config(cfg_file)
    server = GalleryServer(tmp_path / "out", host="127.0.0.1", port=0, config=cfg)
    import threading

    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        with urllib.request.urlopen(f"{base}/api/config") as resp:
            data = json.loads(resp.read().decode())
        assert data["config"]["provider"]["has_api_key"] is False
        assert data["runtime"]["active_max_workers"] == 3
        assert "models" in data["schema"]

        req = urllib.request.Request(
            f"{base}/api/config",
            data=json.dumps(
                {
                    "provider": {"base_url": "https://api.example.com/v1", "api_key": "sk-demo-1234567890"},
                    "gallery": {"max_workers": 4},
                    "defaults": {"spirits_assets": {"count": 12}},
                }
            ).encode(),
            headers={"Content-Type": "application/json"},
            method="PATCH",
        )
        with urllib.request.urlopen(req) as resp:
            patched = json.loads(resp.read().decode())
        assert patched["config"]["provider"]["has_api_key"] is True
        assert patched["runtime"]["active_max_workers"] == 4
        assert patched["config"]["defaults"]["spirits_assets"]["count"] == 12
        assert patched["restart_required"] is False

        # Test connection with empty base_url fails cleanly without raising 500
        req_test = urllib.request.Request(
            f"{base}/api/config/test",
            data=json.dumps({"base_url": "", "api_key": ""}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req_test) as resp:
            probe = json.loads(resp.read().decode())
        assert probe["ok"] is False
    finally:
        server.close()

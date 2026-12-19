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

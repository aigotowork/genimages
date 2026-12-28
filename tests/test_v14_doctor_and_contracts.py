"""V14 tests: `genimages doctor` diagnostics, `GET /api/doctor`, and release contract guards."""

from __future__ import annotations

import json
import threading
import time
import tomllib
import urllib.request
from pathlib import Path

import pytest

from genimages import __version__
from genimages.cli import main as cli_main
from genimages.contracts.schemas import SCHEMA_CATALOG
from genimages.doctor import EXPECTED_CHECK_IDS, run_doctor
from genimages.gallery.server import GalleryServer

REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture()
def isolated_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Prevent live env keys or slow external probes from polluting doctor tests."""
    monkeypatch.delenv("GENIMAGES_API_KEY", raising=False)
    monkeypatch.delenv("GENIMAGES_BASE_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_BASE_URL", raising=False)
    monkeypatch.setenv("OPENCODE_SERVER_URL", "http://127.0.0.1:1")


@pytest.fixture()
def live_server(tmp_path: Path, isolated_env: None):
    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=srv.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        yield base
    finally:
        srv.close()


def test_run_doctor_structure_and_expected_check_ids(tmp_path: Path, isolated_env: None) -> None:
    (tmp_path / "_products").mkdir(parents=True, exist_ok=True)
    cfg_file = tmp_path / "config.toml"
    cfg_file.write_text(
        '[provider]\nbase_url = "https://api.example.com/v1"\napi_key = "sk-test-1234"\n',
        encoding="utf-8",
    )

    t0 = time.monotonic()
    report = run_doctor(root_dir=tmp_path, config_path=cfg_file, opencode_timeout=0.3)
    elapsed = time.monotonic() - t0

    assert elapsed < 2.0, f"run_doctor took too long: {elapsed:.2f}s"
    assert isinstance(report["ok"], bool)
    assert report["ok"] is True
    assert report["version"] == __version__
    assert isinstance(report["checks"], list)

    ids = [chk["id"] for chk in report["checks"]]
    assert ids == list(EXPECTED_CHECK_IDS)

    by_id = {chk["id"]: chk for chk in report["checks"]}
    for chk in report["checks"]:
        assert chk["status"] in {"ok", "warn", "error"}
        assert isinstance(chk["summary"], str) and chk["summary"].strip()

    assert by_id["python_env"]["status"] == "ok"
    assert by_id["config"]["status"] == "ok"
    assert by_id["workspace"]["status"] == "ok"
    assert by_id["walkthrough_submodule"]["status"] == "ok"
    assert by_id["web_bundle"]["status"] == "ok"
    assert by_id["opencode"]["status"] == "warn"


def test_run_doctor_warn_error_and_strict_semantics(tmp_path: Path, isolated_env: None) -> None:
    # 1) Missing API key -> warn, ok=True (default) vs ok=False (strict)
    empty_cfg = tmp_path / "empty.toml"
    empty_cfg.write_text("[provider]\n", encoding="utf-8")
    rep_default = run_doctor(root_dir=tmp_path, config_path=empty_cfg, opencode_timeout=0.3)
    rep_strict = run_doctor(root_dir=tmp_path, config_path=empty_cfg, opencode_timeout=0.3, strict=True)
    by_id = {c["id"]: c for c in rep_default["checks"]}
    assert by_id["config"]["status"] == "warn"
    assert rep_default["ok"] is True
    assert rep_strict["ok"] is False

    # 2) Corrupt TOML -> config error -> ok=False
    bad_cfg = tmp_path / "bad.toml"
    bad_cfg.write_text("[provider\nbroken = [", encoding="utf-8")
    rep_bad = run_doctor(root_dir=tmp_path, config_path=bad_cfg, opencode_timeout=0.3)
    by_id_bad = {c["id"]: c for c in rep_bad["checks"]}
    assert by_id_bad["config"]["status"] == "error"
    assert rep_bad["ok"] is False

    # 3) Missing web bundle and walkthrough submodule -> error
    rep_missing = run_doctor(
        root_dir=tmp_path,
        config_path=empty_cfg,
        repo_root=tmp_path / "empty-repo",
        static_index_path=tmp_path / "missing-index.html",
        opencode_timeout=0.3,
    )
    by_id_missing = {c["id"]: c for c in rep_missing["checks"]}
    assert by_id_missing["walkthrough_submodule"]["status"] == "error"
    assert by_id_missing["web_bundle"]["status"] == "error"
    assert rep_missing["ok"] is False


def test_cli_doctor_json_and_strict(tmp_path: Path, capsys: pytest.CaptureFixture[str], isolated_env: None) -> None:
    cfg_file = tmp_path / "config.toml"
    cfg_file.write_text("[provider]\n", encoding="utf-8")

    rc_json = cli_main(["--config", str(cfg_file), "doctor", "--json", "--dir", str(tmp_path)])
    assert rc_json == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True
    assert payload["version"] == __version__
    assert [c["id"] for c in payload["checks"]] == list(EXPECTED_CHECK_IDS)

    rc_strict = cli_main(["--config", str(cfg_file), "doctor", "--json", "--strict", "--dir", str(tmp_path)])
    assert rc_strict == 1
    payload_strict = json.loads(capsys.readouterr().out)
    assert payload_strict["ok"] is False

    rc_human = cli_main(["--config", str(cfg_file), "doctor", "--dir", str(tmp_path)])
    assert rc_human == 0
    human_out = capsys.readouterr().out
    assert "genimages doctor" in human_out
    assert "python_env" in human_out


def test_gallery_api_doctor_endpoint(live_server: str) -> None:
    with urllib.request.urlopen(f"{live_server}/api/doctor", timeout=5) as resp:
        assert resp.status == 200
        payload = json.loads(resp.read().decode("utf-8"))
    assert isinstance(payload["ok"], bool)
    assert payload["version"] == __version__
    assert [c["id"] for c in payload["checks"]] == list(EXPECTED_CHECK_IDS)

    with urllib.request.urlopen(f"{live_server}/api", timeout=5) as resp:
        assert resp.status == 200
        index_payload = json.loads(resp.read().decode("utf-8"))
    assert "GET /api/doctor" in index_payload["endpoints"]


def test_contract_version_parity() -> None:
    pyproject = tomllib.loads((REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    py_version = pyproject["project"]["version"]
    web_pkg = json.loads((REPO_ROOT / "web" / "package.json").read_text(encoding="utf-8"))
    web_version = web_pkg["version"]

    assert isinstance(py_version, str) and py_version.strip()
    assert __version__ == py_version, f"__init__.py ({__version__}) != pyproject.toml ({py_version})"
    assert web_version == py_version, f"web/package.json ({web_version}) != pyproject.toml ({py_version})"


def test_contract_cli_schema_lists_all_expected_schemas(capsys: pytest.CaptureFixture[str]) -> None:
    rc = cli_main(["schema"])
    assert rc == 0
    doc = json.loads(capsys.readouterr().out)
    assert doc["tool"] == "genimages"
    assert isinstance(doc["modes"], dict)
    assert set(doc["modes"].keys()) == set(SCHEMA_CATALOG.keys())

    for key in ("product-project", "changeset", "visual-contract", "design-system", "app-proto"):
        assert key in doc["modes"]
        rc_single = cli_main(["schema", key])
        assert rc_single == 0
        single_doc = json.loads(capsys.readouterr().out)
        assert "$schema" in single_doc
        assert single_doc["type"] == "object"

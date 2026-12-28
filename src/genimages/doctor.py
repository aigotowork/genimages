"""Read-only environment & platform readiness diagnostics (`genimages doctor`)."""

from __future__ import annotations

import os
import platform
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from . import __version__
from .agent_bridge.opencode_client import OpenCodeClient, _normalize_url
from .config import AppConfig, load_config
from .contracts.models import DEFAULT_OUTPUT_DIR
from .engines.impeccable_adapter import ImpeccableAdapter

CheckStatus = Literal["ok", "warn", "error"]

EXPECTED_CHECK_IDS: tuple[str, ...] = (
    "python_env",
    "config",
    "workspace",
    "walkthrough_submodule",
    "browser_runtime",
    "design_engine",
    "opencode",
    "web_bundle",
)

_MIN_PYTHON = (3, 11)
_URL_RE = re.compile(r"https?://[^\s'\"<>]+")
_CHROME_FIXED_PATHS = (
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
)
_CHROME_BIN_NAMES = (
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
)


@dataclass(frozen=True)
class DoctorCheck:
    """Single deterministic environment diagnostic result."""

    id: str
    status: CheckStatus
    summary: str
    detail: dict[str, Any] = field(default_factory=dict)
    fix: str = ""

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "status": self.status,
            "summary": self.summary,
        }
        if self.detail:
            payload["detail"] = self.detail
        if self.fix:
            payload["fix"] = self.fix
        return payload


@dataclass(frozen=True)
class DoctorReport:
    """Structured readiness report emitted by `run_doctor()`."""

    ok: bool
    version: str
    checks: tuple[DoctorCheck, ...]

    def to_dict(self) -> dict[str, Any]:
        counts = {"ok": 0, "warn": 0, "error": 0}
        for chk in self.checks:
            counts[chk.status] = counts.get(chk.status, 0) + 1
        return {
            "ok": self.ok,
            "version": self.version,
            "summary": {
                "total": len(self.checks),
                **counts,
            },
            "checks": [chk.to_dict() for chk in self.checks],
        }


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _default_static_index() -> Path:
    return Path(__file__).resolve().parent / "gallery" / "static" / "index.html"


def _discover_chrome_bin() -> Path | None:
    env_bin = os.environ.get("CHROME_BIN", "").strip()
    if env_bin:
        candidate = Path(env_bin).expanduser()
        if candidate.is_file():
            return candidate
    for fixed in _CHROME_FIXED_PATHS:
        candidate = Path(fixed)
        if candidate.is_file():
            return candidate
    for name in _CHROME_BIN_NAMES:
        found = shutil.which(name)
        if found:
            return Path(found)
    return None


def _discover_node_bin() -> Path | None:
    found = shutil.which("node")
    return Path(found) if found else None


def _check_python_env() -> DoctorCheck:
    py_ver = platform.python_version()
    meets_min = sys.version_info >= _MIN_PYTHON
    detail = {
        "python_version": py_ver,
        "required_python": f">={_MIN_PYTHON[0]}.{_MIN_PYTHON[1]}",
        "package_version": __version__,
        "executable": sys.executable,
    }
    if not meets_min:
        return DoctorCheck(
            id="python_env",
            status="error",
            summary=f"Python {py_ver} 低于最低要求 >={_MIN_PYTHON[0]}.{_MIN_PYTHON[1]}",
            detail=detail,
            fix=f"请升级至 Python {_MIN_PYTHON[0]}.{_MIN_PYTHON[1]}+ 运行环境",
        )
    return DoctorCheck(
        id="python_env",
        status="ok",
        summary=f"Python {py_ver} · genimages {__version__}",
        detail=detail,
    )


def _check_config(
    *,
    config: AppConfig | None = None,
    config_path: str | Path | None = None,
    base_url: str | None = None,
    api_key: str | None = None,
) -> DoctorCheck:
    try:
        cfg = config if config is not None else load_config(config_path, base_url=base_url, api_key=api_key)
    except Exception as exc:  # noqa: BLE001
        return DoctorCheck(
            id="config",
            status="error",
            summary=f"配置加载失败：{exc}",
            detail={"config_path": str(config_path) if config_path else ""},
            fix="检查 ~/.config/genimages/config.toml 语法，或运行 genimages config init --force 重置",
        )

    has_url = bool(cfg.provider.base_url)
    has_key = bool(cfg.provider.api_key)
    detail = {
        "config_path": str(cfg.config_path),
        "exists": cfg.config_path.is_file(),
        "has_base_url": has_url,
        "has_api_key": has_key,
        "default_model": cfg.provider.resolved_model(),
    }
    if has_url and has_key:
        return DoctorCheck(
            id="config",
            status="ok",
            summary="配置有效，已就绪生图服务地址与 API Key",
            detail=detail,
        )
    missing: list[str] = []
    if not has_url:
        missing.append("provider.base_url")
    if not has_key:
        missing.append("provider.api_key")
    return DoctorCheck(
        id="config",
        status="warn",
        summary=f"配置可加载，但缺少 {' / '.join(missing)}（离线与设计工作台模式仍可用）",
        detail=detail,
        fix=f"运行 genimages config init 并编辑 {cfg.config_path}，或设置 GENIMAGES_BASE_URL / GENIMAGES_API_KEY",
    )


def _nearest_existing_ancestor(path: Path) -> Path | None:
    cur = path
    while True:
        if cur.exists():
            return cur
        if cur.parent == cur:
            return None
        cur = cur.parent


def _check_workspace(root_dir: str | Path) -> DoctorCheck:
    ws_dir = Path(root_dir).expanduser().resolve()
    products_dir = ws_dir / "_products"

    ws_exists = ws_dir.exists()
    ws_is_dir = ws_dir.is_dir()
    prod_exists = products_dir.exists()
    prod_is_dir = products_dir.is_dir()

    detail: dict[str, Any] = {
        "root_dir": str(ws_dir),
        "exists": ws_is_dir,
        "products_dir": str(products_dir),
        "products_exists": prod_is_dir,
    }

    if ws_exists and not ws_is_dir:
        return DoctorCheck(
            id="workspace",
            status="error",
            summary=f"工作区路径不是目录：{ws_dir}",
            detail=detail,
            fix="请指定一个有效目录作为 --dir / output 工作区",
        )

    if ws_is_dir:
        ws_r = os.access(ws_dir, os.R_OK)
        ws_w = os.access(ws_dir, os.W_OK)
        detail["readable"] = ws_r
        detail["writable"] = ws_w
        if not (ws_r and ws_w):
            return DoctorCheck(
                id="workspace",
                status="error",
                summary=f"工作区目录缺少读写权限：{ws_dir}",
                detail=detail,
                fix=f"为当前用户授予 {ws_dir} 的读写权限",
            )
        if prod_exists and not prod_is_dir:
            return DoctorCheck(
                id="workspace",
                status="error",
                summary=f"产品目录路径不是目录：{products_dir}",
                detail=detail,
                fix=f"清理冲突文件并确保 {products_dir} 为可写目录",
            )
        if prod_is_dir:
            prod_r = os.access(products_dir, os.R_OK)
            prod_w = os.access(products_dir, os.W_OK)
            detail["products_readable"] = prod_r
            detail["products_writable"] = prod_w
            if not (prod_r and prod_w):
                return DoctorCheck(
                    id="workspace",
                    status="error",
                    summary=f"产品目录缺少读写权限：{products_dir}",
                    detail=detail,
                    fix=f"为当前用户授予 {products_dir} 的读写权限",
                )
            return DoctorCheck(
                id="workspace",
                status="ok",
                summary=f"工作区与 _products 目录可读写：{ws_dir}",
                detail=detail,
            )
        return DoctorCheck(
            id="workspace",
            status="ok",
            summary=f"工作区目录可读写（_products 将按需创建）：{ws_dir}",
            detail=detail,
        )

    ancestor = _nearest_existing_ancestor(ws_dir)
    ancestor_writable = bool(ancestor and os.access(ancestor, os.W_OK | os.X_OK))
    detail["nearest_ancestor"] = str(ancestor) if ancestor else None
    detail["ancestor_writable"] = ancestor_writable
    if not ancestor_writable:
        return DoctorCheck(
            id="workspace",
            status="error",
            summary=f"工作区不存在且父目录不可写：{ws_dir}",
            detail=detail,
            fix="切换到有写权限的工作区目录，或通过 --dir 指定可写路径",
        )
    return DoctorCheck(
        id="workspace",
        status="warn",
        summary=f"工作区目录尚未初始化（父目录可写）：{ws_dir}",
        detail=detail,
        fix="运行 genimages gallery 或 genimages product create 将自动初始化工作区",
    )


def _check_walkthrough_submodule(repo_root: Path) -> DoctorCheck:
    scripts_dir = repo_root / "tools" / "ui-ux-walkthrough" / "scripts"
    expected = {
        "ux.py": scripts_dir / "ux.py",
        "vendor/axe.min.js": scripts_dir / "vendor" / "axe.min.js",
        "stress_probe.js": scripts_dir / "stress_probe.js",
    }
    presence = {name: path.is_file() for name, path in expected.items()}
    missing = [name for name, ok in presence.items() if not ok]
    detail = {
        "scripts_dir": str(scripts_dir),
        "files": presence,
    }
    if not missing:
        return DoctorCheck(
            id="walkthrough_submodule",
            status="ok",
            summary="ui-ux-walkthrough 探针文件完整（ux.py / axe.min.js / stress_probe.js）",
            detail=detail,
        )
    if not presence["ux.py"]:
        return DoctorCheck(
            id="walkthrough_submodule",
            status="error",
            summary=f"缺少 ui-ux-walkthrough 核心入口：{', '.join(missing)}",
            detail=detail,
            fix="运行 git submodule update --init --recursive 初始化 tools/ui-ux-walkthrough",
        )
    return DoctorCheck(
        id="walkthrough_submodule",
        status="warn",
        summary=f"ui-ux-walkthrough 缺少部分探针资源：{', '.join(missing)}",
        detail=detail,
        fix="检查 tools/ui-ux-walkthrough/scripts 下 vendor/axe.min.js 与 stress_probe.js 是否完整",
    )


def _check_browser_runtime() -> DoctorCheck:
    chrome = _discover_chrome_bin()
    node = _discover_node_bin()
    detail = {
        "chrome_bin": str(chrome) if chrome else None,
        "node_bin": str(node) if node else None,
    }
    if chrome and node:
        return DoctorCheck(
            id="browser_runtime",
            status="ok",
            summary=f"Chrome ({chrome.name}) 与 Node.js 就绪",
            detail=detail,
        )
    missing: list[str] = []
    if not chrome:
        missing.append("Chrome/Chromium")
    if not node:
        missing.append("Node.js")
    return DoctorCheck(
        id="browser_runtime",
        status="warn",
        summary=f"缺少实机浏览器探针依赖：{', '.join(missing)}",
        detail=detail,
        fix="安装 Chromium/Chrome 与 Node.js（或设置 CHROME_BIN）以启用无头浏览器探针",
    )


def _check_design_engine() -> DoctorCheck:
    status = ImpeccableAdapter().status()
    detail = status.to_dict()
    if status.available:
        return DoctorCheck(
            id="design_engine",
            status="ok",
            summary=f"Impeccable 视觉引擎就绪（{status.mode}）",
            detail=detail,
        )
    return DoctorCheck(
        id="design_engine",
        status="warn",
        summary="未检测到 impeccable 原生引擎，当前使用离线回退（fallback）",
        detail=detail,
        fix="将 impeccable 二进制安装到 ~/.local/share/design-engines/impeccable/impeccable 或加入 PATH",
    )


def _fast_discover_opencode_url(timeout: float = 0.6) -> str:
    env_url = _normalize_url(os.environ.get("OPENCODE_SERVER_URL", ""))
    if env_url:
        return env_url
    if not shutil.which("opencode"):
        return ""
    try:
        proc = subprocess.run(
            ["opencode", "service", "status"],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        output = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        match = _URL_RE.search(output)
        if match:
            return _normalize_url(match.group(0))
    except (OSError, subprocess.SubprocessError):
        return ""
    return ""


def _check_opencode(
    *,
    opencode_client: OpenCodeClient | None = None,
    timeout: float = 0.8,
) -> DoctorCheck:
    explicit_url = getattr(opencode_client, "_explicit_url", "") if opencode_client is not None else ""
    url = explicit_url or _fast_discover_opencode_url(timeout=min(timeout, 0.6))
    if not url:
        return DoctorCheck(
            id="opencode",
            status="warn",
            summary="未检测到运行中的 OpenCode 服务（离线模式不影响本地设计工作台）",
            detail={"connected": False, "url": ""},
            fix="如需 Studio 内一键派发 Agent，请启动 opencode service 或设置 OPENCODE_SERVER_URL",
        )

    probe_client = OpenCodeClient(
        base_url=url,
        password=getattr(opencode_client, "_explicit_password", None) if opencode_client is not None else None,
        timeout=timeout,
        service_json_path=getattr(opencode_client, "_service_json_path", None) if opencode_client is not None else None,
    )
    try:
        data, headers = probe_client._request("GET", "/api/info", timeout=timeout)
        version = str(headers.get("x-opencode-version") or "").strip()
        if not version and isinstance(data, dict):
            version = str(data.get("version") or "").strip()
        return DoctorCheck(
            id="opencode",
            status="ok",
            summary=f"OpenCode 服务在线（{url}）",
            detail={"connected": True, "url": url, "version": version},
        )
    except Exception as exc:  # noqa: BLE001
        return DoctorCheck(
            id="opencode",
            status="warn",
            summary=f"OpenCode 服务不可达（{url}）",
            detail={"connected": False, "url": url, "error": str(exc)},
            fix="确认本地 OpenCode 服务已启动并监听配置地址",
        )


def _check_web_bundle(static_index_path: Path | None = None) -> DoctorCheck:
    index_path = static_index_path or _default_static_index()
    exists = index_path.is_file()
    size = index_path.stat().st_size if exists else 0
    detail = {
        "index_html": str(index_path),
        "exists": exists,
        "size_bytes": size,
    }
    if exists and size > 0:
        return DoctorCheck(
            id="web_bundle",
            status="ok",
            summary="Studio Web 前端静态产物就绪",
            detail=detail,
        )
    return DoctorCheck(
        id="web_bundle",
        status="error",
        summary=f"缺少 Studio Web 静态入口：{index_path}",
        detail=detail,
        fix="在 web/ 目录运行 npm run build 以构建 gallery/static/index.html",
    )


def run_doctor(
    *,
    root_dir: str | Path = DEFAULT_OUTPUT_DIR,
    config: AppConfig | None = None,
    config_path: str | Path | None = None,
    base_url: str | None = None,
    api_key: str | None = None,
    repo_root: Path | None = None,
    static_index_path: Path | None = None,
    opencode_client: OpenCodeClient | None = None,
    opencode_timeout: float = 0.8,
    strict: bool = False,
) -> dict[str, Any]:
    """Run deterministic, fast, read-only readiness checks and return structured JSON payload."""
    resolved_repo_root = repo_root or _repo_root()
    checks = (
        _check_python_env(),
        _check_config(config=config, config_path=config_path, base_url=base_url, api_key=api_key),
        _check_workspace(root_dir),
        _check_walkthrough_submodule(resolved_repo_root),
        _check_browser_runtime(),
        _check_design_engine(),
        _check_opencode(opencode_client=opencode_client, timeout=opencode_timeout),
        _check_web_bundle(static_index_path),
    )
    if strict:
        ok = all(chk.status == "ok" for chk in checks)
    else:
        ok = all(chk.status != "error" for chk in checks)
    return DoctorReport(ok=ok, version=__version__, checks=checks).to_dict()


__all__ = [
    "CheckStatus",
    "DoctorCheck",
    "DoctorReport",
    "EXPECTED_CHECK_IDS",
    "run_doctor",
]

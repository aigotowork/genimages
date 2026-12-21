"""CLI handlers for `hook` subcommand: install, status, uninstall UI probe hooks (M21 · ADR-011)."""

from __future__ import annotations

import argparse
import json
import os
import shlex
import stat
import subprocess
from pathlib import Path
from typing import Any


def _resolve_probe_hook_script() -> Path:
    return (Path(__file__).resolve().parents[3] / "scripts" / "ui-probe-hook.py").resolve()


def _build_git_pre_commit_script(probe_script: Path, group: str, workspace: str) -> str:
    extra_args = ""
    if group.strip():
        extra_args = f" --group {shlex.quote(group.strip())} --workspace {shlex.quote(workspace.strip() or 'output')}"
    return (
        "#!/usr/bin/env bash\n"
        "# Installed by `genimages hook install --kind git-pre-commit`\n"
        "set -euo pipefail\n\n"
        f"PROBE_SCRIPT={shlex.quote(str(probe_script))}\n"
        "STAGED_UI=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\\.(tsx|jsx|html|htm|css|scss|sass|less|vue|svelte|astro)$' || true)\n"
        "if [ -z \"$STAGED_UI\" ]; then\n"
        "  exit 0\n"
        "fi\n\n"
        "FAILED=0\n"
        "while IFS= read -r file; do\n"
        "  [ -f \"$file\" ] || continue\n"
        f"  if ! python3 \"$PROBE_SCRIPT\" \"$file\"{extra_args} --quiet; then\n"
        "    FAILED=1\n"
        "  fi\n"
        "done <<< \"$STAGED_UI\"\n\n"
        "if [ \"$FAILED\" -ne 0 ]; then\n"
        "  echo \"[genimages-hook] UI probe reported hard defects. Fix them before committing.\" >&2\n"
        "  exit 2\n"
        "fi\n"
    )


def _build_standalone_check_script(probe_script: Path, group: str, workspace: str) -> str:
    extra_args = ""
    if group.strip():
        extra_args = f" --group {shlex.quote(group.strip())} --workspace {shlex.quote(workspace.strip() or 'output')}"
    return (
        "#!/usr/bin/env bash\n"
        "# Installed by `genimages hook install --kind script`\n"
        "set -euo pipefail\n\n"
        f"PROBE_SCRIPT={shlex.quote(str(probe_script))}\n"
        "if [ \"$#\" -eq 0 ]; then\n"
        f"  exec python3 \"$PROBE_SCRIPT\" .{extra_args}\n"
        "fi\n\n"
        "FAILED=0\n"
        "for target in \"$@\"; do\n"
        f"  if ! python3 \"$PROBE_SCRIPT\" \"$target\"{extra_args}; then\n"
        "    FAILED=1\n"
        "  fi\n"
        "done\n"
        "exit \"$FAILED\"\n"
    )


def _make_executable(path: Path) -> None:
    mode = path.stat().st_mode
    path.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def _read_git_hooks_path(target_dir: Path) -> str:
    if not (target_dir / ".git").exists():
        return ""
    proc = subprocess.run(
        ["git", "-C", str(target_dir), "config", "--get", "core.hooksPath"],
        capture_output=True,
        text=True,
    )
    return proc.stdout.strip() if proc.returncode == 0 else ""


def handle_hook(args: argparse.Namespace) -> int:
    action = args.hook_action or "status"
    target_dir = Path(args.target).expanduser().resolve()
    if not target_dir.is_dir():
        raise FileNotFoundError(f"目标项目目录不存在：{target_dir}")

    git_hook_path = target_dir / ".githooks" / "pre-commit"
    script_hook_path = target_dir / "scripts" / "check-ui.sh"

    if action == "install":
        probe_script = _resolve_probe_hook_script()
        kind = args.kind
        git_configured = False
        if kind == "git-pre-commit":
            git_hook_path.parent.mkdir(parents=True, exist_ok=True)
            git_hook_path.write_text(
                _build_git_pre_commit_script(probe_script, args.group, args.workspace),
                encoding="utf-8",
            )
            _make_executable(git_hook_path)
            if (target_dir / ".git").exists():
                proc = subprocess.run(
                    ["git", "-C", str(target_dir), "config", "core.hooksPath", ".githooks"],
                    capture_output=True,
                    text=True,
                )
                git_configured = proc.returncode == 0
            installed_path = git_hook_path
        elif kind == "script":
            script_hook_path.parent.mkdir(parents=True, exist_ok=True)
            script_hook_path.write_text(
                _build_standalone_check_script(probe_script, args.group, args.workspace),
                encoding="utf-8",
            )
            _make_executable(script_hook_path)
            installed_path = script_hook_path
        else:
            raise ValueError(f"不支持的 hook 类型：{kind}")

        print(
            json.dumps(
                {
                    "installed": True,
                    "kind": kind,
                    "target": str(target_dir),
                    "hook_path": str(installed_path),
                    "executable": os.access(installed_path, os.X_OK),
                    "git_configured": git_configured,
                    "probe_script": str(probe_script),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "status":
        git_exists = git_hook_path.is_file()
        script_exists = script_hook_path.is_file()
        payload: dict[str, Any] = {
            "target": str(target_dir),
            "installed": git_exists or script_exists,
            "git_hooks_path": _read_git_hooks_path(target_dir),
            "hooks": {
                "git-pre-commit": {
                    "path": str(git_hook_path),
                    "exists": git_exists,
                    "executable": git_exists and os.access(git_hook_path, os.X_OK),
                },
                "script": {
                    "path": str(script_hook_path),
                    "exists": script_exists,
                    "executable": script_exists and os.access(script_hook_path, os.X_OK),
                },
            },
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0

    if action == "uninstall":
        removed: list[str] = []
        git_unset = False
        if git_hook_path.is_file():
            git_hook_path.unlink()
            removed.append(str(git_hook_path))
            if _read_git_hooks_path(target_dir) == ".githooks":
                proc = subprocess.run(
                    ["git", "-C", str(target_dir), "config", "--unset", "core.hooksPath"],
                    capture_output=True,
                    text=True,
                )
                git_unset = proc.returncode == 0
        if script_hook_path.is_file():
            script_hook_path.unlink()
            removed.append(str(script_hook_path))
        print(
            json.dumps(
                {
                    "target": str(target_dir),
                    "uninstalled": len(removed) > 0,
                    "removed": removed,
                    "git_hooks_path_unset": git_unset,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    raise ValueError(f"未知 hook 子命令: {action}")

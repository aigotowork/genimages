"""UX Walkthrough aggregation REST routes for the parallel Walkthrough Workbench (V3 · ADR-015)."""

from __future__ import annotations

import os
from typing import Any

from ...suite.walkthrough import discover_walkthrough_projects

DEFAULT_ATLAS_PORT = 8770


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/walkthrough/overview":
        projects = discover_walkthrough_projects(ctx.design_store, ctx.store.root_dir)
        atlas_port = int(os.environ.get("UX_ATLAS_PORT", str(DEFAULT_ATLAS_PORT)) or DEFAULT_ATLAS_PORT)
        atlas_url = f"http://{ctx.lan_ip}:{atlas_port}/"
        handler._send_json(
            {
                "atlas_url": atlas_url,
                "total_projects": len(projects),
                "projects": projects,
            }
        )
        return True
    return False

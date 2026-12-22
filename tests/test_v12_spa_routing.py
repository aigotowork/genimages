"""V12 tests: SPA history fallback routing for shareable deep links."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from genimages.gallery.server import GalleryServer


@pytest.fixture()
def live_server(tmp_path: Path):
    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=srv.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        yield base
    finally:
        srv.close()


@pytest.mark.parametrize(
    "route_path",
    [
        "/",
        "/products",
        "/products/songkeep",
        "/products/songkeep/slices/for-you-premiere",
        "/products/songkeep/flow",
        "/products/songkeep/foundations/scope",
        "/products/songkeep/decisions",
        "/products/my.v2.app/slices/home",
        "/visual/runs",
        "/visual/runs/starred",
        "/visual/groups/Gift-Music-4K",
        "/visual/groups/Gift-Music-4K/canvas",
        "/visual/canvas",
        "/visual/boards/board-1",
        "/visual/atlas/governance",
        "/library/references",
        "/library/components",
        "/walkthrough",
        "/walkthrough/songkeep",
    ],
)
def test_spa_deep_links_serve_index_html(live_server: str, route_path: str) -> None:
    with urllib.request.urlopen(f"{live_server}{route_path}", timeout=3) as resp:
        assert resp.status == 200
        ctype = resp.headers.get("Content-Type", "")
        assert "text/html" in ctype
        body = resp.read().decode("utf-8", errors="replace")
        assert '<div id="root">' in body


@pytest.mark.parametrize(
    "missing_path",
    [
        "/api/does-not-exist",
        "/static/assets/missing-bundle.js",
        "/files/missing-run/image.png",
        "/missing-favicon.ico",
        "/unknown-file.png",
    ],
)
def test_api_and_static_misses_still_return_404(live_server: str, missing_path: str) -> None:
    with pytest.raises(urllib.error.HTTPError) as exc_info:
        urllib.request.urlopen(f"{live_server}{missing_path}", timeout=3)
    assert exc_info.value.code == 404
    payload = json.loads(exc_info.value.read().decode("utf-8"))
    assert "error" in payload

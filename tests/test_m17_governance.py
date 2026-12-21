"""M17-A Tag Self-Governance tests (AssetIndex, CLI, REST API)."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

from PIL import Image

from genimages.annotation import annotate_run
from genimages.cli import main as cli_main
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.gallery.server import GalleryServer
from genimages.storage.asset_index import AssetIndex
from genimages.storage.workspace import WorkspaceStore


def _make_tagged_run(
    ws: WorkspaceStore,
    run_id: str,
    group: str,
    tags: list[str],
    rgb: tuple[int, int, int] = (240, 232, 220),
) -> None:
    rdir = ws.run_dir_for(run_id)
    rdir.mkdir(parents=True, exist_ok=True)
    img_path = rdir / "v1.png"
    Image.new("RGB", (120, 80), rgb).save(img_path)
    manifest = RunManifest(
        run_id=run_id,
        created_at="2026-12-21T00:00:00Z",
        mode=GenerationModeKind.APP_PROTO,
        model="gpt-image-2.6-flare",
        aspect_ratio="16:9",
        image_size="4K",
        prompt="Editorial studio reference",
        context="",
        input_fidelity="low",
        mode_config={},
        title=f"run-{run_id}",
        group=group,
        artifacts=[
            ArtifactRecord(
                id="art-1",
                kind=ArtifactKind.PROTO_FRAME,
                path="v1.png",
                label="v1",
                width=120,
                height=80,
            )
        ],
    )
    annotate_run(rdir, manifest, force=True)
    ws.save_manifest(rdir, manifest)
    ws.update_artifact_annotation(
        run_id,
        "art-1",
        tags=tags,
        source="agent-reviewed",
    )


def _seed_governance_workspace(ws: WorkspaceStore) -> None:
    # 3 runs share unregistered style:neon-ukiyoe & material:aged-vellum (promotion candidates)
    # 3 runs share registered style:swiss-poster (should NOT be a promotion candidate)
    # Near-duplicate pairs: element:candle (count 2) vs element:candles (count 1);
    #                       element:wax-seal (count 2) vs element:waxseal (count 1)
    # Singletons: element:candles, element:waxseal, scene:orphan-attic
    _make_tagged_run(
        ws,
        "run-1",
        "LabA",
        [
            "style:neon-ukiyoe",
            "style:swiss-poster",
            "material:aged-vellum",
            "element:candle",
            "element:wax-seal",
            "scene:orphan-attic",
        ],
    )
    _make_tagged_run(
        ws,
        "run-2",
        "LabA",
        [
            "style:neon-ukiyoe",
            "style:swiss-poster",
            "material:aged-vellum",
            "element:candle",
            "element:wax-seal",
        ],
    )
    _make_tagged_run(
        ws,
        "run-3",
        "LabB",
        [
            "style:neon-ukiyoe",
            "style:swiss-poster",
            "material:aged-vellum",
            "element:candles",
            "element:waxseal",
        ],
    )


def test_tag_governance_report_candidates_singletons_and_aliases(tmp_path: Path) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_governance_workspace(ws)

    idx = AssetIndex(tmp_path)
    report = idx.tag_governance_report(min_count=3)

    assert report["min_count"] == 3
    assert report["singleton_tags_count"] == 3

    cand_map = {c["tag"]: c for c in report["promotion_candidates"]}
    assert "style:neon-ukiyoe" in cand_map
    assert cand_map["style:neon-ukiyoe"]["target_axis"] == "lineage"
    assert cand_map["style:neon-ukiyoe"]["count"] == 3
    assert "material:aged-vellum" in cand_map
    assert cand_map["material:aged-vellum"]["target_axis"] == "medium"
    # Registered in DEFAULT_TAXONOMY -> must not be suggested for promotion
    assert "style:swiss-poster" not in cand_map

    # Passing a custom taxonomy that already includes neon-ukiyoe removes it from candidates
    custom_report = idx.tag_governance_report(
        min_count=3,
        taxonomy={"lineage": ["neon-ukiyoe", "swiss-poster"], "medium": [], "emotion": [], "topology": []},
    )
    custom_tags = {c["tag"] for c in custom_report["promotion_candidates"]}
    assert "style:neon-ukiyoe" not in custom_tags
    assert "material:aged-vellum" in custom_tags

    # Alias suggestions detect plural-singular and hyphen-variance, pointing lower count -> higher count
    alias_pairs = {(a["from"], a["to"]): a["reason"] for a in report["alias_suggestions"]}
    assert alias_pairs.get(("element:candles", "element:candle")) == "plural-singular"
    assert alias_pairs.get(("element:waxseal", "element:wax-seal")) == "hyphen-variance"

    # Already-configured aliases must be filtered out at the source
    filtered_report = idx.tag_governance_report(
        min_count=3,
        aliases={"element:candles": "element:candle"},
    )
    filtered_pairs = {(a["from"], a["to"]) for a in filtered_report["alias_suggestions"]}
    assert ("element:candles", "element:candle") not in filtered_pairs
    assert ("element:waxseal", "element:wax-seal") in filtered_pairs


def test_cli_catalog_tags_governance(tmp_path: Path, capsys) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_governance_workspace(ws)

    # Without --governance, governance key is omitted
    rc = cli_main(["catalog", "tags", "--dir", str(tmp_path)])
    assert rc == 0
    plain = json.loads(capsys.readouterr().out)
    assert "namespaces" in plain
    assert "aliases" in plain
    assert "governance" not in plain

    # With --governance --min-count 3, governance report is included
    rc = cli_main(["catalog", "tags", "--governance", "--min-count", "3", "--dir", str(tmp_path)])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert "namespaces" in out
    assert "aliases" in out
    gov = out["governance"]
    assert gov["min_count"] == 3
    assert gov["singleton_tags_count"] == 3
    assert any(c["tag"] == "style:neon-ukiyoe" for c in gov["promotion_candidates"])
    assert any(a["from"] == "element:candles" and a["to"] == "element:candle" for a in gov["alias_suggestions"])


def test_rest_api_catalog_tags_governance(tmp_path: Path) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_governance_workspace(ws)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"

        with urllib.request.urlopen(f"{base}/api/catalog/tags", timeout=5) as resp:
            plain = json.loads(resp.read().decode("utf-8"))
        assert "namespaces" in plain
        assert "governance" not in plain

        with urllib.request.urlopen(f"{base}/api/catalog/tags?governance=1&min_count=3", timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        assert "namespaces" in payload
        assert "aliases" in payload
        gov = payload["governance"]
        assert gov["singleton_tags_count"] == 3
        assert any(c["tag"] == "material:aged-vellum" for c in gov["promotion_candidates"])
        assert any(a["from"] == "element:waxseal" and a["to"] == "element:wax-seal" for a in gov["alias_suggestions"])
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()

"""Comprehensive contract, security, resilience, catalog mutation, and HTTP integration tests."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = ROOT_DIR / "scripts"
PATTERNS_DIR = ROOT_DIR / "patterns"
sys.path.insert(0, str(SCRIPTS_DIR))
sys.path.insert(0, str(PATTERNS_DIR))

import specimen_store as store  # noqa: E402
import validate_catalog as vcat  # noqa: E402


class SpecimenStoreContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.inbox = self.root / "inbox.jsonl"
        self.specimens = self.root / "specimens"
        self.specimens.mkdir()

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_inbox_idempotent_edit_fail_delete_and_monotonic_status(self) -> None:
        a = store.add_inbox_item("https://Example.com:443/", focus="hero", note="first", path=self.inbox)
        b = store.add_inbox_item("example.com", focus="hero, motion", path=self.inbox)
        self.assertEqual(a["id"], b["id"])
        self.assertEqual(b["url"], "https://example.com/")
        self.assertEqual(b["focus"], "hero, motion")
        self.assertEqual(len(store.load_inbox(self.inbox)), 1)

        # Failure metadata recorded cleanly without staying pending
        failed = store.fail_inbox_item(a["slug"], "Navigation timeout 30000ms", path=self.inbox)
        self.assertEqual(failed["status"], "capture_failed")
        self.assertEqual(failed["capture_error"]["attempts"], 1)

        # Edit back to pending clears capture_error
        edited = store.edit_inbox_item(a["id"], note="updated note", status="pending", path=self.inbox)
        self.assertEqual(edited["status"], "pending")
        self.assertEqual(edited["note"], "updated note")
        self.assertIsNone(edited["capture_error"])

        # Advance pending -> captured -> analyzed -> curated
        self.assertEqual(store.update_inbox_status(a["slug"], "captured", self.inbox)["status"], "captured")
        self.assertEqual(store.update_inbox_status(a["id"], "analyzed", self.inbox)["status"], "analyzed")
        self.assertEqual(store.update_inbox_status(a["url"], "curated", self.inbox)["status"], "curated")

        # Monotonic guard: automated calls must NOT downgrade curated
        self.assertEqual(store.update_inbox_status(a["slug"], "captured", self.inbox)["status"], "curated")
        self.assertEqual(store.update_inbox_status(a["slug"], "analyzed", self.inbox)["status"], "curated")

        # Delete works
        removed = store.delete_inbox_item(a["id"], path=self.inbox)
        self.assertEqual(removed["id"], a["id"])
        self.assertEqual(len(store.load_inbox(self.inbox)), 0)

    def test_curation_immutability_discovery_context_and_stale_detection(self) -> None:
        store.add_inbox_item("https://linear.app/", slug="linear-app", focus="hero", note="克制动效", path=self.inbox)
        store.update_inbox_status("linear-app", "analyzed", self.inbox)

        init1 = store.init_curation(
            "linear-app",
            "https://linear.app",
            title="Linear",
            teardown_captured_at="2026-01-01T00:00:00Z",
            specimens_dir=self.specimens,
            inbox_path=self.inbox,
        )
        self.assertEqual(init1["discovery_context"], {"focus": "hero", "note": "克制动效"})
        self.assertEqual(init1["pool_decision"], "archive_only")
        self.assertIsNone(init1["curated_at"])

        # Create manifest with newer captured_at + teardown.md -> should detect teardown_stale=True
        cap_dir = self.specimens / "linear-app" / "capture"
        cap_dir.mkdir(parents=True, exist_ok=True)
        (cap_dir / "manifest.json").write_text(
            json.dumps({"schema_version": 1, "slug": "linear-app", "url": "https://linear.app/", "captured_at": "2026-06-01T00:00:00Z", "tool": "pw", "viewports": {}, "files": {}}),
            encoding="utf-8",
        )
        (self.specimens / "linear-app" / "teardown.md").write_text(
            "## 1. 它解决了什么核心问题？（5 秒判断）\n- 首屏极度克制\n## 4. Anti-Cargo-Cult\n- 勿照搬深色霓虹\n## 6. 建议人工标签\n- `dark-grid`、`fast-cli`\n",
            encoding="utf-8",
        )
        summary = store.load_specimen_summary("linear-app", self.specimens)
        self.assertTrue(summary["teardown_stale"])
        self.assertIn("首屏极度克制", summary["teardown_summary"]["takeaways"])
        self.assertIn("dark-grid", summary["teardown_summary"]["suggested_tags"])

        # Saving notes/tags WITHOUT pool_decision must NOT stamp curated_at
        notes_only = store.update_curation(
            "linear-app",
            human_tags=["克制动效"],
            human_notes="首屏节奏克制",
            specimens_dir=self.specimens,
            inbox_path=self.inbox,
        )
        self.assertIsNone(notes_only["curated_at"])
        self.assertEqual(store.load_inbox(self.inbox)[0]["status"], "analyzed")

        # Explicit pool_decision stamps curated_at and advances inbox to curated
        curated = store.update_curation(
            "linear-app",
            pool_decision="in_pool",
            lifecycle="verified",
            allow_as_explore_ref=True,
            specimens_dir=self.specimens,
            inbox_path=self.inbox,
        )
        self.assertEqual(curated["pool_decision"], "in_pool")
        self.assertIsNotNone(curated["curated_at"])
        self.assertEqual(store.load_inbox(self.inbox)[0]["status"], "curated")

        # Re-running init_curation must NEVER overwrite human governance fields
        after_reinit = store.init_curation(
            "linear-app",
            "https://linear.app",
            title="Overwritten Title",
            quality_profile="visual-only",
            mapped_patterns=["asymmetric-proof-stage"],
            specimens_dir=self.specimens,
            inbox_path=self.inbox,
        )
        self.assertEqual(after_reinit["pool_decision"], "in_pool")
        self.assertEqual(after_reinit["lifecycle"], "verified")
        self.assertEqual(after_reinit["human_tags"], ["克制动效"])
        self.assertEqual(after_reinit["human_notes"], "首屏节奏克制")
        self.assertTrue(after_reinit["allow_as_explore_ref"])
        self.assertEqual(after_reinit["title"], "Linear")

    def test_roll_stage_filter_brief_and_time_decayed_cooldown(self) -> None:
        for slug, lc, pool, pats in [
            ("site-a", "verified", "in_pool", ["status-quo-vs-discovery-matrix"]),
            ("site-b", "verified", "in_pool", ["asymmetric-proof-stage"]),
            ("site-c", "verified", "archive_only", ["status-quo-vs-discovery-matrix"]),
            ("site-d", "verified", "anti_specimen", ["asymmetric-proof-stage"]),
        ]:
            store.init_curation(slug, f"https://{slug}.example", mapped_patterns=pats, specimens_dir=self.specimens, inbox_path=self.inbox)
            store.update_curation(slug, pool_decision=pool, lifecycle=lc, human_notes=f"note-{slug}", specimens_dir=self.specimens, inbox_path=self.inbox)

        # Filter by persuasion stage Contrast -> only site-a in_pool
        contrast_roll = store.roll_specimens(count=3, pool="in_pool", stage="Contrast", specimens_dir=self.specimens)
        self.assertEqual([x["slug"] for x in contrast_roll], ["site-a"])
        brief = store.format_stage3_brief(contrast_roll[0], self.specimens)
        self.assertEqual(brief["human_notes"], "note-site-a")
        self.assertIn("status-quo-vs-discovery-matrix", brief["mapped_patterns"])

        # Cooldown penalty decays with age
        now = datetime.now(timezone.utc)
        recent_pen = store._cooldown_penalty(2, now.isoformat().replace("+00:00", "Z"), now)
        old_pen = store._cooldown_penalty(2, (now - timedelta(days=120)).isoformat().replace("+00:00", "Z"), now)
        self.assertGreater(recent_pen, old_pen)

    def test_slug_validation_and_malformed_json_resilience(self) -> None:
        with self.assertRaises(ValueError):
            store.curation_path("../escape", self.specimens)
        with self.assertRaises(ValueError):
            store.init_curation("bad-slug", "https://example.com", mapped_patterns=["BAD ID"], specimens_dir=self.specimens)

        bad_dir = self.specimens / "broken-site"
        bad_dir.mkdir()
        (bad_dir / "curation.json").write_text("{broken json", encoding="utf-8")
        summary = store.load_specimen_summary("broken-site", self.specimens)
        self.assertIsNone(summary["curation"])
        self.assertTrue(summary["parse_errors"])
        errs = store.validate_all(self.specimens, self.inbox)
        self.assertTrue(any("broken-site/curation.json" in e for e in errs))

        # Boolean use_count rejected
        bool_dir = self.specimens / "bool-site"
        bool_dir.mkdir()
        rec = store.init_curation("bool-site", "https://example.com", specimens_dir=self.specimens, inbox_path=self.inbox)
        rec["usage"]["use_count"] = True
        (bool_dir / "curation.json").write_text(json.dumps(rec), encoding="utf-8")
        errs_bool = store.validate_all(self.specimens, self.inbox)
        self.assertTrue(any("use_count" in e for e in errs_bool))

    def test_slugify_parity_between_python_and_js(self) -> None:
        cases = [
            "https://www.Example.COM/",
            "https://example.com:443/a/b/",
            "http://example.com:80/test/",
            "http://localhost:3000/docs/intro/",
            "https://sub.domain.dev/a-very-long-path-segment-that-exceeds-sixty-characters-boundary-test",
            "example.org/foo/bar/",
        ]
        js_code = (
            f"import {{ normalizeUrl, slugifyUrl }} from 'file://{SCRIPTS_DIR / 'capture_specimen.mjs'}';"
            f"const cases = {json.dumps(cases)};"
            "console.log(JSON.stringify(cases.map(u => [normalizeUrl(u), slugifyUrl(u)])));"
        )
        out = subprocess.check_output(["node", "--input-type=module", "-e", js_code], text=True)
        js_results = json.loads(out)
        for url, (js_norm, js_slug) in zip(cases, js_results):
            self.assertEqual(store.normalize_url(url), js_norm, f"normalizeUrl mismatch for {url}")
            self.assertEqual(store.slugify_url(url), js_slug, f"slugifyUrl mismatch for {url}")
            self.assertRegex(js_slug, store.SLUG_RE)


class PatternCatalogGovernanceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.cat_path = self.root / "catalog.json"
        self.usage_path = self.root / "usage.json"
        shutil.copy2(PATTERNS_DIR / "catalog.json", self.cat_path)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_canonical_requires_two_projects_and_atomic_mutations(self) -> None:
        # Real catalog must validate cleanly
        self.assertEqual(vcat.validate_catalog(vcat.load_catalog(self.cat_path)), [])

        # Promoting a 1-project verified pattern to canonical with the same project must fail
        with self.assertRaises(ValueError):
            vcat.promote_pattern("asymmetric-proof-stage", to_lifecycle="canonical", project="ui-ux-walkthrough/site", catalog_path=self.cat_path)

        # Promoting with a 2nd distinct project succeeds
        promoted = vcat.promote_pattern("asymmetric-proof-stage", to_lifecycle="canonical", project="genimages/site", catalog_path=self.cat_path)
        self.assertEqual(promoted["governance"]["lifecycle"], "canonical")
        self.assertEqual(len(promoted["governance"]["verified_in"]), 2)

        # Record usage + add guard + deprecate
        u = vcat.record_pattern_usage("asymmetric-proof-stage", catalog_path=self.cat_path, usage_path=self.usage_path)
        self.assertEqual(u["use_count"], 1)
        guarded = vcat.add_pattern_guard("asymmetric-proof-stage", avoid="Pure text essay", catalog_path=self.cat_path)
        self.assertIn("Pure text essay", guarded["avoid_when"])
        dep = vcat.deprecate_pattern("poster-bleed-frame", reason="Low clarity in tests", catalog_path=self.cat_path)
        self.assertEqual(dep["governance"]["lifecycle"], "deprecated")


class WorkbenchServerSecurityAndApiTests(unittest.TestCase):
    def setUp(self) -> None:
        import serve_workbench as sw

        self.sw = sw
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.specimens_dir = self.root / "specimens"
        self.inbox_path = self.specimens_dir / "inbox.jsonl"
        self.specimens_dir.mkdir(parents=True)

        sdir = self.specimens_dir / "demo-site" / "capture" / "screens"
        sdir.mkdir(parents=True)
        (sdir / "1440-fold-1.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 20)
        (self.specimens_dir / "demo-site" / "capture" / "rendered.html").write_text("<script>alert(1)</script>", encoding="utf-8")
        (self.specimens_dir / "demo-site" / "capture" / "manifest.json").write_text(
            json.dumps({"schema_version": 1, "slug": "demo-site", "url": "https://demo.example/", "captured_at": "2026-12-21T00:00:00Z", "tool": "pw", "viewports": {}, "files": {"1440_fold_1": "screens/1440-fold-1.png"}}),
            encoding="utf-8",
        )
        store.init_curation("demo-site", "https://demo.example/", title="Demo Site", specimens_dir=self.specimens_dir, inbox_path=self.inbox_path)

        self.server = sw.WorkbenchServer(
            ("127.0.0.1", 0),
            sw.WorkbenchHandler,
            specimens_dir=self.specimens_dir,
            inbox_path=self.inbox_path,
        )
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def test_asset_security_headers_and_xss_block(self) -> None:
        with urlopen(f"{self.base}/specimen-asset/demo-site/capture/screens/1440-fold-1.png") as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")

        with self.assertRaises(HTTPError) as ctx:
            urlopen(f"{self.base}/specimen-asset/demo-site/capture/rendered.html")
        self.assertEqual(ctx.exception.code, 403)

        for bad in [
            "/specimen-asset/demo-site/../../etc/passwd",
            "/specimen-asset/demo-site/capture/screens/1440-fold-1.png%00.png",
        ]:
            with self.assertRaises(HTTPError) as ctx:
                urlopen(f"{self.base}{bad}")
            self.assertIn(ctx.exception.code, (400, 403, 404))

    def test_head_and_api_roundtrip(self) -> None:
        req = Request(f"{self.base}/", method="HEAD")
        with urlopen(req) as resp:
            self.assertEqual(resp.status, 200)

        with urlopen(f"{self.base}/api/state") as resp:
            state = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(state["stats"]["total_specimens"], 1)

        patch_req = Request(
            f"{self.base}/api/specimens/demo-site/curation",
            data=json.dumps({"human_notes": "clean layout"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="PATCH",
        )
        with urlopen(patch_req) as resp:
            updated = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(updated["human_notes"], "clean layout")
            self.assertIsNone(updated["curated_at"])


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
"""SSOT state engine for Specimen Explore Inbox, CaptureBundles, and Human Curation.

Zero external dependencies (Python 3.10+ stdlib only).
Supports PLAYBOOK_DATA_DIR env var to store mutable inbox/specimens outside a read-only skill tree.
Core invariants:
1. Machine capture/init NEVER overwrites existing human curation fields.
2. Writes are atomic (temp file + fsync + os.replace) and guarded by fcntl.flock.
3. Automated inbox status transitions are monotonic and never downgrade curated/skipped.
"""

from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import math
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA_ROOT = Path(os.environ["PLAYBOOK_DATA_DIR"]) if os.environ.get("PLAYBOOK_DATA_DIR") else (ROOT / "patterns")
SPECIMENS_DIR = DATA_ROOT / "specimens"
INBOX_PATH = SPECIMENS_DIR / "inbox.jsonl"
CATALOG_PATH = ROOT / "patterns" / "catalog.json"

VALID_INBOX_STATUS = {"pending", "capture_failed", "captured", "analyzed", "curated", "skipped"}
INBOX_STATUS_RANK = {"pending": 0, "capture_failed": 0, "captured": 1, "analyzed": 2, "curated": 3}
VALID_QUALITY_PROFILES = {"all-round", "structure-only", "visual-only", "unassessed"}
VALID_POOL_DECISIONS = {"in_pool", "archive_only", "anti_specimen", "discarded"}
VALID_LIFECYCLES = {"candidate", "verified", "canonical", "deprecated"}
LIFECYCLE_WEIGHT = {"canonical": 30.0, "verified": 20.0, "candidate": 10.0, "deprecated": -100.0}
COOLDOWN_HALF_LIFE_DAYS = 45.0
SLUG_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
INBOX_ID_RE = re.compile(r"^inq-[a-z0-9-]+$")
HTTP_URL_RE = re.compile(r"^https?://", re.I)


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


@contextlib.contextmanager
def file_lock(lock_path: Path) -> Iterator[None]:
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+b") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def normalize_url(url: str) -> str:
    u = url.strip()
    if not u:
        raise ValueError("URL cannot be empty")
    if not HTTP_URL_RE.match(u):
        u = "https://" + u
    parsed = urlparse(u)
    if not parsed.netloc:
        raise ValueError(f"Invalid URL: {url}")
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    port = parsed.port
    if (scheme == "http" and port == 80) or (scheme == "https" and port == 443):
        netloc = host
    elif port:
        netloc = f"{host}:{port}"
    else:
        netloc = host
    path = parsed.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    norm = f"{scheme}://{netloc}{path}"
    if parsed.query:
        norm += f"?{parsed.query}"
    return norm


def slugify_url(url: str) -> str:
    parsed = urlparse(normalize_url(url))
    host = parsed.netloc.lower().removeprefix("www.")
    path = parsed.path.strip("/")
    raw = f"{host}-{path}" if path else host
    slug = re.sub(r"[^a-z0-9]+", "-", raw.lower()).strip("-")
    slug = re.sub(r"-+", "-", slug)[:60].strip("-")
    return slug or "specimen"


def make_inbox_id(url: str) -> str:
    digest = hashlib.sha1(normalize_url(url).encode("utf-8")).hexdigest()[:8]
    return f"inq-{digest}"


def _inbox_lock(path: Path) -> Path:
    return path.parent / f".{path.name}.lock"


def load_inbox(path: Path = INBOX_PATH, *, strict: bool = True) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    items: list[dict[str, Any]] = []
    for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        text = line.strip()
        if not text:
            continue
        try:
            obj = json.loads(text)
            if not isinstance(obj, dict):
                raise ValueError("expected JSON object")
            items.append(obj)
        except (json.JSONDecodeError, ValueError) as exc:
            if strict:
                raise ValueError(f"{path}:{lineno}: invalid JSON: {exc}") from exc
    return items


def save_inbox(items: list[dict[str, Any]], path: Path = INBOX_PATH) -> None:
    lines = [json.dumps(item, ensure_ascii=False) for item in items]
    atomic_write_text(path, ("\n".join(lines) + "\n") if lines else "")


def lookup_inbox(target: str, path: Path = INBOX_PATH) -> dict[str, Any] | None:
    norm_target = None
    if HTTP_URL_RE.match(target.strip()):
        try:
            norm_target = normalize_url(target)
        except ValueError:
            norm_target = None
    for item in load_inbox(path, strict=False):
        if item.get("id") == target or item.get("slug") == target:
            return item
        if norm_target is not None:
            try:
                if normalize_url(item.get("url", "")) == norm_target:
                    return item
            except ValueError:
                pass
    return None


def add_inbox_item(
    url: str,
    *,
    focus: str = "",
    note: str = "",
    slug: str = "",
    path: Path = INBOX_PATH,
) -> dict[str, Any]:
    norm = normalize_url(url)
    with file_lock(_inbox_lock(path)):
        items = load_inbox(path)
        now = utc_now()
        for item in items:
            if normalize_url(item["url"]) == norm:
                changed = False
                if focus.strip() and focus.strip() != item.get("focus", ""):
                    item["focus"] = focus.strip()
                    changed = True
                if note.strip() and note.strip() != item.get("note", ""):
                    item["note"] = note.strip()
                    changed = True
                if changed:
                    item["updated_at"] = now
                    save_inbox(items, path)
                return item

        final_slug = slug.strip().lower() if slug.strip() else slugify_url(norm)
        if not SLUG_RE.match(final_slug):
            raise ValueError(f"Invalid slug '{final_slug}': must be kebab-case")
        existing_slugs = {i["slug"] for i in items}
        if final_slug in existing_slugs:
            final_slug = f"{final_slug}-{make_inbox_id(norm)[-4:]}"

        record = {
            "id": make_inbox_id(norm),
            "url": norm,
            "slug": final_slug,
            "focus": focus.strip(),
            "note": note.strip(),
            "status": "pending",
            "capture_error": None,
            "created_at": now,
            "updated_at": now,
        }
        items.append(record)
        save_inbox(items, path)
        return record


def edit_inbox_item(
    target: str,
    *,
    url: str | None = None,
    focus: str | None = None,
    note: str | None = None,
    status: str | None = None,
    path: Path = INBOX_PATH,
) -> dict[str, Any]:
    with file_lock(_inbox_lock(path)):
        items = load_inbox(path)
        for item in items:
            if item.get("id") == target or item.get("slug") == target:
                if url is not None:
                    item["url"] = normalize_url(url)
                if focus is not None:
                    item["focus"] = focus.strip()
                if note is not None:
                    item["note"] = note.strip()
                if status is not None:
                    if status not in VALID_INBOX_STATUS:
                        raise ValueError(f"Invalid inbox status '{status}'")
                    item["status"] = status
                    if status == "pending":
                        item["capture_error"] = None
                item["updated_at"] = utc_now()
                save_inbox(items, path)
                return item
    raise KeyError(f"Inbox item not found: {target}")


def delete_inbox_item(target: str, path: Path = INBOX_PATH) -> dict[str, Any]:
    with file_lock(_inbox_lock(path)):
        items = load_inbox(path)
        for idx, item in enumerate(items):
            if item.get("id") == target or item.get("slug") == target:
                removed = items.pop(idx)
                save_inbox(items, path)
                return removed
    raise KeyError(f"Inbox item not found: {target}")


def fail_inbox_item(target: str, reason: str, path: Path = INBOX_PATH) -> dict[str, Any]:
    norm_target = None
    if HTTP_URL_RE.match(target.strip()):
        try:
            norm_target = normalize_url(target)
        except ValueError:
            norm_target = None
    with file_lock(_inbox_lock(path)):
        items = load_inbox(path)
        for item in items:
            matched = (
                item.get("id") == target
                or item.get("slug") == target
                or (norm_target is not None and normalize_url(item.get("url", "")) == norm_target)
            )
            if not matched:
                continue
            if item.get("status") in ("curated", "skipped", "analyzed", "captured"):
                return item
            prev = item.get("capture_error") or {}
            now = utc_now()
            item["status"] = "capture_failed"
            item["capture_error"] = {
                "message": reason.strip()[:300] or "capture failed",
                "attempts": int(prev.get("attempts", 0)) + 1,
                "last_attempt_at": now,
            }
            item["updated_at"] = now
            save_inbox(items, path)
            return item
    raise KeyError(f"Inbox item not found: {target}")


def update_inbox_status(
    slug_or_id: str,
    status: str,
    path: Path = INBOX_PATH,
    *,
    force: bool = False,
) -> dict[str, Any]:
    if status not in VALID_INBOX_STATUS:
        raise ValueError(f"Invalid inbox status '{status}'")
    norm_target = None
    if HTTP_URL_RE.match(slug_or_id.strip()):
        try:
            norm_target = normalize_url(slug_or_id)
        except ValueError:
            norm_target = None

    with file_lock(_inbox_lock(path)):
        items = load_inbox(path)
        for item in items:
            matched = (
                item.get("id") == slug_or_id
                or item.get("slug") == slug_or_id
                or (norm_target is not None and normalize_url(item.get("url", "")) == norm_target)
            )
            if not matched:
                continue
            current = item.get("status", "pending")
            if not force:
                if current in ("curated", "skipped") and status != current:
                    return item
                if (
                    current in INBOX_STATUS_RANK
                    and status in INBOX_STATUS_RANK
                    and INBOX_STATUS_RANK[status] < INBOX_STATUS_RANK[current]
                ):
                    return item
            if current != status:
                item["status"] = status
                if status in ("pending", "captured", "analyzed", "curated"):
                    item["capture_error"] = None
                item["updated_at"] = utc_now()
                save_inbox(items, path)
            return item
    raise KeyError(f"Inbox item not found: {slug_or_id}")


def _validate_slug(slug: str) -> str:
    if not isinstance(slug, str) or not SLUG_RE.match(slug):
        raise ValueError(f"Invalid slug '{slug}': must match {SLUG_RE.pattern}")
    return slug


def curation_path(slug: str, specimens_dir: Path = SPECIMENS_DIR) -> Path:
    _validate_slug(slug)
    return specimens_dir / slug / "curation.json"


def _curation_lock(cpath: Path) -> Path:
    return cpath.parent / ".curation.lock"


def _clean_pattern_ids(mapped_patterns: list[str] | None) -> list[str]:
    clean = [p.strip() for p in (mapped_patterns or []) if p.strip()]
    for pid in clean:
        if not SLUG_RE.match(pid):
            raise ValueError(f"Invalid mapped pattern id '{pid}'")
    return list(dict.fromkeys(clean))


def init_curation(
    slug: str,
    url: str,
    *,
    title: str = "",
    quality_profile: str = "unassessed",
    mapped_patterns: list[str] | None = None,
    discovery_focus: str = "",
    discovery_note: str = "",
    teardown_captured_at: str | None = None,
    specimens_dir: Path = SPECIMENS_DIR,
    inbox_path: Path = INBOX_PATH,
) -> dict[str, Any]:
    """Initialize curation.json for a specimen.

    CRITICAL INVARIANT: If curation.json already exists, human governance fields
    (pool_decision, lifecycle, human_tags, human_notes, allow_as_explore_ref, usage, curated_at)
    are NEVER overwritten.
    """
    _validate_slug(slug)
    if quality_profile not in VALID_QUALITY_PROFILES:
        raise ValueError(f"Invalid quality_profile '{quality_profile}'")
    clean_patterns = _clean_pattern_ids(mapped_patterns)
    norm = normalize_url(url)

    # Auto-inherit discovery_context from inbox.jsonl if not explicitly provided
    if not discovery_focus and not discovery_note and inbox_path.exists():
        inbox_item = lookup_inbox(slug, inbox_path) or lookup_inbox(norm, inbox_path)
        if inbox_item:
            discovery_focus = str(inbox_item.get("focus") or "").strip()
            discovery_note = str(inbox_item.get("note") or "").strip()

    cpath = curation_path(slug, specimens_dir)
    cpath.parent.mkdir(parents=True, exist_ok=True)
    now = utc_now()

    with file_lock(_curation_lock(cpath)):
        if cpath.exists():
            existing = json.loads(cpath.read_text(encoding="utf-8"))
            changed = False
            if not existing.get("url"):
                existing["url"] = norm
                changed = True
            if title.strip() and not existing.get("title"):
                existing["title"] = title.strip()
                changed = True
            if (discovery_focus or discovery_note) and not existing.get("discovery_context"):
                existing["discovery_context"] = {"focus": discovery_focus, "note": discovery_note}
                changed = True
            if quality_profile != "unassessed" and existing.get("quality_profile") in (None, "", "unassessed"):
                existing["quality_profile"] = quality_profile
                changed = True
            if clean_patterns:
                merged = list(dict.fromkeys([*(existing.get("mapped_patterns") or []), *clean_patterns]))
                if merged != existing.get("mapped_patterns"):
                    existing["mapped_patterns"] = merged
                    changed = True
            if teardown_captured_at:
                if existing.get("teardown_captured_at") != teardown_captured_at:
                    existing["teardown_captured_at"] = teardown_captured_at
                    changed = True
            if changed:
                existing["updated_at"] = now
                atomic_write_text(cpath, json.dumps(existing, indent=2, ensure_ascii=False) + "\n")
            return existing

        record = {
            "schema_version": 1,
            "slug": slug,
            "url": norm,
            "title": title.strip(),
            "discovery_context": {"focus": discovery_focus, "note": discovery_note},
            "quality_profile": quality_profile,
            "pool_decision": "archive_only",
            "lifecycle": "candidate",
            "allow_as_explore_ref": False,
            "human_tags": [],
            "human_notes": "",
            "mapped_patterns": clean_patterns,
            "usage": {"use_count": 0, "last_used_at": None},
            "teardown_captured_at": teardown_captured_at,
            "curated_at": None,
            "updated_at": now,
        }
        atomic_write_text(cpath, json.dumps(record, indent=2, ensure_ascii=False) + "\n")
        return record


def update_curation(
    slug: str,
    *,
    pool_decision: str | None = None,
    lifecycle: str | None = None,
    quality_profile: str | None = None,
    allow_as_explore_ref: bool | None = None,
    human_tags: list[str] | None = None,
    human_notes: str | None = None,
    mapped_patterns: list[str] | None = None,
    title: str | None = None,
    specimens_dir: Path = SPECIMENS_DIR,
    inbox_path: Path = INBOX_PATH,
) -> dict[str, Any]:
    cpath = curation_path(slug, specimens_dir)
    with file_lock(_curation_lock(cpath)):
        if not cpath.exists():
            raise FileNotFoundError(f"curation.json not found for '{slug}'")
        record = json.loads(cpath.read_text(encoding="utf-8"))
        now = utc_now()

        if pool_decision is not None:
            if pool_decision not in VALID_POOL_DECISIONS:
                raise ValueError(f"Invalid pool_decision '{pool_decision}'")
            record["pool_decision"] = pool_decision
            record["curated_at"] = now
        if lifecycle is not None:
            if lifecycle not in VALID_LIFECYCLES:
                raise ValueError(f"Invalid lifecycle '{lifecycle}'")
            record["lifecycle"] = lifecycle
        if quality_profile is not None:
            if quality_profile not in VALID_QUALITY_PROFILES:
                raise ValueError(f"Invalid quality_profile '{quality_profile}'")
            record["quality_profile"] = quality_profile
        if allow_as_explore_ref is not None:
            record["allow_as_explore_ref"] = bool(allow_as_explore_ref)
        if human_tags is not None:
            record["human_tags"] = list(dict.fromkeys(t.strip() for t in human_tags if t.strip()))
        if human_notes is not None:
            record["human_notes"] = human_notes
        if mapped_patterns is not None:
            record["mapped_patterns"] = _clean_pattern_ids(mapped_patterns)
        if title is not None:
            record["title"] = title.strip()

        record["updated_at"] = now
        atomic_write_text(cpath, json.dumps(record, indent=2, ensure_ascii=False) + "\n")

    if pool_decision is not None and inbox_path.exists():
        target_status = "skipped" if pool_decision == "discarded" else "curated"
        try:
            update_inbox_status(slug, target_status, inbox_path, force=True)
        except KeyError:
            pass
    return record


def record_usage(slug: str, specimens_dir: Path = SPECIMENS_DIR) -> dict[str, Any]:
    cpath = curation_path(slug, specimens_dir)
    with file_lock(_curation_lock(cpath)):
        if not cpath.exists():
            raise FileNotFoundError(f"curation.json not found for '{slug}'")
        record = json.loads(cpath.read_text(encoding="utf-8"))
        now = utc_now()
        usage = record.setdefault("usage", {"use_count": 0, "last_used_at": None})
        usage["use_count"] = int(usage.get("use_count", 0)) + 1
        usage["last_used_at"] = now
        record["updated_at"] = now
        atomic_write_text(cpath, json.dumps(record, indent=2, ensure_ascii=False) + "\n")
        return record


def _safe_load_json(path: Path) -> tuple[dict[str, Any] | None, str | None]:
    if not path.exists():
        return None, None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return None, f"{path.name}: expected JSON object"
        return data, None
    except (json.JSONDecodeError, OSError) as exc:
        return None, f"{path.name}: {exc}"


def extract_teardown_summary(teardown_path: Path) -> dict[str, Any]:
    """Extract a compact digest (takeaways, anti-cargo-cult, suggested tags) from teardown.md."""
    if not teardown_path.exists():
        return {"takeaways": [], "anti_cargo_cult": [], "suggested_tags": []}
    text = teardown_path.read_text(encoding="utf-8", errors="replace")
    takeaways: list[str] = []
    anti_rules: list[str] = []
    suggested_tags: list[str] = []
    section = ""
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if line.startswith("## "):
            section = line[3:].lower()
            continue
        if not line.startswith("- ") and not line.startswith("* "):
            continue
        bullet = re.sub(r"\*\*([^*]+)\*\*", r"\1", line[2:]).strip()
        if not bullet or bullet.endswith((":", "：")):
            continue
        if "anti-cargo-cult" in section or "翻车" in section or "禁用" in section:
            if len(anti_rules) < 3:
                anti_rules.append(bullet[:160])
        elif "5 秒" in section or "核心问题" in section or "静态" in section:
            if len(takeaways) < 3:
                takeaways.append(bullet[:160])
        elif "标签" in section or "tag" in section:
            for m in re.findall(r"`([^`]+)`", line):
                if m not in suggested_tags:
                    suggested_tags.append(m)
    return {
        "takeaways": takeaways,
        "anti_cargo_cult": anti_rules,
        "suggested_tags": suggested_tags[:8],
    }


def load_specimen_summary(slug: str, specimens_dir: Path = SPECIMENS_DIR) -> dict[str, Any]:
    _validate_slug(slug)
    sdir = specimens_dir / slug
    cpath = sdir / "curation.json"
    mpath = sdir / "capture" / "manifest.json"
    tpath = sdir / "teardown.md"
    curation, cur_err = _safe_load_json(cpath)
    manifest, man_err = _safe_load_json(mpath)
    parse_errors = [e for e in (cur_err, man_err) if e]
    cap_at = (manifest or {}).get("captured_at")
    td_at = (curation or {}).get("teardown_captured_at")
    teardown_stale = bool(tpath.exists() and cap_at and td_at and str(cap_at) > str(td_at))
    return {
        "slug": slug,
        "url": (curation or {}).get("url") or (manifest or {}).get("url", ""),
        "title": (curation or {}).get("title") or (manifest or {}).get("title") or slug,
        "has_capture": mpath.exists(),
        "has_teardown": tpath.exists(),
        "has_curation": cpath.exists(),
        "teardown_stale": teardown_stale,
        "teardown_summary": extract_teardown_summary(tpath),
        "curation": curation,
        "manifest": manifest,
        "parse_errors": parse_errors,
    }


def _load_catalog_index(catalog_path: Path = CATALOG_PATH) -> dict[str, dict[str, Any]]:
    if not catalog_path.exists():
        return {}
    try:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
        return {p["id"]: p for p in data.get("patterns", []) if isinstance(p, dict) and "id" in p}
    except (json.JSONDecodeError, OSError):
        return {}


def list_specimens(
    *,
    specimens_dir: Path = SPECIMENS_DIR,
    pool: str | None = None,
    tag: str | None = None,
    lifecycle: str | None = None,
    quality_profile: str | None = None,
    pattern: str | None = None,
    stage: str | None = None,
    catalog_path: Path = CATALOG_PATH,
) -> list[dict[str, Any]]:
    if not specimens_dir.exists():
        return []
    cat_index = _load_catalog_index(catalog_path) if stage else {}
    results: list[dict[str, Any]] = []
    for child in sorted(specimens_dir.iterdir()):
        if not child.is_dir() or child.name in {"assets", "__pycache__"} or child.name.startswith("."):
            continue
        if not SLUG_RE.match(child.name):
            continue
        if not ((child / "curation.json").exists() or (child / "capture" / "manifest.json").exists() or (child / "teardown.md").exists()):
            continue
        summary = load_specimen_summary(child.name, specimens_dir)
        cur = summary["curation"] or {}
        if pool and cur.get("pool_decision") != pool:
            continue
        if lifecycle and cur.get("lifecycle") != lifecycle:
            continue
        if quality_profile and cur.get("quality_profile") != quality_profile:
            continue
        if tag and tag.lower() not in [t.lower() for t in (cur.get("human_tags") or [])]:
            continue
        mapped = cur.get("mapped_patterns") or []
        if pattern and pattern not in mapped:
            continue
        if stage:
            served = set()
            for pid in mapped:
                served.update((cat_index.get(pid) or {}).get("serves_stage") or [])
            if stage not in served:
                continue
        results.append(summary)
    return results


def _cooldown_penalty(use_count: int, last_used_at: str | None, now: datetime) -> float:
    if use_count <= 0:
        return 0.0
    last_dt = _parse_iso(last_used_at)
    if last_dt is None:
        recency = 1.0
    else:
        age_days = max(0.0, (now - last_dt).total_seconds() / 86400.0)
        recency = math.exp(-age_days * math.log(2) / COOLDOWN_HALF_LIFE_DAYS)
    return min(use_count, 5) * 2.0 + min(use_count, 4) * 10.0 * recency


def _jitter(slug: str, seed: str) -> float:
    if not seed:
        return 0.0
    digest = hashlib.sha1(f"{seed}:{slug}".encode("utf-8")).hexdigest()[:8]
    return (int(digest, 16) / 0xFFFFFFFF) * 6.0


def roll_specimens(
    *,
    count: int = 3,
    pool: str = "in_pool",
    tag: str | None = None,
    quality_profile: str | None = None,
    pattern: str | None = None,
    stage: str | None = None,
    exclude: set[str] | None = None,
    seed: str = "",
    specimens_dir: Path = SPECIMENS_DIR,
    catalog_path: Path = CATALOG_PATH,
) -> list[dict[str, Any]]:
    """Anti-convergence roll honoring pool_decision, time-decayed cooldown, and optional stage/pattern filter.

    Read-only: does NOT increment usage count. Call record_usage(slug) after adopting.
    """
    exclude = exclude or set()
    candidates = list_specimens(
        specimens_dir=specimens_dir,
        pool=pool,
        tag=tag,
        quality_profile=quality_profile,
        pattern=pattern,
        stage=stage,
        catalog_path=catalog_path,
    )
    filtered = []
    for item in candidates:
        if item["slug"] in exclude:
            continue
        cur = item["curation"] or {}
        if cur.get("lifecycle") == "deprecated":
            continue
        filtered.append(item)

    now = datetime.now(timezone.utc)
    effective_seed = seed or now.strftime("%Y-%m-%d")

    def score(item: dict[str, Any]) -> tuple[float, str]:
        cur = item["curation"] or {}
        lc_score = LIFECYCLE_WEIGHT.get(cur.get("lifecycle", "candidate"), 0.0)
        usage = cur.get("usage") or {}
        pen = _cooldown_penalty(int(usage.get("use_count", 0)), usage.get("last_used_at"), now)
        return (lc_score - pen + _jitter(item["slug"], effective_seed), item["slug"])

    ranked = sorted(filtered, key=lambda x: (-score(x)[0], score(x)[1]))
    return ranked[:count]


def format_stage3_brief(item: dict[str, Any], specimens_dir: Path = SPECIMENS_DIR) -> dict[str, Any]:
    """Compact token-safe digest for Stage 3 visual-director consumption."""
    slug = item["slug"]
    cur = item.get("curation") or {}
    man = item.get("manifest") or {}
    files = man.get("files") or {}
    fold1 = files.get("1440_fold_1")
    return {
        "slug": slug,
        "title": item.get("title", slug),
        "url": item.get("url", ""),
        "pool_decision": cur.get("pool_decision"),
        "lifecycle": cur.get("lifecycle"),
        "quality_profile": cur.get("quality_profile"),
        "human_notes": cur.get("human_notes", ""),
        "human_tags": cur.get("human_tags") or [],
        "discovery_context": cur.get("discovery_context") or {},
        "mapped_patterns": cur.get("mapped_patterns") or [],
        "allow_as_explore_ref": bool(cur.get("allow_as_explore_ref", False)),
        "teardown_stale": bool(item.get("teardown_stale", False)),
        "teardown_summary": item.get("teardown_summary") or {},
        "teardown_path": str(specimens_dir / slug / "teardown.md") if item.get("has_teardown") else None,
        "fold_1_path": str(specimens_dir / slug / "capture" / fold1) if fold1 else None,
    }


def validate_all(
    specimens_dir: Path = SPECIMENS_DIR,
    inbox_path: Path = INBOX_PATH,
    catalog_path: Path = CATALOG_PATH,
) -> list[str]:
    errors: list[str] = []
    cat_index = _load_catalog_index(catalog_path)
    catalog_ids = set(cat_index.keys()) if cat_index else None

    if inbox_path.exists():
        try:
            items = load_inbox(inbox_path, strict=True)
            seen_ids: set[str] = set()
            seen_slugs: set[str] = set()
            for item in items:
                iid = item.get("id", "<missing>")
                if not isinstance(iid, str) or not INBOX_ID_RE.match(iid):
                    errors.append(f"inbox {iid}: invalid id format")
                if iid in seen_ids:
                    errors.append(f"inbox duplicate id: {iid}")
                seen_ids.add(str(iid))
                slug = item.get("slug", "")
                if not isinstance(slug, str) or not SLUG_RE.match(slug):
                    errors.append(f"inbox {iid}: invalid slug '{slug}'")
                elif slug in seen_slugs:
                    errors.append(f"inbox duplicate slug: {slug}")
                else:
                    seen_slugs.add(slug)
                url = item.get("url", "")
                if not isinstance(url, str) or not HTTP_URL_RE.match(url):
                    errors.append(f"inbox {iid}: invalid url '{url}'")
                if item.get("status") not in VALID_INBOX_STATUS:
                    errors.append(f"inbox {iid}: invalid status '{item.get('status')}'")
                for ts_key in ("created_at", "updated_at"):
                    if not isinstance(item.get(ts_key), str) or len(item[ts_key]) < 10:
                        errors.append(f"inbox {iid}: missing or invalid {ts_key}")
        except ValueError as exc:
            errors.append(str(exc))

    if specimens_dir.exists():
        for child in sorted(specimens_dir.iterdir()):
            if not child.is_dir() or child.name in {"assets", "__pycache__"} or child.name.startswith("."):
                continue
            cpath = child / "curation.json"
            mpath = child / "capture" / "manifest.json"
            if not cpath.exists() and not mpath.exists():
                continue
            if not SLUG_RE.match(child.name):
                errors.append(f"specimen dir '{child.name}': invalid kebab-case slug")
            if cpath.exists():
                cur, err = _safe_load_json(cpath)
                if err or cur is None:
                    errors.append(f"{child.name}/curation.json: {err or 'invalid JSON'}")
                else:
                    if cur.get("schema_version") != 1:
                        errors.append(f"{child.name}/curation.json: schema_version must be 1")
                    if cur.get("slug") != child.name:
                        errors.append(f"{child.name}/curation.json: slug mismatch")
                    url = cur.get("url", "")
                    if not isinstance(url, str) or not HTTP_URL_RE.match(url):
                        errors.append(f"{child.name}/curation.json: invalid url '{url}'")
                    if cur.get("pool_decision") not in VALID_POOL_DECISIONS:
                        errors.append(f"{child.name}/curation.json: invalid pool_decision")
                    if cur.get("lifecycle") not in VALID_LIFECYCLES:
                        errors.append(f"{child.name}/curation.json: invalid lifecycle")
                    if cur.get("quality_profile") not in VALID_QUALITY_PROFILES:
                        errors.append(f"{child.name}/curation.json: invalid quality_profile")
                    if not isinstance(cur.get("allow_as_explore_ref"), bool):
                        errors.append(f"{child.name}/curation.json: allow_as_explore_ref must be boolean")
                    if not isinstance(cur.get("human_tags"), list) or not all(isinstance(t, str) and t.strip() for t in cur["human_tags"]):
                        errors.append(f"{child.name}/curation.json: human_tags must be list of non-empty strings")
                    if not isinstance(cur.get("human_notes"), str):
                        errors.append(f"{child.name}/curation.json: human_notes must be string")
                    mp = cur.get("mapped_patterns")
                    if not isinstance(mp, list) or not all(isinstance(p, str) and SLUG_RE.match(p) for p in mp):
                        errors.append(f"{child.name}/curation.json: mapped_patterns must be list of kebab-case ids")
                    elif catalog_ids is not None:
                        unknown = [p for p in mp if p not in catalog_ids]
                        if unknown:
                            errors.append(f"{child.name}/curation.json: unknown mapped_patterns {unknown}")
                    usage = cur.get("usage")
                    uc = usage.get("use_count") if isinstance(usage, dict) else None
                    if not isinstance(usage, dict) or isinstance(uc, bool) or not isinstance(uc, int) or uc < 0:
                        errors.append(f"{child.name}/curation.json: usage.use_count must be non-negative int")
                    if not isinstance(cur.get("updated_at"), str) or len(cur["updated_at"]) < 10:
                        errors.append(f"{child.name}/curation.json: missing or invalid updated_at")
            if mpath.exists():
                man, err = _safe_load_json(mpath)
                if err or man is None:
                    errors.append(f"{child.name}/capture/manifest.json: {err or 'invalid JSON'}")
                else:
                    if man.get("schema_version") != 1:
                        errors.append(f"{child.name}/capture/manifest.json: schema_version must be 1")
                    for req_key in ("slug", "url", "captured_at", "tool", "viewports", "files"):
                        if req_key not in man:
                            errors.append(f"{child.name}/capture/manifest.json: missing required key '{req_key}'")
                    for rel in (man.get("files") or {}).values():
                        if isinstance(rel, str) and rel and not (child / "capture" / rel).exists():
                            errors.append(f"{child.name}/capture: missing declared file '{rel}'")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Specimen Explore Inbox & Human Curation SSOT store (atomic + locked)."
    )
    sub = parser.add_subparsers(dest="group", required=True)

    p_inbox = sub.add_parser("inbox", help="Manage 待探索收件箱 (inbox.jsonl)")
    in_sub = p_inbox.add_subparsers(dest="action", required=True)
    p_in_add = in_sub.add_parser("add", help="Add or update a URL in inbox.jsonl (idempotent)")
    p_in_add.add_argument("url", help="Target website URL (https:// assumed if omitted)")
    p_in_add.add_argument("--focus", default="", help="Sections or traits to inspect")
    p_in_add.add_argument("--note", default="", help="One-line curator intuition")
    p_in_add.add_argument("--slug", default="", help="Optional kebab-case slug (auto-derived if omitted)")

    p_in_list = in_sub.add_parser("list", help="List inbox items")
    p_in_list.add_argument("--status", choices=sorted(VALID_INBOX_STATUS), help="Filter by status")
    p_in_list.add_argument("--json", action="store_true", help="Print JSON array")

    p_in_lookup = in_sub.add_parser("lookup", help="Lookup an inbox item by id, slug, or URL")
    p_in_lookup.add_argument("target", help="Inbox item ID, slug, or URL")

    p_in_st = in_sub.add_parser("status", help="Advance inbox status (monotonic by default; --force to override)")
    p_in_st.add_argument("target", help="Inbox item ID (inq-...), kebab-case slug, or URL")
    p_in_st.add_argument("status", choices=sorted(VALID_INBOX_STATUS), help="Target status")
    p_in_st.add_argument("--force", action="store_true", help="Allow downgrading curated/skipped status")

    p_in_fail = in_sub.add_parser("fail", help="Mark a pending inbox item as capture_failed with error metadata")
    p_in_fail.add_argument("target", help="Inbox item ID (inq-...), kebab-case slug, or URL")
    p_in_fail.add_argument("--reason", required=True, help="Failure reason (e.g. timeout, blocked)")

    p_in_del = in_sub.add_parser("delete", help="Delete an inbox item by id or slug")
    p_in_del.add_argument("target", help="Inbox item ID or slug")

    p_spec = sub.add_parser("specimen", help="Manage captured specimens, human curation, and anti-convergence rolls")
    sp_sub = p_spec.add_subparsers(dest="action", required=True)
    p_sp_init = sp_sub.add_parser("init", help="Safely initialize curation.json (NEVER overwrites human curation)")
    p_sp_init.add_argument("slug", help="Specimen kebab-case slug")
    p_sp_init.add_argument("--url", required=True, help="Specimen URL")
    p_sp_init.add_argument("--title", default="", help="Page title (only fills empty title)")
    p_sp_init.add_argument("--quality-profile", default="unassessed", choices=sorted(VALID_QUALITY_PROFILES))
    p_sp_init.add_argument("--patterns", default="", help="Comma-separated mapped pattern IDs")
    p_sp_init.add_argument("--teardown-captured-at", default=None, help="Record manifest.captured_at that teardown.md analyzed")

    p_sp_cur = sp_sub.add_parser("curate", help="Update human curation fields for a specimen")
    p_sp_cur.add_argument("slug", help="Specimen kebab-case slug")
    p_sp_cur.add_argument("--pool", choices=sorted(VALID_POOL_DECISIONS))
    p_sp_cur.add_argument("--lifecycle", choices=sorted(VALID_LIFECYCLES))
    p_sp_cur.add_argument("--quality-profile", choices=sorted(VALID_QUALITY_PROFILES))
    p_sp_cur.add_argument("--tags", help="Comma-separated human tags")
    p_sp_cur.add_argument("--notes", help="Human notes/comments")
    p_sp_cur.add_argument("--allow-ref", choices=["true", "false"])
    p_sp_cur.add_argument("--patterns", help="Comma-separated mapped pattern IDs")

    p_sp_list = sp_sub.add_parser("list", help="List specimens with optional filters")
    p_sp_list.add_argument("--pool", choices=sorted(VALID_POOL_DECISIONS))
    p_sp_list.add_argument("--tag")
    p_sp_list.add_argument("--lifecycle", choices=sorted(VALID_LIFECYCLES))
    p_sp_list.add_argument("--quality-profile", choices=sorted(VALID_QUALITY_PROFILES))
    p_sp_list.add_argument("--pattern", help="Filter by mapped pattern ID")
    p_sp_list.add_argument("--stage", help="Filter by persuasion stage (via mapped_patterns -> catalog.json)")
    p_sp_list.add_argument("--json", action="store_true")

    p_sp_roll = sp_sub.add_parser("roll", help="Anti-convergence roll from curated pool (read-only; call 'specimen use' after adopting)")
    p_sp_roll.add_argument("--count", type=int, default=3, help="Max specimens to return (default: %(default)s)")
    p_sp_roll.add_argument("--pool", default="in_pool", choices=sorted(VALID_POOL_DECISIONS), help="Pool (default: %(default)s)")
    p_sp_roll.add_argument("--tag")
    p_sp_roll.add_argument("--quality-profile", choices=sorted(VALID_QUALITY_PROFILES))
    p_sp_roll.add_argument("--pattern", help="Filter by mapped pattern ID")
    p_sp_roll.add_argument("--stage", help="Filter by persuasion stage (e.g. Orient, Contrast, Prove)")
    p_sp_roll.add_argument("--exclude", default="", help="Comma-separated slugs to exclude")
    p_sp_roll.add_argument("--seed", default="", help="Optional jitter seed (default: today's UTC date)")
    p_sp_roll.add_argument("--brief", action="store_true", help="Return compact Stage-3-ready digest (human_notes + teardown_summary + fold_1_path)")
    p_sp_roll.add_argument("--json", action="store_true")

    p_sp_use = sp_sub.add_parser("use", help="Increment usage.use_count for cooldown decay after adopting a specimen")
    p_sp_use.add_argument("slug", help="Specimen kebab-case slug")

    sub.add_parser("validate", help="Validate inbox.jsonl, curation.json, manifest.json, and catalog pattern refs")

    args = parser.parse_args()
    if args.group == "inbox":
        if args.action == "add":
            print(json.dumps(add_inbox_item(args.url, focus=args.focus, note=args.note, slug=args.slug), ensure_ascii=False))
            return 0
        if args.action == "list":
            items = load_inbox()
            if args.status:
                items = [i for i in items if i.get("status") == args.status]
            if args.json:
                print(json.dumps(items, indent=2, ensure_ascii=False))
            else:
                for i in items:
                    err = f" | err={i['capture_error']['message']}" if i.get("capture_error") else ""
                    print(f"[{i['status']}] {i['slug']} | {i['url']} | focus={i.get('focus','')} | {i.get('note','')}{err}")
            return 0
        if args.action == "lookup":
            found = lookup_inbox(args.target)
            if not found:
                return 1
            print(json.dumps(found, ensure_ascii=False))
            return 0
        if args.action == "status":
            print(json.dumps(update_inbox_status(args.target, args.status, force=args.force), ensure_ascii=False))
            return 0
        if args.action == "fail":
            print(json.dumps(fail_inbox_item(args.target, args.reason), ensure_ascii=False))
            return 0
        if args.action == "delete":
            print(json.dumps(delete_inbox_item(args.target), ensure_ascii=False))
            return 0

    if args.group == "specimen":
        if args.action == "init":
            pats = [x.strip() for x in args.patterns.split(",") if x.strip()]
            rec = init_curation(
                args.slug,
                args.url,
                title=args.title,
                quality_profile=args.quality_profile,
                mapped_patterns=pats,
                teardown_captured_at=args.teardown_captured_at,
            )
            print(json.dumps(rec, indent=2, ensure_ascii=False))
            return 0
        if args.action == "curate":
            rec = update_curation(
                args.slug,
                pool_decision=args.pool,
                lifecycle=args.lifecycle,
                quality_profile=args.quality_profile,
                allow_as_explore_ref=(args.allow_ref == "true") if args.allow_ref is not None else None,
                human_tags=[x.strip() for x in args.tags.split(",")] if args.tags is not None else None,
                human_notes=args.notes,
                mapped_patterns=[x.strip() for x in args.patterns.split(",")] if args.patterns is not None else None,
            )
            print(json.dumps(rec, indent=2, ensure_ascii=False))
            return 0
        if args.action == "list":
            items = list_specimens(
                pool=args.pool,
                tag=args.tag,
                lifecycle=args.lifecycle,
                quality_profile=args.quality_profile,
                pattern=args.pattern,
                stage=args.stage,
            )
            if args.json:
                print(json.dumps(items, indent=2, ensure_ascii=False))
            else:
                for it in items:
                    cur = it["curation"] or {}
                    print(f"[{cur.get('pool_decision','?')}/{cur.get('lifecycle','?')}] {it['slug']} | tags={cur.get('human_tags',[])} | {it['url']}")
            return 0
        if args.action == "roll":
            excl = {x.strip() for x in args.exclude.split(",") if x.strip()}
            items = roll_specimens(
                count=args.count,
                pool=args.pool,
                tag=args.tag,
                quality_profile=args.quality_profile,
                pattern=args.pattern,
                stage=args.stage,
                exclude=excl,
                seed=args.seed,
            )
            if args.brief:
                briefs = [format_stage3_brief(it) for it in items]
                if args.json:
                    print(json.dumps(briefs, indent=2, ensure_ascii=False))
                else:
                    for b in briefs:
                        print(f"=== {b['slug']} ({b['quality_profile']}/{b['lifecycle']}) — {b['url']}")
                        if b["human_notes"]:
                            print(f"  Human Notes: {b['human_notes']}")
                        if b["mapped_patterns"]:
                            print(f"  Patterns:    {', '.join(b['mapped_patterns'])}")
                        for tk in (b["teardown_summary"].get("takeaways") or []):
                            print(f"  Takeaway:    {tk}")
                        if b["teardown_path"]:
                            print(f"  Teardown:    {b['teardown_path']}")
                return 0
            if args.json:
                print(json.dumps(items, indent=2, ensure_ascii=False))
            else:
                for it in items:
                    cur = it["curation"] or {}
                    print(f"{it['slug']} ({cur.get('lifecycle')}, uses={(cur.get('usage') or {}).get('use_count',0)}) | {it['url']} | notes={cur.get('human_notes','')}")
            return 0
        if args.action == "use":
            print(json.dumps(record_usage(args.slug), indent=2, ensure_ascii=False))
            return 0

    if args.group == "validate":
        errs = validate_all()
        if errs:
            print(f"FAIL: {len(errs)} specimen store error(s)", file=sys.stderr)
            for e in errs:
                print(f"  - {e}", file=sys.stderr)
            return 1
        specs = list_specimens()
        inb = load_inbox()
        print(f"OK: specimen store valid ({len(inb)} inbox, {len(specs)} specimens)")
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

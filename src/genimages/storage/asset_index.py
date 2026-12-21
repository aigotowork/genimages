"""Derived SQLite FTS5 asset search index (manifest.json remains the SSOT)."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Any

from ..catalog.taxonomy import DEFAULT_TAXONOMY
from ..contracts.annotation import KNOWN_TAG_NAMESPACES, AnnotationSource, normalize_namespaced_tag
from ..contracts.models import ArtifactKind, RunManifest

GOVERNANCE_NAMESPACE_TO_AXIS: dict[str, str] = {
    "style": "lineage",
    "material": "medium",
    "mood": "emotion",
    "structure": "topology",
}


def _near_duplicate_slug_reason(slug_a: str, slug_b: str) -> str | None:
    """Detect near-duplicate tag slugs (hyphen/underscore variance or plural/singular)."""
    if slug_a == slug_b or not slug_a or not slug_b:
        return None
    collapsed_a = re.sub(r"[-_]+", "", slug_a)
    collapsed_b = re.sub(r"[-_]+", "", slug_b)
    if collapsed_a == collapsed_b:
        return "hyphen-variance"
    short, long = (slug_a, slug_b) if len(slug_a) <= len(slug_b) else (slug_b, slug_a)
    if len(short) >= 3:
        if long == f"{short}s":
            return "plural-singular"
        if long == f"{short}es" and short.endswith(("s", "x", "z", "ch", "sh")):
            return "plural-singular"
        if short.endswith("y") and long == f"{short[:-1]}ies":
            return "plural-singular"
    return None


class AssetIndex:
    """Rebuildable SQLite FTS5 index over all annotated workspace artifacts."""

    def __init__(self, workspace_root: str | Path) -> None:
        self.workspace_root = Path(workspace_root).expanduser().resolve()
        self.index_dir = self.workspace_root / "_index"
        self.db_path = self.index_dir / "assets.db"

    def _connect(self) -> sqlite3.Connection:
        self.index_dir.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        self._ensure_schema(conn)
        return conn

    @staticmethod
    def _ensure_schema(conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS assets (
                run_id TEXT NOT NULL,
                artifact_id TEXT NOT NULL,
                group_name TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT '',
                kind TEXT NOT NULL DEFAULT '',
                path TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL DEFAULT '',
                label TEXT NOT NULL DEFAULT '',
                prompt TEXT NOT NULL DEFAULT '',
                width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0,
                starred INTEGER NOT NULL DEFAULT 0,
                review_status TEXT NOT NULL DEFAULT 'pending',
                visual_summary TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                facets_json TEXT NOT NULL DEFAULT '{}',
                palette_json TEXT NOT NULL DEFAULT '{}',
                reuse_hints_json TEXT NOT NULL DEFAULT '[]',
                source TEXT NOT NULL DEFAULT '',
                annotated_at TEXT NOT NULL DEFAULT '',
                polarity TEXT NOT NULL DEFAULT '',
                lineage TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                review_score INTEGER,
                review_decision TEXT NOT NULL DEFAULT '',
                review_reasons_json TEXT NOT NULL DEFAULT '[]',
                review_comments_count INTEGER NOT NULL DEFAULT 0,
                review_summary TEXT NOT NULL DEFAULT '',
                review_updated_at TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (run_id, artifact_id)
            );
            CREATE TABLE IF NOT EXISTS asset_tags (
                run_id TEXT NOT NULL,
                artifact_id TEXT NOT NULL,
                tag TEXT NOT NULL,
                namespace TEXT NOT NULL,
                PRIMARY KEY (run_id, artifact_id, tag)
            );
            CREATE INDEX IF NOT EXISTS idx_asset_tags_tag ON asset_tags(tag);
            CREATE INDEX IF NOT EXISTS idx_asset_tags_ns ON asset_tags(namespace);
            CREATE INDEX IF NOT EXISTS idx_assets_group ON assets(group_name);
            CREATE INDEX IF NOT EXISTS idx_assets_polarity ON assets(polarity);
            CREATE VIRTUAL TABLE IF NOT EXISTS assets_fts USING fts5(
                run_id UNINDEXED,
                artifact_id UNINDEXED,
                title,
                label,
                group_name,
                visual_summary,
                tags_text,
                prompt,
                tokenize='unicode61'
            );
            """
        )
        existing_cols = {row[1] for row in conn.execute("PRAGMA table_info(assets)").fetchall()}
        migration_cols = (
            ("review_score", "INTEGER"),
            ("review_decision", "TEXT NOT NULL DEFAULT ''"),
            ("review_reasons_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("review_comments_count", "INTEGER NOT NULL DEFAULT 0"),
            ("review_summary", "TEXT NOT NULL DEFAULT ''"),
            ("review_updated_at", "TEXT NOT NULL DEFAULT ''"),
        )
        for col_name, col_def in migration_cols:
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE assets ADD COLUMN {col_name} {col_def}")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_assets_review_decision ON assets(review_decision)")

    def upsert_run(self, manifest: RunManifest) -> int:
        """Incrementally upsert all display artifacts of a run into the index."""
        non_raw = [a for a in manifest.artifacts if a.kind != ArtifactKind.RAW and not a.disabled]
        targets = non_raw if non_raw else [a for a in manifest.artifacts if not a.disabled]
        with self._connect() as conn:
            conn.execute("DELETE FROM assets WHERE run_id = ?", (manifest.run_id,))
            conn.execute("DELETE FROM asset_tags WHERE run_id = ?", (manifest.run_id,))
            conn.execute("DELETE FROM assets_fts WHERE run_id = ?", (manifest.run_id,))
            count = 0
            for art in targets:
                ann = art.annotation
                tags = list(ann.tags) if ann else []
                facets = dict(ann.facets) if ann else {}
                palette = ann.palette.to_dict() if (ann and ann.palette) else {}
                reuse = list(ann.reuse_hints) if ann else []
                summary = ann.visual_summary if ann else ""
                source = ann.provenance.source.value if ann else ""
                annotated_at = ann.provenance.annotated_at if ann else ""
                polarity = str(palette.get("observed_polarity") or facets.get("polarity") or "")
                lineage = str(facets.get("lineage") or "")
                rev = art.review
                review_score = rev.score if rev else None
                review_decision = rev.decision.value if (rev and rev.decision) else ""
                review_reasons = list(rev.reason_tags) if rev else []
                review_comments_count = len(rev.comments) if rev else 0
                review_summary = rev.summary if rev else ""
                review_updated_at = rev.updated_at if rev else ""
                comment_texts = " ".join(c.text for c in (rev.comments if rev else []) if c.text)
                fts_summary = " ".join(p for p in (summary, review_summary, comment_texts) if p)
                reason_tokens = review_reasons + [r.replace("-", " ") for r in review_reasons]
                tags_text = " ".join(
                    tags
                    + [t.replace(":", " ") for t in tags]
                    + reason_tokens
                    + ([review_decision] if review_decision else [])
                )
                conn.execute(
                    """
                    INSERT OR REPLACE INTO assets (
                        run_id, artifact_id, group_name, mode, kind, path, title, label, prompt,
                        width, height, starred, review_status, visual_summary,
                        tags_json, facets_json, palette_json, reuse_hints_json,
                        source, annotated_at, polarity, lineage, created_at,
                        review_score, review_decision, review_reasons_json,
                        review_comments_count, review_summary, review_updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        manifest.run_id,
                        art.id,
                        manifest.group,
                        manifest.mode.value,
                        art.kind.value,
                        art.path,
                        manifest.title,
                        art.label,
                        manifest.prompt[:800],
                        art.width,
                        art.height,
                        1 if art.starred else 0,
                        art.review_status,
                        summary,
                        json.dumps(tags, ensure_ascii=False),
                        json.dumps(facets, ensure_ascii=False),
                        json.dumps(palette, ensure_ascii=False),
                        json.dumps(reuse, ensure_ascii=False),
                        source,
                        annotated_at,
                        polarity,
                        lineage,
                        manifest.created_at,
                        review_score,
                        review_decision,
                        json.dumps(review_reasons, ensure_ascii=False),
                        review_comments_count,
                        review_summary,
                        review_updated_at,
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO assets_fts (run_id, artifact_id, title, label, group_name, visual_summary, tags_text, prompt)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        manifest.run_id,
                        art.id,
                        manifest.title,
                        art.label,
                        manifest.group,
                        fts_summary,
                        tags_text,
                        manifest.prompt[:800],
                    ),
                )
                for t in tags:
                    ns = t.split(":", 1)[0] if ":" in t else "tag"
                    conn.execute(
                        "INSERT OR IGNORE INTO asset_tags (run_id, artifact_id, tag, namespace) VALUES (?, ?, ?, ?)",
                        (manifest.run_id, art.id, t, ns),
                    )
                count += 1
            conn.commit()
        return count

    def delete_run(self, run_id: str) -> None:
        if not self.db_path.is_file():
            return
        with self._connect() as conn:
            conn.execute("DELETE FROM assets WHERE run_id = ?", (run_id,))
            conn.execute("DELETE FROM asset_tags WHERE run_id = ?", (run_id,))
            conn.execute("DELETE FROM assets_fts WHERE run_id = ?", (run_id,))
            conn.commit()

    def rebuild_all(self, manifests: list[RunManifest]) -> dict[str, int]:
        with self._connect() as conn:
            conn.execute("DELETE FROM assets")
            conn.execute("DELETE FROM asset_tags")
            conn.execute("DELETE FROM assets_fts")
            conn.commit()
        total_assets = 0
        for m in manifests:
            total_assets += self.upsert_run(m)
        return {"runs": len(manifests), "assets": total_assets}

    def search(
        self,
        *,
        q: str = "",
        tags: list[str] | None = None,
        namespace: str = "",
        polarity: str = "",
        group: str = "",
        mode: str = "",
        limit: int = 60,
    ) -> dict[str, Any]:
        """Search indexed assets by namespaced tags, polarity, group, mode, and/or full-text query."""
        raw_tokens = [tok.strip() for tok in (q or "").split() if tok.strip()]
        parsed_tags = [normalize_namespaced_tag(t) for t in (tags or []) if normalize_namespaced_tag(t)]
        fts_terms: list[str] = []
        for tok in raw_tokens:
            if ":" in tok and not tok.startswith("http"):
                nt = normalize_namespaced_tag(tok)
                if nt and nt not in parsed_tags:
                    parsed_tags.append(nt)
            else:
                clean = tok.replace('"', "").replace("'", "").strip()
                if clean:
                    fts_terms.append(f'"{clean}"*')

        where: list[str] = []
        join_params: list[Any] = []
        where_params: list[Any] = []
        joins: list[str] = []

        if fts_terms:
            joins.append("JOIN assets_fts f ON f.run_id = a.run_id AND f.artifact_id = a.artifact_id")
            where.append("assets_fts MATCH ?")
            where_params.append(" AND ".join(fts_terms))
        for idx, tag in enumerate(parsed_tags):
            alias = f"t{idx}"
            joins.append(
                f"JOIN asset_tags {alias} ON {alias}.run_id = a.run_id AND {alias}.artifact_id = a.artifact_id AND {alias}.tag = ?"
            )
            join_params.append(tag)
        if namespace:
            joins.append("JOIN asset_tags tns ON tns.run_id = a.run_id AND tns.artifact_id = a.artifact_id AND tns.namespace = ?")
            join_params.append(namespace.strip().lower())
        if polarity:
            where.append("a.polarity = ?")
            where_params.append(polarity.strip().lower())
        if group:
            where.append("a.group_name = ?")
            where_params.append(group.strip())
        if mode:
            where.append("a.mode = ?")
            where_params.append(mode.strip().lower())

        params: list[Any] = [*join_params, *where_params]

        join_sql = " ".join(joins)
        where_sql = f"WHERE {' AND '.join(where)}" if where else ""
        lim = max(1, min(200, int(limit)))

        with self._connect() as conn:
            total = conn.execute(
                f"SELECT COUNT(DISTINCT a.run_id || ':' || a.artifact_id) FROM assets a {join_sql} {where_sql}",
                params,
            ).fetchone()[0]
            rows = conn.execute(
                f"""
                SELECT DISTINCT a.* FROM assets a
                {join_sql}
                {where_sql}
                ORDER BY a.starred DESC, a.created_at DESC, a.artifact_id ASC
                LIMIT ?
                """,
                [*params, lim],
            ).fetchall()
            has_filter = bool(where or joins)
            if has_filter and int(total) == 0:
                ns_rows = []
                top_rows = []
            elif has_filter:
                ns_rows = conn.execute(
                    f"""
                    SELECT at.namespace, COUNT(*) as cnt
                    FROM asset_tags at
                    WHERE (at.run_id || ':' || at.artifact_id) IN (
                        SELECT DISTINCT a.run_id || ':' || a.artifact_id FROM assets a {join_sql} {where_sql}
                    )
                    GROUP BY at.namespace ORDER BY cnt DESC
                    """,
                    params,
                ).fetchall()
                top_rows = conn.execute(
                    f"""
                    SELECT at.tag, COUNT(*) as cnt
                    FROM asset_tags at
                    WHERE (at.run_id || ':' || at.artifact_id) IN (
                        SELECT DISTINCT a.run_id || ':' || a.artifact_id FROM assets a {join_sql} {where_sql}
                    )
                    GROUP BY at.tag ORDER BY cnt DESC LIMIT 30
                    """,
                    params,
                ).fetchall()
            else:
                ns_rows = conn.execute(
                    "SELECT namespace, COUNT(*) as cnt FROM asset_tags GROUP BY namespace ORDER BY cnt DESC"
                ).fetchall()
                top_rows = conn.execute(
                    "SELECT tag, COUNT(*) as cnt FROM asset_tags GROUP BY tag ORDER BY cnt DESC LIMIT 30"
                ).fetchall()

        items = []
        for r in rows:
            items.append(
                {
                    "run_id": r["run_id"],
                    "artifact_id": r["artifact_id"],
                    "group": r["group_name"],
                    "mode": r["mode"],
                    "kind": r["kind"],
                    "path": r["path"],
                    "abs_path": str((self.workspace_root / "runs" / r["run_id"] / r["path"]).resolve()),
                    "thumb_url": f"/thumb/{r['run_id']}/{r['path']}?w=480",
                    "file_url": f"/files/{r['run_id']}/{r['path']}",
                    "title": r["title"],
                    "label": r["label"],
                    "width": r["width"],
                    "height": r["height"],
                    "starred": bool(r["starred"]),
                    "review_status": r["review_status"],
                    "review_score": r["review_score"],
                    "review_decision": r["review_decision"],
                    "review_reasons": json.loads(r["review_reasons_json"] or "[]"),
                    "review_comments_count": int(r["review_comments_count"] or 0),
                    "review_summary": r["review_summary"],
                    "visual_summary": r["visual_summary"],
                    "tags": json.loads(r["tags_json"] or "[]"),
                    "facets": json.loads(r["facets_json"] or "{}"),
                    "palette": json.loads(r["palette_json"] or "{}"),
                    "reuse_hints": json.loads(r["reuse_hints_json"] or "[]"),
                    "source": r["source"],
                    "annotated_at": r["annotated_at"],
                    "polarity": r["polarity"],
                    "lineage": r["lineage"],
                    "created_at": r["created_at"],
                }
            )
        return {
            "items": items,
            "total": int(total),
            "facets": {
                "namespaces": {r["namespace"]: int(r["cnt"]) for r in ns_rows},
                "top_tags": [{"tag": r["tag"], "count": int(r["cnt"])} for r in top_rows],
            },
        }

    def list_tags(self, *, namespace: str = "", limit: int = 120) -> dict[str, list[dict[str, Any]]]:
        with self._connect() as conn:
            if namespace:
                rows = conn.execute(
                    "SELECT namespace, tag, COUNT(*) as cnt FROM asset_tags WHERE namespace = ? GROUP BY namespace, tag ORDER BY cnt DESC, tag ASC LIMIT ?",
                    (namespace.strip().lower(), max(1, int(limit))),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT namespace, tag, COUNT(*) as cnt FROM asset_tags GROUP BY namespace, tag ORDER BY cnt DESC, tag ASC LIMIT ?",
                    (max(1, int(limit)),),
                ).fetchall()
        grouped: dict[str, list[dict[str, Any]]] = {}
        for r in rows:
            grouped.setdefault(r["namespace"], []).append({"tag": r["tag"], "count": int(r["cnt"])})
        return grouped

    def tag_governance_report(
        self,
        min_count: int = 3,
        taxonomy: dict[str, Any] | None = None,
        aliases: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Compute tag self-governance metrics: promotion candidates, singleton count, and alias suggestions."""
        eff_min = max(1, int(min_count))
        known_aliases: dict[str, str] = {
            str(k).strip().lower(): str(v).strip().lower()
            for k, v in (aliases or {}).items()
            if str(k).strip() and str(v).strip()
        }
        raw_axes = (
            taxonomy.get("axes")
            if isinstance(taxonomy, dict) and isinstance(taxonomy.get("axes"), dict)
            else taxonomy
        )
        axes_source: dict[str, list[str]] = raw_axes if isinstance(raw_axes, dict) else DEFAULT_TAXONOMY
        controlled_by_axis: dict[str, set[str]] = {
            axis: {str(term).strip().lower() for term in terms if str(term).strip()}
            for axis, terms in axes_source.items()
            if isinstance(terms, (list, tuple, set, frozenset))
        }

        with self._connect() as conn:
            rows = conn.execute(
                "SELECT namespace, tag, COUNT(*) as cnt FROM asset_tags GROUP BY namespace, tag ORDER BY cnt DESC, tag ASC"
            ).fetchall()

        singleton_tags_count = 0
        promotion_candidates: list[dict[str, Any]] = []
        by_namespace: dict[str, list[tuple[str, str, int]]] = {}

        for r in rows:
            ns = str(r["namespace"])
            tag = str(r["tag"])
            cnt = int(r["cnt"])
            val = tag.split(":", 1)[1] if ":" in tag else tag
            if cnt == 1:
                singleton_tags_count += 1
            by_namespace.setdefault(ns, []).append((tag, val, cnt))
            target_axis = GOVERNANCE_NAMESPACE_TO_AXIS.get(ns)
            if target_axis and cnt >= eff_min:
                known_terms = controlled_by_axis.get(target_axis, set())
                if val.lower() not in known_terms:
                    promotion_candidates.append(
                        {
                            "tag": tag,
                            "namespace": ns,
                            "value": val,
                            "target_axis": target_axis,
                            "count": cnt,
                            "suggested_command": f"genimages catalog taxonomy --add-axis {target_axis} --term {val}",
                        }
                    )

        promotion_candidates.sort(key=lambda item: (-item["count"], item["tag"]))

        alias_suggestions: list[dict[str, Any]] = []
        for ns, entries in sorted(by_namespace.items()):
            n = len(entries)
            for i in range(n):
                tag_a, val_a, cnt_a = entries[i]
                for j in range(i + 1, n):
                    tag_b, val_b, cnt_b = entries[j]
                    reason = _near_duplicate_slug_reason(val_a, val_b)
                    if not reason:
                        continue
                    if cnt_a > cnt_b or (cnt_a == cnt_b and (len(val_a), tag_a) <= (len(val_b), tag_b)):
                        to_tag, to_cnt = tag_a, cnt_a
                        from_tag, from_cnt = tag_b, cnt_b
                    else:
                        to_tag, to_cnt = tag_b, cnt_b
                        from_tag, from_cnt = tag_a, cnt_a
                    from_l = from_tag.lower()
                    to_l = to_tag.lower()
                    if known_aliases.get(from_l) == to_l or known_aliases.get(to_l) == from_l or from_l in known_aliases:
                        continue
                    alias_suggestions.append(
                        {
                            "namespace": ns,
                            "from": from_tag,
                            "to": to_tag,
                            "from_count": from_cnt,
                            "to_count": to_cnt,
                            "reason": reason,
                            "suggested_command": f"genimages catalog tags --add-alias {from_tag}={to_tag}",
                        }
                    )

        alias_suggestions.sort(
            key=lambda item: (-(item["from_count"] + item["to_count"]), item["namespace"], item["from"], item["to"])
        )

        return {
            "min_count": eff_min,
            "total_unique_tags": len(rows),
            "singleton_tags_count": singleton_tags_count,
            "promotion_candidates": promotion_candidates,
            "alias_suggestions": alias_suggestions,
        }

    def list_pending(
        self,
        *,
        max_source: str = AnnotationSource.AUTO_PIXEL.value,
        group: str = "",
        limit: int = 30,
    ) -> dict[str, Any]:
        """Return artifacts whose annotation provenance is at or below max_source (for Agent visual review)."""
        try:
            max_prio = AnnotationSource(str(max_source).strip().lower()).priority
        except ValueError:
            max_prio = AnnotationSource.AUTO_PIXEL.priority
            max_source = AnnotationSource.AUTO_PIXEL.value

        allowed_sources = [""] + [s.value for s in AnnotationSource if s.priority <= max_prio]
        placeholders = ",".join("?" for _ in allowed_sources)
        where = [f"a.source IN ({placeholders})"]
        params: list[Any] = list(allowed_sources)
        if group.strip():
            where.append("a.group_name = ?")
            params.append(group.strip())
        where_sql = f"WHERE {' AND '.join(where)}"
        lim = max(1, min(200, int(limit)))

        with self._connect() as conn:
            total = int(
                conn.execute(f"SELECT COUNT(*) FROM assets a {where_sql}", params).fetchone()[0]
            )
            rows = conn.execute(
                f"""
                SELECT a.* FROM assets a
                {where_sql}
                ORDER BY a.starred DESC, a.created_at DESC, a.artifact_id ASC
                LIMIT ?
                """,
                [*params, lim],
            ).fetchall()

        items: list[dict[str, Any]] = []
        for r in rows:
            items.append(
                {
                    "run_id": r["run_id"],
                    "artifact_id": r["artifact_id"],
                    "group": r["group_name"],
                    "mode": r["mode"],
                    "kind": r["kind"],
                    "label": r["label"],
                    "title": r["title"],
                    "width": r["width"],
                    "height": r["height"],
                    "path": r["path"],
                    "abs_path": str((self.workspace_root / "runs" / r["run_id"] / r["path"]).resolve()),
                    "current_source": r["source"] or "none",
                    "visual_summary": r["visual_summary"],
                    "tags": json.loads(r["tags_json"] or "[]"),
                    "palette": json.loads(r["palette_json"] or "{}"),
                }
            )
        return {
            "total_pending": total,
            "returned": len(items),
            "max_source": max_source,
            "known_namespaces": list(KNOWN_TAG_NAMESPACES),
            "items": items,
        }

    def list_reviews(
        self,
        *,
        group: str = "",
        decision: str = "",
        min_score: int | None = None,
        limit: int = 30,
    ) -> dict[str, Any]:
        """List reviewed artifacts across runs with optional group, decision, and min_score filters."""
        where = [
            "(a.review_score IS NOT NULL OR a.review_decision != '' OR a.review_comments_count > 0 OR a.review_summary != '')"
        ]
        params: list[Any] = []
        if group.strip():
            where.append("a.group_name = ?")
            params.append(group.strip())
        if decision.strip():
            where.append("a.review_decision = ?")
            params.append(decision.strip().lower())
        if min_score is not None:
            where.append("a.review_score IS NOT NULL AND a.review_score >= ?")
            params.append(int(min_score))

        where_sql = f"WHERE {' AND '.join(where)}"
        lim = max(1, min(200, int(limit)))

        with self._connect() as conn:
            total = int(conn.execute(f"SELECT COUNT(*) FROM assets a {where_sql}", params).fetchone()[0])
            rows = conn.execute(
                f"""
                SELECT a.* FROM assets a
                {where_sql}
                ORDER BY CASE WHEN a.review_updated_at != '' THEN a.review_updated_at ELSE a.created_at END DESC,
                         a.artifact_id ASC
                LIMIT ?
                """,
                [*params, lim],
            ).fetchall()

        items: list[dict[str, Any]] = []
        for r in rows:
            items.append(
                {
                    "run_id": r["run_id"],
                    "artifact_id": r["artifact_id"],
                    "group": r["group_name"],
                    "mode": r["mode"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "label": r["label"],
                    "path": r["path"],
                    "abs_path": str((self.workspace_root / "runs" / r["run_id"] / r["path"]).resolve()),
                    "thumb_url": f"/thumb/{r['run_id']}/{r['path']}?w=480",
                    "file_url": f"/files/{r['run_id']}/{r['path']}",
                    "width": r["width"],
                    "height": r["height"],
                    "review_status": r["review_status"],
                    "review_score": r["review_score"],
                    "review_decision": r["review_decision"],
                    "review_reasons": json.loads(r["review_reasons_json"] or "[]"),
                    "review_comments_count": int(r["review_comments_count"] or 0),
                    "review_summary": r["review_summary"],
                    "updated_at": r["review_updated_at"] or r["created_at"],
                    "created_at": r["created_at"],
                }
            )
        return {"total": total, "items": items}

    def matching_artifacts_by_run(self, q: str) -> dict[str, list[str]]:
        """Return {run_id: [artifact_id, ...]} for all indexed artifacts matching query q."""
        if not q.strip() or not self.db_path.is_file():
            return {}
        try:
            res = self.search(q=q, limit=200)
            by_run: dict[str, list[str]] = {}
            for item in res["items"]:
                by_run.setdefault(item["run_id"], []).append(item["artifact_id"])
            return by_run
        except Exception:  # noqa: BLE001
            return {}

    def matching_run_ids(self, q: str) -> set[str]:
        """Return run_ids whose indexed artifact annotations/tags match query q."""
        return set(self.matching_artifacts_by_run(q).keys())

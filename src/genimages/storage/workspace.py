"""Run directory, group, curated board, review status, ZIP export, and thumbnail cache management."""

from __future__ import annotations

import hashlib
import io
import json
import re
import shutil
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

from ..contracts.models import ArtifactKind, BoardItem, BoardRecord, GroupRecord, ReviewStatus, RunManifest

GROUP_PALETTE = ("#6366F1", "#10B981", "#F59E0B", "#EC4899", "#06B6D4", "#8B5CF6", "#F97316", "#14B8A6")


def slugify(text: str, max_len: int = 32) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+", "-", text.strip().lower()).strip("-")
    if not cleaned:
        return "run"
    return cleaned[:max_len].strip("-") or "run"


class WorkspaceStore:
    """Manages run directories, manifests, groups, curated boards, and WebP thumbnail cache."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.runs_dir = self.root_dir / "runs"
        self.groups_file = self.root_dir / "groups.json"
        self.boards_file = self.root_dir / "boards.json"
        self.thumb_cache_dir = self.root_dir / ".cache" / "thumbs"

    def ensure_dirs(self) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)

    def create_run_dir(self, mode: str, title: str) -> tuple[str, Path]:
        self.ensure_dirs()
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        short_id = uuid.uuid4().hex[:6]
        slug = slugify(title or mode, max_len=24)
        run_id = f"{stamp}-{mode}-{slug}-{short_id}"
        run_dir = self.runs_dir / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        (run_dir / "raw").mkdir(exist_ok=True)
        return run_id, run_dir

    def run_dir_for(self, run_id: str) -> Path:
        candidate = (self.runs_dir / run_id).resolve()
        if not str(candidate).startswith(str(self.runs_dir.resolve())):
            raise ValueError(f"非法 run_id：{run_id}")
        return candidate

    def save_manifest(self, run_dir: Path, manifest: RunManifest) -> Path:
        manifest_path = run_dir / "manifest.json"
        manifest_path.write_text(
            json.dumps(manifest.to_dict(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if manifest.group:
            self.ensure_group(manifest.group)
        return manifest_path

    def load_manifest(self, run_id_or_dir: str | Path) -> tuple[Path, RunManifest]:
        p = Path(run_id_or_dir).expanduser()
        if (p / "manifest.json").is_file():
            run_dir = p.resolve()
        else:
            run_dir = self.run_dir_for(str(run_id_or_dir))
        manifest_path = run_dir / "manifest.json"
        if not manifest_path.is_file():
            raise FileNotFoundError(f"未找到 manifest.json：{manifest_path}")
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        return run_dir, RunManifest.from_dict(data)

    def list_runs(self, include_archived: bool = False) -> list[RunManifest]:
        if not self.runs_dir.is_dir():
            return []
        manifests: list[RunManifest] = []
        for child in sorted(self.runs_dir.iterdir(), reverse=True):
            manifest_path = child / "manifest.json"
            if manifest_path.is_file():
                try:
                    data = json.loads(manifest_path.read_text(encoding="utf-8"))
                    m = RunManifest.from_dict(data)
                    if not include_archived and m.archived:
                        continue
                    manifests.append(m)
                except (json.JSONDecodeError, KeyError, ValueError):
                    continue
        manifests.sort(key=lambda m: m.created_at, reverse=True)
        return manifests

    def resolve_ref_run_images(self, run_id_or_dir: str) -> list[str]:
        """Pick the best style-anchor reference image(s) from an existing run for --ref-run."""
        run_dir, manifest = self.load_manifest(run_id_or_dir)
        # Priority: design_system -> approved raw/frames -> first raw
        ds = [run_dir / a.path for a in manifest.artifacts if a.kind == ArtifactKind.DESIGN_SYSTEM]
        if ds and ds[0].is_file():
            return [str(ds[0].resolve())]
        approved = [
            run_dir / a.path
            for a in manifest.artifacts
            if a.review_status == ReviewStatus.APPROVED.value and (run_dir / a.path).is_file()
        ]
        if approved:
            return [str(p.resolve()) for p in approved[:4]]
        raws = [run_dir / a.path for a in manifest.artifacts if a.kind == ArtifactKind.RAW and (run_dir / a.path).is_file()]
        return [str(p.resolve()) for p in raws[:2]]

    def update_run_meta(
        self,
        run_id: str,
        *,
        title: str | None = None,
        group: str | None = None,
        tags: list[str] | None = None,
        starred: bool | None = None,
        review_status: str | None = None,
        archived: bool | None = None,
        notes: str | None = None,
    ) -> RunManifest:
        run_dir, manifest = self.load_manifest(run_id)
        if title is not None:
            manifest.title = title.strip() or manifest.title
        if group is not None:
            manifest.group = group.strip()
            if manifest.group:
                self.ensure_group(manifest.group)
        if tags is not None:
            manifest.tags = [t.strip() for t in tags if t.strip()]
        if starred is not None:
            manifest.starred = bool(starred)
        if review_status is not None:
            valid = {s.value for s in ReviewStatus}
            if review_status not in valid:
                raise ValueError(f"无效审阅状态：{review_status}")
            manifest.review_status = review_status
        if archived is not None:
            manifest.archived = bool(archived)
        if notes is not None:
            manifest.notes = notes
        self.save_manifest(run_dir, manifest)
        return manifest

    def update_artifact_meta(
        self,
        run_id: str,
        artifact_id: str,
        *,
        starred: bool | None = None,
        review_status: str | None = None,
        disabled: bool | None = None,
        notes: str | None = None,
    ) -> RunManifest:
        run_dir, manifest = self.load_manifest(run_id)
        found = False
        for art in manifest.artifacts:
            if art.id == artifact_id:
                found = True
                if starred is not None:
                    art.starred = bool(starred)
                if review_status is not None:
                    valid = {s.value for s in ReviewStatus}
                    if review_status not in valid:
                        raise ValueError(f"无效审阅状态：{review_status}")
                    art.review_status = review_status
                if disabled is not None:
                    art.disabled = bool(disabled)
                if notes is not None:
                    art.notes = notes
                break
        if not found:
            raise FileNotFoundError(f"未找到资产：{artifact_id}")
        self.save_manifest(run_dir, manifest)
        return manifest

    def delete_run(self, run_id: str) -> None:
        run_dir = self.run_dir_for(run_id)
        if not run_dir.is_dir():
            raise FileNotFoundError(f"未找到 run：{run_id}")
        shutil.rmtree(run_dir)
        # Clean board references to deleted run
        boards = self.list_boards()
        changed = False
        for b in boards:
            before = len(b.items)
            b.items = [i for i in b.items if i.run_id != run_id]
            if len(b.items) != before:
                changed = True
        if changed:
            self._save_boards(boards)

    # ---- Group Management ----

    def list_groups(self) -> list[GroupRecord]:
        if not self.groups_file.is_file():
            return []
        try:
            raw = json.loads(self.groups_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return []
        items = raw.get("groups", []) if isinstance(raw, dict) else []
        return [GroupRecord.from_dict(item) for item in items if isinstance(item, dict)]

    def _save_groups(self, groups: list[GroupRecord]) -> None:
        self.root_dir.mkdir(parents=True, exist_ok=True)
        payload = {"groups": [g.to_dict() for g in groups]}
        self.groups_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def ensure_group(self, name: str, description: str = "", color: str | None = None) -> GroupRecord:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("分组名称不能为空")
        groups = self.list_groups()
        for g in groups:
            if g.name == clean_name or g.id == clean_name:
                return g
        gid = slugify(clean_name, max_len=36)
        existing_ids = {g.id for g in groups}
        if gid in existing_ids:
            gid = f"{gid}-{uuid.uuid4().hex[:4]}"
        chosen_color = color or GROUP_PALETTE[len(groups) % len(GROUP_PALETTE)]
        record = GroupRecord(id=gid, name=clean_name, description=description, color=chosen_color)
        groups.append(record)
        self._save_groups(groups)
        return record

    def create_group(self, name: str, description: str = "", color: str | None = None) -> GroupRecord:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("分组名称不能为空")
        groups = self.list_groups()
        for g in groups:
            if g.name.lower() == clean_name.lower():
                raise ValueError(f"分组已存在：{clean_name}")
        return self.ensure_group(clean_name, description=description, color=color)

    def update_group(
        self,
        group_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
        color: str | None = None,
    ) -> GroupRecord:
        groups = self.list_groups()
        target: GroupRecord | None = None
        old_name = ""
        for g in groups:
            if g.id == group_id:
                target = g
                old_name = g.name
                break
        if target is None:
            raise FileNotFoundError(f"未找到分组：{group_id}")
        if name is not None and name.strip():
            new_name = name.strip()
            if new_name != old_name:
                target.name = new_name
                for m in self.list_runs(include_archived=True):
                    if m.group == old_name:
                        self.update_run_meta(m.run_id, group=new_name)
        if description is not None:
            target.description = description
        if color is not None:
            target.color = color
        self._save_groups(groups)
        return target

    def delete_group(self, group_id: str) -> None:
        groups = self.list_groups()
        removed = [g for g in groups if g.id == group_id]
        if not removed:
            raise FileNotFoundError(f"未找到分组：{group_id}")
        old_name = removed[0].name
        remaining = [g for g in groups if g.id != group_id]
        self._save_groups(remaining)
        for m in self.list_runs(include_archived=True):
            if m.group == old_name:
                self.update_run_meta(m.run_id, group="")

    # ---- Curated Boards (Cross-Run Cherry-Picking) ----

    def list_boards(self) -> list[BoardRecord]:
        if not self.boards_file.is_file():
            return []
        try:
            raw = json.loads(self.boards_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return []
        items = raw.get("boards", []) if isinstance(raw, dict) else []
        return [BoardRecord.from_dict(item) for item in items if isinstance(item, dict)]

    def _save_boards(self, boards: list[BoardRecord]) -> None:
        self.root_dir.mkdir(parents=True, exist_ok=True)
        payload = {"boards": [b.to_dict() for b in boards]}
        self.boards_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def create_board(self, name: str, description: str = "", color: str | None = None) -> BoardRecord:
        clean = name.strip()
        if not clean:
            raise ValueError("精选集名称不能为空")
        boards = self.list_boards()
        for b in boards:
            if b.name.lower() == clean.lower():
                raise ValueError(f"精选集已存在：{clean}")
        bid = slugify(clean, max_len=36)
        if bid in {b.id for b in boards}:
            bid = f"{bid}-{uuid.uuid4().hex[:4]}"
        chosen_color = color or GROUP_PALETTE[(len(boards) + 3) % len(GROUP_PALETTE)]
        rec = BoardRecord(id=bid, name=clean, description=description, color=chosen_color)
        boards.append(rec)
        self._save_boards(boards)
        return rec

    def delete_board(self, board_id: str) -> None:
        boards = self.list_boards()
        remaining = [b for b in boards if b.id != board_id]
        if len(remaining) == len(boards):
            raise FileNotFoundError(f"未找到精选集：{board_id}")
        self._save_boards(remaining)

    def add_board_item(self, board_id: str, run_id: str, artifact_id: str, note: str = "") -> BoardRecord:
        boards = self.list_boards()
        for b in boards:
            if b.id == board_id:
                if not any(i.run_id == run_id and i.artifact_id == artifact_id for i in b.items):
                    b.items.append(BoardItem(run_id=run_id, artifact_id=artifact_id, note=note))
                self._save_boards(boards)
                return b
        raise FileNotFoundError(f"未找到精选集：{board_id}")

    def remove_board_item(self, board_id: str, run_id: str, artifact_id: str) -> BoardRecord:
        boards = self.list_boards()
        for b in boards:
            if b.id == board_id:
                b.items = [i for i in b.items if not (i.run_id == run_id and i.artifact_id == artifact_id)]
                self._save_boards(boards)
                return b
        raise FileNotFoundError(f"未找到精选集：{board_id}")

    def resolve_board(self, board_id: str) -> dict[str, Any]:
        boards = self.list_boards()
        target = next((b for b in boards if b.id == board_id), None)
        if target is None:
            raise FileNotFoundError(f"未找到精选集：{board_id}")
        resolved_items: list[dict[str, Any]] = []
        cache: dict[str, tuple[Path, RunManifest]] = {}
        for item in target.items:
            try:
                if item.run_id not in cache:
                    cache[item.run_id] = self.load_manifest(item.run_id)
                run_dir, manifest = cache[item.run_id]
                art = next((a for a in manifest.artifacts if a.id == item.artifact_id), None)
                if art is None:
                    continue
                resolved_items.append(
                    {
                        "run_id": item.run_id,
                        "run_title": manifest.title,
                        "mode": manifest.mode.value,
                        "note": item.note,
                        "added_at": item.added_at,
                        "abs_path": str((run_dir / art.path).resolve()),
                        "artifact": art.to_dict(),
                    }
                )
            except FileNotFoundError:
                continue
        return {**target.to_dict(), "resolved_items": resolved_items}

    # ---- Thumbnails & ZIP Exports ----

    def get_or_build_thumbnail(self, run_id: str, rel_path: str, max_width: int = 480) -> tuple[bytes, str]:
        run_dir = self.run_dir_for(run_id)
        target = (run_dir / rel_path).resolve()
        if not str(target).startswith(str(run_dir.resolve())) or not target.is_file():
            raise FileNotFoundError(f"文件不存在：{rel_path}")
        suffix = target.suffix.lower()
        # Keep animated GIF/WebP intact so cards animate smoothly
        if suffix in (".gif", ".webp"):
            mime = "image/gif" if suffix == ".gif" else "image/webp"
            return target.read_bytes(), mime

        clamped_w = max(96, min(1200, int(max_width)))
        stat = target.stat()
        key = hashlib.sha1(f"{target}:{stat.st_mtime_ns}:{stat.st_size}:{clamped_w}".encode()).hexdigest()
        self.thumb_cache_dir.mkdir(parents=True, exist_ok=True)
        cached = self.thumb_cache_dir / f"{key}.webp"
        if cached.is_file():
            return cached.read_bytes(), "image/webp"

        with Image.open(target) as im:
            w, h = im.size
            if w > clamped_w:
                new_h = max(1, int(round(h * (clamped_w / w))))
                im = im.resize((clamped_w, new_h), Image.Resampling.LANCZOS)
            out_mode = "RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"
            im = im.convert(out_mode)
            buf = io.BytesIO()
            im.save(buf, format="WEBP", quality=82, method=4)
            data = buf.getvalue()
        cached.write_bytes(data)
        return data, "image/webp"

    def build_run_zip(self, run_id: str, kinds: set[str] | None = None) -> bytes:
        run_dir, manifest = self.load_manifest(run_id)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(run_dir / "manifest.json", arcname="manifest.json")
            for art in manifest.artifacts:
                if kinds and art.kind.value not in kinds:
                    continue
                file_path = run_dir / art.path
                if file_path.is_file():
                    zf.write(file_path, arcname=art.path)
        return buf.getvalue()

    def build_group_zip(self, group_name: str) -> bytes:
        runs = [m for m in self.list_runs() if m.group == group_name]
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for m in runs:
                run_dir = self.run_dir_for(m.run_id)
                prefix = f"{m.mode.value}/{m.run_id}"
                mpath = run_dir / "manifest.json"
                if mpath.is_file():
                    zf.write(mpath, arcname=f"{prefix}/manifest.json")
                for art in m.artifacts:
                    fp = run_dir / art.path
                    if fp.is_file():
                        zf.write(fp, arcname=f"{prefix}/{art.path}")
        return buf.getvalue()

    def build_board_zip(self, board_id: str) -> bytes:
        resolved = self.resolve_board(board_id)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("board.json", json.dumps(resolved, ensure_ascii=False, indent=2))
            for idx, entry in enumerate(resolved["resolved_items"], 1):
                fp = Path(entry["abs_path"])
                if fp.is_file():
                    label = slugify(entry["artifact"].get("label") or entry["artifact"]["id"], max_len=36)
                    zf.write(fp, arcname=f"assets/{idx:02d}-{label}{fp.suffix}")
        return buf.getvalue()

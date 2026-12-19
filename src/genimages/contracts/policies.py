"""Internal layout, chroma selection, and image-processing policies encapsulated away from callers."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

LIGHT_SUBJECT_KEYWORDS = (
    "纯白", "白色", "白雪", "雪人", "雪花", "白云", "云朵", "珍珠", "牛奶", "白鸽", "婚纱", "幽灵",
    "white ", " white", "snow", "cloud", "pearl", "ghost", "ivory", "milk", "angel wing",
)

GLOW_TRANSLUCENT_KEYWORDS = (
    "荧光", "发光", "半透明", "透明", "全息", "水母", "霓虹", "光效", "光晕", "深海", "深渊",
    "bioluminescent", "bioluminescence", "glow", "glowing", "luminous", "translucent", "hologram", "neon", "jellyfish",
)


@dataclass(frozen=True)
class GridLayout:
    """Computed sprite-sheet grid geometry derived purely from item/frame count."""

    cols: int
    rows: int
    total_items: int
    aspect_ratio: str

    @property
    def capacity(self) -> int:
        return self.cols * self.rows

    @property
    def empty_cells(self) -> int:
        return max(0, self.capacity - self.total_items)

    def to_dict(self) -> dict[str, Any]:
        return {
            "cols": self.cols,
            "rows": self.rows,
            "total_items": self.total_items,
            "aspect_ratio": self.aspect_ratio,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "GridLayout":
        return cls(
            cols=int(data["cols"]),
            rows=int(data["rows"]),
            total_items=int(data["total_items"]),
            aspect_ratio=str(data.get("aspect_ratio", "1:1")),
        )


class GridLayoutPlanner:
    """Encapsulates optimal sheet grid calculation and automatic multi-sheet sharding."""

    DEFAULT_MAX_PER_SHEET = 20

    @staticmethod
    def ratio_for_grid(cols: int, rows: int) -> str:
        r = cols / max(1, rows)
        if r >= 1.55:
            return "16:9"
        if r >= 1.22:
            return "4:3"
        if r <= 0.65:
            return "9:16"
        if r <= 0.82:
            return "3:4"
        return "1:1"

    @classmethod
    def plan(cls, count: int) -> GridLayout:
        if count < 1:
            raise ValueError("数量必须 >= 1")
        if count == 1:
            return GridLayout(cols=1, rows=1, total_items=1, aspect_ratio="1:1")

        best_cols, best_rows = count, 1
        best_score = float("inf")
        max_rows = int(math.ceil(math.sqrt(count))) + 1
        for rows in range(1, max_rows + 1):
            cols = math.ceil(count / rows)
            if cols < rows:
                continue
            waste = cols * rows - count
            aspect_penalty = abs((cols / rows) - 1.2)
            score = waste * 2.5 + aspect_penalty
            if score < best_score:
                best_score = score
                best_cols, best_rows = cols, rows

        return GridLayout(
            cols=best_cols,
            rows=best_rows,
            total_items=count,
            aspect_ratio=cls.ratio_for_grid(best_cols, best_rows),
        )

    @classmethod
    def plan_sheets(cls, count: int, max_per_sheet: int = DEFAULT_MAX_PER_SHEET) -> list[GridLayout]:
        """Split large asset counts (>20) into balanced sheets so per-icon resolution stays sharp."""
        if count < 1:
            raise ValueError("数量必须 >= 1")
        if count <= max_per_sheet:
            return [cls.plan(count)]
        sheet_count = math.ceil(count / max_per_sheet)
        base = count // sheet_count
        rem = count % sheet_count
        layouts: list[GridLayout] = []
        for idx in range(sheet_count):
            n = base + (1 if idx < rem else 0)
            layouts.append(cls.plan(n))
        return layouts


class ChromaPolicy:
    """Selects an optimal solid backdrop color based on subject semantics to prevent edge loss."""

    @staticmethod
    def choose_bg_color(prompt: str, items: tuple[str, ...] = ()) -> str:
        haystack = f" {prompt} {' '.join(items)} ".lower()
        for kw in LIGHT_SUBJECT_KEYWORDS:
            if kw in haystack:
                return "#00E676"
        for kw in GLOW_TRANSLUCENT_KEYWORDS:
            if kw in haystack:
                # Magenta chroma avoids both white speculars and cyan/blue/green bioluminescence
                return "#00E676" if any(p in haystack for p in ("粉", "紫", "品红", "magenta", "pink", "violet")) else "#FF00FF"
        return "#FFFFFF"


@dataclass(frozen=True)
class MattingPolicy:
    """Internal background-removal & trim strategy."""

    bg_color: str = "#FFFFFF"
    tolerance: int = 28
    feather: int = 12
    padding: int = 4
    remove_holes: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "bg_color": self.bg_color,
            "tolerance": self.tolerance,
            "feather": self.feather,
            "padding": self.padding,
            "remove_holes": self.remove_holes,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "MattingPolicy":
        return cls(
            bg_color=str(data.get("bg_color", "#FFFFFF")),
            tolerance=int(data.get("tolerance", 28)),
            feather=int(data.get("feather", 12)),
            padding=int(data.get("padding", 4)),
            remove_holes=bool(data.get("remove_holes", False)),
        )


@dataclass(frozen=True)
class ProtoPolicy:
    """Internal mobile prototype canvas & frame-slicing strategy."""

    bg_color: str = "#FFFFFF"
    slice_tolerance: int = 16
    default_block_states: tuple[str, ...] = ("default", "active", "loading", "empty")

    def to_dict(self) -> dict[str, Any]:
        return {
            "bg_color": self.bg_color,
            "slice_tolerance": self.slice_tolerance,
            "default_block_states": list(self.default_block_states),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ProtoPolicy":
        states = data.get("default_block_states") or ["default", "active", "loading", "empty"]
        return cls(
            bg_color=str(data.get("bg_color", "#FFFFFF")),
            slice_tolerance=int(data.get("slice_tolerance", data.get("tolerance", 16))),
            default_block_states=tuple(str(s) for s in states),
        )


@dataclass(frozen=True)
class AnimationPolicy:
    """Internal animation alignment, loop, and bad-frame exclusion strategy."""

    matting: MattingPolicy = MattingPolicy()
    align: str = "cell"
    loop: int = 0
    ping_pong: bool = False
    disabled_frames: tuple[int, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            **self.matting.to_dict(),
            "align": self.align,
            "loop": self.loop,
            "ping_pong": self.ping_pong,
            "disabled_frames": list(self.disabled_frames),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AnimationPolicy":
        align = str(data.get("align", "cell")).strip().lower()
        if align not in ("center", "bottom-center", "cell"):
            raise ValueError("align 必须是 center、bottom-center 或 cell")
        raw_disabled = data.get("disabled_frames") or ()
        disabled = tuple(sorted({int(i) for i in raw_disabled if int(i) >= 0}))
        return cls(
            matting=MattingPolicy.from_dict(data),
            align=align,
            loop=int(data.get("loop", 0)),
            ping_pong=bool(data.get("ping_pong", False)),
            disabled_frames=disabled,
        )

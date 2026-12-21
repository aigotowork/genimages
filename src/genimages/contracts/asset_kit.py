"""Domain contracts for M22 Atomic Visual Asset Kits (ADR-013).

Covers three specialized, DesignSystem-locked production modes:
- `texture`: seamless tileable materials (paper, linen, grain, metal) with edge-continuity check
- `icons`: uniform transparent icon/badge kits with optional SVG vector candidates
- `states`: consistent product state illustrations (empty, 404, loading, success)
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
DEFAULT_STATE_SLUGS = ("empty", "error-404", "loading", "success")


class AssetKitKind(str, Enum):
    TEXTURE = "texture"
    ICONS = "icons"
    STATES = "states"


@dataclass(frozen=True)
class TextureAssetSpec:
    material: str
    seamless: bool = True
    tile_size: int = 1024
    blend_seam: bool = True
    export_webp: bool = True
    asset_id: str = ""

    def validate(self) -> None:
        if not self.material.strip():
            raise ValueError("TextureAssetSpec.material 不能为空")
        if self.tile_size < 128 or self.tile_size > 4096:
            raise ValueError("TextureAssetSpec.tile_size 必须在 128..4096 之间")
        if self.asset_id and not SLUG_RE.match(self.asset_id):
            raise ValueError(f"无效的 asset_id：{self.asset_id}（需小写 kebab-case）")

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": AssetKitKind.TEXTURE.value,
            "material": self.material,
            "seamless": self.seamless,
            "tile_size": self.tile_size,
            "blend_seam": self.blend_seam,
            "export_webp": self.export_webp,
            "asset_id": self.asset_id,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "TextureAssetSpec":
        spec = cls(
            material=str(data.get("material", "")).strip(),
            seamless=bool(data.get("seamless", True)),
            tile_size=int(data.get("tile_size", 1024)),
            blend_seam=bool(data.get("blend_seam", True)),
            export_webp=bool(data.get("export_webp", True)),
            asset_id=str(data.get("asset_id", "")).strip().lower(),
        )
        spec.validate()
        return spec


@dataclass(frozen=True)
class IconKitSpec:
    items: tuple[str, ...] = ()
    count: int = 8
    export_svg: bool = True
    style_note: str = ""
    asset_prefix: str = "icon"

    def validate(self) -> None:
        effective = len(self.items) if self.items else self.count
        if effective < 1 or effective > 64:
            raise ValueError("IconKitSpec 图标数量必须在 1..64 之间")
        if self.asset_prefix and not SLUG_RE.match(self.asset_prefix):
            raise ValueError(f"无效的 asset_prefix：{self.asset_prefix}（需小写 kebab-case）")

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": AssetKitKind.ICONS.value,
            "items": list(self.items),
            "count": len(self.items) if self.items else self.count,
            "export_svg": self.export_svg,
            "style_note": self.style_note,
            "asset_prefix": self.asset_prefix,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "IconKitSpec":
        raw_items = data.get("items") or []
        if isinstance(raw_items, str):
            items = tuple(x.strip() for x in raw_items.split(",") if x.strip())
        elif isinstance(raw_items, list):
            items = tuple(str(x).strip() for x in raw_items if str(x).strip())
        else:
            items = ()
        count = int(data.get("count", len(items) or 8))
        spec = cls(
            items=items,
            count=count,
            export_svg=bool(data.get("export_svg", True)),
            style_note=str(data.get("style_note", "")).strip(),
            asset_prefix=str(data.get("asset_prefix", "icon")).strip().lower() or "icon",
        )
        spec.validate()
        return spec


@dataclass(frozen=True)
class StateIllustrationSpec:
    states: tuple[str, ...] = DEFAULT_STATE_SLUGS
    product_context: str = ""
    transparent_bg: bool = True
    asset_prefix: str = "state"

    def validate(self) -> None:
        if not self.states:
            raise ValueError("StateIllustrationSpec.states 不能为空")
        if len(self.states) > 12:
            raise ValueError("StateIllustrationSpec.states 最多支持 12 个状态")
        for st in self.states:
            if not SLUG_RE.match(st):
                raise ValueError(f"无效的状态 slug：{st}（需小写 kebab-case，如 empty / error-404）")
        if self.asset_prefix and not SLUG_RE.match(self.asset_prefix):
            raise ValueError(f"无效的 asset_prefix：{self.asset_prefix}（需小写 kebab-case）")

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": AssetKitKind.STATES.value,
            "states": list(self.states),
            "product_context": self.product_context,
            "transparent_bg": self.transparent_bg,
            "asset_prefix": self.asset_prefix,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "StateIllustrationSpec":
        raw = data.get("states")
        if raw is None:
            states = DEFAULT_STATE_SLUGS
        elif isinstance(raw, str):
            states = tuple(x.strip().lower() for x in raw.split(",") if x.strip())
        elif isinstance(raw, list):
            states = tuple(str(x).strip().lower() for x in raw if str(x).strip())
        else:
            states = DEFAULT_STATE_SLUGS
        spec = cls(
            states=states,
            product_context=str(data.get("product_context", "")).strip(),
            transparent_bg=bool(data.get("transparent_bg", True)),
            asset_prefix=str(data.get("asset_prefix", "state")).strip().lower() or "state",
        )
        spec.validate()
        return spec


@dataclass
class SeamContinuityReport:
    horizontal_seam_delta: float
    vertical_seam_delta: float
    overall_score: float
    passed: bool
    width: int = 0
    height: int = 0
    tile_webp_path: str = ""
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "horizontal_seam_delta": round(self.horizontal_seam_delta, 4),
            "vertical_seam_delta": round(self.vertical_seam_delta, 4),
            "overall_score": round(self.overall_score, 4),
            "passed": self.passed,
            "width": self.width,
            "height": self.height,
            "tile_webp_path": self.tile_webp_path,
            "notes": list(self.notes),
        }

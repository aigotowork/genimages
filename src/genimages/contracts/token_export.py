"""Engineering Design Token exporters (CSS / Tailwind v4 @theme / W3C DTCG JSON) and CodeRecipe contract (M21 · ADR-011)."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .design_system import SLUG_ID_RE, DesignSystemSpec

VALID_TOKEN_FORMATS = frozenset({"css", "tailwind", "w3c-json"})


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _css_var_slug(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(raw or "").strip().lower()).strip("-")
    cleaned = cleaned.replace("_", "-")
    return re.sub(r"-{2,}", "-", cleaned) or "token"


def export_design_tokens(spec: DesignSystemSpec, fmt: str = "css") -> str:
    """Export DesignSystemSpec.tokens into CSS Variables, Tailwind v4 @theme, or W3C DTCG JSON."""
    norm_fmt = fmt.strip().lower()
    if norm_fmt not in VALID_TOKEN_FORMATS:
        raise ValueError(f"不支持的导出格式：{fmt!r}（可选：{sorted(VALID_TOKEN_FORMATS)}）")

    tokens = spec.tokens
    header_title = spec.world_name or spec.world_id or spec.group

    if norm_fmt == "css":
        lines = [
            f"/* Design Tokens — {header_title} (group: {spec.group}) */",
            ":root {",
        ]
        for k, v in tokens.colors.items():
            lines.append(f"  --color-{_css_var_slug(k)}: {v};")
        for k, v in tokens.fonts.items():
            lines.append(f"  --font-{_css_var_slug(k)}: {v};")
        for k, v in tokens.font_sizes.items():
            lines.append(f"  --text-{_css_var_slug(k)}: {v};")
        for k, v in tokens.radii.items():
            lines.append(f"  --radius-{_css_var_slug(k)}: {v};")
        for k, v in tokens.spacing.items():
            lines.append(f"  --space-{_css_var_slug(k)}: {v};")
        lines.append("}")
        return "\n".join(lines) + "\n"

    if norm_fmt == "tailwind":
        lines = [
            f"/* Tailwind v4 @theme — {header_title} (group: {spec.group}) */",
            "@theme {",
        ]
        for k, v in tokens.colors.items():
            lines.append(f"  --color-{_css_var_slug(k)}: {v};")
        for k, v in tokens.fonts.items():
            lines.append(f"  --font-{_css_var_slug(k)}: {v};")
        for k, v in tokens.font_sizes.items():
            lines.append(f"  --text-{_css_var_slug(k)}: {v};")
        for k, v in tokens.radii.items():
            lines.append(f"  --radius-{_css_var_slug(k)}: {v};")
        for k, v in tokens.spacing.items():
            lines.append(f"  --spacing-{_css_var_slug(k)}: {v};")
        lines.append("}")
        return "\n".join(lines) + "\n"

    # w3c-json (W3C Design Tokens Community Group format)
    doc: dict[str, Any] = {
        "$description": f"Design tokens for {header_title} (group: {spec.group})",
        "$extensions": {
            "genimages": {
                "group": spec.group,
                "world_id": spec.world_id,
                "color_strategy": spec.color_strategy.value,
            }
        },
    }
    if tokens.colors:
        doc["color"] = {_css_var_slug(k): {"$type": "color", "$value": v} for k, v in tokens.colors.items()}
    if tokens.fonts:
        doc["fontFamily"] = {
            _css_var_slug(k): {"$type": "fontFamily", "$value": v} for k, v in tokens.fonts.items()
        }
    if tokens.font_sizes:
        doc["fontSize"] = {
            _css_var_slug(k): {"$type": "dimension", "$value": v} for k, v in tokens.font_sizes.items()
        }
    if tokens.radii:
        doc["borderRadius"] = {
            _css_var_slug(k): {"$type": "dimension", "$value": v} for k, v in tokens.radii.items()
        }
    if tokens.spacing:
        doc["spacing"] = {
            _css_var_slug(k): {"$type": "dimension", "$value": v} for k, v in tokens.spacing.items()
        }
    return json.dumps(doc, ensure_ascii=False, indent=2) + "\n"


@dataclass
class CodeRecipe:
    """Verified production code recipe reflowed back into a StyleFamily / ConceptWorld."""

    id: str
    title: str
    family_id: str
    world_id: str = ""
    framework: str = "react-vite"
    token_snippet: str = ""
    layout_pattern: str = ""
    motion_rules: list[str] = field(default_factory=list)
    verification_evidence: dict[str, Any] = field(default_factory=dict)
    verified_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not SLUG_ID_RE.match(self.id):
            raise ValueError(f"CodeRecipe.id 必须为小写连字符 slug：{self.id!r}")
        if not self.title.strip():
            raise ValueError("CodeRecipe.title 不能为空")
        if not self.family_id.strip():
            raise ValueError("CodeRecipe.family_id 不能为空")
        hard = self.verification_evidence.get("probe_hard_defects")
        if hard is None or int(hard) != 0:
            raise ValueError("CodeRecipe 准入门禁：verification_evidence.probe_hard_defects 必须明确为 0")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "family_id": self.family_id,
            "world_id": self.world_id,
            "framework": self.framework,
            "token_snippet": self.token_snippet,
            "layout_pattern": self.layout_pattern,
            "motion_rules": list(self.motion_rules),
            "verification_evidence": dict(self.verification_evidence),
            "verified_at": self.verified_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "CodeRecipe":
        raw_motion = data.get("motion_rules")
        motion = [str(x).strip() for x in (raw_motion or []) if str(x).strip()] if isinstance(raw_motion, list) else []
        ev = data.get("verification_evidence")
        recipe = cls(
            id=str(data.get("id", "")).strip().lower(),
            title=str(data.get("title", "")).strip(),
            family_id=str(data.get("family_id", "")).strip().lower(),
            world_id=str(data.get("world_id", "")).strip().lower(),
            framework=str(data.get("framework", "react-vite")).strip() or "react-vite",
            token_snippet=str(data.get("token_snippet", "")).strip(),
            layout_pattern=str(data.get("layout_pattern", "")).strip(),
            motion_rules=motion,
            verification_evidence=dict(ev) if isinstance(ev, dict) else {},
            verified_at=str(data.get("verified_at") or _now_iso()),
        )
        recipe.validate()
        return recipe

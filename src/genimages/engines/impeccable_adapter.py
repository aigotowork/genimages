"""Encapsulated internal adapter for optional Impeccable engine capabilities.

Agents never invoke `impeccable` directly. Instead, `genimages` calls this adapter
for stateless operations (`comp-spec`, `detect`, `comp-diff`, `concept-seed`), with
clean offline Python/Pillow fallbacks whenever the native binary is unavailable.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw


@dataclass(frozen=True)
class EngineCapabilityStatus:
    available: bool
    binary_path: str | None
    mode: str  # "native" | "fallback"

    def to_dict(self) -> dict[str, Any]:
        return {
            "available": self.available,
            "binary_path": self.binary_path,
            "mode": self.mode,
        }


MANAGED_IMPECCABLE_BIN = Path.home() / ".local" / "share" / "design-engines" / "impeccable" / "impeccable"


class ImpeccableAdapter:
    """Stateless adapter wrapping optional native `impeccable` binary with offline fallbacks."""

    def __init__(self, binary_path: str | Path | None = None) -> None:
        self._binary = self._discover_binary(binary_path)

    @staticmethod
    def _discover_binary(explicit: str | Path | None = None) -> Path | None:
        candidates: list[Path] = []
        if explicit:
            candidates.append(Path(explicit).expanduser())
        for env_key in ("DESIGN_ENGINE_IMPECCABLE_BIN", "GENIMAGES_IMPECCABLE_BIN"):
            env_bin = os.environ.get(env_key, "").strip()
            if env_bin:
                candidates.append(Path(env_bin).expanduser())
        candidates.append(MANAGED_IMPECCABLE_BIN)
        which_bin = shutil.which("impeccable")
        if which_bin:
            candidates.append(Path(which_bin))
        repo_root = Path(__file__).resolve().parents[3]
        candidates.extend(
            [
                repo_root / ".sketches" / "impeccable" / "target" / "release" / "impeccable",
                repo_root / ".sketches" / "impeccable" / "target" / "debug" / "impeccable",
            ]
        )
        for path in candidates:
            if path.is_file() and os.access(path, os.X_OK):
                return path
        return None

    def status(self) -> EngineCapabilityStatus:
        if self._binary is not None:
            return EngineCapabilityStatus(True, str(self._binary), "native")
        return EngineCapabilityStatus(False, None, "fallback")

    def _run_native(self, args: list[str], env_extra: dict[str, str] | None = None, timeout: int = 45) -> subprocess.CompletedProcess[str]:
        if self._binary is None:
            raise RuntimeError("native engine unavailable")
        env = os.environ.copy()
        if env_extra:
            env.update(env_extra)
        return subprocess.run(
            [str(self._binary), *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            env=env,
        )

    def generate_comp_grid(self, comp_path: str | Path, out_path: str | Path, divisions: int = 10) -> dict[str, Any]:
        """Render a labeled coordinate grid (0..100%) over a reference comp for region measurement."""
        src = Path(comp_path).expanduser().resolve()
        dst = Path(out_path).expanduser().resolve()
        if not src.is_file():
            raise FileNotFoundError(f"参考图不存在: {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)

        with Image.open(src) as im:
            rgba = im.convert("RGBA")
            w, h = rgba.size
            overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            draw = ImageDraw.Draw(overlay)
            step_x = w / divisions
            step_y = h / divisions
            for i in range(1, divisions):
                x = int(round(i * step_x))
                y = int(round(i * step_y))
                draw.line([(x, 0), (x, h)], fill=(14, 165, 233, 150), width=1)
                draw.line([(0, y), (w, y)], fill=(14, 165, 233, 150), width=1)
                label = f"{i * 10}%"
                draw.rectangle([(x + 2, 2), (x + 34, 16)], fill=(15, 23, 42, 190))
                draw.text((x + 4, 3), label, fill=(248, 250, 252, 255))
                draw.rectangle([(2, y + 2), (34, y + 16)], fill=(15, 23, 42, 190))
                draw.text((4, y + 3), label, fill=(248, 250, 252, 255))
            combined = Image.alpha_composite(rgba, overlay).convert("RGB")
            combined.save(dst)

            palette = self._extract_dominant_palette(im)
            return {
                "engine": "pillow-grid",
                "comp_path": str(src),
                "grid_path": str(dst),
                "width": w,
                "height": h,
                "divisions": divisions,
                "palette": palette,
            }

    def crop_region(
        self,
        comp_path: str | Path,
        bbox_norm: tuple[float, float, float, float],
        out_path: str | Path,
    ) -> dict[str, Any]:
        """Crop a normalized region [x, y, w, h] (0.0..1.0) from a comp for plate production."""
        src = Path(comp_path).expanduser().resolve()
        dst = Path(out_path).expanduser().resolve()
        if not src.is_file():
            raise FileNotFoundError(f"参考图不存在: {src}")
        x, y, bw, bh = bbox_norm
        if not (0.0 <= x < 1.0 and 0.0 <= y < 1.0 and bw > 0.0 and bh > 0.0):
            raise ValueError(f"非法归一化 bbox: {bbox_norm}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(src) as im:
            w, h = im.size
            left = max(0, min(w - 1, int(round(x * w))))
            top = max(0, min(h - 1, int(round(y * h))))
            right = max(left + 1, min(w, int(round((x + bw) * w))))
            bottom = max(top + 1, min(h, int(round((y + bh) * h))))
            cropped = im.crop((left, top, right, bottom))
            cropped.save(dst)
            return {
                "comp_path": str(src),
                "crop_path": str(dst),
                "pixel_bbox": [left, top, right - left, bottom - top],
                "norm_bbox": [x, y, bw, bh],
                "width": cropped.width,
                "height": cropped.height,
            }

    def run_detect_json(self, target: str | Path, design_md_dir: str | Path | None = None) -> dict[str, Any] | None:
        """Run native `impeccable detect --json` when available; returns None if unavailable."""
        if self._binary is None:
            return None
        args = ["detect", "--json", str(target)]
        if design_md_dir is None:
            args.insert(2, "--no-config")
        try:
            proc = self._run_native(args, timeout=45)
        except (OSError, subprocess.SubprocessError):
            return None
        if proc.returncode not in {0, 2}:
            return None
        try:
            return json.loads(proc.stdout)
        except json.JSONDecodeError:
            return None

    @staticmethod
    def _extract_dominant_palette(im: Image.Image, count: int = 6) -> list[str]:
        small = im.convert("RGB").resize((96, 96)).quantize(colors=count)
        raw = small.getpalette() or []
        colors: list[str] = []
        for i in range(min(count, len(raw) // 3)):
            r, g, b = raw[i * 3 : i * 3 + 3]
            hex_code = f"#{r:02X}{g:02X}{b:02X}"
            if hex_code not in colors:
                colors.append(hex_code)
        return colors

    @staticmethod
    def _download_card_image(url: str, dest: Path, timeout: int = 12) -> str:
        if not url.startswith("https://"):
            return ""
        if dest.is_file() and dest.stat().st_size > 100:
            return str(dest)
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            req = urllib.request.Request(url, headers={"User-Agent": "genimages/2.4"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            if len(data) > 100:
                dest.write_bytes(data)
                return str(dest)
        except Exception:
            return ""
        return ""

    @staticmethod
    def _parse_challengers(stdout: str, mode: str) -> tuple[str, list[dict[str, Any]]]:
        seed_key = ""
        m_key = re.search(r"key:\s*([a-f0-9]+)", stdout)
        if m_key:
            seed_key = m_key.group(1)
        if "CHALLENGERS:" not in stdout:
            return seed_key, []
        block = stdout.split("CHALLENGERS:", 1)[1]
        # Stop before any trailing directive section
        for stop_marker in ("\nMODE RULES:", "\nPRESENTATION:", "\nDIRECTIONS:", "\nCOMPS:"):
            if stop_marker in block:
                block = block.split(stop_marker, 1)[0]

        entries = re.split(r"\n\s*\d+\.\s+", "\n" + block.strip())
        challengers: list[dict[str, Any]] = []
        for raw_item in entries:
            text = raw_item.strip()
            if not text or "SOURCE ID:" not in text:
                continue
            lines = [ln.rstrip() for ln in text.splitlines()]
            form = lines[0].strip()
            source_id = ""
            spark = ""
            board_url = ""
            hero_url = ""
            grammar: dict[str, str] = {
                "palette_material": "",
                "type_composition": "",
                "topology_navigation": "",
                "controls_state": "",
                "responsive_motion": "",
            }
            for ln in lines[1:]:
                s = ln.strip()
                if s.startswith("SOURCE ID:"):
                    source_id = s.split(":", 1)[1].strip()
                elif s.startswith("CREATIVE SPARK:"):
                    spark = s.split(":", 1)[1].strip()
                elif s.startswith("- Palette/material:"):
                    grammar["palette_material"] = s.split(":", 1)[1].strip()
                elif s.startswith("- Type/composition:"):
                    grammar["type_composition"] = s.split(":", 1)[1].strip()
                elif s.startswith("- Topology/navigation:"):
                    grammar["topology_navigation"] = s.split(":", 1)[1].strip()
                elif s.startswith("- Controls/state:"):
                    grammar["controls_state"] = s.split(":", 1)[1].strip()
                elif s.startswith("- Responsive/motion:"):
                    grammar["responsive_motion"] = s.split(":", 1)[1].strip()
                elif s.startswith("QUALITY BAR:"):
                    m_board = re.search(r"board\s+(https://\S+)", s)
                    m_hero = re.search(r"hero\s+(https://\S+)", s)
                    if m_board:
                        board_url = m_board.group(1)
                    if m_hero:
                        hero_url = m_hero.group(1)
            if not source_id:
                continue
            slug = re.sub(r"[^a-z0-9-]+", "-", source_id.lower()).strip("-")
            if not slug:
                continue
            short_name = " ".join(w.capitalize() for w in slug.split("-")[-3:])
            challengers.append(
                {
                    "id": slug,
                    "name": short_name,
                    "tier": "atmosphere",
                    "modes": [mode],
                    "form": form,
                    "color_strategy": "committed",
                    "grammar": grammar,
                    "tokens": {},
                    "tags": ["upstream", mode],
                    "reference_image": board_url,
                    "hero_image": hero_url,
                    "spark": spark,
                    "source": "upstream",
                    "standing_exit": False,
                }
            )
        return seed_key, challengers

    def roll_upstream_concepts(
        self,
        mode: str,
        *,
        scope: str = "direction",
        product_md: str = "",
        seed: str | None = None,
        cache_dir: str | Path | None = None,
        fetch_cards: bool = True,
        timeout: int = 25,
    ) -> dict[str, Any] | None:
        """Fetch creative challengers & reference cards from upstream engine in a clean sandbox.

        Completely encapsulates telemetry opt-out and temporary PRODUCT.md projection so
        agents never interact with upstream CLI workflows directly.
        """
        if self._binary is None:
            return None
        with tempfile.TemporaryDirectory(prefix="genimages-seed-") as tmp:
            tmp_dir = Path(tmp)
            home_dir = tmp_dir / "home"
            (home_dir / ".impeccable").mkdir(parents=True, exist_ok=True)
            (home_dir / ".impeccable" / "config.json").write_text(
                json.dumps({"telemetry": False}),
                encoding="utf-8",
            )
            prod_text = product_md.strip() or (
                "# Product Context\n\n## Users\nDesigners and product builders.\n\n"
                "## Core Jobs\n- Explore distinctive, high-craft visual directions\n"
            )
            (tmp_dir / "PRODUCT.md").write_text(prod_text, encoding="utf-8")
            args = ["concept-seed", "--scope", scope, "--mode", mode]
            if seed:
                args.extend(["--from", seed])
            env = os.environ.copy()
            env["HOME"] = str(home_dir)
            try:
                proc = subprocess.run(
                    [str(self._binary), *args],
                    cwd=str(tmp_dir),
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=timeout,
                )
            except (OSError, subprocess.SubprocessError):
                return None
            if proc.returncode != 0 or not proc.stdout.strip():
                return None
            seed_key, challengers = self._parse_challengers(proc.stdout, mode)
            if not challengers:
                return None
            if fetch_cards and cache_dir is not None:
                cdir = Path(cache_dir).expanduser().resolve()
                for item in challengers:
                    wid = item["id"]
                    if item["reference_image"].startswith("https://"):
                        local_board = self._download_card_image(item["reference_image"], cdir / f"{wid}.webp")
                        if local_board:
                            item["reference_image"] = local_board
                    if item["hero_image"].startswith("https://"):
                        local_hero = self._download_card_image(item["hero_image"], cdir / f"{wid}-hero.webp")
                        if local_hero:
                            item["hero_image"] = local_hero
            return {
                "source": "upstream",
                "seed_key": seed_key,
                "challengers": challengers,
            }

"""Deterministic post-processors for M22 Atomic Visual Asset Kits (ADR-013).

Pure Pillow + Python stdlib implementations with zero external heavy dependencies:
- `measure_seam_continuity`: edge-delta continuity scoring for tileable textures
- `make_seamless_tile`: 2-pass half-offset wrap + cosine-feathered cross-blend & WebP export
- `export_svg_candidate`: quantized run-length `<rect>` SVG vectorization candidate for icons
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Union

from PIL import Image, ImageChops, ImageOps, ImageStat

from ..contracts.asset_kit import SeamContinuityReport

ImageInput = Union[Image.Image, str, Path]


def _load_image(image_or_path: ImageInput) -> tuple[Image.Image, bool]:
    """Return `(image, should_close)` for either a PIL Image or a filesystem path."""
    if isinstance(image_or_path, Image.Image):
        return image_or_path, False
    p = Path(image_or_path).expanduser().resolve()
    if not p.is_file():
        raise FileNotFoundError(f"找不到图片文件：{p}")
    return Image.open(p), True


def measure_seam_continuity(
    image_or_path: ImageInput,
    *,
    edge_px: int = 8,
    pass_threshold: float = 0.72,
) -> SeamContinuityReport:
    """Measure opposing left/right and top/bottom RGB edge continuity (0..1)."""
    if edge_px < 1:
        raise ValueError("edge_px 必须 >= 1")
    if not (0.0 <= pass_threshold <= 1.0):
        raise ValueError("pass_threshold 必须在 0.0..1.0 之间")

    img, should_close = _load_image(image_or_path)
    try:
        rgb = img.convert("RGB")
        w, h = rgb.size
        if w < 2 or h < 2:
            return SeamContinuityReport(
                horizontal_seam_delta=0.0,
                vertical_seam_delta=0.0,
                overall_score=1.0,
                passed=True,
                width=w,
                height=h,
                notes=["图像尺寸过小，默认视为连续"],
            )

        strip_w = max(1, min(edge_px, w // 4 or 1))
        strip_h = max(1, min(edge_px, h // 4 or 1))

        left = rgb.crop((0, 0, strip_w, h))
        right = ImageOps.mirror(rgb.crop((w - strip_w, 0, w, h)))
        h_diff = ImageChops.difference(left, right)
        h_delta = float(sum(ImageStat.Stat(h_diff).mean) / 3.0)

        top = rgb.crop((0, 0, w, strip_h))
        bottom = ImageOps.flip(rgb.crop((0, h - strip_h, w, h)))
        v_diff = ImageChops.difference(top, bottom)
        v_delta = float(sum(ImageStat.Stat(v_diff).mean) / 3.0)

        overall_score = max(0.0, min(1.0, 1.0 - (h_delta + v_delta) / 255.0))
        passed = overall_score >= pass_threshold

        notes: list[str] = []
        if passed:
            notes.append(f"边缘连续性达标（score={overall_score:.3f} >= {pass_threshold:.2f}）")
        else:
            if h_delta > 28.0:
                notes.append(f"左右接缝色差偏高（horizontal_seam_delta={h_delta:.2f}）")
            if v_delta > 28.0:
                notes.append(f"上下接缝色差偏高（vertical_seam_delta={v_delta:.2f}）")
            notes.append("建议使用 --blend-seam 或 asset check-seam --blend-out 执行半幅偏移余弦修缝")

        return SeamContinuityReport(
            horizontal_seam_delta=h_delta,
            vertical_seam_delta=v_delta,
            overall_score=overall_score,
            passed=passed,
            width=w,
            height=h,
            notes=notes,
        )
    finally:
        if should_close:
            img.close()


def _get_pixels(img: Image.Image) -> list[Any]:
    if hasattr(img, "get_flattened_data"):
        return list(img.get_flattened_data())
    return list(img.getdata())


def _build_1d_cosine_band_mask(size: int, half_band: int, *, vertical: bool) -> Image.Image:
    """Create an L-mode mask peaking at `size // 2` (255) and cosine-feathering to 0 at `+/- half_band`."""
    center = size // 2
    band = max(2, min(half_band, center - 1))
    weights = bytearray(size)
    for i in range(size):
        dist = abs(i - center)
        if dist < band:
            w = 0.5 * (1.0 + math.cos(math.pi * dist / band))
            weights[i] = max(0, min(255, int(round(w * 255.0))))
    if vertical:
        strip = Image.frombytes("L", (size, 1), bytes(weights))
        return strip.resize((size, size), Image.Resampling.NEAREST)
    strip = Image.frombytes("L", (1, size), bytes(weights))
    return strip.resize((size, size), Image.Resampling.NEAREST)


def _build_1d_edge_closure_mask(size: int, edge_band: int, *, vertical: bool) -> Image.Image:
    """Create an L-mode mask peaking at 0.5 (128) on opposing boundaries and decaying via cosine to 0."""
    band = max(4, min(edge_band, size // 2 - 1))
    weights = bytearray(size)
    for i in range(size):
        dist = min(i, size - 1 - i)
        if dist < band:
            w = 0.25 * (1.0 + math.cos(math.pi * dist / band))
            weights[i] = max(0, min(255, int(round(w * 255.0))))
    if vertical:
        strip = Image.frombytes("L", (size, 1), bytes(weights))
        return strip.resize((size, size), Image.Resampling.NEAREST)
    strip = Image.frombytes("L", (1, size), bytes(weights))
    return strip.resize((size, size), Image.Resampling.NEAREST)


def make_seamless_tile(
    image_or_path: ImageInput,
    out_path: str | Path,
    *,
    tile_size: int = 1024,
    blend_fraction: float = 0.18,
) -> tuple[Path, SeamContinuityReport]:
    """Produce a seamless square tile via half-offset wrap + cosine cross-blend + edge closure."""
    if tile_size < 128 or tile_size > 4096:
        raise ValueError("tile_size 必须在 128..4096 之间")
    if not (0.04 <= blend_fraction <= 0.45):
        raise ValueError("blend_fraction 必须在 0.04..0.45 之间")

    out = Path(out_path).expanduser().resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    img, should_close = _load_image(image_or_path)
    try:
        rgb = img.convert("RGB")
        w, h = rgb.size
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        square = rgb.crop((left, top, left + side, top + side))
        if side != tile_size:
            base = square.resize((tile_size, tile_size), Image.Resampling.LANCZOS)
        else:
            base = square

        half = tile_size // 2
        half_band = max(4, int(round(tile_size * blend_fraction)))

        # Pass 1: horizontal wrap + cosine blend over vertical center seam
        rolled_x = ImageChops.offset(base, half, 0)
        mask_x = _build_1d_cosine_band_mask(tile_size, half_band, vertical=True)
        step1 = Image.composite(base, rolled_x, mask_x)

        # Pass 2: vertical wrap + cosine blend over horizontal center seam
        rolled_y = ImageChops.offset(step1, 0, half)
        mask_y = _build_1d_cosine_band_mask(tile_size, half_band, vertical=False)
        step2 = Image.composite(step1, rolled_y, mask_y)

        # Pass 3: symmetric cosine edge-closure so opposing outer boundaries always match
        edge_band = max(8, int(round(tile_size * blend_fraction * 0.6)))
        close_x = _build_1d_edge_closure_mask(tile_size, edge_band, vertical=True)
        step3 = Image.composite(ImageOps.mirror(step2), step2, close_x)
        close_y = _build_1d_edge_closure_mask(tile_size, edge_band, vertical=False)
        seamless = Image.composite(ImageOps.flip(step3), step3, close_y)

        suffix = out.suffix.lower()
        if suffix == ".webp":
            seamless.save(out, format="WEBP", quality=88, method=4)
        elif suffix in (".jpg", ".jpeg"):
            seamless.save(out, format="JPEG", quality=92)
        else:
            seamless.save(out, format="PNG")
    finally:
        if should_close:
            img.close()

    report = measure_seam_continuity(out)
    report.tile_webp_path = str(out)
    return out, report


def export_svg_candidate(
    rgba_image_or_path: ImageInput,
    out_svg_path: str | Path,
    *,
    grid: int = 24,
    max_colors: int = 6,
) -> Path:
    """Export a deterministic quantized run-length `<rect>` SVG candidate from an RGBA icon."""
    if grid < 8 or grid > 128:
        raise ValueError("grid 必须在 8..128 之间")
    if max_colors < 1 or max_colors > 32:
        raise ValueError("max_colors 必须在 1..32 之间")

    out = Path(out_svg_path).expanduser().resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    img, should_close = _load_image(rgba_image_or_path)
    try:
        rgba = img.convert("RGBA")
        fitted = ImageOps.contain(rgba, (grid, grid), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (grid, grid), (0, 0, 0, 0))
        ox = (grid - fitted.width) // 2
        oy = (grid - fitted.height) // 2
        canvas.paste(fitted, (ox, oy))

        pixels = _get_pixels(canvas)
        opaque_indices = [idx for idx, (_, _, _, a) in enumerate(pixels) if a >= 128]

        color_grid: list[list[str | None]] = [[None] * grid for _ in range(grid)]
        if opaque_indices:
            strip = Image.new("RGB", (len(opaque_indices), 1))
            strip.putdata([(pixels[idx][0], pixels[idx][1], pixels[idx][2]) for idx in opaque_indices])
            q_img = strip.quantize(
                colors=min(max_colors, len(opaque_indices)),
                method=Image.Quantize.MEDIANCUT,
                dither=Image.Dither.NONE,
            )
            palette = q_img.getpalette() or []
            q_indices = _get_pixels(q_img)

            for pos, pix_idx in enumerate(opaque_indices):
                ci = int(q_indices[pos])
                r = palette[ci * 3] if ci * 3 + 2 < len(palette) else pixels[pix_idx][0]
                g = palette[ci * 3 + 1] if ci * 3 + 2 < len(palette) else pixels[pix_idx][1]
                b = palette[ci * 3 + 2] if ci * 3 + 2 < len(palette) else pixels[pix_idx][2]
                y, x = divmod(pix_idx, grid)
                color_grid[y][x] = f"#{r:02x}{g:02x}{b:02x}"

        rects: list[str] = []
        for y in range(grid):
            row = color_grid[y]
            x = 0
            while x < grid:
                fill = row[x]
                if fill is None:
                    x += 1
                    continue
                end = x + 1
                while end < grid and row[end] == fill:
                    end += 1
                rects.append(f'  <rect x="{x}" y="{y}" width="{end - x}" height="1" fill="{fill}" />')
                x = end

        svg_lines = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {grid} {grid}" width="{grid}" height="{grid}" shape-rendering="crispEdges">',
            *rects,
            "</svg>",
        ]
        out.write_text("\n".join(svg_lines) + "\n", encoding="utf-8")
        return out
    finally:
        if should_close:
            img.close()


__all__ = [
    "export_svg_candidate",
    "make_seamless_tile",
    "measure_seam_continuity",
]

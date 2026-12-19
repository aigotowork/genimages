"""Transparent frame alignment and GIF / animated WebP composer (with ping-pong & trajectory cropping)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from ..contracts.models import ArtifactKind, ArtifactRecord


def _rgba_to_transparent_p(frame: Image.Image) -> Image.Image:
    """Quantize an RGBA image to a 256-color palette with index 255 reserved for transparency."""
    rgba = np.array(frame.convert("RGBA"), dtype=np.uint8)
    alpha = rgba[:, :, 3]
    transparent_mask = alpha < 96

    rgb_img = Image.fromarray(rgba[:, :, :3], mode="RGB")
    quantized = rgb_img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    palette = list(quantized.getpalette() or [])
    if len(palette) < 768:
        palette.extend([0] * (768 - len(palette)))
    palette[255 * 3 : 255 * 3 + 3] = [0, 0, 0]

    indices = np.array(quantized, dtype=np.uint8)
    indices[transparent_mask] = 255
    out = Image.fromarray(indices, mode="P")
    out.putpalette(palette[:768])
    out.info["transparency"] = 255
    return out


def compose_gif_and_webp(
    frame_records: list[ArtifactRecord],
    run_dir: Path,
    out_dir: Path,
    *,
    delay_ms: int = 50,
    loop: int = 0,
    align: str = "cell",
    padding: int = 4,
    ping_pong: bool = False,
) -> list[ArtifactRecord]:
    """Align transparent sprite frames onto a uniform canvas and export GIF + animated WebP."""
    if not frame_records:
        return []
    out_dir.mkdir(parents=True, exist_ok=True)

    loaded: list[tuple[ArtifactRecord, Image.Image]] = []
    for rec in frame_records:
        p = run_dir / rec.path
        if p.is_file():
            loaded.append((rec, Image.open(p).convert("RGBA")))
    if not loaded:
        return []

    aligned_rgba: list[Image.Image] = []
    if align == "cell":
        cell_w = max(int((rec.metadata.get("cell_size") or [img.width, img.height])[0]) for rec, img in loaded)
        cell_h = max(int((rec.metadata.get("cell_size") or [img.width, img.height])[1]) for rec, img in loaded)
        placed: list[Image.Image] = []
        ux0, uy0, ux1, uy1 = cell_w, cell_h, 0, 0
        for rec, img in loaded:
            canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
            ox, oy = rec.metadata.get("offset_in_cell") or [(cell_w - img.width) // 2, (cell_h - img.height) // 2]
            dx = max(0, min(cell_w - img.width, int(ox)))
            dy = max(0, min(cell_h - img.height, int(oy)))
            canvas.paste(img, (dx, dy), img)
            placed.append(canvas)
            ux0 = min(ux0, dx)
            uy0 = min(uy0, dy)
            ux1 = max(ux1, dx + img.width)
            uy1 = max(uy1, dy + img.height)
        cx0 = max(0, ux0 - padding)
        cy0 = max(0, uy0 - padding)
        cx1 = min(cell_w, ux1 + padding)
        cy1 = min(cell_h, uy1 + padding)
        if cx1 <= cx0 or cy1 <= cy0:
            cx0, cy0, cx1, cy1 = 0, 0, cell_w, cell_h
        canvas_w, canvas_h = cx1 - cx0, cy1 - cy0
        aligned_rgba = [frame.crop((cx0, cy0, cx1, cy1)) for frame in placed]
    else:
        canvas_w = max(img.width for _, img in loaded) + padding * 2
        canvas_h = max(img.height for _, img in loaded) + padding * 2
        for rec, img in loaded:
            canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
            if align == "bottom-center":
                dx = (canvas_w - img.width) // 2
                dy = canvas_h - img.height - padding
            else:
                dx = (canvas_w - img.width) // 2
                dy = (canvas_h - img.height) // 2
            canvas.paste(img, (dx, dy), img)
            aligned_rgba.append(canvas)

    if ping_pong and len(aligned_rgba) > 2:
        aligned_rgba = [*aligned_rgba, *reversed(aligned_rgba[1:-1])]

    artifacts: list[ArtifactRecord] = []
    duration = max(10, int(delay_ms))
    source_raw = frame_records[0].source_raw
    meta_common = {
        "frame_count": len(aligned_rgba),
        "source_frame_count": len(loaded),
        "delay_ms": duration,
        "fps": round(1000.0 / duration, 2),
        "loop": loop,
        "align": align,
        "ping_pong": ping_pong,
    }

    gif_frames = [_rgba_to_transparent_p(f) for f in aligned_rgba]
    gif_path = out_dir / "animation.gif"
    gif_frames[0].save(
        gif_path,
        format="GIF",
        save_all=True,
        append_images=gif_frames[1:],
        duration=duration,
        loop=loop,
        disposal=2,
        transparency=255,
        optimize=False,
    )
    artifacts.append(
        ArtifactRecord(
            id="animation_gif",
            kind=ArtifactKind.ANIMATION_GIF,
            path=str(gif_path.relative_to(run_dir)),
            width=canvas_w,
            height=canvas_h,
            file_size=gif_path.stat().st_size,
            source_raw=source_raw,
            label="Animation (GIF)",
            metadata=dict(meta_common),
        )
    )

    webp_path = out_dir / "animation.webp"
    try:
        aligned_rgba[0].save(
            webp_path,
            format="WEBP",
            save_all=True,
            append_images=aligned_rgba[1:],
            duration=duration,
            loop=loop,
            lossless=True,
            method=4,
        )
        artifacts.append(
            ArtifactRecord(
                id="animation_webp",
                kind=ArtifactKind.ANIMATION_WEBP,
                path=str(webp_path.relative_to(run_dir)),
                width=canvas_w,
                height=canvas_h,
                file_size=webp_path.stat().st_size,
                source_raw=source_raw,
                label="Animation (WebP Alpha)",
                metadata=dict(meta_common),
            )
        )
    except OSError:
        pass

    return artifacts

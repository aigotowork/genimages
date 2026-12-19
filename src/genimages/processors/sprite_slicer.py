"""Grid-aware & connected-component sprite slicer with transparent PNG export."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from ..contracts.models import ArtifactKind, ArtifactRecord, BoundingBox
from .background import connected_components_bboxes, remove_edge_background


def _trim_rgba(img: Image.Image, padding: int = 4) -> tuple[Image.Image, tuple[int, int, int, int]] | None:
    arr = np.array(img, dtype=np.uint8)
    alpha = arr[:, :, 3]
    ys, xs = np.nonzero(alpha > 12)
    if len(ys) == 0:
        return None
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    cropped = img.crop((x0, y0, x1, y1))
    if padding <= 0:
        return cropped, (x0, y0, x1, y1)
    cw, ch = cropped.size
    canvas = Image.new("RGBA", (cw + padding * 2, ch + padding * 2), (0, 0, 0, 0))
    canvas.paste(cropped, (padding, padding), cropped)
    return canvas, (x0, y0, x1, y1)


def _grid_seam_contamination(alpha: np.ndarray, cols: int, lines: int) -> float:
    """Measure fraction of opaque pixels lying directly on expected grid boundaries."""
    h, w = alpha.shape
    seam_pixels: list[np.ndarray] = []
    for c in range(1, cols):
        x = int(round(c * w / cols))
        x0, x1 = max(0, x - 1), min(w, x + 2)
        seam_pixels.append((alpha[:, x0:x1] > 24).reshape(-1))
    for r in range(1, lines):
        y = int(round(r * h / lines))
        y0, y1 = max(0, y - 1), min(h, y + 2)
        seam_pixels.append((alpha[y0:y1, :] > 24).reshape(-1))
    if not seam_pixels:
        return 0.0
    all_seams = np.concatenate(seam_pixels)
    return float(all_seams.mean()) if all_seams.size else 0.0


def slice_sprite_sheet(
    raw_path: Path,
    out_dir: Path,
    run_dir: Path,
    *,
    cols: int,
    lines: int,
    bg_color: str = "#FFFFFF",
    tolerance: int = 28,
    padding: int = 4,
    remove_holes: bool = False,
    items: tuple[str, ...] = (),
    kind: ArtifactKind = ArtifactKind.SPRITE_ASSET,
    max_count: int | None = None,
    file_prefix: str = "sprite",
    force_grid: bool = False,
) -> tuple[list[ArtifactRecord], dict[str, Any]]:
    """Slice a sprite sheet into transparent PNG assets."""
    out_dir.mkdir(parents=True, exist_ok=True)
    raw_img = Image.open(raw_path).convert("RGBA")
    full_w, full_h = raw_img.size
    source_rel = str(raw_path.relative_to(run_dir))

    full_rgba, bg_meta = remove_edge_background(
        raw_img,
        bg_color=bg_color,
        tolerance=tolerance,
        remove_holes=remove_holes,
    )
    alpha_full = np.array(full_rgba, dtype=np.uint8)[:, :, 3]
    seam_ratio = _grid_seam_contamination(alpha_full, cols, lines)
    use_grid = force_grid or seam_ratio <= 0.18

    records: list[ArtifactRecord] = []
    limit = max_count if max_count is not None else cols * lines

    if use_grid:
        strategy = "grid"
        cell_w = full_w / cols
        cell_h = full_h / lines
        seq = 0
        for r in range(lines):
            for c in range(cols):
                if len(records) >= limit:
                    break
                x0 = int(round(c * cell_w))
                y0 = int(round(r * cell_h))
                x1 = int(round((c + 1) * cell_w))
                y1 = int(round((r + 1) * cell_h))
                cell_raw = raw_img.crop((x0, y0, x1, y1))
                cell_rgba, _ = remove_edge_background(
                    cell_raw,
                    bg_color=bg_color,
                    tolerance=tolerance,
                    remove_holes=remove_holes,
                )
                trimmed = _trim_rgba(cell_rgba, padding=padding)
                if trimmed is None:
                    continue
                sprite_img, (tx0, ty0, tx1, ty1) = trimmed
                seq += 1
                item_label = items[seq - 1] if seq - 1 < len(items) else f"{file_prefix}_{seq:03d}"
                filename = f"{file_prefix}_{seq:03d}.png"
                out_path = out_dir / filename
                sprite_img.save(out_path, format="PNG")
                sw, sh = sprite_img.size
                records.append(
                    ArtifactRecord(
                        id=f"{file_prefix}_{seq:03d}",
                        kind=kind,
                        path=str(out_path.relative_to(run_dir)),
                        width=sw,
                        height=sh,
                        file_size=out_path.stat().st_size,
                        source_raw=source_rel,
                        label=item_label,
                        grid_row=r,
                        grid_col=c,
                        frame_index=seq - 1 if kind == ArtifactKind.GIF_FRAME else None,
                        bbox=BoundingBox(
                            x=x0 + tx0,
                            y=y0 + ty0,
                            width=tx1 - tx0,
                            height=ty1 - ty0,
                            canvas_width=full_w,
                            canvas_height=full_h,
                        ),
                        metadata={
                            "cell_box": [x0, y0, x1, y1],
                            "offset_in_cell": [tx0, ty0],
                            "cell_size": [x1 - x0, y1 - y0],
                        },
                    )
                )
    else:
        strategy = "connected-components-fallback"
        # Downscale alpha for fast connected components on 4K sheets
        scale = min(1.0, 960.0 / max(full_w, full_h))
        w_small = max(1, int(round(full_w * scale)))
        h_small = max(1, int(round(full_h * scale)))
        small_alpha = np.array(
            Image.fromarray(alpha_full).resize((w_small, h_small), Image.Resampling.BILINEAR),
            dtype=np.uint8,
        )
        fg_mask = small_alpha > 20
        min_area = max(16, int((w_small * h_small) / max(1, cols * lines * 40)))
        boxes = connected_components_bboxes(fg_mask, min_area=min_area)
        # Sort by row then col
        row_h = max(10.0, h_small / max(1, lines) * 0.6)
        boxes.sort(key=lambda b: (int(b[1] / row_h), b[0]))
        inv_x = full_w / w_small
        inv_y = full_h / h_small
        for seq, (bx0, by0, bx1, by1) in enumerate(boxes[:limit], 1):
            fx0 = max(0, int(round(bx0 * inv_x)) - 2)
            fy0 = max(0, int(round(by0 * inv_y)) - 2)
            fx1 = min(full_w, int(round(bx1 * inv_x)) + 2)
            fy1 = min(full_h, int(round(by1 * inv_y)) + 2)
            patch = full_rgba.crop((fx0, fy0, fx1, fy1))
            trimmed = _trim_rgba(patch, padding=padding)
            if trimmed is None:
                continue
            sprite_img, (tx0, ty0, tx1, ty1) = trimmed
            item_label = items[seq - 1] if seq - 1 < len(items) else f"{file_prefix}_{seq:03d}"
            filename = f"{file_prefix}_{seq:03d}.png"
            out_path = out_dir / filename
            sprite_img.save(out_path, format="PNG")
            sw, sh = sprite_img.size
            records.append(
                ArtifactRecord(
                    id=f"{file_prefix}_{seq:03d}",
                    kind=kind,
                    path=str(out_path.relative_to(run_dir)),
                    width=sw,
                    height=sh,
                    file_size=out_path.stat().st_size,
                    source_raw=source_rel,
                    label=item_label,
                    grid_row=(seq - 1) // cols,
                    grid_col=(seq - 1) % cols,
                    frame_index=seq - 1 if kind == ArtifactKind.GIF_FRAME else None,
                    bbox=BoundingBox(
                        x=fx0 + tx0,
                        y=fy0 + ty0,
                        width=tx1 - tx0,
                        height=ty1 - ty0,
                        canvas_width=full_w,
                        canvas_height=full_h,
                    ),
                )
            )

    summary = {
        "strategy": strategy,
        "seam_contamination": round(seam_ratio, 4),
        "extracted_count": len(records),
        "expected_grid": f"{cols}x{lines}",
        **bg_meta,
    }
    return records, summary

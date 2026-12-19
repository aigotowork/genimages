"""Automatic frame detection and slicing for mobile app prototype sheets."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from ..contracts.models import ArtifactKind, ArtifactRecord, BoundingBox
from .background import (
    connected_components_bboxes,
    detect_border_bg_color,
    edge_flood_fill_mask,
    hex_to_rgb,
    morph_dilate,
    morph_erode,
)


def _merge_overlapping_boxes(boxes: list[tuple[int, int, int, int]], pad: int = 4) -> list[tuple[int, int, int, int]]:
    if not boxes:
        return []
    merged = list(boxes)
    changed = True
    while changed:
        changed = False
        next_boxes: list[tuple[int, int, int, int]] = []
        used = [False] * len(merged)
        for i in range(len(merged)):
            if used[i]:
                continue
            ax0, ay0, ax1, ay1 = merged[i]
            used[i] = True
            for j in range(i + 1, len(merged)):
                if used[j]:
                    continue
                bx0, by0, bx1, by1 = merged[j]
                inter_x0 = max(ax0 - pad, bx0 - pad)
                inter_y0 = max(ay0 - pad, by0 - pad)
                inter_x1 = min(ax1 + pad, bx1 + pad)
                inter_y1 = min(ay1 + pad, by1 + pad)
                if inter_x1 > inter_x0 and inter_y1 > inter_y0:
                    ax0 = min(ax0, bx0)
                    ay0 = min(ay0, by0)
                    ax1 = max(ax1, bx1)
                    ay1 = max(ay1, by1)
                    used[j] = True
                    changed = True
            next_boxes.append((ax0, ay0, ax1, ay1))
        merged = next_boxes
    return merged


def _sort_reading_order(boxes: list[tuple[int, int, int, int]]) -> list[tuple[int, int, int, int]]:
    if not boxes:
        return []
    heights = [b[3] - b[1] for b in boxes]
    row_tol = max(20.0, float(np.median(heights)) * 0.4)
    sorted_by_y = sorted(boxes, key=lambda b: (b[1], b[0]))
    rows: list[list[tuple[int, int, int, int]]] = []
    for box in sorted_by_y:
        if not rows:
            rows.append([box])
            continue
        anchor_y = float(np.mean([b[1] for b in rows[-1]]))
        if abs(box[1] - anchor_y) <= row_tol:
            rows[-1].append(box)
        else:
            rows.append([box])
    ordered: list[tuple[int, int, int, int]] = []
    for row in rows:
        ordered.extend(sorted(row, key=lambda b: b[0]))
    return ordered


def _tight_crop_box(
    rgb_full: np.ndarray,
    box: tuple[int, int, int, int],
    bg_rgb: tuple[int, int, int],
    tolerance: int,
) -> tuple[int, int, int, int]:
    h, w = rgb_full.shape[:2]
    x0, y0, x1, y1 = max(0, box[0]), max(0, box[1]), min(w, box[2]), min(h, box[3])
    patch = rgb_full[y0:y1, x0:x1].astype(np.float32)
    if patch.size == 0:
        return x0, y0, x1, y1
    bg_vec = np.array(bg_rgb, dtype=np.float32)
    dist = np.linalg.norm(patch - bg_vec, axis=2)
    fg = dist > float(tolerance)
    ys, xs = np.nonzero(fg)
    if len(ys) == 0:
        return x0, y0, x1, y1
    return (
        x0 + int(xs.min()),
        y0 + int(ys.min()),
        x0 + int(xs.max()) + 1,
        y0 + int(ys.max()) + 1,
    )


def slice_proto_frames(
    raw_path: Path,
    out_dir: Path,
    run_dir: Path,
    *,
    bg_color: str = "#FFFFFF",
    tolerance: int = 16,
    screen_id: str | None = None,
    start_index: int = 1,
    frame_labels: list[str] | None = None,
) -> list[ArtifactRecord]:
    """Detect and crop separated UI prototype frames from a white-canvas sheet."""
    out_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(raw_path).convert("RGB")
    full_w, full_h = img.size

    # Downscale working mask for fast 4K detection
    max_dim = 960
    scale = min(1.0, max_dim / max(full_w, full_h))
    work_w = max(1, int(round(full_w * scale)))
    work_h = max(1, int(round(full_h * scale)))
    work_img = img.resize((work_w, work_h), Image.Resampling.BILINEAR) if scale < 1.0 else img
    work_rgb = np.array(work_img, dtype=np.uint8)

    detected_bg = detect_border_bg_color(work_rgb, border_px=3)
    if bg_color.lower() == "auto":
        bg_rgb = detected_bg
    else:
        req_rgb = hex_to_rgb(bg_color)
        diff = float(np.linalg.norm(np.array(detected_bg, dtype=np.float32) - np.array(req_rgb, dtype=np.float32)))
        bg_rgb = detected_bg if diff > 60.0 else req_rgb

    dist = np.linalg.norm(work_rgb.astype(np.float32) - np.array(bg_rgb, dtype=np.float32), axis=2)
    bg_mask = edge_flood_fill_mask(dist <= float(tolerance))
    fg_mask = ~bg_mask

    min_area = max(160, int(work_w * work_h * 0.008))
    min_side = max(24, int(min(work_w, work_h) * 0.05))

    # Stage 1: Direct bordered-frame detection (avoids bridging floating caption text above frames)
    direct_boxes = connected_components_bboxes(fg_mask, min_area=min_area)
    filtered = [b for b in direct_boxes if (b[2] - b[0]) >= min_side and (b[3] - b[1]) >= min_side]
    close_radius = max(2, int(round(min(work_w, work_h) * 0.006)))

    # Stage 2: Fallback to mild morphological closing only when frames have no outer border
    if not filtered:
        closed = morph_erode(morph_dilate(fg_mask, close_radius), max(1, close_radius - 1))
        raw_boxes = connected_components_bboxes(closed, min_area=max(120, int(work_w * work_h * 0.0035)))
        filtered = [b for b in raw_boxes if (b[2] - b[0]) >= min_side and (b[3] - b[1]) >= min_side]

    merged = _merge_overlapping_boxes(filtered, pad=2)
    ordered = _sort_reading_order(merged)

    full_rgb = np.array(img, dtype=np.uint8)
    inv_scale_x = full_w / work_w
    inv_scale_y = full_h / work_h

    final_boxes: list[tuple[int, int, int, int]] = []
    for bx0, by0, bx1, by1 in ordered:
        pad_full = int(round(6 * max(inv_scale_x, inv_scale_y)))
        fx0 = max(0, int(round(bx0 * inv_scale_x)) - pad_full)
        fy0 = max(0, int(round(by0 * inv_scale_y)) - pad_full)
        fx1 = min(full_w, int(round(bx1 * inv_scale_x)) + pad_full)
        fy1 = min(full_h, int(round(by1 * inv_scale_y)) + pad_full)
        tight = _tight_crop_box(full_rgb, (fx0, fy0, fx1, fy1), bg_rgb, tolerance)
        if (tight[2] - tight[0]) >= 32 and (tight[3] - tight[1]) >= 32:
            final_boxes.append(tight)

    # Fallback: if no frame boxes found, crop whole non-background area
    if not final_boxes:
        tight_all = _tight_crop_box(full_rgb, (0, 0, full_w, full_h), bg_rgb, tolerance)
        final_boxes = [tight_all]

    records: list[ArtifactRecord] = []
    source_rel = str(raw_path.relative_to(run_dir))
    prefix = f"{screen_id}_" if screen_id else ""
    for offset, (x0, y0, x1, y1) in enumerate(final_boxes):
        idx = start_index + offset
        crop = img.crop((x0, y0, x1, y1))
        semantic = frame_labels[offset] if (frame_labels and offset < len(frame_labels)) else ""
        if semantic:
            slug = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in semantic.lower()).strip("_")[:40]
            filename = f"{prefix}{slug}_{idx:02d}.png"
            label = f"{screen_id} · {semantic}" if screen_id else semantic
        elif len(final_boxes) == 1 and screen_id:
            filename = f"{prefix}frame_{idx:02d}.png"
            label = screen_id
        else:
            filename = f"{prefix}frame_{idx:02d}.png"
            label = f"{screen_id} #{offset + 1}" if screen_id else f"Frame {idx:02d}"
        out_path = out_dir / filename
        crop.save(out_path, format="PNG")
        w, h = crop.size
        aspect = round(w / h, 3) if h else 0.0
        frame_role = "screen" if h / max(1, w) >= 1.45 else "block_state"
        records.append(
            ArtifactRecord(
                id=f"{prefix}frame_{idx:02d}",
                kind=ArtifactKind.PROTO_FRAME,
                path=str(out_path.relative_to(run_dir)),
                width=w,
                height=h,
                file_size=out_path.stat().st_size,
                source_raw=source_rel,
                label=label,
                screen_id=screen_id,
                bbox=BoundingBox(
                    x=x0,
                    y=y0,
                    width=w,
                    height=h,
                    canvas_width=full_w,
                    canvas_height=full_h,
                ),
                metadata={
                    "frame_role": frame_role,
                    "aspect": aspect,
                    "bg_rgb": list(bg_rgb),
                },
            )
        )
    return records

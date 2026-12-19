"""Edge-connected flood-fill background removal and connected-component extraction."""

from __future__ import annotations

from collections import deque
from typing import Any

import numpy as np
from PIL import Image


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    text = hex_color.strip().lstrip("#")
    if len(text) == 3:
        text = "".join(c * 2 for c in text)
    return (int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16))


def detect_border_bg_color(rgb: np.ndarray, border_px: int = 3) -> tuple[int, int, int]:
    h, w = rgb.shape[:2]
    b = max(1, min(border_px, h // 4 or 1, w // 4 or 1))
    samples = np.concatenate(
        [
            rgb[:b, :, :].reshape(-1, 3),
            rgb[-b:, :, :].reshape(-1, 3),
            rgb[:, :b, :].reshape(-1, 3),
            rgb[:, -b:, :].reshape(-1, 3),
        ],
        axis=0,
    )
    med = np.median(samples, axis=0)
    return (int(round(med[0])), int(round(med[1])), int(round(med[2])))


def edge_flood_fill_mask(candidate: np.ndarray) -> np.ndarray:
    """Return boolean mask of pixels in `candidate` connected to any image border (4-connected)."""
    h, w = candidate.shape
    visited = np.zeros((h, w), dtype=bool)
    if h == 0 or w == 0:
        return visited

    queue: deque[tuple[int, int]] = deque()
    for x in range(w):
        if candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            queue.append((0, x))
        if candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            queue.append((h - 1, x))
    for y in range(1, h - 1):
        if candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            queue.append((y, 0))
        if candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            queue.append((y, w - 1))

    cand_list = candidate
    vis_list = visited
    while queue:
        cy, cx = queue.popleft()
        if cy > 0 and cand_list[cy - 1, cx] and not vis_list[cy - 1, cx]:
            vis_list[cy - 1, cx] = True
            queue.append((cy - 1, cx))
        if cy + 1 < h and cand_list[cy + 1, cx] and not vis_list[cy + 1, cx]:
            vis_list[cy + 1, cx] = True
            queue.append((cy + 1, cx))
        if cx > 0 and cand_list[cy, cx - 1] and not vis_list[cy, cx - 1]:
            vis_list[cy, cx - 1] = True
            queue.append((cy, cx - 1))
        if cx + 1 < w and cand_list[cy, cx + 1] and not vis_list[cy, cx + 1]:
            vis_list[cy, cx + 1] = True
            queue.append((cy, cx + 1))
    return visited


def _resolve_bg_rgb(rgb: np.ndarray, bg_color: str) -> tuple[tuple[int, int, int], str]:
    detected = detect_border_bg_color(rgb)
    if bg_color.lower() == "auto":
        return detected, "auto-border"
    requested = hex_to_rgb(bg_color)
    diff = float(np.linalg.norm(np.array(detected, dtype=np.float32) - np.array(requested, dtype=np.float32)))
    # If model drifted far from requested bg color, fall back to actual border color
    if diff > 90.0:
        return detected, "border-fallback"
    return requested, "specified"


def _filter_large_interior_holes(interior_mask: np.ndarray, min_hole_area: int) -> np.ndarray:
    """Keep only 4-connected interior background regions >= min_hole_area (preserves tiny specular highlights)."""
    h, w = interior_mask.shape
    if min_hole_area <= 1 or not np.any(interior_mask):
        return interior_mask
    visited = np.zeros((h, w), dtype=bool)
    kept = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(interior_mask)
    for idx in range(len(ys)):
        sy, sx = int(ys[idx]), int(xs[idx])
        if visited[sy, sx]:
            continue
        visited[sy, sx] = True
        queue: deque[tuple[int, int]] = deque([(sy, sx)])
        coords: list[tuple[int, int]] = []
        while queue:
            cy, cx = queue.popleft()
            coords.append((cy, cx))
            if cy > 0 and interior_mask[cy - 1, cx] and not visited[cy - 1, cx]:
                visited[cy - 1, cx] = True
                queue.append((cy - 1, cx))
            if cy + 1 < h and interior_mask[cy + 1, cx] and not visited[cy + 1, cx]:
                visited[cy + 1, cx] = True
                queue.append((cy + 1, cx))
            if cx > 0 and interior_mask[cy, cx - 1] and not visited[cy, cx - 1]:
                visited[cy, cx - 1] = True
                queue.append((cy, cx - 1))
            if cx + 1 < w and interior_mask[cy, cx + 1] and not visited[cy, cx + 1]:
                visited[cy, cx + 1] = True
                queue.append((cy, cx + 1))
        if len(coords) >= min_hole_area:
            for cy, cx in coords:
                kept[cy, cx] = True
    return kept


def remove_edge_background(
    image: Image.Image,
    bg_color: str = "#FFFFFF",
    tolerance: int = 28,
    feather: int = 12,
    remove_holes: bool = False,
    min_hole_area: int | None = None,
) -> tuple[Image.Image, dict[str, Any]]:
    """Remove uniform background connected to edges with soft anti-aliased fringe cleanup."""
    rgba = np.array(image.convert("RGBA"), dtype=np.uint8)
    rgb = rgba[:, :, :3].astype(np.float32)
    bg_rgb, bg_source = _resolve_bg_rgb(rgba[:, :, :3], bg_color)
    bg_vec = np.array(bg_rgb, dtype=np.float32)

    dist = np.linalg.norm(rgb - bg_vec, axis=2)
    tol = max(1.0, float(tolerance))
    soft_tol = tol + max(0.0, float(feather))

    cand = dist <= tol
    edge_mask = edge_flood_fill_mask(cand)
    if remove_holes:
        h, w = cand.shape
        # Adaptive minimum hole area (~0.12% of sprite area, floor 100px) prevents punching tiny specular glints
        area_thresh = min_hole_area if min_hole_area is not None else max(100, int(h * w * 0.0012))
        interior = cand & (~edge_mask)
        bg_mask = edge_mask | _filter_large_interior_holes(interior, area_thresh)
    else:
        bg_mask = edge_mask

    alpha = rgba[:, :, 3].astype(np.float32)
    alpha[bg_mask] = 0.0

    # Softly feather 1-pixel fringe adjacent to transparent background
    if feather > 0:
        h, w = bg_mask.shape
        dilated = bg_mask.copy()
        if h > 1:
            dilated[1:, :] |= bg_mask[:-1, :]
            dilated[:-1, :] |= bg_mask[1:, :]
        if w > 1:
            dilated[:, 1:] |= bg_mask[:, :-1]
            dilated[:, :-1] |= bg_mask[:, 1:]
        fringe = dilated & (~bg_mask) & (dist <= soft_tol)
        if np.any(fringe):
            ratio = np.clip((dist[fringe] - tol) / max(1.0, soft_tol - tol), 0.0, 1.0)
            alpha[fringe] = alpha[fringe] * ratio
            # Decontaminate fringe color from background bleed
            safe_ratio = np.maximum(ratio, 0.15)[:, None]
            decontam = (rgb[fringe] - (1.0 - safe_ratio) * bg_vec) / safe_ratio
            rgba[fringe, :3] = np.clip(decontam, 0, 255).astype(np.uint8)

    rgba[:, :, 3] = np.clip(alpha, 0, 255).astype(np.uint8)
    out = Image.fromarray(rgba, mode="RGBA")
    meta = {
        "bg_rgb": list(bg_rgb),
        "bg_source": bg_source,
        "tolerance": tolerance,
        "bg_ratio": round(float(bg_mask.mean()), 4),
    }
    return out, meta


def morph_dilate(mask: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return mask
    h, w = mask.shape
    padded_y = np.pad(mask, ((radius, radius), (0, 0)), mode="constant", constant_values=False)
    acc_y = np.zeros_like(mask, dtype=bool)
    for dy in range(2 * radius + 1):
        acc_y |= padded_y[dy : dy + h, :]
    padded_x = np.pad(acc_y, ((0, 0), (radius, radius)), mode="constant", constant_values=False)
    acc_x = np.zeros_like(mask, dtype=bool)
    for dx in range(2 * radius + 1):
        acc_x |= padded_x[:, dx : dx + w]
    return acc_x


def morph_erode(mask: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return mask
    return ~morph_dilate(~mask, radius)


def connected_components_bboxes(mask: np.ndarray, min_area: int = 64) -> list[tuple[int, int, int, int]]:
    """Extract 8-connected bounding boxes (x0, y0, x1, y1) from a binary foreground mask."""
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=bool)
    bboxes: list[tuple[int, int, int, int]] = []

    ys, xs = np.nonzero(mask)
    for idx in range(len(ys)):
        sy = int(ys[idx])
        sx = int(xs[idx])
        if visited[sy, sx]:
            continue
        visited[sy, sx] = True
        queue: deque[tuple[int, int]] = deque([(sy, sx)])
        min_x = max_x = sx
        min_y = max_y = sy
        area = 0
        while queue:
            cy, cx = queue.popleft()
            area += 1
            if cx < min_x:
                min_x = cx
            if cx > max_x:
                max_x = cx
            if cy < min_y:
                min_y = cy
            if cy > max_y:
                max_y = cy
            y_start = max(0, cy - 1)
            y_end = min(h, cy + 2)
            x_start = max(0, cx - 1)
            x_end = min(w, cx + 2)
            for ny in range(y_start, y_end):
                for nx in range(x_start, x_end):
                    if mask[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        queue.append((ny, nx))
        if area >= min_area:
            bboxes.append((min_x, min_y, max_x + 1, max_y + 1))
    return bboxes

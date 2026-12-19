"""End-to-end synthetic image tests for proto slicing, sprite matting, and GIF/WebP composition."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from genimages.contracts.models import ArtifactKind
from genimages.processors import compose_gif_and_webp, slice_proto_frames, slice_sprite_sheet


def test_proto_slicer_isolates_multiple_separated_frames(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    canvas = Image.new("RGB", (1000, 600), (255, 255, 255))
    draw = ImageDraw.Draw(canvas)
    # Frame 1 (main tall screen)
    draw.rectangle([40, 40, 260, 540], fill=(242, 245, 250), outline=(200, 210, 225), width=2)
    draw.rectangle([60, 70, 240, 180], fill=(99, 102, 241))
    # Frame 2 (block state 1)
    draw.rectangle([340, 60, 620, 240], fill=(235, 248, 242), outline=(16, 185, 129), width=2)
    # Frame 3 (block state 2)
    draw.rectangle([340, 300, 620, 480], fill=(254, 243, 199), outline=(245, 158, 11), width=2)

    raw_path = raw_dir / "proto.png"
    canvas.save(raw_path)

    records = slice_proto_frames(
        raw_path,
        tmp_path / "frames",
        tmp_path,
        screen_id="home",
        frame_labels=["hero · default", "card · loading", "card · empty"],
    )
    assert len(records) == 3
    assert records[0].label == "home · hero · default"
    assert "card___loading" in records[1].path
    for rec in records:
        assert (tmp_path / rec.path).is_file()
        assert rec.bbox is not None
        assert rec.width >= 200


def test_sprite_slicer_removes_background_and_preserves_inner_white(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    sheet = Image.new("RGB", (400, 400), (255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    # 2x2 icons with white highlight hole inside colored ring
    centers = [(100, 100), (300, 100), (100, 300), (300, 300)]
    colors = [(220, 50, 50), (40, 160, 90), (50, 90, 220), (230, 150, 20)]
    for (cx, cy), col in zip(centers, colors):
        draw.ellipse([cx - 50, cy - 50, cx + 50, cy + 50], fill=col)
        draw.ellipse([cx - 18, cy - 18, cx + 18, cy + 18], fill=(255, 255, 255))

    raw_path = raw_dir / "sprites.png"
    sheet.save(raw_path)

    records, summary = slice_sprite_sheet(
        raw_path, tmp_path / "sprites", tmp_path, cols=2, lines=2, bg_color="#FFFFFF", padding=4
    )
    assert summary["strategy"] == "grid"
    assert len(records) == 4

    first = Image.open(tmp_path / records[0].path).convert("RGBA")
    arr = np.array(first)
    # Corners must be transparent, center white highlight must stay opaque
    assert arr[0, 0, 3] == 0
    assert arr[arr.shape[0] // 2, arr.shape[1] // 2, 3] == 255


def test_gif_composer_creates_animated_gif_and_webp(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    sheet = Image.new("RGB", (400, 200), (255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i in range(4):
        cx = 50 + i * 100
        r = 20 + i * 5
        draw.ellipse([cx - r, 100 - r, cx + r, 100 + r], fill=(99, 102, 241))
    raw_path = raw_dir / "anim.png"
    sheet.save(raw_path)

    frames, _ = slice_sprite_sheet(
        raw_path,
        tmp_path / "gif-frames",
        tmp_path,
        cols=4,
        lines=1,
        kind=ArtifactKind.GIF_FRAME,
        max_count=4,
        file_prefix="frame",
        force_grid=True,
    )
    assert len(frames) == 4

    anims = compose_gif_and_webp(frames, tmp_path, tmp_path / "animations", delay_ms=40, align="bottom-center")
    kinds = {a.kind for a in anims}
    assert ArtifactKind.ANIMATION_GIF in kinds
    gif_art = next(a for a in anims if a.kind == ArtifactKind.ANIMATION_GIF)
    with Image.open(tmp_path / gif_art.path) as gif_img:
        assert getattr(gif_img, "n_frames", 1) == 4

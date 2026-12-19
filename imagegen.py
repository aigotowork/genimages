#!/usr/bin/env python3
"""Legacy JSON stdin/file compatibility wrapper forwarding to genimages core."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# Allow running directly without installing package
_SRC = Path(__file__).resolve().parent / "src"
if _SRC.is_dir() and str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

from genimages.client import ImageAPIClient  # noqa: E402
from genimages.config import DEFAULT_CONFIG_PATH, load_config  # noqa: E402
from genimages.contracts.models import DEFAULT_IMAGE_SIZE, DEFAULT_MODEL, GenerationModeKind, GenerationRequest  # noqa: E402
from genimages.pipeline import GenerationPipeline  # noqa: E402
from genimages.storage.workspace import WorkspaceStore  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Legacy JSON wrapper for genimages.")
    parser.add_argument("input", nargs="?", default="-")
    parser.add_argument("--config", default=None, help=f"Config file path (default: {DEFAULT_CONFIG_PATH})")
    parser.add_argument("--base-url", default=None)
    parser.add_argument("--api-key", default=None)
    parser.add_argument("--query", metavar="TASK_ID")
    args = parser.parse_args()

    try:
        cfg = load_config(args.config, base_url=args.base_url, api_key=args.api_key)
        client = ImageAPIClient(cfg)
        if args.query:
            res = client.query(args.query, Path("images"))
            print(json.dumps({"results": [{"task_id": res.task_id, "images": [{"path": str(p)} for p in res.saved_paths]}]}, ensure_ascii=False, indent=2))
            return 0
        raw = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
        payload = json.loads(raw)
        req = GenerationRequest(
            mode=GenerationModeKind.STANDARD,
            prompt=str(payload.get("prompt", "")),
            model=str(payload.get("model", DEFAULT_MODEL)),
            image_size=str(payload.get("image_size", DEFAULT_IMAGE_SIZE)),
            aspect_ratio=payload.get("aspect_ratio"),
            input_fidelity=str(payload.get("input_fidelity", "high")),
            count=int(payload.get("count", 1)),
            images=tuple(payload.get("image") or ()),
            mask=payload.get("mask"),
            output_dir=str(payload.get("output_dir", "images")),
            poll_interval=float(payload.get("poll_interval", 10)),
            timeout=float(payload.get("timeout", 1200)),
        )
        store = WorkspaceStore(req.output_dir)
        run_dir, manifest = GenerationPipeline(client, store).run(req)
        print(json.dumps({"run_id": manifest.run_id, "run_dir": str(run_dir), "artifacts": [a.to_dict() for a in manifest.artifacts]}, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

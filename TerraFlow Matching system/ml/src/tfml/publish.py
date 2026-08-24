"""Publish: copy a validated artifact into the live models dir atomically.

Publishing never changes serving — activation via the admin API does.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path


def publish(publish_root: Path, models_root: Path, model_id: str, version: int) -> Path:
    src = publish_root / model_id / str(version)
    manifest = src / "manifest.json"
    if not manifest.is_file():
        raise SystemExit(f"no such artifact: {manifest}")

    dst = models_root / model_id / str(version)
    if dst.exists():
        raise SystemExit(f"destination already exists (immutable): {dst}")

    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = models_root / model_id / f".{version}.tmp"
    if tmp.exists():
        shutil.rmtree(tmp)
    shutil.copytree(src, tmp)
    tmp.rename(dst)
    print(
        f"published {model_id}@{version} -> {dst}\n"
        f"next step (does not happen automatically):\n"
        f"  curl -X POST http://127.0.0.1:8791/api/admin/models/activate "
        f'-d \'{{"domain":"<domain>","model_id":"{model_id}","version":{version}}}\''
    )
    return dst

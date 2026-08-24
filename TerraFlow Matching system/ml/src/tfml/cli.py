"""CLI entry points (installed as tfml-* scripts by pyproject)."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_EVENTS = REPO_ROOT / "data" / "events" / "events.jsonl"
DEFAULT_PUBLISH = REPO_ROOT / "ml" / "publish"
DEFAULT_MODELS = REPO_ROOT / "data" / "models"


def _dataset_config(args) -> "DatasetConfig":
    from .dataset import DatasetConfig

    return DatasetConfig(
        attribution_days=args.attribution_days,
        reject_weight=args.reject_weight,
    )


def dataset_cmd(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="tfml-dataset", description="Summarize training eras")
    p.add_argument("--events", type=Path, default=DEFAULT_EVENTS)
    p.add_argument("--attribution-days", type=float, default=7.0)
    p.add_argument("--reject-weight", type=float, default=2.0)
    args = p.parse_args(argv)

    from .dataset import build_datasets, era_summary, load_events

    events, bad = load_events(args.events)
    datasets = build_datasets(events, _dataset_config(args))
    print(json.dumps({"events": len(events), "corrupt_lines": bad, "eras": era_summary(datasets)}, indent=2))
    return 0


def train_cmd(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="tfml-train", description="Train + export tf.model.v1 artifact(s)")
    p.add_argument("--events", type=Path, default=DEFAULT_EVENTS)
    p.add_argument("--out", type=Path, default=DEFAULT_PUBLISH)
    p.add_argument("--model-id", default="re-lr-v1")
    p.add_argument("--attribution-days", type=float, default=7.0)
    p.add_argument("--reject-weight", type=float, default=2.0)
    p.add_argument("--min-rows", type=int, default=500)
    p.add_argument("--force", action="store_true", help="train below the data gate")
    args = p.parse_args(argv)

    from .dataset import build_datasets, load_events
    from .export import export_artifact
    from .train import train_era

    events, bad = load_events(args.events)
    cfg = _dataset_config(args)
    datasets = build_datasets(events, cfg)
    if not datasets:
        print("no exposure rows found — nothing to train on", file=sys.stderr)
        return 1

    results = []
    for h, ds in sorted(datasets.items(), key=lambda kv: -kv[1].n):
        trained = train_era(ds, cfg, min_rows=args.min_rows, force=args.force)
        target = export_artifact(
            trained,
            schema_version=ds.schema_version,
            out_root=args.out,
            model_id=args.model_id,
            dataset_window=f"{cfg.attribution_days}d",
        )
        results.append({
            "schema_hash": h,
            "artifact": str(target),
            **trained.metrics,
            "weights_preview": [round(w, 4) for w in trained.weights[:6]],
        })
        break  # largest era wins; other eras need separate runs
    print(json.dumps(results, indent=2))
    return 0


def conform_cmd(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="tfml-conform", description="Cross-language score identity checks")
    p.add_argument("golden", type=Path, help="golden vectors JSON (see ml/golden/)")
    p.add_argument("--tol", type=float, default=1e-9)
    args = p.parse_args(argv)

    from .conform import run_conformance

    return run_conformance(args.golden, tol=args.tol)


def publish_cmd(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="tfml-publish", description="Copy artifact into live models dir")
    p.add_argument("--model-id", required=True)
    p.add_argument("--version", type=int, required=True)
    p.add_argument("--from", dest="src_root", type=Path, default=DEFAULT_PUBLISH)
    p.add_argument("--models-root", type=Path, default=DEFAULT_MODELS)
    args = p.parse_args(argv)

    from .publish import publish

    publish(args.src_root, args.models_root, args.model_id, args.version)
    return 0

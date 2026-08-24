"""Export a TrainedModel as an immutable tf.model.v1 artifact directory."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from .schemas import (
    ARTIFACT_FORMAT,
    Calibration,
    Compatibility,
    JsLinearParams,
    ModelArtifact,
    RuntimeSpec,
    TrainingInfo,
)
from .train import TrainedModel


def next_version(publish_root: Path, model_id: str) -> int:
    d = publish_root / model_id
    if not d.exists():
        return 1
    versions = [int(p.name) for p in d.iterdir() if p.is_dir() and p.name.isdigit()]
    return max(versions, default=0) + 1


def export_artifact(
    trained: TrainedModel,
    schema_version: int,
    out_root: Path,
    model_id: str,
    version: int | None = None,
    dataset_window: str = "",
) -> Path:
    version = version or next_version(out_root, model_id)
    artifact = ModelArtifact(
        artifact_format=ARTIFACT_FORMAT,
        model_id=model_id,
        version=version,
        algorithm="logistic_regression",
        domain="real-estate",
        feature_schema_version=schema_version,
        feature_schema_hash=trained.schema_hash,
        feature_names=trained.feature_names,
        runtime=RuntimeSpec(kind="js-linear"),
        params=JsLinearParams(
            weights=trained.weights,
            bias=trained.bias,
            calibration=Calibration(**trained.calibration),
        ),
        created_at=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        training=TrainingInfo(
            dataset_window=dataset_window,
            events_used=int(trained.metrics.get("rows", 0)),
            rows=int(trained.metrics.get("rows", 0)),
            positives=int(trained.metrics.get("positives", 0)),
            metrics={k: v for k, v in trained.metrics.items()},
        ),
        compatibility=Compatibility(
            min_feature_schema_version=schema_version,
            max_feature_schema_version=schema_version,
        ),
    )

    target = out_root / model_id / str(version)
    if target.exists():
        raise SystemExit(f"refusing to overwrite immutable artifact: {target}")
    target.mkdir(parents=True)
    tmp = target / "manifest.json.tmp"
    tmp.write_text(artifact.model_dump_json(indent=2), encoding="utf-8")
    (target / "manifest.json").write_text(
        artifact.model_dump_json(indent=2), encoding="utf-8"
    )
    tmp.unlink(missing_ok=True)
    return target


def load_artifact(manifest_path: Path) -> ModelArtifact:
    return ModelArtifact.model_validate_json(manifest_path.read_text(encoding="utf-8"))


def artifact_forward_json(artifact: ModelArtifact, feature_values: list[float]) -> float:
    """Forward pass exactly as the TS jsLinearAdapter performs it."""
    import math

    z = artifact.params.bias + sum(
        w * x for w, x in zip(artifact.params.weights, feature_values)
    )
    a, b = artifact.params.calibration.a, artifact.params.calibration.b
    return 1.0 / (1.0 + math.exp(-(a * z + b)))

"""Pydantic mirrors of the ratified contracts (C2 artifact, C3 envelope).

Kept structurally identical to src/contracts.ts. Any change here must be
mirrored in TypeScript and re-run through conformance tests.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

ARTIFACT_FORMAT = "tf.model.v1"
SCHEMA_VERSION = 1

RuntimeKind = Literal["js-linear", "onnx", "remote-http", "python-service"]


class Calibration(BaseModel):
    a: float = 1.0
    b: float = 0.0


class JsLinearParams(BaseModel):
    weights: list[float]
    bias: float = 0.0
    calibration: Calibration = Calibration()


class RuntimeSpec(BaseModel):
    kind: RuntimeKind
    entry: Optional[str] = None


class Compatibility(BaseModel):
    min_feature_schema_version: int
    max_feature_schema_version: int


class TrainingInfo(BaseModel):
    dataset_window: str = ""
    events_used: int = 0
    rows: int = 0
    positives: int = 0
    metrics: dict[str, float] = Field(default_factory=dict)


class ModelArtifact(BaseModel):
    """C2 — tf.model.v1. Immutable once written."""

    artifact_format: Literal["tf.model.v1"]
    model_id: str
    version: int
    algorithm: str
    domain: str

    feature_schema_version: int
    feature_schema_hash: str
    feature_names: list[str]

    runtime: RuntimeSpec
    params: JsLinearParams

    created_at: str
    training: TrainingInfo = TrainingInfo()
    compatibility: Compatibility


class ServingMeta(BaseModel):
    model_ref: Optional[dict[str, Any]] = None
    position: int = 0
    list_id: str = ""
    propensity: float = 1.0
    alpha: float = 0.0
    feature_schema_hash: str
    feature_values: list[float]
    feature_names: Optional[list[str]] = None


class EventEnvelope(BaseModel):
    """C3 — structural validation only; semantics belong to the trainer."""

    event_id: str
    occurred_at: str
    ingested_at: Optional[str] = None
    schema_version: int
    domain: str
    actor_id: Optional[str] = None
    source_id: Optional[str] = None
    target_id: Optional[str] = None
    event_type: str
    context: dict[str, Any] = Field(default_factory=dict)
    serving: Optional[ServingMeta] = None


def js_linear_forward(feature_values: list[float], params: JsLinearParams) -> float:
    """Reference implementation — must match TS jsLinearAdapter bit-for-bit (<=1e-9)."""
    import math

    z = params.bias + sum(w * x for w, x in zip(params.weights, feature_values))
    a, b = params.calibration.a, params.calibration.b
    return 1.0 / (1.0 + math.exp(-(a * z + b)))

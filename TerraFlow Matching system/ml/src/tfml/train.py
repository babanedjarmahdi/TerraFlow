"""Per-era logistic regression trainer with temporal split + Platt calibration.

Refuses to train below the data gate unless --force. Emits an in-memory
TrainedModel ready for export as tf.model.v1 (js-linear).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from sklearn.linear_model import LogisticRegression

from .dataset import DatasetConfig, EraDataset


@dataclass
class TrainedModel:
    schema_hash: str
    feature_names: list[str]
    weights: list[float]
    bias: float
    calibration: dict  # {"a": float, "b": float}
    metrics: dict = field(default_factory=dict)

    def forward(self, values: list[float]) -> float:
        import math

        z = self.bias + sum(w * x for w, x in zip(self.weights, values))
        return float(1.0 / (1.0 + math.exp(-(self.calibration["a"] * z + self.calibration["b"]))))


def _platt(z: np.ndarray, y: np.ndarray) -> dict:
    """2-parameter logistic fit on validation logits == Platt scaling."""
    if y.size and len(np.unique(y)) > 1:
        lr = LogisticRegression(C=1e6, max_iter=1000)
        lr.fit(z.reshape(-1, 1), y)
        return {"a": float(lr.coef_[0][0]), "b": float(lr.intercept_[0])}
    return {"a": 1.0, "b": 0.0}


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -60, 60)))


def train_era(
    ds: EraDataset,
    cfg: DatasetConfig,
    min_rows: int = 500,
    force: bool = False,
) -> TrainedModel:
    n = ds.n
    if n < min_rows and not force:
        raise SystemExit(
            f"era {ds.schema_hash}: only {n} rows (< gate {min_rows}). "
            f"Collect more events or pass --force."
        )
    if len(np.unique(ds.y)) < 2:
        raise SystemExit(f"era {ds.schema_hash}: single class in labels — cannot train.")

    order = np.argsort(ds.ts, kind="stable")
    cut = max(1, int(n * 0.8))
    tr, va = order[:cut], order[cut:]
    if len(np.unique(ds.y[tr])) < 2 or len(np.unique(ds.y[va])) < 2:
        # degenerate temporal split; fall back to stratified random
        rng = np.random.default_rng(7)
        perm = rng.permutation(n)
        tr, va = perm[:cut], perm[cut:]

    clf = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced")
    clf.fit(ds.X[tr], ds.y[tr], sample_weight=ds.w[tr])

    z_va = clf.decision_function(ds.X[va])
    cal = _platt(z_va, ds.y[va])

    p_va = _sigmoid(cal["a"] * z_va + cal["b"])
    metrics: dict[str, float] = {
        "rows": float(n),
        "train_rows": float(len(tr)),
        "val_rows": float(len(va)),
        "positives": float(ds.y.sum()),
        "positive_rate": float(ds.y.mean()),
    }
    try:
        from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

        metrics["val_auc"] = float(roc_auc_score(ds.y[va], p_va))
        metrics["val_pr_auc"] = float(average_precision_score(ds.y[va], p_va))
        metrics["val_brier"] = float(brier_score_loss(ds.y[va], p_va))
    except ValueError:
        metrics["val_auc"] = 0.5
        metrics["val_pr_auc"] = float(ds.y[va].mean())
        metrics["val_brier"] = -1.0

    return TrainedModel(
        schema_hash=ds.schema_hash,
        feature_names=ds.feature_names,
        weights=[float(v) for v in clf.coef_[0]],
        bias=float(clf.intercept_[0]),
        calibration=cal,
        metrics=metrics,
    )

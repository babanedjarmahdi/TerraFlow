"""Dataset builder: events.jsonl -> labeled impression rows per feature-schema era.

Owns labels + attribution windows + negative weighting (see docs/ML_GUIDE.md).
Never recomputes features — logged serving vectors are the only truth.
"""
from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
from pydantic import ValidationError

from .schemas import EventEnvelope

RE_ESTATE_DEFAULTS = dict(
    engagement_types=frozenset({"view_details", "save", "share"}),
    outcome_types=frozenset({"contact_agent", "visit_requested", "offer_made", "closed_deal"}),
)


@dataclass
class DatasetConfig:
    engagement_types: frozenset[str] = frozenset(RE_ESTATE_DEFAULTS["engagement_types"])
    outcome_types: frozenset[str] = frozenset(RE_ESTATE_DEFAULTS["outcome_types"])
    rejection_type: str = "reject"
    attribution_days: float = 7.0
    reject_weight: float = 2.0


@dataclass
class EraDataset:
    schema_hash: str
    schema_version: int
    feature_names: list[str]
    X: np.ndarray
    y: np.ndarray
    w: np.ndarray
    ts: np.ndarray  # epoch seconds, for temporal splits
    stats: dict = field(default_factory=dict)

    @property
    def n(self) -> int:
        return int(self.y.shape[0])


def _parse_ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def load_events(path: Path) -> tuple[list[EventEnvelope], int]:
    events: list[EventEnvelope] = []
    bad = 0
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                events.append(EventEnvelope.model_validate_json(line))
            except ValidationError:
                bad += 1
    return events, bad


def build_datasets(events: list[EventEnvelope], cfg: DatasetConfig) -> dict[str, EraDataset]:
    informative = cfg.engagement_types | cfg.outcome_types
    window = timedelta(days=cfg.attribution_days)

    positives_by_list: dict[tuple[str, str], list[datetime]] = defaultdict(list)
    positives_by_actor: dict[tuple[str, str], list[datetime]] = defaultdict(list)
    rejections: dict[tuple[str, str], list[datetime]] = defaultdict(list)

    for e in events:
        t = _parse_ts(e.occurred_at)
        if e.event_type in informative and e.target_id:
            list_id = (e.context or {}).get("list_id") or ""
            if list_id:
                positives_by_list[(list_id, e.target_id)].append(t)
            if e.actor_id:
                positives_by_actor[(e.actor_id, e.target_id)].append(t)
        elif e.event_type == cfg.rejection_type and e.actor_id and e.target_id:
            rejections[(e.actor_id, e.target_id)].append(t)

    rows: dict[str, dict] = {}
    skipped_no_features = 0

    for e in events:
        s = e.serving
        if s is None or not s.feature_values:
            continue
        era = rows.setdefault(
            s.feature_schema_hash,
            {
                "schema_version": e.schema_version,
                "feature_names": list(s.feature_names or []),
                "X": [], "y": [], "w": [], "ts": [],
            },
        )
        # First seen feature_names win; prefer self-describing real names.
        if s.feature_names and not era["feature_names"]:
            era["feature_names"] = list(s.feature_names)
        t0 = _parse_ts(e.occurred_at)
        hits = list(positives_by_list.get((s.list_id, e.target_id or ""), []))
        if e.actor_id:
            hits += positives_by_actor.get((e.actor_id, e.target_id or ""), [])
        label = int(any(t0 <= t <= t0 + window for t in hits))

        weight = 1.0
        if label == 0 and e.actor_id:
            rts = rejections.get((e.actor_id, e.target_id or ""), [])
            if any(t0 - window <= r <= t0 + window for r in rts):
                weight = cfg.reject_weight

        era["X"].append([float(v) for v in s.feature_values])
        era["y"].append(label)
        era["w"].append(weight)
        era["ts"].append(t0.timestamp())

    out: dict[str, EraDataset] = {}
    for h, era in rows.items():
        X = np.asarray(era["X"], dtype=np.float64)
        y = np.asarray(era["y"], dtype=np.int64)
        w = np.asarray(era["w"], dtype=np.float64)
        ts = np.asarray(era["ts"], dtype=np.float64)
        out[h] = EraDataset(
            schema_hash=h,
            schema_version=int(era["schema_version"]),
            feature_names=list(era["feature_names"]) or [f"f{i}" for i in range(X.shape[1])],
            X=X, y=y, w=w, ts=ts,
            stats={
                "rows": int(X.shape[0]),
                "positives": int(y.sum()),
                "positive_rate": float(y.mean()) if y.size else 0.0,
                "weighted_negatives": float(w[y == 0].sum()),
            },
        )
    return out


def era_summary(datasets: dict[str, EraDataset]) -> list[dict]:
    return [
        {"schema_hash": d.schema_hash, **d.stats, "features": int(d.X.shape[1])}
        for d in datasets.values()
    ]

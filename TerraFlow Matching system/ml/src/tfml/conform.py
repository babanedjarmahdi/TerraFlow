"""Conformance: cross-language score identity between TS jsLinearAdapter and Python.

Two modes, both mandatory before publish:
  1. formula golden vectors (weights/bias/calibration fixed per case)
  2. artifact forward pass on frozen (vector, expected) pairs exported from the TS side
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from .export import artifact_forward_json, load_artifact
from .schemas import Calibration, JsLinearParams
from .schemas import js_linear_forward as reference_forward


def run_conformance(golden_path: Path, tol: float = 1e-9) -> int:
    data = json.loads(golden_path.read_text(encoding="utf-8"))
    failures = 0
    checked = 0

    for case in data.get("cases", []):
        params = JsLinearParams(
            weights=case["weights"],
            bias=case["bias"],
            calibration=Calibration(**case["calibration"]),
        )
        got = reference_forward(case["feature_values"], params)
        checked += 1
        if abs(got - case["expected"]) > tol:
            failures += 1
            print(f"FAIL formula[{case.get('name', checked)}]: expected {case['expected']!r}, got {got!r}")

    artifact_ref = data.get("artifact")
    if artifact_ref:
        art = load_artifact(Path(artifact_ref["manifest"]))
        for i, (vec, expected) in enumerate(artifact_ref["vectors"]):
            got = artifact_forward_json(art, vec)
            checked += 1
            if abs(got - expected) > tol:
                failures += 1
                print(f"FAIL artifact[{i}]: expected {expected!r}, got {got!r}")

    print(f"conformance: {checked - failures}/{checked} checks passed (tol={tol:g})")
    return 1 if failures else 0

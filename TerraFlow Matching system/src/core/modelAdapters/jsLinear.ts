import { sigmoid } from "../../util.ts";
import type { Factor, FeatureVector, Model, ModelArtifact, Prediction } from "../../contracts.ts";

export const JS_LINEAR_KIND = "js-linear";

interface LinearParams {
  weights: number[];
  bias: number;
  standardization?: { mean: number[]; std: number[] };
  calibration?: { a: number; b: number };
}

export function canLoad(manifest: ModelArtifact): boolean {
  return (
    manifest?.artifact_format === "tf.model.v1" &&
    manifest?.runtime?.kind === JS_LINEAR_KIND &&
    Array.isArray((manifest.params as unknown as LinearParams)?.weights)
  );
}

export function load(manifest: ModelArtifact): Model {
  const p = manifest.params as unknown as LinearParams;
  if (!Array.isArray(p.weights) || typeof p.bias !== "number") {
    throw new Error("invalid tf.model.v1 js-linear params");
  }
  if (p.standardization && (p.standardization.mean.length !== p.weights.length || p.standardization.std.length !== p.weights.length)) {
    throw new Error("standardization arity mismatch");
  }

  return {
    artifact: manifest,

    predict(vector: FeatureVector): Prediction {
      const xs = vector.values;
      if (xs.length !== p.weights.length) {
        throw new Error(`feature arity ${xs.length} != weights ${p.weights.length}`);
      }
      let z = p.bias;
      const factors: Factor[] = [];
      for (let i = 0; i < xs.length; i++) {
        const raw = xs[i];
        const xi = p.standardization
          ? (raw - p.standardization.mean[i]) / (p.standardization.std[i] || 1)
          : raw;
        const w = p.weights[i];
        z += w * xi;
        factors.push({ feature: vector.names[i], value: raw, contribution: w * xi });
      }
      const prob = sigmoid(p.calibration ? p.calibration.a * z + p.calibration.b : z);
      factors.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
      return { score: prob, factors };
    },
  };
}

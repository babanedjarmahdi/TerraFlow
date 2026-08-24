/* Export cross-language golden vectors for tfml conformance.
 *
 *   node scripts/export-golden.mjs
 *     -> ml/golden/js_linear_cases.json            (formula cases only)
 *
 *   node scripts/export-golden.mjs --artifact data/models/re-lr-v1/1/manifest.json --n 128
 *     -> additionally freezes (vector, expected) pairs computed by the TS adapter
 *        against that exact artifact; Python must reproduce them to 1e-9.
 */
import fs from "node:fs";
import path from "node:path";
import { load } from "../src/core/modelAdapters/jsLinear.ts";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " "));
const OUT = path.join(ROOT, "ml", "golden", "js_linear_cases.json");
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};

// Deterministic PRNG so both sides could regenerate identical inputs if ever needed.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PARAM_SETS = [
  { name: "identity", weights: [1, 0, -1], bias: 0, calibration: { a: 1, b: 0 } },
  { name: "scaled", weights: [0.37, -2.5, 11.2], bias: -0.75, calibration: { a: 2.0, b: 0.5 } },
  { name: "flattening", weights: [5, 5, 5], bias: 3, calibration: { a: 0.05, b: -0.25 } },
];
const VECTOR_SETS = [
  [0, 0, 0],
  [1, 1, 1],
  [0.25, -0.75, 2],
];

const cases = [];
for (const p of PARAM_SETS) {
  for (const fv of VECTOR_SETS) {
    const manifest = {
      artifact_format: "tf.model.v1", model_id: "golden", version: 1,
      algorithm: "logistic_regression", domain: "golden",
      feature_schema_version: 1, feature_schema_hash: "golden",
      feature_names: ["g0", "g1", "g2"],
      runtime: { kind: "js-linear" },
      params: { weights: p.weights, bias: p.bias, calibration: p.calibration },
      created_at: new Date(0).toISOString(),
      compatibility: { min_feature_schema_version: 1, max_feature_schema_version: 1 },
    };
    const model = load(manifest);
    const expected = model.predict({
      schemaVersion: 1, schemaHash: "golden",
      names: manifest.feature_names, values: fv,
    }).score;
    cases.push({ name: `${p.name}[${fv}]`, weights: p.weights, bias: p.bias, calibration: p.calibration, feature_values: fv, expected });
  }
}

const out = { generated_at: new Date().toISOString(), cases };

const artifactPath = arg("artifact", null);
if (artifactPath) {
  const n = Number(arg("n", 128));
  const manifest = JSON.parse(fs.readFileSync(path.resolve(artifactPath), "utf8"));
  const model = load(manifest);
  const rng = mulberry32(20260824);
  const dim = manifest.params.weights.length;
  const vectors = [];
  for (let i = 0; i < n; i++) {
    // mix of uniform noise and realistic binary/indicator values
    const values = Array.from({ length: dim }, (_, j) =>
      j % 3 === 0 ? Math.round(rng()) : rng() * 2 - 1
    );
    vectors.push([values, model.predict({
      schemaVersion: manifest.feature_schema_version,
      schemaHash: manifest.feature_schema_hash,
      names: manifest.feature_names,
      values,
    }).score]);
  }
  out.artifact = { manifest: path.resolve(artifactPath), vectors };
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`wrote ${OUT} (${out.cases.length} formula cases${out.artifact ? `, ${out.artifact.vectors.length} artifact vectors` : ""})`);

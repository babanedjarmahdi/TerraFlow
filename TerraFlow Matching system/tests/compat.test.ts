/* Registry/artifact compatibility: reject incompatible models, never mispredict. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  activate,
  loadState,
  resolveModel,
  rollback,
  validateManifest,
} from "../src/core/modelRegistry.ts";
import { realEstateDomain } from "../src/domains/real-estate/domain.ts";
import type { ModelArtifact } from "../src/contracts.ts";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "tfreg-"));
}

function manifest(overrides: Partial<ModelArtifact> = {}): ModelArtifact {
  const schema = realEstateDomain.featureSchema;
  return {
    artifact_format: "tf.model.v1",
    model_id: "test-lr",
    version: 1,
    algorithm: "logistic_regression",
    domain: "real-estate",
    feature_schema_version: schema.version,
    feature_schema_hash: schema.hash,
    feature_names: schema.names,
    runtime: { kind: "js-linear" },
    params: { weights: schema.names.map(() => 0), bias: 0, calibration: { a: 1, b: 0 } },
    created_at: new Date().toISOString(),
    compatibility: { min_feature_schema_version: schema.version, max_feature_schema_version: schema.version },
    ...overrides,
  } as ModelArtifact;
}

function writeModel(dir: string, m: ModelArtifact): void {
  const d = path.join(dir, m.model_id, String(m.version));
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(m));
}

test("validateManifest catches missing fields", () => {
  const bad = { artifact_format: "tf.model.v1" } as unknown as ModelArtifact;
  assert.ok(validateManifest(bad).length > 3);
  assert.deepEqual(validateManifest(manifest()), []);
});

test("resolveModel rejects schema mismatch", () => {
  const dir = tmpDir();
  const m = manifest({ feature_schema_hash: "deadbeef" });
  writeModel(dir, m);
  const r = resolveModel(dir, realEstateDomain, { id: m.model_id, version: m.version });
  assert.equal(r.model, null);
  assert.equal(r.reason, "incompatible_schema");
});

test("resolveModel rejects unknown runtime kind", () => {
  const dir = tmpDir();
  const m = manifest({ runtime: { kind: "quantum" } as never });
  writeModel(dir, m);
  const r = resolveModel(dir, realEstateDomain, { id: m.model_id, version: m.version });
  assert.equal(r.model, null);
  assert.equal(r.reason, "unsupported_runtime");
});

test("activate enforces compatibility; rollback restores previous", () => {
  const dir = tmpDir();
  const good = manifest();
  writeModel(dir, good);

  activate(dir, realEstateDomain, { model_id: "test-lr", version: 1 });
  let state = loadState(dir);
  assert.deepEqual(state.active["real-estate"], { model_id: "test-lr", version: 1 });

  const v2 = manifest({ version: 2 });
  writeModel(dir, v2);
  activate(dir, realEstateDomain, { model_id: "test-lr", version: 2 });
  state = loadState(dir);
  assert.deepEqual(state.prev["real-estate"], { model_id: "test-lr", version: 1 });

  const restored = rollback(dir, "real-estate");
  assert.deepEqual(restored, { model_id: "test-lr", version: 1 });

  const broken = manifest({ version: 3, feature_schema_hash: "nope" });
  writeModel(dir, broken);
  assert.throws(() => activate(dir, realEstateDomain, { model_id: "test-lr", version: 3 }), /incompatible/);
});

test("resolveModel loads a compatible js-linear model and predicts sanely", async () => {
  const dir = tmpDir();
  const schema = realEstateDomain.featureSchema;
  const weights = schema.names.map((n) => (n === "re_loc_score" ? 5 : n === "re_loc_excluded_hit" ? -5 : 0));
  writeModel(dir, manifest({ params: { weights, bias: 0, calibration: { a: 1, b: 0 } } }));

  const source = { id: "s1", type: "client", attributes: { locPref: "", details: "", places: ["الكوبة"], excluded: [], status: "" } };
  const near = { id: "near", type: "property", attributes: { id: "near", loc: "في الكوبة قريب", notes: "", area: null, priceRaw: "", places: ["الكوبة"] } };
  const far = { id: "far", type: "property", attributes: { id: "far", loc: "بعيد جدا", notes: "", area: null, priceRaw: "", places: [] } };

  const r = resolveModel(dir, realEstateDomain, { id: "test-lr", version: 1 });
  assert.ok(r.model, r.warning ?? "");
  const sNear = r.model!.predict({
    schemaVersion: schema.version,
    schemaHash: schema.hash,
    names: schema.names,
    values: schema.defs.map((d) => d.compute({ source, target: near })),
  });
  const sFar = r.model!.predict({
    schemaVersion: schema.version,
    schemaHash: schema.hash,
    names: schema.names,
    values: schema.defs.map((d) => d.compute({ source, target: far })),
  });
  assert.ok(sNear.score > sFar.score, `${sNear.score} > ${sFar.score}`);
  assert.ok(sNear.factors && sNear.factors.length > 0);
});

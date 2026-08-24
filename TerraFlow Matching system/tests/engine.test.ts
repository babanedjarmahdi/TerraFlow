/* Engine integration: pipeline orchestration, alpha blending, constraints,
 * exposure logging, event dedup — against a fake domain + real js-linear model. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { match } from "../src/core/pipeline.ts";
import { EventSink } from "../src/core/events.ts";
import { resolveModel, loadState, activate } from "../src/core/modelRegistry.ts";
import { JsonStore } from "../src/storage/jsonStore.ts";
import type {
  DomainAdapter,
  EngineDeps,
  EventEnvelope,
  FeatureSchema,
  MatchRequest,
  ModelArtifact,
} from "../src/contracts.ts";

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "tfeng-"));
}

const SCHEMA: FeatureSchema = (() => {
  const defs = [
    { name: "f_x", scope: "pair" as const, compute: (ctx) => Number(ctx.target?.attributes.x ?? 0) },
    { name: "f_y", scope: "pair" as const, compute: (ctx) => Number(ctx.target?.attributes.y ?? 0) },
  ];
  return { version: 1, hash: "fakehash1", names: defs.map((d) => d.name), defs };
})();

function fakeDomain(): DomainAdapter {
  return {
    name: "test-domain",
    sourceType: "s",
    targetType: "t",
    sourceCollection: "td_sources",
    targetCollection: "td_targets",
    featureSchema: SCHEMA,
    constraints: [
      { name: "no_flag", evaluate: (target, value) => target.attributes.flag === value },
    ],
    heuristic: () => ({ score: 0.5, percent: 50, breakdown: { base: 0.5 }, tags: ["base"] }),
    explain: ({ breakdown }) => `fake-explain base=${breakdown.base ?? "?"}`,
    eventTaxonomy: [
      { type: "impression", kind: "exposure" },
      { type: "act", kind: "engagement" },
    ],
  };
}

function artifactFor(domain: DomainAdapter): ModelArtifact {
  const w = domain.featureSchema.names.map((n) => (n === "f_x" ? 3 : -3));
  return {
    artifact_format: "tf.model.v1",
    model_id: "fake-lr",
    version: 1,
    algorithm: "logistic_regression",
    domain: "test-domain",
    feature_schema_version: SCHEMA.version,
    feature_schema_hash: SCHEMA.hash,
    feature_names: SCHEMA.names,
    runtime: { kind: "js-linear" },
    params: { weights: w, bias: 0.5, calibration: { a: 2, b: 0 } },
    created_at: new Date().toISOString(),
    compatibility: { min_feature_schema_version: 1, max_feature_schema_version: 1 },
  };
}

interface Fixture {
  dir: string;
  deps: EngineDeps;
  sink: EventSink;
  modelsDir: string;
  cleanup(): void;
}

async function fixture(withModel: boolean): Promise<Fixture> {
  const dir = tmp();
  const store = new JsonStore(path.join(dir, "collections"));
  await store.init();
  await store.collection("td_targets").putMany([
    { id: "hi_x", attributes: { x: 1, y: 0 } },
    { id: "hi_y", attributes: { x: 0, y: 1 } },
  ]);
  await store.collection("td_sources").put({ id: "s1", attributes: {} });
  const sink = new EventSink(path.join(dir, "events"));
  sink.init();
  const domain = fakeDomain();
  const modelsDir = path.join(dir, "models");
  fs.mkdirSync(modelsDir, { recursive: true });
  if (withModel) {
    const m = artifactFor(domain);
    fs.mkdirSync(path.join(modelsDir, m.model_id, String(m.version)), { recursive: true });
    fs.writeFileSync(path.join(modelsDir, m.model_id, String(m.version), "manifest.json"), JSON.stringify(m));
    activate(modelsDir, domain, { model_id: "fake-lr", version: 1 });
  }
  const deps: EngineDeps = {
    store,
    sink,
    getDomain: (name) => (name === domain.name ? domain : undefined),
    getModel: async (name, selector) => {
      if (!withModel || selector === "heuristic") return { model: null, warning: "no_active_model" };
      const r = resolveModel(modelsDir, domain, selector);
      return { model: r.model, warning: r.warning };
    },
  };
  return {
    dir, deps, sink, modelsDir,
    cleanup: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

test("cold start: alpha=0 → heuristic order wins, fallback flagged", async () => {
  const f = await fixture(true);
  try {
    const res = await match(f.deps, { domain: "test-domain", actor_id: "a1", source: { id: "s1" } });
    assert.equal(res.fallback, "heuristic");
    assert.equal(res.alpha, 0);
    assert.ok(res.model, "model resolved but not trusted yet");
    assert.deepEqual(res.items.map((i) => i.target_id), ["hi_x", "hi_y"]);
    assert.equal(res.items[0].percent, 50);
    assert.ok(res.items[0].explanation?.text?.length);
  } finally { f.cleanup(); }
});

test("informed client: alpha rises → learned model reorders", async () => {
  const f = await fixture(true);
  try {
    for (let i = 0; i < 20; i++) {
      f.sink.ingest({
        event_id: `e${i}`, occurred_at: new Date().toISOString(), schema_version: 1,
        domain: "test-domain", actor_id: "a1", event_type: "act",
      } as EventEnvelope);
    }
    const res = await match(f.deps, { domain: "test-domain", actor_id: "a1", source: { id: "s1" } });
    assert.equal(res.alpha, 1);
    assert.equal(res.fallback, "model");
    assert.deepEqual(res.items.map((i) => i.target_id), ["hi_x", "hi_y"]);
    assert.ok(res.items[0].score! > 0.5);

    const resOther = await match(f.deps, { domain: "test-domain", actor_id: "newbie", source: { id: "s1" } });
    assert.equal(resOther.alpha, 0);
  } finally { f.cleanup(); }
});

test("selector=heuristic forces fallback even with an active model", async () => {
  const f = await fixture(true);
  try {
    for (let i = 0; i < 20; i++) {
      f.sink.ingest({ event_id: `e${i}`, occurred_at: new Date().toISOString(), schema_version: 1, domain: "test-domain", actor_id: "a1", event_type: "act" } as EventEnvelope);
    }
    const req: MatchRequest = { domain: "test-domain", actor_id: "a1", source: { id: "s1" }, strategy: { model: "heuristic" } };
    const res = await match(f.deps, req);
    assert.equal(res.model, null);
    assert.equal(res.fallback, "heuristic");
  } finally { f.cleanup(); }
});

test("constraints exclude violating candidates and are counted", async () => {
  const f = await fixture(false);
  try {
    await f.deps.store.collection("td_targets").put({ id: "hi_x", attributes: { x: 1, y: 0, flag: true } });
    const res = await match(f.deps, {
      domain: "test-domain", source: { id: "s1" }, k: 10,
      constraints: { no_flag: true },
    });
    assert.equal(res.excluded_by_constraints, 1);
    assert.deepEqual(res.items.map((i) => i.target_id), ["hi_y"]);
  } finally { f.cleanup(); }
});

test("exposure events logged with full serving metadata; dedup enforced", async () => {
  const f = await fixture(false);
  try {
    const before = f.sink.totalCount();
    const res = await match(f.deps, {
      domain: "test-domain", actor_id: "a1", source: { id: "s1" }, placement: "test_feed",
    });
    const logged = f.sink.totalCount() - before;
    assert.equal(logged, res.items.length);

    const dup = f.sink.ingest({
      event_id: "fixed-id", occurred_at: new Date().toISOString(), schema_version: 1,
      domain: "test-domain", event_type: "impression",
    });
    assert.ok(dup.ok);
    const again = f.sink.ingest({
      event_id: "fixed-id", occurred_at: new Date().toISOString(), schema_version: 1,
      domain: "test-domain", event_type: "impression",
    });
    assert.equal(again.ok, false);
    assert.match(again.reason ?? "", /duplicate/);

    const bad = f.sink.ingest({ event_id: "x9", schema_version: 1 } as EventEnvelope);
    assert.equal(bad.ok, false);
  } finally { f.cleanup(); }
});

test("no actor_id → no exposure logging, alpha stays 0", async () => {
  const f = await fixture(true);
  try {
    const before = f.sink.totalCount();
    const res = await match(f.deps, { domain: "test-domain", source: { id: "s1" } });
    assert.equal(f.sink.totalCount() - before, 0);
    assert.equal(res.alpha, 0);
    assert.ok(res.model, "model still resolved without actor");
    assert.ok(loadState(f.modelsDir).active["test-domain"]);
  } finally { f.cleanup(); }
});

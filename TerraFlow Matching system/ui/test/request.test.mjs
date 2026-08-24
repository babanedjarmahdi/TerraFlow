import test from "node:test";
import assert from "node:assert/strict";
import { emptyForm, formFromDescriptor, validate } from "../src/core/request.js";

const descriptor = {
  name: "demo",
  source_type: "seeker",
  target_type: "item",
  constraints: [
    { name: "no_region", doc: "excludes items in a region" },
    { name: "flagged", doc: null },
  ],
};

test("emptyForm seeds constraint state from descriptor", () => {
  const f = formFromDescriptor(descriptor);
  assert.equal(Object.keys(f.constraints).length, 2);
  assert.deepEqual(f.constraints.no_region, { enabled: false, valueText: "" });
  const bare = emptyForm(descriptor);
  assert.equal(bare.k, 20);
});

test("validate: minimal id request", () => {
  const f = { ...emptyForm(descriptor), sourceId: "abc#1" };
  const v = validate(f);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.deepEqual(v.request.source, { id: "abc#1" });
  assert.equal(v.request.k, 20);
  assert.equal(v.request.strategy, undefined); // defaults omitted
});

test("validate: inline source must be a JSON object", () => {
  const bad = validate({ ...emptyForm(descriptor), sourceMode: "inline", inlineText: "[1,2]" });
  assert.equal(bad.ok, false);
  const good = validate({ ...emptyForm(descriptor), sourceMode: "inline", inlineText: '{"a":1}' });
  assert.ok(good.ok);
  assert.deepEqual(good.request.source, { attributes: { a: 1 } });
});

test("validate: strategy serialization", () => {
  const v = validate({
    ...emptyForm(descriptor),
    sourceMode: "inline", inlineText: "{}",
    actorId: " u1 ", placement: "web",
    strategyModel: "explicit", explicitModelId: " m1 ", explicitModelVersion: "3",
    diversityEnabled: true, diversityAttribute: " region ", diversityMinDistinct: "3",
    explain: false,
  });
  assert.ok(v.ok);
  assert.deepEqual(v.request.strategy, {
    model: { id: "m1", version: 3 },
    diversity: { attribute: "region", min_distinct: 3 },
    explain: false,
  });
  assert.equal(v.request.actor_id, "u1");
});

test("validate: heuristic override + log off", () => {
  const v = validate({
    ...emptyForm(descriptor),
    sourceMode: "inline", inlineText: "{}",
    strategyModel: "heuristic", logPrediction: false,
  });
  assert.equal(v.request.strategy.model, "heuristic");
  assert.deepEqual(v.request.options, { log_prediction: false });
});

test("validate: constraint values parse as JSON when possible, else stay strings", () => {
  const v = validate({
    ...emptyForm(descriptor),
    sourceMode: "inline", inlineText: "{}",
    constraints: {
      no_region: { enabled: true, valueText: '["north","south"]' },
      flagged: { enabled: true, valueText: "true-ish bare" },
    },
  });
  assert.deepEqual(v.request.constraints, {
    no_region: ["north", "south"],
    flagged: "true-ish bare",
  });
});

test("validate rejects missing source and bad k", () => {
  const v = validate(emptyForm(descriptor));
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.field === "sourceId"));
  const v2 = validate({ ...emptyForm(descriptor), sourceId: "x", k: 0 });
  assert.ok(v2.errors.some((e) => e.field === "k"));
});

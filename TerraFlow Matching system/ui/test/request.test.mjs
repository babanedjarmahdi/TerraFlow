import test from "node:test";
import assert from "node:assert/strict";
import { emptyForm, validate } from "../src/core/request.js";

test("emptyForm seeds plain-language defaults", () => {
  const f = emptyForm();
  assert.equal(f.sourceMode, "pick");
  assert.equal(f.k, 10);
  assert.equal(f.minScorePct, 0);
  assert.equal(f.rankMode, "smart");
});

test("validate: picked source, defaults omitted from wire request", () => {
  const f = { ...emptyForm(), sourceId: " abc#1 " };
  const v = validate(f);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.deepEqual(v.request.source, { id: "abc#1" });
  assert.equal(v.request.k, 10);
  assert.equal(v.request.min_score, undefined); // floor at 0% sends nothing
  assert.equal(v.request.strategy, undefined); // smart = engine default
});

test("validate: min percent converts to min_score", () => {
  const v = validate({ ...emptyForm(), sourceId: "a", minScorePct: 65 });
  assert.ok(v.ok);
  assert.equal(v.request.min_score, 0.65);
});

test("validate: custom description must be a JSON object", () => {
  const bad = validate({ ...emptyForm(), sourceMode: "custom", inlineText: "[1,2]" });
  assert.equal(bad.ok, false);
  const good = validate({ ...emptyForm(), sourceMode: "custom", inlineText: '{"budget_max":900}' });
  assert.ok(good.ok);
  assert.deepEqual(good.request.source, { attributes: { budget_max: 900 } });
});

test("validate: classic-rules mode maps to heuristic strategy", () => {
  const v = validate({ ...emptyForm(), sourceId: "a", rankMode: "rules" });
  assert.ok(v.ok);
  assert.deepEqual(v.request.strategy, { model: "heuristic" });
});

test("validate rejects missing source and out-of-range values", () => {
  const v = validate(emptyForm());
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.field === "sourceId"));

  const v2 = validate({ ...emptyForm(), sourceId: "x", k: 0 });
  assert.ok(v2.errors.some((e) => e.field === "k"));
  const v3 = validate({ ...emptyForm(), sourceId: "x", minScorePct: 120 });
  assert.ok(v3.errors.some((e) => e.field === "minScorePct"));
});

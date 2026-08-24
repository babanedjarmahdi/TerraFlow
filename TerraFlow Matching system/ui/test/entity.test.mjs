import test from "node:test";
import assert from "node:assert/strict";
import {
  pickTitle, attrSummary, tagParts, scoreBand, prettifyLabel,
} from "../src/core/entity.js";

const doc = {
  id: "بن عبد الله عمر#4",
  full_name: "بن عبد الله عمر",
  budget_min: 500000,
  budget_max: 800000,
  preferred_regions: ["north", "center"],
  internal_notes: "secret stuff",
};

test("pickTitle prefers human name fields over id", () => {
  assert.equal(pickTitle(doc), "بن عبد الله عمر");
  assert.equal(pickTitle({ id: "H1000D#4", rooms: 3 }), "H1000D#4");
});

test("attrSummary hides ids and noise keys, compacts large numbers", () => {
  const rows = attrSummary(doc, 10);
  const labels = rows.map((r) => r.label.toLowerCase());
  assert.ok(!labels.some((l) => l.includes("id")));
  assert.ok(!labels.some((l) => l.includes("notes")));
  const budgets = rows.find((r) => /budget min/i.test(r.label));
  assert.equal(budgets.value, "500K");
});

test("tagParts classifies real engine tags by marker", () => {
  assert.deepEqual(tagParts("✓ region:north"), { kind: "good", text: "region:north" });
  assert.deepEqual(tagParts("+ budget"), { kind: "good", text: "budget" });
  assert.deepEqual(tagParts("~ type"), { kind: "partial", text: "type" });
  assert.deepEqual(tagParts("✕ price"), { kind: "weak", text: "price" });
  assert.deepEqual(tagParts("- rooms"), { kind: "weak", text: "rooms" });
  assert.deepEqual(tagParts("plain note"), { kind: "neutral", text: "plain note" });
});

test("tagParts handles engine tags with TRAILING markers (arabic output)", () => {
  assert.deepEqual(tagParts("77–113 م² ✓"), { kind: "good", text: "77–113 م²" });
  assert.deepEqual(tagParts("+ المساحة: 100%"), { kind: "good", text: "المساحة: 100%" });
  assert.deepEqual(tagParts("~ السعر: 70%"), { kind: "partial", text: "السعر: 70%" });
});

test("scoreBand thresholds follow the product bands", () => {
  assert.equal(scoreBand(90), "strong");
  assert.equal(scoreBand(75), "good");
  assert.equal(scoreBand(55), "partial");
  assert.equal(scoreBand(20), "weak");
  assert.equal(scoreBand(0), "none");
});

test("prettifyLabel turns snake_case into Title Words", () => {
  assert.equal(prettifyLabel("preferred_regions"), "Preferred Regions");
});

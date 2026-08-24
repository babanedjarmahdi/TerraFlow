import test from "node:test";
import assert from "node:assert/strict";
import { fmtScore, fmtPercent, fmtMs, truncate, toCsv, resultsToCsv } from "../src/core/format.js";

test("formatters handle missing values", () => {
  assert.equal(fmtScore(undefined), "—");
  assert.equal(fmtScore(0.123456), "0.1235");
  assert.equal(fmtPercent(79.6), "80%");
  assert.equal(fmtMs(950), "950ms");
  assert.equal(fmtMs(1500), "1.50s");
});

test("truncate keeps ellipsis within bound", () => {
  assert.equal(truncate("abcdef", 4), "abc…");
  assert.equal(truncate("ab", 10), "ab");
});

test("csv escapes quotes, commas and newlines", () => {
  const csv = toCsv([
    ["a,b", 'say "hi"', "line1\nline2"],
  ]);
  assert.equal(csv, `"a,b","say ""hi""","line1\nline2"`);
});

test("resultsToCsv includes header + BOM + joined tags", () => {
  const result = {
    list_id: "L1",
    items: [{ target_id: "ت#4", score: 0.8, percent: 80, tags: ["✓ نوع", "~ موقع"], breakdown: { type: 1 } }],
  };
  const csv = resultsToCsv(result);
  assert.ok(csv.startsWith("\uFEFF"));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines[0], "rank,target_id,score,percent,tags,breakdown");
  // no special chars → left unquoted, but intact UTF-8
  assert.ok(lines[1].includes("ت#4"), lines[1]);
  assert.ok(lines[1].includes("✓ نوع | ~ موقع"));
  // breakdown is an object → JSON + quoted with doubled quotes
  assert.ok(lines[1].includes('"{""type"":1}"'), lines[1]);
});

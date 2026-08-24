/* Golden parity: the ported domain must reproduce legacy match-engine.mjs output
 * EXACTLY (percent, breakdown, tags, order) across the full 1000x34 population. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildClientShape, buildPropShape, scoreMatch } from "../src/domains/real-estate/heuristic.ts";

const snapPath = fileURLToPath(new URL("./fixtures/legacy_snapshot.json", import.meta.url));
interface SnapProp extends Record<string, unknown> { row: number }
interface SnapMatch {
  key: string;
  id: string;
  row: number;
  percent: number;
  breakdown: Record<string, number>;
  tags: string[];
}
interface SnapClient extends Record<string, unknown> {
  name: string;
  matches: SnapMatch[];
}
const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as {
  properties: SnapProp[];
  clients: SnapClient[];
};

test("snapshot shape", () => {
  assert.equal(snap.properties.length, 1000);
  assert.equal(snap.clients.length, 34);
});

test("derived property attributes match legacy serialization", () => {
  for (const p of snap.properties) {
    const shape = buildPropShape(p);
    if (p.typeResolved != null) assert.equal(shape.typeResolved, p.typeResolved, `type ${p.id}`);
    if (p.price != null) assert.deepEqual(shape.price, p.price, `price ${p.id}`);
    assert.equal(shape.isCentral, Boolean(p.isCentral), `central ${p.id}`);
  }
});

test("full-population scoring parity vs legacy data.js", () => {
  const props = snap.properties.map((raw) => ({ key: `${String(raw.id)}#${Number(raw.row)}`, shape: buildPropShape(raw) }));
  let compared = 0;
  for (const client of snap.clients) {
    const cs = buildClientShape(client);
    const scored = props
      .map(({ key, shape }) => {
        const r = scoreMatch(cs, shape);
        return { key, percent: r.percent, breakdown: r.breakdown, tags: r.tags };
      })
      .filter((m) => m.percent >= 30)
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 80);

    assert.equal(scored.length, client.matches.length, `match count: ${client.name}`);
    for (let i = 0; i < scored.length; i++) {
      const got = scored[i];
      const want = client.matches[i];
      assert.equal(got.key, want.key, `${client.name} #${i} ordering`);
      assert.equal(got.percent, want.percent, `${client.name} ${want.key} percent`);
      assert.deepEqual(got.breakdown, want.breakdown, `${client.name} ${want.key} breakdown`);
      assert.deepEqual(got.tags, want.tags, `${client.name} ${want.key} tags`);
      compared++;
    }
  }
  assert.ok(compared > 1000, `compared only ${compared} scored pairs`);
});

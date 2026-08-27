/* Simulate client traffic through the live API to generate labeled events.
 * Engagement probability follows heuristic quality (+ noise), so a trained model
 * should learn weights pointing in the same direction as the heuristic features.
 * Low-quality shown items are ALSO explicitly rejected (negative signal), so the
 * model learns what a client explicitly turns down, not just what they engage.
 *
 *   node scripts/simulate-traffic.mjs [--actors 80] [--k 10]
 *        [--url http://127.0.0.1:8791] [--reject-p-low .5] [--seed 987654321]
 */
import fs from "node:fs";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const URL0 = arg("url", "http://127.0.0.1:8791");
const ACTORS = Number(arg("actors", 80));
const K = Number(arg("k", 10));
const REJECT_P_LOW = Number(arg("reject-p-low", 0.35));
const REJECT_PLAN = arg("rejects", "on");
const ENGAGE_SLOPE = Number(arg("engage-slope", 6));

const clients = JSON.parse(fs.readFileSync("data/collections/re_clients.json", "utf8"));
if (!clients.length) throw new Error("no clients — seed first");

const REJECT_REASONS = [
  "too_expensive",
  "wrong_location",
  "wrong_type",
  "too_small",
  "too_large",
  "condition",
  "unsuitable_other",
  "already_seen",
  "unavailable",
];

const seed0 = Number(arg("seed", 987654321));
let seed = seed0 >>> 0;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

async function api(pathname, body) {
  const res = await fetch(URL0 + pathname, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${pathname} -> ${res.status}: ${await res.text()}`);
  return res.json();
}

const stats = { matches: 0, views: 0, contacts: 0, rejects: 0, errors: 0 };
const BATCH = 8;
for (let i = 0; i < ACTORS; i += BATCH) {
  const slice = Array.from({ length: Math.min(BATCH, ACTORS - i) }, (_, j) => clients[(i + j) % clients.length]);
  await Promise.all(slice.map(async (c, j) => {
    const actorId = `sim-${seed0}-${i + j}-${crypto.randomUUID().slice(0, 8)}`;
    try {
      const r = await api("/api/match", { domain: "real-estate", actor_id: actorId, source: { id: c.id }, k: K, placement: "sim" });
      stats.matches++;
      const events = [];
      // Engagement is a monotonic (but noisy) function of the engine's own heuristic
      // percent: the better a property matches the client (per the heuristic the LR
      // features reconstruct), the more likely it is to be engaged. This gives the
      // learned model a genuine, learnable signal that mirrors real preference.
      for (const item of r.items) {
        const pcent = item.percent / 100;
        const pEngage = 1 / (1 + Math.exp(-ENGAGE_SLOPE * (pcent - 0.5)));
        if (rand() < pEngage) {
          events.push({
            event_id: crypto.randomUUID(), occurred_at: new Date().toISOString(), schema_version: 1,
            domain: "real-estate", actor_id: actorId, source_id: c.id, target_id: item.target_id,
            event_type: "view_details", context: { list_id: r.list_id },
          });
          if (rand() < 0.3) {
            events.push({
              event_id: crypto.randomUUID(), occurred_at: new Date().toISOString(), schema_version: 1,
              domain: "real-estate", actor_id: actorId, source_id: c.id, target_id: item.target_id,
              event_type: "contact_agent", context: { list_id: r.list_id },
            });
          }
        } else if (REJECT_PLAN !== "off" && item.percent < 50 && rand() < REJECT_P_LOW) {
          // explicit rejection of a low-quality item => real negative label
          const reason = REJECT_REASONS[Math.floor(rand() * REJECT_REASONS.length)];
          events.push({
            event_id: crypto.randomUUID(), occurred_at: new Date().toISOString(), schema_version: 1,
            domain: "real-estate", actor_id: actorId, source_id: c.id, target_id: item.target_id,
            event_type: "reject",
            payload: { reason },
            context: { list_id: r.list_id },
          });
          stats.rejects++;
        }
      }
      if (events.length) {
        const res = await api("/api/events", { events });
        stats.views += res.accepted;
      }
    } catch (e) { stats.errors++; console.error(actorId, e.message); }
  }));
}
console.log(`done: ${JSON.stringify(stats)} (actors=${ACTORS}, k=${K})`);

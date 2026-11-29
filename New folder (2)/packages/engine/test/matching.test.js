import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_PREFS_VERSION,
  validateClientPreferences,
  scoreProperty,
  rankProperties,
  effectiveType,
  effectiveStatus,
  effectiveLocation,
  effectiveArea,
  effectivePriceDzd,
} from '../src/matching.js';

// ---- helpers ---------------------------------------------------------------

function rec({ ai = {}, areaM2 = null, sourceFile = 'f.kmz', placemarkIndex = 0 } = {}) {
  return { schemaVersion: 1, sourceFile, placemarkIndex, name: '150م', areaM2, description: '...', lat: 1, lon: 2, ai };
}

const fullClient = {
  schemaVersion: 1,
  hard: { types: ['أرض'], statuses: ['متوفر'], areaM2: { min: 200, max: 1000 }, priceDzd: { max: 10_000_000 } },
  soft: {
    preferredTypes: ['أرض'],
    preferredLocations: ['صالوحة'],
    areaM2: { target: 500 },
    priceDzd: { target: 8_000_000 },
  },
};

// ---- validation ------------------------------------------------------------

test('validate: empty prefs are valid (matches everything)', () => {
  const v = validateClientPreferences({});
  assert.equal(v.ok, true);
});

test('validate: rejects bad schemaVersion and unknown top-level fields', () => {
  const v = validateClientPreferences({ schemaVersion: 99, nope: 1 });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('schemaVersion')));
  assert.ok(v.errors.some((e) => e.includes('nope')));
});

test('validate: rejects non-object input', () => {
  for (const bad of [null, undefined, 'x', 42, []]) {
    assert.equal(validateClientPreferences(bad).ok, false);
  }
});

test('validate: rejects inverted and non-numeric ranges', () => {
  assert.equal(validateClientPreferences({ hard: { areaM2: { min: 100, max: 50 } } }).ok, false);
  assert.equal(validateClientPreferences({ hard: { priceDzd: { min: 'x' } } }).ok, false);
  assert.equal(validateClientPreferences({ hard: { areaM2: { wat: 1 } } }).ok, false);
});

test('validate: rejects malformed arrays and weights', () => {
  assert.equal(validateClientPreferences({ hard: { types: [] } }).ok, false);
  assert.equal(validateClientPreferences({ hard: { types: ['أرض', 5] } }).ok, false);
  assert.equal(validateClientPreferences({ soft: { weights: { bogus: 10 } } }).ok, false);
  assert.equal(validateClientPreferences({ soft: { weights: { types: -3 } } }).ok, false);
  assert.equal(validateClientPreferences({ soft: { areaM2: { target: 0 } } }).ok, false);
  assert.equal(validateClientPreferences({ soft: { priceDzd: { target: 1000, extra: 1 } } }).ok, false);
});

test('validate: accepts the full contract shape', () => {
  const v = validateClientPreferences(fullClient);
  assert.deepEqual(v, { ok: true, errors: [] });
});

// ---- accessors -------------------------------------------------------------

test('accessors: ai fields win over raw; null-safe without ai', () => {
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'صالوحة', area_m2: 400 }, areaM2: 150 });
  assert.equal(effectiveType(r), 'أرض');
  assert.equal(effectiveStatus(r), 'متوفر');
  assert.equal(effectiveLocation(r), 'صالوحة');
  assert.equal(effectiveArea(r), 400); // ai.area_m2 beats raw areaM2
  // price: 800 مليون -> 8_000_000 DA (million centimes convention)
  assert.equal(effectivePriceDzd(rec({ ai: { price_in_million: 800 } })), 8_000_000);

  const bare = rec({}); // ai = {} present
  assert.equal(effectivePriceDzd(rec({})), null); // no ai object at all
  assert.equal(effectiveType({}), null);
  assert.equal(effectiveArea({ ai: {} }), null);
  assert.equal(effectiveArea({ ai: {}, areaM2: 90 }), 90); // falls back to raw
});

// ---- hard constraints -------------------------------------------------------

test('hard: matching constraints keep the property eligible', () => {
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'صالوحة', area_m2: 500, price_in_million: 800 } });
  const res = scoreProperty(fullClient, r);
  assert.equal(res.eligible, true);
  assert.deepEqual(res.hardFailures, []);
});

test('hard: any violated constraint excludes and lists a reason', () => {
  // satisfies everything except types
  const r = rec({ ai: { property_type: 'منزل', status: 'متوفر', location: 'صالوحة', area_m2: 500, price_in_million: 800 } });
  const res = scoreProperty(fullClient, r);
  assert.equal(res.eligible, false);
  assert.equal(res.score, null);
  assert.equal(res.hardFailures.length, 1);
  assert.equal(res.hardFailures[0].criterion, 'types');
  assert.match(res.hardFailures[0].detail, /منزل/);
});

test('hard: missing data fails closed (unknown type/area/price/location)', () => {
  const client = { schemaVersion: 1, hard: { types: ['أرض'], statuses: ['متوفر'], locations: ['صالوحة'], areaM2: { min: 1 }, priceDzd: { max: 100 } } };
  const res = scoreProperty(client, rec({}));
  assert.equal(res.eligible, false);
  const criteria = res.hardFailures.map((f) => f.criterion).sort();
  assert.deepEqual(criteria, ['areaM2', 'locations', 'priceDzd', 'statuses', 'types']);
});

test('hard: area bounds are inclusive on both edges', () => {
  const client = { schemaVersion: 1, hard: { areaM2: { min: 200, max: 1000 } } };
  assert.equal(scoreProperty(client, rec({ ai: { area_m2: 200 } })).eligible, true);
  assert.equal(scoreProperty(client, rec({ ai: { area_m2: 1000 } })).eligible, true);
  assert.equal(scoreProperty(client, rec({ ai: { area_m2: 199 } })).eligible, false);
  assert.equal(scoreProperty(client, rec({ ai: { area_m2: 1001 } })).eligible, false);
});

test('hard: derived DA price is checked (million centimes convention)', () => {
  const client = { schemaVersion: 1, hard: { priceDzd: { max: 9_000_000 } } };
  // 900 مليون = 9_000_000 DA exactly -> boundary is inclusive
  assert.equal(scoreProperty(client, rec({ ai: { price_in_million: 900 } })).eligible, true);
  assert.equal(scoreProperty(client, rec({ ai: { price_in_million: 901 } })).eligible, false);
});

test('hard: location comparison ignores diacritics/case/spacing and allows containment', () => {
  const client = { schemaVersion: 1, hard: { locations: ['صالوحة'] } };
  assert.equal(scoreProperty(client, rec({ ai: { location: '  صَالُوحَة ' } })).eligible, true);
  assert.equal(scoreProperty(client, rec({ ai: { location: 'حي صالوحة الشرقية' } })).eligible, true);
  assert.equal(scoreProperty(client, rec({ ai: { location: 'اموضان' } })).eligible, false);
});

test('scoreProperty throws on invalid preferences (fail loud)', () => {
  assert.throws(() => scoreProperty({ schemaVersion: 2 }, rec()), /Invalid client preferences/);
  assert.throws(() => rankProperties(null, []).matches, /Invalid client preferences|must be an object/);
});

// ---- soft scoring -----------------------------------------------------------

test('soft: perfect match across all four criteria scores 100', () => {
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'صالوحة', area_m2: 500, price_in_million: 800 } });
  const res = scoreProperty(fullClient, r);
  assert.equal(res.score, 100);
  assert.equal(res.consideredWeight, 100);
  const byId = Object.fromEntries(res.breakdown.map((b) => [b.criterion, b]));
  assert.deepEqual([byId.types.points, byId.locations.points, byId.area.points, byId.price.points], [30, 30, 20, 20]);
});

test('soft: unconfigured criteria are excluded from the denominator', () => {
  const client = { schemaVersion: 1, soft: { preferredLocations: ['صالوحة'] } };
  const hit = scoreProperty(client, rec({ ai: { location: 'صالوحة' } }));
  assert.equal(hit.score, 100); // 30 earned / 30 considered
  assert.equal(hit.consideredWeight, 30);

  const miss = scoreProperty(client, rec({ ai: { location: 'اموضان' } }));
  assert.equal(miss.score, 0);
});

test('soft: missing property data drops the criterion out (never punished to 0)', () => {
  const client = { schemaVersion: 1, soft: { preferredTypes: ['أرض'] } };
  const res = scoreProperty(client, rec({})); // no ai at all
  assert.equal(res.eligible, true); // nothing hard configured
  assert.equal(res.score, 0); // nothing applicable -> ties at 0
  assert.equal(res.breakdown[0].applicable, false);
  assert.match(res.breakdown[0].detail, /skipped/);
});

test('soft: partial location overlap earns half credit', () => {
  const client = { schemaVersion: 1, soft: { preferredLocations: ['صالوحة'] } };
  const res = scoreProperty(client, rec({ ai: { location: 'حي صالوحة' } }));
  assert.equal(res.breakdown[0].fraction, 0.5);
  assert.equal(res.score, 50); // 15 / 30
});

test('soft: area decay is exact at target, linear within falloff, zero beyond', () => {
  const client = { schemaVersion: 1, soft: { areaM2: { target: 500 } } }; // tol 250
  const at = scoreProperty(client, rec({ ai: { area_m2: 500 } }));
  assert.equal(at.breakdown[0].points, 20);
  const mid = scoreProperty(client, rec({ ai: { area_m2: 375 } })); // |diff|=125 -> 0.5
  assert.ok(Math.abs(mid.breakdown[0].fraction - 0.5) < 1e-9);
  const edge = scoreProperty(client, rec({ ai: { area_m2: 750 } })); // at tolerance edge -> 0
  assert.equal(edge.breakdown[0].fraction, 0);
  assert.equal(edge.score, 0);
});

test('soft: custom weights are honored', () => {
  const client = {
    schemaVersion: 1,
    soft: { preferredLocations: ['صالوحة'], weights: { locations: 60, types: 40 } },
  };
  const r = rec({ ai: { location: 'صالوحة', property_type: 'منزل' } }); // only locations configured
  const res = scoreProperty(client, r);
  assert.equal(res.score, 100); // 60/60 — weight of unconfigured criteria is irrelevant
});

test('soft: mixed scores sum deterministically', () => {
  // types hit (30) + location partial (15) + area 400 vs 500 (12) + price 9M vs 8M (15) = 72
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'حي صالوحة', area_m2: 400, price_in_million: 900 } });
  const res = scoreProperty(fullClient, r);
  assert.equal(res.score, 72);
});

test('scoring is deterministic: identical inputs produce deep-equal results', () => {
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'صالوحة', area_m2: 480, price_in_million: 850 } });
  assert.deepEqual(scoreProperty(fullClient, r), scoreProperty(fullClient, r));
});

test('scores are always integers within 0..100', () => {
  const r = rec({ ai: { property_type: 'أرض', status: 'متوفر', location: 'غريبة', area_m2: 333, price_in_million: 733 } });
  for (let i = 0; i < 20; i++) {
    const s = scoreProperty(fullClient, r).score;
    assert.ok(Number.isInteger(s) && s >= 0 && s <= 100, `score out of range: ${s}`);
  }
});

// ---- ranking ----------------------------------------------------------------

test('rank: sorts by score desc, keeps stable order on ties, respects limit', () => {
  const client = { schemaVersion: 1, soft: { preferredLocations: ['صالوحة'] } };
  const records = [
    rec({ sourceFile: 'a.kmz', ai: { location: 'اموضان' } }),   // 0
    rec({ sourceFile: 'b.kmz', ai: { location: 'صالوحة' } }),   // 100
    rec({ sourceFile: 'c.kmz', ai: { location: 'اموضان' } }),   // 0 (tie with a)
    rec({ sourceFile: 'd.kmz', ai: { location: 'صالوحة' } }),   // 100 (tie with b)
  ];
  const { matches, stats } = rankProperties(client, records, { limit: 3 });
  assert.deepEqual(matches.map((m) => m.key), ['b.kmz@0', 'd.kmz@0', 'a.kmz@0']);
  assert.deepEqual(stats, { evaluated: 4, eligible: 4, returned: 3 });
});

test('rank: ineligible properties are excluded and counted in stats', () => {
  const client = { schemaVersion: 1, hard: { types: ['أرض'] } };
  const records = [
    rec({ sourceFile: 'land.kmz', ai: { property_type: 'أرض' } }),
    rec({ sourceFile: 'house.kmz', ai: { property_type: 'منزل' } }),
    rec({ sourceFile: 'unknown.kmz', ai: {} }),
  ];
  const { matches, stats } = rankProperties(client, records);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].key, 'land.kmz@0');
  assert.deepEqual(stats, { evaluated: 3, eligible: 1, returned: 1 });
});

test('rank: empty record list yields empty matches and zeroed stats', () => {
  const { matches, stats } = rankProperties(fullClient, []);
  assert.deepEqual(matches, []);
  assert.deepEqual(stats, { evaluated: 0, eligible: 0, returned: 0 });
});

test('prefs contract version is pinned at 1', () => {
  assert.equal(CLIENT_PREFS_VERSION, 1);
});

test('rank: every match carries its explainable breakdown', () => {
  const client = { schemaVersion: 1, soft: { preferredTypes: ['أرض'] } };
  const { matches } = rankProperties(client, [rec({ ai: { property_type: 'أرض' } })]);
  assert.equal(matches.length, 1);
  const b = matches[0].breakdown[0];
  assert.equal(b.criterion, 'types');
  assert.equal(b.kind, 'soft');
  assert.equal(b.applicable, true);
  assert.equal(b.points, 30); // default weight
});

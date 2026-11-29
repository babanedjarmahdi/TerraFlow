import { computePriceDzd, normalizeText } from '@terraflow/shared';

// ---------------------------------------------------------------------------
// Client/property matching — deterministic, explainable scoring (no LLM).
//
// Foundation for the TerraFlow matching capability. Design invariants:
//   1. Pure functions: same inputs -> same output. No clock, no randomness,
//      no network, no model calls. An LLM may PRE-process free-form notes
//      into structured preference fields upstream; the runtime matcher only
//      ever sees structured data.
//   2. Every point is explained: results carry a per-criterion breakdown
//      (weights, fractions, reasons) suitable for UI display.
//   3. Hard constraints are fail-closed: a constraint that cannot be verified
//      because property data is missing EXCLUDES the property, with the
//      reason recorded in `hardFailures`.
//   4. Soft preferences never punish data gaps: a criterion whose value is
//      missing on the property is "not applicable" and drops out of the
//      score denominator instead of counting as 0.
//
// Client preferences contract (v1):
// {
//   schemaVersion: 1,
//   clientId?: string|number,
//   name?: string,
//   hard: {                        // ALL configured constraints must pass
//     types?: string[],            // allowed ai.property_type values
//     statuses?: string[],         // allowed ai.status values
//     locations?: string[],        // allowed ai.location (normalized compare)
//     areaM2?: { min?, max? },     // inclusive bounds on effective area
//     priceDzd?: { min?, max? },   // inclusive bounds on derived DA price
//   },
//   soft: {                        // weighted 0..100, higher = better
//     preferredTypes?: string[],
//     preferredLocations?: string[],
//     areaM2?: { target },         // linear falloff within +/-50% of target
//     priceDzd?: { target },       // linear falloff within +/-50% of target
//     weights?: { types?, locations?, area?, price? }, // default 30/30/20/20
//   },
// }
//
// Scoring: each configured+applicable soft criterion earns
// `weight * fraction`; the total score is round(earned / considered * 100),
// so scores stay comparable across clients with different preference sets.
// With no (configured & applicable) soft criteria, eligible properties tie
// at score 0 — nothing was preferred, so nothing ranks higher.
// ---------------------------------------------------------------------------

export const CLIENT_PREFS_VERSION = 1;

const DEFAULT_WEIGHTS = { types: 30, locations: 30, area: 20, price: 20 };
const TOP_KEYS = ['schemaVersion', 'clientId', 'name', 'hard', 'soft'];
const HARD_KEYS = ['types', 'statuses', 'locations', 'areaM2', 'priceDzd'];
const SOFT_KEYS = ['preferredTypes', 'preferredLocations', 'areaM2', 'priceDzd', 'weights'];
const WEIGHT_KEYS = ['types', 'locations', 'area', 'price'];

// ---- Field accessors: the single seam that knows the record shape ----------
// Future notes-extraction only has to enrich `ai` (or these accessors) for new
// criteria to become matchable — the scorer itself stays untouched.

export function effectiveType(record) {
  const t = record?.ai?.property_type;
  return t == null || t === '' ? null : String(t);
}

export function effectiveStatus(record) {
  const s = record?.ai?.status;
  return s == null || s === '' ? null : String(s);
}

export function effectiveLocation(record) {
  const l = record?.ai?.location;
  return l == null || l === '' ? null : String(l).trim();
}

export function effectiveArea(record) {
  return record?.ai?.area_m2 ?? record?.areaM2 ?? null;
}

export function effectivePriceDzd(record) {
  return record?.ai ? computePriceDzd(record.ai) : null;
}

// ---- Validation ------------------------------------------------------------

function isStringArray(v) {
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim() !== '');
}

function validateRange(errors, path, range) {
  if (!range || typeof range !== 'object' || Array.isArray(range)) {
    errors.push(`${path} must be an object like { min, max }`);
    return;
  }
  for (const k of Object.keys(range)) {
    if (k !== 'min' && k !== 'max') errors.push(`unknown field in ${path}: ${k}`);
    else if (range[k] != null && !Number.isFinite(range[k])) errors.push(`${path}.${k} must be a finite number`);
  }
  if (Number.isFinite(range.min) && Number.isFinite(range.max) && range.min > range.max) {
    errors.push(`${path}.min must be <= ${path}.max`);
  }
}

export function validateClientPreferences(prefs) {
  const errors = [];
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) {
    return { ok: false, errors: ['client preferences must be an object'] };
  }
  for (const k of Object.keys(prefs)) {
    if (!TOP_KEYS.includes(k)) errors.push(`unknown top-level field: ${k}`);
  }
  // An omitted schemaVersion means the current contract; an explicit other
  // version is a hard error so a stale client never silently mis-scores.
  if (prefs.schemaVersion != null && prefs.schemaVersion !== CLIENT_PREFS_VERSION) {
    errors.push(`schemaVersion must be ${CLIENT_PREFS_VERSION}`);
  }
  if (prefs.clientId != null && typeof prefs.clientId !== 'string' && typeof prefs.clientId !== 'number') {
    errors.push('clientId must be a string or number');
  }

  const hard = prefs.hard == null ? {} : prefs.hard;
  if (typeof hard !== 'object' || Array.isArray(hard)) {
    errors.push('hard must be an object');
  } else {
    for (const k of Object.keys(hard)) {
      if (!HARD_KEYS.includes(k)) { errors.push(`unknown hard field: ${k}`); continue; }
      if (k === 'types' || k === 'statuses' || k === 'locations') {
        if (!isStringArray(hard[k])) errors.push(`hard.${k} must be a non-empty array of strings`);
      } else {
        validateRange(errors, `hard.${k}`, hard[k]);
      }
    }
  }

  const soft = prefs.soft == null ? {} : prefs.soft;
  if (typeof soft !== 'object' || Array.isArray(soft)) {
    errors.push('soft must be an object');
  } else {
    for (const k of Object.keys(soft)) {
      if (!SOFT_KEYS.includes(k)) { errors.push(`unknown soft field: ${k}`); continue; }
      if (k === 'preferredTypes' || k === 'preferredLocations') {
        if (!isStringArray(soft[k])) errors.push(`soft.${k} must be a non-empty array of strings`);
      } else if (k === 'weights') {
        const w = soft[k];
        if (!w || typeof w !== 'object' || Array.isArray(w)) {
          errors.push('soft.weights must be an object');
        } else {
          for (const wk of Object.keys(w)) {
            if (!WEIGHT_KEYS.includes(wk)) errors.push(`unknown weight: ${wk}`);
            else if (!Number.isFinite(w[wk]) || w[wk] < 0) errors.push(`soft.weights.${wk} must be a number >= 0`);
          }
        }
      } else {
        const r = soft[k];
        if (!r || typeof r !== 'object' || Array.isArray(r) || !Number.isFinite(r.target) || r.target <= 0) {
          errors.push(`soft.${k} must be an object with a positive numeric target`);
        } else if (Object.keys(r).some((rk) => rk !== 'target')) {
          errors.push(`unknown field in soft.${k}: only { target } is supported`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

function validated(client) {
  const v = validateClientPreferences(client);
  if (!v.ok) throw new Error(`Invalid client preferences: ${v.errors.join('; ')}`);
  return client;
}

// ---- Comparison helpers ----------------------------------------------------

function normList(list) {
  return (list || []).map((s) => normalizeText(s)).filter(Boolean);
}

// Deterministic Arabic-friendly compare: normalized equality, then containment
// either way (locality names are often written with prefixes, e.g. "حي صالوحة").
function compareLocations(actualRaw, preferredRaw) {
  const a = normalizeText(actualRaw);
  for (const p of preferredRaw) {
    const pn = normalizeText(p);
    if (!pn) continue;
    if (a === pn) return { hit: p, fraction: 1 };
    if (a.includes(pn) || pn.includes(a)) return { hit: p, fraction: 0.5 };
  }
  return { hit: null, fraction: 0 };
}

function decay(actual, target, floor) {
  const tol = Math.max(Math.abs(target) * 0.5, floor);
  return Math.max(0, 1 - Math.abs(actual - target) / tol);
}

function contains(haystackList, needleNorm) {
  return normList(haystackList).includes(needleNorm);
}

// ---- Scoring ---------------------------------------------------------------

export function scoreProperty(client, record) {
  validated(client);
  const hard = client.hard || {};
  const soft = client.soft || {};
  const weights = { ...DEFAULT_WEIGHTS, ...(soft.weights || {}) };

  // -- hard constraints (fail-closed) --
  const hardFailures = [];
  const check = (criterion, ok, detail) => {
    if (!ok) hardFailures.push({ criterion, kind: 'hard', ok: false, detail });
    return ok;
  };

  let eligible = true;
  if (hard.types) {
    const t = effectiveType(record);
    eligible = check('types', t != null && contains(hard.types, normalizeText(t)),
      t == null ? 'property_type unknown (no AI data)' : `type "${t}" not in [${hard.types.join(', ')}]`) && eligible;
  }
  if (hard.statuses) {
    const s = effectiveStatus(record);
    eligible = check('statuses', s != null && contains(hard.statuses, normalizeText(s)),
      s == null ? 'status unknown (no AI data)' : `status "${s}" not in [${hard.statuses.join(', ')}]`) && eligible;
  }
  if (hard.locations) {
    const loc = effectiveLocation(record);
    const cmp = loc == null ? { fraction: 0 } : compareLocations(loc, hard.locations);
    eligible = check('locations', loc != null && cmp.fraction > 0,
      loc == null ? 'location unknown (no AI data)' : `location "${loc}" does not match [${hard.locations.join(', ')}]`) && eligible;
  }
  if (hard.areaM2) {
    const a = effectiveArea(record);
    const inRange = a != null
      && (hard.areaM2.min == null || a >= hard.areaM2.min)
      && (hard.areaM2.max == null || a <= hard.areaM2.max);
    eligible = check('areaM2', inRange,
      a == null ? 'area unknown' : `area ${a} m² outside [${hard.areaM2.min ?? '-∞'}, ${hard.areaM2.max ?? '∞'}]`) && eligible;
  }
  if (hard.priceDzd) {
    const p = effectivePriceDzd(record);
    const inRange = p != null
      && (hard.priceDzd.min == null || p >= hard.priceDzd.min)
      && (hard.priceDzd.max == null || p <= hard.priceDzd.max);
    eligible = check('priceDzd', inRange,
      p == null ? 'price unknown (no derivable DA price)' : `price ${p} DA outside [${hard.priceDzd.min ?? '-∞'}, ${hard.priceDzd.max ?? '∞'}]`) && eligible;
  }

  if (!eligible) {
    return { eligible: false, score: null, hardFailures, breakdown: [], consideredWeight: 0, earnedPoints: 0 };
  }

  // -- soft preferences (weighted; data gaps drop out of the denominator) --
  const breakdown = [];
  let earned = 0;
  let considered = 0;

  const addSoft = (criterion, configured, applicable, fraction, detail) => {
    if (!configured) return; // unconfigured criteria are simply not part of the model
    const weight = weights[criterion];
    if (!applicable) {
      breakdown.push({ criterion, kind: 'soft', applicable: false, weight, fraction: null, points: 0, detail });
      return;
    }
    const points = weight * fraction;
    earned += points;
    considered += weight;
    breakdown.push({ criterion, kind: 'soft', applicable: true, weight, fraction, points, detail });
  };

  if (soft.preferredTypes) {
    const t = effectiveType(record);
    const hit = t != null && contains(soft.preferredTypes, normalizeText(t));
    addSoft('types', true, t != null, hit ? 1 : 0,
      t == null ? 'property_type unknown — criterion skipped'
        : hit ? `type "${t}" is preferred` : `type "${t}" is not among preferred types`);
  }
  if (soft.preferredLocations) {
    const loc = effectiveLocation(record);
    const cmp = loc == null ? { hit: null, fraction: 0 } : compareLocations(loc, soft.preferredLocations);
    addSoft('locations', true, loc != null, cmp.fraction,
      loc == null ? 'location unknown — criterion skipped'
        : cmp.fraction === 1 ? `"${loc}" equals preferred "${cmp.hit}"`
        : cmp.fraction === 0.5 ? `"${loc}" partially overlaps "${cmp.hit}"`
        : `"${loc}" is not among preferred locations`);
  }
  if (soft.areaM2) {
    const a = effectiveArea(record);
    const f = a == null ? 0 : decay(a, soft.areaM2.target, 25);
    addSoft('area', true, a != null, f,
      a == null ? 'area unknown — criterion skipped'
        : `area ${a} m² vs target ${soft.areaM2.target} m² (±${Math.max(soft.areaM2.target * 0.5, 25)} falloff)`);
  }
  if (soft.priceDzd) {
    const p = effectivePriceDzd(record);
    const f = p == null ? 0 : decay(p, soft.priceDzd.target, 10000);
    addSoft('price', true, p != null, f,
      p == null ? 'price unknown — criterion skipped'
        : `price ${p} DA vs target ${soft.priceDzd.target} DA`);
  }

  const score = considered > 0 ? Math.round((earned / considered) * 100) : 0;
  return {
    eligible: true,
    score,
    hardFailures: [],
    breakdown,
    consideredWeight: considered,
    earnedPoints: earned,
  };
}

// Rank properties for one client: eligible records only, best score first.
// Stable: equal scores keep input order. Returns { matches, stats }.
export function rankProperties(client, records, { limit = null } = {}) {
  validated(client);
  const list = Array.isArray(records) ? records : [];
  const matches = [];
  let eligibleCount = 0;

  for (const record of list) {
    const result = scoreProperty(client, record);
    if (!result.eligible) continue;
    eligibleCount++;
    matches.push({
      key: `${record.sourceFile}@${record.placemarkIndex ?? 0}`,
      record,
      score: result.score,
      breakdown: result.breakdown,
    });
  }

  matches.sort((a, b) => b.score - a.score); // V8 sort is stable -> ties keep input order
  const limited = limit != null ? matches.slice(0, limit) : matches;

  return {
    matches: limited,
    stats: { evaluated: list.length, eligible: eligibleCount, returned: limited.length },
  };
}

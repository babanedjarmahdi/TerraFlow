/* Domain adapter: real estate (TerraFlow AMS) — the engine's first client.
 * Assembles text/gazetteer/heuristic/features/importer into contract C1. */
import { hashNames, uid } from "../../util.ts";
import type { DomainAdapter } from "../../contracts.ts";
import { REAL_ESTATE_FEATURES } from "./features.ts";
import { buildClientShape, buildPropShape, scoreMatch } from "./heuristic.ts";
import { renderExplanationAr } from "./explainAr.ts";
import { importFromFile } from "./importer.ts";

const INFORMATIVE_TYPES = ["view_details", "save", "share", "contact_agent", "visit_requested", "offer_made", "closed_deal"];

export const REJECT_REASONS = [
  "too_expensive",
  "wrong_location",
  "wrong_type",
  "too_small",
  "too_large",
  "condition",
  "unsuitable_other",
  "already_seen",
  "unavailable",
] as const;

const names = REAL_ESTATE_FEATURES.map((f) => f.name);

export const realEstateDomain: DomainAdapter = {
  name: "real-estate",
  sourceType: "client",
  targetType: "property",
  sourceCollection: "re_clients",
  targetCollection: "re_properties",

  featureSchema: {
    version: 1,
    hash: hashNames(names),
    names,
    defs: REAL_ESTATE_FEATURES,
  },

  constraints: [
    {
      name: "exclude_places",
      doc: "Exclude any property whose location intersects the given places.",
      evaluate(target, value, _ctx) {
        const exclusions = Array.isArray(value) ? value.map(String) : [];
        if (exclusions.length === 0) return false;
        const p = buildPropShape(target.attributes);
        if (p.places.size === 0) return false;
        for (const x of exclusions) if (p.places.has(x)) return true;
        return false;
      },
    },
  ],

  heuristic(source, target) {
    const c = buildClientShape(source.attributes);
    const p = buildPropShape(target.attributes);
    return scoreMatch(c, p);
  },

  explain: renderExplanationAr,

  eventTaxonomy: [
    { type: "impression", kind: "exposure" },
    { type: "view_details", kind: "engagement" },
    { type: "save", kind: "engagement" },
    { type: "share", kind: "engagement" },
    { type: "contact_agent", kind: "outcome" },
    { type: "visit_requested", kind: "outcome" },
    { type: "offer_made", kind: "outcome" },
    { type: "closed_deal", kind: "outcome" },
    { type: "reject", kind: "rejection", reasons: [...REJECT_REASONS] },
  ],

  async prepareContext(source, deps) {
    const srcEngagements = deps.sink ? deps.sink.countByActor(source.id, INFORMATIVE_TYPES) : 0;
    return { srcEngagements };
  },

  normalizeSource(raw) {
    return {
      id: String(raw.id ?? `anon_${uid()}`),
      type: "client",
      attributes: raw,
      meta: raw.meta as Record<string, unknown> | undefined,
    };
  },

  normalizeTarget(raw) {
    return {
      id: String(raw.id ?? `prop_${uid()}`),
      type: "property",
      attributes: raw,
      meta: raw.meta as Record<string, unknown> | undefined,
    };
  },

  importers: {
    excel: importFromFile,
  },
};

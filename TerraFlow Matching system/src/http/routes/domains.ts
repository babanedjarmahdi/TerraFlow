import { HttpError } from "../../util.ts";
import type { RouterCtx } from "../router.ts";
import type { Runtime } from "../../services/runtime.ts";

/** GET /api/domains — registered domain names. */
export function listDomains(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  return { domains: [...rt.domains.keys()] };
}

/**
 * GET /api/domains/:name — serializable capability descriptor.
 * Pure introspection over the DomainAdapter: lets generic clients build
 * requests and render results without knowing any domain semantics.
 */
export function domainDescriptor(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const d = rt.domains.get(ctx.params.name);
  if (!d) throw new HttpError(404, "unknown_domain", `no domain named "${ctx.params.name}"`);
  return {
    name: d.name,
    source_type: d.sourceType,
    target_type: d.targetType,
    source_collection: d.sourceCollection,
    target_collection: d.targetCollection,
    inline_source_supported: typeof d.normalizeSource === "function",
    feature_schema: {
      version: d.featureSchema.version,
      hash: d.featureSchema.hash,
      names: [...d.featureSchema.names],
    },
    constraints: d.constraints.map((c) => ({ name: c.name, doc: c.doc ?? null })),
    retrievers: Object.keys(d.retrievers ?? {}),
    event_taxonomy: d.eventTaxonomy.map((t) => ({ type: t.type, kind: t.kind })),
    explanations: typeof d.explain === "function",
  };
}

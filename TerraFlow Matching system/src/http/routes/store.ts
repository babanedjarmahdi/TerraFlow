import { HttpError } from "../../util.ts";
import type { RouterCtx } from "../router.ts";
import type { Runtime } from "../../services/runtime.ts";

/** Only collections explicitly declared by registered domains are readable. */
function allowedCollections(rt: Runtime): Set<string> {
  const names = new Set<string>();
  for (const d of rt.domains.values()) {
    names.add(d.sourceCollection);
    names.add(d.targetCollection);
  }
  return names;
}

/**
 * GET /api/store/:collection?limit=&offset=&q=
 * Generic read-only entity browsing so clients can render real entity
 * titles/details instead of raw ids. No domain semantics here.
 */
export async function listEntities(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const name = String(ctx.params.collection ?? "");
  if (!allowedCollections(rt).has(name)) throw new HttpError(404, "unknown_collection", `collection "${name}" is not exposed`);

  const url = ctx.url;
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit") ?? 100)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  const docs = await rt.store.collection<{ id: string }>(name).list();
  const filtered = q
    ? docs.filter((d) => d.id.toLowerCase().includes(q) || JSON.stringify(d).toLowerCase().includes(q))
    : docs;

  return {
    collection: name,
    total: docs.length,
    matched: filtered.length,
    items: filtered.slice(offset, offset + limit),
  };
}

/** GET /api/store/:collection/:id */
export async function getEntity(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const name = String(ctx.params.collection ?? "");
  if (!allowedCollections(rt).has(name)) throw new HttpError(404, "unknown_collection", `collection "${name}" is not exposed`);
  const doc = await rt.store.collection<{ id: string }>(name).get(String(ctx.params.id));
  if (!doc) throw new HttpError(404, "entity_not_found", `${name}/${ctx.params.id}`);
  return doc;
}

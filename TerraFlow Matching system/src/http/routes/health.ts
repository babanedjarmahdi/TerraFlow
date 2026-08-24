import type { RouterCtx } from "../router.ts";

export async function health(ctx: RouterCtx) {
  const rt = ctx.runtime as import("../../services/runtime.ts").Runtime;
  const collections: Record<string, number> = {};
  for (const [name, domain] of rt.domains) {
    collections[`${name}.sources`] = await rt.store.collection<{ id: string }>(domain.sourceCollection).count();
    collections[`${name}.targets`] = await rt.store.collection<{ id: string }>(domain.targetCollection).count();
  }
  return {
    ok: true,
    uptime_s: Math.round(process.uptime()),
    node: process.version,
    domains: [...rt.domains.keys()],
    collections,
    events_total: rt.sink.totalCount(),
  };
}

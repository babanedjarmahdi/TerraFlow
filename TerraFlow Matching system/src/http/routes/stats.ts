import type { RouterCtx } from "../router.ts";

export async function stats(ctx: RouterCtx) {
  const rt = ctx.runtime as import("../../services/runtime.ts").Runtime;
  const domains: Record<string, unknown> = {};
  for (const [name, domain] of rt.domains) {
    domains[name] = {
      sources: await rt.store.collection<{ id: string }>(domain.sourceCollection).count(),
      targets: await rt.store.collection<{ id: string }>(domain.targetCollection).count(),
      feature_schema: { version: domain.featureSchema.version, hash: domain.featureSchema.hash, features: domain.featureSchema.names.length },
      active_model: rt.registryState().active[name] ?? null,
      shadow_model: rt.registryState().shadow[name] ?? null,
    };
  }
  return { generated_at: new Date().toISOString(), events_total: rt.sink.totalCount(), domains };
}

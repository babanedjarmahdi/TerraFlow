/* Feature definitions — real-estate domain.
 * Components are reused from the heuristic scorer so features and the cold-start
 * ranker can never drift apart. Behavioral features read prepared helpers. */
import type { FeatureContext, FeatureDef } from "../../contracts.ts";
import {
  areaComponent,
  buildClientShape,
  buildPropShape,
  locComponent,
  priceComponent,
  typeScore,
} from "./heuristic.ts";
import type { ClientShape, PropShape } from "./heuristic.ts";
import { HOT_STATUS } from "./heuristic.ts";

function clientOf(ctx: FeatureContext): ClientShape {
  return buildClientShape(ctx.source?.attributes ?? {});
}
function propOf(ctx: FeatureContext): PropShape {
  return buildPropShape(ctx.target?.attributes ?? {});
}
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export const REAL_ESTATE_FEATURES: FeatureDef[] = [
  {
    name: "re_type_match",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      return typeScore(c.type, p.typeResolved);
    },
  },
  {
    name: "re_loc_score",
    scope: "pair",
    compute: (ctx) => locComponent(clientOf(ctx), propOf(ctx)).ls,
  },
  {
    name: "re_loc_exact_places",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      let n = 0;
      for (const pl of c.places) if (p.places.has(pl)) n++;
      return n;
    },
  },
  {
    name: "re_loc_excluded_hit",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      for (const x of c.excluded) if (p.places.has(x)) return 1;
      return 0;
    },
  },
  { name: "re_wants_central", scope: "source", compute: (ctx) => (clientOf(ctx).wantsCentral ? 1 : 0) },
  { name: "re_prop_is_central", scope: "target", compute: (ctx) => (propOf(ctx).isCentral ? 1 : 0) },
  {
    name: "re_area_known",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      return c.area && p.area != null ? 1 : 0;
    },
  },
  {
    name: "re_area_in_range",
    scope: "pair",
    compute: (ctx) => (areaComponent(clientOf(ctx), propOf(ctx)).as === 1 ? 1 : 0),
  },
  {
    name: "re_area_score",
    scope: "pair",
    compute: (ctx) => areaComponent(clientOf(ctx), propOf(ctx)).as,
  },
  {
    name: "re_price_known",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      return c.price && !c.price.any && p.price != null ? 1 : 0;
    },
  },
  {
    name: "re_price_score",
    scope: "pair",
    compute: (ctx) => priceComponent(clientOf(ctx), propOf(ctx)).ps,
  },
  {
    name: "re_price_ratio",
    scope: "pair",
    compute: (ctx) => {
      const c = clientOf(ctx), p = propOf(ctx);
      if (!c.price || c.price.any || !p.price) return 1;
      const v = p.price.target ?? (Number(p.price.min ?? NaN) + Number(p.price.max ?? NaN)) / 2;
      const mid = c.price.target ?? (Number(c.price.min ?? c.price.target ?? NaN) + Number(c.price.max ?? c.price.target ?? NaN)) / 2;
      if (!Number.isFinite(v) || !Number.isFinite(mid) || mid <= 0) return 1;
      const r = v / mid;
      return Math.max(0, Math.min(4, r));
    },
  },
  { name: "re_client_hot", scope: "source", compute: (ctx) => (clientOf(ctx).status === HOT_STATUS ? 1 : 0) },
  {
    name: "re_src_engagement_log",
    scope: "context",
    compute: (ctx) => Math.log1p(num((ctx.helpers as Record<string, unknown> | undefined)?.srcEngagements)),
  },
];

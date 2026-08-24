import { match } from "../../core/pipeline.ts";
import type { MatchRequest } from "../../contracts.ts";
import type { RouterCtx } from "../router.ts";
import { intIn, requireFields } from "../validate.ts";

export async function matchRoute(ctx: RouterCtx) {
  const rt = ctx.runtime as import("../../services/runtime.ts").Runtime;
  requireFields(ctx.body, ["domain"]);
  const body = ctx.body as Record<string, unknown>;
  if (body.k !== undefined) body.k = intIn(body.k, 1, rt.config.recommend.maxK, rt.config.recommend.defaultK);
  return match(rt, body as unknown as MatchRequest);
}

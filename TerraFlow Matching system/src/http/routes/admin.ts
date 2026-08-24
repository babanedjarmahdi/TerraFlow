import { HttpError } from "../../util.ts";
import type { RouterCtx } from "../router.ts";
import type { Runtime } from "../../services/runtime.ts";

export async function listModels(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  return rt.registrySnapshot();
}

export async function activateModel(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const body = ctx.body as Record<string, unknown>;
  const domainName = String(body.domain ?? "");
  const modelId = String(body.model_id ?? "");
  const version = Number(body.version ?? 0);
  const mode = body.shadow === true ? "shadow" : "active";
  if (!domainName || !modelId || !version) {
    throw new HttpError(400, "invalid_request", "body requires domain, model_id and version");
  }
  const domain = rt.domains.get(domainName);
  if (!domain) throw new HttpError(404, "unknown_domain", `unknown domain ${domainName}`);
  const manifest = rt.activate(domain, { model_id: modelId, version }, mode);
  return { ok: true, mode, domain: domainName, activated: { model_id: manifest.model_id, version: manifest.version } };
}

export async function deactivateModel(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const body = ctx.body as Record<string, unknown>;
  const domainName = String(body.domain ?? "");
  if (!domainName) throw new HttpError(400, "invalid_request", "body requires domain");
  const mode = body.shadow === true ? "shadow" : "active";
  const ok = rt.deactivate(domainName, mode);
  return { ok, domain: domainName, mode };
}

export async function rollbackModel(ctx: RouterCtx) {
  const rt = ctx.runtime as Runtime;
  const body = ctx.body as Record<string, unknown>;
  const domainName = String(body.domain ?? "");
  if (!domainName) throw new HttpError(400, "invalid_request", "body requires domain");
  const restored = rt.rollback(domainName);
  if (!restored) throw new HttpError(409, "nothing_to_rollback", "no previous model to roll back to");
  return { ok: true, domain: domainName, restored };
}

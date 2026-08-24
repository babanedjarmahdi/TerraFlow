import { HttpError } from "../util.ts";

export function requireFields(body: unknown, fields: string[]): void {
  if (!body || typeof body !== "object") throw new HttpError(400, "invalid_body", "JSON object body required");
  const missing = fields.filter((f) => (body as Record<string, unknown>)[f] === undefined);
  if (missing.length) throw new HttpError(400, "missing_fields", `missing required fields: ${missing.join(", ")}`, { missing });
}

export function asRecord(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    throw new HttpError(400, "invalid_object", "expected a JSON object");
  }
  return v as Record<string, unknown>;
}

export function asArray(v: unknown, name: string): unknown[] {
  if (!Array.isArray(v)) throw new HttpError(400, "invalid_array", `${name} must be an array`);
  return v;
}

export function intIn(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(clampNum(n, lo, hi));
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

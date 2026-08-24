import config from "./config.ts";

const LEVELS: Record<string, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function log(level: string, msg: string, extra?: unknown): void {
  if ((LEVELS[level] ?? 20) < (LEVELS[config.logLevel] ?? 20)) return;
  const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${msg}`;
  if (level === "error") console.error(line, extra !== undefined ? safe(extra) : "");
  else console.log(line, extra !== undefined ? safe(extra) : "");
}

const safe = (o: unknown): string => { try { return JSON.stringify(o); } catch { return "[unserializable]"; } };

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const nowIso = (): string => new Date().toISOString();
export const uid = (): string => globalThis.crypto.randomUUID();

export const slugId = (prefix: string, raw: string): string =>
  prefix + "_" + Array.from(raw).reduce((h, ch) => ((h * 33) ^ ch.charCodeAt(0)) >>> 0, 5381).toString(36);

export function hashNames(names: string[]): string {
  let h = 5381;
  for (const n of names) for (const ch of n) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(16);
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

export async function readBody(req: import("node:http").IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, "body_too_large", `body exceeds ${maxBytes} bytes`);
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readJson<T = unknown>(req: import("node:http").IncomingMessage, maxBytes: number): Promise<T> {
  const raw = await readBody(req, maxBytes);
  if (!raw) throw new HttpError(400, "empty_body", "request body required");
  try { return JSON.parse(raw) as T; } catch { throw new HttpError(400, "invalid_json", "body is not valid JSON"); }
}

/**
 * EngineClient — the ONLY module in this app that knows HTTP exists.
 * Replace this file with a platform SDK later; nothing else changes.
 */

export class EngineError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function normalizeError(payload, status) {
  const err = payload && payload.error ? payload.error : {};
  return new EngineError(status, err.code ?? `http_${status}`, err.message ?? JSON.stringify(payload).slice(0, 200), err.details);
}

async function request(baseUrl, path, { method = "GET", body, apiKey = null, timeoutMs = 30000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    const headers = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (apiKey) headers["x-api-key"] = apiKey;
    res = await fetch(new URL(path, baseUrl.endsWith("/") ? baseUrl : baseUrl + "/"), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new EngineError(0, "network_error", e.name === "AbortError" ? `timeout after ${timeoutMs}ms` : `cannot reach engine at ${baseUrl}`, null);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) throw normalizeError(payload, res.status);
  return payload;
}

export class EngineClient {
  constructor({ baseUrl, apiKey = null }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  health() { return request(this.baseUrl, "/api/health", { apiKey: this.apiKey, timeoutMs: 8000 }); }
  listDomains() { return request(this.baseUrl, "/api/domains", { apiKey: this.apiKey }); }
  domainDescriptor(name) { return request(this.baseUrl, `/api/domains/${encodeURIComponent(name)}`, { apiKey: this.apiKey }); }

  /** Browse entities of a domain-declared collection. */
  entities(collection, { limit = 200, q = "" } = {}) {
    const p = new URLSearchParams({ limit: String(limit) });
    if (q) p.set("q", q);
    return request(this.baseUrl, `/api/store/${encodeURIComponent(collection)}?${p}`, { apiKey: this.apiKey });
  }

  entity(collection, id) {
    return request(this.baseUrl, `/api/store/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, { apiKey: this.apiKey });
  }

  match(matchRequest) {
    return request(this.baseUrl, "/api/match", { method: "POST", body: matchRequest, apiKey: this.apiKey });
  }

  /** Fire-and-forget real engagement events (learning data). */
  track(events) {
    return request(this.baseUrl, "/api/events", { method: "POST", body: { events }, apiKey: this.apiKey });
  }
}

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import config from "./src/config.ts";
import { HttpError, log, readJson } from "./src/util.ts";
import { Router } from "./src/http/router.ts";
import type { RouterCtx } from "./src/http/router.ts";
import { createRuntime } from "./src/services/runtime.ts";
import type { Runtime } from "./src/services/runtime.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function serveStatic(res: http.ServerResponse, pathname: string): void {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = path.normalize(path.join(config.publicDir, rel));
  if (!file.startsWith(config.publicDir)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

async function main(): Promise<void> {
  const runtime = await createRuntime();

  const { registerRoutes } = await import("./src/http/routes/index.ts");
  const router = new Router();
  registerRoutes(router);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    if (config.cors) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-api-key");
      if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    }

    try {
      if (pathname.startsWith("/api")) {
        if (config.apiKey && pathname !== "/api/health" && req.headers["x-api-key"] !== config.apiKey) {
          throw new HttpError(401, "unauthorized", "missing or invalid x-api-key");
        }
        const found = router.match(req.method ?? "GET", pathname);
        if (!found) throw new HttpError(404, "no_route", `${req.method} ${pathname}`);
        let body: unknown = undefined;
        if (req.method === "POST" || req.method === "PUT") body = await readJson(req, config.maxBodyBytes);
        const ctx: RouterCtx = { req, res, params: found.params, body, url, runtime };
        const result = await found.handler(ctx);
        json(res, 200, result ?? { ok: true });
        return;
      }
      serveStatic(res, pathname);
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status >= 500) log("error", e.message, e.details);
        json(res, e.status, { error: { code: e.code, message: e.message, details: e.details } });
      } else {
        log("error", "unhandled request error", e instanceof Error ? e.stack : String(e));
        json(res, 500, { error: { code: "internal", message: "internal server error" } });
      }
    }
  });

  if (config.autoSeed) {
    try {
      const props = await runtime.store.collection<{ id: string }>("re_properties").count();
      if (props === 0) {
        const importer = await import("./src/domains/real-estate/importer.ts");
        const result = await importer.importFromFile({ filePath: config.excelPath }, runtime.store);
        log("info", "seeded from Excel", result);
      }
    } catch (e) {
      log("warn", `auto-seed skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  server.listen(config.port, config.host, () => {
    log("info", `matching engine listening on http://${config.host}:${config.port}`);
  });
}

main().catch((e) => {
  log("error", "fatal boot error", e instanceof Error ? e.stack : String(e));
  process.exit(1);
});

/* ═══════════════════════════════════════════════════════════════════════════
   Unified development/startup runner for the Match Lab product.

   The Match Lab = two genuinely separate products sharing one API contract:
     • backend  — the TerraFlow Matching Engine (standalone service; serves ONLY
                   /api/* . Never depends on or serves the frontend.)
     • frontend — the Match Lab UI (standalone static app; talks to the backend
                   exclusively over HTTP API.)

   This script is ONLY a convenient way to run both together for development /
   the standalone Match Lab product. It does NOT couple them: each process is
   spawned independently, may be run alone, and either may be replaced by any
   other consumer. The backend never imports or serves the UI.
   ═══════════════════════════════════════════════════════════════════════════ */

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// This file lives in <repo>/scripts; the repo root is one level up.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BACKEND = path.join(ROOT, "server.ts");
const UI_DIR = path.join(ROOT, "ui");

const BACKEND_PORT = process.env.TF_PORT ?? 8791;
const UI_PORT = process.env.UI_PORT ?? 5580;

console.log("══════════════════════════════════════════════════════════");
console.log("  Match Lab — unified dev runner");
console.log("  • backend  Matching Engine  : http://127.0.0.1:" + BACKEND_PORT + " (API only)");
console.log("  • frontend Match Lab UI     : http://127.0.0.1:" + UI_PORT);
console.log("══════════════════════════════════════════════════════════");
console.log("Run each independently with:");
console.log("  npm run backend    (or `node server.ts` — no UI involved)");
console.log("  npm run ui         (or `node ui/serve.mjs`)");
console.log("");

const children = [];

function launch(name, cmd, args, cwd) {
  const child = spawn(cmd, args, { cwd, stdio: ["inherit", "pipe", "pipe"] });
  const label = `[${name}]`;
  child.stdout?.on("data", (d) => process.stdout.write(label + " " + d));
  child.stderr?.on("data", (d) => process.stderr.write(label + " " + d));
  child.on("exit", (code, signal) => {
    console.log(`${label} exited (code=${code} signal=${signal ?? "none"})`);
    shutdown(code ?? 0, signal);
  });
  children.push(child);
  return child;
}

let shuttingDown = false;
function shutdown(code, signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("\nStopping Match Lab…");
  const active = children.filter((c) => c.exitCode === null);
  if (!active.length) process.exit(code ?? 0);
  for (const c of children) {
    if (c.exitCode !== null) continue;
    if (process.platform === "win32" && !signal) {
      // Windows: kill the spawned node child processes (taskkill /T for the tree)
      spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      c.kill(signal ?? "SIGTERM");
    }
  }
  setTimeout(() => process.exit(code ?? 0), 1000).unref();
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// Backend first (UI will connect on load; no hard ordering required since each
// retries, but starting it first keeps the first UI render fast).
launch("backend", process.execPath, [BACKEND], ROOT);
launch("ui", process.execPath, ["serve.mjs"], UI_DIR);

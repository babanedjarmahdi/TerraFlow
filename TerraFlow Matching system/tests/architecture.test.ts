/* Architecture lint: vocabulary hygiene + dependency direction.
 * Fails CI if the generic core mentions domain words or algorithm names,
 * or if layers import across the ratified boundaries. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

const FORBIDDEN_IN_CORE =
  /\b(property|properties|client|clients|budget|realty|estate|immobilier|listing|agent)\b|عقار|عميل|ميزانية|lightgbm|xgboost|pytorch|tensorflow|sklearn/i;

test("core contains no domain vocabulary", () => {
  const files = walk(path.join(ROOT, "src/core"));
  assert.ok(files.length > 0, "core has source files");
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      assert.ok(!FORBIDDEN_IN_CORE.test(line), `${path.relative(ROOT, file)}:${i + 1} forbidden token: ${line.trim().slice(0, 80)}`);
    });
  }
});

test("core imports only contracts/util/config/siblings/node builtins", () => {
  const CORE = path.join(ROOT, "src", "core");
  for (const file of walk(CORE)) {
    const src = fs.readFileSync(file, "utf8");
    const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const imp of imports) {
      let ok = /^node:/.test(imp);
      if (!ok && imp.startsWith(".")) {
        const resolved = path.resolve(path.dirname(file), imp);
        ok =
          (resolved.startsWith(CORE + path.sep) && resolved.endsWith(".ts")) ||
          resolved === path.join(ROOT, "src", "contracts.ts") ||
          resolved === path.join(ROOT, "src", "util.ts") ||
          resolved === path.join(ROOT, "src", "config.ts");
      }
      assert.ok(ok, `${path.relative(ROOT, file)} illegal import: ${imp}`);
    }
  }
});

test("domains may not import engine internals", () => {
  for (const file of walk(path.join(ROOT, "src/domains"))) {
    const src = fs.readFileSync(file, "utf8");
    const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const imp of imports) {
      const ok = /^node:/.test(imp) || /^\.\//.test(imp) || imp.endsWith("../../contracts.ts") || imp.endsWith("../../util.ts") || imp.includes("exceljs");
      assert.ok(ok, `${path.relative(ROOT, file)} illegal import: ${imp}`);
    }
  }
});

test("every registered domain ships a deterministic heuristic", async () => {
  const { realEstateDomain } = await import("../src/domains/real-estate/domain.ts");
  assert.equal(typeof realEstateDomain.heuristic, "function");
  assert.ok(realEstateDomain.featureSchema.names.length >= 10);
  assert.ok(realEstateDomain.eventTaxonomy.some((t) => t.kind === "exposure"));
  assert.ok(realEstateDomain.eventTaxonomy.every((t) => t.kind !== "rejection" || (t.reasons?.length ?? 0) > 0));
});

test("feature schema hash is stable", async () => {
  const { realEstateDomain } = await import("../src/domains/real-estate/domain.ts");
  const h1 = realEstateDomain.featureSchema.hash;
  const { realEstateDomain: again } = await import("../src/domains/real-estate/domain.ts");
  assert.equal(h1, again.featureSchema.hash);
  assert.notEqual(h1, "");
});

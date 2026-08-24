import fs from "node:fs";
import path from "node:path";
import { HttpError, log, nowIso } from "../util.ts";
import { loadModel } from "./modelAdapters/index.ts";
import type { DomainAdapter, EventSinkLike, MatchRequest, Model, ModelArtifact, ModelRef } from "../contracts.ts";

interface ActiveRef extends ModelRef {}
export interface RegistryStateFile {
  active: Record<string, ActiveRef>;
  shadow: Record<string, ActiveRef>;
  prev: Record<string, ActiveRef | null>;
}

export interface ManifestEntry {
  dir: string;
  manifest: ModelArtifact;
}

const STATE_FILE = "registry-state.json";
const MANIFEST_FILE = "manifest.json";

function statePath(modelsDir: string): string {
  return path.join(modelsDir, STATE_FILE);
}

export function loadState(modelsDir: string): RegistryStateFile {
  try {
    const raw = fs.readFileSync(statePath(modelsDir), "utf8");
    const parsed = JSON.parse(raw);
    return { active: parsed.active ?? {}, shadow: parsed.shadow ?? {}, prev: parsed.prev ?? {} };
  } catch {
    return { active: {}, shadow: {}, prev: {} };
  }
}

export function saveState(modelsDir: string, state: RegistryStateFile): void {
  fs.mkdirSync(modelsDir, { recursive: true });
  const tmp = statePath(modelsDir) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, statePath(modelsDir));
}

export function scanManifests(modelsDir: string): ManifestEntry[] {
  if (!fs.existsSync(modelsDir)) return [];
  const out: ManifestEntry[] = [];
  for (const modelId of fs.readdirSync(modelsDir)) {
    const modelDir = path.join(modelsDir, modelId);
    if (!fs.statSync(modelDir).isDirectory()) continue;
    for (const version of fs.readdirSync(modelDir)) {
      const file = path.join(modelDir, version, MANIFEST_FILE);
      if (!fs.existsSync(file)) continue;
      try {
        out.push({ dir: path.dirname(file), manifest: JSON.parse(fs.readFileSync(file, "utf8")) });
      } catch (e) {
        log("warn", `unparsable manifest at ${file}`, e instanceof Error ? e.message : e);
      }
    }
  }
  return out;
}

export function validateManifest(m: ModelArtifact): string[] {
  const errors: string[] = [];
  const req: [keyof ModelArtifact, string][] = [
    ["artifact_format", "artifact_format"],
    ["model_id", "model_id"],
    ["version", "version"],
    ["domain", "domain"],
    ["feature_schema_version", "feature_schema_version"],
    ["feature_schema_hash", "feature_schema_hash"],
    ["feature_names", "feature_names"],
    ["runtime", "runtime"],
    ["created_at", "created_at"],
  ];
  for (const [key] of req) {
    const v = m?.[key];
    if (v === undefined || v === null || v === "") errors.push(`missing ${String(key)}`);
  }
  if (m && m.artifact_format !== "tf.model.v1") errors.push(`unsupported artifact_format=${String(m.artifact_format)}`);
  if (m?.compatibility && typeof m.compatibility.min_feature_schema_version !== "number") {
    errors.push("compatibility.min_feature_schema_version must be a number");
  }
  return errors;
}

export interface Resolution {
  model: Model | null;
  warning?: string;
  reason?: "not_found" | "invalid_manifest" | "incompatible_schema" | "unsupported_runtime" | "load_error";
  manifest?: ModelArtifact;
}

export function resolveModel(
  modelsDir: string,
  domain: DomainAdapter,
  selector: NonNullable<MatchRequest["strategy"]>["model"],
  sink?: EventSinkLike,
): Resolution {
  void sink;
  let ref: ActiveRef | undefined;
  if (typeof selector === "string" && selector === "heuristic") return { model: null, warning: "selector=heuristic" };
  if (selector && typeof selector === "object") ref = { model_id: selector.id ?? "", version: selector.version ?? 0 };
  else ref = loadState(modelsDir).active[domain.name];

  if (!ref || !ref.model_id || !ref.version) return { model: null, warning: "no_active_model" };

  const entry = scanManifests(modelsDir).find(
    (e) => e.manifest.model_id === ref!.model_id && (ref!.version ? e.manifest.version === ref!.version : true),
  );
  if (!entry) return { model: null, warning: `model_not_found:${ref.model_id}@${ref.version}`, reason: "not_found" };

  const errors = validateManifest(entry.manifest);
  if (errors.length) return { model: null, warning: `invalid_manifest:${errors.join(",")}`, reason: "invalid_manifest", manifest: entry.manifest };

  if (
    entry.manifest.feature_schema_version !== domain.featureSchema.version ||
    entry.manifest.feature_schema_hash !== domain.featureSchema.hash
  ) {
    return {
      model: null,
      warning: `incompatible_schema:model=${entry.manifest.feature_schema_version}/${entry.manifest.feature_schema_hash} runtime=${domain.featureSchema.version}/${domain.featureSchema.hash}`,
      reason: "incompatible_schema",
      manifest: entry.manifest,
    };
  }

  try {
    return { model: loadModel(entry.manifest), manifest: entry.manifest };
  } catch (e) {
    const kind = String((e as HttpError)?.code ?? "");
    if (kind === "unsupported_runtime") return { model: null, warning: "unsupported_runtime", reason: "unsupported_runtime", manifest: entry.manifest };
    return { model: null, warning: `load_error:${e instanceof Error ? e.message : String(e)}`, reason: "load_error", manifest: entry.manifest };
  }
}

export function activate(
  modelsDir: string,
  domain: DomainAdapter,
  ref: ActiveRef,
  mode: "active" | "shadow" = "active",
): ModelArtifact {
  const entry = scanManifests(modelsDir).find((e) => e.manifest.model_id === ref.model_id && e.manifest.version === ref.version);
  if (!entry) throw new HttpError(404, "model_not_found", `${ref.model_id}@${ref.version} not registered`);
  const errors = validateManifest(entry.manifest);
  if (errors.length) throw new HttpError(422, "invalid_manifest", errors.join(","));
  if (entry.manifest.domain !== domain.name) {
    throw new HttpError(422, "domain_mismatch", `model.domain=${entry.manifest.domain} != ${domain.name}`);
  }
  const resolution = resolveModel(modelsDir, domain, { id: ref.model_id, version: ref.version });
  if (!resolution.model || resolution.reason === "incompatible_schema") {
    throw new HttpError(409, "incompatible_model", resolution.warning ?? "model incompatible with current feature schema");
  }

  const state = loadState(modelsDir);
  if (mode === "shadow") state.shadow[domain.name] = ref;
  else {
    state.prev[domain.name] = state.active[domain.name] ?? null;
    state.active[domain.name] = ref;
  }
  saveState(modelsDir, state);
  log("info", `registry:${mode}`, { domain: domain.name, ...ref });
  return entry.manifest;
}

export function deactivate(modelsDir: string, domainName: string, mode: "active" | "shadow" = "active"): boolean {
  const state = loadState(modelsDir);
  const bucket = mode === "shadow" ? state.shadow : state.active;
  if (!bucket[domainName]) return false;
  delete bucket[domainName];
  saveState(modelsDir, state);
  return true;
}

export function rollback(modelsDir: string, domainName: string): ActiveRef | null {
  const state = loadState(modelsDir);
  const previous = state.prev[domainName];
  if (!previous) return null;
  state.active[domainName] = previous;
  state.prev[domainName] = null;
  saveState(modelsDir, state);
  log("warn", "registry:rollback", { domain: domainName, restored: previous });
  return previous;
}

export function registrySnapshot(modelsDir: string) {
  return {
    generated_at: nowIso(),
    state: loadState(modelsDir),
    manifests: scanManifests(modelsDir).map((e) => ({ dir: path.relative(modelsDir, e.dir), manifest: e.manifest })),
  };
}

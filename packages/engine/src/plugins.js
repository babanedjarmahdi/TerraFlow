import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { extractFromFiles, extractAll } from './extractor.js';
import { inspectExcel, buildMapping, previewRows, fillCopy, fillInPlace, fillInPlaceSync } from '@terraflow/excel';
import { createProvider } from '@terraflow/ai';
import { createInputCsvPlugin } from './plugins/csv-input.js';
import { createOutputDatabasePlugin } from './plugins/db-output.js';
import { ROOT } from './config.js';

export { createInputCsvPlugin } from './plugins/csv-input.js';
export { createOutputDatabasePlugin } from './plugins/db-output.js';

/**
 * Plugin contracts — the stable extension mechanism (ARCHITECTURE_PLAN §6).
 *
 *   input : read(source, ctx) -> { records, removed, failures }
 *   output: inspect(destination) -> info
 *           draft(records, opts) -> draft
 *           preview(draft)       -> rows
 *           apply(draft, opts)   -> result
 *   ai    : extract(record, prompt, opts) -> normalized JSON
 *   workflow: (reserved for future use)
 */

export const PLUGIN_TYPES = ['input', 'output', 'ai', 'workflow'];

export const CONTRACTS = {
  input: ['read'],
  output: ['inspect', 'draft', 'preview', 'apply'],
  ai: ['extract'],
  workflow: [],
};

export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') return { ok: false, errors: ['manifest must be an object'] };
  if (typeof manifest.id !== 'string' || !manifest.id) errors.push('id is required');
  if (!PLUGIN_TYPES.includes(manifest.type)) errors.push(`type must be one of: ${PLUGIN_TYPES.join(', ')}`);
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) errors.push('version must be semver (e.g. 1.0.0)');
  if (!Array.isArray(manifest.contract)) errors.push('contract must be a list of method names');
  if (errors.length) return { ok: false, errors };
  return { ok: true, errors: [] };
}

export function validatePlugin(plugin) {
  const m = validateManifest(plugin.manifest);
  if (!m.ok) throw new Error(`Plugin ${plugin.manifest?.id || '<unnamed>'} manifest invalid: ${m.errors.join('; ')}`);
  for (const method of plugin.manifest.contract) {
    if (typeof plugin[method] !== 'function') {
      throw new Error(`Plugin ${plugin.manifest.id} breaks its ${plugin.manifest.type} contract: missing method "${method}"`);
    }
  }
  return true;
}

// ---- Built-in plugins -----------------------------------------------------

export function createInputPlugin({ id = 'input-kmz', version = '1.0.0' } = {}) {
  const plugin = {
    manifest: {
      id, type: 'input', version,
      name: 'KMZ input (KML parse + dedupe)',
      description: 'Reads .kmz placemarks into canonical records with coordinate/description dedupe.',
      author: 'TerraFlow',
      contract: ['read'],
    },
    async read(source, ctx = {}) {
      const { signal } = ctx;
      if (signal?.aborted) throw new Error('Canceled during input read');
      if (source?.kind === 'files') {
        const { properties, removed, failures } = extractFromFiles(source.files);
        return { records: properties, removed, failures };
      }
      const dir = source?.kind === 'dir' ? source.dir : source;
      const { properties, removed, failures } = extractAll(dir);
      return { records: properties, removed, failures };
    },
  };
  validatePlugin(plugin);
  return plugin;
}

export function createOutputPlugin({ id = 'output-excel', version = '1.0.0' } = {}) {
  const plugin = {
    manifest: {
      id, type: 'output', version,
      name: 'Excel output (copy-first)',
      description: 'Inspects a workbook, drafts a field→column mapping + rows, previews and applies to a copy or the original with forced backup.',
      author: 'TerraFlow',
      contract: ['inspect', 'draft', 'preview', 'apply'],
    },
    async inspect(destination = {}) {
      return inspectExcel({ templatePath: destination.templatePath });
    },
    async draft(records, { templatePath, mode = 'copy', profilesDir = null } = {}) {
      if (!templatePath) throw new Error('draft requires templatePath');
      const { sheet, headers, mapping, validation, profile } = await buildMapping({ templatePath, profilesDir });
      const preview = await previewRows({ templatePath, records, mode, autoCreate: validation.autoCreate });
      return { mode, templatePath, records, sheet, headers, mapping, validation, profile, rows: preview.rows, startRow: preview.startRow, lastRow: preview.lastRow, autoCreate: validation.autoCreate };
    },
    async preview(draft = {}) {
      if (!draft.templatePath || !Array.isArray(draft.records)) throw new Error('preview requires a draft from draft()');
      return previewRows({ templatePath: draft.templatePath, records: draft.records, mode: draft.mode || 'copy', autoCreate: draft.autoCreate });
    },
    async apply(draft = {}, opts = {}) {
      const mode = opts.mode || draft.mode || 'copy';
      if (mode === 'copy') {
        if (!opts.outputPath) throw new Error('apply(copy) requires outputPath');
        return fillCopy({ templatePath: draft.templatePath, outputPath: opts.outputPath, records: draft.records, autoCreate: opts.autoCreate ?? draft.autoCreate });
      }
      if (mode === 'original') {
        if (!opts.originalPath) throw new Error('apply(original) requires originalPath');
        return fillInPlace({ originalPath: opts.originalPath, records: draft.records, backupDir: opts.backupDir, autoCreate: opts.autoCreate ?? draft.autoCreate });
      }
      if (mode === 'sync') {
        if (!opts.originalPath) throw new Error('apply(sync) requires originalPath');
        return fillInPlaceSync({ originalPath: opts.originalPath, records: draft.records, backupDir: opts.backupDir, autoCreate: opts.autoCreate ?? draft.autoCreate, statePath: opts.statePath });
      }
      throw new Error(`Unknown output mode: ${mode}`);
    },
  };
  validatePlugin(plugin);
  return plugin;
}

export function createAiPlugin({ id = 'ai-groq', version = '1.0.0', config = {} } = {}) {
  const provider = createProvider(config);
  const plugin = {
    manifest: {
      id, type: 'ai', version,
      name: 'AI extract',
      description: `Provider-agnostic field extraction via ${config.provider || 'cloud'} (model: ${config.model || 'default'}).`,
      author: 'TerraFlow',
      contract: ['extract'],
    },
    async extract(record, prompt, opts = {}) {
      return provider.enrich(record, { signal: opts.signal, retries: opts.retries });
    },
    async test(opts) { return provider.test(opts); },
    pacingMs() { return provider.pacingMs(); },
  };
  validatePlugin(plugin);
  return plugin;
}

// ---- Plugin directory + registry -------------------------------------------

const PLUGIN_DIR = path.join(ROOT, 'output', 'plugins');
const REGISTRY_FILE = path.join(PLUGIN_DIR, 'registry.json');

let registry = null;
const instances = new Map();

function loadRegistry() {
  if (registry) return registry;
  registry = { plugins: {} };
  try {
    if (fs.existsSync(REGISTRY_FILE)) {
      registry = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
    }
  } catch { /* keep default */ }
  return registry;
}

function saveRegistry() {
  fs.mkdirSync(PLUGIN_DIR, { recursive: true });
  fs.writeFileSync(`${REGISTRY_FILE}.tmp`, JSON.stringify(registry, null, 2), 'utf8');
  fs.renameSync(`${REGISTRY_FILE}.tmp`, REGISTRY_FILE);
}

export function listPlugins() {
  loadRegistry();
  const builtins = [
    createInputPlugin().manifest,
    createInputCsvPlugin().manifest,
    createOutputPlugin().manifest,
    createOutputDatabasePlugin({ config: {} }).manifest,
    createAiPlugin({ config: {} }).manifest,
  ];
  const external = Object.values(registry.plugins).map((p) => ({
    ...p.manifest,
    source: 'external',
    enabled: p.enabled,
    installedAt: p.installedAt,
  }));
  return [...builtins.map((m) => ({ ...m, source: 'builtin', enabled: true })), ...external];
}

export function getPluginInfo(id) {
  loadRegistry();
  if (registry.plugins[id]) {
    const p = registry.plugins[id];
    return { ...p.manifest, source: 'external', enabled: p.enabled, installedAt: p.installedAt, path: p.path };
  }
  const builtins = listPlugins().filter((m) => m.source === 'builtin');
  const found = builtins.find((m) => m.id === id);
  return found ? { ...found, enabled: true } : null;
}

export function resolvePlugin(type, id, { config = {} } = {}) {
  if (type === 'input') {
    if (!id || id === 'input-kmz') return createInputPlugin();
    if (id === 'input-csv') return createInputCsvPlugin();
  }
  if (type === 'output') {
    if (!id || id === 'output-excel') return createOutputPlugin();
    if (id === 'output-database') return createOutputDatabasePlugin({ config });
  }
  if (type === 'ai' && (!id || id === 'ai-groq')) return createAiPlugin({ config });

  loadRegistry();
  const ext = registry.plugins[id];
  if (ext && ext.enabled) {
    if (instances.has(id)) return instances.get(id);
    const plugin = loadExternalPlugin(ext);
    instances.set(id, plugin);
    return plugin;
  }
  throw new Error(`Unknown ${type} plugin: ${id || '<none>'}`);
}

function loadExternalPlugin(entry) {
  const entryPath = path.join(entry.path, entry.manifest.entry || 'index.js');
  const fileUrl = pathToFileURL(entryPath).href;
  return import(fileUrl).then((mod) => {
    const factory = mod.default || mod.createPlugin;
    if (typeof factory !== 'function') throw new Error(`Plugin ${entry.manifest.id}: no default export or createPlugin function`);
    const plugin = factory();
    validatePlugin(plugin);
    return plugin;
  });
}

export async function installPlugin(pluginPath) {
  loadRegistry();
  if (!fs.existsSync(pluginPath)) throw new Error(`Plugin path not found: ${pluginPath}`);
  const manifestPath = path.join(pluginPath, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`No manifest.json found in ${pluginPath}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const mv = validateManifest(manifest);
  if (!mv.ok) throw new Error(`Invalid manifest: ${mv.errors.join('; ')}`);
  if (registry.plugins[manifest.id]) throw new Error(`Plugin "${manifest.id}" is already installed. Uninstall first.`);
  registry.plugins[manifest.id] = {
    manifest,
    path: path.resolve(pluginPath),
    enabled: true,
    installedAt: new Date().toISOString(),
  };
  saveRegistry();
  return { ok: true, id: manifest.id, manifest };
}

export function uninstallPlugin(id) {
  loadRegistry();
  if (!registry.plugins[id]) throw new Error(`Plugin "${id}" not found`);
  instances.delete(id);
  delete registry.plugins[id];
  saveRegistry();
  return { ok: true, id };
}

export function enablePlugin(id) {
  loadRegistry();
  if (!registry.plugins[id]) throw new Error(`Plugin "${id}" not found`);
  registry.plugins[id].enabled = true;
  instances.delete(id);
  saveRegistry();
  return { ok: true, id, enabled: true };
}

export function disablePlugin(id) {
  loadRegistry();
  if (!registry.plugins[id]) throw new Error(`Plugin "${id}" not found`);
  registry.plugins[id].enabled = false;
  instances.delete(id);
  saveRegistry();
  return { ok: true, id, enabled: false };
}

export function scanPluginDir() {
  loadRegistry();
  if (!fs.existsSync(PLUGIN_DIR)) return [];
  const dirs = fs.readdirSync(PLUGIN_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules');
  const found = [];
  for (const d of dirs) {
    const manifestPath = path.join(PLUGIN_DIR, d.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const mv = validateManifest(manifest);
      if (!mv.ok) continue;
      const installed = !!registry.plugins[manifest.id];
      found.push({ id: manifest.id, name: manifest.name, version: manifest.version, type: manifest.type, installed, path: path.join(PLUGIN_DIR, d.name) });
    } catch { /* skip invalid */ }
  }
  return found;
}

export function createBuiltinPlugins({ config = {} } = {}) {
  return {
    input: createInputPlugin(),
    inputCsv: createInputCsvPlugin(),
    output: createOutputPlugin(),
    outputDb: createOutputDatabasePlugin({ config }),
    ai: createAiPlugin({ config }),
  };
}

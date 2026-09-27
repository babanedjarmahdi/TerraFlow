import dotenv from 'dotenv';
import { EventEmitter } from 'events';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import express from 'express';
import {
  runPipeline, createEmitter, loadConfig, createJob, getJob, listJobs, updateJob, pushJobLog,
  buildDraft, getDraft, applyDraft, createWatchService, createWatcherManager, JOBS_DIR, UPLOADS_DIR, MAPPINGS_DIR,
  createWorkflow, getWorkflow, listWorkflows, updateWorkflow, deleteWorkflow, markWorkflowRun,
  duplicateWorkflow, exportWorkflow, importWorkflow,
  createWatcher, getWatcher, listWatchers, updateWatcher, deleteWatcher, clearWatcherHistory, pushWatcherHistory,
  reconcileWatcherHistoryNotes,
  loadAiSettings, saveAiSettings, AI_DEFAULTS,
  usageStatus, resetAiUsage,
  listTemplates, getTemplate, registerTemplate, updateTemplate, deleteTemplate,
  templateVersionPath, activeTemplatePath,
  listPlugins, PLUGIN_TYPES, ENGINE_CONTRACT_VERSION,
  getPluginInfo, installPlugin, uninstallPlugin, enablePlugin, disablePlugin, scanPluginDir,
  createWorkspace, listWorkspaces, getWorkspace, updateWorkspace, deleteWorkspace,
  setActiveWorkspaceId, getActiveWorkspaceId, getActiveWorkspace, backupWorkspace,
  restoreWorkspace, workspaceStats, isDefaultWorkspace,
  loadUser, getUser, saveUser, deleteUser,
  readCloudLink, writeCloudLink, clearCloudLink, loadLicense,
} from '@terraflow/engine';
import { testAiConnection, GROQ_FREE_MODELS, OPENCODE_FREE_MODELS } from '@terraflow/ai';
import { inspectExcel, buildMapping, previewSheet, saveMappingProfile } from '@terraflow/excel';
import { createDb } from '@terraflow/database';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const EVENT_NAMES = [
  'log',
  'stage:start',
  'stage:progress',
  'stage:end',
  'stage:error',
  'pipeline:complete',
  'pipeline:error',
];

// ---- Job service ----------------------------------------------------------
// Persists Jobs, runs the engine in the background, and fans structured events
// out to SSE subscribers. The engine stays UI-agnostic; this is the adapter.
class JobService {
  constructor(env) {
    this.env = env;
    this.events = new EventEmitter();
    this.history = [];
    this.running = new Map();
    this.controllers = new Map();
    this.currentJobId = null;
  }

  broadcast(name, payload) {
    const entry = { type: name, payload, ts: new Date().toISOString() };
    this.history.push(entry);
    if (this.history.length > 5000) this.history.shift();
    this.events.emit(name, entry);
  }

  isRunning(jobId) {
    return this.running.has(jobId);
  }

  cancel(jobId) {
    const controller = this.controllers.get(jobId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  // Called on boot: any job left 'running' by a previous process never gets a
  // terminal update, so mark it failed, reflect that on its workflow, and
  // surface the interruption in the owning watcher's History (otherwise the
  // UI only shows Jobs-level failure — History looks like the run never happened).
  recover() {
    const interrupt = 'Interrupted - leftover from a stopped server process';
    for (const job of listJobs(200)) {
      if (job.status === 'running' || job.status === 'queued') {
        updateJob(job.id, {
          status: 'failed', currentStage: null, finishedAt: new Date().toISOString(),
          error: interrupt,
        });
        if (job.watcherId) {
          pushWatcherHistory(job.watcherId, {
            startedAt: job.startedAt || job.createdAt,
            finishedAt: new Date().toISOString(),
            jobId: job.id,
            status: 'failed',
            reason: 'interrupted - server restarted mid-run',
            records: job.recordsCreated ?? 0,
            files: job.processedFiles ?? 0,
            note: interrupt,
          });
        }
        if (job.workflowId) markWorkflowRun(job.workflowId, job.id, 'failed');
        this.broadcast('job:error', { jobId: job.id, error: interrupt });
      }
    }
  }

  run(job, stages) {
    if (this.running.has(job.id)) return false;
    const controller = new AbortController();
    this.running.set(job.id, true);
    this.controllers.set(job.id, controller);
    this.currentJobId = job.id;
    const t0 = Date.now();

    updateJob(job.id, { status: 'running', currentStage: null, startedAt: new Date().toISOString(), finishedAt: null, error: null });
    this.broadcast('job:start', { jobId: job.id, stages });

    const emitter = createEmitter();
    const wrap = (name) => (payload) => {
      const entry = { ...payload, jobId: job.id };
      if (name === 'log') pushJobLog(job.id, { level: payload.level, message: payload.message });
      this.broadcast(name, entry);
      if (name === 'stage:start') updateJob(job.id, { currentStage: payload.stage });
      if (name === 'stage:end') this.applyStageCounters(job.id, payload.stage, payload.result);
    };
    for (const n of EVENT_NAMES) emitter.on(n, wrap(n));

    const finish = (status, patch, eventName) => {
      this.running.delete(job.id);
      this.controllers.delete(job.id);
      if (this.currentJobId === job.id) this.currentJobId = null;
      updateJob(job.id, { status, currentStage: null, finishedAt: new Date().toISOString(), durationMs: Date.now() - t0, ...patch });
      if (job.workflowId) markWorkflowRun(job.workflowId, job.id, status);
      this.broadcast(eventName, { jobId: job.id, ...patch });
    };

    return runPipeline({ job, stages, env: this.env, emitter, signal: controller.signal })
      .then(({ summary }) => {
        finish('completed', { summary }, 'job:end');
        return { status: 'completed', jobId: job.id, summary };
      })
      .catch((err) => {
        if (err?.name === 'AbortError') {
          const msg = 'Canceled by user';
          pushJobLog(job.id, { level: 'warn', message: msg });
          finish('canceled', { error: msg }, 'job:canceled');
          return { status: 'canceled', jobId: job.id, error: msg };
        }
        const msg = String(err && (err.stack || err.message) || err);
        finish('failed', { error: msg }, 'job:error');
        return { status: 'failed', jobId: job.id, error: msg };
      });
  }

  applyStageCounters(jobId, stage, result) {
    const patch = {};
    if (stage === 'extract' && result) {
      patch.recordsCreated = result.properties?.length ?? 0;
      patch.processedFiles = result.copied ?? 0;
      patch.warnings = result.failures?.length ?? 0;
      // Total .kmz the extractor saw (ok + parse-failed + dupes) — lets History
      // explain "0 records" as "folder had no .kmz" vs "extraction failed".
      patch.kmzScanned =
        (result.properties?.length ?? 0) +
        (result.removed?.length ?? 0) +
        (result.failures?.length ?? 0);
    }
    if (stage === 'ai' && result) {
      patch.recordsUpdated = result.ok ?? 0;
      patch.errors = result.failed ?? 0;
      patch.aiUncertainties = result.failed ?? 0;
    }
    if (stage === 'db' && result) patch.recordsInDb = result.count ?? 0;
    if ((stage === 'fill' || stage === 'fill:original') && result) {
      // Best-effort Excel write: a skipped fill leaves status "completed" but
      // the workbook is untouched — remember why so History can say so.
      patch.fillSkipped = !!result.skipped;
      patch.fillError = result.skipped ? (result.error || null) : null;
      if (!result.skipped && result.rows != null) patch.fillRows = result.rows;
    }
    if (Object.keys(patch).length) updateJob(jobId, patch);
  }

  status() {
    const jobs = listJobs(30);
    const lastJob = [...jobs].find((j) => j.status === 'completed' || j.status === 'failed') || jobs[0] || null;
    return {
      running: this.running.size > 0,
      currentJobId: this.currentJobId,
      currentStage: this.currentJobId ? getJob(this.currentJobId)?.currentStage : null,
      history: jobs,
      lastJob,
    };
  }
}

const service = new JobService(process.env);
const app = express();
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

// ---- Route registration helpers (v0.7.1 versioned surface) -----------------
// Every business route is registered TWICE by one call: its legacy path
// (`/api/...`) and its versioned twin (`/api/v1/...`). The versioned surface
// is additive and stable; legacy paths keep working until a v2 breaking change.
// The catalog doubles as the self-describing index served at GET /api/v1.
const V1_PREFIX = '/api/v1';
const ROUTE_CATALOG = [];
function register(method, pathArg, handlers) {
  if (typeof pathArg === 'string' && pathArg.startsWith('/api/') && !pathArg.startsWith(V1_PREFIX)) {
    const v1Path = V1_PREFIX + pathArg.slice('/api'.length);
    ROUTE_CATALOG.push({ method: method.toUpperCase(), path: v1Path, legacy: pathArg });
    app[method](v1Path, ...handlers);
  }
  return app[method](pathArg, ...handlers);
}
const route = {};
for (const m of ['get', 'post', 'put', 'delete']) {
  route[m] = (...args) => register(m, args[0], args.slice(1));
}

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(JOBS_DIR, { recursive: true });

app.use(express.json({ limit: '20mb' }));
app.use(express.static(publicDir));

app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---- Core ----------------------------------------------------------------
route.get('/api/health', async (req, res) => {
  let db = 'down';
  const client = createDb(process.env);
  try {
    await client.connect();
    await client.query('SELECT 1');
    db = 'up';
  } catch {
    db = 'down';
  } finally {
    await client.end().catch(() => {});
  }
  res.json({ status: 'ok', db, time: new Date().toISOString() });
});

route.get('/api/config', (req, res) => {
  const c = loadConfig(process.env);
  res.json({
    sourceKmzDir: c.sourceKmzDir,
    doneKmzDir: c.doneKmzDir,
    templatePath: c.templatePath,
    originalPath: c.originalPath,
    excelOutputPath: c.excelOutputPath,
    ai: { provider: c.ai.provider, model: c.ai.model },
    db: {
      host: c.db.PGHOST || 'localhost',
      port: Number(c.db.PGPORT || 5432),
      database: c.db.PGDATABASE || 'terraflow',
    },
  });
});

// ---- AI settings (Professional mode) -------------------------------------
const AI_SETTING_KEYS = ['provider', 'model', 'apiKey', 'baseUrl', 'temperature', 'maxTokens', 'prompt', 'pacingTokensPerRequest', 'pacingTpmLimit', 'usageEnabled', 'usageLimitTokens'];
const AI_NUMERIC_KEYS = ['temperature', 'maxTokens', 'pacingTokensPerRequest', 'pacingTpmLimit', 'usageLimitTokens'];
const AI_PROVIDERS = ['groq', 'opencode'];
const FREE_MODELS_BY_PROVIDER = { groq: GROQ_FREE_MODELS, opencode: OPENCODE_FREE_MODELS };
const ALL_FREE_MODELS = [...new Set([...GROQ_FREE_MODELS, ...OPENCODE_FREE_MODELS])];

function publicAiSettings() {
  const ai = loadConfig(process.env).ai;
  const saved = loadAiSettings();
  const key = ai.apiKey || '';
  const models = FREE_MODELS_BY_PROVIDER[ai.provider] || OPENCODE_FREE_MODELS;
  return {
    provider: ai.provider,
    model: ai.model,
    baseUrl: ai.baseUrl,
    temperature: ai.temperature,
    maxTokens: ai.maxTokens,
    prompt: ai.prompt || '',
    pacingTokensPerRequest: ai.pacingTokensPerRequest,
    pacingTpmLimit: ai.pacingTpmLimit,
    usageEnabled: ai.usageEnabled,
    usageLimitTokens: ai.usageLimitTokens,
    apiKeySet: key.length > 0,
    apiKeyHint: key.length > 4 ? `••••${key.slice(-4)}` : '',
    source: saved ? 'settings' : 'env',
    updatedAt: saved?.updatedAt || null,
    models,
    modelsByProvider: FREE_MODELS_BY_PROVIDER,
    providers: AI_PROVIDERS,
    defaults: AI_DEFAULTS,
    usage: usageStatus(ai),
  };
}

route.get('/api/settings/ai', (req, res) => res.json(publicAiSettings()));

route.put('/api/settings/ai', (req, res) => {
  const body = req.body || {};
  const patch = {};
  for (const k of AI_SETTING_KEYS) {
    if (body[k] === undefined) continue;
    patch[k] = AI_NUMERIC_KEYS.includes(k) && body[k] !== '' ? Number(body[k]) : body[k];
  }
  if (patch.provider !== undefined && !AI_PROVIDERS.includes(patch.provider)) {
    return res.status(400).json({ error: `Unsupported AI provider: "${patch.provider}". Supported: ${AI_PROVIDERS.join(', ')}` });
  }
  if (patch.model !== undefined && !ALL_FREE_MODELS.includes(patch.model)) {
    return res.status(400).json({ error: `Model "${patch.model}" is not on the free tier. Pick one of: ${ALL_FREE_MODELS.join(', ')}` });
  }
  if (patch.temperature !== undefined && (Number.isNaN(patch.temperature) || patch.temperature < 0 || patch.temperature > 2)) {
    return res.status(400).json({ error: 'temperature must be a number between 0 and 2' });
  }
  if (patch.usageLimitTokens !== undefined && (Number.isNaN(patch.usageLimitTokens) || patch.usageLimitTokens < 0)) {
    return res.status(400).json({ error: 'usageLimitTokens must be a non-negative number' });
  }
  try {
    saveAiSettings(patch);
    res.json(publicAiSettings());
  } catch (e) {
    res.status(500).json({ error: `Failed to save AI settings: ${e.message}` });
  }
});

route.post('/api/settings/ai/test', async (req, res) => {
  const saved = loadConfig(process.env).ai;
  const body = req.body || {};
  const result = await testAiConnection({
    provider: body.provider || saved.provider,
    model: body.model || saved.model,
    baseUrl: body.baseUrl || saved.baseUrl,
    apiKey: body.apiKey || saved.apiKey,
  });
  res.json(result);
});

// Daily free-tier token budget: how much of today's credit is left.
route.get('/api/settings/ai/usage', (req, res) => {
  res.json(usageStatus(loadConfig(process.env).ai));
});

route.post('/api/settings/ai/usage/reset', (req, res) => {
  resetAiUsage();
  res.json(usageStatus(loadConfig(process.env).ai));
});

// ---- Excel templates (Professional mode) ----------------------------------
route.get('/api/templates', (req, res) => {
  res.json({ templates: listTemplates() });
});

route.post('/api/templates', async (req, res) => {
  const { name, file } = req.body || {};
  try {
    const template = await registerTemplate({ name, filePath: file?.path });
    res.status(201).json({ template });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.get('/api/templates/:id', (req, res) => {
  const template = getTemplate(req.params.id);
  if (!template) return res.status(404).json({ error: 'Template not found' });
  res.json({ template });
});

route.put('/api/templates/:id', async (req, res) => {
  try {
    const template = await updateTemplate(req.params.id, req.body || {});
    res.json({ template });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.delete('/api/templates/:id', (req, res) => {
  try {
    res.json(deleteTemplate(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.get('/api/templates/:id/versions/:v/download', (req, res) => {
  try {
    res.download(templateVersionPath(req.params.id, req.params.v));
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

// Render a live cell-grid preview of the active version's data sheet.
route.get('/api/templates/:id/preview', async (req, res) => {
  try {
    const rows = Math.min(parseInt(req.query.rows) || 10, 25);
    const cols = Math.min(parseInt(req.query.cols) || 12, 20);
    const result = await previewSheet({ templatePath: activeTemplatePath(req.params.id), rows, cols });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Build the grounded field->column mapping for the active workbook
// (reuses the wizard's mapping engine; returns validation + autoCreate).
route.post('/api/templates/:id/map', async (req, res) => {
  const template = getTemplate(req.params.id);
  if (!template) return res.status(404).json({ error: 'Template not found' });
  try {
    const result = await buildMapping({ templatePath: activeTemplatePath(req.params.id), profilesDir: MAPPINGS_DIR });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.get('/api/status', (req, res) => res.json(service.status()));

// ---- Plugin management (Professional UI) ----------------------------------
route.get('/api/plugins', (req, res) => {
  const plugins = listPlugins().map((m) => ({ ...m, methods: m.contract }));
  res.json({ plugins, types: PLUGIN_TYPES });
});

route.get('/api/plugins/:id', (req, res) => {
  const info = getPluginInfo(req.params.id);
  if (!info) return res.status(404).json({ error: `Plugin "${req.params.id}" not found` });
  res.json(info);
});

route.post('/api/plugins/install', (req, res) => {
  const { path: pluginPath } = req.body || {};
  if (!pluginPath) return res.status(400).json({ error: 'path is required' });
  try {
    const result = installPlugin(pluginPath);
    res.status(201).json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.delete('/api/plugins/:id', (req, res) => {
  try {
    res.json(uninstallPlugin(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.put('/api/plugins/:id/enable', (req, res) => {
  try {
    res.json(enablePlugin(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.put('/api/plugins/:id/disable', (req, res) => {
  try {
    res.json(disablePlugin(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.get('/api/plugins/scan', (req, res) => {
  res.json({ available: scanPluginDir() });
});

// ---- Uploads (raw KMZ file per request) ----------------------------------
route.post('/api/uploads', express.raw({ type: 'application/octet-stream', limit: '200mb' }), (req, res) => {
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'Empty body' });
  const name = path.basename(String(req.query.name || 'upload.kmz'));
  const dest = path.join(UPLOADS_DIR, `${Date.now()}_${name}`);
  fs.writeFileSync(dest, req.body);
  res.status(201).json({ file: { name, path: dest, size: req.body.length } });
});

// ---- Excel inspect / mapping ---------------------------------------------
route.post('/api/excel/inspect', async (req, res) => {
  const templatePath = req.body?.templatePath || process.env.EXCEL_TEMPLATE;
  if (!templatePath) return res.status(400).json({ error: 'No template configured (EXCEL_TEMPLATE)' });
  try {
    res.json(await inspectExcel({ templatePath }));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

route.post('/api/excel/mapping', async (req, res) => {
  const templatePath = req.body?.templatePath || process.env.EXCEL_TEMPLATE;
  if (!templatePath) return res.status(400).json({ error: 'No template configured (EXCEL_TEMPLATE)' });
  try {
    res.json(await buildMapping({ templatePath, profilesDir: MAPPINGS_DIR }));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

// Save the (validated) mapping as the template's profile for reuse.
route.post('/api/excel/mapping/profile', async (req, res) => {
  const templatePath = req.body?.templatePath || process.env.EXCEL_TEMPLATE;
  if (!templatePath) return res.status(400).json({ error: 'No template configured (EXCEL_TEMPLATE)' });
  try {
    const { mapping, sheet } = await buildMapping({ templatePath, profilesDir: MAPPINGS_DIR });
    const profile = saveMappingProfile({ templatePath, mapping, sheet, profilesDir: MAPPINGS_DIR });
    service.broadcast('mapping:saved', { templatePath, columns: mapping.length });
    res.status(201).json(profile);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

// ---- Jobs ----------------------------------------------------------------
route.post('/api/jobs', (req, res) => {
  const body = req.body || {};
  const steps = Array.isArray(body.steps) && body.steps.length ? body.steps : null;
  const job = createJob({
    workflowType: body.workflowType || 'basic',
    workflowId: body.workflowId || null,
    steps,
    input: {
      files: Array.isArray(body.input?.files) ? body.input.files : undefined,
      sourceDir: body.input?.sourceDir || undefined,
    },
    destination: {
      templatePath: body.destination?.templatePath || undefined,
      mode: body.destination?.mode || 'copy',
      outputPath: body.destination?.outputPath || undefined,
    },
    autoApply: !!body.autoApply,
  });
  service.broadcast('job:create', { jobId: job.id, job });
  const started = service.run(job, steps);
  res.status(201).json({ job, started });
});

route.get('/api/jobs', (req, res) => {
  res.json(listJobs(Number(req.query.limit) || 50));
});

// Aggregated PERSISTED log viewer feed: every log entry the engine ever pushed
// to a job (from output/jobs/jobs.json), newest first. Supports level filter,
// free-text search and JSON/text export — the professional log viewer.
route.get('/api/logs', (req, res) => {
  const limit = Number(req.query.limit) || 1000;
  const level = String(req.query.level || '').toLowerCase();
  const q = String(req.query.q || '').toLowerCase();
  const jobs = listJobs(2000);
  const rows = [];
  for (const job of jobs) {
    if (!Array.isArray(job.log)) continue;
    const jobLabel = `#${job.id}${job.workflowType ? ` · ${job.workflowType}` : ''}`;
    for (const e of job.log) {
      const message = String(e.message || '');
      if (level && e.level !== level) continue;
      if (q && !(message.toLowerCase().includes(q) || jobLabel.toLowerCase().includes(q) || String(job.status).includes(q))) continue;
      rows.push({ jobId: job.id, jobLabel, status: job.status, level: e.level, message, ts: e.ts });
    }
  }
  rows.sort((a, b) => (a.ts < b.ts ? 1 : -1));
  res.json({
    total: rows.length,
    logs: rows.slice(0, limit),
    jobs: jobs.length,
    persistedFrom: jobs[0]?.createdAt || null,
  });
});

route.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  res.json(job);
});

// Re-run an existing (terminal) job: clone its config into a NEW job so run
// history keeps one row per attempt, then start it. Watch-sync jobs re-run
// against their stored folder/state paths via the same stages.
route.post('/api/jobs/:id/re-run', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  if (job.status === 'running' || job.status === 'queued') {
    return res.status(409).json({ error: `Job ${job.id} is still ${job.status}` });
  }
  const rerun = createJob({
    workflowType: job.workflowType,
    workflowId: job.workflowId,
    watcherId: job.watcherId,
    steps: job.steps,
    input: job.input || undefined,
    destination: job.destination || undefined,
    ai: job.ai || undefined,
    autoApply: job.autoApply,
  });
  const started = service.run(rerun, job.steps);
  res.status(201).json({ job, started });
});

route.post('/api/jobs/:id/run', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  const stages = Array.isArray(req.body?.stages) && req.body.stages.length ? req.body.stages : job.steps;
  const started = service.run(job, stages);
  if (!started) return res.status(409).json({ error: 'Job already running' });
  res.status(202).json({ jobId: job.id, stages, started: true });
});

route.post('/api/jobs/:id/cancel', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled') {
    return res.status(409).json({ error: `Job already ${job.status}` });
  }
  const ok = service.cancel(job.id);
  res.json({ jobId: job.id, cancelRequested: ok });
});

route.post('/api/jobs/:id/draft', async (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  try {
    const draft = await buildDraft(job.id, {
      mode: req.body?.mode || 'copy',
      templatePath: req.body?.templatePath,
      autoCreate: req.body?.autoCreate,
    });
    service.broadcast('draft:ready', { jobId: job.id, rows: draft.rows.length, startRow: draft.startRow });
    res.json(draft);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

route.get('/api/jobs/:id/draft', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  const draft = getDraft(job.id);
  if (!draft) return res.status(404).json({ error: 'No draft yet — POST /draft to build one' });
  res.json(draft);
});

route.post('/api/jobs/:id/apply', async (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: `Job ${req.params.id} not found` });
  try {
    const result = await applyDraft(job.id, {
      mode: req.body?.mode || null,
      templatePath: req.body?.templatePath || null,
      outputName: req.body?.outputName || null,
      autoCreate: req.body?.autoCreate,
    });
    service.broadcast('apply:done', { jobId: job.id, outputPath: result.outputPath, rows: result.rows });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

route.get('/api/jobs/:id/download', (req, res) => {
  const job = getJob(req.params.id);
  if (!job || !job.output) return res.status(404).json({ error: 'No output for this job yet' });
  const file = req.query.file === 'backup' && job.output.backup ? job.output.backup : job.output.outputPath;
  if (!file || !fs.existsSync(file)) return res.status(404).json({ error: 'Output file missing on disk' });
  res.download(file, path.basename(file));
});

// ---- Workflows -----------------------------------------------------------
route.get('/api/workflows', (req, res) => res.json(listWorkflows()));

// Unified catalog: every workflow (import = one-shot, watch = background), type-tagged.
route.get('/api/workflows/all', (req, res) => {
  const imports = listWorkflows().map((w) => ({ ...w, type: 'import' }));
  const watches = watcherManager.statusList().map((w) => ({ ...w, type: 'watch' }));
  const all = [...imports, ...watches].sort((a, b) =>
    String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  res.json(all);
});

route.post('/api/workflows', (req, res) => {
  const body = req.body || {};
  try {
    const workflow = createWorkflow({
      name: body.name,
      workflowType: body.workflowType || 'basic',
      steps: body.steps,
      destination: body.destination || undefined,
      autoApply: !!body.autoApply,
      input: body.input || undefined,
      templateId: body.templateId || undefined,
      ai: body.ai || undefined,
    });
    res.status(201).json(workflow);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

route.post('/api/workflows/import', (req, res) => {
  try {
    const workflow = importWorkflow(req.body || {});
    res.status(201).json(workflow);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

route.get('/api/workflows/:id', (req, res) => {
  const workflow = getWorkflow(req.params.id);
  if (!workflow) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  res.json(workflow);
});

route.put('/api/workflows/:id', (req, res) => {
  const body = req.body || {};
  const workflow = updateWorkflow(req.params.id, body);
  if (!workflow) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  res.json(workflow);
});

route.delete('/api/workflows/:id', (req, res) => {
  const ok = deleteWorkflow(req.params.id);
  if (!ok) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  res.json({ ok: true });
});

// Run a workflow as a new job (workflow becomes the job's source of truth).
route.post('/api/workflows/:id/run', (req, res) => {
  const workflow = getWorkflow(req.params.id);
  if (!workflow) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  const body = req.body || {};
  let templatePath = workflow.destination?.templatePath || undefined;
  if (workflow.templateId) {
    try {
      templatePath = activeTemplatePath(workflow.templateId);
    } catch {
      return res.status(400).json({ error: `Workflow template (${workflow.templateId}) not found in the template store` });
    }
  }
  const job = createJob({
    workflowType: workflow.workflowType,
    workflowId: workflow.id,
    steps: workflow.steps,
    input: {
      files: Array.isArray(body.input?.files) ? body.input.files : workflow.input?.files || undefined,
      sourceDir: body.input?.sourceDir || workflow.input?.sourceDir || undefined,
    },
    destination: {
      templatePath,
      templateId: workflow.templateId,
      mode: workflow.destination?.mode || 'copy',
      outputPath: workflow.destination?.outputPath || undefined,
    },
    ai: workflow.ai || undefined,
    autoApply: workflow.autoApply,
  });
  service.broadcast('job:create', { jobId: job.id, job });
  const started = service.run(job, workflow.steps);
  markWorkflowRun(workflow.id, job.id, started ? 'running' : 'queued');
  res.status(201).json({ job, started });
});

route.post('/api/workflows/:id/duplicate', (req, res) => {
  const workflow = duplicateWorkflow(req.params.id);
  if (!workflow) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  res.status(201).json(workflow);
});

route.get('/api/workflows/:id/export', (req, res) => {
  const exported = exportWorkflow(req.params.id);
  if (!exported) return res.status(404).json({ error: `Workflow ${req.params.id} not found` });
  res.set('Content-Disposition', `attachment; filename="workflow-${req.params.id}.json"`);
  res.json(exported);
});

// ---- Watch ---------------------------------------------------------------
// Watch is user-controlled (start/stop via API + UI). Each debounced change
// batch creates a watch-sync job that runs extract → ai → db.
const watchService = createWatchService({
  watchDir: process.env.SOURCE_KMZ_DIR,
  log: (msg) => service.broadcast('watch:log', { message: msg }),
  onSync: (reason) => {
    const job = createJob({
      workflowType: 'watch-sync',
      input: { sourceDir: process.env.SOURCE_KMZ_DIR },
      steps: ['extract', 'ai', 'db'],
      destination: { mode: 'copy' },
    });
    service.broadcast('watch:change', { jobId: job.id, reason });
    service.run(job, null);
  },
});

route.get('/api/watch', (req, res) => res.json(watchService.status()));

route.post('/api/watch/start', (req, res) => {
  const ok = watchService.start();
  if (!ok) return res.status(400).json({ error: 'Cannot start watch — check SOURCE_KMZ_DIR' });
  service.broadcast('watch:state', { watching: true });
  res.json(watchService.status());
});

route.post('/api/watch/stop', (req, res) => {
  watchService.stop();
  service.broadcast('watch:state', { watching: false });
  res.json(watchService.status());
});

// ---- File browser (local-first path picking) ------------------------------
// A small server-side explorer so the UI can pick absolute paths for watchers
// (folders/files) and destination workbooks. Local app, same machine.
route.get('/api/fs/roots', (req, res) => {
  const home = os.homedir();
  const roots = [];
  const push = (name, p) => { if (p && fs.existsSync(p)) roots.push({ name, path: p }); };
  for (const d of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const p = `${d}:\\`;
    if (fs.existsSync(p)) roots.push({ name: `${d}:\\`, path: p });
  }
  push('Desktop', path.join(home, 'Desktop'));
  push('Documents', path.join(home, 'Documents'));
  push('Downloads', path.join(home, 'Downloads'));
  push('Home', home);
  push('Source KMZ dir', process.env.SOURCE_KMZ_DIR);
  res.json({ roots, home });
});

route.get('/api/fs/list', (req, res) => {
  const target = String(req.query.path || '');
  let resolved = target;
  if (!resolved || resolved === '~') resolved = os.homedir();
  try {
    const st = fs.statSync(resolved);
    if (!st.isDirectory()) return res.status(400).json({ error: `Not a directory: ${resolved}` });
    const entries = fs.readdirSync(resolved, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('~$')) // Office lock files
      .map((d) => {
        let size = 0;
        if (d.isFile()) { try { size = fs.statSync(path.join(resolved, d.name)).size; } catch { /* ignore */ } }
        return {
          name: d.name,
          type: d.isDirectory() ? 'dir' : d.isFile() ? 'file' : 'other',
          size,
          kmz: d.isFile() && d.name.toLowerCase().endsWith('.kmz'),
          xlsx: d.isFile() && /\.xlsx?$/i.test(d.name),
        };
      })
      .sort((a, b) => (a.type === 'dir' ? -1 : 1) - (b.type === 'dir' ? -1 : 1) || a.name.localeCompare(b.name));
    const parent = path.dirname(resolved);
    res.json({ path: resolved, parent, entries });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

// ---- Managed watchers (first-class items) --------------------------------
// Watchers persist in output/jobs/watchers.json; each has its own debounced
// watch service, run-on-startup flag and run history. On a change batch a
// watch-sync job runs extract → ai → db using the watcher's config.
function validateWatcherDestination(body) {
  if (!body) return null;
  if (body.templateId) return null; // registered template wins
  if (!body.targetPath || !String(body.targetPath).trim()) return null;
  const p = String(body.targetPath).trim();
  const base = path.basename(p);
  if (base.startsWith('~$')) return `That is an Office lock/temp file (${base}) — pick the real .xlsx workbook instead.`;
  if (!fs.existsSync(p)) return `Destination file not found: ${p}`;
  return null;
}
const watcherManager = createWatcherManager({
  log: (msg) => {
    console.log(`[watch] ${msg}`);
    service.broadcast('watch:log', { message: msg });
  },
  createJob: (opts) => createJob(opts),
  runJob: (job) => service.run(job, job.steps),
});

route.get('/api/watchers', (req, res) => res.json(watcherManager.statusList()));

route.post('/api/watchers', (req, res) => {
  const err = validateWatcherDestination(req.body || {});
  if (err) return res.status(400).json({ error: err });
  const w = createWatcher(req.body || {});
  let started = null;
  if (w.runOnStartup && w.path) started = watcherManager.start(w.id);
  res.status(201).json(started ? { ...w, runtime: started } : watcherManager.statusOf(w.id));
});

route.get('/api/watchers/:id', (req, res) => {
  const w = watcherManager.statusOf(req.params.id);
  if (!w) return res.status(404).json({ error: `Watcher ${req.params.id} not found` });
  res.json(w);
});

route.put('/api/watchers/:id', (req, res) => {
  const err = validateWatcherDestination(req.body || {});
  if (err) return res.status(400).json({ error: err });
  const w = updateWatcher(req.params.id, req.body || {});
  if (!w) return res.status(404).json({ error: `Watcher ${req.params.id} not found` });
  res.json(watcherManager.statusOf(w.id));
});

route.delete('/api/watchers/:id', (req, res) => {
  watcherManager.stop(req.params.id);
  const ok = deleteWatcher(req.params.id);
  if (!ok) return res.status(404).json({ error: `Watcher ${req.params.id} not found` });
  res.json({ ok: true });
});

route.post('/api/watchers/:id/start', (req, res) => {
  const r = watcherManager.start(req.params.id);
  if (!r.ok) return res.status(400).json({ error: r.error || 'Cannot start watcher' });
  service.broadcast('watch:state', { watching: true, watcherId: Number(req.params.id) });
  res.json(watcherManager.statusOf(req.params.id));
});

route.post('/api/watchers/:id/stop', (req, res) => {
  watcherManager.stop(req.params.id);
  service.broadcast('watch:state', { watching: false, watcherId: Number(req.params.id) });
  res.json(watcherManager.statusOf(req.params.id));
});

route.post('/api/watchers/:id/sync', (req, res) => {
  const w = getWatcher(req.params.id);
  if (!w) return res.status(404).json({ error: `Watcher ${req.params.id} not found` });
  const r = watcherManager.syncNow(w.id);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ ok: true, job: 'queued', watcherId: w.id });
});

route.post('/api/watchers/:id/history/clear', (req, res) => {
  const ok = clearWatcherHistory(req.params.id);
  if (!ok) return res.status(404).json({ error: `Watcher ${req.params.id} not found` });
  res.json({ ok: true });
});

// ---- Properties (read from Postgres) -------------------------------------
route.get('/api/properties', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 1000);
  const client = createDb(process.env);
  try {
    await client.connect();
    const { rows } = await client.query(
      `SELECT id, source_file, placemark_idx, name, area_m2, property_type, status, location,
              price, price_note, owner_name, owner_phone, lat, lon, created_at
       FROM properties ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  } finally {
    await client.end().catch(() => {});
  }
});

// ---- Workspaces -----------------------------------------------------------
route.get('/api/workspaces', (req, res) => {
  const workspaces = listWorkspaces();
  const active = getActiveWorkspaceId();
  res.json({ workspaces, active, activeWorkspace: getActiveWorkspace() });
});

route.get('/api/workspaces/active', (req, res) => {
  res.json(getActiveWorkspace());
});

route.post('/api/workspaces', (req, res) => {
  const { name, description } = req.body || {};
  try {
    const ws = createWorkspace({ name, description });
    res.status(201).json(ws);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.put('/api/workspaces/:id', (req, res) => {
  try {
    const ws = updateWorkspace(req.params.id, req.body || {});
    res.json(ws);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.delete('/api/workspaces/:id', (req, res) => {
  try {
    res.json(deleteWorkspace(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.post('/api/workspaces/switch', (req, res) => {
  const { id } = req.body || {};
  try {
    setActiveWorkspaceId(id);
    res.json({ active: id, workspace: getActiveWorkspace() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.get('/api/workspaces/:id/stats', (req, res) => {
  try {
    res.json(workspaceStats(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.post('/api/workspaces/:id/backup', (req, res) => {
  try {
    const result = backupWorkspace(req.params.id);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.post('/api/workspaces/restore', (req, res) => {
  const { archivePath, name } = req.body || {};
  try {
    const ws = restoreWorkspace(archivePath, { name });
    res.status(201).json(ws);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- User (local-first account scaffold) ----------------------------------
route.get('/api/user', (req, res) => {
  const user = getUser();
  res.json({ user, onboarded: !!user });
});

route.post('/api/user', (req, res) => {
  const body = req.body || {};
  if (!body.displayName || !String(body.displayName).trim()) {
    return res.status(400).json({ error: 'displayName is required' });
  }
  try {
    const user = saveUser({ displayName: String(body.displayName).trim() });
    res.status(201).json({ user, onboarded: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

route.put('/api/user', (req, res) => {
  const body = req.body || {};
  try {
    const user = saveUser(body);
    res.json({ user, onboarded: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

route.delete('/api/user', (req, res) => {
  res.json(deleteUser());
});

// ---- SSE ----------------------------------------------------------------
// /api/pipeline/events: replay all buffered events, then stream live.
// /api/jobs/events:      same, optionally filtered by ?jobId=.
function sse(req, res) {
  const jobId = req.query.jobId ? Number(req.query.jobId) : null;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  });
  res.write(': connected\n\n');
  const match = (entry) => !jobId || entry.payload?.jobId === jobId;
  for (const entry of service.history) {
    if (match(entry)) res.write(`data: ${JSON.stringify(entry)}\n\n`);
  }
  const names = [...EVENT_NAMES, 'job:create', 'job:start', 'job:end', 'job:error', 'job:canceled', 'draft:ready', 'apply:done', 'watch:change', 'watch:log', 'watch:state'];
  const listeners = {};
  for (const n of names) {
    listeners[n] = (entry) => {
      if (match(entry)) res.write(`data: ${JSON.stringify(entry)}\n\n`);
    };
    service.events.on(n, listeners[n]);
  }
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => {
    clearInterval(ping);
    for (const n of names) service.events.removeListener(n, listeners[n]);
  });
}

route.get('/api/pipeline/events', sse);
route.get('/api/jobs/events', sse);

// ---- Legacy: start the default pipeline (extract->ai->db->fill) ----------
route.post('/api/pipeline', (req, res) => {
  const stages = Array.isArray(req.body?.stages) && req.body.stages.length
    ? req.body.stages
    : ['extract', 'ai', 'db', 'fill'];
  const job = createJob({
    workflowType: 'legacy',
    steps: stages,
    input: { sourceDir: process.env.SOURCE_KMZ_DIR },
    destination: { mode: 'copy' },
    autoApply: true,
  });
  const started = service.run(job, stages);
  if (!started) return res.status(409).json({ error: 'Pipeline already running' });
  res.status(202).json({ status: 'started', stages, jobId: job.id });
});

// ---- Cloud link (local watcher <-> TerraFlow Engine site) ------------------
// The cloud stores metadata only; user files never leave this machine. The
// browser brokers auth: it registers this runtime with a member token, then
// stores the device token here. The desktop daemon reads it for heartbeats.
function publicCloudLink(link) {
  return link
    ? { cloudUrl: link.cloudUrl, runtimeId: link.runtimeId, connected: !!link.connected, lastSeen: link.lastSeen || null, licenseStatus: link.licenseStatus || 'unknown' }
    : null;
}

route.get('/api/cloud/status', (req, res) => {
  const link = readCloudLink();
  res.json({ linked: !!(link && link.runtimeId && link.deviceToken), link: publicCloudLink(link) });
});

route.post('/api/cloud/link', (req, res) => {
  const { cloudUrl, runtimeId, deviceToken } = req.body || {};
  if (!cloudUrl || !runtimeId || !deviceToken) return res.status(400).json({ error: 'cloudUrl, runtimeId and deviceToken are required' });
  const link = writeCloudLink({ cloudUrl, runtimeId, deviceToken, connected: true, lastSeen: null });
  res.json({ linked: true, link: publicCloudLink(link) });
});

route.post('/api/cloud/unlink', (req, res) => {
  clearCloudLink();
  res.json({ linked: false });
});

route.get('/api/license', (req, res) => res.json(loadLicense()));

// ---- Versioned API surface: self-describing index + machine catalog -------
// Every business route exists twice (legacy /api/X and stable /api/v1/X) via
// the register() helper; these two endpoints document that surface live.
app.get('/api/v1', (req, res) => {
  res.json({
    name: 'TerraFlow API',
    version: 1,
    engineContractVersion: ENGINE_CONTRACT_VERSION,
    conventions: {
      legacyPrefix: '/api',
      versionedPrefix: '/api/v1',
      mapping: 'every /api/v1/<X> mirrors the legacy /api/<X> handler exactly',
      errors: '{ "error": string } with 4xx/5xx status codes',
      events: 'SSE at /api/v1/pipeline/events and /api/v1/jobs/events (?jobId= filter)',
      auth: 'none (local-first; see docs/OPERATIONS.md section 8 before exposing a tunnel)',
    },
    endpoints: ROUTE_CATALOG.map((e) => ({ method: e.method, path: e.path, legacy: e.legacy })),
  });
});

app.get('/api/v1/openapi.json', (req, res) => {
  const paths = {};
  for (const e of ROUTE_CATALOG) {
    paths[e.path] = paths[e.path] || {};
    paths[e.path][e.method.toLowerCase()] = {
      summary: `${e.method} ${e.path}`,
      description: `Mirrors the legacy handler ${e.legacy}.`,
      tags: ['terraflow-v1'],
    };
  }
  res.json({
    openapi: '3.0.0',
    info: { title: 'TerraFlow Engine API', version: '1.0.0', description: 'Versioned REST surface. Additive evolution only; breaking changes ship as /api/v2.' },
    servers: [{ url: '/', description: 'this host' }],
    paths,
  });
});

app.use((req, res) => res.status(404).json({ error: `No route: ${req.method} ${req.path}` }));

// ---- Boot ------------------------------------------------------------------
// Importing this module is side-effect-free apart from store reads/mkdirs:
// job recovery, watcher auto-start and the HTTP listener only happen via
// start() — invoked automatically when run directly (`npm run api`), never on
// import. This keeps the API embeddable and testable like the engine (v0.7).
export function start({ port = PORT } = {}) {
  service.recover();
  // Self-heal History: re-derive any missing notes from job records/logs so
  // restored or pre-note data explains itself without manual JSON edits.
  const healed = reconcileWatcherHistoryNotes();
  if (healed) console.log(`History: recovered ${healed} missing note(s) from job records`);
  watcherManager.boot();
  return new Promise((resolve) => {
    app.listen(port, process.env.HOST || '127.0.0.1', () => {
      console.log(`TerraFlow API listening on http://127.0.0.1:${port}`);
      console.log(`  GET  /api/health | /api/config | /api/status | /api/properties`);
      console.log(`  Versioned surface: /api/v1 (+ /api/v1/openapi.json) — every /api route mirrored`);
      resolve(app);
    });
  });
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1] || '')).href;
  } catch {
    return false;
  }
})();
if (isMain) start();

export { app, service, watcherManager };

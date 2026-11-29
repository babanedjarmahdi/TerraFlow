import path from 'path';
import { loadConfig, JOBS_DIR, JSON_FILE, AI_FILE, REPORT_FILE } from './config.js';
import { createEmitter } from './events.js';
import { validateRunInput } from './contract.js';
import { createAbortError } from '@terraflow/shared';
import { extractStage, aiStage, dbStage, fillStage, fillOriginalStage, csvReadStage, cleanStage } from './stages.js';
import { jobWorkDir } from './draft.js';
import { readKmzFiles } from './kmz.js';

const STAGES = {
  extract: extractStage,
  ai: aiStage,
  db: dbStage,
  fill: fillStage,
  'fill:original': fillOriginalStage,
  'csv-read': csvReadStage,
  clean: cleanStage,
};

// Default steps for a job. The Basic workflow defers Excel writing to the
// review/apply step, so the pipeline itself stops after database sync.
// The CSV → Database workflow stops after read+clean; the DB plan is built and
// reviewed in the draft phase (nothing touches the database before apply).
export function defaultStagesFor(job) {
  if (job?.workflowType === 'csv-db') return ['csv-read', 'clean'];
  if (job?.autoApply) return ['extract', 'ai', 'db', 'fill'];
  return ['extract', 'ai', 'db'];
}

// Build the per-run context: job-scoped file paths + input source.
// Watch syncs (job.watch) get PERSISTENT paths: the AI cache and the Excel
// row-state live in the watcher's own dir so each sync is incremental (only
// new/changed KMZ hit the AI stage, and the workbook is reconciled against the
// folder instead of blindly appending).
function buildContext(config, job) {
  const base = {
    inputFiles: job?.input?.files || null,
    inputSourceDir: job?.input?.sourceDir || null,
    inputSourceFile: job?.input?.sourceFile || null,
    inputSourceName: job?.input?.sourceName || null,
  };
  if (job?.watch) {
    return {
      ...base,
      workDir: jobWorkDir(job.id),
      jsonPath: path.join(jobWorkDir(job.id), 'properties.json'),
      aiPath: job.watch.aiPath || path.join(jobWorkDir(job.id), 'properties_ai.json'),
      reportPath: path.join(jobWorkDir(job.id), 'dedupe_report.txt'),
      isWatchSync: true,
      watchDir: job.watch.dir || null,
      excelStatePath: job.watch.excelStatePath || null,
    };
  }
  if (!job) {
    return { ...base, jsonPath: JSON_FILE, aiPath: AI_FILE, reportPath: REPORT_FILE };
  }
  const workDir = jobWorkDir(job.id);
  return {
    ...base,
    workDir,
    jsonPath: path.join(workDir, 'properties.json'),
    aiPath: path.join(workDir, 'properties_ai.json'),
    reportPath: path.join(workDir, 'dedupe_report.txt'),
  };
}

export function resolveInput(config, ctx) {
  if (ctx.inputSourceFile) return { kind: 'files', files: [{ path: ctx.inputSourceFile, name: ctx.inputSourceName || path.basename(ctx.inputSourceFile) }] };
  if (ctx.inputSourceDir) return { kind: 'dir', files: readKmzFiles(ctx.inputSourceDir) };
  if (ctx.inputFiles) return { kind: 'files', files: ctx.inputFiles };
  return { kind: 'dir', files: readKmzFiles(config.sourceKmzDir) };
}

// Run any ordered subset of stages, emitting structured events.
// Embeddable contract (v0.7): the single object argument is validated at the
// boundary by validateRunInput — bad embeddings fail loudly with a
// ContractError before any stage runs.
// Input-driven: pass a `job` (persisted Job record) to scope every write to the
// job's own directory and pull the input from the job's `input` field.
// Pass an optional AbortSignal to cancel the run (stages check it between and
// within loops; aborted runs reject with an AbortError).
// Emits: stage:start, stage:progress, log, stage:end, stage:error,
//        pipeline:complete, pipeline:error
export async function runPipeline(input = {}) {
  const { job = null, stages = null, env = process.env, emitter, signal = null } =
    validateRunInput({ ...input, emitter: input.emitter ?? createEmitter() });
  const config = loadConfig(env);
  // Per-job overrides: destination (template/output paths) and AI config
  // (model/temperature/maxTokens) win over the global runtime config.
  if (job?.destination) {
    if (job.destination.templatePath) config.templatePath = job.destination.templatePath;
    if (job.destination.outputPath) config.excelOutputPath = job.destination.outputPath;
    if (job.destination.originalPath) config.originalPath = job.destination.originalPath;
  }
  if (job?.ai) config.ai = { ...config.ai, ...job.ai };
  const ctx = buildContext(config, job);
  ctx.signal = signal;
  const names = stages || (job?.steps?.length ? job.steps : defaultStagesFor(job));
  const results = {};
  const summary = { stages: [], ok: [], failed: [] };

  for (const name of names) {
    if (signal?.aborted) {
      const err = createAbortError();
      emitter.emit('stage:error', { stage: name, error: err });
      emitter.emit('pipeline:error', { stage: name, error: err });
      throw err;
    }
    const fn = STAGES[name];
    if (!fn) {
      const err = new Error(`Unknown stage: ${name}`);
      emitter.emit('stage:error', { stage: name, error: err });
      emitter.emit('pipeline:error', { stage: name, error: err });
      throw err;
    }
    emitter.emit('stage:start', { stage: name });
    try {
      const result = await fn({ config, emitter, ctx });
      results[name] = result;
      summary.stages.push(name);
      summary.ok.push(name);
      emitter.emit('stage:end', { stage: name, result });
    } catch (err) {
      summary.failed.push(name);
      emitter.emit('stage:error', { stage: name, error: err });
      emitter.emit('pipeline:error', { stage: name, error: err });
      throw err;
    }
  }

  emitter.emit('pipeline:complete', { results, summary });
  return { results, summary };
}

export const engineStages = STAGES;

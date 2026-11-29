import fs from 'fs';
import path from 'path';
import { JOBS_DIR, workspaceJobsDir } from './config.js';

const stores = {};

function jobsDir(wsId) { return wsId ? workspaceJobsDir(wsId) : JOBS_DIR; }
function jobsFile(wsId) { return path.join(jobsDir(wsId), 'jobs.json'); }

function load(wsId) {
  const key = wsId || '__default__';
  if (stores[key]) return stores[key];
  const s = { nextId: 1, jobs: [] };
  try {
    if (fs.existsSync(jobsFile(wsId))) {
      const raw = JSON.parse(fs.readFileSync(jobsFile(wsId), 'utf8'));
      s.nextId = raw.nextId || 1;
      s.jobs = raw.jobs || [];
    }
  } catch {
    // keep empty
  }
  stores[key] = s;
  return s;
}

function persist(wsId) {
  const key = wsId || '__default__';
  const s = stores[key];
  if (!s) return;
  const dir = jobsDir(wsId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(jobsFile(wsId), JSON.stringify(s, null, 2), 'utf8');
}

// Invalidate cache (used by workspace restore/migration).
export function invalidateJobsStore(wsId) {
  delete stores[wsId || '__default__'];
}

export function createJob({ workflowType = 'kmz-ai-excel', input = null, destination = null, steps = ['extract', 'ai', 'draft'], autoApply = false, workflowId = null, watcherId = null, ai = null, workspaceId = null } = {}) {
  const s = load(workspaceId);
  const id = s.nextId++;
  const now = new Date().toISOString();
  const job = {
    id,
    workspaceId: workspaceId || 'default',
    workflowId,
    watcherId,
    workflowType,
    steps,
    input,
    destination,
    ai,
    autoApply,
    status: 'queued',
    currentStage: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    processedFiles: 0,
    recordsCreated: 0,
    recordsUpdated: 0,
    recordsSkipped: 0,
    warnings: 0,
    errors: 0,
    aiUncertainties: 0,
    draft: null,
    output: null,
    error: null,
    log: [],
    createdAt: now,
  };
  s.jobs.push(job);
  persist(workspaceId);
  return job;
}

export function updateJob(id, patch, workspaceId) {
  const s = load(workspaceId);
  const job = s.jobs.find((j) => j.id === id);
  if (!job) return null;
  Object.assign(job, patch);
  persist(workspaceId);
  return job;
}

export function getJob(id, workspaceId) {
  const s = load(workspaceId);
  const num = Number(id);
  return s.jobs.find((j) => j.id === num) || null;
}

export function listJobs(limit = 50, workspaceId) {
  const s = load(workspaceId);
  return s.jobs.slice(-limit).reverse();
}

export function pushJobLog(jobId, { level, message }, workspaceId) {
  const job = getJob(jobId, workspaceId);
  if (!job) return;
  job.log = [...job.log.slice(-399), { level, message, ts: new Date().toISOString() }];
  persist(workspaceId);
}

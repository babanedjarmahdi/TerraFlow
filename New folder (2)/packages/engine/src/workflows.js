import fs from 'fs';
import path from 'path';
import { JOBS_DIR, workspaceJobsDir } from './config.js';

const stores = {};

function workflowsDir(wsId) { return wsId ? workspaceJobsDir(wsId) : JOBS_DIR; }
function workflowsFile(wsId) { return path.join(workflowsDir(wsId), 'workflows.json'); }

function load(wsId) {
  const key = wsId || '__default__';
  if (stores[key]) return stores[key];
  const s = { nextId: 1, workflows: [] };
  try {
    if (fs.existsSync(workflowsFile(wsId))) {
      const raw = JSON.parse(fs.readFileSync(workflowsFile(wsId), 'utf8'));
      s.nextId = raw.nextId || 1;
      s.workflows = raw.workflows || [];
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
  const dir = workflowsDir(wsId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(workflowsFile(wsId), JSON.stringify(s, null, 2), 'utf8');
}

export function invalidateWorkflowsStore(wsId) {
  delete stores[wsId || '__default__'];
}

const DEFAULT_STEPS = ['extract', 'ai', 'db'];

export function createWorkflow({ name, steps = DEFAULT_STEPS, destination = null, autoApply = false, workflowType = 'basic', input = null, templateId = null, ai = null, workspaceId = null } = {}) {
  const s = load(workspaceId);
  const id = s.nextId++;
  const now = new Date().toISOString();
  const workflow = {
    id,
    workspaceId: workspaceId || 'default',
    name: name || `Workflow ${id}`,
    workflowType,
    steps: Array.isArray(steps) && steps.length ? steps : DEFAULT_STEPS,
    input: input || null,
    templateId: templateId || null,
    ai: ai || null,
    destination: destination || { mode: 'copy', templatePath: null, outputPath: null },
    autoApply,
    runs: 0,
    lastRunAt: null,
    lastJobId: null,
    lastStatus: null,
    createdAt: now,
    updatedAt: now,
  };
  s.workflows.push(workflow);
  persist(workspaceId);
  return workflow;
}

export function getWorkflow(id, workspaceId) {
  const s = load(workspaceId);
  return s.workflows.find((w) => w.id === Number(id)) || null;
}

export function listWorkflows(workspaceId) {
  const s = load(workspaceId);
  return [...s.workflows].reverse();
}

export function updateWorkflow(id, patch, workspaceId) {
  const s = load(workspaceId);
  const w = s.workflows.find((x) => x.id === Number(id));
  if (!w) return null;
  if (patch.name !== undefined) w.name = patch.name;
  if (patch.steps !== undefined && Array.isArray(patch.steps) && patch.steps.length) w.steps = patch.steps;
  if (patch.destination !== undefined) w.destination = { ...w.destination, ...patch.destination };
  if (patch.input !== undefined) w.input = patch.input;
  if (patch.templateId !== undefined) w.templateId = patch.templateId;
  if (patch.ai !== undefined) w.ai = patch.ai;
  if (patch.autoApply !== undefined) w.autoApply = !!patch.autoApply;
  w.updatedAt = new Date().toISOString();
  persist(workspaceId);
  return w;
}

export function deleteWorkflow(id, workspaceId) {
  const s = load(workspaceId);
  const before = s.workflows.length;
  s.workflows = s.workflows.filter((w) => w.id !== Number(id));
  if (s.workflows.length === before) return false;
  persist(workspaceId);
  return true;
}

export function markWorkflowRun(id, jobId, status, workspaceId) {
  const s = load(workspaceId);
  const w = s.workflows.find((x) => x.id === Number(id));
  if (!w) return null;
  w.runs += 1;
  w.lastRunAt = new Date().toISOString();
  w.lastJobId = jobId;
  w.lastStatus = status;
  w.updatedAt = w.lastRunAt;
  persist(workspaceId);
  return w;
}

export function exportWorkflow(id, workspaceId) {
  const w = getWorkflow(id, workspaceId);
  if (!w) return null;
  return {
    name: w.name,
    workflowType: w.workflowType,
    steps: [...w.steps],
    input: w.input ? JSON.parse(JSON.stringify(w.input)) : null,
    templateId: w.templateId,
    ai: w.ai ? JSON.parse(JSON.stringify(w.ai)) : null,
    destination: JSON.parse(JSON.stringify(w.destination)),
    autoApply: w.autoApply,
    exportedAt: new Date().toISOString(),
  };
}

export function duplicateWorkflow(id, workspaceId) {
  const w = getWorkflow(id, workspaceId);
  if (!w) return null;
  const { name, workflowType, steps, input, templateId, ai, destination, autoApply } = exportWorkflow(id, workspaceId);
  return createWorkflow({
    name: `${name} (copy)`,
    workflowType,
    steps,
    input,
    templateId,
    ai,
    destination,
    autoApply,
    workspaceId,
  });
}

export function importWorkflow(obj = {}, workspaceId) {
  if (!obj || typeof obj !== 'object') throw new Error('Invalid workflow JSON');
  return createWorkflow({
    name: obj.name,
    workflowType: obj.workflowType,
    steps: obj.steps,
    input: obj.input,
    templateId: obj.templateId,
    ai: obj.ai,
    destination: obj.destination,
    autoApply: !!obj.autoApply,
    workspaceId,
  });
}

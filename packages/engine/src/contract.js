// ============================================================
// The embeddable engine contract (v0.7 item 1)
// ------------------------------------------------------------
// `runPipeline({ job, stages, env, emitter, signal })` is the stable,
// input-parameter-driven boundary of @terraflow/engine. Hosts (CLI, REST API,
// tests, future TerraFlow products) call it programmatically and subscribe to
// structured events; workflow logic never depends on any UI.
//
// This module validates the call shape at the boundary so a bad embedding
// fails loudly here with a descriptive ContractError instead of mysteriously
// mid-pipeline.
//
// Versioning policy: additive evolution only — new OPTIONAL input fields and
// new event names may be added without a bump; removing/renaming fields or
// changing payload shapes bumps ENGINE_CONTRACT_VERSION (semver-major).
// ============================================================

/** Version of this contract. Bump on breaking change only. */
export const ENGINE_CONTRACT_VERSION = 1;

/** Every stage name runPipeline accepts, in canonical pipeline order. */
export const STAGE_NAMES = Object.freeze([
  'extract',
  'ai',
  'db',
  'fill',
  'fill:original',
  'csv-read',
  'clean',
]);

/** Error thrown when an embedding violates the contract. */
export class ContractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ContractError';
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isAbortSignalLike(v) {
  return v != null && typeof v === 'object' && typeof v.aborted === 'boolean' && typeof v.addEventListener === 'function';
}

/**
 * Validate + normalize a runPipeline call.
 * Returns the normalized input; throws ContractError on violation.
 */
export function validateRunInput(input = {}) {
  if (!isPlainObject(input)) {
    throw new ContractError(`runPipeline expects a single object argument, received ${input === null ? 'null' : typeof input}`);
  }

  const { job = null, stages = null, env = process.env, emitter, signal = null } = input;

  // --- job: object | null ---------------------------------------------
  if (job !== null && !isPlainObject(job)) {
    throw new ContractError(`job must be an object or null, received ${typeof job}`);
  }
  if (job && !(typeof job.id === 'string' || typeof job.id === 'number')) {
    throw new ContractError('job.id is required (string|number) — every run is scoped to its Job record');
  }
  for (const key of ['steps', 'destination', 'ai', 'watch', 'input']) {
    if (job && job[key] !== undefined && job[key] !== null && !isPlainObject(job[key]) && !Array.isArray(job[key])) {
      throw new ContractError(`job.${key} must be an object/array/null, received ${typeof job[key]}`);
    }
  }

  // --- stages: null | array of known stage names -----------------------
  if (stages !== null && !Array.isArray(stages)) {
    throw new ContractError(`stages must be an array of stage names or null, received ${typeof stages}`);
  }
  if (stages) {
    const unknown = stages.filter((s) => !STAGE_NAMES.includes(s));
    if (unknown.length) {
      throw new ContractError(`unknown stage(s): ${unknown.map(String).join(', ')}. Known stages: ${STAGE_NAMES.join(', ')}`);
    }
  }
  if (job?.steps !== undefined && job.steps !== null) {
    if (!Array.isArray(job.steps)) {
      throw new ContractError(`job.steps must be an array of stage names, received ${typeof job.steps}`);
    }
    const unknown = job.steps.filter((s) => !STAGE_NAMES.includes(s));
    if (unknown.length) {
      throw new ContractError(`job.steps contains unknown stage(s): ${unknown.map(String).join(', ')}. Known stages: ${STAGE_NAMES.join(', ')}`);
    }
  }

  // --- env: process.env-like object ------------------------------------
  if (!isPlainObject(env)) {
    throw new ContractError(`env must be a plain object (process.env-like), received ${typeof env}`);
  }

  // --- emitter: EventEmitter-like (created by the host or defaulted) ---
  if (!emitter || typeof emitter.emit !== 'function' || typeof emitter.on !== 'function') {
    throw new ContractError('emitter must be an EventEmitter-like object (.on/.emit) — create it with createEmitter()');
  }

  // --- signal: AbortSignal-like | null ----------------------------------
  if (signal !== null && !isAbortSignalLike(signal)) {
    throw new ContractError('signal must be an AbortSignal (from new AbortController().signal) or null');
  }

  return { job, stages, env, emitter, signal };
}

import { EventEmitter } from 'events';

// The event schema (v0.7): stable names + payload shapes any host can
// subscribe to. Documented in docs/ENGINE_API.md — additive evolution only.
export const ENGINE_EVENTS = Object.freeze({
  LOG: 'log',                          // { level, message }
  STAGE_START: 'stage:start',          // { stage }
  STAGE_PROGRESS: 'stage:progress',    // { stage, message, ...data }
  STAGE_END: 'stage:end',              // { stage, result }
  STAGE_ERROR: 'stage:error',          // { stage, error }
  PIPELINE_COMPLETE: 'pipeline:complete', // { results, summary }
  PIPELINE_ERROR: 'pipeline:error',    // { stage, error }
});

// Structured pipeline events. The Engine emits these; any consumer (CLI, REST
// API, future UI) subscribes without the Engine knowing about it.
export function createEmitter() {
  return new EventEmitter();
}

// level: 'info' | 'error' | 'warn'
export function emitLog(emitter, level, message) {
  emitter.emit('log', { level, message });
}

export function emitProgress(emitter, stage, message, data) {
  emitter.emit('stage:progress', { stage, message, ...data });
}

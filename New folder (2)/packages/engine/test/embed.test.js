// v0.7 item 1 — the engine as an embeddable module.
// Proves @terraflow/engine can be driven entirely programmatically:
// a plain object call into runPipeline, structured events out — no API,
// no CLI, no UI. Also pins the boundary contract (validateRunInput).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runPipeline,
  validateRunInput,
  ContractError,
  ENGINE_CONTRACT_VERSION,
  STAGE_NAMES,
  ENGINE_EVENTS,
  createEmitter,
} from '../src/index.js';

function tmpCsv(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terraflow-embed-'));
  const file = path.join(dir, 'rows.csv');
  fs.writeFileSync(file, content, 'utf8');
  return { dir, file };
}

describe('engine contract (v0.7 embeddable core)', () => {
  test('contract version is pinned and the stage list is canonical', () => {
    assert.ok(ENGINE_CONTRACT_VERSION >= 1);
    assert.deepEqual([...STAGE_NAMES], [
      'extract', 'ai', 'db', 'fill', 'fill:original', 'csv-read', 'clean',
    ]);
  });

  test('validateRunInput rejects bad embeddings with a descriptive ContractError', () => {
    assert.throws(() => validateRunInput(null), ContractError);
    assert.throws(() => validateRunInput(42), ContractError);
    assert.throws(() => validateRunInput({ job: 'nope' }), /job must be an object or null/);
    assert.throws(() => validateRunInput({ job: {} }), /job\.id is required/);
    assert.throws(() => validateRunInput({ job: { id: 1, steps: 'extract' } }), /job\.steps must be an object\/array/);
    assert.throws(() => validateRunInput({ stages: 'extract' }), /stages must be an array/);
    assert.throws(() => validateRunInput({ stages: ['bogus'] }), /unknown stage\(s\): bogus/);
    assert.throws(() => validateRunInput({ job: { id: 1, steps: ['bogus'] } }), /job\.steps contains unknown stage/);
    assert.throws(() => validateRunInput({ env: 'x' }), /env must be a plain object/);
    assert.throws(
      () => validateRunInput({ signal: 'yes', emitter: createEmitter() }),
      /signal must be an AbortSignal/,
    );
    // explicit emitter must be EventEmitter-like
    assert.throws(
      () => validateRunInput({ job: { id: 1 }, emitter: {} }),
      /emitter must be an EventEmitter-like/,
    );
  });

  test('validateRunInput accepts a valid call and normalizes the shape', () => {
    const out = validateRunInput({ job: { id: 1 }, stages: ['clean'], emitter: createEmitter() });
    assert.equal(out.job.id, 1);
    assert.deepEqual(out.stages, ['clean']);
    assert.equal(out.signal, null);
    assert.ok(typeof out.env === 'object');
  });

  test('runPipeline executes end-to-end from a plain object call, emitting the documented events', async () => {
    const { dir, file } = tmpCsv('name,type,price\nplot1,أرض,900\n');
    const events = [];
    const emitter = createEmitter();
    for (const name of Object.values(ENGINE_EVENTS)) {
      emitter.on(name, (payload) => events.push({ name, payload }));
    }

    const { results, summary } = await runPipeline({
      job: { id: 'embed-test', input: { files: [{ path: file }] } },
      stages: ['csv-read', 'clean'],
      env: process.env,
      emitter,
    });

    assert.deepEqual(summary.ok, ['csv-read', 'clean']);
    assert.equal(summary.failed.length, 0);
    assert.equal(results['csv-read'].records.length, 1);
    assert.equal(results.clean.records, 1);
    assert.match(results.clean.output, /properties\.json$/);

    const names = events.map((e) => e.name);
    assert.equal(names[0], ENGINE_EVENTS.STAGE_START); // csv-read begins
    assert.equal(events[0].payload.stage, 'csv-read');
    assert.ok(names.includes(ENGINE_EVENTS.LOG));
    assert.ok(!names.includes(ENGINE_EVENTS.STAGE_ERROR));
    assert.ok(!names.includes(ENGINE_EVENTS.PIPELINE_ERROR));
    // lifecycle order: both stages start, complete fires exactly once, last
    assert.deepEqual(
      names.filter((n) => n === ENGINE_EVENTS.STAGE_START),
      [ENGINE_EVENTS.STAGE_START, ENGINE_EVENTS.STAGE_START],
    );
    assert.equal(names[names.length - 1], ENGINE_EVENTS.PIPELINE_COMPLETE);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('contract violations reject up front — before any stage or event fires', async () => {
    const events = [];
    const emitter = createEmitter();
    for (const name of Object.values(ENGINE_EVENTS)) emitter.on(name, (p) => events.push(p));

    await assert.rejects(
      () => runPipeline({ stages: ['nope'], emitter }),
      ContractError,
    );
    assert.equal(events.length, 0);
  });
});

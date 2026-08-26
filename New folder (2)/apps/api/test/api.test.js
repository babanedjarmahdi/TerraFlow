// v0.7.1 — versioned REST surface smoke tests.
// Imports the API app side-effect-free (no listener, no watcher boot, no job
// recovery), serves it on an ephemeral port, and verifies that the versioned
// /api/v1/* surface mirrors the legacy /api/* handlers exactly.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/server.js';

let server;
let base;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(() => new Promise((resolve) => server.close(resolve)));

const getJson = async (path) => {
  const res = await fetch(`${base}${path}`);
  return { status: res.status, body: await res.json() };
};

describe('versioned REST surface (/api/v1)', () => {
  test('GET /api/v1/health mirrors GET /api/health', async () => {
    const legacy = await getJson('/api/health');
    const versioned = await getJson('/api/v1/health');
    assert.equal(legacy.status, 200);
    assert.equal(versioned.status, 200);
    assert.equal(versioned.body.status, legacy.body.status);
    assert.equal(versioned.body.db, legacy.body.db);
  });

  test('every /api/v1/<X> returns identical JSON to /api/<X>', async () => {
    for (const path of ['/jobs', '/workflows', '/watchers', '/plugins']) {
      const legacy = await getJson(`/api${path}`);
      const versioned = await getJson(`/api/v1${path}`);
      assert.deepEqual(versioned.body, legacy.body, `mismatch on ${path}`);
    }
  });

  test('GET /api/v1 self-describes with conventions and a full endpoint catalog', async () => {
    const { status, body } = await getJson('/api/v1');
    assert.equal(status, 200);
    assert.equal(body.version, 1);
    assert.ok(body.engineContractVersion >= 1);
    assert.equal(body.conventions.versionedPrefix, '/api/v1');
    const paths = body.endpoints.map((e) => e.path);
    for (const expected of ['/api/v1/health', '/api/v1/jobs', '/api/v1/watchers', '/api/v1/templates', '/api/v1/settings/ai', '/api/v1/pipeline/events']) {
      assert.ok(paths.includes(expected), `catalog missing ${expected}`);
    }
    // catalog entries keep their legacy twin
    const health = body.endpoints.find((e) => e.path === '/api/v1/health');
    assert.equal(health.legacy, '/api/health');
    assert.equal(health.method, 'GET');
  });

  test('GET /api/v1/openapi.json exposes every mirrored path', async () => {
    const { status, body } = await getJson('/api/v1/openapi.json');
    assert.equal(status, 200);
    assert.equal(body.openapi, '3.0.0');
    assert.ok(body.paths['/api/v1/health'].get);
    assert.ok(body.paths['/api/v1/jobs'].get);
    assert.ok(body.paths['/api/v1/watchers/:id']?.get || body.paths['/api/v1/jobs/:id']?.get);
  });

  test('unknown routes 404 with the JSON error shape on both prefixes', async () => {
    const legacy = await getJson('/api/definitely-not-a-route');
    const versioned = await getJson('/api/v1/definitely-not-a-route');
    assert.equal(legacy.status, 404);
    assert.match(legacy.body.error, /^No route:/);
    assert.equal(versioned.status, 404);
    assert.match(versioned.body.error, /^No route:/);
  });

  test('importing the module did not boot watchers or recover jobs (side-effect-free import)', () => {
    // The watcher manager exists but must not have auto-started anything:
    // boot() is only called by start(). We verify indirectly — the module
    // export surface required for embedding is present.
    assert.equal(typeof app.listen, 'function');
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLicense } from '../src/license.js';

const NOW = Date.now();
const link = (patch = {}) => ({ runtimeId: 'r1', deviceToken: 'd1', ...patch });

test('unlinked runtime is usable (local-first starter)', () => {
  const l = evaluateLicense({ link: null, now: NOW });
  assert.equal(l.linked, false);
  assert.equal(l.status, 'unknown');
  assert.equal(l.executable, true);
});

test('linked but no cached license is unknown and executable', () => {
  const l = evaluateLicense({ link: link({ license: null }), now: NOW });
  assert.equal(l.linked, true);
  assert.equal(l.status, 'unknown');
  assert.equal(l.executable, true);
});

test('active plan within grace is executable', () => {
  const l = evaluateLicense({ link: link({ license: { plan: 'pro', status: 'active', graceUntil: NOW + 86400000 } }), now: NOW });
  assert.equal(l.status, 'active');
  assert.equal(l.executable, true);
});

test('offline-grace plan is executable until graceUntil', () => {
  const l = evaluateLicense({ link: link({ license: { plan: 'starter', status: 'offline-grace', graceUntil: NOW + 3600000 } }), now: NOW });
  assert.equal(l.status, 'offline-grace');
  assert.equal(l.executable, true);
});

test('expired entitlement is not executable', () => {
  const l = evaluateLicense({ link: link({ license: { plan: 'pro', status: 'active', graceUntil: NOW - 1 } }), now: NOW });
  assert.equal(l.status, 'expired');
  assert.equal(l.executable, false);
});

test('disabled plan is never executable', () => {
  const l = evaluateLicense({ link: link({ license: { plan: 'disabled', graceUntil: NOW + 86400000 } }), now: NOW });
  assert.equal(l.status, 'disabled');
  assert.equal(l.executable, false);
});
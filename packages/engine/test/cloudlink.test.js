import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { readCloudLink, writeCloudLink, clearCloudLink, cloudLinkPath } from '../src/cloudlink.js';

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cloudlink-'));
});
test.afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cloud link file round-trips under the given root', () => {
  assert.equal(readCloudLink(dir), null);
  writeCloudLink({ cloudUrl: 'https://terraflow.app', runtimeId: 'r1', deviceToken: 'tok' }, dir);
  const link = readCloudLink(dir);
  assert.equal(link.runtimeId, 'r1');
  assert.equal(link.cloudUrl, 'https://terraflow.app');
  assert.ok(link.updatedAt);
  assert.ok(fs.existsSync(cloudLinkPath(dir)));
  clearCloudLink(dir);
  assert.equal(readCloudLink(dir), null);
});

test('corrupt cloud link file reads as null', () => {
  fs.mkdirSync(path.join(dir, 'output'), { recursive: true });
  fs.writeFileSync(cloudLinkPath(dir), 'not json', 'utf8');
  assert.equal(readCloudLink(dir), null);
});
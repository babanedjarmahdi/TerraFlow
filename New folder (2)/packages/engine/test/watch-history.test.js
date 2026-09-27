// History must explain misleading entries: "completed" + 0/0 records/files
// when the source folder had no .kmz, or when the best-effort Excel fill was
// skipped (wrong sheet name / locked file) — the UI would otherwise show a
// green check and an empty workbook with no clue why.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { composeWatchHistoryNote, reconcileWatcherHistoryNotes } from '../src/watch.js';
import {
  createWatcher, getWatcher, pushWatcherHistory, clearWatcherHistory,
  applyHistoryNotes, invalidateWatchersStore,
} from '../src/watchers.js';
import { createJob, updateJob, getJob, invalidateJobsStore } from '../src/jobs.js';

describe('composeWatchHistoryNote', () => {
  test('null job or clean success → no note', () => {
    assert.equal(composeWatchHistoryNote(null, 'completed'), null);
    assert.equal(composeWatchHistoryNote({ recordsCreated: 10, processedFiles: 8, kmzScanned: 8 }, 'completed'), null);
  });

  test('completed with 0 records and 0 kmz scanned → says folder empty', () => {
    const note = composeWatchHistoryNote({ recordsCreated: 0, processedFiles: 0, kmzScanned: 0 }, 'completed');
    assert.match(note, /No \.kmz files found/);
  });

  test('completed with 0 records but files scanned → reports scan count', () => {
    const note = composeWatchHistoryNote({ recordsCreated: 0, processedFiles: 0, kmzScanned: 5 }, 'completed');
    assert.match(note, /5 \.kmz scanned, 0 properties/);
  });

  test('fill skipped is always surfaced, even with records > 0', () => {
    const note = composeWatchHistoryNote(
      { recordsCreated: 470, processedFiles: 443, kmzScanned: 443, fillSkipped: true, fillError: "العقارات sheet not found" },
      'completed'
    );
    assert.match(note, /Excel write skipped/);
    assert.match(note, /العقارات sheet not found/);
  });

  test('failed job includes the first line of the job error', () => {
    const note = composeWatchHistoryNote({ recordsCreated: 0, error: 'boom\nstack…' }, 'failed');
    assert.match(note, /boom/);
    assert.doesNotMatch(note, /stack/);
  });

  test('combined: empty folder + skipped fill → both clauses', () => {
    const note = composeWatchHistoryNote(
      { recordsCreated: 0, processedFiles: 0, kmzScanned: 0, fillSkipped: true, fillError: 'sheet not found' },
      'completed'
    );
    assert.match(note, /No \.kmz files found/);
    assert.match(note, /Excel write skipped/);
  });

  test('log fallback: recovers kmz count + fill skip when structured fields are missing', () => {
    const note = composeWatchHistoryNote({
      recordsCreated: 0,
      processedFiles: 0,
      log: [
        { level: 'info', message: 'Total KMZ scanned: 0' },
        { level: 'error', message: 'Origin Excel write SKIPPED (العقارات sheet not found in test.xlsx). Database is already updated; close test.xlsx and re-run.' },
      ],
    }, 'completed');
    assert.match(note, /No \.kmz files found/);
    assert.match(note, /Excel write skipped/);
    assert.match(note, /العقارات sheet not found in test\.xlsx/);
  });

  test('log fallback: clean job log with records → no note', () => {
    const note = composeWatchHistoryNote({
      recordsCreated: 470,
      processedFiles: 443,
      log: [
        { level: 'info', message: 'Total KMZ scanned: 481' },
        { level: 'info', message: 'Done. Total rows in DB: 470' },
      ],
    }, 'completed');
    assert.equal(note, null);
  });
});

describe('pushWatcherHistory note field', () => {
  test('persists note on the history entry and clears with clearWatcherHistory', () => {
    invalidateWatchersStore();
    const w = createWatcher({ name: 'note-test', path: 'C:\\nowhere' });
    pushWatcherHistory(w.id, {
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      jobId: 99,
      status: 'completed',
      reason: 'manual',
      records: 0,
      files: 0,
      note: 'No .kmz files found in source folder',
    });
    const reloaded = getWatcher(w.id);
    assert.equal(reloaded.history.length, 1);
    assert.equal(reloaded.history[0].note, 'No .kmz files found in source folder');
    // Older entries without note default to null (backward compatible).
    clearWatcherHistory(w.id);
    pushWatcherHistory(w.id, {
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      jobId: 100,
      status: 'completed',
      reason: 'manual',
      records: 1,
      files: 1,
    });
    assert.equal(getWatcher(w.id).history[0].note, null);
    clearWatcherHistory(w.id);
    invalidateWatchersStore();
  });
});

describe('boot self-heal (reconcileWatcherHistoryNotes)', () => {
  test('fills missing notes from the job log; never overwrites an existing note', () => {
    invalidateWatchersStore();
    invalidateJobsStore();
    const job = createJob({ workflowType: 'watch-sync', watcherId: 999, steps: ['extract'] });
    updateJob(job.id, {
      status: 'completed',
      recordsCreated: 0,
      processedFiles: 0,
      log: [
        { level: 'info', message: 'Total KMZ scanned: 0', ts: new Date().toISOString() },
        { level: 'error', message: 'Origin Excel write SKIPPED (sheet X missing). Database is already updated.', ts: new Date().toISOString() },
      ],
    });
    const w = createWatcher({ name: 'self-heal', path: 'C:\\nowhere' });
    pushWatcherHistory(w.id, {
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      jobId: job.id,
      status: 'completed',
      reason: 'manual',
      records: 0,
      files: 0,
      // note intentionally omitted → null
    });
    pushWatcherHistory(w.id, {
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      jobId: job.id,
      status: 'completed',
      reason: 'manual',
      records: 0,
      files: 0,
      note: 'keep me',
    });

    const healed = reconcileWatcherHistoryNotes();
    assert.ok(healed >= 1, 'should heal at least the note-less row');

    const hist = getWatcher(w.id).history;
    const bare = hist.find((h) => h.note !== 'keep me' && h.jobId === job.id);
    // one row healed, one preserved
    const keep = hist.filter((h) => h.note === 'keep me');
    assert.equal(keep.length, 1);
    // find the row that started with no note (first pushed)
    const first = hist[0];
    assert.match(first.note || '', /No \.kmz files found/);
    assert.match(first.note || '', /Excel write skipped/);
    assert.equal(hist.filter((h) => h.note === 'keep me').length, 1);

    // idempotent: second pass heals nothing new
    const again = reconcileWatcherHistoryNotes();
    assert.equal(again, 0);
    assert.equal(getWatcher(w.id).history[0].note, first.note);

    clearWatcherHistory(w.id);
    invalidateWatchersStore();
    invalidateJobsStore();
  });

  test('applyHistoryNotes is a no-op when resolveNote returns null', () => {
    invalidateWatchersStore();
    const w = createWatcher({ name: 'noop', path: 'C:\\nowhere' });
    pushWatcherHistory(w.id, {
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      jobId: 1,
      status: 'completed',
      reason: 'manual',
      records: 10,
      files: 10,
    });
    const n = applyHistoryNotes(() => null);
    assert.equal(n, 0);
    assert.equal(getWatcher(w.id).history[0].note, null);
    clearWatcherHistory(w.id);
    invalidateWatchersStore();
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { auditPatches } from '../src/audit.js';

const patch = (issue, pkg = 'drupal/example_widget') => ({ package: pkg, description: `Issue ${issue}`, source: 'patches/widget.patch' });
const fixed = () => Response.json({ type: 'project_issue', title: 'Widget fix', field_issue_status: '2', changed: '1735689600' });

test('fixed notes depend on each package lock time, including equality and missing times', async () => {
  const locked = new Map([
    ['drupal/example_widget', { version: '2.0.0', time: '2025-06-01T00:00:00Z' }],
    ['drupal/example_panel', { version: '1.0.0', time: '2025-01-01T00:00:00Z' }],
    ['drupal/example_field', { version: '1.0.0', time: '2024-01-01T00:00:00Z' }],
    ['drupal/example_view', { version: 'dev-main', time: 'invalid' }],
  ]);
  const report = await auditPatches([...locked.keys(), 'drupal/example_missing'].map((pkg) => patch(3123456, pkg)), locked, { fetch: fixed });
  assert.equal(report.patches[0].note, 'probably included in the locked release; try removing the patch');
  assert.equal(report.patches[0].lockedVersion, '2.0.0');
  for (const item of report.patches.slice(1)) {
    assert.equal(item.note, 'fixed upstream; remove the patch once you update past the fix');
  }
  assert.equal(report.patches.at(-1).lockedVersion, null);
  assert.deepEqual(report.summary, { fixed: 5, closed: 0, open: 0, unknown: 0, local: 0, total: 5 });
});

test('looks up each issue once and limits concurrent requests', async () => {
  let active = 0;
  let maximum = 0;
  const calls = [];
  const report = await auditPatches([3123456, 3123457, 3123456, 3123458, 3123459].map((id) => patch(id)), new Map(), {
    concurrency: 2,
    fetch: async (url) => {
      calls.push(url);
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return fixed();
    },
  });
  assert.equal(calls.length, 4);
  assert.equal(maximum, 2);
  assert.deepEqual(report.patches.map((item) => item.issue), [3123456, 3123457, 3123456, 3123458, 3123459]);
});

test('de-duplicates failures and distinguishes local from remote unknown patches', async () => {
  let calls = 0;
  const report = await auditPatches([
    patch(3123456), patch(3123456),
    { package: 'drupal/example_widget', description: 'Local fix', source: 'patches/widget.patch' },
    { package: 'drupal/example_widget', description: 'Remote fix', source: 'https://example.com/widget.patch' },
  ], new Map(), { fetch: async () => { calls++; return new Response('', { status: 404 }); } });
  assert.equal(calls, 1);
  assert.deepEqual(report.patches.map((item) => item.classification), ['unknown', 'unknown', 'local', 'unknown']);
  assert.deepEqual(report.summary, { fixed: 0, closed: 0, open: 0, unknown: 3, local: 1, total: 4 });
});

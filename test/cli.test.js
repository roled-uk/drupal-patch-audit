import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runCli } from '../src/cli.js';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}/`, import.meta.url));

async function invoke(args, options = {}) {
  let output = '';
  let error = '';
  const code = await runCli(args, {
    ...options,
    stdout: { write: (text) => { output += text; } },
    stderr: { write: (text) => { error += text; } },
  });
  return { code, output, error };
}

async function fakeServer(t) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/drupal/node/3123456.json') {
      res.end(JSON.stringify({ new_url: 'https://git.drupalcode.org/project/example_widget/-/work_items/3123456' }));
    } else if (req.url === '/gitlab/projects/project%2Fexample_widget/issues/3123456') {
      res.end(JSON.stringify({ title: 'Fixed widget', state: 'closed', labels: ['state::fixed', 'v2.x-dev'],
        closed_at: '2025-01-01T00:00:00Z', updated_at: '2025-02-01T00:00:00Z',
        web_url: 'https://git.drupalcode.org/project/example_widget/-/issues/3123456' }));
    } else if (req.url === '/drupal/node/3123457.json' || req.url === '/drupal/node/3123458.json') {
      res.end(JSON.stringify({ type: 'project_issue', title: 'Widget issue',
        field_issue_status: req.url.includes('3123457') ? '3' : '8', changed: '1735689600' }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { requests, drupalBaseUrl: `${base}/drupal`, gitlabBaseUrl: `${base}/gitlab` };
}

test('CLI text groups classifications, gives notes and summary against a local server', async (t) => {
  const server = await fakeServer(t);
  const result = await invoke([fixture('cli')], server);
  assert.equal(result.code, 0);
  assert.equal(result.error, '');
  assert.match(result.output, /Fixed:\n  drupal\/example_widget - Fixed widget #3123456/);
  assert.match(result.output, /#3123458 \| Needs review/);
  assert.match(result.output, /probably included in the locked release; try removing the patch/);
  assert.match(result.output, /closed without a fix; review whether the patch is still needed/);
  assert.match(result.output, /HTTP 404/);
  const headings = ['Fixed:', 'Closed:', 'Open:', 'Unknown:', 'Local:'];
  for (let index = 1; index < headings.length; index++) {
    assert.ok(result.output.indexOf(headings[index]) > result.output.indexOf(headings[index - 1]));
  }
  assert.match(result.output, /5 patches: 1 fixed, 1 closed, 1 open, 1 unknown, 1 local\.\n$/);
  assert.equal(server.requests.length, 5);
});

test('CLI JSON preserves the schema, metadata and migrated web URL', async (t) => {
  const server = await fakeServer(t);
  const result = await invoke([fixture('cli'), '--json', '--concurrency', '2', '--timeout', '1000'], server);
  assert.equal(result.code, 0);
  const report = JSON.parse(result.output);
  assert.deepEqual(report.summary, { fixed: 1, closed: 1, open: 1, unknown: 1, local: 1, total: 5 });
  assert.deepEqual(Object.keys(report.patches[0]).sort(), [
    'package', 'description', 'source', 'issue', 'issueUrl', 'title', 'status', 'classification', 'note', 'lockedVersion',
  ].sort());
  const fixed = report.patches.find((patch) => patch.classification === 'fixed');
  assert.equal(fixed.issue, 3123456);
  assert.equal(fixed.title, 'Fixed widget');
  assert.equal(fixed.lockedVersion, '2.0.0');
  assert.equal(fixed.issueUrl, 'https://git.drupalcode.org/project/example_widget/-/issues/3123456');
  const local = report.patches.find((patch) => patch.classification === 'local');
  assert.equal(local.issue, null);
  assert.equal(local.issueUrl, null);
});

test('CLI Markdown gives a table, escapes cells and links issues', async (t) => {
  const result = await invoke([fixture('cli'), '--markdown'], await fakeServer(t));
  assert.equal(result.code, 0);
  assert.match(result.output, /^\| Classification \| Package \| Description \| Issue \| Status \| Note \|/);
  assert.ok(result.output.includes('Open \\| widget #3123458'));
  assert.ok(result.output.includes('[#3123458](https://www.drupal.org/i/3123458)'));
  assert.match(result.output, /\| fixed \| drupal\/example_widget/);
  assert.match(result.output, /5 patches: 1 fixed, 1 closed, 1 open, 1 unknown, 1 local/);
});

test('CLI fail-on thresholds give exit 1 only for the selected classifications', async (t) => {
  const server = await fakeServer(t);
  for (const threshold of ['fixed', 'closed', 'any', 'none']) {
    const result = await invoke([fixture('cli'), '--fail-on', threshold], server);
    assert.equal(result.code, threshold === 'none' ? 0 : 1);
  }
  const fixedOnly = fixture('v1');
  assert.equal((await invoke([fixedOnly, '--fail-on', 'closed'], server)).code, 0);
  const noFixed = { fetch: async () => Response.json({ type: 'project_issue', field_issue_status: '8' }) };
  assert.equal((await invoke([fixedOnly, '--fail-on', 'any'], noFixed)).code, 0);
});

test('CLI defaults to cwd and handles empty reports in each format', async () => {
  for (const args of [[], ['--markdown'], ['--json']]) {
    const result = await invoke(args, { cwd: fixture('empty') });
    assert.equal(result.code, 0);
    assert.equal(result.error, '');
    if (args.includes('--json')) {
      assert.deepEqual(JSON.parse(result.output), {
        patches: [], summary: { fixed: 0, closed: 0, open: 0, unknown: 0, local: 0, total: 0 },
      });
    } else {
      assert.equal(result.output, 'No patches found.\n');
    }
  }
});

test('CLI rejects usage errors without fetching', async () => {
  const invalid = [
    ['--unknown'], ['--fail-on'], ['--fail-on', 'open'], ['--concurrency', '0'],
    ['--concurrency', '1.5'], ['--concurrency', '-1'], ['--timeout', 'abc'],
    ['--timeout', '0'], ['--timeout', '2147483648'], ['--timeout'],
    ['--json', '--markdown'], ['one', 'two'],
  ];
  for (const args of invalid) {
    const result = await invoke(args, { fetch: () => assert.fail('Unexpected fetch') });
    assert.equal(result.code, 2, args.join(' '));
    assert.match(result.error, /^Error:/);
    assert.equal(result.output, '');
  }
});

test('CLI reports missing or invalid input and leaves no temporary files', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'drupal-patch-audit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const missing = await invoke([directory]);
  assert.equal(missing.code, 2);
  assert.match(missing.error, /Cannot read composer.json \(ENOENT\)/);
  await writeFile(join(directory, 'composer.json'), '{');
  const invalid = await invoke([directory]);
  assert.equal(invalid.code, 2);
  assert.equal(invalid.error, 'Error: Invalid JSON in composer.json.\n');
  await writeFile(join(directory, 'composer.json'), JSON.stringify({ extra: { 'patches-file': 'missing.json' } }));
  assert.equal((await invoke([directory])).code, 2);
  await writeFile(join(directory, 'composer.json'), '{}');
  await writeFile(join(directory, 'patches.json'), '{');
  assert.match((await invoke([directory])).error, /Invalid JSON in patches.json/);
  await rm(join(directory, 'patches.json'));
  await writeFile(join(directory, 'composer.lock'), '{');
  assert.match((await invoke([directory])).error, /Invalid JSON in composer.lock/);
  await rm(join(directory, 'composer.lock'));
  await mkdir(join(directory, '-project'));
  await writeFile(join(directory, '-project', 'composer.json'), '{}');
  assert.equal((await invoke(['--', '-project'], { cwd: directory })).code, 0);
});

test('executable entry point provides help and version without a project', () => {
  const bin = fileURLToPath(new URL('../bin/drupal-patch-audit.js', import.meta.url));
  for (const flag of ['--help', '--version']) {
    const result = spawnSync(process.execPath, [bin, flag], { encoding: 'utf8', cwd: fixture('empty') });
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, flag === '--help' ? /Usage: drupal-patch-audit/ : /^1\.0\.0\n$/);
  }
});

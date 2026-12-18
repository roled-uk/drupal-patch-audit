import test from 'node:test';
import assert from 'node:assert/strict';
import { mapDrupal, mapGitlab, lookupIssue } from '../src/lookup.js';

const issue = (code) => ({ type: 'project_issue', title: 'Widget fix', field_issue_status: String(code), changed: '1735689600' });

test('maps every documented Drupal.org status', () => {
  const cases = [
    [1, 'open', 'Active'], [2, 'fixed', 'Fixed'], [3, 'closed', 'Closed (duplicate)'],
    [4, 'open', 'Postponed'], [5, 'closed', "Closed (won't fix)"],
    [6, 'closed', 'Closed (works as designed)'], [7, 'fixed', 'Closed (fixed)'],
    [8, 'open', 'Needs review'], [13, 'open', 'Needs work'],
    [14, 'open', 'Reviewed & tested by the community'], [15, 'open', 'Patch (to be ported)'],
    [16, 'open', 'Postponed (maintainer needs more info)'],
    [17, 'closed', 'Closed (outdated)'], [18, 'closed', 'Closed (cannot reproduce)'],
  ];
  for (const [code, classification, status] of cases) {
    const mapped = mapDrupal(issue(code), 3123456);
    assert.equal(mapped.classification, classification);
    assert.equal(mapped.status, status);
    assert.equal(mapped.changed, Date.parse('2025-01-01T00:00:00Z'));
    assert.equal(mapped.issueUrl, 'https://www.drupal.org/i/3123456');
  }
  assert.throws(() => mapDrupal({ type: 'page' }, 3123456), /not a project issue/);
  assert.throws(() => mapDrupal(issue(99), 3123456), /unrecognised/);
});

test('maps GitLab states, fix rules, reasons and timestamps', () => {
  const base = { title: 'Widget fix', state: 'opened', labels: [], updated_at: '2025-01-01T00:00:00Z' };
  for (const [label, status] of [['rtbc', 'Reviewed & tested by the community'], ['needsWork', 'Needs work'],
    ['needsReview', 'Needs review'], ['active', 'Active'], ['customState', 'Custom State']]) {
    const mapped = mapGitlab({ ...base, labels: [`state::${label}`, 'v7.x-2.x-dev'] }, 'https://example.com/issue');
    assert.equal(mapped.classification, 'open');
    assert.equal(mapped.status, status);
  }
  for (const labels of [[], ['why::fixed'], ['state::fixed', 'why::duplicate']]) {
    assert.equal(mapGitlab({ ...base, state: 'closed', labels }).classification, 'fixed');
  }
  assert.equal(mapGitlab({ ...base, labels: ['state::fixed'] }).classification, 'fixed');
  for (const [reason, readable] of [['duplicate', 'duplicate'], ['wontFix', "won't fix"],
    ['worksAsDesigned', 'works as designed'], ['outdated', 'outdated'], ['cannotReproduce', 'cannot reproduce'],
    ['customReason', 'Custom Reason']]) {
    const mapped = mapGitlab({ ...base, state: 'closed', labels: [`why::${reason}`] });
    assert.equal(mapped.classification, 'closed');
    assert.equal(mapped.status, `Closed (${readable})`);
  }
  assert.equal(mapGitlab({ ...base, state: 'closed', labels: ['why::fixed', 'why::duplicate'] }).classification, 'closed');
  const mapped = mapGitlab({ ...base, state: 'closed', closed_at: '2025-02-01T00:00:00Z', web_url: 'https://example.com/issue' });
  assert.equal(mapped.changed, Date.parse('2025-02-01T00:00:00Z'));
  assert.equal(mapped.issueUrl, 'https://example.com/issue');
});

test('follows migrated new_url using the GitLab project API', async () => {
  const requests = [];
  const migratedUrl = 'https://git.drupalcode.org/project/example_widget/-/work_items/3123456';
  const result = await lookupIssue(3123456, {
    drupalBaseUrl: 'https://example.com/drupal', gitlabBaseUrl: 'https://example.com/gitlab',
    fetch: async (url) => {
      requests.push(url);
      return Response.json(requests.length === 1 ? { new_url: migratedUrl } : {
        state: 'closed', title: 'Migrated widget', labels: ['state::fixed'],
        closed_at: '2025-01-01T00:00:00Z', web_url: migratedUrl,
      });
    },
  });
  assert.deepEqual(requests, [
    'https://example.com/drupal/node/3123456.json',
    'https://example.com/gitlab/projects/project%2Fexample_widget/issues/3123456',
  ]);
  assert.equal(result.classification, 'fixed');
  assert.equal(result.issueUrl, migratedUrl);
  assert.equal(result.title, 'Migrated widget');
});

test('reports HTTP, invalid JSON, invalid issue, migration and network failures', async () => {
  for (const [fetch, expected] of [
    [async () => new Response('', { status: 404 }), /HTTP 404/],
    [async () => new Response('invalid'), /invalid JSON/],
    [async () => Response.json({ type: 'page' }), /not a project issue/],
    [async () => Response.json({ new_url: 'https://example.com/issue' }), /unrecognised migrated/],
    [async () => { throw new TypeError('fetch failed'); }, /network request failed/],
  ]) {
    const result = await lookupIssue(3123456, { fetch });
    assert.equal(result.classification, 'unknown');
    assert.match(result.note, expected);
  }
});

test('times out a lookup, including a stalled migrated request', async () => {
  let calls = 0;
  const result = await lookupIssue(3123456, { timeout: 20, fetch: async (url, { signal }) => {
    calls++;
    if (calls === 1) return Response.json({ new_url: 'https://git.drupalcode.org/project/example_widget/-/issues/3123456' });
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } });
  assert.equal(calls, 2);
  assert.equal(result.classification, 'unknown');
  assert.match(result.note, /timeout after 20 ms/);
});

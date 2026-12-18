import { findIssue, isLocal } from './issues.js';
import { lookupIssue } from './lookup.js';

export const classifications = ['fixed', 'closed', 'open', 'unknown', 'local'];

export async function auditPatches(patches, locked = new Map(), options = {}) {
  const concurrency = options.concurrency ?? 4;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Invalid concurrency.');
  const issues = patches.map((patch) => findIssue(patch.description, patch.source));
  const queue = [...new Set(issues.filter((issue) => issue !== null))];
  const results = new Map();
  let next = 0;
  async function worker() {
    while (next < queue.length) {
      const issue = queue[next++];
      results.set(issue, await lookupIssue(issue, options));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  const audited = patches.map((patch, index) => {
    const issue = issues[index];
    const release = locked.get(patch.package);
    const result = issue === null ? {
      issueUrl: null, title: null, status: isLocal(patch.source) ? 'Local' : 'Unknown',
      classification: isLocal(patch.source) ? 'local' : 'unknown',
      note: isLocal(patch.source) ? 'local patch file; no issue reference found' : 'no Drupal.org issue number found',
    } : results.get(issue);
    let note = result.note;
    if (result.classification === 'fixed') {
      note = Date.parse(release?.time) > result.changed
        ? 'probably included in the locked release; try removing the patch'
        : 'fixed upstream; remove the patch once you update past the fix';
    } else if (result.classification === 'closed') {
      note = 'closed without a fix; review whether the patch is still needed';
    } else if (result.classification === 'open') {
      note = 'issue remains open';
    }
    return {
      ...patch, issue, issueUrl: result.issueUrl, title: result.title, status: result.status,
      classification: result.classification, note, lockedVersion: release?.version ?? null,
    };
  });
  const summary = Object.fromEntries(classifications.map((classification) => [classification, 0]));
  for (const patch of audited) summary[patch.classification]++;
  summary.total = audited.length;
  return { patches: audited, summary };
}

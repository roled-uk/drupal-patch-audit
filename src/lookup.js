const drupalStatuses = {
  1: 'Active', 2: 'Fixed', 3: 'Closed (duplicate)', 4: 'Postponed',
  5: "Closed (won't fix)", 6: 'Closed (works as designed)', 7: 'Closed (fixed)',
  8: 'Needs review', 13: 'Needs work', 14: 'Reviewed & tested by the community',
  15: 'Patch (to be ported)', 16: 'Postponed (maintainer needs more info)',
  17: 'Closed (outdated)', 18: 'Closed (cannot reproduce)',
};
const fixedCodes = new Set(['2', '7']);
const closedCodes = new Set(['3', '5', '6', '17', '18']);
const gitlabStates = {
  active: 'Active', fixed: 'Fixed', closed: 'Closed', postponed: 'Postponed',
  needsReview: 'Needs review', needsWork: 'Needs work', rtbc: 'Reviewed & tested by the community',
  patch: 'Patch (to be ported)', needsInfo: 'Postponed (maintainer needs more info)',
};
const gitlabReasons = {
  duplicate: 'duplicate', wontFix: "won't fix", worksAsDesigned: 'works as designed',
  outdated: 'outdated', cannotReproduce: 'cannot reproduce', fixed: 'fixed',
};

export function mapDrupal(data, issue) {
  if (data?.type !== 'project_issue') throw new Error('response is not a project issue');
  const code = String(data.field_issue_status);
  if (!drupalStatuses[code]) throw new Error('unrecognised Drupal.org issue status');
  return {
    issueUrl: `https://www.drupal.org/i/${issue}`,
    title: data.title ?? null,
    status: drupalStatuses[code],
    classification: fixedCodes.has(code) ? 'fixed' : closedCodes.has(code) ? 'closed' : 'open',
    changed: Number(data.changed) * 1000,
  };
}

function readable(value) {
  const words = value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function mapGitlab(data, fallbackUrl) {
  if (!data || !['opened', 'closed'].includes(data.state) || !Array.isArray(data.labels)) {
    throw new Error('invalid GitLab issue response');
  }
  const states = data.labels.filter((label) => label.startsWith('state::')).map((label) => label.slice(7));
  const reasons = data.labels.filter((label) => label.startsWith('why::')).map((label) => label.slice(5));
  const fixed = states.includes('fixed')
    || (data.state === 'closed' && (reasons.length === 0 || reasons.every((reason) => reason === 'fixed')));
  const classification = fixed ? 'fixed' : data.state === 'closed' ? 'closed' : 'open';
  let status = fixed ? 'Fixed' : data.state === 'closed' ? 'Closed' : 'Open';
  if (classification === 'closed' && reasons.length) {
    status += ` (${reasons.map((reason) => gitlabReasons[reason] ?? readable(reason)).join(', ')})`;
  } else if (classification === 'open' && states.length) {
    status = gitlabStates[states[0]] ?? readable(states[0]);
  }
  return {
    issueUrl: data.web_url ?? fallbackUrl, title: data.title ?? null, status, classification,
    changed: Date.parse(data.closed_at || data.updated_at),
  };
}

export async function lookupIssue(issue, {
  fetch: fetcher = globalThis.fetch,
  drupalBaseUrl = 'https://www.drupal.org/api-d7',
  gitlabBaseUrl = 'https://git.drupalcode.org/api/v4',
  timeout = 20000,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  async function get(url) {
    const response = await fetcher(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    try {
      return await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new Error('invalid JSON response');
    }
  }
  let issueUrl = `https://www.drupal.org/i/${issue}`;
  try {
    const data = await get(`${drupalBaseUrl.replace(/\/$/, '')}/node/${issue}.json`);
    if (!data?.new_url) return mapDrupal(data, issue);
    const migrated = new URL(data.new_url);
    const match = migrated.pathname.match(/^\/project\/([^/]+)\/-\/(?:work_items|issues)\/(\d{6,8})\/?$/);
    if (migrated.protocol !== 'https:' || migrated.hostname !== 'git.drupalcode.org' || !match) {
      throw new Error('unrecognised migrated issue URL');
    }
    issueUrl = migrated.href;
    const project = encodeURIComponent(`project/${decodeURIComponent(match[1])}`);
    const gitlab = await get(`${gitlabBaseUrl.replace(/\/$/, '')}/projects/${project}/issues/${match[2]}`);
    return mapGitlab(gitlab, issueUrl);
  } catch (error) {
    const reason = controller.signal.aborted ? `timeout after ${timeout} ms`
      : /^HTTP \d+$/.test(error.message) || /^(invalid |unrecognised |response is )/.test(error.message)
        ? error.message : 'network request failed';
    return { issueUrl, title: null, status: 'Unknown', classification: 'unknown', note: `lookup failed: ${reason}` };
  } finally {
    clearTimeout(timer);
  }
}

const issueUrl = /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?drupal\.org\/(?:project\/[^\s/]+\/issues|node|i)\/(\d{6,8})(?!\d)|(?<![\w.-])(?:https?:\/\/)?git\.drupalcode\.org\/project\/[^\s/]+\/-\/(?:work_items|issues)\/(\d{6,8})(?!\d)/i;

export function findIssue(description, source) {
  for (const text of [description, source]) {
    const match = text.match(issueUrl);
    if (match) return Number(match[1] ?? match[2]);
  }
  try {
    const url = new URL(source);
    if (['drupal.org', 'www.drupal.org'].includes(url.hostname)
      && url.pathname.startsWith('/files/issues/')) {
      const filename = decodeURIComponent(url.pathname.split('/').at(-1));
      const match = filename.match(/(?:^|\D)(\d{6,8})-\d+\.(?:patch|diff)$/i)
        ?? filename.match(/(?:^|\D)(\d{7})(?!\d)/);
      if (match) return Number(match[1]);
    }
  } catch {
    // Local paths are valid patch sources, but are not URLs.
  }
  const fallback = description.match(/(?:#\s*|\bissue\s+)(\d{6,8})(?!\d)/i);
  return fallback ? Number(fallback[1]) : null;
}

export function isLocal(source) {
  return !/^(?:[a-z][a-z\d+.-]*:\/\/|\/\/)/i.test(source);
}

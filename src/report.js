import { classifications } from './audit.js';

function summaryLine(summary) {
  return `${summary.total} ${summary.total === 1 ? 'patch' : 'patches'}: ${classifications.map((key) => `${summary[key]} ${key}`).join(', ')}.`;
}

function oneLine(value) {
  return String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
}

function markdown(value) {
  return oneLine(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/([\\|])/g, '\\$1');
}

export function formatReport(report, format = 'text') {
  if (format === 'json') return `${JSON.stringify(report, null, 2)}\n`;
  if (!report.patches.length) return 'No patches found.\n';
  const sorted = classifications.flatMap((key) => report.patches.filter((patch) => patch.classification === key));
  if (format === 'markdown') {
    const lines = [
      '| Classification | Package | Description | Issue | Status | Note |',
      '| --- | --- | --- | --- | --- | --- |',
    ];
    for (const patch of sorted) {
      const issue = patch.issue === null ? '-' : patch.issueUrl
        ? `[#${patch.issue}](${encodeURI(patch.issueUrl).replace(/[()|]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)})`
        : `#${patch.issue}`;
      lines.push(`| ${markdown(patch.classification)} | ${markdown(patch.package)} | ${markdown(patch.description)} | ${issue} | ${markdown(patch.status)} | ${markdown(patch.note)} |`);
    }
    return `${lines.join('\n')}\n\n${summaryLine(report.summary)}\n`;
  }
  const lines = [];
  for (const key of classifications) {
    const group = sorted.filter((patch) => patch.classification === key);
    if (!group.length) continue;
    lines.push(`${key.charAt(0).toUpperCase() + key.slice(1)}:`);
    for (const patch of group) {
      lines.push(`  ${oneLine(patch.package)} - ${oneLine(patch.description)}`,
        `    ${patch.issue === null ? 'No issue' : `#${patch.issue}`} | ${oneLine(patch.status)} | ${oneLine(patch.note)}`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n${summaryLine(report.summary)}\n`;
}

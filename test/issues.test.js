import test from 'node:test';
import assert from 'node:assert/strict';
import { findIssue, isLocal } from '../src/issues.js';

test('extracts each issue URL form from the description or source', () => {
  const urls = [
    'https://www.drupal.org/project/example_widget/issues/3123456',
    'https://drupal.org/node/3123456',
    'https://www.drupal.org/i/3123456',
    'https://git.drupalcode.org/project/example_widget/-/work_items/3123456',
    'https://git.drupalcode.org/project/example_widget/-/issues/3123456',
  ];
  for (const url of urls) {
    assert.equal(findIssue('Widget fix', url), 3123456);
    assert.equal(findIssue(`See ${url}#comment-1`, 'patches/widget.patch'), 3123456);
  }
  assert.equal(findIssue('', 'https://www.drupal.org/i/123456'), 123456);
  assert.equal(findIssue('', 'https://www.drupal.org/i/12345678'), 12345678);
  assert.equal(findIssue('', 'https://www.drupal.org/i/123456789'), null);
});

test('extracts conventional patch filenames and the seven digit fallback', () => {
  for (const filename of ['widget-3123456-12.patch', '3123456-12.patch', 'widget-3123456-12.diff',
    'widget-123456-1.patch', 'widget-12345678-2.patch']) {
    const expected = Number(filename.match(/\d{6,8}/)[0]);
    assert.equal(findIssue('', `https://www.drupal.org/files/issues/2025-01-01/${filename}?download=1`), expected);
  }
  assert.equal(findIssue('', 'https://drupal.org/files/issues/widget-3123456-update.patch'), 3123456);
  assert.equal(findIssue('', 'https://drupal.org/files/issues/1234567-widget-3123456-12.patch'), 3123456);
  assert.equal(findIssue('', 'https://example.com/widget-3123456-12.patch'), null);
  assert.equal(findIssue('', 'https://drupal.org/files/issues/widget-123456789-2.patch'), null);
});

test('uses description fallback and preserves issue detection precedence', () => {
  assert.equal(findIssue('Fix #3123456', 'patches/widget.patch'), 3123456);
  assert.equal(findIssue('Issue 3123456: widget', 'https://example.com/widget.patch'), 3123456);
  assert.equal(findIssue('#3123456', 'https://www.drupal.org/i/3123457'), 3123457);
  assert.equal(findIssue('#3123456', 'https://drupal.org/files/issues/3123457-2.patch'), 3123457);
  assert.equal(findIssue('https://www.drupal.org/i/3123456', 'https://www.drupal.org/i/3123457'), 3123456);
  assert.equal(findIssue('Fix #312345678', 'patches/widget.patch'), null);
});

test('merge request numbers are not issue numbers; local files need references', () => {
  const mr = 'https://git.drupalcode.org/project/example_widget/-/merge_requests/3123456.diff';
  assert.equal(findIssue('Widget fix', mr), null);
  assert.equal(isLocal(mr), false);
  assert.equal(findIssue('Issue 3123457', mr), 3123457);
  assert.equal(findIssue('Local widget', 'patches/3123456-12.patch'), null);
  assert.equal(isLocal('patches/widget.patch'), true);
  assert.equal(isLocal('https://example.com/widget.patch'), false);
  assert.equal(isLocal('//example.com/widget.patch'), false);
});

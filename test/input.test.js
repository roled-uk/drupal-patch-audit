import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readProject, parsePatches } from '../src/input.js';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}/`, import.meta.url));

test('reads v1 definitions and locked package metadata', async () => {
  const { patches, locked } = await readProject(fixture('v1'));
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[0], {
    package: 'drupal/example_widget', description: 'Fix widget #3123456',
    source: 'https://www.drupal.org/files/issues/widget-3123456-12.patch',
  });
  assert.deepEqual(locked.get('drupal/example_widget'), { version: '1.2.0', time: '2025-06-01T00:00:00+00:00' });
  assert.deepEqual((await readProject('composer.json', fixture('v1'))).patches, patches);
});

test('reads v2 objects, extra metadata and plain URL arrays', async () => {
  const { patches, locked } = await readProject(fixture('v2'));
  assert.equal(patches.length, 3);
  assert.equal(patches[0].description, 'Issue 3123456');
  assert.equal(patches[1].description, 'https://example.com/panel.patch');
  assert.equal(patches[2].source, 'patches/panel.patch');
  assert.equal(locked.size, 0);
});

test('combines inline, configured patches-file and default patches.json', async () => {
  const { patches } = await readProject(fixture('external'));
  assert.deepEqual(patches.map((patch) => patch.description), ['Inline', 'External', 'Default file']);
  assert.equal((await readProject(fixture('default-file'))).patches.length, 1);
  assert.equal((await readProject(fixture('empty'))).patches.length, 0);
  assert.equal((await readProject(fixture('cli'))).locked.get('drupal/example_widget').version, '2.0.0');
});

test('rejects malformed patch definitions', () => {
  for (const definitions of [null, [], { 'drupal/example_widget': 'patches/widget.patch' },
    { 'drupal/example_widget': [null] }, { 'drupal/example_widget': [{ url: '' }] },
    { 'drupal/example_widget': [{ url: 'patches/widget.patch', description: 1 }] }]) {
    assert.throws(() => parsePatches(definitions), /[Pp]atch/);
  }
});

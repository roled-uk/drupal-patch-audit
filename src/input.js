import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

async function readJson(file, optional = false) {
  let content;
  try {
    content = await readFile(file, 'utf8');
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${basename(file)} (${error.code ?? 'read error'}).`);
  }
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`Invalid JSON in ${basename(file)}.`);
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parsePatches(definitions) {
  if (definitions === undefined) return [];
  if (!isObject(definitions)) throw new Error('Patches must be grouped by package.');
  const patches = [];
  for (const [pkg, entries] of Object.entries(definitions)) {
    if (!Array.isArray(entries) && !isObject(entries)) {
      throw new Error(`Invalid patch definitions for ${pkg}.`);
    }
    const items = Array.isArray(entries)
      ? entries.map((entry) => typeof entry === 'string' ? { description: entry, url: entry } : entry)
      : Object.entries(entries).map(([description, url]) => ({ description, url }));
    for (const item of items) {
      if (!isObject(item) || typeof item.url !== 'string' || !item.url.trim()
        || (item.description !== undefined && typeof item.description !== 'string')) {
        throw new Error(`Invalid patch entry for ${pkg}.`);
      }
      patches.push({ package: pkg, description: item.description ?? item.url, source: item.url });
    }
  }
  return patches;
}

export async function readProject(input = '.', cwd = process.cwd()) {
  const target = resolve(cwd, input);
  let info;
  try {
    info = await stat(target);
  } catch (error) {
    throw new Error(`Cannot find composer.json (${error.code ?? 'input error'}).`);
  }
  const composerFile = info.isDirectory() ? join(target, 'composer.json') : target;
  const directory = dirname(composerFile);
  const composer = await readJson(composerFile);
  if (!isObject(composer)) throw new Error('composer.json must contain an object.');
  const patches = parsePatches(composer.extra?.patches);
  const external = composer.extra?.['patches-file'];
  if (external !== undefined && (typeof external !== 'string' || !external.trim())) {
    throw new Error('extra.patches-file must be a file path.');
  }
  const files = new Map();
  if (external) files.set(resolve(directory, external), false);
  const defaultFile = join(directory, 'patches.json');
  if (!files.has(defaultFile)) files.set(defaultFile, true);
  for (const [file, optional] of files) {
    const data = await readJson(file, optional);
    if (data !== null) {
      if (!isObject(data)) throw new Error('A patches file must contain an object.');
      patches.push(...parsePatches(data.patches ?? data));
    }
  }
  const lock = await readJson(join(directory, 'composer.lock'), true);
  const locked = new Map();
  if (lock !== null) {
    if (!isObject(lock)) throw new Error('composer.lock must contain an object.');
    for (const key of ['packages', 'packages-dev']) {
      if (lock[key] !== undefined && !Array.isArray(lock[key])) {
        throw new Error(`composer.lock ${key} must be an array.`);
      }
      for (const pkg of lock[key] ?? []) {
        if (!isObject(pkg)) throw new Error('Invalid package in composer.lock.');
        locked.set(pkg.name, { version: pkg.version ?? null, time: pkg.time ?? null });
      }
    }
  }
  return { patches, locked };
}

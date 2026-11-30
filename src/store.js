import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, SOURCES_DIR, CACHE_DIR } from './settings.js';

export function ensureDirs() {
  for (const dir of [DATA_DIR, SOURCES_DIR, CACHE_DIR, path.join(CACHE_DIR, 'assets')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function hashId(value, length = 10) {
  return crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, length);
}

export function sourceDir(id) {
  return path.join(SOURCES_DIR, id);
}

export function sourceMetaPath(id) {
  return path.join(sourceDir(id), 'meta.json');
}

export function childConfigPath(sourceId, childId) {
  return path.join(sourceDir(sourceId), 'children', `${childId}.json`);
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(temp, file);
}

export function listSources() {
  if (!fs.existsSync(SOURCES_DIR)) return [];
  const out = [];
  for (const entry of fs.readdirSync(SOURCES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const meta = readJson(sourceMetaPath(entry.name));
    if (meta) out.push(meta);
  }
  out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return out;
}

export function getSource(id) {
  return readJson(sourceMetaPath(id));
}

export function saveSource(source) {
  writeJson(sourceMetaPath(source.id), source);
  return source;
}

export function deleteSource(id) {
  fs.rmSync(sourceDir(id), { recursive: true, force: true });
}

export function readChildConfig(sourceId, childId) {
  return readJson(childConfigPath(sourceId, childId));
}

export function writeChildConfig(sourceId, childId, config) {
  writeJson(childConfigPath(sourceId, childId), config);
}

export function deleteChildConfig(sourceId, childId) {
  fs.rmSync(childConfigPath(sourceId, childId), { force: true });
}

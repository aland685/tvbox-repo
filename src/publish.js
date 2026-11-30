import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './settings.js';
import { readJson, writeJson } from './store.js';

const PUBLISH_FILE = path.join(DATA_DIR, 'publish.json');
const HISTORY_DIR = path.join(DATA_DIR, 'publish-history');
const KEEP_VERSIONS = 5;

export function loadPublish() {
  return readJson(PUBLISH_FILE);
}

export function publishedKeySet() {
  const publish = loadPublish();
  if (!publish || !Array.isArray(publish.siteKeys)) return null;
  return new Set(publish.siteKeys);
}

export function savePublish(siteKeys, stats = {}) {
  const previous = loadPublish();
  const version = (previous?.version || 0) + 1;
  const data = {
    version,
    createdAt: Date.now(),
    siteKeys: [...new Set(siteKeys)],
    stats,
  };
  writeJson(PUBLISH_FILE, data);

  try {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
    writeJson(path.join(HISTORY_DIR, `${version}.json`), data);
    pruneHistory();
  } catch (error) {
    console.warn('[publish] 历史版本写入失败:', error.message);
  }

  return data;
}

function historyFiles() {
  try {
    return fs
      .readdirSync(HISTORY_DIR)
      .filter((name) => /^\d+\.json$/.test(name))
      .map((name) => ({ name, version: Number(name.slice(0, -5)) }))
      .sort((a, b) => a.version - b.version);
  } catch {
    return [];
  }
}

function pruneHistory() {
  const files = historyFiles();
  for (const file of files.slice(0, Math.max(0, files.length - KEEP_VERSIONS))) {
    try {
      fs.rmSync(path.join(HISTORY_DIR, file.name), { force: true });
    } catch {
      // ignore
    }
  }
}

export function rollbackPublish() {
  const current = loadPublish();
  if (!current) return null;
  const candidates = historyFiles().filter((file) => file.version < current.version);
  if (!candidates.length) return null;
  const target = readJson(path.join(HISTORY_DIR, candidates[candidates.length - 1].name));
  if (!target) return null;
  return savePublish(target.siteKeys || [], {
    ...(target.stats || {}),
    rollbackFrom: current.version,
  });
}

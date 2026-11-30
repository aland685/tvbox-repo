import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve('data');

export const SOURCES_DIR = path.join(DATA_DIR, 'sources');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const DEFAULTS = {
  publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
  userAgent:
    process.env.USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 tvbox-repo/0.1',
  maxChildren: Number(process.env.MAX_CHILDREN || 30),
  maxSitesPerChild: Number(process.env.MAX_SITES_PER_CHILD || 800),
  maxTotalSites: Number(process.env.MAX_TOTAL_SITES || 2000),
  fetchTimeoutMs: Number(process.env.FETCH_TIMEOUT_MS || 20000),
  autoSyncHours: Number(process.env.AUTO_SYNC_HOURS || 0),
  proxyCacheMaxBytes: Number(process.env.PROXY_CACHE_MAX_BYTES || 2 * 1024 * 1024 * 1024),

  // 健康巡检与发布
  healthHour: Number(process.env.HEALTH_HOUR || 3),
  cmsProbeConcurrency: Number(process.env.CMS_PROBE_CONCURRENCY || 5),
  cmsProbeTimeoutMs: Number(process.env.CMS_PROBE_TIMEOUT_MS || 15000),
  cmsProbeLimit: Number(process.env.CMS_PROBE_LIMIT || 300),
  deepProbeLimit: Number(process.env.DEEP_PROBE_LIMIT || 30),
  deepProbeConcurrency: Number(process.env.DEEP_PROBE_CONCURRENCY || 1),
  deepProbeTimeoutMs: Number(process.env.DEEP_PROBE_TIMEOUT_MS || 60000),
  bridgeUrl: process.env.TVBOX_BRIDGE_URL || '',
  bridgeToken: process.env.TVBOX_BRIDGE_TOKEN || '',
  publishLimit: Number(process.env.PUBLISH_LIMIT || 200),
  perSourceLimit: Number(process.env.PER_SOURCE_LIMIT || 50),
  minScore: Number(process.env.MIN_SCORE || 0),
  includeUnverified: process.env.INCLUDE_UNVERIFIED !== 'false',
  failThreshold: Number(process.env.FAIL_THRESHOLD || 3),
  graceDays: Number(process.env.GRACE_DAYS || 7),
};

let cached = null;

export function loadSettings() {
  if (cached) return cached;
  let file = {};
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      file = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    }
  } catch (error) {
    console.warn('[settings] 读取失败，使用默认值:', error.message);
  }
  cached = { ...DEFAULTS, ...file };
  if (process.env.PUBLIC_BASE_URL) cached.publicBaseUrl = process.env.PUBLIC_BASE_URL;
  return cached;
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  const temp = `${SETTINGS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(temp, SETTINGS_FILE);
  cached = next;
  return next;
}

export function resetSettingsCache() {
  cached = null;
}

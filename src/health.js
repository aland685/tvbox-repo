import path from 'node:path';
import { DATA_DIR, loadSettings } from './settings.js';
import { collectEntries } from './entries.js';
import { buildSiteIndex } from './site-index.js';
import { syncAll } from './sync.js';
import { loadPublish, savePublish } from './publish.js';
import { fetchBuffer } from './fetch.js';
import { readJson, writeJson } from './store.js';

const HEALTH_FILE = path.join(DATA_DIR, 'health.json');
const DAY = 24 * 60 * 60 * 1000;

let healthCache = null;
let running = false;

export function resetHealthCache() {
  healthCache = null;
}

export function loadHealth() {
  if (healthCache) return healthCache;
  const data = readJson(HEALTH_FILE);
  if (data && data.version === 1 && data.sites && typeof data.sites === 'object') {
    healthCache = data;
  } else {
    healthCache = { version: 1, lastRunAt: 0, lastDeepError: '', sites: {} };
  }
  return healthCache;
}

export function saveHealth() {
  if (!healthCache) return;
  writeJson(HEALTH_FILE, healthCache);
}

export function needsCompanion(site) {
  const api = String(site?.api || '');
  return (
    Number(site?.type) === 3 ||
    api.startsWith('csp_') ||
    /\.js(?:[?#]|$)/i.test(api) ||
    /\.py(?:[?#]|$)/i.test(api)
  );
}

export function isCmsSite(site) {
  const api = String(site?.api || '');
  return /^https?:\/\//i.test(api) && !needsCompanion(site);
}

export function parseCmsHealth(text) {
  const body = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!body) return { ok: false, error: 'CMS 返回空响应' };

  if (body.startsWith('{')) {
    let obj;
    try {
      obj = JSON.parse(body);
    } catch {
      return { ok: false, error: 'CMS 返回的不是有效 JSON' };
    }
    const data =
      obj?.data && typeof obj.data === 'object' && !Array.isArray(obj.data) ? obj.data : obj;
    const list = Array.isArray(data?.list) ? data.list : Array.isArray(obj?.list) ? obj.list : null;
    const cls = Array.isArray(data?.class)
      ? data.class
      : Array.isArray(obj?.class)
        ? obj.class
        : null;
    if (list || cls) return { ok: true };
    if (data?.list && typeof data.list === 'object') return { ok: true };
    return { ok: false, error: 'CMS 响应里没有 list/class' };
  }

  if (body.startsWith('<')) {
    if (/<list\b/i.test(body) && /(<video\b|<class\b|<ty\b|pagecount)/i.test(body)) {
      return { ok: true };
    }
    return { ok: false, error: 'CMS 返回的不是有效 XML 列表' };
  }

  return { ok: false, error: 'CMS 返回内容无法识别' };
}

function headersFor(item) {
  return {
    ...(item.site?.header && typeof item.site.header === 'object' ? item.site.header : {}),
    ...(item.source?.headers && typeof item.source.headers === 'object' ? item.source.headers : {}),
  };
}

export async function probeCms(item, settings = loadSettings()) {
  const api = String(item.site?.api || '');
  if (!/^https?:\/\//i.test(api)) {
    return { ok: false, method: 'cms', error: '不是 HTTP CMS 接口' };
  }

  let lastError = '';
  for (const ac of ['list', 'videolist']) {
    let url;
    try {
      url = new URL(api);
      url.searchParams.set('ac', ac);
      url.searchParams.set('pg', '1');
    } catch {
      return { ok: false, method: 'cms', error: 'CMS 地址无效' };
    }
    const started = Date.now();
    try {
      const response = await fetchBuffer(url.href, {
        headers: headersFor(item),
        timeoutMs: Number(settings.cmsProbeTimeoutMs || 15000),
        userAgent: settings.userAgent,
        maxBytes: 2 * 1024 * 1024,
      });
      const latencyMs = Date.now() - started;
      if (response.status >= 400) {
        lastError = `HTTP ${response.status}`;
        continue;
      }
      const parsed = parseCmsHealth(response.buffer.toString('utf8'));
      if (parsed.ok) return { ok: true, method: 'cms', latencyMs };
      lastError = parsed.error || 'CMS 响应无效';
    } catch (error) {
      lastError = String(error.message || error);
    }
  }

  return { ok: false, method: 'cms', error: lastError || 'CMS 探测失败' };
}

function bridgeBase(settings) {
  return String(settings.bridgeUrl || '').replace(/\/+$/, '');
}

function bridgeHeaders(settings) {
  const headers = { 'Content-Type': 'application/json' };
  if (settings.bridgeToken) headers.Authorization = `Bearer ${settings.bridgeToken}`;
  return headers;
}

/** 读取桥接当前配置里已有的站点 key。 */
export async function getBridgeSiteKeys(settings = loadSettings()) {
  const base = bridgeBase(settings);
  if (!base) throw new Error('未配置桥接地址');
  const response = await fetchBuffer(`${base}/api/sites`, {
    headers: bridgeHeaders(settings),
    timeoutMs: 15000,
    userAgent: settings.userAgent,
    maxBytes: 10 * 1024 * 1024,
  });
  if (response.status === 401) throw new Error('桥接 Token 无效');
  if (response.status === 400) throw new Error('桥接尚未加载配置');
  if (response.status >= 400) throw new Error(`桥接 HTTP ${response.status}`);
  let data;
  try {
    data = JSON.parse(response.buffer.toString('utf8'));
  } catch {
    throw new Error('桥接 /api/sites 返回的不是 JSON');
  }
  const sites = Array.isArray(data?.sites) ? data.sites : [];
  return new Set(sites.map((site) => String(site.key)));
}

export async function probeBridge(item, settings = loadSettings()) {
  const base = bridgeBase(settings);
  if (!base) return { ok: false, method: 'bridge', error: '未配置桥接地址' };

  const started = Date.now();
  try {
    const response = await fetchBuffer(`${base}/api/site/load`, {
      method: 'POST',
      headers: bridgeHeaders(settings),
      body: JSON.stringify({ key: item.fullKey }),
      timeoutMs: Number(settings.deepProbeTimeoutMs || 60000),
      userAgent: settings.userAgent,
      maxBytes: 2 * 1024 * 1024,
    });
    const latencyMs = Date.now() - started;
    let data = null;
    try {
      data = JSON.parse(response.buffer.toString('utf8'));
    } catch {
      // ignore
    }

    if (response.status === 401) return { ok: false, method: 'bridge', latencyMs, error: '桥接 Token 无效' };
    if (response.status === 404) {
      return { ok: false, method: 'bridge', latencyMs, error: '桥接里没有这个站点，请先在 MoonTV 加载 /all' };
    }
    if (response.status === 400) {
      return { ok: false, method: 'bridge', latencyMs, error: '桥接尚未加载配置' };
    }
    if (response.status >= 400) {
      return {
        ok: false,
        method: 'bridge',
        latencyMs,
        error: data?.error || data?.detail || `HTTP ${response.status}`,
      };
    }
    if (data?.ok === true || data?.code === 0) {
      return { ok: true, method: 'bridge', latencyMs };
    }
    return {
      ok: false,
      method: 'bridge',
      latencyMs,
      error: data?.error || data?.detail || '桥接加载失败',
    };
  } catch (error) {
    return { ok: false, method: 'bridge', error: String(error.message || error) };
  }
}

async function runPool(items, limit, fn) {
  let index = 0;
  const size = Math.max(1, Math.min(Number(limit) || 1, items.length));
  async function worker() {
    while (index < items.length) {
      const current = index++;
      await fn(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: size }, worker));
}

function applyResult(health, fullKey, result, now) {
  const record = health.sites[fullKey] || {
    ok: false,
    failCount: 0,
    successCount: 0,
    checkCount: 0,
    lastOkAt: 0,
    checkedAt: 0,
    latencyMs: 0,
    error: '',
    method: '',
    pinned: null,
  };
  record.checkedAt = now;
  record.method = result.method || record.method || '';
  record.checkCount = (record.checkCount || 0) + 1;
  if (result.ok) {
    record.ok = true;
    record.failCount = 0;
    record.successCount = (record.successCount || 0) + 1;
    record.lastOkAt = now;
    record.latencyMs = result.latencyMs || 0;
    record.error = '';
  } else {
    record.ok = false;
    record.failCount = (record.failCount || 0) + 1;
    record.error = String(result.error || '探测失败').slice(0, 300);
  }
  health.sites[fullKey] = record;
}

export function scoreRecord(record, now = Date.now()) {
  if (!record || !record.checkCount) return 0.5;
  const successRate = (record.successCount || 0) / Math.max(1, record.checkCount);
  const recency = record.lastOkAt ? Math.max(0, 1 - (now - record.lastOkAt) / (7 * DAY)) : 0;
  const latency = record.latencyMs ? Math.max(0, 1 - record.latencyMs / 5000) : 0.5;
  return Number((successRate * 0.5 + recency * 0.3 + latency * 0.2).toFixed(4));
}

export function shouldPublish(record, settings, now = Date.now()) {
  if (record?.pinned === 'exclude') return false;
  if (record?.pinned === 'include') return true;
  if (!record || !record.checkCount) return settings.includeUnverified !== false;
  if (record.ok) return true;

  const failThreshold = Number(settings.failThreshold || 3);
  if ((record.failCount || 0) < failThreshold) return true;

  const graceMs = Number(settings.graceDays || 7) * DAY;
  if (record.lastOkAt && now - record.lastOkAt < graceMs) return true;

  return false;
}

export function buildPublishSet(index, health, settings, now = Date.now()) {
  const rows = index.sites.map((item) => {
    const record = health.sites[item.fullKey];
    return {
      item,
      record,
      score: scoreRecord(record, now),
      eligible: shouldPublish(record, settings, now),
    };
  });

  const minScore = Number(settings.minScore || 0);
  const eligible = rows.filter(
    (row) => row.record?.pinned === 'include' || (row.eligible && row.score >= minScore)
  );
  eligible.sort((a, b) => {
    const pinA = a.record?.pinned === 'include' ? 0 : 1;
    const pinB = b.record?.pinned === 'include' ? 0 : 1;
    if (pinA !== pinB) return pinA - pinB;
    if (b.score !== a.score) return b.score - a.score;
    return String(a.item.site.name || '').localeCompare(String(b.item.site.name || ''));
  });

  const perSourceLimit = Number(settings.perSourceLimit || 0);
  const publishLimit = Number(settings.publishLimit || 0);
  const perSourceCount = new Map();
  const siteKeys = [];

  for (const row of eligible) {
    const pinned = row.record?.pinned === 'include';
    if (!pinned && perSourceLimit > 0) {
      const count = perSourceCount.get(row.item.sourceId) || 0;
      if (count >= perSourceLimit) continue;
    }
    if (!pinned && publishLimit > 0 && siteKeys.length >= publishLimit) break;
    siteKeys.push(row.item.fullKey);
    perSourceCount.set(row.item.sourceId, (perSourceCount.get(row.item.sourceId) || 0) + 1);
  }

  return {
    siteKeys,
    stats: {
      candidates: index.sites.length,
      eligible: eligible.length,
      published: siteKeys.length,
      excluded: index.sites.length - siteKeys.length,
      limit: publishLimit,
      perSourceLimit,
      minScore,
    },
  };
}

export function healthSummary(index, health, publish) {
  const now = Date.now();
  let ok = 0;
  let fail = 0;
  let unverified = 0;
  let pinned = 0;
  for (const item of index.sites) {
    const record = health.sites[item.fullKey];
    if (record?.pinned) pinned += 1;
    if (!record || !record.checkCount) unverified += 1;
    else if (record.ok) ok += 1;
    else fail += 1;
  }
  return {
    total: index.sites.length,
    ok,
    fail,
    unverified,
    pinned,
    published: publish?.siteKeys?.length || 0,
    version: publish?.version || 0,
    publishedAt: publish?.createdAt || 0,
    lastRunAt: health.lastRunAt || 0,
    lastDeepError: health.lastDeepError || '',
    running,
    now,
  };
}

export function getHealthRows(index, health, publish, settings, options = {}) {
  const now = Date.now();
  const publishKeys = publish?.siteKeys ? new Set(publish.siteKeys) : null;
  const rows = index.sites.map((item) => {
    const record = health.sites[item.fullKey];
    const status = !record || !record.checkCount ? 'unverified' : record.ok ? 'ok' : 'fail';
    return {
      fullKey: item.fullKey,
      name: item.site.name || item.site.key || item.fullKey,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      childId: item.childId,
      childName: item.childName,
      type: Number(item.site.type || 0),
      api: String(item.site.api || ''),
      needsCompanion: needsCompanion(item.site),
      status,
      latencyMs: record?.latencyMs || 0,
      checkedAt: record?.checkedAt || 0,
      lastOkAt: record?.lastOkAt || 0,
      failCount: record?.failCount || 0,
      error: record?.error || '',
      method: record?.method || '',
      pinned: record?.pinned || null,
      score: scoreRecord(record, now),
      published: publishKeys ? publishKeys.has(item.fullKey) : null,
    };
  });

  let filtered = rows;
  if (options.status && options.status !== 'all') {
    filtered = filtered.filter((row) => row.status === options.status);
  }
  if (options.source) {
    filtered = filtered.filter((row) => row.sourceId === options.source);
  }
  if (options.q) {
    const q = String(options.q).toLowerCase();
    filtered = filtered.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        row.api.toLowerCase().includes(q) ||
        row.sourceName.toLowerCase().includes(q)
    );
  }

  const sort = options.sort || 'score';
  filtered.sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'checked') return (b.checkedAt || 0) - (a.checkedAt || 0);
    if (sort === 'status') {
      const rank = { fail: 0, unverified: 1, ok: 2 };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });

  const total = filtered.length;
  const limit = Math.max(1, Math.min(Number(options.limit || 200), 1000));
  const offset = Math.max(0, Number(options.offset || 0));
  return { total, rows: filtered.slice(offset, offset + limit) };
}

export function setPin(fullKey, pinned) {
  const health = loadHealth();
  const record = health.sites[fullKey] || {
    ok: false,
    failCount: 0,
    successCount: 0,
    checkCount: 0,
    lastOkAt: 0,
    checkedAt: 0,
    latencyMs: 0,
    error: '',
    method: '',
  };
  record.pinned = pinned === 'include' || pinned === 'exclude' ? pinned : null;
  health.sites[fullKey] = record;
  saveHealth();
  return record;
}

export async function runHealthCycle(options = {}) {
  const settings = loadSettings();
  const deep = options.deep !== false;
  const publish = options.publish !== false;
  const sync = options.sync !== false;

  if (running) return { skipped: true, reason: '已有巡检在运行' };
  running = true;

  try {
    if (sync) await syncAll();

    const entries = collectEntries();
    const index = buildSiteIndex(entries);
    const health = loadHealth();
    const now = Date.now();

    // CMS 直连探活：优先探测最久没检查过的
    const cmsItems = index.sites
      .filter((item) => isCmsSite(item.site))
      .sort((a, b) => (health.sites[a.fullKey]?.checkedAt || 0) - (health.sites[b.fullKey]?.checkedAt || 0));
    const cmsLimit = Number(settings.cmsProbeLimit || 300);
    const cmsTargets = cmsLimit > 0 ? cmsItems.slice(0, cmsLimit) : cmsItems;
    await runPool(cmsTargets, settings.cmsProbeConcurrency, async (item) => {
      const result = await probeCms(item, settings);
      applyResult(health, item.fullKey, result, Date.now());
    });

    // 深度检测：只探测桥接当前配置里已有的站点，避免误判
    health.lastDeepError = '';
    if (deep) {
      if (!settings.bridgeUrl) {
        health.lastDeepError = '未配置桥接地址，跳过深度检测';
      } else {
        try {
          const bridgeKeys = await getBridgeSiteKeys(settings);
          const deepItems = index.sites
            .filter((item) => needsCompanion(item.site) && bridgeKeys.has(item.fullKey))
            .sort((a, b) => {
              const ra = health.sites[a.fullKey];
              const rb = health.sites[b.fullKey];
              const ua = !ra || !ra.checkCount ? 0 : 1;
              const ub = !rb || !rb.checkCount ? 0 : 1;
              if (ua !== ub) return ua - ub;
              return (ra?.checkedAt || 0) - (rb?.checkedAt || 0);
            });
          const deepLimit = Number(settings.deepProbeLimit || 30);
          const targets = deepLimit > 0 ? deepItems.slice(0, deepLimit) : deepItems;
          await runPool(targets, settings.deepProbeConcurrency, async (item) => {
            const result = await probeBridge(item, settings);
            applyResult(health, item.fullKey, result, Date.now());
          });
          if (!targets.length) {
            health.lastDeepError = '桥接当前配置里没有可深度检测的站点（先在 MoonTV 加载 /all）';
          }
        } catch (error) {
          health.lastDeepError = String(error.message || error);
        }
      }
    }

    health.lastRunAt = Date.now();
    saveHealth();

    let published = null;
    if (publish) {
      const set = buildPublishSet(index, health, settings, now);
      published = savePublish(set.siteKeys, set.stats);
    }

    return {
      skipped: false,
      summary: healthSummary(index, health, published || loadPublish()),
      publish: published,
      deepError: health.lastDeepError,
    };
  } finally {
    running = false;
  }
}

export function publishNow() {
  if (running) throw new Error('巡检进行中，请稍后再发布');
  const settings = loadSettings();
  const index = buildSiteIndex(collectEntries());
  const health = loadHealth();
  const set = buildPublishSet(index, health, settings, Date.now());
  return savePublish(set.siteKeys, set.stats);
}

export function isHealthRunning() {
  return running;
}

export function startHealthScheduler() {
  const tick = async () => {
    const settings = loadSettings();
    const now = new Date();
    const hour = Number(settings.healthHour ?? 3);
    if (now.getHours() !== hour) return;

    const health = loadHealth();
    const last = health.lastRunAt ? new Date(health.lastRunAt) : null;
    const sameDay =
      last &&
      last.getFullYear() === now.getFullYear() &&
      last.getMonth() === now.getMonth() &&
      last.getDate() === now.getDate();
    if (sameDay) return;

    try {
      console.log('[health] 开始每日巡检');
      const result = await runHealthCycle({ deep: true, publish: true, sync: true });
      console.log('[health] 巡检完成', JSON.stringify(result.summary || result));
    } catch (error) {
      console.warn('[health] 巡检失败:', error.message);
    }
  };

  setInterval(tick, 10 * 60 * 1000).unref();
  console.log(`[health] 每日巡检：${loadSettings().healthHour}:00`);
}

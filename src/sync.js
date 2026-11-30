import { fetchText } from './fetch.js';
import { looseJson } from './parse.js';
import { normalizeConfig } from './normalize.js';
import { analyzeSource } from './resolve.js';
import { hashId } from './store.js';
import {
  deleteChildConfig,
  getSource,
  listSources,
  readChildConfig,
  saveSource,
  writeChildConfig,
} from './store.js';
import { loadSettings } from './settings.js';

const syncing = new Set();

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function childFromUrl(url, name, enabled = false) {
  return {
    id: hashId(url),
    name: name || hostOf(url) || url,
    url,
    enabled,
    status: 'idle',
    siteCount: 0,
    error: '',
    lastSync: 0,
  };
}

async function loadChild(source, child, settings) {
  const response = await fetchText(child.url, {
    headers: source.headers || {},
    timeoutMs: settings.fetchTimeoutMs,
    userAgent: settings.userAgent,
  });
  if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
  if (response.kind) throw new Error(`子仓返回 ${response.kind} 文件`);

  const config = looseJson(response.text);
  if (!config || !Array.isArray(config.sites)) {
    if (config && Array.isArray(config.urls)) throw new Error('嵌套多仓暂不支持，请直接使用子仓地址');
    throw new Error('子仓不是有效的 TVBox 配置');
  }

  const normalized = normalizeConfig(config, response.finalUrl, source.id);
  return {
    config: normalized,
    siteCount: normalized.sites.length,
    finalUrl: response.finalUrl,
  };
}

export async function syncSource(source, options = {}) {
  const settings = loadSettings();
  if (syncing.has(source.id)) return source;
  syncing.add(source.id);

  source.status = 'syncing';
  source.error = '';
  source.children = source.children || [];
  saveSource(source);

  try {
    const root = await analyzeSource(source, settings);
    let children = [];

    if (root.kind === 'single') {
      children = [childFromUrl(root.finalUrl, source.name, true)];
      children[0].id = 'main';
    } else if (root.kind === 'multi') {
      const urls = (root.config.urls || []).slice(0, settings.maxChildren);
      children = urls
        .map((item, index) => {
          if (!item) return null;
          const rawUrl = typeof item === 'string' ? item : item.url;
          if (!rawUrl) return null;
          let absolute;
          try {
            absolute = new URL(String(rawUrl), root.finalUrl).href;
          } catch {
            return null;
          }
          return childFromUrl(absolute, typeof item === 'string' ? '' : item.name, false);
        })
        .filter(Boolean);
    } else if (root.kind === 'nav') {
      children = root.candidates
        .slice(0, settings.maxChildren)
        .map((url) => childFromUrl(url, '', false));
    }

    // 保留用户之前对子仓的启用状态
    const previous = new Map((source.children || []).map((child) => [child.id, child]));
    for (const child of children) {
      const old = previous.get(child.id);
      if (old) {
        child.enabled = old.enabled;
        child.status = old.status || 'idle';
        child.siteCount = old.siteCount || 0;
        child.lastSync = old.lastSync || 0;
      }
    }

    await mapLimit(children, 4, async (child) => {
      try {
        const loaded = await loadChild(source, child, settings);
        child.config = loaded.config;
        child.siteCount = loaded.siteCount;
        child.status = 'ok';
        child.error = '';
        child.lastSync = Date.now();
      } catch (error) {
        child.status = 'error';
        child.error = String(error.message || error).slice(0, 300);
        child.siteCount = 0;
        child.config = null;
      }
    });

    for (const child of children) {
      if (child.config) writeChildConfig(source.id, child.id, child.config);
      else deleteChildConfig(source.id, child.id);
    }

    // 删掉本次已不存在的子仓缓存
    const currentIds = new Set(children.map((child) => child.id));
    for (const old of source.children || []) {
      if (!currentIds.has(old.id)) deleteChildConfig(source.id, old.id);
    }

    source.children = children.map(({ config, ...meta }) => meta);
    const failed = source.children.filter((child) => child.status === 'error').length;
    source.status = failed ? 'partial' : 'ok';
    source.lastSync = Date.now();
    source.error = failed ? `${failed} 个子仓加载失败` : '';
    saveSource(source);
    return source;
  } catch (error) {
    source.status = 'error';
    source.error = String(error.message || error).slice(0, 500);
    source.lastSync = Date.now();
    saveSource(source);
    return source;
  } finally {
    syncing.delete(source.id);
  }
}

export async function syncSourceById(id) {
  const source = getSource(id);
  if (!source) throw new Error('源不存在');
  return syncSource(source);
}

export async function syncAll() {
  const sources = listSources();
  for (const source of sources) {
    if (!source.enabled) continue;
    try {
      await syncSource(source);
    } catch (error) {
      console.warn('[sync]', source.id, error.message);
    }
  }
}

export function isSyncing(id) {
  return syncing.has(id);
}

export { readChildConfig };

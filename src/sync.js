import crypto from 'node:crypto';
import { fetchText } from './fetch.js';
import { looseJson, scrapeNav } from './parse.js';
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
  if (config && Array.isArray(config.sites)) {
    const normalized = normalizeConfig(config, response.finalUrl, source.id);
    const maxSites = Number(settings.maxSitesPerChild || 800);
    if (normalized.sites.length > maxSites) {
      console.warn(
        `[sync] ${source.name}/${child.name} 站点数 ${normalized.sites.length} 超过上限 ${maxSites}，已截断`
      );
      normalized.sites = normalized.sites.slice(0, maxSites);
    }
    const hash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          sites: normalized.sites,
          parses: normalized.parses,
          lives: normalized.lives,
        })
      )
      .digest('hex');
    return {
      kind: 'config',
      config: normalized,
      siteCount: normalized.sites.length,
      hash,
      finalUrl: response.finalUrl,
    };
  }

  if (config && Array.isArray(config.urls)) {
    throw new Error('嵌套多仓暂不支持，请直接使用子仓地址');
  }

  if (/^\s*</.test(response.text)) {
    const candidates = scrapeNav(response.text, response.finalUrl, settings.maxChildren);
    return { kind: 'nav', candidates };
  }

  throw new Error('子仓不是有效的 TVBox 配置');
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
        .map((item) => {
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
      }
    }

    // 导航页最多再展开一层：导航页 -> 子导航页 -> 真实配置
    for (let pass = 0; pass < 2; pass++) {
      const pending = children.filter((child) => child.status === 'idle');
      if (!pending.length) break;

      await mapLimit(pending, 4, async (child) => {
        try {
          const loaded = await loadChild(source, child, settings);
          if (loaded.kind === 'config') {
            child.config = loaded.config;
            child.hash = loaded.hash;
            child.siteCount = loaded.siteCount;
            child.status = 'ok';
            child.error = '';
            child.lastSync = Date.now();
          } else {
            child.navCandidates = loaded.candidates;
            child.status = loaded.candidates.length ? 'nav' : 'error';
            child.error = loaded.candidates.length ? '' : '导航页里没有可用配置链接';
          }
        } catch (error) {
          const message = String(error.message || error).slice(0, 300);
          const old = previous.get(child.id);
          const cached = readChildConfig(source.id, child.id);
          if (cached && Array.isArray(cached.sites) && cached.sites.length) {
            child.status = 'stale';
            child.error = message;
            child.siteCount = cached.sites.length;
            child.lastSync = old?.lastSync || 0;
          } else {
            child.status = 'error';
            child.error = message;
            child.siteCount = 0;
          }
          child.config = null;
        }
      });

      const navChildren = children.filter(
        (child) => child.status === 'nav' && child.navCandidates?.length
      );
      if (!navChildren.length || pass >= 1) break;

      const existingUrls = new Set(children.map((child) => child.url));
      const additions = [];
      for (const nav of navChildren) {
        for (const url of nav.navCandidates) {
          if (existingUrls.has(url)) continue;
          existingUrls.add(url);
          additions.push(childFromUrl(url, '', false));
          if (children.length + additions.length >= settings.maxChildren) break;
        }
      }

      children = children.filter((child) => child.status !== 'nav').concat(additions);
      for (const child of additions) {
        const old = previous.get(child.id);
        if (old) child.enabled = old.enabled;
      }
    }

    // 没有展开出真实配置的导航页，标记失败
    for (const child of children) {
      if (child.status === 'nav') {
        child.status = 'error';
        child.error = '导航页里没有可用配置链接';
      }
      delete child.navCandidates;
    }

    // 内容完全相同的子仓（同一配置的多个别名）只保留第一个
    const seenHashes = new Map();
    const kept = [];
    const dropped = [];
    for (const child of children) {
      if (child.status === 'ok' && child.hash) {
        if (seenHashes.has(child.hash)) {
          dropped.push(child);
          continue;
        }
        seenHashes.set(child.hash, child);
      }
      kept.push(child);
    }
    for (const child of dropped) deleteChildConfig(source.id, child.id);
    children = kept;

    for (const child of children) {
      if (child.config) writeChildConfig(source.id, child.id, child.config);
      else if (child.status !== 'stale') deleteChildConfig(source.id, child.id);
    }

    const currentIds = new Set(children.map((child) => child.id));
    for (const old of source.children || []) {
      if (!currentIds.has(old.id)) deleteChildConfig(source.id, old.id);
    }

    source.children = children.map(({ config, hash, ...meta }) => meta);
    const failed = source.children.filter(
      (child) => child.status === 'error' || child.status === 'stale'
    ).length;
    source.status = failed ? 'partial' : 'ok';
    source.lastSync = Date.now();
    source.error = failed ? `${failed} 个子仓异常` : '';
    saveSource(source);
    return source;
  } catch (error) {
    const message = String(error.message || error).slice(0, 500);
    let kept = 0;
    for (const child of source.children || []) {
      const cached = readChildConfig(source.id, child.id);
      if (cached && Array.isArray(cached.sites) && cached.sites.length) {
        child.status = 'stale';
        child.error = message;
        child.siteCount = cached.sites.length;
        kept += 1;
      } else {
        child.status = 'error';
        child.error = message;
      }
    }
    source.status = kept ? 'partial' : 'error';
    source.error = kept ? `同步失败，使用缓存: ${message}` : message;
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

import { buildSiteIndex } from './site-index.js';

function pushUnique(list, seen, value, key) {
  if (!value) return;
  if (seen.has(key)) return;
  seen.add(key);
  list.push(value);
}

function mergeArrayField(target, seen, value) {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    const key = JSON.stringify(item);
    if (seen.has(key)) continue;
    seen.add(key);
    target.push(item);
  }
}

/**
 * 把多个单仓配置合并成一个“单仓”配置。
 * - 站点 key 与 buildSiteIndex 完全一致
 * - allowedKeys 存在时只输出发布快照里的站点
 * - 每个站点保留自己的 jar
 * - parses/lives/flags/headers 去重
 * - 全局 spider 清空（已下发到每个站点）
 */
export function mergeConfigs(entries, settings = {}, allowedKeys = null) {
  const maxTotalSites = Number(settings.maxTotalSites || 2000);
  const index = buildSiteIndex(entries);
  const rank = Array.isArray(allowedKeys)
    ? new Map(allowedKeys.map((key, i) => [key, i]))
    : null;
  const allowed = allowedKeys instanceof Set ? allowedKeys : rank ? new Set(allowedKeys) : null;

  const sites = [];
  let truncated = false;
  for (const item of index.sites) {
    if (allowed && !allowed.has(item.fullKey)) continue;
    sites.push({ ...item.site, key: item.fullKey });
  }

  // 发布快照是有序的：按健康分/置顶排序输出
  if (rank) {
    sites.sort((a, b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  }
  if (sites.length > maxTotalSites) {
    sites.length = maxTotalSites;
    truncated = true;
  }

  const parses = [];
  const lives = [];
  const flags = [];
  const headers = [];
  const proxy = [];
  const rules = [];
  const ads = [];
  const doh = [];
  const ijk = [];
  const danmaku = [];

  const seenParses = new Set();
  const seenLives = new Set();
  const seenFlags = new Set();
  const seenHeaders = new Set();
  const seenProxy = new Set();
  const seenRules = new Set();
  const seenAds = new Set();
  const seenDoh = new Set();
  const seenIjk = new Set();
  const seenDanmaku = new Set();

  let wallpaper = '';
  let warning = '';
  let logo = '';

  for (const entry of entries) {
    const config = entry.config;
    if (!config) continue;

    for (const item of config.parses || []) {
      pushUnique(parses, seenParses, item, `${item.type}|${item.url}`);
    }
    for (const item of config.lives || []) {
      pushUnique(lives, seenLives, item, String(item.url || item.name || ''));
    }
    for (const item of config.flags || []) {
      const value = typeof item === 'string' ? item : JSON.stringify(item);
      if (!seenFlags.has(value)) {
        seenFlags.add(value);
        flags.push(item);
      }
    }
    for (const item of config.headers || []) {
      const key = `${item?.host || ''}|${JSON.stringify(item?.header || {})}`;
      if (!seenHeaders.has(key)) {
        seenHeaders.add(key);
        headers.push(item);
      }
    }

    mergeArrayField(proxy, seenProxy, config.proxy);
    mergeArrayField(rules, seenRules, config.rules);
    mergeArrayField(ads, seenAds, config.ads);
    mergeArrayField(doh, seenDoh, config.doh);
    mergeArrayField(ijk, seenIjk, config.ijk);
    mergeArrayField(danmaku, seenDanmaku, config.danmaku);

    if (!wallpaper && config.wallpaper) wallpaper = config.wallpaper;
    if (!warning && config.warning) warning = config.warning;
    if (!logo && config.logo) logo = config.logo;
  }

  const config = {
    spider: '',
    wallpaper,
    logo,
    warning,
    sites,
    parses,
    lives,
    flags,
    headers,
    proxy,
    rules,
    ads,
    doh,
    ijk,
    danmaku,
  };

  return {
    config,
    stats: {
      sources: entries.length,
      candidates: index.sites.length,
      sites: sites.length,
      parses: parses.length,
      lives: lives.length,
      truncated,
    },
  };
}

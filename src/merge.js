function sanitizeKey(value) {
  // 只处理会破坏 URL/路径的字符，保留中文、emoji 等原始 key
  return (
    String(value ?? '')
      .replace(/[/\\\u0000-\u001f]/g, '_')
      .trim() || 'site'
  );
}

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
 * - 站点 key 加源前缀，避免冲突
 * - 每个站点保留自己的 jar
 * - parses/lives/flags/headers 去重
 * - 全局 spider 清空（已下发到每个站点）
 */
export function mergeConfigs(entries, settings = {}) {
  const maxTotalSites = Number(settings.maxTotalSites || 2000);
  const sites = [];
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

  const seenSites = new Set();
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
  let truncated = false;

  for (const entry of entries) {
    const source = entry.source;
    const child = entry.child;
    const config = entry.config;
    if (!config) continue;

    const prefix = sanitizeKey(`${source.id}_${child.id}`);

    for (const site of config.sites || []) {
      if (sites.length >= maxTotalSites) {
        truncated = true;
        break;
      }
      const baseKey = `${prefix}__${sanitizeKey(site.key)}`;
      let key = baseKey;
      let suffix = 2;
      while (seenSites.has(key)) key = `${baseKey}__${suffix++}`;
      seenSites.add(key);
      sites.push({ ...site, key });
    }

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
      sites: sites.length,
      parses: parses.length,
      lives: lives.length,
      truncated,
    },
  };
}

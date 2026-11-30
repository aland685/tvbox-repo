import { assetUrl, isHttp } from './assets.js';

export function resolveUrl(value, baseUrl) {
  if (value === undefined || value === null) return value;
  const raw = String(value).trim();
  if (!raw) return raw;
  if (raw.startsWith('{') || raw.startsWith('[')) return raw;
  try {
    return new URL(raw, baseUrl).href;
  } catch {
    return raw;
  }
}

export function splitMd5(value) {
  const raw = String(value ?? '');
  const index = raw.indexOf(';md5;');
  if (index < 0) return { url: raw, md5: '' };
  return { url: raw.slice(0, index), md5: raw.slice(index + 5).trim() };
}

function isScriptUrl(value) {
  return /\.(?:js|py)(?:[?#]|$)/i.test(String(value));
}

function normalizeJar(value, baseUrl, sourceId) {
  if (!value) return '';
  const { url, md5 } = splitMd5(value);
  if (!url) return '';
  const absolute = resolveUrl(url, baseUrl);
  if (!isHttp(absolute)) return String(value);
  return assetUrl(absolute, md5, sourceId);
}

function normalizeExt(value, baseUrl, sourceId) {
  if (value === undefined || value === null) return value;
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value).trim();
  if (!text || text.startsWith('{') || text.startsWith('[')) return text;
  const absolute = resolveUrl(text, baseUrl);
  if (isHttp(absolute) && /\.(?:js|py|txt|json)(?:[?#]|$)/i.test(absolute)) {
    return assetUrl(absolute, '', sourceId);
  }
  return absolute;
}

/**
 * 把一个原始 TVBox 配置归一化成“每站点自带 jar、资源走代理”的形态。
 * 保留 TVBox 客户端需要的额外字段（doh/rules/ads/proxy/hosts/...）。
 */
export function normalizeConfig(raw, baseUrl, sourceId) {
  const config = raw && typeof raw === 'object' ? raw : {};
  const rawSpider = config.spider ? splitMd5(config.spider) : null;
  const spider = rawSpider
    ? { url: resolveUrl(rawSpider.url, baseUrl), md5: rawSpider.md5 }
    : null;
  const spiderRef = spider && isHttp(spider.url) ? assetUrl(spider.url, spider.md5, sourceId) : config.spider || '';

  const sites = (Array.isArray(config.sites) ? config.sites : [])
    .map((site, index) => {
      if (!site || typeof site !== 'object') return null;
      const key = String(site.key ?? `site_${index}`);
      let api = String(site.api ?? '');
      if (api && !/^csp_/i.test(api)) api = resolveUrl(api, baseUrl);
      if (isHttp(api) && isScriptUrl(api)) api = assetUrl(api, '', sourceId);

      const jarSource = site.jar || config.spider || '';
      const jar = normalizeJar(jarSource, baseUrl, sourceId);

      return {
        ...site,
        key,
        name: String(site.name ?? key),
        type: Number(site.type ?? 0),
        api,
        ext: normalizeExt(site.ext, baseUrl, sourceId),
        jar,
        searchable: Number(site.searchable ?? 1),
        quickSearch: Number(site.quickSearch ?? 1),
        filterable: Number(site.filterable ?? 1),
        header: site.header && typeof site.header === 'object' ? site.header : undefined,
      };
    })
    .filter(Boolean);

  const parses = (Array.isArray(config.parses) ? config.parses : []).map((item) => ({
    ...item,
    name: String(item?.name ?? ''),
    type: Number(item?.type ?? 0),
    url: resolveUrl(item?.url ?? '', baseUrl),
  }));

  const lives = (Array.isArray(config.lives) ? config.lives : []).map((item) => ({
    ...item,
    name: String(item?.name ?? ''),
    url: resolveUrl(item?.url ?? '', baseUrl),
  }));

  return {
    ...config,
    spider: spiderRef,
    sites,
    parses,
    lives,
    flags: Array.isArray(config.flags) ? config.flags : [],
    warning: config.warning ?? config.warningText ?? '',
  };
}

/** 把配置里的相对代理路径补成绝对地址，供桥接/TVBox 客户端直接访问。 */
export function absolutize(config, baseUrl) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!base) return config;
  const fix = (value) => {
    if (typeof value !== 'string') return value;
    if (value.startsWith('/files/')) return base + value;
    return value;
  };
  const clone = structuredClone(config);
  clone.spider = fix(clone.spider);
  clone.sites = (clone.sites || []).map((site) => ({
    ...site,
    jar: fix(site.jar),
    api: fix(site.api),
    ext: fix(site.ext),
  }));
  clone.parses = (clone.parses || []).map((item) => ({ ...item, url: fix(item.url) }));
  clone.lives = (clone.lives || []).map((item) => ({ ...item, url: fix(item.url) }));
  return clone;
}

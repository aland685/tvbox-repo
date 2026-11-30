import crypto from 'node:crypto';
import { jsonrepair } from 'jsonrepair';

/** 去掉 // 与 /* *\/ 注释，但保留字符串里的内容。 */
export function stripComments(text) {
  let out = '';
  let quote = false;
  let escaped = false;
  let line = false;
  let block = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (line) {
      if (ch === '\n') {
        line = false;
        out += ch;
      }
      continue;
    }
    if (block) {
      if (ch === '*' && next === '/') {
        block = false;
        i++;
      }
      continue;
    }
    if (quote) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') {
      quote = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      line = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      block = true;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 从文本里截取第一个平衡的 {...} 或 [...]，忽略后面的广告/HTML。 */
export function extractBalanced(text) {
  const start = text.search(/[{\[]/);
  if (start < 0) return null;
  const stack = [];
  let quote = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') {
      quote = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? '}' : ']');
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (stack.length === 0) continue;
      const expected = stack.pop();
      if (ch !== expected) continue;
      if (stack.length === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** 把字符串里的裸换行/制表符转义，修掉“Bad control character”。 */
export function repairControlChars(text) {
  let out = '';
  let quote = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!quote) {
      if (ch === '"') quote = true;
      out += ch;
      continue;
    }
    if (escaped) {
      escaped = false;
      out += ch;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      quote = false;
      out += ch;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code < 0x20) {
      if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else out += '\\u' + code.toString(16).padStart(4, '0');
      continue;
    }
    out += ch;
  }
  return out;
}

/** 解 2423 开头的 AES-128-CBC 配置。 */
export function decode2423(raw) {
  const hex = String(raw).replace(/\s+/g, '').toLowerCase();
  if (!/^2423[0-9a-f]+$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error('不是有效的 2423 配置');
  }
  const marker = hex.indexOf('2324', 4);
  if (marker < 4 || (marker - 4) % 2 !== 0) throw new Error('2423 配置缺少分隔标记');
  const keyText = Buffer.from(hex.slice(4, marker), 'hex').toString('utf8').toLowerCase();
  const ivText = Buffer.from(hex.slice(-26), 'hex').toString('utf8').toLowerCase();
  if (!keyText || !/^\d{13}$/.test(ivText)) throw new Error('2423 配置的 key/iv 不合法');
  const encrypted = hex.slice(marker + 4, hex.length - 26);
  if (!encrypted || encrypted.length % 32 !== 0) throw new Error('2423 配置密文长度不合法');
  const key = Buffer.from(keyText.padEnd(16, '0'), 'utf8');
  const iv = Buffer.from(ivText.padEnd(16, '0'), 'utf8');
  const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * 尽量把各种真实世界的“配置文本”解析成对象：
 * JSON / <pre> / base64 / 2423 / 带注释 / 带裸换行 / 尾部广告 / 尾逗号。
 */
export function looseJson(input) {
  let text = String(input ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) return null;

  const pre = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(text);
  if (pre && pre[1].trim()) text = pre[1].trim();

  const compact = text.replace(/\s+/g, '');
  if (/^2423[0-9a-f]+$/i.test(compact)) {
    try {
      text = decode2423(compact);
    } catch {
      // 继续按普通文本处理
    }
  }

  const marker = /[A-Za-z0-9]{8}\*\*/.exec(text);
  if (marker) {
    try {
      const decoded = Buffer.from(
        text.slice(marker.index + marker[0].length).replace(/\s+/g, ''),
        'base64'
      ).toString('utf8');
      if (decoded.trim().startsWith('{') || decoded.trim().startsWith('[')) text = decoded;
    } catch {
      // ignore
    }
  }

  const cleaned = stripComments(text);
  const body = extractBalanced(cleaned) || cleaned;
  const repaired = repairControlChars(body).replace(/,\s*([}\]])/g, '$1');

  try {
    const value = JSON.parse(repaired);
    if (value && typeof value === 'object') return value;
  } catch {
    // fall through
  }

  try {
    const value = JSON.parse(jsonrepair(repaired));
    if (value && typeof value === 'object') return value;
  } catch {
    // fall through
  }

  // 最后再试一次：有些配置是纯 base64
  try {
    const decoded = Buffer.from(compact, 'base64').toString('utf8');
    if (decoded.trim().startsWith('{') || decoded.trim().startsWith('[')) {
      return looseJson(decoded);
    }
  } catch {
    // ignore
  }

  return null;
}

const ASSET_EXT =
  /\.(?:jpe?g|png|gif|svg|css|woff2?|ttf|otf|ico|mp4|webm|mp3|wav|zip|rar|7z|tar|gz)(?:[?#]|$)/i;
const SKIP_HOSTS = [
  'googletagmanager.com',
  'google-analytics.com',
  'baidu.com',
  'pan.quark.cn',
  't.me',
  'telegram.me',
  'github.com/fongmi',
  'xiaomark.com',
  'shop.tjkapp.com',
  'my.ksust.com',
  'my.henghost.com',
  'foodieguide.com',
  'adzhp.xyz',
  'sankei.mo',
  'zstatic.net',
  'tv.cctv.com',
];

function looksLikeConfig(url) {
  if (/\.(?:json|txt|m3u|webp|php)(?:[?#]|$)/i.test(url)) return true;
  if (/\/(?:tv|dc|xhz|4k|config|api|box|m|jx|json)(?:[/?#]|$)/i.test(url)) return true;
  return false;
}

/** 从导航页里提取候选配置地址。有“复制”按钮时优先只取复制项。 */
export function scrapeNav(html, baseUrl, limit = 40) {
  const found = new Set();
  const add = (raw, configOnly = false) => {
    if (!raw) return;
    const value = String(raw).trim();
    if (!value || value.startsWith('#') || value.startsWith('javascript:')) return;
    let url;
    try {
      url = new URL(value, baseUrl).href;
    } catch {
      return;
    }
    if (!/^https?:\/\//i.test(url)) return;
    if (ASSET_EXT.test(url)) return;
    if (configOnly && !looksLikeConfig(url)) return;
    const host = new URL(url).hostname.toLowerCase();
    if (SKIP_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return;
    if (url.replace(/\/+$/, '') === String(baseUrl).replace(/\/+$/, '')) return;
    found.add(url);
  };

  const clipboard = [...html.matchAll(/data-clipboard-text\s*=\s*["']([^"']+)["']/gi)].map(
    (m) => m[1]
  );
  if (clipboard.length) {
    for (const value of clipboard) add(value);
    return [...found].slice(0, limit);
  }

  for (const m of html.matchAll(/data-(?:clipboard|url|href)\s*=\s*["']([^"']+)["']/gi)) add(m[1], true);
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) add(m[1], true);
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>`\\]+/gi)) add(m[0], true);

  return [...found].slice(0, limit);
}

export function isConfigObject(value) {
  return !!value && typeof value === 'object' && (Array.isArray(value.sites) || Array.isArray(value.urls));
}

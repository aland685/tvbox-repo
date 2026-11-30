import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { CACHE_DIR } from './settings.js';

export function b64url(value) {
  return Buffer.from(String(value), 'utf8').toString('base64url');
}

export function unb64url(value) {
  return Buffer.from(String(value), 'base64url').toString('utf8');
}

export function md5hex(buffer) {
  return crypto.createHash('md5').update(buffer).digest('hex');
}

export function sha256hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function isHttp(value) {
  return /^https?:\/\//i.test(String(value));
}

/** 生成仓库内部的资源代理地址（相对路径，桥接会按配置 URL 解析）。 */
export function assetUrl(url, md5, sourceId) {
  if (!isHttp(url)) return url;
  const params = new URLSearchParams({ u: b64url(url) });
  if (md5) params.set('md5', String(md5).toLowerCase());
  if (sourceId) params.set('s', sourceId);
  return `/files/proxy?${params.toString()}`;
}

export function assetCachePath(url) {
  const hash = sha256hex(url);
  return path.join(CACHE_DIR, 'assets', hash.slice(0, 2), hash);
}

export function hasCachedAsset(url) {
  try {
    return fs.statSync(assetCachePath(url)).size > 0;
  } catch {
    return false;
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { fetchBuffer } from '../fetch.js';
import { collectEntries } from '../entries.js';
import { mergeConfigs } from '../merge.js';
import { absolutize } from '../normalize.js';
import { assetCachePath, md5hex, unb64url } from '../assets.js';
import { loadPublish } from '../publish.js';
import { getSource, listSources, readChildConfig } from '../store.js';
import { loadSettings } from '../settings.js';

function baseUrl(req, settings) {
  if (settings.publicBaseUrl) return String(settings.publicBaseUrl).replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'http')
    .split(',')[0]
    .trim();
  const host = req.headers.host || `127.0.0.1:${process.env.PORT || 20250}`;
  return `${proto}://${host}`;
}

function guessContentType(url) {
  let pathname = '';
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    return 'application/octet-stream';
  }
  if (pathname.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (pathname.endsWith('.py')) return 'text/x-python; charset=utf-8';
  if (pathname.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathname.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (pathname.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function cors(reply) {
  reply.header('Access-Control-Allow-Origin', '*');
  reply.header('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');
  reply.header('Access-Control-Allow-Headers', '*');
  return reply;
}

function mergedFor(req, allowedKeys) {
  const settings = loadSettings();
  const entries = collectEntries();
  const merged = mergeConfigs(entries, settings, allowedKeys);
  return { settings, entries, merged };
}

async function serveAsset(req, reply) {
  const encoded = req.query?.u;
  if (!encoded) return reply.code(400).send({ error: '缺少 u 参数' });
  let target;
  try {
    target = unb64url(encoded);
  } catch {
    return reply.code(400).send({ error: 'u 参数无效' });
  }
  if (!/^https?:\/\//i.test(target)) {
    return reply.code(400).send({ error: '只支持 http(s) 资源' });
  }

  const expectedMd5 = String(req.query?.md5 || '').toLowerCase();
  const sourceId = req.query?.s;
  const settings = loadSettings();
  const file = assetCachePath(target);

  const sendFile = (buffer, contentType, cacheStatus) => {
    cors(reply);
    reply.header('Content-Type', contentType || 'application/octet-stream');
    reply.header('Content-Length', buffer.length);
    reply.header('Cache-Control', 'public, max-age=86400');
    reply.header('X-Cache', cacheStatus);
    return reply.send(buffer);
  };

  if (fs.existsSync(file)) {
    try {
      const buffer = fs.readFileSync(file);
      if (buffer.length) {
        return sendFile(buffer, guessContentType(target), 'HIT');
      }
    } catch {
      // 继续回源
    }
  }

  const source = sourceId ? getSource(sourceId) : null;
  let response;
  try {
    response = await fetchBuffer(target, {
      headers: source?.headers || {},
      timeoutMs: settings.fetchTimeoutMs,
      userAgent: settings.userAgent,
      maxBytes: 50 * 1024 * 1024,
    });
  } catch (error) {
    if (fs.existsSync(file)) {
      return sendFile(fs.readFileSync(file), 'application/octet-stream', 'STALE');
    }
    return reply.code(502).send({ error: `资源拉取失败: ${error.message}` });
  }

  if (response.status >= 400) {
    if (fs.existsSync(file)) {
      return sendFile(fs.readFileSync(file), 'application/octet-stream', 'STALE');
    }
    return reply.code(502).send({ error: `上游 HTTP ${response.status}` });
  }

  const buffer = response.buffer;
  if (!buffer.length) {
    return reply.code(502).send({ error: '上游返回空内容' });
  }

  // 明显是错误页/防盗链页时，不要把 HTML 当 jar 缓存
  const head = buffer.toString('latin1', 0, Math.min(buffer.length, 64)).trimStart().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html')) {
    return reply.code(502).send({ error: '上游返回了 HTML 页面，可能被拦截' });
  }

  if (expectedMd5) {
    const actual = md5hex(buffer);
    if (actual !== expectedMd5) {
      console.warn(`[asset] md5 不符: ${target} 期望 ${expectedMd5} 实际 ${actual}`);
    }
  }

  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, buffer);
    fs.renameSync(temp, file);
  } catch (error) {
    console.warn('[asset] 缓存写入失败:', error.message);
  }

  const contentType =
    response.contentType && !/^text\/html/i.test(response.contentType)
      ? response.contentType
      : guessContentType(target);
  return sendFile(buffer, contentType, 'MISS');
}

export function registerPublic(app) {
  app.options('/*', async (_req, reply) => {
    cors(reply);
    return reply.code(204).send();
  });

  app.get('/health', async (_req, reply) => {
    const sources = listSources();
    let children = 0;
    let enabledChildren = 0;
    let sites = 0;
    for (const source of sources) {
      for (const child of source.children || []) {
        children += 1;
        if (child.enabled) enabledChildren += 1;
        if (child.enabled && (child.status === 'ok' || child.status === 'stale')) {
          sites += child.siteCount || 0;
        }
      }
    }
    const publish = loadPublish();
    return reply.send({
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      sources: sources.length,
      enabledSources: sources.filter((source) => source.enabled).length,
      children,
      enabledChildren,
      sites,
      published: publish?.siteKeys?.length || 0,
      publishVersion: publish?.version || 0,
      publishedAt: publish?.createdAt || 0,
    });
  });

  app.get('/all', async (req, reply) => {
    const publish = loadPublish();
    const allowed = publish?.siteKeys || null;
    const { settings, entries, merged } = mergedFor(req, allowed);
    cors(reply);
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Tvbox-Sources', String(entries.length));
    reply.header('X-Tvbox-Sites', String(merged.stats.sites));
    reply.header('X-Tvbox-Published', allowed ? '1' : '0');
    reply.header('X-Tvbox-Version', String(publish?.version || 0));
    return reply.send(absolutize(merged.config, baseUrl(req, settings)));
  });

  app.get('/all-raw', async (req, reply) => {
    const { settings, entries, merged } = mergedFor(req, null);
    cors(reply);
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Tvbox-Sources', String(entries.length));
    reply.header('X-Tvbox-Sites', String(merged.stats.sites));
    reply.header('X-Tvbox-Published', '0');
    return reply.send(absolutize(merged.config, baseUrl(req, settings)));
  });

  app.get('/multiple', async (req, reply) => {
    const settings = loadSettings();
    const base = baseUrl(req, settings);
    const urls = [];
    for (const source of listSources()) {
      if (!source.enabled) continue;
      for (const child of source.children || []) {
        if (!child.enabled || (child.status !== 'ok' && child.status !== 'stale')) continue;
        urls.push({
          name: `${source.name} / ${child.name}`,
          url: `${base}/r/${source.id}/${child.id}/config.json`,
        });
      }
    }
    cors(reply);
    reply.header('Cache-Control', 'no-store');
    return reply.send({ urls });
  });

  app.get('/r/:sourceId/:childId/config.json', async (req, reply) => {
    const settings = loadSettings();
    const { sourceId, childId } = req.params;
    const config = readChildConfig(sourceId, childId);
    if (!config) return reply.code(404).send({ error: '配置不存在或尚未同步' });
    cors(reply);
    reply.header('Cache-Control', 'no-store');
    return reply.send(absolutize(config, baseUrl(req, settings)));
  });

  app.get('/files/proxy', async (req, reply) => serveAsset(req, reply));

  app.get('/favicon.ico', async (_req, reply) => reply.code(204).send());
}

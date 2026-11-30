import crypto from 'node:crypto';
import { adminHtml } from '../ui.js';
import {
  deleteChildConfig,
  deleteSource,
  getSource,
  hashId,
  listSources,
  saveSource,
} from '../store.js';
import { loadSettings, saveSettings } from '../settings.js';
import { isSyncing, syncAll, syncSource } from '../sync.js';

function samePassword(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function sourceIdFromUrl(url) {
  return hashId(url);
}

function normalizeHeaders(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('请求头必须是 JSON 对象');
    return parsed;
  }
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('请求头必须是 JSON 对象');
  return value;
}

function publicSource(source) {
  const { headers, ...rest } = source;
  return {
    ...rest,
    headerKeys: Object.keys(headers || {}),
    syncing: isSyncing(source.id),
  };
}

export function registerAdmin(app) {
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/admin')) return;
    const password = process.env.ADMIN_PASSWORD;
    if (!password) return;
    const header = String(req.headers.authorization || '');
    const match = /^Basic\s+(.+)$/i.exec(header);
    if (!match) {
      reply.header('WWW-Authenticate', 'Basic realm="tvbox-repo"');
      return reply.code(401).send({ error: '需要登录' });
    }
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    const index = decoded.indexOf(':');
    const pass = index >= 0 ? decoded.slice(index + 1) : '';
    if (!samePassword(pass, password)) {
      reply.header('WWW-Authenticate', 'Basic realm="tvbox-repo"');
      return reply.code(401).send({ error: '密码错误' });
    }
  });

  app.get('/admin', async (_req, reply) => {
    reply.type('text/html; charset=utf-8');
    return reply.send(adminHtml);
  });

  app.get('/admin/api/state', async (_req, reply) => {
    const settings = loadSettings();
    const sources = listSources().map(publicSource);
    reply.header('Cache-Control', 'no-store');
    return reply.send({ settings, sources });
  });

  app.post('/admin/api/sources', async (req, reply) => {
    const body = req.body || {};
    const url = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return reply.code(400).send({ error: '地址必须是 http/https' });
    let headers;
    try {
      headers = normalizeHeaders(body.headers);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
    const id = sourceIdFromUrl(url);
    if (getSource(id)) return reply.code(409).send({ error: '这个地址已经添加过了' });
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      // ignore
    }
    const source = {
      id,
      name: String(body.name || '').trim() || host || url,
      url,
      headers,
      enabled: true,
      status: 'idle',
      error: '',
      createdAt: Date.now(),
      lastSync: 0,
      children: [],
    };
    saveSource(source);
    syncSource(source).catch((error) => console.warn('[admin] sync failed:', error.message));
    return reply.code(202).send({ source: publicSource(source) });
  });

  app.post('/admin/api/sources/:id/sync', async (req, reply) => {
    const source = getSource(req.params.id);
    if (!source) return reply.code(404).send({ error: '源不存在' });
    if (isSyncing(source.id)) return reply.code(202).send({ source: publicSource(source) });
    syncSource(source).catch((error) => console.warn('[admin] sync failed:', error.message));
    return reply.code(202).send({ source: publicSource(source) });
  });

  app.patch('/admin/api/sources/:id', async (req, reply) => {
    const source = getSource(req.params.id);
    if (!source) return reply.code(404).send({ error: '源不存在' });
    const body = req.body || {};
    let needsSync = false;

    if (body.enabled !== undefined) source.enabled = Boolean(body.enabled);
    if (body.name !== undefined) source.name = String(body.name).trim() || source.name;
    if (body.headers !== undefined) {
      try {
        source.headers = normalizeHeaders(body.headers);
      } catch (error) {
        return reply.code(400).send({ error: error.message });
      }
    }
    if (body.url !== undefined) {
      const url = String(body.url).trim();
      if (!/^https?:\/\//i.test(url)) return reply.code(400).send({ error: '地址必须是 http/https' });
      if (url !== source.url) {
        source.url = url;
        for (const child of source.children || []) deleteChildConfig(source.id, child.id);
        source.children = [];
        source.status = 'idle';
        source.error = '';
        needsSync = true;
      }
    }

    saveSource(source);
    if (needsSync) syncSource(source).catch((error) => console.warn('[admin] sync failed:', error.message));
    return reply.send({ source: publicSource(source) });
  });

  app.delete('/admin/api/sources/:id', async (req, reply) => {
    const source = getSource(req.params.id);
    if (!source) return reply.code(404).send({ error: '源不存在' });
    deleteSource(source.id);
    return reply.send({ ok: true });
  });

  app.patch('/admin/api/sources/:id/children/:childId', async (req, reply) => {
    const source = getSource(req.params.id);
    if (!source) return reply.code(404).send({ error: '源不存在' });
    const child = (source.children || []).find((item) => item.id === req.params.childId);
    if (!child) return reply.code(404).send({ error: '子仓不存在' });
    if (req.body?.enabled !== undefined) child.enabled = Boolean(req.body.enabled);
    saveSource(source);
    return reply.send({ child });
  });

  app.post('/admin/api/settings', async (req, reply) => {
    const body = req.body || {};
    const allowed = ['maxTotalSites', 'maxChildren', 'maxSitesPerChild', 'autoSyncHours', 'publicBaseUrl', 'userAgent'];
    const patch = {};
    for (const key of allowed) {
      if (body[key] === undefined) continue;
      if (key === 'publicBaseUrl' || key === 'userAgent') patch[key] = String(body[key]).trim();
      else patch[key] = Math.max(0, Number(body[key]) || 0);
    }
    const settings = saveSettings(patch);
    return reply.send({ settings });
  });

  app.post('/admin/api/sync-all', async (_req, reply) => {
    syncAll().catch((error) => console.warn('[admin] sync-all failed:', error.message));
    return reply.code(202).send({ ok: true });
  });
}

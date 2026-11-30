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
import { collectEntries } from '../entries.js';
import { buildSiteIndex } from '../site-index.js';
import {
  getHealthRows,
  healthSummary,
  isHealthRunning,
  loadHealth,
  publishNow,
  runHealthCycle,
  setPin,
} from '../health.js';
import { loadPublish, rollbackPublish } from '../publish.js';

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

function publicSettings(settings) {
  const { bridgeToken, ...rest } = settings;
  return { ...rest, bridgeToken: '', bridgeTokenSet: Boolean(bridgeToken) };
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
    const publish = loadPublish();
    const index = buildSiteIndex(collectEntries());
    const health = loadHealth();
    reply.header('Cache-Control', 'no-store');
    return reply.send({
      settings: publicSettings(settings),
      sources,
      publish,
      health: healthSummary(index, health, publish),
    });
  });

  app.get('/admin/api/health', async (req, reply) => {
    const settings = loadSettings();
    const index = buildSiteIndex(collectEntries());
    const health = loadHealth();
    const publish = loadPublish();
    const summary = healthSummary(index, health, publish);
    const { total, rows } = getHealthRows(index, health, publish, settings, req.query || {});
    reply.header('Cache-Control', 'no-store');
    return reply.send({ summary, publish, total, rows });
  });

  app.post('/admin/api/health/run', async (req, reply) => {
    if (isHealthRunning()) return reply.code(202).send({ running: true });
    const body = req.body || {};
    const options = {
      sync: body.sync !== false,
      deep: body.deep !== false,
      publish: body.publish !== false,
    };
    runHealthCycle(options).catch((error) => console.warn('[admin] health run failed:', error.message));
    return reply.code(202).send({ running: true, options });
  });

  app.post('/admin/api/publish', async (_req, reply) => {
    if (isHealthRunning()) return reply.code(409).send({ error: '巡检进行中，请稍后再发布' });
    const publish = publishNow();
    return reply.send({ publish });
  });

  app.post('/admin/api/publish/rollback', async (_req, reply) => {
    const publish = rollbackPublish();
    if (!publish) return reply.code(400).send({ error: '没有可回滚的历史版本' });
    return reply.send({ publish });
  });

  app.patch('/admin/api/health/site', async (req, reply) => {
    const fullKey = String(req.body?.fullKey || '').trim();
    if (!fullKey) return reply.code(400).send({ error: '缺少 fullKey' });
    const pinned = req.body?.pinned;
    if (![null, undefined, 'include', 'exclude'].includes(pinned)) {
      return reply.code(400).send({ error: 'pinned 只能是 include / exclude / null' });
    }
    return reply.send({ record: setPin(fullKey, pinned) });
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
    const numberKeys = [
      'maxTotalSites',
      'maxChildren',
      'maxSitesPerChild',
      'autoSyncHours',
      'publishLimit',
      'perSourceLimit',
      'minScore',
      'failThreshold',
      'graceDays',
      'healthHour',
      'cmsProbeLimit',
      'cmsProbeConcurrency',
      'deepProbeLimit',
      'deepProbeConcurrency',
      'cmsProbeTimeoutMs',
      'deepProbeTimeoutMs',
    ];
    const stringKeys = ['publicBaseUrl', 'userAgent', 'bridgeUrl'];
    const patch = {};

    for (const key of numberKeys) {
      if (body[key] === undefined) continue;
      let value = Number(body[key]);
      if (!Number.isFinite(value)) value = 0;
      value = Math.max(0, value);
      if (key === 'healthHour') value = Math.min(23, value);
      if (key.endsWith('Concurrency')) value = Math.max(1, value);
      patch[key] = value;
    }
    for (const key of stringKeys) {
      if (body[key] !== undefined) patch[key] = String(body[key]).trim();
    }
    if (body.includeUnverified !== undefined) patch.includeUnverified = Boolean(body.includeUnverified);
    if (body.clearBridgeToken) patch.bridgeToken = '';
    else if (typeof body.bridgeToken === 'string' && body.bridgeToken.trim()) {
      patch.bridgeToken = body.bridgeToken.trim();
    }

    const settings = saveSettings(patch);
    return reply.send({ settings: publicSettings(settings) });
  });

  app.post('/admin/api/sync-all', async (_req, reply) => {
    syncAll().catch((error) => console.warn('[admin] sync-all failed:', error.message));
    return reply.code(202).send({ ok: true });
  });
}

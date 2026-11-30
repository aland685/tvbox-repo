import Fastify from 'fastify';
import { ensureDirs } from './store.js';
import { loadSettings } from './settings.js';
import { registerPublic } from './routes/public.js';
import { registerAdmin } from './routes/admin.js';
import { syncAll } from './sync.js';
import { startHealthScheduler } from './health.js';

const PORT = Number(process.env.PORT || 20250);
const HOST = process.env.HOST || '0.0.0.0';

ensureDirs();

const app = Fastify({
  logger: false,
  bodyLimit: 5 * 1024 * 1024,
  trustProxy: true,
});

// 允许空 body 的 POST/PATCH（管理页的“同步”按钮不带 body）
app.addHook('onRequest', async (req) => {
  if ((req.method === 'POST' || req.method === 'PATCH') && !req.headers['content-type']) {
    req.headers['content-type'] = 'application/json';
  }
});
app.removeContentTypeParser('application/json');
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  if (!body || !String(body).trim()) return done(null, {});
  try {
    done(null, JSON.parse(body));
  } catch (error) {
    error.statusCode = 400;
    done(error);
  }
});
app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => {
  if (!body || !String(body).trim()) return done(null, {});
  try {
    done(null, JSON.parse(body));
  } catch {
    done(null, {});
  }
});

registerPublic(app);
registerAdmin(app);

app.get('/', async (_req, reply) =>
  reply.send({
    name: 'tvbox-repo',
    version: '0.1.0',
    admin: '/admin',
    all: '/all',
    multiple: '/multiple',
    health: '/health',
  })
);

app.setErrorHandler((error, _req, reply) => {
  console.error('[error]', error);
  if (reply.sent) return;
  reply.code(error.statusCode || 500).send({ error: error.message || String(error) });
});

const settings = loadSettings();
if (settings.autoSyncHours > 0) {
  const interval = Math.max(1, settings.autoSyncHours) * 3600 * 1000;
  setInterval(() => {
    syncAll().catch((error) => console.warn('[auto-sync]', error.message));
  }, interval).unref();
  console.log(`[tvbox-repo] 自动同步：每 ${settings.autoSyncHours} 小时`);
}

await app.listen({ port: PORT, host: HOST });
console.log(`[tvbox-repo] http://127.0.0.1:${PORT}  管理页 /admin  入口 /all`);
startHealthScheduler();

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n[tvbox-repo] ${signal}，正在关闭`);
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

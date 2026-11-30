import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { getBridgeSiteKeys, parseCmsHealth, probeBridge, probeCms } from '../src/health.js';

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('parseCmsHealth：JSON / XML / 错误页', () => {
  assert.equal(parseCmsHealth('{"list":[],"class":[]}').ok, true);
  assert.equal(parseCmsHealth('{"data":{"list":[{"vod_id":1}]}}').ok, true);
  assert.equal(parseCmsHealth('<rss><list page="1"><video><id>1</id></video></list></rss>').ok, true);
  assert.equal(parseCmsHealth('<html>404</html>').ok, false);
  assert.equal(parseCmsHealth('{"code":1}').ok, false);
});

test('probeCms：HTTP CMS 探活', async () => {
  const { server, base } = await listen((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ list: [{ vod_id: 1 }], class: [{ type_id: 1 }] }));
  });
  try {
    const result = await probeCms(
      { site: { api: `${base}/api.php/provide/vod` }, source: { headers: {} } },
      { cmsProbeTimeoutMs: 3000, userAgent: 'test' }
    );
    assert.equal(result.ok, true);
    assert.equal(result.method, 'cms');
  } finally {
    server.close();
  }
});

test('probeBridge：成功、401、站点不存在', async () => {
  const { server, base } = await listen((req, res) => {
    if (req.url === '/api/site/load' && req.headers.authorization === 'Bearer t') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.statusCode = 401;
    res.end('{}');
  });
  try {
    const ok = await probeBridge(
      { fullKey: 'k' },
      { bridgeUrl: base, bridgeToken: 't', deepProbeTimeoutMs: 3000, userAgent: 'test' }
    );
    assert.equal(ok.ok, true);

    const bad = await probeBridge(
      { fullKey: 'k' },
      { bridgeUrl: base, bridgeToken: 'wrong', deepProbeTimeoutMs: 3000, userAgent: 'test' }
    );
    assert.equal(bad.ok, false);
    assert.match(bad.error, /Token/);
  } finally {
    server.close();
  }
});

test('getBridgeSiteKeys：读取桥接当前配置的 key', async () => {
  const { server, base } = await listen((req, res) => {
    if (req.url === '/api/sites') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ sites: [{ key: 'k1' }, { key: 'k2' }] }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  try {
    const keys = await getBridgeSiteKeys({
      bridgeUrl: base,
      bridgeToken: '',
      userAgent: 'test',
    });
    assert.ok(keys.has('k1'));
    assert.ok(keys.has('k2'));
  } finally {
    server.close();
  }
});

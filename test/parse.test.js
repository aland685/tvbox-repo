import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { decode2423, looseJson, scrapeNav } from '../src/parse.js';

test('looseJson 去掉注释、尾部广告和尾逗号', () => {
  const text = `// 说明
{
  "sites": [
    { "key": "a", "name": "A", "api": "csp_A" },
    { "key": "b", "name": "B", "api": "csp_B" },
  ],
}
<div>广告</div>`;
  const config = looseJson(text);
  assert.equal(config.sites.length, 2);
  assert.equal(config.sites[1].key, 'b');
});

test('looseJson 修复字符串里的裸换行', () => {
  const text = '{"name":"优\n酷","sites":[]}';
  const config = looseJson(text);
  assert.equal(config.name, '优\n酷');
});

test('looseJson 支持 <pre> 包裹', () => {
  const config = looseJson('<pre>{"sites":[{"key":"a"}]}</pre>');
  assert.equal(config.sites.length, 1);
});

test('looseJson 支持 base64 标记', () => {
  const payload = Buffer.from(JSON.stringify({ sites: [{ key: 'a' }] })).toString('base64');
  const config = looseJson(`abcd1234**${payload}`);
  assert.equal(config.sites.length, 1);
});

test('decode2423 往返', () => {
  const keyText = '1234567890123';
  const ivText = '9876543210123';
  const key = Buffer.from(keyText.padEnd(16, '0'), 'utf8');
  const iv = Buffer.from(ivText.padEnd(16, '0'), 'utf8');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  const plain = JSON.stringify({ sites: [{ key: 'a', name: 'A' }] });
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('hex');
  const raw = `2423${Buffer.from(keyText, 'utf8').toString('hex')}2324${encrypted}${Buffer.from(
    ivText,
    'utf8'
  ).toString('hex')}`;
  const decoded = decode2423(raw);
  assert.equal(JSON.parse(decoded).sites[0].key, 'a');
  assert.equal(looseJson(raw).sites[0].key, 'a');
});

test('scrapeNav 有复制项时优先只取复制项', () => {
  const html = `
    <div data-clipboard-text="http://a.example/tv"></div>
    <a href="/b.json">b</a>
  `;
  const urls = scrapeNav(html, 'https://nav.example/');
  assert.deepEqual(urls, ['http://a.example/tv']);
});

test('scrapeNav 没有复制项时提取相对链接和脚本里的配置地址', () => {
  const html = `
    <a href="/b.json">b</a>
    <script>var u = "https://c.example/c.json";</script>
    <img src="https://a.example/logo.png">
  `;
  const urls = scrapeNav(html, 'https://nav.example/');
  assert.ok(urls.includes('https://nav.example/b.json'));
  assert.ok(urls.includes('https://c.example/c.json'));
  assert.ok(!urls.some((url) => url.endsWith('.png')));
});

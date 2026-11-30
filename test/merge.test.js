import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/normalize.js';
import { mergeConfigs } from '../src/merge.js';

const base = 'https://example.com/repo/config.json';

function makeConfig(name, api) {
  return {
    spider: './spider.jar;md5;ABCDEF',
    sites: [
      { key: 'a', name: `${name}-A`, type: 3, api },
      { key: 'b', name: `${name}-B`, type: 1, api: 'https://cms.example/api.php/provide/vod/' },
    ],
    parses: [{ name: 'p', type: 1, url: 'https://parse.example/?url=' }],
    lives: [{ name: 'l', type: 0, url: 'https://live.example/list.m3u' }],
    flags: ['qq', 'qq'],
    warningText: '仅供学习',
  };
}

test('normalize 给无 jar 的站点下发全局 spider，并改写资源地址', () => {
  const normalized = normalizeConfig(makeConfig('x', 'csp_A'), base, 'src1');
  assert.equal(normalized.sites.length, 2);
  assert.match(normalized.sites[0].jar, /^\/files\/proxy\?/);
  assert.match(normalized.sites[1].jar, /^\/files\/proxy\?/);
  assert.equal(normalized.warning, '仅供学习');
});

test('normalize 把 JS api 和 URL ext 改成资源代理', () => {
  const config = {
    sites: [
      { key: 'js', name: 'JS', type: 3, api: './lib/drpy.js', ext: 'https://cdn.example/douban.js' },
    ],
  };
  const normalized = normalizeConfig(config, base, 'src1');
  assert.match(normalized.sites[0].api, /^\/files\/proxy\?/);
  assert.match(normalized.sites[0].ext, /^\/files\/proxy\?/);
});

test('merge 加前缀、保留 per-site jar、去重 parses/lives、清空全局 spider', () => {
  const one = normalizeConfig(makeConfig('one', 'csp_A'), base, 's1');
  const two = normalizeConfig(makeConfig('two', 'csp_B'), base, 's2');
  const merged = mergeConfigs(
    [
      { source: { id: 's1', name: 'S1' }, child: { id: 'c1', name: 'C1' }, config: one },
      { source: { id: 's2', name: 'S2' }, child: { id: 'c2', name: 'C2' }, config: two },
    ],
    { maxTotalSites: 100 }
  );
  assert.equal(merged.config.spider, '');
  assert.equal(merged.config.sites.length, 4);
  assert.ok(merged.config.sites.every((site) => site.key.includes('__')));
  assert.ok(merged.config.sites.every((site) => site.jar));
  assert.equal(merged.config.parses.length, 1);
  assert.equal(merged.config.lives.length, 1);
  assert.deepEqual(merged.config.flags, ['qq']);
});

test('merge 遵守总站点上限', () => {
  const one = normalizeConfig(makeConfig('one', 'csp_A'), base, 's1');
  const merged = mergeConfigs(
    [{ source: { id: 's1', name: 'S1' }, child: { id: 'c1', name: 'C1' }, config: one }],
    { maxTotalSites: 1 }
  );
  assert.equal(merged.config.sites.length, 1);
  assert.equal(merged.stats.truncated, true);
});

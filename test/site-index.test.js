import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteIndex } from '../src/site-index.js';

test('buildSiteIndex 生成与 /all 一致的 key，并处理重复 key', () => {
  const index = buildSiteIndex([
    {
      source: { id: 's1', name: 'S1' },
      child: { id: 'c1', name: 'C1' },
      config: {
        sites: [
          { key: 'a', name: 'A' },
          { key: 'b', name: 'B' },
          { key: 'a', name: 'A2' },
        ],
      },
    },
    {
      source: { id: 's2', name: 'S2' },
      child: { id: 'c2', name: 'C2' },
      config: { sites: [{ key: 'c', name: 'C' }] },
    },
  ]);
  assert.deepEqual(
    index.sites.map((item) => item.fullKey),
    ['s1_c1__a', 's1_c1__b', 's1_c1__a__2', 's2_c2__c']
  );
  assert.equal(index.byFullKey.get('s1_c1__a').site.name, 'A');
});

test('buildSiteIndex 保留中文和 emoji key', () => {
  const index = buildSiteIndex([
    {
      source: { id: 's1', name: 'S1' },
      child: { id: 'c1', name: 'C1' },
      config: { sites: [{ key: '豆瓣🔥', name: '豆瓣' }] },
    },
  ]);
  assert.equal(index.sites[0].fullKey, 's1_c1__豆瓣🔥');
});

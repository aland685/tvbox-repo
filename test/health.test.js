import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteIndex } from '../src/site-index.js';
import { buildPublishSet, scoreRecord, shouldPublish } from '../src/health.js';

const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;

function entries() {
  return [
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
  ];
}

function healthWith(records) {
  return { version: 1, lastRunAt: now, sites: records };
}

test('scoreRecord：成功的、最近的、低延迟的分数更高', () => {
  const good = scoreRecord({ checkCount: 2, successCount: 2, lastOkAt: now, latencyMs: 100 }, now);
  const unverified = scoreRecord(undefined, now);
  const bad = scoreRecord({ checkCount: 2, successCount: 0, failCount: 2, lastOkAt: 0 }, now);
  assert.ok(good > unverified);
  assert.ok(unverified > bad);
});

test('shouldPublish：宽限、阈值、pin', () => {
  const settings = { includeUnverified: true, failThreshold: 3, graceDays: 7 };
  assert.equal(shouldPublish(undefined, settings, now), true);
  assert.equal(shouldPublish({ pinned: 'exclude', ok: true, checkCount: 1 }, settings, now), false);
  assert.equal(shouldPublish({ pinned: 'include', ok: false, checkCount: 5, failCount: 9 }, settings, now), true);
  assert.equal(shouldPublish({ ok: false, checkCount: 1, failCount: 2 }, settings, now), true);
  assert.equal(shouldPublish({ ok: false, checkCount: 5, failCount: 3, lastOkAt: 0 }, settings, now), false);
  assert.equal(
    shouldPublish({ ok: false, checkCount: 5, failCount: 3, lastOkAt: now - DAY }, settings, now),
    true
  );
});

test('buildPublishSet：按分数排序、每源上限、总上限', () => {
  const index = buildSiteIndex(entries());
  const health = healthWith({
    s1_c1__a: { ok: true, checkCount: 2, successCount: 2, lastOkAt: now, latencyMs: 100 },
    s1_c1__b: { ok: false, checkCount: 5, failCount: 5, lastOkAt: 0 },
    s1_c1__a__2: { ok: true, checkCount: 1, successCount: 1, lastOkAt: now, latencyMs: 900 },
    s2_c2__c: { ok: true, checkCount: 1, successCount: 1, lastOkAt: now, latencyMs: 500 },
  });
  const set = buildPublishSet(
    index,
    health,
    { publishLimit: 2, perSourceLimit: 1, includeUnverified: true, failThreshold: 3, graceDays: 7 },
    now
  );
  assert.equal(set.siteKeys.length, 2);
  assert.equal(set.siteKeys[0], 's1_c1__a');
  assert.equal(set.siteKeys[1], 's2_c2__c');
  assert.equal(set.stats.excluded, 2);
});

test('buildPublishSet：pin include 优先，pin exclude 永不发布', () => {
  const index = buildSiteIndex(entries());
  const health = healthWith({
    s1_c1__a: { ok: true, checkCount: 2, successCount: 2, lastOkAt: now, latencyMs: 100 },
    s1_c1__b: { pinned: 'include', ok: false, checkCount: 5, failCount: 5, lastOkAt: 0 },
    s1_c1__a__2: { pinned: 'exclude', ok: true, checkCount: 2, successCount: 2, lastOkAt: now },
  });
  const set = buildPublishSet(
    index,
    health,
    { publishLimit: 2, perSourceLimit: 0, includeUnverified: true, failThreshold: 3, graceDays: 7 },
    now
  );
  assert.equal(set.siteKeys[0], 's1_c1__b');
  assert.ok(!set.siteKeys.includes('s1_c1__a__2'));
});

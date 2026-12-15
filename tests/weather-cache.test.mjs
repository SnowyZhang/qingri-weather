import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CACHE_TTL_MS,
  MAX_CACHED_LOCATIONS,
  cacheKeyForRegion,
  isCacheFresh,
  isCacheUsable,
  makeCacheEntry,
  pruneWeatherCache,
} from '../src/core/weather-cache.js';

const forecast = { current: { temperature: 1 }, hourly: [], daily: [{ date: '2026-12-15' }] };

test('有效的天气缓存仅在 TTL 内视为新鲜', () => {
  const entry = makeCacheEntry(forecast, 1_000_000);
  assert.equal(isCacheUsable(entry), true);
  assert.equal(isCacheFresh(entry, 1_000_000), true);
  assert.equal(isCacheFresh(entry, 1_000_000 + CACHE_TTL_MS - 1), true);
  assert.equal(isCacheFresh(entry, 1_000_000 + CACHE_TTL_MS), false);
  assert.equal(cacheKeyForRegion(110105), '110105');
});

test('损坏、缺字段或时间无效的缓存不会被使用', () => {
  for (const entry of [null, undefined, {}, { fetchedAt: 'x', forecast }, { fetchedAt: 1, forecast: {} }]) {
    assert.equal(isCacheUsable(entry), false);
    assert.equal(isCacheFresh(entry, 1), false);
  }
  assert.equal(isCacheUsable({ fetchedAt: 1, forecast: { ...forecast, daily: [] } }), false);
});

test('按最近使用时间只保留有限数量的地点缓存', () => {
  const cache = {};
  for (let i = 0; i < 10; i += 1) {
    cache[`code-${i}`] = makeCacheEntry(forecast, i * 1000);
  }
  cache.broken = { fetchedAt: 'not-a-number', forecast };
  const pruned = pruneWeatherCache(cache);
  assert.equal(Object.keys(pruned).length, MAX_CACHED_LOCATIONS);
  assert.deepEqual(Object.keys(pruned), ['code-9', 'code-8', 'code-7', 'code-6', 'code-5', 'code-4']);
  assert.deepEqual(pruneWeatherCache(null), {});
  assert.equal(Object.keys(pruneWeatherCache(cache, 2)).length, 2);
  assert.equal(Object.keys(cache).length, 11, '不修改传入对象');
});

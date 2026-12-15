/** 天气缓存的纯函数部分：便于控制请求频率，也便于离线时回退到上次结果。 */

export const CACHE_TTL_MS = 10 * 60 * 1000;
export const MAX_CACHED_LOCATIONS = 6;

export function cacheKeyForRegion(code) {
  return String(code);
}

export function isCacheUsable(entry) {
  return Boolean(
    entry
    && typeof entry.fetchedAt === 'number'
    && Number.isFinite(entry.fetchedAt)
    && entry.forecast
    && entry.forecast.current
    && Array.isArray(entry.forecast.hourly)
    && Array.isArray(entry.forecast.daily)
    && entry.forecast.daily.length > 0,
  );
}

export function isCacheFresh(entry, now = Date.now(), ttlMs = CACHE_TTL_MS) {
  return isCacheUsable(entry) && now - entry.fetchedAt < ttlMs;
}

export function makeCacheEntry(forecast, fetchedAt = Date.now()) {
  return { fetchedAt, forecast };
}

/**
 * 只保留最近 maxEntries 个地点的缓存，避免 chrome.storage.local 无限增长。
 * @param {Record<string, { fetchedAt: number }>} cache
 */
export function pruneWeatherCache(cache, maxEntries = MAX_CACHED_LOCATIONS) {
  const entries = Object.entries(cache ?? {})
    .filter(([, entry]) => isCacheUsable(entry))
    .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
    .slice(0, maxEntries);
  return Object.fromEntries(entries);
}

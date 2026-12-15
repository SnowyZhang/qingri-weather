/** 浏览器页面与 chrome.storage.local 之间的天气存取层。 */

import { fetchForecast } from '../core/weather-api.js';
import {
  MAX_CACHED_LOCATIONS,
  isCacheFresh,
  isCacheUsable,
  makeCacheEntry,
  pruneWeatherCache,
} from '../core/weather-cache.js';
import { STORAGE_KEYS } from '../core/storage-keys.js';

export class WeatherRepository {
  /**
   * @param {{
   *   storage: { get: (keys: string[]) => Promise<Record<string, any>>, set: (items: Record<string, any>) => Promise<void> },
   *   fetchImpl?: typeof fetchForecast,
   *   now?: () => number,
   * }} options
   */
  constructor({ storage, fetchImpl = fetchForecast, now = () => Date.now() }) {
    if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') {
      throw new TypeError('WeatherRepository 需要一个可用的 storage');
    }
    this.storage = storage;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cache = {};
  }

  /** 读取已保存的城市代码与天气缓存。 */
  async init() {
    const stored = await this.storage.get([STORAGE_KEYS.preferredRegion, STORAGE_KEYS.weatherCache]);
    const cache = stored?.[STORAGE_KEYS.weatherCache];
    this.cache = cache && typeof cache === 'object' && !Array.isArray(cache) ? cache : {};
    return { preferredRegionCode: stored?.[STORAGE_KEYS.preferredRegion] ?? null };
  }

  /** @param {string|number} regionCode */
  getCached(regionCode) {
    const entry = this.cache[String(regionCode)];
    return isCacheUsable(entry) ? entry : null;
  }

  /** @param {{ fetchedAt: number } | null} entry */
  isFresh(entry) {
    return isCacheFresh(entry, this.now());
  }

  /**
   * 请求最新天气并写入缓存；网络失败时不会破坏原有缓存。
   * @param {{ code: string|number, lat: number, lon: number }} region
   */
  async refresh(region) {
    const forecast = await this.fetchImpl({ latitude: region.lat, longitude: region.lon });
    const fetchedAt = this.now();
    this.cache[String(region.code)] = makeCacheEntry(forecast, fetchedAt);
    this.cache = pruneWeatherCache(this.cache, MAX_CACHED_LOCATIONS);

    let persisted = true;
    try {
      await this.storage.set({ [STORAGE_KEYS.weatherCache]: this.cache });
    } catch (error) {
      persisted = false;
      console.warn('[晴日] 天气缓存写入失败：', error);
    }
    return { forecast, fetchedAt, persisted };
  }

  /** @param {string|number} regionCode */
  async savePreferredRegion(regionCode) {
    try {
      await this.storage.set({ [STORAGE_KEYS.preferredRegion]: String(regionCode) });
      return true;
    } catch (error) {
      console.warn('[晴日] 城市偏好写入失败：', error);
      return false;
    }
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  WeatherApiError,
  buildForecastUrl,
  fetchForecast,
  getUpcomingHours,
  normalizeForecast,
} from '../src/core/weather-api.js';

const raw = JSON.parse(await readFile(new URL('./fixtures/beijing-forecast.json', import.meta.url), 'utf8'));

test('请求参数固定为中国时区、七天预报并只取页面需要的字段', () => {
  const url = new URL(buildForecastUrl({ latitude: 39.904989, longitude: 116.405285 }));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '39.904989');
  assert.equal(url.searchParams.get('longitude'), '116.405285');
  assert.equal(url.searchParams.get('timezone'), 'Asia/Shanghai');
  assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(url.searchParams.get('temperature_unit'), 'celsius');
  assert.equal(url.searchParams.get('wind_speed_unit'), 'kmh');
  assert.match(url.searchParams.get('current'), /temperature_2m/);
  assert.match(url.searchParams.get('hourly'), /precipitation_probability/);
  assert.match(url.searchParams.get('daily'), /uv_index_max/);
});

test('真实接口样本可被规范化为稳定结构', () => {
  const forecast = normalizeForecast(raw);
  assert.equal(forecast.timezone, 'Asia/Shanghai');
  assert.equal(forecast.current.time, '2026-12-15T15:15');
  assert.equal(forecast.current.temperature, -3.3);
  assert.equal(forecast.current.apparentTemperature, -7.2);
  assert.equal(forecast.current.humidity, 31);
  assert.equal(forecast.current.weatherCode, 2);
  assert.equal(forecast.current.isDay, true);
  assert.equal(forecast.current.windSpeed, 1.3);
  assert.equal(forecast.current.windDirection, 225);
  assert.equal(forecast.current.windGusts, 6.1);
  assert.equal(forecast.hourly.length, 168);
  assert.equal(forecast.daily.length, 7);
  assert.deepEqual(forecast.daily[0], {
    date: '2026-12-15',
    weatherCode: 3,
    temperatureMax: -3.2,
    temperatureMin: -12,
    precipitationProbability: 0,
    windSpeedMax: 8.5,
    uvIndexMax: 2.45,
  });
  assert.deepEqual(Object.keys(forecast.hourly[0]), [
    'time',
    'temperature',
    'precipitationProbability',
    'weatherCode',
    'isDay',
  ]);
});

test('未来 24 小时从当前小时开始并可以跨天', () => {
  const forecast = normalizeForecast(raw);
  const hours = getUpcomingHours(forecast);
  assert.equal(hours.length, 24);
  assert.equal(hours[0].time, '2026-12-15T15:00');
  assert.equal(hours.at(-1).time, '2026-12-16T14:00');
  assert.equal(getUpcomingHours(forecast, 3).length, 3);
  assert.deepEqual(getUpcomingHours({ hourly: [], current: { time: '' } }), []);
});

test('缺少关键字段或数组长度不一致时拒绝数据', () => {
  const missing = structuredClone(raw);
  delete missing.current.temperature_2m;
  assert.throws(() => normalizeForecast(missing), /temperature_2m/);

  const mismatch = structuredClone(raw);
  mismatch.daily.temperature_2m_max.pop();
  assert.throws(() => normalizeForecast(mismatch), /长度不一致/);

  assert.throws(() => normalizeForecast({}), /current/);
  assert.throws(() => normalizeForecast(null), /current/);
});

test('fetchForecast 使用注入的 fetch 并返回规范化结果', async () => {
  let calledUrl;
  let calledOptions;
  const fakeFetch = async (url, options) => {
    calledUrl = url;
    calledOptions = options;
    return new Response(JSON.stringify(raw), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const forecast = await fetchForecast({ latitude: 39.9, longitude: 116.4, fetchImpl: fakeFetch });
  assert.equal(forecast.current.temperature, -3.3);
  assert.match(calledUrl, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.equal(calledOptions.method, 'GET');
  assert.equal(calledOptions.cache, 'no-store');
  assert.equal(calledOptions.headers.Accept, 'application/json');
  assert.ok(calledOptions.signal instanceof AbortSignal);
});

test('网络异常、超时、HTTP 错误和坏数据都转换成可读的 WeatherApiError', async () => {
  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      fetchImpl: async () => { throw new TypeError('socket failed'); },
    }),
    (error) => error instanceof WeatherApiError && error.code === 'NETWORK' && /无法连接/.test(error.message),
  );

  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      fetchImpl: async () => new Response('{}', { status: 503 }),
    }),
    (error) => error instanceof WeatherApiError && error.code === 'HTTP' && error.status === 503 && /503/.test(error.message),
  );

  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      fetchImpl: async () => new Response('not-json', { status: 200 }),
    }),
    (error) => error instanceof WeatherApiError && error.code === 'INVALID_DATA' && /无法识别/.test(error.message),
  );

  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      fetchImpl: async () => new Response(JSON.stringify({ current: {} }), { status: 200 }),
    }),
    (error) => error instanceof WeatherApiError && error.code === 'INVALID_DATA' && /格式异常/.test(error.message),
  );

  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      timeoutMs: 15,
      fetchImpl: (url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          const abortError = new Error('aborted');
          abortError.name = 'AbortError';
          reject(abortError);
        }, { once: true });
      }),
    }),
    (error) => error instanceof WeatherApiError && error.code === 'TIMEOUT' && /超时/.test(error.message),
  );
});

test('外部 signal 取消时保留 AbortError 语义', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchForecast({
      latitude: 39.9,
      longitude: 116.4,
      signal: controller.signal,
      fetchImpl: async (_url, { signal }) => {
        if (signal.aborted) {
          const error = new Error('aborted');
          error.name = 'AbortError';
          throw error;
        }
        return new Response('{}');
      },
    }),
    (error) => error.name === 'AbortError',
  );
});

test('构造请求前校验经纬度', async () => {
  await assert.rejects(fetchForecast({ latitude: Number.NaN, longitude: 116 }), RangeError);
  await assert.rejects(fetchForecast({ latitude: 39, longitude: Infinity }), RangeError);
});

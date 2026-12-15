#!/usr/bin/env node
/**
 * 可选的真实网络冒烟测试：不依赖固定样本，直接请求 Open-Meteo 中国城市天气。
 * 运行：npm run test:live（需要能访问 api.open-meteo.com）
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describeWeather } from '../src/core/weather-codes.js';
import { formatTemp, formatWindSpeed, windDirectionLabel } from '../src/core/weather-format.js';
import { fetchForecast } from '../src/core/weather-api.js';
import { getFullPath } from '../src/core/regions.js';

const dataset = JSON.parse(await readFile(new URL('../data/china-regions.json', import.meta.url), 'utf8'));
const byCode = new Map(dataset.regions.map((region) => [region.code, region]));
const samples = [
  { code: '110000', note: '直辖市' },
  { code: '310000', note: '直辖市' },
  { code: '540100', note: '高原城市' },
  { code: '650100', note: '西北城市' },
  { code: '460300', note: '海岛城市' },
];

for (const sample of samples) {
  const region = byCode.get(sample.code);
  assert.ok(region, `城市库缺少 ${sample.code}`);
  const forecast = await fetchForecast({ latitude: region.lat, longitude: region.lon });
  const current = forecast.current;
  const today = forecast.daily[0];
  assert.equal(forecast.timezone, 'Asia/Shanghai');
  assert.equal(forecast.daily.length, 7);
  assert.ok(forecast.hourly.length >= 24);
  assert.ok(current.temperature > -60 && current.temperature < 60);
  assert.ok(current.humidity >= 0 && current.humidity <= 100);
  assert.ok(today.temperatureMax >= today.temperatureMin);
  assert.match(today.date, /^\d{4}-\d{2}-\d{2}$/);
  console.log(
    `${getFullPath(region)}（${sample.note}）：${formatTemp(current.temperature)} `
    + `${describeWeather(current.weatherCode, current.isDay).label}，`
    + `体感 ${formatTemp(current.apparentTemperature)}，`
    + `今日 ${formatTemp(today.temperatureMax)} / ${formatTemp(today.temperatureMin)}，`
    + `${windDirectionLabel(current.windDirection)} ${formatWindSpeed(current.windSpeed)}`,
  );
}

console.log('\nOpen-Meteo 实时接口冒烟测试通过（5 个城市）。');

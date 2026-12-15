import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeWeather,
  isRainCode,
  isSnowCode,
  isThunderCode,
  skyTheme,
  weatherKind,
} from '../src/core/weather-codes.js';

test('常见 WMO 代码映射为中文天气与图标类别', () => {
  const cases = [
    [0, '晴', 'clear'],
    [1, '晴间多云', 'partly'],
    [2, '多云', 'partly'],
    [3, '阴', 'cloudy'],
    [45, '雾', 'fog'],
    [61, '小雨', 'rain'],
    [75, '大雪', 'snow'],
    [81, '阵雨', 'rain'],
    [95, '雷阵雨', 'thunder'],
    [99, '雷阵雨伴大冰雹', 'thunder'],
  ];
  for (const [code, label, kind] of cases) {
    const info = describeWeather(code);
    assert.equal(info.label, label);
    assert.equal(info.kind, kind);
    assert.ok(info.story.length > 0);
  }
});

test('数字字符串也能识别；未知代码有安全兜底', () => {
  const numericString = describeWeather('3');
  assert.equal(numericString.code, 3);
  assert.equal(numericString.label, '阴');
  assert.equal(numericString.kind, 'cloudy');
  assert.equal(numericString.story, describeWeather(3).story);
  const unknown = describeWeather(999);
  assert.equal(unknown.label, '天气变化中');
  assert.equal(unknown.kind, 'cloudy');
  assert.equal(weatherKind(undefined), 'cloudy');
});

test('主卡片背景随天气与昼夜变化', () => {
  assert.equal(skyTheme(0, true), 'clear-day');
  assert.equal(skyTheme(0, false), 'clear-night');
  assert.equal(skyTheme(2, false), 'partly-night');
  assert.equal(skyTheme(3, false), 'cloudy-night');
  assert.equal(skyTheme(61, true), 'rain');
  assert.equal(skyTheme(61, false), 'rain');
  assert.equal(skyTheme(71, true), 'snow');
  assert.equal(skyTheme(95, true), 'thunder');
  assert.equal(skyTheme(45, true), 'fog');
});

test('夜间晴天使用另一句旁白', () => {
  assert.notEqual(describeWeather(0, true).story, describeWeather(0, false).story);
  assert.match(describeWeather(0, false).story, /夜空/);
});

test('降水与雷雨分类辅助函数', () => {
  for (const code of [51, 61, 80, 95]) assert.equal(isRainCode(code), true);
  for (const code of [0, 3, 71]) assert.equal(isRainCode(code), false);
  for (const code of [71, 75, 85, 86]) assert.equal(isSnowCode(code), true);
  for (const code of [0, 61]) assert.equal(isSnowCode(code), false);
  for (const code of [95, 96, 99]) assert.equal(isThunderCode(code), true);
  assert.equal(isThunderCode(61), false);
});

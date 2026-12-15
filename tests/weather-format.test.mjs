import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clockText,
  dateLine,
  formatTemp,
  formatWindSpeed,
  greetingForHour,
  hourInTimeZone,
  hourMinuteFromLocalIso,
  weekdayLabel,
  windDirectionLabel,
} from '../src/core/weather-format.js';

test('温度四舍五入并保留度数符号', () => {
  assert.equal(formatTemp(-3.3), '-3°');
  assert.equal(formatTemp(0), '0°');
  assert.equal(formatTemp(28.6), '29°');
  assert.equal(formatTemp(Number.NaN), '--°');
  assert.equal(formatTemp(undefined), '--°');
});

test('风速与风向格式化', () => {
  assert.equal(formatWindSpeed(1), '1 km/h');
  assert.equal(formatWindSpeed(12.34), '12.3 km/h');
  assert.equal(formatWindSpeed(Number.NaN), '--');
  assert.equal(windDirectionLabel(0), '北风');
  assert.equal(windDirectionLabel(45), '东北风');
  assert.equal(windDirectionLabel(90), '东风');
  assert.equal(windDirectionLabel(180), '南风');
  assert.equal(windDirectionLabel(225), '西南风');
  assert.equal(windDirectionLabel(270), '西风');
  assert.equal(windDirectionLabel(315), '西北风');
  assert.equal(windDirectionLabel(360), '北风');
  assert.equal(windDirectionLabel(Number.NaN), '');
});

test('星期标签：今天、明天、之后按日期计算', () => {
  assert.equal(weekdayLabel('2026-12-15', 0), '今天');
  assert.equal(weekdayLabel('2026-12-16', 1), '明天');
  assert.equal(weekdayLabel('2026-12-17', 2), '周四');
  assert.equal(weekdayLabel('2026-12-21', 6), '周一');
  assert.equal(weekdayLabel('not-a-date', 3), '--');
});

test('中国时区的时钟、日期和小时', () => {
  const instant = new Date('2026-12-15T07:06:00Z');
  assert.equal(clockText(instant), '15:06');
  assert.equal(dateLine(instant), '12月15日 · 星期二');
  assert.equal(hourInTimeZone(instant), 15);
  assert.equal(clockText(new Date('2026-12-15T16:30:00Z')), '00:30');
});

test('按小时给出问候语', () => {
  assert.equal(greetingForHour(5), '早上好');
  assert.equal(greetingForHour(10), '早上好');
  assert.equal(greetingForHour(11), '中午好');
  assert.equal(greetingForHour(12), '中午好');
  assert.equal(greetingForHour(13), '下午好');
  assert.equal(greetingForHour(17), '下午好');
  assert.equal(greetingForHour(18), '晚上好');
  assert.equal(greetingForHour(22), '晚上好');
  assert.equal(greetingForHour(23), '夜深了');
  assert.equal(greetingForHour(4), '夜深了');
});

test('从 Open-Meteo 本地时间字符串中取时分', () => {
  assert.equal(hourMinuteFromLocalIso('2026-12-15T15:00'), '15:00');
  assert.equal(hourMinuteFromLocalIso('2026-12-15T00:15'), '00:15');
  assert.equal(hourMinuteFromLocalIso(''), '--:--');
  assert.equal(hourMinuteFromLocalIso(null), '--:--');
});

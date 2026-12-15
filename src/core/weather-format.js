/** 页面和测试共用的小型格式化工具。 */

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WIND_DIRECTIONS = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
export const CHINA_TIMEZONE = 'Asia/Shanghai';

export function formatTemp(value) {
  return Number.isFinite(value) ? `${Math.round(value)}°` : '--°';
}

export function formatWindSpeed(value) {
  if (!Number.isFinite(value)) return '--';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded} km/h`;
}

export function windDirectionLabel(degrees) {
  if (!Number.isFinite(degrees)) return '';
  const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8;
  return WIND_DIRECTIONS[index];
}

/** 输入 YYYY-MM-DD，返回“今天 / 明天 / 周X”。 */
export function weekdayLabel(dateString, index = 0) {
  if (index === 0) return '今天';
  if (index === 1) return '明天';
  const time = Date.parse(`${dateString}T12:00:00+08:00`);
  if (!Number.isFinite(time)) return '--';
  return WEEKDAYS[new Date(time).getUTCDay()];
}

export function clockText(date = new Date(), timeZone = CHINA_TIMEZONE) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function dateLine(date = new Date(), timeZone = CHINA_TIMEZONE) {
  const monthDay = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    month: 'long',
    day: 'numeric',
  }).format(date);
  const weekday = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    weekday: 'long',
  }).format(date);
  return `${monthDay} · ${weekday}`;
}

export function hourInTimeZone(date = new Date(), timeZone = CHINA_TIMEZONE) {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return Number(hour);
}

export function greetingForHour(hour) {
  if (hour >= 5 && hour < 11) return '早上好';
  if (hour >= 11 && hour < 13) return '中午好';
  if (hour >= 13 && hour < 18) return '下午好';
  if (hour >= 18 && hour < 23) return '晚上好';
  return '夜深了';
}

export function formatPercent(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : '--';
}

export function formatUv(value) {
  return Number.isFinite(value) ? String(Math.round(value * 10) / 10) : '--';
}

export function formatHumidity(value) {
  return formatPercent(value);
}

/** 把本地时间字符串 "2026-12-15T15:00" 格式化为 "15:00"。 */
export function hourMinuteFromLocalIso(value) {
  if (typeof value !== 'string') return '--:--';
  const match = value.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : '--:--';
}

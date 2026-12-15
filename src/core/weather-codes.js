/**
 * WMO 天气代码 → 中文描述、图标类别与一句天气旁白。
 * 参考 Open-Meteo 的 WMO Weather interpretation codes。
 */

export const WEATHER_STORIES = Object.freeze({
  clear: '阳光正好，适合把心情也晒一晒。',
  partly: '云和阳光轮流值班，出门刚刚好。',
  cloudy: '云层铺满天空，把节奏放慢一点。',
  fog: '雾气朦胧，出行记得多看一眼路况。',
  rain: '雨声作伴，出门别忘了带伞。',
  snow: '下雪啦，注意脚下，也别忘了保暖。',
  thunder: '雷雨来去匆匆，先在室内躲一躲。',
});

const NIGHT_STORIES = Object.freeze({
  clear: '夜空很清透，晚风有点凉。',
  partly: '云影掠过夜空，适合慢慢收尾今天。',
  cloudy: '云层把夜色盖得严实，回家路上慢一点。',
});

/** @type {Record<number, { label: string, kind: string }>} */
export const WEATHER_CODE_INFO = Object.freeze({
  0: { label: '晴', kind: 'clear' },
  1: { label: '晴间多云', kind: 'partly' },
  2: { label: '多云', kind: 'partly' },
  3: { label: '阴', kind: 'cloudy' },
  45: { label: '雾', kind: 'fog' },
  48: { label: '雾凇', kind: 'fog' },
  51: { label: '小毛毛雨', kind: 'rain' },
  53: { label: '毛毛雨', kind: 'rain' },
  55: { label: '大毛毛雨', kind: 'rain' },
  56: { label: '冻毛毛雨', kind: 'rain' },
  57: { label: '强冻毛毛雨', kind: 'rain' },
  61: { label: '小雨', kind: 'rain' },
  63: { label: '中雨', kind: 'rain' },
  65: { label: '大雨', kind: 'rain' },
  66: { label: '小冻雨', kind: 'rain' },
  67: { label: '大冻雨', kind: 'rain' },
  71: { label: '小雪', kind: 'snow' },
  73: { label: '中雪', kind: 'snow' },
  75: { label: '大雪', kind: 'snow' },
  77: { label: '米雪', kind: 'snow' },
  80: { label: '小阵雨', kind: 'rain' },
  81: { label: '阵雨', kind: 'rain' },
  82: { label: '强阵雨', kind: 'rain' },
  85: { label: '小阵雪', kind: 'snow' },
  86: { label: '大阵雪', kind: 'snow' },
  95: { label: '雷阵雨', kind: 'thunder' },
  96: { label: '雷阵雨伴小冰雹', kind: 'thunder' },
  99: { label: '雷阵雨伴大冰雹', kind: 'thunder' },
});

/**
 * @param {unknown} code
 * @returns {'clear'|'partly'|'cloudy'|'fog'|'rain'|'snow'|'thunder'}
 */
export function weatherKind(code) {
  const info = WEATHER_CODE_INFO[Number(code)];
  return info ? info.kind : 'cloudy';
}

/**
 * @param {unknown} code
 * @param {boolean} [isDay]
 */
export function describeWeather(code, isDay = true) {
  const info = WEATHER_CODE_INFO[Number(code)];
  const kind = info ? info.kind : 'cloudy';
  const story = !isDay && NIGHT_STORIES[kind] ? NIGHT_STORIES[kind] : WEATHER_STORIES[kind];
  return {
    code: Number(code),
    label: info ? info.label : '天气变化中',
    kind,
    story,
  };
}

/**
 * 给主页主视觉卡片返回背景主题名。
 * 雨、雪、雷、雾等天气在夜间沿用同一套深色背景，仅替换插画。
 *
 * @param {unknown} code
 * @param {boolean} [isDay]
 */
export function skyTheme(code, isDay = true) {
  const kind = weatherKind(code);
  if (!isDay && ['clear', 'partly', 'cloudy'].includes(kind)) return `${kind}-night`;
  if (['clear', 'partly', 'cloudy'].includes(kind)) return `${kind}-day`;
  return kind;
}

export function isRainCode(code) {
  return weatherKind(code) === 'rain' || weatherKind(code) === 'thunder';
}

export function isSnowCode(code) {
  return weatherKind(code) === 'snow';
}

export function isThunderCode(code) {
  return weatherKind(code) === 'thunder';
}

/** Open-Meteo 预报接口封装：只请求中国天气主页真正会用到的字段。 */

export const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
export const CHINA_TIMEZONE = 'Asia/Shanghai';

export class WeatherApiError extends Error {
  /**
   * @param {'NETWORK'|'TIMEOUT'|'HTTP'|'INVALID_DATA'} code
   * @param {string} message
   * @param {{ cause?: unknown, status?: number }} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = 'WeatherApiError';
    this.code = code;
    this.status = options.status ?? null;
  }
}

/**
 * @param {{ latitude: number, longitude: number }} location
 */
export function buildForecastUrl({ latitude, longitude }) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,uv_index_max',
    timezone: CHINA_TIMEZONE,
    forecast_days: '7',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    precipitation_unit: 'mm',
  });
  return `${FORECAST_ENDPOINT}?${params.toString()}`;
}

function requireNumber(value, field) {
  const number = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(number)) throw new Error(`字段 ${field} 不是有效数字`);
  return number;
}

function optionalNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function requireString(value, field) {
  if (typeof value !== 'string' || !value) throw new Error(`字段 ${field} 缺失`);
  return value;
}

function requireArray(value, field) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`字段 ${field} 缺失或为空`);
  return value;
}

/**
 * 把 Open-Meteo 原始响应整理成稳定的内部结构，并验证关键字段。
 * 任何格式异常都会抛出普通 Error，由 fetchForecast 包装成 WeatherApiError。
 *
 * @param {any} raw
 */
export function normalizeForecast(raw) {
  const current = raw?.current;
  const hourly = raw?.hourly;
  const daily = raw?.daily;
  if (!current || !hourly || !daily) throw new Error('响应缺少 current / hourly / daily');

  const currentTime = requireString(current.time, 'current.time');
  const normalizedCurrent = {
    time: currentTime,
    temperature: requireNumber(current.temperature_2m, 'current.temperature_2m'),
    apparentTemperature: requireNumber(current.apparent_temperature, 'current.apparent_temperature'),
    humidity: requireNumber(current.relative_humidity_2m, 'current.relative_humidity_2m'),
    weatherCode: requireNumber(current.weather_code, 'current.weather_code'),
    isDay: Boolean(current.is_day),
    windSpeed: requireNumber(current.wind_speed_10m, 'current.wind_speed_10m'),
    windDirection: requireNumber(current.wind_direction_10m, 'current.wind_direction_10m'),
    windGusts: optionalNumber(current.wind_gusts_10m),
  };

  const hourlyTimes = requireArray(hourly.time, 'hourly.time');
  requireArray(hourly.temperature_2m, 'hourly.temperature_2m');
  requireArray(hourly.weather_code, 'hourly.weather_code');
  for (const field of ['temperature_2m', 'weather_code']) {
    if (hourly[field].length !== hourlyTimes.length) throw new Error(`hourly.${field} 长度不一致`);
  }
  const normalizedHourly = hourlyTimes.map((time, index) => ({
    time: requireString(time, `hourly.time[${index}]`),
    temperature: requireNumber(hourly.temperature_2m[index], `hourly.temperature_2m[${index}]`),
    precipitationProbability: optionalNumber(hourly.precipitation_probability?.[index]),
    weatherCode: requireNumber(hourly.weather_code[index], `hourly.weather_code[${index}]`),
    isDay: hourly.is_day?.[index] === undefined ? true : Boolean(hourly.is_day[index]),
  }));

  const dailyTimes = requireArray(daily.time, 'daily.time');
  const dailyRequired = ['weather_code', 'temperature_2m_max', 'temperature_2m_min'];
  for (const field of dailyRequired) {
    requireArray(daily[field], `daily.${field}`);
    if (daily[field].length !== dailyTimes.length) throw new Error(`daily.${field} 长度不一致`);
  }
  const normalizedDaily = dailyTimes.map((date, index) => {
    const tempMax = requireNumber(daily.temperature_2m_max[index], `daily.temperature_2m_max[${index}]`);
    const tempMin = requireNumber(daily.temperature_2m_min[index], `daily.temperature_2m_min[${index}]`);
    return {
      date: requireString(date, `daily.time[${index}]`),
      weatherCode: requireNumber(daily.weather_code[index], `daily.weather_code[${index}]`),
      temperatureMax: tempMax,
      temperatureMin: tempMin,
      precipitationProbability: optionalNumber(daily.precipitation_probability_max?.[index]),
      windSpeedMax: optionalNumber(daily.wind_speed_10m_max?.[index]),
      uvIndexMax: optionalNumber(daily.uv_index_max?.[index]),
    };
  });

  return {
    timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : CHINA_TIMEZONE,
    current: normalizedCurrent,
    hourly: normalizedHourly,
    daily: normalizedDaily,
  };
}

/**
 * @param {{
 *   latitude: number,
 *   longitude: number,
 *   fetchImpl?: typeof fetch,
 *   signal?: AbortSignal,
 *   timeoutMs?: number,
 * }} options
 */
export async function fetchForecast({
  latitude,
  longitude,
  fetchImpl = globalThis.fetch,
  signal,
  timeoutMs = 12_000,
}) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new RangeError('latitude 与 longitude 必须是有限数字');
  }
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl 必须是函数');

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    let response;
    try {
      response = await fetchImpl(buildForecastUrl({ latitude, longitude }), {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
    } catch (error) {
      if (timedOut) throw new WeatherApiError('TIMEOUT', '天气服务响应超时，请稍后重试。', { cause: error });
      if (signal?.aborted) throw error;
      throw new WeatherApiError('NETWORK', '无法连接天气服务，请检查网络后重试。', { cause: error });
    }

    if (!response.ok) {
      throw new WeatherApiError('HTTP', `天气服务暂时不可用（HTTP ${response.status}）。`, { status: response.status });
    }

    let raw;
    try {
      raw = await response.json();
    } catch (error) {
      if (timedOut) throw new WeatherApiError('TIMEOUT', '天气服务响应超时，请稍后重试。', { cause: error });
      throw new WeatherApiError('INVALID_DATA', '天气服务返回了无法识别的数据。', { cause: error });
    }

    try {
      return normalizeForecast(raw);
    } catch (error) {
      throw new WeatherApiError('INVALID_DATA', '天气数据格式异常，请稍后重试。', { cause: error });
    }
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * 从当前小时开始返回未来 count 个小时（默认 24 小时）。
 * @param {ReturnType<typeof normalizeForecast>} forecast
 * @param {number} [count]
 */
export function getUpcomingHours(forecast, count = 24) {
  const hourly = forecast?.hourly ?? [];
  if (!hourly.length) return [];
  const currentHour = String(forecast?.current?.time ?? '').slice(0, 13);
  let index = hourly.findIndex((entry) => entry.time.slice(0, 13) === currentHour);
  if (index < 0) {
    index = hourly.findIndex((entry) => entry.time.slice(0, 13) >= currentHour);
  }
  if (index < 0) index = 0;
  return hourly.slice(index, index + count);
}

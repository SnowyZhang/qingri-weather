import { buildClothingAdvice } from './core/advice.js';
import {
  getFullPath,
  getLevelLabel,
  getParentPath,
  indexRegionsByCode,
  pickRegionsByCode,
  searchRegions,
} from './core/regions.js';
import { DEFAULT_REGION_CODE, STORAGE_KEYS } from './core/storage-keys.js';
import { getUpcomingHours } from './core/weather-api.js';
import { describeWeather, skyTheme } from './core/weather-codes.js';
import {
  clockText,
  dateLine,
  formatPercent,
  formatTemp,
  formatWindSpeed,
  greetingForHour,
  hourInTimeZone,
  hourMinuteFromLocalIso,
  weekdayLabel,
  windDirectionLabel,
} from './core/weather-format.js';
import { WeatherRepository } from './services/weather-repository.js';
import { glyph } from './ui/glyphs.js';
import { weatherArt } from './ui/weather-art.js';

const HOT_CITIES = [
  { code: '110000', label: '北京', en: 'BEIJING' },
  { code: '310000', label: '上海', en: 'SHANGHAI' },
  { code: '440100', label: '广州', en: 'GUANGZHOU' },
  { code: '440300', label: '深圳', en: 'SHENZHEN' },
  { code: '510100', label: '成都', en: 'CHENGDU' },
  { code: '330100', label: '杭州', en: 'HANGZHOU' },
  { code: '420100', label: '武汉', en: 'WUHAN' },
  { code: '610100', label: '西安', en: "XI'AN" },
  { code: '320100', label: '南京', en: 'NANJING' },
  { code: '500000', label: '重庆', en: 'CHONGQING' },
];

const CITY_RESULT_LIMIT = 12;
const AUTO_RETRY_DELAY_MS = 3 * 60 * 1000;

const byId = (id) => document.getElementById(id);

const dom = {
  dashboard: byId('dashboard'),
  refreshButton: byId('refresh-button'),
  greeting: byId('greeting-title'),
  clock: byId('clock'),
  dateLine: byId('date-line'),
  weatherCard: byId('weather-card'),
  weatherLoading: byId('weather-loading'),
  weatherError: byId('weather-error'),
  weatherErrorMessage: byId('weather-error-message'),
  retryButton: byId('retry-button'),
  weatherContent: byId('weather-content'),
  locationButton: byId('location-button'),
  locationLabel: byId('weather-location'),
  updateStatus: byId('update-status'),
  updateStatusText: byId('update-status-text'),
  currentTemp: byId('current-temp'),
  conditionLabel: byId('condition-label'),
  feelsLike: byId('feels-like'),
  weatherStory: byId('weather-story'),
  weatherArt: byId('weather-art'),
  highLow: byId('metric-high-low'),
  rainChance: byId('metric-rain-chance'),
  humidity: byId('metric-humidity'),
  wind: byId('metric-wind'),
  adviceCard: byId('advice-card'),
  adviceLoading: byId('advice-loading'),
  advicePlaceholder: byId('advice-placeholder'),
  adviceContent: byId('advice-content'),
  adviceBasis: byId('advice-basis'),
  adviceTier: byId('advice-tier'),
  adviceSummary: byId('advice-summary'),
  adviceItems: byId('advice-items'),
  adviceTip: byId('advice-tip'),
  hourlyPanel: byId('hourly-panel'),
  hourlyList: byId('hourly-list'),
  hourlyEmpty: byId('hourly-empty'),
  weeklyPanel: byId('weekly-panel'),
  weeklyList: byId('weekly-list'),
  weeklyEmpty: byId('weekly-empty'),
  cityDialog: byId('city-dialog'),
  cityClose: byId('city-close'),
  citySearch: byId('city-search'),
  citySearchClear: byId('city-search-clear'),
  hotSection: byId('hot-cities-section'),
  hotCities: byId('hot-cities'),
  resultsSection: byId('city-results-section'),
  cityResults: byId('city-results'),
  cityResultsCount: byId('city-results-count'),
  cityEmpty: byId('city-empty'),
  cityEmptyQuery: byId('city-empty-query'),
  regionCount: byId('region-count'),
};

const repository = new WeatherRepository({ storage: chrome.storage.local });

const state = {
  regions: [],
  regionIndex: new Map(),
  region: null,
  forecast: null,
  fetchedAt: null,
  loading: false,
  requestSeq: 0,
  lastError: null,
  nextAutoRetryAt: 0,
  restoreLocationFocus: false,
  dialog: {
    trigger: null,
    query: '',
    results: [],
    hasMore: false,
    activeIndex: -1,
  },
};

/* ---------- 时钟与基础状态 ---------- */

function updateClock() {
  const now = new Date();
  dom.clock.textContent = clockText(now);
  dom.clock.dateTime = now.toISOString();
  dom.dateLine.textContent = dateLine(now);
  dom.greeting.textContent = `${greetingForHour(hourInTimeZone(now))}，今天也要好好照顾自己。`;
}

function setStatus(status, text, title = '') {
  dom.updateStatus.dataset.status = status;
  dom.updateStatusText.textContent = text;
  if (title) dom.updateStatus.title = title;
  else dom.updateStatus.removeAttribute('title');
}

function setRefreshBusy(busy) {
  dom.refreshButton.disabled = busy;
  dom.refreshButton.classList.toggle('is-spinning', busy);
  dom.refreshButton.setAttribute('aria-busy', String(busy));
}

function fetchedClock(timestamp) {
  return clockText(new Date(timestamp));
}

function updateRegionLabel(region) {
  const fullPath = getFullPath(region);
  dom.locationLabel.textContent = fullPath;
  dom.locationButton.title = `${fullPath} · 点击切换城市（快捷键 /）`;
}

function resetForecastPanels(message = '正在准备天气…') {
  dom.hourlyList.replaceChildren();
  dom.weeklyList.replaceChildren();
  dom.hourlyEmpty.hidden = false;
  dom.weeklyEmpty.hidden = false;
  dom.hourlyEmpty.textContent = message;
  dom.weeklyEmpty.textContent = message;
}

function showWeatherLoading() {
  document.title = '晴日 · 天气主页';
  dom.weatherCard.dataset.state = 'loading';
  dom.weatherLoading.hidden = false;
  dom.weatherError.hidden = true;
  dom.weatherContent.hidden = true;
  dom.adviceCard.dataset.state = 'loading';
  dom.adviceLoading.hidden = false;
  dom.advicePlaceholder.hidden = true;
  dom.adviceContent.hidden = true;
  dom.dashboard.setAttribute('aria-busy', 'true');
  dom.hourlyPanel.dataset.state = 'loading';
  dom.weeklyPanel.dataset.state = 'loading';
  resetForecastPanels('正在准备逐时天气…');
  setStatus('updating', '正在获取天气…');
}

function showWeatherError(error) {
  document.title = '晴日 · 天气主页';
  dom.weatherCard.dataset.state = 'error';
  dom.weatherCard.dataset.sky = 'cloudy-day';
  dom.weatherLoading.hidden = true;
  dom.weatherContent.hidden = true;
  dom.weatherError.hidden = false;
  dom.weatherErrorMessage.textContent = error?.message || '请检查网络后再试一次。';
  dom.adviceCard.dataset.state = 'error';
  dom.adviceLoading.hidden = true;
  dom.adviceContent.hidden = true;
  dom.advicePlaceholder.hidden = false;
  dom.dashboard.setAttribute('aria-busy', 'false');
  dom.hourlyPanel.dataset.state = 'error';
  dom.weeklyPanel.dataset.state = 'error';
  resetForecastPanels('天气恢复后，这里会显示最新预报。');
  setStatus('error', '暂时无法更新', error?.message || '');
}

/* ---------- 渲染天气 ---------- */

function applyForecast(forecast, fetchedAt, { offline = false, error = null, updating = false } = {}) {
  const region = state.region;
  if (!region) return;

  const current = forecast.current;
  const today = forecast.daily[0];
  const description = describeWeather(current.weatherCode, current.isDay);
  const advice = buildClothingAdvice({
    temperature: current.temperature,
    apparentTemperature: current.apparentTemperature,
    tempMax: today.temperatureMax,
    tempMin: today.temperatureMin,
    weatherCode: current.weatherCode,
    windSpeed: current.windSpeed,
    uvIndex: today.uvIndexMax,
    isDay: current.isDay,
  });

  dom.weatherLoading.hidden = true;
  dom.weatherError.hidden = true;
  dom.weatherContent.hidden = false;
  dom.weatherCard.dataset.state = 'ready';
  dom.weatherCard.dataset.sky = skyTheme(current.weatherCode, current.isDay);
  dom.weatherCard.setAttribute(
    'aria-label',
    `今日天气：${getFullPath(region)}，${description.label}，${formatTemp(current.temperature)}，体感 ${formatTemp(current.apparentTemperature)}`,
  );

  dom.currentTemp.textContent = formatTemp(current.temperature);
  dom.conditionLabel.textContent = description.label;
  dom.feelsLike.textContent = `体感 ${formatTemp(current.apparentTemperature)}`;
  dom.weatherStory.textContent = description.story;
  dom.weatherArt.innerHTML = weatherArt(current.weatherCode, current.isDay);
  dom.highLow.textContent = `${formatTemp(today.temperatureMax)} / ${formatTemp(today.temperatureMin)}`;
  dom.rainChance.textContent = formatPercent(today.precipitationProbability);
  dom.humidity.textContent = formatPercent(current.humidity);
  dom.wind.textContent = `${windDirectionLabel(current.windDirection)} ${formatWindSpeed(current.windSpeed)}`.trim();
  dom.wind.title = current.windGusts != null ? `阵风 ${formatWindSpeed(current.windGusts)}` : '';

  dom.adviceLoading.hidden = true;
  dom.advicePlaceholder.hidden = true;
  dom.adviceContent.hidden = false;
  dom.adviceCard.dataset.state = 'ready';
  dom.adviceBasis.textContent = advice.basis === 'apparent'
    ? `按体感温度 ${advice.basisTemp}°C 推荐`
    : `按当前气温 ${advice.basisTemp}°C 推荐`;
  dom.adviceTier.textContent = advice.tierLabel;
  dom.adviceSummary.textContent = advice.summary;
  dom.adviceItems.replaceChildren(...advice.items.map((item) => {
    const row = document.createElement('div');
    row.className = 'outfit-row';
    const label = document.createElement('dt');
    label.textContent = item.label;
    const value = document.createElement('dd');
    value.textContent = item.value;
    row.append(label, value);
    return row;
  }));
  dom.adviceTip.textContent = advice.tips.join(' ') || '穿衣以舒适为主，出门前再看看窗外。';

  const hours = getUpcomingHours(forecast, 24);
  dom.hourlyList.replaceChildren(...hours.map((entry, index) => createHourItem(entry, index)));
  dom.hourlyEmpty.hidden = hours.length > 0;
  dom.hourlyEmpty.textContent = hours.length > 0 ? '' : '暂无逐时天气数据，稍后刷新试试。';
  dom.hourlyPanel.dataset.state = hours.length > 0 ? 'ready' : 'error';

  const days = forecast.daily.slice(0, 7);
  dom.weeklyList.replaceChildren(...days.map((entry, index) => createWeekItem(entry, index)));
  dom.weeklyEmpty.hidden = days.length > 0;
  dom.weeklyEmpty.textContent = days.length > 0 ? '' : '暂无一周天气数据，稍后刷新试试。';
  dom.weeklyPanel.dataset.state = days.length > 0 ? 'ready' : 'error';

  dom.dashboard.setAttribute('aria-busy', 'false');
  document.title = `${formatTemp(current.temperature)} ${description.label} · ${getFullPath(region)} | 晴日`;
  if (state.restoreLocationFocus) {
    state.restoreLocationFocus = false;
    dom.locationButton.focus({ preventScroll: true });
  }

  if (offline) {
    setStatus(
      'stale',
      `更新失败 · 缓存 ${fetchedClock(fetchedAt)}`,
      error?.message || '网络不可用，当前展示的是上一次获取的天气。',
    );
  } else if (updating) {
    setStatus('updating', '正在更新…');
  } else {
    const time = fetchedClock(fetchedAt);
    setStatus('updated', `${time} 更新`, `数据更新于 ${time}`);
  }
}

function createHourItem(entry, index) {
  const description = describeWeather(entry.weatherCode, entry.isDay);
  const item = document.createElement('div');
  item.className = `hour-item${index === 0 ? ' is-now' : ''}`;
  item.setAttribute('role', 'listitem');
  item.dataset.testid = 'hour-item';
  const timeLabel = index === 0 ? '现在' : hourMinuteFromLocalIso(entry.time);
  item.title = `${index === 0 ? '现在' : hourMinuteFromLocalIso(entry.time)} · ${description.label} · ${formatTemp(entry.temperature)} · 降水概率 ${formatPercent(entry.precipitationProbability)}`;
  item.setAttribute('aria-label', item.title);

  const time = document.createElement('span');
  time.className = 'hour-time';
  time.textContent = timeLabel;

  const icon = document.createElement('span');
  icon.className = 'hour-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = weatherArt(entry.weatherCode, entry.isDay, { compact: true });

  const temperature = document.createElement('span');
  temperature.className = 'hour-temp';
  temperature.textContent = formatTemp(entry.temperature);

  const rain = document.createElement('span');
  rain.className = 'hour-rain';
  rain.innerHTML = glyph('drop', { size: 10 });
  const rainValue = document.createElement('span');
  rainValue.textContent = formatPercent(entry.precipitationProbability);
  rain.append(rainValue);

  item.append(time, icon, temperature, rain);
  return item;
}

function createWeekItem(entry, index) {
  const description = describeWeather(entry.weatherCode, true);
  const dayLabel = weekdayLabel(entry.date, index);
  const item = document.createElement('div');
  item.className = 'week-item';
  item.setAttribute('role', 'listitem');
  item.dataset.testid = 'week-item';
  item.title = `${dayLabel} · ${description.label} · 最高 ${formatTemp(entry.temperatureMax)}，最低 ${formatTemp(entry.temperatureMin)}，降水概率 ${formatPercent(entry.precipitationProbability)}`;
  item.setAttribute('aria-label', item.title);

  const head = document.createElement('div');
  head.className = 'week-head';
  const day = document.createElement('span');
  day.className = 'week-day';
  day.textContent = dayLabel;
  const rain = document.createElement('span');
  rain.className = 'week-rain';
  rain.textContent = `降水 ${formatPercent(entry.precipitationProbability)}`;
  head.append(day, rain);

  const main = document.createElement('div');
  main.className = 'week-main';
  const icon = document.createElement('span');
  icon.className = 'week-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = weatherArt(entry.weatherCode, true, { compact: true });
  const temps = document.createElement('span');
  temps.className = 'week-temps';
  const high = document.createElement('strong');
  high.textContent = formatTemp(entry.temperatureMax);
  const low = document.createElement('span');
  low.textContent = formatTemp(entry.temperatureMin);
  temps.append(high, low);
  main.append(icon, temps);

  item.append(head, main);
  return item;
}

/* ---------- 获取天气 ---------- */

async function refreshWeather({ force = false, reason = 'auto' } = {}) {
  const region = state.region;
  if (!region || state.loading) return;

  const existing = repository.getCached(region.code);
  if (!force && existing && repository.isFresh(existing)) {
    if (state.forecast !== existing.forecast || state.fetchedAt !== existing.fetchedAt) {
      state.forecast = existing.forecast;
      state.fetchedAt = existing.fetchedAt;
      applyForecast(existing.forecast, existing.fetchedAt);
    }
    return;
  }

  const requestId = ++state.requestSeq;
  const previous = state.forecast && state.fetchedAt
    ? { forecast: state.forecast, fetchedAt: state.fetchedAt }
    : existing;
  state.loading = true;
  setRefreshBusy(true);

  if (previous) {
    applyForecast(previous.forecast, previous.fetchedAt, { updating: true });
  } else {
    showWeatherLoading();
  }

  try {
    const { forecast, fetchedAt } = await repository.refresh(region);
    if (requestId !== state.requestSeq) return;
    state.forecast = forecast;
    state.fetchedAt = fetchedAt;
    state.lastError = null;
    state.nextAutoRetryAt = 0;
    applyForecast(forecast, fetchedAt);
  } catch (error) {
    if (requestId !== state.requestSeq) return;
    if (error?.name === 'AbortError') return;
    state.lastError = error;
    state.nextAutoRetryAt = Date.now() + AUTO_RETRY_DELAY_MS;
    const fallback = repository.getCached(region.code);
    if (fallback) {
      state.forecast = fallback.forecast;
      state.fetchedAt = fallback.fetchedAt;
      applyForecast(fallback.forecast, fallback.fetchedAt, { offline: true, error });
    } else {
      state.forecast = null;
      state.fetchedAt = null;
      showWeatherError(error);
    }
  } finally {
    if (requestId === state.requestSeq) {
      state.loading = false;
      setRefreshBusy(false);
    }
  }
}

/* ---------- 切换城市 ---------- */

async function selectRegion(code, { persist = true, closeDialog = true } = {}) {
  const region = state.regionIndex.get(String(code));
  if (!region) return;
  if (state.region?.code === region.code) {
    if (closeDialog) closeCityDialog();
    return;
  }

  // 让仍在途的旧城市请求失效，避免它返回后覆盖新城市。
  const wasDialogOpen = dom.cityDialog.open;
  state.requestSeq += 1;
  state.loading = false;
  setRefreshBusy(false);
  state.region = region;
  state.lastError = null;
  state.nextAutoRetryAt = 0;
  updateRegionLabel(region);
  if (persist) void repository.savePreferredRegion(region.code);
  if (closeDialog) closeCityDialog();
  if (wasDialogOpen) state.restoreLocationFocus = true;

  const cached = repository.getCached(region.code);
  if (cached && repository.isFresh(cached)) {
    state.forecast = cached.forecast;
    state.fetchedAt = cached.fetchedAt;
    applyForecast(cached.forecast, cached.fetchedAt);
    return;
  }

  if (cached) {
    state.forecast = cached.forecast;
    state.fetchedAt = cached.fetchedAt;
    void refreshWeather({ reason: 'city' });
    return;
  }

  state.forecast = null;
  state.fetchedAt = null;
  await refreshWeather({ reason: 'city' });
}

/* ---------- 城市选择对话框 ---------- */

function populateHotCities() {
  const hot = new Map(pickRegionsByCode(state.regions, HOT_CITIES.map((item) => item.code)).map((item) => [item.code, item]));
  const fragment = document.createDocumentFragment();
  for (const meta of HOT_CITIES) {
    const region = hot.get(meta.code);
    if (!region) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `hot-city${state.region?.code === region.code ? ' is-current' : ''}`;
    button.dataset.code = region.code;
    button.dataset.testid = 'hot-city';
    button.setAttribute('aria-label', `切换到${getFullPath(region)}${state.region?.code === region.code ? '（当前）' : ''}`);
    const name = document.createElement('span');
    name.className = 'hot-name';
    name.textContent = meta.label;
    const en = document.createElement('span');
    en.className = 'hot-en';
    en.textContent = meta.en;
    button.append(name, en);
    fragment.append(button);
  }
  dom.hotCities.replaceChildren(fragment);
}

function openCityDialog(trigger = null) {
  if (!state.regions.length || dom.cityDialog.open) return;
  state.dialog.trigger = trigger instanceof HTMLElement
    ? trigger
    : (document.activeElement instanceof HTMLElement ? document.activeElement : dom.locationButton);
  dom.citySearch.value = '';
  populateHotCities();
  setCityQuery('');
  dom.cityDialog.showModal();
  document.documentElement.classList.add('dialog-open');
  requestAnimationFrame(() => {
    if (dom.cityDialog.open) dom.citySearch.focus({ preventScroll: true });
  });
}

function closeCityDialog() {
  if (dom.cityDialog.open) dom.cityDialog.close();
  // close 事件是异步派发的；这里同步收尾，保证焦点立刻回到触发按钮。
  handleDialogClosed();
}

function handleDialogClosed() {
  document.documentElement.classList.remove('dialog-open');
  dom.citySearch.setAttribute('aria-expanded', 'false');
  const trigger = state.dialog.trigger;
  state.dialog.trigger = null;
  if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
}

function setCityQuery(rawValue) {
  const query = String(rawValue ?? '');
  state.dialog.query = query;
  dom.citySearchClear.hidden = query.length === 0;
  const normalized = query.trim();

  if (!normalized) {
    state.dialog.results = [];
    state.dialog.hasMore = false;
    state.dialog.activeIndex = -1;
    dom.hotSection.hidden = false;
    dom.resultsSection.hidden = true;
    dom.cityResults.replaceChildren();
    dom.cityResults.hidden = false;
    dom.cityEmpty.hidden = true;
    dom.cityResultsCount.textContent = '';
    dom.citySearch.setAttribute('aria-expanded', 'false');
    dom.citySearch.setAttribute('aria-activedescendant', '');
    return;
  }

  const matches = searchRegions(state.regions, normalized, { limit: CITY_RESULT_LIMIT + 1 });
  state.dialog.hasMore = matches.length > CITY_RESULT_LIMIT;
  state.dialog.results = matches.slice(0, CITY_RESULT_LIMIT);
  state.dialog.activeIndex = state.dialog.results.length > 0 ? 0 : -1;
  dom.hotSection.hidden = true;
  dom.resultsSection.hidden = false;
  dom.citySearch.setAttribute('aria-expanded', 'true');
  renderCityResults();
}

function renderCityResults() {
  const { results, hasMore, activeIndex, query } = state.dialog;
  dom.cityResults.replaceChildren();

  if (results.length === 0) {
    dom.cityResults.hidden = true;
    dom.cityEmpty.hidden = false;
    dom.cityEmptyQuery.textContent = query.trim();
    dom.cityResultsCount.textContent = '0 个匹配';
    dom.citySearch.setAttribute('aria-activedescendant', '');
    return;
  }

  dom.cityResults.hidden = false;
  dom.cityEmpty.hidden = true;
  dom.cityResultsCount.textContent = hasMore
    ? `匹配较多，显示前 ${CITY_RESULT_LIMIT} 个`
    : `找到 ${results.length} 个地点`;

  const fragment = document.createDocumentFragment();
  results.forEach((region, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.id = `city-option-${index}`;
    option.className = `city-option${index === activeIndex ? ' is-active' : ''}${state.region?.code === region.code ? ' is-current' : ''}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(index === activeIndex));
    option.tabIndex = -1;
    option.dataset.code = region.code;
    option.dataset.index = String(index);
    option.dataset.testid = 'city-option';

    const badge = document.createElement('span');
    badge.className = 'option-badge';
    badge.dataset.level = region.level;
    badge.textContent = getLevelLabel(region.level);

    const copy = document.createElement('span');
    copy.className = 'option-copy';
    const name = document.createElement('span');
    name.className = 'option-name';
    const nameText = document.createElement('span');
    nameText.textContent = region.name;
    name.append(nameText);
    if (state.region?.code === region.code) {
      const currentTag = document.createElement('span');
      currentTag.className = 'option-current-tag';
      currentTag.textContent = '当前';
      name.append(currentTag);
    }
    const path = document.createElement('span');
    path.className = 'option-path';
    path.textContent = region.level === 'province' ? '省级行政区' : getParentPath(region);
    copy.append(name, path);

    const arrow = document.createElement('span');
    arrow.className = 'option-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = glyph('arrow', { size: 17 });

    option.append(badge, copy, arrow);
    fragment.append(option);
  });
  dom.cityResults.append(fragment);
  syncActiveCityOption({ scroll: false });
}

function syncActiveCityOption({ scroll = true } = {}) {
  const { activeIndex } = state.dialog;
  const options = dom.cityResults.querySelectorAll('.city-option');
  for (const option of options) {
    const active = Number(option.dataset.index) === activeIndex;
    option.classList.toggle('is-active', active);
    option.setAttribute('aria-selected', String(active));
  }
  const activeOption = dom.cityResults.querySelector(`#city-option-${activeIndex}`);
  if (activeOption) {
    dom.citySearch.setAttribute('aria-activedescendant', activeOption.id);
    if (scroll) activeOption.scrollIntoView({ block: 'nearest' });
  } else {
    dom.citySearch.setAttribute('aria-activedescendant', '');
  }
}

function setActiveCityIndex(index, { scroll = true } = {}) {
  const count = state.dialog.results.length;
  if (count === 0) return;
  state.dialog.activeIndex = ((index % count) + count) % count;
  syncActiveCityOption({ scroll });
}

/* ---------- 事件绑定与启动 ---------- */

function bindEvents() {
  dom.refreshButton.addEventListener('click', () => {
    void refreshWeather({ force: true, reason: 'manual' });
  });
  dom.retryButton.addEventListener('click', () => {
    void refreshWeather({ force: true, reason: 'retry' });
  });
  dom.locationButton.addEventListener('click', () => openCityDialog(dom.locationButton));

  dom.cityClose.addEventListener('click', closeCityDialog);
  dom.cityDialog.addEventListener('close', handleDialogClosed);
  dom.cityDialog.addEventListener('cancel', (event) => {
    // 统一走 closeCityDialog：关闭、恢复焦点并清理页面状态。
    event.preventDefault();
    closeCityDialog();
  });
  dom.cityDialog.addEventListener('click', (event) => {
    if (event.target === dom.cityDialog) closeCityDialog();
  });
  dom.citySearch.addEventListener('input', () => setCityQuery(dom.citySearch.value));
  dom.citySearchClear.addEventListener('click', () => {
    dom.citySearch.value = '';
    setCityQuery('');
    dom.citySearch.focus({ preventScroll: true });
  });
  dom.citySearch.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    const { results, activeIndex } = state.dialog;
    if (event.key === 'ArrowDown') {
      if (results.length === 0) return;
      event.preventDefault();
      setActiveCityIndex(activeIndex < 0 ? 0 : activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      if (results.length === 0) return;
      event.preventDefault();
      setActiveCityIndex(activeIndex <= 0 ? results.length - 1 : activeIndex - 1);
    } else if (event.key === 'Enter') {
      if (results.length === 0 || activeIndex < 0) return;
      event.preventDefault();
      const region = results[activeIndex];
      if (region) void selectRegion(region.code);
    } else if (event.key === 'Escape') {
      // 搜索框会默认把第一次 Esc 用来清空输入；这里统一为直接关闭弹窗。
      event.preventDefault();
      event.stopPropagation();
      closeCityDialog();
    }
  });
  dom.cityResults.addEventListener('click', (event) => {
    const option = event.target.closest?.('.city-option');
    if (option) void selectRegion(option.dataset.code);
  });
  dom.cityResults.addEventListener('mouseover', (event) => {
    const option = event.target.closest?.('.city-option');
    if (!option) return;
    const index = Number(option.dataset.index);
    if (Number.isInteger(index) && index !== state.dialog.activeIndex) {
      setActiveCityIndex(index, { scroll: false });
    }
  });
  dom.hotCities.addEventListener('click', (event) => {
    const button = event.target.closest?.('.hot-city');
    if (button) void selectRegion(button.dataset.code);
  });

  window.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || dom.cityDialog.open) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    event.preventDefault();
    openCityDialog();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.region || state.loading) return;
    if (Date.now() < state.nextAutoRetryAt) return;
    if (!repository.isFresh(repository.getCached(state.region.code))) {
      void refreshWeather({ reason: 'visible' });
    }
  });

  window.addEventListener('online', () => {
    if (!state.region || state.loading) return;
    state.nextAutoRetryAt = 0;
    if (!repository.isFresh(repository.getCached(state.region.code))) {
      void refreshWeather({ reason: 'online' });
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const preferred = changes[STORAGE_KEYS.preferredRegion];
    if (preferred?.newValue && preferred.newValue !== state.region?.code && state.regionIndex.has(String(preferred.newValue))) {
      void selectRegion(preferred.newValue, { persist: false });
    }
  });
}

async function init() {
  updateClock();
  window.setInterval(updateClock, 15_000);
  bindEvents();

  try {
    const [response, stored] = await Promise.all([
      fetch(chrome.runtime.getURL('data/china-regions.json')),
      repository.init(),
    ]);
    if (!response.ok) throw new Error('城市数据加载失败，请重新加载本页。');
    const dataset = await response.json();
    if (!dataset || !Array.isArray(dataset.regions) || dataset.regions.length === 0) {
      throw new Error('城市数据为空，请重新加载本页。');
    }

    state.regions = dataset.regions;
    state.regionIndex = indexRegionsByCode(dataset.regions);
    dom.regionCount.textContent = String(dataset.count ?? dataset.regions.length);

    const preferred = stored.preferredRegionCode;
    const region = state.regionIndex.get(String(preferred))
      || state.regionIndex.get(DEFAULT_REGION_CODE)
      || dataset.regions[0];
    state.region = region;
    updateRegionLabel(region);
    populateHotCities();

    const cached = repository.getCached(region.code);
    if (cached) {
      state.forecast = cached.forecast;
      state.fetchedAt = cached.fetchedAt;
      if (repository.isFresh(cached)) {
        applyForecast(cached.forecast, cached.fetchedAt);
      } else {
        void refreshWeather({ reason: 'init' });
      }
    } else {
      // 不阻塞后续流程：地点选择弹窗（?pick=1）应当立即出现，不必等天气请求返回。
      void refreshWeather({ reason: 'init' });
    }

    const url = new URL(window.location.href);
    let shouldPick = false;
    if (url.searchParams.get('pick') === '1') {
      url.searchParams.delete('pick');
      shouldPick = true;
    }
    if (url.hash === '#cities') {
      url.hash = '';
      shouldPick = true;
    }
    if (shouldPick) {
      window.history.replaceState(null, '', url.href);
      openCityDialog();
    }
  } catch (error) {
    console.error('[晴日] 初始化失败：', error);
    state.loading = false;
    setRefreshBusy(false);
    showWeatherError(error instanceof Error ? error : new Error('页面初始化失败，请重新加载。'));
  }

  // 页面长时间开着时，缓存过期后会自动更新；失败后等待退避时间再试。
  window.setInterval(() => {
    if (document.visibilityState !== 'visible' || !state.region || state.loading) return;
    if (Date.now() < state.nextAutoRetryAt) return;
    if (!repository.isFresh(repository.getCached(state.region.code))) {
      void refreshWeather({ reason: 'interval' });
    }
  }, 60_000);
}

void init();

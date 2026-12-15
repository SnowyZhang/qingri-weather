import { buildClothingAdvice } from './core/advice.js';
import { getFullPath, indexRegionsByCode } from './core/regions.js';
import { DEFAULT_REGION_CODE } from './core/storage-keys.js';
import { describeWeather, skyTheme } from './core/weather-codes.js';
import { clockText, formatTemp } from './core/weather-format.js';
import { WeatherRepository } from './services/weather-repository.js';
import { weatherArt } from './ui/weather-art.js';

const byId = (id) => document.getElementById(id);

const dom = {
  shell: byId('popup-shell'),
  refreshButton: byId('popup-refresh'),
  weather: byId('popup-weather'),
  loading: byId('popup-loading'),
  error: byId('popup-error'),
  errorMessage: byId('popup-error-message'),
  retryButton: byId('popup-retry'),
  content: byId('popup-content'),
  locationButton: byId('popup-location'),
  locationLabel: byId('popup-location-label'),
  update: byId('popup-update'),
  temp: byId('popup-temp'),
  condition: byId('popup-condition'),
  feels: byId('popup-feels'),
  range: byId('popup-range'),
  art: byId('popup-art'),
  advice: byId('popup-advice'),
  adviceLoading: byId('popup-advice-loading'),
  adviceEmpty: byId('popup-advice-empty'),
  adviceContent: byId('popup-advice-content'),
  basis: byId('popup-basis'),
  tier: byId('popup-tier'),
  summary: byId('popup-summary'),
  items: byId('popup-items'),
  tip: byId('popup-tip'),
  openHome: byId('popup-open-home'),
  changeCity: byId('popup-change-city'),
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
};

function setStatus(status, text, title = '') {
  dom.update.dataset.status = status;
  dom.update.textContent = text;
  if (title) dom.update.title = title;
  else dom.update.removeAttribute('title');
}

function setBusy(busy) {
  dom.refreshButton.disabled = busy;
  dom.refreshButton.classList.toggle('is-spinning', busy);
  dom.refreshButton.setAttribute('aria-busy', String(busy));
}

function showLoading() {
  dom.shell.dataset.state = 'loading';
  dom.shell.setAttribute('aria-busy', 'true');
  dom.weather.dataset.state = 'loading';
  dom.loading.hidden = false;
  dom.error.hidden = true;
  dom.content.hidden = true;
  dom.advice.dataset.state = 'loading';
  dom.adviceLoading.hidden = false;
  dom.adviceEmpty.hidden = true;
  dom.adviceContent.hidden = true;
  setStatus('updating', '正在获取天气…');
}

function showError(error) {
  dom.shell.dataset.state = 'error';
  dom.shell.setAttribute('aria-busy', 'false');
  dom.weather.dataset.state = 'error';
  dom.weather.dataset.sky = 'cloudy-day';
  dom.loading.hidden = true;
  dom.content.hidden = true;
  dom.error.hidden = false;
  dom.errorMessage.textContent = error?.message || '请检查网络后再试一次。';
  dom.advice.dataset.state = 'error';
  dom.adviceLoading.hidden = true;
  dom.adviceContent.hidden = true;
  dom.adviceEmpty.hidden = false;
  setStatus('error', '暂时无法更新', error?.message || '');
}

function renderForecast(forecast, fetchedAt, { offline = false, error = null, updating = false } = {}) {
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

  const fullPath = getFullPath(region);
  dom.shell.dataset.state = 'ready';
  dom.shell.setAttribute('aria-busy', 'false');
  dom.weather.dataset.state = 'ready';
  dom.weather.dataset.sky = skyTheme(current.weatherCode, current.isDay);
  dom.loading.hidden = true;
  dom.error.hidden = true;
  dom.content.hidden = false;
  dom.locationLabel.textContent = fullPath;
  dom.locationButton.title = `切换城市 · 当前：${fullPath}`;
  dom.locationButton.setAttribute('aria-label', `切换城市，当前：${fullPath}`);
  dom.temp.textContent = formatTemp(current.temperature);
  dom.condition.textContent = description.label;
  dom.feels.textContent = `体感 ${formatTemp(current.apparentTemperature)}`;
  dom.range.textContent = `最高 ${formatTemp(today.temperatureMax)} · 最低 ${formatTemp(today.temperatureMin)}`;
  dom.art.innerHTML = weatherArt(current.weatherCode, current.isDay);

  dom.adviceLoading.hidden = true;
  dom.adviceEmpty.hidden = true;
  dom.adviceContent.hidden = false;
  dom.advice.dataset.state = 'ready';
  dom.basis.textContent = advice.basis === 'apparent'
    ? `按体感 ${advice.basisTemp}°C`
    : `按气温 ${advice.basisTemp}°C`;
  dom.tier.textContent = advice.tierLabel;
  dom.summary.textContent = advice.summary;
  dom.items.replaceChildren(...advice.items.map((item) => {
    const row = document.createElement('div');
    row.className = 'popup-outfit-row';
    const label = document.createElement('dt');
    label.textContent = item.label;
    const value = document.createElement('dd');
    value.textContent = item.value;
    row.append(label, value);
    return row;
  }));
  dom.tip.textContent = advice.tips.join(' ') || '穿衣以舒适为主，出门前再看看窗外。';

  if (offline) {
    setStatus('stale', '更新失败 · 缓存', error?.message || '网络不可用，当前展示的是上一次获取的天气。');
  } else if (updating) {
    setStatus('updating', '正在更新…');
  } else {
    const time = clockText(new Date(fetchedAt));
    setStatus('updated', `${time} 更新`, `数据更新于 ${time}`);
  }
}

async function refreshWeather({ force = false } = {}) {
  const region = state.region;
  if (!region || state.loading) return;

  const existing = repository.getCached(region.code);
  if (!force && existing && repository.isFresh(existing)) {
    if (state.forecast !== existing.forecast || state.fetchedAt !== existing.fetchedAt) {
      state.forecast = existing.forecast;
      state.fetchedAt = existing.fetchedAt;
      renderForecast(existing.forecast, existing.fetchedAt);
    }
    return;
  }

  const requestId = ++state.requestSeq;
  const previous = state.forecast && state.fetchedAt
    ? { forecast: state.forecast, fetchedAt: state.fetchedAt }
    : existing;
  state.loading = true;
  setBusy(true);
  if (previous) renderForecast(previous.forecast, previous.fetchedAt, { updating: true });
  else showLoading();

  try {
    const { forecast, fetchedAt } = await repository.refresh(region);
    if (requestId !== state.requestSeq) return;
    state.forecast = forecast;
    state.fetchedAt = fetchedAt;
    renderForecast(forecast, fetchedAt);
  } catch (error) {
    if (requestId !== state.requestSeq) return;
    if (error?.name === 'AbortError') return;
    const fallback = repository.getCached(region.code);
    if (fallback) {
      state.forecast = fallback.forecast;
      state.fetchedAt = fallback.fetchedAt;
      renderForecast(fallback.forecast, fallback.fetchedAt, { offline: true, error });
    } else {
      state.forecast = null;
      state.fetchedAt = null;
      showError(error);
    }
  } finally {
    if (requestId === state.requestSeq) {
      state.loading = false;
      setBusy(false);
    }
  }
}

function openNewtab(suffix = '') {
  const url = `${chrome.runtime.getURL('newtab.html')}${suffix}`;
  try {
    chrome.tabs.create({ url }, () => window.close());
  } catch {
    window.location.href = url;
  }
}

function bindEvents() {
  dom.refreshButton.addEventListener('click', () => void refreshWeather({ force: true }));
  dom.retryButton.addEventListener('click', () => void refreshWeather({ force: true }));
  dom.openHome.addEventListener('click', () => openNewtab());
  dom.changeCity.addEventListener('click', () => openNewtab('?pick=1'));
  dom.locationButton.addEventListener('click', () => openNewtab('?pick=1'));
}

async function init() {
  bindEvents();
  try {
    const [response, stored] = await Promise.all([
      fetch(chrome.runtime.getURL('data/china-regions.json')),
      repository.init(),
    ]);
    if (!response.ok) throw new Error('城市数据加载失败，请重新加载。');
    const dataset = await response.json();
    if (!dataset || !Array.isArray(dataset.regions) || dataset.regions.length === 0) {
      throw new Error('城市数据为空，请重新加载。');
    }
    state.regions = dataset.regions;
    state.regionIndex = indexRegionsByCode(dataset.regions);
    state.region = state.regionIndex.get(String(stored.preferredRegionCode))
      || state.regionIndex.get(DEFAULT_REGION_CODE)
      || dataset.regions[0];
    updateLocationPreview();

    const cached = repository.getCached(state.region.code);
    if (cached) {
      state.forecast = cached.forecast;
      state.fetchedAt = cached.fetchedAt;
      if (repository.isFresh(cached)) renderForecast(cached.forecast, cached.fetchedAt);
      else void refreshWeather();
    } else {
      void refreshWeather();
    }
  } catch (error) {
    console.error('[晴日] 弹窗初始化失败：', error);
    state.loading = false;
    setBusy(false);
    showError(error instanceof Error ? error : new Error('页面初始化失败，请重新打开。'));
  }
}

function updateLocationPreview() {
  if (!state.region) return;
  const fullPath = getFullPath(state.region);
  dom.locationLabel.textContent = fullPath;
  dom.locationButton.title = `切换城市 · 当前：${fullPath}`;
  dom.locationButton.setAttribute('aria-label', `切换城市，当前：${fullPath}`);
}

void init();

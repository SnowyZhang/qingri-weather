#!/usr/bin/env node
/**
 * 端到端验收：使用已安装的 Microsoft Edge（或 Chrome）加载真实的界包，
 * 接管 chrome://newtab，并用拦截的 Open-Meteo 响应做可重复的 UI 验证。
 *
 * 运行：npm run test:e2e
 * 可选环境变量：
 *   E2E_CHANNEL=chrome     改用已安装的 Chrome（默认 msedge）
 *   E2E_HEADED=1           显示浏览器窗口（默认无界面）
 *
 * 说明：Chrome 137+ / Edge 137+ 已移除 --load-extension 启动参数，
 * 这里通过官方 CDP 的 Extensions.loadUnpacked 命令加载扩展；
 * 这要求测试用浏览器版本支持 --enable-unsafe-extension-debugging（Chrome/Edge 139+）。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import axe from 'axe-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREENSHOT_DIR = path.join(ROOT, 'docs', 'screenshots');
const RESULTS_DIR = path.join(ROOT, 'test-results');
const PROFILE_DIR = path.join(RESULTS_DIR, 'e2e-profile');
const CHANNEL = process.env.E2E_CHANNEL || 'msedge';
const HEADLESS = process.env.E2E_HEADED !== '1';
const SCREENSHOTS_ENABLED = process.env.E2E_NO_SCREENSHOTS !== '1';

const manifest = JSON.parse(await readFile(path.join(ROOT, 'manifest.json'), 'utf8'));
const extensionId = computeExtensionId(manifest.key);
const baseForecast = JSON.parse(await readFile(path.join(ROOT, 'tests', 'fixtures', 'beijing-forecast.json'), 'utf8'));

function computeExtensionId(publicKeyBase64) {
  const digest = createHash('sha256').update(Buffer.from(publicKeyBase64, 'base64')).digest('hex').slice(0, 32);
  return [...digest].map((char) => String.fromCharCode(97 + Number.parseInt(char, 16))).join('');
}

function makeVariant(overrides) {
  const raw = structuredClone(baseForecast);
  raw.current.temperature_2m = overrides.temperature;
  raw.current.apparent_temperature = overrides.apparentTemperature;
  raw.current.weather_code = overrides.weatherCode;
  raw.current.is_day = 1;
  raw.current.relative_humidity_2m = overrides.humidity;
  raw.current.wind_speed_10m = overrides.windSpeed;
  raw.current.wind_direction_10m = overrides.windDirection;
  raw.current.wind_gusts_10m = overrides.windGusts;

  const delta = overrides.temperature - baseForecast.current.temperature_2m;
  raw.hourly.temperature_2m = baseForecast.hourly.temperature_2m.map((value) => Math.round((value + delta) * 10) / 10);
  raw.hourly.weather_code = raw.hourly.weather_code.map(() => overrides.weatherCode);
  raw.hourly.is_day = raw.hourly.time.map((time) => {
    const hour = Number(time.slice(11, 13));
    return hour >= 6 && hour < 18 ? 1 : 0;
  });
  raw.hourly.precipitation_probability = raw.hourly.time.map((_, index) => (overrides.weatherCode === 61 ? (index % 2 === 0 ? 80 : 65) : 0));
  raw.daily.temperature_2m_max[0] = overrides.max;
  raw.daily.temperature_2m_min[0] = overrides.min;
  raw.daily.weather_code[0] = overrides.weatherCode;
  raw.daily.weather_code[1] = overrides.weatherCode;
  raw.daily.uv_index_max[0] = overrides.uv;
  raw.daily.precipitation_probability_max[0] = overrides.rainChance;
  raw.daily.wind_speed_10m_max[0] = overrides.windSpeedMax;
  return raw;
}

const changchunForecast = makeVariant({
  temperature: 8.2,
  apparentTemperature: 6.4,
  weatherCode: 2,
  humidity: 48,
  windSpeed: 9.5,
  windDirection: 135,
  windGusts: 20,
  windSpeedMax: 19,
  max: 10.2,
  min: -2.1,
  uv: 4.1,
  rainChance: 20,
});

const shanghaiForecast = makeVariant({
  temperature: 18.5,
  apparentTemperature: 17.6,
  weatherCode: 61,
  humidity: 88,
  windSpeed: 16.2,
  windDirection: 110,
  windGusts: 27.4,
  windSpeedMax: 24,
  max: 21,
  min: 15.2,
  uv: 3.2,
  rainChance: 80,
});

function forecastFor(latitude, longitude) {
  if (latitude > 42.5 && latitude < 45.5 && longitude > 123.5 && longitude < 127) return changchunForecast;
  if (latitude > 30.5 && latitude < 32 && longitude > 120.3 && longitude < 122.5) return shanghaiForecast;
  return baseForecast;
}

const argv = process.argv.slice(2);
const selectedSteps = new Set(argv.filter((arg) => !arg.startsWith('--')));
let stepCounter = 0;
const stepResults = [];

async function step(name, fn) {
  stepCounter += 1;
  if (selectedSteps.size > 0 && !selectedSteps.has(String(stepCounter))) return;
  const startedAt = Date.now();
  try {
    await fn();
    stepResults.push({ name, ok: true });
    console.log(`  ✓ ${stepCounter}. ${name} (${Date.now() - startedAt}ms)`);
  } catch (error) {
    stepResults.push({ name, ok: false });
    console.error(`  ✗ ${stepCounter}. ${name}`);
    throw error;
  }
}

const pageErrors = [];
const unexpectedConsoleErrors = [];

function observePage(page, label) {
  page.on('pageerror', (error) => pageErrors.push(`${label}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // 断网场景下浏览器会为失败的请求打印资源错误；这是测试故意制造的。
    if (/Failed to load resource|net::ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(text)) return;
    unexpectedConsoleErrors.push(`${label}: ${text}`);
  });
}

async function waitForWeather(page, expectedLocation) {
  await page.waitForFunction((label) => {
    const card = document.querySelector('[data-testid="weather-card"]');
    const location = document.querySelector('[data-testid="location-label"]')?.textContent?.trim();
    const refresh = document.querySelector('[data-testid="refresh-button"]');
    return card?.dataset.state === 'ready'
      && (!label || location === label)
      && refresh instanceof HTMLButtonElement
      && !refresh.disabled;
  }, expectedLocation, { timeout: 15_000 });
}

async function assertText(locator, expected, message) {
  assert.equal((await locator.textContent()).trim(), expected, message);
}

async function runAxe(page, label) {
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((item) => ({
      id: item.id,
      impact: item.impact,
      help: item.help,
      targets: item.nodes.slice(0, 6).map((node) => node.target.join(' ')),
    }));
  });
  console.log(`    axe[${label}]：${violations.length} 项违规`);
  for (const violation of violations) {
    console.log(`      - [${violation.impact}] ${violation.id}：${violation.help} → ${violation.targets.join(' | ')}`);
  }
  const blocking = violations.filter((item) => item.impact === 'serious' || item.impact === 'critical');
  assert.equal(blocking.length, 0, `axe[${label}] 存在严重可访问性问题：${blocking.map((item) => item.id).join(', ')}`);
  return violations;
}

rmSync(PROFILE_DIR, { recursive: true, force: true });
await mkdir(PROFILE_DIR, { recursive: true });
await mkdir(SCREENSHOT_DIR, { recursive: true });
await mkdir(RESULTS_DIR, { recursive: true });

const scenario = {
  fail: false,
  delayMs: 70,
  calls: [],
};

let context;
let activePage = null;
let exitCode = 0;

try {
  console.log(`使用 ${CHANNEL}（${HEADLESS ? '无界面' : '有界面'}）加载扩展…`);
  context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: CHANNEL,
    headless: HEADLESS,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check'],
  });

  const browser = context.browser();
  assert.ok(browser, '无法获取持久化浏览器实例');
  const cdp = await browser.newBrowserCDPSession();
  let loaded;
  try {
    loaded = await cdp.send('Extensions.loadUnpacked', { path: ROOT });
  } catch (error) {
    throw new Error(`加载未打包扩展失败：${error.message}\n请确认 ${CHANNEL} 版本支持扩展调试接口（Chrome/Edge 139+），或设置 E2E_CHANNEL=chrome。`);
  }
  assert.equal(loaded.id, extensionId, 'CDP 返回的扩展 ID 应与 manifest.key 推导出的 ID 一致');
  await cdp.detach().catch(() => {});

  await context.route('https://api.open-meteo.com/**', async (route) => {
    try {
      const url = new URL(route.request().url());
      const latitude = Number(url.searchParams.get('latitude'));
      const longitude = Number(url.searchParams.get('longitude'));
      scenario.calls.push({ latitude, longitude, at: Date.now() });
      if (scenario.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, scenario.delayMs));
      if (scenario.fail) {
        await route.abort('failed');
        return;
      }
      assert.equal(url.searchParams.get('timezone'), 'Asia/Shanghai', '请求应固定使用中国标准时间');
      assert.equal(url.searchParams.get('forecast_days'), '7', '请求应包含七天预报');
      await route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify(forecastFor(latitude, longitude)),
      });
    } catch (error) {
      if (!/Target.*closed|Route is already handled|Cannot find context/i.test(error.message)) throw error;
    }
  });

  const page = await context.newPage();
  activePage = page;
  observePage(page, '主页');

  await step('打开 chrome://newtab 即进入晴日天气主页', async () => {
    await page.goto('chrome://newtab/', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(`chrome-extension://${extensionId}/newtab.html`, { timeout: 15_000 });
    await waitForWeather(page, '北京市');
    assert.equal(await page.title(), '-3° 多云 · 北京市 | 晴日');
    assert.equal(scenario.calls.length, 1, '首次打开应只请求一次天气');
    const firstCall = scenario.calls[0];
    assert.ok(Math.abs(firstCall.latitude - 39.90499) < 0.001);
    assert.ok(Math.abs(firstCall.longitude - 116.40529) < 0.001);
  });

  await step('首屏展示今日天气、生活指标与默认北京天气', async () => {
    await assertText(page.locator('[data-testid="location-label"]'), '北京市');
    await assertText(page.locator('[data-testid="current-temp"]'), '-3°');
    await assertText(page.locator('[data-testid="condition-label"]'), '多云');
    await assertText(page.locator('[data-testid="feels-like"]'), '体感 -7°');
    await assertText(page.locator('[data-testid="weather-story"]'), '云和阳光轮流值班，出门刚刚好。');
    await assertText(page.locator('[data-testid="high-low"]'), '-3° / -12°');
    await assertText(page.locator('[data-testid="rain-chance"]'), '0%');
    await assertText(page.locator('[data-testid="humidity"]'), '31%');
    await assertText(page.locator('[data-testid="wind"]'), '西南风 1.3 km/h');
    assert.equal(await page.locator('[data-testid="weather-card"]').getAttribute('data-sky'), 'partly-day');
    assert.match(await page.locator('[data-testid="weather-art"]').innerHTML(), /<svg[^>]+class="art-svg"/);
    assert.equal(await page.locator('.hourly-panel').getAttribute('data-state'), 'ready');
    assert.equal(await page.locator('.weekly-panel').getAttribute('data-state'), 'ready');
  });

  await step('逐时与一周预报数量、当前时段与文案正确', async () => {
    const hours = page.locator('[data-testid="hour-item"]');
    assert.equal(await hours.count(), 24);
    assert.equal((await hours.first().locator('.hour-time').textContent()).trim(), '现在');
    assert.ok(await hours.first().evaluate((node) => node.classList.contains('is-now')));
    assert.equal((await hours.nth(1).locator('.hour-time').textContent()).trim(), '16:00');
    assert.equal((await hours.last().locator('.hour-time').textContent()).trim(), '14:00');
    const weeks = page.locator('[data-testid="week-item"]');
    assert.equal(await weeks.count(), 7);
    assert.equal((await weeks.first().locator('.week-day').textContent()).trim(), '今天');
    assert.equal((await weeks.nth(1).locator('.week-day').textContent()).trim(), '明天');
    assert.equal((await weeks.nth(2).locator('.week-day').textContent()).trim(), '周四');
  });

  await step('穿搭建议按体感温度分档，并给出温差提醒', async () => {
    await assertText(page.locator('[data-testid="advice-tier"]'), '严寒');
    await assertText(page.locator('[data-testid="advice-basis"]'), '按体感温度 -7°C 推荐');
    await assertText(page.locator('[data-testid="advice-summary"]'), '冷意很明显，把自己裹得暖暖的再出门。');
    const rows = page.locator('[data-testid="advice-items"] .outfit-row');
    assert.equal(await rows.count(), 4);
    assert.deepEqual(await rows.locator('dt').allTextContents(), ['上装', '下装', '鞋履', '配饰']);
    assert.match(await rows.first().locator('dd').textContent(), /长款羽绒服/);
    const tip = (await page.locator('[data-testid="advice-tip"]').textContent()).trim();
    assert.match(tip, /昼夜温差约 9°C/);
    assert.match(tip, /围巾/);
  });

  await step('桌面 1440×900 首屏无横向溢出且主要区域完整可见', async () => {
    const metrics = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    }));
    assert.equal(metrics.scrollWidth, 1440);
    assert.ok(metrics.scrollHeight <= metrics.height + 1, `页面高度 ${metrics.scrollHeight} 应不超过视口 ${metrics.height}`);
    const weeklyBottom = await page.locator('.weekly-panel').evaluate((node) => node.getBoundingClientRect().bottom);
    assert.ok(weeklyBottom <= 900, `一周预报底部 ${weeklyBottom} 应在首屏内`);
    if (SCREENSHOTS_ENABLED) await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home.png'), fullPage: true });
  });

  await step('主页通过 WCAG A/AA 自动可访问性扫描', async () => {
    await runAxe(page, '主页');
  });

  await step('点击地点打开城市选择，展示热门城市与收录数量', async () => {
    await page.locator('[data-testid="location-button"]').click();
    await page.waitForSelector('[data-testid="city-dialog"][open]');
    assert.equal(await page.locator('[data-testid="hot-city"]').count(), 10);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'city-search', '打开弹窗后焦点应进入搜索框');
    assert.match((await page.locator('[data-testid="hot-cities-section"]').textContent()), /北京/);
    await assertText(page.locator('#region-count'), '3259');
    assert.equal(await page.locator('[data-testid="city-search"]').getAttribute('aria-expanded'), 'false');
  });

  await step('搜索“朝阳区”能区分北京与长春的同名区县', async () => {
    const search = page.locator('[data-testid="city-search"]');
    await search.fill('朝阳区');
    await page.waitForSelector('[data-testid="city-option"]');
    const options = page.locator('[data-testid="city-option"]');
    assert.equal(await options.count(), 2);
    assert.equal(await options.nth(0).getAttribute('data-code'), '110105');
    assert.equal(await options.nth(1).getAttribute('data-code'), '220104');
    assert.match(await options.nth(0).textContent(), /朝阳区/);
    assert.match(await options.nth(0).textContent(), /北京市/);
    assert.match(await options.nth(1).textContent(), /吉林省 · 长春市/);
    await assertText(page.locator('[data-testid="city-results-count"]'), '找到 2 个地点');
    assert.equal(await search.getAttribute('aria-expanded'), 'true');
    assert.equal(await search.getAttribute('aria-activedescendant'), 'city-option-0');
    assert.equal(await page.locator('.city-option.is-active').getAttribute('data-code'), '110105');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'city-search');
    assert.equal(await page.locator('[data-testid="hot-cities-section"]').isVisible(), false);
    if (SCREENSHOTS_ENABLED) await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'city-picker.png') });
  });

  await step('城市选择弹窗通过 WCAG A/AA 自动可访问性扫描', async () => {
    await runAxe(page, '城市选择');
  });

  await step('方向键选择长春朝阳区并回车，天气、穿搭与缓存同步更新', async () => {
    const beforeCalls = scenario.calls.length;
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('[data-testid="city-search"]')?.getAttribute('aria-activedescendant') === 'city-option-1');
    assert.equal(await page.locator('.city-option.is-active').getAttribute('data-code'), '220104');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
    await waitForWeather(page, '吉林省 · 长春市 · 朝阳区');
    await assertText(page.locator('[data-testid="current-temp"]'), '8°');
    await assertText(page.locator('[data-testid="condition-label"]'), '多云');
    await assertText(page.locator('[data-testid="feels-like"]'), '体感 6°');
    await assertText(page.locator('[data-testid="advice-tier"]'), '冷');
    await assertText(page.locator('[data-testid="advice-basis"]'), '按体感温度 6°C 推荐');
    assert.match(await page.locator('[data-testid="advice-tip"]').textContent(), /昼夜温差约 12°C/);
    assert.equal(scenario.calls.length, beforeCalls + 1);
    const call = scenario.calls.at(-1);
    assert.ok(Math.abs(call.latitude - 43.86491) < 0.001);
    assert.ok(Math.abs(call.longitude - 125.31804) < 0.001);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'location-button', '关闭弹窗后焦点回到触发按钮');
    const stored = await page.evaluate(() => new Promise((resolve) => chrome.storage.local.get(['qingri.preferredRegionCode', 'qingri.weatherCache.v1'], resolve)));
    assert.equal(stored['qingri.preferredRegionCode'], '220104');
    assert.ok(stored['qingri.weatherCache.v1']['220104'].forecast.current);
  });

  await step('刷新页面后保留城市，并在 10 分钟缓存期内直接复用上次天气', async () => {
    const beforeCalls = scenario.calls.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForWeather(page, '吉林省 · 长春市 · 朝阳区');
    await assertText(page.locator('[data-testid="current-temp"]'), '8°');
    await assertText(page.locator('[data-testid="advice-tier"]'), '冷');
    await page.waitForTimeout(250);
    assert.equal(scenario.calls.length, beforeCalls, '缓存新鲜时重新打开主页不应再次请求天气');
  });

  await step('手动刷新失败时保留缓存天气，并明确标注更新失败与缓存时间', async () => {
    scenario.fail = true;
    scenario.delayMs = 220;
    await page.locator('[data-testid="refresh-button"]').click();
    await page.waitForSelector('[data-testid="update-status"][data-status="updating"]');
    await page.waitForSelector('[data-testid="update-status"][data-status="stale"]', { timeout: 10_000 });
    assert.match(await page.locator('[data-testid="update-status"]').textContent(), /更新失败 · 缓存/);
    assert.ok((await page.locator('[data-testid="update-status"]').getAttribute('title')).includes('无法连接天气服务'));
    await assertText(page.locator('[data-testid="current-temp"]'), '8°');
    assert.equal(await page.locator('[data-testid="weather-content"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="weather-error"]').isVisible(), false);
    await waitForWeather(page, '吉林省 · 长春市 · 朝阳区');

    scenario.fail = false;
    scenario.delayMs = 80;
    await page.locator('[data-testid="refresh-button"]').click();
    await page.waitForSelector('[data-testid="update-status"][data-status="updated"]', { timeout: 10_000 });
    await waitForWeather(page, '吉林省 · 长春市 · 朝阳区');
    assert.match((await page.locator('[data-testid="update-status"]').textContent()).trim(), /更新$/);
  });

  await step('首次打开且无网络时显示错误状态与重试按钮', async () => {
    scenario.fail = true;
    scenario.delayMs = 30;
    await page.evaluate(() => new Promise((resolve) => chrome.storage.local.clear(resolve)));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="weather-card"][data-state="error"]', { timeout: 10_000 });
    assert.equal(await page.locator('[data-testid="weather-error"]').isVisible(), true);
    assert.match(await page.locator('[data-testid="weather-error-message"]').textContent(), /无法连接天气服务/);
    assert.equal(await page.locator('[data-testid="retry-button"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="weather-content"]').isVisible(), false);
    assert.equal(await page.locator('[data-testid="advice-placeholder"]').isVisible(), true);
    await page.waitForFunction(() => !document.querySelector('[data-testid="refresh-button"]').disabled);
    assert.equal(await page.locator('.weekly-panel').getAttribute('data-state'), 'error');
  });

  await step('网络恢复后点击重试，主页回到默认北京并恢复正常状态', async () => {
    scenario.fail = false;
    scenario.delayMs = 80;
    const beforeCalls = scenario.calls.length;
    await page.locator('[data-testid="retry-button"]').click();
    await waitForWeather(page, '北京市');
    await assertText(page.locator('[data-testid="current-temp"]'), '-3°');
    await assertText(page.locator('[data-testid="advice-tier"]'), '严寒');
    assert.equal(scenario.calls.length, beforeCalls + 1);
    assert.equal(await page.locator('[data-testid="weather-error"]').isVisible(), false);
  });

  await step('用快捷键 / 打开搜索，拼音 chongqing 找到重庆市，Esc 后可回到触发元素', async () => {
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    await page.keyboard.press('/');
    await page.waitForSelector('[data-testid="city-dialog"][open]');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'city-search');
    await page.keyboard.type('chongqing', { delay: 10 });
    await page.waitForSelector('[data-testid="city-option"]');
    const options = page.locator('[data-testid="city-option"]');
    assert.equal(await options.count(), 1);
    assert.equal(await options.first().getAttribute('data-code'), '500000');
    assert.match(await options.first().textContent(), /重庆市/);
    assert.match(await options.first().textContent(), /省级/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);

    await page.locator('[data-testid="location-button"]').click();
    await page.waitForSelector('[data-testid="city-dialog"][open]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'location-button');
  });

  await step('多关键词“北京 朝阳”可选中北京市朝阳区', async () => {
    await page.locator('[data-testid="location-button"]').click();
    await page.waitForSelector('[data-testid="city-dialog"][open]');
    await page.locator('[data-testid="city-search"]').fill('北京 朝阳');
    await page.waitForSelector('[data-testid="city-option"]');
    assert.equal(await page.locator('[data-testid="city-option"]').first().getAttribute('data-code'), '110105');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
    await waitForWeather(page, '北京市 · 朝阳区');
    await assertText(page.locator('[data-testid="current-temp"]'), '-3°');
    await assertText(page.locator('[data-testid="advice-tier"]'), '严寒');
    const call = scenario.calls.at(-1);
    assert.ok(Math.abs(call.latitude - 39.92149) < 0.001);
    assert.ok(Math.abs(call.longitude - 116.48641) < 0.001);
  });

  await step('点击热门城市“上海”切换为小雨天气，并显示雨具与穿搭建议', async () => {
    await page.locator('[data-testid="location-button"]').click();
    await page.waitForSelector('[data-testid="hot-city"]');
    await page.locator('[data-testid="hot-city"][data-code="310000"]').click();
    await page.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
    await waitForWeather(page, '上海市');
    await assertText(page.locator('[data-testid="current-temp"]'), '19°');
    await assertText(page.locator('[data-testid="condition-label"]'), '小雨');
    await assertText(page.locator('[data-testid="feels-like"]'), '体感 18°');
    await assertText(page.locator('[data-testid="rain-chance"]'), '80%');
    await assertText(page.locator('[data-testid="humidity"]'), '88%');
    await assertText(page.locator('[data-testid="advice-tier"]'), '微凉');
    await assertText(page.locator('[data-testid="advice-basis"]'), '按体感温度 18°C 推荐');
    assert.equal(await page.locator('[data-testid="weather-card"]').getAttribute('data-sky'), 'rain');
    assert.ok(await page.locator('[data-testid="weather-art"] .art-rain').count() > 0, '雨天主插画应包含雨滴');
    const tip = (await page.locator('[data-testid="advice-tip"]').textContent()).trim();
    assert.match(tip, /有雨，记得带伞/);
    assert.match(tip, /早晚偏凉|薄外套|针织开衫/);
  });

  await step('工具栏弹窗共享所选城市与缓存，给出精简天气和穿搭', async () => {
    const popup = await context.newPage();
    observePage(popup, '弹窗');
    await popup.setViewportSize({ width: 376, height: 720 });
    const beforeCalls = scenario.calls.length;
    await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
    await popup.waitForSelector('[data-testid="popup-weather"][data-state="ready"]');
    await popup.waitForTimeout(220);
    assert.equal(scenario.calls.length, beforeCalls, '弹窗应复用新鲜的共享缓存，不重复请求');
    await assertText(popup.locator('[data-testid="popup-location-label"]'), '上海市');
    await assertText(popup.locator('[data-testid="popup-temp"]'), '19°');
    await assertText(popup.locator('[data-testid="popup-condition"]'), '小雨');
    await assertText(popup.locator('[data-testid="popup-feels"]'), '体感 18°');
    await assertText(popup.locator('[data-testid="popup-range"]'), '最高 21° · 最低 15°');
    await assertText(popup.locator('[data-testid="popup-tier"]'), '微凉');
    await assertText(popup.locator('[data-testid="popup-basis"]'), '按体感 18°C');
    assert.equal(await popup.locator('[data-testid="popup-items"] .popup-outfit-row').count(), 4);
    assert.match(await popup.locator('[data-testid="popup-tip"]').textContent(), /有雨，记得带伞/);
    assert.equal(await popup.locator('[data-testid="popup-weather"]').getAttribute('data-sky'), 'rain');
    const layout = await popup.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      shellWidth: document.getElementById('popup-shell')?.getBoundingClientRect().width,
      clipped: (document.getElementById('popup-shell')?.scrollHeight ?? 0) > (document.getElementById('popup-shell')?.clientHeight ?? 0) + 1,
    }));
    assert.equal(layout.innerWidth, 376);
    assert.equal(layout.scrollWidth, 376);
    assert.equal(layout.shellWidth, 376);
    assert.equal(layout.clipped, false, '弹窗内容不应被垂直裁切');
    await runAxe(popup, '工具栏弹窗');
    if (SCREENSHOTS_ENABLED) await popup.locator('#popup-shell').screenshot({ path: path.join(SCREENSHOT_DIR, 'popup.png') });

    const [pickedPage] = await Promise.all([
      context.waitForEvent('page'),
      popup.locator('[data-testid="change-city"]').click(),
    ]);
    activePage = pickedPage;
    observePage(pickedPage, '切换城市新标签');
    await pickedPage.waitForSelector('[data-testid="city-dialog"][open]', { timeout: 12_000 });
    const pickedUrl = new URL(pickedPage.url());
    assert.equal(pickedUrl.protocol, 'chrome-extension:');
    assert.equal(pickedUrl.pathname, '/newtab.html');
    assert.equal(pickedUrl.searchParams.has('pick'), false, '打开弹窗后应清理 URL 中的 pick 参数');
    assert.equal(await pickedPage.locator('[data-testid="city-search"]').evaluate((node) => node === document.activeElement), true);
    await pickedPage.keyboard.press('Escape');
    await pickedPage.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
  });

  await step('390px 手机宽度下主页不横向溢出，预报可横向滚动', async () => {
    const mobile = activePage;
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.goto(`chrome-extension://${extensionId}/newtab.html`, { waitUntil: 'domcontentloaded' });
    await waitForWeather(mobile, '上海市');
    const sizes = await mobile.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      hourlyScrollable: (() => {
        const list = document.getElementById('hourly-list');
        return list ? list.scrollWidth > list.clientWidth : false;
      })(),
      weeklyScrollable: (() => {
        const list = document.getElementById('weekly-list');
        return list ? list.scrollWidth > list.clientWidth : false;
      })(),
    }));
    assert.equal(sizes.width, 390);
    assert.equal(sizes.scrollWidth, 390, '移动端主页不应产生横向页面溢出');
    assert.equal(sizes.hourlyScrollable, true);
    assert.equal(sizes.weeklyScrollable, true);
    assert.ok(sizes.scrollHeight > 844);
    assert.equal(await mobile.locator('[data-testid="weather-card"]').getAttribute('data-sky'), 'rain');
    if (SCREENSHOTS_ENABLED) await mobile.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile.png'), fullPage: true });

    await mobile.locator('[data-testid="location-button"]').click();
    await mobile.waitForSelector('[data-testid="city-dialog"][open]');
    const box = await mobile.locator('[data-testid="city-dialog"]').boundingBox();
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, '移动端城市弹窗应完全位于视口内');
    await mobile.locator('[data-testid="city-search"]').fill('朝阳区');
    await mobile.waitForSelector('[data-testid="city-option"]');
    assert.equal(await mobile.locator('[data-testid="city-option"]').count(), 2);
    if (SCREENSHOTS_ENABLED) await mobile.screenshot({ path: path.join(SCREENSHOT_DIR, 'city-picker-mobile.png') });
    await mobile.keyboard.press('Escape');
    await mobile.waitForFunction(() => !document.querySelector('#city-dialog')?.open);
  });

  await step('全程没有未捕获的页面脚本错误或非预期控制台错误', async () => {
    assert.deepEqual(pageErrors, [], `页面脚本错误：\n${pageErrors.join('\n')}`);
    assert.deepEqual(unexpectedConsoleErrors, [], `非预期控制台错误：\n${unexpectedConsoleErrors.join('\n')}`);
    assert.ok(scenario.calls.length >= 6, '测试应实际请求了多次天气接口');
  });

  console.log('\n全部端到端验收通过。');
  if (SCREENSHOTS_ENABLED) console.log(`页面截图已更新：${path.relative(ROOT, SCREENSHOT_DIR)}`);
} catch (error) {
  exitCode = 1;
  console.error('\n端到端验收失败：');
  console.error(error?.stack || error);
  if (activePage) {
    const failureShot = path.join(RESULTS_DIR, 'e2e-failure.png');
    await activePage.screenshot({ path: failureShot, fullPage: true }).catch(() => {});
    console.error(`失败时页面截图：${path.relative(ROOT, failureShot)}`);
    console.error(`失败时页面 URL：${activePage.url()}`);
  }
} finally {
  if (context) await context.close().catch(() => {});
  process.exitCode = exitCode;
}

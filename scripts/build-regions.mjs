#!/usr/bin/env node
/**
 * 生成离线城市库（省 / 市 / 区县 → 中心点坐标 + 拼音）。
 *
 * 数据来源：阿里云 DataV.GeoAtlas（https://geo.datav.aliyun.com/areas_v3/bound/）。
 * 台湾省的市、县不在 DataV 的该套数据中，这里按公开的行政区划与地理中心点补充。
 *
 * 用法：npm run data:regions
 * 网络响应会缓存在 .cache/datav/，重复运行不会再次请求已下载的边界文件。
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'datav');
const OUT_FILE = path.join(ROOT, 'data', 'china-regions.json');
const BOUNDARY_URL = 'https://geo.datav.aliyun.com/areas_v3/bound';
const CONCURRENCY = 4;

// pinyin-pro 的多音字词库并不覆盖所有地名，以下为少量常见地名的读音修正。
const PINYIN_OVERRIDES = {
  单县: ['shan', 'xian'],
  歙县: ['she', 'xian'],
  黟县: ['yi', 'xian'],
  蔚县: ['yu', 'xian'],
  乐亭县: ['lao', 'ting', 'xian'],
  大城县: ['dai', 'cheng', 'xian'],
  六安市: ['lu', 'an', 'shi'],
  蚌埠市: ['beng', 'bu', 'shi'],
  亳州市: ['bo', 'zhou', 'shi'],
  涡阳县: ['guo', 'yang', 'xian'],
  浚县: ['xun', 'xian'],
  淇县: ['qi', 'xian'],
  泌阳县: ['bi', 'yang', 'xian'],
  长垣市: ['chang', 'yuan', 'shi'],
  台前县: ['tai', 'qian', 'xian'],
};

// DataV 数据中没有台湾省的下级行政区；补充主要市、县，保证 34 个省级行政区均可检索。
const TAIWAN_SUPPLEMENT = [
  { code: '710100', name: '台北市', level: 'city', lat: 25.033, lon: 121.5654 },
  { code: '710200', name: '高雄市', level: 'city', lat: 22.6273, lon: 120.3014 },
  { code: '710300', name: '台南市', level: 'city', lat: 22.9999, lon: 120.227 },
  { code: '710400', name: '台中市', level: 'city', lat: 24.1477, lon: 120.6736 },
  { code: '710500', name: '金门县', level: 'district', lat: 24.4368, lon: 118.318 },
  { code: '710600', name: '南投县', level: 'district', lat: 23.9099, lon: 120.6854 },
  { code: '710700', name: '基隆市', level: 'city', lat: 25.1276, lon: 121.7392 },
  { code: '710800', name: '新竹市', level: 'city', lat: 24.8138, lon: 120.9675 },
  { code: '710900', name: '嘉义市', level: 'city', lat: 23.4801, lon: 120.4491 },
  { code: '711100', name: '新北市', level: 'city', lat: 25.012, lon: 121.4657 },
  { code: '711200', name: '宜兰县', level: 'district', lat: 24.757, lon: 121.753 },
  { code: '711300', name: '新竹县', level: 'district', lat: 24.8387, lon: 121.0177 },
  { code: '711400', name: '桃园市', level: 'city', lat: 24.9936, lon: 121.301 },
  { code: '711500', name: '苗栗县', level: 'district', lat: 24.5602, lon: 120.8214 },
  { code: '711700', name: '彰化县', level: 'district', lat: 24.0756, lon: 120.544 },
  { code: '711900', name: '嘉义县', level: 'district', lat: 23.4592, lon: 120.3329 },
  { code: '712100', name: '云林县', level: 'district', lat: 23.7092, lon: 120.4313 },
  { code: '712400', name: '屏东县', level: 'district', lat: 22.6697, lon: 120.4886 },
  { code: '712500', name: '台东县', level: 'district', lat: 22.7554, lon: 121.15 },
  { code: '712600', name: '花莲县', level: 'district', lat: 23.9911, lon: 121.6112 },
  { code: '712700', name: '澎湖县', level: 'district', lat: 23.5711, lon: 119.5793 },
  { code: '712800', name: '连江县', level: 'district', lat: 26.1605, lon: 119.9517 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchBoundary(code) {
  await mkdir(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${code}_full.json`);
  try {
    return JSON.parse(await readFile(cacheFile, 'utf8'));
  } catch {
    // 缓存不存在或损坏时重新下载。
  }

  const url = `${BOUNDARY_URL}/${code}_full.json`;
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'qingri-weather-region-builder' },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) {
        const error = new Error(`404: ${url}`);
        error.status = 404;
        throw error;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
      const json = await response.json();
      await writeFile(cacheFile, JSON.stringify(json), 'utf8');
      return json;
    } catch (error) {
      if (error.status === 404) throw error;
      lastError = error;
      if (attempt < 4) await sleep(500 * attempt);
    }
  }
  throw new Error(`下载行政边界失败：${url}（${lastError?.message}）`);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function syllablesFor(name) {
  if (PINYIN_OVERRIDES[name]) return PINYIN_OVERRIDES[name];
  return pinyin(name, { toneType: 'none', type: 'array', v: true })
    .flatMap((part) => String(part).toLowerCase().match(/[a-z]+/g) ?? []);
}

function makeRegion({ code, name, level, province, city, lat, lon }) {
  const syllables = syllablesFor(name);
  return {
    code: String(code),
    name,
    level,
    province,
    city: city && city !== province && city !== name ? city : '',
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    pinyin: syllables.join(''),
    initials: syllables.map((part) => part[0]).join(''),
  };
}

function centerOf(properties) {
  const center = Array.isArray(properties.center) ? properties.center : properties.centroid;
  if (!Array.isArray(center) || center.length < 2) return null;
  const [lon, lat] = center.map(Number);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return { lon, lat };
}

function isDirectCountyGroup(name) {
  return /直辖县级行政区划|省直辖县级行政单位/.test(name);
}

const regions = new Map();
const warnings = [];

function addRegion(region) {
  if (!region.name || !region.code || !Number.isFinite(region.lat) || !Number.isFinite(region.lon)) {
    warnings.push(`跳过缺少名称或坐标的条目：${JSON.stringify(region)}`);
    return;
  }
  if (regions.has(region.code)) {
    warnings.push(`跳过重复代码 ${region.code}：${region.name}`);
    return;
  }
  regions.set(region.code, region);
}

const root = await fetchBoundary('100000');
const provinces = root.features
  .map((feature) => feature.properties)
  .filter((item) => item && item.level === 'province' && Number.isFinite(Number(item.adcode)));

console.log(`已获取根节点：${provinces.length} 个省级行政区`);

await mapLimit(provinces, CONCURRENCY, async (provinceProps) => {
  const provinceName = provinceProps.name;
  const provinceCode = String(provinceProps.adcode);
  const provinceCenter = centerOf(provinceProps);
  if (provinceCenter) {
    addRegion(makeRegion({
      code: provinceCode,
      name: provinceName,
      level: 'province',
      province: provinceName,
      city: '',
      ...provinceCenter,
    }));
  } else {
    warnings.push(`省级条目缺少坐标：${provinceName}`);
  }

  if (provinceCode === '710000' || !provinceProps.childrenNum) return;

  let children;
  try {
    children = (await fetchBoundary(provinceCode)).features;
  } catch (error) {
    warnings.push(`${provinceName} 的下级数据不可用：${error.message}`);
    return;
  }

  for (const feature of children) {
    const props = feature.properties;
    if (!props || !Number.isFinite(Number(props.adcode))) continue;
    const center = centerOf(props);
    const code = String(props.adcode);
    const name = props.name;
    const isPlaceholder = isDirectCountyGroup(name);
    const isDistrictLevel = props.level === 'district' || provinceCode === '810000' || provinceCode === '820000';

    if (isPlaceholder) {
      // “省直辖县级行政区划”只是分组占位，不作为一个城市展示；其子项直接挂到省下。
      if (props.childrenNum) {
        try {
          const grandchildren = (await fetchBoundary(code)).features;
          for (const grandchild of grandchildren) {
            const childProps = grandchild.properties;
            if (!childProps || !Number.isFinite(Number(childProps.adcode))) continue;
            const childCenter = centerOf(childProps);
            if (!childCenter) {
              warnings.push(`区县条目缺少坐标：${childProps.name}`);
              continue;
            }
            addRegion(makeRegion({
              code: String(childProps.adcode),
              name: childProps.name,
              level: 'district',
              province: provinceName,
              city: '',
              ...childCenter,
            }));
          }
        } catch (error) {
          warnings.push(`${provinceName} 的直辖县级行政区划数据不可用：${error.message}`);
        }
      }
      continue;
    }

    if (!center) {
      warnings.push(`条目缺少坐标：${name}`);
      continue;
    }

    if (isDistrictLevel) {
      addRegion(makeRegion({
        code,
        name,
        level: 'district',
        province: provinceName,
        city: '',
        ...center,
      }));
      continue;
    }

    addRegion(makeRegion({
      code,
      name,
      level: 'city',
      province: provinceName,
      city: name,
      ...center,
    }));

    if (!props.childrenNum) continue;
    try {
      const districts = (await fetchBoundary(code)).features;
      for (const districtFeature of districts) {
        const districtProps = districtFeature.properties;
        if (!districtProps || !Number.isFinite(Number(districtProps.adcode))) continue;
        const districtCenter = centerOf(districtProps);
        if (!districtCenter) {
          warnings.push(`区县条目缺少坐标：${districtProps.name}`);
          continue;
        }
        addRegion(makeRegion({
          code: String(districtProps.adcode),
          name: districtProps.name,
          level: 'district',
          province: provinceName,
          city: name,
          ...districtCenter,
        }));
      }
    } catch (error) {
      warnings.push(`${name} 的下级数据不可用：${error.message}`);
    }
  }
});

for (const item of TAIWAN_SUPPLEMENT) {
  addRegion(makeRegion({
    ...item,
    province: '台湾省',
    city: item.level === 'city' ? item.name : '台湾省',
  }));
}

const list = [...regions.values()].sort((a, b) => Number(a.code) - Number(b.code));
const counts = list.reduce((acc, item) => {
  acc[item.level] = (acc[item.level] ?? 0) + 1;
  return acc;
}, {});

await mkdir(path.dirname(OUT_FILE), { recursive: true });
const body = [
  '{',
  '  "source": "DataV.GeoAtlas (https://geo.datav.aliyun.com/areas_v3/bound/) + Taiwan supplement",',
  `  "generatedAt": "${new Date().toISOString().slice(0, 10)}",`,
  `  "count": ${list.length},`,
  '  "regions": [',
  list.map((item, index) => `    ${JSON.stringify(item)}${index === list.length - 1 ? '' : ','}`).join('\n'),
  '  ]',
  '}',
  '',
].join('\n');
await mkdir(path.dirname(OUT_FILE), { recursive: true });
const tmpFile = `${OUT_FILE}.tmp`;
await writeFile(tmpFile, body, 'utf8');
await rename(tmpFile, OUT_FILE);

console.log(`已生成 ${path.relative(ROOT, OUT_FILE)}：${list.length} 条（${JSON.stringify(counts)}）`);
if (warnings.length) {
  console.log(`共有 ${warnings.length} 条提示：`);
  for (const warning of warnings.slice(0, 30)) console.log(`  - ${warning}`);
}

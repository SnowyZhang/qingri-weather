/** 离线城市库的检索与展示工具（不依赖任何浏览器 API）。 */

const LEVEL_LABELS = Object.freeze({
  province: '省级',
  city: '城市',
  district: '区县',
});

export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function getFullPath(region) {
  const parts = [];
  for (const part of [region?.province, region?.city, region?.name]) {
    if (part && !parts.includes(part)) parts.push(part);
  }
  return parts.join(' · ');
}

export function getParentPath(region) {
  const parts = getFullPath(region).split(' · ');
  return parts.length > 1 ? parts.slice(0, -1).join(' · ') : '中国';
}

export function getLevelLabel(level) {
  return LEVEL_LABELS[level] ?? '地区';
}

/**
 * 对省 / 市 / 区县做模糊检索：
 * - 支持汉字、全拼、拼音首字母、行政区划代码；
 * - 支持空格分隔的多关键词，例如“北京 朝阳”；
 * - 完全匹配优先，其次前缀匹配，再次包含匹配。
 *
 * @param {Array<object>} regions
 * @param {string} query
 * @param {{ limit?: number }} [options]
 */
export function searchRegions(regions, query, options = {}) {
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 12;
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const tokens = normalized.split(' ');
  const compact = tokens.join('');
  if (!compact) return [];

  const scored = [];
  for (const region of regions) {
    const score = scoreRegion(region, tokens, compact);
    if (score > 0) scored.push({ region, score });
  }

  scored.sort((a, b) => (
    b.score - a.score
    || String(a.region.code).localeCompare(String(b.region.code), 'en')
    || a.region.name.localeCompare(b.region.name, 'zh-CN')
  ));
  return scored.slice(0, limit).map((item) => item.region);
}

function scoreRegion(region, tokens, compact) {
  const name = normalizeSearchText(region.name);
  const province = normalizeSearchText(region.province);
  const city = normalizeSearchText(region.city);
  const pinyin = normalizeSearchText(region.pinyin);
  const initials = normalizeSearchText(region.initials);
  const code = String(region.code ?? '');
  const fields = [name, city, province, pinyin, initials, code];

  for (const token of tokens) {
    if (!fields.some((field) => field && field.includes(token))) return 0;
  }

  let score;
  if (tokens.length === 1) {
    const q = compact;
    if (code === q) score = 2200;
    else if (name === q) score = 2000;
    else if (pinyin === q || initials === q) score = 1800;
    else if (name.startsWith(q)) score = 1500 + (q.length / name.length) * 80;
    else if (pinyin.startsWith(q)) score = 1320;
    else if (initials.startsWith(q)) score = 1280;
    else if (name.includes(q)) score = 1050;
    else if (pinyin.includes(q)) score = 900;
    else if (initials.includes(q)) score = 870;
    else if (city.startsWith(q)) score = 790;
    else if (province.startsWith(q)) score = 740;
    else if (city.includes(q)) score = 680;
    else if (province.includes(q)) score = 650;
    else score = 560;
  } else {
    score = 0;
    for (const token of tokens) {
      if (name === token) score += 620;
      else if (name.includes(token)) score += 520;
      else if (pinyin.includes(token) || initials === token) score += 450;
      else if (city.includes(token)) score += 360;
      else if (province.includes(token)) score += 330;
      else if (code.includes(token)) score += 260;
      else score += 90;
    }
  }

  if (region.level === 'province') score += 12;
  else if (region.level === 'city') score += 8;
  return score;
}

export function pickRegionsByCode(regions, codes) {
  const byCode = new Map(regions.map((region) => [String(region.code), region]));
  return codes.map((code) => byCode.get(String(code))).filter(Boolean);
}

/** 以 adcode 建立索引，便于按已保存的城市代码找回地区。 */
export function indexRegionsByCode(regions) {
  return new Map(regions.map((region) => [String(region.code), region]));
}

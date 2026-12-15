/**
 * 穿搭建议引擎。
 *
 * 规则以“体感温度”（缺省时用气温）四舍五入后的整数为分档依据；
 * 再叠加降雨、降雪、雷雨、大风、紫外线和昼夜温差等实用提醒。
 */

export const CLOTHING_TIERS = Object.freeze([
  {
    id: 'sweltering',
    min: 30,
    label: '炎热',
    summary: '轻薄、透气，给身体降降温。',
    items: [
      { label: '上装', value: '速干短袖 / 轻薄背心' },
      { label: '下装', value: '透气短裤 / 薄款裙装' },
      { label: '鞋履', value: '凉鞋 / 透气运动鞋' },
      { label: '配饰', value: '遮阳帽 / 墨镜 / 防晒衣' },
    ],
    tip: '少量多次补水，尽量避开正午暴晒。',
  },
  {
    id: 'hot',
    min: 25,
    label: '偏热',
    summary: '短袖出场，轻薄一点更自在。',
    items: [
      { label: '上装', value: '短袖 T 恤 / 薄衬衫' },
      { label: '下装', value: '轻薄长裤 / 短裤' },
      { label: '鞋履', value: '透气运动鞋 / 帆布鞋' },
      { label: '配饰', value: '遮阳帽 / 太阳镜' },
    ],
    tip: '室内空调偏冷时，搭一件薄开衫。',
  },
  {
    id: 'warm',
    min: 20,
    label: '温暖',
    summary: '体感舒适，一件长袖刚刚好。',
    items: [
      { label: '上装', value: '长袖 T 恤 / 薄衬衫' },
      { label: '下装', value: '休闲长裤 / 长裙' },
      { label: '鞋履', value: '运动鞋 / 乐福鞋' },
      { label: '配饰', value: '薄丝巾 / 帆布包' },
    ],
    tip: '温度很舒服，纯棉、亚麻等透气材质更合适。',
  },
  {
    id: 'mild',
    min: 15,
    label: '微凉',
    summary: '早晚有点凉，带件薄外套。',
    items: [
      { label: '上装', value: '薄卫衣 / 针织开衫 + 打底 T 恤' },
      { label: '下装', value: '牛仔裤 / 休闲长裤' },
      { label: '鞋履', value: '运动鞋 / 乐福鞋' },
      { label: '配饰', value: '薄围巾 / 棒球帽' },
    ],
    tip: '早晚偏凉，薄外套或针织开衫随手带上。',
  },
  {
    id: 'cool',
    min: 10,
    label: '凉',
    summary: '加一层外套，挡风也挡凉。',
    items: [
      { label: '上装', value: '风衣 / 夹克 + 薄毛衣' },
      { label: '下装', value: '厚休闲裤 / 牛仔裤' },
      { label: '鞋履', value: '板鞋 / 短靴' },
      { label: '配饰', value: '薄围巾 / 棒球帽' },
    ],
    tip: '外套选防风一点的，叠穿方便增减。',
  },
  {
    id: 'chilly',
    min: 5,
    label: '冷',
    summary: '毛衣加外套，把暖意叠起来。',
    items: [
      { label: '上装', value: '呢大衣 / 厚外套 + 毛衣' },
      { label: '下装', value: '厚长裤 / 针织长裙 + 打底袜' },
      { label: '鞋履', value: '短靴 / 厚底运动鞋' },
      { label: '配饰', value: '围巾 / 针织帽' },
    ],
    tip: '毛衣配外套，重点护住脖颈和脚踝。',
  },
  {
    id: 'very-cold',
    min: -5,
    label: '很冷',
    summary: '把暖意一层层穿好，再从容出门。',
    items: [
      { label: '上装', value: '厚外套 / 薄羽绒服 + 毛衣 + 保暖内衣' },
      { label: '下装', value: '加绒长裤 / 秋裤' },
      { label: '鞋履', value: '保暖短靴 + 厚棉袜' },
      { label: '配饰', value: '围巾 / 手套 / 毛线帽' },
    ],
    tip: '手脚容易冰凉的话，手套和厚棉袜别落下。',
  },
  {
    id: 'freezing',
    min: -15,
    label: '严寒',
    summary: '冷意很明显，把自己裹得暖暖的再出门。',
    items: [
      { label: '上装', value: '长款羽绒服 + 抓绒衣 + 保暖内衣' },
      { label: '下装', value: '加绒保暖裤 + 防风外裤' },
      { label: '鞋履', value: '防滑保暖靴 + 厚棉袜' },
      { label: '配饰', value: '毛线帽 / 围巾 / 手套' },
    ],
    tip: '尽量减少皮肤暴露，围巾记得护住口鼻和脖颈。',
  },
  {
    id: 'extreme-cold',
    min: -Infinity,
    label: '极寒',
    summary: '极寒天气，非必要不长时间待在户外。',
    items: [
      { label: '上装', value: '重装羽绒服 + 抓绒 / 羊毛衫 + 保暖内衣' },
      { label: '下装', value: '加绒保暖裤 + 防风外裤' },
      { label: '鞋履', value: '雪地靴 + 厚羊毛袜' },
      { label: '配饰', value: '护耳帽 / 围巾 / 手套' },
    ],
    tip: '采用分层穿衣法，进出室内及时增减衣物。',
  },
]);

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const THUNDER_CODES = new Set([95, 96, 99]);

/**
 * @param {number} temperature 体感温度或气温（°C）
 */
export function getClothingTier(temperature) {
  if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
    throw new TypeError('temperature 必须是有限数字');
  }
  const rounded = Math.round(temperature);
  return CLOTHING_TIERS.find((tier) => rounded >= tier.min) ?? CLOTHING_TIERS.at(-1);
}

/**
 * @typedef {Object} ClothingAdviceInput
 * @property {number} temperature 当前气温（°C）
 * @property {number|null|undefined} [apparentTemperature] 体感温度（°C），优先使用
 * @property {number|null|undefined} [tempMax] 今日最高温
 * @property {number|null|undefined} [tempMin] 今日最低温
 * @property {number|null|undefined} [weatherCode] 当前 WMO 天气代码
 * @property {number|null|undefined} [windSpeed] 当前风速（km/h）
 * @property {number|null|undefined} [uvIndex] 今日最大紫外线指数
 * @property {boolean} [isDay] 当前是否为白天
 */

/**
 * @param {ClothingAdviceInput} input
 */
export function buildClothingAdvice(input) {
  const {
    temperature,
    apparentTemperature,
    tempMax,
    tempMin,
    weatherCode,
    windSpeed,
    uvIndex,
    isDay = true,
  } = input ?? {};

  if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
    throw new TypeError('temperature 必须是有限数字');
  }

  const hasApparent = typeof apparentTemperature === 'number' && Number.isFinite(apparentTemperature);
  const basis = hasApparent ? 'apparent' : 'temperature';
  const basisTemp = Math.round(hasApparent ? apparentTemperature : temperature);
  const tier = getClothingTier(basisTemp);
  const extraTips = [];
  const numericCode = Number(weatherCode);

  if (THUNDER_CODES.has(numericCode)) {
    extraTips.push('有雷雨，尽量减少户外停留，远离空旷高处。');
  } else if (RAIN_CODES.has(numericCode)) {
    extraTips.push('有雨，记得带伞，鞋子尽量选防水的。');
  } else if (SNOW_CODES.has(numericCode)) {
    extraTips.push('有雪，路面可能湿滑，穿防滑鞋并注意保暖。');
  }

  if (typeof windSpeed === 'number' && Number.isFinite(windSpeed) && windSpeed >= 30) {
    extraTips.push('风力较大，外套选防风款，骑行注意安全。');
  }

  if (isDay && typeof uvIndex === 'number' && Number.isFinite(uvIndex) && uvIndex >= 6) {
    extraTips.push('紫外线较强，记得涂防晒、戴帽子或太阳镜。');
  }

  if (
    typeof tempMax === 'number' && Number.isFinite(tempMax)
    && typeof tempMin === 'number' && Number.isFinite(tempMin)
  ) {
    const spread = tempMax - tempMin;
    if (spread >= 8) extraTips.push(`昼夜温差约 ${Math.round(spread)}°C，早晚注意增减衣物。`);
  }

  const tips = [];
  for (const tip of [...extraTips, tier.tip]) {
    if (!tips.includes(tip)) tips.push(tip);
    if (tips.length === 2) break;
  }

  return {
    basis,
    basisTemp,
    tierId: tier.id,
    tierLabel: tier.label,
    summary: tier.summary,
    items: tier.items.map((item) => ({ ...item })),
    tips,
  };
}

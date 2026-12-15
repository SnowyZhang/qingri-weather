import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOTHING_TIERS,
  buildClothingAdvice,
  getClothingTier,
} from '../src/core/advice.js';

test('温度分档覆盖炎热到极寒，并在每个整数温度上连续无空洞', () => {
  const expected = new Map([
    [35, 'sweltering'],
    [30, 'sweltering'],
    [29, 'hot'],
    [25, 'hot'],
    [24, 'warm'],
    [20, 'warm'],
    [19, 'mild'],
    [15, 'mild'],
    [14, 'cool'],
    [10, 'cool'],
    [9, 'chilly'],
    [5, 'chilly'],
    [4, 'very-cold'],
    [0, 'very-cold'],
    [-4, 'very-cold'],
    [-5, 'very-cold'],
    [-14, 'freezing'],
    [-15, 'freezing'],
    [-16, 'extreme-cold'],
    [-30, 'extreme-cold'],
  ]);
  for (const [temperature, tierId] of expected) {
    assert.equal(getClothingTier(temperature).id, tierId, `${temperature}°C 的分档`);
  }

  for (let temperature = -60; temperature <= 60; temperature += 1) {
    assert.ok(getClothingTier(temperature), `缺少 ${temperature}°C 的分档`);
  }
  assert.equal(new Set(CLOTHING_TIERS.map((tier) => tier.id)).size, CLOTHING_TIERS.length);
  assert.equal(getClothingTier(29.6).id, 'sweltering', '按展示的整数温度分档');
});

test('每个分档都提供四项穿搭与至少一条建议', () => {
  for (const tier of CLOTHING_TIERS) {
    for (const key of ['id', 'label', 'summary', 'tip']) {
      assert.equal(typeof tier[key], 'string');
      assert.ok(tier[key].length > 0, `${tier.id}.${key}`);
    }
    assert.deepEqual(tier.items.map((item) => item.label), ['上装', '下装', '鞋履', '配饰']);
    for (const item of tier.items) assert.ok(item.value.length > 0);
  }
});

test('拒绝无效温度，避免悄悄给出错误建议', () => {
  for (const value of [undefined, null, Number.NaN, Infinity, '12']) {
    assert.throws(() => getClothingTier(value), TypeError);
  }
  assert.throws(() => buildClothingAdvice({ temperature: null }), TypeError);
  assert.throws(() => buildClothingAdvice(undefined), TypeError);
});

test('优先按体感温度推荐，并说明分档依据', () => {
  const advice = buildClothingAdvice({
    temperature: 12,
    apparentTemperature: 4,
    tempMax: 15,
    tempMin: 2,
    weatherCode: 0,
    windSpeed: 5,
    uvIndex: 2,
    isDay: true,
  });
  assert.equal(advice.basis, 'apparent');
  assert.equal(advice.basisTemp, 4);
  assert.equal(advice.tierId, 'very-cold');
  assert.equal(advice.tierLabel, '很冷');
  assert.match(advice.items[0].value, /羽绒服|厚外套/);
  assert.equal(advice.items.length, 4);
  assert.ok(advice.tips.length <= 2);
  assert.ok(advice.tips.some((tip) => tip.includes('昼夜温差约 13°C')));
});

test('没有体感温度时退回当前气温', () => {
  for (const apparentTemperature of [undefined, null, Number.NaN]) {
    const advice = buildClothingAdvice({ temperature: 22, apparentTemperature });
    assert.equal(advice.basis, 'temperature');
    assert.equal(advice.basisTemp, 22);
    assert.equal(advice.tierId, 'warm');
  }
});

test('小雨给出雨具提醒，且最多保留两条提示', () => {
  const advice = buildClothingAdvice({
    temperature: 16,
    apparentTemperature: 16,
    tempMax: 28,
    tempMin: 14,
    weatherCode: 63,
    windSpeed: 8,
    uvIndex: 2,
  });
  assert.equal(advice.tierId, 'mild');
  assert.equal(advice.tips.length, 2);
  assert.match(advice.tips[0], /带伞/);
  assert.match(advice.tips[1], /昼夜温差约 14°C/);
  assert.ok(advice.tips.every((tip) => tip.length > 0));
});

test('雷雨、降雪、大风与强紫外线按需追加提醒', () => {
  const thunder = buildClothingAdvice({
    temperature: 23,
    apparentTemperature: 23,
    weatherCode: 95,
    tempMax: 24,
    tempMin: 20,
  });
  assert.match(thunder.tips[0], /雷雨/);
  assert.ok(!thunder.tips[0].includes('带伞，鞋子'));

  const snow = buildClothingAdvice({
    temperature: 1,
    apparentTemperature: 1,
    weatherCode: 73,
  });
  assert.match(snow.tips.join(' '), /防滑/);

  const wind = buildClothingAdvice({
    temperature: 12,
    apparentTemperature: 12,
    windSpeed: 32,
    weatherCode: 0,
  });
  assert.match(wind.tips[0], /风力较大/);

  const uvDay = buildClothingAdvice({
    temperature: 26,
    apparentTemperature: 26,
    uvIndex: 8,
    isDay: true,
  });
  assert.match(uvDay.tips[0], /紫外线/);
  const uvNight = buildClothingAdvice({
    temperature: 26,
    apparentTemperature: 26,
    uvIndex: 8,
    isDay: false,
  });
  assert.ok(!uvNight.tips.some((tip) => tip.includes('紫外线')));
});

test('昼夜温差不足 8°C 时不追加温差提示', () => {
  const advice = buildClothingAdvice({
    temperature: 18,
    apparentTemperature: 18,
    tempMax: 20,
    tempMin: 14,
    weatherCode: 1,
  });
  assert.ok(!advice.tips.some((tip) => tip.includes('昼夜温差')));
  assert.equal(advice.tips[0], CLOTHING_TIERS.find((tier) => tier.id === 'mild').tip);
});

test('返回的穿搭条目是副本，修改结果不会污染规则库', () => {
  const first = buildClothingAdvice({ temperature: 22, apparentTemperature: 22 });
  first.items[0].value = '被修改';
  const second = buildClothingAdvice({ temperature: 22, apparentTemperature: 22 });
  assert.notEqual(second.items[0].value, '被修改');
});

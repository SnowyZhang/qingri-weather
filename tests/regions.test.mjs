import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  getFullPath,
  getLevelLabel,
  getParentPath,
  pickRegionsByCode,
  searchRegions,
} from '../src/core/regions.js';

const dataset = JSON.parse(await readFile(new URL('../data/china-regions.json', import.meta.url), 'utf8'));
const regions = dataset.regions;
const byCode = new Map(regions.map((region) => [region.code, region]));

test('离线城市库覆盖 34 个省级行政区与 3000+ 个省市区县', () => {
  assert.equal(dataset.count, regions.length);
  assert.ok(regions.length >= 3200, `实际条目数：${regions.length}`);
  assert.equal(new Set(regions.map((region) => region.code)).size, regions.length, '行政区划代码必须唯一');
  assert.equal(new Set(regions.map((region) => region.province)).size, 34);
  assert.equal(regions.filter((region) => region.level === 'province').length, 34);
  assert.ok(regions.filter((region) => region.level === 'city').length >= 300);
  assert.ok(regions.filter((region) => region.level === 'district').length >= 2700);
  assert.match(dataset.source, /DataV/);
});

test('每条地区记录字段完整、坐标位于中国范围内、拼音可检索', () => {
  for (const region of regions) {
    assert.match(region.code, /^\d{6}$/, region.name);
    assert.ok(region.name && region.province, region.code);
    assert.ok(['province', 'city', 'district'].includes(region.level), region.name);
    assert.ok(region.lat >= 3 && region.lat <= 54, `${region.name} 纬度 ${region.lat}`);
    assert.ok(region.lon >= 73 && region.lon <= 136, `${region.name} 经度 ${region.lon}`);
    assert.match(region.pinyin, /^[a-z]+$/, `${region.name} 的拼音`);
    assert.match(region.initials, /^[a-z]+$/, `${region.name} 的首字母`);
    assert.ok(region.initials.length >= 1 && region.initials.length <= region.pinyin.length);
  }
});

test('每个省级行政区都有可选的省级或下级条目', () => {
  const provinces = regions.filter((region) => region.level === 'province');
  for (const province of provinces) {
    const own = regions.filter((region) => region.province === province.name);
    assert.ok(own.length >= 2, `${province.name} 只有 ${own.length} 条`);
  }
});

test('北京市、上海市的区县全路径不重复直辖市名称', () => {
  const chaoyang = byCode.get('110105');
  assert.equal(chaoyang.name, '朝阳区');
  assert.equal(getFullPath(chaoyang), '北京市 · 朝阳区');
  assert.equal(getParentPath(chaoyang), '北京市');
  assert.equal(getLevelLabel(chaoyang.level), '区县');

  const chongqing = byCode.get('500000');
  assert.equal(getFullPath(chongqing), '重庆市');
  assert.equal(getParentPath(chongqing), '中国');
  assert.equal(getLevelLabel(chongqing.level), '省级');

  const pudong = byCode.get('310115');
  assert.equal(pudong.name, '浦东新区');
  assert.equal(getFullPath(pudong), '上海市 · 浦东新区');
});

test('普通省份的区县展示省、市、区县三级路径', () => {
  const changchunChaoyang = byCode.get('220104');
  assert.equal(changchunChaoyang.name, '朝阳区');
  assert.equal(changchunChaoyang.city, '长春市');
  assert.equal(getFullPath(changchunChaoyang), '吉林省 · 长春市 · 朝阳区');
  assert.equal(getParentPath(changchunChaoyang), '吉林省 · 长春市');
});

test('同名“朝阳区”可以区分北京与长春，且都排在精确结果前列', () => {
  const hits = searchRegions(regions, '朝阳区');
  assert.deepEqual(hits.slice(0, 2).map((item) => item.code).sort(), ['110105', '220104']);
  const places = hits.slice(0, 2).map(getFullPath);
  assert.ok(places.includes('北京市 · 朝阳区'));
  assert.ok(places.includes('吉林省 · 长春市 · 朝阳区'));
});

test('中文、全拼、首字母与行政区划代码均可检索', () => {
  assert.equal(searchRegions(regions, '北京')[0].code, '110000');
  assert.equal(searchRegions(regions, 'beijing')[0].code, '110000');
  assert.equal(searchRegions(regions, 'bjs')[0].code, '110000');
  assert.equal(searchRegions(regions, 'chongqing')[0].code, '500000');
  assert.equal(searchRegions(regions, '浦东新区')[0].code, '310115');
  assert.equal(searchRegions(regions, 'pudongxinqu')[0].code, '310115');
  assert.equal(searchRegions(regions, '110105')[0].code, '110105');
  assert.equal(searchRegions(regions, '110105　')[0].code, '110105');
});

test('空格分隔的多关键词可以组合省份与区县，例如“北京 朝阳”', () => {
  const hits = searchRegions(regions, '北京 朝阳');
  assert.equal(hits[0].code, '110105');
  const hits2 = searchRegions(regions, '吉林省 朝阳');
  assert.equal(hits2[0].code, '220104');
});

test('热门城市代码均能解析；空查询返回空数组；limit 生效', () => {
  const hot = pickRegionsByCode(regions, [
    '110000', '310000', '440100', '440300', '510100', '330100',
    '420100', '610100', '320100', '500000',
  ]);
  assert.equal(hot.length, 10);
  assert.ok(hot.every(Boolean));
  assert.deepEqual(searchRegions(regions, ''), []);
  assert.deepEqual(searchRegions(regions, '   '), []);
  assert.equal(searchRegions(regions, '朝阳', { limit: 4 }).length, 4);
  assert.equal(searchRegions(regions, '市').length, 12);
});

test('香港、澳门、台湾的市县也能被检索到', () => {
  assert.ok(searchRegions(regions, '香港').some((item) => item.code === '810000'));
  assert.ok(searchRegions(regions, '油尖旺区').some((item) => item.province === '香港特别行政区'));
  assert.ok(searchRegions(regions, '澳门').some((item) => item.code === '820000'));
  assert.ok(searchRegions(regions, '台北市').some((item) => item.code === '710100'));
  assert.ok(searchRegions(regions, '花莲县').some((item) => item.code === '712600'));
  assert.equal(regions.filter((item) => item.province === '台湾省').length, 23);
});

test('容易读错的地名修正拼音后仍可检索', () => {
  assert.equal(searchRegions(regions, 'luanshi')[0].code, '341500');
  assert.equal(searchRegions(regions, 'shanxian')[0].code, '371722');
  assert.equal(searchRegions(regions, 'shexian').some((item) => item.code === '341021'), true);
  assert.equal(searchRegions(regions, 'laotingxian')[0].code, '130225');
});

test('省直辖县级市可直接按名称检索', () => {
  const hits = searchRegions(regions, '仙桃市');
  assert.equal(hits[0].code, '429004');
  assert.equal(hits[0].province, '湖北省');
});

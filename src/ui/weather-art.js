/**
 * 本地手绘风天气插画。
 * 颜色、雨滴动画等都在样式表中定义；这里只根据 WMO 代码生成安全的静态 SVG 结构。
 */

import { weatherKind } from '../core/weather-codes.js';

const CLOUD_PATH = 'M71 122C51 122 36 108 36 90C36 73 49 59 66 57C73 36 93 22 116 22C142 22 163 40 168 64C188 65 204 80 204 99C204 111 194 122 179 122Z';

function star(x, y, size) {
  const s = Number(size);
  return `<path class="art-star" d="M${x} ${y - s}L${x + s * 0.28} ${y - s * 0.28}L${x + s} ${y}L${x + s * 0.28} ${y + s * 0.28}L${x} ${y + s}L${x - s * 0.28} ${y + s * 0.28}L${x - s} ${y}L${x - s * 0.28} ${y - s * 0.28}Z"/>`;
}

function stars() {
  return [
    star(42, 44, 4.2), star(212, 46, 4.8), star(72, 108, 2.8),
    star(224, 110, 3.2), star(154, 24, 2.8), star(46, 148, 2.4),
  ].join('');
}

function sun(cx, cy, scale = 1) {
  const rays = Array.from({ length: 8 }, (_, index) => {
    const angle = (index * Math.PI) / 4;
    const x1 = Math.cos(angle) * 48;
    const y1 = Math.sin(angle) * 48;
    const x2 = Math.cos(angle) * 61;
    const y2 = Math.sin(angle) * 61;
    return `<line class="art-ray" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }).join('');
  return `<g transform="translate(${cx} ${cy}) scale(${scale})"><circle class="art-sun-halo" r="78"/><g class="art-ray-group">${rays}</g><circle class="art-sun-core" r="38"/><circle class="art-sun-shine" cx="-12" cy="-12" r="12"/></g>`;
}

function moon(cx, cy, scale = 1) {
  return `<g transform="translate(${cx} ${cy}) scale(${scale})"><circle class="art-moon-halo" r="72"/><circle class="art-moon-core" r="38"/><circle class="art-moon-crater" cx="-13" cy="-10" r="8"/><circle class="art-moon-crater" cx="13" cy="12" r="5.5"/><circle class="art-moon-crater" cx="-7" cy="19" r="3.2"/></g>`;
}

function cloud(transform, layer = 'front') {
  return `<g transform="${transform}"><path class="art-cloud-${layer}" d="${CLOUD_PATH}"/></g>`;
}

function rain(code) {
  const numeric = Number(code);
  let drops = [[88, 134, 14], [118, 138, 17], [148, 134, 14], [178, 140, 16]];
  if ([51, 53, 56].includes(numeric)) drops = [[98, 137, 13], [132, 142, 15], [166, 137, 13]];
  if ([55, 57, 65, 67, 82, 99].includes(numeric)) {
    drops = [[82, 134, 14], [105, 142, 16], [128, 134, 14], [151, 142, 16], [174, 134, 14], [144, 124, 10]];
  }
  return `<g class="art-rain">${drops.map(([x, y, length]) => `<line class="art-drop" x1="${x}" y1="${y}" x2="${x - 5}" y2="${y + length}"/>`).join('')}</g>`;
}

function snow() {
  const flakes = [[84, 145, 0.9], [124, 166, 0.76], [162, 144, 1.06], [190, 160, 0.64]];
  return `<g class="art-snow">${flakes.map(([x, y, scale], index) => `<g transform="translate(${x} ${y}) scale(${scale})"><g class="art-flake" style="animation-delay:${index * 0.55}s"><path d="M0 -8V8M-7 -4L7 4M-7 4L7 -4M-2.6 -6L0 -8L2.6 -6M-2.6 6L0 8L2.6 6"/></g></g>`).join('')}</g>`;
}

function thunder() {
  return [
    '<path class="art-bolt" d="M141 104L112 148L132 148L119 188L166 137L144 137L160 104Z"/>',
    '<g class="art-rain art-rain-side">',
    '<line class="art-drop" x1="83" y1="130" x2="78" y2="147"/>',
    '<line class="art-drop" x1="187" y1="127" x2="182" y2="144"/>',
    '</g>',
  ].join('');
}

function fog() {
  return `<g class="art-fog"><line class="art-fog-line" x1="42" y1="133" x2="218" y2="133"/><line class="art-fog-line" x1="66" y1="151" x2="196" y2="151"/><line class="art-fog-line" x1="52" y1="169" x2="170" y2="169"/></g>`;
}

/**
 * @param {unknown} code WMO 天气代码
 * @param {boolean} [isDay]
 * @param {{ compact?: boolean }} [options] 紧凑模式用于逐时 / 一周预报的小图标，裁去外围留白
 * @returns {string} 内联 SVG 字符串
 */
export function weatherArt(code, isDay = true, { compact = false } = {}) {
  const kind = weatherKind(code);
  const pieces = [];
  const viewBox = compact ? '28 0 204 196' : '0 0 260 200';

  if (!isDay && ['clear', 'partly', 'cloudy'].includes(kind)) pieces.push(stars());

  switch (kind) {
    case 'clear':
      pieces.push(isDay ? sun(128, 98, 1.08) : moon(128, 94, 1.06));
      break;
    case 'partly':
      pieces.push(isDay ? sun(177, 65, 0.64) : moon(178, 65, 0.68));
      pieces.push(cloud('translate(5 45) scale(0.86)', 'front'));
      break;
    case 'cloudy':
      if (!isDay) pieces.push(moon(190, 52, 0.52));
      pieces.push(cloud('translate(55 -3) scale(0.70)', 'back'));
      pieces.push(cloud('translate(8 39) scale(0.86)', 'front'));
      break;
    case 'rain':
      pieces.push(cloud('translate(10 2) scale(0.90)', 'front'));
      pieces.push(rain(code));
      break;
    case 'snow':
      pieces.push(cloud('translate(10 2) scale(0.90)', 'front'));
      pieces.push(snow());
      break;
    case 'thunder':
      pieces.push(cloud('translate(10 -4) scale(0.90)', 'front'));
      pieces.push(thunder());
      break;
    case 'fog':
      pieces.push(cloud('translate(8 1) scale(0.86)', 'front'));
      pieces.push(fog());
      break;
    default:
      pieces.push(cloud('translate(8 39) scale(0.86)', 'front'));
  }

  return `<svg class="art-svg" xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" aria-hidden="true" focusable="false">${pieces.join('')}</svg>`;
}

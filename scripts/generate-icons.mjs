/**
 * PWA 图标生成器（纯 Node 实现，无第三方依赖）。
 * 把 index.html 内联 SVG 的品牌标识（#0f766e 青绿底 + 白色心电折线）
 * 栅格化为 PNG，输出到 public/icons/：
 *   icon-192.png / icon-512.png  —— manifest 图标（512 同时作为 maskable 全出血版本）
 *   apple-touch-icon.png（180）  —— iOS「添加到主屏幕」的图标
 * 图标用全出血正方形：iOS 与 Android 会自动套用各自的圆角遮罩，
 * 心电折线整体位于 maskable 安全区（中心 80% 圆）内。
 * 运行：node scripts/generate-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// index.html 图标 SVG path "M6 17h4l2.5-6 4 12 3-8 2 2h4.5"（viewBox 0 0 32 32）的顶点
const PTS = [[6, 17], [10, 17], [12.5, 11], [16.5, 23], [19.5, 15], [21.5, 17], [26, 17]];
const BG = [15, 118, 110]; // #0f766e
const FG = [255, 255, 255];
const STROKE = 2.4; // 与 SVG stroke-width 一致

/** 点到线段的距离；round join/cap 由「取各段最小距离」自然形成 */
function distToSeg(px, py, [x1, y1], [x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(x1 + t * dx - px, y1 + t * dy - py);
}

/** 按 viewBox→像素缩放渲染 RGBA（抗锯齿过渡带约 0.75px） */
function render(size) {
  const s = size / 32;
  const half = STROKE / 2; // 线宽半径（viewBox 单位）
  const aa = 0.75 / s; // 0.75px 过渡带换算成 viewBox 单位
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / s;
      const py = (y + 0.5) / s;
      let d = Infinity;
      for (let i = 0; i < PTS.length - 1; i++) d = Math.min(d, distToSeg(px, py, PTS[i], PTS[i + 1]));
      const cov = Math.max(0, Math.min(1, half + aa - d));
      const o = (y * size + x) * 4;
      rgba[o] = Math.round(BG[0] + (FG[0] - BG[0]) * cov);
      rgba[o + 1] = Math.round(BG[1] + (FG[1] - BG[1]) * cov);
      rgba[o + 2] = Math.round(BG[2] + (FG[2] - BG[2]) * cov);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

/* ---- 最小 PNG 编码器：签名 + IHDR + IDAT + IEND ---- */
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, body])), 0);
  return Buffer.concat([head, typeBuf, body, crcBuf]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); // width
  ihdr.writeUInt32BE(size, 4); // height
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const OUT = path.join(ROOT, 'public', 'icons');
mkdirSync(OUT, { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  writeFileSync(path.join(OUT, name), encodePng(size, render(size)));
  console.log(`生成 ${name} (${size}x${size})`);
}
console.log('完成：public/icons/');

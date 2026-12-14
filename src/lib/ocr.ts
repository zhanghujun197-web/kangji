import { createWorker, OEM, PSM } from 'tesseract.js';
import workerSource from 'tesseract.js/dist/worker.min.js?raw';
import coreGlueSource from 'tesseract.js-core/tesseract-core-simd-lstm.js?raw';
import coreWasmGzUrl from '../assets/ocr/tesseract-core-simd-lstm.wasm.gz?url';
import chiSimGzUrl from '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz?url';

// 离线 OCR：Tesseract 的中文模型、WASM 内核和 worker 全部内联进单文件应用，
// 扫描件/照片在本机识别，图片不会上传。模型使用 4.0.0_best_int（约 1.7MB），
// 在体积和中文报表识别效果之间取平衡。

type OcrWorker = Awaited<ReturnType<typeof createWorker>>;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Vite 会把资源内联成 data URL；开发服务器下则是普通 URL。 */
async function assetBase64(url: string): Promise<string> {
  if (url.startsWith('data:')) return url.slice(url.indexOf(',') + 1);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`读取 OCR 资源失败（${res.status}）`);
  let bytes = new Uint8Array(await res.arrayBuffer());
  // 开发服务器对 .gz 会带上 Content-Encoding: gzip，浏览器已自动解压，
  // 这里拿到的就是原始数据。worker 里仍按 gzip 解压，所以先补回 gzip 头，
  // 否则解压失败、OCR 初始化会一直卡住。
  if (!(bytes[0] === 0x1f && bytes[1] === 0x8b)) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return bytesToBase64(bytes);
}

function scriptBlobUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

/**
 * Tesseract 默认从 CDN 加载内核和中文模型。离线版本把两者内联后，用一层
 * worker 包装脚本接管加载：内核胶水直接拼进同一个脚本（file:// 下浏览器会
 * 拒绝 worker 内的嵌套 importScripts(blob:)），fetch 拦截 traineddata 请求
 * 并返回内联数据。
 */
async function buildWorkerUrl(): Promise<string> {
  const [wasmGz, langGz] = await Promise.all([
    assetBase64(coreWasmGzUrl),
    assetBase64(chiSimGzUrl),
  ]);

  const wrapper = `
const KJ_WASM_GZ = ${JSON.stringify(wasmGz)};
const KJ_LANG_GZ = ${JSON.stringify(langGz)};
function kjBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
async function kjGunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const kjRealFetch = self.fetch ? self.fetch.bind(self) : null;
self.fetch = function (input, init) {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  if (url.indexOf('chi_sim.traineddata') >= 0) {
    return Promise.resolve(new Response(kjBytes(KJ_LANG_GZ), {
      status: 200,
      headers: { 'Content-Type': 'application/gzip' },
    }));
  }
  if (kjRealFetch) return kjRealFetch(input, init);
  return Promise.reject(new Error('offline'));
};
${coreGlueSource}
const kjCore = self.TesseractCore;
self.TesseractCore = async function (opts) {
  const wasmBinary = await kjGunzip(kjBytes(KJ_WASM_GZ));
  return kjCore(Object.assign({}, opts || {}, { wasmBinary: wasmBinary }));
};
${workerSource}
`;
  return scriptBlobUrl(wrapper);
}

export function ocrSupported(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof DecompressionStream !== 'undefined'
  );
}

export interface OcrSession {
  recognize: (input: HTMLCanvasElement | Blob) => Promise<string>;
  /** 只读数字：设备屏（七段数码管）用白名单再识别一次，数字准确率更高 */
  recognizeDigits: (input: HTMLCanvasElement | Blob) => Promise<string>;
  terminate: () => Promise<void>;
}

interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface OcrWord {
  text?: string;
  bbox: OcrBbox;
}

interface OcrLine {
  words?: OcrWord[];
}

interface OcrParagraph {
  lines?: OcrLine[];
}

interface OcrBlock {
  paragraphs?: OcrParagraph[];
}

/**
 * Tesseract 默认按「列」输出文字，扫描件的表格会被读成
 * 「项目名称一列、结果一列」，指标名和数值对不上。这里用每个词的
 * 坐标重新拼行：先按纵向中心聚成行，再按 x 排序，恢复「名称 结果 单位」
 * 的表格行结构，后续指标匹配才能命中。
 */
function layoutOcrBlocks(blocks: OcrBlock[] | null | undefined): string {
  const words: OcrWord[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (word.text && word.text.trim()) words.push(word);
        }
      }
    }
  }
  if (!words.length) return '';

  words.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const rows: Array<{ center: number; height: number; words: OcrWord[] }> = [];
  for (const word of words) {
    const center = (word.bbox.y0 + word.bbox.y1) / 2;
    const height = Math.max(1, word.bbox.y1 - word.bbox.y0);
    let row = rows.find(
      (r) => Math.abs(r.center - center) <= Math.max(4, Math.min(r.height, height) * 0.45),
    );
    if (!row) {
      row = { center, height, words: [] };
      rows.push(row);
    }
    row.words.push(word);
  }

  rows.sort((a, b) => a.center - b.center);
  return rows
    .map((row) => {
      row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      let text = '';
      let prevEnd = Number.NEGATIVE_INFINITY;
      for (const word of row.words) {
        if (text && word.bbox.x0 - prevEnd > row.height * 0.9) text += ' ';
        text += word.text;
        prevEnd = word.bbox.x1;
      }
      return text.trim();
    })
    .filter(Boolean)
    .join('\n');
}

let workerUrlPromise: Promise<string> | null = null;

/** 创建一次 OCR 会话，可连续识别多页；用完必须 terminate 释放内存。 */
export async function createOcrSession(onStatus?: (status: string, progress: number) => void): Promise<OcrSession> {
  if (!ocrSupported()) throw new Error('当前浏览器不支持离线 OCR');
  if (!workerUrlPromise) workerUrlPromise = buildWorkerUrl();

  const worker: OcrWorker = await createWorker('chi_sim', OEM.LSTM_ONLY, {
    workerPath: await workerUrlPromise,
    workerBlobURL: false,
    langPath: 'https://kangji.local/tessdata',
    gzip: true,
    cacheMethod: 'none',
    logger: (m) => {
      if (onStatus && m.status) onStatus(m.status, m.progress ?? 0);
    },
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
  });

  return {
    recognize: async (input) => {
      // 光栅化后的 canvas 没有 DPI 元数据，Tesseract 自动估计会严重偏大。
      // 用 rasterizePdf 记录的实际渲染 DPI；照片等 Blob 则保持自动估计。
      await worker.setParameters({ user_defined_dpi: dpiFor(input) });
      const { data } = await worker.recognize(input, {}, { text: true, blocks: true });
      const laid = layoutOcrBlocks(data.blocks as OcrBlock[] | null);
      return laid || data.text || '';
    },
    recognizeDigits: async (input) => {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        tessedit_char_whitelist: '0123456789',
        user_defined_dpi: dpiFor(input),
      });
      try {
        const { data } = await worker.recognize(input, {}, { text: true });
        return data.text || '';
      } finally {
        // 恢复默认参数，避免影响后续的报告识别
        await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, tessedit_char_whitelist: '' });
      }
    },
    terminate: async () => {
      await worker.terminate();
    },
  };
}

function dpiFor(input: HTMLCanvasElement | Blob): string {
  if (typeof HTMLCanvasElement !== 'undefined' && input instanceof HTMLCanvasElement) {
    const dpi = input.dataset.kjDpi;
    return dpi && /^\d+$/.test(dpi) ? dpi : '300';
  }
  return '0';
}

/**
 * 修复 OCR 常见排版问题：Tesseract 会在汉字之间插空格，
 * 「收缩 压 132」需要还原成「收缩压 132」，否则指标别名匹配不到。
 */
export function normalizeOcrText(text: string): string {
  return text
    .replace(/ /g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/([㐀-鿿])[ \t]*(?=[㐀-鿿])/g, '$1')
    .replace(/([㐀-鿿])[ \t]*([:：])[ \t]*/g, '$1$2')
    .replace(/(\d)[ \t]*([.．])[ \t]*(\d)/g, '$1.$3')
    .replace(/(\d)[ \t]*([/／])[ \t]*(\d)/g, '$1/$2')
    .replace(/[ \t]+(?=[，。；：！？、])/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    // 中文报表里常见的字形混淆，纠正后再交给指标/机构匹配
    .replace(/束东方/g, '京东方')
    .replace(/肌醋/g, '肌酐')
    .replace(/胆轩醇/g, '胆固醇')
    .replace(/谷琴转氨酶/g, '谷丙转氨酶')
    .replace(/休重/g, '体重')
    // 扫描件里「蛋白/酯/氨」常被认错，表头对不上就整项丢失
    .replace(/甘油三脂/g, '甘油三酯')
    .replace(/血红和旦白/g, '血红蛋白')
    .replace(/脂和蛋白/g, '脂蛋白')
    .replace(/脂重白/g, '脂蛋白')
    .replace(/谷氮酰基/g, '谷氨酰基')
    .replace(/^(\s*)Y-\s*和?/gm, '$1γ-')
    // 「T22」多半是「122」，T 是 1 的误识别
    .replace(/(^|\s)T(\d{2,3})(?=\s)/g, '$11$2');
}

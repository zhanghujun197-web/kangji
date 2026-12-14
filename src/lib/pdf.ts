/**
 * PDF 文本提取（pdf.js）：从体检报告 PDF 的文字层按视觉坐标重建行列，
 * 生成 parse.ts 可解析的文本；扫描件 PDF 可转位图交给 OCR。
 * worker 在构建时内联成 Blob，保证单文件应用离线（含 file://）可用。
 */
import * as pdfjsLib from 'pdfjs-dist';
// The worker is inlined at build time and started from a Blob URL, so the
// single-file app keeps working offline (even when opened via file://).
import workerSource from 'pdfjs-dist/build/pdf.worker.min.js?raw';

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

let workerUrl: string | undefined;

function setupWorker() {
  if (workerUrl) return;
  workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
}

interface Row {
  y: number;
  height: number;
  parts: Array<{ x: number; text: string }>;
}

/** Rebuild visual lines from absolutely-positioned PDF text runs. */
function layoutLines(items: TextItemLike[]): string[] {
  const rows: Row[] = [];

  for (const item of items) {
    if (!item.str) continue;
    const text = item.str.replace(/\s+/g, ' ');
    if (!text.trim()) continue;
    const x = item.transform[4];
    const y = item.transform[5];
    const height = item.height || Math.abs(item.transform[3]) || 10;
    const tolerance = Math.max(1.5, height * 0.35);
    let row = rows.find((r) => Math.abs(r.y - y) <= tolerance);
    if (!row) {
      row = { y, height, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, text });
  }

  rows.sort((a, b) => b.y - a.y);
  return rows.map((row) => {
    row.parts.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEnd = Number.NEGATIVE_INFINITY;
    for (const part of row.parts) {
      // A wide horizontal gap means a new column; a narrow gap is just
      // how the PDF splits Chinese characters into separate runs.
      if (line && part.x - prevEnd > row.height * 2.5) line += ' ';
      line += part.text;
      prevEnd = part.x + part.text.length * row.height * 0.55;
    }
    return line.trim();
  });
}

export interface PdfTextResult {
  text: string;
  pages: number;
}

/** 把单页渲染成 canvas，供 OCR 使用。 */
async function renderPageForOcr(
  page: {
    getViewport: (opts: { scale: number }) => { width: number; height: number; scale: number };
    render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: never }) => { promise: Promise<void> };
  },
  scale: number,
): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 });
  const fit = Math.min(scale, 3400 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale: fit });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('无法创建画布');
  // 记录实际渲染 DPI，OCR 时告诉 Tesseract；canvas 没有 PNG 的 DPI 元数据，
  // 交给它自动估计会把 3400px 的页面误判为 390dpi，导致表格文字识别失败。
  canvas.dataset.kjDpi = String(Math.round(viewport.scale * 72));
  await page.render({ canvasContext: ctx, viewport: viewport as never }).promise;
  return canvas;
}

/**
 * Render PDF pages to canvases for OCR. The callback receives one page at a
 * time so the caller can recognize it and release the canvas before the next
 * page is rendered (scanned reports can be large).
 */
export async function rasterizePdf(
  file: Blob,
  onPage: (canvas: HTMLCanvasElement, page: number, total: number) => Promise<void>,
  maxPages = 40,
  scale = 3.5,
): Promise<number> {
  setupWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const total = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= total; p++) {
      const page = await doc.getPage(p);
      try {
        const canvas = await renderPageForOcr(page, scale);
        try {
          await onPage(canvas, p, total);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        page.cleanup();
      }
    }
    return total;
  } finally {
    await doc.destroy();
  }
}

export interface PdfTextOptions {
  /** 没有文字层的页面（扫描页）会渲染成 canvas 交给该回调做 OCR。 */
  ocrPage?: (canvas: HTMLCanvasElement, page: number, total: number) => Promise<string>;
}

/**
 * Extract the text layer from a PDF. Scanned PDFs (images only) yield little
 * or no text — callers should fall back to paste/manual entry in that case.
 * 混合版 PDF（文字 + 扫描检验单）会对缺文字的页单独调用 ocrPage 补齐。
 */
export async function extractPdfText(
  file: Blob,
  maxPages = 40,
  options: PdfTextOptions = {},
): Promise<PdfTextResult> {
  setupWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const lines: string[] = [];
    const pages = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      try {
        const content = await page.getTextContent();
        const pageText = layoutLines(content.items as TextItemLike[]).join('\n');
        if (options.ocrPage && pageText.replace(/\s/g, '').length < 20) {
          const canvas = await renderPageForOcr(page, 3.5);
          try {
            const ocrText = await options.ocrPage(canvas, p, pages);
            lines.push(ocrText || pageText);
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        } else {
          lines.push(pageText);
        }
      } finally {
        page.cleanup();
      }
    }
    return { text: lines.join('\n'), pages };
  } finally {
    await doc.destroy();
  }
}

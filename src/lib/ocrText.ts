/**
 * OCR 纯工具函数：不依赖 tesseract.js，可安全留在首屏包中。
 * 重型的识别引擎在 src/lib/ocr.ts，由调用方按需动态 import。
 */

export function ocrSupported(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof DecompressionStream !== 'undefined'
  );
}

/**
 * 修复 OCR 常见排版问题：Tesseract 会在汉字之间插空格，
 * 「收缩 压 132」需要还原成「收缩压 132」，否则指标别名匹配不到。
 */
export function normalizeOcrText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/([㐀-鿿])[ \t]*(?=[㐀-鿿])/g, '$1')
    .replace(/([㐀-鿿])[ \t]*([:：])[ \t]*/g, '$1$2')
    .replace(/(\d)[ \t]*([.．])[ \t]*(\d)/g, '$1.$3')
    .replace(/(\d)[ \t]*([/／])[ \t]*(\d)/g, '$1/$2')
    .replace(/[ \t]+(?=[，。；：！？、])/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/束东方/g, '京东方')
    .replace(/肌醋/g, '肌酐')
    .replace(/胆轩醇/g, '胆固醇')
    .replace(/谷琴转氨酶/g, '谷丙转氨酶')
    .replace(/休重/g, '体重')
    .replace(/甘油三脂/g, '甘油三酯')
    .replace(/血红和旦白/g, '血红蛋白')
    .replace(/脂和蛋白/g, '脂蛋白')
    .replace(/脂重白/g, '脂蛋白')
    .replace(/谷氮酰基/g, '谷氨酰基')
    .replace(/^(\s*)Y-\s*和?/gm, '$1γ-')
    .replace(/(^|\s)T(\d{2,3})(?=\s)/g, '$11$2');
}

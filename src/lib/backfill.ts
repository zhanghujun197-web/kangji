import { normalizeOcrText, ocrSupported } from './ocrText';
import type { OcrSession } from './ocr';
import { makeItem, parseReportText, type ParsedReport } from './parse';
import { getAttachment } from './storage';
import type { ExamItem, ExamReport, Gender, StoredAttachment } from '../types';

/**
 * 从已归档的原始附件里补齐历年报告缺失的体重指数。
 *
 * 旧版本只读取 PDF 文字层，扫描件/照片往往只存下了附件而没有指标；趋势页又会
 * 用当前档案的身高体重补算，导致前几年出现一条完全相同的“假”BMI 曲线。
 * 这里在本机重新走一遍「文字层 → OCR」，把报告原文中的身高、体重、BMI 补进
 * 报告条目，附件始终不离开浏览器。
 */

function isPdf(name: string, type: string): boolean {
  return type === 'application/pdf' || /\.pdf$/i.test(name);
}

function isRecognizable(name: string, type: string): boolean {
  return isPdf(name, type) || type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|heic)$/i.test(name);
}

export function hasBmi(report: ExamReport): boolean {
  return report.items.some((i) => i.code === 'bmi' && Number.isFinite(i.value));
}

/** 缺少 BMI，且还有机会从附件或同报告身高体重补出来的报告 */
export function backfillCandidates(reports: ExamReport[]): ExamReport[] {
  return reports.filter((report) => {
    if (hasBmi(report)) return false;
    const hasAttachment = report.attachments.some((a) => isRecognizable(a.name, a.type));
    const h = report.items.find((i) => i.code === 'height')?.value;
    const w = report.items.find((i) => i.code === 'weight')?.value;
    return hasAttachment || (!!h && !!w);
  });
}

export interface BackfillProgress {
  done: number;
  total: number;
  /** 当前处理的报告日期，用于界面提示 */
  label: string;
}

export interface BackfillSummary {
  /** 实际处理的报告数 */
  scanned: number;
  /** 有更新的报告数 */
  updated: number;
  /** 补入的 BMI 项数 */
  addedBmi: number;
  /** 补入的全部指标项数 */
  addedItems: number;
  /** 处理了但仍未得到 BMI 的报告数 */
  failed: number;
  updates: ExamReport[];
}

function plausibleBmi(value: number): boolean {
  return Number.isFinite(value) && value >= 10 && value <= 60;
}

/** 用同一份报告里的身高、体重补算 BMI（不借用当前档案） */
function bmiFromVitals(items: ExamItem[], gender: Gender): ExamItem | null {
  const h = items.find((i) => i.code === 'height')?.value ?? 0;
  const w = items.find((i) => i.code === 'weight')?.value ?? 0;
  if (h < 120 || h > 220 || w < 30 || w > 300) return null;
  const bmi = w / Math.pow(h / 100, 2);
  if (!plausibleBmi(bmi)) return null;
  return makeItem('bmi', Math.round(bmi * 10) / 10, gender);
}

/** 合并识别结果：只补缺失项目，不覆盖用户已经核对/修改过的指标 */
function mergeMissing(
  report: ExamReport,
  parsed: ParsedReport | null,
  gender: Gender,
): { report: ExamReport; added: number; addedBmi: number } | null {
  const map = new Map<string, ExamItem>(report.items.map((i) => [i.code, i]));
  let added = 0;
  let addedBmi = 0;

  if (parsed) {
    for (const item of parsed.items) {
      if (item.code === 'bmi' && !plausibleBmi(item.value)) continue;
      if (map.has(item.code)) continue;
      map.set(item.code, item);
      added += 1;
      if (item.code === 'bmi') addedBmi += 1;
    }
  }

  if (!map.has('bmi')) {
    const derived = bmiFromVitals([...map.values()], gender);
    if (derived) {
      map.set('bmi', derived);
      added += 1;
      addedBmi += 1;
    }
  }

  if (!added) return null;
  return {
    report: {
      ...report,
      items: [...map.values()],
      institution: report.institution.trim() || parsed?.institution || '',
      updatedAt: new Date().toISOString(),
    },
    added,
    addedBmi,
  };
}

/** 读取一份报告的全部附件，先文字层、再本机 OCR */
async function recognizeReport(
  report: ExamReport,
  gender: Gender,
  getSession: () => Promise<OcrSession>,
): Promise<ParsedReport | null> {
  const metas = report.attachments.filter((a) => isRecognizable(a.name, a.type));
  if (!metas.length) return null;

  let text = '';
  for (const meta of metas) {
    if (!isPdf(meta.name, meta.type)) continue;
    try {
      const stored = await getAttachment(meta.id);
      if (!stored?.blob) continue;
      const { extractPdfText } = await import('./pdf');
      const result = await extractPdfText(stored.blob);
      text += `\n${result.text}`;
    } catch (err) {
      console.warn('读取报告附件文字层失败', meta.name, err);
    }
  }

  let parsed =
    text.replace(/\s/g, '').length >= 10 ? parseReportText(normalizeOcrText(text), gender) : null;
  if (parsed?.items.length) return parsed;
  if (!ocrSupported()) return parsed;

  let ocrText = '';
  const session = await getSession();
  for (const meta of metas) {
    let stored: StoredAttachment | undefined;
    try {
      stored = await getAttachment(meta.id);
    } catch {
      continue;
    }
    if (!stored?.blob) continue;
    try {
      if (isPdf(meta.name, meta.type)) {
        const { rasterizePdf } = await import('./pdf');
        await rasterizePdf(stored.blob, async (canvas) => {
          ocrText += `\n${await session.recognize(canvas)}`;
        });
      } else {
        ocrText += `\n${await session.recognize(stored.blob)}`;
      }
    } catch (err) {
      console.warn('OCR 识别报告附件失败', meta.name, err);
    }
  }

  if (ocrText.replace(/\s/g, '').length >= 10) {
    parsed = parseReportText(normalizeOcrText(ocrText), gender);
  }
  return parsed;
}

/**
 * 批量补齐历史报告的体重指数。只处理缺少 BMI 的报告，只新增缺失指标，
 * 不改动用户已有的数值、日期和备注。
 */
export async function backfillReportHistory(
  reports: ExamReport[],
  gender: Gender,
  options: { onProgress?: (progress: BackfillProgress) => void } = {},
): Promise<BackfillSummary> {
  const targets = backfillCandidates(reports);
  const updates: ExamReport[] = [];
  let addedItems = 0;
  let addedBmi = 0;
  let failed = 0;

  // 用对象持有会话：闭包里的赋值不会被 TS 的收窄分析识别为“可能已创建”
  const holder: { session: OcrSession | null } = { session: null };
  const getSession = async () => {
    if (!holder.session) {
      const { createOcrSession } = await import('./ocr');
      holder.session = await createOcrSession();
    }
    return holder.session;
  };

  try {
    for (let i = 0; i < targets.length; i += 1) {
      const report = targets[i];
      options.onProgress?.({ done: i, total: targets.length, label: report.date });
      try {
        const parsed = await recognizeReport(report, gender, getSession);
        const merged = mergeMissing(report, parsed, gender);
        if (merged) {
          updates.push(merged.report);
          addedItems += merged.added;
          addedBmi += merged.addedBmi;
        } else {
          failed += 1;
        }
      } catch (err) {
        console.warn('补齐历史报告失败', report.date, err);
        failed += 1;
      }
    }
  } finally {
    if (holder.session) await holder.session.terminate().catch(() => undefined);
  }

  options.onProgress?.({ done: targets.length, total: targets.length, label: '' });
  return {
    scanned: targets.length,
    updated: updates.length,
    addedBmi,
    addedItems,
    failed,
    updates,
  };
}

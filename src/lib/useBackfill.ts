import { useCallback, useRef, useState } from 'react';
import { backfillReportHistory, type BackfillProgress } from './backfill';
import type { ExamReport, Gender } from '../types';

/**
 * 批量补齐历史报告 BMI 的界面状态。识别在本机进行，完成后逐份回写报告。
 */
export function useBackfill(
  reports: ExamReport[],
  gender: Gender,
  onSave: (report: ExamReport) => void,
  notify: (message: string) => void,
) {
  const [progress, setProgress] = useState<BackfillProgress | null>(null);
  const [summary, setSummary] = useState<string>();
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setSummary(undefined);
    setProgress({ done: 0, total: 0, label: '' });
    try {
      const result = await backfillReportHistory(reports, gender, { onProgress: setProgress });
      result.updates.forEach(onSave);

      let message: string;
      if (!result.scanned) {
        message = '没有需要补齐的报告：历年报告都已有体重指数，或缺少可识别的附件与身高体重。';
      } else if (!result.updated) {
        message = `已在本机重新识别 ${result.scanned} 份报告，但没有提取到体重指数。可以打开报告手动补充身高和体重。`;
      } else {
        message = `已在本机重新识别 ${result.scanned} 份报告，更新 ${result.updated} 份，补入 ${result.addedItems} 项指标（其中体重指数 ${result.addedBmi} 项）${
          result.failed ? `；另有 ${result.failed} 份未提取到体重指数` : ''
        }。请打开报告核对数值。`;
      }
      setSummary(message);
      notify(message);
    } catch (err) {
      console.warn('补齐历史报告失败', err);
      const message = '重新识别失败，请稍后重试，或打开报告手动补充身高体重。';
      setSummary(message);
      notify(message);
    } finally {
      running.current = false;
      setProgress(null);
    }
  }, [reports, gender, onSave, notify]);

  return { progress, summary, run };
}

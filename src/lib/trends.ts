/**
 * 趋势分析：把同一指标在历年报告中的数值连成时间序列，做线性回归——
 * 算出每年变化斜率（slopePerYear）与拟合优度 r²，外推未来一年的预测点，
 * 并判断按当前趋势何时会越出参考范围（willExceed）。数据点越多人预测越可靠。
 * 注意：历史点只用该报告自带的身高体重，不套用当前档案，避免伪造历史 BMI。
 */
import { INDICATOR_MAP, formatValue, itemStatus } from '../data/catalog';
import type { ExamReport, Profile, TrendAnalysis, TrendForecastPoint, TrendPoint } from '../types';
import { enrichReport } from './scoring';

const DAY = 86400000;
const YEAR = 365.25;

function yearsBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / DAY / YEAR;
}

function addYears(date: string, years: number): string {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  const nd = new Date(d.getTime());
  nd.setFullYear(nd.getFullYear() + Math.floor(years));
  const frac = years - Math.floor(years);
  nd.setTime(nd.getTime() + frac * YEAR * DAY);
  return nd.toISOString().slice(0, 10);
}

function fmt(v: number, decimals: number): string {
  return v.toFixed(decimals);
}

export function analyzeTrend(code: string, reports: ExamReport[], profile: Profile | null): TrendAnalysis | null {
  const def = INDICATOR_MAP[code];
  if (!def) return null;
  const gender = profile?.basic.gender ?? 'male';
  const points: TrendPoint[] = [];
  for (const report of [...reports].sort((a, b) => a.date.localeCompare(b.date))) {
    // 历年趋势只用该报告自己的身高/体重，不套用当前档案，避免伪造历史 BMI
    const item = enrichReport(report, profile, { profileFallback: false }).get(code);
    if (item && Number.isFinite(item.value)) points.push({ date: report.date, value: item.value });
  }
  if (!points.length) return null;

  const ref = def.ref(gender);
  const last = points[points.length - 1];
  const status = itemStatus({ value: last.value, refLow: ref.low, refHigh: ref.high });
  const n = points.length;

  let slopePerYear = 0;
  let r2 = 0;
  let direction: TrendAnalysis['direction'] = 'flat';
  let forecast: TrendForecastPoint[] = [];
  let willExceed: TrendAnalysis['willExceed'] = null;
  let reliability: TrendAnalysis['reliability'] = 'low';

  if (n >= 2) {
    const x0 = points[0].date;
    const xs = points.map((p) => yearsBetween(x0, p.date));
    const ys = points.map((p) => p.value);
    const meanX = xs.reduce((s, v) => s + v, 0) / n;
    const meanY = ys.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (xs[i] - meanX) * (ys[i] - meanY);
      den += Math.pow(xs[i] - meanX, 2);
    }
    slopePerYear = den === 0 ? 0 : num / den;
    const intercept = meanY - slopePerYear * meanX;
    let ssTot = 0;
    let ssRes = 0;
    for (let i = 0; i < n; i++) {
      const pred = intercept + slopePerYear * xs[i];
      ssTot += Math.pow(ys[i] - meanY, 2);
      ssRes += Math.pow(ys[i] - pred, 2);
    }
    r2 = ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot);

    const relThreshold = Math.max(Math.abs(meanY) * 0.01, 0.0001);
    direction = Math.abs(slopePerYear) < relThreshold ? 'flat' : slopePerYear > 0 ? 'up' : 'down';

    const lastX = xs[xs.length - 1];
    const intercept2 = intercept;
    forecast = [1, 3].map((y) => ({
      date: addYears(last.date, y),
      value: Math.max(0, intercept2 + slopePerYear * (lastX + y)),
      predicted: true as const,
    }));

    if (slopePerYear !== 0) {
      const bounds: { bound: 'high' | 'low'; value?: number }[] = [
        { bound: 'high', value: ref.high },
        { bound: 'low', value: ref.low },
      ];
      for (const b of bounds) {
        if (b.value === undefined) continue;
        const xCross = (b.value - intercept2) / slopePerYear;
        if (xCross > lastX + 0.05 && xCross <= lastX + 5) {
          const date = addYears(last.date, xCross - lastX);
          willExceed = { date, value: b.value, bound: b.bound };
          break;
        }
      }
    }

    reliability = n >= 4 && r2 >= 0.55 ? 'high' : n >= 3 && r2 >= 0.3 ? 'medium' : 'low';
  }

  let interpretation = '';
  if (n === 1) {
    interpretation = `目前仅有 1 次检测记录（${formatValue(def, last.value)} ${def.unit}），暂无法判断趋势，建议按年度持续记录。`;
  } else {
    const trendText =
      direction === 'flat'
        ? '总体保持平稳'
        : direction === 'up'
          ? `呈上升趋势，年均变化 +${fmt(Math.abs(slopePerYear), Math.max(2, def.decimals))} ${def.unit}`
          : `呈下降趋势，年均变化 -${fmt(Math.abs(slopePerYear), Math.max(2, def.decimals))} ${def.unit}`;
    interpretation = `近 ${n} 次检测${trendText}（拟合度 R²=${r2.toFixed(2)}）。`;
    if (forecast.length) {
      const f3 = forecast[forecast.length - 1];
      interpretation += `按当前线性趋势外推，${f3.date} 预计约为 ${formatValue(def, f3.value)} ${def.unit}`;
      interpretation += willExceed
        ? `，并可能在 ${willExceed.date} 前后${willExceed.bound === 'high' ? '超过参考上限' : '低于参考下限'}。`
        : '。';
    }
    if (reliability === 'low') interpretation += ' 记录次数较少或波动较大，预测仅供参考。';
  }

  return {
    code,
    name: def.name,
    unit: def.unit,
    decimals: def.decimals,
    points,
    refLow: ref.low,
    refHigh: ref.high,
    slopePerYear,
    r2,
    direction,
    forecast,
    status,
    reliability,
    willExceed,
    interpretation,
  };
}

export const KEY_TREND_CODES = ['bmi', 'sbp', 'fpg', 'ldl', 'tg', 'ua', 'alt', 'hba1c'];

export function keyTrends(reports: ExamReport[], profile: Profile | null): TrendAnalysis[] {
  return KEY_TREND_CODES.map((code) => analyzeTrend(code, reports, profile)).filter(
    (t): t is TrendAnalysis => !!t,
  );
}

export function trendScore(t: TrendAnalysis): number {
  let score = 0;
  if (t.status === 'high' || t.status === 'low') score += 3;
  if (t.willExceed) score += 2;
  if (t.direction === 'up' && (t.code === 'ldl' || t.code === 'fpg' || t.code === 'ua' || t.code === 'tg' || t.code === 'alt' || t.code === 'bmi' || t.code === 'sbp')) score += 2;
  if (t.direction === 'down' && (t.code === 'hdl' || t.code === 'egfr')) score += 2;
  return score;
}

export function formatDateCN(date: string): string {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/**
 * 展示层格式化工具：所有"给人看"的文案转换集中在这里——
 * 日期的中文/短格式、年龄文本、指标状态文案与颜色（statusLabel/statusTone
 * 映射到 Badge 的 good/warn/bad）、风险等级文案等。页面不做格式化，统一取用。
 */
import type { RiskLevel } from '../types';
import type { Tone } from '../components/ui';

export function dateCN(date?: string): string {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function dateShort(date?: string): string {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function dateCompact(date?: string): string {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ageText(birthDate?: string): string {
  if (!birthDate) return '';
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age -= 1;
  return age > 0 && age < 120 ? `${age} 岁` : '';
}

export function statusLabel(status: 'normal' | 'high' | 'low' | 'unknown'): string {
  if (status === 'high') return '偏高';
  if (status === 'low') return '偏低';
  if (status === 'normal') return '正常';
  return '待评估';
}

export function statusTone(status: 'normal' | 'high' | 'low' | 'unknown'): Tone {
  if (status === 'high') return 'bad';
  if (status === 'low') return 'warn';
  if (status === 'normal') return 'good';
  return 'neutral';
}

export const RISK_LEVEL_TEXT: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
};

export function rangeText(low?: number, high?: number, unit?: string): string {
  if (low !== undefined && high !== undefined) return `${low}–${high}${unit ? ` ${unit}` : ''}`;
  if (high !== undefined) return `< ${high}${unit ? ` ${unit}` : ''}`;
  if (low !== undefined) return `> ${low}${unit ? ` ${unit}` : ''}`;
  return '—';
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

export function weekdayCN(date = new Date()): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
}

export function todayCN(): string {
  const d = new Date();
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${weekdayCN(d)}`;
}

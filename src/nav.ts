/**
 * 导航配置：整个应用的"路由表"。
 * Tab 联合类型是合法页面 key 的全集；App.tsx 用它做 switch 渲染对应页面。
 * NAV_ITEMS 是底部导航栏的渲染数据（图标 + 文案 + 副标题），文案保持四字对齐。
 */
import type { IconName } from './components/Icons';

export type Tab = 'dashboard' | 'profile' | 'reports' | 'trends' | 'risk' | 'plan' | 'diet';

export interface NavItem {
  key: Tab;
  label: string;
  icon: IconName;
  hint: string;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: '健康概览', icon: 'dashboard', hint: '评分与今日重点' },
  { key: 'profile', label: '健康档案', icon: 'user', hint: '基本资料、账号与同步' },
  { key: 'reports', label: '检查报告', icon: 'file', hint: '体检指标与影像检查' },
  { key: 'trends', label: '趋势分析', icon: 'trend', hint: '历年变化与预测' },
  { key: 'risk', label: '风险评估', icon: 'shield', hint: '风险与筛查建议' },
  { key: 'plan', label: '干预计划', icon: 'plan', hint: '运动饮食睡眠' },
  { key: 'diet', label: '饮食记录', icon: 'food', hint: '三餐拍照、热量与营养' },
];

/**
 * 健康评分引擎：Dashboard 总分背后的三个维度——
 * 1. 体检得分：enrichReport() 补全参考范围后，按类别（血糖/血脂/肝肾功能…）打分
 * 2. 生活方式：吸烟/饮酒/运动/饮食问卷计分，MET 估算周活动量
 * 3. 心理睡眠：睡眠质量 + 心理量表计分
 * enrichReport() 还负责"报告自带身高体重时重算 BMI"等数据增强，被多处复用。
 */
import {
  CATEGORY_LABELS,
  INDICATOR_MAP,
  SCORED_CATEGORIES,
  itemStatus,
  type IndicatorCategory,
} from '../data/catalog';
import { ageFromBirth, arr, num, str } from '../data/questionnaire';
import type {
  DimensionScore,
  ExamItem,
  ExamReport,
  HealthScore,
  Profile,
} from '../types';

export interface ExamAbnormal {
  name: string;
  status: 'high' | 'low';
}
export interface ExamCategoryScore {
  key: IndicatorCategory;
  name: string;
  score: number;
  coverage: number;
  count: number;
  abnormal: ExamAbnormal[];
}
export interface ExamScores {
  categories: ExamCategoryScore[];
  coverage: number;
}

export interface LifestyleScores {
  total: number;
  smoking: number;
  alcohol: number;
  activity: number;
  diet: number;
  met: number;
  auditC: number;
  details: Record<string, string>;
}

export interface MindScores {
  total: number;
  sleep: number;
  mental: number;
  details: Record<string, string>;
}

export function getLatestReport(reports: ExamReport[]): ExamReport | undefined {
  return [...reports].sort((a, b) => b.date.localeCompare(a.date))[0];
}

export function hasQuestionnaire(profile: Profile | null): boolean {
  if (!profile) return false;
  return Object.keys(profile.answers).length >= 4;
}

/**
 * 报告自身带有身高、体重时，用它们重算体重指数，覆盖可能来自档案或历史报告的旧值。
 * 只使用同一份报告内的数据，不会引入当前档案的身高体重。
 */
export function recomputeReportBmi(report: ExamReport): ExamReport {
  const height = report.items.find((i) => i.code === 'height')?.value;
  const weight = report.items.find((i) => i.code === 'weight')?.value;
  if (!height || !weight || height < 80 || height > 250 || weight < 20 || weight > 300) return report;
  const bmi = weight / Math.pow(height / 100, 2);
  if (!(bmi >= 8 && bmi <= 80)) return report;
  const value = Math.round(bmi * 10) / 10;
  const items = report.items.map((i) => (i.code === 'bmi' ? { ...i, value } : i));
  if (!items.some((i) => i.code === 'bmi')) {
    items.push({
      code: 'bmi',
      name: '体重指数',
      value,
      unit: 'kg/m²',
      refLow: 18.5,
      refHigh: 23.9,
    });
  }
  return { ...report, items };
}

/**
 * 把报告条目展开为 code -> item，并补齐 BMI、腰围、eGFR 等派生指标。
 *
 * `profileFallback` 控制报告缺少身高/体重时是否用当前档案补算。计算“最近一次”
 * 评分、风险时可以补算；但历年趋势必须关闭——否则每一年都会套用当前身高体重，
 * 画出一条并不来自报告的“平稳”曲线。
 */
export function enrichReport(
  report: ExamReport,
  profile: Profile | null,
  options: { profileFallback?: boolean } = {},
): Map<string, ExamItem> {
  const source = recomputeReportBmi(report);
  const map = new Map<string, ExamItem>();
  for (const item of source.items) {
    if (Number.isFinite(item.value)) map.set(item.code, item);
  }
  const basic = profile?.basic;
  const gender = basic?.gender ?? 'male';
  const age = ageFromBirth(basic?.birthDate ?? '');
  const allowProfile = options.profileFallback !== false;

  if (!map.has('bmi')) {
    const h = map.get('height')?.value ?? (allowProfile ? basic?.height : undefined) ?? 0;
    const w = map.get('weight')?.value ?? (allowProfile ? basic?.weight : undefined) ?? 0;
    if (h > 0 && w > 0) {
      const bmi = w / Math.pow(h / 100, 2);
      map.set('bmi', {
        code: 'bmi',
        name: '体重指数',
        value: Math.round(bmi * 10) / 10,
        unit: 'kg/m²',
        refLow: 18.5,
        refHigh: 23.9,
      });
    }
  }
  if (allowProfile && !map.has('waist') && basic?.waist) {
    map.set('waist', {
      code: 'waist',
      name: '腰围',
      value: basic.waist,
      unit: 'cm',
      refHigh: gender === 'male' ? 85 : 80,
    });
  }
  if (!map.has('egfr') && map.has('creatinine') && age > 18) {
    const cr = map.get('creatinine')!.value;
    const female = gender === 'female';
    const scr = cr / 88.4;
    const kappa = female ? 0.7 : 0.9;
    const alpha = female ? -0.241 : -0.302;
    const egfr =
      142 *
      Math.pow(Math.min(scr / kappa, 1), alpha) *
      Math.pow(Math.max(scr / kappa, 1), -1.2) *
      Math.pow(0.9938, age) *
      (female ? 1.012 : 1);
    map.set('egfr', {
      code: 'egfr',
      name: '估算肾小球滤过率',
      value: Math.round(egfr),
      unit: 'mL/min/1.73m²',
      refLow: 90,
    });
  }
  return map;
}

export function scoreExam(report: ExamReport, profile: Profile | null): ExamScores {
  const gender = profile?.basic.gender ?? 'male';
  const items = enrichReport(report, profile);
  const categories: ExamScores['categories'] = [];

  for (const key of SCORED_CATEGORIES) {
    let weighted = 0;
    let totalWeight = 0;
    let count = 0;
    const abnormal: ExamAbnormal[] = [];
    for (const def of Object.values(INDICATOR_MAP)) {
      if (def.category !== key || !def.score || !def.weight) continue;
      const item = items.get(def.code);
      if (!item) continue;
      const s = def.score(item.value, gender);
      weighted += s * def.weight;
      totalWeight += def.weight;
      count += 1;
      const st = itemStatus(item);
      if (st !== 'normal') abnormal.push({ name: def.name, status: st });
    }
    const maxWeight = Object.values(INDICATOR_MAP)
      .filter((d) => d.category === key && d.score && d.weight)
      .reduce((sum, d) => sum + d.weight, 0);
    const coverage = maxWeight ? totalWeight / maxWeight : 0;
    if (coverage >= 0.34 && count > 0) {
      categories.push({
        key,
        name: CATEGORY_LABELS[key],
        score: Math.round(weighted / totalWeight),
        coverage,
        count,
        abnormal,
      });
    }
  }
  const totalWeight = categories.reduce(
    (sum, c) => sum + ({ anthropometric: 0.24, metabolic: 0.28, liver: 0.1, kidney: 0.08, blood: 0.05 } as Record<string, number>)[c.key] * c.coverage,
    0,
  );
  const maxWeight = 0.24 + 0.28 + 0.1 + 0.08 + 0.05;
  return { categories, coverage: Math.min(1, totalWeight / maxWeight) };
}

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(v)));

export function scoreLifestyle(profile: Profile | null): LifestyleScores | null {
  if (!profile) return null;
  const a = profile.answers;
  if (Object.keys(a).length < 4) return null;

  // 吸烟
  let smoking = 100;
  const smokeStatus = str(a, 'smokeStatus', 'never');
  const secondhand = str(a, 'secondhand', 'none');
  const shPenalty = secondhand === 'often' ? 8 : secondhand === 'some' ? 3 : 0;
  if (smokeStatus === 'current') {
    const cigs = num(a, 'cigsPerDay', 10);
    const years = num(a, 'smokeYears', 0);
    smoking = clamp(92 - cigs * 1.8 - Math.max(0, years - 5) * 0.35 - shPenalty, 8, 90);
  } else if (smokeStatus === 'former') {
    smoking = clamp(86 + Math.min(14, num(a, 'quitYears', 0) * 2) - shPenalty, 30, 100);
  } else {
    smoking = clamp(100 - shPenalty, 70, 100);
  }

  // 饮酒（AUDIT-C）
  const freq = num(a, 'drinkFreq', 0);
  const drinks = num(a, 'drinksPerDay', 0);
  const binge = num(a, 'binge', 0);
  const q2 = drinks <= 2 ? 0 : drinks <= 4 ? 1 : drinks <= 6 ? 2 : drinks <= 9 ? 3 : 4;
  const auditC = freq + q2 + binge;
  const alcohol = freq === 0 ? 100 : clamp(100 - freq * 10 - drinks * 6 - binge * 8, 15, 95);

  // 运动
  const met =
    8 * num(a, 'vigDays') * num(a, 'vigMin', 0) +
    4 * num(a, 'modDays') * num(a, 'modMin', 0) +
    3.3 * num(a, 'walkDays') * num(a, 'walkMin', 0);
  let activity: number;
  if (met <= 0) activity = 20;
  else if (met < 150) activity = 25 + (met / 150) * 30;
  else if (met < 600) activity = 55 + ((met - 150) / 450) * 20;
  else if (met < 1500) activity = 75 + ((met - 600) / 900) * 15;
  else activity = 90 + Math.min(10, ((met - 1500) / 1500) * 10);
  if (num(a, 'strengthDays') >= 2) activity += 3;
  const sitting = num(a, 'sittingHours', 0);
  if (sitting > 8) activity -= Math.min(12, (sitting - 8) * 3);
  activity = clamp(activity, 10, 100);

  // 饮食
  const positive = ['veg', 'fruit', 'wholeGrain', 'fish', 'beans', 'dairy', 'breakfast'];
  const negative = ['redMeat', 'fried', 'sugary'];
  const posScores = positive
    .filter((id) => a[id] !== undefined)
    .map((id) => (num(a, id) / 4) * 100);
  const negScores = negative
    .filter((id) => a[id] !== undefined)
    .map((id) => 100 - num(a, id) * 18);
  const salt = str(a, 'salt', 'normal');
  const saltScore = salt === 'light' ? 100 : salt === 'salty' ? 55 : 85;
  const parts: { score: number; weight: number }[] = [];
  if (posScores.length) parts.push({ score: avg(posScores), weight: 0.55 });
  if (negScores.length) parts.push({ score: avg(negScores), weight: 0.3 });
  parts.push({ score: saltScore, weight: 0.15 });
  const wsum = parts.reduce((s, p) => s + p.weight, 0);
  const diet = clamp(parts.reduce((s, p) => s + p.score * p.weight, 0) / wsum);

  const total = clamp(smoking * 0.25 + alcohol * 0.15 + activity * 0.3 + diet * 0.3);

  return {
    total,
    smoking,
    alcohol,
    activity,
    diet,
    met: Math.round(met),
    auditC,
    details: {
      smoking:
        smokeStatus === 'current'
          ? `目前吸烟 ${num(a, 'cigsPerDay', 0)} 支/天`
          : smokeStatus === 'former'
            ? '已戒烟'
            : '不吸烟',
      alcohol: freq === 0 ? '不饮酒' : `AUDIT-C ${auditC} 分`,
      activity: `${Math.round(met)} MET-min/周`,
      diet: `饮食评分 ${diet}`,
    },
  };
}

export function scoreMind(profile: Profile | null): MindScores | null {
  if (!profile) return null;
  const a = profile.answers;
  if (Object.keys(a).length < 4) return null;

  const hours = num(a, 'sleepHours', 0);
  const latency = num(a, 'sleepLatency', 0);
  const awakenings = num(a, 'awakenings', 0);
  const regular = str(a, 'sleepRegular', 'some');
  const snore = str(a, 'snore', 'no');
  const apnea = str(a, 'apnea', 'no');
  const sleepy = str(a, 'daytimeSleepy', 'no');

  const durScore =
    hours === 0
      ? null
      : hours >= 7 && hours <= 9
        ? 100
        : hours >= 6
          ? 82
          : hours >= 5
            ? 60
            : hours > 9 && hours <= 10
              ? 88
              : hours > 10
                ? 65
                : 35;
  const latScore = latency === 0 ? null : latency <= 15 ? 100 : latency <= 30 ? 88 : latency <= 60 ? 68 : 45;
  const awkScore = awakenings === 0 ? 100 : awakenings === 1 ? 88 : awakenings === 2 ? 72 : 55;
  const regScore = regular === 'regular' ? 100 : regular === 'irregular' ? 65 : 85;
  const snoreScore = snore === 'no' ? 100 : snore === 'some' ? 90 : 75;
  const apneaScore = apnea === 'yes' ? 55 : 100;
  const sleepyScore = sleepy === 'no' ? 100 : sleepy === 'some' ? 88 : sleepy === 'often' ? 70 : 50;

  const sleepParts: { v: number; w: number }[] = [];
  if (durScore !== null) sleepParts.push({ v: durScore, w: 0.35 });
  if (latScore !== null) sleepParts.push({ v: latScore, w: 0.15 });
  sleepParts.push({ v: awkScore, w: 0.1 });
  sleepParts.push({ v: regScore, w: 0.12 });
  sleepParts.push({ v: snoreScore, w: 0.08 });
  sleepParts.push({ v: apneaScore, w: 0.12 });
  sleepParts.push({ v: sleepyScore, w: 0.08 });
  const sleepWeight = sleepParts.reduce((s, p) => s + p.w, 0);
  const sleep = clamp(sleepParts.reduce((s, p) => s + p.v * p.w, 0) / sleepWeight);

  const pss = num(a, 'pss1') + num(a, 'pss2') + num(a, 'pss3') + num(a, 'pss4');
  const phq = num(a, 'phq1') + num(a, 'phq2');
  const stressScore = 100 - (pss / 16) * 70;
  const moodScore = 100 - (phq / 6) * 65;
  const mental = clamp(stressScore * 0.6 + moodScore * 0.4);
  const total = clamp(sleep * 0.55 + mental * 0.45);

  return {
    total,
    sleep,
    mental,
    details: {
      sleep: hours > 0 ? `${hours} 小时/晚` : '未填写',
      mental: `压力 ${pss}/16 · 情绪 ${phq}/6`,
    },
  };
}

const FAMILY_LABELS: Record<string, string> = {
  hypertension: '高血压',
  diabetes: '糖尿病',
  chd: '冠心病/心梗',
  stroke: '脑卒中',
  dyslipidemia: '血脂异常',
  tumor: '肿瘤',
  gout: '痛风/高尿酸',
};
// 重度：明确增加早发风险的家族史；轻度：常见慢病家族史
const FAMILY_SEVERE = new Set(['chd', 'stroke', 'tumor']);

export interface FamilyScores {
  total: number;
  detail: string;
}

/**
 * 家族遗传维度：反映不可改变的遗传风险基线，分数越高代表遗传保护越好。
 * 未填写家族史时返回 null，不纳入评分与雷达图。
 */
export function scoreFamily(profile: Profile | null): FamilyScores | null {
  if (!profile) return null;
  const a = profile.answers;
  if (!('family' in a)) return null;
  const family = arr(a, 'family');
  if (family.length === 0 || family.includes('none')) {
    return { total: 100, detail: '无明确家族史' };
  }
  let score = 100;
  const labels: string[] = [];
  for (const f of family) {
    const label = FAMILY_LABELS[f];
    if (!label) continue;
    labels.push(label);
    score -= FAMILY_SEVERE.has(f) ? 16 : 9;
  }
  score = clamp(score, 35, 100);
  return { total: score, detail: labels.length ? `家族史：${labels.join('、')}` : '无明确家族史' };
}

function avg(list: number[]): number {
  return list.reduce((s, v) => s + v, 0) / list.length;
}

const DIM_WEIGHTS: Record<string, number> = {
  anthropometric: 0.24,
  metabolic: 0.28,
  liver: 0.1,
  kidney: 0.08,
  blood: 0.05,
  lifestyle: 0.15,
  mind: 0.1,
  family: 0.08,
};

export function gradeOf(score: number): { grade: string; level: HealthScore['gradeLevel'] } {
  if (score >= 85) return { grade: '优秀', level: 'good' };
  if (score >= 75) return { grade: '良好', level: 'good' };
  if (score >= 60) return { grade: '一般', level: 'warning' };
  if (score >= 45) return { grade: '需关注', level: 'serious' };
  return { grade: '需重点改善', level: 'critical' };
}

export function computeHealthScore(profile: Profile | null, reports: ExamReport[]): HealthScore {
  const sorted = [...reports].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0];
  const previous = sorted[1];
  const dims: DimensionScore[] = [];
  const notes: string[] = [];

  let examCoverage = 0;
  if (latest) {
    const exam = scoreExam(latest, profile);
    examCoverage = exam.coverage;
    for (const c of exam.categories) {
      const ab = c.abnormal;
      const detail = ab.length
        ? `${c.count} 项指标 · ${ab.length} 项异常：${ab.map((a) => `${a.name}${a.status === 'high' ? '偏高' : '偏低'}`).join('、')}`
        : `${c.count} 项指标 · 全部正常`;
      dims.push({
        key: c.key,
        name: c.name,
        score: c.score,
        weight: DIM_WEIGHTS[c.key] ?? 0.05,
        detail,
      });
    }
    if (exam.categories.length === 0) notes.push('体检报告中的可评分指标不足，建议补充血压、血脂、血糖等关键项目。');
  } else {
    notes.push('尚未录入体检报告，健康评分暂只基于问卷数据。');
  }

  const lifestyle = scoreLifestyle(profile);
  if (lifestyle) {
    dims.push({
      key: 'lifestyle',
      name: '生活方式',
      score: lifestyle.total,
      weight: DIM_WEIGHTS.lifestyle,
      detail: `吸烟 ${Math.round(lifestyle.smoking)} · 饮酒 ${Math.round(lifestyle.alcohol)} · 运动 ${Math.round(lifestyle.activity)} · 饮食 ${Math.round(lifestyle.diet)} · ${lifestyle.details.activity} · ${lifestyle.details.diet}`,
    });
  } else {
    notes.push('完成健康问卷后，生活方式与睡眠心理维度将纳入评分。');
  }

  const mind = scoreMind(profile);
  if (mind) {
    dims.push({
      key: 'mind',
      name: '睡眠心理',
      score: mind.total,
      weight: DIM_WEIGHTS.mind,
      detail: `睡眠 ${Math.round(mind.sleep)} · 心理 ${Math.round(mind.mental)} · ${mind.details.sleep} · ${mind.details.mental}`,
    });
  }

  const family = scoreFamily(profile);
  if (family) {
    dims.push({
      key: 'family',
      name: '家族遗传',
      score: family.total,
      weight: DIM_WEIGHTS.family,
      detail: `${family.detail}（${family.total}/100）`,
    });
  }

  const weightSum = dims.reduce((s, d) => s + d.weight, 0);
  const total = weightSum ? Math.round(dims.reduce((s, d) => s + (d.score ?? 0) * d.weight, 0) / weightSum) : null;
  const g = total === null ? { grade: '待完善', level: 'warning' as const } : gradeOf(total);

  let prevTotal: number | null = null;
  if (previous) {
    prevTotal = assembleTotal(profile, previous);
  }

  if (latest) {
    const months = monthsSince(latest.date);
    if (months > 12) notes.push(`最近一次体检距今约 ${Math.round(months)} 个月，建议更新体检数据。`);
  }

  return {
    total,
    grade: g.grade,
    gradeLevel: g.level,
    dimensions: dims,
    coverage: Math.round(weightSum * 100),
    examCoverage: Math.round(examCoverage * 100),
    prevTotal,
    date: latest?.date,
    notes,
  };
}

function assembleTotal(profile: Profile | null, report: ExamReport): number | null {
  const dims: { score: number; weight: number }[] = [];
  const exam = scoreExam(report, profile);
  for (const c of exam.categories) dims.push({ score: c.score, weight: DIM_WEIGHTS[c.key] ?? 0.05 });
  const lifestyle = scoreLifestyle(profile);
  if (lifestyle) dims.push({ score: lifestyle.total, weight: DIM_WEIGHTS.lifestyle });
  const mind = scoreMind(profile);
  if (mind) dims.push({ score: mind.total, weight: DIM_WEIGHTS.mind });
  const family = scoreFamily(profile);
  if (family) dims.push({ score: family.total, weight: DIM_WEIGHTS.family });
  const w = dims.reduce((s, d) => s + d.weight, 0);
  return w ? Math.round(dims.reduce((s, d) => s + d.score * d.weight, 0) / w) : null;
}

export function monthsSince(date: string): number {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 0;
  const now = new Date();
  return (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
}

export function abnormalItems(report: ExamReport, profile: Profile | null): ExamItem[] {
  const items = enrichReport(report, profile);
  return [...items.values()].filter((i) => itemStatus(i) !== 'normal' && INDICATOR_MAP[i.code]);
}

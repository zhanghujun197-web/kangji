/**
 * 饮食营养计算库（纯函数）：mealTotals/dayTotals 做餐次与每日汇总，
 * macroPct 计算宏量占比（蛋白/碳水 4、脂肪 9 kcal/g）并由 macroStatus
 * 判定健康区间（蛋白 15-25%、脂肪 20-30%、碳水 45-65%），
 * recentDailyTotals 出近 N 日趋势，estimateCalorieTarget 用 Mifflin-St Jeor
 * 公式估算热量目标，mealAdvice 生成个性化建议。DietPage 的数字都出自这里。
 */
import type { FoodEntry, MealKind, MealRecord } from '../types';

export interface MealTotals {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface DayTotals extends MealTotals {
  date: string;
  breakfast: MealTotals;
  lunch: MealTotals;
  dinner: MealTotals;
}

export interface MacroPct {
  protein: number; // % calories from protein
  fat: number;
  carbs: number;
}

const MEAL_ZERO: MealTotals = { calories: 0, protein: 0, fat: 0, carbs: 0 };

export function mealTotals(meal: MealRecord | undefined | null): MealTotals {
  if (!meal) return { ...MEAL_ZERO };
  const total = meal.foods.reduce(
    (acc, f) => ({
      calories: acc.calories + f.calories * f.amount,
      protein: acc.protein + f.protein * f.amount,
      fat: acc.fat + f.fat * f.amount,
      carbs: acc.carbs + f.carbs * f.amount,
    }),
    { ...MEAL_ZERO },
  );
  return roundTotals(total);
}

export function foodsTotals(foods: FoodEntry[]): MealTotals {
  const total = foods.reduce(
    (acc, f) => ({
      calories: acc.calories + f.calories * f.amount,
      protein: acc.protein + f.protein * f.amount,
      fat: acc.fat + f.fat * f.amount,
      carbs: acc.carbs + f.carbs * f.amount,
    }),
    { ...MEAL_ZERO },
  );
  return roundTotals(total);
}

function roundTotals(t: MealTotals): MealTotals {
  return {
    calories: Math.round(t.calories),
    protein: Math.round(t.protein * 10) / 10,
    fat: Math.round(t.fat * 10) / 10,
    carbs: Math.round(t.carbs * 10) / 10,
  };
}

export function dayTotals(meals: MealRecord[], date: string): DayTotals {
  const byMeal: Record<MealKind, MealRecord | undefined> = {
    breakfast: undefined,
    lunch: undefined,
    dinner: undefined,
  };
  for (const m of meals) {
    if (m.date !== date) continue;
    // 同一天同餐段取最近一次（updatedAt 优先，否则 createdAt）
    const existing = byMeal[m.meal];
    if (!existing) {
      byMeal[m.meal] = m;
    } else {
      const a = existing.updatedAt ?? existing.createdAt;
      const b = m.updatedAt ?? m.createdAt;
      if (b > a) byMeal[m.meal] = m;
    }
  }
  const breakfast = roundTotals(mealTotals(byMeal.breakfast));
  const lunch = roundTotals(mealTotals(byMeal.lunch));
  const dinner = roundTotals(mealTotals(byMeal.dinner));
  const rawTotal: MealTotals = {
    calories: breakfast.calories + lunch.calories + dinner.calories,
    protein: breakfast.protein + lunch.protein + dinner.protein,
    fat: breakfast.fat + lunch.fat + dinner.fat,
    carbs: breakfast.carbs + lunch.carbs + dinner.carbs,
  };
  return {
    date,
    ...roundTotals(rawTotal),
    breakfast,
    lunch,
    dinner,
  };
}

/** 从热量计算宏量营养素占比：蛋白质 4kcal/g，碳水 4kcal/g，脂肪 9kcal/g */
export function macroPct(totals: MealTotals): MacroPct {
  const total = totals.protein * 4 + totals.carbs * 4 + totals.fat * 9;
  if (total === 0) return { protein: 0, fat: 0, carbs: 0 };
  return {
    protein: Math.round((totals.protein * 4 / total) * 100),
    fat: Math.round((totals.fat * 9 / total) * 100),
    carbs: Math.round((totals.carbs * 4 / total) * 100),
  };
}

/**
 * 健康宏量占比范围：蛋白 15-25%、脂肪 20-30%、碳水 45-65%
 * 返回每项的 status：good / warn / bad
 */
export function macroStatus(pct: MacroPct): { protein: string; fat: string; carbs: string } {
  const check = (v: number, lo: number, hi: number, below: string, above: string) => {
    if (v === 0) return 'unknown';
    if (v < lo) return below;
    if (v > hi) return above;
    return 'good';
  };
  return {
    protein: check(pct.protein, 15, 25, 'low', 'high'),
    fat: check(pct.fat, 20, 30, 'low', 'high'),
    carbs: check(pct.carbs, 45, 65, 'low', 'high'),
  };
}

/**
 * 最大余数法取整：保证各整数占比合计恒为 100%，
 * 避免分项各自四舍五入后出现 99% / 101%。
 */
export function pct100(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const floors = values.map((v) => Math.floor((v / total) * 100));
  let rest = 100 - floors.reduce((a, b) => a + b, 0);
  const byFrac = values
    .map((v, i) => ({ i, frac: (v / total) * 100 - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  const out = [...floors];
  for (const { i } of byFrac) {
    if (rest <= 0) break;
    out[i] += 1;
    rest -= 1;
  }
  return out;
}

/**
 * 单餐宏量营养素热量占比（蛋白/碳水 4kcal/g，脂肪 9kcal/g），
 * 整数百分比且三项合计恒为 100%，供三餐营养图表使用。
 */
export function macroShare(totals: MealTotals): MacroPct {
  const [carbs, protein, fat] = pct100([totals.carbs * 4, totals.protein * 4, totals.fat * 9]);
  return { carbs, protein, fat };
}

/**
 * 三餐能量分配健康参考区间（占全天总能量百分比）。
 * 依据《中国居民膳食指南》三餐能量比建议（早:午:晚 ≈ 3:4:3），
 * 取早餐 25–30%、午餐 30–40%、晚餐 30–35%。
 */
export const MEAL_DISTRIBUTION_RANGES: Record<MealKind, { low: number; high: number }> = {
  breakfast: { low: 25, high: 30 },
  lunch: { low: 30, high: 40 },
  dinner: { low: 30, high: 35 },
};

export type MealDistributionStatus = 'good' | 'low' | 'high' | 'none';

/**
 * 各餐能量占比达标判定：good 达标 / low 不足 / high 过量 / none 未记录或不评估。
 * evaluable=false（全天记录不足两餐）时一律返回 none，避免单餐 100% 被误判为过量。
 */
export function mealDistributionStatus(
  pct: Record<MealKind, number>,
  evaluable = true,
): Record<MealKind, MealDistributionStatus> {
  const check = (v: number, r: { low: number; high: number }): MealDistributionStatus =>
    v === 0 ? 'none' : v < r.low ? 'low' : v > r.high ? 'high' : 'good';
  const out = {} as Record<MealKind, MealDistributionStatus>;
  for (const k of Object.keys(MEAL_DISTRIBUTION_RANGES) as MealKind[]) {
    out[k] = evaluable ? check(pct[k], MEAL_DISTRIBUTION_RANGES[k]) : 'none';
  }
  return out;
}

/**
 * 最近 N 天的每日总热量序列，用于图表趋势
 */
export function recentDailyTotals(meals: MealRecord[], days = 7): Array<{ date: string; calories: number }> {
  const out: Array<{ date: string; calories: number }> = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);
    out.push({ date: dateStr, calories: dayTotals(meals, dateStr).calories });
  }
  return out;
}

/**
 * 基于 Profile + 身高体重 + 干预计划 calorieTarget 给一个粗略的热量目标
 * 不追求精准，够做方向评估就行
 */
export function estimateCalorieTarget(opts: {
  gender: 'male' | 'female';
  age: number;
  height: number; // cm
  weight: number; // kg
  activityLevel?: 'low' | 'normal' | 'active';
  planCalorieTarget?: number;
}): number {
  if (opts.planCalorieTarget && opts.planCalorieTarget > 0) return opts.planCalorieTarget;
  // Mifflin-St Jeor BMR
  const bmr =
    10 * opts.weight +
    6.25 * opts.height -
    5 * opts.age +
    (opts.gender === 'male' ? 5 : -161);
  const factor = opts.activityLevel === 'low' ? 1.2 : opts.activityLevel === 'active' ? 1.55 : 1.375;
  return Math.round(bmr * factor);
}

/** 简易建议：热量 vs 目标、宏量占比健康度 */
export function mealAdvice(totals: MealTotals, targetCalories: number, pct: MacroPct): string[] {
  const tips: string[] = [];
  if (totals.calories === 0) return ['今天还没有记录饮食，拍一张照选几样食物开始吧！'];

  const diffPct = (totals.calories - targetCalories) / targetCalories;
  if (diffPct > 0.2) tips.push(`今日热量超出目标约 ${Math.round(diffPct * 100)}%，建议晚餐减少主食或高卡菜品。`);
  else if (diffPct > 0.1) tips.push(`今日热量略高于目标 ${Math.round(diffPct * 100)}%，注意晚餐控制分量。`);
  else if (diffPct < -0.2) tips.push(`今日热量低于目标 ${Math.round(-diffPct * 100)}%，注意加餐避免能量缺口过大。`);
  else if (diffPct < -0.1) tips.push(`今日热量略低于目标，保持规律三餐即可。`);
  else tips.push('今日热量接近目标，继续保持。');

  if (pct.protein < 15) tips.push('蛋白质占比偏低（<15%），建议增加鱼肉蛋奶豆。');
  else if (pct.protein > 25) tips.push('蛋白质占比偏高（>25%），注意多饮水。');

  if (pct.fat > 30) tips.push('脂肪占比偏高（>30%），注意烹调油和肥肉。');
  else if (pct.fat < 20 && totals.calories > 300) tips.push('脂肪占比偏低（<20%），可以适当增加坚果或优质油脂。');

  if (pct.carbs > 65) tips.push('碳水占比偏高（>65%），注意精制糖和主食分量。');
  else if (pct.carbs < 45 && totals.calories > 300) tips.push('碳水占比偏低（<45%），注意主食摄入。');

  return tips;
}

export const MEAL_LABELS: Record<MealKind, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
};

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

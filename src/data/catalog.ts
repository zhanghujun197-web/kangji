/**
 * 医学指标字典（数据核心）：每个体检指标的定义都在这里——
 * 编码/名称/别名/单位/分类/参考范围 ref(gender)/打分函数 score/单位换算 convert。
 * 下游依赖：parse.ts 靠它认指标，scoring.ts 靠它打分，trends.ts 靠它画趋势。
 * pw() 是"分段线性打分"辅助函数：给一组 (临界值, 得分) 点，中间线性插值。
 */
import type { Gender } from '../types';

export type IndicatorCategory = 'anthropometric' | 'metabolic' | 'liver' | 'kidney' | 'blood' | 'other';

export interface IndicatorRef {
  low?: number;
  high?: number;
}

export interface IndicatorDef {
  code: string;
  name: string;
  short: string;
  aliases: string[];
  unit: string;
  category: IndicatorCategory;
  group: string;
  decimals: number;
  weight: number;
  ref: (g: Gender) => IndicatorRef;
  score?: (v: number, g: Gender) => number;
  convert?: Record<string, number>;
  derived?: boolean;
  higherBetter?: boolean;
  note?: string;
}

export const CATEGORY_LABELS: Record<IndicatorCategory, string> = {
  anthropometric: '体格与血压',
  metabolic: '代谢与血脂',
  liver: '肝功能',
  kidney: '肾功能',
  blood: '血常规',
  other: '其他指标',
};

export const CATEGORY_ORDER: IndicatorCategory[] = ['anthropometric', 'metabolic', 'liver', 'kidney', 'blood', 'other'];

/** 分段线性打分：给出 (临界值, 得分) 序列，中间线性插值并夹在 0-100 */
export function pw(points: [number, number][]): (v: number) => number {
  return (v: number) => {
    if (!Number.isFinite(v)) return 0;
    if (v <= points[0][0]) return clamp(points[0][1]);
    for (let i = 1; i < points.length; i++) {
      if (v <= points[i][0]) {
        const [x0, y0] = points[i - 1];
        const [x1, y1] = points[i];
        const t = x1 === x0 ? 0 : (v - x0) / (x1 - x0);
        return clamp(Math.round(y0 + t * (y1 - y0)));
      }
    }
    return clamp(points[points.length - 1][1]);
  };
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

const byGender = (m: (v: number) => number, f: (v: number) => number) => (v: number, g: Gender) =>
  g === 'male' ? m(v) : f(v);

const R = (low?: number, high?: number) => (_g: Gender): IndicatorRef => ({ low, high });

const bmiScore = pw([
  [15, 35],
  [16.5, 50],
  [18.5, 88],
  [20, 100],
  [23.9, 100],
  [25, 84],
  [28, 58],
  [32, 35],
  [40, 18],
]);

const waistScore = byGender(
  pw([
    [65, 100],
    [85, 100],
    [90, 78],
    [95, 58],
    [105, 32],
  ]),
  pw([
    [60, 100],
    [80, 100],
    [85, 78],
    [90, 58],
    [100, 32],
  ]),
);

const sbpScore = pw([
  [85, 82],
  [90, 95],
  [110, 100],
  [120, 100],
  [130, 88],
  [140, 68],
  [160, 42],
  [180, 22],
]);

const dbpScore = pw([
  [50, 80],
  [60, 96],
  [75, 100],
  [80, 100],
  [85, 90],
  [90, 68],
  [100, 42],
  [110, 22],
]);

const hrScore = pw([
  [45, 70],
  [55, 92],
  [60, 100],
  [90, 100],
  [100, 86],
  [110, 62],
  [130, 35],
]);

const fpgScore = pw([
  [3.4, 70],
  [3.9, 95],
  [4.4, 100],
  [5.6, 100],
  [6.1, 84],
  [6.9, 55],
  [7.0, 50],
  [8, 34],
  [10, 20],
  [14, 10],
]);

const hba1cScore = pw([
  [4, 80],
  [4.5, 100],
  [5.7, 100],
  [6, 82],
  [6.4, 56],
  [6.5, 50],
  [8, 30],
  [10, 15],
]);

const tcScore = pw([
  [2.8, 100],
  [5.2, 100],
  [6.2, 68],
  [7.2, 44],
  [9, 25],
]);

const tgScore = pw([
  [0.4, 100],
  [1.7, 100],
  [2.3, 74],
  [3, 56],
  [5.6, 34],
  [8, 20],
  [12, 10],
]);

const ldlScore = pw([
  [1.5, 100],
  [3.4, 100],
  [4.1, 72],
  [4.9, 50],
  [6, 30],
  [8, 15],
]);

const hdlScore = byGender(
  pw([
    [0.5, 22],
    [0.8, 45],
    [1.0, 62],
    [1.3, 100],
    [1.9, 100],
  ]),
  pw([
    [0.6, 22],
    [0.9, 45],
    [1.2, 62],
    [1.5, 100],
    [2.0, 100],
  ]),
);

const uaScore = byGender(
  pw([
    [180, 100],
    [428, 100],
    [480, 66],
    [540, 42],
    [650, 20],
  ]),
  pw([
    [140, 100],
    [357, 100],
    [420, 66],
    [480, 42],
    [580, 20],
  ]),
);

const altScore = byGender(
  pw([
    [5, 100],
    [50, 100],
    [80, 70],
    [120, 45],
    [200, 25],
    [400, 10],
  ]),
  pw([
    [5, 100],
    [40, 100],
    [70, 70],
    [110, 45],
    [180, 25],
    [400, 10],
  ]),
);

const astScore = byGender(
  pw([
    [8, 100],
    [40, 100],
    [70, 70],
    [110, 45],
    [200, 25],
    [400, 10],
  ]),
  pw([
    [8, 100],
    [35, 100],
    [65, 70],
    [100, 45],
    [180, 25],
    [400, 10],
  ]),
);

const ggtScore = byGender(
  pw([
    [8, 100],
    [60, 100],
    [100, 66],
    [180, 36],
    [300, 18],
  ]),
  pw([
    [6, 100],
    [45, 100],
    [80, 66],
    [150, 36],
    [280, 18],
  ]),
);

const creatinineScore = byGender(
  pw([
    [45, 88],
    [57, 100],
    [97, 100],
    [110, 76],
    [130, 52],
    [200, 25],
    [400, 10],
  ]),
  pw([
    [35, 88],
    [41, 100],
    [73, 100],
    [90, 76],
    [110, 52],
    [180, 25],
    [350, 10],
  ]),
);

const hgbScore = byGender(
  pw([
    [90, 25],
    [110, 45],
    [130, 92],
    [140, 100],
    [175, 100],
    [195, 74],
  ]),
  pw([
    [80, 25],
    [100, 45],
    [115, 92],
    [125, 100],
    [150, 100],
    [170, 74],
  ]),
);

const wbcScore = pw([
  [1.5, 30],
  [3.5, 88],
  [4.5, 100],
  [9.5, 100],
  [11, 80],
  [15, 48],
  [25, 20],
]);

const pltScore = pw([
  [50, 25],
  [80, 50],
  [125, 100],
  [300, 100],
  [350, 90],
  [450, 58],
  [700, 30],
]);

export const INDICATORS: IndicatorDef[] = [
  {
    code: 'height',
    name: '身高',
    short: '身高',
    aliases: ['身高'],
    unit: 'cm',
    category: 'other',
    group: '体格与血压',
    decimals: 1,
    weight: 0,
    ref: () => ({}),
  },
  {
    code: 'weight',
    name: '体重',
    short: '体重',
    aliases: ['体重'],
    unit: 'kg',
    category: 'other',
    group: '体格与血压',
    decimals: 1,
    weight: 0,
    ref: () => ({}),
  },
  {
    code: 'bmi',
    name: '体重指数',
    short: 'BMI',
    aliases: ['体重指数', '体质指数', '身体质量指数', '休重指数', 'BMI'],
    unit: 'kg/m²',
    category: 'anthropometric',
    group: '体格与血压',
    decimals: 1,
    weight: 0.3,
    ref: R(18.5, 23.9),
    score: bmiScore,
    derived: true,
  },
  {
    code: 'waist',
    name: '腰围',
    short: '腰围',
    aliases: ['腰围'],
    unit: 'cm',
    category: 'anthropometric',
    group: '体格与血压',
    decimals: 1,
    weight: 0.15,
    ref: (g) => (g === 'male' ? { high: 85 } : { high: 80 }),
    score: waistScore,
    higherBetter: false,
  },
  {
    code: 'sbp',
    name: '收缩压',
    short: '高压',
    aliases: ['收缩压', '高压', 'SBP'],
    unit: 'mmHg',
    category: 'anthropometric',
    group: '体格与血压',
    decimals: 0,
    weight: 0.27,
    ref: R(90, 139),
    score: sbpScore,
    higherBetter: false,
  },
  {
    code: 'dbp',
    name: '舒张压',
    short: '低压',
    aliases: ['舒张压', '低压', 'DBP'],
    unit: 'mmHg',
    category: 'anthropometric',
    group: '体格与血压',
    decimals: 0,
    weight: 0.18,
    ref: R(60, 89),
    score: dbpScore,
    higherBetter: false,
  },
  {
    code: 'hr',
    name: '静息心率',
    short: '心率',
    aliases: ['静息心率', '心率', '脉搏', 'HR'],
    unit: '次/分',
    category: 'anthropometric',
    group: '体格与血压',
    decimals: 0,
    weight: 0.1,
    ref: R(60, 100),
    score: hrScore,
  },
  {
    code: 'fpg',
    name: '空腹血糖',
    short: '空腹血糖',
    aliases: ['空腹血糖', '葡萄糖', '血糖', 'GLU', 'FPG'],
    unit: 'mmol/L',
    category: 'metabolic',
    group: '糖代谢',
    decimals: 2,
    weight: 0.2,
    ref: R(3.9, 6.1),
    score: fpgScore,
    convert: { 'mg/dL': 1 / 18.016, 'mg/dl': 1 / 18.016 },
  },
  {
    code: 'hba1c',
    name: '糖化血红蛋白',
    short: 'HbA1c',
    aliases: ['糖化血红蛋白', 'HbA1c', 'HBA1C', 'A1C'],
    unit: '%',
    category: 'metabolic',
    group: '糖代谢',
    decimals: 1,
    weight: 0.1,
    ref: R(4.0, 6.0),
    score: hba1cScore,
  },
  {
    code: 'tc',
    name: '总胆固醇',
    short: 'TC',
    aliases: ['总胆固醇', '胆固醇', 'TC', 'CHOL', 'TCHO'],
    unit: 'mmol/L',
    category: 'metabolic',
    group: '血脂',
    decimals: 2,
    weight: 0.08,
    ref: R(2.8, 5.2),
    score: tcScore,
    convert: { 'mg/dL': 0.02586, 'mg/dl': 0.02586 },
  },
  {
    code: 'tg',
    name: '甘油三酯',
    short: 'TG',
    aliases: ['甘油三酯', '三酰甘油', 'TG', 'TRIG'],
    unit: 'mmol/L',
    category: 'metabolic',
    group: '血脂',
    decimals: 2,
    weight: 0.15,
    ref: R(0.4, 1.7),
    score: tgScore,
    convert: { 'mg/dL': 0.01129, 'mg/dl': 0.01129 },
  },
  {
    code: 'ldl',
    name: '低密度脂蛋白胆固醇',
    short: 'LDL-C',
    aliases: ['低密度脂蛋白胆固醇', '低密度脂蛋白', 'LDL-C', 'LDL', 'LDLCH'],
    unit: 'mmol/L',
    category: 'metabolic',
    group: '血脂',
    decimals: 2,
    weight: 0.2,
    ref: R(1.5, 3.4),
    score: ldlScore,
    convert: { 'mg/dL': 0.02586, 'mg/dl': 0.02586 },
    higherBetter: false,
  },
  {
    code: 'hdl',
    name: '高密度脂蛋白胆固醇',
    short: 'HDL-C',
    aliases: ['高密度脂蛋白胆固醇', '高密度脂蛋白', 'HDL-C', 'HDL', 'HDLCH'],
    unit: 'mmol/L',
    category: 'metabolic',
    group: '血脂',
    decimals: 2,
    weight: 0.15,
    ref: (g) => ({ low: g === 'male' ? 1.0 : 1.2, high: 1.9 }),
    score: hdlScore,
    convert: { 'mg/dL': 0.02586, 'mg/dl': 0.02586 },
    higherBetter: true,
  },
  {
    code: 'ua',
    name: '血尿酸',
    short: '尿酸',
    aliases: ['血尿酸', '尿酸', 'UA', 'URIC'],
    unit: 'μmol/L',
    category: 'metabolic',
    group: '代谢',
    decimals: 0,
    weight: 0.12,
    ref: (g) => (g === 'male' ? { low: 208, high: 428 } : { low: 155, high: 357 }),
    score: uaScore,
    convert: { 'mg/dL': 59.48, 'mg/dl': 59.48 },
    higherBetter: false,
  },
  {
    code: 'alt',
    name: '谷丙转氨酶',
    short: 'ALT',
    aliases: ['谷丙转氨酶', '丙氨酸氨基转移酶', 'ALT', 'GPT'],
    unit: 'U/L',
    category: 'liver',
    group: '肝功能',
    decimals: 0,
    weight: 0.45,
    ref: (g) => (g === 'male' ? { low: 9, high: 50 } : { low: 7, high: 40 }),
    score: altScore,
    higherBetter: false,
  },
  {
    code: 'ast',
    name: '谷草转氨酶',
    short: 'AST',
    aliases: ['谷草转氨酶', '天门冬氨酸氨基转移酶', 'AST', 'GOT'],
    unit: 'U/L',
    category: 'liver',
    group: '肝功能',
    decimals: 0,
    weight: 0.35,
    ref: (g) => (g === 'male' ? { low: 15, high: 40 } : { low: 13, high: 35 }),
    score: astScore,
    higherBetter: false,
  },
  {
    code: 'ggt',
    name: '谷氨酰转肽酶',
    short: 'GGT',
    aliases: ['谷氨酰转肽酶', 'γ-谷氨酰转肽酶', 'γ-谷氨酰基转移酶', '谷氨酰基转移酶', 'GGT', 'GGTP'],
    unit: 'U/L',
    category: 'liver',
    group: '肝功能',
    decimals: 0,
    weight: 0.2,
    ref: (g) => (g === 'male' ? { low: 10, high: 60 } : { low: 7, high: 45 }),
    score: ggtScore,
    higherBetter: false,
  },
  {
    code: 'alp',
    name: '碱性磷酸酶',
    short: 'ALP',
    aliases: ['碱性磷酸酶', 'ALP', 'AKP'],
    unit: 'U/L',
    category: 'other',
    group: '肝功能',
    decimals: 0,
    weight: 0,
    ref: R(45, 125),
  },
  {
    code: 'tbil',
    name: '总胆红素',
    short: 'TBIL',
    aliases: ['总胆红素', 'TBIL', 'TBil'],
    unit: 'μmol/L',
    category: 'other',
    group: '肝功能',
    decimals: 1,
    weight: 0,
    ref: R(3.4, 20.5),
    convert: { 'mg/dL': 17.1, 'mg/dl': 17.1 },
  },
  {
    code: 'albumin',
    name: '白蛋白',
    short: 'ALB',
    aliases: ['白蛋白', 'ALB'],
    unit: 'g/L',
    category: 'other',
    group: '肝功能',
    decimals: 1,
    weight: 0,
    ref: R(40, 55),
  },
  {
    code: 'creatinine',
    name: '肌酐',
    short: 'Cr',
    aliases: ['血肌酐', '肌酐', 'CREA', 'Cr', 'SCR'],
    unit: 'μmol/L',
    category: 'kidney',
    group: '肾功能',
    decimals: 1,
    weight: 0.55,
    ref: (g) => (g === 'male' ? { low: 57, high: 97 } : { low: 41, high: 73 }),
    score: creatinineScore,
    convert: { 'mg/dL': 88.4, 'mg/dl': 88.4 },
    higherBetter: false,
  },
  {
    code: 'bun',
    name: '尿素氮',
    short: 'BUN',
    aliases: ['尿素氮', '尿素', 'BUN', 'UREA'],
    unit: 'mmol/L',
    category: 'kidney',
    group: '肾功能',
    decimals: 2,
    weight: 0,
    ref: R(3.1, 8.0),
  },
  {
    code: 'egfr',
    name: '估算肾小球滤过率',
    short: 'eGFR',
    aliases: ['肾小球滤过率', 'eGFR', 'EGFR'],
    unit: 'mL/min/1.73m²',
    category: 'kidney',
    group: '肾功能',
    decimals: 0,
    weight: 0.45,
    ref: R(90, 200),
    score: pw([
      [15, 10],
      [30, 28],
      [45, 45],
      [60, 66],
      [75, 84],
      [90, 100],
      [200, 100],
    ]),
    derived: true,
    higherBetter: true,
  },
  {
    code: 'hgb',
    name: '血红蛋白',
    short: 'HGB',
    aliases: ['血红蛋白', '血红蛋白浓度', 'HGB', 'Hb', 'HGBB'],
    unit: 'g/L',
    category: 'blood',
    group: '血常规',
    decimals: 0,
    weight: 0.5,
    ref: (g) => (g === 'male' ? { low: 130, high: 175 } : { low: 115, high: 150 }),
    score: hgbScore,
    convert: { 'g/dL': 10, 'g/dl': 10 },
  },
  {
    code: 'wbc',
    name: '白细胞计数',
    short: 'WBC',
    aliases: ['白细胞计数', '白细胞', 'WBC'],
    unit: '10⁹/L',
    category: 'blood',
    group: '血常规',
    decimals: 2,
    weight: 0.3,
    ref: R(3.5, 9.5),
    score: wbcScore,
  },
  {
    code: 'plt',
    name: '血小板计数',
    short: 'PLT',
    aliases: ['血小板计数', '血小板', 'PLT'],
    unit: '10⁹/L',
    category: 'blood',
    group: '血常规',
    decimals: 0,
    weight: 0.2,
    ref: R(125, 350),
    score: pltScore,
  },
  {
    code: 'rbc',
    name: '红细胞计数',
    short: 'RBC',
    aliases: ['红细胞计数', '红细胞', 'RBC'],
    unit: '10¹²/L',
    category: 'other',
    group: '血常规',
    decimals: 2,
    weight: 0,
    ref: (g) => (g === 'male' ? { low: 4.3, high: 5.8 } : { low: 3.8, high: 5.1 }),
  },
  {
    code: 'tsh',
    name: '促甲状腺激素',
    short: 'TSH',
    aliases: ['促甲状腺激素', 'TSH'],
    unit: 'mIU/L',
    category: 'other',
    group: '内分泌',
    decimals: 2,
    weight: 0,
    ref: R(0.27, 4.2),
  },
  {
    code: 'vitd',
    name: '25-羟基维生素D',
    short: '维生素D',
    aliases: ['25-羟基维生素D', '维生素D', '25(OH)D', 'VITD'],
    unit: 'nmol/L',
    category: 'other',
    group: '营养',
    decimals: 1,
    weight: 0,
    ref: R(75, 250),
    convert: { 'ng/mL': 2.5, 'ng/ml': 2.5 },
  },
  {
    code: 'crp',
    name: '超敏C反应蛋白',
    short: 'hs-CRP',
    aliases: ['超敏C反应蛋白', 'C反应蛋白', 'hs-CRP', 'CRP'],
    unit: 'mg/L',
    category: 'other',
    group: '炎症',
    decimals: 2,
    weight: 0,
    ref: R(0, 3),
  },
  {
    code: 'psa',
    name: '前列腺特异性抗原',
    short: 'PSA',
    aliases: ['前列腺特异性抗原', '总前列腺特异性抗原', 'PSA'],
    unit: 'ng/mL',
    category: 'other',
    group: '肿瘤筛查',
    decimals: 2,
    weight: 0,
    ref: R(0, 4),
  },
];

export const INDICATOR_MAP: Record<string, IndicatorDef> = Object.fromEntries(
  INDICATORS.map((i) => [i.code, i]),
);

export const SCORED_CATEGORIES: IndicatorCategory[] = ['anthropometric', 'metabolic', 'liver', 'kidney', 'blood'];

export const CATEGORY_WEIGHTS: Record<string, number> = {
  anthropometric: 0.3,
  metabolic: 0.3,
  liver: 0.12,
  kidney: 0.1,
  blood: 0.08,
  lifestyle: 0.1,
};

export function getRef(def: IndicatorDef, gender: Gender): IndicatorRef {
  return def.ref(gender);
}

export function refText(def: IndicatorDef, gender: Gender): string {
  const r = def.ref(gender);
  if (r.low !== undefined && r.high !== undefined) return `${r.low}–${r.high}`;
  if (r.high !== undefined) return `＜${r.high}`;
  if (r.low !== undefined) return `＞${r.low}`;
  return '—';
}

export function itemStatus(item: { value: number; refLow?: number; refHigh?: number }): 'normal' | 'high' | 'low' {
  if (item.refHigh !== undefined && item.value > item.refHigh) return 'high';
  if (item.refLow !== undefined && item.value < item.refLow) return 'low';
  return 'normal';
}

export function indicatorFor(code: string): IndicatorDef | undefined {
  return INDICATOR_MAP[code];
}

export function scoreIndicator(def: IndicatorDef, value: number, gender: Gender): number | null {
  if (!def.score) return null;
  return def.score(value, gender);
}

/** 把报告中的单位换算到指标标准单位 */
export function normalizeValue(def: IndicatorDef, value: number, unit?: string): number {
  if (!unit || !def.convert) return value;
  const u = unit.trim();
  const factor = def.convert[u] ?? def.convert[u.toLowerCase()];
  return factor ? value * factor : value;
}

export function formatValue(def: IndicatorDef | undefined, value: number | undefined | null, decimals?: number): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  const d = decimals ?? def?.decimals ?? 1;
  return value.toFixed(d);
}

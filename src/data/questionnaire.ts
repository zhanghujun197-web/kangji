/**
 * 健康问卷定义（数据驱动表单）：QSection/Question 描述每个问题的类型、
 * 选项、校验与显示条件（showIf），Onboarding/ProfilePage 据此渲染表单；
 * 答案存入 profile.answers，供 risk.ts / plan.ts / scoring.ts 消费。
 */
import type { Answers, BasicInfo, Gender } from '../types';

export type QuestionType = 'single' | 'multi' | 'number' | 'text' | 'time' | 'date' | 'scale';

export interface QOption {
  value: string;
  label: string;
}

export interface Question {
  id: string;
  label: string;
  type: QuestionType;
  options?: QOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  help?: string;
  required?: boolean;
  showIf?: (a: Answers, basic: BasicInfo) => boolean;
  width?: 'full' | 'half';
}

export interface QSection {
  id: string;
  title: string;
  icon: string;
  desc: string;
  questions: Question[];
  showIf?: (a: Answers, basic: BasicInfo) => boolean;
}

export const FREQ_OPTIONS: QOption[] = [
  { value: '0', label: '几乎不吃' },
  { value: '1', label: '每周 1–2 次' },
  { value: '2', label: '每周 3–4 次' },
  { value: '3', label: '每周 5–6 次' },
  { value: '4', label: '几乎每天' },
];

export const YES_NO: QOption[] = [
  { value: 'no', label: '否' },
  { value: 'yes', label: '是' },
];

const isSmoker = (a: Answers) => a.smokeStatus === 'current' || a.smokeStatus === 'former';
const isFormer = (a: Answers) => a.smokeStatus === 'former';
const isFemale = (_a: Answers, b: BasicInfo) => b.gender === 'female';
const drinks = (a: Answers) => Number(a.drinkFreq ?? 0) > 0;

export const QUESTIONNAIRE_SECTIONS: QSection[] = [
  {
    id: 'history',
    title: '疾病与家族史',
    icon: 'history',
    desc: '既往病史和家族史是评估遗传与基础风险的重要依据。',
    questions: [
      {
        id: 'conditions',
        label: '你目前或曾经确诊过以下疾病吗？（可多选）',
        type: 'multi',
        width: 'full',
        required: true,
        options: [
          { value: 'hypertension', label: '高血压' },
          { value: 'diabetes', label: '糖尿病' },
          { value: 'dyslipidemia', label: '血脂异常' },
          { value: 'chd', label: '冠心病 / 心梗' },
          { value: 'stroke', label: '脑卒中' },
          { value: 'fattyLiver', label: '脂肪肝' },
          { value: 'gout', label: '痛风 / 高尿酸' },
          { value: 'ckd', label: '慢性肾病' },
          { value: 'thyroid', label: '甲状腺疾病' },
          { value: 'tumor', label: '肿瘤' },
          { value: 'asthma', label: '哮喘 / 慢阻肺' },
          { value: 'gi', label: '胃肠道疾病' },
          { value: 'none', label: '以上都没有' },
        ],
      },
      {
        id: 'family',
        label: '直系亲属（父母、兄弟姐妹、子女）是否有以下疾病？',
        type: 'multi',
        width: 'full',
        options: [
          { value: 'hypertension', label: '高血压' },
          { value: 'diabetes', label: '糖尿病' },
          { value: 'chd', label: '冠心病 / 心梗' },
          { value: 'stroke', label: '脑卒中' },
          { value: 'dyslipidemia', label: '血脂异常' },
          { value: 'tumor', label: '肿瘤' },
          { value: 'gout', label: '痛风 / 高尿酸' },
          { value: 'none', label: '无明确家族史' },
        ],
      },
      {
        id: 'allergies',
        label: '药物或食物过敏',
        type: 'text',
        placeholder: '如：青霉素过敏；无则填“无”',
        width: 'half',
      },
      {
        id: 'medications',
        label: '正在长期服用的药物',
        type: 'text',
        placeholder: '如：降压药、降糖药；无则填“无”',
        width: 'half',
      },
      {
        id: 'surgeries',
        label: '重要手术史',
        type: 'text',
        placeholder: '如：2020 年阑尾切除术；无则留空',
        width: 'full',
      },
    ],
  },
  {
    id: 'smoking',
    title: '吸烟情况',
    icon: 'smoke',
    desc: '吸烟是心脑血管疾病和多种肿瘤最重要的可干预危险因素之一。',
    questions: [
      {
        id: 'smokeStatus',
        label: '你目前的吸烟状态',
        type: 'single',
        required: true,
        width: 'full',
        options: [
          { value: 'never', label: '从不吸烟' },
          { value: 'former', label: '已戒烟' },
          { value: 'current', label: '目前吸烟' },
        ],
      },
      {
        id: 'cigsPerDay',
        label: '平均每天吸烟支数',
        type: 'number',
        unit: '支/天',
        min: 0,
        max: 100,
        width: 'half',
        showIf: isSmoker,
      },
      {
        id: 'smokeYears',
        label: '累计吸烟年数',
        type: 'number',
        unit: '年',
        min: 0,
        max: 80,
        width: 'half',
        showIf: isSmoker,
      },
      {
        id: 'quitYears',
        label: '已戒烟年数',
        type: 'number',
        unit: '年',
        min: 0,
        max: 80,
        width: 'half',
        showIf: isFormer,
      },
      {
        id: 'secondhand',
        label: '是否经常接触二手烟',
        type: 'single',
        width: 'half',
        options: [
          { value: 'none', label: '基本没有' },
          { value: 'some', label: '偶尔' },
          { value: 'often', label: '经常' },
        ],
      },
    ],
  },
  {
    id: 'drinking',
    title: '饮酒情况',
    icon: 'drink',
    desc: '采用 AUDIT-C 简化量表评估饮酒风险。',
    questions: [
      {
        id: 'drinkFreq',
        label: '过去一年，你多久喝一次含酒精饮品？',
        type: 'single',
        required: true,
        width: 'full',
        options: [
          { value: '0', label: '从不' },
          { value: '1', label: '每月 1 次或更少' },
          { value: '2', label: '每月 2–4 次' },
          { value: '3', label: '每周 2–3 次' },
          { value: '4', label: '每周 4 次或更多' },
        ],
      },
      {
        id: 'drinksPerDay',
        label: '饮酒的日子通常喝几标准杯？',
        type: 'number',
        unit: '标准杯/次',
        min: 0,
        max: 30,
        help: '1 标准杯 ≈ 啤酒 350ml / 葡萄酒 150ml / 白酒 45ml',
        width: 'half',
        showIf: drinks,
      },
      {
        id: 'binge',
        label: '一次喝 6 标准杯以上的频率',
        type: 'single',
        width: 'half',
        showIf: drinks,
        options: [
          { value: '0', label: '从未' },
          { value: '1', label: '每月不到 1 次' },
          { value: '2', label: '每月 1 次' },
          { value: '3', label: '每周 1 次或更多' },
        ],
      },
    ],
  },
  {
    id: 'activity',
    title: '运动与久坐',
    icon: 'run',
    desc: '参考 IPAQ 国际体力活动问卷，估算每周 MET-min 运动量。',
    questions: [
      {
        id: 'vigDays',
        label: '高强度运动（如跑步、球类、重体力）',
        type: 'number',
        unit: '天/周',
        min: 0,
        max: 7,
        width: 'half',
      },
      {
        id: 'vigMin',
        label: '每次高强度运动时长',
        type: 'number',
        unit: '分钟',
        min: 0,
        max: 300,
        width: 'half',
        showIf: (a) => Number(a.vigDays ?? 0) > 0,
      },
      {
        id: 'modDays',
        label: '中等强度运动（如快走、骑车、游泳）',
        type: 'number',
        unit: '天/周',
        min: 0,
        max: 7,
        width: 'half',
      },
      {
        id: 'modMin',
        label: '每次中等强度运动时长',
        type: 'number',
        unit: '分钟',
        min: 0,
        max: 300,
        width: 'half',
        showIf: (a) => Number(a.modDays ?? 0) > 0,
      },
      {
        id: 'walkDays',
        label: '步行（含通勤、散步）',
        type: 'number',
        unit: '天/周',
        min: 0,
        max: 7,
        width: 'half',
      },
      {
        id: 'walkMin',
        label: '每天步行时长',
        type: 'number',
        unit: '分钟',
        min: 0,
        max: 300,
        width: 'half',
        showIf: (a) => Number(a.walkDays ?? 0) > 0,
      },
      {
        id: 'strengthDays',
        label: '抗阻 / 力量训练',
        type: 'number',
        unit: '天/周',
        min: 0,
        max: 7,
        width: 'half',
      },
      {
        id: 'sittingHours',
        label: '每天久坐总时长（办公、通勤、屏幕时间）',
        type: 'number',
        unit: '小时',
        min: 0,
        max: 18,
        width: 'half',
      },
    ],
  },
  {
    id: 'diet',
    title: '饮食结构',
    icon: 'food',
    desc: '根据常见食物摄入频率，评估饮食质量与营养均衡度。',
    questions: [
      { id: 'veg', label: '新鲜蔬菜', type: 'single', options: FREQ_OPTIONS, width: 'half', required: true },
      { id: 'fruit', label: '新鲜水果', type: 'single', options: FREQ_OPTIONS, width: 'half', required: true },
      { id: 'wholeGrain', label: '全谷物 / 杂豆（燕麦、糙米等）', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'fish', label: '鱼类 / 水产', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'beans', label: '豆制品 / 坚果', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'dairy', label: '奶类 / 酸奶', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'breakfast', label: '规律吃早餐', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'redMeat', label: '红肉（猪牛羊）', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'fried', label: '油炸 / 烧烤食品', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      { id: 'sugary', label: '含糖饮料 / 甜点', type: 'single', options: FREQ_OPTIONS, width: 'half' },
      {
        id: 'salt',
        label: '口味咸淡',
        type: 'single',
        width: 'half',
        options: [
          { value: 'light', label: '偏清淡' },
          { value: 'normal', label: '适中' },
          { value: 'salty', label: '偏咸' },
        ],
      },
    ],
  },
  {
    id: 'sleep',
    title: '睡眠质量',
    icon: 'moon',
    desc: '睡眠时长、规律性和呼吸暂停迹象都会影响代谢与心脑血管健康。',
    questions: [
      {
        id: 'sleepHours',
        label: '平均每晚实际睡眠时长',
        type: 'number',
        unit: '小时',
        min: 0,
        max: 16,
        step: 0.5,
        width: 'half',
        required: true,
      },
      {
        id: 'sleepLatency',
        label: '通常入睡需要多久',
        type: 'number',
        unit: '分钟',
        min: 0,
        max: 240,
        width: 'half',
      },
      {
        id: 'awakenings',
        label: '夜间醒来次数',
        type: 'number',
        unit: '次',
        min: 0,
        max: 20,
        width: 'half',
      },
      { id: 'bedtime', label: '通常入睡时间', type: 'time', width: 'half' },
      { id: 'wakeTime', label: '通常起床时间', type: 'time', width: 'half' },
      {
        id: 'sleepRegular',
        label: '作息规律性',
        type: 'single',
        width: 'half',
        options: [
          { value: 'regular', label: '很规律（误差 < 1 小时）' },
          { value: 'some', label: '一般' },
          { value: 'irregular', label: '很不规律' },
        ],
      },
      {
        id: 'snore',
        label: '是否打鼾',
        type: 'single',
        width: 'half',
        options: [
          { value: 'no', label: '否' },
          { value: 'some', label: '偶尔' },
          { value: 'often', label: '经常' },
        ],
      },
      {
        id: 'apnea',
        label: '家人是否观察到睡眠中呼吸暂停',
        type: 'single',
        width: 'half',
        options: YES_NO,
      },
      {
        id: 'daytimeSleepy',
        label: '白天嗜睡 / 精神不足',
        type: 'single',
        width: 'half',
        options: [
          { value: 'no', label: '从不' },
          { value: 'some', label: '偶尔' },
          { value: 'often', label: '经常' },
          { value: 'always', label: '总是' },
        ],
      },
    ],
  },
  {
    id: 'mental',
    title: '压力与情绪',
    icon: 'mind',
    desc: '采用 PSS-4 压力感知量表与 PHQ-2 情绪筛查，了解心理负荷。',
    questions: [
      {
        id: 'pss1',
        label: '过去一个月，你感到紧张或压力大',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '从不' },
          { value: '1', label: '偶尔' },
          { value: '2', label: '有时' },
          { value: '3', label: '经常' },
          { value: '4', label: '总是' },
        ],
      },
      {
        id: 'pss2',
        label: '感到无法控制生活中的重要事情',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '从不' },
          { value: '1', label: '偶尔' },
          { value: '2', label: '有时' },
          { value: '3', label: '经常' },
          { value: '4', label: '总是' },
        ],
      },
      {
        id: 'pss3',
        label: '感到疲惫、精力被耗尽',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '从不' },
          { value: '1', label: '偶尔' },
          { value: '2', label: '有时' },
          { value: '3', label: '经常' },
          { value: '4', label: '总是' },
        ],
      },
      {
        id: 'pss4',
        label: '感到烦躁、难以放松',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '从不' },
          { value: '1', label: '偶尔' },
          { value: '2', label: '有时' },
          { value: '3', label: '经常' },
          { value: '4', label: '总是' },
        ],
      },
      {
        id: 'phq1',
        label: '过去两周，做事时提不起兴趣或没有乐趣',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '完全没有' },
          { value: '1', label: '有几天' },
          { value: '2', label: '一半以上天数' },
          { value: '3', label: '几乎每天' },
        ],
      },
      {
        id: 'phq2',
        label: '感到情绪低落、沮丧或绝望',
        type: 'scale',
        width: 'half',
        options: [
          { value: '0', label: '完全没有' },
          { value: '1', label: '有几天' },
          { value: '2', label: '一半以上天数' },
          { value: '3', label: '几乎每天' },
        ],
      },
    ],
  },
  {
    id: 'women',
    title: '女性健康',
    icon: 'woman',
    desc: '女性特有的生理阶段与筛查项目会影响风险评估。',
    showIf: isFemale,
    questions: [
      {
        id: 'menstruation',
        label: '月经状态',
        type: 'single',
        width: 'half',
        options: [
          { value: 'regular', label: '规律' },
          { value: 'irregular', label: '不规律' },
          { value: 'peri', label: '围绝经期' },
          { value: 'post', label: '已绝经' },
        ],
      },
      {
        id: 'pregnancy',
        label: '当前生育状态',
        type: 'single',
        width: 'half',
        options: [
          { value: 'none', label: '未孕' },
          { value: 'preparing', label: '备孕' },
          { value: 'pregnant', label: '孕期' },
          { value: 'lactating', label: '哺乳期' },
        ],
      },
      {
        id: 'screenings',
        label: '近 3 年做过的女性专项筛查（可多选）',
        type: 'multi',
        width: 'full',
        options: [
          { value: 'breast', label: '乳腺超声 / 钼靶' },
          { value: 'cervical', label: '宫颈细胞学（TCT）' },
          { value: 'hpv', label: 'HPV 检测' },
          { value: 'bone', label: '骨密度' },
          { value: 'none', label: '未做过 / 不清楚' },
        ],
      },
    ],
  },
  {
    id: 'goals',
    title: '健康目标与体检',
    icon: 'target',
    desc: '明确目标有助于生成更贴合你的干预计划。',
    questions: [
      { id: 'lastCheckup', label: '最近一次体检日期', type: 'date', width: 'half' },
      {
        id: 'goals',
        label: '你最希望改善的方面（可多选）',
        type: 'multi',
        width: 'full',
        required: true,
        options: [
          { value: 'weight', label: '控制体重 / 减脂' },
          { value: 'lipid', label: '改善血脂' },
          { value: 'bp', label: '控制血压' },
          { value: 'glucose', label: '稳定血糖' },
          { value: 'sleep', label: '改善睡眠' },
          { value: 'stress', label: '缓解压力' },
          { value: 'smoke', label: '戒烟' },
          { value: 'fitness', label: '增强体能' },
          { value: 'diet', label: '改善饮食' },
          { value: 'checkup', label: '建立定期体检习惯' },
        ],
      },
      {
        id: 'notes',
        label: '其他想补充的健康情况',
        type: 'text',
        width: 'full',
        placeholder: '例如：近期经常头晕、正在备孕、工作需轮班等',
      },
    ],
  },
];

export function visibleSections(answers: Answers, basic: BasicInfo): QSection[] {
  return QUESTIONNAIRE_SECTIONS.filter((s) => !s.showIf || s.showIf(answers, basic));
}

export function visibleQuestions(section: QSection, answers: Answers, basic: BasicInfo): Question[] {
  return section.questions.filter((q) => !q.showIf || q.showIf(answers, basic));
}

export function isAnswered(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export function sectionProgress(section: QSection, answers: Answers, basic: BasicInfo): { answered: number; total: number } {
  const qs = visibleQuestions(section, answers, basic).filter((q) => q.required);
  const answered = qs.filter((q) => isAnswered(answers[q.id])).length;
  return { answered, total: qs.length };
}

export function questionnaireCompletion(answers: Answers, basic: BasicInfo): number {
  const basicFields = [basic.name, basic.gender, basic.birthDate, basic.height, basic.weight];
  const basicFilled = basicFields.filter(Boolean).length / basicFields.length;
  const required: Question[] = [];
  for (const s of visibleSections(answers, basic)) {
    for (const q of s.questions) {
      if (q.showIf && !q.showIf(answers, basic)) continue;
      if (q.required) required.push(q);
    }
  }
  const answered = required.filter((q) => isAnswered(answers[q.id])).length;
  const qPart = required.length ? answered / required.length : 0;
  return Math.round((basicFilled * 0.5 + qPart * 0.5) * 100);
}

export function num(a: Answers, id: string, fallback = 0): number {
  const v = Number(a[id]);
  return Number.isFinite(v) ? v : fallback;
}

export function str(a: Answers, id: string, fallback = ''): string {
  const v = a[id];
  return typeof v === 'string' ? v : fallback;
}

export function arr(a: Answers, id: string): string[] {
  const v = a[id];
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v) return [v];
  return [];
}

export function ageFromBirth(birthDate: string, at = new Date()): number {
  if (!birthDate) return 0;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return 0;
  let age = at.getFullYear() - b.getFullYear();
  const m = at.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && at.getDate() < b.getDate())) age--;
  return Math.max(0, age);
}

export function genderLabel(g: Gender): string {
  return g === 'male' ? '男' : '女';
}

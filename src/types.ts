/**
 * 全局数据模型（TypeScript 类型层）：整个应用的数据形状都在这里定义。
 * 核心是 AppData——应用的唯一数据源，包含：
 *   profile  健康档案（基本信息 + 问卷答案）
 *   reports  检查报告数组（化验/影像/内镜等）
 *   plan     干预计划（含每周打卡）
 *   meals    饮食记录（三餐拍照 + 食物清单）
 *   settings 应用设置（主题等）
 *   tombstones 删除墓碑：记录已删记录的 ID 与时间，防止多设备同步时旧数据"复活"
 * 本文件只有类型没有逻辑，被 lib/、pages/、components/ 全体引用。
 */
export type Gender = 'male' | 'female';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ThemeMode = 'light' | 'dark';

export interface BasicInfo {
  name: string;
  gender: Gender;
  birthDate: string;
  height: number;
  weight: number;
  waist: number;
  occupation: string;
  city: string;
  phone: string;
}

export type AnswerValue = string | number | string[] | boolean;
export type Answers = Record<string, AnswerValue>;

export interface Profile {
  basic: BasicInfo;
  answers: Answers;
  updatedAt: string;
  /** 头像：预设 key 或本地压缩后的 dataURL，随档案一起加密同步 */
  avatar?: string;
}

export interface ExamItem {
  code: string;
  name: string;
  value: number;
  unit: string;
  refLow?: number;
  refHigh?: number;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  type: string;
  size: number;
}

export type StudyModality = 'CT' | 'MRI' | '超声' | '内镜' | 'X线' | '心电图' | '其他';

/**
 * 影像/内镜等非标准化检查的结构化摘要。没有数值指标，但检查所见、
 * 结论和关键发现可以按检查类型 + 部位做历年对照。
 */
export interface StudyInfo {
  modality: StudyModality;
  /** 检查部位，如 甲状腺、胸部、腹部、胃、结肠 */
  bodyPart: string;
  /** 检查名称，如 甲状腺彩超、胸部CT平扫、胃镜 */
  examName: string;
  /** 检查所见 / 影像表现原文 */
  findings: string;
  /** 检查结论 / 诊断意见 / 超声提示 */
  impression: string;
  /** 报告里与既往检查的对比描述 */
  comparison?: string;
  /** 从结论中拆出的关键发现，便于逐年对照 */
  keyFindings?: string[];
}

export interface ExamReport {
  id: string;
  date: string;
  institution: string;
  /** 报告类型：身高体重、血压测量、心电图只有测量值；MRI / CT / 胸片（DR）为影像检查的具体类型 */
  type:
    | '体检'
    | '化验'
    | '身高体重'
    | '血压测量'
    | '心电图'
    | '影像'
    | 'MRI'
    | 'CT'
    | '胸片（DR）'
    | '内镜'
    | '其他';
  /** 化验报告的二级类别，例如「肿瘤标志物」「血常规」 */
  category?: string;
  items: ExamItem[];
  /** 影像、内镜等检查报告的结构化摘要；化验/体检报告通常没有 */
  study?: StudyInfo;
  attachments: AttachmentMeta[];
  notes: string;
  createdAt: string;
  /** 最近一次编辑时间，用于多设备同步时判断新旧 */
  updatedAt?: string;
}

export interface WeeklyCheckIn {
  week: string;
  date: string;
  /** 最近一次编辑时间，用于多设备同步时判断同一周打卡的新旧 */
  updatedAt?: string;
  weight?: number;
  waist?: number;
  sbp?: number;
  dbp?: number;
  exerciseMin?: number;
  sleepHours?: number;
  alcoholUnits?: number;
  cigarettes?: number;
  mood?: number;
  note?: string;
}

export interface PlanPrescription {
  title: string;
  detail: string;
  items: string[];
}

export interface PlanPhase {
  title: string;
  weeks: string;
  focus: string;
  actions: string[];
}

export interface PlanTargets {
  exerciseMinPerWeek: number;
  sleepHoursMin: number;
  sleepHoursMax: number;
  weight?: number;
  waist?: number;
}

export interface PlanContent {
  summary: string;
  riskSummary: string;
  targetWeight?: number;
  calorieTarget?: number;
  proteinTarget?: number;
  targets: PlanTargets;
  phases: PlanPhase[];
  exercise: PlanPrescription[];
  diet: PlanPrescription[];
  sleep: PlanPrescription[];
  lifestyle: PlanPrescription[];
  monitor: PlanPrescription[];
}

export interface HealthPlan {
  id: string;
  createdAt: string;
  content: PlanContent;
  checkIns: WeeklyCheckIn[];
}

export interface AppSettings {
  theme: ThemeMode;
}

export type MealKind = 'breakfast' | 'lunch' | 'dinner';

export interface FoodEntry {
  /** 预置食物库 key，如 'rice_bowl'，用户自选条目也可以自己生成 */
  foodKey: string;
  /** 显示名，如 "一碗米饭" */
  name: string;
  /** 份数，标准分量的倍数；标准分量由食物库定义（如 米饭 = 150g/碗） */
  amount: number;
  /** 标准分量下的热量 kcal */
  calories: number;
  /** 标准分量下的蛋白质 g */
  protein: number;
  /** 标准分量下的脂肪 g */
  fat: number;
  /** 标准分量下的碳水化合物 g */
  carbs: number;
}

export interface MealRecord {
  id: string;
  /** 日期 YYYY-MM-DD */
  date: string;
  meal: MealKind;
  /** 照片附件 ID，存 IndexedDB；没有照片也允许只选食物 */
  photoId?: string;
  foods: FoodEntry[];
  note?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AppData {
  version: number;
  demo?: boolean;
  profile: Profile | null;
  reports: ExamReport[];
  plan: HealthPlan | null;
  /** Phase 1 饮食记录（拍照 + 手动选食物 + 自动算热量） */
  meals: MealRecord[];
  settings: AppSettings;
  createdAt: string;
  updatedAt: string;
  /** 已删除记录的墓碑，避免多设备同步时被旧数据“复活” */
  tombstones?: Record<string, string>;
}

export interface DimensionScore {
  key: string;
  name: string;
  score: number | null;
  weight: number;
  detail: string;
}

export interface HealthScore {
  total: number | null;
  grade: string;
  gradeLevel: 'good' | 'warning' | 'serious' | 'critical';
  dimensions: DimensionScore[];
  coverage: number;
  examCoverage: number;
  prevTotal?: number | null;
  date?: string;
  notes: string[];
}

export interface RiskFinding {
  id: string;
  domain: string;
  title: string;
  level: RiskLevel;
  summary: string;
  evidence: string[];
  advice: string[];
  followUp?: string;
  points: number;
}

/** 风险评估的数据来源标注：来源范围、历史补齐与完整性校验结果 */
export interface RiskDataSource {
  /** latest = 仅最新报告；merged = 主报告 + 历史补齐；fallback = 无体检数据仅问卷 */
  mode: 'latest' | 'merged' | 'fallback';
  primaryDate?: string;
  usedDates: string[];
  backfilled: Array<{ code: string; name: string; date: string }>;
  excluded: Array<{ date: string; reason: string }>;
  validationPassed: boolean;
  issues: string[];
  note: string;
}

export interface RiskAssessment {
  overall: RiskLevel;
  score: number;
  findings: RiskFinding[];
  protective: string[];
  coverage: number;
  source: RiskDataSource;
  generatedAt: string;
  summary: string;
}

export interface TrendPoint {
  date: string;
  value: number;
}

export interface TrendForecastPoint {
  date: string;
  value: number;
  predicted: true;
}

export interface TrendAnalysis {
  code: string;
  name: string;
  unit: string;
  decimals: number;
  points: TrendPoint[];
  refLow?: number;
  refHigh?: number;
  slopePerYear: number;
  r2: number;
  direction: 'up' | 'down' | 'flat';
  forecast: TrendForecastPoint[];
  status: 'normal' | 'high' | 'low' | 'unknown';
  reliability: 'high' | 'medium' | 'low';
  willExceed: { date: string; value: number; bound: 'high' | 'low' } | null;
  interpretation: string;
}

export interface StoredAttachment {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  size: number;
  createdAt: string;
}

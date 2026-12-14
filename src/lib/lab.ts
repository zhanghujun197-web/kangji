/**
 * 化验报告分类：把化验单归入血常规、肝功能、肿瘤标志物等二级类别，
 * 并识别"看似影像报告、实为化验项目行"的误分类报告。
 */
import type { ExamItem, ExamReport } from '../types';

/**
 * 检验报告的二级类别。
 *
 * 「体检 / 化验」只说明报告大类，用户在看化验单时更关心这是肿瘤标志物、
 * 血常规还是肝功能。这里按指标编码和报告文字做本机规则分类，不调用外部服务。
 */

export const LAB_CATEGORIES = [
  '肿瘤标志物',
  '血常规',
  '肝功能',
  '肾功能',
  '血脂',
  '血糖',
  '甲状腺功能',
  '尿常规',
  '电解质',
  '心肌酶',
  '凝血功能',
  '炎症与免疫',
  '综合检验',
  '其他',
] as const;

export type LabCategory = (typeof LAB_CATEGORIES)[number];

const RULES: Array<{ category: LabCategory; codes: string[]; re: RegExp }> = [
  {
    category: '肿瘤标志物',
    codes: ['psa'],
    re: /肿瘤标志物|癌胚抗原|甲胎蛋白|前列腺特异性抗原|糖类抗原|CA[-\s]?\d{2,3}|AFP|CEA|PSA|fPSA|NSE|CYFRA|SCC|HE4|鳞状细胞癌|角蛋白19|胃泌素释放肽|胸苷激酶/i,
  },
  {
    category: '血常规',
    codes: ['hgb', 'wbc', 'plt', 'rbc'],
    re: /血常规|血红蛋白|白细胞|血小板|红细胞|中性粒细胞|淋巴细胞|单核细胞|嗜酸/,
  },
  {
    category: '肝功能',
    codes: ['alt', 'ast', 'ggt', 'alp', 'tbil', 'albumin'],
    re: /肝功能|谷丙转氨酶|谷草转氨酶|γ-?谷氨酰|谷氨酰转肽酶|胆红素|白蛋白/,
  },
  {
    category: '肾功能',
    codes: ['creatinine', 'bun', 'egfr'],
    re: /肾功能|肌酐|尿素氮|eGFR|肾小球滤过/i,
  },
  {
    category: '血脂',
    codes: ['tc', 'tg', 'ldl', 'hdl'],
    re: /血脂|总胆固醇|甘油三酯|低密度脂蛋白|高密度脂蛋白/,
  },
  {
    category: '血糖',
    codes: ['fpg', 'hba1c'],
    re: /血糖|葡萄糖|糖化血红蛋白|HbA1c/i,
  },
  {
    category: '甲状腺功能',
    codes: ['tsh'],
    re: /甲状腺功能|促甲状腺激素|游离T[34]|FT[34]|TSH/i,
  },
  {
    category: '尿常规',
    codes: [],
    re: /尿常规|尿蛋白|尿潜血|尿糖|尿沉渣/,
  },
  {
    category: '电解质',
    codes: [],
    re: /电解质|血钾|血钠|血氯|血钙|钾离子|钠离子/,
  },
  {
    category: '心肌酶',
    codes: [],
    re: /心肌酶|肌钙蛋白|肌酸激酶|CK-MB|乳酸脱氢酶/i,
  },
  {
    category: '凝血功能',
    codes: [],
    re: /凝血|APTT|INR|D-?二聚体/i,
  },
  {
    category: '炎症与免疫',
    codes: ['crp'],
    re: /C反应蛋白|超敏C|CRP|白介素|免疫球蛋白|补体|抗核抗体/i,
  },
];

/** 尿液分析报告的标题/标本类型 */
const URINE_TITLE_RE = /尿液分析|尿常规|尿沉渣|尿干化学|尿液检验|尿液检查/;
const URINE_SPECIMEN_RE = /标本(?:类型|种类|来源)?\s*[:：]\s*[^\n]{0,8}尿/;
const URINE_SPECIMEN_MULTILINE = /标本(?:类型|种类|来源)[^\n]{0,12}\n\s*尿(?:液)?\s*(?:\n|$)/;
const URINE_ITEM_RE = /尿蛋白|尿潜血|尿隐血|尿胆原|尿比重|尿酮体|尿沉渣|尿白细胞|尿红细胞|尿糖/g;
/** 有些化验单的项目名不带「尿」字，例如「比重」「酸碱度」「亚硝酸盐」 */
const URINE_MARKER_RE =
  /尿胆原|尿蛋白|尿潜血|尿隐血|尿糖|尿比重|尿酮体|尿沉渣|尿白细胞|尿红细胞|亚硝酸盐|酸碱度|比重|酮体|隐血|上皮细胞|管型|结晶/g;

export function isUrineReportText(text: string): boolean {
  if (
    URINE_TITLE_RE.test(text) ||
    URINE_SPECIMEN_RE.test(text) ||
    URINE_SPECIMEN_MULTILINE.test(text)
  ) {
    return true;
  }
  // OCR 有时会漏掉标题，用尿检项目名兜底：
  // 至少两个带「尿」字的项目，或三个不同的尿检标志物。
  const itemHits = text.match(URINE_ITEM_RE)?.length ?? 0;
  if (itemHits >= 2) return true;
  const markerHits = new Set(text.match(URINE_MARKER_RE) ?? []).size;
  return markerHits >= 3;
}

/**
 * 单独的尿液分析报告：标题或标本类型写明尿液，且没有身高/体重/血压等
 * 体检项目。体检报告里的「尿常规」小节不算，避免整份体检报告被归成尿常规。
 */
export function isUrineOnlyReport(text: string): boolean {
  return isUrineReportText(text) && !/身高|体重|BMI|收缩压|舒张压/.test(text);
}

/**
 * 从指标和报告文字推断检验类别。同时命中 3 个以上类别时归为「综合检验」，
 * 避免一份包含血常规 + 肝功能 + 血脂的化验单只显示其中一类。
 */
/**
 * 专属类别：报告里确实解析出了这类指标时，即使文字还命中了其他类别，
 * 也优先按专属类别归类，避免「总前列腺特异性抗原」这种单项目报告
 * 因为顺带提到胆红素/血糖而落到「综合检验」。
 */
const SPECIFIC_CODES: Partial<Record<LabCategory, string[]>> = {
  肿瘤标志物: ['psa'],
  甲状腺功能: ['tsh'],
  血脂: ['tc', 'tg', 'ldl', 'hdl'],
  血常规: ['wbc', 'hgb', 'plt', 'rbc'],
};

export function classifyLabCategory(
  items: Array<Pick<ExamItem, 'code' | 'name'>>,
  text = '',
): LabCategory | undefined {
  // 尿液分析单里的「白细胞 / 红细胞 / 葡萄糖 / 胆红素」是尿检项目，
  // 不能按血常规、血糖、肝功能去数类别，否则会被误判成「综合检验」。
  if (isUrineOnlyReport(text)) return '尿常规';
  const codes = new Set(items.map((i) => i.code).filter(Boolean));
  const source = `${text}\n${items.map((i) => i.name).join(' ')}`;
  const matched: LabCategory[] = [];
  for (const rule of RULES) {
    if (rule.codes.some((code) => codes.has(code)) || rule.re.test(source)) {
      matched.push(rule.category);
    }
  }
  if (!matched.length) return items.length ? '其他' : undefined;
  // 真的解析出了专属指标（如 PSA），优先按专属类别
  for (const [category, specific] of Object.entries(SPECIFIC_CODES) as Array<[LabCategory, string[]]>) {
    if (matched.includes(category) && specific.some((code) => codes.has(code))) return category;
  }
  if (matched.length >= 3) return '综合检验';
  return matched[0];
}

/** 某段文字是否像化验项目行（带检验单位或参考范围） */
export function looksLikeLabText(text: string): boolean {
  return /(?:ng|mg|g|mmol|μmol|umol|U|IU|mIU)\s*\/\s*(?:mL|L|dL)|参考(?:范围|区间)/i.test(text);
}

/** 报告文字是否像化验单（而不是影像/内镜检查报告） */
export function isLabReportText(text: string): boolean {
  return /检验报告|检验科|检验医学|医学检验|项目名称|项目代号|标本(?:类型|种类|状态)|参考(?:范围|区间)|(?:ng|mg|g|mmol|μmol|umol|U|IU|mIU)\s*\/\s*(?:mL|L|dL)/i.test(
    text,
  );
}

/** 列表、详情里的报告类别名称 */
export function reportTypeLabel(report: { type: ExamReport['type']; category?: string }): string {
  if (report.type === '化验') return `检验报告-${report.category || '其他'}`;
  return report.type;
}

import type { ExamReport, StudyInfo, StudyModality } from '../types';
import { dateShort } from './format';

/**
 * 影像与内镜报告的整理、分组和年度对照。
 *
 * CT、MRI、超声、内镜报告通常没有「指标 + 数值」，但检查结论和关键发现
 * 本身就是重要的纵向数据。这里把报告文字整理成结构化摘要，并按
 * 「检查类型 + 检查部位」归组，生成与上一次同类检查的对照。
 *
 * 所有分析都是本机规则引擎，不构成影像/病理诊断。
 */

export const STUDY_MODALITIES: StudyModality[] = ['CT', 'MRI', '超声', '内镜', 'X线', '心电图', '其他'];

export const STUDY_BODY_PARTS = [
  '甲状腺',
  '乳腺',
  '心脏',
  '颈动脉',
  '腹部',
  '泌尿系',
  '前列腺',
  '妇科',
  '胸部',
  '头颅',
  '腰椎',
  '颈椎',
  '膝关节',
  '胃',
  '结肠',
  '食管',
  '鼻咽',
  '鼻窦',
  '眼眶',
  '全身',
];

export interface ParsedStudy extends StudyInfo {
  matchedSections: number;
  totalLines: number;
}

const FINDING_LABELS = [
  '检查所见',
  '影像所见',
  '超声所见',
  '内镜所见',
  '镜下所见',
  '检查描述',
  '影像表现',
  '超声描述',
  '内镜描述',
  '描述',
];

const IMPRESSION_LABELS = [
  '检查结论',
  '诊断意见',
  '超声提示',
  '超声诊断',
  '内镜诊断',
  '影像诊断',
  '印象',
  '结论',
  '提示',
  '诊断',
];

const COMPARISON_LABELS = ['与既往检查对比', '与既往对比', '既往对比', '对比', '比较'];

const ALL_LABELS = [...FINDING_LABELS, ...IMPRESSION_LABELS, ...COMPARISON_LABELS].sort(
  (a, b) => b.length - a.length,
);

const LABEL_RE = new RegExp(`(${ALL_LABELS.join('|')})\\s*[:：]?`, 'g');

/** 「临床诊断」「初步诊断」是检验单的申请信息，不是影像结论 */
const GENERIC_LABELS = new Set(['诊断', '描述', '提示', '结论', '印象']);
const LAB_CONTEXT_BEFORE_LABEL = /临床|初步|入院|门诊|出院|病理|主诉|申请|送检/;

const FOOTER_RE =
  /^(?:报告医师|报告医生|审核医师|审核医生|检查医师|操作医师|记录医师|报告日期|检查日期|检查时间|打印时间|本报告|备注[:：]?|医院地址|联系电话|第\s*\d+\s*页)/;

const MODALITY_PATTERNS: Array<{ modality: StudyModality; re: RegExp }> = [
  { modality: '内镜', re: /胃镜|肠镜|结肠镜|乙状结肠镜|十二指肠镜|内镜|支气管镜|喉镜|鼻咽镜|胶囊内镜/ },
  { modality: 'MRI', re: /\bMRI\b|磁共振|核磁/i },
  // 不能用 /C\s*T/：检验报告的表格里一个字母 C 和下一行开头的 T
  // 之间会跨换行匹配，导致肿瘤标志物报告被误判成 CT。
  { modality: 'CT', re: /(?:^|[^A-Za-z])CT(?:[^A-Za-z]|$)|计算机断层/i },
  { modality: '超声', re: /超声|彩超|B超|多普勒|超声心动/ },
  { modality: 'X线', re: /X线|X光|胸片|平片|钼靶|(?:^|[^A-Za-z])DR(?:[^A-Za-z]|$)/i },
  { modality: '心电图', re: /心电图|ECG|EKG/i },
  { modality: '其他', re: /造影|PET|核医学|骨密度/ },
];

/**
 * 检验报告特征。化验单里也会出现「项目名称」「诊断」等字样，
 * 如果仅凭这些就当成影像报告，PSA、肿瘤标志物等会被误归档成 CT/超声。
 */
const LAB_SIGNAL_PATTERNS: RegExp[] = [
  /检验报告|检验科|检验医学|医学检验/,
  /项目名称|项目代号|项目代码|检验项目/,
  /标本(?:类型|种类|状态|来源)/,
  /参考(?:范围|区间|值)/,
  /(?:检验|检测|试验)方法/,
  /(?:ng|mg|g|mmol|μmol|umol|U|IU|mIU)\s*\/\s*(?:mL|L|dL)/i,
];

/** 明确的影像/内镜报告标题，例如「CT 检查报告」「超声检查报告」「胃镜报告」 */
const IMAGING_TITLE_RE =
  /(?:CT|MRI|磁共振|超声|彩超|B超|X线|X光|DR|内镜|胃镜|肠镜|心电图|PET)[^\n]{0,12}(?:检查|平扫|增强|造影)?[^\n]{0,6}(?:报告|所见|结论|提示|诊断)/i;

function isLabReport(text: string): boolean {
  return LAB_SIGNAL_PATTERNS.filter((re) => re.test(text)).length >= 2;
}

function hasImagingTitle(text: string): boolean {
  return IMAGING_TITLE_RE.test(text);
}

const BODY_PART_PATTERNS: Array<{ part: string; re: RegExp }> = [
  { part: '甲状腺', re: /甲状腺/ },
  { part: '乳腺', re: /乳腺/ },
  { part: '心脏', re: /心脏|超声心动|心功能/ },
  { part: '颈动脉', re: /颈动脉|颈部血管/ },
  { part: '腹部', re: /腹部|肝胆胰脾|肝胆脾胰|上腹|肝胆/ },
  { part: '泌尿系', re: /泌尿系|泌尿系统|肾脏|双肾|膀胱|输尿管/ },
  { part: '前列腺', re: /前列腺/ },
  { part: '妇科', re: /妇科|子宫|附件|卵巢/ },
  { part: '胸部', re: /胸部|肺部|双肺|胸腔|胸膜/ },
  { part: '头颅', re: /头颅|颅脑|脑部|脑实质/ },
  { part: '腰椎', re: /腰椎/ },
  { part: '颈椎', re: /颈椎/ },
  { part: '膝关节', re: /膝关节/ },
  { part: '胃', re: /胃镜|胃部|胃窦|胃体|胃底/ },
  { part: '结肠', re: /肠镜|结肠|直肠|乙状结肠/ },
  { part: '食管', re: /食管|食道/ },
  { part: '鼻咽', re: /鼻咽/ },
  { part: '鼻窦', re: /鼻窦/ },
  { part: '眼眶', re: /眼眶/ },
  { part: '全身', re: /全身/ },
];

function clean(value: string): string {
  return value
    .replace(/^[\s:：,，。;；\-—]+/, '')
    .replace(/[\s,，;；]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeLines(raw: string): string[] {
  return raw
    .replace(/　/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function detectModality(lines: string[]): StudyModality | null {
  // 只在抬头和「检查名称/类型」字段里找检查方式。整篇扫描会被检验结果
  // 或表格里的零散字母误触发（例如 C 与下一行开头的 T 拼成 CT）。
  const head = lines.slice(0, 20).join('\n');
  const labelled = head.match(
    /(?:检查名称|检查项目|检查部位|检查类型|检查方法|影像检查)\s*[:：]\s*([^\n]{2,60})/,
  );
  const scope = `${head}\n${labelled?.[1] ?? ''}`;
  for (const { modality, re } of MODALITY_PATTERNS) {
    if (re.test(scope)) return modality;
  }
  return null;
}

function detectBodyPart(text: string): string {
  for (const { part, re } of BODY_PART_PATTERNS) {
    if (re.test(text)) return part;
  }
  return '';
}

/** 把一行里的多个「检查所见 / 检查结论」标签拆开，兼容 OCR 合并成一行的情况。 */
function splitLabelLine(line: string): Array<{ label: string; content: string }> {
  const matches = [...line.matchAll(LABEL_RE)];
  if (!matches.length) return [];
  const parts: Array<{ label: string; content: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const index = match.index ?? 0;
    const before = line.slice(Math.max(0, index - 6), index);
    // 化验单的「临床诊断：前列腺增生」不能当成影像结论
    if (GENERIC_LABELS.has(match[1]) && LAB_CONTEXT_BEFORE_LABEL.test(before)) continue;
    const start = index + match[0].length;
    const end = matches[i + 1]?.index ?? line.length;
    parts.push({ label: match[1], content: clean(line.slice(start, end)) });
  }
  return parts;
}

function extractSections(lines: string[]): {
  findings: string;
  impression: string;
  comparison: string;
  matched: number;
} {
  let section: 'findings' | 'impression' | 'comparison' | null = null;
  let matched = 0;
  const bucket: Record<'findings' | 'impression' | 'comparison', string[]> = {
    findings: [],
    impression: [],
    comparison: [],
  };

  const push = (target: 'findings' | 'impression' | 'comparison', value: string) => {
    const text = clean(value);
    if (text) bucket[target].push(text);
  };

  for (const line of lines) {
    // 报告抬头的「检查日期」「报告日期」属于字段，不能当成页脚中断解析；
    // 只有在进入检查所见/结论之后出现的签名、日期才视为正文结束。
    if (section && FOOTER_RE.test(line)) break;
    const parts = splitLabelLine(line);
    if (parts.length) {
      for (const part of parts) {
        if (FINDING_LABELS.includes(part.label)) {
          section = 'findings';
          matched += 1;
        } else if (IMPRESSION_LABELS.includes(part.label)) {
          section = 'impression';
          matched += 1;
        } else if (COMPARISON_LABELS.includes(part.label)) {
          section = 'comparison';
          matched += 1;
        }
        if (section) push(section, part.content);
      }
      continue;
    }
    // 标签单独一行、内容在下一行
    if (FINDING_LABELS.includes(line)) {
      section = 'findings';
      matched += 1;
      continue;
    }
    if (IMPRESSION_LABELS.includes(line)) {
      section = 'impression';
      matched += 1;
      continue;
    }
    if (COMPARISON_LABELS.includes(line)) {
      section = 'comparison';
      matched += 1;
      continue;
    }
    if (section) push(section, line);
  }

  return {
    findings: bucket.findings.join('\n'),
    impression: bucket.impression.join('\n'),
    comparison: bucket.comparison.join('\n'),
    matched,
  };
}

/** 化验单的一行：带单位/参考范围，或以序号开头，例如「3 总前列腺特异性抗原 … 2.492 ng/mL」 */
function looksLikeLabRow(value: string): boolean {
  return (
    /(?:ng|mg|g|mmol|μmol|umol|U|IU|mIU)\s*\/\s*(?:mL|L|dL)|参考(?:范围|区间)|结果\s*[:：]|检验|项目代号/i.test(
      value,
    ) || /^\s*\d+\s+\S+/.test(value)
  );
}

function extractExamName(lines: string[], text: string, modality: StudyModality, bodyPart: string): string {
  const labelled = text.match(/(?:检查名称|检查项目|项目名称|检查部位)\s*[:：]\s*([^\n]{2,40})/);
  if (labelled) {
    const value = clean(labelled[1]);
    // 「项目名称」在化验单里指向检验项目，不能拿来当影像检查名称
    if (value && !looksLikeLabRow(value)) return value.slice(0, 40);
  }

  const modalityRe = MODALITY_PATTERNS.find((m) => m.modality === modality)?.re;
  for (const line of lines.slice(0, 18)) {
    if (FOOTER_RE.test(line)) break;
    if (line.length < 3 || line.length > 42) continue;
    if (/(?:姓名|性别|年龄|日期|编号|住院号|门诊号)/.test(line)) continue;
    if (looksLikeLabRow(line)) continue;
    if (modalityRe?.test(line) || (bodyPart && line.includes(bodyPart))) {
      return clean(line).replace(/(?:检查名称|检查项目|项目名称)\s*[:：]\s*/, '').slice(0, 40);
    }
  }

  if (bodyPart) return `${bodyPart}${modality === '其他' ? '检查' : modality}`;
  return modality === '其他' ? '检查报告' : modality;
}

function keyFindingsFrom(impression: string, findings: string): string[] {
  const source = impression || findings;
  return source
    .split(/[。；;\n]/)
    .map((s) => clean(s))
    .filter((s) => s.length >= 4 && s.length <= 90)
    .slice(0, 8);
}

/**
 * 从报告文字中提取影像/内镜摘要。没有检查特征时返回 null，交给化验指标解析。
 */
export function parseStudyText(rawText: string): ParsedStudy | null {
  const lines = normalizeLines(rawText);
  if (!lines.length) return null;

  const text = lines.join('\n');
  const labReport = isLabReport(text);
  const modality = detectModality(lines);
  const sections = extractSections(lines);

  // 检验报告（肿瘤标志物、血常规等）不是影像检查。即使表格里出现
  // 「项目名称」「诊断」等字样，也不能生成检查摘要；除非有明确的
  // 影像/内镜报告标题。
  if (labReport && !hasImagingTitle(text)) return null;
  if (labReport && !modality) return null;

  const hasSectionContent = sections.findings.length + sections.impression.length >= 8;
  const hasStudySignal =
    !!modality ||
    (sections.matched > 0 && hasSectionContent) ||
    /检查所见|影像所见|超声所见|内镜所见|检查结论|诊断意见|超声提示|内镜诊断/.test(text);

  if (!hasStudySignal) return null;

  const examName = extractExamName(lines, text, modality ?? '其他', detectBodyPart(text));
  const bodyPart = detectBodyPart(`${examName}\n${text}`);

  let impression = sections.impression;
  let findings = sections.findings;
  if (!impression && !findings) {
    // 没有明确标签时，取末尾几行包含结论性词汇的文字
    const candidates = lines
      .filter((line) => /未见|考虑|提示|符合|建议|结节|息肉|结石|囊肿|增厚|积液|钙化|占位|随访|复查/.test(line))
      .slice(-4);
    impression = candidates.join('\n');
  }
  if (!impression && findings) impression = keyFindingsFrom('', findings).slice(-2).join('；');

  const info: StudyInfo = {
    modality: modality ?? '其他',
    bodyPart,
    examName,
    findings,
    impression,
    comparison: sections.comparison || undefined,
    keyFindings: keyFindingsFrom(impression, findings),
  };

  return {
    ...info,
    matchedSections: sections.matched,
    totalLines: lines.length,
  };
}

/** 把解析结果转成可保存的 StudyInfo（去掉解析过程的统计字段）。 */
export function toStudyInfo(parsed: ParsedStudy): StudyInfo {
  return {
    modality: parsed.modality,
    bodyPart: parsed.bodyPart,
    examName: parsed.examName,
    findings: parsed.findings,
    impression: parsed.impression,
    comparison: parsed.comparison,
    keyFindings: parsed.keyFindings,
  };
}

export function reportStudyType(study: StudyInfo): ExamReport['type'] {
  switch (study.modality) {
    case '内镜':
      return '内镜';
    case 'CT':
      return 'CT';
    case 'MRI':
      return 'MRI';
    case '心电图':
      return '心电图';
    case '其他':
      return '其他';
    default:
      // X 线既可能是胸片也可能是四肢/脊柱，无法从模态判断，保留通用「影像」
      return '影像';
  }
}

export function isStudyReport(report: ExamReport): boolean {
  return !!report.study && !!(report.study.examName || report.study.impression || report.study.findings);
}

export function studyKey(study: StudyInfo): string {
  const part = (study.bodyPart || study.examName || study.modality).replace(/\s/g, '');
  return `${study.modality}|${part}`;
}

export function studyLabel(study: StudyInfo): string {
  return `${study.modality} · ${study.bodyPart || study.examName || '未填写部位'}`;
}

export function studyReports(reports: ExamReport[]): ExamReport[] {
  return reports.filter(isStudyReport);
}

export interface StudyGroup {
  key: string;
  label: string;
  modality: StudyModality;
  bodyPart: string;
  reports: ExamReport[];
  latest: ExamReport;
}

/** 按「检查类型 + 部位」归组，组内按日期升序，组间按最近一次检查倒序。 */
export function studyGroups(reports: ExamReport[]): StudyGroup[] {
  const map = new Map<string, StudyGroup>();
  for (const report of reports) {
    if (!report.study) continue;
    const key = studyKey(report.study);
    const group = map.get(key);
    if (group) {
      group.reports.push(report);
    } else {
      map.set(key, {
        key,
        label: studyLabel(report.study),
        modality: report.study.modality,
        bodyPart: report.study.bodyPart,
        reports: [report],
        latest: report,
      });
    }
  }
  const groups = [...map.values()];
  for (const group of groups) {
    group.reports.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    group.latest = group.reports[group.reports.length - 1];
  }
  return groups.sort((a, b) => b.latest.date.localeCompare(a.latest.date));
}

export function studyTimeline(report: ExamReport, reports: ExamReport[]): ExamReport[] {
  if (!report.study) return [];
  const key = studyKey(report.study);
  return reports
    .filter((r) => r.study && studyKey(r.study) === key)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

export function previousStudy(report: ExamReport, reports: ExamReport[]): ExamReport | null {
  if (!report.study) return null;
  const key = studyKey(report.study);
  const candidates = reports
    .filter(
      (r) =>
        r.id !== report.id &&
        r.study &&
        studyKey(r.study) === key &&
        (r.date < report.date || (r.date === report.date && r.createdAt < report.createdAt)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return candidates[0] ?? null;
}

export type StudyChangeTrend = 'new' | 'resolved' | 'bigger' | 'smaller' | 'stable' | 'changed' | 'same';

export interface StudyChange {
  label: string;
  trend: StudyChangeTrend;
  note: string;
  previous?: string;
  current?: string;
  previousSize?: number;
  currentSize?: number;
}

const FINDING_TOKENS: Array<{ label: string; re: RegExp; meaning: string }> = [
  { label: '结节', re: /结节/, meaning: '结节很常见，是否需要处理取决于大小、形态、边界、血流和分级；按报告建议的时间复查，并尽量在同一家医院用同一设备对比。' },
  { label: '息肉', re: /息肉/, meaning: '息肉的性质需要病理判断；内镜报告若已切除，按医生安排复查，未切除的息肉要关注大小和数量变化。' },
  { label: '结石', re: /结石/, meaning: '结石是否处理取决于大小、位置和是否引起疼痛、梗阻或感染；无症状的小结石通常以观察和复查为主。' },
  { label: '结晶', re: /结晶/, meaning: '结晶通常是结石的前期表现，与饮水量、尿液浓缩和代谢因素有关；多饮水并定期复查多可稳定。' },
  { label: '囊肿', re: /囊肿/, meaning: '多数囊肿为良性，医生会结合大小、形态和是否分隔判断；明显增大或出现实性成分时需要进一步评估。' },
  { label: '脂肪肝', re: /脂肪肝/, meaning: '脂肪肝与体重、饮酒、血脂和血糖相关，减重和生活方式干预通常能改善，建议结合肝功能一起观察。' },
  { label: '钙化', re: /钙化/, meaning: '钙化本身不等于疾病，形态（粗大、点状、弧形）和分布比“有钙化”更重要，交由专科医生结合影像判断。' },
  { label: '积液', re: /积液/, meaning: '少量积液可能与炎症、循环或其他因素有关；持续增多或伴随症状时需要查找原因。' },
  { label: '增厚', re: /增厚/, meaning: '部位：报告中的「X 增厚」表示该部位组织比正常更厚，具体部位以报告原文为准。\n程度：报告给出毫米数时可与该部位正常上限对比；只写「增厚」未标数值时，建议向出具报告的科室索取原始测量值。\n可能原因：炎症、慢性刺激、水肿、纤维化或增生，少数为肿瘤性病变。\n如何预防：针对病因处理（控制炎症、戒烟限酒、调整饮食），并按报告建议在同一医院、同一设备复查对比。\n参考：以出具报告科室的诊疗规范为准，必要时到相应专科门诊评估。' },
  { label: '溃疡', re: /溃疡/, meaning: '溃疡需要关注大小、位置、是否出血以及病理结果；按消化科医生建议治疗和复查。' },
  { label: '糜烂', re: /糜烂/, meaning: '糜烂多与炎症、反流或幽门螺杆菌相关，通常需要结合症状和病理/呼气试验处理。' },
  { label: '狭窄', re: /狭窄/, meaning: '狭窄可能影响通畅性，是否需要处理取决于程度和症状，建议专科评估。' },
  { label: '占位', re: /占位|肿块/, meaning: '“占位/肿块”只是影像描述，性质需要进一步检查确认；请尽快带原始影像到专科就诊。' },
  { label: '淋巴结', re: /淋巴结/, meaning: '淋巴结大小、形态和结构比单纯“可见”更重要；短径增大或结构异常时需要进一步评估。' },
  { label: '斑块', re: /斑块/, meaning: '斑块要关注性质（软斑块/钙化斑块）和是否造成狭窄；控制血压、血脂、血糖和吸烟是关键。' },
  { label: '反流', re: /反流/, meaning: '反流常见于胃食管反流，结合症状、饮食和睡眠调整，必要时由消化科评估。' },
  { label: '肌瘤', re: /肌瘤/, meaning: '肌瘤多为良性，是否需要处理取决于大小、位置、生长速度和症状。' },
  { label: '增生', re: /增生/, meaning: '增生需要结合部位和病理判断，很多属于良性改变，按报告建议随访即可。' },
  { label: '疝', re: /疝/, meaning: '疝是否需要手术取决于症状、嵌顿风险和患者情况，建议普外科评估。' },
];

/** 各类影像异常的解读要点：是什么、程度分级、主要成因、今后注意、参考依据。 */
const FINDING_GUIDE: Record<string, { what: string; scale: string; causes: string; tips: string; ref: string }> = {
  脂肪肝: {
    what: '肝脏脂肪沉积，超声上表现为肝实质回声增强、深部回声衰减、肝内血管显示不清',
    scale: '按脂肪浸润程度分轻、中、重度；超声分级与肝内脂肪含量只是粗略对应，需配合 ALT、AST、GGT、血脂、空腹血糖、腰围和 BMI 一起看',
    causes: '超重或腹型肥胖、高糖高脂饮食与含糖饮料、饮酒、久坐少动、血脂异常、2 型糖尿病；快速减重或长期用糖皮质激素、他莫昔芬等药物也可引起',
    tips: '目标减重 5%–10%（每周 0.5–1 kg 为宜，避免过快）、戒酒、少含糖饮料与精制碳水、每周 ≥150 分钟中等强度有氧运动加 2 次抗阻训练；每 6–12 个月复查肝脏超声和肝功能，转氨酶持续升高或合并糖尿病时建议做肝脏弹性检测评估纤维化',
    ref: '《非酒精性脂肪性肝病防治指南（2018 年更新版）》；AASLD 脂肪性肝病临床实践指南（2023）；《中国居民膳食指南（2022）》',
  },
  钙化: {
    what: '组织内钙盐沉积，影像上呈高密度或强回声，常见于血管壁、前列腺、淋巴结、甲状腺结节和肌腱',
    scale: '关键不是「有没有钙化」，而是形态（粗大、点状、弧形、蛋壳样）、分布（弥漫或局限）以及是否伴随肿块、血流异常；粗大局限的钙化多为陈旧性改变',
    causes: '组织退变与年龄增长、既往炎症或损伤后的修复、动脉粥样硬化、结石形成；少数与肿瘤相关钙化有关',
    tips: '单纯钙化一般无需处理，随年度体检在同一医院复查并对比形态与范围；若同时出现肿块、疼痛、分泌物、短期增大或边界改变，需要专科进一步检查',
    ref: '各部位影像检查与报告规范（如《甲状腺结节超声诊断规范》）；ACR 影像报告实践指南',
  },
  增生: {
    what: '细胞数量增多导致的组织增厚，多为慢性刺激后的良性反应，常见于前列腺、乳腺、子宫内膜和骨质',
    scale: '需结合部位判断：前列腺增生看体积、残余尿与排尿症状评分，子宫内膜增生看厚度和病理分型，骨质增生看是否压迫神经或影响活动',
    causes: '年龄增长与激素水平变化、慢性炎症或机械刺激、肥胖与血糖代谢异常、长期负重或姿势不良',
    tips: '没有症状时以定期随访为主；出现排尿困难、经期异常、局部疼痛或活动受限，按专科建议做功能评估或病理检查，不要仅凭影像下结论',
    ref: '《良性前列腺增生诊断治疗指南（2022）》；《妇产科学》（第 9 版）',
  },
  结晶: {
    what: '尿液或胆汁中溶质过饱和析出形成的微小晶体，常见于肾集合系统，被视为结石的前期表现',
    scale: '结晶本身没有统一的大小分级，关键看数量、是否聚集形成结石或引起积水；报告只写「结晶」通常提示程度很轻',
    causes: '饮水不足导致尿液浓缩、高草酸或高嘌呤饮食、高盐饮食、尿酸升高、尿路感染、久坐与出汗多',
    tips: '每日饮水 2 L 以上使尿量充足、少浓茶与高草酸食物（菠菜、坚果）、控制嘌呤与盐摄入；每 6–12 个月复查泌尿系超声，出现腰痛、血尿时提前就诊',
    ref: 'EAU 尿石症指南（2023）；《中国泌尿系结石诊断治疗指南（2019）》',
  },
  结石: {
    what: '空腔脏器或导管内形成的固体结晶，常见于胆囊、肾脏与输尿管、膀胱',
    scale: '处理取决于大小、位置、数量和是否梗阻：胆囊结石多发或 >2–3 cm、肾结石 >6 mm 或伴肾积水时风险明显上升，泥沙样小结石也可能诱发胆绞痛或胰腺炎',
    causes: '胆固醇代谢异常与胆汁淤积、饮水不足、高草酸高盐高嘌呤饮食、尿路感染、甲状旁腺功能异常或高尿酸血症、快速减重',
    tips: '每日饮水使尿量达 2 L 以上、少高草酸与高盐食物、规律吃早餐避免胆汁淤积；出现右上腹绞痛、腰腹剧痛、血尿、发热或黄疸时及时就医；无症状者每 6–12 个月复查超声',
    ref: '《中国慢性胆囊炎、胆囊结石内科诊疗共识意见（2018）》；EAU 尿石症指南（2023）',
  },
  囊肿: {
    what: '内含液体的封闭囊腔，常见于肝、肾、甲状腺、卵巢和乳腺，绝大多数为良性',
    scale: '单纯囊肿（边界清晰、无分隔、无实性成分）通常 3 cm 以内观察即可；出现分隔、实性成分、壁增厚、乳头状突起或短期内明显增大时风险等级上升',
    causes: '先天发育、腺体导管阻塞、组织退行性改变、既往炎症或创伤；寄生虫性囊肿少见',
    tips: '单纯囊肿每年体检复查即可；报告一旦出现「分隔、实性成分、乳头状突起、血流信号」或体积快速增大，应到专科复诊，必要时做增强影像',
    ref: 'ACR 偶发发现管理白皮书；各器官超声诊断规范',
  },
  结节: {
    what: '局部组织内近似球形的异常团块，常见于甲状腺、乳腺、肺、肝脏和皮下',
    scale: '风险分级比单纯大小更重要：甲状腺看 TI-RADS、乳腺看 BI-RADS、肺看 Lung-RADS；边界不清、形态不规则、纵横比 >1、微钙化、血流丰富提示风险升高',
    causes: '良性增生或腺瘤、炎症后机化、良性肿瘤，少数为恶性；与年龄、家族史、放射线暴露和激素水平相关',
    tips: '按报告给出的分级和随访间隔复查（多为 3–12 个月），尽量在同一医院用同一设备；出现声音嘶哑、短期明显增大、质地变硬或附近淋巴结肿大时提前就诊',
    ref: '《甲状腺结节和分化型甲状腺癌诊治指南（2022）》；ACR TI-RADS（2017）；BI-RADS 第 5 版',
  },
  息肉: {
    what: '黏膜表面向腔内突出的赘生物，常见于胆囊、胃、结肠、子宫内膜和宫颈',
    scale: '风险主要看大小和病理：胆囊息肉 ≥10 mm 或短期增大建议外科评估；结直肠息肉 ≥10 mm、绒毛状或伴高级别上皮内瘤变需内镜切除并按期随访',
    causes: '慢性炎症刺激、胆汁胆固醇沉积、幽门螺杆菌或肠道菌群因素、年龄增长；家族性腺瘤性息肉病等遗传因素风险更高',
    tips: '未切除者按 3–6 个月或 1 年复查；已切除者依病理结果决定 1–3 年复查肠镜；出现便血、腹痛、黄疸或排便习惯改变时及时就诊',
    ref: '《中国结直肠癌筛查与早诊早治指南（2020）》；《胆囊良性疾病诊治专家共识（2021）》',
  },
  斑块: {
    what: '动脉内膜下脂质与纤维组织堆积形成的隆起性病变，多见于颈动脉、主动脉和下肢动脉',
    scale: '关注厚度、性质（软斑块、混合斑块、钙化斑块）和是否造成狭窄：厚度 ≥1.5 mm 即为斑块，狭窄 ≥50% 才具有明确血流动力学意义',
    causes: '高血压、LDL-C 升高、吸烟、糖尿病、腹型肥胖、缺乏运动和早发心血管病家族史',
    tips: '血压控制在 130/80 mmHg 以下、LDL-C 按风险分层达标、戒烟；是否用他汀需医生结合整体风险评估；每 6–12 个月复查超声，观察斑块大小与狭窄进展',
    ref: '2021 ESC 心血管疾病预防指南；《中国血脂管理指南（2023）》；《颈动脉超声检查规范（2020）》',
  },
  积液: {
    what: '体腔或关节腔内液体增多，如胸腔积液、心包积液、腹腔积液、关节腔积液和盆腔积液',
    scale: '少量积液常为生理性或轻度炎症，多可自行吸收；中大量积液或短期内明显增多需要查找原因，必要时穿刺化验明确性质',
    causes: '炎症或感染、心功能不全、低蛋白血症与肝硬化、肿瘤、创伤、内分泌或药物因素',
    tips: '少量积液按 1–3 个月复查并对比深度或范围；出现气促、胸闷、腹胀、发热或体重下降时及时就医，不要仅靠复查观察',
    ref: '《中国心力衰竭诊断和治疗指南（2024）》；各系统积液诊疗规范',
  },
  狭窄: {
    what: '管腔或通道变窄，可发生在血管、胆管、输尿管、椎管、气道和肠管',
    scale: '血管狭窄按百分比分级：<50% 为轻度、50%–69% 为中度、≥70% 为重度；非血管狭窄主要看是否引起梗阻及相应症状',
    causes: '动脉粥样硬化、炎症或瘢痕收缩、结石或肿瘤压迫、先天发育异常、术后改变',
    tips: '无症状的轻中度狭窄每 6–12 个月复查；出现相应缺血、梗阻或疼痛症状时尽快专科评估，必要时做 CTA 或血管造影明确程度',
    ref: '《中国颈动脉狭窄诊治指南》；相关专科影像检查规范',
  },
  淋巴结: {
    what: '免疫器官，反应性增大很常见，可见于颈部、腋窝、腹股沟、纵隔和腹腔',
    scale: '短径 <10 mm 且皮髓质结构清晰多为反应性增生；短径 ≥10 mm、淋巴门结构消失、融合成团或伴钙化时需警惕',
    causes: '局部炎症或感染、免疫反应、疫苗接种后、结核；淋巴瘤或转移性病变相对少见但更重要',
    tips: '先观察 4–6 周，注意大小与质地变化；持续增大、无痛质硬、伴发热盗汗或体重下降时做超声复查，必要时活检',
    ref: '《淋巴结肿大诊断与治疗专家共识》；Lugano 淋巴瘤疗效评价标准（2014）',
  },
  肌瘤: {
    what: '子宫平滑肌来源的良性肿瘤，也可发生在胃肠道（平滑肌瘤）',
    scale: '处理取决于大小、位置、生长速度和症状：浆膜下或肌壁间 >5 cm、黏膜下引起贫血、短期快速增大时需要评估',
    causes: '雌激素水平与遗传易感、生育史、肥胖；30–50 岁女性高发',
    tips: '无症状者每 6–12 个月超声随访；出现经量增多、贫血、压迫症状或短期明显增大时由妇科评估药物、介入或手术治疗',
    ref: '《子宫肌瘤诊治中国专家共识（2017）》',
  },
  溃疡: {
    what: '黏膜缺损深达黏膜肌层以下，常见于胃、十二指肠和食管',
    scale: '关注大小、深度、是否出血、有无幽门螺杆菌感染以及病理结果，良性溃疡与恶性溃疡需要靠活检鉴别',
    causes: '幽门螺杆菌感染、非甾体抗炎药或阿司匹林、胃酸与胆汁反流、吸烟饮酒、应激状态',
    tips: '规范抑酸治疗 4–8 周后复查胃镜确认愈合；根除幽门螺杆菌后复查呼气试验；忌烟酒与刺激性食物，出现黑便、呕血或突发剧痛立即急诊',
    ref: '《消化性溃疡诊断与治疗规范（2022）》',
  },
  糜烂: {
    what: '黏膜表浅缺损，未突破黏膜肌层，常见于胃黏膜和宫颈',
    scale: '多为轻度炎症表现，需结合幽门螺杆菌、病理和症状判断；宫颈糜烂样改变应以 TCT 和 HPV 筛查结果为准，而非外观',
    causes: '胃酸与反流刺激、幽门螺杆菌感染、药物刺激、机械摩擦、激素水平变化',
    tips: '胃糜烂按抑酸与根除幽门螺杆菌处理，4–8 周后复查；宫颈糜烂样改变以定期筛查为主，不必因外观做过度治疗',
    ref: '《中国慢性胃炎共识意见（2017）》；《子宫颈癌筛查指南》',
  },
  反流: {
    what: '胃内容物反流至食管，内镜可见反流性食管炎表现，超声也可观察到反流信号',
    scale: '按症状频率和内镜下食管炎分级（LA-A 至 LA-D）判断；每周 ≥2 次典型烧心反酸提示需要干预',
    causes: '食管下括约肌功能减弱、腹压增高（肥胖、便秘、妊娠）、高脂餐与咖啡酒精、餐后立即平卧、食管裂孔疝',
    tips: '睡前 3 小时不进食、抬高床头 15–20 cm、减重、少高脂辛辣与浓茶咖啡；症状持续 8 周以上或伴吞咽困难、消瘦、黑便时做胃镜',
    ref: '《胃食管反流病诊疗指南（2020）》',
  },
  疝: {
    what: '腹腔内容物经腹壁薄弱处突出，常见腹股沟疝、脐疝、切口疝和食管裂孔疝',
    scale: '按可复性、难复性、嵌顿或绞窄分级，嵌顿和绞窄属于急症；婴幼儿脐疝多数可随发育自愈',
    causes: '腹壁薄弱（先天、年龄、手术切口）、长期腹压升高（肥胖、慢性咳嗽、便秘、前列腺增生）',
    tips: '避免长期负重和用力排便、控制体重与慢性咳嗽；包块突然增大、疼痛、不能回纳或伴呕吐时立即急诊，不要自行推压',
    ref: '《腹股沟疝诊疗指南（2021）》',
  },
  占位: {
    what: '影像上占据正常组织位置的异常团块，性质尚未确定，良性、恶性均有可能',
    scale: '需结合大小、边界、密度或信号、强化方式与生长速度综合判断；报告建议进一步检查时不宜拖延',
    causes: '良性肿瘤、炎症后机化、囊肿或血肿，也可能是恶性病变；最终性质依赖病理',
    tips: '尽快带原始影像到相应专科就诊，按建议做增强 CT/MRI、超声内镜或穿刺活检；不要仅凭一次影像报告下结论',
    ref: '各系统肿瘤诊疗规范；ACR 偶发发现管理建议',
  },
};

type FindingCtx = {
  sentence?: string;
  text: string;
  previous?: string;
  previousSize?: number;
  previousDate?: string;
};

/** 生成「与上次同类检查对比」这一行，只陈述报告文字里的客观差异。 */
function comparisonLine(label: string, ctx: FindingCtx, size?: number): string {
  if (!ctx.previous) {
    return `本次是这类检查中首次记录「${label}」，没有历史数据可比；以后做同类检查会自动生成前后对照。`;
  }
  const when = ctx.previousDate ? dateShort(ctx.previousDate) : '上次';
  if (ctx.previousSize !== undefined && size !== undefined) {
    const delta = Math.round((size - ctx.previousSize) * 10) / 10;
    const trend = delta > 0 ? `较前增大 ${delta} mm` : delta < 0 ? `较前缩小 ${Math.abs(delta)} mm` : '与上次基本相仿';
    return `${when}的同类检查也记录了「${label}」，尺寸由 ${ctx.previousSize} mm 变为 ${size} mm，${trend}。`;
  }
  if (size !== undefined) {
    return `${when}的同类检查也记录了「${label}」，本次报告给出约 ${size} mm 的测量值，可与上次报告逐项比对确认变化。`;
  }
  return `${when}的同类检查也记录了「${label}」，本次报告未给出可提取的数值，建议把两份报告原文并排核对大小与描述变化。`;
}

/** 把异常整理成：内容、程度与数值、与上次对比、主要成因、今后注意、参考依据。 */
function buildFindingDetail(token: { label: string; meaning: string }, ctx: FindingCtx): string {
  const size = ctx.sentence ? extractSize(ctx.sentence) : undefined;

  // 「增厚」按部位给出的分级更具体，单独走原有逻辑，再把对比插到程度之后。
  if (token.label === '增厚') {
    const lines = thickeningDetail(token, ctx.sentence, ctx.text).split('\n');
    lines.splice(2, 0, `对比：${comparisonLine(token.label, ctx, size)}`);
    return lines.join('\n');
  }

  const guide = FINDING_GUIDE[token.label];
  const content = ctx.sentence ? clean(ctx.sentence) : `报告中提到「${token.label}」`;
  const scaleLine = guide
    ? `${guide.scale}${size !== undefined ? `；本次报告实测约 ${size} mm。` : '。'}`
    : '报告未给出可直接比对的数值，建议向出具报告的科室索取原始测量值与参考范围。';

  return [
    `内容：${content}${guide ? `。${guide.what}。` : '。'}`,
    `程度：${scaleLine}`,
    `对比：${comparisonLine(token.label, ctx, size)}`,
    `主要成因：${guide ? guide.causes : '炎症、慢性刺激、退行性改变或增生，少数为肿瘤性病变'}。`,
    `今后注意：${guide ? guide.tips : '按报告建议的时间复查同类检查，并在同一医院用同一设备对比；出现新症状提前就医'}。`,
    `参考：${guide ? guide.ref : '以出具报告科室的诊疗规范和专科意见为准'}。`,
  ].join('\n');
}

/** 从「…增厚」所在分句里取出部位短语，例如「无名动脉分叉处内中膜」。 */function thickeningSite(sentence?: string): string {
  if (!sentence) return '';
  const clauses = clean(sentence).split(/[，,。；;\n]/).filter(Boolean);
  const hit = clauses.find((c) => /增厚/.test(c)) ?? '';
  const before = clean((hit.split('增厚')[0] ?? '').replace(/^(?:本次|复查|可见|提示|双侧|左侧|右侧|局部)/, ''));
  return before.length > 26 ? before.slice(-26) : before;
}

/** 「增厚」按部位给出：增厚在哪里、程度分级、可能原因、如何预防与参考依据。 */
function thickeningDetail(token: { meaning: string }, sentence?: string, fullText = ''): string {
  const site = thickeningSite(sentence);
  const where = site ? `「${site}」` : '报告中提到的部位';
  const t = sentence ?? '';

  if (/内中膜|内膜-?中膜|IMT|颈动脉|颈内动脉|颈总动脉|无名动脉|椎动脉/i.test(t)) {
    const measuredMatch = fullText.match(/内中膜[^。；，,\n]{0,12}?(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i);
    const measured = measuredMatch ? Number(measuredMatch[1]) : undefined;
    const level =
      measured === undefined
        ? '报告只写「增厚」而未标数值时，多为轻度弥漫性增厚，最终以原始测量值为准。'
        : measured >= 1.5
          ? `报告实测约 ${measured} mm，已达斑块标准（≥1.5 mm），建议由血管超声或心内科进一步评估。`
          : measured >= 1.0
            ? `报告实测约 ${measured} mm，落在 1.0–1.5 mm 的内中膜增厚区间，属轻度。`
            : `报告实测约 ${measured} mm，仍在 <1.0 mm 的正常范围，以报告结论为准。`;
    return [
      `部位：${where}属于颈部血管的内中膜（IMT，即动脉内膜-中膜复合体）增厚，最常出现在颈总动脉分叉处、颈内动脉起始段与无名动脉分叉处。`,
      `程度：IMT 正常 <1.0 mm；1.0–1.5 mm 为内中膜增厚；≥1.5 mm 或局部向管腔突出提示斑块。${level}`,
      '可能原因：年龄增长、高血压、LDL-C 升高、吸烟、糖尿病或糖耐量异常、腹型肥胖、缺乏运动、早发心血管病家族史。',
      '如何预防：血压控制在 130/80 mmHg 以下；LDL-C 按风险分层达标（高危者 <1.8 mmol/L）；戒烟限酒；每周 ≥150 分钟中等强度有氧运动；控制体重与腰围；每 1–2 年复查颈动脉超声，对比 IMT 与斑块变化。',
      '参考：中国医师协会超声医师分会《颈动脉超声检查规范》（2020）；2021 ESC 心血管疾病预防指南；《中国血脂管理指南（2023）》。',
    ].join('\n');
  }

  if (/子宫内膜|宫腔/.test(t)) {
    return [
      `部位：${where}指超声测量的子宫内膜厚度增加。`,
      '程度：绝经前随月经周期波动（增殖期约 4–8 mm，分泌期可达 10–14 mm）；绝经后 >4–5 mm 视为增厚，>10 mm 或伴出血需进一步检查。',
      '可能原因：雌激素水平偏高（肥胖、多囊卵巢）、子宫内膜息肉或增生、黏膜下肌瘤、激素药物影响；绝经后出血伴增厚需排除内膜病变。',
      '如何预防：规律记录月经、控制体重、避免无指征的雌激素补充；绝经后出血、经期延长或经量明显增多时做宫腔镜或诊刮明确性质。',
      '参考：《妇产科学》（第 9 版）；ACOG 绝经后出血评估指南（2018）。',
    ].join('\n');
  }

  if (/胆囊/.test(t)) {
    return [
      `部位：${where}指胆囊壁厚度超过正常。`,
      '程度：正常 ≤3 mm；3–4 mm 为轻度增厚，>4 mm 或伴胆囊增大、胆囊周围积液时需结合症状；餐后测量会生理性增厚，应以空腹值为准。',
      '可能原因：慢性胆囊炎、胆囊结石反复刺激、餐后胆囊收缩、肝硬化低蛋白血症、心力衰竭等。',
      '如何预防：规律吃早餐、控制体重与血脂、少油炸与高胆固醇饮食；反复右上腹痛、壁厚伴结石时由肝胆外科评估。',
      '参考：《中国慢性胆囊炎、胆囊结石内科诊疗共识意见（2018）》。',
    ].join('\n');
  }

  if (/胃壁|胃黏膜|胃粘膜/.test(t)) {
    return [
      `部位：${where}指胃黏膜或胃壁层次增厚。`,
      '程度：胃壁充盈后正常 ≤5 mm；局限性增厚 >10 mm 或层次结构消失需警惕。影像测厚仅供参考，最终以胃镜和病理为准。',
      '可能原因：慢性胃炎、幽门螺杆菌感染、黏膜水肿、淋巴瘤或胃癌等。',
      '如何预防：分餐制、根除幽门螺杆菌、少腌制烟熏与高盐食物、戒烟限酒；按消化科建议做胃镜加活检并复查。',
      '参考：《中国慢性胃炎共识意见（2017）》；《幽门螺杆菌感染处理共识（2022）》。',
    ].join('\n');
  }

  if (/心室|室间隔|左室|心肌/.test(t)) {
    return [
      `部位：${where}指左心室壁或室间隔心肌增厚。`,
      '程度：室间隔或左室后壁 >11 mm（男）/ >10 mm（女）为增厚；>15 mm 需排查肥厚型心肌病，需结合心电图与家族史判断。',
      '可能原因：长期高血压、肥厚型心肌病、瓣膜病（如主动脉瓣狭窄）、运动员心脏、淀粉样变等。',
      '如何预防：血压长期达标、限盐、规律有氧运动、控制体重；每 1–2 年复查心脏超声与心电图，必要时心内科评估。',
      '参考：2023 ESC 心肌病管理指南；《中国高血压防治指南（2024）》。',
    ].join('\n');
  }

  if (!site) return token.meaning;

  return [
    `部位：${where}增厚，指该部位组织层次比正常更厚，具体解剖位置以报告原文为准。`,
    '程度：报告给出毫米数时可与该部位正常上限对比；只写「增厚」未标数值时，建议向出具报告的科室索取原始测量值。',
    '可能原因：炎症、慢性刺激、水肿、纤维化或增生，少数为肿瘤性病变。',
    '如何预防：针对病因处理（控制炎症、戒烟限酒、调整饮食），并按报告建议在同一医院、同一设备复查对比。',
    '参考：以出具报告科室的诊疗规范为准，必要时到相应专科门诊评估。',
  ].join('\n');
}

const NEG_FINDING_TOKENS =
  '占位|肿块|结节|息肉|结石|囊肿|积液|增厚|狭窄|溃疡|钙化|淋巴结|异常|反流|斑块|肌瘤|增生|疝';

function positiveText(text: string): string {
  // 「未见 / 未发现 / 未探及 / 未显示 / 没有」后允许较长跨度（如“未见明显异常回声中的结节”）
  const long = new RegExp(`(?:未见|未发现|未探及|未显示|没有)\\s*[^。；;，,\\n]{0,18}?(?:${NEG_FINDING_TOKENS})`, 'g');
  // 单独的「无」只在紧邻发现词时才算否定，避免把“无名动脉…增厚”里的「无」误判为否定词
  const short = new RegExp(`无\\s*[^。；;，,\\n]{0,4}?(?:${NEG_FINDING_TOKENS})`, 'g');
  return text.replace(long, '').replace(short, '');
}

function sentences(text: string): string[] {
  return text
    .split(/[。；;\n]/)
    .map((s) => clean(s))
    .filter(Boolean);
}

function sentenceFor(text: string, token: RegExp): string | undefined {
  const matched = sentences(text).filter((s) => token.test(s));
  // 优先取带尺寸的句子：结论里常常只写「较前增大」，尺寸在检查所见里。
  return matched.find((s) => /(\d+(?:\.\d+)?)\s*(?:[×xX*]\s*\d+(?:\.\d+)?)?\s*(?:mm|cm|毫米|厘米)/i.test(s)) ?? matched[0];
}

function extractSize(text: string): number | undefined {
  const match = text.match(/(\d+(?:\.\d+)?)\s*(?:[×xX*]\s*(\d+(?:\.\d+)?))?\s*(mm|cm|毫米|厘米)/i);
  if (!match) return undefined;
  const unit = match[3].toLowerCase();
  const factor = unit === 'cm' || unit === '厘米' ? 10 : 1;
  const values = [match[1], match[2]].filter(Boolean).map((v) => Number(v) * factor);
  if (!values.length || values.some((v) => !Number.isFinite(v))) return undefined;
  return Math.round(Math.max(...values) * 10) / 10;
}

function sizeText(size?: number): string | undefined {
  return size === undefined ? undefined : `${size} mm`;
}

/**
 * 对比同一检查类型 + 部位的前后两份报告，提取主要发现的变化。
 * 只比较报告文字里明确写出的内容，不推断影像。
 */
export function compareStudy(current: ExamReport, previous: ExamReport | null): StudyChange[] {
  if (!current.study) return [];
  const curText = `${current.study.impression}\n${current.study.findings}`;
  const prevText = previous?.study ? `${previous.study.impression}\n${previous.study.findings}` : '';
  const curPositive = positiveText(curText);
  const prevPositive = positiveText(prevText);
  const changes: StudyChange[] = [];

  for (const token of FINDING_TOKENS) {
    const inCurrent = token.re.test(curPositive);
    const inPrevious = token.re.test(prevPositive);
    if (!inCurrent && !inPrevious) continue;

    const curSentence = sentenceFor(curText, token.re);
    const prevSentence = sentenceFor(prevText, token.re);
    const curSize = curSentence ? extractSize(curSentence) : undefined;
    const prevSize = prevSentence ? extractSize(prevSentence) : undefined;

    if (inCurrent && !inPrevious) {
      changes.push({
        label: token.label,
        trend: 'new',
        note: '本次新出现',
        current: curSentence,
        currentSize: curSize,
      });
    } else if (!inCurrent && inPrevious) {
      changes.push({
        label: token.label,
        trend: 'resolved',
        note: '本次未再提及',
        previous: prevSentence,
        previousSize: prevSize,
      });
    } else if (curSize !== undefined && prevSize !== undefined) {
      const diff = curSize - prevSize;
      if (Math.abs(diff) < 1) {
        changes.push({
          label: token.label,
          trend: 'stable',
          note: '大小基本稳定',
          previous: prevSentence,
          current: curSentence,
          previousSize: prevSize,
          currentSize: curSize,
        });
      } else {
        changes.push({
          label: token.label,
          trend: diff > 0 ? 'bigger' : 'smaller',
          note: diff > 0 ? '较上次增大' : '较上次缩小',
          previous: prevSentence,
          current: curSentence,
          previousSize: prevSize,
          currentSize: curSize,
        });
      }
    } else {
      const changed = clean(prevSentence ?? '') !== clean(curSentence ?? '');
      changes.push({
        label: token.label,
        trend: changed ? 'changed' : 'same',
        note: changed ? '描述有变化' : '与上次一致',
        previous: prevSentence,
        current: curSentence,
        previousSize: prevSize,
        currentSize: curSize,
      });
    }
  }

  if (!changes.length && previous?.study) {
    const before = clean(previous.study.impression);
    const after = clean(current.study.impression);
    if (before && after && before !== after) {
      changes.push({ label: '检查结论', trend: 'changed', note: '结论有调整', previous: before, current: after });
    }
  }

  return changes;
}

export function comparisonSummary(changes: StudyChange[], previous: ExamReport | null): string {
  if (!previous) return '这是该检查的首次记录；以后做同类检查时会自动生成前后对照。';
  if (!changes.length) return `与 ${dateShort(previous.date)} 的同类检查相比，主要结论基本一致。`;
  const parts = changes.slice(0, 5).map((c) => `${c.label}${c.note}`);
  return `与 ${dateShort(previous.date)} 的同类检查相比：${parts.join('；')}。`;
}

export type StudyStatus = 'normal' | 'followup' | 'attention' | 'unknown';

export interface StudyAnalysis {
  status: StudyStatus;
  statusLabel: string;
  headline: string;
  summary: string;
  changes: StudyChange[];
  comparisonSummary: string;
  points: Array<{ title: string; detail: string }>;
  followUps: string[];
  disclaimer: string;
}

export function analyzeStudy(report: ExamReport, previous: ExamReport | null): StudyAnalysis {
  const study = report.study;
  if (!study) {
    return {
      status: 'unknown',
      statusLabel: '待补充',
      headline: '还没有检查摘要',
      summary: '补充检查类型、部位和结论后，系统会生成检查解读与历年对照。',
      changes: [],
      comparisonSummary: '—',
      points: [],
      followUps: ['可以先识别附件中的检查结论，或手动填写检查所见与结论。'],
      disclaimer: '本页仅用于个人健康资料整理，不构成医学诊断。',
    };
  }

  const text = `${study.impression}\n${study.findings}\n${study.comparison ?? ''}`;
  const positive = positiveText(text);
  const changes = compareStudy(report, previous);

  let status: StudyStatus = 'unknown';
  if (
    /癌|恶性|转移|占位|肿块|TI-?RADS\s*[45]|BI-?RADS\s*[45]|Lung-?RADS\s*[45]|建议(?:进一步|活检|穿刺|手术|切除)|活检|手术|梗阻|重度|大量/.test(
      positive,
    )
  ) {
    status = 'attention';
  } else if (
    /结节|息肉|结石|结晶|囊肿|脂肪肝|钙化|随访|复查|TI-?RADS\s*3|BI-?RADS\s*3|Lung-?RADS\s*3|糜烂|溃疡|增厚|狭窄|积液|反流|斑块|肌瘤|增生|疝/.test(
      positive,
    )
  ) {
    status = 'followup';
  } else if (/未见(?:明显)?异常|未见明显|未见异常|正常|阴性/.test(text)) {
    status = 'normal';
  }

  const statusLabel = status === 'normal' ? '未见明显异常' : status === 'followup' ? '建议随访' : status === 'attention' ? '建议重点关注' : '待补充结论';

  const headline =
    status === 'normal'
      ? `${study.examName || studyLabel(study)}未见明显异常`
      : status === 'followup'
        ? `${study.examName || studyLabel(study)}有需要随访的发现`
        : status === 'attention'
          ? `${study.examName || studyLabel(study)}提示需要重点关注的发现`
          : `已记录${study.examName || studyLabel(study)}`;

  const impression = clean(study.impression) || clean(study.findings).slice(0, 120);
  const comparison = comparisonSummary(changes, previous);
  const summary = impression
    ? `报告结论：${impression.replace(/[。；;，,\s]+$/, '')}。${comparison}`
    : comparison;

  const prevText = previous?.study ? `${previous.study.impression}\n${previous.study.findings}` : '';
  const points = FINDING_TOKENS.filter((token) => token.re.test(positive))
    .slice(0, 4)
    .map((token) => {
      const prevSentence = prevText ? sentenceFor(prevText, token.re) : undefined;
      return {
        title: token.label,
        detail: buildFindingDetail(token, {
          sentence: sentenceFor(text, token.re),
          text,
          previous: prevSentence,
          previousSize: prevSentence ? extractSize(prevSentence) : undefined,
          previousDate: previous?.date,
        }),
      };
    });

  if (!points.length && status === 'normal') {
    points.push({
      title: '未见明显异常',
      detail: '本次报告没有描述需要特别关注的异常。仍建议按年龄、家族史和个人风险因素安排常规筛查。',
    });
  }

  const adviceMatches = text.match(/建议[^。；\n]{2,60}/g) ?? [];
  const followUps = adviceMatches.slice(0, 3).map((a) => clean(a));
  if (!followUps.length) {
    if (status === 'attention') {
      followUps.push('建议尽快带原始影像/内镜报告到相应专科复核，由医生结合症状和既往资料判断下一步检查。');
    } else if (status === 'followup') {
      followUps.push('按报告建议的时间复查同类检查；若出现疼痛、出血、发热、体重明显变化等新症状，提前就医。');
    } else {
      followUps.push('按年龄和风险因素安排下一次常规筛查；如有新症状，不必等到下次体检。');
    }
  }
  followUps.push('复查时尽量携带既往报告和影像原片，便于医生做同一部位的前后对比。');

  return {
    status,
    statusLabel,
    headline,
    summary,
    changes,
    comparisonSummary: comparison,
    points,
    followUps,
    disclaimer:
      '以上内容由本机规则引擎根据报告文字生成，只用于整理检查结论和提示复查，不是影像/病理诊断，也不能替代医生阅片。请以原始报告和专科医生意见为准。',
  };
}

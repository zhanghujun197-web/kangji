/**
 * 体检报告文字解析引擎：把 OCR 或 PDF 提取的原始文本转成结构化数据。
 * 逐行匹配"指标名 + 数值 + 单位 + 参考范围"，输出 ExamItem[]，
 * 同时识别体检日期与机构名。ALIASES 别名表让"血糖/GLU/葡萄糖"等
 * 不同写法都能归到同一个指标定义（catalog.ts 的 INDICATORS）。
 */
import { INDICATORS, normalizeValue, type IndicatorDef } from '../data/catalog';
import { isUrineOnlyReport } from './lab';
import type { Gender, ExamItem } from '../types';

interface AliasEntry {
  alias: string;
  lower: string;
  def: IndicatorDef;
}

const ALIASES: AliasEntry[] = INDICATORS.flatMap((def) =>
  def.aliases.map((alias) => ({ alias, lower: alias.toLowerCase(), def })),
).sort((a, b) => b.alias.length - a.alias.length);

const UNITS = [
  'mmol/L',
  'μmol/L',
  'umol/L',
  'U/L',
  'g/L',
  'g/dL',
  'mg/dL',
  'mg/L',
  '10⁹/L',
  '10^9/L',
  '10¹²/L',
  '10^12/L',
  'mIU/L',
  'ng/mL',
  'nmol/L',
  'mmHg',
  '次/分',
  '%',
  'cm',
  'kg',
  'kg/m²',
].sort((a, b) => b.length - a.length);

export interface ParsedReport {
  items: ExamItem[];
  date?: string;
  /** 从报告抬头/「体检机构」字段识别出的机构名称 */
  institution?: string;
  matchedLines: number;
  totalLines: number;
}

/** 明确的体检机构字段，优先级最高 */
const INSTITUTION_LABEL =
  /(?:体检机构|体检单位|体检中心|健康管理中心|检查机构|报告机构|医疗机构|检验机构|检验单位|检测机构|报告单位|送检机构|送检医院|申请医院|检验医院|机构名称|医院名称)\s*[:：]\s*(.+)$/;

/** 部分报告只写「单位名称」，可能是体检机构，也可能是受检人所在单位 */
const UNIT_LABEL = /(?:单位名称|受检单位)\s*[:：]\s*(.+)$/;

/** PDF 文字层常把表头重复拼接，如「单位名称:单位名称:单位名称: 成都京东方医院」 */
const INSTITUTION_PREFIX =
  /^(?:(?:单位名称|受检单位|体检机构|体检单位|体检中心|健康管理中心|检查机构|报告机构|医疗机构|检验机构|送检机构|机构名称|医院名称)\s*[:：]\s*)+/;

const INSTITUTION_KEYWORD =
  /(?:医院|分院|院区|体检中心|健康管理中心|健康管理部|健康医学部|体检部|体检科|门诊部|卫生院|社区卫生服务中心|疾病预防控制中心|医学检验(?:实验室|所)?|检验中心|诊所|保健院|美年大健康|美年好医生|爱康国宾|爱康君安|瑞慈体检|慈铭体检|平安好医)/;

/** 机构名通常以这些词结尾；报告抬头的欢迎语、说明文字不会以它们结尾 */
const INSTITUTION_SUFFIX =
  /(?:医院|分院|院区|体检中心|健康管理中心|健康管理部|健康医学部|体检部|体检科|门诊部|卫生院|社区卫生服务中心|疾病预防控制中心|医学检验实验室|医学检验所|检验中心|诊所|保健院|美年大健康|美年好医生|爱康国宾|爱康君安|瑞慈体检|慈铭体检|平安好医)(?:有限责任公司|有限公司)?(?:分公司)?(?:[（(][^（）()]{0,16}[）)])?$/;

/** 机构名里不会出现句读；出现这些标点说明是整句欢迎语/说明文字 */
const INSTITUTION_SENTENCE_PUNCT = /[！!。；;，,？?]/;

/** 「感谢您选择成都京东方医院健康管理中心进行体检」这类欢迎语里的机构名 */
const INSTITUTION_IN_SENTENCE =
  /(?:选择|莅临|前往|来到|到)\s*([一-龥A-Za-z0-9（）()·\-]{2,40}(?:医院|分院|院区|体检中心|健康管理中心|健康管理部|健康医学部|体检部|体检科|门诊部|卫生院|社区卫生服务中心|疾病预防控制中心|医学检验实验室|医学检验所|检验中心|诊所|保健院|美年大健康|美年好医生|爱康国宾|爱康君安|瑞慈体检|慈铭体检|平安好医)(?:有限责任公司|有限公司)?)/;

/** 去掉欢迎语里机构名前面的「感谢您选择」等修饰词 */
const INSTITUTION_NOISE =
  /^(?:(?:您好|感谢您|感谢|欢迎您|欢迎|选择|莅临|前往|来到|到|在|由|于|请|我们|我|您|的|了|进行|体检|本|此次|本次)\s*)+/;

/** 这些标签出现在机构名后面时，说明已经进入了下一项信息 */
const INSTITUTION_STOP =
  /(?:姓名|性别|年龄|出生日期|体检日期|检查日期|报告日期|送检日期|采样日期|科室|编号|条码|电话|地址|会员号|身份证)/;

const GENERIC_INSTITUTION =
  /^(?:医院|体检中心|健康管理中心|健康管理部|体检部|门诊部|医学检验实验室|检验中心)$/;

function isLikelyInstitution(value: string): boolean {
  if (value.length < 4 || value.length > 40) return false;
  if (INSTITUTION_SENTENCE_PUNCT.test(value)) return false;
  if (INSTITUTION_SUFFIX.test(value)) return true;
  // 连锁体检机构的工商全称，例如「成都美年大健康健康管理有限公司成都分公司」
  return INSTITUTION_KEYWORD.test(value) && /(?:有限责任公司|有限公司)?分公司$/.test(value);
}

/** 从整句欢迎语/说明文字里提取机构名 */
function findInstitutionInSentence(text: string): string | undefined {
  const match = text.match(INSTITUTION_IN_SENTENCE);
  if (!match) return undefined;
  const value = cleanInstitution(match[1]);
  if (value) return value;

  // 兜底：取句子里最长的、以机构后缀结尾的片段
  const candidates = text.match(
    /[一-龥A-Za-z0-9（）()·\-]{2,40}(?:医院|分院|院区|体检中心|健康管理中心|健康管理部|健康医学部|体检部|体检科|门诊部|卫生院|社区卫生服务中心|疾病预防控制中心|医学检验实验室|医学检验所|检验中心|诊所|保健院|美年大健康|美年好医生|爱康国宾|爱康君安|瑞慈体检|慈铭体检|平安好医)(?:有限责任公司|有限公司)?/g,
  );
  if (candidates) {
    for (const candidate of candidates.sort((a, b) => b.length - a.length)) {
      const cleaned = cleanInstitution(candidate.replace(INSTITUTION_NOISE, '').trim());
      if (cleaned) return cleaned;
    }
  }
  return undefined;
}

/**
 * 去掉机构名末尾的报告名/科室后缀：
 * 「成都京东方医院检验报告单」「成都京东方医院检验科」都只保留医院本身。
 */
function stripInstitutionTail(value: string): string {
  let s = value;
  s = s.replace(/(?:健康)?体检报告(?:单|书)?$/, '');
  s = s.replace(/报告单$/, '');
  s = s.replace(/(?:检验|检测|化验)(?:报告|报告单|单)$/, '');
  s = s.replace(/(医院)\s*(?:医学检验科|检验科|检验医学中心|检验中心|检验室)$/, '$1');
  s = s.replace(/(医院)\s*(?:检验|化验)$/, '$1');
  return s.trim();
}

/**
 * 清理已保存的机构名：旧版本可能把 PDF 表头重复拼接的字段一起写入，
 * 例如「单位名称:单位名称:单位名称: 成都京东方医院」。只去掉重复前缀，不改动正常名称。
 */
export function normalizeInstitutionName(value: string | undefined): string {
  const original = (value ?? '').trim();
  if (!original) return original;
  let s = original;
  for (let i = 0; i < 6; i += 1) {
    const next = s.replace(INSTITUTION_PREFIX, '').trim();
    if (next === s) break;
    s = next;
  }
  s = stripInstitutionTail(s);
  s = s.replace(/^[\s:：]+/, '').trim();
  if (!s) return original;
  if (isLikelyInstitution(s)) return s;

  // 旧版本可能把欢迎语整句写成了机构名，例如
  // 「您好！感谢您选择成都京东方医院健康管理中心进行体检，配合我们完」
  if (INSTITUTION_SENTENCE_PUNCT.test(s) || /(?:选择|欢迎|感谢|莅临)/.test(s)) {
    const embedded = findInstitutionInSentence(s);
    if (embedded) return embedded;
  }
  return s;
}

function cleanInstitution(raw: string): string | undefined {
  let s = raw.trim();
  // 去掉重复拼接的字段前缀（可能不止一层）
  for (let i = 0; i < 6; i += 1) {
    const next = s.replace(INSTITUTION_PREFIX, '').trim();
    if (next === s) break;
    s = next;
  }
  // 机构名常与姓名/日期/编号挤在同一行，截断到下一个字段标签
  s = s.split(INSTITUTION_STOP)[0];
  // 去掉表格列分隔、连续空格之后的内容
  s = s.replace(/[|｜].*$/, '');
  s = s.replace(/\s{2,}.*$/, '');
  // 去掉「（盖章）」这类标记，以及名称末尾的「体检报告」
  s = s.replace(/[（(](?:盖章|公章|体检章|骑缝章)[）)]/g, '');
  s = s.replace(/[（(]([^（）()]{0,20})[）)]$/, (m, inner: string) =>
    INSTITUTION_KEYWORD.test(inner) ? m : '',
  );
  s = s.replace(/^[\s:：*#·\-—]+/, '');
  s = s.replace(/[\s:：*#·\-—]+$/, '');
  // 检验报告抬头常见「成都京东方医院检验科」「成都京东方医院检验报告单」，
  // 机构名只保留医院本身。
  s = stripInstitutionTail(s);

  if (GENERIC_INSTITUTION.test(s)) return undefined;
  if (!isLikelyInstitution(s)) return undefined;
  return s;
}

/**
 * 体检机构通常出现在报告抬头，例如「体检机构：杭州市第一人民医院健康管理中心」，
 * 或者单独一行「XX市第一人民医院体检中心」。先找带标签的行，再回退到前几行里的机构名。
 */
function extractInstitution(lines: string[]): string | undefined {
  // 先找明确的「体检机构」等字段
  for (const line of lines) {
    const match = line.match(INSTITUTION_LABEL);
    if (match) {
      const value = cleanInstitution(match[1]);
      if (value) return value;
    }
  }

  // 再找「单位名称」：只有值看起来像医院/体检中心时才采用
  for (const line of lines) {
    const match = line.match(UNIT_LABEL);
    if (match) {
      const value = cleanInstitution(match[1]);
      if (value) return value;
    }
  }

  // 有些报告抬头是欢迎语：「感谢您选择成都京东方医院健康管理中心进行体检」
  for (const line of lines.slice(0, 15)) {
    if (!/(?:选择|欢迎|莅临|体检)/.test(line)) continue;
    const value = findInstitutionInSentence(line);
    if (value) return value;
  }

  for (const line of lines.slice(0, 12)) {
    // 含编号/电话/日期等长数字的行不是机构名
    if (/\d{3,}/.test(line)) continue;
    if (INSTITUTION_STOP.test(line)) continue;
    const value = cleanInstitution(line);
    if (value) return value;
  }

  return undefined;
}

/**
 * Some PDF generators (and a few copy/paste sources) emit Kangxi radicals or
 * compatibility ideographs instead of the normal characters — e.g. "⾼" for
 * "高", "⾎" for "血". NFKC maps those back to the unified forms so aliases match.
 */
function normalizeCompatChars(text: string): string {
  return text.replace(/[\u2E80-\u2FFF\uF900-\uFAFF]/g, (ch) => ch.normalize('NFKC'));
}

/**
 * 尿液分析项目行：尿蛋白、尿糖、尿胆原等。它们的名称里也含「葡萄糖」
 * 「白细胞」「胆红素」，如果不排除，会被当成血糖、血常规、肝功能指标。
 */
function isUrineTestLine(line: string): boolean {
  // 血尿酸是血液指标，不是尿常规项目
  if (/尿酸/.test(line) && !/尿液|尿常规|尿沉渣/.test(line)) return false;
  return (
    /尿(?:液|常规|沉渣|干化学|糖|蛋白|潜血|胆原|胆红素|比重|酸碱度|pH|酮体|亚硝酸盐|白细胞|红细胞|上皮细胞|管型|结晶|微量白蛋白)/.test(
      line,
    ) || /^\s*尿/.test(line)
  );
}

/** 尿常规小节的开始/结束标题，用于体检报告里的尿液检查段落 */
const URINE_SECTION_START = /^(?:尿常规|尿液分析|尿沉渣|尿干化学|尿液检查)/;
const SECTION_RESET =
  /^(?:一般检查|体格检查|内科|外科|眼科|耳鼻喉科?|口腔科?|血常规|肝功能|肾功能|血脂|血糖|空腹血糖|糖化血红蛋白|甲状腺|电解质|心肌酶|凝血|生化|血生化|肿瘤标志物|心电图|超声|彩超|CT|MRI|X线|胸片|骨密度)/;

function findUnit(line: string): string | undefined {
  for (const u of UNITS) {
    if (line.toLowerCase().includes(u.toLowerCase())) return u;
  }
  return undefined;
}

function findRef(line: string): { low?: number; high?: number } {
  const range = line.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|~|～|至|到)\s*(\d+(?:\.\d+)?)/);
  if (range) return { low: Number(range[1]), high: Number(range[2]) };
  const upper = line.match(/(?:<|＜|≤|低于)\s*(\d+(?:\.\d+)?)/);
  if (upper) return { high: Number(upper[1]) };
  const lower = line.match(/(?:>|＞|≥|高于)\s*(\d+(?:\.\d+)?)/);
  if (lower) return { low: Number(lower[1]) };
  return {};
}

interface AliasMatch {
  entry: AliasEntry;
  start: number;
  end: number;
}

/**
 * Find every indicator name on a line, longest alias first. Reports exported
 * from hospital systems often put several results on one visual row (e.g.
 * "身高 172 cm 体重 68 kg"), so a line can contain more than one indicator.
 */
function findAliases(line: string): AliasMatch[] {
  const lower = line.toLowerCase();
  const matches: AliasMatch[] = [];
  const taken: Array<[number, number]> = [];

  for (const entry of ALIASES) {
    if (entry.lower.length <= 1 && /^[a-z]$/.test(entry.lower)) continue;
    let from = 0;
    while (from < lower.length) {
      const idx = lower.indexOf(entry.lower, from);
      if (idx < 0) break;
      const end = idx + entry.lower.length;
      // 只接受「独立出现」的指标名：紧邻的汉字说明这是更长的词，
      // 例如「平均血红蛋白浓度」不是血红蛋白、「血小板压积」不是血小板、
      // 「体重指数位于 24~27.9」是结论描述而不是本次检测值。
      const before = idx > 0 ? lower[idx - 1] : '';
      const after = end < lower.length ? lower[end] : '';
      if (/[\u4e00-\u9fa5]/.test(before) || /[\u4e00-\u9fa5]/.test(after)) {
        from = idx + 1;
        continue;
      }
      if (!taken.some(([s, e]) => idx < e && end > s)) {
        matches.push({ entry, start: idx, end });
        taken.push([idx, end]);
      }
      from = idx + 1;
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

/** 从化验单/体检报告的文字中提取指标 */
export function parseReportText(rawText: string, gender: Gender = 'male'): ParsedReport {
  const text = normalizeCompatChars(rawText);
  const items: ExamItem[] = [];
  const seen = new Set<string>();
  const lines = text
    .replace(/　/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let date: string | undefined;
  // Prefer a date explicitly labelled as the exam/report date — reports often
  // also contain a birth date, which must not become the report date.
  const datePattern = '(20\\d{2})\\s*[-年/.]\\s*(\\d{1,2})\\s*[-月/.]\\s*(\\d{1,2})';
  const dateMatch =
    text.match(new RegExp(`(?:体检|检查|检测|报告|采样|送检|接收|出具)日期[^\\d]{0,10}${datePattern}`)) ??
    text.match(new RegExp(datePattern));
  if (dateMatch) {
    date = `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`;
  }

  let matched = 0;
  /** 追加一个来自报告的指标；已存在时不重复写入 */
  const addItem = (code: string, value: number): boolean => {
    if (seen.has(code)) return false;
    const item = makeItem(code, value, gender);
    if (!item) return false;
    items.push(item);
    seen.add(code);
    matched += 1;
    return true;
  };

  // 单独的尿液分析报告：只归档机构、日期和检验类别，不把尿检项目
  // 误当成血液指标（例如把尿葡萄糖读成空腹血糖）。
  const urineOnly = isUrineOnlyReport(text);
  let urineSection = false;

  for (const line of lines) {
    if (urineOnly) continue;
    const trimmed = line.trim();
    if (URINE_SECTION_START.test(trimmed)) {
      urineSection = true;
      continue;
    }
    if (SECTION_RESET.test(trimmed)) urineSection = false;
    if (urineSection || isUrineTestLine(line)) continue;

    // 「血压 120/80 mmHg」「BP：118/76」「收缩压/舒张压 130/85」这类成对写法
    const bp = line.match(
      /(?:收缩压\s*[/／]\s*舒张压|血压|BP)\s*(?:[（(][^）)]{0,12}[）)])?\s*[:：]?\s*(\d{2,3})\s*[/／]\s*(\d{2,3})/i,
    );
    if (bp) {
      const sbp = Number(bp[1]);
      const dbp = Number(bp[2]);
      if (sbp >= 60 && sbp <= 260 && dbp >= 30 && dbp <= 160 && sbp > dbp) {
        addItem('sbp', sbp);
        addItem('dbp', dbp);
      }
    }

    const matches = findAliases(line);
    for (let m = 0; m < matches.length; m++) {
      const hit = matches[m];
      if (seen.has(hit.entry.def.code)) continue;

      // Only look between this name and the next indicator name, otherwise a
      // result from the neighbouring column would be read as this one's value.
      const segmentEnd = matches[m + 1]?.start ?? line.length;
      const segment = line.slice(hit.end, segmentEnd);
      // 名称/代号后出现的第一个数字通常是检测结果
      const numbers = Array.from(segment.matchAll(/[-+]?\d+(?:\.\d+)?/g));
      if (!numbers.length) continue;
      const def = hit.entry.def;
      const catalogRef = def.ref(gender);
      let valueMatch = numbers[0];
      let raw = Number(valueMatch[0]);
      // OCR 偶尔把「↑」或列标记识别成 1（如「血小板计数 1 184 100--300」），
      // 若首个数值明显低于参考下限、而后续数值正好落在参考范围内，取后者。
      if (
        catalogRef.low !== undefined &&
        catalogRef.high !== undefined &&
        raw < catalogRef.low * 0.2
      ) {
        const alt = numbers
          .slice(1)
          .find((n) => {
            const v = Number(n[0]);
            return v >= catalogRef.low! * 0.8 && v <= catalogRef.high! * 1.2;
          });
        if (alt) {
          valueMatch = alt;
          raw = Number(alt[0]);
        }
      }
      if (!Number.isFinite(raw)) continue;
      if (Math.abs(raw) > 100000) continue;

      const unit = findUnit(segment) ?? def.unit;
      const value = normalizeValue(def, raw, unit);
      const rest = segment.slice((valueMatch.index ?? 0) + valueMatch[0].length);
      const ref = findRef(rest);

      items.push({
        code: def.code,
        name: def.name,
        value: Math.round(value * 10000) / 10000,
        unit: def.unit,
        refLow: ref.low ?? catalogRef.low,
        refHigh: ref.high ?? catalogRef.high,
      });
      seen.add(def.code);
      matched += 1;
    }
  }

  // 报告有身高、体重但没写 BMI 时，按同一份报告的数值补算
  const height = items.find((i) => i.code === 'height')?.value;
  const weight = items.find((i) => i.code === 'weight')?.value;
  if (height && weight && height >= 80 && height <= 250 && weight >= 20 && weight <= 300) {
    const bmi = weight / Math.pow(height / 100, 2);
    if (bmi >= 8 && bmi <= 80) addItem('bmi', Math.round(bmi * 10) / 10);
  }

  return {
    items,
    date,
    institution: extractInstitution(lines),
    matchedLines: matched,
    totalLines: lines.length,
  };
}

export function makeItem(code: string, value: number, gender: Gender): ExamItem | null {
  const def = INDICATORS.find((d) => d.code === code);
  if (!def) return null;
  const ref = def.ref(gender);
  return {
    code: def.code,
    name: def.name,
    value,
    unit: def.unit,
    refLow: ref.low,
    refHigh: ref.high,
  };
}

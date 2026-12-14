/**
 * 慢病风险评估器：综合"最近一次体检指标 + 问卷生活方式"逐项判定风险，
 * 覆盖代谢（血糖/血脂/尿酸）、心血管（血压/BMI）、肝肾、贫血、甲状腺等方向。
 * 输出 findings（风险项，按等级扣分）与 protective（保护因素），
 * 总分映射为低/中/高风险。结果供 RiskPage 展示、干预计划生成使用。
 */
import { INDICATOR_MAP, formatValue, itemStatus } from '../data/catalog';
import { ageFromBirth, arr, num, str } from '../data/questionnaire';
import type {
  ExamItem,
  ExamReport,
  Profile,
  RiskAssessment,
  RiskDataSource,
  RiskFinding,
  RiskLevel,
} from '../types';
import { dateShort } from './format';
import { enrichReport, getLatestReport, hasQuestionnaire, scoreLifestyle, scoreMind } from './scoring';

const LEVEL_POINTS: Record<RiskLevel, number> = { low: 5, medium: 12, high: 22 };

function levelLabel(level: RiskLevel): string {
  return level === 'high' ? '高风险' : level === 'medium' ? '中风险' : '低风险';
}

export function riskLevelLabel(level: RiskLevel): string {
  return levelLabel(level);
}

/** 关键指标的粗略生理范围：超出按录入异常处理，不参与评估并记录，防止异常数据影响判定 */
const PHYSIOLOGIC_LIMITS: Record<string, [number, number]> = {
  bmi: [10, 60],
  sbp: [60, 260],
  dbp: [30, 160],
  fpg: [1.5, 40],
  hba1c: [3, 20],
  tc: [1, 20],
  tg: [0.2, 30],
  ldl: [0.3, 15],
  hdl: [0.1, 5],
  alt: [1, 2000],
  ast: [1, 2000],
  creatinine: [10, 2000],
  uricAcid: [80, 2000],
};

interface RiskSourceInfo {
  items: Map<string, ExamItem>;
  mode: RiskDataSource['mode'];
  primaryDate?: string;
  usedDates: string[];
  backfilled: RiskDataSource['backfilled'];
  excluded: RiskDataSource['excluded'];
  issues: string[];
}

function plausibleValue(item: ExamItem): boolean {
  const limit = PHYSIOLOGIC_LIMITS[item.code];
  return !limit || (item.value >= limit[0] && item.value <= limit[1]);
}

/**
 * 数据源选择与完整性校验：
 * 1. 按日期由近及远排序，最新一份含可量化指标的报告为主数据源；
 * 2. 主数据源缺失的指标从历史报告逐份补齐，每个指标取其最近一次记录值；
 * 3. 每个取用值做生理范围校验，剔除报告与异常值都记录在案。
 */
function selectRiskItems(reports: ExamReport[], profile: Profile | null): RiskSourceInfo {
  const excluded: RiskDataSource['excluded'] = [];
  const ordered = [...reports]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((report) => {
      if (!report.date) {
        excluded.push({ date: '未知日期', reason: '缺少检查日期字段' });
        return false;
      }
      if (!report.items.length) {
        excluded.push({ date: report.date, reason: '无可量化指标条目，不参与指标评估' });
        return false;
      }
      return true;
    });

  const items = new Map<string, ExamItem>();
  const usedDates: string[] = [];
  const backfilled: RiskDataSource['backfilled'] = [];
  const issues: string[] = [];

  ordered.forEach((report, index) => {
    const enriched = enrichReport(report, profile, { profileFallback: index === 0 });
    const isPrimary = index === 0;
    const gained: Array<{ code: string; name: string }> = [];
    for (const [code, item] of enriched) {
      if (!isPrimary && items.has(code)) continue;
      if (!plausibleValue(item)) {
        issues.push(`${dateShort(report.date)} ${item.name} ${item.value} ${item.unit} 超出合理范围`);
        continue;
      }
      items.set(code, item);
      gained.push({ code, name: item.name });
    }
    if (!gained.length) return;
    usedDates.push(report.date);
    if (isPrimary) return;
    for (const g of gained) {
      backfilled.push({ code: g.code, name: INDICATOR_MAP[g.code]?.name ?? g.name, date: report.date });
    }
  });

  return {
    items,
    mode: items.size === 0 ? 'fallback' : backfilled.length ? 'merged' : 'latest',
    primaryDate: usedDates[0],
    usedDates,
    backfilled,
    excluded,
    issues,
  };
}

export function computeRisk(profile: Profile | null, reports: ExamReport[]): RiskAssessment {
  const latest = getLatestReport(reports);
  const sourceInfo = selectRiskItems(reports, profile);
  const items = sourceInfo.items;
  const gender = profile?.basic.gender ?? 'male';
  const age = ageFromBirth(profile?.basic.birthDate ?? '');
  const a = profile?.answers ?? {};
  const findings: RiskFinding[] = [];
  const protective: string[] = [];

  const v = (code: string): number | undefined => items.get(code)?.value;
  const ref = (code: string) => INDICATOR_MAP[code]?.ref(gender);
  // 指标都来自最近一次报告，在数值后面标出检测日期，避免和旧结果混淆。
  const examDate = latest?.date;
  const dateNote = examDate ? ` · ${examDate} 检测` : '';
  const valText = (code: string, value: number) => {
    const def = INDICATOR_MAP[code];
    const r = def?.ref(gender);
    const range =
      r && (r.low !== undefined || r.high !== undefined)
        ? `（参考 ${r.low !== undefined ? r.low : ''}${r.low !== undefined && r.high !== undefined ? '–' : ''}${r.high !== undefined ? r.high : ''}${r.low === undefined ? '以下' : r.high === undefined ? '以上' : ''}）`
        : '';
    return `${def?.name ?? code} ${formatValue(def, value)} ${def?.unit ?? ''}${range}${dateNote}`.trim();
  };
  const add = (f: Omit<RiskFinding, 'points'> & { points?: number }) => {
    findings.push({ ...f, points: f.points ?? LEVEL_POINTS[f.level] });
  };

  const bmi = v('bmi');
  const waist = v('waist');
  const sbp = v('sbp');
  const dbp = v('dbp');
  const fpg = v('fpg');
  const hba1c = v('hba1c');
  const tc = v('tc');
  const tg = v('tg');
  const ldl = v('ldl');
  const hdl = v('hdl');
  const ua = v('ua');
  const alt = v('alt');
  const ast = v('ast');
  const ggt = v('ggt');
  const creatinine = v('creatinine');
  const egfr = v('egfr');
  const hgb = v('hgb');
  const tsh = v('tsh');
  const vitd = v('vitd');
  const crp = v('crp');

  const waistCut = gender === 'male' ? 90 : 85;
  const hdlCut = gender === 'male' ? 1.04 : 1.3;

  // ---------- 体格 ----------
  if (bmi !== undefined) {
    if (bmi >= 28) {
      add({
        id: 'obesity',
        domain: '代谢健康',
        title: '肥胖',
        level: 'high',
        summary: `BMI ${bmi.toFixed(1)}，已达到肥胖标准，代谢与心血管负担明显增加。`,
        evidence: [valText('bmi', bmi), waist ? valText('waist', waist) : ''].filter(Boolean),
        advice: [
          '第一阶段以减重 5%–10% 为目标，每周减重 0.5–1 kg 为宜',
          '每周 150–300 分钟中等强度有氧运动，并配合每周 2 次抗阻训练',
          '减少精制碳水、油炸食品与含糖饮料，保证优质蛋白和蔬菜摄入',
          '建议在医生或营养师指导下制定减重方案，避免极端节食',
        ],
        followUp: '每 3 个月复测体重、腰围与代谢指标',
        points: 20,
      });
    } else if (bmi >= 24) {
      add({
        id: 'overweight',
        domain: '代谢健康',
        title: '超重',
        level: 'medium',
        summary: `BMI ${bmi.toFixed(1)}，处于超重范围，是血压、血脂、血糖异常的重要推手。`,
        evidence: [valText('bmi', bmi), waist ? valText('waist', waist) : ''].filter(Boolean),
        advice: [
          '以减重 3–5 kg 为近期目标，优先减少内脏脂肪',
          '主食粗细搭配，晚餐七分饱，减少含糖饮料与酒精',
          '每周至少 150 分钟中等强度运动，增加日常步数',
        ],
        followUp: '3 个月后复测体重与腰围',
        points: 12,
      });
    } else if (bmi < 18.5) {
      add({
        id: 'underweight',
        domain: '营养状态',
        title: '体重偏低',
        level: 'low',
        summary: `BMI ${bmi.toFixed(1)}，低于正常范围，需关注营养摄入与肌肉量。`,
        evidence: [valText('bmi', bmi)],
        advice: ['保证每日总热量与优质蛋白摄入', '结合抗阻训练增加肌肉量', '排查消化吸收不良、甲状腺功能亢进等原因'],
        followUp: '3–6 个月复测体重',
        points: 5,
      });
    } else {
      protective.push(`BMI ${bmi.toFixed(1)}，处于正常范围`);
    }
  }

  if (waist !== undefined) {
    const waistHigh = gender === 'male' ? waist >= 90 : waist >= 85;
    const waistWarn = gender === 'male' ? waist >= 85 : waist >= 80;
    if (waistHigh) {
      add({
        id: 'central-obesity',
        domain: '代谢健康',
        title: '腹型肥胖',
        level: 'medium',
        summary: `腰围 ${waist.toFixed(1)} cm，超过${gender === 'male' ? '男性 90' : '女性 85'} cm 的中心性肥胖标准。`,
        evidence: [valText('waist', waist), bmi ? valText('bmi', bmi) : ''].filter(Boolean),
        advice: ['优先减少内脏脂肪：控制总热量、减少酒精和精制糖', '每周 150 分钟以上有氧运动 + 核心与抗阻训练', '腰围是比体重更敏感的心血管风险指标，建议每月自测'],
        followUp: '每月测量腰围，3 个月评估变化',
        points: 10,
      });
    } else if (waistWarn) {
      add({
        id: 'waist-warn',
        domain: '代谢健康',
        title: '腰围接近超标',
        level: 'low',
        summary: `腰围 ${waist.toFixed(1)} cm，已接近中心性肥胖阈值，建议提前干预。`,
        evidence: [valText('waist', waist)],
        advice: ['减少久坐，每小时起身活动', '控制晚餐与夜宵，减少酒精摄入', '每周记录腰围变化'],
        followUp: '1–3 个月复测腰围',
        points: 4,
      });
    }
  }

  // ---------- 血压 ----------
  if (sbp !== undefined && dbp !== undefined) {
    const bpText = `血压 ${sbp}/${dbp} mmHg（参考 90–139/60–89）${dateNote}`;
    if (sbp >= 160 || dbp >= 100) {
      add({
        id: 'bp-high',
        domain: '心脑血管',
        title: '血压明显升高',
        level: 'high',
        summary: bpText + '，达到 2 级及以上高血压范围，需尽快就医评估。',
        evidence: [bpText],
        advice: [
          '尽快到心内科或全科就诊，明确诊断并评估是否需要药物治疗',
          '进行连续 7 天家庭血压监测（早晚各 1 次，静坐 5 分钟后测量）',
          '限盐＜5 g/天，控制体重，减少饮酒，保证睡眠，规律有氧运动',
          '如出现剧烈头痛、胸痛、视物模糊、肢体无力，请立即就医',
        ],
        followUp: '1–2 周内复诊，携带家庭血压记录',
        points: 24,
      });
    } else if (sbp >= 140 || dbp >= 90) {
      add({
        id: 'bp-elevated',
        domain: '心脑血管',
        title: '血压升高',
        level: 'medium',
        summary: bpText + '，达到高血压诊断阈值，建议复查确认。',
        evidence: [bpText],
        advice: [
          '连续 7 天家庭自测血压，排除白大衣高血压',
          '限盐、减重、增加蔬果和钾摄入、限制饮酒',
          '1 个月内复查，若仍≥140/90 请心内科评估',
        ],
        followUp: '1 个月内复查血压',
        points: 16,
      });
    } else if (sbp >= 130 || dbp >= 85) {
      add({
        id: 'bp-normal-high',
        domain: '心脑血管',
        title: '血压正常高值',
        level: 'low',
        summary: bpText + '，处于正常高值，是高血压的预警信号。',
        evidence: [bpText],
        advice: ['限盐＜5 g/天，增加蔬菜水果与低脂奶', '每周 150 分钟有氧运动，控制体重', '每 6–12 个月复查血压'],
        followUp: '6–12 个月复查',
        points: 6,
      });
    } else {
      protective.push(`血压 ${sbp}/${dbp} mmHg，处于正常范围`);
    }
  }

  // ---------- 血糖 ----------
  if (fpg !== undefined || hba1c !== undefined) {
    const ev = [fpg !== undefined ? valText('fpg', fpg) : '', hba1c !== undefined ? valText('hba1c', hba1c) : ''].filter(Boolean);
    if ((fpg !== undefined && fpg >= 7) || (hba1c !== undefined && hba1c >= 6.5)) {
      add({
        id: 'diabetes-risk',
        domain: '代谢健康',
        title: '血糖达到糖尿病诊断阈值',
        level: 'high',
        summary: '空腹血糖或糖化血红蛋白达到糖尿病诊断切点，需要进一步确诊与规范管理。',
        evidence: ev,
        advice: [
          '尽快到内分泌科复查空腹血糖、HbA1c，必要时进行 OGTT',
          '不要自行用药；确诊后按医嘱进行饮食、运动和药物治疗',
          '主食定量、粗细搭配，餐后步行 15–20 分钟，避免含糖饮料',
          '每年检查眼底、尿微量白蛋白、足部感觉',
        ],
        followUp: '2–4 周内内分泌科就诊',
        points: 24,
      });
    } else if ((fpg !== undefined && fpg >= 6.1) || (hba1c !== undefined && hba1c >= 5.7)) {
      add({
        id: 'prediabetes',
        domain: '代谢健康',
        title: '糖尿病前期风险',
        level: 'medium',
        summary: '血糖已高于理想范围但尚未达到糖尿病诊断标准，是逆转的关键窗口期。',
        evidence: ev,
        advice: [
          '减重 5%–7% 可显著降低进展为糖尿病的风险',
          '主食粗细搭配、控制总量，增加蔬菜和优质蛋白',
          '每周 150 分钟以上中等强度运动，餐后活动 10–15 分钟',
          '3–6 个月复查空腹血糖与 HbA1c',
        ],
        followUp: '3–6 个月复查血糖与 HbA1c',
        points: 15,
      });
    } else if (fpg !== undefined && fpg >= 5.6) {
      add({
        id: 'fpg-borderline',
        domain: '代谢健康',
        title: '空腹血糖偏高',
        level: 'low',
        summary: `空腹血糖 ${fpg.toFixed(2)} mmol/L，高于理想水平，建议提前干预。`,
        evidence: ev,
        advice: ['减少含糖饮料、甜点和精制主食', '增加膳食纤维与规律运动', '每年复查空腹血糖'],
        followUp: '6–12 个月复查',
        points: 6,
      });
    } else {
      protective.push('血糖水平处于正常范围');
    }
  }

  // ---------- 血脂 ----------
  const lipidAbnormal: string[] = [];
  if (ldl !== undefined && ldl > 3.4) lipidAbnormal.push(valText('ldl', ldl));
  if (tg !== undefined && tg > 1.7) lipidAbnormal.push(valText('tg', tg));
  if (tc !== undefined && tc > 5.2) lipidAbnormal.push(valText('tc', tc));
  if (hdl !== undefined && hdl < (gender === 'male' ? 1.0 : 1.2)) lipidAbnormal.push(valText('hdl', hdl));
  if (lipidAbnormal.length) {
    const severe = (ldl !== undefined && ldl >= 4.9) || (tg !== undefined && tg >= 5.6);
    const level: RiskLevel = severe ? 'high' : lipidAbnormal.length >= 2 || (ldl !== undefined && ldl > 3.4) ? 'medium' : 'low';
    add({
      id: 'dyslipidemia',
      domain: '心脑血管',
      title: severe ? '血脂明显异常' : lipidAbnormal.length >= 2 ? '混合型血脂异常' : '血脂异常',
      level,
      summary: `${lipidAbnormal.length} 项血脂指标超出参考范围，与动脉粥样硬化风险相关。`,
      evidence: lipidAbnormal,
      advice: [
        '减少动物油、肥肉、油炸食品、糕点与反式脂肪',
        '每周 2 次深海鱼，增加燕麦、豆类、蔬果等可溶性膳食纤维',
        '规律有氧运动，减重 5%–10%，限制酒精',
        severe ? '请心内科医生评估整体心血管风险及是否需要他汀类药物治疗' : '3–6 个月后复查血脂四项，若持续异常请医生评估',
      ],
      followUp: '3–6 个月复查血脂四项',
      points: severe ? 22 : level === 'medium' ? 14 : 7,
    });
  } else if (ldl !== undefined || tg !== undefined) {
    protective.push('血脂指标处于参考范围');
  }

  // ---------- 代谢综合征 ----------
  const msCriteria: string[] = [];
  if (waist !== undefined && waist >= waistCut) msCriteria.push(`腹型肥胖（腰围 ${waist.toFixed(1)} cm）`);
  if (tg !== undefined && tg >= 1.7) msCriteria.push(`甘油三酯升高（${tg.toFixed(2)} mmol/L）`);
  if (hdl !== undefined && hdl < hdlCut) msCriteria.push(`HDL-C 偏低（${hdl.toFixed(2)} mmol/L）`);
  if ((sbp !== undefined && sbp >= 130) || (dbp !== undefined && dbp >= 85)) msCriteria.push(`血压≥130/85 mmHg（${sbp ?? '—'}/${dbp ?? '—'}）`);
  if (fpg !== undefined && fpg >= 5.6) msCriteria.push(`空腹血糖≥5.6 mmol/L（${fpg.toFixed(2)}）`);
  if (msCriteria.length >= 3) {
    add({
      id: 'metabolic-syndrome',
      domain: '代谢健康',
      title: '代谢综合征',
      level: 'high',
      summary: `已满足 ${msCriteria.length} 项代谢综合征诊断标准，心脑血管与糖尿病风险显著升高。`,
      evidence: msCriteria.map((m) => `${m}${dateNote}`),
      advice: [
        '以生活方式干预为核心：减重、增加运动、改善饮食结构',
        '在医生指导下综合管理血压、血脂、血糖和尿酸',
        '建议进行腹部超声、颈动脉超声等靶器官评估',
      ],
      followUp: '1–3 个月内到内分泌科/心内科综合评估',
      points: 18,
    });
  } else if (msCriteria.length === 2) {
    add({
      id: 'metabolic-syndrome-risk',
      domain: '代谢健康',
      title: '代谢综合征风险',
      level: 'low',
      summary: '已满足 2 项代谢异常标准，再出现 1 项即达到代谢综合征诊断。',
      evidence: msCriteria.map((m) => `${m}${dateNote}`),
      advice: ['针对已有异常逐项改善，优先减重与增加运动', '每 6–12 个月复查代谢指标'],
      followUp: '6–12 个月复查',
      points: 6,
    });
  }

  // ---------- 肝脏 ----------
  const altHigh = alt !== undefined && alt > (ref('alt')?.high ?? 40);
  const astHigh = ast !== undefined && ast > (ref('ast')?.high ?? 40);
  const ggtHigh = ggt !== undefined && ggt > (ref('ggt')?.high ?? 60);
  const severeLiver = (alt !== undefined && alt > (ref('alt')?.high ?? 40) * 2) || (ast !== undefined && ast > (ref('ast')?.high ?? 40) * 2);
  const fattyRisk = (bmi !== undefined && bmi >= 24) && (altHigh || ggtHigh || (tg !== undefined && tg >= 1.7));
  let liverFindingAdded = false;
  if (fattyRisk) {
    add({
      id: 'fatty-liver',
      domain: '肝脏健康',
      title: '脂肪肝 / 肝脏代谢风险',
      level: severeLiver ? 'high' : 'medium',
      summary: '超重合并肝酶或甘油三酯异常，提示脂肪肝及肝脏代谢负担的可能。',
      evidence: [
        bmi !== undefined ? valText('bmi', bmi) : '',
        altHigh && alt !== undefined ? valText('alt', alt) : '',
        ggtHigh && ggt !== undefined ? valText('ggt', ggt) : '',
        tg !== undefined && tg >= 1.7 ? valText('tg', tg) : '',
      ].filter(Boolean),
      advice: [
        '建议进行肝脏超声检查，明确脂肪肝程度',
        '减重 5%–10% 是改善脂肪肝最有效的方式',
        '严格限制酒精，避免高果糖饮料与高脂饮食',
        '避免自行服用保健品或不明成分药物，必要时肝病科就诊',
      ],
      followUp: '3 个月复查肝功能与腹部超声',
      points: severeLiver ? 16 : 10,
    });
    liverFindingAdded = true;
  }
  if ((altHigh || astHigh || ggtHigh) && (!liverFindingAdded || severeLiver)) {
    add({
      id: 'liver-enzyme',
      domain: '肝脏健康',
      title: '肝功能指标异常',
      level: severeLiver ? 'high' : 'medium',
      summary: '肝酶高于参考范围，需要排查脂肪肝、酒精、药物或其他肝损伤因素。',
      evidence: [
        altHigh && alt !== undefined ? valText('alt', alt) : '',
        astHigh && ast !== undefined ? valText('ast', ast) : '',
        ggtHigh && ggt !== undefined ? valText('ggt', ggt) : '',
      ].filter(Boolean),
      advice: [
        '暂停饮酒，避免不必要的药物和保健品',
        '1–3 个月复查肝功能；若持续异常，建议消化/肝病科就诊',
        '完善乙肝、丙肝、腹部超声等病因筛查',
      ],
      followUp: '1–3 个月复查肝功能',
      points: severeLiver ? 15 : 8,
    });
  } else if (alt !== undefined && !liverFindingAdded) {
    protective.push('谷丙转氨酶处于正常范围');
  }

  // ---------- 尿酸 ----------
  if (ua !== undefined) {
    const highCut = gender === 'male' ? 428 : 357;
    const severeCut = gender === 'male' ? 540 : 480;
    if (ua > severeCut) {
      add({
        id: 'hyperuricemia-high',
        domain: '代谢健康',
        title: '高尿酸血症（明显升高）',
        level: 'high',
        summary: `血尿酸 ${ua.toFixed(0)} μmol/L，明显高于参考上限，痛风与肾结石风险增加。`,
        evidence: [valText('ua', ua)],
        advice: [
          '每天饮水 2000 ml 以上，避免含糖饮料与果汁',
          '限制动物内脏、浓肉汤、贝类等高嘌呤食物，严格限酒（尤其啤酒）',
          '控制体重，但避免快速减重诱发痛风发作',
          '如出现关节红肿热痛，及时就医；请医生评估是否需要降尿酸药物',
        ],
        followUp: '1–3 个月复查血尿酸',
        points: 18,
      });
    } else if (ua > highCut) {
      add({
        id: 'hyperuricemia',
        domain: '代谢健康',
        title: '高尿酸血症',
        level: 'medium',
        summary: `血尿酸 ${ua.toFixed(0)} μmol/L，高于参考上限，需生活方式干预。`,
        evidence: [valText('ua', ua)],
        advice: ['多饮水，限制高嘌呤食物与酒精', '减少含糖饮料和果糖摄入', '控制体重，规律运动', '3–6 个月复查血尿酸'],
        followUp: '3–6 个月复查血尿酸',
        points: 12,
      });
    } else if (ua > (gender === 'male' ? 380 : 320)) {
      add({
        id: 'ua-borderline',
        domain: '代谢健康',
        title: '尿酸偏高',
        level: 'low',
        summary: '血尿酸接近参考上限，建议提前注意饮食与饮水习惯。',
        evidence: [valText('ua', ua)],
        advice: ['保持充足饮水，减少啤酒、海鲜与内脏摄入', '每年复查血尿酸'],
        followUp: '6–12 个月复查',
        points: 4,
      });
    } else {
      protective.push('血尿酸处于正常范围');
    }
  }

  // ---------- 肾脏 ----------
  if (egfr !== undefined || creatinine !== undefined) {
    const creatHigh = creatinine !== undefined && creatinine > (ref('creatinine')?.high ?? 97);
    if (egfr !== undefined && egfr < 60) {
      add({
        id: 'ckd',
        domain: '肾脏健康',
        title: '肾功能下降',
        level: 'high',
        summary: `eGFR ${egfr.toFixed(0)} mL/min/1.73m²，低于 60，提示肾功能受损，需要专科评估。`,
        evidence: [valText('egfr', egfr), creatinine !== undefined ? valText('creatinine', creatinine) : ''].filter(Boolean),
        advice: [
          '尽快到肾内科就诊，完善尿常规、尿微量白蛋白、肾脏超声',
          '严格控制血压和血糖，避免肾毒性药物（如非甾体抗炎药）',
          '根据医生建议调整蛋白质摄入与饮水量',
        ],
        followUp: '1 个月内肾内科就诊',
        points: 22,
      });
    } else if (egfr !== undefined && egfr < 90) {
      add({
        id: 'egfr-mild',
        domain: '肾脏健康',
        title: 'eGFR 轻度下降',
        level: 'medium',
        summary: `eGFR ${egfr.toFixed(0)} mL/min/1.73m²，轻度低于理想值，需结合年龄与尿检判断。`,
        evidence: [valText('egfr', egfr), creatHigh && creatinine !== undefined ? valText('creatinine', creatinine) : ''].filter(Boolean),
        advice: ['复查肾功能与尿常规，必要时做尿微量白蛋白', '控制血压、血糖，避免脱水与肾毒性药物', '6–12 个月复查 eGFR'],
        followUp: '6–12 个月复查肾功能',
        points: 9,
      });
    } else if (creatHigh) {
      add({
        id: 'creatinine-high',
        domain: '肾脏健康',
        title: '肌酐偏高',
        level: 'medium',
        summary: '血肌酐高于参考范围，建议结合 eGFR 与尿检进一步评估。',
        evidence: [creatinine !== undefined ? valText('creatinine', creatinine) : ''],
        advice: ['复查肾功能，避免剧烈运动后立即抽血', '保证饮水，避免肾毒性药物', '必要时肾内科就诊'],
        followUp: '1–3 个月复查肾功能',
        points: 8,
      });
    } else {
      protective.push('肾功能指标处于正常范围');
    }
  }

  // ---------- 血常规 ----------
  if (hgb !== undefined) {
    const lowCut = gender === 'male' ? 130 : 115;
    if (hgb < lowCut) {
      const severe = gender === 'male' ? hgb < 100 : hgb < 90;
      add({
        id: 'anemia',
        domain: '血液健康',
        title: '血红蛋白偏低（贫血可能）',
        level: severe ? 'high' : 'medium',
        summary: `血红蛋白 ${hgb.toFixed(0)} g/L，低于参考下限，需要明确贫血原因。`,
        evidence: [valText('hgb', hgb)],
        advice: [
          '完善血常规、铁蛋白、叶酸、维生素 B12 检查',
          '增加富含铁的食物（红肉、动物血、深绿色蔬菜），搭配维生素 C 促进吸收',
          '如存在黑便、月经过多、体重下降，需排查失血原因',
          severe ? '尽快到医院就诊，必要时输血或进一步检查' : '1–3 个月复查血常规',
        ],
        followUp: severe ? '尽快就医' : '1–3 个月复查血常规',
        points: severe ? 18 : 10,
      });
    } else {
      protective.push('血红蛋白处于正常范围');
    }
  }

  // ---------- 甲状腺 / 维生素D / 炎症 ----------
  if (tsh !== undefined) {
    const r = ref('tsh');
    if (r && (tsh < (r.low ?? 0.27) || tsh > (r.high ?? 4.2))) {
      const severe = tsh > 10 || tsh < 0.1;
      add({
        id: 'thyroid',
        domain: '内分泌',
        title: '甲状腺功能指标异常',
        level: severe ? 'high' : 'medium',
        summary: `TSH ${tsh.toFixed(2)} mIU/L，超出参考范围，需结合 FT3/FT4 判断。`,
        evidence: [valText('tsh', tsh)],
        advice: ['复查 TSH、FT3、FT4 及甲状腺抗体', '如伴心悸、怕冷、体重明显变化、乏力，请内分泌科就诊', '甲状腺结节建议结合超声评估'],
        followUp: '1–3 个月内复查甲状腺功能',
        points: severe ? 14 : 7,
      });
    }
  }
  if (vitd !== undefined && vitd < 75) {
    add({
      id: 'vitd-low',
      domain: '营养状态',
      title: vitd < 50 ? '维生素 D 缺乏' : '维生素 D 不足',
      level: vitd < 50 ? 'medium' : 'low',
      summary: `25-羟基维生素 D ${vitd.toFixed(0)} nmol/L，低于理想水平，影响骨骼与免疫健康。`,
      evidence: [valText('vitd', vitd)],
      advice: ['每周 2–3 次户外日照 15–20 分钟（避开正午暴晒）', '增加深海鱼、蛋黄、强化奶制品', '必要时在医生指导下补充维生素 D'],
      followUp: '3 个月后复查',
      points: vitd < 50 ? 7 : 3,
    });
  }
  if (crp !== undefined && crp > 3) {
    add({
      id: 'crp-high',
      domain: '炎症状态',
      title: '超敏 C 反应蛋白升高',
      level: crp > 10 ? 'medium' : 'low',
      summary: `hs-CRP ${crp.toFixed(2)} mg/L，提示存在低度炎症或近期感染。`,
      evidence: [valText('crp', crp)],
      advice: ['近期如有感染、创伤，建议康复后复查', '改善饮食、运动与睡眠，控制体重', '持续升高需排查慢性炎症或其他疾病'],
      followUp: '1–3 个月复查',
      points: crp > 10 ? 8 : 4,
    });
  }

  // ---------- 生活方式 ----------
  const lifestyle = scoreLifestyle(profile);
  const mind = scoreMind(profile);

  if (profile && hasQuestionnaire(profile)) {
    const smokeStatus = str(a, 'smokeStatus', 'never');
    if (smokeStatus === 'current') {
      const cigs = num(a, 'cigsPerDay', 10);
      const years = num(a, 'smokeYears', 0);
      const packYears = (cigs / 20) * years;
      const level: RiskLevel = packYears >= 10 || cigs >= 20 ? 'high' : 'medium';
      add({
        id: 'smoking',
        domain: '生活方式',
        title: '吸烟',
        level,
        summary: `目前吸烟 ${cigs} 支/天，累计约 ${packYears.toFixed(1)} 包年。吸烟是心脑血管疾病和多种肿瘤的重大可干预危险因素。`,
        evidence: [`吸烟 ${cigs} 支/天 × ${years} 年`, `二手烟：${str(a, 'secondhand', 'none') === 'often' ? '经常接触' : str(a, 'secondhand', 'none') === 'some' ? '偶尔接触' : '基本没有'}`],
        advice: [
          '设定明确戒烟日，一次性戒断通常比逐步减量更有效',
          '可到戒烟门诊评估，使用尼古丁替代或处方药物提高成功率',
          '识别并避开触发场景（饮酒、咖啡、饭后、压力），准备替代行为',
          '告知家人朋友获得支持；复吸不等于失败，尽快重新开始',
        ],
        followUp: '戒烟后 1 个月、3 个月复诊评估',
        points: level === 'high' ? 20 : 14,
      });
    } else if (smokeStatus === 'former') {
      protective.push('已戒烟，心血管风险将持续下降');
      if (num(a, 'quitYears', 0) < 1) {
        add({
          id: 'recent-quit',
          domain: '生活方式',
          title: '近期戒烟，注意防复吸',
          level: 'low',
          summary: '戒烟 1 年内复吸风险较高，建议持续巩固。',
          evidence: [`已戒烟 ${num(a, 'quitYears', 0)} 年`],
          advice: ['识别高危情境，提前准备应对策略', '保持规律运动与社交支持', '如出现强烈烟瘾，可咨询戒烟门诊'],
          followUp: '戒烟 1 年时评估',
          points: 3,
        });
      }
    } else {
      protective.push('不吸烟');
    }

    const auditC = lifestyle?.auditC ?? 0;
    if (auditC >= (gender === 'male' ? 4 : 3)) {
      const level: RiskLevel = auditC >= 7 ? 'high' : 'medium';
      add({
        id: 'alcohol',
        domain: '生活方式',
        title: '饮酒风险偏高',
        level,
        summary: `AUDIT-C 评分 ${auditC} 分，饮酒量与频率可能对肝脏、血压和代谢造成负担。`,
        evidence: [`饮酒频率：${['从不', '每月≤1 次', '每月 2–4 次', '每周 2–3 次', '每周≥4 次'][num(a, 'drinkFreq', 0)] ?? '—'}`, `单次饮用量：${num(a, 'drinksPerDay', 0)} 标准杯`],
        advice: [
          '如饮酒，建议男性每日≤2 标准杯、女性≤1 标准杯，每周至少 3 天不饮酒',
          '避免空腹饮酒与暴饮，饮酒时多喝水',
          level === 'high' ? '建议到戒酒门诊或心理科评估，获得专业支持' : '记录饮酒日记，逐步减少饮酒频率',
          '以无糖茶、气泡水替代酒精饮品',
        ],
        followUp: '3 个月后重新评估 AUDIT-C',
        points: level === 'high' ? 16 : 9,
      });
    } else if (num(a, 'drinkFreq', 0) === 0) {
      protective.push('不饮酒');
    }

    const met = lifestyle?.met ?? 0;
    if (met < 600) {
      add({
        id: 'inactivity',
        domain: '生活方式',
        title: '运动量不足',
        level: 'medium',
        summary: `当前每周约 ${met} MET-min，低于推荐水平，心肺适能与代谢健康会受到影响。`,
        evidence: [`每周运动量约 ${met} MET-min（推荐≥600，理想 1500 以上）`, `久坐 ${num(a, 'sittingHours', 0)} 小时/天`],
        advice: [
          '从每天 10 分钟快走开始，逐步达到每周 150–300 分钟中等强度运动',
          '每周加入 2 次抗阻训练（深蹲、俯卧撑、弹力带等）',
          '每坐 1 小时起身活动 3–5 分钟，增加日常步数',
        ],
        followUp: '每 4 周记录运动量，逐步加量',
        points: 10,
      });
    } else if (met >= 1500) {
      protective.push(`运动量充足（约 ${met} MET-min/周）`);
    }
    if (num(a, 'sittingHours', 0) >= 10) {
      add({
        id: 'sedentary',
        domain: '生活方式',
        title: '久坐时间过长',
        level: 'low',
        summary: `每天久坐约 ${num(a, 'sittingHours', 0)} 小时，独立于运动量的代谢风险因素。`,
        evidence: [`久坐 ${num(a, 'sittingHours', 0)} 小时/天`],
        advice: ['设置每小时起身提醒，走动 3–5 分钟', '使用站立办公或步行会议', '通勤提前一站下车步行'],
        followUp: '每周记录久坐时长',
        points: 5,
      });
    }

    if (lifestyle && lifestyle.diet < 65) {
      add({
        id: 'diet-poor',
        domain: '生活方式',
        title: '饮食结构需要改善',
        level: lifestyle.diet < 50 ? 'medium' : 'low',
        summary: `饮食质量评分 ${lifestyle.diet} 分，蔬果、全谷物或优质蛋白摄入可能不足，或油炸/含糖食物偏多。`,
        evidence: [`蔬菜：${['几乎不吃', '每周1–2次', '每周3–4次', '每周5–6次', '几乎每天'][num(a, 'veg')] ?? '未填'}`, `油炸食品：${['几乎不吃', '每周1–2次', '每周3–4次', '每周5–6次', '几乎每天'][num(a, 'fried')] ?? '未填'}`, `含糖饮料/甜点：${['几乎不吃', '每周1–2次', '每周3–4次', '每周5–6次', '几乎每天'][num(a, 'sugary')] ?? '未填'}`],
        advice: [
          '采用“餐盘法”：一半蔬菜、四分之一优质蛋白、四分之一全谷物',
          '每天蔬菜 300–500 g、水果 200–350 g，主食中至少 1/3 为全谷物',
          '限制油炸、烧烤与含糖饮料，添加糖＜25 g/天，盐＜5 g/天',
        ],
        followUp: '每 2 周记录 3 天饮食，逐步替换而非极端节食',
        points: lifestyle.diet < 50 ? 9 : 4,
      });
    } else if (lifestyle && lifestyle.diet >= 80) {
      protective.push('饮食结构较均衡');
    }

    // 睡眠
    const sleepHours = num(a, 'sleepHours', 0);
    const osaRisk = str(a, 'apnea', 'no') === 'yes' && str(a, 'snore', 'no') === 'often' && ['often', 'always'].includes(str(a, 'daytimeSleepy', 'no'));
    if (osaRisk) {
      add({
        id: 'osa',
        domain: '睡眠心理',
        title: '阻塞性睡眠呼吸暂停风险',
        level: 'high',
        summary: '打鼾、呼吸暂停与白天嗜睡同时存在，提示睡眠呼吸暂停可能，需专业评估。',
        evidence: ['经常打鼾', '家人观察到呼吸暂停', '白天经常嗜睡'],
        advice: [
          '建议到呼吸科/睡眠中心进行多导睡眠监测',
          '侧卧睡眠，避免睡前饮酒与镇静药物',
          '超重者减重可显著改善症状；确诊后按医嘱治疗（如 CPAP）',
        ],
        followUp: '1 个月内睡眠专科评估',
        points: 16,
      });
    } else if (sleepHours > 0 && (sleepHours < 6 || sleepHours > 10)) {
      add({
        id: 'sleep-duration',
        domain: '睡眠心理',
        title: sleepHours < 6 ? '睡眠不足' : '睡眠时间过长',
        level: 'medium',
        summary: `平均每晚睡眠 ${sleepHours} 小时，偏离 7–9 小时的推荐范围。`,
        evidence: [`睡眠 ${sleepHours} 小时/晚`, `入睡潜伏期 ${num(a, 'sleepLatency', 0)} 分钟`],
        advice: [
          '固定起床时间，逐步把睡眠时长调整到 7–9 小时',
          '睡前 1 小时远离屏幕，避免咖啡因（下午 2 点后）和酒精',
          '卧室保持黑暗、安静、凉爽；白天适量运动',
        ],
        followUp: '2–4 周记录睡眠日记',
        points: 10,
      });
    } else if (sleepHours > 0 && mind && mind.sleep < 65) {
      add({
        id: 'sleep-quality',
        domain: '睡眠心理',
        title: '睡眠质量欠佳',
        level: 'medium',
        summary: '入睡困难、夜间易醒或作息不规律，影响恢复与代谢健康。',
        evidence: [`睡眠 ${sleepHours} 小时/晚`, `夜间醒来 ${num(a, 'awakenings', 0)} 次`, `作息：${str(a, 'sleepRegular', 'some') === 'irregular' ? '不规律' : '一般'}`],
        advice: ['建立固定睡前仪式：洗漱、阅读、放松呼吸', '睡前 1 小时不看手机，卧室仅用于睡眠', '若失眠持续超过 3 个月，建议认知行为治疗（CBT-I）'],
        followUp: '4 周后评估睡眠质量',
        points: 9,
      });
    } else if (sleepHours > 0) {
      protective.push('睡眠时长基本适宜');
    }

    const pss = num(a, 'pss1') + num(a, 'pss2') + num(a, 'pss3') + num(a, 'pss4');
    const phq = num(a, 'phq1') + num(a, 'phq2');
    if (phq >= 5 || pss >= 14) {
      add({
        id: 'mental-high',
        domain: '睡眠心理',
        title: '压力或情绪负担较重',
        level: 'high',
        summary: '压力感知或情绪筛查评分偏高，建议主动寻求支持，避免长期累积。',
        evidence: [`PSS-4 压力评分 ${pss}/16`, `PHQ-2 情绪评分 ${phq}/6`],
        advice: [
          '每天 10 分钟呼吸放松或正念练习，规律运动有助于改善情绪',
          '与信任的人交流，必要时寻求心理咨询或精神科评估',
          '若持续两周以上情绪低落、兴趣减退，请及时就医',
          '如有自伤或轻生念头，请立即联系身边人、专业机构或急救电话',
        ],
        followUp: '2–4 周内关注情绪变化，必要时专业评估',
        points: 15,
      });
    } else if (phq >= 2 || pss >= 8) {
      add({
        id: 'mental-medium',
        domain: '睡眠心理',
        title: '压力水平偏高',
        level: 'low',
        summary: '近期压力或情绪波动较明显，建议建立日常减压习惯。',
        evidence: [`PSS-4 压力评分 ${pss}/16`, `PHQ-2 情绪评分 ${phq}/6`],
        advice: ['每天安排 10–20 分钟放松时间', '保持规律运动与社交', '减少睡前信息刺激，必要时寻求心理支持'],
        followUp: '1 个月后复评',
        points: 6,
      });
    } else {
      protective.push('压力与情绪状态良好');
    }
  }

  // ---------- 家族史 ----------
  const family = arr(a, 'family');
  if (family.some((x) => ['chd', 'stroke', 'diabetes', 'hypertension'].includes(x))) {
    add({
      id: 'family-history',
      domain: '遗传风险',
      title: '心血管代谢疾病家族史',
      level: 'low',
      summary: '直系亲属存在心血管或代谢疾病史，建议更早、更频繁地进行风险筛查。',
      evidence: [family.map((f) => ({ chd: '冠心病/心梗', stroke: '脑卒中', diabetes: '糖尿病', hypertension: '高血压', dyslipidemia: '血脂异常', tumor: '肿瘤', gout: '痛风' } as Record<string, string>)[f]).filter(Boolean).join('、')],
      advice: ['向医生说明家族史，制定个体化筛查频率', '更严格地控制血压、血脂、血糖与体重', '保持不吸烟、规律运动等健康习惯'],
      followUp: '每年体检时评估',
      points: 6,
    });
  } else if (family.includes('none')) {
    protective.push('无明确心血管代谢疾病家族史');
  }

  // ---------- 心血管代谢综合风险 ----------
  let cvPoints = 0;
  const cvFactors: string[] = [];
  if (age >= 60) { cvPoints += 3; cvFactors.push(`年龄 ${age} 岁`); }
  else if (age >= 50) { cvPoints += 2; cvFactors.push(`年龄 ${age} 岁`); }
  else if (age >= 40) { cvPoints += 1; cvFactors.push(`年龄 ${age} 岁`); }
  if (gender === 'male') { cvPoints += 1; cvFactors.push('男性'); }
  if (bmi !== undefined && bmi >= 24) { cvPoints += 1; cvFactors.push(`BMI ${bmi.toFixed(1)}`); }
  if (sbp !== undefined && sbp >= 140) { cvPoints += 2; cvFactors.push(`收缩压 ${sbp} mmHg`); }
  else if (sbp !== undefined && sbp >= 130) { cvPoints += 1; cvFactors.push(`收缩压 ${sbp} mmHg`); }
  if (tc !== undefined && tc >= 5.2) { cvPoints += 1; cvFactors.push(`总胆固醇 ${tc.toFixed(2)} mmol/L`); }
  if (hdl !== undefined && hdl < (gender === 'male' ? 1.0 : 1.2)) { cvPoints += 1; cvFactors.push(`HDL-C ${hdl.toFixed(2)} mmol/L`); }
  if (str(a, 'smokeStatus', 'never') === 'current') { cvPoints += 1; cvFactors.push('吸烟'); }
  if ((fpg !== undefined && fpg >= 6.1) || (hba1c !== undefined && hba1c >= 5.7)) { cvPoints += 1; cvFactors.push('血糖异常'); }
  if (family.some((x) => ['chd', 'stroke'].includes(x))) { cvPoints += 1; cvFactors.push('心血管家族史'); }

  if (cvPoints >= 1) {
    const level: RiskLevel = cvPoints >= 5 ? 'high' : cvPoints >= 3 ? 'medium' : 'low';
    add({
      id: 'cv-risk',
      domain: '心脑血管',
      title: '心血管代谢综合风险',
      level,
      summary: `简化风险评分 ${cvPoints} 分（${levelLabel(level)}），综合年龄、血压、血脂、血糖、体重、吸烟与家族史。`,
      evidence: cvFactors,
      advice:
        level === 'high'
          ? ['建议心内科评估整体心血管风险', '必要时进行颈动脉超声、心电图，医生可能建议运动负荷试验', '严格管理血压、血脂、血糖，戒烟并控制体重']
          : level === 'medium'
            ? ['每年评估一次心血管风险', '重点控制血压、血脂、血糖与体重，坚持运动', '戒烟限酒，保持健康饮食']
            : ['保持健康生活方式，每 1–2 年评估心血管风险', '关注血压、血脂、血糖的变化趋势'],
      followUp: level === 'high' ? '3 个月内专科评估' : '每年体检评估',
      points: level === 'high' ? 18 : level === 'medium' ? 10 : 4,
    });
  }

  // ---------- 汇总 ----------
  const order: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };
  findings.sort((x, y) => order[x.level] - order[y.level] || y.points - x.points);

  const totalPoints = findings.reduce((s, f) => s + f.points, 0);
  const score = Math.min(100, Math.round(100 * (1 - Math.exp(-totalPoints / 70))));
  const highCount = findings.filter((f) => f.level === 'high').length;
  const mediumCount = findings.filter((f) => f.level === 'medium').length;
  const overall: RiskLevel = highCount > 0 ? 'high' : mediumCount >= 2 ? 'medium' : mediumCount === 1 || findings.length > 0 ? 'low' : 'low';

  const keyCodes = ['bmi', 'sbp', 'dbp', 'fpg', 'tc', 'tg', 'ldl', 'hdl', 'alt', 'creatinine'];
  const present = keyCodes.filter((c) => items.has(c)).length;
  const qKeys = ['smokeStatus', 'drinkFreq', 'modDays', 'veg', 'sleepHours', 'pss1', 'phq1', 'conditions', 'family', 'goals'];
  const qAnswered = qKeys.filter((k) => a[k] !== undefined).length;
  const coverage = Math.round(((present / keyCodes.length) * 0.65 + (qAnswered / qKeys.length) * 0.35) * 100);

  let summary = '';
  if (overall === 'high') summary = `发现 ${highCount} 项高风险因素，建议优先处理并在 1–3 个月内复诊评估。`;
  else if (overall === 'medium') summary = `存在 ${mediumCount} 项中风险因素，通过生活方式干预与定期复查可有效降低风险。`;
  else if (findings.length) summary = '整体风险较低，继续保持健康生活方式并定期体检。';
  else summary = '暂未发现明显风险因素，建议补充体检与问卷数据以获得更完整评估。';

  if (coverage < 50) summary += ' 当前数据覆盖不足，结论可能不完整，建议补充体检报告和健康问卷。';

  const source: RiskDataSource = {
    mode: sourceInfo.mode,
    primaryDate: sourceInfo.primaryDate,
    usedDates: sourceInfo.usedDates,
    backfilled: sourceInfo.backfilled,
    excluded: sourceInfo.excluded,
    // 影像报告无量化指标被剔除属正常筛选，不算校验失败；失败仅取决于取用数值异常
    validationPassed: sourceInfo.issues.length === 0,
    issues: sourceInfo.issues,
    note: sourceNote(sourceInfo),
  };

  return {
    overall,
    score,
    findings,
    protective,
    coverage,
    source,
    generatedAt: new Date().toISOString(),
    summary,
  };
}

function sourceNote(info: RiskSourceInfo): string {
  const parts: string[] = [];
  if (info.mode === 'fallback') {
    parts.push('数据来源：暂无可用的体检指标报告，当前仅以健康问卷作为数据源');
  } else if (info.backfilled.length) {
    parts.push(`数据来源：以最新正式报告（${dateShort(info.primaryDate ?? '')}）为主，另取 ${info.usedDates.length - 1} 份历史报告补齐缺失指标`);
  } else {
    parts.push(`数据来源：最新正式报告（${dateShort(info.primaryDate ?? '')} 检查）`);
  }
  if (info.backfilled.length) {
    parts.push(`历史报告补齐指标：${info.backfilled.map((b) => `${b.name}（${dateShort(b.date)}）`).join('、')}`);
  }
  if (info.excluded.length) {
    parts.push(`完整性校验剔除 ${info.excluded.length} 份报告：${info.excluded.map((e) => `${dateShort(e.date)} ${e.reason}`).join('；')}`);
  }
  parts.push(
    info.issues.length
      ? `数值校验发现 ${info.issues.length} 处超出合理范围，已记录且不参与评估`
      : '完整性校验通过：字段齐全、无遗漏条目、无异常数据痕迹',
  );
  parts.push('全部数据处理在本机完成，不对外上传；结果仅用于健康管理参考，不构成医学诊断');
  return `${parts.join('；')}。`;
}

export interface ScreeningItem {
  item: string;
  frequency: string;
  reason: string;
  priority: 'routine' | 'recommended' | 'important';
}

export function screeningPlan(profile: Profile | null, risk: RiskAssessment): ScreeningItem[] {
  const gender = profile?.basic.gender ?? 'male';
  const age = ageFromBirth(profile?.basic.birthDate ?? '');
  const ids = new Set(risk.findings.map((f) => f.id));
  const items: ScreeningItem[] = [
    { item: '血压测量', frequency: '每次体检，至少每年 1 次', reason: '高血压早筛', priority: 'routine' },
    { item: '血脂四项', frequency: ids.has('dyslipidemia') ? '3–6 个月' : '每年 1 次', reason: '评估动脉粥样硬化风险', priority: ids.has('dyslipidemia') ? 'important' : 'routine' },
    { item: '空腹血糖 + 糖化血红蛋白', frequency: ids.has('prediabetes') || ids.has('diabetes-risk') ? '3–6 个月' : '每年 1 次', reason: '糖尿病与前期筛查', priority: ids.has('diabetes-risk') ? 'important' : 'recommended' },
    { item: '肝功能 + 肾功能 + 尿常规', frequency: '每年 1 次', reason: '药物与代谢负担监测', priority: 'routine' },
    { item: '腹部超声（肝胆胰脾肾）', frequency: ids.has('fatty-liver') ? '6–12 个月' : '每 1–2 年', reason: '脂肪肝、胆囊与肾脏结构评估', priority: ids.has('fatty-liver') ? 'important' : 'recommended' },
    { item: '心电图', frequency: age >= 40 || ids.has('cv-risk') ? '每年 1 次' : '每 2–3 年', reason: '心律失常与心肌缺血筛查', priority: 'routine' },
  ];

  if (ids.has('cv-risk') || ids.has('bp-high') || ids.has('dyslipidemia')) {
    items.push({ item: '颈动脉超声', frequency: '每 1–2 年', reason: '评估动脉粥样硬化斑块', priority: 'recommended' });
  }
  if (ids.has('diabetes-risk') || ids.has('prediabetes') || ids.has('bp-high')) {
    items.push({ item: '眼底检查 + 尿微量白蛋白', frequency: '每年 1 次', reason: '糖尿病/高血压靶器官损害筛查', priority: 'recommended' });
  }
  if (age >= 45 || arr(profile?.answers ?? {}, 'family').includes('tumor')) {
    items.push({ item: '胃肠镜', frequency: age >= 45 ? '首次检查后按结果 3–10 年' : '根据家族史提前', reason: '消化道肿瘤筛查', priority: age >= 45 ? 'recommended' : 'routine' });
  }
  if (str(profile?.answers ?? {}, 'smokeStatus', 'never') === 'current' && age >= 45) {
    items.push({ item: '低剂量胸部 CT', frequency: '每年 1 次', reason: '吸烟人群肺癌筛查', priority: 'important' });
  }
  if (gender === 'female') {
    if (age >= 40) items.push({ item: '乳腺超声（必要时钼靶）', frequency: '每年 1 次', reason: '乳腺癌筛查', priority: 'recommended' });
    if (age >= 25 && age <= 65) items.push({ item: '宫颈 TCT + HPV', frequency: '每 3–5 年（按指南）', reason: '宫颈癌筛查', priority: 'recommended' });
    if (age >= 50 || str(profile?.answers ?? {}, 'menstruation', '') === 'post') items.push({ item: '骨密度', frequency: '每 1–2 年', reason: '绝经后骨质疏松筛查', priority: 'recommended' });
  }
  if (gender === 'male' && age >= 50) {
    items.push({ item: 'PSA（前列腺特异性抗原）', frequency: '每年 1 次', reason: '前列腺癌筛查（需与医生讨论）', priority: 'routine' });
  }
  if (ids.has('osa')) items.push({ item: '多导睡眠监测', frequency: '尽快 1 次', reason: '睡眠呼吸暂停评估', priority: 'important' });
  if (ids.has('hyperuricemia') || ids.has('hyperuricemia-high')) items.push({ item: '血尿酸复查', frequency: '3–6 个月', reason: '痛风与肾结石风险监测', priority: 'recommended' });
  if (ids.has('vitd-low')) items.push({ item: '25-羟基维生素 D', frequency: '3 个月后复查', reason: '营养状态监测', priority: 'routine' });

  return items;
}

export function riskDomainScores(
  findings: RiskFinding[],
): { domain: string; score: number; count: number; level: RiskLevel }[] {
  const rank: Record<RiskLevel, number> = { low: 1, medium: 2, high: 3 };
  const map = new Map<string, { score: number; count: number; level: RiskLevel }>();
  for (const f of findings) {
    const cur = map.get(f.domain) ?? { score: 0, count: 0, level: 'low' as RiskLevel };
    cur.score += f.level === 'high' ? 3 : f.level === 'medium' ? 2 : 1;
    cur.count += 1;
    if (rank[f.level] > rank[cur.level]) cur.level = f.level;
    map.set(f.domain, cur);
  }
  return [...map.entries()]
    .map(([domain, v]) => ({ domain, score: Math.min(100, v.score * 18), count: v.count, level: v.level }))
    .sort((a, b) => b.score - a.score);
}

/**
 * 示例数据工厂：生成一份完整的演示档案（三年体检数据 + 问卷 + 干预计划），
 * 供新用户"试用演示"模式。数据完全按 types.ts 的 AppData 结构构造，
 * 可直接体验全部页面功能。
 */
import type { AppData, ExamItem, ExamReport, Profile, WeeklyCheckIn } from '../types';
import { makeItem } from './parse';
import { computeRisk } from './risk';
import { generatePlan, currentWeekKey } from './plan';
import { uid } from './storage';

const GENDER = 'male' as const;

function report(date: string, institution: string, values: Record<string, number>, notes: string): ExamReport {
  const items: ExamItem[] = [];
  for (const [code, value] of Object.entries(values)) {
    const item = makeItem(code, value, GENDER);
    if (item) items.push(item);
  }
  return {
    id: uid(),
    date,
    institution,
    type: '体检',
    items,
    attachments: [],
    notes,
    createdAt: new Date().toISOString(),
  };
}

/** 影像/内镜示例报告：没有数值指标，但结论可以逐年对照。 */
function studyReport(
  date: string,
  institution: string,
  study: NonNullable<ExamReport['study']>,
  notes: string,
): ExamReport {
  return {
    id: uid(),
    date,
    institution,
    type: study.modality === '内镜' ? '内镜' : '影像',
    items: [],
    study,
    attachments: [],
    notes,
    createdAt: `${date}T09:00:00.000Z`,
  };
}

function weeksAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n * 7);
  return d;
}

export function createSampleData(): AppData {
  const profile: Profile = {
    basic: {
      name: '张明（示例）',
      gender: 'male',
      birthDate: '1985-06-12',
      height: 175,
      weight: 79.8,
      waist: 91,
      occupation: '产品经理',
      city: '杭州',
      phone: '',
    },
    answers: {
      conditions: ['fattyLiver'],
      family: ['hypertension', 'diabetes'],
      allergies: '无',
      medications: '无',
      surgeries: '无',
      smokeStatus: 'current',
      cigsPerDay: 10,
      smokeYears: 15,
      secondhand: 'some',
      drinkFreq: '2',
      drinksPerDay: 2,
      binge: '1',
      vigDays: 0,
      vigMin: 0,
      modDays: 1,
      modMin: 30,
      walkDays: 3,
      walkMin: 20,
      strengthDays: 0,
      sittingHours: 10,
      veg: 3,
      fruit: 2,
      wholeGrain: 1,
      fish: 1,
      beans: 2,
      dairy: 1,
      breakfast: 3,
      redMeat: 3,
      fried: 2,
      sugary: 2,
      salt: 'salty',
      sleepHours: 6.5,
      sleepLatency: 30,
      awakenings: 1,
      bedtime: '00:30',
      wakeTime: '07:00',
      sleepRegular: 'irregular',
      snore: 'often',
      apnea: 'no',
      daytimeSleepy: 'some',
      pss1: 2,
      pss2: 1,
      pss3: 3,
      pss4: 2,
      phq1: 1,
      phq2: 0,
      lastCheckup: '2026-06-18',
      goals: ['weight', 'lipid', 'bp', 'sleep', 'fitness'],
      notes: '工作久坐，经常加班，睡眠不足。',
    },
    updatedAt: new Date().toISOString(),
  };

  const reports: ExamReport[] = [
    report(
      '2023-09-12',
      '杭州市第一人民医院',
      {
        height: 175,
        weight: 76.5,
        waist: 88,
        sbp: 126,
        dbp: 82,
        hr: 78,
        fpg: 5.4,
        tc: 5.0,
        tg: 1.7,
        ldl: 3.1,
        hdl: 1.2,
        alt: 36,
        ast: 24,
        ggt: 42,
        creatinine: 82,
        ua: 415,
        hgb: 152,
        wbc: 6.2,
        plt: 230,
      },
      '年度体检，整体基本正常。',
    ),
    report(
      '2024-09-20',
      '杭州市第一人民医院',
      {
        height: 175,
        weight: 79,
        waist: 90,
        sbp: 132,
        dbp: 85,
        hr: 80,
        fpg: 5.7,
        hba1c: 5.7,
        tc: 5.4,
        tg: 2.0,
        ldl: 3.4,
        hdl: 1.1,
        alt: 48,
        ast: 28,
        ggt: 55,
        creatinine: 84,
        ua: 452,
        hgb: 150,
        wbc: 6.5,
        plt: 225,
      },
      '体重较去年增加，血脂和尿酸偏高。',
    ),
    report(
      '2025-09-15',
      '美年大健康（杭州西湖分院）',
      {
        height: 175,
        weight: 81.5,
        waist: 92,
        sbp: 137,
        dbp: 87,
        hr: 82,
        fpg: 6.0,
        hba1c: 5.9,
        tc: 5.6,
        tg: 2.4,
        ldl: 3.7,
        hdl: 1.0,
        alt: 58,
        ast: 33,
        ggt: 68,
        creatinine: 86,
        ua: 486,
        hgb: 150,
        wbc: 6.8,
        plt: 220,
      },
      '脂肪肝（轻度），建议控制体重、戒酒、复查。',
    ),
    report(
      '2026-06-18',
      '杭州市第一人民医院',
      {
        height: 175,
        weight: 79.8,
        waist: 91,
        sbp: 134,
        dbp: 86,
        hr: 78,
        fpg: 5.8,
        hba1c: 5.8,
        tc: 5.3,
        tg: 2.0,
        ldl: 3.5,
        hdl: 1.05,
        alt: 49,
        ast: 30,
        ggt: 58,
        creatinine: 84,
        ua: 462,
        hgb: 151,
        wbc: 6.3,
        plt: 228,
        tsh: 2.1,
        vitd: 58,
        crp: 2.4,
      },
      '开始运动后体重略降，血脂较去年改善，仍需继续干预。',
    ),
    studyReport(
      '2024-05-12',
      '杭州市第一人民医院',
      {
        modality: '超声',
        bodyPart: '甲状腺',
        examName: '甲状腺彩超',
        findings:
          '甲状腺右叶见一低回声结节，大小约 5×3 mm，边界清，形态规则，未见明显血流信号。左叶及峡部未见明显异常。双侧颈部未见肿大淋巴结。',
        impression: '甲状腺右叶结节（TI-RADS 3 类），建议 6-12 个月复查。',
        keyFindings: ['甲状腺右叶结节，大小约 5×3 mm', 'TI-RADS 3 类，建议 6-12 个月复查'],
      },
      '首次发现甲状腺结节，医生建议定期复查。',
    ),
    studyReport(
      '2025-11-08',
      '浙江大学医学院附属第一医院',
      {
        modality: '内镜',
        bodyPart: '胃',
        examName: '胃镜',
        findings:
          '食管黏膜光滑，未见糜烂及溃疡。胃窦黏膜充血、水肿，见散在点状糜烂；胃体、胃底未见明显异常。十二指肠球部及降部未见明显异常。',
        impression: '慢性非萎缩性胃炎伴糜烂；建议完善幽门螺杆菌检测，必要时复查胃镜。',
        keyFindings: ['慢性非萎缩性胃炎伴糜烂', '建议完善幽门螺杆菌检测'],
      },
      '偶有上腹不适，胃镜提示胃炎伴糜烂。',
    ),
    studyReport(
      '2026-05-20',
      '杭州市第一人民医院',
      {
        modality: '超声',
        bodyPart: '甲状腺',
        examName: '甲状腺彩超',
        findings:
          '甲状腺右叶见一低回声结节，大小约 7×4 mm，边界清，形态规则，内部回声均匀，未见明显血流信号。左叶及峡部未见明显异常。双侧颈部未见肿大淋巴结。',
        impression: '甲状腺右叶结节（TI-RADS 3 类），较 2024-05 略增大，建议 6 个月后复查。',
        comparison: '与 2024-05-12 彩超比较，右叶结节由约 5×3 mm 增大至约 7×4 mm，形态未见明显恶性征象。',
        keyFindings: ['甲状腺右叶结节，约 7×4 mm', 'TI-RADS 3 类，较前略增大', '建议 6 个月后复查'],
      },
      '结节较前略增大，继续半年复查。',
    ),
  ];

  const checkIns: WeeklyCheckIn[] = [
    { week: currentWeekKey(weeksAgo(3)), date: weeksAgo(3).toISOString().slice(0, 10), weight: 79.8, waist: 91, sbp: 134, dbp: 86, exerciseMin: 90, sleepHours: 6.4, alcoholUnits: 4, cigarettes: 70, mood: 3, note: '开始快走，睡眠仍偏晚。' },
    { week: currentWeekKey(weeksAgo(2)), date: weeksAgo(2).toISOString().slice(0, 10), weight: 79.4, waist: 90.5, sbp: 132, dbp: 85, exerciseMin: 120, sleepHours: 6.8, alcoholUnits: 2, cigarettes: 60, mood: 3, note: '运动增加到每周 4 次。' },
    { week: currentWeekKey(weeksAgo(1)), date: weeksAgo(1).toISOString().slice(0, 10), weight: 79.1, waist: 90, sbp: 130, dbp: 84, exerciseMin: 140, sleepHours: 7.0, alcoholUnits: 0, cigarettes: 50, mood: 4, note: '本周无饮酒，精神更好。' },
    { week: currentWeekKey(new Date()), date: new Date().toISOString().slice(0, 10), weight: 78.9, waist: 89.5, sbp: 128, dbp: 82, exerciseMin: 160, sleepHours: 7.2, alcoholUnits: 0, cigarettes: 40, mood: 4, note: '快走 30 分钟 × 5 天，准备加入力量训练。' },
  ];

  const risk = computeRisk(profile, reports);
  const plan = generatePlan(profile, reports, risk);
  plan.checkIns = checkIns;

  return {
    version: 1,
    demo: true,
    profile,
    reports,
    plan,
    meals: [],
    settings: { theme: 'light' },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

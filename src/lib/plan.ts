/**
 * 干预计划生成器：把体检 + 风险评估结果翻译成可执行的生活处方。
 * 核心计算：Mifflin-St Jeor 公式估算 BMR → 按活动系数得 TDEE →
 * 结合 BMI 决定增减热量与目标体重，再生成运动/饮食/睡眠等处方（PlanPrescription）。
 * 每周打卡（upsertCheckIn）记录执行情况；plan.content.calorieTarget
 * 会传给饮食记录页作为每日热量参考值。
 */
import { ageFromBirth, arr, num, str } from '../data/questionnaire';
import type {
  ExamReport,
  HealthPlan,
  PlanContent,
  PlanPrescription,
  Profile,
  RiskAssessment,
  WeeklyCheckIn,
} from '../types';
import { enrichReport, getLatestReport, scoreLifestyle } from './scoring';

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function generatePlan(profile: Profile | null, reports: ExamReport[], risk: RiskAssessment): HealthPlan {
  const content = buildPlanContent(profile, reports, risk);
  return {
    id: uid(),
    createdAt: new Date().toISOString(),
    content,
    checkIns: [],
  };
}

function buildPlanContent(profile: Profile | null, reports: ExamReport[], risk: RiskAssessment): PlanContent {
  const basic = profile?.basic;
  const a = profile?.answers ?? {};
  const gender = basic?.gender ?? 'male';
  const age = ageFromBirth(basic?.birthDate ?? '');
  const latest = getLatestReport(reports);
  const items = latest ? enrichReport(latest, profile) : new Map();
  const height = items.get('height')?.value ?? basic?.height ?? 170;
  const weight = items.get('weight')?.value ?? basic?.weight ?? (height ? 65 : 0);
  const bmi = height > 0 && weight > 0 ? weight / Math.pow(height / 100, 2) : 0;
  const lifestyle = scoreLifestyle(profile);
  const met = lifestyle?.met ?? 0;
  const ids = new Set(risk.findings.map((f) => f.id));

  // 能量与目标
  const bmr =
    weight > 0
      ? 10 * weight + 6.25 * height - 5 * Math.max(age, 18) + (gender === 'male' ? 5 : -161)
      : 1500;
  const activityFactor = met < 600 ? 1.35 : met < 1500 ? 1.5 : 1.65;
  const tdee = bmr * activityFactor;
  let calorieTarget = Math.round(tdee / 50) * 50;
  let targetWeight = weight;
  if (bmi >= 24) {
    const ideal = 22.9 * Math.pow(height / 100, 2);
    targetWeight = Math.round(Math.max(ideal, weight * 0.9) * 10) / 10;
    calorieTarget = Math.round((tdee - 400) / 50) * 50;
  } else if (bmi > 0 && bmi < 18.5) {
    targetWeight = Math.round(18.5 * Math.pow(height / 100, 2) * 10) / 10;
    calorieTarget = Math.round((tdee + 300) / 50) * 50;
  }
  calorieTarget = Math.max(1200, calorieTarget);
  const proteinTarget = Math.round((bmi >= 24 ? targetWeight : weight) * (age >= 60 ? 1.3 : 1.2));
  const waistTarget = gender === 'male' ? 85 : 80;

  const exerciseMinPerWeek = met < 300 ? 90 : met < 600 ? 120 : 150;

  const exercise: PlanPrescription[] = [
    {
      title: '有氧运动',
      detail: `每周 ${exerciseMinPerWeek}–300 分钟中等强度有氧，分配到 3–5 天，从短时多次开始。`,
      items: [
        met < 600 ? '第 1–2 周：每天快走 10–15 分钟，每周至少 4 天' : '保持每周 3–5 次快走、慢跑、骑行或游泳，每次 30–40 分钟',
        '强度以“能说话但不能唱歌”为宜（中等强度，心率约为最大心率的 60%–70%）',
        ids.has('obesity') ? '体重较大时优先选择游泳、骑车、椭圆机等低冲击运动，保护膝踝关节' : '选择自己喜欢、容易坚持的运动形式',
        ids.has('bp-high') || ids.has('bp-elevated') ? '血压未控制稳定前避免憋气发力和大强度冲刺，运动前后监测血压' : '运动前后各做 5 分钟热身与放松',
      ],
    },
    {
      title: '抗阻与柔韧',
      detail: '每周 2 次全身抗阻训练，配合每日 5–10 分钟拉伸。',
      items: [
        '从自重训练开始：深蹲、靠墙俯卧撑、臀桥、弹力带划船，每个动作 2–3 组 × 10–12 次',
        '两次抗阻训练间隔至少 48 小时，动作质量优先于重量',
        '久坐人群每天做颈肩、髋屈肌拉伸，缓解僵硬',
      ],
    },
    {
      title: '日常活动',
      detail: '把运动融入生活，减少连续久坐。',
      items: [
        `目标步数：从当前基础上每天增加 1000–2000 步，逐步达到 7000–9000 步`,
        '每坐 45–60 分钟起身活动 3–5 分钟，接水、走动或做几组深蹲',
        '能走楼梯就不坐电梯，通勤提前一站下车',
      ],
    },
  ];

  const diet: PlanPrescription[] = [
    {
      title: '每日能量与结构',
      detail: `建议每日约 ${calorieTarget} kcal，蛋白质约 ${proteinTarget} g，优先保证蔬菜、优质蛋白和全谷物。`,
      items: [
        '餐盘法：1/2 蔬菜 + 1/4 优质蛋白（鱼、禽、蛋、豆制品、瘦肉）+ 1/4 全谷物/杂豆',
        `蛋白质目标约 ${proteinTarget} g/天，分散到三餐（每餐约 ${Math.round(proteinTarget / 3)} g）`,
        '主食中至少 1/3 替换为燕麦、糙米、玉米、红薯等低升糖指数食物',
        '每天蔬菜 300–500 g、水果 200–350 g，水果不替代蔬菜',
      ],
    },
    {
      title: '需要限制的食物',
      detail: '减少盐、添加糖、油炸与加工食品。',
      items: [
        '盐＜5 g/天：少用酱油、蚝油、腌制品，用香辛料和醋提味',
        '添加糖＜25 g/天：不喝含糖饮料，甜点每周不超过 1–2 次',
        '减少油炸、烧烤、肥肉、动物油和反式脂肪（糕点、奶油、植脂末）',
        ids.has('alcohol') ? '限制饮酒：男性每日≤2 标准杯、女性≤1 标准杯，每周至少 3 天不饮酒' : '如饮酒，尽量控制在低风险范围',
      ],
    },
  ];

  if (ids.has('dyslipidemia') || ids.has('metabolic-syndrome') || ids.has('cv-risk')) {
    diet.push({
      title: '血脂管理要点',
      detail: '用“替换”而不是“挨饿”来改善血脂。',
      items: [
        '每周吃 2 次深海鱼（三文鱼、鲭鱼、沙丁鱼），补充 Omega-3',
        '每天一份燕麦/豆类，增加可溶性膳食纤维，有助降低 LDL-C',
        '用坚果（每天一小把，约 10 g）替代饼干、薯片等零食',
        '烹调油选择橄榄油、菜籽油，每日 25–30 g',
      ],
    });
  }
  if (ids.has('prediabetes') || ids.has('diabetes-risk') || ids.has('fpg-borderline')) {
    diet.push({
      title: '血糖管理要点',
      detail: '控制总量、优化顺序、餐后活动。',
      items: [
        '进餐顺序：先吃蔬菜，再吃蛋白质，最后吃主食',
        '主食定量，每餐约一拳头大小，优先粗粮杂豆',
        '餐后 15–20 分钟散步，避免餐后立即久坐',
        '规律三餐，避免不吃早餐或夜间大量进食',
      ],
    });
  }
  if (ids.has('hyperuricemia') || ids.has('hyperuricemia-high') || ids.has('ua-borderline')) {
    diet.push({
      title: '尿酸管理要点',
      detail: '多喝水、少嘌呤、远离酒精和果糖。',
      items: [
        '每天饮水 2000 ml 以上，以白水、淡茶为主',
        '限制动物内脏、浓肉汤、贝类、沙丁鱼等高嘌呤食物',
        '严格限制啤酒和白酒，避免含糖饮料和果汁',
        '控制体重但避免快速减重，减重速度以每周 0.5 kg 左右为宜',
      ],
    });
  }
  if (ids.has('fatty-liver') || ids.has('liver-enzyme')) {
    diet.push({
      title: '肝脏保护要点',
      detail: '减重是改善脂肪肝的核心。',
      items: [
        '严格戒酒，避免含果糖饮料',
        '减少精制碳水与夜宵，晚餐清淡且不过饱',
        '避免自行服用保健品、草药或不明成分补剂',
        '3 个月复查肝功能与腹部超声',
      ],
    });
  }
  if (ids.has('anemia')) {
    diet.push({
      title: '改善贫血要点',
      detail: '补铁同时促进吸收。',
      items: ['适量红肉、动物血、动物肝脏（每周 1–2 次）', '深绿色蔬菜搭配富含维生素 C 的水果', '避免浓茶、咖啡与铁剂/富铁餐同时摄入', '查明贫血原因比单纯补铁更重要'],
    });
  }
  if (ids.has('vitd-low')) {
    diet.push({
      title: '维生素 D 补充',
      detail: '日照 + 食物 + 必要时补充剂。',
      items: ['每周 2–3 次户外日照 15–20 分钟', '增加深海鱼、蛋黄、强化奶制品', '复查后根据医生建议决定是否补充剂'],
    });
  }

  const sleep: PlanPrescription[] = [
    {
      title: '睡眠时长与规律',
      detail: '目标每晚 7–9 小时，固定起床时间比固定入睡时间更重要。',
      items: [
        '设定固定起床时间（包括周末），逐步调整入睡时间',
        '午睡不超过 30 分钟，下午 3 点后不再补觉',
        '如果躺下 20 分钟睡不着，起床做安静的事，困了再回床',
      ],
    },
    {
      title: '睡前环境与习惯',
      detail: '为大脑建立“睡眠开关”。',
      items: [
        '睡前 1 小时停止工作与刷手机，调暗灯光',
        '下午 2 点后避免咖啡、浓茶、可乐；睡前避免酒精',
        '卧室保持黑暗、安静、凉爽（约 18–22℃）',
        '睡前 2–3 小时不大量进食和剧烈运动',
      ],
    },
  ];
  if (ids.has('osa')) {
    sleep.push({
      title: '睡眠呼吸暂停管理',
      detail: '需要专业评估，同时改善睡姿与体重。',
      items: ['尽量侧卧睡眠，可使用侧卧枕', '避免睡前饮酒和镇静药物', '尽快完成睡眠监测，确诊后遵医嘱治疗', '超重者减重可显著改善症状'],
    });
  }

  const lifestyleItems: PlanPrescription[] = [];
  if (str(a, 'smokeStatus', 'never') === 'current') {
    lifestyleItems.push({
      title: '戒烟计划',
      detail: '设定 2 周内的戒烟日，一次性戒断 + 专业支持成功率更高。',
      items: [
        '写下戒烟理由与触发场景，告知家人朋友监督',
        '清理家中、车内、办公室的香烟和打火机',
        '戒烟日前后避免饮酒、咖啡等触发场景，准备无糖口香糖、坚果替代',
        '咨询戒烟门诊，必要时使用尼古丁替代或处方药物',
        '复吸不代表失败，分析原因后尽快重新开始',
      ],
    });
  }
  lifestyleItems.push({
    title: '压力管理',
    detail: '每天 10 分钟主动放松，降低慢性压力负荷。',
    items: [
      '每天 2 次 4-7-8 呼吸练习（吸气 4 秒、屏息 7 秒、呼气 8 秒），每次 5 轮',
      '每周至少 1 次户外活动或与朋友面对面交流',
      '设定工作边界，睡前不处理工作消息',
      '如情绪持续低落两周以上，主动寻求心理咨询',
    ],
  });
  lifestyleItems.push({
    title: '饮酒与社交',
    detail: '减少饮酒频率，用更好的社交方式替代。',
    items: [
      '每周至少 3 个“无酒日”',
      '饮酒时先吃食物、多喝水，避免空腹和暴饮',
      '用无糖茶、气泡水替代酒精饮品',
    ],
  });
  lifestyleItems.push({
    title: '工作与体态',
    detail: '久坐办公人群的日常保护。',
    items: [
      '屏幕与视线平齐，双脚平放，腰部有支撑',
      '每小时起身活动，做颈肩环绕、扩胸和髋部拉伸',
      '接打电话时走动，尽量选择步行会议',
    ],
  });

  const monitor: PlanPrescription[] = [
    {
      title: '自我监测',
      detail: '用数据判断计划是否有效，而不是凭感觉。',
      items: [
        '体重：每周固定时间（如周一早晨空腹）测量 1 次',
        '腰围：每月测量 1 次，记录在每周打卡中',
        ids.has('bp-elevated') || ids.has('bp-high') || ids.has('bp-normal-high') ? '血压：连续 7 天早晚各测 1 次，稳定后每周 2–3 次' : '血压：每 3 个月测量 1 次',
        '运动：每周记录总分钟数与抗阻训练次数',
        '睡眠：记录入睡时间、起床时间与主观质量',
      ],
    },
    {
      title: '复查计划',
      detail: '按风险分层安排复查，避免过度检查或漏查。',
      items: buildFollowUps(risk),
    },
  ];

  const phases = [
    {
      title: '第 1 阶段 · 建立基线',
      weeks: '第 1–2 周',
      focus: '从小目标开始，建立可持续的节奏',
      actions: [
        '完成一次基础评估：体重、腰围、血压、静息心率',
        '每天快走 10–15 分钟，记录饮食与睡眠',
        '清理高糖零食、酒精和吸烟触发物',
        '确定戒烟日（如吸烟）与每周运动日程',
      ],
    },
    {
      title: '第 2 阶段 · 强化执行',
      weeks: '第 3–6 周',
      focus: '把运动、饮食、睡眠变成固定习惯',
      actions: [
        `有氧运动逐步增加到每周 ${exerciseMinPerWeek} 分钟`,
        '每周 2 次抗阻训练，逐步增加组数',
        '按餐盘法调整三餐，减少外食与含糖饮料',
        '固定起床时间，睡前 1 小时远离屏幕',
        '每周打卡，观察体重、腰围和睡眠变化',
      ],
    },
    {
      title: '第 3 阶段 · 巩固与复查',
      weeks: '第 7–12 周',
      focus: '评估效果、调整方案、防止反弹',
      actions: [
        '有氧运动向每周 150–300 分钟过渡，增加强度变化',
        '复查体重、腰围、血压；按建议复查血脂/血糖/肝肾功能',
        '回顾 12 周数据，保留最有效的 3 个习惯',
        '根据复查结果与医生建议调整下一阶段目标',
      ],
    },
  ];

  const highRisk = risk.findings.filter((f) => f.level === 'high');
  const summary =
    risk.overall === 'high'
      ? `你的评估显示 ${highRisk.length} 项需要优先关注的风险。这份 12 周计划以“先稳住关键指标、再逐步强化”为原则，重点放在${highRisk.slice(0, 3).map((f) => f.title).join('、') || '生活方式'}。`
      : risk.overall === 'medium'
        ? '目前存在若干可干预的中风险因素。通过 12 周的生活方式调整，大多数指标可以获得明显改善。'
        : '整体风险较低。这份计划的目标是帮你把健康习惯固化下来，并建立可持续的监测节奏。';

  return {
    summary,
    riskSummary: risk.summary,
    targetWeight: bmi >= 18.5 && bmi < 24 ? undefined : targetWeight,
    calorieTarget,
    proteinTarget,
    targets: {
      exerciseMinPerWeek,
      sleepHoursMin: 7,
      sleepHoursMax: 9,
      weight: bmi >= 24 || (bmi > 0 && bmi < 18.5) ? targetWeight : undefined,
      waist: waistTarget,
    },
    phases,
    exercise,
    diet,
    sleep,
    lifestyle: lifestyleItems,
    monitor,
  };
}

function buildFollowUps(risk: RiskAssessment): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of risk.findings) {
    if (f.followUp && !seen.has(f.followUp)) {
      seen.add(f.followUp);
      out.push(`${f.title}：${f.followUp}`);
    }
  }
  if (!out.length) {
    out.push('每年 1 次常规体检', '每 6–12 个月复查血压、血脂、血糖', '保持健康生活方式并记录变化');
  }
  return out.slice(0, 8);
}

export function currentWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export interface PlanProgress {
  weeks: number;
  exerciseAvg: number;
  sleepAvg: number;
  weightChange: number | null;
  adherence: number;
  latestWeight: number | null;
  exerciseAdherence: number;
  sleepAdherence: number;
}

export function planProgress(plan: HealthPlan): PlanProgress {
  const checkIns = [...plan.checkIns].sort((a, b) => a.date.localeCompare(b.date));
  const target = plan.content.targets;
  const withExercise = checkIns.filter((c) => c.exerciseMin !== undefined);
  const withSleep = checkIns.filter((c) => c.sleepHours !== undefined);
  const exerciseAvg = withExercise.length ? withExercise.reduce((s, c) => s + (c.exerciseMin ?? 0), 0) / withExercise.length : 0;
  const sleepAvg = withSleep.length ? withSleep.reduce((s, c) => s + (c.sleepHours ?? 0), 0) / withSleep.length : 0;
  const weights = checkIns.filter((c) => c.weight !== undefined);
  const weightChange = weights.length >= 2 ? (weights[weights.length - 1].weight ?? 0) - (weights[0].weight ?? 0) : null;
  const exerciseAdherence = withExercise.length ? Math.min(100, Math.round((exerciseAvg / target.exerciseMinPerWeek) * 100)) : 0;
  const sleepAdherence = withSleep.length
    ? Math.round(
        (withSleep.filter((c) => (c.sleepHours ?? 0) >= target.sleepHoursMin && (c.sleepHours ?? 0) <= target.sleepHoursMax).length /
          withSleep.length) *
          100,
      )
    : 0;
  const adherence = Math.round((exerciseAdherence + sleepAdherence) / 2);
  return {
    weeks: checkIns.length,
    exerciseAvg: Math.round(exerciseAvg),
    sleepAvg: Math.round(sleepAvg * 10) / 10,
    weightChange: weightChange === null ? null : Math.round(weightChange * 10) / 10,
    adherence,
    latestWeight: weights.length ? weights[weights.length - 1].weight ?? null : null,
    exerciseAdherence,
    sleepAdherence,
  };
}

export function upsertCheckIn(plan: HealthPlan, checkIn: WeeklyCheckIn): HealthPlan {
  const rest = plan.checkIns.filter((c) => c.week !== checkIn.week);
  return { ...plan, checkIns: [...rest, checkIn].sort((a, b) => a.date.localeCompare(b.date)) };
}

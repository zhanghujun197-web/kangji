/**
 * 报告智能解读引擎：给一份化验报告生成"人话"分析——
 * 异常发现（偏高/偏低 + 可能原因 + 建议动作）、临界观察项、
 * 跨报告的指标对比，以及"代谢综合征"等组合模式识别。
 * 解读文案基于常见临床共识写成规则，仅供参考，不替代医生诊断。
 */
import { INDICATOR_MAP, formatValue } from '../data/catalog';
import type { ExamItem, ExamReport, Gender, Profile } from '../types';
import { dateCN, dateShort, rangeText } from './format';

export type FindingStatus = 'high' | 'low';
export type FindingLevel = 'watch' | 'attention';

export interface AnalysisFinding {
  code: string;
  name: string;
  short: string;
  value: number;
  unit: string;
  status: FindingStatus;
  level: FindingLevel;
  ref: string;
  refLow?: number;
  refHigh?: number;
  meaning: string;
  causes: string[];
  actions: string[];
}

export interface AnalysisWatch {
  code: string;
  name: string;
  short: string;
  value: number;
  unit: string;
  side: 'high' | 'low';
  ref: string;
  note: string;
}

export interface AnalysisPattern {
  key: string;
  title: string;
  level: FindingLevel;
  summary: string;
  advice: string;
}

export interface AnalysisComparison {
  code: string;
  name: string;
  short: string;
  unit: string;
  current: number;
  previous: number;
  currentDate: string;
  previousDate: string;
  delta: number;
  tag: 'new' | 'back' | 'worse' | 'better' | 'shift';
  note: string;
}

export interface ReportAnalysis {
  hasData: boolean;
  headline: string;
  summary: string;
  findings: AnalysisFinding[];
  watch: AnalysisWatch[];
  patterns: AnalysisPattern[];
  comparison: AnalysisComparison[];
  comparisonDate?: string;
  lifestyle: string[];
  followUps: string[];
  normalCount: number;
  abnormalCount: number;
  coverageNote: string;
}

interface Insight {
  meaning: string;
  causes: string[];
  actions: string[];
}

interface InsightPair {
  high?: Insight;
  low?: Insight;
}

/**
 * Plain-language reference for the indicators the app supports. The text is
 * intentionally non-diagnostic: it explains what the marker reflects, common
 * non-disease explanations and reasonable next steps.
 */
const INSIGHTS: Record<string, InsightPair> = {
  bmi: {
    high: {
      meaning:
        'BMI 反映体重与身高的比例。超过 23.9 属于超重范围，达到 28 及以上为肥胖；体重增加会同时加重血压、血糖、血脂和关节负担。',
      causes: ['能量摄入长期高于消耗', '久坐、运动不足', '睡眠不足或压力性进食', '少数与甲状腺功能减退、药物等有关'],
      actions: ['先以减掉当前体重的 5%–10% 为目标', '每周至少 150 分钟中等强度有氧运动，并做 2 次抗阻训练', '减少含糖饮料、油炸食品和精制主食，保证优质蛋白'],
    },
    low: {
      meaning: 'BMI 低于 18.5 提示体重偏低，可能伴随营养摄入不足、肌肉量下降或抵抗力减弱。',
      causes: ['进食量不足或节食过度', '消化吸收不良', '甲状腺功能亢进、慢性消耗性疾病', '运动量过大而补充不足'],
      actions: ['增加优质蛋白和主食摄入，少量多餐', '进行力量训练，增加肌肉量', '若体重持续下降，建议排查消化和内分泌问题'],
    },
  },
  waist: {
    high: {
      meaning: '腰围反映腹部内脏脂肪。男性 ≥90 cm、女性 ≥85 cm 属于中心性肥胖，比单纯体重更能提示代谢和心血管风险。',
      causes: ['久坐、活动量不足', '高糖高脂饮食、饮酒', '睡眠不足与长期压力', '遗传和年龄相关的脂肪分布变化'],
      actions: ['优先减少腹部脂肪：控制总能量并增加有氧运动', '每坐 60 分钟起身活动 3–5 分钟', '3 个月后复测腰围，目标男性 <90 cm、女性 <85 cm'],
    },
  },
  sbp: {
    high: {
      meaning:
        '收缩压是心脏射血时动脉内的最高压力。本次高于参考上限，提示血压偏高；单次测量会受紧张、咖啡因、睡眠和测量姿势影响。',
      causes: ['盐摄入过多、体重超标', '紧张、熬夜、压力大', '饮酒、吸烟、缺乏运动', '部分药物或肾脏、内分泌问题'],
      actions: ['安静坐 5 分钟后复测，连续 7 天早晚各测 1 次', '每日食盐控制在 5 g 以内，增加蔬果和富含钾的食物', '每周 150 分钟有氧运动，控制体重', '若家庭血压平均 ≥135/85 mmHg，建议心内科就诊'],
    },
    low: {
      meaning: '收缩压偏低。若没有头晕、乏力、眼前发黑等不适，多数无需特殊处理；明显偏低或伴症状时需要评估。',
      causes: ['体质性低血压', '脱水、进食不足', '降压药或其他药物影响', '贫血、内分泌或心脏问题'],
      actions: ['保证饮水和规律进食，避免久站后突然起身', '反复头晕或晕厥时及时就医，并监测立位血压'],
    },
  },
  dbp: {
    high: {
      meaning:
        '舒张压反映血管弹性与外周阻力。中青年舒张压偏高较常见，常与压力、肥胖、饮酒和睡眠不足相关；单次偏高需要复测确认。',
      causes: ['精神紧张、睡眠不足', '体重增加、腹型肥胖', '高盐饮食、饮酒', '缺乏运动或家族史'],
      actions: ['连续 7 天家庭血压监测，记录早晚读数', '减盐、减重、规律有氧运动', '若多次 ≥90 mmHg，建议心内科评估'],
    },
    low: {
      meaning: '舒张压偏低多见于年轻、体型偏瘦或血管弹性较好的人；若伴头晕、乏力，需要结合收缩压和症状判断。',
      causes: ['体质因素', '脱水、失血', '药物影响', '内分泌或心脏问题'],
      actions: ['保证水分和盐分摄入（无禁忌时）', '反复不适时就医评估'],
    },
  },
  hr: {
    high: {
      meaning: '静息心率偏快。紧张、咖啡因、睡眠不足和感染都可让心率暂时升高，持续偏快也与心血管风险相关。',
      causes: ['紧张、焦虑、咖啡或浓茶', '睡眠不足、发热、脱水', '贫血、甲状腺功能亢进', '运动不足或体重增加'],
      actions: ['安静休息 10 分钟后复测', '减少咖啡因和酒精，保证睡眠', '若持续 >100 次/分或伴心悸、胸闷，建议心内科就诊'],
    },
    low: {
      meaning: '静息心率偏慢。长期规律锻炼的人常见，属于生理性；若伴头晕、乏力或晕厥，需要排查传导问题或药物影响。',
      causes: ['长期耐力运动', 'β 受体阻滞剂等药物', '甲状腺功能减退', '心脏传导系统问题'],
      actions: ['无不适可继续观察', '伴头晕、乏力或晕厥时及时就医，必要时做心电图'],
    },
  },
  fpg: {
    high: {
      meaning:
        '空腹血糖反映基础胰岛素调节能力。6.1–6.9 mmol/L 属于空腹血糖受损范围，≥7.0 mmol/L 需要复查确认；单次升高不等于糖尿病。',
      causes: ['精制糖、含糖饮料和主食过量', '腹型肥胖、运动不足', '睡眠不足、压力大', '糖尿病家族史或年龄增长'],
      actions: ['复查空腹血糖与糖化血红蛋白', '减少含糖饮料、甜点和精制主食', '餐后散步 10–15 分钟，每周累计 150 分钟运动', '超重者先减重 5%–10%'],
    },
    low: {
      meaning: '空腹血糖偏低。长时间空腹、进食不足、饮酒或降糖药都可能引起；反复低血糖需要认真排查。',
      causes: ['空腹时间过长或进食不足', '饮酒', '降糖药或胰岛素使用不当', '少数与胰岛素瘤、肾上腺问题有关'],
      actions: ['规律三餐，避免空腹剧烈运动', '随身备少量碳水，出现心慌、出汗、手抖时及时补充', '反复发作时内分泌科评估'],
    },
  },
  hba1c: {
    high: {
      meaning: '糖化血红蛋白反映近 2–3 个月的平均血糖水平，受单次饮食影响较小，是评估血糖控制的重要指标。',
      causes: ['长期碳水摄入过多', '胰岛素抵抗、腹型肥胖', '运动不足', '已存在糖尿病或糖尿病前期'],
      actions: ['内分泌科评估血糖状态，必要时做 OGTT', '调整饮食结构并规律运动', '3 个月后复查 HbA1c'],
    },
    low: {
      meaning: '糖化血红蛋白偏低可见于贫血、红细胞寿命缩短、近期失血或血糖长期偏低，需要结合血常规判断。',
      causes: ['缺铁性贫血或其他贫血', '近期失血', '血糖长期偏低', '检测方法或个体差异'],
      actions: ['结合血常规和铁代谢结果判断', '若伴乏力、头晕，建议内科就诊'],
    },
  },
  tc: {
    high: {
      meaning: '总胆固醇是血液中各类胆固醇的总和，受 LDL-C、HDL-C 和饮食共同影响；单项升高需要结合 LDL-C 判断风险。',
      causes: ['饱和脂肪、反式脂肪摄入过多', '运动不足、体重增加', '遗传性血脂异常', '甲状腺功能减退等继发因素'],
      actions: ['减少肥肉、奶油、油炸食品，改用植物油和坚果', '增加膳食纤维和鱼类', '3 个月后复查血脂四项'],
    },
  },
  tg: {
    high: {
      meaning:
        '甘油三酯受近期饮食、饮酒和体重影响很大。单项升高常见于高糖高脂饮食或饮酒后，复查前应空腹 10–12 小时并避免饮酒。',
      causes: ['含糖饮料、甜点和精制碳水', '饮酒', '超重、腹型肥胖', '运动不足或遗传因素'],
      actions: ['复查前空腹 10–12 小时、3 天不饮酒', '减少糖和酒精，增加有氧运动', '明显升高（≥5.6 mmol/L）需尽快复查并注意胰腺炎风险'],
    },
  },
  ldl: {
    high: {
      meaning:
        'LDL-C 是动脉粥样硬化最重要的脂质危险因素之一，通常越低越好；合并高血压、糖尿病或吸烟时，控制目标会更严格。',
      causes: ['饱和脂肪和反式脂肪摄入过多', '遗传性高胆固醇', '运动不足、体重增加', '甲状腺功能减退等继发因素'],
      actions: ['减少肥肉、内脏、奶油和油炸食品', '增加燕麦、豆类、蔬果和深海鱼', '3 个月后复查；是否需要他汀由医生结合总体风险决定'],
    },
  },
  hdl: {
    low: {
      meaning: 'HDL-C 常被称为“好胆固醇”，偏低与心血管风险增加相关；运动、戒烟和减重通常有帮助。',
      causes: ['缺乏运动', '吸烟', '高糖高精制碳水饮食', '腹型肥胖或遗传因素'],
      actions: ['每周 150 分钟以上有氧运动', '戒烟、控制体重', '用不饱和脂肪替代精制碳水和反式脂肪'],
    },
    high: {
      meaning: 'HDL-C 偏高多数是好事，但也可能与饮酒、运动或遗传有关；需要结合其他血脂指标综合判断。',
      causes: ['规律运动', '适量饮酒或遗传因素', '雌激素影响'],
      actions: ['通常无需特殊处理，结合 LDL-C、TG 和总体风险判断'],
    },
  },
  ua: {
    high: {
      meaning:
        '尿酸是嘌呤代谢产物。升高与高嘌呤饮食、饮酒、果糖饮料、肥胖和肾功能有关；即使没有关节痛，也值得干预和复查。',
      causes: ['啤酒、海鲜、动物内脏、浓肉汤', '含糖饮料和果糖', '肥胖、饮酒', '肾功能下降或遗传因素'],
      actions: ['减少啤酒、海鲜、动物内脏和含糖饮料', '每天饮水 2000 ml 左右（心肾功能允许时）', '复查血尿酸；若关节红肿热痛及时就诊'],
    },
    low: {
      meaning: '尿酸偏低较少见，可能与饮食蛋白不足、某些药物或肾小管重吸收减少有关，通常临床意义有限。',
      causes: ['低嘌呤饮食或营养不良', '部分药物', '遗传性尿酸排泄增多'],
      actions: ['结合肝肾功能和饮食情况判断，无明显不适可观察'],
    },
  },
  alt: {
    high: {
      meaning: 'ALT 主要存在于肝细胞，升高提示肝细胞受损，常见于脂肪肝、饮酒、药物或病毒性肝炎。',
      causes: ['脂肪肝、超重', '饮酒', '药物或保健品', '病毒性肝炎、胆道问题'],
      actions: ['复查肝功能与腹部超声', '近期避免饮酒和不明成分保健品/药物', '超重者减重，3 个月后复查'],
    },
  },
  ast: {
    high: {
      meaning: 'AST 存在于肝脏和肌肉，升高既可能来自肝脏，也可能与剧烈运动、肌肉损伤有关，需要结合 ALT、GGT 判断。',
      causes: ['脂肪肝或酒精性肝损伤', '剧烈运动、肌肉损伤', '药物', '心肌或其他器官问题'],
      actions: ['复查肝功能，复查前 48 小时避免剧烈运动', '避免饮酒', '持续升高时消化内科评估'],
    },
  },
  ggt: {
    high: {
      meaning: 'GGT 对酒精和胆道问题较敏感，也常见于脂肪肝和药物影响。',
      causes: ['饮酒', '脂肪肝、胆道疾病', '药物', '代谢综合征'],
      actions: ['减少或停止饮酒', '复查肝功能与腹部超声', '控制体重和血脂'],
    },
  },
  alp: {
    high: {
      meaning: 'ALP 升高可见于胆道、骨骼或妊娠等生理/病理情况，需要结合 GGT、胆红素和年龄判断。',
      causes: ['胆道梗阻或胆囊问题', '骨骼疾病或生长期', '妊娠', '药物'],
      actions: ['结合 GGT、胆红素和腹部超声判断', '持续升高时消化内科或骨科评估'],
    },
  },
  tbil: {
    high: {
      meaning: '总胆红素轻度升高较常见，部分人是良性的 Gilbert 综合征；明显升高或伴黄疸需要排查肝胆疾病。',
      causes: ['Gilbert 综合征等遗传性因素', '饮酒、熬夜、剧烈运动', '胆道或肝细胞疾病', '溶血'],
      actions: ['复查肝功能，结合直接/间接胆红素判断', '避免饮酒和熬夜', '明显升高或眼白发黄时及时就医'],
    },
  },
  albumin: {
    low: {
      meaning: '白蛋白由肝脏合成，偏低可能与营养不足、肝脏合成下降或肾脏丢失有关。',
      causes: ['蛋白质摄入不足或消耗增加', '慢性肝病', '肾脏丢失（如蛋白尿）', '慢性炎症'],
      actions: ['保证优质蛋白摄入', '复查肝功能、尿常规和尿蛋白', '持续偏低时内科评估'],
    },
  },
  creatinine: {
    high: {
      meaning:
        '肌酐是肌肉代谢产物，主要由肾脏排出。升高可能提示肾小球滤过能力下降，也受肌肉量、饮食和脱水影响，需要结合 eGFR 和尿检判断。',
      causes: ['脱水、近期高蛋白饮食或剧烈运动', '肌肉量大', '肾脏疾病', '部分药物'],
      actions: ['复查肾功能、尿常规和尿微量白蛋白', '避免自行服用肾毒性药物', '持续升高时肾内科评估'],
    },
  },
  bun: {
    high: {
      meaning: '尿素氮受蛋白摄入、脱水和肾功能影响，单项轻度升高不一定代表肾脏疾病。',
      causes: ['高蛋白饮食', '脱水', '肾功能下降', '消化道出血等'],
      actions: ['保证饮水，复查肾功能', '结合肌酐、eGFR 和尿检判断'],
    },
  },
  egfr: {
    low: {
      meaning:
        'eGFR 是估算的肾小球滤过率。低于 90 需结合年龄、尿检和肌酐变化判断；低于 60 持续 3 个月提示肾功能下降。',
      causes: ['年龄增长导致的生理性下降', '高血压、糖尿病相关肾损伤', '脱水或药物影响', '原发性肾脏疾病'],
      actions: ['复查肾功能、尿常规和尿微量白蛋白', '控制血压、血糖，避免肾毒性药物', 'eGFR 持续 <60 时肾内科评估'],
    },
  },
  hgb: {
    low: {
      meaning: '血红蛋白偏低提示贫血倾向，常见于缺铁、慢性炎症、维生素 B12/叶酸不足或失血。',
      causes: ['铁摄入不足或吸收不良', '月经量多、消化道失血', '慢性炎症或肾病', '维生素 B12/叶酸缺乏'],
      actions: ['查铁蛋白、叶酸和维生素 B12', '增加红肉、动物血、豆类和深绿色蔬菜', '明确贫血原因前不要盲目长期补铁'],
    },
    high: {
      meaning: '血红蛋白偏高可能与脱水、吸烟、慢性缺氧或血液系统问题有关。',
      causes: ['脱水', '吸烟或高原环境', '睡眠呼吸暂停等慢性缺氧', '骨髓增殖性疾病'],
      actions: ['保证饮水后复查血常规', '吸烟者建议戒烟', '持续明显升高时血液科评估'],
    },
  },
  wbc: {
    high: {
      meaning: '白细胞升高常见于感染、炎症、应激或吸烟，需要结合中性粒细胞等分类计数和症状判断。',
      causes: ['细菌或病毒感染', '炎症、创伤、手术后', '吸烟、剧烈运动、应激', '少数为血液系统问题'],
      actions: ['结合症状和白细胞分类判断', '伴发热、咳嗽、腹痛等及时就诊', '无症状可 1–2 周后复查'],
    },
    low: {
      meaning: '白细胞偏低可见于病毒感染、药物或骨髓抑制，需要结合分类计数和复查趋势判断。',
      causes: ['病毒感染', '部分药物', '自身免疫或骨髓问题', '个体差异'],
      actions: ['1–2 周后复查血常规及分类', '避免自行用药', '持续偏低或反复感染时血液科评估'],
    },
  },
  plt: {
    high: {
      meaning: '血小板升高可见于炎症、缺铁、感染后反应或血液系统问题。',
      causes: ['感染或炎症后反应', '缺铁性贫血', '脾切除后', '骨髓增殖性疾病'],
      actions: ['复查血常规，结合 CRP 和铁代谢判断', '持续明显升高时血液科评估'],
    },
    low: {
      meaning: '血小板偏低需要关注出血风险，可能与病毒感染、药物或免疫因素有关。',
      causes: ['病毒感染', '药物', '免疫性血小板减少', '肝脾疾病'],
      actions: ['复查血常规', '若出现出血点、牙龈出血或瘀斑及时就诊', '持续偏低时血液科评估'],
    },
  },
  rbc: {
    low: {
      meaning: '红细胞偏低常与贫血相关，需要结合血红蛋白、MCV 和铁代谢判断类型。',
      causes: ['缺铁', '慢性炎症或肾病', '维生素 B12/叶酸缺乏', '失血'],
      actions: ['结合血常规其余项目和铁代谢判断', '明确原因后再针对性补充'],
    },
    high: {
      meaning: '红细胞偏高可能与脱水、吸烟或慢性缺氧有关。',
      causes: ['脱水', '吸烟、高原环境', '睡眠呼吸暂停', '骨髓增殖性疾病'],
      actions: ['保证饮水后复查', '吸烟者戒烟', '持续升高时血液科评估'],
    },
  },
  tsh: {
    high: {
      meaning: 'TSH 升高通常提示甲状腺功能减退倾向；若同时 FT4 降低，需要内分泌科评估。',
      causes: ['桥本甲状腺炎等自身免疫问题', '碘摄入异常', '部分药物', '甲状腺手术后'],
      actions: ['复查 TSH、FT3、FT4', '内分泌科评估是否需要治疗', '备孕或孕期需更积极评估'],
    },
    low: {
      meaning: 'TSH 降低提示甲状腺功能亢进倾向或药物影响，需要结合 FT3、FT4 判断。',
      causes: ['Graves 病等甲亢', '甲状腺炎早期', '甲状腺激素用量过大', '垂体问题'],
      actions: ['复查 TSH、FT3、FT4', '伴心慌、手抖、消瘦、怕热时内分泌科就诊'],
    },
  },
  vitd: {
    low: {
      meaning: '维生素 D 不足会影响钙吸收、骨骼和肌肉功能，也与免疫和情绪有关。',
      causes: ['日晒不足', '室内工作、防晒过度', '肥胖、吸收不良', '老年人皮肤合成能力下降'],
      actions: ['在医生指导下补充维生素 D', '每周适量日晒，增加深海鱼、蛋黄和强化食品', '复查 25-羟维生素 D'],
    },
  },
  crp: {
    high: {
      meaning: 'hs-CRP 是炎症标志物，升高可见于感染、炎症、肥胖和心血管风险增加；需要结合症状和其他指标判断。',
      causes: ['感染或急性炎症', '肥胖、代谢综合征', '吸烟', '自身免疫或慢性炎症'],
      actions: ['结合症状复查 hs-CRP', '伴发热、疼痛等及时就诊', '持续升高需排查慢性炎症'],
    },
  },
  psa: {
    high: {
      meaning: 'PSA 升高可能与前列腺增生、炎症或肿瘤有关，也可能受骑车、性生活或导尿影响，需要泌尿外科综合评估。',
      causes: ['前列腺增生', '前列腺炎', '近期骑车、性生活或导尿', '前列腺肿瘤'],
      actions: ['泌尿外科复查 PSA，必要时查游离 PSA', '复查前 48 小时避免骑车和性生活', '遵医嘱决定是否进一步影像或穿刺'],
    },
  },
};

const ATTENTION_HIGH: Record<string, number> = {
  bmi: 28,
  waist: 95,
  sbp: 160,
  dbp: 100,
  hr: 110,
  fpg: 7,
  hba1c: 7,
  tc: 6.5,
  tg: 5.6,
  ldl: 4.1,
  ua: 540,
  alt: 100,
  ast: 100,
  ggt: 150,
  creatinine: 115,
  hgb: 180,
  wbc: 11,
  plt: 450,
  tsh: 10,
  crp: 10,
  psa: 10,
};

const ATTENTION_LOW: Record<string, number> = {
  hgb: 110,
  wbc: 3,
  plt: 100,
  egfr: 60,
  tsh: 0.1,
  albumin: 35,
  hdl: 0.8,
  vitd: 30,
  rbc: 3.5,
  bun: 2.5,
  hr: 50,
  fpg: 3.0,
};

const WATCH_CODES = new Set([
  'bmi',
  'waist',
  'sbp',
  'dbp',
  'fpg',
  'hba1c',
  'tg',
  'ldl',
  'ua',
  'alt',
  'creatinine',
  'egfr',
  'hgb',
  'tsh',
  'vitd',
]);

function refFor(item: ExamItem, gender: Gender): { low?: number; high?: number } {
  const def = INDICATOR_MAP[item.code];
  const fallback = def?.ref(gender) ?? {};
  return { low: item.refLow ?? fallback.low, high: item.refHigh ?? fallback.high };
}

function statusOf(item: ExamItem, gender: Gender): 'normal' | FindingStatus {
  const ref = refFor(item, gender);
  if (ref.high !== undefined && item.value > ref.high) return 'high';
  if (ref.low !== undefined && item.value < ref.low) return 'low';
  return 'normal';
}

function refLabel(item: ExamItem, gender: Gender): string {
  const ref = refFor(item, gender);
  return rangeText(ref.low, ref.high);
}

function distanceBeyond(item: ExamItem, gender: Gender): number {
  const ref = refFor(item, gender);
  const status = statusOf(item, gender);
  if (status === 'high' && ref.high !== undefined) return item.value - ref.high;
  if (status === 'low' && ref.low !== undefined) return ref.low - item.value;
  return 0;
}

function severityOf(item: ExamItem, gender: Gender, status: FindingStatus): FindingLevel {
  if (status === 'high') {
    const threshold = ATTENTION_HIGH[item.code];
    return threshold !== undefined && item.value >= threshold ? 'attention' : 'watch';
  }
  const threshold = ATTENTION_LOW[item.code];
  return threshold !== undefined && item.value <= threshold ? 'attention' : 'watch';
}

function insightFor(item: ExamItem, status: FindingStatus): Insight {
  const pair = INSIGHTS[item.code];
  const insight = status === 'high' ? pair?.high : pair?.low;
  if (insight) return insight;
  return {
    meaning: `本次${item.name}${status === 'high' ? '高于' : '低于'}参考范围，建议结合其他指标、症状和既往结果综合判断。`,
    causes: ['近期饮食、作息、运动或情绪变化', '个体差异或检测方法影响', '既往疾病或正在使用的药物'],
    actions: ['按报告建议的时间复查', '把本次与既往报告一并带给医生', '如有明显不适及时就诊'],
  };
}

function fmtItem(item: ExamItem): string {
  return `${formatValue(INDICATOR_MAP[item.code], item.value)} ${item.unit}`.trim();
}

function nearBoundary(item: ExamItem, gender: Gender): { side: 'high' | 'low'; note: string } | null {
  if (!WATCH_CODES.has(item.code)) return null;
  if (statusOf(item, gender) !== 'normal') return null;
  const ref = refFor(item, gender);
  if (ref.low === undefined || ref.high === undefined) return null;
  const span = ref.high - ref.low;
  if (span <= 0) return null;
  if (item.value >= ref.high - span * 0.1) {
    return { side: 'high', note: '已接近参考上限' };
  }
  if (item.value <= ref.low + span * 0.1) {
    return { side: 'low', note: '已接近参考下限' };
  }
  return null;
}

function buildPatterns(
  items: Map<string, ExamItem>,
  gender: Gender,
): AnalysisPattern[] {
  const patterns: AnalysisPattern[] = [];
  const has = (code: string) => items.has(code);
  const st = (code: string) => {
    const item = items.get(code);
    return item ? statusOf(item, gender) : 'none';
  };
  const val = (code: string) => {
    const item = items.get(code);
    return item ? `${INDICATOR_MAP[code]?.short ?? item.name} ${fmtItem(item)}` : '';
  };
  const bpHigh = st('sbp') === 'high' || st('dbp') === 'high';
  const bpText = [has('sbp') ? val('sbp') : '', has('dbp') ? val('dbp') : ''].filter(Boolean).join('、');

  if (bpHigh) {
    const serious = (items.get('sbp')?.value ?? 0) >= 160 || (items.get('dbp')?.value ?? 0) >= 100;
    patterns.push({
      key: 'bp',
      title: st('sbp') === 'high' && st('dbp') === 'high' ? '收缩压与舒张压均偏高' : '血压偏高',
      level: serious ? 'attention' : 'watch',
      summary: `${bpText || '本次血压'}，提示血压控制不理想。单次测量受情绪、睡眠和测量方式影响，需要家庭监测确认。`,
      advice: '连续 7 天早晚测量并记录；减少食盐和酒精、控制体重、规律有氧运动。若家庭血压平均 ≥135/85 mmHg，建议心内科就诊。',
    });
  }

  const glucoseHigh = st('fpg') === 'high' || st('hba1c') === 'high';
  if (glucoseHigh) {
    patterns.push({
      key: 'glucose',
      title: '血糖调节异常信号',
      level: st('fpg') === 'high' && st('hba1c') === 'high' ? 'attention' : 'watch',
      summary: `${[has('fpg') ? val('fpg') : '', has('hba1c') ? val('hba1c') : ''].filter(Boolean).join('、')}。空腹血糖和糖化血红蛋白一起看，更能反映近期血糖状态。`,
      advice: '复查空腹血糖与 HbA1c，必要时做 OGTT；减少含糖饮料和精制主食，餐后活动，超重者减重 5%–10%。',
    });
  }

  const lipidMix = st('ldl') === 'high' || (st('tg') === 'high' && st('hdl') === 'low');
  if (lipidMix) {
    patterns.push({
      key: 'lipid',
      title: '血脂组合异常',
      level: st('ldl') === 'high' && st('tg') === 'high' ? 'watch' : 'watch',
      summary: `${[has('ldl') ? val('ldl') : '', has('tg') ? val('tg') : '', has('hdl') ? val('hdl') : ''].filter(Boolean).join('、')}。LDL-C、甘油三酯和 HDL-C 需要放在一起评估心血管风险。`,
      advice: '减少饱和脂肪、反式脂肪和酒精，增加膳食纤维与鱼类；3 个月后复查血脂，是否需要药物由医生结合总体风险决定。',
    });
  }

  const metabolicCriteria: string[] = [];
  if (st('waist') === 'high') metabolicCriteria.push('腰围偏高');
  if (st('tg') === 'high') metabolicCriteria.push('甘油三酯偏高');
  if (st('hdl') === 'low') metabolicCriteria.push('HDL-C 偏低');
  if (bpHigh) metabolicCriteria.push('血压偏高');
  if (st('fpg') === 'high') metabolicCriteria.push('空腹血糖偏高');
  if (metabolicCriteria.length >= 3) {
    patterns.push({
      key: 'metabolic',
      title: '代谢综合征风险组合',
      level: 'attention',
      summary: `本次同时存在 ${metabolicCriteria.length} 项代谢相关异常：${metabolicCriteria.join('、')}。这是筛查层面的组合提示，不等于疾病诊断。`,
      advice: '建议系统评估血压、血糖、血脂和腰围，优先通过减重、饮食和运动干预；必要时由全科或内分泌科制定随访计划。',
    });
  }

  const liverEnzyme = st('alt') === 'high' || st('ast') === 'high' || st('ggt') === 'high';
  const adiposity = st('bmi') === 'high' || st('waist') === 'high' || st('tg') === 'high';
  if (liverEnzyme && adiposity) {
    patterns.push({
      key: 'fatty-liver',
      title: '代谢相关脂肪肝风险组合',
      level: 'watch',
      summary: '肝酶升高同时伴超重、腹型肥胖或甘油三酯升高，常见于代谢相关脂肪性肝病，也可能与饮酒或药物有关。',
      advice: '复查肝功能与腹部超声，近期避免饮酒和不明成分保健品；减重 5%–10% 通常能改善肝酶。',
    });
  } else if (st('alt') === 'high' && st('ast') === 'high') {
    patterns.push({
      key: 'liver-enzyme',
      title: '肝酶组合升高',
      level: 'watch',
      summary: 'ALT 与 AST 同时升高，提示肝细胞受损的可能性增加，需要结合 GGT、胆红素、饮酒史和用药史判断。',
      advice: '复查肝功能与腹部超声，避免饮酒和肝损伤药物，持续异常时消化内科评估。',
    });
  }

  if (st('creatinine') === 'high' || st('egfr') === 'low') {
    patterns.push({
      key: 'kidney',
      title: '肾功能指标异常',
      level: st('egfr') === 'low' ? 'attention' : 'watch',
      summary: `${[has('creatinine') ? val('creatinine') : '', has('egfr') ? val('egfr') : '', has('ua') ? val('ua') : ''].filter(Boolean).join('、')}。肌酐与 eGFR 需要结合尿检、血压和血糖一起判断。`,
      advice: '复查肾功能、尿常规和尿微量白蛋白；控制血压血糖，避免肾毒性药物；eGFR 持续 <60 时肾内科评估。',
    });
  } else if (st('ua') === 'high') {
    patterns.push({
      key: 'urate',
      title: '尿酸代谢偏高',
      level: 'watch',
      summary: `${val('ua')}。高尿酸与饮食、饮酒、体重和肾功能相关，即使没有痛风发作也值得干预。`,
      advice: '减少啤酒、海鲜、动物内脏和含糖饮料，保证饮水，复查血尿酸。',
    });
  }

  if (st('hgb') === 'low' || st('rbc') === 'low') {
    patterns.push({
      key: 'anemia',
      title: '贫血倾向',
      level: st('hgb') === 'low' ? 'attention' : 'watch',
      summary: `${[has('hgb') ? val('hgb') : '', has('rbc') ? val('rbc') : ''].filter(Boolean).join('、')}。需要结合 MCV、铁蛋白、叶酸和维生素 B12 判断贫血类型。`,
      advice: '查铁蛋白、叶酸和维生素 B12；女性需关注月经量，男性需排查消化道失血。',
    });
  }

  if (st('crp') === 'high' || st('wbc') === 'high') {
    patterns.push({
      key: 'inflammation',
      title: '炎症指标升高',
      level: st('crp') === 'high' && st('wbc') === 'high' ? 'attention' : 'watch',
      summary: `${[has('crp') ? val('crp') : '', has('wbc') ? val('wbc') : ''].filter(Boolean).join('、')}。感染、炎症、吸烟和肥胖都可引起升高。`,
      advice: '结合发热、咳嗽、疼痛等症状判断；有症状及时就诊，无症状可 1–2 周后复查。',
    });
  }

  if (st('tsh') === 'high' || st('tsh') === 'low') {
    patterns.push({
      key: 'thyroid',
      title: '甲状腺功能提示',
      level: 'watch',
      summary: `${val('tsh')}。TSH 异常需要结合 FT3、FT4 和甲状腺抗体判断，单次异常不等于甲状腺疾病。`,
      advice: '复查 TSH、FT3、FT4；伴心慌、怕冷、乏力、体重明显变化时内分泌科评估。',
    });
  }

  if (st('bmi') === 'high' && st('waist') === 'high') {
    patterns.push({
      key: 'obesity',
      title: '超重与中心性肥胖',
      level: 'watch',
      summary: `${val('bmi')}、${val('waist')}。腹部脂肪与血压、血糖、血脂和脂肪肝关系密切。`,
      advice: '以减重 5%–10% 为第一阶段目标，结合饮食调整和每周 150 分钟以上运动。',
    });
  }

  if (st('vitd') === 'low') {
    patterns.push({
      key: 'vitd',
      title: '维生素 D 不足',
      level: 'watch',
      summary: `${val('vitd')}。维生素 D 不足会影响骨骼、肌肉和免疫功能。`,
      advice: '在医生指导下补充维生素 D，保证适量日晒，3 个月后复查。',
    });
  }

  if (st('plt') === 'high' || st('plt') === 'low') {
    patterns.push({
      key: 'platelet',
      title: '血小板计数异常',
      level: 'watch',
      summary: `${val('plt')}。血小板受感染、炎症、缺铁、药物和血液系统因素影响。`,
      advice: '复查血常规；出现出血点、牙龈出血或瘀斑时及时就诊。',
    });
  }

  if (gender === 'male' && st('psa') === 'high') {
    patterns.push({
      key: 'psa',
      title: 'PSA 升高',
      level: 'attention',
      summary: `${val('psa')}。PSA 升高可能与前列腺增生、炎症或肿瘤有关，也受骑车、性生活影响。`,
      advice: '泌尿外科复查 PSA，必要时结合游离 PSA 和影像学检查。',
    });
  }

  return patterns
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'attention' ? -1 : 1))
    .slice(0, 5);
}

function buildComparison(
  report: ExamReport,
  previous: ExamReport | null,
  gender: Gender,
): AnalysisComparison[] {
  if (!previous) return [];
  const prevMap = new Map(previous.items.map((item) => [item.code, item]));
  const rows: AnalysisComparison[] = [];

  for (const item of report.items) {
    const prev = prevMap.get(item.code);
    if (!prev) continue;
    const def = INDICATOR_MAP[item.code];
    const currentStatus = statusOf(item, gender);
    const previousStatus = statusOf(prev, gender);
    const delta = item.value - prev.value;
    let tag: AnalysisComparison['tag'];
    let note: string;

    if (currentStatus !== 'normal' && previousStatus === 'normal') {
      tag = 'new';
      note = '新出现异常';
    } else if (currentStatus === 'normal' && previousStatus !== 'normal') {
      tag = 'back';
      note = '回到参考范围';
    } else if (currentStatus !== 'normal' && previousStatus !== 'normal') {
      const currentDistance = distanceBeyond(item, gender);
      const previousDistance = distanceBeyond(prev, gender);
      if (currentDistance > previousDistance + 1e-9) {
        tag = 'worse';
        note = '异常程度较上次加重';
      } else if (currentDistance < previousDistance - 1e-9) {
        tag = 'better';
        note = '异常程度较上次减轻';
      } else {
        tag = 'shift';
        note = '与上次基本持平';
      }
    } else {
      const ref = refFor(item, gender);
      const span = ref.high !== undefined && ref.low !== undefined ? ref.high - ref.low : 0;
      const threshold = span > 0 ? span * 0.1 : Math.abs(prev.value) * 0.1;
      if (Math.abs(delta) < threshold) continue;
      tag = 'shift';
      note = delta > 0 ? '较上次升高' : '较上次降低';
    }

    rows.push({
      code: item.code,
      name: def?.name ?? item.name,
      short: def?.short ?? item.name,
      unit: item.unit,
      current: item.value,
      previous: prev.value,
      currentDate: report.date,
      previousDate: previous.date,
      delta,
      tag,
      note,
    });
  }

  const priority: Record<AnalysisComparison['tag'], number> = {
    new: 0,
    worse: 1,
    back: 2,
    better: 3,
    shift: 4,
  };
  const sorted = rows.sort((a, b) => priority[a.tag] - priority[b.tag] || Math.abs(b.delta) - Math.abs(a.delta));
  // Keep the clinically meaningful rows first, but never let the list get long.
  return sorted.slice(0, 8);
}

function buildLifestyle(
  profile: Profile | null,
  abnormalCodes: Set<string>,
  bpHigh: boolean,
): string[] {
  if (!profile) {
    return ['完善健康档案（吸烟、饮酒、运动、睡眠和饮食）后，解读会结合你的生活方式给出更具体的建议。'];
  }
  const answers = profile.answers;
  const num = (key: string) => Number(answers[key] ?? 0);
  const text = (key: string) => (typeof answers[key] === 'string' ? (answers[key] as string) : '');
  const notes: Array<{ priority: number; text: string }> = [];
  const push = (priority: number, content: string) => notes.push({ priority, text: content });

  const metabolic = ['fpg', 'hba1c', 'tg', 'ldl', 'tc', 'ua', 'bmi', 'waist'].some((c) => abnormalCodes.has(c));
  const liver = ['alt', 'ast', 'ggt'].some((c) => abnormalCodes.has(c));

  if (text('smokeStatus') === 'current') {
    push(metabolic || liver || bpHigh ? 92 : 60, '目前吸烟。戒烟是同时改善血压、血脂、肝功能和整体心血管风险最有效的一步，可咨询戒烟门诊或使用戒烟药物。');
  } else if (text('smokeStatus') === 'former') {
    push(20, '已经戒烟，这是对心血管和肝脏非常有益的改变，继续保持。');
  }

  if (num('drinkFreq') >= 3 || num('binge') >= 2) {
    push(liver || metabolic || bpHigh ? 88 : 62, '饮酒频率较高。酒精会影响血压、甘油三酯、尿酸和肝酶，建议记录每周饮酒量并逐步减量，尝试每周设置 2–3 天无酒日。');
  } else if (num('drinkFreq') >= 1 && (liver || abnormalCodes.has('ua') || abnormalCodes.has('tg'))) {
    push(72, '目前有饮酒习惯。结合本次指标，建议近期减少饮酒，复查前至少 3 天不饮酒，以免影响肝酶、尿酸和甘油三酯结果。');
  }

  const weeklyMinutes =
    num('vigDays') * num('vigMin') + num('modDays') * num('modMin') + num('walkDays') * num('walkMin');
  if (weeklyMinutes > 0 && weeklyMinutes < 150) {
    push(metabolic || bpHigh ? 78 : 58, `按问卷估算每周活动约 ${Math.round(weeklyMinutes)} 分钟，低于 150 分钟的建议量。可以从每天快走 20–30 分钟开始，逐步增加到每周 5 天。`);
  } else if (weeklyMinutes >= 300) {
    push(15, '每周活动量较充足，继续保持；注意久坐间隙活动和力量训练。');
  }

  if (num('sittingHours') >= 8) {
    push(50, `每天久坐约 ${num('sittingHours')} 小时。建议每 60 分钟起身活动 3–5 分钟，久坐与血糖、血脂和腰围增加相关。`);
  }

  const sleepHours = num('sleepHours');
  if (sleepHours > 0 && sleepHours < 7) {
    push(metabolic || bpHigh ? 76 : 55, `平均睡眠约 ${sleepHours} 小时，偏少。睡眠不足会影响血糖、血压和食欲调节，建议固定作息并争取 7–8 小时。`);
  } else if (sleepHours > 9) {
    push(40, `平均睡眠约 ${sleepHours} 小时，偏长。若同时存在白天疲倦或打鼾，建议评估睡眠质量。`);
  }
  if (num('sleepLatency') >= 30 || num('awakenings') >= 2) {
    push(52, '入睡时间较长或夜间易醒。睡前 1 小时减少屏幕和咖啡因，必要时评估睡眠问题。');
  }
  if (text('apnea') === 'yes' || text('snore') === 'often' || ['often', 'always'].includes(text('daytimeSleepy'))) {
    push(70, '存在打鼾、呼吸暂停或白天嗜睡迹象，可能与睡眠呼吸暂停有关，建议到呼吸科或睡眠门诊评估。');
  }

  if (text('salt') === 'salty') {
    push(bpHigh ? 84 : 48, '口味偏咸。建议每日食盐控制在 5 g 以内，少用酱油、腌制品和加工食品，多使用香辛料调味。');
  }
  if (num('sugary') >= 3) {
    push(abnormalCodes.has('fpg') || abnormalCodes.has('tg') || abnormalCodes.has('ua') ? 80 : 50, '含糖饮料或甜点频率较高。建议用水、无糖茶替代，减少果糖对血糖、甘油三酯和尿酸的影响。');
  }
  if (num('fried') >= 3) {
    push(abnormalCodes.has('ldl') || abnormalCodes.has('tg') || liver ? 74 : 46, '油炸或烧烤食品频率较高。建议改为蒸、煮、炖，减少饱和脂肪和晚期糖基化产物。');
  }
  if (num('redMeat') >= 3) {
    push(abnormalCodes.has('ldl') || abnormalCodes.has('ua') ? 64 : 40, '红肉摄入偏多。可以用鱼、豆制品和禽肉替代部分红肉，减少饱和脂肪和嘌呤摄入。');
  }
  if (num('veg') <= 1 || num('fruit') <= 1) {
    push(45, '蔬菜或水果摄入偏少。建议每天蔬菜 300–500 g、水果 200–350 g，增加膳食纤维和钾。');
  }

  const stress = num('pss1') + num('pss2') + num('pss3') + num('pss4');
  if (stress >= 10) {
    push(bpHigh || sleepHours < 7 ? 66 : 44, '压力感知评分偏高。长期压力会影响血压、睡眠和饮食选择，建议安排规律的运动、放松练习，必要时寻求专业支持。');
  }

  const sorted = notes.sort((a, b) => b.priority - a.priority).slice(0, 4).map((n) => n.text);
  if (!sorted.length) {
    return ['生活方式问卷未见明显高风险项。保持规律作息、均衡饮食和每周 150 分钟运动即可，3–6 个月后复查。'];
  }
  return sorted;
}

function buildFollowUps(
  report: ExamReport,
  findings: AnalysisFinding[],
  patterns: AnalysisPattern[],
  gender: Gender,
): string[] {
  const followUps: string[] = [];
  const add = (text: string) => {
    if (text && !followUps.includes(text)) followUps.push(text);
  };
  const codes = new Set(findings.map((f) => f.code));
  const values = new Map(report.items.map((item) => [item.code, item.value]));

  if (codes.has('sbp') || codes.has('dbp')) {
    add('连续 7 天家庭血压监测（早晚各 1 次），若平均 ≥135/85 mmHg 建议心内科就诊。');
  }
  if (codes.has('fpg') || codes.has('hba1c')) {
    add('复查空腹血糖与糖化血红蛋白；若空腹血糖 ≥7.0 mmol/L 或 HbA1c ≥6.5%，建议内分泌科评估。');
  }
  if (codes.has('ldl') || codes.has('tc')) {
    add('3 个月后复查血脂四项；合并高血压、糖尿病或吸烟时，请医生评估降脂治疗。');
  }
  if (codes.has('tg')) {
    const tg = values.get('tg') ?? 0;
    add(
      tg >= 5.6
        ? '甘油三酯明显升高，建议尽快复查并严格戒酒、低脂饮食（明显升高有急性胰腺炎风险）。'
        : '复查血脂前空腹 10–12 小时并 3 天不饮酒，减少含糖饮料和精制碳水。',
    );
  }
  if (codes.has('ua')) {
    add('复查血尿酸；减少啤酒、海鲜、动物内脏和含糖饮料，心肾功能允许时保证每日饮水 2000 ml 左右。');
  }
  if (codes.has('alt') || codes.has('ast') || codes.has('ggt')) {
    add('复查肝功能与腹部超声，近期避免饮酒和不明成分保健品/药物。');
  }
  if (codes.has('creatinine') || codes.has('egfr') || codes.has('bun')) {
    add('复查肾功能、尿常规和尿微量白蛋白；持续异常时肾内科评估。');
  }
  if (codes.has('hgb') || codes.has('rbc')) {
    add('查铁蛋白、叶酸和维生素 B12，明确贫血原因；必要时血液科就诊。');
  }
  if (codes.has('wbc')) {
    add('结合症状复查血常规及分类；伴发热、咳嗽、腹痛等及时就诊。');
  }
  if (codes.has('plt')) {
    add('复查血常规；出现出血点、牙龈出血或瘀斑时及时就诊。');
  }
  if (codes.has('tsh')) {
    add('复查 TSH、FT3、FT4，必要时内分泌科评估。');
  }
  if (codes.has('vitd')) {
    add('复查 25-羟维生素 D；在医生指导下补充，并保证适量日晒。');
  }
  if (codes.has('crp')) {
    add('结合症状复查 hs-CRP；持续升高需排查感染或慢性炎症。');
  }
  if (gender === 'male' && codes.has('psa')) {
    add('泌尿外科复查 PSA，必要时结合游离 PSA 和影像学检查。');
  }
  if (codes.has('bmi') || codes.has('waist')) {
    add('以减重 5%–10% 为第一阶段目标，3 个月后复查体重、腰围、血压、血糖和血脂。');
  }
  if (patterns.some((p) => p.level === 'attention')) {
    add('本次有需要重点关注的指标，建议 2–4 周内到相应专科复核，并携带既往报告。');
  }
  add('单次报告不能替代医学诊断；如有明显不适或指标持续异常，请及时到正规医疗机构就诊。');

  return followUps.slice(0, 7);
}

export function analyzeReport(
  report: ExamReport,
  previous: ExamReport | null,
  profile: Profile | null,
  gender: Gender,
): ReportAnalysis {
  const items = new Map(report.items.map((item) => [item.code, item]));
  const findings: AnalysisFinding[] = [];
  const watch: AnalysisWatch[] = [];

  for (const item of report.items) {
    const status = statusOf(item, gender);
    if (status === 'normal') {
      const near = nearBoundary(item, gender);
      if (near) {
        watch.push({
          code: item.code,
          name: item.name,
          short: INDICATOR_MAP[item.code]?.short ?? item.name,
          value: item.value,
          unit: item.unit,
          side: near.side,
          ref: refLabel(item, gender),
          note: near.note,
        });
      }
      continue;
    }
    const insight = insightFor(item, status);
    const ref = refFor(item, gender);
    findings.push({
      code: item.code,
      name: INDICATOR_MAP[item.code]?.name ?? item.name,
      short: INDICATOR_MAP[item.code]?.short ?? item.name,
      value: item.value,
      unit: item.unit,
      status,
      level: severityOf(item, gender, status),
      ref: refLabel(item, gender),
      refLow: ref.low,
      refHigh: ref.high,
      meaning: insight.meaning,
      causes: insight.causes,
      actions: insight.actions,
    });
  }

  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'attention' ? -1 : 1));

  const patterns = buildPatterns(items, gender);
  const comparison = buildComparison(report, previous, gender);
  const abnormalCodes = new Set(findings.map((f) => f.code));
  const bpHigh = statusOf(items.get('sbp') ?? { code: 'sbp', name: '收缩压', value: 0, unit: 'mmHg' }, gender) === 'high'
    || statusOf(items.get('dbp') ?? { code: 'dbp', name: '舒张压', value: 0, unit: 'mmHg' }, gender) === 'high';
  const lifestyle = buildLifestyle(profile, abnormalCodes, bpHigh);
  const followUps = buildFollowUps(report, findings, patterns, gender);

  const normalCount = report.items.length - findings.length;
  const abnormalCount = findings.length;
  const watchCount = watch.length;
  const attentionCount = findings.filter((f) => f.level === 'attention').length;

  let headline: string;
  let summary: string;

  if (!report.items.length) {
    headline = '还没有可分析的结构化指标';
    summary = report.attachments.length
      ? '这份报告目前只归档了附件。可以先识别附件中的文字并回填指标，或粘贴报告文字、手动录入，之后系统会生成逐项解读、历史对比和复查建议。'
      : '录入至少一项指标后，系统会生成逐项解读、组合提示、历史对比和复查建议。';
  } else if (!findings.length) {
    headline = '本次指标整体平稳';
    summary = `本次共录入 ${report.items.length} 项结构化指标，均在参考范围内${
      watchCount ? `；其中 ${watchCount} 项已接近参考边界，适合提前调整生活方式` : ''
    }。${patterns.length ? `组合分析提示：${patterns.map((p) => p.title).join('、')}。` : ''}建议保持规律体检，并结合生活方式继续观察。`;
  } else {
    headline = attentionCount
      ? `有 ${abnormalCount} 项指标超出参考范围，其中 ${attentionCount} 项需要重点关注`
      : `有 ${abnormalCount} 项指标轻度偏离参考范围`;
    const top = findings
      .slice(0, 3)
      .map((f) => `${f.short} ${formatValue(INDICATOR_MAP[f.code], f.value)} ${f.unit}`)
      .join('、');
    const patternText = patterns.length ? `组合分析提示${patterns[0].title}${patterns.length > 1 ? `、${patterns[1].title}` : ''}。` : '';
    const compareText = previous
      ? `与 ${dateShort(previous.date)} 的报告相比，${
          comparison.some((c) => c.tag === 'new')
            ? '出现新的异常指标'
            : comparison.some((c) => c.tag === 'worse')
              ? '部分异常指标较上次加重'
              : comparison.some((c) => c.tag === 'back' || c.tag === 'better')
                ? '部分指标较上次改善'
                : '主要指标变化不大'
        }。`
      : '';
    summary = `本次共 ${report.items.length} 项指标，其中 ${abnormalCount} 项超出参考范围：${top}${abnormalCount > 3 ? ' 等' : ''}。${patternText}${compareText}单次异常不等于疾病诊断，建议结合症状、既往趋势和医生意见判断。`;
  }

  return {
    hasData: report.items.length > 0,
    headline,
    summary,
    findings,
    watch: watch.slice(0, 4),
    patterns,
    comparison,
    comparisonDate: previous?.date,
    lifestyle,
    followUps,
    normalCount,
    abnormalCount,
    coverageNote: `解读依据：本次 ${report.items.length} 项指标${previous ? `、${dateShort(previous.date)} 的历史报告` : '、暂无历史报告'}${
      profile ? '、健康档案问卷' : '、尚未完善健康档案'
    }。`,
  };
}

export function analysisToText(report: ExamReport, analysis: ReportAnalysis): string {
  const lines: string[] = [];
  lines.push(`【${report.type}报告 · 智能解读】`);
  lines.push(`${dateShort(report.date)}${report.institution ? ` · ${report.institution}` : ''}`);
  lines.push('');
  lines.push(analysis.headline);
  lines.push(analysis.summary);

  if (analysis.findings.length) {
    lines.push('');
    lines.push('一、异常指标解读');
    analysis.findings.forEach((f, index) => {
      lines.push(
        `${index + 1}. ${f.name} ${formatValue(INDICATOR_MAP[f.code], f.value)} ${f.unit}（${
          f.status === 'high' ? '偏高' : '偏低'
        }，参考 ${f.ref}）`,
      );
      lines.push(`   含义：${f.meaning}`);
      lines.push(`   可能相关：${f.causes.join('；')}`);
      lines.push(`   建议：${f.actions.join('；')}`);
    });
  }

  if (analysis.watch.length) {
    lines.push('');
    lines.push('二、临界提醒');
    analysis.watch.forEach((w) => {
      lines.push(
        `· ${w.name} ${formatValue(INDICATOR_MAP[w.code], w.value)} ${w.unit}（参考 ${w.ref}，${w.note}）`,
      );
    });
  }

  if (analysis.patterns.length) {
    lines.push('');
    lines.push('三、组合提示');
    analysis.patterns.forEach((p) => {
      lines.push(`· ${p.title}：${p.summary}`);
      lines.push(`  建议：${p.advice}`);
    });
  }

  if (analysis.comparison.length) {
    lines.push('');
    lines.push(`四、与 ${dateShort(analysis.comparisonDate)} 的报告对比`);
    analysis.comparison.forEach((c) => {
      lines.push(
        `· ${c.name}：${formatValue(INDICATOR_MAP[c.code], c.previous)} → ${formatValue(
          INDICATOR_MAP[c.code],
          c.current,
        )} ${c.unit}（${c.note}）`,
      );
    });
  }

  if (analysis.lifestyle.length) {
    lines.push('');
    lines.push('五、生活方式提示');
    analysis.lifestyle.forEach((note) => lines.push(`· ${note}`));
  }

  if (analysis.followUps.length) {
    lines.push('');
    lines.push('六、建议复查与就医');
    analysis.followUps.forEach((note) => lines.push(`· ${note}`));
  }

  lines.push('');
  lines.push('说明：以上由本机离线规则引擎根据指标、参考范围、历史报告和健康档案生成，不构成医学诊断或治疗建议。');
  return lines.join('\n');
}

/**
 * 生成一份可打印 / 另存为 PDF 的解读报告 HTML 片段。
 * 外层包裹和样式由调用方负责注入（以支持打印专用 CSS）。
 */
export function analysisToHtml(
  report: ExamReport,
  analysis: ReportAnalysis,
  gender: Gender = 'male',
  previous?: ExamReport | null,
): string {
  // 计算超出百分比（给箭头徽章用）
  const excessPct = (value: number, status: 'high' | 'low', refLow?: number, refHigh?: number): number | null => {
    if (status === 'high' && refHigh !== undefined && refHigh > 0) return ((value - refHigh) / refHigh) * 100;
    if (status === 'low' && refLow !== undefined && refLow > 0) return ((refLow - value) / refLow) * 100;
    return null;
  };

  // ---- 头图 ----
  const header = `
<div class="pr-header">
  <div class="pr-eyebrow">健康档案 · 智能解读报告</div>
  <h1 class="pr-title">${report.type}报告解读</h1>
  <div class="pr-meta">
    <span>${dateCN(report.date)}</span>
    ${report.institution ? `<span>· ${report.institution}</span>` : ''}
    ${previous ? `<span>· 对比 ${dateShort(previous.date)}</span>` : ''}
  </div>
</div>`;

  // ---- 概览统计 ----
  const statBadges = [
    { label: '结构化指标', value: report.items.length },
    { label: '超出参考范围', value: analysis.abnormalCount, tone: analysis.abnormalCount ? 'warn' : 'good' },
    { label: '临界提醒', value: analysis.watch.length },
    { label: '原始附件', value: report.attachments.length },
  ];
  const statsHtml = `
<div class="pr-stats">
  ${statBadges
    .map(
      (s) =>
        `<div class="pr-stat ${s.tone ? `pr-stat-${s.tone}` : ''}">
          <div class="pr-stat-val">${s.value}</div>
          <div class="pr-stat-label">${s.label}</div>
        </div>`,
    )
    .join('')}
</div>`;

  // ---- 头条 + 摘要 ----
  const headlineTone = analysis.abnormalCount ? 'warn' : 'good';
  const summaryHtml = `
<section class="pr-section">
  <div class="pr-headline pr-headline-${headlineTone}">
    ${analysis.headline}
  </div>
  <p class="pr-summary">${analysis.summary}</p>
  <p class="pr-coverage">${analysis.coverageNote}</p>
</section>`;

  // ---- 异常指标逐项解读 ----
  let findingsHtml = '';
  if (analysis.findings.length) {
    findingsHtml = `
<section class="pr-section">
  <h2 class="pr-h2">一、异常指标逐项解读</h2>
  <div class="pr-findings">
    ${analysis.findings
      .map((f) => {
        const pct = excessPct(f.value, f.status, f.refLow, f.refHigh);
        const badge = f.status === 'high'
          ? `<span class="pr-badge pr-badge-bad">↑ 偏高${pct !== null ? ` · ${pct.toFixed(1)}%` : ''}</span>`
          : `<span class="pr-badge pr-badge-warn">↓ 偏低${pct !== null ? ` · ${pct.toFixed(1)}%` : ''}</span>`;
        const attention = f.level === 'attention' ? `<span class="pr-badge pr-badge-serious">重点关注</span>` : '';
        return `
<article class="pr-finding pr-finding-${f.level}">
  <header class="pr-finding-head">
    <div class="pr-finding-title">${f.name}</div>
    <div class="pr-finding-value">${formatValue(INDICATOR_MAP[f.code], f.value)} <span class="pr-unit">${f.unit}</span></div>
    ${badge}
    ${attention}
    <span class="pr-ref">参考 ${f.ref}</span>
  </header>
  <p class="pr-meaning">${f.meaning}</p>
  <div class="pr-finding-grid">
    <div>
      <div class="pr-sub-label">可能相关</div>
      <ul class="pr-list">${f.causes.map((c) => `<li>${c}</li>`).join('')}</ul>
    </div>
    <div>
      <div class="pr-sub-label">可以怎么做</div>
      <ul class="pr-list">${f.actions.map((a) => `<li>${a}</li>`).join('')}</ul>
    </div>
  </div>
</article>`;
      })
      .join('')}
  </div>
</section>`;
  }

  // ---- 临界提醒 ----
  let watchHtml = '';
  if (analysis.watch.length) {
    watchHtml = `
<section class="pr-section">
  <h2 class="pr-h2">二、临界提醒</h2>
  <p class="pr-muted">仍在参考范围内，但已接近边界，适合提前调整生活方式。</p>
  <div class="pr-chips">
    ${analysis.watch
      .map(
        (w) =>
          `<span class="pr-chip">${w.short} ${formatValue(INDICATOR_MAP[w.code], w.value)} ${w.unit} · ${w.note}</span>`,
      )
      .join('')}
  </div>
</section>`;
  }

  // ---- 组合提示 ----
  let patternsHtml = '';
  if (analysis.patterns.length) {
    patternsHtml = `
<section class="pr-section">
  <h2 class="pr-h2">${analysis.watch.length ? '三' : '二'}、组合提示</h2>
  <div class="pr-patterns">
    ${analysis.patterns
      .map(
        (p) => `
<div class="pr-pattern pr-pattern-${p.level}">
  <div class="pr-pattern-head">
    <div class="pr-pattern-title">${p.title}</div>
    ${p.level === 'attention' ? `<span class="pr-badge pr-badge-serious">重点关注</span>` : ''}
  </div>
  <p class="pr-pattern-summary">${p.summary}</p>
  <p class="pr-pattern-advice">💡 ${p.advice}</p>
</div>`,
      )
      .join('')}
  </div>
</section>`;
  }

  // ---- 与上次对比 ----
  let compareHtml = '';
  if (analysis.comparison.length) {
    const cols = `
<tr>
  <th>指标</th>
  <th class="right">上次 ${analysis.comparisonDate ? `(${dateShort(analysis.comparisonDate)})` : ''}</th>
  <th class="right">本次</th>
  <th>变化</th>
</tr>`;
    const rows = analysis.comparison
      .map((c) => {
        const toneClass =
          c.tag === 'new' || c.tag === 'worse'
            ? 'pr-tag-bad'
            : c.tag === 'back' || c.tag === 'better'
              ? 'pr-tag-good'
              : 'pr-tag-neutral';
        return `
<tr>
  <td>${c.name}</td>
  <td class="right pr-muted">${formatValue(INDICATOR_MAP[c.code], c.previous)} ${c.unit}</td>
  <td class="right pr-current">${formatValue(INDICATOR_MAP[c.code], c.current)} ${c.unit}</td>
  <td><span class="pr-tag ${toneClass}">${c.note}</span>${c.delta !== 0 ? `<span class="pr-muted"> ${c.delta > 0 ? '+' : ''}${formatValue(INDICATOR_MAP[c.code], c.delta)}</span>` : ''}</td>
</tr>`;
      })
      .join('');
    const offset = analysis.findings.length ? 2 : 1;
    const num = analysis.watch.length && analysis.patterns.length ? '四' : analysis.patterns.length || analysis.watch.length ? '三' : '二';
    compareHtml = `
<section class="pr-section">
  <h2 class="pr-h2">${num}、与上次报告对比</h2>
  <table class="pr-table">
    <thead>${cols}</thead>
    <tbody>${rows}</tbody>
  </table>
</section>`;
  }

  // ---- 建议复查与就医 ----
  let followHtml = '';
  if (analysis.followUps.length) {
    const idx = 1 + (analysis.findings.length ? 1 : 0) + (analysis.watch.length ? 1 : 0) + (analysis.patterns.length ? 1 : 0) + (analysis.comparison.length ? 1 : 0);
    const cnNums = ['一', '二', '三', '四', '五', '六', '七', '八'];
    followHtml = `
<section class="pr-section">
  <h2 class="pr-h2">${cnNums[idx] ?? String(idx + 1)}、建议复查与就医</h2>
  <ol class="pr-ordered">
    ${analysis.followUps.map((f) => `<li>${f}</li>`).join('')}
  </ol>
</section>`;
  }

  // ---- 指标总表 ----
  const items = report.items
    .map((item) => {
      const def = INDICATOR_MAP[item.code];
      const statusText = (() => {
        if (analysis.findings.some((f) => f.code === item.code)) return analysis.findings.find((f) => f.code === item.code)!;
        return null;
      })();
      const isNormal = !statusText;
      const refLow = item.refLow ?? def?.ref(gender ?? 'male').low;
      const refHigh = item.refHigh ?? def?.ref(gender ?? 'male').high;
      const statusLabel = isNormal ? '正常' : statusText!.status === 'high' ? '偏高' : '偏低';
      const statusTone = isNormal ? 'good' : statusText!.level === 'attention' ? 'serious' : 'bad';
      const pct = !isNormal && statusText ? excessPct(statusText.value, statusText.status, statusText.refLow, statusText.refHigh) : null;
      return `
<tr>
  <td>${def?.name ?? item.name}</td>
  <td class="right">${formatValue(def, item.value)} <span class="pr-muted">${item.unit}</span></td>
  <td class="pr-muted">${rangeText(refLow, refHigh)}</td>
  <td><span class="pr-badge pr-badge-${statusTone}">${statusLabel}</span>${pct !== null ? `<span class="pr-muted"> ${statusText!.status === 'high' ? '↑' : '↓'} ${pct.toFixed(1)}%</span>` : ''}</td>
</tr>`;
    })
    .join('');
  const allItemsHtml = `
<section class="pr-section">
  <h2 class="pr-h2">附：本次全部指标</h2>
  <table class="pr-table">
    <thead><tr><th>指标</th><th class="right">结果</th><th>参考范围</th><th>状态</th></tr></thead>
    <tbody>${items}</tbody>
  </table>
</section>`;

  // ---- 免责 ----
  const footer = `
<footer class="pr-footer">
  本报告由本机离线规则引擎根据指标、参考范围、历史报告和健康档案生成，不构成医学诊断或治疗建议。
  如有明显不适或指标持续异常，请及时到正规医疗机构就诊。
</footer>`;

  return `${header}${statsHtml}${summaryHtml}${findingsHtml}${watchHtml}${patternsHtml}${compareHtml}${followHtml}${allItemsHtml}${footer}`;
}

export function analysisPrintWindow(
  report: ExamReport,
  analysis: ReportAnalysis,
  gender: Gender = 'male',
  previous?: ExamReport | null,
): void {
  const html = analysisToHtml(report, analysis, gender, previous);
  const printCss = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif;
  color: #1a1a1a;
  background: #fff;
  margin: 0;
  padding: 28px 36px;
  font-size: 13px;
  line-height: 1.6;
}
.pr-header { border-bottom: 2px solid #111; padding-bottom: 14px; margin-bottom: 18px; }
.pr-eyebrow { font-size: 11px; color: #888; letter-spacing: 0.08em; text-transform: uppercase; }
.pr-title { font-size: 22px; font-weight: 700; margin: 4px 0 6px; }
.pr-meta { font-size: 12.5px; color: #555; }
.pr-meta span + span { margin-left: 8px; }

.pr-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 14px 0 18px; }
.pr-stat { border: 1px solid #e4e4e4; border-radius: 8px; padding: 10px 12px; background: #fafafa; }
.pr-stat-val { font-size: 22px; font-weight: 700; }
.pr-stat-label { font-size: 11.5px; color: #666; margin-top: 2px; }
.pr-stat-warn { background: #fff7e6; border-color: #ffd591; }
.pr-stat-warn .pr-stat-val { color: #b97a00; }
.pr-stat-good { background: #f0f9eb; border-color: #b7eb8f; }
.pr-stat-good .pr-stat-val { color: #389e0d; }

.pr-section { margin-top: 18px; page-break-inside: avoid; }
.pr-h2 { font-size: 14.5px; font-weight: 700; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 1px solid #eee; }
.pr-headline { font-size: 13.5px; font-weight: 650; padding: 10px 14px; border-radius: 6px; margin-bottom: 8px; }
.pr-headline-warn { background: #fff7e6; border-left: 3px solid #fa8c16; color: #874d00; }
.pr-headline-good { background: #f6ffed; border-left: 3px solid #52c41a; color: #237804; }
.pr-summary { font-size: 12.8px; color: #333; margin: 6px 0; }
.pr-coverage { font-size: 11.5px; color: #999; margin: 4px 0 0; }

.pr-findings { display: flex; flex-direction: column; gap: 10px; }
.pr-finding { border: 1px solid #eee; border-radius: 8px; padding: 12px 14px; background: #fff; page-break-inside: avoid; }
.pr-finding-attention { border-left: 3px solid #f5222d; }
.pr-finding-watch { border-left: 3px solid #faad14; }
.pr-finding-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pr-finding-title { font-weight: 650; font-size: 13px; }
.pr-finding-value { font-size: 13px; font-weight: 700; }
.pr-unit { color: #888; font-weight: 400; font-size: 11.5px; }
.pr-ref { margin-left: auto; font-size: 11.5px; color: #999; }
.pr-badge { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 999px; line-height: 1.4; }
.pr-badge-bad { background: #fff1f0; color: #cf1322; border: 1px solid #ffa39e; }
.pr-badge-warn { background: #fffbe6; color: #d48806; border: 1px solid #ffe58f; }
.pr-badge-good { background: #f6ffed; color: #389e0d; border: 1px solid #b7eb8f; }
.pr-badge-serious { background: #f5222d; color: #fff; }
.pr-meaning { font-size: 12.5px; color: #333; margin: 8px 0; line-height: 1.6; }
.pr-finding-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 8px; }
.pr-sub-label { font-size: 11.5px; font-weight: 600; color: #666; margin-bottom: 2px; }
.pr-list { margin: 0; padding-left: 16px; font-size: 12px; color: #444; }
.pr-list li { margin-bottom: 2px; }

.pr-muted { color: #999; font-size: 11.5px; }
.pr-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.pr-chip { font-size: 11.5px; padding: 3px 8px; background: #f5f5f5; border-radius: 999px; color: #444; }

.pr-patterns { display: flex; flex-direction: column; gap: 8px; }
.pr-pattern { border-radius: 8px; padding: 10px 14px; background: #fafafa; border: 1px solid #eee; page-break-inside: avoid; }
.pr-pattern-attention { background: #fff1f0; border-color: #ffa39e; }
.pr-pattern-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.pr-pattern-title { font-weight: 650; font-size: 12.8px; }
.pr-pattern-summary { font-size: 12.5px; color: #333; margin: 0 0 4px; }
.pr-pattern-advice { font-size: 12px; color: #555; margin: 0; }

.pr-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.pr-table th, .pr-table td { border-bottom: 1px solid #eee; padding: 6px 8px; text-align: left; }
.pr-table th { font-weight: 600; color: #666; background: #fafafa; }
.pr-table td.right, .pr-table th.right { text-align: right; }
.pr-current { font-weight: 650; }
.pr-tag { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; }
.pr-tag-bad { background: #fff1f0; color: #cf1322; }
.pr-tag-good { background: #f6ffed; color: #389e0d; }
.pr-tag-neutral { background: #f5f5f5; color: #555; }

.pr-ordered { margin: 0; padding-left: 20px; }
.pr-ordered li { margin-bottom: 4px; font-size: 12.5px; }

.pr-footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #eee; font-size: 11px; color: #999; text-align: center; }

@media print {
  @page { margin: 16mm 14mm; }
  body { padding: 0; font-size: 12px; }
  .pr-section { page-break-inside: avoid; }
}
`;

  const win = window.open('', '_blank', 'width=900,height=1200');
  if (!win) return;
  win.document.write(`<!doctype html><html><head>
<meta charset="utf-8">
<title>${report.type}报告解读 · ${dateShort(report.date)}</title>
<style>${printCss}</style>
</head><body class="print-report">${html}
<script>
window.onload = function() { window.print(); };
<\/script>
</body></html>`);
  win.document.close();
}

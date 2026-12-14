/**
 * 风险评估报告导出：把 computeRisk 的结果渲染成可直接打印/存 PDF 的 HTML 报告
 * （总分仪表盘 + 风险卡片 + 筛查计划）。用字符串拼接 HTML 而非 React 组件，
 * 是为了让打印与预览环境稳定渲染。
 */
import type { Profile, RiskAssessment, RiskFinding, RiskLevel } from '../types';
import { riskDomainScores, screeningPlan } from './risk';
import { ageText, todayCN } from './format';

const LEVEL_TEXT: Record<RiskLevel, string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

const LEVEL_COLOR: Record<RiskLevel, string> = {
  high: '#cf1322',
  medium: '#d48806',
  low: '#389e0d',
};

const LEVEL_SOFT: Record<RiskLevel, string> = {
  high: '#fff1f0',
  medium: '#fffbe6',
  low: '#f6ffed',
};

const PRIORITY_TEXT: Record<'routine' | 'recommended' | 'important', string> = {
  important: '重点关注',
  recommended: '建议',
  routine: '常规',
};

/** 总分仪表盘（纯 CSS 环形，避免打印/预览环境不渲染内联 SVG） */
function scoreGauge(score: number, level: RiskLevel): string {
  const deg = (Math.max(0, Math.min(100, score)) / 100) * 360;
  return `
<div class="rr-gauge" style="background:conic-gradient(${LEVEL_COLOR[level]} ${deg.toFixed(1)}deg, #eceff1 ${deg.toFixed(1)}deg)">
  <div class="rr-gauge-center">
    <div class="rr-gauge-score">${score}</div>
    <div class="rr-gauge-unit">/ 100</div>
  </div>
</div>`;
}

function findingCard(f: RiskFinding): string {
  const evidence = f.evidence.length
    ? `<div class="rr-evidence">${f.evidence.map((e) => `<span class="rr-chip">${e}</span>`).join('')}</div>`
    : '';
  const advice = f.advice.length
    ? `<div class="rr-block">
        <div class="rr-block-label">建议怎么做</div>
        <ul class="rr-list">${f.advice.map((a) => `<li>${a}</li>`).join('')}</ul>
      </div>`
    : '';
  const followUp = f.followUp
    ? `<div class="rr-followup"><b>复查建议：</b>${f.followUp}</div>`
    : '';
  return `
<article class="rr-finding" style="border-left-color:${LEVEL_COLOR[f.level]}">
  <div class="rr-finding-head">
    <span class="rr-finding-title">${f.title}</span>
    <span class="rr-badge" style="background:${LEVEL_SOFT[f.level]};color:${LEVEL_COLOR[f.level]}">${LEVEL_TEXT[f.level]}</span>
    <span class="rr-domain">${f.domain}</span>
  </div>
  <p class="rr-summary-line">${f.summary}</p>
  ${evidence}
  ${advice}
  ${followUp}
</article>`;
}

/** 组装风险评估报告的 HTML 主体 */
export function riskReportHtml(profile: Profile | null, risk: RiskAssessment): string {
  const name = profile?.basic.name?.replace(/（示例）$/, '') || '未填写姓名';
  const gender = profile?.basic.gender === 'female' ? '女' : '男';
  const age = profile?.basic.birthDate ? ageText(profile.basic.birthDate) : '年龄未填写';

  const counts: Record<RiskLevel, number> = { high: 0, medium: 0, low: 0 };
  for (const f of risk.findings) counts[f.level] += 1;

  const domains = riskDomainScores(risk.findings);
  const maxDomain = Math.max(1, ...domains.map((d) => d.score));
  const domainBars = domains.length
    ? domains
        .map(
          (d) => `
<div class="rr-bar-row">
  <div class="rr-bar-label">${d.domain}<span class="rr-muted">（${d.count} 项）</span></div>
  <div class="rr-bar-track"><div class="rr-bar-fill" style="width:${((d.score / maxDomain) * 100).toFixed(1)}%"></div></div>
  <div class="rr-bar-value">${d.score}</div>
</div>`,
        )
        .join('')
    : '<p class="rr-muted">暂无需展示的风险分布。</p>';

  const screening = screeningPlan(profile, risk);
  const screeningRows = screening
    .map(
      (s) => `
<tr>
  <td class="rr-strong nowrap">${s.item}</td>
  <td class="nowrap">${s.frequency}</td>
  <td class="rr-muted">${s.reason}</td>
  <td class="nowrap"><span class="rr-tag">${PRIORITY_TEXT[s.priority]}</span></td>
</tr>`,
    )
    .join('');

  const protective = risk.protective.length
    ? `<div class="rr-chips">${risk.protective.map((p) => `<span class="rr-chip rr-chip-good">✓ ${p}</span>`).join('')}</div>`
    : '<p class="rr-muted">完成体检与问卷后，这里会列出值得继续保持的健康因素。</p>';

  const findings = risk.findings.length
    ? risk.findings.map(findingCard).join('')
    : '<p class="rr-muted">当前体检指标与问卷结果未见明显异常。</p>';

  return `
<header class="rr-header">
  <div class="rr-eyebrow">Risk Assessment Report</div>
  <h1 class="rr-title">健康风险评估报告</h1>
  <div class="rr-meta">
    <span>${name}</span>
    <span>${gender} · ${age}</span>
    <span>评估日期 ${todayCN()}</span>
    <span>数据覆盖 ${risk.coverage}%</span>
  </div>
</header>

<section class="rr-hero">
  ${scoreGauge(risk.score, risk.overall)}
  <div class="rr-hero-main">
    <div class="rr-hero-top">
      <span class="rr-label">综合风险指数</span>
      <span class="rr-badge" style="background:${LEVEL_SOFT[risk.overall]};color:${LEVEL_COLOR[risk.overall]}">${LEVEL_TEXT[risk.overall]}</span>
      <span class="rr-muted">越高越需要关注</span>
    </div>
    <p class="rr-hero-summary">${risk.summary}</p>
    <div class="rr-stats">
      <div class="rr-stat" style="background:${LEVEL_SOFT.high}">
        <div class="rr-stat-val" style="color:${LEVEL_COLOR.high}">${counts.high}</div>
        <div class="rr-stat-label">高风险因素</div>
      </div>
      <div class="rr-stat" style="background:${LEVEL_SOFT.medium}">
        <div class="rr-stat-val" style="color:${LEVEL_COLOR.medium}">${counts.medium}</div>
        <div class="rr-stat-label">中风险因素</div>
      </div>
      <div class="rr-stat" style="background:${LEVEL_SOFT.low}">
        <div class="rr-stat-val" style="color:${LEVEL_COLOR.low}">${counts.low}</div>
        <div class="rr-stat-label">低风险因素</div>
      </div>
      <div class="rr-stat" style="background:#f5f5f5">
        <div class="rr-stat-val">${risk.coverage}%</div>
        <div class="rr-stat-label">数据覆盖</div>
      </div>
    </div>
  </div>
</section>

<section class="rr-section">
  <h2 class="rr-h2">一、风险分布</h2>
  <p class="rr-muted">条形长度为该领域的风险负荷（由风险等级与数量计算），不是患病概率。</p>
  ${domainBars}
</section>

<section class="rr-section">
  <h2 class="rr-h2">二、风险因素与预防建议</h2>
  ${findings}
</section>

<section class="rr-section">
  <h2 class="rr-h2">三、保护因素</h2>
  ${protective}
</section>

<section class="rr-section">
  <h2 class="rr-h2">四、筛查与复查计划</h2>
  <table class="rr-table">
    <thead>
      <tr><th>检查项目</th><th>建议频率</th><th>目的</th><th>优先级</th></tr>
    </thead>
    <tbody>${screeningRows}</tbody>
  </table>
</section>

<section class="rr-section">
  <h2 class="rr-h2">五、评估依据与方法</h2>
  <div class="rr-basis">
    <div class="rr-basis-item">
      <div class="rr-basis-title">指标阈值判定</div>
      <p>血压、空腹血糖与糖化血红蛋白、血脂四项、尿酸、肝肾功能、体重指数与腰围等，均按国内现行指南的成人参考区间判定，超出范围即计入对应风险因素。</p>
    </div>
    <div class="rr-basis-item">
      <div class="rr-basis-title">风险分级与负荷</div>
      <p>每个风险因素按严重程度标记为高 / 中 / 低：高风险计 3 分、中风险 2 分、低风险 1 分。综合风险指数由各因素得分归一化到 0–100，用于纵向对比与优先级排序，不代表患病概率。</p>
    </div>
    <div class="rr-basis-item">
      <div class="rr-basis-title">问卷与量表</div>
      <p>吸烟、饮酒（AUDIT-C）、身体活动（IPAQ 简化）、饮食、睡眠与心理（PHQ-2 / GAD-2 / PSS-4 简化）等维度按公开量表结构简化计分，仅用于健康管理与风险提示。</p>
    </div>
    <div class="rr-basis-item">
      <div class="rr-basis-title">数据覆盖度</div>
      <p>覆盖率由已录入的体检指标、报告份数与问卷完成度共同计算。覆盖度低于 50% 时结论可能不完整，建议先补充数据再解读。</p>
    </div>
    <div class="rr-basis-item">
      <div class="rr-basis-title">数据来源与完整性校验</div>
      <p>${risk.source.note}</p>
    </div>
  </div>
</section>

<section class="rr-section">
  <h2 class="rr-h2">六、参考文献</h2>
  <ol class="rr-refs">
    <li>中国高血压防治指南修订委员会. 中国高血压防治指南（2018 年修订版）. 中国心血管杂志, 2019, 24(1): 24-56.</li>
    <li>中华医学会糖尿病学分会. 中国 2 型糖尿病防治指南（2020 年版）. 中华糖尿病杂志, 2021, 13(4): 315-409.</li>
    <li>中国血脂管理指南修订联合专家委员会. 中国血脂管理指南（2023 年）. 中华心血管病杂志, 2023, 51(3): 221-255.</li>
    <li>中华人民共和国国家卫生和计划生育委员会. WS/T 428-2013 成人体重判定. 北京: 中国标准出版社, 2013.</li>
    <li>中国慢性肾脏病早期评价与管理指南专家组. 中国慢性肾脏病早期评价与管理指南. 中华内科杂志, 2023, 62(8): 897-931.</li>
    <li>中华医学会健康管理学分会. 中国健康体检基本项目专家共识. 中华健康管理学杂志, 2014, 8(2): 81-86.</li>
    <li>World Health Organization. WHO guidelines on physical activity and sedentary behaviour. Geneva: WHO, 2020.</li>
    <li>Bush K, Kivlahan DR, McDonell MB, et al. The AUDIT alcohol consumption questions (AUDIT-C). Arch Intern Med, 1998, 158(16): 1789-1795.</li>
    <li>Kroenke K, Spitzer RL, Williams JB. The Patient Health Questionnaire-2. Med Care, 2003, 41(11): 1284-1292.</li>
    <li>Kroenke K, Spitzer RL, Williams JB, et al. Anxiety screening with the GAD-2. Ann Intern Med, 2007, 146(5): 317-325.</li>
    <li>Craig CL, Marshall AL, Sjöström M, et al. International Physical Activity Questionnaire: 12-country reliability and validity. Med Sci Sports Exerc, 2003, 35(8): 1381-1395.</li>
  </ol>
</section>

<footer class="rr-footer">
  本报告由本机离线规则引擎根据体检指标、健康问卷与历史报告生成，用于健康管理与就医沟通，不构成疾病诊断或治疗建议。
  若出现胸痛、呼吸困难、剧烈头痛、肢体无力、黑便或不明原因消瘦等症状，请立即就医。
</footer>`;
}

const RISK_REPORT_CSS = `
:root { color-scheme: light only; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { background: #ffffff !important; color-scheme: light only; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif;
  color: #1a1a1a !important; background: #ffffff !important; margin: 0; padding: 0; font-size: 13px; line-height: 1.65;
}
.rr-page { background: #ffffff; color: #1a1a1a; padding: 28px 36px; }
.rr-header { border-bottom: 2px solid #111; padding-bottom: 14px; margin-bottom: 18px; }
.rr-eyebrow { font-size: 11px; color: #8a8a8a; letter-spacing: .08em; text-transform: uppercase; }
.rr-title { font-size: 22px; font-weight: 700; margin: 4px 0 6px; }
.rr-meta { font-size: 12.5px; color: #555; display: flex; flex-wrap: wrap; gap: 4px 14px; }

.rr-hero { display: flex; align-items: center; gap: 22px; border: 1px solid #e6e6e6; border-radius: 10px; padding: 16px 18px; background: #fcfcfc; }
.rr-gauge { position: relative; flex: 0 0 auto; width: 150px; height: 150px; border-radius: 50%; }
.rr-gauge::after { content: ""; position: absolute; inset: 14px; border-radius: 50%; background: #fff; }
.rr-gauge-center { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.rr-gauge-score { font-size: 34px; font-weight: 700; line-height: 1; }
.rr-gauge-unit { font-size: 11px; color: #999; margin-top: 2px; }
.rr-hero-main { flex: 1 1 auto; }
.rr-hero-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rr-label { font-size: 11.5px; color: #666; font-weight: 650; letter-spacing: .04em; }
.rr-hero-summary { font-size: 12.8px; color: #333; margin: 8px 0 12px; }
.rr-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.rr-stat { border-radius: 8px; padding: 8px 10px; }
.rr-stat-val { font-size: 18px; font-weight: 700; line-height: 1.2; }
.rr-stat-label { font-size: 11px; color: #666; }

.rr-section { margin-top: 20px; page-break-inside: avoid; }
.rr-h2 { font-size: 14.5px; font-weight: 700; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 1px solid #eee; }
.rr-muted { color: #8a8a8a; font-size: 11.5px; }
.rr-strong { font-weight: 600; }
.nowrap { white-space: nowrap; }

.rr-bar-row { display: grid; grid-template-columns: 150px 1fr 38px; align-items: center; gap: 10px; margin-bottom: 7px; }
.rr-bar-label { font-size: 12px; color: #333; }
.rr-bar-track { height: 10px; border-radius: 999px; background: #f0f0f0; overflow: hidden; }
.rr-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #4aa89a, #2f7d71); }
.rr-bar-value { font-size: 11.5px; color: #666; text-align: right; }

.rr-finding { border: 1px solid #ececec; border-left: 4px solid #ccc; border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; page-break-inside: avoid; }
.rr-finding-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rr-finding-title { font-size: 13px; font-weight: 650; }
.rr-domain { font-size: 11px; color: #999; margin-left: auto; }
.rr-summary-line { font-size: 12.5px; color: #333; margin: 7px 0; }
.rr-badge { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
.rr-evidence { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.rr-chip { display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #f5f5f5; color: #444; }
.rr-chip-good { background: #f6ffed; color: #237804; }
.rr-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.rr-block { margin-top: 8px; }
.rr-block-label { font-size: 11.5px; font-weight: 650; color: #555; margin-bottom: 3px; }
.rr-list { margin: 0; padding-left: 18px; font-size: 12px; color: #444; }
.rr-list li { margin-bottom: 2px; }
.rr-followup { margin-top: 8px; font-size: 12px; color: #444; background: #f7f9f9; border-radius: 6px; padding: 6px 10px; }

.rr-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.rr-table th, .rr-table td { border-bottom: 1px solid #eee; padding: 6px 8px; text-align: left; vertical-align: top; }
.rr-table th { font-weight: 600; color: #666; background: #fafafa; }
.rr-tag { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: #f5f5f5; color: #555; }

.rr-basis { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.rr-basis-item { background: #fafafa; border: 1px solid #eee; border-radius: 8px; padding: 10px 12px; }
.rr-basis-title { font-size: 12.5px; font-weight: 650; margin-bottom: 4px; }
.rr-basis-item p { margin: 0; font-size: 12px; color: #444; }

.rr-refs { margin: 0; padding-left: 20px; font-size: 11.5px; color: #444; }
.rr-refs li { margin-bottom: 4px; }

.rr-footer { margin-top: 26px; padding-top: 12px; border-top: 1px solid #eee; font-size: 11px; color: #999; text-align: center; }

@media print {
  @page { margin: 16mm 14mm; }
  .rr-page { padding: 0; font-size: 12px; }
  .rr-section, .rr-finding { page-break-inside: avoid; }
}
`;

/** 完整的独立报告文档，供 iframe 预览与打印使用 */
export function riskReportDocument(profile: Profile | null, risk: RiskAssessment): string {
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>健康风险评估报告 · ${todayCN()}</title>
<style>${RISK_REPORT_CSS}</style>
</head><body><div class="rr-page">${riskReportHtml(profile, risk)}</div></body></html>`;
}

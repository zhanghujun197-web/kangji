/**
 * 风险评估页：展示 computeRisk 的评估结果——风险发现列表（按等级排序，
 * 可展开看依据与建议）、分领域得分条、保护因素，以及按优先级排序的
 * 筛查计划。支持把整份评估导出为可打印的 HTML 报告（riskReport.ts）。
 */
import { useMemo, useRef, useState } from 'react';
import type { ExamReport, Profile, RiskAssessment, RiskFinding, RiskLevel } from '../types';
import type { Tab } from '../nav';
import { computeRisk, riskDomainScores, screeningPlan, type ScreeningItem } from '../lib/risk';
import { riskReportDocument } from '../lib/riskReport';
import { Badge, Button, Card, CardHead, EmptyState, Modal, Note, Progress, RISK_LABEL, RISK_TONE, RiskBadge } from '../components/ui';
import { Icon } from '../components/Icons';
import { ageText, todayCN } from '../lib/format';

interface Props {
  profile: Profile | null;
  reports: ExamReport[];
  risk: RiskAssessment;
  go: (tab: Tab) => void;
}

const LEVEL_ICON: Record<RiskLevel, 'alert' | 'info' | 'check'> = {
  high: 'alert',
  medium: 'info',
  low: 'check',
};

const LEVEL_STYLE: Record<RiskLevel, { bg: string; fg: string }> = {
  high: { bg: 'var(--critical-soft)', fg: 'var(--critical)' },
  medium: { bg: 'var(--warning-soft)', fg: 'var(--warning)' },
  low: { bg: 'var(--good-soft)', fg: 'var(--good)' },
};

const PRIORITY: Record<ScreeningItem['priority'], { label: string; tone: 'bad' | 'warn' | 'neutral' }> = {
  important: { label: '重点关注', tone: 'bad' },
  recommended: { label: '建议', tone: 'warn' },
  routine: { label: '常规', tone: 'neutral' },
};

function FindingRow({ finding, open, onToggle }: { finding: RiskFinding; open: boolean; onToggle: () => void }) {
  const st = LEVEL_STYLE[finding.level];
  return (
    <div className="finding">
      <div
        className="finding-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        <span className="avatar-dot" style={{ background: st.bg, color: st.fg, marginTop: 1 }}>
          <Icon name={LEVEL_ICON[finding.level]} />
        </span>
        <div className="finding-main">
          <div className="finding-title">
            {finding.title}
            <Badge tone={RISK_TONE[finding.level]}>{RISK_LABEL[finding.level]}</Badge>
            <span className="tiny muted" style={{ fontWeight: 500 }}>
              {finding.domain}
            </span>
          </div>
          <div className="finding-summary">{finding.summary}</div>
        </div>
        <Icon
          name="chevron-down"
          style={{
            color: 'var(--muted)',
            flex: '0 0 auto',
            marginTop: 2,
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform .18s ease',
          }}
        />
      </div>
      {open && (
        <div className="finding-body">
          <div className="finding-body-inner">
            {finding.evidence.length > 0 && (
              <div className="evidence">
                {finding.evidence.map((e) => (
                  <span className="chip" key={e}>
                    {e}
                  </span>
                ))}
              </div>
            )}
            <div className="advice-head">
              <span className="advice-arrow" aria-hidden="true">
                ↳
              </span>
              建议怎么做
            </div>
            <ul className="advice-list">
              {finding.advice.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            {finding.followUp && (
              <div className="followup">
                <Icon name="calendar" />
                <span>
                  <b style={{ color: 'var(--ink)' }}>复查建议：</b>
                  {finding.followUp}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RiskPage({ profile, reports, risk, go }: Props) {
  const [level, setLevel] = useState<'all' | RiskLevel>('all');
  const [reportOpen, setReportOpen] = useState(false);
  const reportFrame = useRef<HTMLIFrameElement>(null);
  const reportDoc = useMemo(() => riskReportDocument(profile, risk), [profile, risk]);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(risk.findings.filter((f) => f.level === 'high').slice(0, 1).map((f) => f.id)),
  );

  const counts = useMemo(() => {
    const c: Record<RiskLevel, number> = { high: 0, medium: 0, low: 0 };
    for (const f of risk.findings) c[f.level] += 1;
    return c;
  }, [risk.findings]);

  const screening = useMemo(() => screeningPlan(profile, risk), [profile, risk]);
  const visible = level === 'all' ? risk.findings : risk.findings.filter((f) => f.level === level);

  const groups = useMemo(
    () =>
      riskDomainScores(visible).map((d) => ({
        ...d,
        tone: (d.level === 'high' ? 'bad' : d.level === 'medium' ? 'warn' : 'good') as 'good' | 'warn' | 'bad',
        items: visible.filter((f) => f.domain === d.domain),
      })),
    [visible],
  );

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOpen = visible.length > 0 && visible.every((f) => expanded.has(f.id));
  const toggleAll = () => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (allOpen) visible.forEach((f) => next.delete(f.id));
      else visible.forEach((f) => next.add(f.id));
      return next;
    });
  };

  const fresh = useMemo(() => computeRisk(profile, reports).findings.length, [profile, reports]);
  const coverageTone = risk.coverage >= 75 ? 'good' : risk.coverage >= 50 ? 'warn' : 'bad';

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Risk Assessment</div>
          <h1 className="page-title">风险评估</h1>
          <div className="page-sub">
            综合历次体检指标与健康问卷，识别可干预的风险因素，并给出预防建议与筛查安排。
          </div>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon="user" onClick={() => go('profile')}>
            完善问卷
          </Button>
          <Button variant="primary" icon="spark" onClick={() => go('plan')}>
            {risk.findings.length ? '生成干预计划' : '查看干预计划'}
          </Button>
          <Button variant="outline" icon="file" onClick={() => setReportOpen(true)}>
            风险评估报告
          </Button>
        </div>
      </div>

      <div className="print-only print-meta">
        <span>{profile?.basic.name?.replace(/（示例）$/, '') || '未填写姓名'}</span>
        {profile && <span>{ageText(profile.basic.birthDate)}</span>}
        <span>评估日期 {todayCN()}</span>
        <span>数据覆盖 {risk.coverage}%</span>
        <span>本报告仅供健康管理参考，不构成医学诊断</span>
      </div>

      <Card className="card-pad">
        <div className="row-between wrap" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div style={{ minWidth: 240, flex: '1 1 320px' }}>
            <div className="row" style={{ gap: 8, marginBottom: 8 }}>
              <span className="tiny muted" style={{ fontWeight: 650, letterSpacing: '.04em' }}>
                综合风险指数
              </span>
              <RiskBadge level={risk.overall} />
            </div>
            <div className="row" style={{ alignItems: 'flex-end', gap: 10 }}>
              <span className="stat-value tnum" style={{ fontSize: 48, lineHeight: 1, margin: 0 }}>
                {risk.score}
              </span>
              <span className="tiny muted" style={{ paddingBottom: 5 }}>
                / 100 · 越高越需要关注
              </span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.7, marginTop: 12 }}>{risk.summary}</div>
            <div className="row wrap" style={{ marginTop: 14, gap: 6 }}>
              <Badge tone="bad">{counts.high} 项高风险</Badge>
              <Badge tone="warn">{counts.medium} 项中风险</Badge>
              <Badge tone="good">{counts.low} 项低风险</Badge>
              <Badge tone="neutral" dot={false}>
                数据覆盖 {risk.coverage}%
              </Badge>
            </div>
          </div>

          <div style={{ flex: '0 0 auto', minWidth: 210, maxWidth: 300, width: '100%' }}>
            <div className="tiny muted" style={{ marginBottom: 7 }}>
              评估数据覆盖
            </div>
            <Progress value={risk.coverage} tone={coverageTone} label="评估数据覆盖" />
            <div className="hint" style={{ marginTop: 8, lineHeight: 1.6 }}>
              {risk.coverage >= 75
                ? '体检与问卷数据较完整，评估结果参考价值较高。'
                : '数据覆盖偏低，补充体检指标与问卷后可提高评估准确性。'}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <Button variant="soft" size="sm" icon="upload" onClick={() => go('reports')}>
                补充体检数据
              </Button>
            </div>
          </div>
        </div>

        {risk.coverage < 50 && (
          <Note tone="warn">
            当前评估仅基于有限数据，可能遗漏风险或高估风险。建议至少录入一次包含血压、血糖、血脂、肝肾功能与血常规的体检报告，并完成健康问卷的生活方式部分。
          </Note>
        )}

        <div className="hint" style={{ marginTop: 12, lineHeight: 1.7 }}>
          {risk.source.note}
        </div>
      </Card>

      <Card>
        <CardHead
          title="风险关联图谱"
          sub="领域 → 风险因素 → 预防建议"
          icon="activity"
          actions={
            risk.findings.length ? (
              <Button variant="ghost" size="sm" onClick={toggleAll}>
                {allOpen ? '全部收起' : '全部展开'}
              </Button>
            ) : undefined
          }
        />
        <div className="card-body" style={{ paddingTop: 6 }}>
          {risk.findings.length > 0 && (
            <div className="pill-tabs" style={{ marginBottom: 12 }}>
              {(
                [
                  { key: 'all', label: `全部 ${risk.findings.length}` },
                  { key: 'high', label: `高风险 ${counts.high}` },
                  { key: 'medium', label: `中风险 ${counts.medium}` },
                  { key: 'low', label: `低风险 ${counts.low}` },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`pill-tab${level === t.key ? ' active' : ''}`}
                  onClick={() => setLevel(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          {risk.findings.length ? (
            groups.length ? (
              <div className="risk-map">
                {groups.map((g) => (
                  <div className="risk-group" key={g.domain}>
                    <div className="risk-domain">
                      <div className="risk-domain-name">{g.domain}</div>
                      <div className="risk-domain-meta">
                        {g.count} 项风险 · 负荷 {g.score}
                      </div>
                      <div className="risk-domain-bar">
                        <i className={g.tone} style={{ width: `${Math.max(6, g.score)}%` }} />
                      </div>
                    </div>
                    <div className="risk-branch">
                      {g.items.map((f) => (
                        <div className="risk-branch-row" key={f.id}>
                          <FindingRow
                            finding={f}
                            open={expanded.has(f.id)}
                            onToggle={() => toggle(f.id)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="card-sub" style={{ marginTop: 0 }}>
                当前筛选条件下没有风险因素。
              </div>
            )
          ) : (
            <EmptyState
              icon="shield"
              title="暂未识别到明确风险因素"
              desc={
                fresh === 0 && risk.coverage < 60
                  ? '评估数据较少，建议先补充体检报告与健康问卷，再查看更完整的风险评估。'
                  : '当前体检指标与问卷结果未见明显异常。建议保持每年一次体检，并持续记录生活方式变化。'
              }
              action={
                <Button variant="soft" icon="upload" onClick={() => go('reports')}>
                  补充体检数据
                </Button>
              }
            />
          )}
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
            箭头表示层层对应关系：左侧领域节点汇总该领域的风险负荷，向右连接到具体风险因素；展开因素后可看到针对它的预防建议与复查安排。
          </div>
        </div>
      </Card>

      <div className="grid-2-equal">
        <Card>
          <CardHead
            title="保护因素"
            sub={`${risk.protective.length} 项处于良好状态`}
            icon="shield"
            actions={
              <Badge tone={risk.protective.length ? 'good' : 'neutral'}>
                {risk.protective.length ? '继续保持' : '待评估'}
              </Badge>
            }
          />
          <div className="card-body" style={{ paddingTop: 4 }}>
            {risk.protective.length ? (
              <div className="list">
                {risk.protective.map((p) => (
                  <div className="list-row" key={p}>
                    <span className="avatar-dot" style={{ background: 'var(--good-soft)', color: 'var(--good)' }}>
                      <Icon name="check" />
                    </span>
                    <div className="list-main">
                      <div className="list-title" style={{ fontWeight: 560 }}>
                        {p}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="card-sub" style={{ marginTop: 0 }}>
                完成体检与问卷后，这里会列出处于正常范围、值得继续保持的健康因素。
              </div>
            )}
            <div className="hint" style={{ marginTop: 10, lineHeight: 1.6 }}>
              保护因素同样重要：维持正常指标与健康习惯，是降低长期风险最可靠的方式。
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHead
          title="筛查与复查计划"
          sub="根据年龄、性别与当前风险生成的个体化建议"
          icon="stethoscope"
          actions={
            <Button variant="ghost" size="sm" icon="upload" onClick={() => go('reports')}>
              录入复查结果
            </Button>
          }
        />
        <div className="card-body" style={{ paddingTop: 4 }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>检查项目</th>
                  <th>建议频率</th>
                  <th>目的</th>
                  <th className="right">优先级</th>
                </tr>
              </thead>
              <tbody>
                {screening.map((s) => {
                  const p = PRIORITY[s.priority];
                  return (
                    <tr key={s.item}>
                      <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{s.item}</td>
                      <td className="nowrap">{s.frequency}</td>
                      <td className="tiny muted">{s.reason}</td>
                      <td className="right">
                        <Badge tone={p.tone}>{p.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="hint" style={{ marginTop: 10, lineHeight: 1.6 }}>
            筛查频率参考常见健康管理指南，具体项目与间隔请结合医生建议、既往结果与家族史调整。已有明确诊断时，请遵循专科医生的随访安排。
          </div>
        </div>
      </Card>

      <div className="row-between wrap" style={{ gap: 12 }}>
        <div className="tiny muted" style={{ maxWidth: 640, lineHeight: 1.65 }}>
          风险评估基于体检指标阈值、公开筛查量表与简化风险评分，用于健康管理与就医沟通，不构成疾病诊断。若出现胸痛、呼吸困难、剧烈头痛、肢体无力、黑便或不明原因消瘦等症状，请立即就医。
        </div>
        <Button variant="primary" icon="spark" onClick={() => go('plan')}>
          生成 12 周干预计划
        </Button>
      </div>

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="健康风险评估报告"
        sub="含评估依据与参考文献，可打印或另存为 PDF"
        size="xwide"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReportOpen(false)}>
              关闭
            </Button>
            <Button
              variant="primary"
              icon="download"
              onClick={() => reportFrame.current?.contentWindow?.print()}
            >
              打印 / 存为 PDF
            </Button>
          </>
        }
      >
        <iframe
          ref={reportFrame}
          title="健康风险评估报告"
          srcDoc={reportDoc}
          style={{
            width: '100%',
            height: '68vh',
            border: '1px solid var(--line)',
            borderRadius: 10,
            background: '#fff',
          }}
        />
      </Modal>
    </div>
  );
}

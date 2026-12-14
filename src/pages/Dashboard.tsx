/**
 * 健康概览页（首页）：打开 App 的第一屏。聚合所有模块的摘要——
 * 健康评分环、分维度雷达、异常指标、关键趋势、本周计划进度与今日建议，
 * 并提供跳转到其他页面的入口。数据来自 App.tsx 计算好的 score / risk。
 */
import { useEffect, useState } from 'react';
import { INDICATOR_MAP, itemStatus, refText } from '../data/catalog';
import { questionnaireCompletion } from '../data/questionnaire';
import type { AppData, HealthScore, RiskAssessment, ThemeMode } from '../types';
import type { Tab } from '../nav';
import { abnormalItems, enrichReport, getLatestReport, monthsSince } from '../lib/scoring';
import { analyzeTrend, keyTrends, trendScore } from '../lib/trends';
import { currentWeekKey, planProgress } from '../lib/plan';
import { ageText, dateShort, greeting, statusLabel, statusTone, todayCN } from '../lib/format';
import { syncSupported } from '../lib/sync';
import { Badge, Button, Card, CardHead, Note, ProgressRow, RiskBadge, SectionHead, StatTile } from '../components/ui';
import { DimensionBars, DimensionRadar, ScoreRing, Sparkline, TrendChart } from '../components/Charts';
import { Icon } from '../components/Icons';
import Avatar from '../components/Avatar';

interface Props {
  data: AppData;
  score: HealthScore;
  risk: RiskAssessment;
  theme: ThemeMode;
  go: (tab: Tab) => void;
  onOpenTrend: (code: string) => void;
}

const GRADE_TONE = {
  good: 'good',
  warning: 'warn',
  serious: 'serious',
  critical: 'bad',
} as const;

function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 700px)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 700px)');
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return narrow;
}

export default function Dashboard({ data, score, risk, theme, go, onOpenTrend }: Props) {
  const narrow = useNarrowScreen();
  const profile = data.profile;
  const gender = profile?.basic.gender ?? 'male';
  const latest = getLatestReport(data.reports);
  const items = latest ? enrichReport(latest, profile) : new Map();
  const name = profile?.basic.name?.replace(/（示例）$/, '') || '朋友';
  const highCount = risk.findings.filter((f) => f.level === 'high').length;
  const mediumCount = risk.findings.filter((f) => f.level === 'medium').length;
  const abnormal = latest ? abnormalItems(latest, profile).length : 0;
  const completion = profile ? questionnaireCompletion(profile.answers, profile.basic) : 0;
  const trends = keyTrends(data.reports, profile).sort((a, b) => trendScore(b) - trendScore(a));
  const highlight = trends.find((t) => t.points.length >= 2) ?? trends[0];
  const progress = data.plan ? planProgress(data.plan) : null;
  const checkedInThisWeek = !!data.plan?.checkIns.some((c) => c.week === currentWeekKey());

  const delta = score.total !== null && score.prevTotal != null ? score.total - score.prevTotal : null;

  const headline =
    score.total === null
      ? '完善体检报告与健康问卷后，这里会生成综合健康评分。'
      : score.total >= 75
        ? '整体状态良好。保持规律运动、均衡饮食和稳定睡眠，是继续拉开差距的关键。'
        : score.total >= 60
          ? '整体状态一般，有几项指标值得关注。多数问题可以通过 8–12 周的生活方式调整改善。'
          : '多项指标提示需要优先干预。建议先处理高风险项，并与医生讨论复查与治疗方案。';

  const bmi = items.get('bmi');
  const sbp = items.get('sbp');
  const dbp = items.get('dbp');
  const bpStatus =
    sbp || dbp
      ? sbp && itemStatus(sbp) === 'high'
        ? 'high'
        : dbp && itemStatus(dbp) === 'high'
          ? 'high'
          : sbp && itemStatus(sbp) === 'low'
            ? 'low'
            : dbp && itemStatus(dbp) === 'low'
              ? 'low'
              : 'normal'
      : 'unknown';
  const fpg = items.get('fpg');
  const ldl = items.get('ldl');

  const trendFor = (code: string) => analyzeTrend(code, data.reports, profile);

  const stat = (
    label: string,
    item: { value: number; refLow?: number; refHigh?: number } | undefined,
    code: string,
    unit: string,
    valueText?: string,
    statusOverride?: 'normal' | 'high' | 'low' | 'unknown',
    ref?: string,
  ) => {
    const st = statusOverride ?? (item ? itemStatus(item) : 'unknown');
    const t = trendFor(code);
    return (
      <button
        type="button"
        onClick={() => onOpenTrend(code)}
        style={{ border: 0, padding: 0, background: 'transparent', textAlign: 'left' }}
        aria-label={`查看${label}趋势`}
      >
        <StatTile
          label={label}
          value={item ? (valueText ?? item.value.toFixed(INDICATOR_MAP[code]?.decimals ?? 1)) : '—'}
          unit={item ? unit : undefined}
          badge={item ? <Badge tone={statusTone(st)}>{statusLabel(st)}</Badge> : <Badge tone="neutral" dot={false}>未录入</Badge>}
          foot={item ? `参考 ${ref ?? refText(INDICATOR_MAP[code], gender)}` : '点击添加体检数据'}
          spark={t && t.points.length >= 2 ? <Sparkline values={t.points.map((p) => p.value)} tone={st === 'high' ? 'bad' : st === 'low' ? 'warn' : 'good'} /> : undefined}
        />
      </button>
    );
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="row" style={{ gap: 14, alignItems: 'center' }}>
            <button
              type="button"
              style={{ padding: 0, background: 'none', border: 0, cursor: 'pointer', lineHeight: 0, borderRadius: '50%' }}
              onClick={() => go('profile')}
              aria-label="修改头像与健康档案"
            >
              <Avatar profile={profile} size={46} />
            </button>
            <div>
              <div className="page-eyebrow">Health Overview</div>
              <h1 className="page-title" style={{ margin: 0 }}>
                {greeting()}，{name}
              </h1>
            </div>
          </div>
          <div className="page-sub">
            {todayCN()}
            {profile ? ` · ${ageText(profile.basic.birthDate)}` : ''}
            {latest ? ` · 最近体检 ${dateShort(latest.date)}` : ' · 还没有体检记录'}
            {data.demo ? ' · 示例数据' : ''}
          </div>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon="user" onClick={() => go('profile')}>
            健康档案
          </Button>
          <Button variant="primary" icon="upload" onClick={() => go('reports')}>
            录入体检报告
          </Button>
        </div>
      </div>

      {data.demo && (
        <Note>
          当前展示的是示例数据，用于体验完整功能。可在「设置 → 清空数据」后录入自己的体检报告与问卷；
          {syncSupported()
            ? '数据默认只保存在本机，登录账号后可加密同步。'
            : '数据只保存在本机浏览器，不会上传。'}
        </Note>
      )}

      <div className="grid-2">
        <div className="score-hero">
          <ScoreRing score={score.total} grade={score.grade} theme={theme} />
          <div className="score-meta">
            <div className="score-grade-row">
              <span className="score-grade">{score.grade}</span>
              <Badge tone={GRADE_TONE[score.gradeLevel]}>{score.total === null ? '待完善' : '综合健康评分'}</Badge>
              {delta !== null && (
                <span className={`badge ${delta >= 0 ? 'badge-good' : 'badge-bad'}`}>
                  <Icon name={delta >= 0 ? 'arrow-up' : 'arrow-down'} size={11} />
                  较上次 {delta > 0 ? '+' : ''}
                  {delta}
                </span>
              )}
            </div>
            <div className="score-headline">{headline}</div>
            <div className="score-foot">
              <span>数据完整度 {score.coverage}%</span>
              <span>体检覆盖 {score.examCoverage}%</span>
              {latest && <span>最近更新 {dateShort(latest.date)}</span>}
            </div>
            {score.notes.length > 0 && (
              <div className="tiny muted" style={{ marginTop: 8, lineHeight: 1.55 }}>
                {score.notes[0]}
              </div>
            )}
            <div className="row wrap" style={{ marginTop: 15 }}>
              <Button variant="soft" size="sm" icon="shield" onClick={() => go('risk')}>
                查看风险与建议
              </Button>
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('trends')}>
                历年趋势
              </Button>
            </div>
          </div>
        </div>

        <Card>
          <CardHead
            title="健康维度"
            sub="体检指标 + 生活方式 + 睡眠心理 + 家族遗传"
            icon="activity"
            actions={
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('risk')}>
                详情
              </Button>
            }
          />
          <div className="card-body" style={{ paddingTop: 0 }}>
            {!narrow && score.dimensions.filter((d) => d.score !== null).length >= 3 ? (
              <DimensionRadar dims={score.dimensions} theme={theme} height={238} />
            ) : score.dimensions.length ? (
              <div style={{ paddingTop: 12 }}>
                <DimensionBars dims={score.dimensions} />
                {score.dimensions.filter((d) => d.score !== null).length < 3 && (
                  <div className="hint" style={{ marginTop: 12 }}>
                    完善更多体检指标后，将展示完整的维度雷达图。
                  </div>
                )}
              </div>
            ) : (
              <div className="empty" style={{ padding: '38px 10px' }}>
                <div className="empty-icon">
                  <Icon name="activity" />
                </div>
                <div className="empty-title">暂无评分数据</div>
                <div className="empty-desc">录入体检报告并完成健康问卷，即可看到各维度表现。</div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div>
        <SectionHead
          title="关键指标"
          desc={latest ? `${latest.institution || '最近一次体检'} · ${dateShort(latest.date)}` : '还没有可用的体检指标'}
          actions={
            <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('trends')}>
              全部指标
            </Button>
          }
        />
        <div className="stat-grid">
          {stat('体重指数 BMI', bmi, 'bmi', 'kg/m²')}
          {stat(
            '血压',
            sbp ?? dbp,
            'sbp',
            'mmHg',
            sbp && dbp ? `${Math.round(sbp.value)}/${Math.round(dbp.value)}` : undefined,
            bpStatus,
            `90–139 / 60–89`,
          )}
          {stat('空腹血糖', fpg, 'fpg', 'mmol/L')}
          {stat('低密度脂蛋白', ldl, 'ldl', 'mmol/L')}
        </div>
      </div>

      <div className="grid-2-equal">
        <Card>
          <CardHead
            title="风险概览"
            sub={`${highCount} 项高风险 · ${mediumCount} 项中风险 · 覆盖 ${risk.coverage}%`}
            icon="shield"
            actions={
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('risk')}>
                完整评估
              </Button>
            }
          />
          <div className="card-body">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div>
                <div className="stat-value tnum" style={{ marginTop: 0 }}>
                  {risk.score}
                  <span className="unit">/ 100</span>
                </div>
                <div className="tiny muted">风险指数，越高越需要关注</div>
              </div>
              <RiskBadge level={risk.overall} />
            </div>
            <div className="card-sub" style={{ marginBottom: 12 }}>
              {risk.summary}
            </div>
            {risk.findings.length ? (
              <div className="list">
                {[...risk.findings]
                  .sort((a, b) => ({ high: 0, medium: 1, low: 2 })[a.level] - ({ high: 0, medium: 1, low: 2 })[b.level])
                  .slice(0, 3)
                  .map((f) => (
                    <div className="list-row" key={f.id}>
                      <span
                        className="avatar-dot"
                        style={{
                          background: f.level === 'high' ? 'var(--critical-soft)' : f.level === 'medium' ? 'var(--warning-soft)' : 'var(--good-soft)',
                          color: f.level === 'high' ? 'var(--critical)' : f.level === 'medium' ? 'var(--warning)' : 'var(--good)',
                        }}
                      >
                        <Icon name={f.level === 'high' ? 'alert' : f.level === 'medium' ? 'info' : 'check'} />
                      </span>
                      <div className="list-main">
                        <div className="list-title">{f.title}</div>
                        <div className="list-sub">{f.summary}</div>
                      </div>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="note">
                <Icon name="check" />
                <div>目前没有识别到明确的风险信号。保持定期体检与健康生活方式即可。</div>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHead
            title={highlight ? `${highlight.name}趋势` : '趋势观察'}
            sub={highlight ? highlight.interpretation : '至少需要两次检测才能分析趋势'}
            icon="trend"
            actions={
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('trends')}>
                趋势分析
              </Button>
            }
          />
          <div className="card-body" style={{ paddingTop: 4 }}>
            {highlight && highlight.points.length >= 2 ? (
              <>
                <div className="chart-toolbar">
                  <div className="legend-inline">
                    <span>
                      <i className="legend-swatch" /> 实测值
                    </span>
                    {highlight.forecast.length > 0 && (
                      <span>
                        <i className="legend-swatch dashed" /> 趋势预测
                      </span>
                    )}
                    <span>
                      <i className="legend-swatch band" /> 参考范围
                    </span>
                  </div>
                  <Badge tone={statusTone(highlight.status)}>{statusLabel(highlight.status)}</Badge>
                </div>
                <TrendChart analysis={highlight} theme={theme} height={214} />
              </>
            ) : (
              <div className="empty" style={{ padding: '34px 12px' }}>
                <div className="empty-icon">
                  <Icon name="trend" />
                </div>
                <div className="empty-title">趋势数据不足</div>
                <div className="empty-desc">录入两次以上体检报告后，可查看指标变化并预测未来趋势。</div>
                <Button variant="soft" size="sm" icon="plus" onClick={() => go('reports')}>
                  添加体检报告
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="grid-2-equal">
        <Card>
          <CardHead
            title="12 周干预计划"
            sub={progress ? `已记录 ${progress.weeks} 周 · 依从性 ${progress.adherence}%` : '运动、饮食、睡眠与生活方式'}
            icon="plan"
            actions={
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('plan')}>
                {data.plan ? '打开计划' : '去制定'}
              </Button>
            }
          />
          <div className="card-body">
            {data.plan && progress ? (
              <>
                <div className="stack-sm" style={{ marginBottom: 14 }}>
                  <ProgressRow
                    label="运动达标"
                    value={progress.exerciseAdherence}
                    display={`${progress.exerciseAvg} 分钟`}
                    tone={progress.exerciseAdherence >= 80 ? 'good' : progress.exerciseAdherence >= 50 ? 'warn' : 'bad'}
                  />
                  <ProgressRow
                    label="睡眠达标"
                    value={progress.sleepAdherence}
                    display={progress.sleepAvg ? `${progress.sleepAvg} 小时` : '—'}
                    tone={progress.sleepAdherence >= 70 ? 'good' : progress.sleepAdherence >= 40 ? 'warn' : 'bad'}
                  />
                </div>
                <div className="row-between">
                  <div>
                    <div className="tiny muted">体重变化</div>
                    <div style={{ fontSize: 18, fontWeight: 720, letterSpacing: '-0.02em' }}>
                      {progress.weightChange === null ? '—' : `${progress.weightChange > 0 ? '+' : ''}${progress.weightChange} kg`}
                      {progress.latestWeight !== null && <span className="tiny muted" style={{ fontWeight: 500 }}> · 当前 {progress.latestWeight} kg</span>}
                    </div>
                  </div>
                  <Button variant="soft" size="sm" icon={checkedInThisWeek ? 'check' : 'plus'} onClick={() => go('plan')}>
                    {checkedInThisWeek ? '本周已打卡' : '本周打卡'}
                  </Button>
                </div>
              </>
            ) : (
              <div className="stack-sm">
                <div className="card-sub" style={{ marginTop: 0 }}>
                  根据你的体检指标、风险因素和生活方式，生成一份可执行的 12 周计划，包含运动、饮食、睡眠、戒烟限酒与复查安排。
                </div>
                <div>
                  <Button variant="primary" size="sm" icon="spark" onClick={() => go('plan')}>
                    生成我的干预计划
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHead title="档案待完善" sub="把基础数据补齐，评分与建议会更准确" icon="target" />
          <div className="card-body" style={{ paddingTop: 6 }}>
            <div className="list">
              {[
                {
                  done: completion >= 80,
                  title: '完成健康问卷',
                  sub: `已完成 ${completion}%`,
                  tab: 'profile' as Tab,
                },
                {
                  done: !!latest,
                  title: '录入最近一次体检',
                  sub: latest ? `最近一次 ${dateShort(latest.date)}` : '尚未录入报告',
                  tab: 'reports' as Tab,
                },
                {
                  done: !!data.plan,
                  title: '建立干预计划',
                  sub: data.plan ? '已生成 12 周计划' : '还没有计划',
                  tab: 'plan' as Tab,
                },
                {
                  done: checkedInThisWeek,
                  title: '完成本周健康打卡',
                  sub: checkedInThisWeek ? '本周已记录' : '记录体重、运动与睡眠',
                  tab: 'plan' as Tab,
                },
              ].map((task) => (
                <div className="list-row" key={task.title}>
                  <span
                    className="avatar-dot"
                    style={{
                      background: task.done ? 'var(--good-soft)' : 'var(--surface-2)',
                      color: task.done ? 'var(--good)' : 'var(--muted)',
                    }}
                  >
                    <Icon name={task.done ? 'check' : 'plus'} />
                  </span>
                  <div className="list-main">
                    <div className="list-title">{task.title}</div>
                    <div className="list-sub">{task.sub}</div>
                  </div>
                  {!task.done && (
                    <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go(task.tab)}>
                      去完成
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {latest && monthsSince(latest.date) > 12 && (
              <div className="note warn" style={{ marginTop: 10 }}>
                <Icon name="alert" />
                <div>最近一次体检已超过 12 个月，建议更新报告以获得更准确的评估。</div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {abnormal > 0 && (
        <div className="tiny muted" style={{ padding: '0 2px' }}>
          最近一次报告共有 {abnormal} 项指标超出参考范围，可在「体检报告」中查看明细。指标异常不等于疾病诊断，请结合医生意见判断。
        </div>
      )}
    </div>
  );
}

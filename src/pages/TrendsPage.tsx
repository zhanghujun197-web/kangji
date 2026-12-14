/**
 * 趋势分析页：按指标类别浏览历年变化——折线图 + 回归斜率 + 未来一年预测，
 * 异常趋势给出方向与可靠性标注。另提供"补齐历史 BMI"入口（useBackfill），
 * 让旧扫描件也能参与趋势计算。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  INDICATOR_MAP,
  INDICATORS,
  formatValue,
  itemStatus,
  type IndicatorCategory,
} from '../data/catalog';
import { analyzeTrend, keyTrends, trendScore } from '../lib/trends';
import { backfillCandidates } from '../lib/backfill';
import { useBackfill } from '../lib/useBackfill';
import type { ExamReport, Profile, ThemeMode, TrendAnalysis } from '../types';
import type { Tab } from '../nav';
import { Badge, Button, Card, CardHead, EmptyState, Note, StatTile } from '../components/ui';
import { Sparkline, TrendChart } from '../components/Charts';
import { Icon } from '../components/Icons';
import { dateShort, rangeText, statusLabel, statusTone } from '../lib/format';

interface Props {
  reports: ExamReport[];
  profile: Profile | null;
  theme: ThemeMode;
  focusCode?: string;
  go: (tab: Tab) => void;
  onSave: (report: ExamReport) => void;
  notify: (message: string) => void;
}

const RELIABILITY: Record<TrendAnalysis['reliability'], { label: string; tone: 'good' | 'warn' | 'neutral' }> = {
  high: { label: '可靠性高', tone: 'good' },
  medium: { label: '可靠性一般', tone: 'warn' },
  low: { label: '仅供参考', tone: 'neutral' },
};

const DIRECTION_TEXT: Record<TrendAnalysis['direction'], string> = {
  up: '上升',
  down: '下降',
  flat: '平稳',
};

function slopeText(t: TrendAnalysis): string {
  if (t.points.length < 2) return '—';
  const abs = Math.abs(t.slopePerYear);
  const d = abs >= 10 ? 1 : Math.max(2, t.decimals);
  return `${t.slopePerYear > 0 ? '+' : t.slopePerYear < 0 ? '-' : ''}${abs.toFixed(d)}`;
}

function sparkTone(t: TrendAnalysis): 'good' | 'warn' | 'bad' | 'muted' {
  if (t.status === 'high') return 'bad';
  if (t.status === 'low') return 'warn';
  if (t.points.length < 2) return 'muted';
  return 'good';
}

export default function TrendsPage({ reports, profile, theme, focusCode, go, onSave, notify }: Props) {
  const gender = profile?.basic.gender ?? 'male';
  const missingBmi = useMemo(() => backfillCandidates(reports).length, [reports]);
  const backfill = useBackfill(reports, gender, onSave, notify);
  const analyses = useMemo(
    () =>
      INDICATORS.map((def) => analyzeTrend(def.code, reports, profile)).filter(
        (t): t is TrendAnalysis => !!t,
      ),
    [reports, profile],
  );

  const [code, setCode] = useState(focusCode ?? 'bmi');
  const [view, setView] = useState<'chart' | 'table'>('chart');

  useEffect(() => {
    if (focusCode) setCode(focusCode);
  }, [focusCode]);

  const selected = analyses.find((a) => a.code === code) ?? analyses[0];
  const key = useMemo(
    () => keyTrends(reports, profile).sort((a, b) => trendScore(b) - trendScore(a)),
    [reports, profile],
  );

  const grouped = CATEGORY_ORDER.map((cat: IndicatorCategory) => ({
    cat,
    items: analyses.filter((a) => (INDICATOR_MAP[a.code]?.category ?? 'other') === cat),
  })).filter((g) => g.items.length > 0);

  if (!selected) {
    return (
      <div className="stack">
        <div className="page-head">
          <div>
            <div className="page-eyebrow">Trends & Forecast</div>
            <h1 className="page-title">趋势分析</h1>
            <div className="page-sub">把历年体检指标连成线，观察变化方向，并按当前趋势预测未来 1–3 年。</div>
          </div>
          <div className="head-actions">
            <Button variant="primary" icon="upload" onClick={() => go('reports')}>
              录入体检报告
            </Button>
          </div>
        </div>
        <Card>
          <EmptyState
            icon="trend"
            title={reports.length ? '报告里还没有可分析的指标' : '还没有趋势数据'}
            desc={
              reports.length
                ? '这份报告可能只归档了附件。补充血压、血糖、血脂、尿酸等指标后，即可生成趋势与预测。'
                : '至少录入一份包含指标的体检报告，才能开始分析。连续 2 次以上的记录可以观察变化并预测趋势。'
            }
            action={
              <Button variant="primary" icon="file" onClick={() => go('reports')}>
                去录入报告
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const latest = selected.points[selected.points.length - 1];
  const f3 = selected.forecast[selected.forecast.length - 1];
  const rel = RELIABILITY[selected.reliability];
  const hasBand = selected.refLow !== undefined && selected.refHigh !== undefined;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Trends & Forecast</div>
          <h1 className="page-title">趋势分析</h1>
          <div className="page-sub">
            共 {analyses.length} 项指标有历史数据。选择指标查看历次变化、参考范围与未来 1–3 年趋势预测。
          </div>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon="shield" onClick={() => go('risk')}>
            风险评估
          </Button>
          <Button variant="primary" icon="upload" onClick={() => go('reports')}>
            录入报告
          </Button>
        </div>
      </div>

      <Card className="card-pad">
        <div className="row-between wrap filter-row">
          <div className="row filter-main" style={{ gap: 10 }}>
            <span className="tiny muted" style={{ fontWeight: 600 }}>
              分析指标
            </span>
            <select
              className="select filter-select"
              value={selected.code}
              onChange={(e) => setCode(e.target.value)}
              style={{ minWidth: 230 }}
            >
              {grouped.map((g) => (
                <optgroup label={CATEGORY_LABELS[g.cat]} key={g.cat}>
                  {g.items.map((a) => (
                    <option value={a.code} key={a.code}>
                      {a.name}（{a.points.length} 次）
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <Badge tone={statusTone(selected.status)}>{statusLabel(selected.status)}</Badge>
            <Badge tone={rel.tone}>{rel.label}</Badge>
          </div>
          <div className="tiny muted">参考范围 {rangeText(selected.refLow, selected.refHigh, selected.unit)}</div>
        </div>
      </Card>

      {code === 'bmi' && (missingBmi > 0 || backfill.progress || backfill.summary) && (
        <Note tone="info">
          {backfill.progress ? (
            <div>
              正在从本机附件重新识别体重指数：{backfill.progress.done}/{backfill.progress.total || '…'}
              {backfill.progress.label ? ` · ${dateShort(backfill.progress.label)}` : ''}。附件不会上传。
            </div>
          ) : (
            <>
              {missingBmi > 0 && (
                <div>
                  检测到 {missingBmi} 份历史报告还没有体重指数。旧版本可能只读取了 PDF
                  文字层；现在可用本机 OCR 从扫描件或照片中重新提取身高、体重和 BMI，附件不会上传。
                </div>
              )}
              {backfill.summary && <div style={{ marginTop: 6 }}>{backfill.summary}</div>}
              {missingBmi > 0 && (
                <div className="row" style={{ marginTop: 8 }}>
                  <Button variant="soft" size="sm" icon="refresh" onClick={() => void backfill.run()}>
                    重新识别这 {missingBmi} 份报告
                  </Button>
                </div>
              )}
            </>
          )}
        </Note>
      )}

      <div className="grid-4">
        <StatTile
          label="最近检测"
          value={formatValue(INDICATOR_MAP[selected.code], latest.value)}
          unit={selected.unit}
          badge={<Badge tone={statusTone(selected.status)}>{statusLabel(selected.status)}</Badge>}
          foot={dateShort(latest.date)}
        />
        <StatTile
          label="年均变化"
          value={slopeText(selected)}
          unit={selected.points.length >= 2 ? `${selected.unit}/年` : undefined}
          foot={selected.points.length >= 2 ? `${DIRECTION_TEXT[selected.direction]}趋势` : '至少需要 2 次检测'}
        />
        <StatTile
          label="3 年后预测"
          value={f3 ? formatValue(INDICATOR_MAP[selected.code], f3.value) : '—'}
          unit={f3 ? selected.unit : undefined}
          foot={f3 ? `${dateShort(f3.date)} · 线性外推` : '数据不足，暂不预测'}
        />
        <StatTile
          label="拟合度 R²"
          value={selected.points.length >= 2 ? selected.r2.toFixed(2) : '—'}
          foot={`${selected.points.length} 次检测 · ${rel.label}`}
        />
      </div>

      <Card>
        <CardHead
          title={`${selected.name}历年变化`}
          sub={`${selected.unit} · ${selected.points.length} 次检测${selected.forecast.length ? ' · 含 1 年与 3 年预测' : ''}`}
          icon="trend"
          actions={
            <div className="row" style={{ gap: 4 }}>
              <Button
                variant={view === 'chart' ? 'soft' : 'ghost'}
                size="sm"
                icon="activity"
                onClick={() => setView('chart')}
              >
                图表
              </Button>
              <Button
                variant={view === 'table' ? 'soft' : 'ghost'}
                size="sm"
                icon="file"
                onClick={() => setView('table')}
              >
                数据表
              </Button>
            </div>
          }
        />
        <div className="card-body" style={{ paddingTop: 2 }}>
          {view === 'chart' ? (
            <>
              <div className="chart-toolbar">
                <div className="legend-inline">
                  <span>
                    <i className="legend-swatch" /> 实测值
                  </span>
                  {selected.forecast.length > 0 && (
                    <span>
                      <i className="legend-swatch dashed" /> 趋势预测
                    </span>
                  )}
                  {hasBand && (
                    <span>
                      <i className="legend-swatch band" /> 参考范围
                    </span>
                  )}
                </div>
                <span className="tiny muted">预测基于最小二乘线性拟合</span>
              </div>
              <TrendChart analysis={selected} theme={theme} height={318} />
            </>
          ) : (
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th className="right">数值</th>
                    <th>参考范围</th>
                    <th>状态</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.points.map((p) => {
                    const st = itemStatus({ value: p.value, refLow: selected.refLow, refHigh: selected.refHigh });
                    return (
                      <tr key={p.date}>
                        <td>{dateShort(p.date)}</td>
                        <td className="right tnum" style={{ fontWeight: 600 }}>
                          {formatValue(INDICATOR_MAP[selected.code], p.value)}
                          <span className="tiny muted"> {selected.unit}</span>
                        </td>
                        <td className="tiny muted">{rangeText(selected.refLow, selected.refHigh)}</td>
                        <td>
                          <Badge tone={statusTone(st)}>{statusLabel(st)}</Badge>
                        </td>
                        <td className="tiny muted">实测</td>
                      </tr>
                    );
                  })}
                  {selected.forecast.map((f) => (
                    <tr key={f.date}>
                      <td>{dateShort(f.date)}</td>
                      <td className="right tnum" style={{ fontWeight: 600 }}>
                        {formatValue(INDICATOR_MAP[selected.code], f.value)}
                        <span className="tiny muted"> {selected.unit}</span>
                      </td>
                      <td className="tiny muted">{rangeText(selected.refLow, selected.refHigh)}</td>
                      <td>
                        <Badge tone="neutral" dot={false}>
                          预测
                        </Badge>
                      </td>
                      <td className="tiny muted">按当前趋势外推</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <div className="grid-2-equal">
        <Card>
          <CardHead title="趋势解读" sub={`${selected.name} · 基于 ${selected.points.length} 次检测`} icon="brain" />
          <div className="card-body">
            <div style={{ fontSize: 13, lineHeight: 1.75, color: 'var(--ink-2)' }}>{selected.interpretation}</div>

            {selected.willExceed && (
              <Note tone="warn">
                按当前趋势，预计在 {dateShort(selected.willExceed.date)} 前后
                {selected.willExceed.bound === 'high' ? '超过参考上限' : '低于参考下限'}（约{' '}
                {formatValue(INDICATOR_MAP[selected.code], selected.willExceed.value)} {selected.unit}）。建议提前 3–6
                个月复查，并针对可改变因素进行干预。
              </Note>
            )}

            <div className="row wrap" style={{ marginTop: 12 }}>
              <Badge tone={rel.tone}>{rel.label}</Badge>
              <Badge tone="neutral" dot={false}>
                R² {selected.points.length >= 2 ? selected.r2.toFixed(2) : '—'}
              </Badge>
              <Badge tone="neutral" dot={false}>
                年均{slopeText(selected) === '—' ? '变化未知' : ` ${slopeText(selected)} ${selected.unit}`}
              </Badge>
            </div>

            <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
              预测仅使用时间与数值做线性外推，未纳入用药、饮食、运动等变化。检测次数少或波动大时可靠性较低，结果仅供健康管理参考。
            </div>

            <div className="row" style={{ marginTop: 14 }}>
              <Button variant="soft" size="sm" icon="shield" onClick={() => go('risk')}>
                查看风险建议
              </Button>
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('plan')}>
                制定干预计划
              </Button>
            </div>
          </div>
        </Card>

        <Card>
          <CardHead
            title="重点关注"
            sub="按异常状态、变化方向与预测越界排序"
            icon="target"
            actions={
              <Button variant="ghost" size="sm" iconRight="chevron-right" onClick={() => go('reports')}>
                补充数据
              </Button>
            }
          />
          <div className="card-body" style={{ paddingTop: 4 }}>
            {key.length ? (
              <div className="list">
                {key.slice(0, 7).map((t) => {
                  const last = t.points[t.points.length - 1];
                  return (
                    <button
                      key={t.code}
                      type="button"
                      className="list-row"
                      onClick={() => {
                        setCode(t.code);
                        setView('chart');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      style={{ border: 0, background: 'transparent', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }}
                    >
                      <span
                        className="avatar-dot"
                        style={{
                          background: t.status === 'normal' ? 'var(--good-soft)' : 'var(--warning-soft)',
                          color: t.status === 'normal' ? 'var(--good)' : 'var(--warning)',
                        }}
                      >
                        <Icon name={t.direction === 'up' ? 'arrow-up' : t.direction === 'down' ? 'arrow-down' : 'activity'} />
                      </span>
                      <div className="list-main">
                        <div className="list-title">
                          {t.name}
                          <span className="tiny muted" style={{ fontWeight: 500, marginLeft: 6 }}>
                            {t.points.length} 次 · {DIRECTION_TEXT[t.direction]}
                          </span>
                        </div>
                        <div className="list-sub">{t.interpretation.split('。')[0]}。</div>
                      </div>
                      <div className="row" style={{ gap: 8, flex: '0 0 auto' }}>
                        <div className="right">
                          <div className="tnum" style={{ fontSize: 13, fontWeight: 680 }}>
                            {formatValue(INDICATOR_MAP[t.code], last.value)}
                            <span className="tiny muted"> {t.unit}</span>
                          </div>
                          <Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge>
                        </div>
                        <Sparkline values={t.points.map((p) => p.value)} tone={sparkTone(t)} width={58} height={24} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="card-sub" style={{ marginTop: 0 }}>
                重点指标还没有足够的历史记录。持续录入体检报告后，这里会自动汇总需要优先关注的指标。
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="tiny muted">
        趋势与预测用于观察长期变化方向，单次波动可能受检测时间、空腹状态、近期饮食与睡眠等因素影响。若指标持续异常或预测将越界，请及时复查并咨询医生。
      </div>
    </div>
  );
}

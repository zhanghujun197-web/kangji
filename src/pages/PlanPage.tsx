/**
 * 干预计划页：展示 plan.ts 生成的五类处方（运动/饮食/睡眠/生活方式/监测复查），
 * 支持每周打卡（体重、血压、运动量、睡眠等），打卡数据驱动计划迭代；
 * 还没有计划时提供"生成计划"入口。
 */
import { useMemo, useState } from 'react';
import type { HealthPlan, PlanContent, PlanPrescription, Profile, RiskAssessment, WeeklyCheckIn } from '../types';
import type { Tab } from '../nav';
import { currentWeekKey, planProgress } from '../lib/plan';
import { Badge, Button, Card, CardHead, ConfirmModal, EmptyState, Field, Note, ProgressRow, Tabs } from '../components/ui';
import { Icon } from '../components/Icons';
import { dateShort } from '../lib/format';
import { syncSupported } from '../lib/sync';

interface Props {
  profile: Profile | null;
  plan: HealthPlan | null;
  risk: RiskAssessment;
  onGenerate: () => void;
  onCheckIn: (checkIn: WeeklyCheckIn) => void;
  notify: (message: string) => void;
  go: (tab: Tab) => void;
}

type SectionKey = 'exercise' | 'diet' | 'sleep' | 'lifestyle' | 'monitor';

const SECTION_META: Array<{ key: SectionKey; label: string; icon: 'run' | 'food' | 'sleep' | 'brain' | 'stethoscope'; desc: string }> = [
  { key: 'exercise', label: '运动', icon: 'run', desc: '有氧、抗阻与日常活动' },
  { key: 'diet', label: '饮食', icon: 'food', desc: '能量、结构与限制' },
  { key: 'sleep', label: '睡眠', icon: 'sleep', desc: '时长、规律与睡前习惯' },
  { key: 'lifestyle', label: '生活方式', icon: 'brain', desc: '戒烟、压力、饮酒与体态' },
  { key: 'monitor', label: '监测复查', icon: 'stethoscope', desc: '自我监测与复查安排' },
];

const MOOD_LABEL = ['', '很差', '较差', '一般', '较好', '很好'];

interface CheckDraft {
  weight: string;
  waist: string;
  sbp: string;
  dbp: string;
  exerciseMin: string;
  sleepHours: string;
  alcoholUnits: string;
  cigarettes: string;
  mood: string;
  note: string;
}

function draftFrom(c: WeeklyCheckIn | undefined): CheckDraft {
  const s = (v: number | undefined) => (v === undefined ? '' : String(v));
  return {
    weight: s(c?.weight),
    waist: s(c?.waist),
    sbp: s(c?.sbp),
    dbp: s(c?.dbp),
    exerciseMin: s(c?.exerciseMin),
    sleepHours: s(c?.sleepHours),
    alcoholUnits: s(c?.alcoholUnits),
    cigarettes: s(c?.cigarettes),
    mood: s(c?.mood),
    note: c?.note ?? '',
  };
}

function PrescriptionCard({ p, index }: { p: PlanPrescription; index: number }) {
  return (
    <div className="prescription">
      <div className="prescription-title">
        <span className="num">{index + 1}</span>
        {p.title}
      </div>
      <div className="prescription-detail">{p.detail}</div>
      <ul className="advice-list">
        {p.items.map((it) => (
          <li key={it}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

export default function PlanPage({ profile, plan, risk, onGenerate, onCheckIn, notify, go }: Props) {
  const week = currentWeekKey();
  const existing = plan?.checkIns.find((c) => c.week === week);
  const [draft, setDraft] = useState<CheckDraft>(() => draftFrom(existing));
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [section, setSection] = useState<SectionKey>('exercise');

  const progress = useMemo(() => (plan ? planProgress(plan) : null), [plan]);
  const history = useMemo(
    () => (plan ? [...plan.checkIns].sort((a, b) => b.date.localeCompare(a.date)) : []),
    [plan],
  );

  if (!plan) {
    return (
      <div className="stack">
        <div className="page-head">
          <div>
            <div className="page-eyebrow">Health Plan</div>
            <h1 className="page-title">干预计划</h1>
            <div className="page-sub">
              根据体检指标、风险因素与生活方式，生成一份覆盖运动、饮食、睡眠与生活方式的 12 周个性化计划。
            </div>
          </div>
          <div className="head-actions">
            <Button variant="outline" icon="shield" onClick={() => go('risk')}>
              查看风险评估
            </Button>
          </div>
        </div>

        <Card>
          <EmptyState
            icon="spark"
            title="还没有干预计划"
            desc="计划会根据你的 BMI、血压、血糖、血脂、尿酸、肝肾功能与问卷结果，给出可执行的运动、饮食、睡眠和复查安排，并按周记录执行情况。"
            action={
              <Button variant="primary" icon="spark" onClick={onGenerate}>
                生成我的 12 周计划
              </Button>
            }
          />
        </Card>

        <div className="grid-3">
          {[
            { icon: 'run' as const, title: '运动处方', desc: '有氧、抗阻与日常活动，按当前运动量循序渐进。' },
            { icon: 'food' as const, title: '饮食处方', desc: '能量与蛋白质目标，针对血脂、血糖、尿酸等调整。' },
            { icon: 'sleep' as const, title: '睡眠与压力', desc: '固定作息、睡前习惯与减压练习。' },
          ].map((f) => (
            <Card key={f.title} className="card-pad">
              <span className="avatar-dot" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)', marginBottom: 10 }}>
                <Icon name={f.icon} />
              </span>
              <div style={{ fontSize: 13.5, fontWeight: 680 }}>{f.title}</div>
              <div className="card-sub" style={{ marginTop: 5 }}>
                {f.desc}
              </div>
            </Card>
          ))}
        </div>

        {(!profile || risk.coverage < 50) && (
          <Note tone="warn">
            当前档案数据较少，生成的计划会偏通用。建议先完善健康问卷并录入最近一次体检，计划中的能量目标、运动强度和复查安排会更贴合你的情况。
          </Note>
        )}
      </div>
    );
  }

  const content: PlanContent = plan.content;
  const targets = content.targets;
  const weekLabel = week.replace('-W', ' 年第 ') + ' 周';

  const setField = (key: keyof CheckDraft, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const toNum = (v: string): number | undefined => {
    if (v.trim() === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  const saveCheckIn = () => {
    const checkIn: WeeklyCheckIn = {
      week,
      date: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString(),
      weight: toNum(draft.weight),
      waist: toNum(draft.waist),
      sbp: toNum(draft.sbp),
      dbp: toNum(draft.dbp),
      exerciseMin: toNum(draft.exerciseMin),
      sleepHours: toNum(draft.sleepHours),
      alcoholUnits: toNum(draft.alcoholUnits),
      cigarettes: toNum(draft.cigarettes),
      mood: toNum(draft.mood),
      note: draft.note.trim() || undefined,
    };
    const filled = [checkIn.weight, checkIn.waist, checkIn.exerciseMin, checkIn.sleepHours, checkIn.mood].some(
      (v) => v !== undefined,
    );
    if (!filled) {
      notify('请至少填写体重、腰围、运动、睡眠或心情中的一项');
      return;
    }
    onCheckIn(checkIn);
    notify(existing ? '本周打卡已更新' : '本周打卡已记录');
  };

  const prescriptions = content[section];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Health Plan</div>
          <h1 className="page-title">干预计划</h1>
          <div className="page-sub">
            12 周分阶段执行 · 生成于 {dateShort(plan.createdAt.slice(0, 10))} · 共 {plan.checkIns.length} 次打卡
          </div>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon="download" onClick={() => window.print()}>
            打印 / 存 PDF
          </Button>
          <Button variant="outline" icon="refresh" onClick={() => setConfirmRegen(true)}>
            重新生成
          </Button>
          <Button
            variant="primary"
            icon="check"
            onClick={() => document.getElementById('checkin')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            本周打卡
          </Button>
        </div>
      </div>

      <div className="plan-hero">
        <div className="row-between wrap" style={{ alignItems: 'flex-start', gap: 14 }}>
          <div style={{ minWidth: 260, flex: '1 1 380px' }}>
            <div className="row" style={{ gap: 8, marginBottom: 8 }}>
              <Badge tone="brand">12 周计划</Badge>
              <Badge tone="neutral" dot={false}>
                {plan.checkIns.length ? `已坚持 ${plan.checkIns.length} 周` : '等待第一次打卡'}
              </Badge>
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.75, color: 'var(--ink-2)' }}>{content.summary}</div>
            <div className="hint" style={{ marginTop: 9, lineHeight: 1.6 }}>
              {content.riskSummary}
            </div>
          </div>
          <div style={{ flex: '0 0 auto' }}>
            <Button variant="soft" size="sm" icon="shield" onClick={() => go('risk')}>
              查看风险依据
            </Button>
          </div>
        </div>

        <div className="plan-targets">
          <div className="target">
            <div className="target-label">有氧运动</div>
            <div className="target-value">
              {targets.exerciseMinPerWeek}–300<span className="unit"> 分钟/周</span>
            </div>
          </div>
          <div className="target">
            <div className="target-label">睡眠时长</div>
            <div className="target-value">
              {targets.sleepHoursMin}–{targets.sleepHoursMax}
              <span className="unit"> 小时/晚</span>
            </div>
          </div>
          <div className="target">
            <div className="target-label">体重目标</div>
            <div className="target-value">
              {targets.weight ? `${targets.weight}` : '维持'}
              {targets.weight && <span className="unit"> kg</span>}
            </div>
          </div>
          <div className="target">
            <div className="target-label">腰围目标</div>
            <div className="target-value">
              {targets.waist}
              <span className="unit"> cm 以下</span>
            </div>
          </div>
        </div>

        <div className="row wrap" style={{ marginTop: 13, gap: 6 }}>
          {content.calorieTarget && <Badge tone="neutral">每日约 {content.calorieTarget} kcal</Badge>}
          {content.proteinTarget && <Badge tone="neutral">蛋白质约 {content.proteinTarget} g/天</Badge>}
          <Badge tone="neutral">每周 2 次抗阻训练</Badge>
          <Badge tone="neutral">每周打卡 1 次</Badge>
        </div>
      </div>

      <div id="checkin">
      <Card className="card-pad">
        <div className="row-between wrap" style={{ marginBottom: 12, gap: 10 }}>
          <div>
            <h3 className="card-title">
              <Icon name="calendar" size={16} style={{ color: 'var(--brand)' }} />
              本周健康打卡
            </h3>
            <div className="card-sub">
              {weekLabel} · 只记录有数据的一项或几项，建议每周固定时间填写。
            </div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {existing && <Badge tone="good">本周已打卡</Badge>}
            <Badge tone="neutral" dot={false}>
              {existing ? '更新本周记录' : '约 2 分钟'}
            </Badge>
          </div>
        </div>

        <div className="checkin-grid">
          <Field label="体重" htmlFor="ci-weight" hint={targets.weight ? `目标 ${targets.weight} kg` : undefined}>
            <div className="input-group">
              <input
                id="ci-weight"
                className="input"
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="如 68.5"
                value={draft.weight}
                onChange={(e) => setField('weight', e.target.value)}
              />
              <span className="input-unit">kg</span>
            </div>
          </Field>
          <Field label="腰围" htmlFor="ci-waist" hint={`目标 ${targets.waist} cm 以下`}>
            <div className="input-group">
              <input
                id="ci-waist"
                className="input"
                type="number"
                step="0.5"
                inputMode="decimal"
                placeholder="如 84"
                value={draft.waist}
                onChange={(e) => setField('waist', e.target.value)}
              />
              <span className="input-unit">cm</span>
            </div>
          </Field>
          <Field label="收缩压" htmlFor="ci-sbp">
            <div className="input-group">
              <input
                id="ci-sbp"
                className="input"
                type="number"
                inputMode="numeric"
                placeholder="如 126"
                value={draft.sbp}
                onChange={(e) => setField('sbp', e.target.value)}
              />
              <span className="input-unit">mmHg</span>
            </div>
          </Field>
          <Field label="舒张压" htmlFor="ci-dbp">
            <div className="input-group">
              <input
                id="ci-dbp"
                className="input"
                type="number"
                inputMode="numeric"
                placeholder="如 82"
                value={draft.dbp}
                onChange={(e) => setField('dbp', e.target.value)}
              />
              <span className="input-unit">mmHg</span>
            </div>
          </Field>
          <Field label="本周运动" htmlFor="ci-exercise" hint={`目标 ${targets.exerciseMinPerWeek} 分钟以上`}>
            <div className="input-group">
              <input
                id="ci-exercise"
                className="input"
                type="number"
                inputMode="numeric"
                placeholder="如 150"
                value={draft.exerciseMin}
                onChange={(e) => setField('exerciseMin', e.target.value)}
              />
              <span className="input-unit">分钟</span>
            </div>
          </Field>
          <Field label="平均睡眠" htmlFor="ci-sleep">
            <div className="input-group">
              <input
                id="ci-sleep"
                className="input"
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="如 7.2"
                value={draft.sleepHours}
                onChange={(e) => setField('sleepHours', e.target.value)}
              />
              <span className="input-unit">小时</span>
            </div>
          </Field>
          <Field label="饮酒量" htmlFor="ci-alcohol" hint="1 标准杯 ≈ 啤酒 350ml">
            <div className="input-group">
              <input
                id="ci-alcohol"
                className="input"
                type="number"
                step="0.5"
                inputMode="decimal"
                placeholder="如 0"
                value={draft.alcoholUnits}
                onChange={(e) => setField('alcoholUnits', e.target.value)}
              />
              <span className="input-unit">标准杯</span>
            </div>
          </Field>
          <Field label="吸烟支数" htmlFor="ci-cigarettes">
            <div className="input-group">
              <input
                id="ci-cigarettes"
                className="input"
                type="number"
                inputMode="numeric"
                placeholder="如 0"
                value={draft.cigarettes}
                onChange={(e) => setField('cigarettes', e.target.value)}
              />
              <span className="input-unit">支/周</span>
            </div>
          </Field>
          <Field label="心情与精力" htmlFor="ci-mood" className="span-2">
            <select
              id="ci-mood"
              className="select"
              value={draft.mood}
              onChange={(e) => setField('mood', e.target.value)}
            >
              <option value="">未填写</option>
              {[5, 4, 3, 2, 1].map((m) => (
                <option key={m} value={m}>
                  {MOOD_LABEL[m]}（{m}/5）
                </option>
              ))}
            </select>
          </Field>
          <Field label="本周备注" htmlFor="ci-note" className="span-2">
            <input
              id="ci-note"
              className="input"
              placeholder="如：完成 4 次快走，睡眠比上周提前 30 分钟"
              value={draft.note}
              onChange={(e) => setField('note', e.target.value)}
            />
          </Field>
        </div>

        <div className="row-between wrap" style={{ marginTop: 14, gap: 10 }}>
          <div className="hint" style={{ maxWidth: 520, lineHeight: 1.6 }}>
            打卡数据先保存在本机浏览器，用于计算执行依从性与体重变化；
            {syncSupported() ? '登录账号后会随计划一起端到端加密同步。' : '不会上传到任何服务器。'}
          </div>
          <Button variant="primary" icon="save" onClick={saveCheckIn}>
            {existing ? '更新本周打卡' : '保存本周打卡'}
          </Button>
        </div>
      </Card>
      </div>

      <div className="grid-2-equal">
        <Card>
          <CardHead
            title="执行进度"
            sub={progress && progress.weeks ? `已记录 ${progress.weeks} 周 · 综合依从性 ${progress.adherence}%` : '完成打卡后自动计算'}
            icon="activity"
          />
          <div className="card-body" style={{ paddingTop: 4 }}>
            <div className="grid-3" style={{ gap: 10, marginBottom: 15 }}>
              <div>
                <div className="tiny muted">平均运动</div>
                <div style={{ fontSize: 20, fontWeight: 720, letterSpacing: '-0.02em' }}>
                  {progress?.exerciseAvg || 0}
                  <span className="unit" style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 500 }}>
                    {' '}
                    分钟
                  </span>
                </div>
              </div>
              <div>
                <div className="tiny muted">平均睡眠</div>
                <div style={{ fontSize: 20, fontWeight: 720, letterSpacing: '-0.02em' }}>
                  {progress?.sleepAvg || '—'}
                  <span className="unit" style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 500 }}>
                    {' '}
                    小时
                  </span>
                </div>
              </div>
              <div>
                <div className="tiny muted">体重变化</div>
                <div style={{ fontSize: 20, fontWeight: 720, letterSpacing: '-0.02em' }}>
                  {progress?.weightChange === null || progress?.weightChange === undefined
                    ? '—'
                    : `${progress.weightChange > 0 ? '+' : ''}${progress.weightChange}`}
                  <span className="unit" style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 500 }}>
                    {' '}
                    kg
                  </span>
                </div>
              </div>
            </div>

            <div className="stack-sm">
              <ProgressRow
                label="运动达标率"
                value={progress?.exerciseAdherence ?? 0}
                display={`${progress?.exerciseAdherence ?? 0}%`}
                tone={
                  (progress?.exerciseAdherence ?? 0) >= 80
                    ? 'good'
                    : (progress?.exerciseAdherence ?? 0) >= 50
                      ? 'warn'
                      : 'bad'
                }
              />
              <ProgressRow
                label="睡眠达标率"
                value={progress?.sleepAdherence ?? 0}
                display={`${progress?.sleepAdherence ?? 0}%`}
                tone={
                  (progress?.sleepAdherence ?? 0) >= 70
                    ? 'good'
                    : (progress?.sleepAdherence ?? 0) >= 40
                      ? 'warn'
                      : 'bad'
                }
              />
            </div>

            <div className="hint" style={{ marginTop: 11, lineHeight: 1.6 }}>
              达标率 = 平均每周运动分钟 ÷ 目标分钟；睡眠达标率 = 睡眠在 {targets.sleepHoursMin}–
              {targets.sleepHoursMax} 小时的打卡占比。
            </div>

            {progress?.latestWeight !== null && progress?.latestWeight !== undefined && (
              <div className="note" style={{ marginTop: 12 }}>
                <Icon name="scale" />
                <div>
                  最近一次记录体重 <b>{progress.latestWeight} kg</b>
                  {targets.weight && `，距目标 ${Math.abs(Math.round((progress.latestWeight - targets.weight) * 10) / 10)} kg`}
                  。减重速度以每周 0.5–1 kg 为宜，避免快速减重。
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHead
            title="打卡记录"
            sub={history.length ? `最近 ${Math.min(history.length, 6)} 次` : '每周一条，形成可回看的健康轨迹'}
            icon="calendar"
            actions={
              history.length ? (
                <Badge tone="brand">{history.length} 周</Badge>
              ) : undefined
            }
          />
          <div className="card-body" style={{ paddingTop: 4 }}>
            {history.length ? (
              <div className="checkin-history">
                {history.slice(0, 6).map((c) => {
                  const bits = [
                    c.weight !== undefined ? `${c.weight} kg` : '',
                    c.exerciseMin !== undefined ? `运动 ${c.exerciseMin} 分钟` : '',
                    c.sleepHours !== undefined ? `睡眠 ${c.sleepHours} 小时` : '',
                  ].filter(Boolean);
                  return (
                    <div className="week-row" key={c.week}>
                      <span className="tiny muted tnum">{dateShort(c.date)}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 560, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {bits.join(' · ') || '已打卡'}
                        </div>
                        {c.note && (
                          <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.note}
                          </div>
                        )}
                      </div>
                      <span className="row" style={{ gap: 5, flex: '0 0 auto' }}>
                        {c.mood !== undefined && <Badge tone="neutral">{MOOD_LABEL[c.mood] ?? `心情 ${c.mood}`}</Badge>}
                        {c.week === week && <Badge tone="brand">本周</Badge>}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty" style={{ padding: '28px 12px' }}>
                <div className="empty-icon">
                  <Icon name="calendar" />
                </div>
                <div className="empty-title">还没有打卡记录</div>
                <div className="empty-desc">填写上方的本周打卡，开始记录体重、运动与睡眠变化。</div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="12 周执行路径" sub="按阶段推进，先建立基线，再强化执行，最后巩固与复查" icon="plan" />
        <div className="card-body" style={{ paddingTop: 8 }}>
          <div className="phase-list">
            {content.phases.map((phase, i) => (
              <div className="phase" key={phase.title}>
                <div className="phase-line">
                  <span className="phase-dot">{i + 1}</span>
                </div>
                <div>
                  <div className="phase-title">
                    {phase.title}
                    <span className="phase-weeks">{phase.weeks}</span>
                  </div>
                  <div className="phase-focus">{phase.focus}</div>
                  <ul className="advice-list">
                    {phase.actions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHead
          title="个性化处方"
          sub={SECTION_META.find((s) => s.key === section)?.desc}
          icon={SECTION_META.find((s) => s.key === section)?.icon ?? 'plan'}
        />
        <div className="card-body" style={{ paddingTop: 2 }}>
          <Tabs
            items={SECTION_META.map((s) => ({ key: s.key, label: s.label }))}
            value={section}
            onChange={(k) => setSection(k as SectionKey)}
          />
          <div style={{ marginTop: 14 }}>
            {prescriptions.map((p, i) => (
              <PrescriptionCard p={p} index={i} key={p.title} />
            ))}
          </div>
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
            处方根据当前体检与问卷生成。执行 4–6 周或复查结果变化后，可重新生成计划以调整目标与强度。
          </div>
        </div>
      </Card>

      <div className="row-between wrap" style={{ gap: 12 }}>
        <div className="tiny muted" style={{ maxWidth: 680, lineHeight: 1.65 }}>
          计划中的运动强度、饮食与复查安排为一般健康管理建议。若存在明确疾病、正在服药、近期接受手术，或运动中出现胸痛、眩晕、呼吸困难，请先咨询医生并调整计划。
        </div>
        <div className="row">
          <Button variant="outline" icon="refresh" onClick={() => setConfirmRegen(true)}>
            重新生成
          </Button>
          <Button variant="soft" icon="trend" onClick={() => go('trends')}>
            查看趋势
          </Button>
        </div>
      </div>

      <ConfirmModal
        open={confirmRegen}
        onClose={() => setConfirmRegen(false)}
        onConfirm={() => {
          onGenerate();
          setDraft(draftFrom(undefined));
          notify('已根据最新数据重新生成干预计划');
        }}
        title="重新生成干预计划？"
        desc="将根据当前体检数据、风险评估与问卷重新生成 12 周计划。已有的打卡记录会一并清除，建议先导出备份。"
        confirmText="重新生成"
      />
    </div>
  );
}

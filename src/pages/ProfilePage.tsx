/**
 * 健康档案页：用户信息中心（已合并原"我的"页面的全部功能）——
 * 1. 档案表单：基本信息 + 分区问卷（questionnaire.ts 数据驱动，按 showIf 显隐）
 * 2. 账号卡：登录状态、上次同步时间、立即同步（syncDirty 时提示有未推送变更）
 * 3. 设置列表：仅「设置」一个入口（外观/备份/示例/清空集中在 SettingsModal，账号管理走账号卡按钮）
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  QUESTIONNAIRE_SECTIONS,
  isAnswered,
  questionnaireCompletion,
  visibleQuestions,
  visibleSections,
  type Question,
  type QSection,
} from '../data/questionnaire';
import type { AnswerValue, Profile } from '../types';
import type { Tab } from '../nav';
import type { AccountState } from '../lib/sync';
import { Badge, Button, Card, Field, Note, Progress } from '../components/ui';
import { Icon, type IconName } from '../components/Icons';
import Avatar from '../components/Avatar';
import { ageText } from '../lib/format';
import { syncSupported } from '../lib/sync';
import { AVATAR_PRESETS, fileToAvatar, presetThumbSrc, profileAvatarSrc } from '../lib/avatars';

interface Props {
  profile: Profile | null;
  onSave: (profile: Profile) => void;
  notify: (message: string) => void;
  go: (tab: Tab) => void;
  // 从原 "我的" 页面合并进来的账号/同步/设置
  account: AccountState;
  syncDirty: boolean;
  canSync: boolean;
  onOpenAccount: () => void;
  onSyncNow: () => void;
  onOpenSettings: () => void;
}

const SECTION_ICONS: Record<string, IconName> = {
  history: 'file',
  smoking: 'smoke',
  drinking: 'drink',
  activity: 'run',
  diet: 'food',
  sleep: 'sleep',
  mental: 'brain',
  women: 'woman',
  goals: 'target',
};

// ---- 以下函数从 MePage 合并 ----
const SYNC_STATUS_TEXT: Record<AccountState['status'], string> = {
  anon: '未登录',
  locked: '待解锁',
  connecting: '连接中',
  synced: '已同步',
  syncing: '同步中',
  offline: '离线',
  error: '同步异常',
};

function statusTone(status: AccountState['status']): 'good' | 'warn' | 'neutral' | 'brand' {
  if (status === 'synced') return 'good';
  if (status === 'syncing' || status === 'connecting') return 'brand';
  if (status === 'offline' || status === 'error' || status === 'locked') return 'warn';
  return 'neutral';
}

function timeText(iso?: string): string {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '尚未同步';
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}
// ---- MePage 辅助函数结束 ----

function blankProfile(): Profile {
  return {
    basic: {
      name: '',
      gender: 'male',
      birthDate: '',
      height: 0,
      weight: 0,
      waist: 0,
      occupation: '',
      city: '',
      phone: '',
    },
    answers: {},
    updatedAt: new Date().toISOString(),
  };
}

export default function ProfilePage({
  profile,
  onSave,
  notify,
  go,
  account,
  syncDirty,
  canSync,
  onOpenAccount,
  onSyncNow,
  onOpenSettings,
}: Props) {
  const [draft, setDraft] = useState<Profile>(() => profile ?? blankProfile());
  const [activeId, setActiveId] = useState('history');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDraft(profile ?? blankProfile());
    setDirty(false);
  }, [profile]);

  const sections = useMemo(() => visibleSections(draft.answers, draft.basic), [draft.answers, draft.basic]);
  const active = sections.find((s) => s.id === activeId) ?? sections[0];
  const questions = active ? visibleQuestions(active, draft.answers, draft.basic) : [];
  const completion = questionnaireCompletion(draft.answers, draft.basic);

  const bmi =
    draft.basic.height > 0 && draft.basic.weight > 0
      ? draft.basic.weight / Math.pow(draft.basic.height / 100, 2)
      : 0;
  const bmiLabel = bmi === 0 ? '' : bmi < 18.5 ? '偏瘦' : bmi < 24 ? '正常' : bmi < 28 ? '超重' : '肥胖';
  const bmiTone = bmi === 0 ? 'neutral' : bmi >= 24 ? 'warn' : bmi < 18.5 ? 'warn' : 'good';

  const setBasic = <K extends keyof Profile['basic']>(key: K, value: Profile['basic'][K]) => {
    setDraft((d) => ({ ...d, basic: { ...d.basic, [key]: value } }));
    setDirty(true);
  };

  const setAnswer = (id: string, value: AnswerValue) => {
    setDraft((d) => ({ ...d, answers: { ...d.answers, [id]: value } }));
    setDirty(true);
  };

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const setAvatar = (avatar: string | undefined) => {
    setDraft((d) => ({ ...d, avatar }));
    setDirty(true);
  };

  const pickAvatarFile = async (file: File) => {
    setAvatarBusy(true);
    try {
      setAvatar(await fileToAvatar(file));
      notify('头像已更新，保存档案后生效');
    } catch (e) {
      notify(`头像上传失败：${(e as Error).message || '请换一张图片'}`);
    } finally {
      setAvatarBusy(false);
    }
  };

  const save = () => {
    const next: Profile = { ...draft, updatedAt: new Date().toISOString() };
    onSave(next);
    setDraft(next);
    setDirty(false);
    notify(completion >= 80 ? '健康档案已保存' : `健康档案已保存，完成度 ${completion}%，可继续补充`);
  };

  const progressOf = (section: QSection) => {
    const qs = visibleQuestions(section, draft.answers, draft.basic);
    const answered = qs.filter((q) => isAnswered(draft.answers[q.id])).length;
    return { answered, total: qs.length, pct: qs.length ? Math.round((answered / qs.length) * 100) : 0 };
  };

  const activeIndex = sections.findIndex((s) => s.id === active?.id);
  const goSection = (delta: number) => {
    const next = sections[activeIndex + delta];
    if (!next) return;
    setActiveId(next.id);
    requestAnimationFrame(() => {
      const el = document.getElementById('health-questionnaire');
      if (!el) return;
      const topbar = document.querySelector<HTMLElement>('.topbar');
      const offset =
        topbar && getComputedStyle(topbar).display !== 'none' ? topbar.offsetHeight + 12 : 12;
      const top = el.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' });
    });
  };

  const renderQuestion = (q: Question) => {
    const value = draft.answers[q.id];
    const isFull = q.width === 'full';
    const options = q.options ?? [];

    let control: ReactNode = null;

    if (q.type === 'single' || q.type === 'scale') {
      const current = typeof value === 'string' ? value : value !== undefined ? String(value) : '';
      const longLabels = options.some((o) => o.label.length > 7);
      control = (
        <div className={longLabels ? 'choice-grid' : 'choices'}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              className={`choice${current === o.value ? ' active' : ''}`}
              aria-pressed={current === o.value}
              onClick={() => setAnswer(q.id, o.value)}
            >
              {q.type === 'scale' && <span className="check">{current === o.value && <Icon name="check" />}</span>}
              {o.label}
            </button>
          ))}
        </div>
      );
    } else if (q.type === 'multi') {
      const current = Array.isArray(value) ? value : [];
      control = (
        <div className="choice-grid">
          {options.map((o) => {
            const on = current.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                className={`choice${on ? ' active' : ''}`}
                aria-pressed={on}
                onClick={() => {
                  let next: string[];
                  if (o.value === 'none') {
                    next = on ? [] : ['none'];
                  } else {
                    next = on ? current.filter((x) => x !== o.value) : [...current.filter((x) => x !== 'none'), o.value];
                  }
                  setAnswer(q.id, next);
                }}
              >
                <span className="check">{on && <Icon name="check" />}</span>
                {o.label}
              </button>
            );
          })}
        </div>
      );
    } else if (q.type === 'number') {
      control = (
        <div className="input-group">
          <input
            id={q.id}
            className="input"
            type="number"
            inputMode="decimal"
            min={q.min}
            max={q.max}
            step={q.step ?? 1}
            value={value === undefined || value === '' ? '' : Number(value)}
            placeholder={q.placeholder}
            onChange={(e) => setAnswer(q.id, e.target.value === '' ? '' : Number(e.target.value))}
          />
          {q.unit && <span className="input-unit">{q.unit}</span>}
        </div>
      );
    } else if (q.type === 'time' || q.type === 'date') {
      control = (
        <input
          id={q.id}
          className="input"
          type={q.type}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => setAnswer(q.id, e.target.value)}
        />
      );
    } else {
      control = (
        <textarea
          id={q.id}
          className="textarea"
          rows={2}
          value={typeof value === 'string' ? value : ''}
          placeholder={q.placeholder}
          onChange={(e) => setAnswer(q.id, e.target.value)}
        />
      );
    }

    return (
      <div className={`q-item${isFull ? ' full' : ''}`} key={q.id}>
        <label className="q-label" htmlFor={q.id}>
          {q.label}
          {q.required && <span className="req" style={{ color: 'var(--critical)' }}> *</span>}
        </label>
        {control}
        {q.help && <div className="hint" style={{ marginTop: 5 }}>{q.help}</div>}
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Health Profile</div>
          <h1 className="page-title">健康档案</h1>
          <div className="page-sub">
            标准化健康问卷覆盖疾病史、生活方式、睡眠心理与健康目标，是评分、风险评估和干预计划的基础。
          </div>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon="shield" onClick={() => go('risk')}>
            查看风险评估
          </Button>
          <Button variant="primary" icon="save" onClick={save}>
            保存档案
          </Button>
        </div>
      </div>

      <Card>
        <div className="card-head pad">
          <div>
            <h3 className="card-title">
              <Icon name="user" size={16} style={{ color: 'var(--brand)' }} />
              基本资料
            </h3>
            <div className="card-sub">身高、体重与年龄用于计算 BMI、基础代谢和个性化目标。</div>
          </div>
          <div className="card-actions">
            <Badge tone="brand">档案完整度 {completion}%</Badge>
            {bmi > 0 && (
              <Badge tone={bmiTone}>
                BMI {bmi.toFixed(1)} · {bmiLabel}
              </Badge>
            )}
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 2 }}>
          <div className="avatar-picker" style={{ marginBottom: 10 }}>
            <img
              className="user-avatar"
              src={profileAvatarSrc(draft, 112)}
              alt="当前头像"
              width={44}
              height={44}
              style={{ width: 44, height: 44 }}
            />
            <div className="avatar-choices">
              {AVATAR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`avatar-choice${draft.avatar === p.id ? ' active' : ''}`}
                  title={p.label}
                  aria-label={`选择头像：${p.label}`}
                  onClick={() => setAvatar(p.id)}
                >
                  <img src={presetThumbSrc(p)} alt={p.label} />
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
              <Button
                variant="soft"
                size="sm"
                icon="upload"
                disabled={avatarBusy}
                onClick={() => avatarFileRef.current?.click()}
              >
                {avatarBusy ? '处理中…' : '上传头像'}
              </Button>
              {draft.avatar && (
                <Button variant="ghost" size="sm" icon="refresh" onClick={() => setAvatar(undefined)}>
                  恢复默认
                </Button>
              )}
            </div>
            <input
              ref={avatarFileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void pickAvatarFile(f);
                e.target.value = '';
              }}
            />
          </div>
          <div className="tiny muted" style={{ marginBottom: 10 }}>
            头像会压缩到 192px 后保存在本机；登录账号时随档案一起端到端加密同步。不上传原图。
          </div>
          <div className="form-grid cols-3">
            <Field label="姓名" required htmlFor="basic-name">
              <input
                id="basic-name"
                className="input"
                value={draft.basic.name}
                placeholder="你的称呼"
                onChange={(e) => setBasic('name', e.target.value)}
              />
            </Field>
            <Field label="性别" required>
              <div className="radio-group">
                {[
                  { value: 'male', label: '男' },
                  { value: 'female', label: '女' },
                ].map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    className={draft.basic.gender === o.value ? 'active' : ''}
                    onClick={() => setBasic('gender', o.value as 'male' | 'female')}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="出生日期" required htmlFor="basic-birth" hint={ageText(draft.basic.birthDate) || undefined}>
              <input
                id="basic-birth"
                className="input"
                type="date"
                value={draft.basic.birthDate}
                onChange={(e) => setBasic('birthDate', e.target.value)}
              />
            </Field>
            <Field label="身高" htmlFor="basic-height">
              <div className="input-group">
                <input
                  id="basic-height"
                  className="input"
                  type="number"
                  min={80}
                  max={250}
                  value={draft.basic.height || ''}
                  placeholder="170"
                  onChange={(e) => setBasic('height', Number(e.target.value))}
                />
                <span className="input-unit">cm</span>
              </div>
            </Field>
            <Field label="体重" htmlFor="basic-weight">
              <div className="input-group">
                <input
                  id="basic-weight"
                  className="input"
                  type="number"
                  min={20}
                  max={300}
                  step={0.1}
                  value={draft.basic.weight || ''}
                  placeholder="65"
                  onChange={(e) => setBasic('weight', Number(e.target.value))}
                />
                <span className="input-unit">kg</span>
              </div>
            </Field>
            <Field label="腰围" htmlFor="basic-waist" hint="男性 ≥90cm、女性 ≥85cm 提示中心性肥胖">
              <div className="input-group">
                <input
                  id="basic-waist"
                  className="input"
                  type="number"
                  min={40}
                  max={200}
                  step={0.5}
                  value={draft.basic.waist || ''}
                  placeholder="80"
                  onChange={(e) => setBasic('waist', Number(e.target.value))}
                />
                <span className="input-unit">cm</span>
              </div>
            </Field>
            <Field label="职业" htmlFor="basic-occupation">
              <input
                id="basic-occupation"
                className="input"
                value={draft.basic.occupation}
                placeholder="如：教师、程序员、销售"
                onChange={(e) => setBasic('occupation', e.target.value)}
              />
            </Field>
            <Field label="所在城市" htmlFor="basic-city">
              <input
                id="basic-city"
                className="input"
                value={draft.basic.city}
                placeholder="如：杭州"
                onChange={(e) => setBasic('city', e.target.value)}
              />
            </Field>
            <Field
              label="联系电话"
              htmlFor="basic-phone"
              hint={syncSupported() ? '用于体检预约提醒；登录后随档案加密同步' : '用于体检预约提醒；仅保存在本机'}
            >
              <input
                id="basic-phone"
                className="input"
                value={draft.basic.phone}
                placeholder="选填"
                onChange={(e) => setBasic('phone', e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>

      <Card id="health-questionnaire">
        <div className="card-head" style={{ paddingBottom: 12 }}>
          <div>
            <h3 className="card-title">
              <Icon name="plan" size={16} style={{ color: 'var(--brand)' }} />
              健康问卷
            </h3>
            <div className="card-sub">共 {QUESTIONNAIRE_SECTIONS.length} 个部分。带 * 为必填，未填写的部分不影响先保存。</div>
          </div>
          <Badge tone={completion >= 80 ? 'good' : completion >= 50 ? 'warn' : 'neutral'}>
            已完成 {completion}%
          </Badge>
        </div>

        <div style={{ padding: '0 20px' }}>
          <div className="pill-tabs" style={{ paddingBottom: 14 }}>
            {sections.map((s) => {
              const pr = progressOf(s);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`pill-tab${active?.id === s.id ? ' active' : ''}`}
                  onClick={() => setActiveId(s.id)}
                >
                  {pr.answered === pr.total && pr.total > 0 ? '✓ ' : ''}
                  {s.title}
                  <span style={{ opacity: 0.65, marginLeft: 4, fontSize: 10 }}>
                    {pr.answered}/{pr.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {active && (
          <div className="form-section" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}>
            <div className="row" style={{ alignItems: 'center', marginBottom: 3 }}>
              <span className="avatar-dot" style={{ width: 26, height: 26, borderRadius: 8 }}>
                <Icon name={SECTION_ICONS[active.id] ?? 'info'} size={14} />
              </span>
              <h4 className="form-section-title" style={{ margin: 0 }}>
                {active.title}
              </h4>
              <span className="tiny muted right">
                {progressOf(active).answered}/{progressOf(active).total} 项已填写
              </span>
            </div>
            <p className="form-section-desc">{active.desc}</p>
            <div className="q-list">{questions.map(renderQuestion)}</div>

            <div className="row-between" style={{ marginTop: 20 }}>
              <Button variant="ghost" size="sm" icon="chevron-left" onClick={() => goSection(-1)} disabled={activeIndex <= 0}>
                上一部分
              </Button>
              <span className="tiny muted">
                {activeIndex + 1} / {sections.length}
              </span>
              <Button variant="soft" size="sm" iconRight="chevron-right" onClick={() => goSection(1)} disabled={activeIndex >= sections.length - 1}>
                下一部分
              </Button>
            </div>
          </div>
        )}
      </Card>

      {completion < 80 && (
        <Note>
          完整填写问卷可以让风险评估和干预计划更准确。尤其是吸烟、饮酒、运动、饮食、睡眠与压力部分，会直接影响生活方式评分。
        </Note>
      )}

      <div className="card card-pad save-bar">
        <div className="row-between wrap" style={{ marginBottom: 9 }}>
          <div className="row" style={{ gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 650 }}>档案完整度 {completion}%</span>
            {dirty && <Badge tone="warn">有未保存的修改</Badge>}
            {!dirty && profile && <Badge tone="good">已保存</Badge>}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(profile ?? blankProfile());
                  setDirty(false);
                  notify('已撤销未保存的修改');
                }}
              >
                撤销修改
              </Button>
            )}
            <Button variant="primary" icon="save" onClick={save}>
              保存健康档案
            </Button>
          </div>
        </div>
        <Progress value={completion} tone={completion >= 80 ? 'good' : completion >= 50 ? 'warn' : 'bad'} label="档案完整度" />
      </div>

      {/* ===== 账号与同步区（原"我的"页面合并至此） ===== */}
      <div>
        <div className="page-eyebrow" style={{ marginBottom: 8 }}>Account & Sync</div>
        <h2 className="page-title" style={{ marginBottom: 4 }}>账号与同步</h2>
        <div className="page-sub" style={{ marginBottom: 14 }}>
          跨设备同步、应用设置与外观切换集中在这里管理。
        </div>
      </div>

      <Card>
        <div className="card-pad">
          <div className="account-card">
            {profile?.avatar ? (
              <Avatar profile={profile} size={44} />
            ) : (
              <span className="account-avatar" style={{ width: 44, height: 44 }}>
                <Icon name="account" size={22} />
              </span>
            )}
            <div className="account-main">
              <div className="account-name">{account.username || (canSync ? '未登录' : '离线使用')}</div>
              <div className="account-sub">
                {account.status !== 'anon' && account.status !== 'locked'
                  ? `上次同步：${timeText(account.lastSyncAt)}${account.message ? ` · ${account.message}` : ''}`
                  : syncDirty
                    ? '本机有未同步的数据变更'
                    : canSync
                      ? '健康数据仅保存在当前设备'
                      : '离线单文件版，数据仅保存在本机'}
              </div>
            </div>
            {canSync && <Badge tone={statusTone(account.status)}>{SYNC_STATUS_TEXT[account.status]}</Badge>}
          </div>

          {canSync && account.status !== 'anon' && account.status !== 'locked' && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="primary"
                icon="refresh"
                onClick={() => void onSyncNow()}
                disabled={account.status === 'syncing' || account.status === 'connecting'}
              >
                {account.status === 'syncing' || account.status === 'connecting'
                  ? '正在同步…'
                  : syncDirty
                    ? '立即同步并保存备份'
                    : '立即同步'}
              </Button>
              <Button variant="ghost" onClick={onOpenAccount}>
                管理账号
              </Button>
            </div>
          )}

          {canSync && (account.status === 'anon' || account.status === 'locked') && (
            <div style={{ marginTop: 12 }}>
              <Button variant="primary" icon="lock" onClick={onOpenAccount}>
                {account.status === 'locked' ? '解锁同步' : '登录 / 注册并开启同步'}
              </Button>
            </div>
          )}

          {!canSync && (
            <div style={{ marginTop: 12 }}>
              <Note tone="warn" icon="lock">
                当前为离线单文件版，无法连接同步服务。数据仍完整保存在本机，可通过「设置 → 导出备份」迁移到其他设备。
              </Note>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <div className="me-list">
          <button type="button" className="list-row" onClick={onOpenSettings}>
            <span className="list-icon">
              <Icon name="settings" />
            </span>
            <span className="list-main">
              <span className="list-title">设置</span>
              <span className="list-sub">外观主题、导出 / 导入备份、载入示例数据、清空数据</span>
            </span>
            <Icon name="chevron-right" className="list-chevron" />
          </button>
        </div>
      </Card>

      <Card>
        <div className="card-pad">
          <div className="list-title" style={{ fontSize: 13, marginBottom: 6 }}>
            关于康迹
          </div>
          <div className="hint" style={{ lineHeight: 1.7 }}>
            康迹是个人健康管家：体检报告评分、健康档案、趋势预测、风险评估与干预计划。所有数据默认仅保存在你的设备上；开启同步后，数据经
            AES-256-GCM 端到端加密，服务器无法读取你的健康数据或密码。评分、风险与计划基于公开筛查规则与简化量表生成，仅用于健康数据整理与生活方式管理，不构成医学诊断或治疗建议；如有不适或指标持续异常，请及时就医。
          </div>
        </div>
      </Card>

      <div className="tiny muted">
        问卷参考 AUDIT-C、IPAQ、PSS-4、PHQ-2 等公开量表结构进行简化，仅用于健康管理与风险提示，不替代专业心理或医学评估。
      </div>
    </div>
  );
}

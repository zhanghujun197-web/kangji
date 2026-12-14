/**
 * 账号弹窗：登录/注册（用户名 + 口令）与立即同步的入口。
 * 口令强度提示用 crypto.ts 的 passwordScore；登录逻辑由 App.tsx 通过
 * props 传入，弹窗本身不直接访问网络与存储。
 */
import { useEffect, useState } from 'react';
import { Badge, Button, Modal, Note } from './ui';
import { Icon } from './Icons';
import { passwordScore } from '../lib/crypto';
import type { AccountState } from '../lib/sync';
import Avatar from './Avatar';
import type { Profile } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  state: AccountState;
  supported: boolean;
  profile?: Profile | null;
  onLogin: (username: string, password: string, mode: 'login' | 'register') => Promise<void>;
  onLogout: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

type Mode = 'login' | 'register';

const STATUS_TEXT: Record<AccountState['status'], string> = {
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
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function AccountModal({ open, onClose, state, supported, profile, onLogin, onLogout, onSyncNow }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const loggedIn = state.status !== 'anon' && state.status !== 'locked';
  const locked = state.status === 'locked';
  const strength = password ? passwordScore(password) : null;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setConfirm('');
    if (state.username) setUsername(state.username);
  }, [open, state.username]);

  const submit = async () => {
    setError(null);
    const name = username.trim();
    if (name.length < 2 || name.length > 24) {
      setError('用户名需为 2–24 个字符，可使用中文、字母、数字、下划线或短横线');
      return;
    }
    if (password.length < 8) {
      setError('密码至少需要 8 个字符');
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    try {
      await onLogin(name, password, mode);
      setPassword('');
      setConfirm('');
    } catch (e) {
      setError((e as Error).message || '操作失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    setError(null);
    try {
      await onSyncNow();
    } catch (e) {
      setError((e as Error).message || '同步失败，请稍后重试');
    } finally {
      setSyncing(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await onLogout();
      setPassword('');
      setMode('login');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="账号与跨设备同步"
      sub="手机与网页登录同一账号，健康数据自动合并"
      size="md"
      footer={
        <Button variant="primary" onClick={onClose}>
          完成
        </Button>
      }
    >
      {!supported ? (
        <div className="stack">
          <Note tone="warn" icon="lock">
            当前打开的是离线单文件版，无法连接同步服务。请使用网页版登录账号；离线版的数据仍完整保存在本机，可通过「导出备份 / 导入备份」迁移。
          </Note>
          <div className="hint" style={{ lineHeight: 1.7 }}>
            离线版不上传任何数据，适合在体检机构、无网络或不愿登录时使用。网页版登录后，档案、报告指标、干预计划与打卡记录会在手机和电脑之间自动同步。
          </div>
        </div>
      ) : loggedIn ? (
        <div className="stack">
          <div className="account-card">
            <Avatar profile={profile ?? null} size={38} />
            <div className="account-main">
              <div className="account-name">{state.username}</div>
              <div className="account-sub">
                上次同步：{timeText(state.lastSyncAt)}
                {state.message ? ` · ${state.message}` : ''}
              </div>
            </div>
            <Badge tone={statusTone(state.status)}>{STATUS_TEXT[state.status]}</Badge>
          </div>

          <div className="account-actions">
            <Button
              variant="primary"
              icon="refresh"
              onClick={() => void syncNow()}
              disabled={syncing || state.status === 'syncing'}
            >
              {syncing || state.status === 'syncing' ? '正在同步…' : '立即同步'}
            </Button>
            <Button variant="ghost" onClick={() => void logout()} disabled={busy}>
              退出登录
            </Button>
          </div>

          <div className="account-facts">
            <div className="account-fact">
              <Icon name="lock" />
              <span>端到端加密：密码与密钥只在本机，服务器只保存密文。</span>
            </div>
            <div className="account-fact">
              <Icon name="refresh" />
              <span>数据修改后会在同步按钮上提示「有数据更新」，点击即可同步并保存备份文件；打开页面或回到前台时自动拉取合并。</span>
            </div>
            <div className="account-fact">
              <Icon name="file" />
              <span>报告附件（PDF / 图片）体积较大，不同步，仍只保存在当前设备。</span>
            </div>
          </div>

          {error && <Note tone="warn" icon="alert">{error}</Note>}

          <Note>
            同一账号在两台设备上各自新增的报告会按 ID 合并，不会互相覆盖；同一份报告被两边修改时，保留最近编辑的版本。删除记录会同步删除标记，避免旧数据被重新拉回。
          </Note>
        </div>
      ) : (
        <div className="stack">
          {locked && (
            <Note tone="warn" icon="lock">
              登录状态仍在，但本机的解密密钥已丢失（可能清理过浏览器数据）。请重新输入密码解锁同步；本机现有健康数据会与云端合并。
            </Note>
          )}

          <div className="radio-group account-tabs">
            {(
              [
                { key: 'login', label: '登录' },
                { key: 'register', label: '注册新账号' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                className={mode === t.key ? 'active' : ''}
                onClick={() => {
                  setMode(t.key);
                  setError(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="stack-sm">
            <div className="field">
              <label className="label" htmlFor="account-username">
                用户名<span className="req">*</span>
              </label>
              <input
                id="account-username"
                className="input"
                value={username}
                autoComplete="username"
                placeholder="例如：kangji_2026"
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit();
                }}
              />
              <div className="hint">2–24 个字符，支持中文、字母、数字、下划线与短横线。</div>
            </div>

            <div className="field">
              <label className="label" htmlFor="account-password">
                密码<span className="req">*</span>
              </label>
              <input
                id="account-password"
                className="input"
                type="password"
                value={password}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder="至少 8 个字符"
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit();
                }}
              />
              {mode === 'register' && strength && (
                <div className="pw-meter">
                  <span className={`pw-bar ${strength.tone}`} style={{ width: `${Math.max(12, strength.score * 16)}%` }} />
                  <span className="pw-label">密码强度：{strength.label}</span>
                </div>
              )}
            </div>

            {mode === 'register' && (
              <div className="field">
                <label className="label" htmlFor="account-confirm">
                  确认密码<span className="req">*</span>
                </label>
                <input
                  id="account-confirm"
                  className="input"
                  type="password"
                  value={confirm}
                  autoComplete="new-password"
                  placeholder="再次输入密码"
                  onChange={(e) => setConfirm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submit();
                  }}
                />
              </div>
            )}
          </div>

          {error && <Note tone="warn" icon="alert">{error}</Note>}

          <Button variant="primary" block icon="lock" onClick={() => void submit()} disabled={busy}>
            {busy ? '正在处理…' : mode === 'register' ? '注册并开启同步' : locked ? '解锁同步' : '登录'}
          </Button>

          <Note icon="shield">
            密码经 PBKDF2 派生后只在本机使用：服务器收到的是不可逆的登录凭据和 AES-256-GCM
            密文，无法看到密码或健康数据。也正因如此，忘记密码将无法恢复云端同步数据，请务必牢记，并定期导出备份。
          </Note>

          <div className="hint" style={{ lineHeight: 1.7 }}>
            首次在本机登录时，当前浏览器的健康数据会加密合并到该账号；换一台设备登录后即可看到云端数据。报告附件不会上传。
          </div>
        </div>
      )}
    </Modal>
  );
}

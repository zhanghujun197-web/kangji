/**
 * 【已废弃】原"我的"页面：功能已全部合并进 ProfilePage（账号卡 + 设置列表），
 * App.tsx 不再引用此文件。保留仅供学习对照，确认无需回溯后可删除。
 */
import { Badge, Button, Card, Note } from '../components/ui';
import { Icon } from '../components/Icons';
import Avatar from '../components/Avatar';
import type { AccountState } from '../lib/sync';
import type { Profile, ThemeMode } from '../types';

interface Props {
  account: AccountState;
  dirty: boolean;
  canSync: boolean;
  profile: Profile | null;
  theme: ThemeMode;
  onOpenAccount: () => void;
  onSyncNow: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onExport: () => void;
}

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
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

export default function MePage({
  account,
  dirty,
  canSync,
  profile,
  theme,
  onOpenAccount,
  onSyncNow,
  onOpenSettings,
  onToggleTheme,
  onExport,
}: Props) {
  const loggedIn = account.status !== 'anon' && account.status !== 'locked';
  const busySync = account.status === 'syncing' || account.status === 'connecting';

  return (
    <div className="stack">
      <div>
        <h2 className="page-title">我的</h2>
        <p className="page-sub">账号、跨设备同步与应用设置集中在这里管理。</p>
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
                {loggedIn
                  ? `上次同步：${timeText(account.lastSyncAt)}${account.message ? ` · ${account.message}` : ''}`
                  : dirty
                    ? '本机有未同步的数据变更'
                    : '健康数据仅保存在当前设备'}
              </div>
            </div>
            {canSync && <Badge tone={statusTone(account.status)}>{STATUS_TEXT[account.status]}</Badge>}
          </div>

          {canSync && loggedIn && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button variant="primary" icon="refresh" onClick={() => void onSyncNow()} disabled={busySync}>
                {busySync ? '正在同步…' : dirty ? '立即同步并保存备份' : '立即同步'}
              </Button>
              <Button variant="ghost" onClick={onOpenAccount}>
                管理账号
              </Button>
            </div>
          )}

          {canSync && !loggedIn && (
            <div style={{ marginTop: 12 }}>
              <Button variant="primary" icon="lock" onClick={onOpenAccount}>
                {account.status === 'locked' ? '解锁同步' : '登录 / 注册并开启同步'}
              </Button>
            </div>
          )}

          {!canSync && (
            <div style={{ marginTop: 12 }}>
              <Note tone="warn" icon="lock">
                当前为离线单文件版，无法连接同步服务。数据仍完整保存在本机，可通过下方「导出备份」迁移到其他设备。
              </Note>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <div className="me-list">
          <button type="button" className="list-row" onClick={onOpenAccount}>
            <span className="list-icon">
              <Icon name="account" />
            </span>
            <span className="list-main">
              <span className="list-title">账号与跨设备同步</span>
              <span className="list-sub">登录后手机与电脑数据自动合并，端到端加密</span>
            </span>
            <Icon name="chevron-right" className="list-chevron" />
          </button>

          <button type="button" className="list-row" onClick={onOpenSettings}>
            <span className="list-icon">
              <Icon name="settings" />
            </span>
            <span className="list-main">
              <span className="list-title">设置</span>
              <span className="list-sub">导出 / 导入备份、载入示例数据、清空数据</span>
            </span>
            <Icon name="chevron-right" className="list-chevron" />
          </button>

          <button type="button" className="list-row" onClick={onToggleTheme}>
            <span className="list-icon">
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </span>
            <span className="list-main">
              <span className="list-title">外观</span>
              <span className="list-sub">
                {theme === 'dark' ? '当前为深色模式，点击切换浅色' : '当前为浅色模式，点击切换深色'}
              </span>
            </span>
            <Icon name="chevron-right" className="list-chevron" />
          </button>

          <button type="button" className="list-row" onClick={onExport}>
            <span className="list-icon">
              <Icon name="download" />
            </span>
            <span className="list-main">
              <span className="list-title">导出备份</span>
              <span className="list-sub">把当前所有健康数据保存为 JSON 文件</span>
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
            AES-256-GCM 端到端加密，服务器无法读取你的健康数据或密码。
          </div>
        </div>
      </Card>
    </div>
  );
}

/**
 * 设置弹窗：主题切换、导出/导入备份、加载演示数据、清空本地数据等
 * 全局操作集中在这里；账号管理统一走健康档案页的账号卡按钮。
 */
import { useRef, useState } from 'react';
import type { AppData, ThemeMode } from '../types';
import { Badge, Button, ConfirmModal, Modal, Note } from './ui';
import { Icon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  data: AppData;
  theme: ThemeMode;
  onTheme: (theme: ThemeMode) => void;
  onExport: () => void;
  onImportFile: (file: File) => void;
  onLoadDemo: () => void;
  onClear: () => void;
  canSync: boolean;
}

export default function SettingsModal({
  open,
  onClose,
  data,
  theme,
  onTheme,
  onExport,
  onImportFile,
  onLoadDemo,
  onClear,
  canSync,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<'clear' | 'demo' | null>(null);

  const hasData = !!data.profile || data.reports.length > 0 || !!data.plan;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="设置"
        sub="外观、数据备份与本地隐私"
        size="wide"
        footer={
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        }
      >
        <div className="stack">
          <div>
            <div className="row-between" style={{ marginBottom: 9 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 680 }}>外观主题</div>
                <div className="card-sub" style={{ marginTop: 3 }}>
                  深色模式适合夜间查看，图表配色已单独适配。
                </div>
              </div>
              <Badge tone="neutral" dot={false}>
                {theme === 'dark' ? '深色' : '浅色'}
              </Badge>
            </div>
            <div className="radio-group" style={{ maxWidth: 280 }}>
              {(
                [
                  { key: 'light', label: '浅色', icon: 'sun' },
                  { key: 'dark', label: '深色', icon: 'moon' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={theme === t.key ? 'active' : ''}
                  onClick={() => onTheme(t.key)}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                >
                  <Icon name={t.icon} size={14} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 15 }}>
            <div style={{ fontSize: 13, fontWeight: 680, marginBottom: 4 }}>数据概览</div>
            <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
              <Badge tone="brand">{data.reports.length} 份体检报告</Badge>
              <Badge tone={data.profile ? 'good' : 'neutral'}>{data.profile ? '健康档案已建立' : '健康档案未建立'}</Badge>
              <Badge tone={data.plan ? 'good' : 'neutral'}>{data.plan ? '干预计划已生成' : '无干预计划'}</Badge>
              {data.demo && <Badge tone="warn">示例数据</Badge>}
            </div>

            <div className="stack-sm">
              <div className="list-row" style={{ paddingTop: 4 }}>
                <span className="avatar-dot" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>
                  <Icon name="download" />
                </span>
                <div className="list-main">
                  <div className="list-title">导出备份</div>
                  <div className="list-sub">导出健康档案、报告指标、干预计划与打卡记录的 JSON 文件。</div>
                </div>
                <Button variant="outline" size="sm" icon="download" onClick={onExport}>
                  导出
                </Button>
              </div>

              <div className="list-row" style={{ paddingTop: 4 }}>
                <span className="avatar-dot" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>
                  <Icon name="upload" />
                </span>
                <div className="list-main">
                  <div className="list-title">导入备份</div>
                  <div className="list-sub">从康迹导出的 JSON 文件恢复数据，会覆盖当前内容。</div>
                </div>
                <Button variant="outline" size="sm" icon="upload" onClick={() => fileRef.current?.click()}>
                  选择文件
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="list-row" style={{ paddingTop: 4 }}>
                <span className="avatar-dot" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>
                  <Icon name="spark" />
                </span>
                <div className="list-main">
                  <div className="list-title">载入示例数据</div>
                  <div className="list-sub">用一份虚构的体检与问卷数据体验完整功能，会覆盖当前数据。</div>
                </div>
                <Button variant="outline" size="sm" icon="eye" onClick={() => setConfirm('demo')}>
                  载入示例
                </Button>
              </div>

              <div className="list-row" style={{ paddingTop: 4 }}>
                <span className="avatar-dot" style={{ background: 'var(--critical-soft)', color: 'var(--critical)' }}>
                  <Icon name="trash" />
                </span>
                <div className="list-main">
                  <div className="list-title">清空所有数据</div>
                  <div className="list-sub">删除本机的档案、报告、附件与计划，无法恢复。</div>
                </div>
                <Button variant="danger" size="sm" icon="trash" onClick={() => setConfirm('clear')}>
                  清空
                </Button>
              </div>
            </div>
          </div>

          <Note>
            {canSync ? (
              <>
                未登录时，数据只保存在本机浏览器的 localStorage 与 IndexedDB，不会上传。登录账号后，健康档案、报告中的指标数值、干预计划与打卡记录会先在本机用
                AES-256-GCM 加密，再把密文同步到服务器；密码、密钥与报告附件始终不上传。导出的 JSON
                包含指标与计划，不包含附件图片；清除浏览器数据或使用无痕模式可能导致本机数据丢失，建议定期导出备份。
              </>
            ) : (
              <>
                这是离线单文件版，所有数据只保存在本机浏览器的 localStorage 与 IndexedDB，不会上传到任何服务器。导出的 JSON
                包含指标与计划，不包含附件图片；清除浏览器数据或使用无痕模式可能导致本机数据丢失，建议定期导出备份。
              </>
            )}
          </Note>
        </div>
      </Modal>

      <ConfirmModal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === 'clear') onClear();
          else if (confirm === 'demo') onLoadDemo();
          setConfirm(null);
        }}
        title={confirm === 'clear' ? '清空所有健康数据？' : '载入示例数据？'}
        desc={
          confirm === 'clear'
            ? '将删除本机的健康档案、体检报告、附件、干预计划与打卡记录，且无法恢复。建议先导出备份。'
            : hasData
              ? '当前已有健康数据，载入示例会覆盖现有档案、报告与计划。建议先导出备份。'
              : '将载入一份虚构的示例档案，用于体验评分、趋势、风险与计划功能。'
        }
        confirmText={confirm === 'clear' ? '确认清空' : '载入示例'}
        danger={confirm === 'clear'}
      />
    </>
  );
}

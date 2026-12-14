/**
 * 同步冲突弹窗：本地与云端快照都有新变更时出现，提供三个选项——
 * cloud（云端覆盖本地）、merge（双方合并）、local（本地覆盖云端）。
 * Summary 组件对比展示两侧数据规模（档案/报告/打卡数）帮助决策。
 */
import { Button, Modal } from './ui';
import type { AppData } from '../types';

export type SyncConflictChoice = 'cloud' | 'merge' | 'local';

interface Props {
  open: boolean;
  local: AppData;
  remote: AppData;
  remoteUpdatedAt: string | null;
  onChoose: (choice: SyncConflictChoice) => void;
  onClose: () => void;
}

function timeText(iso: string | null | undefined): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function Summary({ title, data, updatedAt, accent }: { title: string; data: AppData; updatedAt: string | null; accent: 'brand' | 'neutral' }) {
  const name = data.profile?.basic.name?.trim() || '未填写档案';
  const reportCount = data.reports.length;
  const checkInCount = data.plan?.checkIns?.length ?? 0;
  const hasPlan = !!data.plan;
  const borderColor = accent === 'brand' ? 'var(--brand, #0f766e)' : 'var(--border, #e5e7eb)';
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        border: `1px solid ${borderColor}`,
        borderRadius: 12,
        padding: '14px 16px',
        background: 'var(--panel-bg, #fff)',
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: 1, color: 'var(--muted, #6b7280)', marginBottom: 6 }}>
        {title}
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 10, wordBreak: 'break-all' }}>{name}</div>
      <div style={{ fontSize: 13, lineHeight: 1.9, color: 'var(--text, #111827)' }}>
        <div>📋 报告：<strong>{reportCount}</strong> 份</div>
        <div>📅 干预计划：{hasPlan ? `含 ${checkInCount} 次打卡` : '未生成'}</div>
        <div style={{ color: 'var(--muted, #6b7280)', fontSize: 12, marginTop: 6 }}>
          最后更新：{timeText(updatedAt ?? data.updatedAt)}
        </div>
      </div>
    </div>
  );
}

export default function SyncConflictModal({ open, local, remote, remoteUpdatedAt, onChoose, onClose }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="检测到本机与云端都有数据"
      sub="登录后如何处理？请选择一种方式，取消则放弃登录，两端数据均不变"
      size="wide"
      footer={
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', width: '100%' }}>
          <Button variant="ghost" onClick={onClose}>
            取消登录
          </Button>
          <Button variant="outline" onClick={() => onChoose('local')}>
            保留本机，覆盖云端
          </Button>
          <Button variant="outline" onClick={() => onChoose('merge')}>
            合并两边数据
          </Button>
          <Button variant="primary" onClick={() => onChoose('cloud')}>
            使用云端数据
          </Button>
        </div>
      }
    >
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Summary title="本机数据" data={local} updatedAt={local.updatedAt} accent="neutral" />
        <Summary title="云端数据" data={remote} updatedAt={remoteUpdatedAt} accent="brand" />
      </div>
      <div style={{ marginTop: 16, fontSize: 13, lineHeight: 1.8, color: 'var(--muted, #6b7280)' }}>
        <div>• <strong>使用云端数据</strong>：丢弃本机当前数据，完全替换为云端版本（推荐：本机是旧数据或示例数据时选这个）。</div>
        <div>• <strong>合并两边数据</strong>：报告按 ID 取较新版本，档案取更新时间较新的，两边都不丢。</div>
        <div>• <strong>保留本机，覆盖云端</strong>：本机数据不变，上传并替换云端版本（谨慎：云端现有数据将被覆盖）。</div>
      </div>
    </Modal>
  );
}

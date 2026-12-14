/**
 * 基础 UI 组件库：所有页面共用的界面原语——Card、Button、Badge、Modal、
 * Tabs、Field、Note、ProgressRow、ConfirmModal、Toast 等，全部为受控
 * 组件、不含业务逻辑；样式类名与 styles.css 对应，cn() 拼接条件类名。
 */
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icons';
import type { RiskLevel } from '../types';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ---------------- Card ---------------- */

export function Card({
  children,
  className,
  padded,
  id,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  id?: string;
}) {
  return (
    <div id={id} className={cn('card', padded && 'card-pad', className)}>
      {children}
    </div>
  );
}

export function CardHead({
  title,
  sub,
  actions,
  icon,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  icon?: IconName;
  className?: string;
}) {
  return (
    <div className={cn('card-head', !!actions && 'pad', className)}>
      <div style={{ minWidth: 0 }}>
        <h3 className="card-title">
          {icon && <Icon name={icon} size={16} style={{ color: 'var(--brand)' }} />}
          {title}
        </h3>
        {sub && <div className="card-sub">{sub}</div>}
      </div>
      {actions && <div className="card-actions">{actions}</div>}
    </div>
  );
}

/* ---------------- Badge ---------------- */

export type Tone = 'good' | 'warn' | 'serious' | 'bad' | 'neutral' | 'brand';

export function Badge({
  tone = 'neutral',
  children,
  dot = true,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
}) {
  return (
    <span className={cn('badge', `badge-${tone}`)}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export const RISK_TONE: Record<RiskLevel, Tone> = {
  low: 'good',
  medium: 'warn',
  high: 'bad',
};

export const RISK_LABEL: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
};

export function RiskBadge({ level }: { level: RiskLevel }) {
  return <Badge tone={RISK_TONE[level]}>{RISK_LABEL[level]}</Badge>;
}

/* ---------------- Button ---------------- */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'soft' | 'outline' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  icon?: IconName;
  iconRight?: IconName;
  block?: boolean;
};

export function Button({
  variant = 'outline',
  size = 'md',
  icon,
  iconRight,
  block,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', block && 'btn-block', className)}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
      {iconRight && <Icon name={iconRight} />}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className,
  ...rest
}: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cn('btn btn-icon', className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/* ---------------- Field ---------------- */

export function Field({
  label,
  hint,
  required,
  children,
  className,
  htmlFor,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cn('field', className)}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {required && <span className="req">*</span>}
        </label>
      )}
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

/* ---------------- Progress ---------------- */

export function Progress({
  value,
  tone = 'brand',
  label,
}: {
  value: number;
  tone?: 'brand' | 'good' | 'warn' | 'bad';
  label?: string;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="bar" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? '进度'}>
      <div className={cn('bar-fill', tone !== 'brand' && tone)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function ProgressRow({
  label,
  value,
  display,
  tone,
}: {
  label: ReactNode;
  value: number;
  display?: ReactNode;
  tone?: 'brand' | 'good' | 'warn' | 'bad';
}) {
  return (
    <div className="progress-row">
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <Progress value={value} tone={tone} label={typeof label === 'string' ? label : undefined} />
      <span className="right tnum" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--ink)' }}>
        {display ?? Math.round(value)}
      </span>
    </div>
  );
}

/* ---------------- Stat tile ---------------- */

export function StatTile({
  label,
  value,
  unit,
  foot,
  badge,
  spark,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  foot?: ReactNode;
  badge?: ReactNode;
  spark?: ReactNode;
}) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {badge}
      </div>
      <div className="stat-value tnum">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
      <div className="stat-foot">
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{foot}</span>
        {spark && <span style={{ flex: '0 0 auto' }}>{spark}</span>}
      </div>
    </div>
  );
}

/* ---------------- Section heading ---------------- */

export function SectionHead({
  title,
  desc,
  actions,
}: {
  title: ReactNode;
  desc?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="row-between" style={{ alignItems: 'flex-end', marginBottom: 11, gap: 12 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</div>
        {desc && <div className="card-sub" style={{ marginTop: 3 }}>{desc}</div>}
      </div>
      {actions}
    </div>
  );
}

/* ---------------- Note ---------------- */

export function Note({ children, tone = 'info', icon = 'info' }: { children: ReactNode; tone?: 'info' | 'warn'; icon?: IconName }) {
  return (
    <div className={cn('note', tone === 'warn' && 'warn')}>
      <Icon name={icon} />
      <div>{children}</div>
    </div>
  );
}

export function Disclaimer({ children }: { children?: ReactNode }) {
  return (
    <div className="disclaimer">
      {children ?? (
        <>
          本工具用于个人健康数据整理、趋势观察与生活方式管理，不构成医学诊断或治疗建议。评分与风险基于公开的筛查规则与问卷阈值计算，存在个体差异。若出现明显症状、指标持续异常或计划执行中不适，请及时前往正规医疗机构就诊，并以医生的判断为准。
        </>
      )}
    </div>
  );
}

/* ---------------- Modal ---------------- */

export function Modal({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'wide' | 'xwide';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : '对话框'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn('modal', size !== 'md' && size)}>
        <div className="modal-head">
          <div style={{ minWidth: 0 }}>
            <h2 className="modal-title">{title}</h2>
            {sub && <div className="modal-sub">{sub}</div>}
          </div>
          <IconButton icon="close" label="关闭" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- Toast ---------------- */

export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 3600);
    return () => window.clearTimeout(t);
  }, [message, onClose]);
  return (
    <div className="toast" role="status">
      <Icon name="check" />
      <span>{message}</span>
    </div>
  );
}

/* ---------------- Empty ---------------- */

export function EmptyState({
  icon = 'spark',
  title,
  desc,
  action,
}: {
  icon?: IconName;
  title: ReactNode;
  desc?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} />
      </div>
      <div className="empty-title">{title}</div>
      {desc && <div className="empty-desc">{desc}</div>}
      {action}
    </div>
  );
}

/* ---------------- Tabs ---------------- */

export function Tabs({
  items,
  value,
  onChange,
}: {
  items: Array<{ key: string; label: ReactNode }>;
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          role="tab"
          aria-selected={value === it.key}
          className={cn('tab', value === it.key && 'active')}
          onClick={() => onChange(it.key)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Confirm ---------------- */

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  desc,
  confirmText = '确认删除',
  danger = true,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  desc?: ReactNode;
  confirmText?: string;
  danger?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.7 }}>{desc}</div>
    </Modal>
  );
}

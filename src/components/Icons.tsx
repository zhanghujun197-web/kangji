/**
 * 图标库：IconName 是全应用合法图标名的联合类型（nav.ts、按钮等引用），
 * Icon 组件内联渲染 SVG（无外部图片请求），LogoMark 是品牌标识。
 */
import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'dashboard'
  | 'user'
  | 'file'
  | 'trend'
  | 'shield'
  | 'plan'
  | 'settings'
  | 'plus'
  | 'upload'
  | 'download'
  | 'check'
  | 'close'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-left'
  | 'arrow-up'
  | 'arrow-down'
  | 'alert'
  | 'info'
  | 'calendar'
  | 'clock'
  | 'trash'
  | 'edit'
  | 'camera'
  | 'image'
  | 'lock'
  | 'sun'
  | 'moon'
  | 'spark'
  | 'activity'
  | 'heart'
  | 'run'
  | 'food'
  | 'sleep'
  | 'smoke'
  | 'drink'
  | 'brain'
  | 'woman'
  | 'target'
  | 'scale'
  | 'stethoscope'
  | 'search'
  | 'refresh'
  | 'save'
  | 'database'
  | 'menu'
  | 'eye'
  | 'flask'
  | 'account'
  | 'mic'
  | 'micOff';

const paths: Record<IconName, ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.6" />
      <rect x="14" y="3" width="7" height="5" rx="1.6" />
      <rect x="14" y="12" width="7" height="9" rx="1.6" />
      <rect x="3" y="16" width="7" height="5" rx="1.6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.5 20.5c.8-3.6 3.7-5.5 7.5-5.5s6.7 1.9 7.5 5.5" />
    </>
  ),
  file: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </>
  ),
  trend: (
    <>
      <path d="M3 20V4M3 20h18" />
      <path d="M6 15l4-4 3 3 5-6" />
      <path d="M14 8h4v4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  plan: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1" />
      <path d="M9 10h6M9 14h6M9 18h3" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  upload: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v12M7 11l5 5 5-5" />
      <path d="M4 17v2a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2" />
    </>
  ),
  check: <path d="M4.5 12.5l5 5 10-11" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  'chevron-right': <path d="M9 6l6 6-6 6" />,
  'chevron-left': <path d="M15 6l-6 6 6 6" />,
  'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
  'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  alert: (
    <>
      <path d="M10.3 4.2L2.6 17.5A1.8 1.8 0 0 0 4.2 20h15.6a1.8 1.8 0 0 0 1.6-2.5L13.7 4.2a1.9 1.9 0 0 0-3.4 0z" />
      <path d="M12 9v4.5M12 17h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7l1 13a1.5 1.5 0 0 0 1.5 1.4h7A1.5 1.5 0 0 0 17 20l1-13" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4l11-11a2.4 2.4 0 0 0-3.4-3.4L4.6 16.6z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.6-2.3A1.5 1.5 0 0 1 9.8 5h4.4a1.5 1.5 0 0 1 1.2.7L17 8h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 15l-4.5-4.5L6 21" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      <path d="M12 14v3" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />,
  spark: (
    <>
      <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" />
      <path d="M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z" />
    </>
  ),
  activity: <path d="M3 12h4l2.5-7 4.5 14 2.5-7H21" />,
  heart: (
    <path d="M12 20.5s-8-4.6-8-10.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8 3.6c0 5.7-8 10.3-8 10.3z" />
  ),
  run: (
    <>
      <circle cx="15.5" cy="4.5" r="1.8" />
      <path d="M13.5 8.5l-3 4 3.5 2 1 5" />
      <path d="M13.5 8.5l4 2 1.5 3" />
      <path d="M10.5 12.5l-3.5 1-2 4" />
      <path d="M6.5 9.5l3-.5" />
    </>
  ),
  food: (
    <>
      <path d="M12 8.5c-2-3-6.5-2.5-7 1.5-.5 4.5 3 8.5 4.5 10 .9 1 1.1 1 2.5 1s1.6 0 2.5-1c1.5-1.5 5-5.5 4.5-10-.5-4-5-4.5-7-1.5z" />
      <path d="M12 8.5c0-3 1.5-5 4-5.5" />
    </>
  ),
  sleep: (
    <>
      <path d="M3 17h18" />
      <path d="M5 17v-5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5" />
      <path d="M7 10V8a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 17 8v2" />
      <path d="M12 4.5h.01" />
    </>
  ),
  smoke: (
    <>
      <path d="M3 15h14v4H3z" />
      <path d="M17 17h4" />
      <path d="M17 13c1.5 0 2-1 2-2s-1-2-1-3" />
      <path d="M20.5 13c1 0 1.5-.8 1.5-1.7" />
    </>
  ),
  drink: (
    <>
      <path d="M6 4h12l-1.5 16.2a1.5 1.5 0 0 1-1.5 1.3h-6a1.5 1.5 0 0 1-1.5-1.3z" />
      <path d="M6.5 10h11" />
    </>
  ),
  brain: (
    <>
      <path d="M9.5 4.5A3 3 0 0 0 6.5 7.4a3.2 3.2 0 0 0-1.8 5.5A3.3 3.3 0 0 0 8 18.6a3 3 0 0 0 4 1.9V4.9a2.6 2.6 0 0 0-2.5-.4z" />
      <path d="M14.5 4.5a3 3 0 0 1 3 2.9 3.2 3.2 0 0 1 1.8 5.5 3.3 3.3 0 0 1-3.3 5.7 3 3 0 0 1-4 1.9" />
      <path d="M9 9.5h1.5M9 14h1.5M13.5 8h1.5M13.5 12.5h1.5" />
    </>
  ),
  woman: (
    <>
      <circle cx="12" cy="8" r="5" />
      <path d="M12 13v8M9 18h6" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.4" />
    </>
  ),
  scale: (
    <>
      <rect x="4" y="4" width="16" height="17" rx="3" />
      <path d="M8 9.5A5 5 0 0 1 12 8a5 5 0 0 1 4 1.5" />
      <path d="M12 9v2.5" />
      <path d="M9 16h6" />
    </>
  ),
  stethoscope: (
    <>
      <path d="M5 3v5a4 4 0 0 0 8 0V3" />
      <path d="M5 5H3.5M13 5h1.5" />
      <path d="M9 12v2.5a4.5 4.5 0 0 0 9 0V12" />
      <circle cx="18" cy="10" r="2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-1.5 5" />
      <path d="M20 4v7h-7" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
      <path d="M8 3v6h8V3" />
      <path d="M8 14h8v7H8z" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="8" ry="3" />
      <path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" />
      <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6M10 3v6L4.5 19a1.8 1.8 0 0 0 1.6 2.5h11.8a1.8 1.8 0 0 0 1.6-2.5L14 9V3" />
      <path d="M7 15h10" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="9.5" r="3.2" />
      <path d="M6 18.5c1.2-2.8 3.5-4.3 6-4.3s4.8 1.5 6 4.3" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
    </>
  ),
  micOff: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 10.6 5" />
      <path d="M12 18v3" />
      <path d="M4 4l16 16" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  ...rest
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}

export function LogoMark({ size = 22, animated = true }: { size?: number; animated?: boolean }) {
  const d = 'M2.5 12.5h4.2l1.9-5.2 3.2 9.4 2.1-5.6 1.4 2.9h6.2';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={animated ? 'logo-mark' : undefined}
    >
      <path
        className="logo-mark-base"
        d={d}
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity={animated ? 0.38 : 1}
      />
      {animated && (
        <path
          className="logo-mark-trace"
          d={d}
          pathLength={100}
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

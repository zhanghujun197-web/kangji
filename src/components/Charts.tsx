/**
 * 轻量图表组件：评分环 ScoreRing、迷你线 Sparkline、得分条
 * DimensionBars/DomainBars 均为纯 SVG/DOM，直接留在首屏；
 * 依赖 echarts 的雷达/趋势/迷你图表通过 React.lazy 按需加载。
 */
import { lazy, Suspense } from 'react';
import type { DimensionScore, ThemeMode } from '../types';
import type {
  DimensionRadarProps,
  MealDistributionPieProps,
  MealMacroChartProps,
  MiniBarsProps,
  MiniLineProps,
  TrendChartProps,
} from './ChartsEcharts';

/* ---------------- Palette ---------------- */

export interface ChartPalette {
  ink: string;
  secondary: string;
  muted: string;
  grid: string;
  surface: string;
  blue: string;
  orange: string;
  aqua: string;
  good: string;
  warning: string;
  serious: string;
  critical: string;
  band: string;
}

export function chartPalette(theme: ThemeMode): ChartPalette {
  if (theme === 'dark') {
    return {
      ink: '#eef6f3',
      secondary: '#b6c7c2',
      muted: '#8b9d97',
      grid: '#263430',
      surface: '#151d1a',
      blue: '#3987e5',
      orange: '#d95926',
      aqua: '#199e70',
      good: '#37c837',
      warning: '#f5b73b',
      serious: '#f09a72',
      critical: '#f26d6d',
      band: 'rgba(25,158,112,0.16)',
    };
  }
  return {
    ink: '#10211d',
    secondary: '#465a55',
    muted: '#7b8d88',
    grid: '#e2eae7',
    surface: '#ffffff',
    blue: '#2a78d6',
    orange: '#eb6834',
    aqua: '#1baf7a',
    good: '#0ca30c',
    warning: '#fab219',
    serious: '#ec835a',
    critical: '#d03b3b',
    band: 'rgba(27,175,122,0.10)',
  };
}

export function scoreColor(score: number | null, theme: ThemeMode): string {
  const p = chartPalette(theme);
  if (score === null) return p.muted;
  if (score >= 75) return p.good;
  if (score >= 60) return p.warning;
  if (score >= 45) return p.serious;
  return p.critical;
}

/* ---------------- Lazy echarts charts ---------------- */

const LazyDimensionRadar = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.DimensionRadar })),
);
const LazyTrendChart = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.TrendChart })),
);
const LazyMiniLine = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.MiniLine })),
);
const LazyMiniBars = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.MiniBars })),
);
const LazyMealDistributionPie = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.MealDistributionPie })),
);
const LazyMealMacroChart = lazy(() =>
  import('./ChartsEcharts').then((m) => ({ default: m.MealMacroChart })),
);

function ChartFallback({ height }: { height: number }) {
  return <div className="chart" style={{ height }} aria-hidden="true" />;
}

export function DimensionRadar(props: DimensionRadarProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.height ?? 236} />}>
      <LazyDimensionRadar {...props} />
    </Suspense>
  );
}

export function TrendChart(props: TrendChartProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.height ?? 292} />}>
      <LazyTrendChart {...props} />
    </Suspense>
  );
}

export function MiniLine(props: MiniLineProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.height ?? 180} />}>
      <LazyMiniLine {...props} />
    </Suspense>
  );
}

export function MiniBars(props: MiniBarsProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.height ?? 180} />}>
      <LazyMiniBars {...props} />
    </Suspense>
  );
}

export function MealDistributionPie(props: MealDistributionPieProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.height ?? 248} />}>
      <LazyMealDistributionPie {...props} />
    </Suspense>
  );
}

export function MealMacroChart(props: MealMacroChartProps) {
  return (
    <Suspense fallback={<ChartFallback height={props.form === 'pie' ? 196 : (props.height ?? 150)} />}>
      <LazyMealMacroChart {...props} />
    </Suspense>
  );
}

/* ---------------- Score ring ---------------- */

export function ScoreRing({
  score,
  grade,
  theme,
  size = 186,
}: {
  score: number | null;
  grade: string;
  theme: ThemeMode;
  size?: number;
}) {
  const stroke = 13;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const offset = c * (1 - pct / 100);
  const color = scoreColor(score, theme);

  return (
    <div className="score-ring-wrap" style={{ width: size, height: size }}>
      <svg
        className="score-ring"
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={score === null ? '健康评分待完善' : `健康评分 ${score} 分，${grade}`}
      >
        <circle className="track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        {score !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            stroke={color}
            strokeDasharray={c}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 0.7s cubic-bezier(.2,.8,.2,1)' }}
          />
        )}
      </svg>
      <div className="score-center">
        <div className="score-number tnum" style={{ color: score === null ? 'var(--muted)' : 'var(--ink)' }}>
          {score === null ? '—' : score}
          {score !== null && <span className="unit">分</span>}
        </div>
        <div className="score-caption">{score === null ? '等待数据' : grade}</div>
      </div>
    </div>
  );
}

/* ---------------- Sparkline (SVG) ---------------- */

export function Sparkline({
  values,
  tone = 'brand',
  width = 66,
  height = 24,
}: {
  values: number[];
  tone?: 'brand' | 'good' | 'warn' | 'bad' | 'muted';
  width?: number;
  height?: number;
}) {
  const color =
    tone === 'good'
      ? 'var(--good)'
      : tone === 'warn'
        ? 'var(--warning)'
        : tone === 'bad'
          ? 'var(--critical)'
          : tone === 'muted'
            ? 'var(--muted)'
            : 'var(--chart-blue)';
  if (values.length < 2) {
    return (
      <svg className="spark-svg" width={width} height={height} aria-hidden="true">
        <line x1="1" y1={height / 2} x2={width - 1} y2={height / 2} stroke={color} strokeWidth="1.5" strokeDasharray="3 3" opacity="0.45" />
      </svg>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 3;
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg className="spark-svg" width={width} height={height} aria-hidden="true">
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r="2.4" fill={color} />
    </svg>
  );
}

export function DimensionBars({ dims }: { dims: DimensionScore[] }) {
  return (
    <div className="score-dims">
      {dims.map((d) => (
        <div className="dim-row" key={d.key} title={d.detail}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
          <div className="dim-track">
            <div className="dim-fill" style={{ width: `${d.score ?? 0}%` }} />
          </div>
          <span className="tnum" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--ink)' }}>
            {d.score === null ? '—' : Math.round(d.score)}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Risk domain bars ---------------- */

export function DomainBars({
  items,
}: {
  items: Array<{ label: string; value: number; note?: string; tone?: 'good' | 'warn' | 'bad' }>;
}) {
  if (!items.length) return null;
  return (
    <div className="stack-sm">
      {items.map((it) => (
        <div className="progress-row" key={it.label}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>
          <div className="bar">
            <div
              className={`bar-fill${it.tone ? ` ${it.tone}` : ''}`}
              style={{
                width: `${Math.max(2, Math.min(100, it.value))}%`,
                background: it.tone ? undefined : 'var(--chart-orange)',
              }}
            />
          </div>
          <span className="tnum" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--ink)' }}>
            {Math.round(it.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

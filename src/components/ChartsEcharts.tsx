/**
 * 依赖 echarts 的图表：雷达、趋势线、迷你折线/柱状。
 * 由 Charts.tsx 通过 React.lazy 按需加载，单独打包成 chunk，
 * 首屏不再下载约 1MB 的 echarts。
 */
import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, RadarChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { DimensionScore, ThemeMode, TrendAnalysis } from '../types';
import { chartPalette } from './Charts';

echarts.use([
  LineChart,
  BarChart,
  RadarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

/* ---------------- Base chart ---------------- */

function EChart({
  option,
  height,
  label,
  onChartReady,
}: {
  option: echarts.EChartsCoreOption;
  height: number;
  label: string;
  onChartReady?: (chart: ReturnType<typeof echarts.init>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    onChartReady?.(chart);
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  return <div ref={ref} className="chart" style={{ height }} role="img" aria-label={label} />;
}

/* ---------------- Dimension radar ---------------- */

export interface DimensionRadarProps {
  dims: DimensionScore[];
  theme: ThemeMode;
  height?: number;
}

export function DimensionRadar({ dims, theme, height = 236 }: DimensionRadarProps) {
  const p = chartPalette(theme);
  const usable = dims.filter((d) => d.score !== null);
  if (usable.length < 3) return null;
  const option: echarts.EChartsCoreOption = {
    animationDuration: 500,
    radar: {
      center: ['50%', '52%'],
      radius: '64%',
      indicator: usable.map((d) => ({ name: d.name, max: 100 })),
      splitNumber: 4,
      axisName: { color: p.secondary, fontSize: 11 },
      splitLine: { lineStyle: { color: p.grid, width: 1 } },
      splitArea: { areaStyle: { color: ['transparent', 'transparent'] } },
      axisLine: { lineStyle: { color: p.grid } },
    },
    tooltip: {
      trigger: 'item',
      backgroundColor: p.surface,
      borderColor: p.grid,
      borderWidth: 1,
      padding: [10, 13],
      textStyle: { color: p.ink, fontSize: 12 },
      formatter: () =>
        usable
          .map(
            (d) =>
              `<b>${d.name} · ${Math.round(d.score ?? 0)}</b><br/><span style="opacity:.8">${d.detail}</span>`,
          )
          .join('<hr style="margin:4px 0;border:0;border-top:1px solid ' + p.grid + '">'),
    },
    series: [
      {
        type: 'radar',
        symbol: 'circle',
        symbolSize: 7,
        data: [
          {
            value: usable.map((d) => Math.round(d.score ?? 0)),
            name: '健康维度',
          },
        ],
        lineStyle: { color: p.blue, width: 2 },
        itemStyle: { color: p.blue, borderColor: p.surface, borderWidth: 2 },
        areaStyle: { color: theme === 'dark' ? 'rgba(57,135,229,0.16)' : 'rgba(42,120,214,0.10)' },
        label: {
          show: true,
          color: p.secondary,
          fontSize: 10,
          formatter: (params: any) => `${Math.round(Number(params.value ?? 0))}`,
        },
      },
    ],
  };
  return <EChart option={option} height={height} label="健康维度雷达图" />;
}

/* ---------------- Trend chart ---------------- */

function fmtVal(v: number, decimals: number): string {
  return v.toFixed(decimals);
}

function shortDate(date: string): string {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface TrendChartProps {
  analysis: TrendAnalysis;
  theme: ThemeMode;
  height?: number;
}

export function TrendChart({ analysis, theme, height = 292 }: TrendChartProps) {
  const p = chartPalette(theme);
  const { points, forecast, refLow, refHigh, decimals, unit } = analysis;
  const actualData = points.map((pt) => [new Date(pt.date).getTime(), pt.value]);
  const last = points[points.length - 1];
  const forecastData = forecast.length
    ? [[new Date(last.date).getTime(), last.value], ...forecast.map((f) => [new Date(f.date).getTime(), f.value])]
    : [];
  const allDates = [...points.map((pt) => new Date(pt.date).getTime()), ...forecast.map((f) => new Date(f.date).getTime())];
  const minDate = Math.min(...allDates);
  const maxDate = Math.max(...allDates);
  const span = Math.max(maxDate - minDate, 90 * 86400000);

  // Keep the reference band in view when it is close to the data, so the
  // shaded range in the legend is actually visible. Bounds that sit far
  // outside the series (for example a lower bound of 0 for waist) are left
  // out to avoid flattening the trend.
  const vals = [...points.map((pt) => pt.value), ...forecast.map((f) => f.value)].filter(Number.isFinite);
  let yLo = Math.min(...vals);
  let yHi = Math.max(...vals);
  const dataSpan = Math.max(yHi - yLo, Math.abs((yHi + yLo) / 2) * 0.02, 0.01);
  const nearLimit = Math.max(dataSpan * 1.5, Math.abs((yHi + yLo) / 2) * 0.15, 0.5);
  const near = (v: number) => Number.isFinite(v) && v >= yLo - nearLimit && v <= yHi + nearLimit;
  if (refHigh !== undefined && refHigh > 0 && near(refHigh)) {
    yLo = Math.min(yLo, refHigh);
    yHi = Math.max(yHi, refHigh);
  }
  if (refLow !== undefined && refLow > 0 && near(refLow)) {
    yLo = Math.min(yLo, refLow);
    yHi = Math.max(yHi, refLow);
  }
  const yPad = Math.max((yHi - yLo) * 0.1, Math.abs(yHi) * 0.01, 0.1);

  const markArea =
    refLow !== undefined && refHigh !== undefined
      ? {
          silent: true,
          itemStyle: { color: p.band },
          data: [
            [
              { xAxis: minDate - span * 0.03, yAxis: refLow },
              { xAxis: maxDate + span * 0.03, yAxis: refHigh },
            ],
          ],
        }
      : undefined;

  const boundLines: any[] = [];
  if (refHigh !== undefined) {
    boundLines.push({
      yAxis: refHigh,
      lineStyle: { color: p.muted, type: 'dashed', width: 1, opacity: 0.55 },
      label: { formatter: `参考上限 ${refHigh}`, color: p.muted, fontSize: 9, position: 'insideEndTop' },
    });
  }
  if (refLow !== undefined) {
    boundLines.push({
      yAxis: refLow,
      lineStyle: { color: p.muted, type: 'dashed', width: 1, opacity: 0.55 },
      label: { formatter: `参考下限 ${refLow}`, color: p.muted, fontSize: 9, position: 'insideEndBottom' },
    });
  }

  const option: echarts.EChartsCoreOption = {
    animationDuration: 500,
    color: [p.blue],
    grid: { left: 6, right: 14, top: 26, bottom: 6, containLabel: true },
    // The legend lives in the card toolbar next to the chart, so the canvas
    // does not repeat the same keys twice.
    legend: { show: false },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: p.muted, type: 'dashed', width: 1 } },
      backgroundColor: p.surface,
      borderColor: p.grid,
      borderWidth: 1,
      padding: [9, 12],
      textStyle: { color: p.ink, fontSize: 12 },
      formatter: (params: any) => {
        const arr: any[] = Array.isArray(params) ? params : [params];
        const rows = arr
          .filter((x) => x && x.value)
          .map((x) => {
            const raw = Array.isArray(x.value) ? x.value : [x.value[0], x.value[1]];
            return {
              name: x.seriesName as string,
              date: shortDate(new Date(Number(raw[0])).toISOString()),
              value: Number(raw[1]),
              marker: x.marker as string,
            };
          });
        if (!rows.length) return '';
        const seen = new Set<string>();
        const uniq = rows.filter((r) => {
          if (seen.has(r.date)) return false;
          seen.add(r.date);
          return true;
        });
        return [
          `<div style="font-weight:600;margin-bottom:4px">${uniq[0].date}</div>`,
          ...uniq.map(
            (r) =>
              `<div style="display:flex;align-items:center;gap:6px;line-height:1.7">${r.marker}<span style="color:${p.secondary}">${r.name}</span><b style="margin-left:auto;padding-left:14px">${fmtVal(r.value, decimals)} ${unit}</b></div>`,
          ),
        ].join('');
      },
    },
    xAxis: {
      type: 'time',
      min: minDate - span * 0.03,
      max: maxDate + span * 0.03,
      axisLine: { lineStyle: { color: p.grid } },
      axisTick: { show: false },
      axisLabel: {
        color: p.muted,
        fontSize: 10,
        hideOverlap: true,
        formatter: (value: number) => {
          const d = new Date(value);
          return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
        },
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      min: yLo - yPad,
      max: yHi + yPad,
      name: unit,
      nameLocation: 'end',
      nameGap: 10,
      nameTextStyle: { color: p.muted, fontSize: 10, align: 'left' },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 10, formatter: (v: number) => fmtVal(v, decimals) },
      splitLine: { lineStyle: { color: p.grid, width: 1 } },
    },
    series: [
      {
        name: '实测值',
        type: 'line',
        data: actualData,
        symbol: 'circle',
        symbolSize: 8,
        lineStyle: { width: 2, color: p.blue },
        itemStyle: { color: p.blue, borderColor: p.surface, borderWidth: 2 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: theme === 'dark' ? 'rgba(57,135,229,0.16)' : 'rgba(42,120,214,0.10)' },
              { offset: 1, color: 'rgba(42,120,214,0)' },
            ],
          },
        },
        label: {
          show: true,
          position: 'top',
          distance: 8,
          color: p.ink,
          fontSize: 10.5,
          fontWeight: 600,
          formatter: (params: any) => (params.dataIndex === points.length - 1 ? fmtVal(Number(params.value[1]), decimals) : ''),
        },
        markArea,
        markLine: boundLines.length
          ? {
              silent: true,
              symbol: 'none',
              data: boundLines,
            }
          : undefined,
      },
      ...(forecast.length
        ? [
            {
              name: '趋势预测',
              type: 'line',
              data: forecastData,
              symbol: 'emptyCircle',
              symbolSize: 7,
              lineStyle: { width: 2, type: 'dashed', color: p.blue, opacity: 0.65 },
              itemStyle: { color: p.surface, borderColor: p.blue, borderWidth: 2 },
              label: {
                show: true,
                position: 'bottom',
                distance: 8,
                color: p.muted,
                fontSize: 9.5,
                formatter: (params: any) =>
                  params.dataIndex > 0 ? `${fmtVal(Number(params.value[1]), decimals)}` : '',
              },
            },
          ]
        : []),
    ],
  };
  return <EChart option={option} height={height} label={`${analysis.name}历年趋势与预测折线图`} />;
}

/* ---------------- Mini charts ---------------- */

export interface MiniLineProps {
  data: Array<{ label: string; value: number }>;
  unit: string;
  decimals?: number;
  theme: ThemeMode;
  height?: number;
  label: string;
  color?: string;
}

export function MiniLine({
  data,
  unit,
  decimals = 1,
  theme,
  height = 180,
  label,
  color,
}: MiniLineProps) {
  const p = chartPalette(theme);
  const c = color ?? p.blue;
  const option: echarts.EChartsCoreOption = {
    animationDuration: 450,
    grid: { left: 4, right: 12, top: 16, bottom: 2, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.surface,
      borderColor: p.grid,
      borderWidth: 1,
      padding: [8, 11],
      textStyle: { color: p.ink, fontSize: 12 },
      formatter: (params: any) => {
        const x = Array.isArray(params) ? params[0] : params;
        return `<div style="color:${p.muted};font-size:11px">${x.axisValue}</div><b>${Number(x.value).toFixed(decimals)} ${unit}</b>`;
      },
    },
    xAxis: {
      type: 'category',
      data: data.map((d) => d.label),
      axisLine: { lineStyle: { color: p.grid } },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 9.5, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      scale: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 9.5, formatter: (v: number) => v.toFixed(decimals) },
      splitLine: { lineStyle: { color: p.grid, width: 1 } },
    },
    series: [
      {
        type: 'line',
        data: data.map((d) => d.value),
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { width: 2, color: c },
        itemStyle: { color: c, borderColor: p.surface, borderWidth: 2 },
        areaStyle: { color: theme === 'dark' ? 'rgba(57,135,229,0.14)' : 'rgba(42,120,214,0.08)' },
        label: {
          show: true,
          position: 'top',
          color: p.secondary,
          fontSize: 9.5,
          formatter: (params: any) => Number(params.value).toFixed(decimals),
        },
      },
    ],
  };
  return <EChart option={option} height={height} label={label} />;
}

export interface MiniBarsProps {
  data: Array<{ label: string; value: number }>;
  unit: string;
  theme: ThemeMode;
  height?: number;
  label: string;
  target?: number;
}

export function MiniBars({
  data,
  unit,
  theme,
  height = 180,
  label,
  target,
}: MiniBarsProps) {
  const p = chartPalette(theme);
  const option: echarts.EChartsCoreOption = {
    animationDuration: 450,
    grid: { left: 4, right: 12, top: 18, bottom: 2, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(16,33,29,0.04)' } },
      backgroundColor: p.surface,
      borderColor: p.grid,
      borderWidth: 1,
      padding: [8, 11],
      textStyle: { color: p.ink, fontSize: 12 },
      formatter: (params: any) => {
        const x = Array.isArray(params) ? params[0] : params;
        return `<div style="color:${p.muted};font-size:11px">${x.axisValue}</div><b>${x.value} ${unit}</b>`;
      },
    },
    xAxis: {
      type: 'category',
      data: data.map((d) => d.label),
      axisLine: { lineStyle: { color: p.grid } },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 9.5, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 9.5 },
      splitLine: { lineStyle: { color: p.grid, width: 1 } },
    },
    series: [
      {
        type: 'bar',
        data: data.map((d) => d.value),
        barMaxWidth: 26,
        itemStyle: { color: p.blue, borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', color: p.secondary, fontSize: 9.5 },
        markLine:
          target !== undefined
            ? {
                silent: true,
                symbol: 'none',
                data: [{ yAxis: target }],
                lineStyle: { color: p.muted, type: 'dashed', width: 1 },
                label: { formatter: `目标 ${target}`, color: p.muted, fontSize: 9, position: 'insideEndTop' },
              }
            : undefined,
      },
    ],
  };
  return <EChart option={option} height={height} label={label} />;
}

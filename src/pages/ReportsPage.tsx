/**
 * 检查报告页：报告的录入、识别、查看、管理全流程——
 * 1. 导入：拍照/图片走 OCR（ocr.ts），PDF 走文字层（pdf.ts），粘贴文本直接 parse
 * 2. 解析确认：逐项数值 + 参考范围 + 异常标记，支持手动修正
 * 3. 影像/内镜报告：结构化摘要 + 历年同类检查对照（study.ts）
 * 4. 报告详情：智能解读（reportAnalysis.ts）+ 附件管理 + 补齐历史 BMI
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  INDICATOR_MAP,
  INDICATORS,
  formatValue,
  itemStatus,
  type IndicatorCategory,
  type IndicatorDef,
} from '../data/catalog';
import { parseReportText, type ParsedReport } from '../lib/parse';
import { normalizeOcrText, ocrSupported } from '../lib/ocrText';
import {
  extractImageTakenTime,
  parseDeviceReadingDigits,
  parseDeviceReadingText,
  readDevicePhotoByCloud,
  readingToItems,
} from '../lib/deviceReading';
import type { OcrSession } from '../lib/ocr';
import { analyzeReport, analysisPrintWindow, analysisToText } from '../lib/reportAnalysis';
import {
  LAB_CATEGORIES,
  classifyLabCategory,
  isLabReportText,
  reportTypeLabel,
} from '../lib/lab';
import { recomputeReportBmi } from '../lib/scoring';
import { useBackfill } from '../lib/useBackfill';
import { deleteAttachment, formatBytes, getAttachment, saveAttachment, uid } from '../lib/storage';
import {
  STUDY_BODY_PARTS,
  STUDY_MODALITIES,
  analyzeStudy,
  isStudyReport,
  parseStudyText,
  previousStudy,
  reportStudyType,
  studyGroups,
  studyLabel,
  studyTimeline,
  toStudyInfo,
  type StudyChange,
} from '../lib/study';
import type { AttachmentMeta, ExamItem, ExamReport, Gender, Profile, StudyInfo, StudyModality } from '../types';
import type { Tab } from '../nav';
import {
  Badge,
  Button,
  Card,
  CardHead,
  ConfirmModal,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Note,
  StatTile,
  Tabs,
  cn,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { dateCN, dateShort, rangeText, statusLabel, statusTone } from '../lib/format';
import { syncSupported } from '../lib/sync';

interface Props {
  reports: ExamReport[];
  profile: Profile | null;
  onSave: (report: ExamReport) => void;
  onDelete: (id: string) => void;
  notify: (message: string) => void;
  go: (tab: Tab) => void;
}

interface DraftItem {
  code: string;
  name: string;
  value: number | '';
  unit: string;
  refLow?: number;
  refHigh?: number;
}

interface Draft {
  id: string;
  date: string;
  institution: string;
  type: ExamReport['type'];
  /** 化验报告二级类别，例如肿瘤标志物 */
  category?: string;
  items: DraftItem[];
  study?: StudyInfo;
  attachments: AttachmentMeta[];
  notes: string;
  createdAt: string;
}

const REPORT_TYPES: ExamReport['type'][] = [
  '体检',
  '化验',
  '身高体重',
  '血压测量',
  '心电图',
  '影像',
  'MRI',
  'CT',
  '胸片（DR）',
  '内镜',
  '其他',
];

/** 影像类报告类型：只上传附件、没填检查所见的报告也要归到「影像内镜」分类 */
const STUDY_TYPES: ExamReport['type'][] = ['影像', 'MRI', 'CT', '胸片（DR）', '内镜'];

function inStudyGroup(report: ExamReport): boolean {
  return isStudyReport(report) || STUDY_TYPES.includes(report.type);
}

/** 「拍照读数」支持的常规测量指标，确认弹窗里用于补录遗漏项 */
const READING_CODES = ['sbp', 'dbp', 'hr', 'height', 'weight', 'bmi'];

/** 设备读数确认行：可改数值、可取消勾选 */
interface ReadingRow {
  code: string;
  name: string;
  unit: string;
  value: number | '';
  refLow?: number;
  refHigh?: number;
  include: boolean;
}

/** 设备照片识别结果，必须经人工确认后才写入报告 */
interface ReadingCheck {
  rows: ReadingRow[];
  /** 测量时间 YYYY-MM-DDTHH:mm；空字符串表示照片里没有时间 */
  time: string;
  meta: AttachmentMeta;
  preview: string;
  raw: string;
}

type ReportFilter = 'all' | 'lab' | 'study';

const FILTERS: Array<{ key: ReportFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'lab', label: '体检化验' },
  { key: 'study', label: '影像内镜' },
];

function blankStudy(): StudyInfo {
  return { modality: '超声', bodyPart: '', examName: '', findings: '', impression: '' };
}

function studyHasContent(study: StudyInfo | undefined): boolean {
  if (!study) return false;
  return !!(study.examName.trim() || study.findings.trim() || study.impression.trim() || study.bodyPart.trim());
}

function studyBadgeTone(status: ReturnType<typeof analyzeStudy>['status']): 'good' | 'warn' | 'bad' | 'neutral' {
  if (status === 'normal') return 'good';
  if (status === 'followup') return 'warn';
  if (status === 'attention') return 'bad';
  return 'neutral';
}

/** 每份体检报告都会出现的体格/血压项目，用于识别结果提示 */
const VITAL_CODES = new Set(['height', 'weight', 'bmi', 'waist', 'sbp', 'dbp', 'hr']);

/** 年度体检报告：即使含化验项目，报告类型仍归为「体检」而不是「化验」 */
const PHYSICAL_REPORT_RE = /体检报告|健康体检|入职体检|体检中心|健康管理中心|身高|体重/;

type StepState = 'pending' | 'active' | 'done' | 'fail';

interface RecogStep {
  key: string;
  label: string;
  state: StepState;
  detail?: string;
}

interface Recognition {
  busy: boolean;
  title: string;
  steps: RecogStep[];
  items: ExamItem[];
  message: string;
  tone: 'info' | 'good' | 'warn';
  pages: number;
  chars: number;
}

interface RecognizeSource {
  name: string;
  size: number;
  kind: 'pdf' | 'image';
  load: () => Promise<Blob | undefined>;
}

const RECOG_STEPS: RecogStep[] = [
  { key: 'read', label: '读取附件', state: 'pending' },
  { key: 'text', label: '提取文字（文字层 / OCR）', state: 'pending' },
  { key: 'match', label: '识别体检机构与指标', state: 'pending' },
  { key: 'fill', label: '写入报告字段与指标项', state: 'pending' },
  { key: 'analysis', label: '生成智能解读', state: 'pending' },
];

/** Give the browser a chance to paint the next step before the heavy work. */
function tick(ms = 180): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const SELECT_GROUPS: Array<[string, IndicatorDef[]]> = (() => {
  const map = new Map<string, IndicatorDef[]>();
  for (const def of INDICATORS) {
    // Derived values (BMI, eGFR) are also printed on many reports, so keep
    // them selectable — otherwise a recognized value has no matching option.
    const list = map.get(def.group) ?? [];
    list.push(def);
    map.set(def.group, list);
  }
  return [...map.entries()];
})();

const QUICK_CODES = ['sbp', 'dbp', 'fpg', 'ldl', 'tg', 'ua', 'alt', 'hba1c', 'creatinine', 'hgb'];

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function blankDraft(): Draft {
  return {
    id: uid(),
    date: today(),
    institution: '',
    type: '体检',
    items: [],
    attachments: [],
    notes: '',
    createdAt: new Date().toISOString(),
  };
}

function makeDraftItem(def: IndicatorDef | undefined, gender: Gender): DraftItem {
  if (!def) return { code: '', name: '', value: '', unit: '' };
  const ref = def.ref(gender);
  return { code: def.code, name: def.name, value: '', unit: def.unit, refLow: ref.low, refHigh: ref.high };
}

/** 设备照片识别前等比缩小：手机原图常超过 4000px，缩小后识别更快，液晶屏数字也更清晰 */
async function prepareDeviceImage(file: File): Promise<HTMLCanvasElement | Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = Math.max(bitmap.width, bitmap.height);
    const scale = maxSide > 1600 ? 1600 / maxSide : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas;
  } catch {
    return file;
  }
}

/** 云端不可用时的本机兜底：中文模型 + 数字通道（对红色七段屏通常读不出数字） */
async function recognizeDeviceLocally(
  file: File,
  gender: Gender,
  onProgress: (text: string) => void,
): Promise<{ items: ExamItem[]; time: string; raw: string }> {
  if (!ocrSupported()) return { items: [], time: '', raw: '本机浏览器不支持离线 OCR' };
  const { createOcrSession } = await import('../lib/ocr');
  const session = await createOcrSession((status, progress) => {
    const label = /recogniz/i.test(status)
      ? '正在识别文字'
      : /load|initial|lang/i.test(status)
        ? '正在加载识别引擎'
        : '正在处理';
    onProgress(`${label} ${Math.round((progress || 0) * 100)}%`);
  });
  try {
    const source = await prepareDeviceImage(file);
    const text = await session.recognize(source);
    const labelText = normalizeOcrText(text);
    let parsed = parseDeviceReadingText(labelText, gender);
    let digitsText = '';
    if (!parsed || parsed.items.length < 3) {
      onProgress('正在逐位识别数字…');
      digitsText = await session.recognizeDigits(source).catch(() => '');
      const fromDigits = parseDeviceReadingDigits(digitsText, labelText, gender);
      if (fromDigits) {
        if (!parsed) {
          parsed = fromDigits;
        } else {
          const map = new Map(parsed.items.map((i) => [i.code, i]));
          for (const item of fromDigits.items) {
            const dup = parsed.items.some((i) => i.value === item.value);
            if (!map.has(item.code) && !dup) map.set(item.code, item);
          }
          parsed = { ...parsed, items: [...map.values()] };
        }
      }
    }
    return {
      items: parsed?.items ?? [],
      time: parsed?.time ?? (await extractImageTakenTime(file)) ?? '',
      raw: [text.trim(), digitsText.trim() ? `数字通道：${digitsText.trim()}` : '']
        .filter(Boolean)
        .join('\n'),
    };
  } finally {
    await session.terminate().catch(() => undefined);
  }
}

function reportAbnormal(report: ExamReport): ExamItem[] {
  return report.items.filter((i) => itemStatus(i) !== 'normal' && INDICATOR_MAP[i.code]);
}

function AttachmentThumb({ meta, onRemove }: { meta: AttachmentMeta; onRemove?: () => void }) {
  const [url, setUrl] = useState<string>();
  const isImage = meta.type.startsWith('image/');

  useEffect(() => {
    let alive = true;
    let objectUrl: string | undefined;
    getAttachment(meta.id)
      .then((record) => {
        if (!alive || !record) return;
        objectUrl = URL.createObjectURL(record.blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [meta.id]);

  const body = (
    <>
      <div className="attach-thumb">
        {isImage && url ? <img src={url} alt={meta.name} /> : <Icon name={meta.type.includes('pdf') ? 'file' : 'image'} />}
      </div>
      <div className="attach-name" title={meta.name}>
        {meta.name}
      </div>
    </>
  );

  return (
    <div className="attach">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title={`打开 ${meta.name}`} style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
          {body}
        </a>
      ) : (
        body
      )}
      {onRemove && (
        <button type="button" className="attach-del" onClick={onRemove} aria-label={`移除 ${meta.name}`}>
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}

function RecognitionPanel({
  recog,
  onPaste,
  onManual,
}: {
  recog: Recognition;
  onPaste: () => void;
  onManual: () => void;
}) {
  return (
    <div className={cn('recog', `recog-${recog.tone}`)}>
      <div className="recog-head">
        <span className={cn('recog-icon', recog.busy && 'busy')}>
          <Icon name={recog.busy ? 'refresh' : recog.tone === 'good' ? 'check' : 'info'} />
        </span>
        <div className="recog-head-main">
          <div className="recog-title">{recog.title}</div>
          <div className="recog-msg">{recog.message}</div>
        </div>
        {recog.busy ? (
          <span className="recog-badge">识别中</span>
        ) : recog.tone === 'good' ? (
          <span className="recog-badge good">已完成</span>
        ) : null}
      </div>
      <div className="recog-steps">
        {recog.steps.map((step) => (
          <div key={step.key} className={cn('recog-step', step.state)}>
            <span className="recog-dot">
              {step.state === 'done' ? (
                <Icon name="check" size={11} />
              ) : step.state === 'fail' ? (
                <Icon name="close" size={11} />
              ) : step.state === 'active' ? (
                <span className="recog-spin" />
              ) : (
                <span className="recog-idx" />
              )}
            </span>
            <span className="recog-label">{step.label}</span>
            <span className="recog-detail">{step.detail}</span>
          </div>
        ))}
      </div>
      {recog.items.length > 0 && (
        <div className="chips recog-chips">
          {recog.items.map((item) => (
            <span className="chip" key={item.code}>
              {INDICATOR_MAP[item.code]?.short ?? item.name}{' '}
              <strong>{formatValue(INDICATOR_MAP[item.code], item.value)}</strong>
            </span>
          ))}
        </div>
      )}
      {!recog.busy && recog.tone !== 'good' && (
        <div className="row" style={{ marginTop: 10, gap: 6 }}>
          <Button variant="soft" size="sm" icon="flask" onClick={onPaste}>
            粘贴文字识别
          </Button>
          <Button variant="ghost" size="sm" icon="plus" onClick={onManual}>
            手动添加指标
          </Button>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage({ reports, profile, onSave, onDelete, notify, go }: Props) {
  const gender = profile?.basic.gender ?? 'male';
  const sorted = useMemo(() => [...reports].sort((a, b) => b.date.localeCompare(a.date)), [reports]);
  const backfill = useBackfill(reports, gender, onSave, notify);
  const [filter, setFilter] = useState<ReportFilter>('all');
  const visible = useMemo(
    () =>
      sorted.filter((r) =>
        filter === 'all' ? true : filter === 'study' ? inStudyGroup(r) : !inStudyGroup(r),
      ),
    [sorted, filter],
  );
  const groups = useMemo(() => studyGroups(reports), [reports]);
  const comparableGroups = useMemo(() => groups.filter((g) => g.reports.length > 1), [groups]);

  const [detail, setDetail] = useState<ExamReport | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [originalIds, setOriginalIds] = useState<string[]>([]);
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [mode, setMode] = useState('manual');
  const [parseText, setParseText] = useState('');
  const [parseInfo, setParseInfo] = useState<string>();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [recog, setRecog] = useState<Recognition | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ExamReport | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceProgress, setDeviceProgress] = useState('');
  const [reading, setReading] = useState<ReadingCheck | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const deviceRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  const openNew = () => {
    setEditing(blankDraft());
    setOriginalIds([]);
    setAddedIds([]);
    setMode('manual');
    setParseText('');
    setParseInfo(undefined);
    setPdfBusy(false);
    setRecog(null);
  };

  /** 旧版本把尿糖读成空腹血糖、把尿检项目数成综合检验时，由用户确认后一键修正 */
  const fixAsUrineReport = (report: ExamReport) => {
    const fixed: ExamReport = {
      ...report,
      type: '化验',
      category: '尿常规',
      items: [],
      updatedAt: new Date().toISOString(),
    };
    onSave(fixed);
    setDetail(fixed);
    notify('已改为「检验报告-尿常规」，并移除误识别的血糖指标');
  };

  const openEdit = (report: ExamReport) => {
    setEditing({
      id: report.id,
      date: report.date,
      institution: report.institution,
      type: report.type,
      category: report.category,
      items: report.items.map((i) => ({
        code: i.code,
        name: i.name,
        value: i.value,
        unit: i.unit,
        refLow: i.refLow,
        refHigh: i.refHigh,
      })),
      study: report.study
        ? { ...report.study, keyFindings: report.study.keyFindings ? [...report.study.keyFindings] : undefined }
        : undefined,
      attachments: [...report.attachments],
      notes: report.notes,
      createdAt: report.createdAt,
    });
    setOriginalIds(report.attachments.map((a) => a.id));
    setAddedIds([]);
    setMode('manual');
    setParseText('');
    setParseInfo(undefined);
    setPdfBusy(false);
    setRecog(null);
    setDetail(null);
  };

  const closeEditor = () => {
    if (addedIds.length) {
      void Promise.all(addedIds.map((id) => deleteAttachment(id).catch(() => undefined)));
    }
    setEditing(null);
    setAddedIds([]);
    setOriginalIds([]);
    setPdfBusy(false);
    setRecog(null);
  };

  const patchDraft = (patch: Partial<Draft>) => setEditing((d) => (d ? { ...d, ...patch } : d));

  /** 拍照读数：血压计/体秤屏幕 → 服务器视觉模型识别 → 人工确认后才写入 */
  const handleReadingPhoto = async (list: FileList | null) => {
    const file = list?.[0];
    if (!file) return;
    setDeviceBusy(true);
    setDeviceProgress('');
    let meta: AttachmentMeta | undefined;
    try {
      meta = await saveAttachment(file);
      let items: ExamItem[] = [];
      let time = '';
      let raw = '';
      try {
        setDeviceProgress('正在上传照片，由服务器读取屏幕…');
        const cloud = await readDevicePhotoByCloud(file);
        items = readingToItems(cloud, gender);
        time = cloud.time || (await extractImageTakenTime(file)) || '';
        raw = `云端识别：${JSON.stringify(cloud)}`;
      } catch (err) {
        const reason = err instanceof Error ? err.message : '云端识别失败';
        const local = await recognizeDeviceLocally(file, gender, setDeviceProgress);
        items = local.items;
        time = local.time;
        raw = [`云端识别失败：${reason}`, local.raw].filter(Boolean).join('\n');
      }
      const rows: ReadingRow[] = items.map((i) => ({
        code: i.code,
        name: i.name,
        unit: i.unit,
        value: i.value,
        refLow: i.refLow,
        refHigh: i.refHigh,
        include: true,
      }));
      setReading({ rows, time, meta, preview: URL.createObjectURL(file), raw });
    } catch (err) {
      console.warn('设备读数识别失败', err);
      if (meta) void deleteAttachment(meta.id).catch(() => undefined);
      notify('照片识别失败，请换一张更清晰的照片重试');
    } finally {
      setDeviceBusy(false);
      setDeviceProgress('');
    }
  };

  const patchReadingRow = (index: number, patch: Partial<ReadingRow>) =>
    setReading((r) =>
      r ? { ...r, rows: r.rows.map((row, i) => (i === index ? { ...row, ...patch } : row)) } : r,
    );

  /** 补录照片里没识别到的指标 */
  const addReadingRow = (code: string) => {
    const def = INDICATOR_MAP[code];
    if (!def) return;
    setReading((r) => {
      if (!r || r.rows.some((row) => row.code === code)) return r;
      const ref = def.ref(gender);
      return {
        ...r,
        rows: [
          ...r.rows,
          {
            code: def.code,
            name: def.name,
            unit: def.unit,
            value: '',
            refLow: ref.low,
            refHigh: ref.high,
            include: true,
          },
        ],
      };
    });
  };

  /** 取消确认：删除临时保存的照片，不写入任何数据 */
  const closeReading = () => {
    setReading((r) => {
      if (r) {
        URL.revokeObjectURL(r.preview);
        void deleteAttachment(r.meta.id).catch(() => undefined);
      }
      return null;
    });
  };

  /** 人工确认后，用勾选的读数开一份新报告草稿 */
  const applyReading = () => {
    if (!reading) return;
    const picked = reading.rows.filter((r) => r.include && r.code && r.value !== '');
    if (!picked.length) {
      notify('请至少勾选并确认一项读数');
      return;
    }
    const time = reading.time;
    setEditing({
      ...blankDraft(),
      date: time ? time.slice(0, 10) : today(),
      items: picked.map((r) => ({
        code: r.code,
        name: r.name,
        value: Number(r.value),
        unit: r.unit,
        refLow: r.refLow,
        refHigh: r.refHigh,
      })),
      attachments: [reading.meta],
      notes: time ? `测量时间 ${time.replace('T', ' ')}（取自照片）` : '',
    });
    setOriginalIds([]);
    setAddedIds([reading.meta.id]);
    setMode('manual');
    setParseText('');
    setParseInfo(undefined);
    setPdfBusy(false);
    setRecog(null);
    setReading(null);
    notify(`已填入 ${picked.length} 项测量读数，请核对后保存报告`);
  };

  const patchStudy = (patch: Partial<StudyInfo>) =>
    setEditing((d) => (d ? { ...d, study: { ...(d.study ?? blankStudy()), ...patch } } : d));

  const changeModality = (modality: StudyInfo['modality']) => {
    setEditing((d) => {
      if (!d) return d;
      const study = { ...(d.study ?? blankStudy()), modality };
      return { ...d, study, type: reportStudyType(study) };
    });
  };

  const changeMode = (next: string) => {
    setMode(next);
    if (next === 'study') {
      setEditing((d) => (d && !d.study ? { ...d, study: blankStudy() } : d));
    }
  };

  const patchItem = (index: number, patch: Partial<DraftItem>) => {
    setEditing((d) => {
      if (!d) return d;
      const items = d.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
      return { ...d, items };
    });
  };

  const changeCode = (index: number, code: string) => {
    const def = INDICATOR_MAP[code];
    const ref = def?.ref(gender);
    patchItem(index, {
      code,
      name: def?.name ?? '',
      unit: def?.unit ?? '',
      refLow: ref?.low,
      refHigh: ref?.high,
    });
  };

  const addBlankItem = () => setEditing((d) => (d ? { ...d, items: [...d.items, makeDraftItem(undefined, gender)] } : d));
  const addCode = (code: string) =>
    setEditing((d) => (d ? { ...d, items: [...d.items, makeDraftItem(INDICATOR_MAP[code], gender)] } : d));
  const removeItem = (index: number) =>
    setEditing((d) => (d ? { ...d, items: d.items.filter((_, i) => i !== index) } : d));

  const mergeParsed = (parsed: ParsedReport) => {
    setEditing((d) => {
      if (!d) return d;
      const map = new Map(d.items.filter((i) => i.code).map((i) => [i.code, i]));
      for (const item of parsed.items) {
        map.set(item.code, {
          code: item.code,
          name: item.name,
          value: item.value,
          unit: item.unit,
          refLow: item.refLow,
          refHigh: item.refHigh,
        });
      }
      return {
        ...d,
        date: parsed.date ?? d.date,
        institution: parsed.institution ?? d.institution,
        items: [...map.values()],
      };
    });
  };

  const retryRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onOnline = () => {
      const retry = retryRef.current;
      if (!retry) return;
      retryRef.current = null;
      retry();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const patchRecog = (patch: Partial<Recognition>) =>
    setRecog((r) => (r ? { ...r, ...patch } : r));

  const patchStep = (key: string, patch: Partial<RecogStep>) =>
    setRecog((r) =>
      r ? { ...r, steps: r.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) } : r,
    );

  /**
   * The visible recognition pipeline. Each step does real work: the PDF text
   * layer is read locally, indicator aliases are matched against the catalog,
   * and the parsed values are merged into the report's indicator table.
   */
  const runRecognition = async (sources: RecognizeSource[], title: string) => {
    if (!sources.length) return;
    const totalSize = sources.reduce((sum, s) => sum + s.size, 0);
    setPdfBusy(true);
    setParseInfo(undefined);
    setRecog({
      busy: true,
      title,
      steps: RECOG_STEPS.map((s) => ({ ...s })),
      items: [],
      message: syncSupported()
        ? '正在本机解析，原始文件不会上传；识别出的指标在登录账号后仅以加密形式同步。'
        : '正在本机解析，原始文件与识别结果都不会上传。',
      tone: 'info',
      pages: 0,
      chars: 0,
    });

    patchStep('read', {
      state: 'done',
      detail: `${sources.length} 个附件 · ${formatBytes(totalSize)}`,
    });
    await tick();

    // 第一步：PDF 文字层。图片附件没有文字层，直接进入 OCR。
    patchStep('text', { state: 'active', detail: '正在读取 PDF 文字层…' });
    await tick(60);
    let text = '';
    let pages = 0;
    let failed = 0;
    let pdfOcrPages = 0;
    let pdfOcrSession: OcrSession | null = null;
    let offlineFailed = false;
    for (const source of sources) {
      if (source.kind !== 'pdf') continue;
      try {
        const blob = await source.load();
        if (!blob) {
          failed += 1;
          continue;
        }
        const { extractPdfText } = await import('../lib/pdf');
        const result = await extractPdfText(blob, 40, {
          // 混合版 PDF：检验单页是扫描图片、没有文字层，逐页补 OCR，
          // 否则这些页的指标会整页丢失（2021 年报告就是这种情况）。
          ocrPage: ocrSupported()
            ? async (canvas, page, totalPages) => {
                patchStep('text', { state: 'active', detail: `第 ${page}/${totalPages} 页为扫描页，OCR 识别中…` });
                await tick(30);
                if (!pdfOcrSession) {
                  const { createOcrSession } = await import('../lib/ocr');
                  pdfOcrSession = await createOcrSession();
                }
                pdfOcrPages += 1;
                return pdfOcrSession.recognize(canvas);
              }
            : undefined,
        });
        text += `\n${result.text}`;
        pages += result.pages;
      } catch (err) {
        console.warn('PDF 文字层读取失败', err);
        if (typeof navigator !== 'undefined' && !navigator.onLine) offlineFailed = true;
        failed += 1;
      }
    }
    const pdfSession = pdfOcrSession as OcrSession | null;
    if (pdfSession) await pdfSession.terminate().catch(() => undefined);

    let chars = text.replace(/\s/g, '').length;
    let usedOcr = pdfOcrPages > 0;
    let normalized = chars >= 10 ? normalizeOcrText(text) : '';
    let parsed = chars >= 10 ? parseReportText(normalized, gender) : null;
    let studyParsed = chars >= 10 ? parseStudyText(normalized) : null;

    // 第二步：文字层为空（扫描件/图片 PDF），或文字层里既没有指标、也没有
    // 影像/内镜检查内容时，在本机对页面做 OCR。图片附件始终走 OCR。
    // 上面已对无文字层的 PDF 页逐页补过 OCR 的，不再整份重复识别。
    const needsOcr = (!parsed || (parsed.items.length === 0 && !studyParsed)) && pdfOcrPages === 0;
    if (needsOcr && ocrSupported()) {
      patchStep('text', { state: 'active', detail: '未检测到可用文字，正在加载本机 OCR…' });
      patchRecog({ pages, chars });
      await tick(80);
      let ocrText = '';
      let ocrPages = 0;
      let session: OcrSession | null = null;
      try {
        const { createOcrSession } = await import('../lib/ocr');
        session = await createOcrSession();
        for (const source of sources) {
          let blob: Blob | undefined;
          try {
            blob = await source.load();
          } catch {
            failed += 1;
            continue;
          }
          if (!blob) {
            failed += 1;
            continue;
          }
          if (source.kind === 'pdf') {
            try {
              const { rasterizePdf } = await import('../lib/pdf');
              await rasterizePdf(blob, async (canvas, page, totalPages) => {
                patchStep('text', { state: 'active', detail: `OCR 识别中 · ${page}/${totalPages} 页` });
                await tick(30);
                ocrText += `\n${await session!.recognize(canvas)}`;
                ocrPages += 1;
              });
            } catch (err) {
              console.warn('PDF 页面 OCR 失败', err);
              failed += 1;
            }
          } else {
            patchStep('text', { state: 'active', detail: `OCR 识别中 · ${source.name}` });
            await tick(30);
            try {
              ocrText += `\n${await session.recognize(blob)}`;
              ocrPages += 1;
            } catch (err) {
              console.warn('图片 OCR 失败', err);
              failed += 1;
            }
          }
        }
      } catch (err) {
        console.warn('OCR 引擎初始化失败', err);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          offlineFailed = true;
          retryRef.current = () => {
            void runRecognition(sources, title);
          };
        }
      } finally {
        if (session) await session.terminate().catch(() => undefined);
      }

      const ocrChars = ocrText.replace(/\s/g, '').length;
      if (ocrChars >= 10) {
        text = ocrText;
        chars = ocrChars;
        pages = ocrPages;
        usedOcr = true;
        normalized = normalizeOcrText(text);
        parsed = parseReportText(normalized, gender);
        studyParsed = parseStudyText(normalized);
      }
    }
    patchRecog({ pages, chars });

    const labCategory = parsed ? classifyLabCategory(parsed.items, normalized) : undefined;
    // 单独的化验单归为「检验报告」，年度体检报告仍保持「体检」
    const labOnly = isLabReportText(normalized) && !PHYSICAL_REPORT_RE.test(normalized);
    // 尿常规等报告没有指标库里的数值指标，但仍然是一份可归档的检验报告
    const labOnlyNoItems = labOnly && !!labCategory && !parsed?.items.length;

    if (!parsed || chars < 10) {
      patchStep('text', {
        state: 'fail',
        detail: offlineFailed
          ? '离线，无法加载识别引擎'
          : failed
            ? '附件读取失败'
            : ocrSupported()
              ? '未能识别出文字'
              : '浏览器不支持离线 OCR',
      });
      patchStep('match', { state: 'fail', detail: '没有可匹配的文字' });
      patchStep('fill', { state: 'fail', detail: '未写入指标' });
      patchStep('analysis', { state: 'pending', detail: '需要先录入指标' });
      patchRecog({
        busy: false,
        tone: 'warn',
        message: offlineFailed
          ? '当前网络不可用，识别引擎需要联网首次加载。恢复联网后会自动重新识别。'
          : ocrSupported()
            ? '附件已保存到本机，但没有识别出文字。请尝试更清晰的照片/扫描件，或粘贴报告文字、手动录入。'
            : '附件已保存到本机，但当前浏览器不支持离线 OCR。请粘贴报告文字或手动录入。',
      });
      setPdfBusy(false);
      notify('附件已归档，未识别到指标');
      return;
    }

    patchStep('text', {
      state: 'done',
      detail: `${usedOcr ? 'OCR' : '文字层'} · ${pages} 页 · ${chars} 字${
        failed ? ` · ${failed} 个读取失败` : ''
      }`,
    });
    await tick();

    patchStep('match', { state: 'active' });
    await tick(60);
    const studyInfo = studyParsed ? toStudyInfo(studyParsed) : undefined;
    const hasStudy = !!studyParsed && (!!studyInfo!.impression || !!studyInfo!.findings || !!studyInfo!.examName);
    patchStep(
      'match',
      parsed.items.length
        ? {
            state: 'done',
            detail: `命中 ${parsed.items.length} 项${hasStudy ? ' · 检查摘要 1 份' : ''} · 扫描 ${parsed.totalLines} 行`,
          }
        : hasStudy
          ? { state: 'done', detail: `识别为${studyInfo!.modality}检查报告 · 扫描 ${parsed.totalLines} 行` }
          : labOnlyNoItems
            ? { state: 'done', detail: `识别为检验报告 · ${labCategory} · 扫描 ${parsed.totalLines} 行` }
            : { state: 'fail', detail: `扫描 ${parsed.totalLines} 行，未命中指标名称` },
    );

    if (!parsed.items.length && !hasStudy && !labOnlyNoItems) {
      patchStep('fill', { state: 'fail', detail: '未写入指标' });
      patchStep('analysis', { state: 'pending', detail: '需要先录入指标' });
      patchRecog({
        busy: false,
        tone: 'warn',
        message:
          '读取到了文字，但没有匹配到指标库中的项目。可以粘贴报告文字（保留「名称 + 数值」格式）或手动录入。',
      });
      setPdfBusy(false);
      notify('报告已读取，但未匹配到指标');
      return;
    }

    await tick();
    patchStep('fill', { state: 'active' });
    await tick(60);

    if (parsed.items.length) {
      mergeParsed(parsed);
      if (hasStudy) {
        patchDraft({ study: studyInfo, type: reportStudyType(studyInfo!) });
      } else if (labOnly) {
        patchDraft({
          type: '化验',
          ...(labCategory ? { category: labCategory } : {}),
        });
      }
      setMode('manual');
      const vitalCount = parsed.items.filter((i) => VITAL_CODES.has(i.code)).length;
      patchStep('fill', {
        state: 'done',
        detail: `${parsed.items.length} 项指标${hasStudy ? '与检查摘要' : ''}${
          parsed.institution ? '、体检机构' : ''
        }已填入${vitalCount ? `（含 ${vitalCount} 项体格/血压）` : ''}`,
      });
      patchStep('analysis', { state: 'done', detail: '保存后可在报告详情查看逐项解读' });
      patchRecog({
        busy: false,
        tone: 'good',
        items: parsed.items,
        message: `${usedOcr ? '扫描件已在本机 OCR 识别。' : ''}识别完成：${parsed.items.length} 项指标${
          vitalCount ? `（其中 ${vitalCount} 项身高/体重/血压等体格数据）` : ''
        }已写入指标表${hasStudy ? '，同时保存了检查所见与结论' : ''}${
          labOnly && labCategory ? `，检验类别「${labCategory}」` : ''
        }${parsed.institution ? `，检查机构识别为「${parsed.institution}」` : ''}${
          parsed.date ? `，报告日期 ${dateShort(parsed.date)}` : ''
        }。请核对数值和参考范围后保存。`,
      });
      setPdfBusy(false);
      notify(
        `报告识别成功，共 ${parsed.items.length} 项指标${
          labOnly && labCategory ? `（${labCategory}）` : hasStudy ? '，含检查摘要' : ''
        }`,
      );
      return;
    }

    // 尿常规等检验报告：没有指标库里的数值指标，但报告本身需要归档。
    if (labOnlyNoItems) {
      patchDraft({
        type: '化验',
        ...(labCategory ? { category: labCategory } : {}),
        ...(parsed.date ? { date: parsed.date } : {}),
        ...(parsed.institution ? { institution: parsed.institution } : {}),
      });
      setMode('manual');
      patchStep('fill', { state: 'done', detail: `检验类别「${labCategory}」已填入` });
      patchStep('analysis', { state: 'done', detail: '保存后可在报告详情查看' });
      patchRecog({
        busy: false,
        tone: 'good',
        items: [],
        message: `识别完成：这是一份${labCategory}报告，结果多为阴性/阳性描述，暂不纳入趋势数值${
          parsed.institution ? `。检查机构识别为「${parsed.institution}」` : ''
        }${parsed.date ? `，报告日期 ${dateShort(parsed.date)}` : ''}。请核对后保存。`,
      });
      setPdfBusy(false);
      notify(`报告识别成功（${labCategory}）`);
      return;
    }

    // 纯影像/内镜报告：没有数值指标，但检查所见与结论可以逐年对照。
    patchDraft({
      study: studyInfo,
      type: reportStudyType(studyInfo!),
      ...(parsed.date ? { date: parsed.date } : {}),
      ...(parsed.institution ? { institution: parsed.institution } : {}),
    });
    setMode('study');
    patchStep('fill', {
      state: 'done',
      detail: `${studyInfo!.modality} · ${studyInfo!.bodyPart || studyInfo!.examName || '检查'}摘要已填入`,
    });
    patchStep('analysis', { state: 'done', detail: '保存后可查看检查解读与历年对照' });
    patchRecog({
      busy: false,
      tone: 'good',
      items: [],
      message: `${usedOcr ? '扫描件已在本机 OCR 识别。' : ''}识别为${
        studyInfo!.examName || `${studyInfo!.modality}检查`
      }报告，已提取检查所见与结论${
        studyInfo!.keyFindings?.length ? `（${studyInfo!.keyFindings.length} 条关键发现）` : ''
      }${parsed.institution ? `，检查机构「${parsed.institution}」` : ''}。保存后会与同部位的历史检查自动对照。`,
    });
    setPdfBusy(false);
    notify(`已识别为${studyInfo!.modality}检查报告`);
  };

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const metas: AttachmentMeta[] = [];
    const sources: RecognizeSource[] = [];
    for (const file of Array.from(list)) {
      if (file.size > 15 * 1024 * 1024) {
        notify(`${file.name} 超过 15MB，未添加`);
        continue;
      }
      try {
        const meta = await saveAttachment(file);
        metas.push(meta);
        setAddedIds((ids) => [...ids, meta.id]);
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          sources.push({ name: file.name, size: file.size, kind: 'pdf', load: async () => file });
        } else if (file.type.startsWith('image/')) {
          sources.push({ name: file.name, size: file.size, kind: 'image', load: async () => file });
        }
      } catch {
        notify(`附件 ${file.name} 保存失败，请重试`);
      }
    }
    if (metas.length) {
      setEditing((d) => (d ? { ...d, attachments: [...d.attachments, ...metas] } : d));
      notify(`已添加 ${metas.length} 个附件`);
    }
    if (sources.length) await runRecognition(sources, '识别上传的 PDF 报告');
  };

  /** Re-run recognition on a report that was saved earlier with attachments only. */
  const recognizeAttachments = async (report: ExamReport) => {
    const files = report.attachments.filter(
      (a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name) || a.type.startsWith('image/'),
    );
    if (!files.length) {
      openEdit(report);
      setParseInfo('这份报告没有可识别的附件。请切换到「粘贴文字识别」粘贴报告文字，或手动添加指标。');
      notify('没有可识别的附件');
      return;
    }
    openEdit(report);
    const sources: RecognizeSource[] = files.map((meta) => ({
      name: meta.name,
      size: meta.size,
      kind: meta.type === 'application/pdf' || /\.pdf$/i.test(meta.name) ? 'pdf' : 'image',
      load: async () => (await getAttachment(meta.id))?.blob,
    }));
    await runRecognition(sources, '识别已归档的报告附件');
  };

  /** 编辑中的附件重新识别（例如上次 OCR 失败，或换了更清晰的扫描件）。 */
  const recognizeDraftAttachments = async () => {
    if (!editing) return;
    const files = editing.attachments.filter(
      (a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name) || a.type.startsWith('image/'),
    );
    if (!files.length) {
      notify('没有可识别的 PDF 或图片附件');
      return;
    }
    const sources: RecognizeSource[] = files.map((meta) => ({
      name: meta.name,
      size: meta.size,
      kind: meta.type === 'application/pdf' || /\.pdf$/i.test(meta.name) ? 'pdf' : 'image',
      load: async () => (await getAttachment(meta.id))?.blob,
    }));
    await runRecognition(sources, '重新识别报告附件');
  };

  const removeAttachment = (id: string) => {
    setEditing((d) => (d ? { ...d, attachments: d.attachments.filter((a) => a.id !== id) } : d));
    if (addedIds.includes(id)) {
      void deleteAttachment(id).catch(() => undefined);
      setAddedIds((ids) => ids.filter((x) => x !== id));
    }
  };

  const doParse = () => {
    if (!parseText.trim()) {
      setParseInfo('请先粘贴报告中的文字内容。');
      return;
    }
    const normalized = normalizeOcrText(parseText);
    const parsed = parseReportText(normalized, gender);
    const studyParsed = parseStudyText(normalized);
    const labCategory = classifyLabCategory(parsed.items, normalized);
    const labOnly = isLabReportText(normalized) && !PHYSICAL_REPORT_RE.test(normalized);
    const labOnlyNoItems = labOnly && !!labCategory && !parsed.items.length;

    if (!parsed.items.length && !studyParsed && !labOnlyNoItems) {
      setParseInfo('没有识别到可用指标或检查内容。请确认文字中包含「指标名称 + 数值」或检查所见/结论，也可以改用手动录入。');
      return;
    }

    if (parsed.items.length) {
      mergeParsed(parsed);
      if (studyParsed) {
        const study = toStudyInfo(studyParsed);
        patchDraft({ study, type: reportStudyType(study) });
      } else if (labOnly) {
        patchDraft({
          type: '化验',
          ...(labCategory ? { category: labCategory } : {}),
        });
      }
      const vitalCount = parsed.items.filter((i) => VITAL_CODES.has(i.code)).length;
      setParseInfo(
        `识别到 ${parsed.items.length} 项指标${
          vitalCount ? `（含 ${vitalCount} 项身高/体重/血压等体格数据）` : ''
        }${studyParsed ? '，并提取了检查所见与结论' : ''}${
          labOnly && labCategory ? `，检验类别「${labCategory}」` : ''
        }${parsed.institution ? `，检查机构「${parsed.institution}」` : ''}${
          parsed.date ? `，日期 ${dateShort(parsed.date)}` : ''
        }，已合并到报告，请核对数值与参考范围。`,
      );
      setMode('manual');
      return;
    }

    if (labOnlyNoItems) {
      patchDraft({
        type: '化验',
        ...(labCategory ? { category: labCategory } : {}),
        ...(parsed.date ? { date: parsed.date } : {}),
        ...(parsed.institution ? { institution: parsed.institution } : {}),
      });
      setMode('manual');
      setParseInfo(
        `识别为${labCategory}报告：结果多为阴性/阳性描述，暂不纳入趋势数值${
          parsed.institution ? `。检查机构「${parsed.institution}」` : ''
        }${parsed.date ? `，日期 ${dateShort(parsed.date)}` : ''}，请核对后保存。`,
      );
      return;
    }

    const study = toStudyInfo(studyParsed!);
    patchDraft({
      study,
      type: reportStudyType(study),
      ...(parsed.date ? { date: parsed.date } : {}),
      ...(parsed.institution ? { institution: parsed.institution } : {}),
    });
    setMode('study');
    setParseInfo(
      `识别为${study.examName || `${study.modality}检查`}报告：已提取检查所见与结论${
        study.keyFindings?.length ? `（${study.keyFindings.length} 条关键发现）` : ''
      }，保存后会与同部位的历史检查自动对照。`,
    );
  };

  const save = () => {
    if (!editing) return;
    if (!editing.date) {
      notify('请填写报告日期');
      return;
    }
    const items: ExamItem[] = editing.items
      .filter((i) => i.code && i.value !== '' && Number.isFinite(Number(i.value)))
      .map((i) => ({
        code: i.code,
        name: i.name || INDICATOR_MAP[i.code]?.name || i.code,
        value: Number(i.value),
        unit: i.unit,
        refLow: i.refLow,
        refHigh: i.refHigh,
      }));
    const study = studyHasContent(editing.study) ? editing.study : undefined;
    // 尿常规等检验报告可能没有可纳入趋势的数值指标，但检验类别本身就是
    // 有效信息，允许只归档报告类别。
    const hasLabArchive = editing.type === '化验' && !!editing.category;
    if (!items.length && !study && !editing.attachments.length && !hasLabArchive) {
      notify('请至少录入一项指标、填写检查结论，或上传报告附件');
      return;
    }
    // 影像/内镜报告没有数值指标时，用检查方式补全类型；用户明确选择的具体类型
    // （CT、MRI、胸片（DR）、心电图等）优先保留，不被覆盖
    const genericType =
      editing.type === '体检' || editing.type === '影像' || editing.type === '内镜' || editing.type === '其他';
    const effectiveType = study && !items.length && genericType ? reportStudyType(study) : editing.type;
    const category =
      effectiveType === '化验'
        ? editing.category || classifyLabCategory(items) || '其他'
        : undefined;
    const report: ExamReport = {
      id: editing.id,
      date: editing.date,
      institution: editing.institution.trim(),
      type: effectiveType,
      ...(category ? { category } : {}),
      items,
      ...(study ? { study } : {}),
      attachments: editing.attachments,
      notes: editing.notes.trim(),
      createdAt: editing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const removed = originalIds.filter((id) => !editing.attachments.some((a) => a.id === id));
    if (removed.length) void Promise.all(removed.map((id) => deleteAttachment(id).catch(() => undefined)));
    onSave(report);
    setEditing(null);
    setDetail(report);
    setAddedIds([]);
    setOriginalIds([]);
    notify(`报告已保存，共 ${items.length} 项指标`);
  };

  const removeReport = async (report: ExamReport) => {
    await Promise.all(report.attachments.map((a) => deleteAttachment(a.id).catch(() => undefined)));
    onDelete(report.id);
    setDetail(null);
    notify('报告已删除');
  };

  const parsePreview = parseInfo ? (
    <Note
      tone={
        parseInfo.startsWith('识别到') || parseInfo.startsWith('识别为') || parseInfo.startsWith('已从')
          ? 'info'
          : 'warn'
      }
    >
      {parseInfo}
    </Note>
  ) : null;
  const isExisting = editing ? reports.some((r) => r.id === editing.id) : false;
  const hasItems =
    !!editing?.items.some((i) => i.code && i.value !== '') || studyHasContent(editing?.study);

  const previousFor = (report: ExamReport): ExamReport | null =>
    sorted.find(
      (r) =>
        r.id !== report.id &&
        r.items.length > 0 &&
        (r.date < report.date || (r.date === report.date && r.createdAt < report.createdAt)),
    ) ?? null;

  const goPaste = () => {
    setMode('parse');
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Health Records</div>
          <h1 className="page-title">报告与检查</h1>
          <div className="page-sub">
            体检化验报告自动识别机构与指标；CT、MRI、超声、内镜等检查会提取所见与结论，按部位逐年对照。
          </div>
        </div>
        <div className="head-actions">
          <span className="tip-wrap">
            <Button variant="outline" icon="trend" onClick={() => go('trends')}>
              查看趋势
            </Button>
            <span className="tip-bubble tip-bubble-left" role="tooltip">
              查看历史数据的变化趋势和图表
            </span>
          </span>
          <span className="tip-wrap">
            <Button
              variant="outline"
              icon="camera"
              onClick={() => deviceRef.current?.click()}
              disabled={deviceBusy}
            >
              {deviceBusy ? '识别中…' : '拍照读数'}
            </Button>
            <span className="tip-bubble" role="tooltip">
              拍摄血压计测量照片、身高体重秤测量数据照片，由服务器读取屏幕上的收缩压、舒张压、心率、身高、体重与
              BMI，并提取照片中的测量时间；需联网并登录账号，识别结果人工确认后才会填入。
            </span>
          </span>
          <span className="tip-wrap">
            <Button variant="primary" icon="file" onClick={openNew}>
              录入报告
            </Button>
            <span className="tip-bubble" role="tooltip">
              录入各种体检报告和检验检查报告
            </span>
          </span>
        </div>
        <input
          ref={deviceRef}
          type="file"
          hidden
          accept="image/*"
          onChange={(e) => {
            void handleReadingPhoto(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <Note>
        报告附件始终只保存在本机浏览器（IndexedDB），不会上传到任何服务器；
        {syncSupported()
          ? '登录账号后仅指标数值、检查摘要会加密同步，原图和 PDF 不同步。'
          : '识别出的指标与检查摘要也只保存在本机。'}
        录入指标时请以报告原文为准，系统会自动换算部分单位并给出参考范围。
      </Note>

      {backfill.progress && (
        <Note tone="info">
          正在本机重新识别历史报告：{backfill.progress.done}/{backfill.progress.total || '…'}
          {backfill.progress.label ? ` · ${dateShort(backfill.progress.label)}` : ''}。附件不会上传，完成后请核对数值。
        </Note>
      )}
      {!backfill.progress && backfill.summary && <Note tone="info">{backfill.summary}</Note>}

      {sorted.length === 0 ? (
        <Card>
          <EmptyState
            icon="file"
            title="还没有报告"
            desc="体检化验报告会自动识别指标；CT、MRI、超声、内镜报告会提取所见与结论，并按部位逐年对照。"
            action={
              <div className="row" style={{ justifyContent: 'center', marginTop: 4 }}>
                <Button variant="primary" icon="plus" onClick={openNew}>
                  录入第一份报告
                </Button>
                <Button variant="outline" icon="user" onClick={() => go('profile')}>
                  先完善档案
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="row-between wrap">
            <div className="row wrap" style={{ gap: 6 }}>
              {FILTERS.map((f) => {
                const count =
                  f.key === 'all'
                    ? sorted.length
                    : f.key === 'study'
                      ? sorted.filter(inStudyGroup).length
                      : sorted.filter((r) => !inStudyGroup(r)).length;
                return (
                  <button
                    key={f.key}
                    type="button"
                    className={cn('chip', filter === f.key && 'active')}
                    onClick={() => setFilter(f.key)}
                  >
                    {f.label} {count}
                  </button>
                );
              })}
            </div>
            <div className="tiny muted">
              共 {sorted.length} 份 · 最近一次 {dateShort(sorted[0].date)}
            </div>
          </div>

          {visible.length === 0 ? (
            <Note>这个分类下还没有报告。切换到「全部」查看已归档的内容。</Note>
          ) : (
            <div className="report-grid">
              {visible.map((report) => {
                const abnormal = reportAbnormal(report);
                const study = isStudyReport(report) ? report.study : undefined;
                if (study) {
                  const prev = previousStudy(report, reports);
                  const studyAnalysis = analyzeStudy(report, prev);
                  return (
                    <button
                      key={report.id}
                      type="button"
                      className="report-card report-card-study"
                      onClick={() => setDetail(report)}
                      style={{ textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit' }}
                    >
                      <div className="row-between">
                        <span className="report-date">{dateShort(report.date)}</span>
                        <Badge tone="brand" dot={false}>
                          {study.modality}
                        </Badge>
                      </div>
                      <div className="report-title">{study.examName || studyLabel(study)}</div>
                      <div className="report-meta">
                        {studyLabel(study)}
                        {report.institution ? ` · ${report.institution}` : ''}
                      </div>
                      <div className="study-excerpt">{study.impression || study.findings || '未填写检查结论'}</div>
                      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                        <Badge tone={studyBadgeTone(studyAnalysis.status)} dot={false}>
                          {studyAnalysis.statusLabel}
                        </Badge>
                        {prev && <span className="tiny muted">上次 {dateShort(prev.date)}</span>}
                        {report.items.length > 0 && (
                          <span className="tiny muted">{report.items.length} 项指标</span>
                        )}
                        {report.attachments.length > 0 && (
                          <span className="tiny muted">{report.attachments.length} 个附件</span>
                        )}
                      </div>
                    </button>
                  );
                }
                return (
                  <button
                    key={report.id}
                    type="button"
                    className="report-card"
                    onClick={() => setDetail(report)}
                    style={{ textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit' }}
                  >
                    <div className="row-between">
                      <span className="report-date">{dateShort(report.date)}</span>
                      <Badge tone="brand" dot={false}>
                        {reportTypeLabel(report)}
                      </Badge>
                    </div>
                    <div className="report-title">{report.institution || '未填写检查机构'}</div>
                    <div className="report-meta">
                      {report.items.length ? `${report.items.length} 项结构化指标` : '仅归档附件'}
                      {report.attachments.length ? ` · ${report.attachments.length} 个附件` : ''}
                    </div>
                    <div className="report-stats">
                      <div className="report-stat">
                        <strong>{report.items.length}</strong>指标
                      </div>
                      <div className="report-stat">
                        <strong className={abnormal.length ? 'bad' : ''}>{abnormal.length}</strong>超出范围
                      </div>
                      <div className="report-stat">
                        <strong>{report.attachments.length}</strong>附件
                      </div>
                    </div>
                    {abnormal.length > 0 && (
                      <div className="chips" style={{ marginTop: 10 }}>
                        {abnormal.slice(0, 4).map((i) => (
                          <span className="chip" key={i.code}>
                            {INDICATOR_MAP[i.code]?.short ?? i.name} {formatValue(INDICATOR_MAP[i.code], i.value)}
                          </span>
                        ))}
                        {abnormal.length > 4 && <span className="chip">+{abnormal.length - 4}</span>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {comparableGroups.length > 0 && (
            <div>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 650 }}>历年检查对照</div>
                <span className="tiny muted">同一检查类型 + 部位自动配对</span>
              </div>
              <div className="study-compare-grid">
                {comparableGroups.map((group) => {
                  const latest = group.latest;
                  const prev = previousStudy(latest, reports);
                  const studyAnalysis = analyzeStudy(latest, prev);
                  return (
                    <button
                      key={group.key}
                      type="button"
                      className="study-compare-card"
                      onClick={() => setDetail(latest)}
                    >
                      <div className="row-between">
                        <span className="report-date">{dateShort(latest.date)}</span>
                        <Badge tone={studyBadgeTone(studyAnalysis.status)} dot={false}>
                          {studyAnalysis.statusLabel}
                        </Badge>
                      </div>
                      <div className="report-title">{group.label}</div>
                      <div className="study-excerpt">{studyAnalysis.comparisonSummary}</div>
                      <div className="study-timeline-inline">
                        {group.reports.map((r) => (
                          <span key={r.id} className={cn('study-dot', r.id === latest.id && 'current')}>
                            {dateShort(r.date)}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      <div className="tiny muted">
        指标异常只代表本次检测超出参考范围，可能与饮食、睡眠、运动、感染等因素有关，不等于疾病诊断。
      </div>

      {/* 报告详情 */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? (detail.type === '化验' ? reportTypeLabel(detail) : `${detail.type}报告`) : '报告详情'}
        sub={detail ? `${dateCN(detail.date)}${detail.institution ? ` · ${detail.institution}` : ''}` : undefined}
        size="wide"
        footer={
          detail ? (
            <>
              <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(detail)}>
                删除报告
              </Button>
              <Button variant="primary" icon="edit" onClick={() => openEdit(detail)}>
                编辑报告
              </Button>
            </>
          ) : undefined
        }
      >
        {detail && (
          <ReportDetail
            report={detail}
            reports={reports}
            gender={gender}
            profile={profile}
            previous={previousFor(detail)}
            onRecognize={() => void recognizeAttachments(detail)}
            onEdit={() => openEdit(detail)}
            onFixUrine={() => fixAsUrineReport(detail)}
          />
        )}
      </Modal>

      {/* 报告编辑 */}
      <Modal
        open={!!editing}
        onClose={closeEditor}
        title={isExisting ? '编辑报告' : '录入报告'}
        sub="体检指标用于评分、趋势与风险评估；CT、MRI、超声、内镜等检查报告会按检查类型和部位归档，用于前后对照。PDF、扫描件和照片均可自动识别"
        size="xwide"
        footer={
          <>
            <span className="tiny muted" style={{ marginRight: 'auto' }}>
              {pdfBusy
                ? '正在本机识别…'
                : `${editing?.items.filter((i) => i.code && i.value !== '').length ?? 0} 项指标${
                    studyHasContent(editing?.study) ? ` · ${editing?.study?.modality}检查摘要` : ''
                  }`}
            </span>
            <Button variant="ghost" onClick={closeEditor}>
              取消
            </Button>
            <Button variant="primary" icon="save" onClick={save} disabled={pdfBusy}>
              保存报告
            </Button>
          </>
        }
      >
        {editing && (
          <div className="stack">
            <div className="form-grid">
              <Field label="报告日期" required htmlFor="report-date">
                <input
                  id="report-date"
                  className="input"
                  type="date"
                  value={editing.date}
                  onChange={(e) => patchDraft({ date: e.target.value })}
                />
              </Field>
              <Field label="报告类型">
                <select
                  className="select"
                  value={editing.type}
                  onChange={(e) => {
                    const type = e.target.value as ExamReport['type'];
                    if (type === '化验') {
                      const items = editing.items.filter((i) => i.code && i.value !== '');
                      patchDraft({
                        type,
                        category: editing.category || classifyLabCategory(items) || '其他',
                      });
                    } else if (type === '身高体重' || type === '血压测量') {
                      // 测量类报告自动带出对应指标行，已有同项不会重复添加
                      const codes = type === '身高体重' ? ['height', 'weight', 'bmi'] : ['sbp', 'dbp', 'hr'];
                      setMode('manual');
                      setEditing((d) => {
                        if (!d) return d;
                        const missing = codes.filter((code) => !d.items.some((i) => i.code === code));
                        const base = {
                          ...d,
                          type,
                          category: undefined,
                          items: d.items.filter((i) => i.code || i.value !== ''),
                        };
                        if (!missing.length) return base;
                        return {
                          ...base,
                          items: [
                            ...base.items,
                            ...missing.map((code) => makeDraftItem(INDICATOR_MAP[code], gender)),
                          ],
                        };
                      });
                    } else if (
                      type === 'MRI' ||
                      type === 'CT' ||
                      type === '胸片（DR）' ||
                      type === '内镜' ||
                      type === '心电图'
                    ) {
                      // 选具体检查类型时同步「检查报告」里的检查方式，避免两处不一致
                      const modality: StudyModality = type === '胸片（DR）' ? 'X线' : type;
                      patchDraft({
                        type,
                        category: undefined,
                        study: { ...(editing.study ?? blankStudy()), modality },
                      });
                    } else {
                      patchDraft({ type, category: undefined });
                    }
                  }}
                >
                  {REPORT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t === '化验' ? '化验（检验报告）' : t}
                    </option>
                  ))}
                </select>
              </Field>
              {editing.type === '化验' && (
                <Field label="检验类别" hint="用于列表和详情展示，例如「检验报告-肿瘤标志物」">
                  <select
                    className="select"
                    value={editing.category || '其他'}
                    onChange={(e) => patchDraft({ category: e.target.value })}
                  >
                    {LAB_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field
                label="体检机构"
                htmlFor="report-inst"
                className="full"
                hint="上传 PDF、扫描件/照片或粘贴报告文字后，会自动识别报告抬头中的机构名称并填入"
              >
                <input
                  id="report-inst"
                  className="input"
                  value={editing.institution}
                  placeholder="如：市第一人民医院健康管理中心"
                  onChange={(e) => patchDraft({ institution: e.target.value })}
                />
              </Field>
            </div>

            {recog && (
              <RecognitionPanel
                recog={recog}
                onPaste={goPaste}
                onManual={() => {
                  setMode('manual');
                  addBlankItem();
                }}
              />
            )}

            <div ref={tabsRef}>
              <Tabs
                items={[
                  { key: 'manual', label: `指标录入${editing.items.length ? `（${editing.items.length}）` : ''}` },
                  {
                    key: 'study',
                    label: editing.study ? `检查报告（${editing.study.modality}）` : '检查报告',
                  },
                  { key: 'parse', label: '粘贴文字识别' },
                ]}
                value={mode}
                onChange={changeMode}
              />

              {parsePreview}

              {mode === 'manual' ? (
                <div style={{ marginTop: 14 }}>
                  <div className="row-between wrap" style={{ marginBottom: 9 }}>
                    <div className="card-sub" style={{ margin: 0 }}>
                      选择指标并填写结果，参考范围已按性别自动带出，可按报告原文调整。
                    </div>
                    <Button variant="soft" size="sm" icon="plus" onClick={addBlankItem}>
                      添加指标
                    </Button>
                  </div>

                  {editing.items.length > 0 && (
                    <div className="item-editor-head item-editor" style={{ marginBottom: 4 }}>
                      <span>指标</span>
                      <span>结果</span>
                      <span>单位</span>
                      <span>参考下限</span>
                      <span>参考上限</span>
                      <span />
                    </div>
                  )}

                  <div className="stack-sm">
                    {editing.items.map((item, index) => (
                      <div className="item-editor" key={`${item.code || 'new'}-${index}`}>
                        <select className="select" value={item.code} onChange={(e) => changeCode(index, e.target.value)}>
                          <option value="">选择指标…</option>
                          {SELECT_GROUPS.map(([group, defs]) => (
                            <optgroup label={group} key={group}>
                              {defs.map((def) => (
                                <option key={def.code} value={def.code}>
                                  {def.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        <input
                          className="input"
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={item.value === '' ? '' : item.value}
                          placeholder="数值"
                          aria-label={`${item.name || '指标'}结果`}
                          onChange={(e) =>
                            patchItem(index, { value: e.target.value === '' ? '' : Number(e.target.value) })
                          }
                        />
                        <input
                          className="input"
                          value={item.unit}
                          placeholder="单位"
                          aria-label="单位"
                          onChange={(e) => patchItem(index, { unit: e.target.value })}
                        />
                        <input
                          className="input"
                          type="number"
                          step="any"
                          value={item.refLow ?? ''}
                          placeholder="下限"
                          aria-label="参考下限"
                          onChange={(e) =>
                            patchItem(index, { refLow: e.target.value === '' ? undefined : Number(e.target.value) })
                          }
                        />
                        <input
                          className="input"
                          type="number"
                          step="any"
                          value={item.refHigh ?? ''}
                          placeholder="上限"
                          aria-label="参考上限"
                          onChange={(e) =>
                            patchItem(index, { refHigh: e.target.value === '' ? undefined : Number(e.target.value) })
                          }
                        />
                        <IconButton icon="trash" label="删除该指标" onClick={() => removeItem(index)} />
                      </div>
                    ))}
                  </div>

                  {editing.items.length === 0 && (
                    <div className="upload-zone" style={{ marginTop: 4 }}>
                      <Icon name="flask" />
                      <div className="title">还没有指标</div>
                      <div className="desc">点击「添加指标」逐项录入，或切换到「粘贴文字识别」批量导入。</div>
                    </div>
                  )}

                  <div style={{ marginTop: 14 }}>
                    <div className="tiny muted" style={{ marginBottom: 6 }}>
                      快速添加常用指标
                    </div>
                    <div className="chips">
                      {QUICK_CODES.filter((code) => !editing.items.some((i) => i.code === code)).map((code) => (
                        <button type="button" className="chip" key={code} onClick={() => addCode(code)}>
                          <Icon name="plus" size={11} />
                          {INDICATOR_MAP[code]?.short}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : mode === 'study' ? (
                <div style={{ marginTop: 14 }}>
                  <div className="card-sub" style={{ marginBottom: 10 }}>
                    用于 CT、MRI、超声、内镜、X 线等没有数值指标的检查。填写检查部位、所见和结论后，系统会按「检查类型 + 部位」与历史检查自动对照。
                  </div>
                  <div className="form-grid">
                    <Field label="检查类型" required>
                      <select
                        className="select"
                        value={editing.study?.modality ?? '超声'}
                        onChange={(e) => changeModality(e.target.value as StudyInfo['modality'])}
                      >
                        {STUDY_MODALITIES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="检查部位" hint="同类检查会按部位配对，例如「甲状腺」的历年彩超">
                      <input
                        className="input"
                        list="study-body-parts"
                        value={editing.study?.bodyPart ?? ''}
                        placeholder="如：甲状腺、胸部、胃、结肠"
                        onChange={(e) => patchStudy({ bodyPart: e.target.value })}
                      />
                      <datalist id="study-body-parts">
                        {STUDY_BODY_PARTS.map((p) => (
                          <option key={p} value={p} />
                        ))}
                      </datalist>
                    </Field>
                    <Field label="检查名称" className="full" hint="如：甲状腺彩超、胸部 CT 平扫、胃镜">
                      <input
                        className="input"
                        value={editing.study?.examName ?? ''}
                        placeholder="如：甲状腺彩超"
                        onChange={(e) => patchStudy({ examName: e.target.value })}
                      />
                    </Field>
                    <Field
                      label="检查所见 / 影像表现"
                      className="full"
                      hint="可直接粘贴报告原文，系统会保留文字用于逐年对照"
                    >
                      <textarea
                        className="textarea"
                        rows={4}
                        value={editing.study?.findings ?? ''}
                        placeholder="如：甲状腺右叶见一低回声结节，大小约 6×4 mm，边界清，形态规则，未见明显血流信号。"
                        onChange={(e) => patchStudy({ findings: e.target.value })}
                      />
                    </Field>
                    <Field label="检查结论 / 诊断意见" className="full" required>
                      <textarea
                        className="textarea"
                        rows={3}
                        value={editing.study?.impression ?? ''}
                        placeholder="如：甲状腺右叶结节（TI-RADS 3 类），建议 6 个月后复查。"
                        onChange={(e) => patchStudy({ impression: e.target.value })}
                      />
                    </Field>
                    <Field label="与既往检查的对比描述" className="full" hint="选填；报告原文里如有「较前次…」可粘贴到这里">
                      <textarea
                        className="textarea"
                        rows={2}
                        value={editing.study?.comparison ?? ''}
                        placeholder="如：与 2024-05-12 片比较，结节大小相仿。"
                        onChange={(e) => patchStudy({ comparison: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="hint" style={{ marginTop: 8 }}>
                    保存后可在报告详情查看检查解读、关键发现和历年对照；结论仍以原始报告和医生意见为准。
                  </div>
                </div>
              ) : (
                <div style={{ marginTop: 14 }}>
                  <div className="card-sub" style={{ marginBottom: 8 }}>
                    把体检报告文字复制粘贴到下方，系统会自动识别体检机构、报告日期、指标名称、数值、单位与参考范围；CT、MRI、超声、内镜等检查报告会提取检查所见与结论。身高、体重、腰围、血压等体格数据可直接按报告原文写入。
                  </div>
                  <textarea
                    className="textarea"
                    rows={8}
                    value={parseText}
                    placeholder={
                      '示例：\n体检机构：杭州市第一人民医院健康管理中心\n体检日期：2025-03-18\n身高 175 cm 体重 78 kg 腰围 90 cm\n血压 132/86 mmHg\n空腹血糖 5.8 mmol/L 3.9-6.1\n低密度脂蛋白 3.62 mmol/L 1.5-3.4\n血尿酸 486 μmol/L 208-428'
                    }
                    onChange={(e) => setParseText(e.target.value)}
                  />
                  <div className="row" style={{ marginTop: 8 }}>
                    <Button variant="soft" icon="flask" onClick={doParse}>
                      识别指标
                    </Button>
                    <Button variant="ghost" onClick={() => setParseText('')}>
                      清空
                    </Button>
                  </div>
                  <div className="hint" style={{ marginTop: 8 }}>
                    识别结果会与已录入指标合并，同一指标以新识别的数值为准。保存前请核对单位与参考范围。
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 650 }}>原始报告附件</div>
                <span className="tiny muted">保存在本机，不上传</span>
              </div>
              {!pdfBusy && !parseInfo && !recog && editing.attachments.length > 0 && !hasItems && (
                <div style={{ marginBottom: 10 }}>
                  <Note tone="info">
                    <div>
                      附件已保存，但还没有识别出指标。可以重新在本机识别附件（PDF、扫描件、照片均可，文件不上传），或粘贴报告文字、手动录入。
                    </div>
                    <div className="row" style={{ marginTop: 8, gap: 6 }}>
                      <Button variant="soft" size="sm" icon="flask" onClick={() => void recognizeDraftAttachments()}>
                        重新识别附件
                      </Button>
                      <Button variant="ghost" size="sm" icon="edit" onClick={goPaste}>
                        粘贴文字识别
                      </Button>
                      <Button variant="ghost" size="sm" icon="plus" onClick={addBlankItem}>
                        手动添加指标
                      </Button>
                    </div>
                  </Note>
                </div>
              )}
              <div
                className="upload-zone"
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
                }}
              >
                <Icon name="upload" />
                <div className="title">点击上传报告照片或 PDF</div>
                <div className="desc">PDF 文字层与本机 OCR 双通道识别；扫描件、拍照同样可以自动识别指标</div>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <Button variant="outline" size="sm" icon="camera" onClick={() => cameraRef.current?.click()}>
                  拍照 / 扫描
                </Button>
                <Button variant="ghost" size="sm" icon="image" onClick={() => fileRef.current?.click()}>
                  选择文件
                </Button>
                {editing.attachments.length > 0 && (
                  <span className="tiny muted">
                    已添加 {editing.attachments.length} 个 ·{' '}
                    {formatBytes(editing.attachments.reduce((s, a) => s + a.size, 0))}
                  </span>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                hidden
                multiple
                accept="image/*,.pdf,application/pdf"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={cameraRef}
                type="file"
                hidden
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              {editing.attachments.length > 0 && (
                <div className="attach-grid" style={{ marginTop: 10 }}>
                  {editing.attachments.map((meta) => (
                    <AttachmentThumb key={meta.id} meta={meta} onRemove={() => removeAttachment(meta.id)} />
                  ))}
                </div>
              )}
            </div>

            <Field label="备注" htmlFor="report-notes" hint="可记录医生建议、复查安排或报告中的其他信息">
              <textarea
                id="report-notes"
                className="textarea"
                rows={2}
                value={editing.notes}
                placeholder="选填"
                onChange={(e) => patchDraft({ notes: e.target.value })}
              />
            </Field>
          </div>
        )}
      </Modal>

      {/* 拍照读数：识别中提示 */}
      <Modal
        open={deviceBusy}
        onClose={() => undefined}
        title="正在识别测量读数"
        sub="照片会上传到你自己的服务器读取屏幕，仅用于本次识别、不保存原图"
      >
        <div className="hint">
          {deviceProgress || '正在读取屏幕，通常几秒内完成。请保持页面打开。'}
        </div>
      </Modal>

      {/* 拍照读数：人工确认后才写入 */}
      <Modal
        open={!!reading}
        onClose={closeReading}
        title="确认测量读数"
        sub="由服务器视觉模型读取屏幕，照片仅用于本次识别、不保存原图。请逐项核对后再填入报告"
        footer={
          <>
            <Button variant="ghost" onClick={closeReading}>
              取消
            </Button>
            <Button variant="primary" icon="check" onClick={applyReading}>
              确认填入
            </Button>
          </>
        }
      >
        {reading && (
          <div className="stack">
            <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
              <img
                src={reading.preview}
                alt="测量照片"
                style={{ width: 140, borderRadius: 12, border: '1px solid var(--line)' }}
              />
              <div style={{ flex: 1 }}>
                <div className="tiny muted">照片原图（仅保存在本机）</div>
                <div className="hint" style={{ marginTop: 6 }}>
                  {reading.rows.length
                    ? '已识别到以下读数，可直接修改数值，或取消勾选不需要的项目。'
                    : '没有识别到读数，可在下方手动填写。'}
                </div>
              </div>
            </div>

            <Field label="测量时间" htmlFor="reading-time" hint="自动取自照片上的时间或拍摄时间，可修改">
              <input
                id="reading-time"
                className="input"
                type="datetime-local"
                value={reading.time}
                onChange={(e) => setReading((r) => (r ? { ...r, time: e.target.value } : r))}
              />
            </Field>

            <div className="stack" style={{ gap: 8 }}>
              {reading.rows.map((row, i) => (
                <div key={`${row.code}-${i}`} className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={row.include}
                    onChange={(e) => patchReadingRow(i, { include: e.target.checked })}
                    aria-label={`采用${row.name}`}
                  />
                  <div style={{ width: 78, fontSize: 13, fontWeight: 650 }}>{row.name}</div>
                  <input
                    className="input"
                    type="number"
                    step="0.1"
                    value={row.value}
                    onChange={(e) =>
                      patchReadingRow(i, { value: e.target.value === '' ? '' : Number(e.target.value) })
                    }
                    style={{ width: 104 }}
                    aria-label={`${row.name}数值`}
                  />
                  <span className="tiny muted">{row.unit}</span>
                  {row.refLow !== undefined && row.refHigh !== undefined && (
                    <span className="tiny muted">
                      参考 {row.refLow}–{row.refHigh}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {READING_CODES.some((c) => !reading.rows.some((r) => r.code === c)) && (
              <Field label="补录遗漏项" htmlFor="reading-add" hint="照片没识别到的指标可以手动补一项">
                <select
                  id="reading-add"
                  className="select"
                  value=""
                  onChange={(e) => addReadingRow(e.target.value)}
                >
                  <option value="">选择要补录的指标…</option>
                  {READING_CODES.filter((c) => !reading.rows.some((r) => r.code === c)).map((c) => (
                    <option key={c} value={c}>
                      {INDICATOR_MAP[c]?.name ?? c}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <details open={reading.rows.length === 0}>
              <summary className="tiny muted" style={{ cursor: 'pointer' }}>
                查看识别原文
              </summary>
              <pre className="tiny" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>
                {reading.raw || '（无文字）'}
              </pre>
            </details>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (confirmDelete) void removeReport(confirmDelete);
        }}
        title="删除这份报告？"
        desc={
          <>
            将删除 {confirmDelete ? dateShort(confirmDelete.date) : ''} 的报告及其 {confirmDelete?.attachments.length ?? 0}{' '}
            个附件，删除后无法恢复。健康评分与趋势会随之重新计算。
          </>
        }
      />
    </div>
  );
}

function ReportDetail({
  report,
  reports,
  gender,
  profile,
  previous,
  onRecognize,
  onEdit,
  onFixUrine,
}: {
  report: ExamReport;
  reports: ExamReport[];
  gender: Gender;
  profile: Profile | null;
  previous: ExamReport | null;
  onRecognize: () => void;
  onEdit: () => void;
  onFixUrine: () => void;
}) {
  // 体重指数以同一份报告内的身高、体重为准，而不是沿用档案或历史值
  const view = useMemo(() => recomputeReportBmi(report), [report]);
  const abnormal = reportAbnormal(view);
  const analysis = useMemo(
    () => analyzeReport(view, previous, profile, gender),
    [view, previous, profile, gender],
  );
  const study = isStudyReport(report) ? report.study : undefined;
  const studyPrev = useMemo(() => previousStudy(report, reports), [report, reports]);
  const studyAnalysis = useMemo(
    () => (study ? analyzeStudy(report, studyPrev) : null),
    [report, study, studyPrev],
  );
  const timeline = useMemo(() => studyTimeline(report, reports), [report, reports]);
  const [copied, setCopied] = useState(false);
  const groups = CATEGORY_ORDER.map((cat: IndicatorCategory) => ({
    cat,
    items: view.items.filter((i) => (INDICATOR_MAP[i.code]?.category ?? 'other') === cat),
  })).filter((g) => g.items.length > 0);
  const hasPdf = report.attachments.some(
    (a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name),
  );
  // 旧版本把尿糖读成血糖、又被尿检项目带成「综合检验」时，给用户一个确认入口
  const suspectUrine =
    report.type === '化验' &&
    report.category === '综合检验' &&
    report.items.length === 1 &&
    report.items[0].code === 'fpg';

  const copyAnalysis = async () => {
    const content = analysisToText(view, analysis);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const area = document.createElement('textarea');
      area.value = content;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div className="stack">
      <div className="grid-4">
        {study ? (
          <>
            <StatTile label="检查类型" value={study.modality} />
            <StatTile label="关键发现" value={study.keyFindings?.length ?? 0} />
            <StatTile label="同类检查" value={timeline.length} />
            <StatTile label="原始附件" value={report.attachments.length} />
          </>
        ) : (
          <>
            <StatTile label="结构化指标" value={report.items.length} />
            <StatTile label="超出参考范围" value={abnormal.length} />
            <StatTile label="原始附件" value={report.attachments.length} />
            <StatTile
              label="体检报告时间"
              value={dateShort(report.date)}
              foot={
                report.category
                  ? `${report.category} · 录入 ${dateShort(report.createdAt)}`
                  : `录入于 ${dateShort(report.createdAt)}`
              }
            />
          </>
        )}
      </div>

      {suspectUrine && (
        <Note tone="warn">
          <div>
            这份报告只识别出一项血糖指标，可能是尿液分析单：尿糖被读成了空腹血糖，尿检项目又让类别落到了「综合检验」。如果确认是尿常规，可以一键修正。
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <Button variant="soft" size="sm" icon="flask" onClick={onFixUrine}>
              按尿常规修正
            </Button>
          </div>
        </Note>
      )}

      {study && studyAnalysis && (
        <StudyDetail report={report} previous={studyPrev} timeline={timeline} analysis={studyAnalysis} />
      )}

      {!analysis.hasData ? (
        study ? null : (
          <Note tone="warn">
            <div>
              {report.type === '化验' && report.category
                ? `这份报告已按「检验报告-${report.category}」归档。${report.category}的结果多为阴性/阳性描述，暂不纳入趋势数值；可补充原始附件或备注，方便日后查阅。`
                : '这份报告只归档了附件，还没有结构化指标或检查结论。识别附件后，指标会写入下方表格，检查报告则会提取所见与结论用于逐年对照。'}
            </div>
            <div className="row" style={{ marginTop: 8, gap: 6 }}>
              {report.attachments.length > 0 && (
                <Button variant="soft" size="sm" icon="flask" onClick={onRecognize}>
                  识别附件中的指标
                </Button>
              )}
              <Button variant="ghost" size="sm" icon="edit" onClick={onEdit}>
                手动编辑报告
              </Button>
            </div>
          </Note>
        )
      ) : (
        <Card className="analysis-card">
          <CardHead
            icon="spark"
            title="智能解读"
            sub={analysis.coverageNote}
            actions={
              <>
                <Badge tone="brand" dot={false}>
                  本机离线分析
                </Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={copied ? 'check' : 'file'}
                  onClick={() => void copyAnalysis()}
                >
                  {copied ? '已复制' : '复制解读'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  icon="download"
                  onClick={() => {
                    analysisPrintWindow(view, analysis, gender, previous);
                  }}
                  title="生成 PDF 格式的解读报告"
                >
                  解读报告
                </Button>
              </>
            }
          />
          <div className="card-pad stack-sm">
            <div className={cn('analysis-headline', analysis.abnormalCount ? 'warn' : 'good')}>
              <Icon name={analysis.abnormalCount ? 'alert' : 'check'} size={16} />
              <span>{analysis.headline}</span>
            </div>
            <div className="analysis-summary">{analysis.summary}</div>

            {analysis.findings.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">异常指标逐项解读</div>
                <div className="stack-sm">
                  {analysis.findings.map((f) => {
                    const def = INDICATOR_MAP[f.code];
                    // 计算超出参考边界的百分比
                    let pct: number | null = null;
                    if (f.status === 'high' && f.refHigh !== undefined && f.refHigh > 0) {
                      pct = ((f.value - f.refHigh) / f.refHigh) * 100;
                    } else if (f.status === 'low' && f.refLow !== undefined && f.refLow > 0) {
                      pct = ((f.refLow - f.value) / f.refLow) * 100;
                    }
                    return (
                      <div className={cn('finding', `finding-${f.level}`)} key={f.code}>
                        <div className="finding-top">
                          <span className="finding-name">{f.name}</span>
                          <span className="finding-value tnum">
                            {formatValue(def, f.value)}
                            {f.unit && <span className="tiny muted"> {f.unit}</span>}
                          </span>
                          <Badge tone={f.status === 'high' ? 'bad' : 'warn'}>
                            {f.status === 'high' ? '偏高' : '偏低'}
                          </Badge>
                          {pct !== null && (
                            <span
                              className={cn(
                                'finding-excess',
                                f.status === 'high' ? 'excess-high' : 'excess-low',
                              )}
                            >
                              <Icon name={f.status === 'high' ? 'arrow-up' : 'arrow-down'} size={12} />
                              {pct.toFixed(1)}%
                            </span>
                          )}
                          {f.level === 'attention' && <Badge tone="serious">重点关注</Badge>}
                          <span className="finding-ref tiny muted">参考 {f.ref}</span>
                        </div>
                        <div className="finding-meaning">{f.meaning}</div>
                        <div className="finding-grid">
                          <div>
                            <div className="finding-label">可能相关</div>
                            <ul className="finding-list">
                              {f.causes.map((c) => (
                                <li key={c}>{c}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="finding-label">可以怎么做</div>
                            <ul className="finding-list">
                              {f.actions.map((a) => (
                                <li key={a}>{a}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {analysis.watch.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">临界提醒</div>
                <div className="chips">
                  {analysis.watch.map((w) => (
                    <span className="chip" key={w.code}>
                      {w.short} {formatValue(INDICATOR_MAP[w.code], w.value)} {w.unit} · {w.note}
                    </span>
                  ))}
                </div>
                <div className="tiny muted" style={{ marginTop: 6 }}>
                  仍在参考范围内，但已接近边界，适合提前调整生活方式。
                </div>
              </div>
            )}

            {analysis.patterns.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">组合提示</div>
                <div className="stack-sm">
                  {analysis.patterns.map((p) => (
                    <div className={cn('pattern', `pattern-${p.level}`)} key={p.key}>
                      <div className="pattern-top">
                        <span className="pattern-title">{p.title}</span>
                        {p.level === 'attention' && <Badge tone="serious">重点关注</Badge>}
                      </div>
                      <div className="pattern-summary">{p.summary}</div>
                      <div className="pattern-advice">
                        <Icon name="target" size={13} />
                        <span>{p.advice}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {analysis.comparison.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">
                  与上次报告对比（{dateShort(analysis.comparisonDate)}）
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>指标</th>
                        <th className="right">上次</th>
                        <th className="right">本次</th>
                        <th>变化</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.comparison.map((c) => {
                        const def = INDICATOR_MAP[c.code];
                        const tone =
                          c.tag === 'new' || c.tag === 'worse'
                            ? 'bad'
                            : c.tag === 'back' || c.tag === 'better'
                              ? 'good'
                              : 'neutral';
                        return (
                          <tr key={c.code}>
                            <td>{c.name}</td>
                            <td className="right tnum tiny muted">{formatValue(def, c.previous)}</td>
                            <td className="right tnum" style={{ fontWeight: 620 }}>
                              {formatValue(def, c.current)}
                              <span className="tiny muted"> {c.unit}</span>
                            </td>
                            <td>
                              <Badge tone={tone} dot={false}>
                                {c.note}
                              </Badge>
                              <span className="tiny muted" style={{ marginLeft: 6 }}>
                                {c.delta > 0 ? '+' : ''}
                                {formatValue(def, c.delta)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {analysis.lifestyle.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">生活方式提示</div>
                <ul className="analysis-list">
                  {analysis.lifestyle.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            {analysis.followUps.length > 0 && (
              <div className="analysis-block">
                <div className="analysis-block-title">建议复查与就医</div>
                <ol className="analysis-list analysis-ordered">
                  {analysis.followUps.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ol>
              </div>
            )}

            <div className="analysis-disclaimer">
              <Icon name="info" />
              <div>
                <strong>关于“多模态 AI”</strong>
                ：扫描件/照片会先在本机离线 OCR 提取文字与指标；以上解读由本机规则引擎根据指标、参考范围、历史报告和健康档案生成，不是模型逐页读图，也不构成医学诊断。如需多模态 AI 逐页阅读原报告，可在对话中把 PDF 或照片发给 AI 助手。
              </div>
            </div>
          </div>
        </Card>
      )}

      {groups.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>指标</th>
                <th className="right">结果</th>
                <th>参考范围</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <Fragment key={group.cat}>
                  <tr className="group-row">
                    <td colSpan={4} style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 650, background: 'var(--surface-2)' }}>
                      {CATEGORY_LABELS[group.cat]}
                    </td>
                  </tr>
                  {group.items.map((item) => {
                    const def = INDICATOR_MAP[item.code];
                    const status = itemStatus(item);
                    const fallback = def?.ref(gender);
                    const refLow = item.refLow ?? fallback?.low;
                    const refHigh = item.refHigh ?? fallback?.high;
                    // 计算超出参考边界的百分比
                    let pct: number | null = null;
                    if (status === 'high' && refHigh !== undefined && refHigh > 0) {
                      pct = ((item.value - refHigh) / refHigh) * 100;
                    } else if (status === 'low' && refLow !== undefined && refLow > 0) {
                      pct = ((refLow - item.value) / refLow) * 100;
                    }
                    return (
                      <tr key={item.code}>
                        <td>{def?.name ?? item.name}</td>
                        <td className="right tnum" style={{ fontWeight: 620 }}>
                          {formatValue(def, item.value)}
                          {item.unit && <span className="tiny muted"> {item.unit}</span>}
                        </td>
                        <td className="tiny muted">
                          {rangeText(refLow, refHigh)}
                        </td>
                        <td>
                          <Badge tone={statusTone(status)}>{statusLabel(status)}</Badge>
                          {pct !== null && (
                            <span
                              className={cn(
                                'finding-excess',
                                status === 'high' ? 'excess-high' : 'excess-low',
                              )}
                              style={{ marginLeft: 4 }}
                            >
                              <Icon name={status === 'high' ? 'arrow-up' : 'arrow-down'} size={11} />
                              {pct.toFixed(1)}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {report.attachments.length > 0 && (
        <div>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 650 }}>原始报告</div>
            {hasPdf && (
              <Button variant="ghost" size="sm" icon="flask" onClick={onRecognize}>
                重新识别附件
              </Button>
            )}
          </div>
          <div className="attach-grid">
            {report.attachments.map((meta) => (
              <AttachmentThumb key={meta.id} meta={meta} />
            ))}
          </div>
        </div>
      )}

      {report.notes && (
        <div>
          <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 5 }}>备注</div>
          <div className="card-sub" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>
            {report.notes}
          </div>
        </div>
      )}

      <div className="tiny muted">
        参考范围来自指标库默认值，可能与具体实验室方法不同；请以报告单上标注的参考范围为准。
      </div>
    </div>
  );
}

function changeTone(trend: StudyChange['trend']): 'good' | 'warn' | 'bad' | 'neutral' {
  if (trend === 'new' || trend === 'bigger' || trend === 'changed') return trend === 'changed' ? 'warn' : 'bad';
  if (trend === 'resolved' || trend === 'smaller') return 'good';
  return 'neutral';
}

function changeText(trend: StudyChange['trend']): string {
  switch (trend) {
    case 'new':
      return '本次新发现';
    case 'resolved':
      return '本次未提及';
    case 'bigger':
      return '较前增大';
    case 'smaller':
      return '较前缩小';
    case 'stable':
      return '大小稳定';
    case 'changed':
      return '描述有变化';
    default:
      return '与上次一致';
  }
}

/** 影像/内镜报告的解读、原文摘要、年度对照和时间线。 */
function StudyDetail({
  report,
  previous,
  timeline,
  analysis,
}: {
  report: ExamReport;
  previous: ExamReport | null;
  timeline: ExamReport[];
  analysis: ReturnType<typeof analyzeStudy>;
}) {
  const study = report.study;
  const [expanded, setExpanded] = useState(false);
  if (!study) return null;

  const longText = `${study.findings}`.length > 180 || `${study.impression}`.length > 180;

  return (
    <Card className="analysis-card">
      <CardHead
        icon="eye"
        title="检查解读"
        sub={`${studyLabel(study)} · 本机规则分析，不替代医生阅片`}
        actions={
          <Badge tone={studyBadgeTone(analysis.status)} dot={false}>
            {analysis.statusLabel}
          </Badge>
        }
      />
      <div className="card-pad stack-sm">
        <div className={cn('analysis-headline', analysis.status === 'normal' ? 'good' : 'warn')}>
          <Icon
            name={analysis.status === 'normal' ? 'check' : analysis.status === 'attention' ? 'alert' : 'info'}
            size={16}
          />
          <span>{analysis.headline}</span>
        </div>
        <div className="analysis-summary">{analysis.summary}</div>

        <div className="study-meta-grid">
          <div>
            <div className="finding-label">检查名称</div>
            <div>{study.examName || '—'}</div>
          </div>
          <div>
            <div className="finding-label">检查部位</div>
            <div>{study.bodyPart || '—'}</div>
          </div>
          <div>
            <div className="finding-label">检查类型</div>
            <div>{study.modality}</div>
          </div>
          <div>
            <div className="finding-label">上次同类检查</div>
            <div>{previous ? dateShort(previous.date) : '首次记录'}</div>
          </div>
        </div>

        {study.findings && (
          <div className="analysis-block">
            <div className="analysis-block-title">检查所见 / 影像表现</div>
            <div className={cn('study-text', longText && !expanded && 'clamp')}>{study.findings}</div>
          </div>
        )}

        {study.impression && (
          <div className="analysis-block">
            <div className="analysis-block-title">检查结论 / 诊断意见</div>
            <div className={cn('study-text', longText && !expanded && 'clamp')}>{study.impression}</div>
          </div>
        )}

        {longText && (
          <button type="button" className="study-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起报告原文' : '展开完整报告原文'}
          </button>
        )}

        {study.comparison && (
          <div className="analysis-block">
            <div className="analysis-block-title">报告中的对比描述</div>
            <div className="study-text">{study.comparison}</div>
          </div>
        )}

        {analysis.changes.length > 0 && (
          <div className="analysis-block">
            <div className="analysis-block-title">
              与上次同类检查对照{previous ? `（${dateShort(previous.date)}）` : ''}
            </div>
            <div className="study-change-list">
              {analysis.changes.map((c, index) => (
                <div className="study-change" key={`${c.label}-${index}`}>
                  <Badge tone={changeTone(c.trend)} dot={false}>
                    {changeText(c.trend)}
                  </Badge>
                  <div className="study-change-main">
                    <div className="study-change-label">
                      {c.label}
                      <span className="tiny muted"> · {c.note}</span>
                    </div>
                    {(c.previousSize !== undefined || c.currentSize !== undefined) && (
                      <div className="tiny muted tnum">
                        {c.previousSize !== undefined ? `${c.previousSize} mm` : '—'}
                        {' → '}
                        {c.currentSize !== undefined ? `${c.currentSize} mm` : '—'}
                      </div>
                    )}
                    {(c.previous || c.current) && (
                      <div className="tiny muted study-change-text">
                        {c.previous && <span>上次：{c.previous}</span>}
                        {c.current && <span>本次：{c.current}</span>}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {analysis.points.length > 0 && (
          <div className="analysis-block">
            <div className="analysis-block-title">关键发现怎么理解</div>
            <div className="stack-sm">
              {analysis.points.map((p) => (
                <div className="pattern" key={p.title}>
                  <div className="pattern-top">
                    <span className="pattern-title">{p.title}</span>
                  </div>
                  <div className="pattern-summary">{p.detail}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {analysis.followUps.length > 0 && (
          <div className="analysis-block">
            <div className="analysis-block-title">复查与就医建议</div>
            <ol className="analysis-list analysis-ordered">
              {analysis.followUps.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ol>
          </div>
        )}

        {timeline.length > 1 && (
          <div className="analysis-block">
            <div className="analysis-block-title">同类检查时间线</div>
            <div className="study-timeline">
              {timeline.map((r) => (
                <div
                  key={r.id}
                  className={cn('study-timeline-item', r.id === report.id && 'current')}
                >
                  <span className="study-timeline-dot" />
                  <div>
                    <div className="study-timeline-date">{dateShort(r.date)}</div>
                    <div className="tiny muted">
                      {r.study?.impression || r.study?.findings || '未填写结论'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="analysis-disclaimer">
          <Icon name="info" />
          <div>{analysis.disclaimer}</div>
        </div>
      </div>
    </Card>
  );
}

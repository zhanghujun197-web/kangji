/**
 * 本地持久化层：浏览器里两套存储各司其职——
 * 1. localStorage：保存 AppData JSON（key 为 kangji.health.data.v1），存取快但容量小
 * 2. IndexedDB（kangji-health-files 库）：保存附件 Blob（报告图片/PDF、餐品照片），容量大
 * 另含：导入/导出 JSON 备份、同步密钥存取、uid() 生成、normalizeReports 旧数据修复。
 */
import type { AppData, AttachmentMeta, ExamReport, StoredAttachment } from '../types';
import { normalizeInstitutionName } from './parse';
import { classifyLabCategory, looksLikeLabText } from './lab';

const STORAGE_KEY = 'kangji.health.data.v1';
const DB_NAME = 'kangji-health-files';
const STORE_NAME = 'files';
const KEY_STORE = 'keys';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function emptyData(): AppData {
  const now = new Date().toISOString();
  return {
    version: 1,
    profile: null,
    reports: [],
    plan: null,
    meals: [],
    settings: { theme: 'light' },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 修复旧版本写入的数据：
 * - 去掉机构名里重复的「单位名称:」等前缀
 * - 早期版本会把肿瘤标志物等化验单误判成 CT/超声检查，这里把
 *   「检查摘要其实是化验项目行」的报告还原成检验报告
 * - 为已有化验报告补上二级类别
 */
export function normalizeReports(reports: ExamReport[]): ExamReport[] {
  return reports.map((report) => {
    let next: ExamReport = {
      ...report,
      institution: normalizeInstitutionName(report.institution),
    };

    const study = next.study;
    if (study) {
      const studyText = `${study.examName}\n${study.impression}\n${study.findings}`;
      const looksLikeLabStudy =
        looksLikeLabText(studyText) || /^\s*\d+\s+\S+/.test(study.examName);
      if (looksLikeLabStudy) {
        next = {
          ...next,
          type: '化验',
          category:
            next.category || classifyLabCategory(next.items, studyText) || '肿瘤标志物',
          study: undefined,
        };
      }
    }

    if (next.type === '化验' && !next.category) {
      next.category = classifyLabCategory(next.items) || '其他';
    }

    // 旧版本会把尿液分析单里的「葡萄糖」读成空腹血糖，并因为尿蛋白、
    // 白细胞、胆红素等词同时命中多个类别而标成「综合检验」。附件名能
    // 确认是尿液报告时，改回尿常规；如果整份报告只解析出这一个血糖值，
    // 说明它来自尿糖，直接去掉。
    const urineAttachment = next.attachments.some((a) =>
      /尿(?:液|常规|分析)|urine/i.test(a.name),
    );
    if (urineAttachment && next.type === '化验') {
      next.category = '尿常规';
      if (next.items.length > 0 && next.items.every((i) => i.code === 'fpg')) {
        next.items = [];
      }
    }

    // 没有附件名线索时，用「综合检验 + 唯一指标是血糖」兜底：
    // 真正包含血常规/肝功能的综合化验通常会解析出多项指标；只解析出一项
    // 血糖、类别却是综合检验，很可能是尿常规（尿糖 + 尿蛋白/白细胞/胆红素）。
    const suspectUrinePattern =
      next.type === '化验' &&
      next.category === '综合检验' &&
      next.items.length === 1 &&
      next.items[0].code === 'fpg';
    if (suspectUrinePattern) {
      const attachmentNames = next.attachments.map((a) => a.name).join(' ');
      const bloodHint = /生化|血常规|血液|肝功能|肾功能|血脂|血糖|肿瘤标志物|免疫/.test(
        attachmentNames,
      );
      if (!bloodHint) {
        const [item] = next.items;
        next = {
          ...next,
          category: '尿常规',
          items: [],
          notes: [next.notes, `原识别为「空腹血糖 ${item.value} ${item.unit}」，可能来自尿糖，已按尿常规归档。`]
            .filter(Boolean)
            .join('\n'),
        };
      }
    }
    return next;
  });
}

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const d = emptyData();
      if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
        d.settings.theme = 'dark';
      }
      return d;
    }
    const parsed = JSON.parse(raw) as Partial<AppData>;
    const base = emptyData();
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      reports: Array.isArray(parsed.reports) ? normalizeReports(parsed.reports) : [],
    };
  } catch (e) {
    console.warn('读取本地数据失败', e);
    return emptyData();
  }
}

export function saveData(data: AppData): void {
  const next = { ...data, updatedAt: new Date().toISOString() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export function clearStoredData(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function exportJSON(data: AppData): string {
  return JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
}

export function downloadFile(content: string, filename: string, type = 'application/json'): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function parseImport(text: string): AppData {
  const raw = JSON.parse(text) as Partial<AppData>;
  if (!raw || typeof raw !== 'object') throw new Error('文件格式不正确');
  if (!('profile' in raw) && !('reports' in raw)) throw new Error('不是康迹导出的数据文件');
  const base = emptyData();
  return {
    ...base,
    ...raw,
    version: 1,
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    reports: Array.isArray(raw.reports) ? normalizeReports(raw.reports) : [],
    updatedAt: new Date().toISOString(),
  };
}

// ---------------- IndexedDB 附件 ----------------

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 把不可导出的 AES 密钥存进 IndexedDB，刷新页面后无需重新输入密码。 */
export async function saveSyncKey(usernameKey: string, key: CryptoKey): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readwrite');
    tx.objectStore(KEY_STORE).put(key, usernameKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getSyncKey(usernameKey: string): Promise<CryptoKey | undefined> {
  const db = await openDB();
  const result = await new Promise<CryptoKey | undefined>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readonly');
    const req = tx.objectStore(KEY_STORE).get(usernameKey);
    req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function deleteSyncKey(usernameKey: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readwrite');
    tx.objectStore(KEY_STORE).delete(usernameKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function saveAttachment(file: File): Promise<AttachmentMeta> {
  const id = uid();
  const record: StoredAttachment = {
    id,
    blob: file,
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
    createdAt: new Date().toISOString(),
  };
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return { id, name: file.name, type: record.type, size: file.size };
}

export async function getAttachment(id: string): Promise<StoredAttachment | undefined> {
  const db = await openDB();
  const result = await new Promise<StoredAttachment | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result as StoredAttachment | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function deleteAttachment(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearAttachments(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

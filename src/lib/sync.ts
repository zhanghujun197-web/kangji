/**
 * 跨设备同步客户端：与后端 server/index.mjs 的 /api/* 接口通信。
 * 同步流程：注册/登录拿到盐值 → PBKDF2 从口令派生密钥（见 crypto.ts）→
 * 本地加密 AppData 后推送密文快照；拉取时解密并经 mergeData() 与本地合并。
 * 端到端加密：服务器只见密文，见不到任何明文健康数据。
 */
import type { AppData, ExamReport, HealthPlan, MealRecord, Profile, WeeklyCheckIn } from '../types';
import { emptyData, normalizeReports } from './storage';
import type { EncryptedPayload } from './crypto';

// 跨设备同步客户端。所有健康数据在本机加密后才会上传，服务器只保存密文。
// 附件（图片 / PDF）不参与同步，仍只保存在当前设备。

const OWNER_KEY = 'kangji.sync.owner.v1';

export interface SyncUser {
  username: string;
  usernameKey: string;
  encSalt: string;
  kdf: number;
}

export interface SyncMeta {
  version: number;
  updatedAt: string | null;
}

export interface SyncSnapshot extends SyncMeta {
  iv: string | null;
  ciphertext: string | null;
}

export interface AuthSession {
  user: SyncUser;
  sync: SyncMeta;
}

export type SyncStatus = 'anon' | 'locked' | 'connecting' | 'synced' | 'syncing' | 'offline' | 'error';

export interface AccountState {
  status: SyncStatus;
  username?: string;
  lastSyncAt?: string;
  message?: string;
}

export class SyncError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = 'error', status = 0) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
    this.status = status;
  }
}

export function syncSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    typeof crypto !== 'undefined' &&
    !!crypto.subtle &&
    typeof indexedDB !== 'undefined'
  );
}

export function getSyncOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function setSyncOwner(usernameKey: string): void {
  try {
    localStorage.setItem(OWNER_KEY, usernameKey);
  } catch {
    /* ignore */
  }
}

export function clearSyncOwner(): void {
  try {
    localStorage.removeItem(OWNER_KEY);
  } catch {
    /* ignore */
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new SyncError('无法连接同步服务器，请检查网络后重试', 'network');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const data = body as { error?: string; message?: string } | null;
    const message =
      data?.message ||
      (res.status === 401
        ? '登录状态已失效，请重新登录'
        : res.status === 409
          ? '云端数据已更新，正在重新合并'
          : `同步服务返回错误（${res.status}）`);
    throw new SyncError(message, data?.error || 'http', res.status);
  }
  return body as T;
}

export async function authStart(username: string): Promise<{ authSalt: string; encSalt: string; kdf: number }> {
  return api('/api/auth/start', { method: 'POST', body: JSON.stringify({ username }) });
}

export async function authRegister(input: {
  username: string;
  authHash: string;
  authSalt: string;
  encSalt: string;
  kdf: number;
}): Promise<AuthSession> {
  return api('/api/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export async function authLogin(username: string, authHash: string): Promise<AuthSession> {
  return api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, authHash }) });
}

export async function authMe(): Promise<AuthSession | null> {
  try {
    return await api<AuthSession>('/api/auth/me');
  } catch (e) {
    if (e instanceof SyncError && e.status === 401) return null;
    throw e;
  }
}

export async function authLogout(): Promise<void> {
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
  } catch {
    /* 即使请求失败也允许本机退出 */
  }
}

export async function fetchMeta(): Promise<SyncMeta> {
  return api('/api/sync/meta');
}

export async function fetchSnapshot(): Promise<SyncSnapshot> {
  return api('/api/sync');
}

export async function pushSnapshot(
  baseVersion: number,
  payload: EncryptedPayload,
  opts?: { saveSnapshot?: boolean },
): Promise<SyncMeta> {
  return api('/api/sync', {
    method: 'PUT',
    body: JSON.stringify({
      baseVersion,
      iv: payload.iv,
      ciphertext: payload.ciphertext,
      saveSnapshot: !!opts?.saveSnapshot,
    }),
  });
}

// ---------------- 合并策略 ----------------

function reportStamp(report: ExamReport): string {
  return report.updatedAt || report.createdAt || '';
}

function pickReport(a: ExamReport, b: ExamReport): ExamReport {
  const sa = reportStamp(a);
  const sb = reportStamp(b);
  if (sa !== sb) return sb > sa ? b : a;
  return (b.items?.length ?? 0) > (a.items?.length ?? 0) ? b : a;
}

function answerCount(profile: Profile | null): number {
  return profile ? Object.keys(profile.answers ?? {}).length : -1;
}

function pickProfile(a: Profile | null, b: Profile | null): Profile | null {
  if (!a) return b;
  if (!b) return a;
  if ((a.updatedAt || '') !== (b.updatedAt || '')) return (b.updatedAt || '') > (a.updatedAt || '') ? b : a;
  return answerCount(b) > answerCount(a) ? b : a;
}

function checkInStamp(checkIn: WeeklyCheckIn): string {
  return checkIn.updatedAt || checkIn.date || '';
}

function filledFields(checkIn: WeeklyCheckIn): number {
  return [checkIn.weight, checkIn.waist, checkIn.sbp, checkIn.dbp, checkIn.exerciseMin, checkIn.sleepHours, checkIn.alcoholUnits, checkIn.cigarettes, checkIn.mood, checkIn.note].filter(
    (v) => v !== undefined && v !== '',
  ).length;
}

/** 同一周的打卡按 updatedAt（旧数据回退到 date）取较新版本，避免旧设备覆盖新记录。 */
function pickCheckIn(a: WeeklyCheckIn, b: WeeklyCheckIn): WeeklyCheckIn {
  const sa = checkInStamp(a);
  const sb = checkInStamp(b);
  if (sa !== sb) return sb > sa ? b : a;
  return filledFields(b) > filledFields(a) ? b : a;
}

function mergePlan(a: HealthPlan | null, b: HealthPlan | null): HealthPlan | null {
  if (!a) return b;
  if (!b) return a;
  const newer = (b.createdAt || '') > (a.createdAt || '') ? b : a;
  const older = newer === b ? a : b;
  const byWeek = new Map<string, WeeklyCheckIn>();
  for (const c of [...older.checkIns, ...newer.checkIns]) {
    const prev = byWeek.get(c.week);
    byWeek.set(c.week, prev ? pickCheckIn(prev, c) : c);
  }
  return {
    ...newer,
    checkIns: [...byWeek.values()].sort((x, y) => (x.date || '').localeCompare(y.date || '')),
  };
}

function contentOf(data: AppData): string {
  return JSON.stringify({
    profile: data.profile,
    reports: data.reports,
    plan: data.plan,
    meals: data.meals ?? [],
    tombstones: data.tombstones ?? {},
  });
}

/** 按 id 合并饮食记录，同 id 取较新版本（updatedAt → createdAt 兜底） */
function mergeMeals(local: MealRecord[], remote: MealRecord[], tombstones: Record<string, string>): MealRecord[] {
  const byId = new Map<string, MealRecord>();
  const stamp = (m: MealRecord) => (m.updatedAt || m.createdAt || '');
  for (const m of [...remote, ...local]) {
    if (!m?.id || tombstones[m.id]) continue;
    const prev = byId.get(m.id);
    if (!prev || stamp(m) > stamp(prev)) byId.set(m.id, m);
  }
  return [...byId.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** 用于判断本机数据是否真的发生了变化（忽略 updatedAt / 主题等本机字段）。 */
export function dataFingerprint(data: AppData): string {
  return contentOf(data);
}

export interface MergeResult {
  data: AppData;
  changed: boolean;
}

export function isEmptyData(data: AppData): boolean {
  return !data.profile && data.reports.length === 0 && !data.plan && Object.keys(data.tombstones ?? {}).length === 0;
}

/** 合并两台设备的数据：报告按 id 取较新版本，删除墓碑优先，计划合并打卡记录。 */
export function mergeData(local: AppData, remote: AppData): MergeResult {
  // 本机是示例数据时不参与合并：登录已有云端数据的账号后，整体替换为云端个人数据
  if (local.demo && !isEmptyData(remote)) {
    return { data: { ...remote, reports: normalizeReports(remote.reports), settings: local.settings }, changed: false };
  }
  // 新设备首次登录：直接采用云端数据，保留本机主题偏好
  if (isEmptyData(local) && !isEmptyData(remote)) {
    return { data: { ...remote, reports: normalizeReports(remote.reports), settings: local.settings }, changed: false };
  }
  if (isEmptyData(remote) && !isEmptyData(local)) {
    return { data: { ...local, reports: normalizeReports(local.reports) }, changed: true };
  }

  const tombstones: Record<string, string> = { ...(remote.tombstones ?? {}), ...(local.tombstones ?? {}) };
  const byId = new Map<string, ExamReport>();
  for (const report of [...normalizeReports(remote.reports), ...normalizeReports(local.reports)]) {
    if (!report?.id || tombstones[report.id]) continue;
    const prev = byId.get(report.id);
    byId.set(report.id, prev ? pickReport(prev, report) : report);
  }
  const reports = [...byId.values()].sort((a, b) => {
    const d = (b.date || '').localeCompare(a.date || '');
    return d !== 0 ? d : reportStamp(b).localeCompare(reportStamp(a));
  });

  const meals = mergeMeals(local.meals ?? [], remote.meals ?? [], tombstones);

  const data: AppData = {
    ...emptyData(),
    ...local,
    profile: pickProfile(local.profile, remote.profile),
    reports,
    plan: mergePlan(local.plan, remote.plan),
    meals,
    tombstones,
    settings: local.settings,
    demo: !!(local.demo && remote.demo),
    createdAt:
      (local.createdAt || '') < (remote.createdAt || '') ? local.createdAt : remote.createdAt || local.createdAt,
    updatedAt: new Date().toISOString(),
  };
  const changed = contentOf(data) !== contentOf(remote);
  return { data, changed };
}

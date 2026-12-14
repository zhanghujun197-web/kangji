/**
 * 应用状态中枢（最大的文件）：负责四件事——
 * 1. 数据生命周期：启动时 loadData() 从 localStorage 恢复，任何变更经 saveData() 持久化
 * 2. 云同步：登录态管理、加密推送/拉取快照、冲突弹窗（SyncConflictModal）
 * 3. 导航：根据底部 Tab（nav.ts）切换渲染 7 个页面
 * 4. 组合业务逻辑：把 scoring/risk/plan 的计算结果分发给各页面
 * 页面自身不存全局状态，全部通过 props 从这里拿数据和回调。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ExamReport, HealthPlan, MealRecord, Profile, ThemeMode, WeeklyCheckIn } from './types';
import { NAV_ITEMS, type Tab } from './nav';
import { computeHealthScore } from './lib/scoring';
import { computeRisk } from './lib/risk';
import { generatePlan, upsertCheckIn } from './lib/plan';
import {
  clearAttachments,
  clearStoredData,
  deleteSyncKey,
  downloadFile,
  emptyData,
  exportJSON,
  getSyncKey,
  loadData,
  parseImport,
  saveData,
  saveSyncKey,
} from './lib/storage';
import { ENC_ITERATIONS, decryptJSON, deriveAuthHash, deriveEncKey, encryptJSON, randomSalt } from './lib/crypto';
import {
  type AccountState,
  type AuthSession,
  type SyncMeta,
  type SyncUser,
  SyncError,
  authLogin,
  authLogout,
  authMe,
  authRegister,
  authStart,
  clearSyncOwner,
  dataFingerprint,
  fetchMeta,
  fetchSnapshot,
  getSyncOwner,
  isEmptyData,
  mergeData,
  pushSnapshot,
  setSyncOwner,
  syncSupported,
} from './lib/sync';
import AccountModal from './components/AccountModal';
import SyncConflictModal, { type SyncConflictChoice } from './components/SyncConflictModal';
import Avatar from './components/Avatar';
import { createSampleData } from './lib/sample';
import { Button, IconButton, Toast } from './components/ui';
import { Icon, LogoMark } from './components/Icons';
import Onboarding from './components/Onboarding';
import SettingsModal from './components/SettingsModal';
import Dashboard from './pages/Dashboard';
import ProfilePage from './pages/ProfilePage';
import ReportsPage from './pages/ReportsPage';
import TrendsPage from './pages/TrendsPage';
import RiskPage from './pages/RiskPage';
import PlanPage from './pages/PlanPage';
import DietPage from './pages/DietPage';

const ONBOARD_KEY = 'kangji.health.onboarded.v1';

const SYNC_LABEL: Record<AccountState['status'], string> = {
  anon: '手机与网页数据互通',
  locked: '需要重新解锁',
  connecting: '正在连接…',
  synced: '已同步',
  syncing: '正在同步…',
  offline: '离线，稍后重试',
  error: '同步异常',
};

export default function App() {
  const [data, setData] = useState(loadData);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [focusCode, setFocusCode] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onboarded, setOnboarded] = useState(() => {
    try {
      return localStorage.getItem(ONBOARD_KEY) === '1';
    } catch {
      return false;
    }
  });

  // ---------------- 账号与跨设备同步 ----------------
  const canSync = syncSupported();
  const [account, setAccount] = useState<AccountState>({ status: 'anon' });
  const [accountOpen, setAccountOpen] = useState(false);
  const [syncReady, setSyncReady] = useState(false);
  // 登录时本机与云端都有数据，等待用户选择处理方式
  const [pendingConflict, setPendingConflict] = useState<{
    local: AppData;
    remote: AppData;
    remoteUpdatedAt: string | null;
    resolve: (choice: SyncConflictChoice | null) => void;
  } | null>(null);
  // 本机数据自上次同步后是否发生变化，用于在同步按钮处提示
  const [dirty, setDirty] = useState(false);
  const [restoring, setRestoring] = useState(canSync);
  const dataRef = useRef(data);
  const sessionRef = useRef<{ user: SyncUser; key: CryptoKey; version: number } | null>(null);
  const suppressPushUntil = useRef(0);
  const remoteFingerprint = useRef('');
  const pollingRef = useRef(false);

  // 侧边栏 Dock 风格：图标与菜单项随鼠标位置放大（类似 macOS Dock）
  const navRef = useRef<HTMLElement | null>(null);
  const navRects = useRef<{ el: HTMLElement; center: number }[]>([]);

  const measureNav = () => {
    const nav = navRef.current;
    if (!nav) return;
    navRects.current = Array.from(nav.querySelectorAll<HTMLElement>('.nav-item')).map((el) => {
      const r = el.getBoundingClientRect();
      return { el, center: r.top + r.height / 2 };
    });
  };

  const handleNavMove = (e: { clientY: number }) => {
    if (window.innerWidth <= 860) return;
    if (!navRects.current.length) measureNav();
    const range = 110;
    for (const item of navRects.current) {
      const t = Math.max(0, 1 - Math.abs(e.clientY - item.center) / range);
      const k = t * t;
      item.el.style.setProperty('--nav-scale', (1 + 0.055 * k).toFixed(3));
      item.el.style.setProperty('--nav-lift', `${(-3 * k).toFixed(2)}px`);
      item.el.style.setProperty('--nav-icon-scale', (1 + 0.12 * k).toFixed(3));
    }
  };

  const resetNav = () => {
    for (const item of navRects.current) {
      item.el.style.removeProperty('--nav-scale');
      item.el.style.removeProperty('--nav-lift');
      item.el.style.removeProperty('--nav-icon-scale');
    }
  };

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const applyRemote = useCallback((next: AppData) => {
    // 标记这批数据来自云端，避免把刚拉下来的数据原样回传
    remoteFingerprint.current = dataFingerprint(next);
    suppressPushUntil.current = Date.now() + 1500;
    dataRef.current = next;
    setData(next);
  }, []);

  const markLocked = useCallback((message: string) => {
    const current = sessionRef.current;
    sessionRef.current = null;
    setSyncReady(false);
    setAccount({ status: 'locked', username: current?.user.username, message });
  }, []);

  // 记录已同步内容，并清除「有数据更新」提示
  const markSynced = useCallback((snapshot: AppData) => {
    remoteFingerprint.current = dataFingerprint(snapshot);
    setDirty(false);
  }, []);

  const pushNow = useCallback(
    async (override?: AppData, retry = 0, saveSnapshot = false): Promise<boolean> => {
      const session = sessionRef.current;
      if (!session) return false;
      const snapshot = override ?? dataRef.current;
      setAccount((a) => ({ ...a, status: 'syncing', message: undefined }));
      try {
        const payload = await encryptJSON(session.key, snapshot);
        const meta = await pushSnapshot(session.version, payload, { saveSnapshot });
        session.version = meta.version;
        markSynced(snapshot);
        setAccount((a) => ({
          ...a,
          status: 'synced',
          username: session.user.username,
          lastSyncAt: meta.updatedAt ?? new Date().toISOString(),
          message: undefined,
        }));
        return true;
      } catch (e) {
        if (e instanceof SyncError && e.status === 401) {
          markLocked('登录状态已失效，请重新登录');
          return false;
        }
        if (e instanceof SyncError && e.code === 'conflict' && retry < 3) {
          try {
            const snap = await fetchSnapshot();
            const active = sessionRef.current;
            if (!active) return false;
            active.version = snap.version;
            if (snap.iv && snap.ciphertext) {
              const remoteData = await decryptJSON<AppData>(active.key, { iv: snap.iv, ciphertext: snap.ciphertext });
              const merged = mergeData(dataRef.current, remoteData);
              applyRemote(merged.data);
              if (!merged.changed) {
                markSynced(merged.data);
                setAccount({
                  status: 'synced',
                  username: active.user.username,
                  lastSyncAt: snap.updatedAt ?? new Date().toISOString(),
                });
                return true;
              }
              return await pushNow(merged.data, retry + 1, saveSnapshot);
            }
            return await pushNow(snapshot, retry + 1, saveSnapshot);
          } catch (inner) {
            setAccount((a) => ({
              ...a,
              status: 'error',
              message: (inner as Error).message || '合并云端数据失败',
            }));
            return false;
          }
        }
        setAccount((a) => ({ ...a, status: 'offline', message: '网络不可用，恢复后会自动重试' }));
        return false;
      }
    },
    [applyRemote, markLocked, markSynced],
  );

  const startSession = useCallback(
    async (user: SyncUser, key: CryptoKey, meta: SyncMeta, promptOnConflict: boolean) => {
      setAccount({
        status: 'connecting',
        username: user.username,
        lastSyncAt: meta.updatedAt ?? undefined,
      });
      try {
        const snap = await fetchSnapshot();
        const localBefore = dataRef.current;
        let base = localBefore;
        const localCount = base.reports.length;
        let shouldPush = !isEmptyData(base);
        if (snap.iv && snap.ciphertext) {
          const remoteData = await decryptJSON<AppData>(key, { iv: snap.iv, ciphertext: snap.ciphertext });
          // 显式登录且本机与云端都有数据时，让用户选择处理方式；
          // 但本机是示例数据时不弹框——用户登录自己的账号，应直接看到个人数据
          let choice: SyncConflictChoice = 'merge';
          if (promptOnConflict && !localBefore.demo && !isEmptyData(localBefore) && !isEmptyData(remoteData)) {
            const picked = await new Promise<SyncConflictChoice | null>((resolve) => {
              setPendingConflict({
                local: localBefore,
                remote: remoteData,
                remoteUpdatedAt: snap.updatedAt ?? null,
                resolve,
              });
            });
            setPendingConflict(null);
            if (picked === null) {
              // 用户取消：回滚状态，不修改任何一边数据
              await authLogout().catch(() => undefined);
              setAccount({ status: 'anon' });
              throw new Error('已取消登录，本机与云端数据均未修改');
            }
            choice = picked;
          }
          if (choice === 'cloud') {
            base = remoteData;
            shouldPush = false;
            applyRemote(remoteData);
          } else if (choice === 'local') {
            base = localBefore;
            shouldPush = true;
          } else {
            const merged = mergeData(localBefore, remoteData);
            base = merged.data;
            shouldPush = merged.changed;
            applyRemote(merged.data);
            // 本机是空档案、云端有数据时，给用户一个明确的恢复提示
            const restoredCount = merged.data.reports.length - localCount;
            if (restoredCount > 0) {
              setToast(`已从云端恢复 ${restoredCount} 份报告`);
            }
          }
        }
        // 冲突选择完成（或无需选择）后，再正式提交会话
        sessionRef.current = { user, key, version: snap.version };
        setSyncOwner(user.usernameKey);
        setSyncReady(true);
        if (shouldPush) {
          await pushNow(base);
        } else {
          markSynced(base);
          setAccount({
            status: 'synced',
            username: user.username,
            lastSyncAt: snap.updatedAt ?? meta.updatedAt ?? undefined,
          });
        }
      } catch (e) {
        if (e instanceof SyncError && e.status === 401) {
          markLocked('登录状态已失效，请重新登录');
          return;
        }
        setAccount({
          status: 'error',
          username: user.username,
          message: (e as Error).message || '同步失败',
        });
        throw e;
      }
    },
    [applyRemote, markLocked, markSynced, pushNow],
  );

  const syncNow = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) throw new Error('请先登录账号');
    const meta = await fetchMeta();
    if (meta.version !== session.version) {
      const snap = await fetchSnapshot();
      let base = dataRef.current;
      let shouldPush = !isEmptyData(base);
      if (snap.iv && snap.ciphertext) {
        const remoteData = await decryptJSON<AppData>(session.key, { iv: snap.iv, ciphertext: snap.ciphertext });
        const merged = mergeData(base, remoteData);
        base = merged.data;
        shouldPush = merged.changed;
        applyRemote(merged.data);
      }
      session.version = snap.version;
      if (shouldPush) {
        const ok = await pushNow(base, 0, true);
        if (!ok && sessionRef.current) throw new Error('同步失败，请检查网络后重试');
      } else {
        markSynced(base);
        setAccount((a) => ({
          ...a,
          status: 'synced',
          lastSyncAt: snap.updatedAt ?? new Date().toISOString(),
          message: undefined,
        }));
      }
    } else {
      const ok = await pushNow(undefined, 0, true);
      if (!ok && sessionRef.current) throw new Error('同步失败，请检查网络后重试');
    }
    setToast('已同步，历史快照已在后端保存');
  }, [applyRemote, markSynced, pushNow]);

  // 打开网页时恢复登录状态
  useEffect(() => {
    if (!canSync) {
      setRestoring(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const me = await authMe();
        if (cancelled || !me) return;
        const key = await getSyncKey(me.user.usernameKey);
        if (!key) {
          setAccount({
            status: 'locked',
            username: me.user.username,
            message: '需要重新输入密码解锁同步',
          });
          return;
        }
        // 自动恢复不弹冲突选择框，沿用现有合并策略，避免每次刷新都被打断
        await startSession(me.user, key, me.sync, false);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof SyncError && e.status === 401) return;
        setAccount({ status: 'offline', message: '暂时无法连接同步服务' });
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canSync, startSession]);

  // 数据相对上次同步发生变化时，在同步按钮处提示「有数据更新」
  useEffect(() => {
    if (!syncReady || !sessionRef.current) {
      setDirty(false);
      return;
    }
    setDirty(
      dataFingerprint(data) !== remoteFingerprint.current && Date.now() > suppressPushUntil.current,
    );
  }, [data, syncReady]);

  // 前台轮询：另一台设备有新版本时自动拉取合并
  useEffect(() => {
    if (!syncReady) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || pollingRef.current) return;
      const session = sessionRef.current;
      if (!session) return;
      pollingRef.current = true;
      try {
        const meta = await fetchMeta();
        if (meta.version > session.version) {
          const snap = await fetchSnapshot();
          if (snap.iv && snap.ciphertext) {
            const remoteData = await decryptJSON<AppData>(session.key, { iv: snap.iv, ciphertext: snap.ciphertext });
            const merged = mergeData(dataRef.current, remoteData);
            session.version = snap.version;
            applyRemote(merged.data);
            // 只有本机确实有云端没有的改动时才回传，避免两台设备反复递增版本
            if (merged.changed) await pushNow(merged.data);
            else markSynced(merged.data);
            setAccount((a) => ({
              ...a,
              status: 'synced',
              lastSyncAt: meta.updatedAt ?? new Date().toISOString(),
              message: undefined,
            }));
          } else {
            session.version = snap.version;
            if (!isEmptyData(dataRef.current)) await pushNow();
            else markSynced(dataRef.current);
          }
        } else if (meta.version < session.version) {
          // 服务端数据被重置，重新上传本机数据
          await pushNow();
        }
      } catch (e) {
        if (e instanceof SyncError && e.status === 401) markLocked('登录状态已失效，请重新登录');
      } finally {
        pollingRef.current = false;
      }
    };
    const id = window.setInterval(() => void tick(), 20000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [applyRemote, markLocked, markSynced, pushNow, syncReady]);

  const handleLogin = async (rawName: string, password: string, mode: 'login' | 'register') => {
    if (!canSync) throw new Error('当前环境不支持账号同步');
    const username = rawName.trim();
    let session: AuthSession;
    let key: CryptoKey;
    if (mode === 'register') {
      const authSalt = randomSalt(16);
      const encSalt = randomSalt(16);
      const authHash = await deriveAuthHash(password, authSalt);
      key = await deriveEncKey(password, encSalt, ENC_ITERATIONS);
      session = await authRegister({ username, authHash, authSalt, encSalt, kdf: ENC_ITERATIONS });
    } else {
      const salts = await authStart(username);
      const authHash = await deriveAuthHash(password, salts.authSalt);
      key = await deriveEncKey(password, salts.encSalt, salts.kdf || ENC_ITERATIONS);
      session = await authLogin(username, authHash);
    }
    const owner = getSyncOwner();
    if (owner && owner !== session.user.usernameKey) {
      throw new Error('本机数据已绑定另一个账号。请先在「设置 → 清空所有数据」后，再登录新账号。');
    }
    try {
      await startSession(session.user, key, session.sync, true);
    } catch (e) {
      // startSession 内部已处理取消/失败的状态回滚，这里把错误透传给 AccountModal 显示
      throw e;
    }
    // startSession 成功（含冲突选择完成）后才保存密钥，避免取消时留下残留
    await saveSyncKey(session.user.usernameKey, key);
    setAccountOpen(false);
    setToast(mode === 'register' ? `账号 ${session.user.username} 已创建，正在同步` : `已登录 ${session.user.username}`);
  };

  const handleLogout = async () => {
    const session = sessionRef.current;
    await authLogout();
    if (session) await deleteSyncKey(session.user.usernameKey).catch(() => undefined);
    sessionRef.current = null;
    setSyncReady(false);
    setAccount({ status: 'anon' });
    setToast('已退出登录，本机数据仍然保留');
  };

  const theme = data.settings.theme;
  const score = useMemo(() => computeHealthScore(data.profile, data.reports), [data.profile, data.reports]);
  const risk = useMemo(() => computeRisk(data.profile, data.reports), [data.profile, data.reports]);
  const highRiskCount = risk.findings.filter((f) => f.level === 'high').length;

  useEffect(() => {
    saveData(data);
  }, [data]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0c1210' : '#0f766e');
  }, [theme]);

  const dismissToast = useCallback(() => setToast(null), []);

  const markOnboarded = () => {
    setOnboarded(true);
    try {
      localStorage.setItem(ONBOARD_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const go = (next: Tab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTrend = (code: string) => {
    setFocusCode(code);
    go('trends');
  };

  const setTheme = (next: ThemeMode) => {
    setData((d) => ({ ...d, settings: { ...d.settings, theme: next } }));
  };

  const saveProfile = (profile: Profile) => {
    setData((d) => ({ ...d, profile }));
    markOnboarded();
  };

  const saveReport = (report: ExamReport) => {
    setData((d) => {
      const exists = d.reports.some((r) => r.id === report.id);
      return {
        ...d,
        reports: exists ? d.reports.map((r) => (r.id === report.id ? report : r)) : [...d.reports, report],
      };
    });
    markOnboarded();
  };

  const deleteReport = (id: string) => {
    setData((d) => ({
      ...d,
      reports: d.reports.filter((r) => r.id !== id),
      tombstones: { ...(d.tombstones ?? {}), [id]: new Date().toISOString() },
    }));
  };

  const saveMeal = (meal: MealRecord) => {
    setData((d) => {
      const exists = d.meals.some((m) => m.id === meal.id);
      return {
        ...d,
        meals: exists ? d.meals.map((m) => (m.id === meal.id ? meal : m)) : [...d.meals, meal],
      };
    });
  };

  const deleteMeal = (id: string) => {
    setData((d) => ({
      ...d,
      meals: d.meals.filter((m) => m.id !== id),
      tombstones: { ...(d.tombstones ?? {}), [id]: new Date().toISOString() },
    }));
  };

  const generateMyPlan = () => {
    const nextRisk = computeRisk(data.profile, data.reports);
    const plan: HealthPlan = generatePlan(data.profile, data.reports, nextRisk);
    setData((d) => ({ ...d, plan }));
  };

  const saveCheckIn = (checkIn: WeeklyCheckIn) => {
    setData((d) => (d.plan ? { ...d, plan: upsertCheckIn(d.plan, checkIn) } : d));
  };

  const exportBackup = () => {
    // 文件名统一为「个人姓名-最近修改时间」，使用本地日历日期。
    const name = data.profile?.basic.name?.trim() || '康迹用户';
    const times = [
      data.profile?.updatedAt,
      ...data.reports.map((r) => r.updatedAt ?? r.createdAt),
      data.plan?.createdAt,
      ...(data.plan?.checkIns ?? []).map((c) => c.updatedAt),
    ]
      .map((t) => (t ? new Date(t).getTime() : 0))
      .filter((t) => Number.isFinite(t) && t > 0);
    const last = new Date(times.length ? Math.max(...times) : Date.now());
    const stamp = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
    downloadFile(exportJSON(data), `${name}-${stamp}.json`);
    setToast('备份文件已导出');
  };

  const importBackup = async (file: File) => {
    try {
      const text = await file.text();
      const next = parseImport(text);
      setData(next);
      markOnboarded();
      setSettingsOpen(false);
      setTab('dashboard');
      setToast('备份已导入，数据已恢复');
    } catch (e) {
      setToast(`导入失败：${(e as Error).message || '文件格式不正确'}`);
    }
  };

  const loadDemo = () => {
    setData(createSampleData());
    markOnboarded();
    setSettingsOpen(false);
    setTab('dashboard');
    setToast('已载入示例数据，可随时在设置中清空');
  };

  const clearAll = () => {
    const session = sessionRef.current;
    if (session) {
      void authLogout();
      void deleteSyncKey(session.user.usernameKey).catch(() => undefined);
      sessionRef.current = null;
      setSyncReady(false);
      setAccount({ status: 'anon' });
    }
    clearSyncOwner();
    clearStoredData();
    void clearAttachments().catch(() => undefined);
    setData(emptyData());
    setSettingsOpen(false);
    setOnboarded(false);
    try {
      localStorage.removeItem(ONBOARD_KEY);
    } catch {
      /* ignore */
    }
    setTab('dashboard');
    setToast(session ? '本机数据已清空，并已退出同步账号' : '本机健康数据已清空');
  };

  const startOnboarding = () => {
    markOnboarded();
    setTab('profile');
  };

  if (restoring) {
    return (
      <div className="boot">
        <div className="boot-brand">
          <LogoMark size={30} />
          <span>康迹</span>
        </div>
        <div className="boot-spinner" />
        <div className="boot-text">正在恢复登录状态与云端数据…</div>
      </div>
    );
  }

  if (!onboarded && !data.profile && data.reports.length === 0) {
    return (
      <>
        <Onboarding
          theme={theme}
          onStart={startOnboarding}
          onDemo={loadDemo}
          onImportFile={importBackup}
          onAccount={canSync ? () => setAccountOpen(true) : undefined}
        />
        <AccountModal
          open={accountOpen}
          onClose={() => setAccountOpen(false)}
          state={account}
          supported={canSync}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onSyncNow={syncNow}
        />
        {toast && <Toast message={toast} onClose={dismissToast} />}
      </>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <LogoMark size={20} />
          </span>
          <div>
            <div className="brand-name">康迹</div>
            <div className="brand-sub">个人健康管家</div>
          </div>
        </div>

        <div className="nav-label">健康管理</div>
        <nav
          className="nav"
          ref={navRef}
          onPointerEnter={measureNav}
          onPointerMove={handleNavMove}
          onPointerLeave={resetNav}
        >
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item${tab === item.key ? ' active' : ''}`}
              onClick={() => go(item.key)}
              aria-current={tab === item.key ? 'page' : undefined}
              aria-label={item.key === 'risk' && highRiskCount > 0 ? `${item.label}，${highRiskCount} 项高风险` : item.label}
              title={item.hint}
            >
              <Icon name={item.icon} className="nav-icon" />
              <span>{item.label}</span>
              {item.key === 'risk' && highRiskCount > 0 && <span className="nav-badge">{highRiskCount}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          {canSync && (
            <button
              type="button"
              className={`sync-chip${account.status === 'synced' ? ' on' : ''}${dirty ? ' has-updates' : ''}`}
              onClick={() => {
                // 有数据更新时直接同步；否则打开账号面板
                if (dirty && sessionRef.current && account.status !== 'syncing') {
                  void syncNow().catch((e) => setToast((e as Error).message || '同步失败，请稍后重试'));
                } else {
                  setAccountOpen(true);
                }
              }}
            >
              {data.profile?.avatar ? (
                <Avatar profile={data.profile} size={24} />
              ) : (
                <span className={`sync-chip-icon${account.status === 'syncing' || account.status === 'connecting' ? ' busy' : ''}`}>
                  <Icon name={account.status === 'anon' || account.status === 'locked' ? 'lock' : 'refresh'} />
                </span>
              )}
              <span className="sync-chip-text">
                <span className="sync-chip-title">{account.username || '登录并同步'}</span>
                <span className="sync-chip-sub">
                  {dirty && account.status !== 'syncing' ? '有数据更新，点击同步' : SYNC_LABEL[account.status]}
                </span>
              </span>
              {dirty && account.status !== 'syncing' ? (
                <span className="sync-chip-dot" aria-hidden="true" />
              ) : (
                <Icon name="chevron-right" className="sync-chip-arrow" />
              )}
            </button>
          )}
          <div className="local-badge">
            <span className="dot" />
            <span>
              {account.status === 'anon' || account.status === 'locked'
                ? '数据仅保存在本机浏览器'
                : '档案与指标已端到端加密同步'}
            </span>
          </div>
          <div className="sidebar-actions">
            <Button
              variant="ghost"
              size="sm"
              icon={theme === 'dark' ? 'sun' : 'moon'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? '浅色' : '深色'}
            </Button>
            <Button variant="ghost" size="sm" icon="settings" onClick={() => setSettingsOpen(true)}>
              设置
            </Button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">
              <LogoMark size={17} />
            </span>
            <div className="brand-name">康迹</div>
          </div>
          <div className="row" style={{ gap: 2 }}>
            {canSync && (
              <IconButton
                icon={account.status === 'anon' || account.status === 'locked' ? 'user' : 'refresh'}
                label="账号与跨设备同步"
                onClick={() => setAccountOpen(true)}
              />
            )}
            <IconButton
              icon={theme === 'dark' ? 'sun' : 'moon'}
              label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            />
            <IconButton icon="settings" label="设置" onClick={() => setSettingsOpen(true)} />
          </div>
        </header>

        <main className="content">
          {tab === 'dashboard' && (
            <Dashboard data={data} score={score} risk={risk} theme={theme} go={go} onOpenTrend={openTrend} />
          )}
          {tab === 'profile' && (
            <ProfilePage
              profile={data.profile}
              onSave={saveProfile}
              notify={setToast}
              go={go}
              account={account}
              syncDirty={dirty}
              canSync={canSync}
              onOpenAccount={() => setAccountOpen(true)}
              onSyncNow={syncNow}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
          {tab === 'reports' && (
            <ReportsPage
              reports={data.reports}
              profile={data.profile}
              onSave={saveReport}
              onDelete={deleteReport}
              notify={setToast}
              go={go}
            />
          )}
          {tab === 'trends' && (
            <TrendsPage
              reports={data.reports}
              profile={data.profile}
              theme={theme}
              focusCode={focusCode}
              go={go}
              onSave={saveReport}
              notify={setToast}
            />
          )}
          {tab === 'risk' && <RiskPage profile={data.profile} reports={data.reports} risk={risk} go={go} />}
          {tab === 'plan' && (
            <PlanPage
              profile={data.profile}
              plan={data.plan}
              risk={risk}
              onGenerate={generateMyPlan}
              onCheckIn={saveCheckIn}
              notify={setToast}
              go={go}
            />
          )}
          {tab === 'diet' && (
            <DietPage
              profile={data.profile}
              meals={data.meals}
              planCalorieTarget={data.plan?.content.calorieTarget}
              onSaveMeal={saveMeal}
              onDeleteMeal={deleteMeal}
              notify={setToast}
              theme={theme}
            />
          )}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        data={data}
        theme={theme}
        onTheme={setTheme}
        onExport={exportBackup}
        onImportFile={importBackup}
        onLoadDemo={loadDemo}
        onClear={clearAll}
        canSync={canSync}
      />

      <AccountModal
        open={accountOpen && !pendingConflict}
        onClose={() => setAccountOpen(false)}
        state={account}
        supported={canSync}
        profile={data.profile}
        onLogin={handleLogin}
        onLogout={handleLogout}
        onSyncNow={syncNow}
      />

      {pendingConflict && (
        <SyncConflictModal
          open
          local={pendingConflict.local}
          remote={pendingConflict.remote}
          remoteUpdatedAt={pendingConflict.remoteUpdatedAt}
          onChoose={(choice) => {
            const r = pendingConflict.resolve;
            setPendingConflict(null);
            r(choice);
          }}
          onClose={() => {
            const r = pendingConflict.resolve;
            setPendingConflict(null);
            r(null);
          }}
        />
      )}

      {toast && <Toast message={toast} onClose={dismissToast} />}
    </div>
  );
}

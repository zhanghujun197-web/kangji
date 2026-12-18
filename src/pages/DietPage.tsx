/**
 * 饮食记录页：三餐拍照 + 口述/手动选食物的营养记录。
 * 1. 录入：拍照（大于 2MB 自动压缩，存 IndexedDB）→ 口述录音（voice.ts，AI 识别
 *    后自动预填）→ 从食物库（foods.ts，150+ 常见中餐）按分类/搜索选食物 → 调整份数（步进 0.25）
 * 2. 汇总：今日三餐热量柱、三餐能量占比饼图、三大营养素占比（蛋白/碳水/脂肪按 4/4/9 kcal/g），
 *    对照干预计划的热量目标给出改善建议
 * 3. 趋势与历史：近 7 日热量曲线、近 14 天记录按日期分组
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FoodEntry, MealKind, MealRecord, Profile, ThemeMode } from '../types';
import { uid, saveAttachment, getAttachment, deleteAttachment, formatBytes } from '../lib/storage';
import { getSyncOwner } from '../lib/sync';
import {
  CATEGORY_EMOJI,
  CATEGORY_ORDER,
  FOODS,
  foodByKey,
  foodEmoji,
  foodPhotoUrl,
  foodsByCategory,
  type FoodCategory,
  type FoodItem,
} from '../data/foods';
import {
  MEAL_DISTRIBUTION_RANGES,
  MEAL_LABELS,
  dayTotals,
  estimateCalorieTarget,
  macroPct,
  macroStatus,
  mealAdvice,
  mealTotals,
  recentDailyTotals,
  todayStr,
} from '../lib/meals';
import { Badge, Button, Card, CardHead, EmptyState, Field, Note, Progress, ProgressRow, Tabs } from '../components/ui';
import { Icon } from '../components/Icons';
import { MealDistributionPie, MealMacroChart, MiniLine } from '../components/Charts';
import { mergeVoiceEntries, parseMealText, pickRecorderMime, itemsToFoods, transcribeAudio, voiceLimitSeconds } from '../lib/voice';

interface Props {
  profile: Profile | null;
  meals: MealRecord[];
  planCalorieTarget?: number;
  onSaveMeal: (meal: MealRecord) => void;
  onDeleteMeal: (id: string) => void;
  notify: (message: string) => void;
  theme: ThemeMode;
}

const MEAL_TABS: { key: MealKind; label: string }[] = [
  { key: 'breakfast', label: '早餐' },
  { key: 'lunch', label: '午餐' },
  { key: 'dinner', label: '晚餐' },
];

const MEAL_ICON: Record<MealKind, 'sun' | 'sun' | 'moon'> = {
  breakfast: 'sun',
  lunch: 'sun',
  dinner: 'moon',
};

// ================= 辅助组件 =================

function CategoryTabs({
  active,
  onChange,
  categories,
}: {
  active: FoodCategory;
  onChange: (c: FoodCategory) => void;
  categories: FoodCategory[];
}) {
  return (
    <div className="pill-tabs" style={{ padding: '4px 0 10px' }}>
      {categories.map((c) => (
        <button
          key={c}
          type="button"
          className={`pill-tab${active === c ? ' active' : ''}`}
          onClick={() => onChange(c)}
        >
          {CATEGORY_EMOJI[c]} {c}
        </button>
      ))}
    </div>
  );
}

/** 照片加载失败（404/断网）的食物名缓存，避免重复请求；localStorage 持久化 */
const PHOTO_MISS_KEY = 'kangji-food-photo-miss';
const photoMiss = new Set<string>(
  (() => {
    try {
      return JSON.parse(localStorage.getItem(PHOTO_MISS_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  })(),
);

function rememberPhotoMiss(name: string) {
  if (photoMiss.has(name)) return;
  photoMiss.add(name);
  try {
    localStorage.setItem(PHOTO_MISS_KEY, JSON.stringify([...photoMiss]));
  } catch {
    /* 存储满/隐私模式忽略 */
  }
}

/** 食物配图：联网加载真实照片，失败时回退 emoji（emoji 始终垫底，照片淡入覆盖） */
function FoodPhoto({ food, size = 46 }: { food: FoodItem; size?: number }) {
  const [failed, setFailed] = useState(() => photoMiss.has(food.name));
  return (
    <span className="food-photo" style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }}>
      <span aria-hidden="true">{foodEmoji(food)}</span>
      {!failed && (
        <img
          className="food-photo-img"
          src={foodPhotoUrl(food.name)}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => {
            rememberPhotoMiss(food.name);
            setFailed(true);
          }}
        />
      )}
    </span>
  );
}

function FoodCard({
  food,
  onAdd,
}: {
  food: FoodItem;
  onAdd: (f: FoodItem) => void;
}) {
  return (
    <button type="button" className="food-card" onClick={() => onAdd(food)}>
      <FoodPhoto food={food} />
      <div className="food-card-body">
        <div className="food-name">{food.name}</div>
        <div className="food-portion">{food.portion}</div>
        <div className="food-kcal">{food.calories} kcal</div>
        <div className="food-macros">
          蛋白 {food.protein}g · 脂肪 {food.fat}g · 碳水 {food.carbs}g
        </div>
        {food.hint && <div className="food-hint">{food.hint}</div>}
      </div>
    </button>
  );
}

function SelectedFoodRow({
  entry,
  onChangeAmount,
  onRemove,
}: {
  entry: FoodEntry;
  onChangeAmount: (a: number) => void;
  onRemove: () => void;
}) {
  const totalCals = Math.round(entry.calories * entry.amount);
  const isAiEstimated = entry.foodKey.startsWith('ai:');
  const def = foodByKey(entry.foodKey);
  // 每份标准重量来自食物库；实际摄入克数 = 每份 × 份数。AI 估算条目无食物库分量，不展示重量
  const stdGrams = def?.grams;
  const actualGrams = def ? Math.round(def.grams * entry.amount) : null;
  return (
    <div className="food-selected-row">
      <span className="food-photo food-photo-sm" aria-hidden="true">
        {def ? foodEmoji(def) : '🍽️'}
      </span>
      <div className="food-selected-info">
        <div className="food-selected-name">
          {entry.name}
          {isAiEstimated && <span className="ai-est-chip">AI 估算</span>}
          {stdGrams != null && (
            <span className="food-weight-text" title={def?.portion}>每份 {stdGrams}g</span>
          )}
        </div>
        <div className="food-selected-nutrient">
          {actualGrams != null && <>{actualGrams}g · </>}
          蛋白 {(entry.protein * entry.amount).toFixed(1)}g · 脂肪 {(entry.fat * entry.amount).toFixed(1)}g · 碳水 {(entry.carbs * entry.amount).toFixed(1)}g
        </div>
      </div>
      <div className="food-row-kcal" title={`每份 ${entry.calories} kcal × ${entry.amount} 份 = ${totalCals} kcal`}>
        <b>{totalCals}</b><span> kcal</span>
      </div>
      <div className="food-selected-amount">
        <Button variant="ghost" size="sm" onClick={() => onChangeAmount(Math.max(0.25, +(entry.amount - 0.25).toFixed(2)))}>
          −
        </Button>
        <span className="food-amount-num">{entry.amount}</span>
        <Button variant="ghost" size="sm" onClick={() => onChangeAmount(+(entry.amount + 0.25).toFixed(2))}>
          +
        </Button>
      </div>
      <button type="button" className="btn btn-icon" title="移除" onClick={onRemove} aria-label="移除">
        <Icon name="close" />
      </button>
    </div>
  );
}

// ================= 主组件 =================

export default function DietPage({
  profile,
  meals,
  planCalorieTarget,
  onSaveMeal,
  onDeleteMeal,
  notify,
  theme,
}: Props) {
  const today = todayStr();
  const [mealTab, setMealTab] = useState<MealKind>('breakfast');
  // 三餐宏量营养素占比的图表形式：柱状图对比更直观，默认用柱状图
  const [macroForm, setMacroForm] = useState<'bar' | 'pie'>('bar');
  const [foodCategory, setFoodCategory] = useState<FoodCategory>('主食');
  const [searchText, setSearchText] = useState('');
  const [selectedFoods, setSelectedFoods] = useState<FoodEntry[]>([]);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | undefined>(undefined);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ===== 口述录入状态 =====
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'processing'>('idle');
  const [voiceSecs, setVoiceSecs] = useState(0);
  const [voiceText, setVoiceText] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);

  // 切换餐段时，加载当天已有的记录作为草稿
  useEffect(() => {
    const existing = meals.find((m) => m.date === today && m.meal === mealTab);
    if (existing) {
      setSelectedFoods(existing.foods);
      setPhotoId(existing.photoId);
      if (existing.photoId) {
        getAttachment(existing.photoId).then((a) => {
          if (a) setPhotoUrl(URL.createObjectURL(a.blob));
        });
      } else {
        setPhotoUrl(null);
      }
    } else {
      setSelectedFoods([]);
      setPhotoId(undefined);
      setPhotoUrl(null);
    }
  }, [mealTab, meals, today]);

  // 当天总汇总
  const todayTotals = useMemo(() => dayTotals(meals, today), [meals, today]);
  // 已记录餐数（kcal>0）：三餐能量占比是否可评估的前提
  const mealsRecorded = [todayTotals.breakfast, todayTotals.lunch, todayTotals.dinner].filter(
    (t) => t.calories > 0,
  ).length;
  // 参考区间说明文字，随 MEAL_DISTRIBUTION_RANGES 常量自动同步
  const mealRangeText = (['breakfast', 'lunch', 'dinner'] as MealKind[])
    .map((k) => `${MEAL_LABELS[k]} ${MEAL_DISTRIBUTION_RANGES[k].low}–${MEAL_DISTRIBUTION_RANGES[k].high}%`)
    .join(' · ');
  const todayPct = useMemo(() => macroPct(todayTotals), [todayTotals]);
  const todayMacroStatus = useMemo(() => macroStatus(todayPct), [todayPct]);
  // 宏量占比状态 → 中文结论，直接显示在 chip 上，避免只靠颜色判断
  const macroStatusLabel: Record<string, string> = { good: '达标', low: '偏低', high: '偏高' };
  const macroRangeText: Record<string, string> = { protein: '15–25%', fat: '20–30%', carbs: '45–65%' };
  const recent = useMemo(() => recentDailyTotals(meals, 7), [meals]);

  // 热量目标（从 profile 估算，或用 plan 里的）
  const calorieTarget = useMemo(() => {
    if (planCalorieTarget && planCalorieTarget > 0) return planCalorieTarget;
    if (!profile?.basic.height || !profile?.basic.weight || !profile?.basic.birthDate) return 2000;
    const age = new Date().getFullYear() - new Date(profile.basic.birthDate).getFullYear();
    return estimateCalorieTarget({
      gender: profile.basic.gender,
      age,
      height: profile.basic.height,
      weight: profile.basic.weight,
    });
  }, [planCalorieTarget, profile]);

  const advice = useMemo(() => mealAdvice(todayTotals, calorieTarget, todayPct), [todayTotals, calorieTarget, todayPct]);

  // 当前餐的草稿总量
  const draftTotals = useMemo(() => mealTotals({ id: '', date: today, meal: mealTab, foods: selectedFoods, createdAt: '' }), [selectedFoods, mealTab, today]);

  const categories = useMemo(() => CATEGORY_ORDER.filter((c) => FOODS.some((f) => f.category === c)), []);

  const filteredFoods = useMemo(() => {
    if (!searchText.trim()) {
      const all = foodsByCategory();
      return all[foodCategory] ?? [];
    }
    const q = searchText.trim();
    return FOODS.filter((f) => f.name.includes(q) || f.key.includes(q) || f.category.includes(q));
  }, [foodCategory, searchText]);

  const addFoodToDraft = (item: FoodItem) => {
    setSelectedFoods((cur) => {
      const existing = cur.find((f) => f.foodKey === item.key);
      if (existing) {
        return cur.map((f) =>
          f.foodKey === item.key ? { ...f, amount: +(f.amount + 0.25).toFixed(2) } : f,
        );
      }
      return [
        ...cur,
        {
          foodKey: item.key,
          name: item.name,
          amount: 1,
          calories: item.calories,
          protein: item.protein,
          fat: item.fat,
          carbs: item.carbs,
        },
      ];
    });
  };

  const saveCurrentMeal = async () => {
    if (selectedFoods.length === 0 && !photoId) {
      notify('请先选食物或拍一张照片');
      return;
    }
    const existing = meals.find((m) => m.date === today && m.meal === mealTab);
    const record: MealRecord = {
      id: existing?.id ?? uid(),
      date: today,
      meal: mealTab,
      photoId,
      foods: selectedFoods,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    onSaveMeal(record);
    notify(`${MEAL_LABELS[mealTab]}已保存 ✓`);
  };

  const deleteCurrentMeal = async () => {
    const existing = meals.find((m) => m.date === today && m.meal === mealTab);
    if (!existing) return;
    if (existing.photoId) {
      await deleteAttachment(existing.photoId);
    }
    onDeleteMeal(existing.id);
    notify(`${MEAL_LABELS[mealTab]}已删除`);
  };

  const handlePhotoFile = async (file: File) => {
    try {
      // 压缩：如果超过 2MB，缩到 1280px 最长边
      let source: File | Blob = file;
      if (file.size > 2 * 1024 * 1024) {
        const img = await createImageBitmap(file);
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          source = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.85) as unknown as Promise<Blob>);
        }
      }
      const meta = await saveAttachment(source instanceof File ? source : new File([source], file.name, { type: source.type }));
      // 如果之前有旧照片，先删
      if (photoId && photoId !== meta.id) await deleteAttachment(photoId);
      setPhotoId(meta.id);
      setPhotoUrl(URL.createObjectURL(source));
      notify(`照片已保存（${formatBytes(meta.size)}）`);
    } catch (e) {
      notify(`保存照片失败：${(e as Error).message}`);
    }
  };

  const todayByMeal = {
    breakfast: todayTotals.breakfast,
    lunch: todayTotals.lunch,
    dinner: todayTotals.dinner,
  };

  // ===== 口述录入 =====

  const clearVoiceTimer = () => {
    if (voiceTimerRef.current !== null) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
  };

  const handleVoiceBlob = async (blob: Blob) => {
    try {
      if (blob.size < 2000) {
        notify('录音太短，请再说一遍');
        return;
      }
      const text = await transcribeAudio(blob);
      if (!text) {
        notify('没有听清内容，请再试一次');
        return;
      }
      setVoiceText(text);
      const items = await parseMealText(text);
      const { entries, estimated } = itemsToFoods(items);
      if (entries.length === 0) {
        notify('没有识别出食物，试试说「吃了一个馒头大约50克」这样的描述');
        return;
      }
      setSelectedFoods((cur) => mergeVoiceEntries(cur, entries));
      notify(
        estimated > 0
          ? `已识别 ${entries.length} 项（其中 ${estimated} 项为 AI 估算），请核对后保存`
          : `已识别 ${entries.length} 项，请核对后保存`,
      );
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        notify('登录状态已失效，请到「我的」页面重新登录后再试');
      } else {
        notify(`识别失败：${err.message}`);
      }
    } finally {
      setVoiceState('idle');
    }
  };

  const startVoice = async () => {
    if (voiceState !== 'idle') return;
    // 口述识别依赖后端，必须先登录（同步 owner 存在说明登录过，仅作前置软检查）
    if (!getSyncOwner()) {
      notify('请先到「我的」页面登录账号，再使用口述识别');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify('当前浏览器不支持录音，请用手机或 Chrome/Safari 打开');
      return;
    }
    // 新一轮识别开始前清空上一轮的转写文本（含识别失败残留的乱码）
    setVoiceText('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickRecorderMime();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      voiceChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        void handleVoiceBlob(blob);
      };
      rec.start();
      recorderRef.current = rec;
      setVoiceSecs(0);
      setVoiceState('recording');
      voiceTimerRef.current = window.setInterval(() => setVoiceSecs((s) => s + 1), 1000);
    } catch {
      notify('无法访问麦克风，请检查浏览器权限设置');
    }
  };

  const stopVoice = () => {
    clearVoiceTimer();
    setVoiceState('processing');
    recorderRef.current?.stop();
    recorderRef.current = null;
  };

  // 录音到达上限自动停止
  useEffect(() => {
    if (voiceState === 'recording' && voiceSecs >= voiceLimitSeconds) stopVoice();
  }, [voiceSecs, voiceState]);

  // 卸载时清理录音资源
  useEffect(() => () => {
    clearVoiceTimer();
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const maxMealCal = Math.max(
    1,
    todayByMeal.breakfast.calories,
    todayByMeal.lunch.calories,
    todayByMeal.dinner.calories,
  );

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">Diet Record</div>
          <h1 className="page-title">饮食记录</h1>
          <div className="page-sub">
            早餐、午餐、晚餐各拍一张照片，选几样食物即可自动计算热量和营养结构。
          </div>
        </div>
      </div>

      {/* ===== 今日汇总卡片 ===== */}
      <Card>
        <div className="card-head pad">
          <div>
            <h3 className="card-title">今日汇总 · {today}</h3>
            <div className="card-sub">
              目标热量 ≈ {calorieTarget} kcal（基于档案估算；有干预计划则用其目标值）
            </div>
          </div>
          <Badge tone={todayTotals.calories === 0 ? 'neutral' : todayTotals.calories > calorieTarget * 1.2 ? 'warn' : 'good'}>
            {todayTotals.calories} / {calorieTarget} kcal
          </Badge>
        </div>
        <div className="card-body" style={{ paddingTop: 4 }}>
          {/* 三餐卡片：热量柱 + 该餐宏量营养素占比（柱状图/饼图可切换） */}
          <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', rowGap: 6 }}>
            <span className="tiny muted">三餐热量与宏量营养素占比（按 4/4/9 kcal/g 折算，每餐合计 100%）</span>
            <div className="pill-tabs">
              {([
                { key: 'bar', label: '柱状图' },
                { key: 'pie', label: '饼图' },
              ] as const).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`pill-tab${macroForm === f.key ? ' active' : ''}`}
                  title={
                    f.key === 'bar'
                      ? '柱状图：同一营养素在三餐之间的高低对比更直观'
                      : '饼图：更直观看出单餐内碳水/蛋白/脂肪的热量构成'
                  }
                  onClick={() => setMacroForm(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="meal-cards">
            {MEAL_TABS.map((mt) => {
              const t = todayByMeal[mt.key];
              const pctBar = Math.round((t.calories / maxMealCal) * 100);
              const isCurrent = mt.key === mealTab;
              return (
                <button
                  key={mt.key}
                  type="button"
                  className={`meal-bar meal-card${isCurrent ? ' current' : ''}`}
                  title={`点击切换到记录${mt.label}`}
                  onClick={() => setMealTab(mt.key)}
                >
                  <div className="meal-card-head">
                    <span className="meal-bar-label">
                      <Icon name={MEAL_ICON[mt.key]} size={14} />
                      {mt.label}
                    </span>
                    <span className="meal-card-cal">{t.calories > 0 ? `${t.calories} kcal` : '未记录'}</span>
                  </div>
                  <div className="meal-bar-track">
                    <div className="meal-bar-fill" style={{ height: `${pctBar}%` }} />
                  </div>
                  {t.calories > 0 ? (
                    <MealMacroChart kind={mt.key} totals={t} theme={theme} form={macroForm} />
                  ) : (
                    <div className="meal-macro-empty tiny muted" style={{ height: macroForm === 'pie' ? 196 : 150 }}>
                      未记录该餐
                    </div>
                  )}
                  <div className="meal-bar-macros tiny muted">
                    蛋白 {t.protein}g · 脂肪 {t.fat}g · 碳水 {t.carbs}g
                  </div>
                </button>
              );
            })}
          </div>

          {/* 三餐能量占比饼图：绿=达标 / 红=不足 / 橙=过量 / 灰=不评估 */}
          {todayTotals.calories > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="row-between" style={{ marginBottom: 4, flexWrap: 'wrap', rowGap: 2 }}>
                <span className="tiny muted">三餐能量占比（依据《中国居民膳食指南》）</span>
                <span className="tiny muted">{mealRangeText} · 绿 达标 / 红 不足 / 橙 过量</span>
              </div>
              <MealDistributionPie meals={todayTotals} theme={theme} />
              {mealsRecorded < 2 && (
                <Note tone="info" icon="info">
                  只记录了 {mealsRecorded} 餐，至少记录两餐后占比才有评估意义（灰色扇区表示暂不评估）。
                </Note>
              )}
            </div>
          )}

          {/* 宏量占比 + 进度条 */}
          {todayTotals.calories > 0 && (
            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span className="tiny muted">宏量营养素占比</span>
                <span className="tiny muted">健康区间：蛋白 15-25% · 脂肪 20-30% · 碳水 45-65%</span>
              </div>
              <div className="macro-pct-bar">
                <div className="macro-pct-fill protein" style={{ width: `${todayPct.protein}%` }} title={`蛋白 ${todayPct.protein}%`} />
                <div className="macro-pct-fill fat" style={{ width: `${todayPct.fat}%` }} title={`脂肪 ${todayPct.fat}%`} />
                <div className="macro-pct-fill carbs" style={{ width: `${todayPct.carbs}%` }} title={`碳水 ${todayPct.carbs}%`} />
              </div>
              <div className="row" style={{ gap: 12, marginTop: 6, fontSize: 12 }}>
                <span className={`macro-chip ${todayMacroStatus.protein}`} title={`健康区间 ${macroRangeText.protein}`}>
                  蛋白 {todayPct.protein}% {macroStatusLabel[todayMacroStatus.protein] ?? ''}
                </span>
                <span className={`macro-chip ${todayMacroStatus.fat}`} title={`健康区间 ${macroRangeText.fat}`}>
                  脂肪 {todayPct.fat}% {macroStatusLabel[todayMacroStatus.fat] ?? ''}
                </span>
                <span className={`macro-chip ${todayMacroStatus.carbs}`} title={`健康区间 ${macroRangeText.carbs}`}>
                  碳水 {todayPct.carbs}% {macroStatusLabel[todayMacroStatus.carbs] ?? ''}
                </span>
              </div>
            </div>
          )}

          {/* 建议 */}
          {todayTotals.calories > 0 && (
            <div style={{ marginTop: 14 }}>
              {advice.map((tip, i) => (
                <Note key={i} tone={i === 0 && diffPct(todayTotals.calories, calorieTarget) > 0.2 ? 'warn' : 'info'} icon={i === 0 ? 'info' : 'brain'}>
                  {tip}
                </Note>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* ===== 7 日热量趋势 ===== */}
      {meals.length > 0 && (
        <Card>
          <CardHead title="近 7 日热量趋势" sub={`每日总热量（kcal）· 目标 ${calorieTarget} kcal`} icon="trend" />
          <div className="card-body" style={{ paddingTop: 4 }}>
            <MiniLine
              theme={theme}
              data={recent.map((r) => ({ label: r.date.slice(5), value: r.calories }))}
              unit="kcal"
              decimals={0}
              label="近 7 日"
              height={180}
            />
          </div>
        </Card>
      )}

      {/* ===== 三餐录入 ===== */}
      <Card>
        <div className="card-head pad">
          <div>
            <h3 className="card-title">记录 {MEAL_LABELS[mealTab]}</h3>
            <div className="card-sub">
              拍张照片留证，从下方食物库里选几样。选中的食物自动汇总到下方。
            </div>
          </div>
        </div>

        {/* 三餐切换 */}
        <Tabs
          value={mealTab}
          onChange={(v) => setMealTab(v as MealKind)}
          items={MEAL_TABS.map((t) => ({ key: t.key, label: t.label }))}
        />

        {/* 拍照 + 口述录入：并列入口，悬浮显示用途说明 */}
        <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
          {photoUrl && (
            <div className="photo-preview" style={{ marginBottom: 10 }}>
              <img src={photoUrl} alt="餐品照片" />
              <div className="photo-overlay-actions">
                <Button variant="ghost" size="sm" title="重新拍一张照片替换当前照片" onClick={() => photoInputRef.current?.click()}>
                  换照片
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="删除这张餐品照片"
                  onClick={async () => {
                    if (photoId) {
                      await deleteAttachment(photoId);
                    }
                    setPhotoId(undefined);
                    setPhotoUrl(null);
                  }}
                >
                  移除
                </Button>
              </div>
            </div>
          )}
          <div className="head-actions">
            {!photoUrl && (
              <>
                <Button variant="outline" icon="camera" title="调用相机拍一张照片留证（非必需），照片仅保存在本机" onClick={() => photoInputRef.current?.click()}>
                  拍照识别
                </Button>
                <Button variant="outline" icon="upload" title="从手机相册选择一张照片留证" onClick={() => fileInputRef.current?.click()}>
                  从相册选
                </Button>
              </>
            )}
            {voiceState === 'idle' && (
              <Button variant="primary" icon="mic" title="说出这餐吃了什么，AI 自动识别并填入下方食物清单，可再修改" onClick={() => void startVoice()}>
                语音识别
              </Button>
            )}
            {voiceState === 'recording' && (
              <button type="button" className="voice-recording" onClick={stopVoice} title="正在录音，点击结束">
                <span className="voice-dot" />
                正在聆听… {voiceSecs}s / {voiceLimitSeconds}s · 点击结束
              </button>
            )}
            {voiceState === 'processing' && (
              <Button variant="outline" icon="brain" disabled title="AI 正在识别录音内容，请稍候">
                AI 识别中，请稍候…
              </Button>
            )}
          </div>
          {voiceText && (
            <div className="voice-text" style={{ marginTop: 10 }}>
              <Icon name="activity" size={13} />
              <span>“{voiceText}”</span>
            </div>
          )}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handlePhotoFile(f);
              e.target.value = '';
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handlePhotoFile(f);
              e.target.value = '';
            }}
          />
        </div>

        {/* 选中的食物列表 */}
        {selectedFoods.length > 0 && (
          <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="list-title" style={{ fontSize: 13, marginBottom: 8 }}>
              已选食物 {selectedFoods.length} 项 · 合计 {draftTotals.calories} kcal
            </div>
            <div className="food-selected-list">
              {selectedFoods.map((f, i) => (
                <SelectedFoodRow
                  key={i}
                  entry={f}
                  onChangeAmount={(a) => setSelectedFoods((cur) => cur.map((x, idx) => (idx === i ? { ...x, amount: a } : x)))}
                  onRemove={() => setSelectedFoods((cur) => cur.filter((_, idx) => idx !== i))}
                />
              ))}
              <div className="food-selected-total">
                <span>总热量</span>
                <b>{draftTotals.calories}</b>
                <span>kcal</span>
              </div>
            </div>
          </div>
        )}

        {/* 搜索 + 分类 + 食物卡片 */}
        <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
          <Field label="搜索食物（姓名、拼音、类别）" htmlFor="food-search" hint={`共 ${FOODS.length} 条常见中餐`}>
            <input
              id="food-search"
              className="input"
              value={searchText}
              placeholder="如：米饭、鸡胸肉、西兰花…"
              onChange={(e) => setSearchText(e.target.value)}
            />
          </Field>

          <CategoryTabs active={foodCategory} onChange={setFoodCategory} categories={categories} />

          {filteredFoods.length === 0 ? (
            <EmptyState icon="search" title="没有匹配的食物" desc="试试换个关键词，或从上方分类里选。" />
          ) : (
            <div className="food-grid">
              {filteredFoods.map((f) => (
                <FoodCard key={f.key} food={f} onAdd={addFoodToDraft} />
              ))}
            </div>
          )}
        </div>

        {/* 保存/删除 */}
        <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
          <div className="row-between wrap">
            <div className="row" style={{ gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 650 }}>
                草稿合计 {draftTotals.calories} kcal · 蛋白 {draftTotals.protein}g · 脂肪 {draftTotals.fat}g · 碳水 {draftTotals.carbs}g
              </span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {selectedFoods.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSelectedFoods([]);
                    notify('已清空草稿');
                  }}
                >
                  清空
                </Button>
              )}
              {meals.some((m) => m.date === today && m.meal === mealTab) && (
                <Button variant="ghost" onClick={() => void deleteCurrentMeal()}>
                  删除今日{MEAL_LABELS[mealTab]}
                </Button>
              )}
              <Button variant="primary" icon="save" onClick={() => void saveCurrentMeal()}>
                保存{MEAL_LABELS[mealTab]}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* ===== 历史记录 ===== */}
      {meals.length > 0 && (
        <Card>
          <CardHead title="历史记录" icon="calendar" />
          <div className="card-body" style={{ paddingTop: 4 }}>
            {(() => {
              const byDate: Record<string, MealRecord[]> = {};
              for (const m of meals) (byDate[m.date] ??= []).push(m);
              const dates = Object.keys(byDate).sort((a, b) => b.localeCompare(a)).slice(0, 14);
              return (
                <div className="history-list">
                  {dates.map((d) => {
                    const dTotals = dayTotals(meals, d);
                    return (
                      <div key={d} className="history-day">
                        <div className="history-day-head">
                          <span className="history-day-label">{d}</span>
                          <span className="history-day-total">{dTotals.calories} kcal</span>
                          <span className="history-day-macros tiny muted">
                            蛋白 {dTotals.protein}g · 脂肪 {dTotals.fat}g · 碳水 {dTotals.carbs}g
                          </span>
                        </div>
                        <div className="history-meals">
                          {(['breakfast', 'lunch', 'dinner'] as MealKind[]).map((mk) => {
                            const m = byDate[d].find((x) => x.meal === mk);
                            const t = mealTotals(m);
                            if (!m) return <div key={mk} className="history-meal empty">{MEAL_LABELS[mk]}：未记录</div>;
                            return (
                              <button
                                key={mk}
                                type="button"
                                className="history-meal"
                                onClick={() => {
                                  setMealTab(mk);
                                  setFoodCategory('主食');
                                }}
                              >
                                <strong>{MEAL_LABELS[mk]}</strong> · {m.foods.length} 项 · {t.calories} kcal
                                {m.note && <span className="tiny muted"> · {m.note}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </Card>
      )}
    </div>
  );
}

function diffPct(actual: number, target: number): number {
  if (!target) return 0;
  return (actual - target) / target;
}

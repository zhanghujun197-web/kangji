/**
 * 口述饮食录入（AI 语音识别）：把「说一句吃了什么」变成可编辑的食物条目。
 *
 * 链路：浏览器 MediaRecorder 录音 → POST /api/transcribe（服务器代理 TokenHub ASR，
 * Key 不出服务器）得到文字 → POST /api/parse-meal（LLM 解析）得到 [{食物名, 克数,
 * 每100g营养}] → 与本地食物库 foods.ts 匹配换算。匹配上的条目用食物库营养数据按
 * 克数折算 amount；匹配不上的直接用 AI 估算值（foodKey 前缀 ai:，UI 会提示）。
 *
 * 录音即用即弃：音频只在内存中转 base64 发给识别接口，不落 IndexedDB、不进同步数据。
 */
import { FOODS, type FoodItem } from '../data/foods';
import type { FoodEntry } from '../types';

export interface ParsedFood {
  name: string;
  grams: number;
  per100: { calories: number; protein: number; fat: number; carbs: number };
}

const MAX_VOICE_SECONDS = 30;

/** 口述时长上限 30 秒：到时自动停止录音并立即送识别 */
export const voiceLimitSeconds = MAX_VOICE_SECONDS;

/** iOS Safari 出 audio/mp4，Android/桌面出 webm/opus；ASR 侧自动识别格式 */
export function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  for (const t of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      /* 忽略个别浏览器不支持 isTypeSupported 的情况 */
    }
  }
  return undefined;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      // data:audio/xxx;base64,.... → 只留 base64 部分
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('读取录音失败'));
    reader.readAsDataURL(blob);
  });
}

/** 带登录 cookie 的 JSON 请求。与 sync.ts 的 api() 对齐：必须显式 credentials，
 *  否则 PWA 独立存储上下文（iOS 主屏 App 与 Safari cookie 隔离）下可能漏带会话。 */
async function postJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('无法连接服务器，请检查网络后重试'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = String((data as { message?: string }).message ?? `请求失败（${res.status}）`);
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data as T;
}

/** 录音 → 识别文本。blob 由调用方负责生成，这里只负责上传与解析响应 */
export async function transcribeAudio(blob: Blob): Promise<string> {
  const audio = await blobToBase64(blob);
  const { text } = await postJson<{ text: string }>('/api/transcribe', { audio });
  return String(text ?? '').trim();
}

/** 口述文本 → 结构化食物列表（后端 LLM 解析） */
export async function parseMealText(text: string): Promise<ParsedFood[]> {
  const { items } = await postJson<{ items: ParsedFood[] }>('/api/parse-meal', { text });
  return Array.isArray(items) ? items : [];
}

/**
 * 食物名 → 食物库条目。三层匹配：全等 → 互为包含 → 去掉量词修饰词后重试。
 * 例：「馒头」命中「白馒头」；「小米粥」直接命中；「老婆做的饼」匹配不到返回 null。
 */
export function matchFood(name: string): FoodItem | null {
  const q = name.trim();
  if (!q) return null;
  let hit = FOODS.find((f) => f.name === q);
  if (hit) return hit;
  hit = FOODS.find((f) => f.name.includes(q) || q.includes(f.name));
  if (hit) return hit;
  const stripped = q.replace(/[一颗个只碗杯碟份块片包盒碗大中小半热凉蒸煮炒炸凉拌家常]/gu, '');
  if (stripped && stripped !== q) return matchFood(stripped);
  return null;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface VoiceMatchResult {
  entries: FoodEntry[];
  /** 用 AI 估算营养的条目数（食物库里没有对应食物） */
  estimated: number;
}

/** 解析结果 → 可编辑的食物条目。匹配上按克数/标准分量折算 amount，匹配不上用 AI 每100g 估算 */
export function itemsToFoods(items: ParsedFood[]): VoiceMatchResult {
  const entries: FoodEntry[] = [];
  let estimated = 0;
  for (const it of items) {
    const grams = clamp(Number(it.grams) || 100, 1, 3000);
    const food = matchFood(it.name);
    if (food) {
      entries.push({
        foodKey: food.key,
        name: food.name,
        amount: round2(grams / food.grams),
        calories: food.calories,
        protein: food.protein,
        fat: food.fat,
        carbs: food.carbs,
      });
    } else {
      const p = it.per100 ?? { calories: 0, protein: 0, fat: 0, carbs: 0 };
      const k = grams / 100;
      entries.push({
        foodKey: `ai:${it.name}`,
        name: it.name,
        amount: 1,
        calories: round1(p.calories * k),
        protein: round1(p.protein * k),
        fat: round1(p.fat * k),
        carbs: round1(p.carbs * k),
      });
      estimated += 1;
    }
  }
  return { entries, estimated };
}

/** 口述识别结果合并进草稿：同名条目累加 amount，其余追加 */
export function mergeVoiceEntries(existing: FoodEntry[], incoming: FoodEntry[]): FoodEntry[] {
  const out = [...existing];
  for (const e of incoming) {
    const idx = out.findIndex((x) => x.foodKey === e.foodKey);
    if (idx >= 0) out[idx] = { ...out[idx], amount: round2(out[idx].amount + e.amount) };
    else out.push(e);
  }
  return out;
}

/**
 * 设备测量照片专用解析：血压计（收缩压/舒张压/心率）与身高体重秤（身高/体重/BMI）。
 * 与化验报告解析（parse.ts）隔离——设备液晶屏是短文本 + 大数字，直接套化验版式
 * 会把屏幕读数误判成「血红蛋白 -9020」之类的化验值。
 * 判定：去空白后 ≤100 字的短文本，且数值落在生理范围内才算设备读数。
 * 时间优先取屏显测量时间，其次读 JPEG EXIF 拍摄时间。
 */
import { makeItem } from './parse';
import type { ExamItem, Gender } from '../types';

export interface DeviceReading {
  kind: 'bp' | 'scale' | 'mixed';
  items: ExamItem[];
  /** 设备屏上显示的测量时间（若识别到），格式 YYYY-MM-DDTHH:mm */
  time?: string;
}

/** 屏显测量时间：2026-12-08 10:23 / 2026年12月8日 10:23 / 2026.12.8 10:23 */
const READING_TIME_RE =
  /(20\d{2})\s*[-年/.]\s*(\d{1,2})\s*[-月/.]\s*(\d{1,2})\s*日?\s+(\d{1,2})\s*[:：时]\s*(\d{2})/;

/** 生理安全范围：读数必须落在范围内，防止 OCR 误读出荒谬数字 */
const RANGES = {
  sbp: [60, 260],
  dbp: [30, 160],
  hr: [35, 220],
  height: [80, 250],
  weight: [20, 300],
  bmi: [8, 80],
} as const;

type RangeCode = keyof typeof RANGES;

/**
 * 七段数码管常被 OCR 读成形状相近的字母（I/l→1、S→5、O→0、T→7、B→8…）。
 * 只有整段字母都能映射时才转换，避免破坏 mmHg、PULSE、BMI、cm、kg 等正常单词。
 */
const LED_LETTERS: Record<string, string> = {
  O: '0',
  o: '0',
  Q: '0',
  D: '0',
  I: '1',
  l: '1',
  i: '1',
  L: '1',
  '|': '1',
  Z: '2',
  z: '2',
  S: '5',
  s: '5',
  G: '6',
  b: '6',
  T: '7',
  t: '7',
  B: '8',
  g: '9',
  q: '9',
};

function normalizeLedDigits(text: string): string {
  return text.replace(/[A-Za-z|]+/g, (token) => {
    const mapped = [...token].map((ch) => LED_LETTERS[ch]);
    return mapped.every((ch) => ch !== undefined) ? mapped.join('') : token;
  });
}

function inRange(code: RangeCode, v: number): boolean {
  const [low, high] = RANGES[code];
  return v >= low && v <= high;
}

function pushItem(items: ExamItem[], code: RangeCode, value: number, gender: Gender): void {
  const item = makeItem(code, value, gender);
  if (item) items.push(item);
}

function validTime(year: number, month: number, day: number, hour: number, minute: number): boolean {
  const now = new Date();
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour <= 23 &&
    minute <= 59 &&
    year >= 2015 &&
    year <= now.getFullYear() + 1
  );
}

/**
 * 血压读数：
 * 1. 成对写法「128/82」（要求高压 > 低压且差值 ≥10，排除日期、分数误判）
 * 2. 分开写法：SYS 128 / DIA 82 或 高压 128 / 低压 82
 * 3. 心率：脉搏/心率/PULSE/BPM 标签；都没有时取去掉血压对后的唯一 2-3 位整数
 */
function parseBp(text: string, items: ExamItem[], gender: Gender): void {
  let sbp: number | undefined;
  let dbp: number | undefined;
  for (const m of text.matchAll(/(?<!\d)(\d{2,3})\s*[/／]\s*(\d{2,3})(?!\d)/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > b && a - b >= 10 && inRange('sbp', a) && inRange('dbp', b)) {
      sbp = a;
      dbp = b;
      break;
    }
  }
  if (sbp === undefined || dbp === undefined) {
    const sys = text.match(/(?:SYS(?:TOLIC)?|高压|收缩压)\D{0,12}(?<!\d)(\d{2,3})(?!\d)/i);
    const dia = text.match(/(?:DIA(?:STOLIC)?|低压|舒张压)\D{0,12}(?<!\d)(\d{2,3})(?!\d)/i);
    if (sys && inRange('sbp', Number(sys[1]))) sbp = Number(sys[1]);
    if (dia && inRange('dbp', Number(dia[1]))) dbp = Number(dia[1]);
  }
  if (sbp === undefined || dbp === undefined) {
    // 屏幕上的「117/75」常被 OCR 读成「117 75」：找第一对符合生理范围的数字。
    // 出现身高/体重/BMI 字样说明是体秤读数，不能把 173/72 误当血压；
    // 数字过多（>6 个）说明不是设备屏，也不做猜测。
    const nums = [...text.matchAll(/(?<!\d)(\d{2,3})(?!\d)/g)].map((m) => Number(m[1]));
    const hasScaleLabel = /身高|体重|HEIGHT|WEIGHT|BMI|体质指数|身体质量指数|cm|kg/i.test(text);
    if (!hasScaleLabel && nums.length <= 6) {
      for (let i = 0; i < nums.length - 1; i++) {
        const a = nums[i];
        const b = nums[i + 1];
        if (a > b && a - b >= 10 && inRange('sbp', a) && inRange('dbp', b)) {
          if (sbp === undefined) sbp = a;
          if (dbp === undefined) dbp = b;
          break;
        }
      }
    }
  }

  if (sbp !== undefined) pushItem(items, 'sbp', sbp, gender);
  if (dbp !== undefined) pushItem(items, 'dbp', dbp, gender);

  let hr: number | undefined;
  const hrLabel = text.match(/(?:脉搏|心率|脉率|PULSE|PUL|BPM)\D{0,12}(?<!\d)(\d{2,3})(?!\d)/i);
  const hrUnit = text.match(/(?<!\d)(\d{2,3})\s*\/?\s*(?:bpm|次\/分)/i);
  if (hrLabel && inRange('hr', Number(hrLabel[1]))) hr = Number(hrLabel[1]);
  else if (hrUnit && inRange('hr', Number(hrUnit[1]))) hr = Number(hrUnit[1]);
  if (hr === undefined && sbp !== undefined && dbp !== undefined) {
    // 欧姆龙等设备在血压下方直接显示心率、没有标签：去掉血压对与日期时间后，
    // 剩下的候选数字里取最小值（脉搏通常小于血压，且不会与血压重复）。
    const rest = text
      .replace(/(?<!\d)(\d{2,3})\s*[/／]\s*(\d{2,3})(?!\d)/g, ' ')
      .replace(/20\d{2}\s*[-年/.]\s*\d{1,2}\s*[-月/.]\s*\d{1,2}\s*日?/g, ' ')
      .replace(/\d{1,2}\s*[:：时]\s*\d{2}/g, ' ');
    const nums = [...rest.matchAll(/(?<!\d)(\d{2,3})(?!\d)/g)]
      .map((m) => Number(m[1]))
      .filter((v) => inRange('hr', v) && v !== sbp && v !== dbp);
    if (nums.length) hr = Math.min(...nums);
  }
  if (hr !== undefined) pushItem(items, 'hr', hr, gender);
}

/**
 * 身高体重秤读数：支持「身高 173 cm」「体重 72.5 kg」「BMI 24.2」带标签写法，
 * 也支持只有数值 + 单位（173 cm / 72.5 kg）的无标签写法。
 * 返回是否识别出体秤数据；有身高 + 体重但缺 BMI 时自动补算。
 */
function parseScale(text: string, items: ExamItem[], gender: Gender): boolean {
  let height: number | undefined;
  let weight: number | undefined;
  let bmi: number | undefined;

  const bmiMatch = text.match(
    /(?:BMI|体重指数|体质指数|身体质量指数)\D{0,8}(?<!\d)(\d{2}(?:\.\d{1,2})?)(?!\d)/i,
  );
  if (bmiMatch && inRange('bmi', Number(bmiMatch[1]))) bmi = Number(bmiMatch[1]);

  const heightMatch =
    text.match(/(?:身高|HEIGHT|HT)\D{0,8}(?<!\d)(\d{2,3}(?:\.\d{1,2})?)(?!\d)/i) ??
    text.match(/(?<!\d)(\d{2,3}(?:\.\d{1,2})?)\s*cm/i);
  if (heightMatch && inRange('height', Number(heightMatch[1]))) height = Number(heightMatch[1]);

  // 「体重指数」不能被当成体重：负向断言排除「指数」
  const weightMatch =
    text.match(/(?:体重(?!指数)|WEIGHT|WT)\D{0,8}(?<!\d)(\d{2,3}(?:\.\d{1,2})?)(?!\d)/i) ??
    text.match(/(?<!\d)(\d{2,3}(?:\.\d{1,2})?)\s*kg/i);
  if (weightMatch && inRange('weight', Number(weightMatch[1]))) weight = Number(weightMatch[1]);

  if (height === undefined || weight === undefined) return false;

  if (bmi === undefined) {
    const computed = weight / (height / 100) ** 2;
    if (inRange('bmi', computed)) bmi = Math.round(computed * 10) / 10;
  }

  pushItem(items, 'height', height, gender);
  pushItem(items, 'weight', weight, gender);
  if (bmi !== undefined) pushItem(items, 'bmi', bmi, gender);
  return true;
}

/**
 * 尝试把 OCR 文本解析为设备测量读数。化验报告等整页文本（去空白 >100 字）
 * 直接返回 null，仍走 parse.ts 的化验版式解析。
 */
export function parseDeviceReadingText(rawText: string, gender: Gender = 'male'): DeviceReading | null {
  const text = normalizeLedDigits(rawText.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim());
  if (!text || text.replace(/\s/g, '').length > 100) return null;

  const items: ExamItem[] = [];
  parseBp(text, items, gender);
  const bpCount = items.length;
  const isScale = parseScale(text, items, gender);
  if (!items.length) return null;

  let time: string | undefined;
  const tm = text.match(READING_TIME_RE);
  if (tm) {
    const [year, month, day, hour, minute] = [
      Number(tm[1]),
      Number(tm[2]),
      Number(tm[3]),
      Number(tm[4]),
      Number(tm[5]),
    ];
    if (validTime(year, month, day, hour, minute)) {
      time = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(
        hour,
      ).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }

  return {
    kind: bpCount > 0 && isScale ? 'mixed' : bpCount > 0 ? 'bp' : 'scale',
    items,
    time,
  };
}

/* ---------- 备用通道：只读数字的 OCR 结果 ---------- */

/**
 * 主识别（中文模型）读不出数字时，用「只读数字」再识别一次。
 * 数字按屏幕自上而下排列：血压计为 收缩压、舒张压、脉搏；体秤为 身高、体重、BMI。
 * labelText 是主识别的文字，只用来判断是哪种设备（标签本身可能已被读花）。
 */
export function parseDeviceReadingDigits(
  digitText: string,
  labelText = '',
  gender: Gender = 'male',
): DeviceReading | null {
  const nums = [...digitText.matchAll(/\d+(?:\.\d+)?/g)]
    .map((m) => Number(m[0]))
    .filter((v) => Number.isFinite(v));
  if (!nums.length) return null;

  const labels = labelText.replace(/\s/g, '');
  const scaleHint = /身高|体重|BMI|体质指数/i.test(labels);
  const bpHint = /血压|收缩|舒张|脉搏|心率|mmHg/i.test(labels);
  const items: ExamItem[] = [];

  // 血压计屏幕自上而下是「收缩压、舒张压、脉搏」：有血压类汉字时按顺序取值，
  // 比让数字两两配对更可靠（OCR 偶尔把相邻数字粘在一起时也不会整体错位）
  if (bpHint && !scaleHint) {
    const sbp = inRange('sbp', nums[0]) ? nums[0] : undefined;
    const dbp = nums.length > 1 && inRange('dbp', nums[1]) ? nums[1] : undefined;
    const hr = nums.length > 2 && inRange('hr', nums[2]) ? nums[2] : undefined;
    if (sbp !== undefined) pushItem(items, 'sbp', sbp, gender);
    if (dbp !== undefined) pushItem(items, 'dbp', dbp, gender);
    if (hr !== undefined) pushItem(items, 'hr', hr, gender);
    if (items.length) return { kind: 'bp', items };
  }

  // 血压：找第一对「高压 > 低压」的合法数字（数值必须落在生理范围内）
  for (let i = 0; i < nums.length - 1; i++) {
    const a = nums[i];
    const b = nums[i + 1];
    if (a > b && a - b >= 10 && inRange('sbp', a) && inRange('dbp', b)) {
      if (!scaleHint) {
        pushItem(items, 'sbp', a, gender);
        pushItem(items, 'dbp', b, gender);
        const rest = nums.filter(
          (v, idx) => idx !== i && idx !== i + 1 && inRange('hr', v) && v !== a && v !== b,
        );
        if (rest.length) pushItem(items, 'hr', Math.min(...rest), gender);
        return { kind: 'bp', items };
      }
      break;
    }
  }

  // 体秤：屏幕自上而下是身高、体重、BMI。小数点常被 OCR 丢掉（1730/725/242），
  // 此时整体除以 10 再校验范围。没有中文标签时，靠数值范围判断是否像体秤读数。
  const scaled = nums.map((v) => v / 10);
  const scaleLike =
    scaled.length >= 2 &&
    inRange('height', scaled[0]) &&
    inRange('weight', scaled[1]) &&
    (scaled.length < 3 || inRange('bmi', scaled[2]));
  if (scaleHint || (!bpHint && scaleLike)) {
    const vals =
      !inRange('height', nums[0]) && inRange('height', nums[0] / 10) ? scaled : nums;
    const round1 = (v: number) => Math.round(v * 10) / 10;
    const height = inRange('height', vals[0]) ? round1(vals[0]) : undefined;
    const weight = vals.length > 1 && inRange('weight', vals[1]) ? round1(vals[1]) : undefined;
    const bmiRaw = vals.length > 2 && inRange('bmi', vals[2]) ? round1(vals[2]) : undefined;
    if (height !== undefined && weight !== undefined) {
      pushItem(items, 'height', height, gender);
      pushItem(items, 'weight', weight, gender);
      let bmi = bmiRaw;
      if (bmi === undefined) {
        const computed = weight / (height / 100) ** 2;
        if (inRange('bmi', computed)) bmi = Math.round(computed * 10) / 10;
      }
      if (bmi !== undefined) pushItem(items, 'bmi', bmi, gender);
      return { kind: 'scale', items };
    }
  }

  return null;
}

/* ---------- JPEG EXIF 拍摄时间 ---------- */

function normalizeExifTime(raw: string): string | undefined {
  const m = raw.trim().match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return undefined;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  if (!validTime(y, mo, d, h, mi)) return undefined;
  return `${y}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
}

function isExifHeader(dv: DataView, pos: number): boolean {
  return (
    dv.getUint8(pos) === 0x45 &&
    dv.getUint8(pos + 1) === 0x78 &&
    dv.getUint8(pos + 2) === 0x69 &&
    dv.getUint8(pos + 3) === 0x66 &&
    dv.getUint8(pos + 4) === 0x00 &&
    dv.getUint8(pos + 5) === 0x00
  );
}

/** 从 TIFF 结构的 IFD 读取 ASCII 时间字段（0x9003 拍摄 / 0x9004 创建 / 0x0132 修改） */
function readExifTime(dv: DataView, tiffStart: number): string | undefined {
  const byteOrder = dv.getUint16(tiffStart);
  const little = byteOrder === 0x4949;
  if (!little && byteOrder !== 0x4d4d) return undefined;
  const u16 = (pos: number) => dv.getUint16(pos, little);
  const u32 = (pos: number) => dv.getUint32(pos, little);
  if (u16(tiffStart + 2) !== 0x2a) return undefined;
  const ifd0 = tiffStart + u32(tiffStart + 4);
  if (ifd0 + 2 > dv.byteLength) return undefined;

  const readIfd = (start: number) => {
    const ascii = new Map<number, string>();
    const long = new Map<number, number>();
    if (start + 2 > dv.byteLength) return { ascii, long };
    const count = u16(start);
    for (let i = 0; i < count; i++) {
      const entry = start + 2 + i * 12;
      if (entry + 12 > dv.byteLength) break;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const numValues = u32(entry + 4);
      if (type === 2 && numValues > 0) {
        const valueOffset = numValues > 4 ? tiffStart + u32(entry + 8) : entry + 8;
        if (valueOffset + numValues > dv.byteLength) continue;
        let s = '';
        for (let c = 0; c < numValues - 1; c++) s += String.fromCharCode(dv.getUint8(valueOffset + c));
        ascii.set(tag, s);
      } else if (type === 4 && numValues === 1) {
        long.set(tag, u32(entry + 8));
      }
    }
    return { ascii, long };
  };

  const ifd0Entries = readIfd(ifd0);
  const exifOffset = ifd0Entries.long.get(0x8769);
  if (exifOffset !== undefined) {
    const exifEntries = readIfd(tiffStart + exifOffset);
    const t = exifEntries.ascii.get(0x9003) ?? exifEntries.ascii.get(0x9004);
    const normalized = t ? normalizeExifTime(t) : undefined;
    if (normalized) return normalized;
  }
  const modified = ifd0Entries.ascii.get(0x0132);
  return modified ? normalizeExifTime(modified) : undefined;
}

/** 读照片 EXIF 拍摄时间（DateTimeOriginal 优先）。非 JPEG / 无 EXIF 返回 undefined。 */
export async function extractImageTakenTime(blob: Blob): Promise<string | undefined> {
  try {
    const head = await blob.slice(0, 256 * 1024).arrayBuffer();
    const dv = new DataView(head);
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return undefined;
    let pos = 2;
    while (pos + 4 <= dv.byteLength) {
      const marker = dv.getUint16(pos);
      if ((marker & 0xff00) !== 0xff00) return undefined;
      if (marker === 0xffda || marker === 0xffd9) return undefined;
      const length = dv.getUint16(pos + 2);
      if (marker === 0xffe1 && pos + 10 <= dv.byteLength && isExifHeader(dv, pos + 4)) {
        return readExifTime(dv, pos + 10);
      }
      pos += 2 + length;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/* ---------- 云端读屏（服务器视觉模型） ---------- */

export interface CloudReading {
  kind: 'bp' | 'scale' | 'mixed';
  sbp: number | null;
  dbp: number | null;
  hr: number | null;
  height: number | null;
  weight: number | null;
  bmi: number | null;
  /** 屏显测量时间，格式 YYYY-MM-DDTHH:mm；没识别到为空串 */
  time: string;
  confidence: number | null;
}

/** 云端读数 → 指标项；缺 BMI 时按身高体重补算 */
export function readingToItems(reading: CloudReading, gender: Gender): ExamItem[] {
  const items: ExamItem[] = [];
  if (reading.sbp !== null) pushItem(items, 'sbp', reading.sbp, gender);
  if (reading.dbp !== null) pushItem(items, 'dbp', reading.dbp, gender);
  if (reading.hr !== null) pushItem(items, 'hr', reading.hr, gender);
  if (reading.height !== null) pushItem(items, 'height', reading.height, gender);
  if (reading.weight !== null) pushItem(items, 'weight', reading.weight, gender);
  if (reading.bmi !== null) {
    pushItem(items, 'bmi', reading.bmi, gender);
  } else if (reading.height !== null && reading.weight !== null) {
    const computed = reading.weight / (reading.height / 100) ** 2;
    if (inRange('bmi', computed)) pushItem(items, 'bmi', Math.round(computed * 10) / 10, gender);
  }
  return items;
}

/** 手机原图压到长边 1100px 再上传：够模型看清屏幕，又不会让请求过大 */
async function photoToDataUrl(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1100;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法处理照片');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * 上传照片到自家服务器做视觉识别（Key 只在服务器，照片仅用于本次识别、不落盘）。
 * 未登录、断网、服务异常都会抛错，由调用方决定是否退回本机 OCR。
 */
export async function readDevicePhotoByCloud(file: Blob): Promise<CloudReading> {
  const image = await photoToDataUrl(file);
  let res: Response;
  try {
    res = await fetch('/api/read-device', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image }),
    });
  } catch {
    throw Object.assign(new Error('无法连接服务器，请检查网络'), { status: 0 });
  }
  const data = (await res.json().catch(() => ({}))) as { reading?: CloudReading; message?: string };
  if (!res.ok || !data.reading) {
    throw Object.assign(new Error(data.message ?? `识别失败（${res.status}）`), { status: res.status });
  }
  return data.reading;
}

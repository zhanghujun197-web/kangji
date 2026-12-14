/**
 * 康迹 · 跨设备同步服务（本地版）
 *
 * - 只用 Node 内置模块，无第三方依赖
 * - 数据落盘到 server/data/db.json（已加入 .gitignore）
 * - 服务器只保存登录凭据的 PBKDF2 结果与 AES-GCM 密文，无法看到密码或健康数据
 *
 * 启动：node server/index.mjs （默认 8787 端口）
 */
import { createServer } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.KANGJI_DATA_DIR || path.join(DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SNAPSHOT_DIR = path.join(DATA_DIR, 'snapshots');
const PORT = Number(process.env.PORT || 8787);
// 默认监听 0.0.0.0 以支持局域网内跨设备访问；可用 KANGJI_HOST 覆盖（如锁回 127.0.0.1）
const HOST = process.env.KANGJI_HOST || '0.0.0.0';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const COOKIE_NAME = 'kangji_sid';

// ===== AI 助手（口述饮食记录）=====
// TokenHub 数据面网关（OpenAI 兼容）。Key 只放服务器环境变量，不下发前端；
// 两个 AI 接口都要求登录态，避免被匿名请求刷 token。
const AI_KEY = process.env.KANGJI_AI_KEY || '';
const AI_BASE = process.env.KANGJI_AI_BASE || 'https://tokenhub.tencentmaas.com/v1';
const ASR_MODEL = process.env.KANGJI_ASR_MODEL || 'hy-asr-3.0-preview';
const PARSE_MODEL = process.env.KANGJI_PARSE_MODEL || 'glm-5.3-flash';
// 设备读数识别走视觉理解模型（glm-5.3-flash 已支持图片输入），可单独覆盖
const VISION_MODEL = process.env.KANGJI_VISION_MODEL || PARSE_MODEL;
const AI_TIMEOUT_MS = 60_000;
// ASR 音频 base64 上限（约 60 秒 16kHz 单声道 wav ≈ 1.9MB → base64 2.5MB）
const MAX_AUDIO_B64_BYTES = 6 * 1024 * 1024;
// 设备照片 base64 上限（前端已压到长边 1100px，正常 300KB 左右）
const MAX_IMAGE_B64_BYTES = 8 * 1024 * 1024;

/** @type {{users: Record<string, any>, sessions: Record<string, {usernameKey: string, expiresAt: number}>}} */
let db = { users: {}, sessions: {} };
let writeChain = Promise.resolve();

async function loadDb() {
  await mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    db = {
      users: parsed.users ?? {},
      sessions: parsed.sessions ?? {},
    };
  } catch {
    db = { users: {}, sessions: {} };
  }
}

function saveDb() {
  // 串行化写入，避免并发请求互相覆盖；先写临时文件再原子改名
  writeChain = writeChain.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = `${DB_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
    await rename(tmp, DB_FILE);
  }).catch((err) => {
    console.error('[kangji-sync] 写入数据失败', err);
  });
  return writeChain;
}

function snapshotStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** 手动同步时另存当前密文快照：注册用户名+同步时间.json（服务端无法解密，仅保存密文） */
async function saveSnapshotFile(user, meta) {
  const safeName = user.username.replace(/[^\p{L}\p{N}_-]/gu, '_');
  const file = path.join(SNAPSHOT_DIR, `${safeName}-${snapshotStamp()}.json`);
  await mkdir(SNAPSHOT_DIR, { recursive: true });
  const content = {
    username: user.username,
    syncedAt: meta.updatedAt,
    version: meta.version,
    iv: user.sync.iv,
    ciphertext: user.sync.ciphertext,
  };
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(content, null, 2), 'utf8');
  await rename(tmp, file);
  return file;
}

function json(res, status, body) {
  const payload = JSON.stringify(body ?? {});
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('请求格式错误'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function normalizeUsername(raw) {
  return String(raw ?? '').trim().normalize('NFKC');
}

function validUsername(name) {
  const len = Array.from(name).length;
  return len >= 2 && len <= 24 && /^[\p{L}\p{N}_-]+$/u.test(name);
}

function usernameKeyOf(name) {
  return `u${createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 24)}`;
}

function metaOf(user) {
  return { version: user.sync.version ?? 0, updatedAt: user.sync.updatedAt ?? null };
}

function sessionPayload(user) {
  return {
    user: {
      username: user.username,
      usernameKey: user.usernameKey,
      encSalt: user.encSalt,
      kdf: user.kdf,
    },
    sync: metaOf(user),
  };
}

/**
 * 恒定时间比较两个 base64 编码的等长凭据（authHash）。
 * 前端 deriveAuthHash（src/lib/crypto.ts）输出的是 base64，因此这里必须按 base64 解码；
 * 若误按 hex 解码，非 hex 字符会被丢弃得到空 buffer，导致登录比对恒为失败。
 */
function safeEqualB64(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'base64');
  const bufB = Buffer.from(b, 'base64');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * 是否应为会话 cookie 加上 Secure 属性。
 *
 * Secure cookie 只会在 HTTPS 下被浏览器存储与回传。本服务默认跑在 HTTP（本地/局域网），
 * 若无条件开启 Secure 会导致浏览器不落盘/不回传 cookie，登录态直接失效。因此只在确认
 * 为安全通道时开启，做到“生产安全”与“本地可用”兼顾：
 *   1. 显式环境变量 KANGJI_COOKIE_SECURE=1（已知 HTTPS 部署，或代理未透传 proto 时强制开启）
 *   2. 直连 TLS（req.socket.encrypted，需 https.createServer）
 *   3. 反向代理终止 TLS 并透传 x-forwarded-proto: https
 */
function isSecureChannel(req) {
  const force = process.env.KANGJI_COOKIE_SECURE;
  if (force === '1' || force === 'true') return true;
  if (req.socket?.encrypted) return true;
  const fwd = req.headers['x-forwarded-proto'];
  if (fwd) {
    // 多跳时代理可能追加为逗号分隔列表，取最左（离客户端最近）的协议
    const proto = String(fwd).split(',')[0].trim().toLowerCase();
    if (proto === 'https') return true;
  }
  return false;
}

function buildSessionCookie(token, maxAge, secure) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function createSession(req, res, usernameKey) {
  const token = randomBytes(32).toString('hex');
  db.sessions[token] = { usernameKey, expiresAt: Date.now() + SESSION_TTL_MS };
  res.setHeader(
    'Set-Cookie',
    buildSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000), isSecureChannel(req)),
  );
  saveDb();
}

function currentUser(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const session = db.sessions[token];
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    delete db.sessions[token];
    saveDb();
    return null;
  }
  const user = db.users[session.usernameKey];
  return user ?? null;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) {
    json(res, 401, { error: 'unauthorized', message: '登录状态已失效，请重新登录' });
    return null;
  }
  return user;
}

// ===== TokenHub AI 调用 =====

async function callTokenHub(pathname, body) {
  if (!AI_KEY) {
    throw Object.assign(new Error('AI 服务未配置（缺少 KANGJI_AI_KEY）'), { status: 503 });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${AI_BASE}${pathname}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${AI_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error('AI 服务响应超时，请缩短录音后重试'), { status: 504 });
    }
    throw Object.assign(new Error('无法连接 AI 服务'), { status: 502 });
  } finally {
    clearTimeout(timer);
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = payload?.error?.message_zh || payload?.error?.message || `AI 服务返回 ${res.status}`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
  return payload;
}

/** LLM 有时会用 ```json 围栏包住结果，剥掉后取第一个 JSON 起点 */
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : text).trim();
  const starts = ['[', '{'].map((c) => raw.indexOf(c)).filter((i) => i >= 0);
  if (starts.length === 0) throw new Error('no json');
  return JSON.parse(raw.slice(Math.min(...starts)));
}

const PARSE_SYSTEM_PROMPT = [
  '你是饮食记录解析器。从用户口述中提取每一种吃下去的食物/饮料，输出 JSON 数组：',
  '[{"name":"标准中文食物名","grams":估算克数,"per100":{"calories":每100g热量,"protein":每100g蛋白质克数,"fat":每100g脂肪克数,"carbs":每100g碳水克数}}]',
  '规则：',
  '- 用户明确说出的克数优先；没说克数按常见份量估算（米饭一碗150g、鸡蛋一个50g、苹果一个200g、牛奶一杯250g）',
  '- per100 按《中国食物成分表》常见熟食值估算，给合理近似值即可',
  '- 最多 12 项；汤、饮料、零食也要算',
  '- 只输出 JSON，不要解释',
].join('\n');

function normalizeParsedItems(items) {
  if (!Array.isArray(items)) return [];
  const num = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);
  return items.slice(0, 12).map((it) => ({
    name: String(it?.name ?? '').trim().slice(0, 40),
    grams: Math.min(3000, Math.max(1, Math.round(num(it?.grams, 100)))),
    per100: {
      calories: Math.round(num(it?.per100?.calories) * 10) / 10,
      protein: Math.round(num(it?.per100?.protein) * 10) / 10,
      fat: Math.round(num(it?.per100?.fat) * 10) / 10,
      carbs: Math.round(num(it?.per100?.carbs) * 10) / 10,
    },
  })).filter((it) => it.name);
}

// ===== 设备读数识别（血压计 / 身高体重秤屏幕照片）=====

const READ_DEVICE_PROMPT = [
  '你是家用医疗设备（电子血压计 / 身高体重秤）的屏幕读屏器。',
  '照片中央是一块液晶/数码管显示屏，上面用大数字显示测量结果。',
  '【极其重要】只读取屏幕上点亮显示的数字。设备机身上、屏幕周围印刷或蚀刻的说明文字',
  '（例如“请将肘部放置于…”“饮酒”“吸烟”“测量说明”“注意事项”等）一律忽略，不要读取，不要复述。',
  '血压计屏幕通常自上而下三行：收缩压、舒张压、脉搏（屏幕显示 072 即为 72，忽略前导零）。',
  '身高体重秤屏幕通常自上而下三行：身高 cm、体重 kg、BMI。',
  '屏幕没有的字段填 null；确实看不清的数字也填 null，不要编造、不要输出说明文字。',
  '严格只输出一个 JSON 对象，不要输出任何 JSON 之外的字符：',
  '{"kind":"bp|scale|mixed","sbp":收缩压或null,"dbp":舒张压或null,"hr":脉搏心率或null,"height":身高cm或null,"weight":体重kg或null,"bmi":BMI或null,"time":"YYYY-MM-DDTHH:mm或null","confidence":0到1的小数}',
].join('\n');

/** 服务端兜底校验：超出人体生理范围的数值一律丢弃，避免模型读错后写入错误数据 */
function normalizeDeviceReading(raw) {
  const fit = (v, lo, hi) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
  };
  const kind = ['bp', 'scale', 'mixed'].includes(raw?.kind) ? raw.kind : 'mixed';
  const time = typeof raw?.time === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw.time.trim())
    ? raw.time.trim()
    : '';
  const round1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
  return {
    kind,
    sbp: fit(raw?.sbp, 60, 260),
    dbp: fit(raw?.dbp, 30, 160),
    hr: fit(raw?.hr, 35, 220),
    height: fit(raw?.height, 80, 250),
    weight: round1(fit(raw?.weight, 20, 300)),
    bmi: round1(fit(raw?.bmi, 8, 80)),
    time,
    confidence: Number.isFinite(Number(raw?.confidence)) ? Math.min(1, Math.max(0, Number(raw.confidence))) : null,
  };
}

async function handle(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;

  if (route === 'GET /api/health') {
    return json(res, 200, { ok: true, service: 'kangji-sync' });
  }

  if (route === 'POST /api/auth/start') {
    const body = await readBody(req);
    const username = normalizeUsername(body.username);
    if (!validUsername(username)) {
      return json(res, 400, { error: 'invalid_username', message: '用户名格式不正确' });
    }
    const user = db.users[usernameKeyOf(username)];
    if (!user) {
      return json(res, 404, { error: 'not_found', message: '该用户名尚未注册，请先注册新账号' });
    }
    return json(res, 200, { authSalt: user.authSalt, encSalt: user.encSalt, kdf: user.kdf });
  }

  if (route === 'POST /api/auth/register') {
    const body = await readBody(req);
    const username = normalizeUsername(body.username);
    const { authHash, authSalt, encSalt } = body;
    const kdf = Number(body.kdf) || 210000;
    if (!validUsername(username)) {
      return json(res, 400, { error: 'invalid_username', message: '用户名格式不正确' });
    }
    if (typeof authHash !== 'string' || typeof authSalt !== 'string' || typeof encSalt !== 'string') {
      return json(res, 400, { error: 'invalid_payload', message: '注册参数不完整' });
    }
    const usernameKey = usernameKeyOf(username);
    if (db.users[usernameKey]) {
      return json(res, 409, { error: 'exists', message: '该用户名已被注册，请直接登录' });
    }
    const user = {
      username,
      usernameKey,
      authSalt,
      encSalt,
      kdf,
      authHash,
      createdAt: new Date().toISOString(),
      sync: { version: 0, updatedAt: null, iv: null, ciphertext: null },
    };
    db.users[usernameKey] = user;
    await saveDb();
    createSession(req, res, usernameKey);
    return json(res, 200, sessionPayload(user));
  }

  if (route === 'POST /api/auth/login') {
    const body = await readBody(req);
    const username = normalizeUsername(body.username);
    const usernameKey = usernameKeyOf(username);
    const user = db.users[usernameKey];
    if (!user || !safeEqualB64(user.authHash, String(body.authHash ?? ''))) {
      return json(res, 401, { error: 'invalid_credentials', message: '用户名或密码错误' });
    }
    createSession(req, res, usernameKey);
    return json(res, 200, sessionPayload(user));
  }

  if (route === 'GET /api/auth/me') {
    const user = currentUser(req);
    if (!user) {
      return json(res, 401, { error: 'unauthorized', message: '未登录' });
    }
    return json(res, 200, sessionPayload(user));
  }

  if (route === 'POST /api/auth/logout') {
    const token = parseCookies(req)[COOKIE_NAME];
    if (token) {
      delete db.sessions[token];
      saveDb();
    }
    res.setHeader('Set-Cookie', buildSessionCookie('', 0, isSecureChannel(req)));
    return json(res, 200, { ok: true });
  }

  if (route === 'GET /api/sync/meta') {
    const user = requireUser(req, res);
    if (!user) return;
    return json(res, 200, metaOf(user));
  }

  if (route === 'GET /api/sync') {
    const user = requireUser(req, res);
    if (!user) return;
    const { version, updatedAt, iv, ciphertext } = user.sync;
    return json(res, 200, { version: version ?? 0, updatedAt: updatedAt ?? null, iv: iv ?? null, ciphertext: ciphertext ?? null });
  }

  if (route === 'PUT /api/sync') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const baseVersion = Number(body.baseVersion) || 0;
    const version = user.sync.version ?? 0;
    if (baseVersion !== version) {
      return json(res, 409, { error: 'conflict', message: '云端数据已更新，请重新合并后再上传' });
    }
    if (typeof body.iv !== 'string' || typeof body.ciphertext !== 'string') {
      return json(res, 400, { error: 'invalid_payload', message: '同步内容格式错误' });
    }
    user.sync = {
      version: version + 1,
      updatedAt: new Date().toISOString(),
      iv: body.iv,
      ciphertext: body.ciphertext,
    };
    await saveDb();
    if (body.saveSnapshot === true) {
      try {
        const file = await saveSnapshotFile(user, metaOf(user));
        console.log(`[kangji-sync] 已保存同步快照 ${file}`);
      } catch (err) {
        console.error('[kangji-sync] 写入同步快照失败', err);
      }
    }
    return json(res, 200, metaOf(user));
  }

  // ===== AI 助手：口述饮食记录 =====

  // 语音转文字：前端录音 base64 → TokenHub ASR（同步）
  if (route === 'POST /api/transcribe') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const audio = typeof body.audio === 'string' ? body.audio.replace(/^data:[^,]+,/, '') : '';
    if (!audio) {
      return json(res, 400, { error: 'invalid_payload', message: '缺少音频数据' });
    }
    if (audio.length > MAX_AUDIO_B64_BYTES) {
      return json(res, 413, { error: 'too_large', message: '录音太长，请控制在 60 秒内' });
    }
    const payload = await callTokenHub('/wand/asrproxy/sync_transcribe', { model: ASR_MODEL, data: audio });
    const text = String(payload?.output?.text ?? '').trim();
    return json(res, 200, { text });
  }

  // 口述文本解析：转写文本 → LLM → 结构化食物列表（克数 + 每100g营养估算）
  if (route === 'POST /api/parse-meal') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const text = String(body.text ?? '').trim().slice(0, 500);
    if (!text) {
      return json(res, 400, { error: 'invalid_payload', message: '缺少识别文本' });
    }
    const payload = await callTokenHub('/chat/completions', {
      model: PARSE_MODEL,
      messages: [
        { role: 'system', content: PARSE_SYSTEM_PROMPT },
        { role: 'user', content: text },
      ],
      temperature: 0.1,
      max_tokens: 1500,
    });
    const content = String(payload?.choices?.[0]?.message?.content ?? '');
    let items;
    try {
      items = normalizeParsedItems(extractJson(content));
    } catch {
      return json(res, 502, { error: 'parse_failed', message: 'AI 未能解析出口述内容，请换个说法再试' });
    }
    return json(res, 200, { items });
  }

  // 设备读数识别：血压计/体秤屏幕照片 → 视觉模型读屏 → 结构化数值（人工确认后才入库）
  if (route === 'POST /api/read-device') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const image = typeof body.image === 'string' ? body.image : '';
    if (!image.startsWith('data:image/')) {
      return json(res, 400, { error: 'invalid_payload', message: '缺少照片数据' });
    }
    if (image.length > MAX_IMAGE_B64_BYTES) {
      return json(res, 413, { error: 'too_large', message: '照片太大，请压缩后重试' });
    }
    const baseBody = {
      model: VISION_MODEL,
      messages: [
        { role: 'system', content: READ_DEVICE_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: '读取这张照片里设备屏幕上点亮的测量数字，只输出 JSON。' },
            { type: 'image_url', image_url: { url: image } },
          ],
        },
      ],
      temperature: 0,
      max_tokens: 400,
    };
    // 强制模型输出 JSON（不再返回“没看清”之类的散文导致解析失败）；
    // 若该模型/接入点不支持 response_format，会返回 400→被转成 502，降级重试一次不带该参数。
    let payload;
    try {
      payload = await callTokenHub('/chat/completions', {
        ...baseBody,
        response_format: { type: 'json_object' },
      });
    } catch (err) {
      if (err?.status === 502) {
        payload = await callTokenHub('/chat/completions', baseBody);
      } else {
        throw err;
      }
    }
    const content = String(payload?.choices?.[0]?.message?.content ?? '');
    let data;
    try {
      data = extractJson(content);
    } catch {
      // 记录模型原文便于定位：是没看清、返回散文，还是被印刷文字干扰
      console.error('[read-device] 模型未返回 JSON，原文：', content.slice(0, 500));
      return json(res, 502, { error: 'parse_failed', message: '没能识别出屏幕读数，请拍清晰一点、让数字占满画面再试' });
    }
    const reading = normalizeDeviceReading(data);
    if (reading.sbp === null && reading.height === null && !reading.time) {
      console.error('[read-device] 模型返回空读数，原文：', content.slice(0, 500));
      return json(res, 502, { error: 'no_reading', message: '照片里没有看清读数，请重拍' });
    }
    return json(res, 200, { reading });
  }

  json(res, 404, { error: 'not_found', message: '接口不存在' });
}

const server = createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = err?.status ?? 500;
    if (status >= 500) console.error('[kangji-sync] 请求处理失败', err);
    if (!res.headersSent) json(res, status, { error: 'server_error', message: err?.message || '服务异常' });
    else res.end();
  });
});

await loadDb();
server.listen(PORT, HOST, () => {
  console.log(`[kangji-sync] 同步服务已启动 http://${HOST}:${PORT}`);
  console.log(`[kangji-sync] 数据文件 ${DB_FILE}`);
});

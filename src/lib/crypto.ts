// 端到端加密工具：密码与派生密钥只在本机内存 / IndexedDB 中存在。
// 服务器只接收 authHash（由密码派生）与密文，无法还原密码或健康数据。

const enc = new TextEncoder();
const dec = new TextDecoder();

type Bytes = Uint8Array<ArrayBuffer>;

export const AUTH_ITERATIONS = 150_000;
export const ENC_ITERATIONS = 210_000;

function bytesToB64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64ToBytes(value: string): Bytes {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function randomBytes(length: number): Bytes {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

export function randomToken(length = 16): string {
  return bytesToB64(randomBytes(length)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomSalt(bytes = 16): string {
  return bytesToB64(randomBytes(bytes));
}

export function subtleAvailable(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle;
}

async function pbkdf2(password: string, saltB64: string, iterations: number, usage: 'auth' | 'key'): Promise<CryptoKey | ArrayBuffer> {
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  const salt = b64ToBytes(saltB64);
  if (usage === 'auth') {
    return crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, baseKey, 256);
  }
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** 由密码派生登录凭据。服务器只看到这个值，看不到密码本身。 */
export async function deriveAuthHash(password: string, authSalt: string): Promise<string> {
  const bits = (await pbkdf2(password, authSalt, AUTH_ITERATIONS, 'auth')) as ArrayBuffer;
  return bytesToB64(new Uint8Array(bits));
}

/** 由密码派生 AES-256-GCM 密钥，仅用于本机加解密同步数据。 */
export async function deriveEncKey(password: string, encSalt: string, iterations = ENC_ITERATIONS): Promise<CryptoKey> {
  return (await pbkdf2(password, encSalt, iterations, 'key')) as CryptoKey;
}

export interface EncryptedPayload {
  iv: string;
  ciphertext: string;
}

export async function encryptJSON(key: CryptoKey, value: unknown): Promise<EncryptedPayload> {
  const iv = randomBytes(12);
  const plaintext = enc.encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return { iv: bytesToB64(iv), ciphertext: bytesToB64(new Uint8Array(cipher)) };
}

export async function decryptJSON<T>(key: CryptoKey, payload: EncryptedPayload): Promise<T> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(payload.iv) },
    key,
    b64ToBytes(payload.ciphertext),
  );
  return JSON.parse(dec.decode(plaintext)) as T;
}

export function passwordScore(password: string): { score: number; label: string; tone: 'critical' | 'warn' | 'good' } {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^\w\s]/.test(password)) score += 1;
  if (password.length >= 16) score += 1;
  if (score <= 2) return { score, label: '偏弱', tone: 'critical' };
  if (score <= 4) return { score, label: '一般', tone: 'warn' };
  return { score, label: '较强', tone: 'good' };
}

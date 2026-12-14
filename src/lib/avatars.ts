/**
 * 头像。profile.avatar 可以是：
 * - 预设头像的 key（AVATAR_PRESETS 里的 id）
 * - 用户上传的 dataURL（已在本地压缩，通常 < 40KB）
 * 未设置时按姓名生成一个默认预设。
 */

export interface AvatarPreset {
  id: string;
  label: string;
  /** 圆形底色 */
  bg: string;
  /** 居中 emoji */
  emoji: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'leaf', label: '青叶', bg: '#0f766e', emoji: '🌿' },
  { id: 'sun', label: '向阳', bg: '#b45309', emoji: '🌻' },
  { id: 'wave', label: '海浪', bg: '#1d4ed8', emoji: '🌊' },
  { id: 'blossom', label: '春樱', bg: '#be185d', emoji: '🌸' },
  { id: 'bamboo', label: '翠竹', bg: '#4d7c0f', emoji: '🎍' },
  { id: 'moon', label: '望月', bg: '#4338ca', emoji: '🌙' },
  { id: 'finch', label: '山雀', bg: '#0e7490', emoji: '🐦' },
  { id: 'persimmon', label: '柿柿', bg: '#c2410c', emoji: '🍅' },
];

const PRESET_MAP = new Map(AVATAR_PRESETS.map((p) => [p.id, p]));

function presetSvg(preset: AvatarPreset, size: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${preset.bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="${Math.round(size * 0.52)}">${preset.emoji}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** 供头像选择器使用的预设缩略图 */
export function presetThumbSrc(preset: AvatarPreset): string {
  return presetSvg(preset, 76);
}

/** 传入的 avatar 值是否可用（预设 key 或 dataURL） */
export function isAvatarValue(value: string | undefined): boolean {
  if (!value) return false;
  return PRESET_MAP.has(value) || value.startsWith('data:image/');
}

export function avatarSrc(avatar: string | undefined, size = 64): string | undefined {
  if (!avatar) return undefined;
  const preset = PRESET_MAP.get(avatar);
  if (preset) return presetSvg(preset, size);
  if (avatar.startsWith('data:image/')) return avatar;
  return undefined;
}

/** 未设置头像时按姓名挑一个默认预设，保证同名用户看到的默认头像一致 */
export function defaultAvatarFor(name: string | undefined): string {
  const key = (name ?? '').trim();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_PRESETS[hash % AVATAR_PRESETS.length].id;
}

type AvatarProfile = { avatar?: string; basic: { name?: string } } | null | undefined;

export function profileAvatarSrc(profile: AvatarProfile, size = 64): string {
  const value = profile?.avatar && isAvatarValue(profile.avatar) ? profile.avatar : defaultAvatarFor(profile?.basic.name);
  return avatarSrc(value, size) ?? presetSvg(AVATAR_PRESETS[0], size);
}

/**
 * 把上传的图片压成小尺寸 dataURL，避免几十 MB 的原图把健康档案撑爆
 * （头像要随加密档案同步，控制在几十 KB 内）。
 */
export async function fileToAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  const bitmap: ImageBitmap | HTMLImageElement = await createImageBitmap(file).catch(
    () =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => resolve(img);
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('图片无法读取'));
        };
        img.src = url;
      }),
  );
  const width = bitmap instanceof ImageBitmap ? bitmap.width : bitmap.naturalWidth;
  const height = bitmap instanceof ImageBitmap ? bitmap.height : bitmap.naturalHeight;
  if (!width || !height) throw new Error('图片无法读取');

  // 居中裁剪成正方形后缩放到 192px
  const size = Math.min(width, height);
  const sx = (width - size) / 2;
  const sy = (height - size) / 2;
  const canvas = document.createElement('canvas');
  const qualitySteps: Array<{ px: number; quality: number }> = [
    { px: 192, quality: 0.85 },
    { px: 128, quality: 0.8 },
    { px: 96, quality: 0.72 },
  ];
  for (const step of qualitySteps) {
    canvas.width = step.px;
    canvas.height = step.px;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持图片处理');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, step.px, step.px);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap as CanvasImageSource, sx, sy, size, size, 0, 0, step.px, step.px);
    const dataUrl = canvas.toDataURL('image/jpeg', step.quality);
    if (dataUrl.length <= 48_000) return dataUrl;
  }
  throw new Error('图片过大，请换一张较小的图片');
}

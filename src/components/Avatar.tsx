/**
 * 头像组件：从 lib/avatars.ts 解析头像源（预设 key 或用户上传 dataURL），
 * 统一渲染成圆形；未设置时按姓名选默认预设。
 */
import { profileAvatarSrc } from '../lib/avatars';

interface Props {
  profile?: { avatar?: string; basic: { name?: string } } | null;
  size?: number;
  className?: string;
}

/** 用户头像：圆形，未设置时按姓名选默认预设 */
export default function Avatar({ profile, size = 40, className }: Props) {
  return (
    <img
      className={`user-avatar${className ? ` ${className}` : ''}`}
      src={profileAvatarSrc(profile, size * 2)}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}

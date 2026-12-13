import a0 from '../../assets/muse/avatars/a0.png';
import a1 from '../../assets/muse/avatars/a1.png';
import a2 from '../../assets/muse/avatars/a2.png';
import a3 from '../../assets/muse/avatars/a3.png';
import a4 from '../../assets/muse/avatars/a4.png';
import a5 from '../../assets/muse/avatars/a5.png';
import a6 from '../../assets/muse/avatars/a6.png';
import a7 from '../../assets/muse/avatars/a7.png';

export const MUSE_AVATARS = [a0, a1, a2, a3, a4, a5, a6, a7] as const;

export const MUSE_AVATAR_NAMES_VI = [
  'Mây trắng',
  'Mặt trời',
  'Mầm xanh',
  'Giọt tím',
  'Đào hồng',
  'Sao vàng',
  'Hồ xanh',
  'Bánh kem',
] as const;

export function getMuseAvatarSrc(index: number | undefined | null): string {
  const safe = Number.isFinite(index) ? Math.abs(Math.trunc(index as number)) : 0;
  return MUSE_AVATARS[safe % MUSE_AVATARS.length];
}

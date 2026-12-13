import type { CSSProperties, ImgHTMLAttributes } from 'react';
import museIcon from '../../assets/icons/muse.png';

interface MuseIconProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> {
  size?: number;
  style?: CSSProperties;
}

/** Biểu tượng chính thức của Muse AI — nhúng tĩnh 100% offline vào gói ứng dụng. */
export function MuseIcon({ size = 20, style, ...props }: MuseIconProps) {
  const radius = Math.max(4, Math.round(size * 0.22));
  return (
    <img
      src={museIcon}
      alt=""
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        display: 'inline-block',
        objectFit: 'cover',
        flexShrink: 0,
        ...style,
      }}
      aria-hidden="true"
      draggable={false}
      {...props}
    />
  );
}

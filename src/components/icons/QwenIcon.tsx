import type { CSSProperties, ImgHTMLAttributes } from 'react';
import qwenIcon from '../../assets/icons/qwen.png';

interface QwenIconProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> {
  size?: number;
  style?: CSSProperties;
}

/** Biểu tượng chính thức của Qwen AI — nhúng tĩnh 100% offline vào gói ứng dụng. */
export function QwenIcon({ size = 20, style, ...props }: QwenIconProps) {
  const radius = Math.max(4, Math.round(size * 0.22));
  return (
    <img
      src={qwenIcon}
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

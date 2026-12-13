import type { CSSProperties, ReactNode } from 'react';
import type { SideNavTilePalette } from '../../utils/sideNavIconPalette';

interface SideNavIconTileProps {
  palette: SideNavTilePalette;
  /** Kích thước icon gốc (px) mà vị trí này vốn dùng; ô vuông sẽ lớn hơn một chút. */
  size: number;
  children: ReactNode;
}

/** Tỉ lệ ô vuông so với icon gốc và icon bên trong so với ô. */
const TILE_SCALE = 1.4;
const INNER_SCALE = 0.62;

export function getSideNavTileInnerSize(size: number): number {
  return Math.max(10, Math.round(size * TILE_SCALE * INNER_SCALE));
}

/** Ô icon vuông bo góc có màu, phong cách biểu tượng ứng dụng AI. */
export function SideNavIconTile({ palette, size, children }: SideNavIconTileProps) {
  const tileSize = Math.round(size * TILE_SCALE);
  const style = {
    width: tileSize,
    height: tileSize,
    '--side-nav-tile-bg': palette.background,
    '--side-nav-tile-accent': palette.accent,
  } as CSSProperties;
  return (
    <span className={`side-nav-tile side-nav-tile-${palette.tone}`} style={style} aria-hidden="true">
      {children}
    </span>
  );
}

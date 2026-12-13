export interface IconQaResult {
  readonly cornersTransparent: boolean;
  readonly boxRatio: number;
  readonly ok: boolean;
}

export interface ProcessedIconResult {
  readonly color64: string;
  readonly color128: string;
  readonly mono64: string;
  readonly bytes64: number;
  readonly bytes128: number;
  readonly sha256: string;
  readonly qa: IconQaResult;
}

export function isPng(buf: Buffer): boolean;
export function isIco(buf: Buffer): boolean;
export function isSvgText(buf: Buffer | string): boolean;
export function processRasterIcon(rawBuf: Buffer, opts?: Record<string, unknown>): ProcessedIconResult;
export function processSvgIcon(rawBuf: Buffer | string): ProcessedIconResult;
export function sanitizeSvg(rawSvg: string): string;

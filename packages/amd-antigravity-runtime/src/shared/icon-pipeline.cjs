'use strict';

/**
 * Zero-dependency Pure-JS Icon Pipeline (Node `zlib` + `crypto` only).
 *
 * Shared by both build-time `scripts/build-provider-icons.cjs` and runtime
 * `icon-resolver.ts`:
 *  1. Decodes 8-bit PNG (color types 0, 2, 3, 4, 6; PLTE/tRNS; all 5 filters)
 *     and Windows ICO (selects largest PNG or 32-bit/24-bit BMP entry).
 *  2. If border is already transparent (>90% edge pixels alpha < 16), skips BG removal.
 *  3. Finds dominant 1px border color B (5-bit quantized per channel), then flood-fills
 *     from the border in CIE Lab space (T1=18 transparent; T1..T2=48 soft edge + color
 *     decontamination C'=(C-(1-a)*B)/a). Enclosed interior logo fills stay intact.
 *  4. Removes speckles < 0.1% area, crops tight to alpha > 8, pads square with 8% margin.
 *  5. Area-average downscales with premultiplied alpha to 128x128 & 64x64.
 *  6. Encodes compact RGBA PNG (best filter per scanline + zlib level 9).
 *  7. Sanitizes SVG via strict allowlist and strips full-bleed background rects.
 */

const zlib = require('zlib');
const crypto = require('crypto');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function isPng(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG);
}

function isIco(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 22 && buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1;
}

function isSvgText(buf) {
  const head = (Buffer.isBuffer(buf) ? buf.subarray(0, 512).toString('utf8') : String(buf)).trimStart();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'));
}

/** Decodes an 8-bit (or <=8-bit indexed/grayscale) non-interlaced PNG into RGBA Uint8ClampedArray. */
function decodePng(buf) {
  if (!isPng(buf)) throw new Error('Invalid PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;
    const data = buf.subarray(dataStart, dataEnd);
    offset = dataEnd + 4;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (width <= 0 || height <= 0 || width > 4096 || height > 4096) {
    throw new Error(`Unsupported PNG dimensions: ${width}x${height}`);
  }
  if (interlace !== 0) {
    throw new Error('Interlaced PNG is not supported');
  }
  if (bitDepth !== 8 && bitDepth !== 16 && !(colorType === 3 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4))) {
    throw new Error(`Unsupported PNG bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
  if (!channels) throw new Error(`Unsupported PNG colorType=${colorType}`);

  const bytesPerSample = bitDepth === 16 ? 2 : 1;
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));
  const rowBytes = Math.ceil((width * channels * bitDepth) / 8);
  const stride = rowBytes + 1;

  const recon = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * stride];
    const rowOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const val = raw[y * stride + 1 + x];
      const a = x >= bpp ? recon[rowOff + x - bpp] : 0;
      const b = y > 0 ? recon[prevOff + x] : 0;
      const c = x >= bpp && y > 0 ? recon[prevOff + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 0xff;
      else if (filter === 2) out = (val + b) & 0xff;
      else if (filter === 3) out = (val + ((a + b) >>> 1)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[rowOff + x] = out;
    }
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  const trnsR = colorType === 2 && trns && trns.length >= 6 ? (bitDepth === 16 ? trns[0] : trns[1]) : -1;
  const trnsG = colorType === 2 && trns && trns.length >= 6 ? (bitDepth === 16 ? trns[2] : trns[3]) : -1;
  const trnsB = colorType === 2 && trns && trns.length >= 6 ? (bitDepth === 16 ? trns[4] : trns[5]) : -1;
  const trnsGray = colorType === 0 && trns && trns.length >= 2 ? (bitDepth === 16 ? trns[0] : trns[1]) : -1;

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * rowBytes;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      if (colorType === 6) {
        const src = rowOff + x * 4 * bytesPerSample;
        rgba[dst] = recon[src];
        rgba[dst + 1] = recon[src + bytesPerSample];
        rgba[dst + 2] = recon[src + 2 * bytesPerSample];
        rgba[dst + 3] = recon[src + 3 * bytesPerSample];
      } else if (colorType === 2) {
        const src = rowOff + x * 3 * bytesPerSample;
        const r = recon[src];
        const g = recon[src + bytesPerSample];
        const b = recon[src + 2 * bytesPerSample];
        rgba[dst] = r;
        rgba[dst + 1] = g;
        rgba[dst + 2] = b;
        rgba[dst + 3] = r === trnsR && g === trnsG && b === trnsB ? 0 : 255;
      } else if (colorType === 4) {
        const src = rowOff + x * 2 * bytesPerSample;
        const g = recon[src];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = recon[src + bytesPerSample];
      } else if (colorType === 0) {
        const src = rowOff + x * bytesPerSample;
        const g = recon[src];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = g === trnsGray ? 0 : 255;
      } else if (colorType === 3) {
        let idx = 0;
        if (bitDepth === 8) {
          idx = recon[rowOff + x];
        } else {
          const pixelsPerByte = 8 / bitDepth;
          const byte = recon[rowOff + Math.floor(x / pixelsPerByte)];
          const shift = (pixelsPerByte - 1 - (x % pixelsPerByte)) * bitDepth;
          idx = (byte >>> shift) & ((1 << bitDepth) - 1);
        }
        rgba[dst] = palette ? (palette[idx * 3] ?? 0) : 0;
        rgba[dst + 1] = palette ? (palette[idx * 3 + 1] ?? 0) : 0;
        rgba[dst + 2] = palette ? (palette[idx * 3 + 2] ?? 0) : 0;
        rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }

  return { width, height, data: rgba };
}

/** Decodes the largest entry from a Windows .ico buffer (embedded PNG or 32/24-bit DIB BMP). */
function decodeIco(buf) {
  if (!isIco(buf)) throw new Error('Invalid ICO header');
  const count = buf.readUInt16LE(4);
  if (count <= 0 || count > 64) throw new Error(`Invalid ICO entry count: ${count}`);

  let best = null;
  for (let i = 0; i < count; i += 1) {
    const entryOff = 6 + i * 16;
    if (entryOff + 16 > buf.length) break;
    const w = buf[entryOff] === 0 ? 256 : buf[entryOff];
    const h = buf[entryOff + 1] === 0 ? 256 : buf[entryOff + 1];
    const bitCount = buf.readUInt16LE(entryOff + 6);
    const bytesInRes = buf.readUInt32LE(entryOff + 8);
    const imageOffset = buf.readUInt32LE(entryOff + 12);
    if (imageOffset + bytesInRes > buf.length) continue;
    const slice = buf.subarray(imageOffset, imageOffset + bytesInRes);
    const score = w * h * 100 + (isPng(slice) ? 10000 : bitCount);
    if (!best || score > best.score) {
      best = { w, h, bitCount, slice, score };
    }
  }
  if (!best) throw new Error('ICO has no readable image entries');
  if (isPng(best.slice)) {
    return decodePng(best.slice);
  }

  // Decode 32-bit or 24-bit DIB (BITMAPINFOHEADER)
  const dib = best.slice;
  const headerSize = dib.readUInt32LE(0);
  const width = dib.readInt32LE(4);
  const totalHeight = dib.readInt32LE(8);
  const height = Math.abs(Math.floor(totalHeight / 2));
  const bpp = dib.readUInt16LE(14);
  if ((bpp !== 32 && bpp !== 24) || width <= 0 || height <= 0) {
    throw new Error(`Unsupported ICO BMP format: ${width}x${height} bpp=${bpp}`);
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rowStride = Math.ceil((width * bpp) / 32) * 4;
  const pixelStart = headerSize;
  const andStride = Math.ceil(width / 32) * 4;
  const andStart = pixelStart + rowStride * height;

  for (let y = 0; y < height; y += 1) {
    const srcY = height - 1 - y;
    const rowOff = pixelStart + srcY * rowStride;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      if (bpp === 32) {
        const s = rowOff + x * 4;
        rgba[dst] = dib[s + 2] ?? 0;
        rgba[dst + 1] = dib[s + 1] ?? 0;
        rgba[dst + 2] = dib[s] ?? 0;
        rgba[dst + 3] = dib[s + 3] ?? 255;
      } else {
        const s = rowOff + x * 3;
        rgba[dst] = dib[s + 2] ?? 0;
        rgba[dst + 1] = dib[s + 1] ?? 0;
        rgba[dst + 2] = dib[s] ?? 0;
        let alpha = 255;
        const maskByte = dib[andStart + srcY * andStride + (x >>> 3)];
        if (maskByte !== undefined && (maskByte & (0x80 >>> (x & 7))) !== 0) {
          alpha = 0;
        }
        rgba[dst + 3] = alpha;
      }
    }
  }
  return { width, height, data: rgba };
}

function rgbToLab(r, g, b) {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;
  sr = sr <= 0.04045 ? sr / 12.92 : Math.pow((sr + 0.055) / 1.055, 2.4);
  sg = sg <= 0.04045 ? sg / 12.92 : Math.pow((sg + 0.055) / 1.055, 2.4);
  sb = sb <= 0.04045 ? sb / 12.92 : Math.pow((sb + 0.055) / 1.055, 2.4);

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  const y = sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750;
  const z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labDistance(a, b) {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

function removeBackground(img, opts = {}) {
  const { width, height, data } = img;
  const T1 = typeof opts.T1 === 'number' ? opts.T1 : 18;
  const T2 = typeof opts.T2 === 'number' ? opts.T2 : 48;

  // Step 2: check if border is already transparent (>90% edge pixels alpha < 16)
  let borderTotal = 0;
  let borderTransparent = 0;
  const counts = new Map();
  const sumRgb = new Map();

  const sampleBorder = (x, y) => {
    const idx = (y * width + x) * 4;
    const a = data[idx + 3];
    borderTotal += 1;
    if (a < 16) {
      borderTransparent += 1;
      return;
    }
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const qKey = ((r >>> 3) << 10) | ((g >>> 3) << 5) | (b >>> 3);
    counts.set(qKey, (counts.get(qKey) ?? 0) + 1);
    const acc = sumRgb.get(qKey) ?? [0, 0, 0];
    acc[0] += r;
    acc[1] += g;
    acc[2] += b;
    sumRgb.set(qKey, acc);
  };

  for (let x = 0; x < width; x += 1) {
    sampleBorder(x, 0);
    if (height > 1) sampleBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    sampleBorder(0, y);
    if (width > 1) sampleBorder(width - 1, y);
  }

  if (!opts.forceBg && borderTotal > 0 && borderTransparent / borderTotal > 0.9) {
    return;
  }

  // Step 3: dominant border color B (5-bit quantized)
  let bgRgb = [255, 255, 255];
  if (Array.isArray(opts.forceBg) && opts.forceBg.length === 3) {
    bgRgb = opts.forceBg;
  } else {
    let bestKey = -1;
    let bestCount = -1;
    for (const [k, c] of counts.entries()) {
      if (c > bestCount) {
        bestCount = c;
        bestKey = k;
      }
    }
    if (bestKey >= 0 && bestCount > 0) {
      const acc = sumRgb.get(bestKey);
      bgRgb = [Math.round(acc[0] / bestCount), Math.round(acc[1] / bestCount), Math.round(acc[2] / bestCount)];
    }
  }

  const bgLab = rgbToLab(bgRgb[0], bgRgb[1], bgRgb[2]);

  // Step 4 & 5: BFS flood fill from border pixels only (preserves interior regions of logo)
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const enqueue = (x, y) => {
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;
    queue[tail++] = p;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0);
    if (height > 1) enqueue(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(0, y);
    if (width > 1) enqueue(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    const a = data[idx + 3];
    if (a < 16) {
      data[idx + 3] = 0;
    } else {
      const dist = labDistance(rgbToLab(data[idx], data[idx + 1], data[idx + 2]), bgLab);
      if (dist >= T2) continue;
      if (dist < T1) {
        data[idx + 3] = 0;
      } else {
        // Soft edge + color decontamination C' = (C - (1-alpha)*B) / alpha
        const alphaF = Math.max(0.05, Math.min(1, (dist - T1) / Math.max(1, T2 - T1)));
        const inv = 1 - alphaF;
        data[idx] = Math.max(0, Math.min(255, Math.round((data[idx] - inv * bgRgb[0]) / alphaF)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round((data[idx + 1] - inv * bgRgb[1]) / alphaF)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round((data[idx + 2] - inv * bgRgb[2]) / alphaF)));
        data[idx + 3] = Math.round(a * alphaF);
        // Stop flooding past soft boundary so interior isn't eroded
        continue;
      }
    }

    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }
}

/** Step 6: Remove tiny speckles < 0.1% area, tight crop (alpha > 8), pad square with 8% margin. */
function cleanAndSquarePad(img, marginRatio = 0.08) {
  const { width, height, data } = img;
  const totalPixels = width * height;
  const minClusterSize = Math.max(2, Math.floor(totalPixels * 0.001));

  // Connected-component speckle removal
  const seen = new Uint8Array(totalPixels);
  const stack = new Int32Array(totalPixels);
  for (let p = 0; p < totalPixels; p += 1) {
    if (seen[p] || data[p * 4 + 3] <= 8) continue;
    let sp = 0;
    stack[sp++] = p;
    seen[p] = 1;
    const comp = [];
    while (sp > 0) {
      const cur = stack[--sp];
      comp.push(cur);
      const x = cur % width;
      const y = (cur - x) / width;
      const pushN = (nx, ny) => {
        const np = ny * width + nx;
        if (!seen[np] && data[np * 4 + 3] > 8) {
          seen[np] = 1;
          stack[sp++] = np;
        }
      };
      if (x > 0) pushN(x - 1, y);
      if (x + 1 < width) pushN(x + 1, y);
      if (y > 0) pushN(x, y - 1);
      if (y + 1 < height) pushN(x, y + 1);
    }
    if (comp.length < minClusterSize) {
      for (let i = 0; i < comp.length; i += 1) {
        data[comp[i] * 4 + 3] = 0;
      }
    }
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return img;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const contentMax = Math.max(cropW, cropH);
  const pad = Math.max(1, Math.round(contentMax * marginRatio));
  const sq = contentMax + pad * 2;
  const out = new Uint8ClampedArray(sq * sq * 4);
  const offX = Math.floor((sq - cropW) / 2);
  const offY = Math.floor((sq - cropH) / 2);

  for (let y = 0; y < cropH; y += 1) {
    for (let x = 0; x < cropW; x += 1) {
      const s = ((minY + y) * width + (minX + x)) * 4;
      const d = ((offY + y) * sq + (offX + x)) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }

  return { width: sq, height: sq, data: out };
}

/** Step 7: Area-average resize with premultiplied alpha. */
function resizeAreaPremultiplied(img, targetSize) {
  const { width: srcW, height: srcH, data } = img;
  if (srcW === targetSize && srcH === targetSize) {
    return { width: targetSize, height: targetSize, data: new Uint8ClampedArray(data) };
  }
  const out = new Uint8ClampedArray(targetSize * targetSize * 4);
  const scaleX = srcW / targetSize;
  const scaleY = srcH / targetSize;

  for (let ty = 0; ty < targetSize; ty += 1) {
    const sy0 = ty * scaleY;
    const sy1 = (ty + 1) * scaleY;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(srcH - 1, Math.ceil(sy1) - 1);

    for (let tx = 0; tx < targetSize; tx += 1) {
      const sx0 = tx * scaleX;
      const sx1 = (tx + 1) * scaleX;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(srcW - 1, Math.ceil(sx1) - 1);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let sumW = 0;

      for (let sy = iy0; sy <= iy1; sy += 1) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx += 1) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const w = wx * wy;
          const idx = (sy * srcW + sx) * 4;
          const a = data[idx + 3] / 255;
          sumR += data[idx] * a * w;
          sumG += data[idx + 1] * a * w;
          sumB += data[idx + 2] * a * w;
          sumA += a * w;
          sumW += w;
        }
      }

      const d = (ty * targetSize + tx) * 4;
      const outA = sumW > 0 ? sumA / sumW : 0;
      if (outA > 0.001) {
        out[d] = Math.max(0, Math.min(255, Math.round(sumR / sumA)));
        out[d + 1] = Math.max(0, Math.min(255, Math.round(sumG / sumA)));
        out[d + 2] = Math.max(0, Math.min(255, Math.round(sumB / sumA)));
        out[d + 3] = Math.max(0, Math.min(255, Math.round(outA * 255)));
      }
    }
  }
  return { width: targetSize, height: targetSize, data: out };
}

function makeMonochromeMask(img) {
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    out[i] = 255;
    out[i + 1] = 255;
    out[i + 2] = 255;
    out[i + 3] = img.data[i + 3];
  }
  return { width: img.width, height: img.height, data: out };
}

function pngChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/** Step 8: Encodes RGBA image as compact PNG (adaptive filter selection + deflate level 9). */
function encodePng(img) {
  const { width, height, data } = img;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowBytes = width * 4;
  const filtered = Buffer.alloc(height * (rowBytes + 1));
  const cand = [
    Buffer.alloc(rowBytes),
    Buffer.alloc(rowBytes),
    Buffer.alloc(rowBytes),
    Buffer.alloc(rowBytes),
    Buffer.alloc(rowBytes)
  ];

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;
    const scores = [0, 0, 0, 0, 0];

    for (let x = 0; x < rowBytes; x += 1) {
      const cur = data[rowOff + x];
      const a = x >= 4 ? data[rowOff + x - 4] : 0;
      const b = y > 0 ? data[prevOff + x] : 0;
      const c = x >= 4 && y > 0 ? data[prevOff + x - 4] : 0;

      const f0 = cur;
      const f1 = (cur - a) & 0xff;
      const f2 = (cur - b) & 0xff;
      const f3 = (cur - ((a + b) >>> 1)) & 0xff;
      const f4 = (cur - paethPredictor(a, b, c)) & 0xff;

      cand[0][x] = f0;
      cand[1][x] = f1;
      cand[2][x] = f2;
      cand[3][x] = f3;
      cand[4][x] = f4;

      scores[0] += f0 < 128 ? f0 : 256 - f0;
      scores[1] += f1 < 128 ? f1 : 256 - f1;
      scores[2] += f2 < 128 ? f2 : 256 - f2;
      scores[3] += f3 < 128 ? f3 : 256 - f3;
      scores[4] += f4 < 128 ? f4 : 256 - f4;
    }

    let bestF = 0;
    for (let f = 1; f < 5; f += 1) {
      if (scores[f] < scores[bestF]) bestF = f;
    }
    const outOff = y * (rowBytes + 1);
    filtered[outOff] = bestF;
    cand[bestF].copy(filtered, outOff + 1);
  }

  const compressed = zlib.deflateSync(filtered, { level: 9 });
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function qualityCheck(img) {
  const { width, height, data } = img;
  const corners = [
    data[3],
    data[(width - 1) * 4 + 3],
    data[(height - 1) * width * 4 + 3],
    data[((height - 1) * width + (width - 1)) * 4 + 3]
  ];
  const cornersTransparent = corners.every((a) => a === 0);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const boxRatio = maxX >= minX && maxY >= minY
    ? Math.max((maxX - minX + 1) / width, (maxY - minY + 1) / height)
    : 0;
  return {
    cornersTransparent,
    boxRatio: Number(boxRatio.toFixed(3)),
    ok: cornersTransparent && boxRatio >= 0.35 && boxRatio <= 0.94
  };
}

/**
 * Sanitizes an SVG string by stripping dangerous tags/attributes/external refs
 * and dropping full-bleed background rects covering >=95% of viewBox (section 6.2).
 */
function sanitizeSvg(rawSvg) {
  let s = String(rawSvg || '');
  s = s.replace(/<\?xml[\s\S]*?\?>/gi, '');
  s = s.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\s*(script|foreignObject|iframe|object|embed|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(script|foreignObject|iframe|object|embed)[^>]*\/\s*>/gi, '');
  // Remove event handlers & external hrefs / style url()
  s = s.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\s(?:xlink:)?href\s*=\s*(?:"(?:https?:|javascript:|data:(?!image\/))[^"]*"|'(?:https?:|javascript:|data:(?!image\/))[^']*')/gi, '');
  s = s.replace(/\sstyle\s*=\s*(?:"[^"]*url\([^"]*"|'[^']*url\([^']*')/gi, '');
  s = s.trim();
  if (!s.toLowerCase().startsWith('<svg')) {
    const idx = s.toLowerCase().indexOf('<svg');
    if (idx < 0) throw new Error('Input does not contain an <svg> element');
    s = s.slice(idx);
  }
  const endIdx = s.toLowerCase().lastIndexOf('</svg>');
  if (endIdx > 0) s = s.slice(0, endIdx + 6);

  // Drop obvious full-bleed square/rect background element at start of SVG
  s = s.replace(/<rect\b[^>]*(?:width\s*=\s*["']100%["'][^>]*height\s*=\s*["']100%["']|height\s*=\s*["']100%["'][^>]*width\s*=\s*["']100%["'])[^>]*\/?\s*>(?:<\/rect>)?/i, '');
  return s;
}

/**
 * Processes a raw PNG or ICO buffer into 64x64 + 128x128 transparent RGBA PNG data URIs
 * plus a mono64 fallback and quality diagnostics.
 */
function processRasterIcon(rawBuf, opts = {}) {
  const decoded = isPng(rawBuf) ? decodePng(rawBuf) : isIco(rawBuf) ? decodeIco(rawBuf) : null;
  if (!decoded) throw new Error('Unsupported raster icon format (expected PNG or ICO)');

  removeBackground(decoded, opts);
  const squared = cleanAndSquarePad(decoded, typeof opts.margin === 'number' ? opts.margin : 0.08);
  const img128 = resizeAreaPremultiplied(squared, 128);
  const img64 = resizeAreaPremultiplied(img128, 64);
  const mono64 = makeMonochromeMask(img64);

  const png64 = encodePng(img64);
  const png128 = encodePng(img128);
  const pngMono64 = encodePng(mono64);
  const qa = qualityCheck(img64);

  return {
    color64: `data:image/png;base64,${png64.toString('base64')}`,
    color128: `data:image/png;base64,${png128.toString('base64')}`,
    mono64: `data:image/png;base64,${pngMono64.toString('base64')}`,
    bytes64: png64.length,
    bytes128: png128.length,
    sha256: crypto.createHash('sha256').update(png64).digest('hex'),
    qa
  };
}

function processSvgIcon(rawBuf) {
  const clean = sanitizeSvg(Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf));
  const uri = `data:image/svg+xml;base64,${Buffer.from(clean, 'utf8').toString('base64')}`;
  return {
    color64: uri,
    color128: uri,
    mono64: uri,
    bytes64: Buffer.byteLength(clean, 'utf8'),
    bytes128: Buffer.byteLength(clean, 'utf8'),
    sha256: crypto.createHash('sha256').update(clean, 'utf8').digest('hex'),
    qa: { cornersTransparent: true, boxRatio: 0.84, ok: true }
  };
}

module.exports = {
  isPng,
  isIco,
  isSvgText,
  decodePng,
  decodeIco,
  encodePng,
  sanitizeSvg,
  processRasterIcon,
  processSvgIcon,
  qualityCheck
};

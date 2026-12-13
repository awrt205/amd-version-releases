#!/usr/bin/env node
/**
 * Dọn bản biên dịch cũ của Cargo để thư mục build không phình to.
 *
 * Vì sao phình: mỗi khi đổi phiên bản / feature / Cargo.toml / linker…, Cargo tạo một "biến thể hash"
 * mới trong `<target>/<profile>/build/<gói>/<hash>/` (riêng amdpit-tools mỗi biến thể 3,5–5,5 GB do tệp nhúng)
 * và KHÔNG BAO GIỜ tự xóa biến thể cũ.
 *
 * Cách dọn (an toàn cho tốc độ build):
 * - Mỗi gói: giữ các biến thể được build trong cùng "phiên" với biến thể mới nhất (cửa sổ KEEP_WINDOW),
 *   xóa các biến thể cũ hơn. Bản mà lần build tiếp theo dùng lại luôn được giữ.
 * - Gói không còn được build (vd tên cũ `cockpit-tools`) quá STALE_PACKAGE_DAYS ngày → xóa cả gói.
 * - `incremental/`: mỗi crate giữ thư mục mới nhất (cùng cửa sổ), xóa phần còn lại.
 * - Tệp đầu ra cũ mang tên dự án cũ (`cockpit*`) ở gốc profile → xóa.
 * - `--deep`: xóa thêm `target/` (cache cargo check/test, sẽ tự tạo lại) và `target-amd-build/debug/`.
 *
 * Dùng: node scripts/prune-cargo-target.cjs [--target-dir <dir>] [--profile ci,release] [--deep] [--dry-run]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const KEEP_WINDOW_MS = 6 * 60 * 60 * 1000;
const STALE_PACKAGE_DAYS = 7;
const STALE_TOP_LEVEL_RE = /cockpit/i;

function parseArgs(argv) {
  const args = { targetDir: path.join(REPO_ROOT, 'target-amd-build'), profiles: null, deep: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === '--target-dir' && argv[i + 1]) args.targetDir = path.resolve(REPO_ROOT, argv[++i]);
    else if (value === '--profile' && argv[i + 1]) args.profiles = argv[++i].split(',').map((p) => p.trim()).filter(Boolean);
    else if (value === '--deep') args.deep = true;
    else if (value === '--dry-run') args.dryRun = true;
  }
  return args;
}

function insideRepo(target) {
  const relative = path.relative(REPO_ROOT, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function lstat(target) {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
}

/** Thời gian sửa mới nhất trong thư mục (chỉ xét tới độ sâu 2 để nhanh). */
function newestMtime(dir, depth = 0) {
  const stat = lstat(dir);
  if (!stat) return 0;
  let newest = stat.mtimeMs;
  if (!stat.isDirectory() || depth > 2) return newest;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return newest;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestMtime(full, depth + 1));
    else {
      const fileStat = lstat(full);
      if (fileStat) newest = Math.max(newest, fileStat.mtimeMs);
    }
  }
  return newest;
}

function sizeOf(target) {
  const stat = lstat(target);
  if (!stat || stat.isSymbolicLink()) return 0;
  if (stat.isFile()) return stat.size;
  if (!stat.isDirectory()) return 0;
  let total = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(target);
  } catch {
    return 0;
  }
  for (const entry of entries) total += sizeOf(path.join(target, entry));
  return total;
}

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

let freed = 0;
let removedCount = 0;
let failures = 0;

function remove(target, dryRun, reason) {
  if (!insideRepo(target)) return;
  const stat = lstat(target);
  if (!stat || stat.isSymbolicLink()) return;
  const bytes = sizeOf(target);
  if (!dryRun) {
    try {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (error) {
      failures += 1;
      console.warn(`[DON BUILD] Khong the xoa ${path.relative(REPO_ROOT, target)}: ${error.message}`);
      return;
    }
  }
  freed += bytes;
  removedCount += 1;
  if (bytes > 200 * 1024 * 1024) {
    console.log(`           - ${path.relative(REPO_ROOT, target)} (${formatBytes(bytes)}, ${reason})`);
  }
}

/** Giữ các mục cùng phiên với mục mới nhất, trả về danh sách cần xóa. */
function outdatedInGroup(items) {
  if (items.length <= 1) return [];
  const newest = Math.max(...items.map((item) => item.mtime));
  return items.filter((item) => item.mtime < newest - KEEP_WINDOW_MS);
}

/**
 * Loại đơn vị biên dịch của một biến thể (lib / bin / build-script / run-build-script…),
 * đọc từ tên tệp trong `fingerprint/`. Mỗi gói có thể đang dùng đồng thời nhiều loại,
 * nên chỉ so sánh các biến thể CÙNG loại với nhau.
 */
function unitKind(variantDir) {
  try {
    const names = fs.readdirSync(path.join(variantDir, 'fingerprint'))
      .map((name) => name.replace(/\.json$/, '').replace(/^(dep|output|invoked)-?/, ''))
      .filter(Boolean)
      .sort();
    return Array.from(new Set(names)).join('|') || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Mỗi loại đơn vị: giữ biến thể mới nhất (và các biến thể cùng phiên), xóa phần cũ hơn. */
function outdatedByKind(variants) {
  const byKind = new Map();
  for (const item of variants) {
    const kind = unitKind(item.dir);
    const list = byKind.get(kind) ?? [];
    list.push(item);
    byKind.set(kind, list);
  }
  const result = [];
  for (const list of byKind.values()) result.push(...outdatedInGroup(list));
  return result;
}

function pruneProfile(profileDir, dryRun, globalNewest) {
  const buildDir = path.join(profileDir, 'build');
  const staleCutoff = globalNewest - STALE_PACKAGE_DAYS * 24 * 60 * 60 * 1000;
  for (const pkgDir of listDirs(buildDir)) {
    const variants = listDirs(pkgDir).map((dir) => ({ dir, mtime: newestMtime(dir) }));
    if (variants.length === 0) continue;
    const pkgNewest = Math.max(...variants.map((item) => item.mtime));
    if (pkgNewest < staleCutoff || STALE_TOP_LEVEL_RE.test(path.basename(pkgDir))) {
      remove(pkgDir, dryRun, 'goi khong con duoc build');
      continue;
    }
    for (const item of outdatedByKind(variants)) remove(item.dir, dryRun, 'bien the cu');
  }

  // incremental/<crate>-<hash>: nhóm theo tên crate.
  const incrementalDir = path.join(profileDir, 'incremental');
  const groups = new Map();
  for (const dir of listDirs(incrementalDir)) {
    const name = path.basename(dir).replace(/-[a-z0-9]+$/i, '');
    // build_script_build dùng chung tên cho mọi gói → không gom nhóm, giữ nguyên.
    if (name === 'build_script_build') continue;
    const list = groups.get(name) ?? [];
    list.push({ dir, mtime: newestMtime(dir) });
    groups.set(name, list);
  }
  for (const list of groups.values()) {
    const newest = Math.max(...list.map((item) => item.mtime));
    if (newest < staleCutoff) {
      for (const item of list) remove(item.dir, dryRun, 'incremental khong con dung');
      continue;
    }
    for (const item of outdatedInGroup(list)) remove(item.dir, dryRun, 'incremental cu');
  }

  // Tệp đầu ra mang tên dự án cũ.
  try {
    for (const entry of fs.readdirSync(profileDir, { withFileTypes: true })) {
      if (entry.isFile() && STALE_TOP_LEVEL_RE.test(entry.name)) {
        remove(path.join(profileDir, entry.name), dryRun, 'ten du an cu');
      }
    }
  } catch {
    // Bỏ qua.
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log(`[DON BUILD] Dang don ban bien dich cu${args.dryRun ? ' (thu)' : ''}...`);

  if (fs.existsSync(args.targetDir)) {
    const profiles = args.profiles
      ?? listDirs(args.targetDir).map((dir) => path.basename(dir)).filter((name) => name !== 'tmp' && name !== 'debug');
    const profileDirs = profiles.map((name) => path.join(args.targetDir, name)).filter((dir) => fs.existsSync(dir));
    const globalNewest = Math.max(0, ...profileDirs.map((dir) => newestMtime(path.join(dir, 'build'), 1)));
    for (const dir of profileDirs) pruneProfile(dir, args.dryRun, globalNewest || Date.now());
  }

  if (args.deep) {
    remove(path.join(REPO_ROOT, 'target'), args.dryRun, 'cache cargo check/test');
    remove(path.join(REPO_ROOT, 'target-amd-build', 'debug'), args.dryRun, 'ban dev cu');
  }

  console.log(`[DON BUILD] Da ${args.dryRun ? '(thu) ' : ''}xoa ${removedCount} muc, giai phong ${formatBytes(freed)}.`);
  if (failures > 0) console.warn(`[DON BUILD] ${failures} muc khong the xoa (dang bi khoa?). Build van tiep tuc.`);
}

try {
  main();
} catch (error) {
  console.warn(`[DON BUILD] Bo qua do loi: ${error && error.message ? error.message : error}`);
}
process.exit(0);

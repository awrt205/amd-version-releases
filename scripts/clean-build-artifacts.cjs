#!/usr/bin/env node
/**
 * Dọn tệp test / tệp rác phát sinh khi chạy build.bat và build_test.bat.
 *
 * Cách dùng:
 *   node scripts/clean-build-artifacts.cjs --stage pre|post [--profile release|ci] [--dry-run]
 *
 * - stage "pre" : chạy đầu quá trình build — xóa bằng chứng kiểm định cũ, manifest cũ, tệp tạm.
 * - stage "post": chạy cuối quá trình build — xóa tệp trung gian còn sót (bundled CLI, .pdb, .map...).
 *
 * Nguyên tắc an toàn:
 * - Chỉ thao tác bên trong thư mục gốc dự án, không đi theo symlink/junction.
 * - Không đụng cache build tăng tốc (target-amd-build/<profile>/deps, incremental...), node_modules,
 *   dữ liệu người dùng (.amd-handoff) hay tệp phát hành AMD+.exe.
 * - Lỗi khi xóa từng mục chỉ cảnh báo, không làm hỏng quá trình build.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = { stage: 'pre', profile: '', dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === '--stage' && argv[i + 1]) args.stage = argv[++i];
    else if (value === '--profile' && argv[i + 1]) args.profile = argv[++i];
    else if (value === '--dry-run') args.dryRun = true;
  }
  if (args.stage !== 'pre' && args.stage !== 'post') {
    console.warn(`[DON DEP] Bo qua: stage khong hop le "${args.stage}" (chi ho tro pre|post).`);
    process.exit(0);
  }
  return args;
}

function insideRepo(target) {
  const relative = path.relative(REPO_ROOT, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function sizeOf(target) {
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return 0;
  }
  if (stat.isSymbolicLink()) return 0;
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
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

const removed = [];
let freedBytes = 0;
let failures = 0;

function removeTarget(target, dryRun) {
  if (!insideRepo(target)) return;
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return;
  }
  // Không bao giờ đi vào symlink/junction: chỉ gỡ chính liên kết đó nếu nó là tệp rác.
  if (stat.isSymbolicLink()) return;
  const bytes = sizeOf(target);
  if (!dryRun) {
    try {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    } catch (error) {
      failures += 1;
      console.warn(`[DON DEP] Khong the xoa ${path.relative(REPO_ROOT, target)}: ${error.message}`);
      return;
    }
  }
  removed.push(path.relative(REPO_ROOT, target));
  freedBytes += bytes;
}

/** Liệt kê tệp ngay trong một thư mục (không đệ quy) khớp điều kiện. */
function filesIn(dir, predicate) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && predicate(entry.name))
    .map((entry) => path.join(dir, entry.name));
}

/** Liệt kê đệ quy tệp khớp điều kiện (bỏ qua symlink). */
function walkFiles(dir, predicate, out = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkFiles(full, predicate, out);
    else if (entry.isFile() && predicate(entry.name)) out.push(full);
  }
  return out;
}

const ROOT_JUNK_PATTERNS = [
  /\.log$/i,
  /^npm-debug\.log/i,
  /^yarn-(debug|error)\.log/i,
  /^pnpm-debug\.log/i,
  /\.tmp$/i,
  /\.temp$/i,
  /\.bak$/i,
  /\.orig$/i,
  /\.rej$/i,
  /^locale-check-report\.md$/i,
  /^amdpit-cli-bundled(\.exe)?$/i,
];

function cleanCommon(dryRun) {
  // Tệp rác ở thư mục gốc dự án.
  for (const file of filesIn(REPO_ROOT, (name) => ROOT_JUNK_PATTERNS.some((re) => re.test(name)))) {
    removeTarget(file, dryRun);
  }
  // Thư mục tạm/cache runtime không cần cho build.
  removeTarget(path.join(REPO_ROOT, '.tmp'), dryRun);
  removeTarget(path.join(REPO_ROOT, 'src-tauri', 'arms_cache'), dryRun);
  for (const file of filesIn(path.join(REPO_ROOT, 'src-tauri'), (name) => /^arms\.biz\.trace\./i.test(name))) {
    removeTarget(file, dryRun);
  }
}

function cleanPre(dryRun) {
  cleanCommon(dryRun);
  // Bằng chứng kiểm định & manifest từ lần build trước (mỗi lần build sẽ tạo lại khi cần).
  const tmpDir = path.join(REPO_ROOT, 'target-amd-build', 'tmp');
  for (const name of ['verify-isolated', 'verify-release', 'verify-test', 'release-manifest']) {
    removeTarget(path.join(tmpDir, name), dryRun);
  }
}

function cleanPost(profile, dryRun) {
  cleanCommon(dryRun);
  // Source map không dùng trong bản nhúng.
  for (const file of walkFiles(path.join(REPO_ROOT, 'dist'), (name) => /\.map$/i.test(name))) {
    removeTarget(file, dryRun);
  }
  // Tệp debug symbol cạnh tệp thực thi đầu ra của bản phát hành. Bản test (ci) giữ lại
  // để liên kết tăng dần (incremental link) không bị chậm ở lần build sau.
  if (profile === 'release') {
    const outDir = path.join(REPO_ROOT, 'target-amd-build', profile);
    for (const file of filesIn(outDir, (name) => /\.pdb$/i.test(name))) {
      removeTarget(file, dryRun);
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.stage === 'pre') cleanPre(args.dryRun);
  else cleanPost(args.profile, args.dryRun);

  const label = args.stage === 'pre' ? 'truoc build' : 'sau build';
  if (removed.length === 0) {
    console.log(`[DON DEP] Khong co tep rac ${label}.`);
  } else {
    console.log(`[DON DEP] Da ${args.dryRun ? '(thu) ' : ''}don ${removed.length} muc ${label}, giai phong ${formatBytes(freedBytes)}:`);
    for (const item of removed) console.log(`           - ${item}`);
  }
  if (failures > 0) {
    console.warn(`[DON DEP] ${failures} muc khong the xoa (dang bi khoa?). Build van tiep tuc.`);
  }
}

try {
  main();
} catch (error) {
  console.warn(`[DON DEP] Bo qua do loi: ${error && error.message ? error.message : error}`);
}
process.exit(0);

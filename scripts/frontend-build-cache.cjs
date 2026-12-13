#!/usr/bin/env node
/**
 * Bộ nhớ đệm build Frontend cho build_test.bat.
 *
 *   node scripts/frontend-build-cache.cjs check   → exit 0 nếu dist\ còn khớp mã nguồn (bỏ qua build), exit 1 nếu cần build
 *   node scripts/frontend-build-cache.cjs save    → ghi dấu vân tay mã nguồn sau khi build thành công
 *
 * Dấu vân tay = SHA-256 của (đường dẫn + kích thước + thời gian sửa) mọi tệp đầu vào Frontend.
 * Bỏ qua build khi không đổi còn giúp Rust không phải biên dịch lại phần nhúng dist\.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const STAMP_FILE = path.join(REPO_ROOT, 'target-amd-build', 'frontend-build.stamp');

const INPUT_DIRS = ['src', 'public'];
const INPUT_FILES = [
  'index.html',
  'package.json',
  'package-lock.json',
  'vite.config.ts',
  'tsconfig.json',
  'tsconfig.node.json',
  'tailwind.config.js',
  'tailwind.config.cjs',
  'postcss.config.js',
  'postcss.config.cjs',
  'scripts/obfuscate-dist.cjs',
];

function collect(dir, out) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) collect(full, out);
    else if (entry.isFile()) out.push(full);
  }
}

function fingerprint(extra) {
  const files = [];
  for (const dir of INPUT_DIRS) collect(path.join(REPO_ROOT, dir), files);
  for (const file of INPUT_FILES) {
    const full = path.join(REPO_ROOT, file);
    if (fs.existsSync(full)) files.push(full);
  }
  files.sort();
  const hash = crypto.createHash('sha256');
  hash.update(`mode:${extra}\n`);
  for (const file of files) {
    const stat = fs.statSync(file);
    hash.update(`${path.relative(REPO_ROOT, file)}|${stat.size}|${Math.floor(stat.mtimeMs)}\n`);
  }
  return hash.digest('hex');
}

function main() {
  const command = process.argv[2];
  // Chế độ bảo mật (obfuscate) cho ra dist\ khác → tách dấu vân tay theo chế độ.
  const mode = process.env.AMDPIT_SECURE_BUILD === '1' ? 'secure' : 'plain';
  const current = fingerprint(mode);

  if (command === 'check') {
    const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
    let previous = '';
    try {
      previous = fs.readFileSync(STAMP_FILE, 'utf8').trim();
    } catch {
      previous = '';
    }
    if (previous && previous === current && fs.existsSync(distIndex)) {
      console.log('[CACHE] Ma nguon Frontend khong doi -> dung lai dist\\ (bo qua build Frontend).');
      process.exit(0);
    }
    process.exit(1);
  }

  if (command === 'save') {
    fs.mkdirSync(path.dirname(STAMP_FILE), { recursive: true });
    fs.writeFileSync(STAMP_FILE, `${current}\n`);
    process.exit(0);
  }

  if (command === 'clear') {
    try {
      fs.rmSync(STAMP_FILE, { force: true });
    } catch {}
    process.exit(0);
  }

  console.error('Su dung: frontend-build-cache.cjs check|save|clear');
  process.exit(2);
}

main();

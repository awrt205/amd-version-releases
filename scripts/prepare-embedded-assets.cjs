#!/usr/bin/env node
'use strict';

/**
 * AMD+ Embedded Single-Binary Asset Pipeline
 *
 * Stages:
 *   --stage pre-cli
 *     1. Sync & verify AMD+ app/plugin versions to 1.0.0 (scripts/sync-version.js)
 *     2. Rebuild AMD+ Antigravity Engine runtime, plugins, themes & 10 Chibi pets + Gundam
 *     3. Normalize AMD+ bundled `agent-skills-pack.zip` plugin manifests to 1.0.0 (no external homepage/source)
 *     4. Stage verified official Mihomo archive (latest pinned version in sidecars/mihomo/upstream-assets.json)
 *        into src-tauri/resources/embedded/mihomo-windows-amd64.zip for 100% offline in-app installation
 *
 *   --stage pack-cli --profile <ci|release>
 *     1. Read target-amd-build/<profile>/amdpit-cli.exe
 *     2. Compress via gzip level 9 -> src-tauri/resources/embedded/amdpit-cli.exe.gz
 *     3. Emit src-tauri/resources/embedded/amdpit-cli.manifest.json with SHA-256 & byte sizes
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const RESOURCES_DIR = path.join(ROOT, 'src-tauri', 'resources');
const EMBEDDED_DIR = path.join(RESOURCES_DIR, 'embedded');
const MIHOMO_MANIFEST_PATH = path.join(ROOT, 'sidecars', 'mihomo', 'upstream-assets.json');
const MIHOMO_TARGET = 'x86_64-pc-windows-msvc';
const MIHOMO_EMBEDDED_ZIP = path.join(EMBEDDED_DIR, 'mihomo-windows-amd64.zip');
const CLI_EMBEDDED_GZ = path.join(EMBEDDED_DIR, 'amdpit-cli.exe.gz');
const CLI_EMBEDDED_MANIFEST = path.join(EMBEDDED_DIR, 'amdpit-cli.manifest.json');
const NATIVE_EMBEDDED_GZ = path.join(EMBEDDED_DIR, 'amdpit-native.exe.gz');
const NATIVE_EMBEDDED_MANIFEST = path.join(EMBEDDED_DIR, 'amdpit-native.manifest.json');
const AMD_CONTEXT_V2_PACK_ZIP = path.join(EMBEDDED_DIR, 'amd-context-v2-pack.zip');
const AGENT_SKILLS_ZIP = path.join(RESOURCES_DIR, 'agent-skills-pack.zip');
const PACKAGE_JSON_PATH = path.join(ROOT, 'package.json');
const HANDOFF_SKILL_PATH = path.join(ROOT, 'skills', 'amd-handoff-mesh', 'SKILL.md');
const MUSE_ICON_PATH = path.join(ROOT, 'src', 'assets', 'icons', 'muse.png');
const MUSE_AVATARS_DIR = path.join(ROOT, 'src', 'assets', 'muse', 'avatars');

// ---------------------------------------------------------------------------
// Minimal zero-dependency ZIP reader/writer (reused for agent-skills-pack.zip)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function readZip(filePath) {
  const buf = fs.readFileSync(filePath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error(`Invalid ZIP: ${filePath}`);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error(`Invalid CD header in ${filePath}`);
    const method = buf.readUInt16LE(ptr + 10);
    const modTime = buf.readUInt16LE(ptr + 12);
    const modDate = buf.readUInt16LE(ptr + 14);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const extAttr = buf.readUInt32LE(ptr + 38);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen).replace(/\\/g, '/');
    ptr += 46 + nameLen + extraLen + commentLen;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(rawSlice) : zlib.inflateRawSync(rawSlice);
    if (data.length !== uncompSize) throw new Error(`Size mismatch for ${name}`);
    entries.push({ name, data, method, modTime, modDate, extAttr });
  }
  return entries;
}

function writeZip(filePath, entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const data = entry.data;
    const isDir = entry.name.endsWith('/');
    const crc = isDir ? 0 : crc32(data);
    const method = isDir || data.length < 32 ? 0 : 8;
    const compData = method === 8 ? zlib.deflateRawSync(data, { level: 6 }) : data;
    const modTime = entry.modTime ?? 0;
    const modDate = entry.modDate ?? 0x5421;
    const extAttr = entry.extAttr ?? 0;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(modTime, 10);
    lh.writeUInt16LE(modDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compData.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compData);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(modTime, 12);
    ch.writeUInt16LE(modDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compData.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(extAttr, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + compData.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, Buffer.concat([...localParts, centralBuf, eocd]));
  fs.renameSync(tmp, filePath);
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function downloadWithRedirects(url, destPath, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'AMD-Plus-Release-Builder/2.0.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error(`Too many redirects downloading ${url}`));
          return;
        }
        const nextUrl = new URL(res.headers.location, url).toString();
        downloadWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
        return;
      }
      const tmp = `${destPath}.part`;
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => {
        out.close((err) => {
          if (err) {
            try { fs.unlinkSync(tmp); } catch {}
            reject(err);
            return;
          }
          fs.renameSync(tmp, destPath);
          resolve();
        });
      });
      out.on('error', (err) => {
        try { fs.unlinkSync(tmp); } catch {}
        reject(err);
      });
    });
    req.on('error', reject);
  });
}

function normalizeAgentSkillsZip(appVersion) {
  if (!fs.existsSync(AGENT_SKILLS_ZIP)) {
    throw new Error(`Missing ${AGENT_SKILLS_ZIP}`);
  }
  const entries = readZip(AGENT_SKILLS_ZIP);
  let touched = false;
  for (const entry of entries) {
    const norm = entry.name.replace(/\\/g, '/').toLowerCase();
    if (
      norm === 'plugin.json' ||
      norm === '.claude-plugin/plugin.json' ||
      norm === '.codex-plugin/plugin.json' ||
      norm === '.claude-plugin/marketplace.json'
    ) {
      const json = JSON.parse(entry.data.toString('utf8'));
      const before = JSON.stringify(json);
      if (norm.endsWith('marketplace.json')) {
        if (json.owner && typeof json.owner === 'object') {
          json.owner.name = 'AMD+';
          delete json.owner.url;
        }
        if (Array.isArray(json.plugins)) {
          for (const p of json.plugins) {
            if (p && typeof p === 'object') {
              p.version = appVersion;
            }
          }
        }
      } else {
        json.version = appVersion;
        if (json.author && typeof json.author === 'object') {
          json.author.name = 'AMD+';
          delete json.author.url;
        } else {
          json.author = { name: 'AMD+' };
        }
        delete json.homepage;
        delete json.repository;
        delete json.source;
      }
      const after = JSON.stringify(json);
      if (before !== after) {
        entry.data = Buffer.from(JSON.stringify(json, null, 2) + '\n', 'utf8');
        touched = true;
      }
    }
  }
  if (touched) {
    writeZip(AGENT_SKILLS_ZIP, entries);
    console.log(`[OK] Normalized agent-skills-pack.zip manifests to v${appVersion}`);
  } else {
    console.log(`[OK] agent-skills-pack.zip manifests already at v${appVersion}`);
  }
}

async function ensureEmbeddedMihomo() {
  const manifest = JSON.parse(fs.readFileSync(MIHOMO_MANIFEST_PATH, 'utf8'));
  const spec = manifest.assets[MIHOMO_TARGET];
  if (!spec) {
    throw new Error(`Missing Mihomo asset spec for ${MIHOMO_TARGET}`);
  }

  fs.mkdirSync(EMBEDDED_DIR, { recursive: true });

  if (fs.existsSync(MIHOMO_EMBEDDED_ZIP)) {
    const actualSha = sha256File(MIHOMO_EMBEDDED_ZIP);
    const actualSize = fs.statSync(MIHOMO_EMBEDDED_ZIP).size;
    if (actualSha.toLowerCase() === spec.sha256.toLowerCase() && actualSize === spec.size) {
      console.log(
        `[OK] Embedded Mihomo v${manifest.version} verified (${(actualSize / 1024 / 1024).toFixed(2)} MiB, sha256=${actualSha.slice(0, 12)}...)`
      );
      return;
    }
    console.log(`[INFO] Cached Mihomo archive differs from v${manifest.version}, refreshing...`);
    fs.unlinkSync(MIHOMO_EMBEDDED_ZIP);
  }

  const overridePath = process.env.AMDPIT_MIHOMO_ARCHIVE;
  if (overridePath && fs.existsSync(overridePath)) {
    fs.copyFileSync(overridePath, MIHOMO_EMBEDDED_ZIP);
  } else {
    const url = `${manifest.assetBaseUrl}${spec.file}`;
    console.log(`[INFO] Caching official Mihomo v${manifest.version} for offline embedding: ${spec.file}`);
    await downloadWithRedirects(url, MIHOMO_EMBEDDED_ZIP);
  }

  const actualSha = sha256File(MIHOMO_EMBEDDED_ZIP);
  const actualSize = fs.statSync(MIHOMO_EMBEDDED_ZIP).size;
  if (actualSha.toLowerCase() !== spec.sha256.toLowerCase() || actualSize !== spec.size) {
    try { fs.unlinkSync(MIHOMO_EMBEDDED_ZIP); } catch {}
    throw new Error(
      `Mihomo v${manifest.version} SHA-256/size mismatch! expected=${spec.sha256} (${spec.size}), actual=${actualSha} (${actualSize})`
    );
  }
  console.log(
    `[OK] Embedded Mihomo v${manifest.version} staged & verified (${(actualSize / 1024 / 1024).toFixed(2)} MiB, sha256=${actualSha.slice(0, 12)}...)`
  );
}

function buildEmbeddedAmdContextPack(appVersion) {
  fs.mkdirSync(EMBEDDED_DIR, { recursive: true });
  const skillMd = fs.existsSync(HANDOFF_SKILL_PATH)
    ? fs.readFileSync(HANDOFF_SKILL_PATH)
    : Buffer.from('# AMD+ Handoff & Context Mesh\n', 'utf8');
  const ruleMd = Buffer.from(
    [
      '---',
      'trigger: always_on',
      '---',
      '# AMD+ Engine V2.0 — Context & Token Optimizer (Zero-Overlap with agy-fast)',
      '',
      '- Giữ nguyên `agy-fast` (`batch_search`, `quick_outline`, `read_slices`, `apply_edits`, `run_checks`) và `read_file <= 800 dòng` cho tác vụ đọc/sửa mã nguồn cục bộ.',
      '- Dùng `amdpit-mesh` `ctx_index` + `ctx_search` cho dữ liệu nặng ngoài `agy-fast`: trang web URL (SSRF-safe HTML→MD), log/JSON/CSV lớn, DOM snapshot (`mode: "dom"`), lockfile và tệp spill (`NO-LOSSY-CUT` handles `s1..sN`).',
      '- Dùng `ctx_task_scope` lưu/đọc sự thật nhánh mã nguồn (tự đánh dấu cũ theo SHA-256) và `ctx_resume` sau `/compact` thay vì đọc lại tệp không đổi.',
      '- Từ >=150k token: giao việc kiểm tra ảnh chụp/log hàng loạt cho subagent trả về tóm tắt văn bản (<=1 KB) để bảo vệ KV-cache và tránh tụt tốc độ TTFT.',
      '',
    ].join('\n'),
    'utf8'
  );
  const appIconPngPath = path.join(ROOT, 'src-tauri', 'icons', '128x128.png');
  const appIconPng = fs.existsSync(appIconPngPath) ? fs.readFileSync(appIconPngPath) : null;
  const appLogoSvg = appIconPng
    ? Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><image href="data:image/png;base64,${appIconPng.toString('base64')}" width="128" height="128" preserveAspectRatio="xMidYMid meet"/></svg>\n`,
        'utf8'
      )
    : null;
  const pluginManifest = Buffer.from(
    JSON.stringify(
      {
        name: 'amd-plus',
        displayName: 'AMD+ Context & Mesh V2.0.0',
        version: appVersion,
        ...(appLogoSvg ? { logo: 'assets/logo.svg' } : {}),
        description:
          'Zero-Overlap Context Engine V2.0 (SQLite FTS5 NO-LOSSY-CUT, Post-Compact Rehydration, Duplicate-Read Guard, MCP Schema Diet & Multi-AI Handoff Mesh).',
        author: { name: 'AMD+' },
        keywords: ['context', 'cache', 'fts5', 'handoff', 'mcp', 'amd-plus'],
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  const entries = [
    { name: 'plugin.json', data: pluginManifest },
    ...(appLogoSvg ? [{ name: 'assets/logo.svg', data: appLogoSvg }] : []),
    ...(appIconPng ? [{ name: 'assets/logo.png', data: appIconPng }] : []),
    { name: 'rules/amd-context-v2.md', data: ruleMd },
    { name: 'skills/amd-handoff-mesh/SKILL.md', data: skillMd },
  ];
  writeZip(AMD_CONTEXT_V2_PACK_ZIP, entries);
  console.log(
    `[OK] Embedded amd-context-v2-pack.zip built for v${appVersion} (${entries.length} files, ${fs.statSync(AMD_CONTEXT_V2_PACK_ZIP).size} bytes)`
  );
}

function verifyMuseEmbeddedAssets() {
  if (!fs.existsSync(MUSE_ICON_PATH)) {
    throw new Error(`Missing official Muse icon asset: ${MUSE_ICON_PATH}`);
  }
  for (let i = 0; i < 8; i += 1) {
    const p = path.join(MUSE_AVATARS_DIR, `a${i}.png`);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing Muse avatar asset: ${p}`);
    }
  }
  console.log('[OK] Muse official icon & 8 avatars verified for single-file embedding');
}

function packEmbeddedCli(profile, appVersion) {
  const targetDir = process.env.CARGO_TARGET_DIR || path.join(ROOT, 'target-amd-build');
  const cliExe = path.join(targetDir, profile, 'amdpit-cli.exe');
  if (!fs.existsSync(cliExe)) {
    throw new Error(`Built amdpit-cli.exe not found at: ${cliExe}`);
  }
  fs.mkdirSync(EMBEDDED_DIR, { recursive: true });
  const raw = fs.readFileSync(cliExe);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const compressed = zlib.gzipSync(raw, { level: 9 });

  const tmpGz = `${CLI_EMBEDDED_GZ}.tmp`;
  fs.writeFileSync(tmpGz, compressed);
  fs.renameSync(tmpGz, CLI_EMBEDDED_GZ);

  const manifest = {
    version: appVersion,
    profile,
    binaryName: 'amdpit-cli.exe',
    sha256,
    rawBytes: raw.length,
    compressedBytes: compressed.length,
    generatedAt: new Date().toISOString(),
  };
  const tmpMf = `${CLI_EMBEDDED_MANIFEST}.tmp`;
  fs.writeFileSync(tmpMf, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpMf, CLI_EMBEDDED_MANIFEST);

  console.log(
    `[OK] Embedded amdpit-cli v${appVersion} (${profile}): ${(raw.length / 1024 / 1024).toFixed(2)} MiB -> ${(compressed.length / 1024 / 1024).toFixed(2)} MiB gzip (sha256=${sha256.slice(0, 12)}...)`
  );
}

function packEmbeddedNative(profile, appVersion) {
  const targetDir = process.env.CARGO_TARGET_DIR || path.join(ROOT, 'target-amd-build');
  const nativeExe = path.join(targetDir, profile, 'amdpit-native.exe');
  if (!fs.existsSync(nativeExe)) {
    throw new Error(`Built amdpit-native.exe not found at: ${nativeExe}`);
  }
  fs.mkdirSync(EMBEDDED_DIR, { recursive: true });
  const raw = fs.readFileSync(nativeExe);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const compressed = zlib.gzipSync(raw, { level: 9 });

  const tmpGz = `${NATIVE_EMBEDDED_GZ}.tmp`;
  fs.writeFileSync(tmpGz, compressed);
  fs.renameSync(tmpGz, NATIVE_EMBEDDED_GZ);

  const manifest = {
    version: appVersion,
    profile,
    binaryName: 'amdpit-native.exe',
    sha256,
    rawBytes: raw.length,
    compressedBytes: compressed.length,
    generatedAt: new Date().toISOString(),
  };
  const tmpMf = `${NATIVE_EMBEDDED_MANIFEST}.tmp`;
  fs.writeFileSync(tmpMf, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpMf, NATIVE_EMBEDDED_MANIFEST);

  console.log(
    `[OK] Embedded amdpit-native v${appVersion} (${profile}): ${(raw.length / 1024 / 1024).toFixed(2)} MiB -> ${(compressed.length / 1024 / 1024).toFixed(2)} MiB gzip (sha256=${sha256.slice(0, 12)}...)`
  );
}

async function main() {
  const args = process.argv.slice(2);
  const stageIdx = args.indexOf('--stage');
  const stage = stageIdx >= 0 ? args[stageIdx + 1] : 'pre-cli';
  const profileIdx = args.indexOf('--profile');
  const profile = profileIdx >= 0 ? args[profileIdx + 1] : 'release';
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const appVersion = pkg.version;

  if (stage === 'pre-cli') {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'sync-version.js')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'split-vi-locales.cjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-amd-agui-runtime.cjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    normalizeAgentSkillsZip(appVersion);
    buildEmbeddedAmdContextPack(appVersion);
    verifyMuseEmbeddedAssets();
    await ensureEmbeddedMihomo();
  } else if (stage === 'pack-cli') {
    packEmbeddedCli(profile, appVersion);
  } else if (stage === 'pack-native') {
    packEmbeddedNative(profile, appVersion);
  } else {
    throw new Error(`Unknown --stage: ${stage}`);
  }
}

main().catch((err) => {
  console.error('[ERROR] prepare-embedded-assets failed:', err.message || err);
  process.exit(1);
});

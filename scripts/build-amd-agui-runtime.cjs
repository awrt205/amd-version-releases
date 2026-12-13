#!/usr/bin/env node
'use strict';

/**
 * AMD+ Antigravity Engine V2.0.0 Builder
 *
 * Compiles our owned TypeScript runtime (`packages/amd-antigravity-runtime/`) via esbuild
 * and bundles our owned built-in plugins & themes (`packages/amd-antigravity-plugins/`) into:
 *  - src-tauri/resources/bettergravity-patcher.zip   (runtime/main.cjs, runtime/preload.cjs, runtime/overlay.html, runtime/repair.cjs, patcher-cli.cjs, manifest.json)
 *  - src-tauri/resources/bettergravity-community.zip (community/plugins/*, community/themes/*)
 *  - src-tauri/resources/bettergravity-catalog.json  (100% offline local catalog with SHA-256)
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const os = require('os');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const RUNTIME_VERSION = '2.0.0';
const MARKER_MAIN = '/*__AMD_UNIFIED_RUNTIME_1_0_7__*/';
const MARKER_PRELOAD = '/*__AMD_UNIFIED_PRELOAD_1_0_7__*/';
const MARKER_PETS = '/*__AMD_UNIFIED_PETS_1_7_0__*/';
const MARKER_LANGPACK = '/*__AMD_UNIFIED_LANGPACK_1_0_0__*/';
const MARKER_WALLPAPER = '/*__AMD_UNIFIED_WALLPAPER_1_2_0__*/';
const MARKER_CHAT_FRAME = '/*__AMD_UNIFIED_CHAT_FRAME_1_4_1__*/';
const MARKER_TEAM_SWARM = '/*__AMD_UNIFIED_TEAM_SWARM_1_0_0__*/';

const ROOT = path.resolve(__dirname, '..');
const RT_DIR = path.join(ROOT, 'packages', 'amd-antigravity-runtime');
const PLUGINS_ROOT = path.join(ROOT, 'packages', 'amd-antigravity-plugins');
const RESOURCES_DIR = path.join(ROOT, 'src-tauri', 'resources');
const PATCHER_ZIP = path.join(RESOURCES_DIR, 'bettergravity-patcher.zip');
const COMMUNITY_ZIP = path.join(RESOURCES_DIR, 'bettergravity-community.zip');
const CATALOG_JSON = path.join(RESOURCES_DIR, 'bettergravity-catalog.json');

// ---------------------------------------------------------------------------
// Zero-dependency spec-compliant ZIP reader/writer (forward slashes)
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

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function syntaxCheckJs(name, code) {
  const tmpFile = path.join(os.tmpdir(), `amd-check-${Date.now()}-${name.replace(/[^\w.-]/g, '_')}`);
  fs.writeFileSync(tmpFile, code, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString('utf8') : String(err);
    throw new Error(`Syntax check failed for ${name}:\n${stderr}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

function walkFiles(dir, baseDir = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      out.push({ rel, full });
    }
  }
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function parseThemeHeader(css) {
  const meta = {};
  for (const line of css.split(/\r?\n/).slice(0, 32)) {
    const trimmed = line.trim().replace(/^\/\*+/, '').replace(/^\*+/, '').trim();
    if (!trimmed.startsWith('@')) continue;
    const m = /^@(\w+)\s+(.+)$/.exec(trimmed);
    if (m) meta[m[1].toLowerCase()] = m[2].replace(/\*\/$/, '').trim();
  }
  return meta;
}

// ---------------------------------------------------------------------------
// 1. Compile packages/amd-antigravity-runtime via esbuild
// ---------------------------------------------------------------------------
async function compileRuntime() {
  const aliasPlugin = {
    name: 'amd-runtime-deps',
    setup(build) {
      build.onResolve({ filter: /^@bettergravity\/(plugin-api|theme-api|marketplace)$/ }, (args) => {
        const pkg = args.path.split('/')[1];
        return { path: path.join(RT_DIR, 'deps', pkg, 'index.ts') };
      });
    }
  };

  const shared = {
    bundle: true,
    target: ['node22', 'chrome130'],
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
    plugins: [aliasPlugin]
  };

  const worldResult = await esbuild.build({
    ...shared,
    entryPoints: [path.join(RT_DIR, 'src', 'world', 'index.ts')],
    platform: 'browser',
    format: 'iife',
    write: false
  });
  const worldSource = worldResult.outputFiles[0]?.text;
  if (!worldSource) throw new Error('World runtime produced empty output');

  const [mainResult, preloadResult] = await Promise.all([
    esbuild.build({
      ...shared,
      entryPoints: [path.join(RT_DIR, 'src', 'main', 'index.ts')],
      platform: 'node',
      format: 'cjs',
      external: ['electron'],
      write: false
    }),
    esbuild.build({
      ...shared,
      entryPoints: [path.join(RT_DIR, 'src', 'preload', 'index.ts')],
      platform: 'node',
      format: 'cjs',
      external: ['electron'],
      define: { __WORLD_SOURCE__: JSON.stringify(worldSource) },
      write: false
    })
  ]);

  const mainCode = `${MARKER_MAIN}\n${mainResult.outputFiles[0].text}`;
  const preloadCode = `${MARKER_PRELOAD}\n${preloadResult.outputFiles[0].text}`;
  syntaxCheckJs('main.cjs', mainCode);
  syntaxCheckJs('preload.cjs', preloadCode);

  const overlayHtml = fs.readFileSync(path.join(RT_DIR, 'src', 'overlay.html'));
  return {
    mainBuf: Buffer.from(mainCode, 'utf8'),
    preloadBuf: Buffer.from(preloadCode, 'utf8'),
    overlayBuf: overlayHtml,
    worldKb: (worldSource.length / 1024).toFixed(1)
  };
}

async function compileAiProvidersPlugin() {
  const aiProvDir = path.join(PLUGINS_ROOT, 'plugins', 'ai-providers');
  const entry = path.join(aiProvDir, 'src', 'index.js');
  if (!fs.existsSync(entry)) return;
  const built = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: ['chrome130'],
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
    write: false
  });
  const code = built.outputFiles[0]?.text;
  if (!code) throw new Error('ai-providers plugin bundle produced empty output');
  syntaxCheckJs('ai-providers-index.js', code);
  fs.writeFileSync(path.join(aiProvDir, 'index.js'), code, 'utf8');
}

// ---------------------------------------------------------------------------
// 2. Pack packages/amd-antigravity-plugins into community zip + catalog.json
// ---------------------------------------------------------------------------
function buildPluginsBundle() {
  const zipEntries = [];
  const catalogEntries = [];

  // Plugins
  const pluginsDir = path.join(PLUGINS_ROOT, 'plugins');
  for (const dirent of fs.readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
    const id = dirent.name;
    const dir = path.join(pluginsDir, id);
    const manifestPath = path.join(dir, 'plugin.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
    const files = walkFiles(dir);
    const fileEntries = [];
    let totalBytes = 0;

    for (const f of files) {
      if (id === 'ai-providers' && f.rel.startsWith('src/')) continue;
      const data = fs.readFileSync(f.full);
      if ((id === 'pets' || id === 'langpack' || id === 'wallpaper-studio' || id === 'animated-chat-frame' || id === 'ai-providers' || id === 'gemini-api-key' || id === 'team-swarm') && f.rel === 'index.js') {
        syntaxCheckJs(`${id}-index.js`, data.toString('utf8'));
      }
      totalBytes += data.length;
      fileEntries.push({ name: f.rel, bytes: data.length, sha256: sha256Hex(data) });
      zipEntries.push({ name: `community/plugins/${id}/${f.rel}`, data });
    }

    catalogEntries.push({
      id,
      kind: 'plugin',
      name: manifest.name || id,
      description: manifest.description || '',
      version: manifest.version || '1.0.0',
      author: 'AMD+',
      ...(Array.isArray(manifest.platforms) ? { platforms: manifest.platforms } : id === 'computer-use' ? { platforms: ['windows'] } : {}),
      path: `community/plugins/${id}`,
      bytes: totalBytes,
      files: fileEntries
    });
  }

  // Themes
  const themesDir = path.join(PLUGINS_ROOT, 'themes');
  for (const dirent of fs.readdirSync(themesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (dirent.name.startsWith('.')) continue;
    if (dirent.isFile() && dirent.name.toLowerCase().endsWith('.css')) {
      const full = path.join(themesDir, dirent.name);
      const data = fs.readFileSync(full);
      const meta = parseThemeHeader(data.toString('utf8'));
      const id = dirent.name;
      zipEntries.push({ name: `community/themes/${id}`, data });
      catalogEntries.push({
        id,
        kind: 'theme',
        name: meta.name || id.replace(/\.css$/i, ''),
        description: meta.description || '',
        version: meta.version || '1.0.0',
        author: 'AMD+',
        path: `community/themes/${id}`,
        bytes: data.length,
        files: [{ name: id, bytes: data.length, sha256: sha256Hex(data) }]
      });
    }
  }

  // Bundled Chibi Pets (100% embedded inside AMD+.exe for offline installation)
  const petsDir = path.join(PLUGINS_ROOT, 'pets');
  let bundledPetCount = 0;
  if (fs.existsSync(petsDir)) {
    for (const dirent of fs.readdirSync(petsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
      const petId = dirent.name;
      const dir = path.join(petsDir, petId);
      const manifestPath = path.join(dir, 'pet.json');
      if (!fs.existsSync(manifestPath)) continue;
      const files = walkFiles(dir);
      for (const f of files) {
        const data = fs.readFileSync(f.full);
        zipEntries.push({ name: `community/pets/${petId}/${f.rel}`, data });
      }
      bundledPetCount += 1;
    }
  }

  const catalog = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    amdUnified: true,
    runtimeVersion: RUNTIME_VERSION,
    bundledPets: bundledPetCount,
    entries: catalogEntries
  };

  return { zipEntries, catalog, bundledPetCount };
}

async function main() {
  const verifyOnly = process.argv.includes('--verify');

  if (!verifyOnly) {
    await compileAiProvidersPlugin();
    const compiled = await compileRuntime();
    const existingPatcher = readZip(PATCHER_ZIP);
    const keepMap = new Map(existingPatcher.map((e) => [e.name, e]));

    const mainEntry = { name: 'runtime/main.cjs', data: compiled.mainBuf };
    const preloadEntry = { name: 'runtime/preload.cjs', data: compiled.preloadBuf };
    const overlayEntry = { name: 'runtime/overlay.html', data: compiled.overlayBuf };
    const repairEntry = keepMap.get('runtime/repair.cjs');
    const cliEntry = keepMap.get('patcher-cli.cjs');
    if (!repairEntry || !cliEntry) {
      throw new Error('Existing patcher zip missing repair.cjs or patcher-cli.cjs');
    }

    const manifest = {
      version: RUNTIME_VERSION,
      amdUnified: true,
      generatedAt: new Date().toISOString(),
      files: {
        'patcher-cli.cjs': { path: 'patcher-cli.cjs', sha256: sha256Hex(cliEntry.data) },
        'runtime/main.cjs': { path: 'runtime/main.cjs', sha256: sha256Hex(mainEntry.data) },
        'runtime/preload.cjs': { path: 'runtime/preload.cjs', sha256: sha256Hex(preloadEntry.data) },
        'runtime/repair.cjs': { path: 'runtime/repair.cjs', sha256: sha256Hex(repairEntry.data) },
        'runtime/overlay.html': { path: 'runtime/overlay.html', sha256: sha256Hex(overlayEntry.data) }
      }
    };
    const manifestEntry = { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8') };

    writeZip(PATCHER_ZIP, [mainEntry, preloadEntry, cliEntry, manifestEntry, overlayEntry, repairEntry]);

    const { zipEntries, catalog, bundledPetCount } = buildPluginsBundle();
    writeZip(COMMUNITY_ZIP, zipEntries);
    fs.writeFileSync(CATALOG_JSON, JSON.stringify(catalog, null, 2) + '\n', 'utf8');

    console.log(
      `[OK] AMD+ Antigravity Engine v${RUNTIME_VERSION} built (world=${compiled.worldKb} KB, main=${(compiled.mainBuf.length / 1024).toFixed(1)} KB, preload=${(compiled.preloadBuf.length / 1024).toFixed(1)} KB, catalog=${catalog.entries.length} items, bundledPets=${bundledPetCount})`
    );
  }

  // Round-trip verify written archives
  const vPatcher = readZip(PATCHER_ZIP);
  const vMain = vPatcher.find((e) => e.name === 'runtime/main.cjs')?.data.toString('utf8') ?? '';
  const vPreload = vPatcher.find((e) => e.name === 'runtime/preload.cjs')?.data.toString('utf8') ?? '';
  if (!vMain.includes(MARKER_MAIN) || !vPreload.includes(MARKER_PRELOAD)) {
    throw new Error('Verification failed: patcher zip missing v1.0.0 markers');
  }
  syntaxCheckJs('verify-main.cjs', vMain);
  syntaxCheckJs('verify-preload.cjs', vPreload);

  const vComm = readZip(COMMUNITY_ZIP);
  const vPets = vComm.find((e) => e.name === 'community/plugins/pets/index.js')?.data.toString('utf8') ?? '';
  if (!vPets.includes(MARKER_PETS)) {
    throw new Error('Verification failed: community zip missing Pets marker');
  }
  syntaxCheckJs('verify-pets.js', vPets);

  for (const [pid, marker] of [
    ['langpack', MARKER_LANGPACK],
    ['wallpaper-studio', MARKER_WALLPAPER],
    ['animated-chat-frame', MARKER_CHAT_FRAME],
    ['team-swarm', MARKER_TEAM_SWARM]
  ]) {
    const src = vComm.find((e) => e.name === `community/plugins/${pid}/index.js`)?.data.toString('utf8') ?? '';
    if (!src.includes(marker)) {
      throw new Error(`Verification failed: community zip missing ${pid} marker`);
    }
    syntaxCheckJs(`verify-${pid}.js`, src);
  }
  const hasViLangPack = vComm.some((e) => e.name === 'community/plugins/langpack/locales/base.vi.json');
  if (!hasViLangPack) {
    throw new Error('Verification failed: missing community/plugins/langpack/locales/base.vi.json');
  }

  const bundledChibiManifests = vComm.filter((e) => /^community\/pets\/[^/]+\/pet\.json$/.test(e.name));
  if (bundledChibiManifests.length < 10) {
    throw new Error(`Verification failed: expected >=10 bundled chibi pets, found ${bundledChibiManifests.length}`);
  }

  const vCatalog = JSON.parse(fs.readFileSync(CATALOG_JSON, 'utf8'));
  if (!vCatalog.amdUnified || !Array.isArray(vCatalog.entries) || vCatalog.entries.length < 10) {
    throw new Error('Verification failed: catalog.json invalid');
  }
  console.log(
    `[VERIFIED] AMD+ Engine v${RUNTIME_VERSION} archives clean (${vPatcher.length} runtime files, ${vComm.length} plugin/theme/pet files, ${bundledChibiManifests.length} bundled chibi pets, ${vCatalog.entries.length} catalog entries)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

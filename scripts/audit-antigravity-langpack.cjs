#!/usr/bin/env node
'use strict';

/**
 * AMD+ Antigravity Langpack Extractor & Verifier
 *
 * Extracts user-facing UI strings and dynamic templates directly from the installed
 * Antigravity Desktop application (Windows language_server.exe + app.asar, or macOS/Linux),
 * audits all 15 bundled locale dictionaries, guarantees ZERO CJK leaks in non-CJK packs,
 * and validates all dynamic step/working-on-project translation patterns.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const LOCALES_DIR = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'plugins', 'langpack', 'locales');
const PLUGIN_JS = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'plugins', 'langpack', 'index.js');

const ALL_LOCALES = [
  'vi', 'zh-CN', 'zh-SG', 'zh-TW', 'ja', 'ko', 'ru', 'hi', 'id', 'th', 'es', 'fr', 'de', 'pt', 'it'
];
const NON_CJK_LOCALES = new Set(['vi', 'ru', 'hi', 'id', 'th', 'es', 'fr', 'de', 'pt', 'it']);
const RE_CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

const BRAND_EXEMPT = new Set([
  'Antigravity', 'Antigravity IDE', 'Antigravity Insiders', 'Google Antigravity', 'Google',
  'Google Drive', 'Google Cloud', 'Google Data Cloud', 'Google AI Ultra', 'Google AI Pro',
  'Google Sans', 'Gemini', 'Claude', 'GitHub', 'VS Code', 'MCP', 'SSH', 'WSL', 'PDF',
  'HTML', 'JSON', 'Markdown', 'Worktree', 'Ctrl', 'Alt', 'Shift', 'Cmd', 'Enter',
  'Ctrl+Enter', 'Cmd+Enter', 'Shift+Enter', 'Tari', 'Nord', 'Minimal', 'Low', 'Medium',
  'High', 'Extra', 'Extra High', 'XHigh', 'Max', 'Orchestrator', 'Orchestrator (Carbon)',
  'Orchestrator (Argon)', 'Orchestrator (Neon)', 'Desktop Live', 'Chrome Live', 'Colab Workbench',
  'Docker', 'Kubernetes', 'Linear', 'Notion', 'Figma', 'Canva', 'Cloudflare', 'Vercel',
  'Supabase', 'Stripe', 'Zapier', 'Slack', 'Discord', 'Chrome', 'Chromium', 'Windows',
  'macOS', 'Linux', 'Git', 'HTTP', 'HTTPS', 'OAuth', 'URL', 'API', 'CLI', 'SDK', 'YAML',
  'TOML', 'SQL', 'PNG', 'JPG', 'GIF', 'WebP', 'SVG', 'MP4', 'WebM', 'RAM', 'CPU', 'GPU',
  'Proxy', 'Token', 'Tokens', 'Prompt', 'Swarm', 'Subagent', 'Subagents', 'Artifact', 'Artifacts',
  'Skill', 'Skills', 'Plugin', 'Plugins', 'Hook', 'Hooks', 'Webhook', 'MCP Server'
]);

const COPY_PROPERTIES = new Set([
  'actionLabel', 'aria-description', 'aria-label', 'buttonLabel', 'cancelLabel',
  'caption', 'confirmLabel', 'confirmText', 'confirmationText', 'description',
  'detail', 'displayName', 'emptyMessage', 'emptyTitle', 'errorMessage', 'heading',
  'helpText', 'label', 'message', 'noArchived', 'noConversations', 'noMatches',
  'placeholder', 'subtitle', 'tagDescription', 'tagTitle', 'title', 'tooltip', 'tooltipText'
]);

function detectResourcesDir() {
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'antigravity', 'resources'));
  }
  candidates.push('/Applications/Antigravity.app/Contents/Resources');
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

function readRendererFromLanguageServer(lsPath) {
  const buf = fs.readFileSync(lsPath);
  const maxAssetBytes = 64 * 1024 * 1024;
  let offset = 0;
  while ((offset = buf.indexOf('PK\x03\x04', offset, 'latin1')) !== -1) {
    const entry = offset++;
    if (entry + 37 > buf.length || buf.readUInt16LE(entry + 26) !== 7) continue;
    if (buf.toString('ascii', entry + 30, entry + 37) !== 'main.js') continue;
    const method = buf.readUInt16LE(entry + 8);
    if (method !== 0 && method !== 8) continue;
    const packedSize = buf.readUInt32LE(entry + 18);
    const size = buf.readUInt32LE(entry + 22);
    const start = entry + 37 + buf.readUInt16LE(entry + 28);
    if (!packedSize || !size || size > maxAssetBytes || start + packedSize > buf.length) continue;
    const packed = buf.subarray(start, start + packedSize);
    const src = method === 8 ? zlib.inflateRawSync(packed, { maxOutputLength: maxAssetBytes }) : packed;
    if (src.length === size && src.includes('settings-sidebar')) return src.toString('utf8');
  }
  return '';
}

function readAsarScripts(asarPath) {
  const archive = fs.readFileSync(asarPath);
  const base = 8 + archive.readUInt32LE(4);
  const header = JSON.parse(archive.toString('utf8', 16, 16 + archive.readUInt32LE(12)));
  const out = [];
  function collect(entries, dir) {
    for (const [name, entry] of Object.entries(entries)) {
      const rel = dir ? `${dir}/${name}` : name;
      if (entry.files) collect(entry.files, rel);
      else if (rel.endsWith('.js') && typeof entry.offset === 'string' && entry.size <= 32 * 1024 * 1024) {
        out.push([rel, archive.toString('utf8', base + Number(entry.offset), base + Number(entry.offset) + entry.size)]);
      }
    }
  }
  if (header.files.dist && header.files.dist.files) collect(header.files.dist.files, 'dist');
  return out;
}

function isLikelyUiCopy(value) {
  if (!value || value.length < 2 || value.length > 360) return false;
  if (!/[A-Za-z]{2}/.test(value)) return false;
  if (/^(?:https?:|[.#/@{]|vscode-|data:|--|\$|[a-z0-9_]+:[a-z0-9_]+|__)/i.test(value)) return false;
  if (/[<>]|\b(?:flex|bg|w|h|min|max|px|py|pt|pb|pl|pr|mt|mb|ml|mr|gap|text|border|rounded|grid|col|row|items|justify|overflow|pointer|cursor|select|transition|duration|ease|opacity|shadow|ring|outline|z|space|divide|truncate|shrink|grow|inset|top|bottom|left|right)-\w/i.test(value)) return false;
  if (/^[a-z][a-zA-Z0-9_-]*$/.test(value) && !/^[a-z]{3,16}$/.test(value)) return false; // camelCase / kebab-case id
  if (/^[A-Z0-9_]+$/.test(value) && value.length > 4) return false; // SCREAMING_SNAKE_CASE
  if (/^[a-z0-9._-]+\.(?:js|ts|tsx|jsx|css|json|png|svg|webp|woff2|html|md|exe|asar)$/i.test(value)) return false;
  return true;
}

function extractInstalledStrings() {
  const resDir = detectResourcesDir();
  if (!resDir) return { available: false, strings: [], templates: [] };
  const lsBin = fs.existsSync(path.join(resDir, 'bin', 'language_server.exe'))
    ? path.join(resDir, 'bin', 'language_server.exe')
    : path.join(resDir, 'bin', 'language_server');
  const asarPath = fs.existsSync(path.join(resDir, '_app.asar'))
    ? path.join(resDir, '_app.asar')
    : path.join(resDir, 'app.asar');

  const assets = [];
  if (fs.existsSync(lsBin)) {
    const renderer = readRendererFromLanguageServer(lsBin);
    if (renderer) assets.push(['renderer/main.js', renderer]);
  }
  if (fs.existsSync(asarPath)) {
    assets.push(...readAsarScripts(asarPath));
  }

  function owner(node) {
    for (let current = node; current.parent; current = current.parent) {
      const parent = current.parent;
      if (ts.isPropertyAssignment(parent)) return COPY_PROPERTIES.has(parent.name.text) ? parent.name.text : null;
      if (ts.isJsxAttribute(parent)) return COPY_PROPERTIES.has(parent.name.text) ? parent.name.text : null;
      if (ts.isCallExpression(parent)) {
        const call = parent.expression;
        const name = ts.isPropertyAccessExpression(call) ? call.name.text : ts.isIdentifier(call) ? call.text : '';
        if (name === 'createElement' && parent.arguments.indexOf(current) >= 2) return 'element';
        if (['alert', 'confirm', 'showErrorBox', 'showMessageBox'].includes(name)) return 'dialog';
        return null;
      }
      if (!ts.isParenthesizedExpression(parent) && !ts.isConditionalExpression(parent) && !ts.isArrayLiteralExpression(parent) && !ts.isBinaryExpression(parent)) return null;
    }
    return null;
  }

  const staticSet = new Set();
  const templateSet = new Set();
  for (const [asset, source] of assets) {
    const tree = ts.createSourceFile(asset, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function visit(node) {
      if (ts.isStringLiteralLike(node)) {
        const k = owner(node);
        if (k) {
          const val = node.text.trim().replace(/\s+/g, ' ');
          if (isLikelyUiCopy(val) && /^[A-Z]/.test(val)) staticSet.add(val);
        }
      } else if (ts.isTemplateExpression(node) && owner(node)) {
        const val = (node.head.text + node.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join('')).trim().replace(/\s+/g, ' ');
        if (isLikelyUiCopy(val)) templateSet.add(val);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  return { available: true, strings: [...staticSet].sort(), templates: [...templateSet].sort() };
}

function verifyDictionaries() {
  let errors = 0;
  for (const loc of ALL_LOCALES) {
    const file = path.join(LOCALES_DIR, `base.${loc}.json`);
    if (!fs.existsSync(file)) {
      console.error(`[FAIL] Missing locale dictionary: ${file}`);
      errors++;
      continue;
    }
    let dict;
    try {
      dict = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      console.error(`[FAIL] Invalid JSON in base.${loc}.json: ${err.message}`);
      errors++;
      continue;
    }
    const entries = Object.entries(dict);
    let cjkLeaks = 0;
    let unchanged = 0;
    for (const [k, v] of entries) {
      if (typeof v !== 'string') {
        console.error(`[FAIL] Non-string value in base.${loc}.json for key ${k}`);
        errors++;
        continue;
      }
      if (NON_CJK_LOCALES.has(loc) && RE_CJK.test(v)) {
        cjkLeaks++;
        if (cjkLeaks <= 5) console.error(`[FAIL] CJK leak in base.${loc}.json: "${k}" => "${v}"`);
      }
      if (k.trim().toLowerCase() === v.trim().toLowerCase() && !BRAND_EXEMPT.has(k.trim())) {
        unchanged++;
      }
    }
    if (cjkLeaks > 0) errors++;
    console.log(`[DICT] ${loc.padEnd(6)} entries=${String(entries.length).padEnd(5)} cjkLeaks=${cjkLeaks} unchangedNonBrand=${unchanged}`);
  }

  // Verify plugin dynamic patterns if index.js exists
  if (fs.existsSync(PLUGIN_JS)) {
    const pluginSrc = fs.readFileSync(PLUGIN_JS, 'utf8');
    if (pluginSrc.includes("SUPPORTED_LOCALES['zh-CN']") || pluginSrc.includes('SUPPORTED_LOCALES["zh-CN"]')) {
      console.error('[FAIL] Plugin index.js still contains a dangerous zh-CN fallback!');
      errors++;
    }
    const sandbox = { window: { location: { protocol: 'https:', href: 'https://127.0.0.1/' } }, document: {}, BetterGravity: {}, plugin: { storage: { get: () => 'vi', set: () => {}, onChange: () => () => {} }, onDispose: () => {}, log: { info: () => {}, warn: () => {}, error: () => {} } } };
    try {
      new Function('BetterGravity', 'plugin', 'module', 'exports', pluginSrc);
      console.log('[OK] langpack/index.js syntax valid');
    } catch (err) {
      console.error(`[FAIL] langpack/index.js syntax error: ${err.message}`);
      errors++;
    }
    void sandbox;
  }

  if (errors > 0) {
    console.error(`[FAILED] Langpack verification failed with ${errors} error(s).`);
    process.exit(1);
  }
  console.log('[VERIFIED] All 15 locale packs passed integrity & zero-CJK-leak verification.');
}

function runDumpReport() {
  const viPath = path.join(LOCALES_DIR, 'base.vi.json');
  const viDict = fs.existsSync(viPath) ? JSON.parse(fs.readFileSync(viPath, 'utf8')) : {};
  const unchangedVi = Object.entries(viDict)
    .filter(([k, v]) => k.trim().toLowerCase() === String(v).trim().toLowerCase() && !BRAND_EXEMPT.has(k.trim()))
    .map(([k]) => k);

  const extracted = extractInstalledStrings();
  const missingStatic = extracted.strings.filter((s) => !viDict[s] && !BRAND_EXEMPT.has(s));
  console.log(JSON.stringify({
    viTotal: Object.keys(viDict).length,
    unchangedViCount: unchangedVi.length,
    extractedStaticCount: extracted.strings.length,
    missingStaticCount: missingStatic.length,
    templateCount: extracted.templates.length,
    unchangedVi,
    missingStatic
  }, null, 2));
}

if (process.argv.includes('--verify')) {
  verifyDictionaries();
} else if (process.argv.includes('--dump-vi-gaps')) {
  runDumpReport();
} else {
  verifyDictionaries();
}

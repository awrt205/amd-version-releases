#!/usr/bin/env node
'use strict';

/**
 * Tiered Frontend Hardening & Obfuscation for AMD+ Release builds (`AMDPIT_SECURE_BUILD=1`).
 *
 * - Strips all `.map` files and `sourceMappingURL` comments unconditionally.
 * - Uses `javascript-obfuscator` with two tiers chosen by chunk CONTENT (its file name), not size:
 *     * SECURE tier (logic chunks: lower-case names such as services, vaults, OAuth / token / model
 *       helpers, <= 450 KB): RC4 string array with chained function wrappers + index shift,
 *       control flow flattening 0.5, dead code injection 0.2, numbers-to-expressions, splitStrings,
 *       transformObjectKeys, hexadecimal identifiers, selfDefending, disableConsoleOutput.
 *     * UI tier (render chunks: PascalCase pages/components, `use*` hooks, App, index): RC4 string
 *       array with cheap variable wrappers + index shift, hexadecimal identifiers, selfDefending,
 *       disableConsoleOutput. No control flow flattening and no transformObjectKeys: those two
 *       cost the most on hot render paths.
 * - Skips third-party vendor chunks, `i18n-core-` (pure locale data), and Web Workers (`*.worker-*.js`).
 * - Always prepends the runtime anti-inspect guard on entry `index-*.js` (freezes `__TAURI_INTERNALS__`,
 *   silences console, blocks F12 / Ctrl+Shift+I / Ctrl+Shift+J / Ctrl+Shift+C / Ctrl+U).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');

const STRONG_TIER_MAX_BYTES = 450 * 1024;
const MAX_OBFUSCATE_BYTES = 2_500_000;

const SKIP_PREFIXES = [
  'react-vendor-',
  'i18n-vendor-',
  'i18n-core-',
  'tauri-vendor-',
  'ui-vendor-',
  'xterm-vendor-',
  'dnd-vendor-',
  'crypto-qr-vendor-',
  'vendor-',
];

const SECURE_OBFUSCATOR_OPTIONS = {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.5,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.2,
  numbersToExpressions: true,
  debugProtection: false,
  disableConsoleOutput: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  selfDefending: true,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 10,
  stringArray: true,
  stringArrayCallsTransform: true,
  stringArrayEncoding: ['rc4'],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.75,
  stringArrayWrappersCount: 2,
  stringArrayWrappersChainedCalls: true,
  stringArrayWrappersType: 'function',
  transformObjectKeys: true,
  unicodeEscapeSequence: false,
};

const UI_OBFUSCATOR_OPTIONS = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  debugProtection: false,
  disableConsoleOutput: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  selfDefending: true,
  simplify: true,
  splitStrings: false,
  stringArray: true,
  stringArrayCallsTransform: false,
  stringArrayEncoding: ['rc4'],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.75,
  stringArrayWrappersCount: 1,
  stringArrayWrappersType: 'variable',
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
};

/** Logic chunks (services, vaults, helpers) get lower-case names from Rollup. */
function isSecureLogicChunk(base, size) {
  if (size > STRONG_TIER_MAX_BYTES) return false;
  if (base.startsWith('index-') || base.startsWith('use')) return false;
  return /^[a-z]/.test(base);
}

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function tryLoadObfuscator() {
  try {
    return require('javascript-obfuscator');
  } catch {
    return null;
  }
}

function buildRuntimeAntiInspectBanner() {
  // Compact runtime hardening IIFE injected into the entry chunk only.
  // Freezes Tauri bridge, silences console, and blocks DevTools accelerator shortcuts.
  return (
    ';(function(){try{' +
    'var _n=function(){};' +
    'if(typeof window!=="undefined"&&window.__TAURI_INTERNALS__){' +
    '["log","debug","info","table","trace"].forEach(function(k){try{console[k]=_n}catch(e){}});' +
    'try{Object.freeze(window.__TAURI_INTERNALS__);}catch(e){}' +
    'window.addEventListener("keydown",function(ev){' +
    'var k=(ev.key||"").toUpperCase();' +
    'var ctrl=ev.ctrlKey||ev.metaKey;' +
    'if(k==="F12"||(ctrl&&ev.shiftKey&&(k==="I"||k==="J"||k==="C"))||(ctrl&&k==="U")){' +
    'ev.preventDefault();ev.stopPropagation();return false;' +
    '}},true);' +
    'window.addEventListener("contextmenu",function(ev){' +
    'var t=ev.target;' +
    'if(t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"||t.isContentEditable))return;' +
    'ev.preventDefault();' +
    '},true);' +
    '}}catch(e){}})();\n'
  );
}

function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error('[secure-build] dist/ directory not found. Run vite build first.');
    process.exit(1);
  }

  // 1. Remove any sourcemaps unconditionally
  let removedMaps = 0;
  for (const file of walk(DIST_DIR)) {
    if (file.endsWith('.map')) {
      fs.unlinkSync(file);
      removedMaps += 1;
    }
  }

  const secureEnabled =
    process.env.AMDPIT_SECURE_BUILD === '1' || process.argv.includes('--force');
  const strictMode =
    process.env.AMDPIT_OBFUSCATE_STRICT === '1' || process.argv.includes('--strict');
  if (!secureEnabled) {
    console.log(
      `[secure-build] Clean check passed (removed ${removedMaps} sourcemaps; AMDPIT_SECURE_BUILD!=1).`
    );
    return;
  }

  const obfuscator = tryLoadObfuscator();
  if (!obfuscator && strictMode) {
    console.error(
      '[secure-build] FATAL: javascript-obfuscator is required in strict secure build mode (run: npm install --save-dev javascript-obfuscator).'
    );
    process.exit(1);
  }

  const jsFiles = walk(ASSETS_DIR).filter((f) => f.endsWith('.js'));
  let secureCount = 0;
  let uiCount = 0;
  let bannerOnlyCount = 0;
  let skippedCount = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;
  const startedAt = Date.now();

  for (const file of jsFiles) {
    const base = path.basename(file);
    if (
      SKIP_PREFIXES.some((prefix) => base.startsWith(prefix)) ||
      base.includes('.worker-')
    ) {
      skippedCount += 1;
      continue;
    }

    let code = fs.readFileSync(file, 'utf8');
    bytesBefore += Buffer.byteLength(code, 'utf8');
    // Strip any sourceMappingURL comments
    code = code.replace(/\/\/# sourceMappingURL=.*$/gm, '');

    if (obfuscator && code.length < MAX_OBFUSCATE_BYTES) {
      const isSecure = isSecureLogicChunk(base, code.length);
      const options = isSecure ? SECURE_OBFUSCATOR_OPTIONS : UI_OBFUSCATOR_OPTIONS;
      const result = obfuscator.obfuscate(code, options);
      code = result.getObfuscatedCode();
      if (isSecure) secureCount += 1;
      else uiCount += 1;
    } else {
      bannerOnlyCount += 1;
    }

    if (base.startsWith('index-')) {
      code = buildRuntimeAntiInspectBanner() + code;
    }

    bytesAfter += Buffer.byteLength(code, 'utf8');
    fs.writeFileSync(file, code, 'utf8');
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[secure-build] Hardened ${secureCount + uiCount + bannerOnlyCount} app chunks ` +
      `(secure=${secureCount}, ui=${uiCount}, guardOnly=${bannerOnlyCount}, skipped=${skippedCount}, ` +
      `removedMaps=${removedMaps}, ${(bytesBefore / 1024 / 1024).toFixed(2)} MiB -> ${(bytesAfter / 1024 / 1024).toFixed(2)} MiB, ` +
      `mode=${obfuscator ? 'javascript-obfuscator' : 'esbuild+runtime-guard'}, ${elapsedSec}s).`
  );
}

main();

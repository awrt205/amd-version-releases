#!/usr/bin/env node
'use strict';

/**
 * Splits src/locales/vi.json (single source of truth) into domain chunks under
 * src/locales/chunks/ so boot only parses vi-core.json (~100 KB) while page
 * routes load their domain chunks in parallel before rendering (zero missing keys).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'src', 'locales', 'vi.json');
const OUT_DIR = path.join(ROOT, 'src', 'locales', 'chunks');

const CHUNK_GROUPS = {
  codex: ['codex', 'chatgptPlan', 'pelican', 'apiKeyFun'],
  settings: ['settings', 'instances', 'manual', 'wakeup'],
  platforms: [
    'claude',
    'workbuddy',
    't3code',
    'qoder',
    'minimaxCode',
    'codebuddy',
    'grok',
    'windsurf',
    'geminiDesktop',
    'trae',
    'mfaVault',
    'antigravityTokenUsage',
    'antigravityLaunch',
  ],
};

function main() {
  const raw = fs.readFileSync(SOURCE, 'utf8');
  const full = JSON.parse(raw);

  const assigned = new Set();
  const buckets = {
    core: {},
    codex: {},
    settings: {},
    platforms: {},
  };

  for (const [chunkName, keys] of Object.entries(CHUNK_GROUPS)) {
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(full, key)) {
        buckets[chunkName][key] = full[key];
        assigned.add(key);
      }
    }
  }

  for (const [key, value] of Object.entries(full)) {
    if (!assigned.has(key)) {
      buckets.core[key] = value;
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const summary = {};
  for (const [chunkName, obj] of Object.entries(buckets)) {
    const dest = path.join(OUT_DIR, `vi-${chunkName}.json`);
    const json = JSON.stringify(obj);
    fs.writeFileSync(dest, json, 'utf8');
    summary[chunkName] = `${(Buffer.byteLength(json, 'utf8') / 1024).toFixed(1)} KB`;
  }
  console.log('[split-vi-locales] generated chunks:', summary);
}

main();

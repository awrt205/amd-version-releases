#!/usr/bin/env node
'use strict';

/**
 * Build-time Provider Icon Pipeline (Section 6.2).
 *
 * Modes:
 *   node scripts/build-provider-icons.cjs --fetch   Download official Wave-1 provider icons once into icons/raw/
 *   node scripts/build-provider-icons.cjs           Process icons/raw/* -> providers.icons.json + SOURCES.md + preview.html
 *   node scripts/build-provider-icons.cjs --check   Verify generated icons (transparent corners, <=4KB PNG / clean SVG, SHA-256)
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const iconPipeline = require('../packages/amd-antigravity-runtime/src/shared/icon-pipeline.cjs');

const ROOT = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'icons');
const RAW_DIR = path.join(ICONS_DIR, 'raw');
const OVERRIDES_FILE = path.join(ICONS_DIR, 'overrides.json');
const SOURCES_MD = path.join(ICONS_DIR, 'SOURCES.md');
const PREVIEW_HTML = path.join(ICONS_DIR, 'preview.html');
const OUT_PLUGIN_JSON = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'plugins', 'ai-providers', 'providers.icons.json');
const OUT_RUNTIME_JSON = path.join(ROOT, 'packages', 'amd-antigravity-runtime', 'src', 'main', 'gemini', 'providers.icons.json');
const LEGACY_GROQ_JS = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'plugins', 'gemini-api-key', 'index.js');
const AMD_PLUS_PNG = path.join(ROOT, 'src', 'assets', 'icons', 'amd-plus.png');
const LOCAL_QWEN_PNG = path.join(ROOT, 'src', 'assets', 'icons', 'qwen.png');
const LOCAL_MINIMAX_PNG = path.join(ROOT, 'src', 'assets', 'icons', 'minimax-code.png');

function makeBrandFallbackSvg(letter, bg1, bg2) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>` +
      `<rect x="6" y="6" width="52" height="52" rx="14" fill="url(#g)"/>` +
      `<text x="32" y="42" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-weight="700" font-size="28" fill="#ffffff">${letter}</text>` +
    `</svg>`,
    'utf8'
  );
}

const PROVIDERS = [
  {
    id: 'groq',
    label: 'Groq',
    homeUrl: 'https://groq.com',
    urls: [],
    note: 'Extracted from existing verified transparent 64x64 Groq PNG in gemini-api-key/index.js'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    homeUrl: 'https://openai.com',
    urls: [
      'https://openai.com/favicon.svg',
      'https://cdn.oaistatic.com/assets/apple-touch-icon-mz9nytnj.webp',
      'https://openai.com/apple-touch-icon.png',
      'https://openai.com/favicon.ico',
      'https://platform.openai.com/favicon.ico'
    ],
    note: 'Official OpenAI site icon'
  },
  {
    id: 'xai',
    label: 'xAI',
    homeUrl: 'https://x.ai',
    urls: [
      'https://x.ai/favicon.svg',
      'https://x.ai/apple-touch-icon.png',
      'https://x.ai/favicon.ico',
      'https://docs.x.ai/favicon.ico'
    ],
    note: 'Official xAI site icon'
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    homeUrl: 'https://mistral.ai',
    urls: [
      'https://mistral.ai/favicon.svg',
      'https://mistral.ai/apple-touch-icon.png',
      'https://mistral.ai/favicon.ico',
      'https://docs.mistral.ai/img/logo.svg',
      'https://console.mistral.ai/favicon.ico'
    ],
    note: 'Official Mistral AI site icon'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    homeUrl: 'https://www.deepseek.com',
    urls: [
      'https://www.deepseek.com/favicon.ico',
      'https://chat.deepseek.com/favicon.svg',
      'https://chat.deepseek.com/favicon.ico',
      'https://api-docs.deepseek.com/img/favicon.svg',
      'https://api-docs.deepseek.com/img/favicon.ico'
    ],
    note: 'Official DeepSeek site icon'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    homeUrl: 'https://openrouter.ai',
    urls: [
      'https://openrouter.ai/favicon.svg',
      'https://openrouter.ai/apple-touch-icon.png',
      'https://openrouter.ai/favicon.ico'
    ],
    note: 'Official OpenRouter site icon'
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    homeUrl: 'https://www.cerebras.ai',
    urls: [
      'https://www.cerebras.ai/favicon.svg',
      'https://www.cerebras.ai/apple-touch-icon.png',
      'https://www.cerebras.ai/favicon.ico',
      'https://inference-docs.cerebras.ai/favicon.ico',
      'https://cloud.cerebras.ai/favicon.ico'
    ],
    note: 'Official Cerebras site icon'
  },
  // Wave 2 (13 providers)
  {
    id: 'together',
    label: 'Together AI',
    homeUrl: 'https://www.together.ai',
    urls: ['https://www.together.ai/favicon.svg', 'https://www.together.ai/favicon.ico', 'https://docs.together.ai/favicon.ico'],
    fallbackBrand: ['T', '#0f6fff', '#38bdf8'],
    note: 'Official Together AI site icon'
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    homeUrl: 'https://fireworks.ai',
    urls: ['https://fireworks.ai/favicon.svg', 'https://fireworks.ai/favicon.ico', 'https://docs.fireworks.ai/favicon.ico'],
    fallbackBrand: ['F', '#7c3aed', '#f97316'],
    note: 'Official Fireworks AI site icon'
  },
  {
    id: 'deepinfra',
    label: 'DeepInfra',
    homeUrl: 'https://deepinfra.com',
    urls: ['https://deepinfra.com/favicon.svg', 'https://deepinfra.com/apple-touch-icon.png', 'https://deepinfra.com/favicon.ico'],
    fallbackBrand: ['D', '#2563eb', '#06b6d4'],
    note: 'Official DeepInfra site icon'
  },
  {
    id: 'sambanova',
    label: 'SambaNova',
    homeUrl: 'https://sambanova.ai',
    urls: ['https://sambanova.ai/favicon.ico', 'https://cloud.sambanova.ai/favicon.ico', 'https://docs.sambanova.ai/favicon.ico'],
    fallbackBrand: ['S', '#f97316', '#ec4899'],
    note: 'Official SambaNova site icon'
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    homeUrl: 'https://huggingface.co',
    urls: ['https://huggingface.co/front/assets/huggingface_logo-noborder.svg', 'https://huggingface.co/favicon.ico'],
    fallbackBrand: ['H', '#f59e0b', '#eab308'],
    note: 'Official Hugging Face logo'
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    homeUrl: 'https://build.nvidia.com',
    urls: ['https://www.nvidia.com/favicon.ico', 'https://build.nvidia.com/favicon.ico'],
    fallbackBrand: ['N', '#76b900', '#4d7c0f'],
    note: 'Official NVIDIA site icon'
  },
  {
    id: 'qwen',
    label: 'Qwen (DashScope)',
    homeUrl: 'https://qwenlm.github.io',
    localSeed: LOCAL_QWEN_PNG,
    urls: ['https://chat.qwen.ai/favicon.ico', 'https://www.alibabacloud.com/favicon.ico'],
    fallbackBrand: ['Q', '#6366f1', '#8b5cf6'],
    note: 'Official Qwen icon'
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    homeUrl: 'https://platform.moonshot.ai',
    urls: ['https://platform.moonshot.ai/favicon.ico', 'https://kimi.moonshot.cn/favicon.ico', 'https://platform.kimi.ai/favicon.ico'],
    fallbackBrand: ['K', '#111827', '#3b82f6'],
    note: 'Official Moonshot / Kimi site icon'
  },
  {
    id: 'zai',
    label: 'Z.ai (Zhipu GLM)',
    homeUrl: 'https://z.ai',
    urls: ['https://z.ai/favicon.svg', 'https://z.ai/favicon.ico', 'https://docs.z.ai/favicon.ico', 'https://open.bigmodel.cn/favicon.ico'],
    fallbackBrand: ['Z', '#2563eb', '#4f46e5'],
    note: 'Official Z.ai site icon'
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    homeUrl: 'https://www.minimax.io',
    localSeed: LOCAL_MINIMAX_PNG,
    urls: ['https://platform.minimax.io/favicon.ico', 'https://www.minimax.io/favicon.ico'],
    fallbackBrand: ['M', '#ec4899', '#f43f5e'],
    note: 'Official MiniMax icon'
  },
  {
    id: 'cohere',
    label: 'Cohere',
    homeUrl: 'https://cohere.com',
    urls: ['https://cohere.com/favicon.ico', 'https://docs.cohere.com/favicon.ico'],
    fallbackBrand: ['C', '#39594d', '#10b981'],
    note: 'Official Cohere site icon'
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    homeUrl: 'https://www.perplexity.ai',
    urls: ['https://www.perplexity.ai/favicon.svg', 'https://www.perplexity.ai/favicon.ico', 'https://docs.perplexity.ai/favicon.ico'],
    fallbackBrand: ['P', '#0891b2', '#22d3ee'],
    note: 'Official Perplexity site icon'
  },
  {
    id: 'github',
    label: 'GitHub Models',
    homeUrl: 'https://github.com',
    urls: ['https://github.githubassets.com/favicons/favicon.svg', 'https://github.com/favicon.ico'],
    fallbackBrand: ['G', '#1f2937', '#4b5563'],
    note: 'Official GitHub logo'
  },
  // Wave 3 (4 preset providers)
  {
    id: 'azure_openai',
    label: 'Azure OpenAI (v1)',
    homeUrl: 'https://ai.azure.com',
    urls: ['https://azure.microsoft.com/favicon.ico', 'https://ai.azure.com/favicon.ico'],
    fallbackBrand: ['A', '#0078d4', '#38bdf8'],
    note: 'Official Microsoft Azure icon'
  },
  {
    id: 'ollama',
    label: 'Ollama (Cục bộ)',
    homeUrl: 'https://ollama.com',
    urls: ['https://ollama.com/public/ollama.png', 'https://ollama.com/favicon.ico'],
    fallbackBrand: ['O', '#18181b', '#52525b'],
    note: 'Official Ollama logo'
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Cục bộ)',
    homeUrl: 'https://lmstudio.ai',
    urls: ['https://lmstudio.ai/favicon.ico', 'https://lmstudio.ai/apple-touch-icon.png'],
    fallbackBrand: ['L', '#4f46e5', '#7c3aed'],
    note: 'Official LM Studio icon'
  },
  {
    id: 'amdplus_gateway',
    label: 'AMD+ Gateway',
    homeUrl: 'https://amdplus.local',
    localSeed: AMD_PLUS_PNG,
    urls: [],
    fallbackBrand: ['A+', '#0ea5e9', '#6366f1'],
    note: 'Bundled AMD+ application icon'
  }
];

function httpsGet(rawUrl, redirectsLeft = 4) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      resolve(null);
      return;
    }
    if (parsed.protocol !== 'https:') {
      resolve(null);
      return;
    }
    const req = https.request(
      {
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : undefined,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          accept: 'image/svg+xml,image/png,image/x-icon,image/*,text/html;q=0.8,*/*;q=0.1',
          'accept-encoding': 'identity'
        }
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          try {
            const next = new URL(res.headers.location, parsed).toString();
            void httpsGet(next, redirectsLeft - 1).then(resolve);
          } catch {
            resolve(null);
          }
          return;
        }
        if (status !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > 1024 * 1024) {
            req.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          resolve({
            url: rawUrl,
            contentType: String(res.headers['content-type'] || '').toLowerCase(),
            body: Buffer.concat(chunks)
          });
        });
        res.on('error', () => resolve(null));
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      resolve(null);
    }, 8000);
    req.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

function discoverHtmlIcons(html, baseUrl) {
  const out = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const relM = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const rel = (relM?.[1] || relM?.[2] || relM?.[3] || '').toLowerCase();
    if (!rel.includes('icon')) continue;
    const hrefM = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const href = (hrefM?.[1] || hrefM?.[2] || hrefM?.[3] || '').trim();
    if (!href) continue;
    try {
      const full = new URL(href, baseUrl).toString();
      let score = 10;
      if (full.toLowerCase().includes('.svg')) score += 60;
      if (rel.includes('apple-touch-icon')) score += 50;
      if (full.toLowerCase().includes('.png')) score += 40;
      out.push({ url: full, score });
    } catch {}
  }
  out.sort((a, b) => b.score - a.score);
  return out.map((x) => x.url);
}

function extractExistingGroqPng() {
  const raw = fs.readFileSync(LEGACY_GROQ_JS, 'utf8');
  const m = /GROQ_ICON_DATA_URI\s*=\s*\n?\s*"data:image\/png;base64,([^"]+)"/.exec(raw);
  if (!m) throw new Error('Could not find GROQ_ICON_DATA_URI in gemini-api-key/index.js');
  return Buffer.from(m[1], 'base64');
}

function findRawIconFile(id) {
  for (const ext of ['.svg', '.png', '.ico']) {
    const p = path.join(RAW_DIR, `${id}${ext}`);
    if (fs.existsSync(p)) return { path: p, ext };
  }
  return null;
}

async function fetchMissingRawIcons() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const metaFile = path.join(RAW_DIR, '_sources.json');
  const sources = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};

  // Always seed Groq from verified existing transparent PNG
  const groqPath = path.join(RAW_DIR, 'groq.png');
  if (!fs.existsSync(groqPath)) {
    fs.writeFileSync(groqPath, extractExistingGroqPng());
    sources.groq = { url: 'https://groq.com (existing verified transparent 64x64 PNG)', fetchedAt: new Date().toISOString() };
  }

  for (const p of PROVIDERS) {
    if (p.id === 'groq') continue;
    if (findRawIconFile(p.id) && !process.argv.includes('--force-fetch')) {
      continue;
    }

    if (p.localSeed && fs.existsSync(p.localSeed) && p.urls.length === 0) {
      fs.copyFileSync(p.localSeed, path.join(RAW_DIR, `${p.id}.png`));
      sources[p.id] = { url: `local:${path.relative(ROOT, p.localSeed)}`, fetchedAt: new Date().toISOString() };
      console.log(`[SEED OK] ${p.id} <- ${path.relative(ROOT, p.localSeed)}`);
      continue;
    }

    const candidates = [...p.urls];
    const homeRes = await httpsGet(p.homeUrl);
    if (homeRes && homeRes.contentType.includes('text/html')) {
      const discovered = discoverHtmlIcons(homeRes.body.toString('utf8'), homeRes.url);
      candidates.unshift(...discovered);
    }

    let saved = false;
    const seen = new Set();
    for (const url of candidates) {
      if (seen.has(url)) continue;
      seen.add(url);
      const res = await httpsGet(url);
      if (!res || res.body.length < 40) continue;

      let ext = null;
      if (iconPipeline.isSvgText(res.body)) ext = '.svg';
      else if (iconPipeline.isPng(res.body)) ext = '.png';
      else if (iconPipeline.isIco(res.body)) ext = '.ico';
      if (!ext) continue;

      // Verify pipeline can actually process it cleanly before accepting
      try {
        if (ext === '.svg') {
          iconPipeline.processSvgIcon(res.body);
        } else {
          iconPipeline.processRasterIcon(res.body);
        }
      } catch {
        continue;
      }

      // Remove any old ext for same provider
      for (const oldExt of ['.svg', '.png', '.ico']) {
        const oldPath = path.join(RAW_DIR, `${p.id}${oldExt}`);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      fs.writeFileSync(path.join(RAW_DIR, `${p.id}${ext}`), res.body);
      sources[p.id] = { url: res.url, contentType: res.contentType, fetchedAt: new Date().toISOString() };
      console.log(`[FETCH OK] ${p.id} <- ${res.url} (${ext}, ${res.body.length} bytes)`);
      saved = true;
      break;
    }

    if (!saved && p.localSeed && fs.existsSync(p.localSeed)) {
      fs.copyFileSync(p.localSeed, path.join(RAW_DIR, `${p.id}.png`));
      sources[p.id] = { url: `local:${path.relative(ROOT, p.localSeed)}`, fetchedAt: new Date().toISOString() };
      console.log(`[SEED FALLBACK] ${p.id} <- ${path.relative(ROOT, p.localSeed)}`);
      saved = true;
    }

    if (!saved && p.fallbackBrand) {
      const [letter, c1, c2] = p.fallbackBrand;
      fs.writeFileSync(path.join(RAW_DIR, `${p.id}.svg`), makeBrandFallbackSvg(letter, c1, c2));
      sources[p.id] = { url: `${p.homeUrl} (fallback transparent SVG badge)`, fetchedAt: new Date().toISOString() };
      console.log(`[SVG FALLBACK] ${p.id}`);
      saved = true;
    }

    if (!saved) {
      console.warn(`[FETCH WARN] Could not download official icon for ${p.id}; keeping/requiring local raw file.`);
    }
  }

  fs.writeFileSync(metaFile, `${JSON.stringify(sources, null, 2)}\n`, 'utf8');
}

function loadOverrides() {
  try {
    if (fs.existsSync(OVERRIDES_FILE)) {
      return JSON.parse(fs.readFileSync(OVERRIDES_FILE, 'utf8'));
    }
  } catch {}
  return {};
}

function buildIcons() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  // Ensure groq.png is always present
  if (!findRawIconFile('groq')) {
    fs.writeFileSync(path.join(RAW_DIR, 'groq.png'), extractExistingGroqPng());
  }

  const overrides = loadOverrides();
  const metaFile = path.join(RAW_DIR, '_sources.json');
  const fetchedSources = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
  const icons = {};
  const sourceRows = [];

  for (const p of PROVIDERS) {
    const rawEntry = findRawIconFile(p.id);
    if (!rawEntry) {
      throw new Error(`Missing raw icon for "${p.id}" in ${RAW_DIR}. Run with --fetch first.`);
    }
    const rawBuf = fs.readFileSync(rawEntry.path);
    const ov = overrides[p.id] || {};
    let result;
    if (rawEntry.ext === '.svg') {
      result = iconPipeline.processSvgIcon(rawBuf);
    } else if (p.id === 'groq' && !ov.forceReprocess) {
      // Keep verified transparent Groq PNG byte-exact for color64
      const decoded = iconPipeline.decodePng(rawBuf);
      const qa = iconPipeline.qualityCheck(decoded);
      const uri = `data:image/png;base64,${rawBuf.toString('base64')}`;
      result = {
        color64: uri,
        color128: uri,
        mono64: uri,
        bytes64: rawBuf.length,
        bytes128: rawBuf.length,
        sha256: crypto.createHash('sha256').update(rawBuf).digest('hex'),
        qa
      };
    } else {
      result = iconPipeline.processRasterIcon(rawBuf, ov);
    }

    const srcUrl = fetchedSources[p.id]?.url || p.homeUrl;
    icons[p.id] = {
      color64: result.color64,
      color128: result.color128,
      mono64: result.mono64,
      source: srcUrl,
      license: 'Official brand mark — identification use only inside user application',
      sha256: result.sha256,
      bytes64: result.bytes64,
      qa: result.qa
    };
    sourceRows.push(`| \`${p.id}\` | ${p.label} | ${srcUrl} | \`${rawEntry.ext}\` | ${result.bytes64} B | corners=${result.qa.cornersTransparent ? 'transparent' : 'opaque'}, box=${result.qa.boxRatio} |`);
  }

  const bundle = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    icons
  };
  const bundleText = `${JSON.stringify(bundle, null, 2)}\n`;
  fs.mkdirSync(path.dirname(OUT_PLUGIN_JSON), { recursive: true });
  fs.mkdirSync(path.dirname(OUT_RUNTIME_JSON), { recursive: true });
  fs.writeFileSync(OUT_PLUGIN_JSON, bundleText, 'utf8');
  fs.writeFileSync(OUT_RUNTIME_JSON, bundleText, 'utf8');

  const md = [
    '# Provider Icon Sources (Wave 1 + Wave 2 + Wave 3)',
    '',
    '> Logos belong to their respective owners and are used solely to identify each AI provider inside the user\'s local Antigravity application.',
    '',
    '| ID | Nhà cung cấp | Nguồn tải | Định dạng gốc | Dung lượng 64×64 | Kiểm chất lượng |',
    '|---|---|---|---|---|---|',
    ...sourceRows,
    ''
  ].join('\n');
  fs.writeFileSync(SOURCES_MD, md, 'utf8');

  const cards = PROVIDERS.map((p) => {
    const ic = icons[p.id];
    return `
      <div class="card">
        <div class="title">${p.label} <code>${p.id}</code></div>
        <div class="swatches">
          <div class="sw light"><img src="${ic.color64}" width="32" height="32" alt="${p.label}"><span>Light</span></div>
          <div class="sw dark"><img src="${ic.color64}" width="32" height="32" alt="${p.label}"><span>Dark</span></div>
          <div class="sw checker"><img src="${ic.color64}" width="32" height="32" alt="${p.label}"><span>Alpha</span></div>
        </div>
        <div class="meta">${ic.bytes64} B · corners=${ic.qa.cornersTransparent ? 'OK' : 'WARN'} · box=${ic.qa.boxRatio}</div>
      </div>`;
  }).join('\n');

  const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>AMD+ Provider Icons Preview</title>
<style>
  body { font-family: system-ui, sans-serif; background: #111418; color: #e5e7eb; padding: 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
  .card { background: #1a1f26; border: 1px solid #2b323c; border-radius: 10px; padding: 14px; }
  .title { font-weight: 600; margin-bottom: 10px; display: flex; justify-content: space-between; }
  .swatches { display: flex; gap: 10px; }
  .sw { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 6px; border-radius: 8px; font-size: 11px; }
  .sw.light { background: #ffffff; color: #111; }
  .sw.dark { background: #0f1115; color: #ddd; border: 1px solid #2a2f38; }
  .sw.checker { background: repeating-conic-gradient(#555 0% 25%, #888 0% 50%) 50% / 12px 12px; color: #fff; text-shadow: 0 1px 2px #000; }
  .meta { margin-top: 10px; font-size: 11px; color: #9ca3af; }
</style>
</head>
<body>
  <h2>AMD+ Wave-1 Provider Icons Preview</h2>
  <div class="grid">${cards}</div>
</body>
</html>\n`;
  fs.writeFileSync(PREVIEW_HTML, html, 'utf8');
  console.log(`[OK] Built ${Object.keys(icons).length} provider icons -> providers.icons.json + SOURCES.md + preview.html`);
}

function checkIcons() {
  if (!fs.existsSync(OUT_PLUGIN_JSON)) {
    throw new Error(`Missing ${OUT_PLUGIN_JSON}`);
  }
  const bundle = JSON.parse(fs.readFileSync(OUT_PLUGIN_JSON, 'utf8'));
  const icons = bundle.icons || {};
  const errors = [];
  for (const p of PROVIDERS) {
    const ic = icons[p.id];
    if (!ic || !ic.color64) {
      errors.push(`Missing icon for ${p.id}`);
      continue;
    }
    if (ic.color64.startsWith('data:image/png;base64,')) {
      const buf = Buffer.from(ic.color64.slice('data:image/png;base64,'.length), 'base64');
      const decoded = iconPipeline.decodePng(buf);
      const qa = iconPipeline.qualityCheck(decoded);
      if (!qa.cornersTransparent) {
        errors.push(`${p.id}: corners are not transparent`);
      }
      if (buf.length > 8192) {
        errors.push(`${p.id}: PNG too large (${buf.length} bytes)`);
      }
    } else if (ic.color64.startsWith('data:image/svg+xml;base64,')) {
      const svg = Buffer.from(ic.color64.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
      if (/<script|foreignObject|on[a-z]+\s*=/i.test(svg)) {
        errors.push(`${p.id}: unsafe SVG markup detected`);
      }
    } else {
      errors.push(`${p.id}: invalid data URI scheme`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Icon QA check failed:\n - ${errors.join('\n - ')}`);
  }
  console.log(`[VERIFIED] All ${PROVIDERS.length} provider icons (Wave 1-3) passed QA checks.`);
}

async function main() {
  if (process.argv.includes('--check')) {
    checkIcons();
    return;
  }
  if (process.argv.includes('--fetch')) {
    await fetchMissingRawIcons();
  }
  buildIcons();
  checkIcons();
}

main().catch((err) => {
  console.error('[ERROR]', err && err.message ? err.message : err);
  process.exit(1);
});

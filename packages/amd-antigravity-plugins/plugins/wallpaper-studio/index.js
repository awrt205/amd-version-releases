/*__AMD_UNIFIED_WALLPAPER_1_2_0__*/
/**
 * AMD+ Wallpaper Studio Plugin v1.2.0 — Zero-Lag Engine
 * Inspired by antigravity-custom-theme-mod (Tawa Rust Edition):
 * - Mounts <agy-live-bg> directly inside .agy-shell (fallback document.body)
 * - 0 CSS :has(), 0 live backdrop-filter, 0 live blur filter on Video/GIF
 * - Pre-baked offscreen canvas L-glass (canvas.toBlob + LRU blob cache)
 * - ResizeObserver shell metrics + Browser split-pane hole cutout (clip-path evenodd)
 * - Transparent Windows titlebar overlay sync & automatic video decoder release
 * - Optional Custom Greeting on empty conversation screen & sidebar scroll polish
 */
(() => {
  'use strict';

  const MAX_BLOB_CACHE = 4;
  const GREETING_RX = /^(?:Hey\s+[^,]{1,48},\s+what\s+should\s+we\s+build\s+today\??|Good\s+to\s+see\s+you,\s+[^.]{1,48}\.\s+What'?s\s+next\??|What\s+(?:should|are)\s+we\s+build(?:ing)?\s+today\??|Welcome\s+back[,.!\s]+[^.!?]{0,48}(?:[.!?]\s*(?:Where\s+should\s+we\s+pick\s+up|What'?s\s+next|What\s+should\s+we\s+build)[^.!?]{0,48}[.!?]?)?|Where\s+should\s+we\s+pick\s+up\??|Ready\s+(?:to\s+build|when\s+you\s+are)[,.!\s]*.*|Chào\s+[^,]{1,48},\s+hôm\s+nay\s+chúng\s+ta\s+(?:nên\s+)?(?:xây\s+dựng|làm|code)\s+gì\??|Rất\s+vui\s+được\s+gặp\s+lại[^.!?]{0,60}[.!?]?|Hôm\s+nay\s+chúng\s+ta\s+(?:nên\s+)?(?:xây\s+dựng|làm)\s+gì\??|Chào\s+mừng\s+trở\s+lại[^.!?]{0,60}[.!?]?|Chúng\s+ta\s+nên\s+tiếp\s+tục\s+từ\s+đâu\??)$/i;

  let disposed = false;
  let loadedLocalFile = '';
  let loadedLocalUrl = '';
  let loadedLocalMime = '';
  let renderSeq = 0;

  let blurGen = 0;
  let blurTimer = 0;
  const blurCache = new Map();

  let shellRo = null;
  let metricsShell = null;
  let obsSidebar = null;
  let obsTitleBar = null;
  let obsTopBar = null;
  let obsHole = null;
  let obsSide = null;
  let obsSideWrap = null;
  let lastHoleAttr = '';
  let lastSideOpen = false;
  let lastMetricsCss = '';
  const metricsState = { glassBg: '', beforeClip: '', holeClip: '' };

  let domObserver = null;
  let tickRaf = 0;
  let tickTimer = 0;
  let forceMetricsFlag = false;
  let tboTimers = [];
  let scrollAc = new AbortController();
  let lastGreeting = '';
  let greetingNeedFresh = false;
  let greetingActive = false;
  let currentCfg = null;
  let currentUseBakedGlass = false;

  function getSetting(key, fallback) {
    const prefixed = plugin.storage.get(`setting:${key}`);
    if (prefixed !== undefined) return prefixed;
    const raw = plugin.storage.get(key);
    return raw !== undefined ? raw : fallback;
  }

  function clamp(num, min, max, fallback) {
    const n = Number(num);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function parseGreetings(raw) {
    if (Array.isArray(raw)) {
      return raw.map((s) => String(s || '').trim()).filter(Boolean);
    }
    if (typeof raw === 'string') {
      return raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
    return [];
  }

  function readConfig() {
    const sourceTypeRaw = String(getSetting('sourceType', 'preset') || 'preset');
    const localFile = String(getSetting('localFile', '') || '').trim();
    const imageUrl = String(getSetting('imageUrl', '') || '').trim();
    return {
      sourceType: sourceTypeRaw === 'local' || sourceTypeRaw === 'url' ? sourceTypeRaw : 'preset',
      presetId: String(getSetting('presetId', 'aurora-nebula') || 'aurora-nebula'),
      localFile,
      imageUrl,
      blurPx: clamp(getSetting('blurPx', 0), 0, 20, 0),
      dimOpacity: clamp(getSetting('dimOpacity', 0.32), 0, 0.85, 0.32),
      brightness: clamp(getSetting('brightness', 1.0), 0.35, 1.45, 1.0),
      glassOpacity: clamp(getSetting('glassOpacity', 0.42), 0.10, 0.90, 0.42),
      fitMode: getSetting('fitMode', 'cover') === 'contain' ? 'contain' : 'cover',
      scope: getSetting('scope', 'app') === 'chat' ? 'chat' : 'app',
      vignette: getSetting('vignette', true) !== false,
      unifiedGlass: getSetting('unifiedGlass', true) !== false,
      customGreetings: parseGreetings(getSetting('customGreeting', ''))
    };
  }

  function findActiveShell() {
    const all = document.querySelectorAll('.agy-shell');
    if (all.length === 0) return null;
    if (all.length === 1) return all[0];
    let best = all[0];
    let bestArea = 0;
    for (let i = 0; i < all.length; i++) {
      const r = all[i].getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = all[i];
      }
    }
    return best;
  }

  function putBlurCache(key, blobUrl) {
    if (blurCache.has(key)) blurCache.delete(key);
    blurCache.set(key, blobUrl);
    while (blurCache.size > MAX_BLOB_CACHE) {
      const oldestKey = blurCache.keys().next().value;
      const oldVal = blurCache.get(oldestKey);
      blurCache.delete(oldestKey);
      if (typeof oldVal === 'string' && oldVal.startsWith('blob:')) {
        try { URL.revokeObjectURL(oldVal); } catch {}
      }
    }
  }

  function revokeAllBlurBlobs() {
    for (const u of blurCache.values()) {
      if (typeof u === 'string' && u.startsWith('blob:')) {
        try { URL.revokeObjectURL(u); } catch {}
      }
    }
    blurCache.clear();
  }

  function flushMetricsStyle() {
    if (disposed) return;
    let css = '';
    if (metricsState.glassBg || metricsState.beforeClip) {
      css += 'html[data-amd-wallpaper-active="true"][data-amd-wp-unified="true"] .agy-shell::before{';
      if (metricsState.glassBg) css += `background-image:${metricsState.glassBg}!important;`;
      if (metricsState.beforeClip) css += `clip-path:${metricsState.beforeClip}!important;`;
      css += '}';
    }
    if (metricsState.holeClip) {
      css += `body[data-has-browser-hole="true"] .agy-shell[data-amd-hole-active="1"] > #amd-wallpaper-backdrop{clip-path:${metricsState.holeClip}!important;}`;
    }
    if (css === lastMetricsCss) return;
    lastMetricsCss = css;
    let el = document.getElementById('amd-wallpaper-metrics');
    if (!el) {
      el = document.createElement('style');
      el.id = 'amd-wallpaper-metrics';
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }

  /**
   * Pre-bake a blurred glass texture ONCE on an offscreen 640px canvas using
   * canvas.toBlob('image/webp') + LRU blob URLs so scrolling stays at 120fps
   * with zero live CSS backdrop-filter or per-frame blur shader overhead.
   */
  function syncPrebakedGlass(srcUrl, dimAlpha, glassAlpha, blurPx, deferMs = 0) {
    if (blurTimer) {
      clearTimeout(blurTimer);
      blurTimer = 0;
    }
    const clampedBlur = Math.max(0, Math.min(18, Number(blurPx) || 0));
    if (!srcUrl || !currentUseBakedGlass || clampedBlur <= 0.2) {
      blurGen++;
      metricsState.glassBg = '';
      flushMetricsStyle();
      return;
    }
    const key = `${srcUrl.slice(0, 72)}|${srcUrl.length}|${dimAlpha.toFixed(2)}|${glassAlpha.toFixed(2)}|${clampedBlur.toFixed(1)}`;
    const cached = blurCache.get(key);
    if (cached) {
      putBlurCache(key, cached);
      metricsState.glassBg = `url("${cached}")`;
      flushMetricsStyle();
      return;
    }
    const gen = ++blurGen;
    const runBake = () => {
      if (disposed || gen !== blurGen) return;
      const img = new Image();
      if (!/^(?:data|blob|file):/i.test(srcUrl)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (disposed || gen !== blurGen) return;
        try {
          const w = 640;
          const nw = img.naturalWidth || 1920;
          const nh = img.naturalHeight || 1080;
          const h = Math.max(180, Math.round(nh * (w / Math.max(1, nw))));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          const scaledBlur = Math.max(1, Math.min(14, Math.round(clampedBlur * 0.72)));
          ctx.filter = `blur(${scaledBlur}px)`;
          ctx.drawImage(img, -12, -12, w + 24, h + 24);
          ctx.filter = 'none';
          ctx.fillStyle = `rgba(6, 9, 16, ${Math.min(0.88, dimAlpha)})`;
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = `rgba(10, 12, 22, ${Math.min(0.75, glassAlpha * 0.68)})`;
          ctx.fillRect(0, 0, w, h);
          const applyBakedUrl = (bakedUrl) => {
            canvas.width = 0;
            canvas.height = 0;
            if (disposed || gen !== blurGen) {
              if (typeof bakedUrl === 'string' && bakedUrl.startsWith('blob:')) {
                try { URL.revokeObjectURL(bakedUrl); } catch {}
              }
              return;
            }
            putBlurCache(key, bakedUrl);
            metricsState.glassBg = `url("${bakedUrl}")`;
            flushMetricsStyle();
          };
          if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            canvas.toBlob((blob) => {
              if (blob) applyBakedUrl(URL.createObjectURL(blob));
              else applyBakedUrl(canvas.toDataURL('image/webp', 0.82));
            }, 'image/webp', 0.82);
          } else {
            applyBakedUrl(canvas.toDataURL('image/webp', 0.82));
          }
        } catch {}
      };
      img.src = srcUrl;
    };
    if (deferMs > 0) {
      blurTimer = setTimeout(() => {
        blurTimer = 0;
        runBake();
      }, deferMs);
    } else {
      runBake();
    }
  }

  function releaseVideoDecoder(videoEl) {
    if (!videoEl) return;
    try {
      videoEl.pause();
      if (videoEl.getAttribute('src') || videoEl.getAttribute('data-src-key')) {
        videoEl.removeAttribute('src');
        videoEl.removeAttribute('data-src-key');
        videoEl.load();
      }
    } catch {}
  }

  function ensureBackdrop() {
    const shell = findActiveShell();
    const targetParent = shell || document.body;
    if (!targetParent) return null;
    document.documentElement.setAttribute('data-amd-wp-host', shell ? 'shell' : 'body');
    let el = document.getElementById('amd-wallpaper-backdrop');
    if (el && (el.tagName !== 'AGY-LIVE-BG' || el.parentElement !== targetParent)) {
      const oldVid = el.querySelector('video');
      if (oldVid) releaseVideoDecoder(oldVid);
      el.remove();
      el = null;
    }
    if (!el) {
      el = document.createElement('agy-live-bg');
      el.id = 'amd-wallpaper-backdrop';
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('data-agi18n-ignore', 'true');
      targetParent.insertBefore(el, targetParent.firstChild);
    }
    return el;
  }

  function applyVars(cfg, isAnimatedOrVideo) {
    const root = document.documentElement;
    root.setAttribute('data-amd-wallpaper-active', 'true');
    root.setAttribute('data-amd-wallpaper-scope', cfg.scope);
    const unified = cfg.scope === 'app' && cfg.unifiedGlass;
    root.setAttribute('data-amd-wp-unified', unified ? 'true' : 'false');
    root.setAttribute('data-amd-wp-enhance-text', unified ? 'true' : 'false');

    // Zero live blur filter on Video / Animated GIF to guarantee 60-120fps without GPU freeze.
    // For static images, only apply gentle brightness when != 1 and capped blur when > 0.
    const parts = [];
    if (!isAnimatedOrVideo && cfg.blurPx > 0.2) {
      parts.push(`blur(${Math.min(16, cfg.blurPx)}px)`);
    }
    if (Math.abs(cfg.brightness - 1) > 0.02) {
      parts.push(`brightness(${cfg.brightness})`);
    }
    root.style.setProperty('--amd-wp-filter', parts.length > 0 ? parts.join(' ') : 'none');

    root.style.setProperty('--amd-wp-dim', String(cfg.dimOpacity));
    const canvasAlpha = Number(Math.max(0.06, cfg.glassOpacity * 0.62).toFixed(2));
    const sidebarAlpha = Number(Math.min(0.84, Math.max(0.18, cfg.glassOpacity * 0.78)).toFixed(2));
    const cardAlpha = Number(Math.min(0.92, cfg.glassOpacity + 0.28).toFixed(2));
    root.style.setProperty('--amd-wp-canvas-alpha', String(canvasAlpha));
    root.style.setProperty('--amd-wp-sidebar-alpha', String(sidebarAlpha));
    root.style.setProperty('--amd-wp-card-alpha', String(cardAlpha));
    root.style.setProperty('--amd-wp-fit', cfg.fitMode);
  }

  function mountMediaNode(container, srcUrl, isVideo, isAnimatedImg, cfg) {
    container.setAttribute('data-vignette', cfg.vignette ? 'true' : 'false');
    const existing = container.querySelector('.amd-wp-media');
    const existingTag = isVideo ? 'VIDEO' : 'IMG';
    if (existing && existing.tagName === existingTag && existing.getAttribute('data-src-key') === srcUrl) {
      if (isVideo && existing.paused && !document.hidden) {
        void existing.play().catch(() => {});
      }
      if (!isVideo && !isAnimatedImg) {
        syncPrebakedGlass(srcUrl, cfg.dimOpacity, cfg.glassOpacity, Math.max(cfg.blurPx, 3), 80);
      }
      return;
    }

    const oldVid = container.querySelector('video');
    if (oldVid) releaseVideoDecoder(oldVid);
    container.innerHTML = '';

    if (isVideo) {
      const video = document.createElement('video');
      video.className = 'amd-wp-media';
      video.setAttribute('data-src-key', srcUrl);
      if (!/^(?:data|blob|file):/i.test(srcUrl)) video.crossOrigin = 'anonymous';
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.style.opacity = '0';
      const markReady = () => {
        video.style.opacity = '1';
      };
      video.addEventListener('loadeddata', () => {
        markReady();
        // Capture a single lightweight 480px frame once to bake L-glass for sidebar/header
        if (currentUseBakedGlass && cfg.blurPx > 0.2) {
          try {
            const c = document.createElement('canvas');
            c.width = 480;
            c.height = Math.max(240, Math.round(480 * ((video.videoHeight || 1080) / Math.max(1, video.videoWidth || 1920))));
            const gctx = c.getContext('2d');
            if (gctx) {
              gctx.drawImage(video, 0, 0, c.width, c.height);
              const frameUrl = c.toDataURL('image/webp', 0.80);
              c.width = 0;
              c.height = 0;
              syncPrebakedGlass(frameUrl, cfg.dimOpacity, cfg.glassOpacity, cfg.blurPx, 0);
            } else {
              c.width = 0;
              c.height = 0;
            }
          } catch {}
        }
      }, { once: true });
      video.addEventListener('playing', markReady, { once: true });
      video.src = srcUrl;
      container.appendChild(video);
      if (!document.hidden) void video.play().catch(() => {});
    } else {
      const img = document.createElement('img');
      img.className = 'amd-wp-media';
      img.setAttribute('data-src-key', srcUrl);
      if (!/^(?:data|blob|file):/i.test(srcUrl)) img.crossOrigin = 'anonymous';
      img.src = srcUrl;
      img.alt = '';
      img.decoding = 'async';
      container.appendChild(img);
      if (currentUseBakedGlass) {
        const glassBlur = Math.max(cfg.blurPx, isAnimatedImg ? 0 : 3);
        if (glassBlur > 0.2) {
          syncPrebakedGlass(srcUrl, cfg.dimOpacity, cfg.glassOpacity, glassBlur, 80);
        } else {
          syncPrebakedGlass(null, 0, 0, 0);
        }
      }
    }

    const scrim = document.createElement('div');
    scrim.className = 'amd-wp-scrim';
    container.appendChild(scrim);
  }

  function mountPresetNode(container, presetId, vignette) {
    container.setAttribute('data-vignette', vignette ? 'true' : 'false');
    const existing = container.querySelector('.amd-wp-preset');
    if (existing && existing.getAttribute('data-preset') === presetId) return;
    const oldVid = container.querySelector('video');
    if (oldVid) releaseVideoDecoder(oldVid);
    container.innerHTML = '';
    const layer = document.createElement('div');
    layer.className = 'amd-wp-preset';
    layer.setAttribute('data-preset', presetId || 'aurora-nebula');
    const scrim = document.createElement('div');
    scrim.className = 'amd-wp-scrim';
    container.append(layer, scrim);
    syncPrebakedGlass(null, 0, 0, 0);
  }

  function isSidePanelVisible(sideBody) {
    if (!sideBody || sideBody.children.length === 0) return false;
    if (sideBody.closest('[data-side-panel-open="false"], [data-aux-pane-open="false"]')) return false;
    const cs = getComputedStyle(sideBody);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) !== 0;
  }

  function syncShellMetrics() {
    if (disposed) return;
    const shell = findActiveShell();
    if (!shell) return;
    const split = shell.querySelector('[data-testid="sidebar-split"]');
    const sidebarPane = split ? split.firstElementChild : null;
    const titleBar = shell.querySelector('[class*="@container/titlebar"], [data-main-content-header]');
    const topBar = shell.querySelector(':scope > div:first-of-type');

    if (shellRo) {
      if (sidebarPane && obsSidebar !== sidebarPane) { try { shellRo.observe(sidebarPane); } catch {} obsSidebar = sidebarPane; }
      if (titleBar && obsTitleBar !== titleBar) { try { shellRo.observe(titleBar); } catch {} obsTitleBar = titleBar; }
      if (topBar && obsTopBar !== topBar) { try { shellRo.observe(topBar); } catch {} obsTopBar = topBar; }
    }

    const shellRect = shell.getBoundingClientRect();
    if (shellRect.width < 10 || shellRect.height < 10) return;
    const sw = sidebarPane ? Math.round(sidebarPane.getBoundingClientRect().width) : 0;
    let hdrBottom = 35;
    const hdrEl = titleBar || topBar;
    if (hdrEl) {
      const hRect = hdrEl.getBoundingClientRect();
      if (hRect.height > 0) hdrBottom = Math.max(0, Math.round(hRect.bottom - shellRect.top));
    }

    const baseClip = `polygon(0 0, 100% 0, 100% ${hdrBottom}px, ${sw}px ${hdrBottom}px, ${sw}px 100%, 0 100%)`;

    const hasHoleAttr = document.body?.getAttribute('data-has-browser-hole') === 'true';
    const holeEl = hasHoleAttr ? shell.querySelector('[data-browser-hole]:not([data-browser-hole="false"])') : null;
    if (holeEl) {
      if (shellRo && obsHole !== holeEl) { try { shellRo.observe(holeEl); } catch {} obsHole = holeEl; }
      const hRect = holeEl.getBoundingClientRect();
      if (hRect.width > 1 && hRect.height > 1) {
        const l = Math.max(0, Math.round(hRect.left - shellRect.left));
        const t = Math.max(0, Math.round(hRect.top - shellRect.top));
        const r = Math.max(l, Math.round(hRect.right - shellRect.left));
        const b = Math.max(t, Math.round(hRect.bottom - shellRect.top));
        metricsState.holeClip = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
        metricsState.beforeClip = baseClip;
        shell.dataset.amdHoleActive = '1';
        flushMetricsStyle();
        return;
      }
    }
    obsHole = null;
    delete shell.dataset.amdHoleActive;
    metricsState.holeClip = '';

    const sideBody = shell.querySelector('[data-side-panel-body="true"]');
    const sideWrap = sideBody ? ((sideBody.closest('[data-split-sized]')?.parentElement) || sideBody.parentElement) : null;
    if (sideBody) {
      if (sideBody.querySelector('[data-browser-hole]:not([data-browser-hole="false"])')) {
        sideBody.dataset.amdHasHole = '1';
      } else {
        delete sideBody.dataset.amdHasHole;
      }
      if (shellRo && obsSide !== sideBody) { try { shellRo.observe(sideBody); } catch {} obsSide = sideBody; }
      if (shellRo && sideWrap && obsSideWrap !== sideWrap) { try { shellRo.observe(sideWrap); } catch {} obsSideWrap = sideWrap; }
      if (currentUseBakedGlass && isSidePanelVisible(sideBody)) {
        const sRect = sideBody.getBoundingClientRect();
        const wRect = sideWrap ? sideWrap.getBoundingClientRect() : sRect;
        const visLeft = Math.max(sRect.left, wRect.left);
        const visRight = Math.min(sRect.right, wRect.right);
        const visTop = Math.max(sRect.top, wRect.top);
        const visBottom = Math.min(sRect.bottom, wRect.bottom);
        if (visRight - visLeft > 24 && visBottom - visTop > 24) {
          const sl = Math.max(sw, Math.round(visLeft - shellRect.left));
          const st = Math.max(hdrBottom, Math.round(visTop - shellRect.top));
          const sr = Math.min(Math.round(shellRect.width), Math.max(sl, Math.round(visRight - shellRect.left)));
          const sb = Math.min(Math.round(shellRect.height), Math.max(st, Math.round(visBottom - shellRect.top)));
          if (sr - sl > 20 && sb - st > 20) {
            metricsState.beforeClip = `polygon(evenodd, 0 0, 100% 0, 100% ${hdrBottom}px, ${sw}px ${hdrBottom}px, ${sw}px 100%, 0 100%, 0 0, ${sl}px ${st}px, ${sr}px ${st}px, ${sr}px ${sb}px, ${sl}px ${sb}px, ${sl}px ${st}px)`;
            flushMetricsStyle();
            return;
          }
        }
      }
    }

    metricsState.beforeClip = baseClip;
    flushMetricsStyle();
  }

  function hookShellMetrics(force = false) {
    const shell = findActiveShell();
    if (!shell) return;
    const shellChanged = metricsShell !== shell;
    if (shellChanged && shellRo) {
      try { shellRo.disconnect(); } catch {}
      shellRo = null;
      obsSidebar = obsTitleBar = obsTopBar = obsHole = obsSide = obsSideWrap = null;
    }
    metricsShell = shell;
    if (!shellRo && typeof ResizeObserver !== 'undefined') {
      shellRo = new ResizeObserver(syncShellMetrics);
      shellRo.observe(shell);
    }
    const holeAttr = document.body?.getAttribute('data-has-browser-hole') || '';
    const holeChanged = lastHoleAttr !== holeAttr;
    lastHoleAttr = holeAttr;
    const sideBody = shell.querySelector('[data-side-panel-body="true"]');
    const sideOpen = isSidePanelVisible(sideBody);
    const sideChanged = lastSideOpen !== sideOpen;
    lastSideOpen = sideOpen;
    if (force || shellChanged || holeChanged || sideChanged) {
      syncShellMetrics();
    }
  }

  function hookSidebarScroll() {
    const scrollers = document.querySelectorAll('.agy-shell .bg-sidebar .overflow-y-auto');
    for (let i = 0; i < scrollers.length; i++) {
      const sc = scrollers[i];
      if (sc.dataset.amdWpScrollBound) continue;
      sc.dataset.amdWpScrollBound = '1';
      const sync = () => sc.classList.toggle('agy-scrolled', sc.scrollTop > 2);
      sync();
      sc.addEventListener('scroll', sync, { passive: true, signal: scrollAc.signal });
    }
  }

  function clearTitleBarTimers() {
    for (let i = 0; i < tboTimers.length; i++) clearTimeout(tboTimers[i]);
    tboTimers = [];
  }

  function syncTitleBarOverlay(active) {
    if (typeof window.electronNative?.setTitleBarOverlay !== 'function') return;
    try {
      window.electronNative.setTitleBarOverlay({
        color: active ? '#00000000' : '#111114',
        symbolColor: '#f8fafc'
      });
    } catch {}
  }

  function scheduleTitleBarSync(active) {
    clearTitleBarTimers();
    syncTitleBarOverlay(active);
    if (!active) return;
    const delays = [350, 1200, 3200];
    for (let i = 0; i < delays.length; i++) {
      tboTimers.push(setTimeout(() => {
        if (!disposed) syncTitleBarOverlay(currentCfg?.scope === 'app');
      }, delays[i]));
    }
  }

  function pickGreeting(pool) {
    if (!pool.length) return '';
    const choices = pool.length > 1 ? pool.filter((s) => s !== lastGreeting) : pool;
    const picked = choices[Math.floor(Math.random() * choices.length)] || pool[0];
    lastGreeting = picked;
    return picked;
  }

  function clearGreetings() {
    if (!greetingActive) return;
    greetingActive = false;
    document.querySelectorAll('[data-amd-greeting]').forEach((el) => {
      el.removeAttribute('data-amd-greeting');
      delete el.dataset.amdGreetingOrig;
    });
  }

  function syncEmptyGreeting(cfgOverride) {
    const cfg = cfgOverride || currentCfg;
    const pool = cfg?.customGreetings || [];
    if (!pool.length) {
      clearGreetings();
      return;
    }
    const shell = findActiveShell();
    const root = shell?.querySelector('[data-main-content-body="true"]') || shell || document.body;
    if (!root) return;
    const hasChat = Boolean(root.querySelector('[data-testid="agent-response"], [data-testid="user-message"], [data-testid="user-input-step"], .agy-user-bubble-frame'));
    if (hasChat) {
      greetingNeedFresh = true;
      return;
    }
    const candidates = root.querySelectorAll('h1, h2, h3, p, div, span');
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (el.children.length > 0) continue;
      if (el.closest('.surface-composer, [data-testid="agent-input-box"], [data-testid="agent-response"], .agy-user-bubble-frame, .settings-modal-container, .bg-sidebar, [class*="@container/titlebar"], pre, code, button, input, textarea')) {
        continue;
      }
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 95) continue;
      if (!GREETING_RX.test(txt)) continue;
      const existingGreeting = el.getAttribute('data-amd-greeting');
      const stillInPool = existingGreeting && pool.includes(existingGreeting);
      if (!stillInPool || greetingNeedFresh || el.dataset.amdGreetingOrig !== txt) {
        el.dataset.amdGreetingOrig = txt;
        el.setAttribute('data-amd-greeting', pickGreeting(pool));
        greetingNeedFresh = false;
      }
      greetingActive = true;
      break;
    }
  }

  async function renderWallpaper() {
    if (disposed) return;
    const seq = ++renderSeq;
    const cfg = readConfig();
    currentCfg = cfg;

    let isVideo = false;
    let isAnimatedImg = false;
    let resolvedUrl = '';

    if (cfg.sourceType === 'local' && cfg.localFile) {
      if (loadedLocalFile === cfg.localFile && loadedLocalUrl) {
        resolvedUrl = loadedLocalUrl;
        isVideo = loadedLocalMime.startsWith('video/') || /\.(mp4|webm)$/i.test(cfg.localFile);
        isAnimatedImg = loadedLocalMime === 'image/gif' || loadedLocalMime === 'image/apng' || /\.(gif|apng)$/i.test(cfg.localFile);
      } else {
        const res = await BetterGravity.wallpaper.readFile(cfg.localFile).catch(() => null);
        if (disposed || seq !== renderSeq) return;
        if (res && res.ok && res.url) {
          loadedLocalFile = cfg.localFile;
          loadedLocalUrl = res.url;
          loadedLocalMime = String(res.mimeType || '').toLowerCase();
          resolvedUrl = loadedLocalUrl;
          isVideo = loadedLocalMime.startsWith('video/') || /\.(mp4|webm)$/i.test(cfg.localFile);
          isAnimatedImg = loadedLocalMime === 'image/gif' || loadedLocalMime === 'image/apng' || /\.(gif|apng)$/i.test(cfg.localFile);
        }
      }
    } else if (cfg.sourceType === 'url' && /^https?:\/\//i.test(cfg.imageUrl)) {
      resolvedUrl = cfg.imageUrl;
      isVideo = /\.(mp4|webm)(?:[?#]|$)/i.test(cfg.imageUrl);
      isAnimatedImg = /\.(gif|apng)(?:[?#]|$)/i.test(cfg.imageUrl);
    }

    currentUseBakedGlass = Boolean(cfg.scope === 'app' && cfg.unifiedGlass && resolvedUrl);
    applyVars(cfg, isVideo || isAnimatedImg);
    const backdrop = ensureBackdrop();
    if (!backdrop) return;

    if (resolvedUrl) {
      mountMediaNode(backdrop, resolvedUrl, isVideo, isAnimatedImg, cfg);
    } else {
      mountPresetNode(backdrop, cfg.presetId, cfg.vignette);
    }

    hookShellMetrics(true);
    hookSidebarScroll();
    scheduleTitleBarSync(cfg.scope === 'app');
    syncEmptyGreeting(cfg);
  }

  function tick(forceMetrics) {
    if (disposed) return;
    const shell = findActiveShell();
    const backdrop = document.getElementById('amd-wallpaper-backdrop');
    if (shell && (!backdrop || backdrop.parentElement !== shell)) {
      void renderWallpaper();
      return;
    }
    hookShellMetrics(forceMetrics);
    hookSidebarScroll();
    syncEmptyGreeting();
  }

  function scheduleTick(mutations) {
    if (disposed) return;
    const attrChanged = Array.isArray(mutations) && mutations.some((m) => m.type === 'attributes');
    if (attrChanged) {
      forceMetricsFlag = true;
      if (tickTimer) { clearTimeout(tickTimer); tickTimer = 0; }
      if (!tickRaf) {
        tickRaf = requestAnimationFrame(() => {
          tickRaf = 0;
          const f = forceMetricsFlag;
          forceMetricsFlag = false;
          tick(f);
        });
      }
      return;
    }
    if (tickRaf || tickTimer) return;
    tickTimer = setTimeout(() => {
      tickTimer = 0;
      tick(false);
    }, 180);
  }

  const onVisibility = () => {
    const hidden = document.hidden;
    document.documentElement.setAttribute('data-amd-wp-paused', hidden ? 'true' : 'false');
    const vid = document.querySelector('#amd-wallpaper-backdrop video');
    if (vid) {
      if (hidden) {
        if (!vid.paused) {
          vid.dataset.amdPausedHidden = '1';
          vid.pause();
        }
      } else if (vid.dataset.amdPausedHidden === '1' || vid.paused) {
        delete vid.dataset.amdPausedHidden;
        void vid.play().catch(() => {});
      }
    }
    if (!hidden && currentCfg?.scope === 'app') {
      syncTitleBarOverlay(true);
    }
  };
  document.addEventListener('visibilitychange', onVisibility, { signal: scrollAc.signal });
  window.addEventListener('focus', () => {
    if (!disposed && currentCfg?.scope === 'app') syncTitleBarOverlay(true);
  }, { signal: scrollAc.signal });

  const unsub = plugin.storage.onChange?.(() => {
    void renderWallpaper();
  });

  function startObserver() {
    if (disposed || domObserver) return;
    const root = document.body || document.documentElement;
    if (!root) return;
    domObserver = new MutationObserver(scheduleTick);
    domObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-has-browser-hole', 'data-browser-hole', 'data-side-panel-open', 'data-aux-pane-open']
    });
  }

  plugin.onDispose(() => {
    disposed = true;
    unsub?.();
    clearTitleBarTimers();
    if (blurTimer) { clearTimeout(blurTimer); blurTimer = 0; }
    if (tickRaf) { cancelAnimationFrame(tickRaf); tickRaf = 0; }
    if (tickTimer) { clearTimeout(tickTimer); tickTimer = 0; }
    if (domObserver) { try { domObserver.disconnect(); } catch {} domObserver = null; }
    if (shellRo) { try { shellRo.disconnect(); } catch {} shellRo = null; }
    try { scrollAc.abort(); } catch {}
    revokeAllBlurBlobs();
    clearGreetings();

    const backdrop = document.getElementById('amd-wallpaper-backdrop');
    if (backdrop) {
      const vid = backdrop.querySelector('video');
      if (vid) releaseVideoDecoder(vid);
      backdrop.remove();
    }
    document.getElementById('amd-wallpaper-metrics')?.remove();
    document.querySelectorAll('[data-amd-wp-scroll-bound]').forEach((el) => delete el.dataset.amdWpScrollBound);
    document.querySelectorAll('[data-amd-hole-active]').forEach((el) => delete el.dataset.amdHoleActive);
    document.querySelectorAll('[data-amd-has-hole]').forEach((el) => delete el.dataset.amdHasHole);

    const root = document.documentElement;
    root.removeAttribute('data-amd-wallpaper-active');
    root.removeAttribute('data-amd-wallpaper-scope');
    root.removeAttribute('data-amd-wp-host');
    root.removeAttribute('data-amd-wp-unified');
    root.removeAttribute('data-amd-wp-enhance-text');
    root.removeAttribute('data-amd-wp-paused');
    root.style.removeProperty('--amd-wp-filter');
    root.style.removeProperty('--amd-wp-dim');
    root.style.removeProperty('--amd-wp-canvas-alpha');
    root.style.removeProperty('--amd-wp-sidebar-alpha');
    root.style.removeProperty('--amd-wp-card-alpha');
    root.style.removeProperty('--amd-wp-fit');
    syncTitleBarOverlay(false);
  });

  const boot = () => {
    startObserver();
    void renderWallpaper();
  };
  if (document.body) boot();
  else window.addEventListener('DOMContentLoaded', boot, { once: true });
})();

/*__AMD_UNIFIED_CHAT_FRAME_1_4_1__*/
/**
 * AMD+ Discord-Style Animated Chat Frame v1.4.1 + Official Pets Gundam RX-Zero Run & Fly
 * - Mounts <amd-chat-deco> DIRECTLY INSIDE Antigravity's native composer element
 *   (`position: absolute; inset: 0`): 0px drift, never lingers or bleeds over
 *   Settings / Pets Library / Automations when switching views!
 * - Uses the EXACT Pets Gundam RX-Zero HD v2 spritesheet (8x11, 192x208 cells)
 *   streamed zero-copy over loopback HTTP (/pet-sprite/gundam-rx-zero)
 * - Clean track with NO crates/barriers: Gundam smoothly runs (row 1 right / row 2 left)
 *   and jet-boosts into aerial flight arcs (row 4) back and forth along the chat bar!
 */
(() => {
  'use strict';

  const LEGACY_MAP = {
    'neon-cyber': 'cyber-lightning',
    'sakura-dream': 'sakura-blossom',
    'aurora-glass': 'galaxy-starlight',
    'rgb-spectrum': 'gundam-mecha',
    'minimal-hologram': 'frost-crystal'
  };
  const THEMES = new Set([
    'gundam-mecha',
    'cyber-lightning',
    'sakura-blossom',
    'dragon-flame',
    'galaxy-starlight',
    'frost-crystal'
  ]);
  const INPUT_STYLES = new Set(['animated', 'double', 'glass', 'minimal']);

  // Standard Codex v2 sprite sheet geometry (identical to Pets Gundam RX-Zero)
  const SHEET_COLS = 8;
  const SHEET_ROWS = 11;
  const ROW_RUN_RIGHT = { row: 1, frames: 8, ms: 95 };
  const ROW_RUN_LEFT = { row: 2, frames: 8, ms: 95 };
  const ROW_FLY = { row: 4, frames: 5, ms: 110 };

  let disposed = false;
  let domObserver = null;
  let domTimer = 0;
  let mountedComposer = null;
  let decoHost = null;
  let decoEffectLayer = null;
  let decoTrackLayer = null;
  let decoLastTheme = '';

  let particleRaf = 0;
  let particleCanvas = null;
  let particleCtx = null;
  let particles = [];
  let particleAccent = '#38bdf8';
  let particleAccent2 = '#facc15';
  let particlesWanted = false;
  let resizeHandler = null;
  let lastStreaming = '';
  let currentCfg = null;

  // --- Pets Gundam RX-Zero Sprite & Run/Fly State ---
  let gundamSpriteUrl = '';
  let gundamSpriteFetching = false;
  let gundamRaf = 0;
  let gundamEl = null;
  let gundamSpriteEl = null;
  let gundamDustEl = null;
  let gundamState = {
    x: 24,
    dir: 1,
    mode: 'run',
    modeTimer: 0,
    runDuration: 2.3,
    flyProgress: 0,
    flyDuration: 2.1,
    flyHeight: 28,
    frameIdx: 0,
    frameAccMs: 0,
    lastBgPos: '',
    lastTs: 0
  };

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

  function normalizeTheme(raw) {
    const s = String(raw || 'gundam-mecha').trim();
    if (THEMES.has(s)) return s;
    if (LEGACY_MAP[s]) return LEGACY_MAP[s];
    return 'gundam-mecha';
  }

  function readConfig() {
    const rawInputStyle = String(getSetting('inputStyle', 'animated') || 'animated');
    return {
      themeStyle: normalizeTheme(getSetting('themeStyle', 'gundam-mecha')),
      inputStyle: INPUT_STYLES.has(rawInputStyle) ? rawInputStyle : 'animated',
      gundamRunner: getSetting('gundamRunner', true) !== false,
      customAccent: String(getSetting('customAccent', '') || '').trim(),
      customAccent2: String(getSetting('customAccent2', '') || '').trim(),
      speedSec: clamp(getSetting('speedSec', 6), 2, 16, 6),
      glowIntensity: clamp(getSetting('glowIntensity', 0.65), 0, 1.2, 0.65),
      borderRadiusPx: clamp(getSetting('borderRadiusPx', 20), 12, 32, 20),
      bubbleOpacity: clamp(getSetting('bubbleOpacity', 0.82), 0.40, 0.96, 0.82),
      animatedBorder: getSetting('animatedBorder', true) !== false,
      springEntrance: getSetting('springEntrance', true) !== false,
      thinkingWave: getSetting('thinkingWave', true) !== false,
      ambientParticles: getSetting('ambientParticles', false) === true
    };
  }

  function bgPosFor(rowIndex, colIndex) {
    const xPct = (colIndex / (SHEET_COLS - 1)) * 100;
    const yPct = (rowIndex / (SHEET_ROWS - 1)) * 100;
    return `${xPct.toFixed(4)}% ${yPct.toFixed(4)}%`;
  }

  async function ensureGundamSpriteLoaded() {
    if (gundamSpriteUrl || gundamSpriteFetching || disposed) return;
    gundamSpriteFetching = true;
    try {
      const res = await BetterGravity?.wallpaper?.readFile?.('__pet_sprite__:gundam-rx-zero').catch(() => null);
      if (!disposed && res && res.ok && res.url) {
        gundamSpriteUrl = res.url;
        if (gundamSpriteEl) {
          gundamSpriteEl.style.backgroundImage = `url("${gundamSpriteUrl}")`;
          gundamSpriteEl.classList.add('has-sprite');
        }
      }
    } catch {} finally {
      gundamSpriteFetching = false;
    }
  }

  function buildFrameDecoMarkup() {
    // Border/corner neon & color-changing frame decorations removed for clean native Antigravity UI
    return '';
  }

  /**
   * Find the exact native Antigravity composer box element that is currently
   * visible in layout so <amd-chat-deco> attaches DIRECTLY inside it.
   */
  function findActiveComposer() {
    const selectors = [
      '[data-testid="agent-input-box"] > .rounded-2xl',
      '.surface-composer'
    ];
    for (let s = 0; s < selectors.length; s++) {
      const list = document.querySelectorAll(selectors[s]);
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (el.offsetWidth >= 180 && el.offsetHeight >= 36) {
          return el;
        }
      }
    }
    return null;
  }

  function unmountDeco() {
    stopGundamLoop();
    if (decoHost && decoHost.parentNode) {
      decoHost.remove();
    }
    if (mountedComposer) {
      delete mountedComposer.dataset.amdChatFrameHost;
      mountedComposer = null;
    }
  }

  function ensureMountedInComposer() {
    if (disposed) return;
    const comp = findActiveComposer();
    if (!comp) {
      unmountDeco();
      return;
    }

    if (mountedComposer !== comp || !decoHost || decoHost.parentNode !== comp) {
      // Remove any stale host left on a previous element or body
      document.querySelectorAll('#amd-chat-deco-layer').forEach((n) => n.remove());
      if (mountedComposer && mountedComposer !== comp) {
        delete mountedComposer.dataset.amdChatFrameHost;
      }
      mountedComposer = comp;
      comp.dataset.amdChatFrameHost = '1';

      const host = document.createElement('amd-chat-deco');
      host.id = 'amd-chat-deco-layer';
      host.setAttribute('aria-hidden', 'true');
      host.setAttribute('data-agi18n-ignore', 'true');
      host.innerHTML = `
        <div class="amd-deco-effects"></div>
        <div class="amd-gundam-track">
          <div class="amd-gundam-dust"></div>
          <div class="amd-gundam-runner">
            <span class="amd-gundam-jet"></span>
            <div class="amd-gundam-sprite"></div>
          </div>
        </div>
      `;
      comp.appendChild(host);
      decoHost = host;
      decoEffectLayer = host.querySelector('.amd-deco-effects');
      decoTrackLayer = host.querySelector('.amd-gundam-track');
      gundamEl = host.querySelector('.amd-gundam-runner');
      gundamSpriteEl = host.querySelector('.amd-gundam-sprite');
      gundamDustEl = host.querySelector('.amd-gundam-dust');
      if (gundamSpriteUrl && gundamSpriteEl) {
        gundamSpriteEl.style.backgroundImage = `url("${gundamSpriteUrl}")`;
        gundamSpriteEl.classList.add('has-sprite');
      }
      decoLastTheme = '';
    }

    const cfg = currentCfg;
    if (!cfg) return;
    if (decoEffectLayer && decoLastTheme !== cfg.themeStyle) {
      decoLastTheme = cfg.themeStyle;
      decoEffectLayer.innerHTML = buildFrameDecoMarkup(cfg.themeStyle);
    }
    if (decoTrackLayer) {
      decoTrackLayer.style.display = cfg.gundamRunner ? 'block' : 'none';
    }
    if (cfg.gundamRunner) {
      void ensureGundamSpriteLoaded();
      startGundamLoop();
    } else {
      stopGundamLoop();
    }
  }

  function triggerLandingDust(xPos) {
    if (!gundamDustEl) return;
    gundamDustEl.style.left = `${Math.round(xPos + 20)}px`;
    gundamDustEl.classList.remove('pop');
    requestAnimationFrame(() => {
      gundamDustEl?.classList.add('pop');
    });
  }

  function stopGundamLoop() {
    if (gundamRaf) {
      cancelAnimationFrame(gundamRaf);
      gundamRaf = 0;
    }
    gundamState.lastTs = 0;
  }

  function startGundamLoop() {
    if (disposed || gundamRaf || !currentCfg?.gundamRunner || document.hidden || !mountedComposer || !decoHost?.isConnected || !gundamEl) {
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const step = (ts) => {
      if (
        disposed ||
        !currentCfg?.gundamRunner ||
        document.hidden ||
        !mountedComposer ||
        !mountedComposer.isConnected ||
        !decoHost?.isConnected ||
        !gundamEl ||
        mountedComposer.offsetWidth < 160
      ) {
        gundamRaf = 0;
        gundamState.lastTs = 0;
        return;
      }
      gundamRaf = requestAnimationFrame(step);
      if (!gundamState.lastTs) {
        gundamState.lastTs = ts;
        return;
      }
      const dt = Math.min(0.05, (ts - gundamState.lastTs) / 1000);
      gundamState.lastTs = ts;

      const trackW = Math.max(200, mountedComposer.offsetWidth);
      const minX = 10;
      const maxX = Math.max(minX + 60, trackW - 68);
      const isStreaming = lastStreaming === 'true';
      const speedMul = Math.max(0.55, Math.min(2.1, 6 / (currentCfg.speedSec || 6)));
      const runSpeed = (isStreaming ? 124 : 84) * speedMul;
      const flySpeed = (isStreaming ? 168 : 118) * speedMul;

      let yOffset = 0;
      let tiltDeg = 0;

      if (gundamState.mode === 'fly') {
        gundamState.flyProgress += dt / gundamState.flyDuration;
        const p = Math.min(1, gundamState.flyProgress);
        gundamState.x += gundamState.dir * flySpeed * dt;
        yOffset = -(Math.sin(p * Math.PI) * gundamState.flyHeight + Math.sin(p * Math.PI * 3) * 3.5);
        tiltDeg = gundamState.dir * (p < 0.85 ? 8 : -4);

        if (p >= 1) {
          gundamState.mode = 'run';
          gundamState.modeTimer = 0;
          gundamState.runDuration = isStreaming ? 1.1 + Math.random() * 0.8 : 2.0 + Math.random() * 1.6;
          gundamState.frameIdx = 0;
          gundamState.frameAccMs = 0;
          yOffset = 0;
          tiltDeg = 0;
          gundamEl.classList.remove('is-flying');
          triggerLandingDust(gundamState.x);
        }
      } else {
        gundamState.x += gundamState.dir * runSpeed * dt;
        gundamState.modeTimer += dt;
        const distToEdge = gundamState.dir > 0 ? (maxX - gundamState.x) : (gundamState.x - minX);
        if (gundamState.modeTimer >= gundamState.runDuration && distToEdge >= 110) {
          gundamState.mode = 'fly';
          gundamState.flyProgress = 0;
          gundamState.flyDuration = isStreaming ? 1.6 + Math.random() * 0.7 : 1.9 + Math.random() * 0.9;
          gundamState.flyHeight = isStreaming ? 32 : 24 + Math.random() * 10;
          gundamState.frameIdx = 0;
          gundamState.frameAccMs = 0;
          gundamEl.classList.add('is-flying');
        }
      }

      if (gundamState.x >= maxX) {
        gundamState.x = maxX;
        gundamState.dir = -1;
      } else if (gundamState.x <= minX) {
        gundamState.x = minX;
        gundamState.dir = 1;
      }

      if (gundamSpriteEl) {
        const anim = gundamState.mode === 'fly'
          ? ROW_FLY
          : (gundamState.dir > 0 ? ROW_RUN_RIGHT : ROW_RUN_LEFT);
        const frameMs = isStreaming ? anim.ms * 0.72 : anim.ms;
        gundamState.frameAccMs += dt * 1000;
        if (gundamState.frameAccMs >= frameMs) {
          gundamState.frameAccMs %= frameMs;
          gundamState.frameIdx = (gundamState.frameIdx + 1) % anim.frames;
        } else if (gundamState.frameIdx >= anim.frames) {
          gundamState.frameIdx = 0;
        }
        const bgPos = bgPosFor(anim.row, gundamState.frameIdx);
        if (bgPos !== gundamState.lastBgPos) {
          gundamState.lastBgPos = bgPos;
          gundamSpriteEl.style.backgroundPosition = bgPos;
        }
        const flipX = gundamState.mode === 'fly' ? gundamState.dir : 1;
        gundamSpriteEl.style.transform = flipX < 0 ? 'scaleX(-1)' : 'none';
      }

      gundamEl.dataset.dir = gundamState.dir > 0 ? 'right' : 'left';
      gundamEl.style.transform = `translate3d(${gundamState.x.toFixed(1)}px, ${yOffset.toFixed(1)}px, 0) rotate(${tiltDeg.toFixed(1)}deg)`;
    };

    gundamRaf = requestAnimationFrame(step);
  }

  // --- Ambient Particles ---
  function refreshParticleColors() {
    const cs = getComputedStyle(document.documentElement);
    particleAccent = cs.getPropertyValue('--amd-chat-accent').trim() || '#38bdf8';
    particleAccent2 = cs.getPropertyValue('--amd-chat-accent-2').trim() || '#facc15';
  }

  function pauseParticleLoop() {
    if (particleRaf) {
      cancelAnimationFrame(particleRaf);
      particleRaf = 0;
    }
  }

  function resumeParticleLoop() {
    if (disposed || !particlesWanted || !particleCanvas || !particleCtx || document.hidden || particleRaf) return;
    let lastFrame = 0;
    const tick = (now) => {
      if (disposed || !particlesWanted || !particleCanvas || document.hidden) {
        particleRaf = 0;
        return;
      }
      particleRaf = requestAnimationFrame(tick);
      if (now - lastFrame < 50) return;
      lastFrame = now;
      const w = particleCanvas.width;
      const h = particleCanvas.height;
      particleCtx.clearRect(0, 0, w, h);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -6) { p.y = h + 6; p.x = Math.random() * w; }
        if (p.x < -6) p.x = w + 6;
        if (p.x > w + 6) p.x = -6;
        particleCtx.beginPath();
        particleCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        particleCtx.fillStyle = i % 2 === 0 ? particleAccent : particleAccent2;
        particleCtx.globalAlpha = p.alpha;
        particleCtx.fill();
      }
      particleCtx.globalAlpha = 1;
    };
    particleRaf = requestAnimationFrame(tick);
  }

  function stopParticles() {
    particlesWanted = false;
    pauseParticleLoop();
    if (particleCanvas) {
      particleCanvas.width = 0;
      particleCanvas.height = 0;
      particleCanvas.remove();
      particleCanvas = null;
    }
    particleCtx = null;
    particles = [];
  }

  function startParticles() {
    particlesWanted = true;
    if (disposed || !document.body) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (particleCanvas) {
      refreshParticleColors();
      resumeParticleLoop();
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.id = 'amd-chat-particles-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-agi18n-ignore', 'true');
    document.body.appendChild(canvas);
    particleCanvas = canvas;

    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) {
      stopParticles();
      return;
    }
    particleCtx = ctx;
    canvas.width = Math.max(1, Math.floor(window.innerWidth * 0.5));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * 0.5));
    refreshParticleColors();

    particles = Array.from({ length: 12 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 0.9 + Math.random() * 1.4,
      vx: (Math.random() - 0.5) * 0.22,
      vy: -0.14 - Math.random() * 0.24,
      alpha: 0.22 + Math.random() * 0.34
    }));
    resumeParticleLoop();
  }

  function syncMarkdownTableWrappers() {
    const tables = document.querySelectorAll('[data-testid="agent-response"] table:not([data-amd-tbl-wrapped])');
    for (let i = 0; i < tables.length; i++) {
      const tbl = tables[i];
      tbl.dataset.amdTblWrapped = '1';
      const parent = tbl.parentElement;
      if (parent && !parent.classList.contains('md-table-frame') && !parent.classList.contains('md-table-scroll')) {
        parent.classList.add('amd-table-scroll-wrap');
      }
    }
  }

  function detectStreamingState() {
    if (disposed || document.hidden) return;
    const stopBtn = document.querySelector('[data-testid="input-cancel-button"], [data-testid="stop-button"]');
    const next = stopBtn ? 'true' : 'false';
    if (next !== lastStreaming) {
      lastStreaming = next;
      document.documentElement.setAttribute('data-amd-chat-streaming', next);
    }
  }

  function runDomSync() {
    if (disposed || document.hidden) return;
    detectStreamingState();
    syncMarkdownTableWrappers();
    ensureMountedInComposer();
  }

  function scheduleDomSync() {
    if (disposed || domTimer || document.hidden) return;
    domTimer = setTimeout(() => {
      domTimer = 0;
      runDomSync();
    }, 120);
  }

  function applyConfig() {
    if (disposed) return;
    const cfg = readConfig();
    currentCfg = cfg;
    const root = document.documentElement;
    root.setAttribute('data-amd-chat-active', 'true');
    root.setAttribute('data-amd-chat-theme', cfg.themeStyle);
    root.setAttribute('data-amd-chat-style', cfg.inputStyle);
    root.setAttribute('data-amd-chat-gundam', cfg.gundamRunner ? 'true' : 'false');
    root.setAttribute('data-amd-chat-border', cfg.animatedBorder && cfg.inputStyle !== 'minimal' ? 'true' : 'false');
    root.setAttribute('data-amd-chat-entrance', cfg.springEntrance ? 'true' : 'false');
    root.setAttribute('data-amd-chat-wave', cfg.thinkingWave ? 'true' : 'false');

    root.style.setProperty('--amd-chat-speed', `${cfg.speedSec}s`);
    root.style.setProperty('--amd-chat-glow', String(cfg.glowIntensity));
    root.style.setProperty('--amd-chat-radius', `${cfg.borderRadiusPx}px`);
    root.style.setProperty('--amd-chat-bubble-alpha', String(cfg.bubbleOpacity));
    root.style.setProperty('--amd-chat-card-alpha', String(Number(Math.min(0.92, Math.max(0.45, cfg.bubbleOpacity - 0.10)).toFixed(2))));

    if (/^#[0-9a-f]{6}$/i.test(cfg.customAccent)) {
      root.style.setProperty('--amd-chat-accent', cfg.customAccent);
      root.style.setProperty('--amd-chat-glow-color', `${cfg.customAccent}52`);
    } else {
      root.style.removeProperty('--amd-chat-accent');
      root.style.removeProperty('--amd-chat-glow-color');
    }
    if (/^#[0-9a-f]{6}$/i.test(cfg.customAccent2)) {
      root.style.setProperty('--amd-chat-accent-2', cfg.customAccent2);
    } else {
      root.style.removeProperty('--amd-chat-accent-2');
    }

    ensureMountedInComposer();

    if (cfg.ambientParticles) startParticles();
    else stopParticles();
  }

  const onVisibility = () => {
    const hidden = document.hidden;
    document.documentElement.setAttribute('data-amd-chat-paused', hidden ? 'true' : 'false');
    if (hidden) {
      pauseParticleLoop();
      stopGundamLoop();
    } else {
      resumeParticleLoop();
      runDomSync();
      if (currentCfg?.gundamRunner) startGundamLoop();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  function mount() {
    if (disposed) return;
    resizeHandler = () => {
      if (particleCanvas) {
        particleCanvas.width = Math.max(1, Math.floor(window.innerWidth * 0.5));
        particleCanvas.height = Math.max(1, Math.floor(window.innerHeight * 0.5));
        refreshParticleColors();
      }
      ensureMountedInComposer();
    };
    window.addEventListener('resize', resizeHandler, { passive: true });

    applyConfig();
    runDomSync();
    const observeRoot = document.body || document.documentElement;
    if (observeRoot && !domObserver) {
      domObserver = new MutationObserver(scheduleDomSync);
      domObserver.observe(observeRoot, { childList: true, subtree: true });
    }
  }

  const unsub = plugin.storage.onChange?.(() => applyConfig());

  plugin.onDispose(() => {
    disposed = true;
    unsub?.();
    document.removeEventListener('visibilitychange', onVisibility);
    if (resizeHandler) { window.removeEventListener('resize', resizeHandler); resizeHandler = null; }
    if (domTimer) { clearTimeout(domTimer); domTimer = 0; }
    if (domObserver) { try { domObserver.disconnect(); } catch {} domObserver = null; }
    unmountDeco();
    stopParticles();
    document.querySelectorAll('#amd-chat-deco-layer').forEach((n) => n.remove());
    document.querySelectorAll('.amd-table-scroll-wrap').forEach((el) => el.classList.remove('amd-table-scroll-wrap'));
    document.querySelectorAll('[data-amd-tbl-wrapped]').forEach((el) => delete el.dataset.amdTblWrapped);

    const root = document.documentElement;
    root.removeAttribute('data-amd-chat-active');
    root.removeAttribute('data-amd-chat-theme');
    root.removeAttribute('data-amd-chat-style');
    root.removeAttribute('data-amd-chat-gundam');
    root.removeAttribute('data-amd-chat-border');
    root.removeAttribute('data-amd-chat-entrance');
    root.removeAttribute('data-amd-chat-wave');
    root.removeAttribute('data-amd-chat-streaming');
    root.removeAttribute('data-amd-chat-paused');
    root.style.removeProperty('--amd-chat-speed');
    root.style.removeProperty('--amd-chat-glow');
    root.style.removeProperty('--amd-chat-radius');
    root.style.removeProperty('--amd-chat-bubble-alpha');
    root.style.removeProperty('--amd-chat-card-alpha');
    root.style.removeProperty('--amd-chat-accent');
    root.style.removeProperty('--amd-chat-accent-2');
    root.style.removeProperty('--amd-chat-glow-color');
  });

  if (document.body) mount();
  else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();

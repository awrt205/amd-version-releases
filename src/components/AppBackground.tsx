import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { convertFileSrc } from '@tauri-apps/api/core';
import { useAppBackgroundStore } from '../stores/useAppBackgroundStore';
import { appBackgroundStyle, type AppBackgroundSettings } from '../utils/appBackground';
import { AMD_STUDIO_WALLPAPER_STORAGE_KEY } from './antigravity/AntigravityLangpackAndStudioSection';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../utils/mainWindowContentVisibility';
import './AppBackground.css';

interface StudioWallpaperOverlayState {
  enabled: boolean;
  sourceType: 'local' | 'preset' | 'url';
  presetId: string;
  localFile: string;
  localPath: string;
  imageUrl: string;
  blurPx: number;
  dimOpacity: number;
  brightness: number;
  fitMode: 'cover' | 'contain';
  vignette: boolean;
}

const STUDIO_PRESET_BG: Record<string, string> = {
  'aurora-nebula':
    'radial-gradient(46% 46% at 18% 22%, rgba(56,189,248,0.45), transparent 72%), radial-gradient(50% 48% at 82% 28%, rgba(168,85,247,0.42), transparent 72%), linear-gradient(135deg, #070b18 0%, #121530 52%, #071923 100%)',
  'cyber-grid':
    'radial-gradient(circle at 50% 25%, rgba(236,72,153,0.32), transparent 60%), radial-gradient(circle at 20% 80%, rgba(34,211,238,0.28), transparent 55%), linear-gradient(145deg, #090614 0%, #160c29 100%)',
  'starlight-drift':
    'radial-gradient(60% 50% at 50% 45%, rgba(59,130,246,0.28), transparent 75%), linear-gradient(160deg, #040712 0%, #0b132b 55%, #12102c 100%)',
  'sakura-petals':
    'radial-gradient(46% 42% at 22% 24%, rgba(244,114,182,0.38), transparent 72%), radial-gradient(48% 46% at 80% 35%, rgba(192,132,252,0.36), transparent 74%), linear-gradient(145deg, #160c1f 0%, #24122e 50%, #171026 100%)',
  'deep-ocean':
    'radial-gradient(50% 48% at 25% 25%, rgba(14,165,233,0.36), transparent 72%), linear-gradient(130deg, #041526 0%, #083344 50%, #071b2e 100%)',
};

function readStudioWallpaper(): StudioWallpaperOverlayState | null {
  try {
    const raw = localStorage.getItem(AMD_STUDIO_WALLPAPER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioWallpaperOverlayState>;
    if (!parsed || !parsed.enabled) return null;
    return {
      enabled: true,
      sourceType: parsed.sourceType === 'local' || parsed.sourceType === 'url' ? parsed.sourceType : 'preset',
      presetId: parsed.presetId || 'aurora-nebula',
      localFile: parsed.localFile || '',
      localPath: parsed.localPath || '',
      imageUrl: parsed.imageUrl || '',
      blurPx: Number(parsed.blurPx ?? 0),
      dimOpacity: Number(parsed.dimOpacity ?? 0.34),
      brightness: Number(parsed.brightness ?? 1),
      fitMode: parsed.fitMode === 'contain' ? 'contain' : 'cover',
      vignette: parsed.vignette !== false,
    };
  } catch {
    return null;
  }
}

export function BackgroundSurface({ settings, imageUrl }: { settings: AppBackgroundSettings; imageUrl: string | null }) {
  return <div className="app-background-surface" aria-hidden="true">
    <div className="app-background-image" style={appBackgroundStyle(settings, imageUrl)} />
    <div className="app-background-shade" />
  </div>;
}

/** Loading local appearance never delays app startup or changes account/card surfaces. */
export function AppBackground() {
  const { record, imageUrl, load, flush } = useAppBackgroundStore(useShallow((s) => ({ record: s.record, imageUrl: s.imageUrl, load: s.load, flush: s.flush })));
  const [studioWp, setStudioWp] = useState<StudioWallpaperOverlayState | null>(() => readStudioWallpaper());
  const studioVideoRef = useRef<HTMLVideoElement | null>(null);

  const studioMediaSrc = useMemo(() => {
    if (!studioWp?.enabled) return '';
    if (studioWp.sourceType === 'local' && studioWp.localPath) {
      try { return convertFileSrc(studioWp.localPath); } catch { return ''; }
    }
    if (studioWp.sourceType === 'url' && /^https?:\/\//i.test(studioWp.imageUrl)) {
      return studioWp.imageUrl;
    }
    return '';
  }, [studioWp]);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaPaused, setMediaPaused] = useState(() => !isMainWindowContentVisible());

  useEffect(() => {
    setMediaFailed(false);
    setMediaLoaded(false);
  }, [studioMediaSrc]);

  useEffect(() => {
    void load();
    let blurTimer: number | null = null;
    const clearBlur = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };
    const applyPauseState = (paused: boolean) => {
      setMediaPaused(paused);
      const vid = studioVideoRef.current;
      if (!vid) return;
      if (paused) vid.pause();
      else void vid.play().catch(() => {});
    };
    const savePending = () => { void flush(); };
    const onStudioChange = () => setStudioWp(readStudioWallpaper());
    const unsubVis = subscribeMainWindowContentVisibility((visible) => {
      clearBlur();
      applyPauseState(!visible);
    });
    const onBlur = () => {
      clearBlur();
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!document.hasFocus()) applyPauseState(true);
      }, 15_000);
    };
    const onFocus = () => {
      clearBlur();
      if (isMainWindowContentVisible()) applyPauseState(false);
    };
    window.addEventListener('pagehide', savePending);
    window.addEventListener('amd-studio-wallpaper-changed', onStudioChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      clearBlur();
      unsubVis();
      window.removeEventListener('pagehide', savePending);
      window.removeEventListener('amd-studio-wallpaper-changed', onStudioChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [load, flush]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-amd-studio-bg',
      studioWp?.enabled ? 'true' : 'false',
    );
    return () => {
      document.documentElement.removeAttribute('data-amd-studio-bg');
    };
  }, [studioWp?.enabled]);

  if (studioWp?.enabled) {
    const mediaSrc = mediaFailed ? '' : studioMediaSrc;
    const isVideo = /\.(mp4|webm)(?:[?#]|$)/i.test(mediaSrc || studioWp.localFile);
    const isAnimated = isVideo || /\.(gif|apng)(?:[?#]|$)/i.test(mediaSrc || studioWp.localFile);
    const filterParts: string[] = [];
    // Never apply live CSS blur shader to animated GIF/Video frames to keep AMD+ 0-lag
    if (!isAnimated && studioWp.blurPx > 0.2) filterParts.push(`blur(${Math.min(16, studioWp.blurPx)}px)`);
    if (Math.abs(studioWp.brightness - 1) > 0.02) filterParts.push(`brightness(${studioWp.brightness})`);
    const mediaFilter = filterParts.length > 0 ? filterParts.join(' ') : 'none';

    return (
      <div className="app-background-layer amd-studio-wp-layer" aria-hidden="true">
        <div className="app-background-surface">
          {mediaSrc ? (
            isVideo ? (
              <video
                ref={studioVideoRef}
                className={`amd-studio-wp-media${mediaLoaded ? '' : ' is-loading'}`}
                src={mediaSrc}
                autoPlay
                loop
                muted
                playsInline
                onLoadedData={() => setMediaLoaded(true)}
                onError={() => setMediaFailed(true)}
                style={{ objectFit: studioWp.fitMode, filter: mediaFilter }}
              />
            ) : (
              <img
                className={`amd-studio-wp-media${mediaLoaded ? '' : ' is-loading'}${isAnimated ? ' is-animated-image' : ''}`}
                src={isAnimated && mediaPaused ? undefined : mediaSrc}
                alt=""
                decoding="async"
                onLoad={() => setMediaLoaded(true)}
                onError={() => setMediaFailed(true)}
                style={{
                  objectFit: studioWp.fitMode,
                  filter: mediaFilter,
                  maxWidth: '100vw',
                  maxHeight: '100vh',
                }}
              />
            )
          ) : (
            <div
              className="amd-studio-wp-media"
              style={{
                background: STUDIO_PRESET_BG[studioWp.presetId] || STUDIO_PRESET_BG['aurora-nebula'],
                filter: mediaFilter,
              }}
            />
          )}
          <div
            className="amd-studio-wp-scrim"
            style={{
              background: studioWp.vignette
                ? `radial-gradient(ellipse at center, rgba(6,9,16,${studioWp.dimOpacity}) 40%, rgba(0,0,0,${Math.min(0.86, studioWp.dimOpacity + 0.3)}) 100%)`
                : `rgba(6,9,16,${studioWp.dimOpacity})`,
            }}
          />
        </div>
      </div>
    );
  }

  if (record.settings.preset === 'default') return null;
  return <div className="app-background-layer" aria-hidden="true">
    <BackgroundSurface settings={record.settings} imageUrl={imageUrl} />
  </div>;
}

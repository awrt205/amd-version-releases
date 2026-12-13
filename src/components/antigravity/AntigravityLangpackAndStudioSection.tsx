import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  Film,
  Image as ImageIcon,
  Languages,
  Link2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import './AntigravityLangpackAndStudioSection.css';

export interface WallpaperItemInfo {
  fileName: string;
  fullPath?: string;
  mimeType: string;
  sizeBytes: number;
  isAnimated: boolean;
  isVideo: boolean;
}

export const AMD_STUDIO_WALLPAPER_STORAGE_KEY = 'amd.studio_wallpaper_state_v1';

function readStoreVal(
  store: Record<string, unknown> | undefined,
  key: string,
): unknown {
  if (!store) return undefined;
  if (`setting:${key}` in store) return store[`setting:${key}`];
  return store[key];
}

interface Props {
  langpackEnabled: boolean;
  wallpaperEnabled: boolean;
  chatFrameEnabled: boolean;
  legacyLangpackDetected: boolean;
  wallpapers: WallpaperItemInfo[];
  pluginStorage: Record<string, Record<string, unknown>>;
  busyKey: string | null;
  customPath: string;
  onStateUpdated: (nextState: unknown, noticeMsg: string) => void;
  onError: (msg: string) => void;
  onEnsureEngineReady?: (featureName: string) => boolean;
  onTogglePlugin: (pluginId: string, enable: boolean) => Promise<void>;
  onSavePluginStorage: (
    pluginId: string,
    entries: Record<string, unknown>,
    successMsg: string,
  ) => Promise<void>;
}

const WALLPAPER_PRESETS = [
  { id: 'aurora-nebula', label: 'Aurora Nebula', colors: 'linear-gradient(135deg,#0ea5e9,#a855f7,#10b981)' },
  { id: 'cyber-grid', label: 'Cyber Grid', colors: 'linear-gradient(135deg,#090614,#22d3ee,#ec4899)' },
  { id: 'starlight-drift', label: 'Starlight Drift', colors: 'linear-gradient(135deg,#040712,#1e3a8a,#6366f1)' },
  { id: 'sakura-petals', label: 'Sakura Petals', colors: 'linear-gradient(135deg,#24122e,#f472b6,#fb923c)' },
  { id: 'deep-ocean', label: 'Deep Ocean', colors: 'linear-gradient(135deg,#041526,#0891b2,#0f2744)' },
];

const LEGACY_CHAT_THEME_MAP: Record<string, string> = {
  'neon-cyber': 'cyber-lightning',
  'sakura-dream': 'sakura-blossom',
  'aurora-glass': 'galaxy-starlight',
  'rgb-spectrum': 'gundam-mecha',
  'minimal-hologram': 'frost-crystal',
};

const CHAT_THEMES = [
  {
    id: 'gundam-mecha',
    label: '🤖 Gundam RX-Zero HUD',
    desc: 'Góc giáp Mecha, vạch quét Psycho-Frame & Pets Gundam chạy bay qua lại',
    c1: '#38bdf8',
    c2: '#facc15',
    c3: '#ef4444',
  },
  {
    id: 'cyber-lightning',
    label: '⚡ Sét Điện Plasma',
    desc: 'Tia sét cao thế chớp lóe dọc viền & góc mạch điện Cyber HUD',
    c1: '#22d3ee',
    c2: '#a855f7',
    c3: '#ec4899',
  },
  {
    id: 'sakura-blossom',
    label: '🌸 Hoa Anh Đào Bay',
    desc: 'Cành hoa anh đào ôm góc khung & cánh hoa bay lướt theo gió',
    c1: '#f472b6',
    c2: '#fbcfe8',
    c3: '#c084fc',
  },
  {
    id: 'dragon-flame',
    label: '🔥 Hỏa Long Rực Cháy',
    desc: 'Hoa văn vảy rồng vàng đỏ & đốm tàn lửa bay bổng trên nóc khung',
    c1: '#f97316',
    c2: '#facc15',
    c3: '#ef4444',
  },
  {
    id: 'galaxy-starlight',
    label: '🌌 Tinh Vân & Sao Băng',
    desc: 'Mặt trăng, chòm sao lấp lánh 4 góc & sao băng lướt qua viền khung',
    c1: '#818cf8',
    c2: '#38bdf8',
    c3: '#e879f9',
  },
  {
    id: 'frost-crystal',
    label: '❄️ Băng Tinh Tuyết Rơi',
    desc: 'Tinh thể băng lục giác 4 góc & bông tuyết rơi lung linh quanh khung',
    c1: '#7dd3fc',
    c2: '#e0f2fe',
    c3: '#38bdf8',
  },
];

function normalizeChatThemeId(raw: unknown): string {
  const s = String(raw ?? 'gundam-mecha').trim();
  if (CHAT_THEMES.some((t) => t.id === s)) return s;
  if (s in LEGACY_CHAT_THEME_MAP) return LEGACY_CHAT_THEME_MAP[s];
  return 'gundam-mecha';
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AntigravityLangpackAndStudioSection({
  langpackEnabled,
  wallpaperEnabled,
  chatFrameEnabled,
  legacyLangpackDetected,
  wallpapers,
  pluginStorage,
  busyKey,
  customPath,
  onStateUpdated,
  onError,
  onEnsureEngineReady,
  onTogglePlugin,
  onSavePluginStorage,
}: Props) {
  const lpStore = pluginStorage?.['langpack'] ?? {};
  const wpStore = pluginStorage?.['wallpaper-studio'] ?? {};
  const cfStore = pluginStorage?.['animated-chat-frame'] ?? {};

  // --- Langpack form state ---
  const [syncAiOutputLang, setSyncAiOutputLang] = useState<boolean>(
    readStoreVal(lpStore, 'syncAiOutputLang') !== false,
  );
  const [autoTranslateThinking, setAutoTranslateThinking] = useState<boolean>(
    readStoreVal(lpStore, 'autoTranslateThinking') !== false,
  );
  const [syncIde, setSyncIde] = useState<boolean>(Boolean(readStoreVal(lpStore, 'syncIde')));
  const [localBusy, setLocalBusy] = useState<string | null>(null);

  // --- Wallpaper form state ---
  const [wpSourceType, setWpSourceType] = useState<'local' | 'preset' | 'url'>(
    (readStoreVal(wpStore, 'sourceType') as 'local' | 'preset' | 'url') || 'preset',
  );
  const [wpPresetId, setWpPresetId] = useState<string>(
    String(readStoreVal(wpStore, 'presetId') ?? 'aurora-nebula'),
  );
  const [wpLocalFile, setWpLocalFile] = useState<string>(
    String(readStoreVal(wpStore, 'localFile') ?? ''),
  );
  const [wpImageUrl, setWpImageUrl] = useState<string>(
    String(readStoreVal(wpStore, 'imageUrl') ?? ''),
  );
  const [wpBlurPx, setWpBlurPx] = useState<number>(Number(readStoreVal(wpStore, 'blurPx') ?? 0));
  const [wpDimOpacity, setWpDimOpacity] = useState<number>(
    Number(readStoreVal(wpStore, 'dimOpacity') ?? 0.32),
  );
  const [wpBrightness, setWpBrightness] = useState<number>(
    Number(readStoreVal(wpStore, 'brightness') ?? 1.0),
  );
  const [wpGlassOpacity, setWpGlassOpacity] = useState<number>(
    Number(readStoreVal(wpStore, 'glassOpacity') ?? 0.42),
  );
  const [wpFitMode, setWpFitMode] = useState<'cover' | 'contain'>(
    readStoreVal(wpStore, 'fitMode') === 'contain' ? 'contain' : 'cover',
  );
  const [wpScope, setWpScope] = useState<'app' | 'chat'>(
    readStoreVal(wpStore, 'scope') === 'chat' ? 'chat' : 'app',
  );
  const [wpVignette, setWpVignette] = useState<boolean>(readStoreVal(wpStore, 'vignette') !== false);
  const [wpUnifiedGlass, setWpUnifiedGlass] = useState<boolean>(
    readStoreVal(wpStore, 'unifiedGlass') !== false,
  );
  const [wpCustomGreeting, setWpCustomGreeting] = useState<string>(
    String(readStoreVal(wpStore, 'customGreeting') ?? ''),
  );
  const [wpApplyToAmdApp, setWpApplyToAmdApp] = useState<boolean>(
    readStoreVal(wpStore, 'applyToAmdApp') !== false,
  );

  // --- Animated Chat Frame form state ---
  const [cfTheme, setCfTheme] = useState<string>(
    normalizeChatThemeId(readStoreVal(cfStore, 'themeStyle')),
  );
  const [cfInputStyle, setCfInputStyle] = useState<'animated' | 'double' | 'glass' | 'minimal'>(
    (() => {
      const v = readStoreVal(cfStore, 'inputStyle');
      return v === 'double' || v === 'glass' || v === 'minimal' ? v : 'animated';
    })(),
  );
  const [cfGundamRunner, setCfGundamRunner] = useState<boolean>(
    readStoreVal(cfStore, 'gundamRunner') !== false,
  );
  const [cfAccent, setCfAccent] = useState<string>(
    String(readStoreVal(cfStore, 'customAccent') ?? ''),
  );
  const [cfAccent2, setCfAccent2] = useState<string>(
    String(readStoreVal(cfStore, 'customAccent2') ?? ''),
  );
  const [cfSpeed, setCfSpeed] = useState<number>(Number(readStoreVal(cfStore, 'speedSec') ?? 6));
  const [cfGlow, setCfGlow] = useState<number>(
    Number(readStoreVal(cfStore, 'glowIntensity') ?? 0.65),
  );
  const [cfRadius, setCfRadius] = useState<number>(
    Number(readStoreVal(cfStore, 'borderRadiusPx') ?? 20),
  );
  const [cfBubbleAlpha, setCfBubbleAlpha] = useState<number>(
    Number(readStoreVal(cfStore, 'bubbleOpacity') ?? 0.82),
  );
  const [cfBorder, setCfBorder] = useState<boolean>(
    readStoreVal(cfStore, 'animatedBorder') !== false,
  );
  const [cfEntrance, setCfEntrance] = useState<boolean>(
    readStoreVal(cfStore, 'springEntrance') !== false,
  );
  const [cfWave, setCfWave] = useState<boolean>(readStoreVal(cfStore, 'thinkingWave') !== false);
  const [cfParticles, setCfParticles] = useState<boolean>(
    readStoreVal(cfStore, 'ambientParticles') === true,
  );

  useEffect(() => {
    const syncAi = readStoreVal(lpStore, 'syncAiOutputLang');
    const autoThink = readStoreVal(lpStore, 'autoTranslateThinking');
    const sIde = readStoreVal(lpStore, 'syncIde');
    if (typeof syncAi === 'boolean') setSyncAiOutputLang(syncAi);
    if (typeof autoThink === 'boolean') setAutoTranslateThinking(autoThink);
    if (typeof sIde === 'boolean') setSyncIde(sIde);
  }, [lpStore]);

  useEffect(() => {
    const srcType = readStoreVal(wpStore, 'sourceType');
    const pId = readStoreVal(wpStore, 'presetId');
    const lFile = readStoreVal(wpStore, 'localFile');
    const imgUrl = readStoreVal(wpStore, 'imageUrl');
    const blur = readStoreVal(wpStore, 'blurPx');
    const dim = readStoreVal(wpStore, 'dimOpacity');
    const bright = readStoreVal(wpStore, 'brightness');
    const glass = readStoreVal(wpStore, 'glassOpacity');
    const fit = readStoreVal(wpStore, 'fitMode');
    const scope = readStoreVal(wpStore, 'scope');
    const vig = readStoreVal(wpStore, 'vignette');
    const uGlass = readStoreVal(wpStore, 'unifiedGlass');
    const greet = readStoreVal(wpStore, 'customGreeting');
    const toAmd = readStoreVal(wpStore, 'applyToAmdApp');
    if (srcType === 'local' || srcType === 'preset' || srcType === 'url') setWpSourceType(srcType);
    if (typeof pId === 'string') setWpPresetId(pId);
    if (typeof lFile === 'string') setWpLocalFile(lFile);
    if (typeof imgUrl === 'string') setWpImageUrl(imgUrl);
    if (typeof blur === 'number') setWpBlurPx(blur);
    if (typeof dim === 'number') setWpDimOpacity(dim);
    if (typeof bright === 'number') setWpBrightness(bright);
    if (typeof glass === 'number') setWpGlassOpacity(glass);
    if (fit === 'cover' || fit === 'contain') setWpFitMode(fit);
    if (scope === 'app' || scope === 'chat') setWpScope(scope);
    if (typeof vig === 'boolean') setWpVignette(vig);
    if (typeof uGlass === 'boolean') setWpUnifiedGlass(uGlass);
    if (typeof greet === 'string') setWpCustomGreeting(greet);
    if (typeof toAmd === 'boolean') setWpApplyToAmdApp(toAmd);
  }, [wpStore]);

  useEffect(() => {
    const theme = readStoreVal(cfStore, 'themeStyle');
    const inStyle = readStoreVal(cfStore, 'inputStyle');
    const gundamRun = readStoreVal(cfStore, 'gundamRunner');
    const acc = readStoreVal(cfStore, 'customAccent');
    const acc2 = readStoreVal(cfStore, 'customAccent2');
    const spd = readStoreVal(cfStore, 'speedSec');
    const glw = readStoreVal(cfStore, 'glowIntensity');
    const rad = readStoreVal(cfStore, 'borderRadiusPx');
    const alp = readStoreVal(cfStore, 'bubbleOpacity');
    const brd = readStoreVal(cfStore, 'animatedBorder');
    const ent = readStoreVal(cfStore, 'springEntrance');
    const wav = readStoreVal(cfStore, 'thinkingWave');
    const prt = readStoreVal(cfStore, 'ambientParticles');
    if (typeof theme === 'string') setCfTheme(normalizeChatThemeId(theme));
    if (inStyle === 'animated' || inStyle === 'double' || inStyle === 'glass' || inStyle === 'minimal') {
      setCfInputStyle(inStyle);
    }
    if (typeof gundamRun === 'boolean') setCfGundamRunner(gundamRun);
    if (typeof acc === 'string') setCfAccent(acc);
    if (typeof acc2 === 'string') setCfAccent2(acc2);
    if (typeof spd === 'number') setCfSpeed(spd);
    if (typeof glw === 'number') setCfGlow(glw);
    if (typeof rad === 'number') setCfRadius(rad);
    if (typeof alp === 'number') setCfBubbleAlpha(alp);
    if (typeof brd === 'boolean') setCfBorder(brd);
    if (typeof ent === 'boolean') setCfEntrance(ent);
    if (typeof wav === 'boolean') setCfWave(wav);
    if (typeof prt === 'boolean') setCfParticles(prt);
  }, [cfStore]);

  const selectedLocalItem = useMemo(
    () => wallpapers.find((w) => w.fileName === wpLocalFile) ?? null,
    [wallpapers, wpLocalFile],
  );

  const broadcastAmdAppWallpaper = (
    enabled: boolean,
    cfg: {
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
      applyToAmdApp: boolean;
    },
  ) => {
    try {
      localStorage.setItem(
        AMD_STUDIO_WALLPAPER_STORAGE_KEY,
        JSON.stringify({ enabled: enabled && cfg.applyToAmdApp, ...cfg }),
      );
      window.dispatchEvent(new CustomEvent('amd-studio-wallpaper-changed'));
    } catch {}
  };

  useEffect(() => {
    broadcastAmdAppWallpaper(wallpaperEnabled, {
      sourceType: wpSourceType,
      presetId: wpPresetId,
      localFile: wpLocalFile,
      localPath: selectedLocalItem?.fullPath ?? '',
      imageUrl: wpImageUrl.trim(),
      blurPx: wpBlurPx,
      dimOpacity: wpDimOpacity,
      brightness: wpBrightness,
      fitMode: wpFitMode,
      vignette: wpVignette,
      applyToAmdApp: wpApplyToAmdApp,
    });
  }, [
    wallpaperEnabled,
    wpSourceType,
    wpPresetId,
    wpLocalFile,
    selectedLocalItem?.fullPath,
    wpImageUrl,
    wpBlurPx,
    wpDimOpacity,
    wpBrightness,
    wpFitMode,
    wpVignette,
    wpApplyToAmdApp,
  ]);

  const anyBusy = Boolean(busyKey) || Boolean(localBusy);

  const handleApplyLangpack = async (enablePlugin: boolean) => {
    if (anyBusy) return;
    if (enablePlugin && onEnsureEngineReady && !onEnsureEngineReady('Việt hóa Antigravity')) {
      return;
    }
    setLocalBusy('langpack:sync');
    try {
      const next = await invoke('antigravity_ui_sync_langpack_config', {
        locale: 'vi',
        syncAiOutputLang,
        autoTranslateThinking,
        enablePlugin,
        stopLegacyDaemon: true,
        syncIde,
        customPath: customPath.trim() || null,
      });
      onStateUpdated(
        next,
        enablePlugin
          ? 'Đã bật & đồng bộ Việt hóa Antigravity (kèm rule AI trigger: always_on)!'
          : 'Đã tắt Việt hóa và khôi phục giao diện Tiếng Anh gốc.',
      );
    } catch (err) {
      onError(String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const handleStopLegacyLangpack = async () => {
    if (anyBusy) return;
    setLocalBusy('langpack:legacy');
    try {
      const next = await invoke('antigravity_ui_stop_legacy_langpack', {
        customPath: customPath.trim() || null,
      });
      onStateUpdated(next, 'Đã dừng tiến trình ~/.antigravity-langpack cũ để tránh xung đột ngôn ngữ!');
    } catch (err) {
      onError(String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const handlePickWallpaperFile = async () => {
    if (anyBusy) return;
    try {
      const selected = await openFileDialog({
        multiple: false,
        title: 'Chọn Ảnh / GIF động / Video làm nền Antigravity',
        filters: [
          {
            name: 'Ảnh, GIF động & Video nền',
            extensions: ['gif', 'webp', 'png', 'jpg', 'jpeg', 'apng', 'mp4', 'webm'],
          },
        ],
      });
      if (!selected || typeof selected !== 'string') return;
      setLocalBusy('wp:import');
      const next = await invoke('antigravity_ui_import_wallpaper', {
        sourcePath: selected,
        customPath: customPath.trim() || null,
      });
      setWpSourceType('local');
      onStateUpdated(next, 'Đã thêm ảnh/GIF nền mới và đồng bộ tức thì sang Antigravity!');
    } catch (err) {
      onError(String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const handleDeleteWallpaper = async (fileName: string) => {
    if (anyBusy) return;
    setLocalBusy(`wp:del:${fileName}`);
    try {
      const next = await invoke('antigravity_ui_delete_wallpaper', {
        fileName,
        customPath: customPath.trim() || null,
      });
      onStateUpdated(next, `Đã xóa ảnh nền "${fileName}".`);
    } catch (err) {
      onError(String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const handleSaveWallpaperSettings = async (override?: Record<string, unknown>) => {
    const payload = {
      sourceType: wpSourceType,
      presetId: wpPresetId,
      localFile: wpLocalFile,
      imageUrl: wpImageUrl.trim(),
      blurPx: wpBlurPx,
      dimOpacity: wpDimOpacity,
      brightness: wpBrightness,
      glassOpacity: wpGlassOpacity,
      fitMode: wpFitMode,
      scope: wpScope,
      vignette: wpVignette,
      unifiedGlass: wpUnifiedGlass,
      customGreeting: wpCustomGreeting.trim(),
      applyToAmdApp: wpApplyToAmdApp,
      ...(override ?? {}),
    };
    await onSavePluginStorage(
      'wallpaper-studio',
      payload,
      'Đã đồng bộ Ảnh nền & GIF động tức thì cho Antigravity & AMD+!',
    );
    if (!wallpaperEnabled) {
      await onTogglePlugin('wallpaper-studio', true);
    }
  };

  const handleSaveChatFrameSettings = async (override?: Record<string, unknown>) => {
    const payload = {
      themeStyle: cfTheme,
      inputStyle: cfInputStyle,
      gundamRunner: cfGundamRunner,
      customAccent: cfAccent.trim(),
      customAccent2: cfAccent2.trim(),
      speedSec: cfSpeed,
      glowIntensity: cfGlow,
      borderRadiusPx: cfRadius,
      bubbleOpacity: cfBubbleAlpha,
      animatedBorder: cfBorder,
      springEntrance: cfEntrance,
      thinkingWave: cfWave,
      ambientParticles: cfParticles,
      ...(override ?? {}),
    };
    await onSavePluginStorage(
      'animated-chat-frame',
      payload,
      'Đã đồng bộ Khung Chat Hiệu Ứng Discord & Gundam sang Antigravity!',
    );
    if (!chatFrameEnabled) {
      await onTogglePlugin('animated-chat-frame', true);
    }
  };

  const activeThemeObj = useMemo(
    () => CHAT_THEMES.find((t) => t.id === cfTheme) ?? CHAT_THEMES[0],
    [cfTheme],
  );

  return (
    <div className="agui-studio-stack">
      {/* 1. LANGPACK CONTROL PANEL */}
      <section className="agui-panel agui-langpack-card">
        <div className="agui-panel-head">
          <Languages size={17} />
          <h3>Việt hóa Antigravity</h3>
          <span className={`agui-chip ${langpackEnabled ? 'ok' : ''}`}>
            {langpackEnabled ? 'Đang bật (Tiếng Việt)' : 'Đang tắt'}
          </span>
        </div>

        <p className="agui-muted">
          Tích hợp trực tiếp trong <strong>AMD+ Engine</strong> (không cần tiến trình CDP ngoài):
          phủ trọn <strong>4.181+ chuỗi giao diện Tiếng Việt</strong>, dịch đủ các bước đang làm dự án (
          <code>Executed</code>, <code>Reading</code>, <code>Viewed</code>, <code>Hook</code>...),
          đồng bộ ngôn ngữ suy luận AI (<code>Thinking</code> &amp; <code>toolSummary</code>) và
          đồng bộ ngôn ngữ thanh HUD <strong>Desktop Pets</strong>.
        </p>

        {legacyLangpackDetected && (
          <div className="agui-banner warn">
            <AlertTriangle size={15} />
            <span style={{ flex: 1 }}>
              Phát hiện tiến trình <code>~/.antigravity-langpack</code> bản cũ (dễ gây lẫn chữ Trung{' '}
              <code>正在读取:</code>). Khi nhấn <strong>Bật Việt hóa</strong>, AMD+ sẽ tự dừng tiến trình
              cũ để chống xung đột DOM.
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={anyBusy}
              onClick={() => void handleStopLegacyLangpack()}
            >
              Dừng bản cũ ngay
            </button>
          </div>
        )}

        <div className="agui-langpack-row">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={anyBusy}
            onClick={() => void handleApplyLangpack(true)}
          >
            <Save size={13} />
            <span>
              {localBusy === 'langpack:sync' ? 'Đang đồng bộ...' : 'Bật Việt hóa'}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={anyBusy}
            onClick={() => void handleApplyLangpack(false)}
          >
            <RotateCcw size={13} />
            <span>Tắt Việt hóa (về Tiếng Anh gốc)</span>
          </button>
        </div>

        <div className="agui-langpack-switches">
          <label className="agui-inline-switch">
            <input
              type="checkbox"
              checked={syncAiOutputLang}
              onChange={(e) => setSyncAiOutputLang(e.target.checked)}
            />
            <span>
              Đồng bộ ngôn ngữ AI (<code>Thinking</code>, tiến độ làm dự án &amp;{' '}
              <code>toolSummary</code> qua rule <code>trigger: always_on</code>)
            </span>
          </label>
          <label className="agui-inline-switch">
            <input
              type="checkbox"
              checked={autoTranslateThinking}
              onChange={(e) => setAutoTranslateThinking(e.target.checked)}
            />
            <span>
              Tự động dịch tóm tắt suy nghĩ (Thinking) &amp; mô tả bước tiếng Anh còn sót (có cache,
              không chạm mã nguồn)
            </span>
          </label>
          <label className="agui-inline-switch">
            <input
              type="checkbox"
              checked={syncIde}
              onChange={(e) => setSyncIde(e.target.checked)}
            />
            <span>
              Đồng bộ thêm ngôn ngữ cho <strong>Antigravity IDE</strong> (<code>argv.json</code>)
            </span>
          </label>
        </div>
      </section>

      {/* 2. WALLPAPER / GIF STUDIO + ANIMATED CHAT FRAME STUDIO + LIVE PREVIEW */}
      <section className="agui-panel agui-visual-studio">
        <div className="agui-panel-head">
          <Wand2 size={17} />
          <h3>Studio Ảnh nền GIF động &amp; Mod Khung Chat Trò Chuyện Động</h3>
          <span className={`agui-chip ${wallpaperEnabled || chatFrameEnabled ? 'ok' : ''}`}>
            {wallpaperEnabled && chatFrameEnabled
              ? 'Ảnh nền + Khung chat đang bật'
              : wallpaperEnabled
                ? 'Ảnh nền đang bật'
                : chatFrameEnabled
                  ? 'Khung chat động đang bật'
                  : 'Chưa kích hoạt'}
          </span>
        </div>

        <div className="agui-studio-grid">
          {/* LEFT: CONTROLS */}
          <div className="agui-studio-controls">
            {/* SUB-BLOCK A: WALLPAPER & GIF */}
            <div className="agui-studio-box">
              <div className="agui-studio-box-head">
                <div className="agui-studio-box-title">
                  <ImageIcon size={15} />
                  <strong>1. Ảnh nền App (GIF động / Ảnh / Video / Preset)</strong>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={wallpaperEnabled}
                    disabled={anyBusy}
                    onChange={(e) => void onTogglePlugin('wallpaper-studio', e.target.checked)}
                  />
                  <span className="slider" />
                </label>
              </div>

              <div className="agui-pill-tabs">
                {(
                  [
                    ['local', 'Ảnh / GIF từ máy'],
                    ['preset', '5 Nền động GPU'],
                    ['url', 'Dán Link URL'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`agui-pill-btn${wpSourceType === k ? ' active' : ''}`}
                    onClick={() => setWpSourceType(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {wpSourceType === 'local' && (
                <div className="agui-wp-local-box">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={anyBusy}
                    onClick={() => void handlePickWallpaperFile()}
                  >
                    <Upload size={13} />
                    <span>
                      {localBusy === 'wp:import'
                        ? 'Đang nhập tệp...'
                        : 'Thêm Ảnh / GIF động / Video (≤ 30 MB)'}
                    </span>
                  </button>

                  {wallpapers.length === 0 ? (
                    <div className="agui-muted-note">
                      Chưa có tệp nào trong thư viện. Bấm nút trên để chọn tệp <code>.gif</code>,{' '}
                      <code>.webp</code>, <code>.png</code>, <code>.jpg</code> hoặc <code>.mp4</code>.
                    </div>
                  ) : (
                    <div className="agui-wp-gallery">
                      {wallpapers.map((item) => {
                        const isSelected = wpLocalFile === item.fileName;
                        return (
                          <div
                            key={item.fileName}
                            className={`agui-wp-chip${isSelected ? ' selected' : ''}`}
                          >
                            <button
                              type="button"
                              className="agui-wp-chip-select"
                              onClick={() => {
                                setWpLocalFile(item.fileName);
                                void handleSaveWallpaperSettings({
                                  sourceType: 'local',
                                  localFile: item.fileName,
                                });
                              }}
                            >
                              {item.isVideo || item.isAnimated ? (
                                <Film size={12} />
                              ) : (
                                <ImageIcon size={12} />
                              )}
                              <span className="truncate">{item.fileName}</span>
                              <small>{formatSize(item.sizeBytes)}</small>
                            </button>
                            <button
                              type="button"
                              className="agui-wp-chip-del"
                              title="Xóa ảnh nền này"
                              disabled={anyBusy}
                              onClick={() => void handleDeleteWallpaper(item.fileName)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {wpSourceType === 'preset' && (
                <div className="agui-preset-swatch-grid">
                  {WALLPAPER_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`agui-swatch-card${wpPresetId === p.id ? ' active' : ''}`}
                      onClick={() => {
                        setWpPresetId(p.id);
                        void handleSaveWallpaperSettings({ sourceType: 'preset', presetId: p.id });
                      }}
                    >
                      <span className="agui-swatch-dot" style={{ background: p.colors }} />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {wpSourceType === 'url' && (
                <div className="agui-url-row">
                  <Link2 size={14} />
                  <input
                    type="text"
                    className="agui-input"
                    placeholder="https://... (link trực tiếp ảnh .gif / .webp / .png / .mp4)"
                    value={wpImageUrl}
                    onChange={(e) => setWpImageUrl(e.target.value)}
                  />
                </div>
              )}

              <div className="agui-sliders-grid">
                <label className="agui-slider-field">
                  <span>Làm mờ (Blur): <strong>{wpBlurPx}px</strong></span>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={1}
                    value={wpBlurPx}
                    onChange={(e) => setWpBlurPx(Number(e.target.value))}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Lớp phủ tối (Dim): <strong>{Math.round(wpDimOpacity * 100)}%</strong></span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={2}
                    value={Math.round(wpDimOpacity * 100)}
                    onChange={(e) => setWpDimOpacity(Number(e.target.value) / 100)}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Độ sáng: <strong>{Math.round(wpBrightness * 100)}%</strong></span>
                  <input
                    type="range"
                    min={45}
                    max={135}
                    step={5}
                    value={Math.round(wpBrightness * 100)}
                    onChange={(e) => setWpBrightness(Number(e.target.value) / 100)}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Độ đục kính (Glass): <strong>{Math.round(wpGlassOpacity * 100)}%</strong></span>
                  <input
                    type="range"
                    min={20}
                    max={90}
                    step={2}
                    value={Math.round(wpGlassOpacity * 100)}
                    onChange={(e) => setWpGlassOpacity(Number(e.target.value) / 100)}
                  />
                </label>
              </div>

              <div className="agui-inline-options-row">
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={wpApplyToAmdApp}
                    onChange={(e) => setWpApplyToAmdApp(e.target.checked)}
                  />
                  <span>Hiển thị ảnh nền trong cả app AMD+</span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={wpVignette}
                    onChange={(e) => setWpVignette(e.target.checked)}
                  />
                  <span>Viền tối Vignette</span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={wpUnifiedGlass}
                    onChange={(e) => setWpUnifiedGlass(e.target.checked)}
                  />
                  <span>Kính L-Glass liền mạch &amp; rõ chữ Sidebar (0 lag)</span>
                </label>
                <div className="agui-mini-seg">
                  <button
                    type="button"
                    className={wpFitMode === 'cover' ? 'active' : ''}
                    onClick={() => setWpFitMode('cover')}
                  >
                    Phủ kín (Cover)
                  </button>
                  <button
                    type="button"
                    className={wpFitMode === 'contain' ? 'active' : ''}
                    onClick={() => setWpFitMode('contain')}
                  >
                    Vừa khung
                  </button>
                </div>
                <div className="agui-mini-seg">
                  <button
                    type="button"
                    className={wpScope === 'app' ? 'active' : ''}
                    onClick={() => setWpScope('app')}
                  >
                    Toàn App
                  </button>
                  <button
                    type="button"
                    className={wpScope === 'chat' ? 'active' : ''}
                    onClick={() => setWpScope('chat')}
                  >
                    Chỉ khung chat
                  </button>
                </div>
              </div>

              <label className="agui-greeting-field">
                <span>Câu chào màn hình trống (tùy chọn, mỗi dòng 1 câu ngẫu nhiên)</span>
                <textarea
                  rows={2}
                  className="agui-input agui-greeting-input"
                  placeholder="Ví dụ: Tawa đã sẵn sàng rồi, hôm nay sensei muốn code gì nào"
                  value={wpCustomGreeting}
                  onChange={(e) => setWpCustomGreeting(e.target.value)}
                />
              </label>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={anyBusy}
                onClick={() => void handleSaveWallpaperSettings()}
              >
                <Save size={13} />
                <span>Áp dụng cấu hình Ảnh nền ngay</span>
              </button>
            </div>

            {/* SUB-BLOCK B: ANIMATED CHAT FRAME */}
            <div className="agui-studio-box">
              <div className="agui-studio-box-head">
                <div className="agui-studio-box-title">
                  <Sparkles size={15} />
                  <strong>2. Mod Khung Chat Trò Chuyện Động</strong>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={chatFrameEnabled}
                    disabled={anyBusy}
                    onChange={(e) => void onTogglePlugin('animated-chat-frame', e.target.checked)}
                  />
                  <span className="slider" />
                </label>
              </div>

              <div className="agui-pill-tabs">
                {(
                  [
                    ['animated', 'Viền động GPU'],
                    ['double', 'Viền kép kính'],
                    ['glass', 'Kính trong suốt'],
                    ['minimal', 'Tối giản'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`agui-pill-btn${cfInputStyle === k ? ' active' : ''}`}
                    onClick={() => setCfInputStyle(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="agui-chat-theme-grid">
                {CHAT_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`agui-chat-theme-btn${cfTheme === t.id ? ' active' : ''}`}
                    onClick={() => {
                      setCfTheme(t.id);
                      void handleSaveChatFrameSettings({ themeStyle: t.id });
                    }}
                  >
                    <span
                      className="agui-swatch-dot"
                      style={{ background: `linear-gradient(135deg,${t.c1},${t.c2},${t.c3})` }}
                    />
                    <div className="agui-chat-theme-text">
                      <strong>{t.label}</strong>
                      <small>{t.desc}</small>
                    </div>
                  </button>
                ))}
              </div>

              <div className="agui-sliders-grid">
                <label className="agui-slider-field">
                  <span>Tốc độ chuyển động: <strong>{cfSpeed}s</strong></span>
                  <input
                    type="range"
                    min={2}
                    max={14}
                    step={1}
                    value={cfSpeed}
                    onChange={(e) => setCfSpeed(Number(e.target.value))}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Cường độ Glow: <strong>{Math.round(cfGlow * 100)}%</strong></span>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    step={5}
                    value={Math.round(cfGlow * 100)}
                    onChange={(e) => setCfGlow(Number(e.target.value) / 100)}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Bo góc khung chat: <strong>{cfRadius}px</strong></span>
                  <input
                    type="range"
                    min={12}
                    max={32}
                    step={2}
                    value={cfRadius}
                    onChange={(e) => setCfRadius(Number(e.target.value))}
                  />
                </label>
                <label className="agui-slider-field">
                  <span>Độ đục bong bóng: <strong>{Math.round(cfBubbleAlpha * 100)}%</strong></span>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    step={5}
                    value={Math.round(cfBubbleAlpha * 100)}
                    onChange={(e) => setCfBubbleAlpha(Number(e.target.value) / 100)}
                  />
                </label>
              </div>

              <div className="agui-color-row">
                <label className="agui-color-pick">
                  <span>Màu nhấn 1</span>
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(cfAccent) ? cfAccent : activeThemeObj.c1}
                    onChange={(e) => setCfAccent(e.target.value)}
                  />
                </label>
                <label className="agui-color-pick">
                  <span>Màu nhấn 2</span>
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(cfAccent2) ? cfAccent2 : activeThemeObj.c2}
                    onChange={(e) => setCfAccent2(e.target.value)}
                  />
                </label>
                {(cfAccent || cfAccent2) && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setCfAccent('');
                      setCfAccent2('');
                    }}
                  >
                    Dùng màu mặc định chủ đề
                  </button>
                )}
              </div>

              <div className="agui-langpack-switches">
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={cfGundamRunner}
                    onChange={(e) => setCfGundamRunner(e.target.checked)}
                  />
                  <span>
                    <strong>🤖 Mô hình Gundam RX-Zero (y chang Pets) chạy &amp; bay qua lại</strong> trên khung chat
                  </span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={cfBorder}
                    onChange={(e) => setCfBorder(e.target.checked)}
                  />
                  <span>Hiệu ứng viền khung chuyển sắc GPU mượt mà</span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={cfEntrance}
                    onChange={(e) => setCfEntrance(e.target.checked)}
                  />
                  <span>Hiệu ứng xuất hiện tin nhắn Spring mượt mà</span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={cfWave}
                    onChange={(e) => setCfWave(e.target.checked)}
                  />
                  <span>Sóng năng lượng cực quang &amp; Gundam Turbo khi AI đang suy nghĩ</span>
                </label>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={cfParticles}
                    onChange={(e) => setCfParticles(e.target.checked)}
                  />
                  <span>Hạt ánh sáng lơ lửng nền khung chat</span>
                </label>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={anyBusy}
                onClick={() => void handleSaveChatFrameSettings()}
              >
                <Save size={13} />
                <span>Áp dụng Mod Khung Chat Động ngay</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

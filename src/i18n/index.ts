import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export const supportedLanguages = ['vi'];

let initPromise: Promise<void> | null = null;
let i18nBootstrapped = false;

export function normalizeLanguage(_lang: string): string {
  return 'vi';
}

function applyDocumentLanguage(): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = 'vi';
  }
}

export type LocaleChunkName = 'codex' | 'settings' | 'platforms';

const loadedChunks = new Set<LocaleChunkName>();
const loadingChunks = new Map<LocaleChunkName, Promise<void>>();

async function loadViCoreResources(): Promise<Record<string, unknown>> {
  const mod = await import('../locales/chunks/vi-core.json');
  return mod.default as Record<string, unknown>;
}

async function importLocaleChunk(name: LocaleChunkName): Promise<Record<string, unknown>> {
  switch (name) {
    case 'codex':
      return (await import('../locales/chunks/vi-codex.json')).default as Record<string, unknown>;
    case 'settings':
      return (await import('../locales/chunks/vi-settings.json')).default as Record<string, unknown>;
    case 'platforms':
      return (await import('../locales/chunks/vi-platforms.json')).default as Record<string, unknown>;
  }
}

/**
 * Ensures one or more split Vietnamese locale chunks are merged into i18next
 * BEFORE a lazy page renders (zero untranslated keys, zero text flash).
 */
export async function ensureLocaleChunks(...names: LocaleChunkName[]): Promise<void> {
  await initI18n();
  await Promise.all(
    names.map((name) => {
      if (loadedChunks.has(name)) return Promise.resolve();
      const pending = loadingChunks.get(name);
      if (pending) return pending;
      const promise = importLocaleChunk(name)
        .then((resources) => {
          i18n.addResourceBundle('vi', 'translation', resources, true, true);
          loadedChunks.add(name);
        })
        .catch(() => {
          // Non-fatal: fallback to next attempt if interrupted.
        })
        .finally(() => {
          loadingChunks.delete(name);
        });
      loadingChunks.set(name, promise);
      return promise;
    }),
  );
}

/** Preloads remaining locale chunks while browser is idle after first paint. */
export function preloadRemainingLocaleChunksInIdle(): void {
  if (typeof window === 'undefined') return;
  const run = () => {
    void ensureLocaleChunks('codex', 'settings', 'platforms');
  };
  const ric = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(run, { timeout: 2500 });
  } else {
    window.setTimeout(run, 1200);
  }
}

export async function initI18n(): Promise<void> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    if (!i18nBootstrapped) {
      const viResources = await loadViCoreResources();
      await i18n.use(initReactI18next).init({
        resources: {
          vi: { translation: viResources },
        },
        lng: 'vi',
        fallbackLng: 'vi',
        supportedLngs: supportedLanguages,
        lowerCaseLng: true,
        load: 'currentOnly',
        initImmediate: false,
        interpolation: {
          escapeValue: false, // React đã tự xử lý XSS
        },
      });

      applyDocumentLanguage();
      try {
        localStorage.setItem('app-language', 'vi');
      } catch {
        // bỏ qua lỗi ghi localStorage
      }
      i18nBootstrapped = true;
    }
    if (i18n.language !== 'vi') {
      await i18n.changeLanguage('vi');
    }
    applyDocumentLanguage();
  })();

  return initPromise;
}

export async function syncLanguage(_lang: string): Promise<string> {
  await initI18n();
  if (i18n.language !== 'vi') {
    await i18n.changeLanguage('vi');
  }
  applyDocumentLanguage();
  try {
    localStorage.setItem('app-language', 'vi');
  } catch {
    // bỏ qua lỗi ghi localStorage
  }
  return 'vi';
}

/**
 * Chuyển đổi ngôn ngữ giao diện (khóa cố định Tiếng Việt)
 */
export async function changeLanguage(_lang: string): Promise<void> {
  await syncLanguage('vi');
}

/**
 * Lấy ngôn ngữ hiện tại
 */
export function getCurrentLanguage(): string {
  return 'vi';
}

export default i18n;

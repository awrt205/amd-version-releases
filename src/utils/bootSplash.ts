const BOOT_SPLASH_ID = "app-boot-splash";
const BOOT_BAR_ID = "app-boot-bar";
const BOOT_SPLASH_HIDDEN_CLASS = "is-hidden";
const BOOT_SPLASH_REMOVE_DELAY_MS = 280;

export type BootSplashStage = "script_loaded" | "react_mounted" | "page_ready";

const STAGE_PROGRESS: Record<BootSplashStage, number> = {
  script_loaded: 80,
  react_mounted: 90,
  page_ready: 100,
};

const STAGE_TEXT: Record<BootSplashStage, string> = {
  script_loaded: "Đang nạp tài nguyên…",
  react_mounted: "Đang dựng giao diện…",
  page_ready: "Sẵn sàng",
};

const BOOT_THEME_STORAGE_KEY = "amd.boot.theme";

let bootSplashDismissed = false;
let lastProgress = 0;

function bootSplashElement(): HTMLElement | null {
  if (typeof document === "undefined") {
    return null;
  }
  return document.getElementById(BOOT_SPLASH_ID);
}

function bootBarElement(): HTMLElement | null {
  if (typeof document === "undefined") {
    return null;
  }
  return document.getElementById(BOOT_BAR_ID);
}

export function setBootSplashStage(stage: BootSplashStage): void {
  if (bootSplashDismissed) {
    return;
  }
  const progress = STAGE_PROGRESS[stage];
  if (progress < lastProgress) {
    return;
  }
  lastProgress = progress;

  const bar = bootBarElement();
  const track = bar?.parentElement;
  if (track) {
    track.setAttribute("data-mode", "determinate");
  }
  if (bar) {
    bar.style.width = `${progress}%`;
  }
  const statusEl = typeof document !== "undefined" ? document.getElementById("app-boot-status") : null;
  if (statusEl) statusEl.textContent = STAGE_TEXT[stage];
  const percentEl = typeof document !== "undefined" ? document.getElementById("app-boot-percent") : null;
  if (percentEl) percentEl.textContent = `${progress}%`;

  if (stage === "page_ready") {
    dismissBootSplash();
  }
}

export function dismissBootSplash(): void {
  if (bootSplashDismissed || typeof document === "undefined") {
    return;
  }
  const splash = bootSplashElement();
  if (!splash) {
    bootSplashDismissed = true;
    return;
  }
  bootSplashDismissed = true;
  splash.classList.add(BOOT_SPLASH_HIDDEN_CLASS);
  splash.setAttribute("aria-hidden", "true");
  globalThis.setTimeout(() => {
    splash.remove();
  }, BOOT_SPLASH_REMOVE_DELAY_MS);
}

export function resetBootSplashStateForTests(): void {
  bootSplashDismissed = false;
  lastProgress = 0;
}

/**
 * Ghi nhớ giao diện sáng/tối đang dùng để màn khởi động lần sau hiển thị đúng ngay từ đầu.
 * Chỉ theo dõi thuộc tính `data-theme` của <html> (rất nhẹ).
 */
export function installBootThemeMemory(): void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
  const root = document.documentElement;
  const remember = () => {
    const theme = root.getAttribute("data-theme");
    if (theme !== "light" && theme !== "dark") return;
    try {
      window.localStorage.setItem(BOOT_THEME_STORAGE_KEY, theme);
    } catch {
      // Bỏ qua khi localStorage không khả dụng.
    }
  };
  remember();
  new MutationObserver(remember).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
}

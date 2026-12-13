// AMD+ Multi-Provider AI Plugin (`ai-providers`) — Wave 1 + Custom
//
// Native surfaces mirroring Groq 1:1 for every configured provider:
//  1. Settings -> Models -> API Keys (official color icons, masked `••••last4` DPAPI keys)
//  2. Model Picker (grouped by provider, official icons, context/capability tooltips, dynamic effort popover)
//  3. Chat Model Trigger button (provider-specific icon + effort badge)
//  4. Usage Popover & Settings -> Models Quota (4 verified rateLimit styles)
//  5. Subtle same-session switch & ContextBridge compaction notices
//  6. Dedicated Settings Section "Nhà cung cấp AI" (6 tabs: Tổng quan, Khóa API, Mô hình, Giới hạn, Nhật ký, Tài liệu)

import { createNativeSelfCheck } from "../native-self-check.js";
import iconsBundle from "../providers.icons.json";
import docsBundle from "../docs.bundle.json";
import registryBundle from "../../../../amd-antigravity-runtime/src/main/gemini/providers.registry.json";

const READY = typeof plugin === "object" && plugin !== null && typeof plugin.gemini === "object" && plugin.gemini !== null;
const PRESET_ICONS = (iconsBundle && iconsBundle.icons) || {};
const DOC_PAGES = Array.isArray(docsBundle && docsBundle.pages) ? docsBundle.pages : [];
const REGISTRY_PRESETS = Array.isArray(registryBundle && registryBundle.presets)
  ? registryBundle.presets.filter((p) => p && p.id && p.id !== "custom")
  : [];
const PRESET_BY_ID = new Map(REGISTRY_PRESETS.map((p) => [p.id, p]));
let activePresetWaveFilter = 0;

if (typeof globalThis === "object" && globalThis) {
  globalThis.__amdAiProvidersActive = true;
}

const OFFLINE_STATUS = {
  phase: "off",
  keyed: false,
  trusted: false,
  restartRequired: false,
  counts: { translated: 0, passedThrough: 0, failed: 0 },
  activeProviders: [],
  externalModels: [],
  providerQuotas: [],
  providers: [],
  dpapiAvailable: false
};

const gemini = READY
  ? plugin.gemini
  : {
      status: () => OFFLINE_STATUS,
      configure: async () => OFFLINE_STATUS,
      test: async () => ({ ok: false, message: "Hãy khởi động lại Antigravity để kích hoạt bộ dịch API." }),
      selectModel: async () => OFFLINE_STATUS,
      refreshModels: async () => OFFLINE_STATUS,
      providersRequest: async () => ({ ok: false, message: "Bridge chưa sẵn sàng." }),
      onStatusChanged: () => () => {}
    };

async function reqProviders(action, args = {}) {
  if (typeof gemini.providersRequest === "function") {
    return gemini.providersRequest(action, args);
  }
  return { ok: false, message: "Runtime chưa hỗ trợ providersRequest." };
}

const settings = plugin.settings.define({
  catalogMode: {
    type: "select",
    label: "Hiển thị trong danh sách Mô hình",
    description: "Hiện song song cùng mô hình Antigravity hoặc chỉ hiện mô hình từ nhà cung cấp ngoài.",
    default: "append",
    options: [
      { value: "append", label: "Cùng mô hình Antigravity" },
      { value: "only_external", label: "Chỉ mô hình API ngoài đang bật" }
    ]
  },
  stream: {
    type: "boolean",
    label: "Phát trực tiếp từng token (Stream)",
    description: "Hiển thị câu trả lời theo thời gian thực.",
    default: true
  },
  thoughts: {
    type: "boolean",
    label: "Hiển thị suy luận (Thinking)",
    description: "Chuyển tiếp nội dung suy luận sang khung Thinking.",
    default: true
  },
  audit: {
    type: "boolean",
    label: "Lưu nhật ký yêu cầu (Audit)",
    description: "Ghi 1 dòng siêu dữ liệu mỗi lượt gọi (không lưu prompt hay khóa API).",
    default: false
  }
});

function pushGlobalPrefs() {
  return gemini.configure({
    catalogMode: settings.catalogMode === "only_external" ? "only_external" : "append",
    stream: settings.stream !== false,
    thoughts: settings.thoughts !== false,
    audit: settings.audit === true
  });
}

const QUICK_PRESETS = REGISTRY_PRESETS.map((p) => ({
  id: p.id,
  label: p.label,
  wave: p.wave || 1,
  baseUrl: p.baseUrl,
  keysUrl: p.keyHint?.keysUrl || null,
  requiresKey: p.auth?.style !== "none",
  agentReady: p.agentReady !== false
}));

const EFFORT_LABELS = {
  none: "Tắt",
  minimal: "Tối thiểu",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "XHigh",
  max: "Max"
};

const EFFORT_STORAGE_KEY = "amd_ai_providers_effort_v2";
const effortByModel = (() => {
  try {
    const raw = localStorage.getItem(EFFORT_STORAGE_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
})();

function getModelEffort(providerId, modelId, supportedEfforts) {
  const saved = effortByModel[`${providerId}:${modelId}`];
  if (saved && (!Array.isArray(supportedEfforts) || supportedEfforts.includes(saved))) {
    return saved;
  }
  if (Array.isArray(supportedEfforts) && supportedEfforts.length > 0) {
    if (supportedEfforts.includes("medium")) return "medium";
    return supportedEfforts[0];
  }
  return "medium";
}

function saveModelEffort(providerId, modelId, effort) {
  effortByModel[`${providerId}:${modelId}`] = effort;
  try {
    localStorage.setItem(EFFORT_STORAGE_KEY, JSON.stringify(effortByModel));
  } catch {}
}

// ── Icons Helper (color64 official logo or native monogram) ──────────────────

function getProviderIconSpec(instanceId, presetId, label) {
  const st = gemini.status();
  const list = Array.isArray(st.providers) ? st.providers : [];
  const inst = list.find((p) => p.instanceId === instanceId);
  if (inst && inst.iconMode === "monogram") {
    return { kind: "monogram", letter: String(label || inst.label || instanceId || "?").trim().charAt(0).toUpperCase() || "?" };
  }
  if (inst && inst.iconDataUri) {
    return { kind: "img", src: inst.iconDataUri, alt: label || inst.label || instanceId };
  }
  const pid = (presetId || inst?.presetId || instanceId || "").toLowerCase();
  if (PRESET_ICONS[pid]?.color64) {
    return { kind: "img", src: PRESET_ICONS[pid].color64, alt: label || pid };
  }
  return { kind: "monogram", letter: String(label || instanceId || "?").trim().charAt(0).toUpperCase() || "?" };
}

function createIconNode(spec, sizePx = 15) {
  if (spec.kind === "img" && spec.src) {
    const img = document.createElement("img");
    img.src = spec.src;
    img.alt = spec.alt || "";
    img.className = "amd-prov-icon";
    img.style.width = `${sizePx}px`;
    img.style.height = `${sizePx}px`;
    return img;
  }
  const span = document.createElement("span");
  span.className = "amd-prov-monogram";
  span.style.width = `${sizePx}px`;
  span.style.height = `${sizePx}px`;
  span.style.fontSize = `${Math.max(9, Math.round(sizePx * 0.62))}px`;
  span.textContent = spec.letter || "?";
  return span;
}

const CHEVRON_RIGHT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.46;flex-shrink:0"><path d="m9 18 6-6-6-6"/></svg>';
const CHECK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.86;flex-shrink:0"><path d="M20 6 9 17l-5-5"/></svg>';
const EYE_OPEN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
const TRASH_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
const INFO_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.72;flex-shrink:0;display:block"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';

// ── Styles (Strictly theme CSS vars, zero hard-coded colors, zero !important) ─

const removeStyles = plugin.styles.add(`
  :root {
    --amd-prov-border: var(--border, color-mix(in srgb, currentColor 18%, transparent));
  }
  .amd-prov-icon {
    display: inline-block;
    object-fit: contain;
    flex-shrink: 0;
    vertical-align: middle;
  }
  .amd-prov-monogram {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    border: 1px solid var(--amd-prov-border);
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    font-weight: 600;
    line-height: 1;
    flex-shrink: 0;
  }
  .amd-prov-picker-group {
    padding: 5px 10px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted-foreground, inherit);
    opacity: 0.78;
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: inherit;
  }
  .amd-prov-picker-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--foreground, inherit);
    cursor: pointer;
    font-family: inherit;
    font-size: 12.5px;
    text-align: left;
    box-sizing: border-box;
    transition: background-color 100ms ease;
  }
  .amd-prov-picker-row:hover,
  .amd-prov-picker-row[data-open="true"] {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-picker-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .amd-prov-picker-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .amd-prov-picker-effort {
    font-size: 11px;
    color: var(--muted-foreground, inherit);
    opacity: 0.75;
    flex-shrink: 0;
  }
  .amd-prov-picker-tag {
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid var(--amd-prov-border);
    color: var(--muted-foreground, inherit);
    flex-shrink: 0;
  }
  .amd-prov-trigger-effort {
    margin-left: 5px;
    font-size: 0.92em;
    opacity: 0.62;
    font-weight: 400;
    pointer-events: none;
    flex-shrink: 0;
  }
  .amd-prov-effort-popover {
    position: fixed;
    z-index: 2147483640;
    min-width: 158px;
    padding: 5px;
    border-radius: 10px;
    border: 1px solid var(--amd-prov-border);
    background-color: var(--popover, var(--card, #14161b));
    color: var(--popover-foreground, var(--foreground));
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
    font-family: inherit;
    isolation: isolate;
  }
  .amd-prov-effort-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 4px 8px;
    font-size: 11.5px;
    color: var(--muted-foreground, inherit);
  }
  .amd-prov-effort-info-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    border: none;
    background: transparent;
    color: inherit;
    cursor: default;
    border-radius: 999px;
    opacity: 0.85;
  }
  .amd-prov-effort-info-btn:hover {
    opacity: 1;
  }
  .amd-prov-effort-tooltip {
    position: fixed;
    z-index: 2147483645;
    max-width: 288px;
    padding: 8px 11px;
    border-radius: 10px;
    background-color: #141720;
    color: var(--popover-foreground, var(--foreground, #e5e7eb));
    border: 1px solid var(--amd-prov-border);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.45;
    pointer-events: none;
    box-sizing: border-box;
    isolation: isolate;
  }
  [data-amd-ai-usage-hide-upsell="1"] {
    display: none !important;
  }
  .amd-prov-effort-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
    text-align: left;
  }
  .amd-prov-effort-item:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-input-box,
  .amd-prov-input-box:hover,
  .amd-prov-input-box:focus-within {
    display: flex;
    align-items: center;
    gap: 6px;
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    padding: 0 10px;
    background: var(--input, transparent);
    height: 34px;
    width: 100%;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
  }
  .amd-prov-input-box-field,
  .amd-prov-input-box-field:hover,
  .amd-prov-input-box-field:focus,
  .amd-prov-input-box-field:focus-visible,
  .amd-prov-input-box-field:active {
    border: 0;
    outline: none;
    box-shadow: none;
    background: transparent;
    color: var(--foreground, inherit);
    font-family: inherit;
    font-size: 12.5px;
    flex: 1;
    width: 100%;
    min-width: 0;
    height: 100%;
    padding: 0;
  }
  .amd-prov-key-input-box,
  .amd-prov-key-input-box:hover,
  .amd-prov-key-input-box:focus-within {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    padding: 3px 6px 3px 9px;
    background: var(--input, transparent);
    min-width: 240px;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
  }
  .amd-prov-key-input,
  .amd-prov-key-input:hover,
  .amd-prov-key-input:focus,
  .amd-prov-key-input:focus-visible,
  .amd-prov-key-input:active {
    border: 0;
    outline: none;
    box-shadow: none;
    background: transparent;
    color: var(--foreground, inherit);
    font-family: inherit;
    font-size: 12.5px;
    flex: 1;
    min-width: 120px;
    padding: 2px 0;
  }
  .amd-prov-icon-btn {
    border: none;
    background: transparent;
    color: var(--muted-foreground, inherit);
    cursor: pointer;
    padding: 4px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: inherit;
  }
  .amd-prov-icon-btn:hover {
    color: var(--foreground, inherit);
    background: var(--accent, var(--secondary));
  }
  .amd-prov-status-line {
    font-size: 12px;
    color: var(--muted-foreground, inherit);
    margin-top: 2px;
    line-height: 1.45;
  }
  .amd-prov-notice-pill {
    position: fixed;
    bottom: 18px;
    right: 22px;
    z-index: 2147483635;
    padding: 7px 12px;
    border-radius: 8px;
    border: 1px solid var(--amd-prov-border);
    background: var(--popover, var(--background));
    color: var(--popover-foreground, var(--foreground));
    font-family: inherit;
    font-size: 12px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
    pointer-events: none;
    opacity: 0.96;
  }
  .amd-prov-console {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 22px 24px 32px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-x: hidden;
    color: var(--foreground, inherit);
    font-family: inherit;
    container-type: inline-size;
  }
  .amd-prov-page-hdr {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding-right: 28px;
  }
  .amd-prov-page-title {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--foreground, inherit);
  }
  .amd-prov-page-sub {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--muted-foreground, inherit);
    line-height: 1.45;
  }
  .amd-prov-summary-pills {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .amd-prov-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--amd-prov-border);
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    white-space: nowrap;
  }
  .amd-prov-pill-muted {
    color: var(--muted-foreground, inherit);
    background: transparent;
  }
  .amd-prov-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--amd-prov-border);
    background: var(--card, transparent);
  }
  .amd-prov-tab {
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--muted-foreground, inherit);
    padding: 6px 12px;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .amd-prov-tab:hover {
    color: var(--foreground, inherit);
    background: var(--accent, var(--secondary));
  }
  .amd-prov-tab[data-active="true"] {
    background: var(--secondary);
    color: var(--foreground);
    border-color: var(--amd-prov-border);
    font-weight: 600;
  }
  .amd-prov-card {
    border: 1px solid var(--amd-prov-border);
    border-radius: 12px;
    padding: 14px 16px;
    background: var(--card, transparent);
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    min-width: 0;
  }
  .amd-prov-card-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--foreground, inherit);
    line-height: 1.35;
  }
  .amd-prov-divider {
    height: 1px;
    width: 100%;
    background: var(--amd-prov-border);
  }
  .amd-prov-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .amd-prov-provider-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .amd-prov-provider-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--amd-prov-border);
  }
  .amd-prov-provider-key-wrap {
    flex: 1 1 240px;
    min-width: 210px;
  }
  .amd-prov-provider-key-wrap .amd-prov-key-input-box {
    width: 100%;
    min-width: 0;
    height: 34px;
  }
  .amd-prov-custom-grid {
    display: grid;
    grid-template-columns: minmax(150px, 0.9fr) minmax(220px, 1.4fr) auto;
    gap: 8px;
    align-items: center;
  }
  @container (max-width: 620px) {
    .amd-prov-custom-grid {
      grid-template-columns: 1fr;
    }
  }
  .amd-prov-btn {
    border: 1px solid var(--amd-prov-border);
    border-radius: 7px;
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    padding: 0 11px;
    height: 32px;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
    box-sizing: border-box;
    transition: background-color 120ms ease;
  }
  .amd-prov-btn:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .amd-prov-btn-sm {
    height: 28px;
    padding: 0 9px;
    font-size: 12px;
  }
  .amd-prov-btn-primary {
    background: var(--primary, var(--secondary));
    color: var(--primary-foreground, var(--foreground));
    border-color: var(--amd-prov-border);
  }
  .amd-prov-btn-primary:hover {
    opacity: 0.92;
  }
  /* Fixed solid border in ALL states (resting / hover / focus / active) — NO color change on focus */
  .amd-prov-console input.amd-prov-input,
  .amd-prov-console input.amd-prov-input:hover,
  .amd-prov-console input.amd-prov-input:focus,
  .amd-prov-console input.amd-prov-input:focus-visible,
  .amd-prov-console input.amd-prov-input:active,
  .amd-prov-input,
  .amd-prov-input:hover,
  .amd-prov-input:focus,
  .amd-prov-input:focus-visible,
  .amd-prov-input:active {
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    background: var(--input, transparent);
    color: var(--foreground, inherit);
    padding: 0 10px;
    height: 34px;
    font-family: inherit;
    font-size: 12.5px;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
    -webkit-appearance: none;
    appearance: none;
  }
  .amd-prov-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 6px;
    border: 1px solid var(--amd-prov-border);
    font-size: 11px;
    color: var(--muted-foreground, inherit);
    white-space: nowrap;
  }
  .amd-prov-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .amd-prov-table-wrap {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    border: 1px solid var(--amd-prov-border);
    border-radius: 10px;
    box-sizing: border-box;
  }
  .amd-prov-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    font-family: inherit;
  }
  .amd-prov-table th,
  .amd-prov-table td {
    text-align: left;
    padding: 9px 11px;
    border-bottom: 1px solid var(--amd-prov-border);
    vertical-align: middle;
  }
  .amd-prov-table tr:last-child td {
    border-bottom: none;
  }
  .amd-prov-table th {
    color: var(--muted-foreground, inherit);
    font-weight: 500;
    font-size: 12px;
    background: var(--card, transparent);
    white-space: nowrap;
  }
  .amd-prov-docs-shell {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr) 142px;
    gap: 16px;
    min-height: 420px;
    width: 100%;
    max-width: 100%;
    overflow: hidden;
    box-sizing: border-box;
  }
  .amd-prov-docs-nav {
    border-right: 1px solid var(--amd-prov-border);
    padding-right: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .amd-prov-docs-group-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted-foreground, inherit);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 4px;
  }
  .amd-prov-docs-link {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    text-align: left;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--foreground, inherit);
    padding: 5px 8px;
    font-family: inherit;
    font-size: 12px;
    line-height: 1.35;
    cursor: pointer;
    box-sizing: border-box;
  }
  .amd-prov-docs-link:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-docs-link[data-active="true"] {
    background: var(--secondary);
    font-weight: 600;
  }
  .amd-prov-docs-body {
    min-width: 0;
    max-width: 100%;
    overflow-x: hidden;
    font-size: 13px;
    line-height: 1.6;
  }
  .amd-prov-docs-body h2 {
    font-size: 15px;
    font-weight: 600;
    margin: 16px 0 8px;
  }
  .amd-prov-docs-body h3 {
    font-size: 13.5px;
    font-weight: 600;
    margin: 12px 0 6px;
  }
  .amd-prov-docs-body p,
  .amd-prov-docs-body ul {
    margin: 6px 0;
  }
  .amd-prov-docs-body ul {
    padding-left: 18px;
  }
  .amd-prov-docs-body code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--secondary);
    word-break: break-word;
  }
  .amd-prov-docs-body blockquote {
    border-left: 2px solid var(--amd-prov-border);
    margin: 10px 0;
    padding: 4px 12px;
    color: var(--muted-foreground, inherit);
  }
  .amd-prov-docs-body .amd-prov-table-wrap {
    margin: 10px 0;
  }
  .amd-prov-docs-body table {
    width: 100%;
    border-collapse: collapse;
    margin: 0;
    font-size: 12px;
  }
  .amd-prov-docs-body th,
  .amd-prov-docs-body td {
    border-bottom: 1px solid var(--amd-prov-border);
    border-right: 1px solid var(--amd-prov-border);
    padding: 7px 9px;
    text-align: left;
    vertical-align: top;
  }
  .amd-prov-docs-body th:last-child,
  .amd-prov-docs-body td:last-child {
    border-right: none;
  }
  .amd-prov-docs-body tr:last-child td {
    border-bottom: none;
  }
  .amd-prov-docs-code {
    margin-top: 14px;
    border: 1px solid var(--amd-prov-border);
    border-radius: 10px;
    overflow: hidden;
  }
  .amd-prov-docs-code pre {
    margin: 0;
    padding: 12px 14px;
    overflow-x: auto;
    font-size: 11.5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    background: var(--secondary);
  }
  .amd-prov-docs-toc {
    border-left: 1px solid var(--amd-prov-border);
    padding-left: 12px;
    font-size: 11.5px;
    color: var(--muted-foreground, inherit);
    min-width: 0;
  }
  /* Responsive docs layout inside Settings dialog width so tables NEVER overlap right TOC */
  @container (max-width: 860px) {
    .amd-prov-docs-shell {
      grid-template-columns: 162px minmax(0, 1fr);
    }
    .amd-prov-docs-toc {
      grid-column: 2;
      grid-row: 1;
      border-left: none;
      border-bottom: 1px solid var(--amd-prov-border);
      padding-left: 0;
      padding-bottom: 10px;
      margin-bottom: 4px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 6px;
    }
    .amd-prov-docs-toc .amd-prov-docs-group-title {
      margin: 0 6px 0 0;
    }
    .amd-prov-docs-toc .amd-prov-docs-link {
      width: auto;
      padding: 3px 8px !important;
      border: 1px solid var(--amd-prov-border);
      font-size: 11px;
    }
    .amd-prov-docs-nav {
      grid-column: 1;
      grid-row: 1 / span 2;
    }
    .amd-prov-docs-body {
      grid-column: 2;
      grid-row: 2;
    }
  }
  .amd-prov-usage-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-family: inherit;
  }
`);

// ── Shared Native DOM Helpers & Self-Check ───────────────────────────────────

const selfCheck = createNativeSelfCheck({
  maxFailures: 3,
  warn: (msg) => plugin.log.warn(msg)
});

const ATTR_API_WRAP = "data-amd-ai-providers-apikeys";
const ATTR_PICKER_ROW = "data-amd-ai-provider-row";
const ATTR_PICKER_GROUP = "data-amd-ai-provider-group";
const ATTR_HIDDEN_NATIVE = "data-amd-ai-provider-hidden";
const ATTR_TRIGGER_ICON = "data-amd-ai-trigger-icon";
const ATTR_TRIGGER_EFFORT = "data-amd-ai-trigger-effort";
const ATTR_USAGE_BLOCK = "data-amd-ai-usage-section";
const ATTR_USAGE_HIDE_UPSELL = "data-amd-ai-usage-hide-upsell";
const ATTR_SETTINGS_QUOTA = "data-amd-ai-settings-quota";
const EFFORT_POPOVER_ID = "amd-ai-providers-effort-popover";
const EFFORT_TOOLTIP_ID = "amd-ai-providers-effort-tooltip";
const EFFORT_TOOLTIP_TEXT =
  "Điều chỉnh thời gian và hạn mức mô hình dành để suy luận trước khi trả lời. Mức cao giúp tăng độ chính xác cho bài toán khó nhưng phản hồi chậm hơn và tốn nhiều hạn mức hơn.";

let activeEffortPopover = null;
let activeEffortAnchor = null;
let activeEffortTooltip = null;
let effortCloseTimer = null;
let noticeTimer = null;
let noticeEl = null;
let lastContinuityNoticeAt = 0;
let lastActivatedExternalModel = null;

function showSubtleNotice(text) {
  if (typeof document === "undefined" || !document.body || !text) return;
  if (!noticeEl) {
    noticeEl = document.createElement("div");
    noticeEl.className = "amd-prov-notice-pill";
    document.body.appendChild(noticeEl);
  }
  noticeEl.textContent = text;
  noticeEl.style.display = "block";
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (noticeEl) noticeEl.style.display = "none";
  }, 4200);
}

function detectActiveSessionId() {
  try {
    const m = /conversation[s]?\/([a-zA-Z0-9_-]{6,})/i.exec(window.location.href || "");
    if (m) return m[1];
  } catch {}
  return undefined;
}

function cleanModelLabel(displayName, providerLabel) {
  const s = String(displayName || "").trim();
  const prefix = `${providerLabel} · `;
  return s.startsWith(prefix) ? s.slice(prefix.length).trim() : s;
}

function formatCompactTokens(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function closeEffortTooltipImmediate() {
  if (activeEffortTooltip) {
    activeEffortTooltip.remove();
    activeEffortTooltip = null;
  }
}

function showEffortTooltip(infoBtn, rowMetrics) {
  closeEffortTooltipImmediate();
  const tip = document.createElement("div");
  tip.id = EFFORT_TOOLTIP_ID;
  tip.className = "amd-prov-effort-tooltip";
  tip.textContent = EFFORT_TOOLTIP_TEXT;
  if (rowMetrics?.fontFamily) tip.style.fontFamily = rowMetrics.fontFamily;
  if (rowMetrics?.popupBg) tip.style.backgroundColor = rowMetrics.popupBg;
  if (rowMetrics?.popupBorder) tip.style.border = rowMetrics.popupBorder;
  document.body.appendChild(tip);

  const btnRect = infoBtn.getBoundingClientRect();
  const popRect = activeEffortPopover ? activeEffortPopover.getBoundingClientRect() : btnRect;
  const tipRect = tip.getBoundingClientRect();
  const vw = window.innerWidth;
  let left = popRect.left - 12;
  if (left + tipRect.width > vw - 10) left = Math.max(10, vw - tipRect.width - 10);
  if (left < 10) left = 10;
  let top = popRect.top - tipRect.height - 8;
  if (top < 10) top = btnRect.bottom + 8;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
  activeEffortTooltip = tip;
}

function closeEffortPopoverImmediate() {
  closeEffortTooltipImmediate();
  if (effortCloseTimer) {
    clearTimeout(effortCloseTimer);
    effortCloseTimer = null;
  }
  if (activeEffortAnchor) {
    activeEffortAnchor.removeAttribute("data-open");
    activeEffortAnchor = null;
  }
  if (activeEffortPopover) {
    activeEffortPopover.remove();
    activeEffortPopover = null;
  }
}

function scheduleCloseEffortPopover(delayMs = 150) {
  if (effortCloseTimer) clearTimeout(effortCloseTimer);
  effortCloseTimer = setTimeout(closeEffortPopoverImmediate, delayMs);
}

function cancelCloseEffortPopover() {
  if (effortCloseTimer) {
    clearTimeout(effortCloseTimer);
    effortCloseTimer = null;
  }
}

function toSolidOpaqueColor(cssColor) {
  const s = String(cssColor || "").trim();
  if (!s || s === "transparent" || s === "rgba(0, 0, 0, 0)") return "";
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgba) {
    const a = rgba[4] !== undefined ? parseFloat(rgba[4]) : 1;
    if (a <= 0.02) return "";
    return `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
  }
  return s;
}

function readPopupSurfaceStyle(popup) {
  let bg = "";
  let border = "";
  let borderRadius = "";
  let boxShadow = "";
  let cur = popup;
  for (let depth = 0; depth < 4 && cur && cur !== document.body; depth += 1) {
    const cs = window.getComputedStyle(cur);
    if (!bg) {
      const solid = toSolidOpaqueColor(cs.backgroundColor);
      if (solid) bg = solid;
    }
    if (!border && parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor && cs.borderTopColor !== "rgba(0, 0, 0, 0)") {
      border = cs.border;
    }
    if (!borderRadius && parseFloat(cs.borderRadius) >= 6) {
      borderRadius = cs.borderRadius;
    }
    if (!boxShadow && cs.boxShadow && cs.boxShadow !== "none") {
      boxShadow = cs.boxShadow;
    }
    cur = cur.parentElement;
  }
  if (!bg) {
    const bodyBg = toSolidOpaqueColor(window.getComputedStyle(document.body).backgroundColor);
    bg = bodyBg || "#14161b";
  }
  return {
    popupBg: bg,
    popupBorder: border || "1px solid var(--amd-prov-border)",
    popupRadius: borderRadius || "10px",
    popupShadow: boxShadow || "0 10px 28px rgba(0, 0, 0, 0.42)"
  };
}

function inspectNativeModelRowMetrics(popup) {
  const surface = readPopupSurfaceStyle(popup);
  const items = popup.querySelectorAll('[role="menuitem"], [role="option"], button');
  for (const el of items) {
    if (el.hasAttribute(ATTR_PICKER_ROW) || el.hasAttribute(ATTR_HIDDEN_NATIVE)) continue;
    const text = (el.textContent || "").trim();
    if (!text.includes("Gemini") && !text.includes("Claude")) continue;
    const rect = el.getBoundingClientRect();
    if (rect.height < 20 || rect.height > 48) continue;
    const cs = window.getComputedStyle(el);
    const svg = el.querySelector("svg, img");
    const iconRect = svg ? svg.getBoundingClientRect() : null;
    const textSpan = Array.from(el.querySelectorAll("span, div")).find((n) => {
      if (n.children.length > 0) return false;
      const t = (n.textContent || "").trim();
      return t.startsWith("Gemini") || t.startsWith("Claude");
    });
    const textCs = textSpan ? window.getComputedStyle(textSpan) : cs;
    return {
      ...surface,
      rowHeight: Math.round(rect.height),
      fontFamily: textCs.fontFamily || cs.fontFamily || "inherit",
      fontSize: textCs.fontSize || cs.fontSize,
      fontWeight: textCs.fontWeight || cs.fontWeight || "500",
      lineHeight: textCs.lineHeight || cs.lineHeight || "1.35",
      textColor: textCs.color || cs.color || "var(--foreground, inherit)",
      paddingTop: cs.paddingTop,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      paddingRight: cs.paddingRight,
      iconSize: iconRect && iconRect.width >= 12 && iconRect.width <= 22 ? Math.round(iconRect.width) : 15
    };
  }
  return {
    ...surface,
    rowHeight: 30,
    fontFamily: "inherit",
    fontSize: "12.5px",
    fontWeight: "500",
    lineHeight: "1.35",
    textColor: "var(--foreground, inherit)",
    paddingTop: "5px",
    paddingBottom: "5px",
    paddingLeft: "8px",
    paddingRight: "8px",
    iconSize: 15
  };
}

function elementHasNativeCheckmark(el) {
  if (!el) return false;
  if (el.getAttribute("aria-selected") === "true" || el.getAttribute("data-selected") === "true") return true;
  const svgs = el.querySelectorAll("svg");
  for (const s of svgs) {
    const html = s.innerHTML || "";
    if (html.includes("M20 6") || html.includes("17l-5-5") || html.includes("check") || html.includes("polyline")) {
      return true;
    }
    const cls = String(s.getAttribute("class") || "");
    if (cls.includes("check") || cls.includes("lucide-check")) return true;
  }
  return false;
}

function detectActiveChatModelText(providers) {
  const buttons = document.querySelectorAll('button, [role="button"]');
  for (const btn of buttons) {
    if (btn.hasAttribute(ATTR_PICKER_ROW) || btn.closest(`#${EFFORT_POPOVER_ID}`)) continue;
    if (btn.closest(".settings-modal-container")) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 420) continue;
    const text = (btn.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const isNative =
      text.startsWith("Gemini ") ||
      text.startsWith("Claude ") ||
      text.startsWith("Orchestrator ");
    const hasExtMarker = Boolean(btn.querySelector(`[${ATTR_TRIGGER_ICON}]`) || btn.getAttribute("data-amd-ai-trigger-model"));
    const isExt =
      !isNative &&
      (hasExtMarker || providers.some((p) => text.startsWith(`${p.label} ·`)) || text.includes("· Active"));
    if (isNative || isExt) {
      return {
        text,
        isNative,
        isExt,
        modelKey: btn.getAttribute("data-amd-ai-trigger-model") || ""
      };
    }
  }
  return null;
}

function escapeRegExp(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findNativeSlotForModel(nativeSlots, model, providerLabel) {
  if (!Array.isArray(nativeSlots) || nativeSlots.length === 0) return null;
  const fullLower = String(model.displayName || "").trim().toLowerCase();
  const cleanLower = cleanModelLabel(model.displayName, providerLabel).toLowerCase();
  const provLower = String(providerLabel || "").trim().toLowerCase();
  const provSuffixRe = provLower ? new RegExp(`(?:\\s+${escapeRegExp(provLower)})+$`) : null;

  let best = null;
  let bestScore = 0;
  for (const slot of nativeSlots) {
    const raw = slot.txtLower;
    if (raw.includes("· active")) continue;
    const stripped = provSuffixRe ? raw.replace(provSuffixRe, "").trim() : raw;
    if (fullLower && (stripped === fullLower || raw === fullLower)) {
      return slot.el;
    }
    if (fullLower && stripped.startsWith(fullLower) && fullLower.length > bestScore) {
      best = slot.el;
      bestScore = fullLower.length;
    } else if (cleanLower && (stripped === `${provLower} · ${cleanLower}` || stripped.endsWith(`· ${cleanLower}`)) && cleanLower.length > bestScore) {
      best = slot.el;
      bestScore = cleanLower.length;
    }
  }
  return best;
}

// ── Surface 1: Settings -> Models -> API Keys ────────────────────────────────

const keyInlineFeedback = new Map();

function buildApiKeysInjection(anchorCard) {
  const cardClass = anchorCard.className || "bg-transparent rounded-xl border border-border overflow-hidden";
  const wrap = document.createElement("div");
  wrap.setAttribute(ATTR_API_WRAP, "1");
  wrap.className = "mt-3 space-y-2.5";

  const st = gemini.status();
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const configuredIds = new Set(providers.map((p) => p.instanceId));

  // Render every configured provider card (mirrors native Gemini API Key card 1:1)
  for (const prov of providers) {
    const card = document.createElement("div");
    card.className = cardClass;

    const row = document.createElement("div");
    row.className = "py-3 px-4 w-full bg-transparent flex justify-between gap-4 items-center";

    const left = document.createElement("div");
    left.className = "flex flex-col min-w-0";

    const titleRow = document.createElement("div");
    titleRow.className = "flex items-center gap-2 min-w-0";
    titleRow.append(createIconNode(getProviderIconSpec(prov.instanceId, prov.presetId, prov.label), 16));
    const lbl = document.createElement("span");
    lbl.className = "text-sm text-foreground font-medium";
    lbl.textContent = `Khóa ${prov.label} API`;
    titleRow.append(lbl);

    const presetMeta = PRESET_BY_ID.get(prov.presetId);
    const requiresKey = prov.requiresKey !== false && presetMeta?.auth?.style !== "none";
    const statusLine = document.createElement("div");
    statusLine.className = "amd-prov-status-line";
    const modelCount = (st.externalModels || []).filter((m) => m.providerId === prov.instanceId).length;
    const customMsg = keyInlineFeedback.get(prov.instanceId);
    if (customMsg) {
      statusLine.textContent = customMsg;
    } else if (prov.warning) {
      statusLine.textContent = prov.warning;
    } else if (!requiresKey) {
      statusLine.textContent = `Cục bộ (không cần khóa) · ${modelCount} mô hình khả dụng · ${prov.baseUrl}`;
    } else if (prov.hasKey) {
      const encLabel = prov.keyEncrypted ? "DPAPI" : "chưa mã hóa";
      statusLine.textContent = `Đã lưu (••••${prov.keyLast4} · ${encLabel}) — ${modelCount} mô hình khả dụng`;
    } else {
      statusLine.textContent = `Chưa nhập khóa · ${prov.baseUrl}`;
    }

    left.append(titleRow, statusLine);

    const box = document.createElement("div");
    box.className = "amd-prov-key-input-box";

    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.className = "amd-prov-key-input";
    input.placeholder = !requiresKey
      ? "Không cần khóa (tùy chọn)"
      : prov.hasKey
        ? `••••${prov.keyLast4} (nhập để thay)`
        : "Dán khóa API...";

    const eyeBtn = document.createElement("button");
    eyeBtn.type = "button";
    eyeBtn.className = "amd-prov-icon-btn";
    eyeBtn.title = "Hiện / Ẩn khóa đang nhập";
    eyeBtn.innerHTML = EYE_OPEN_SVG;
    eyeBtn.addEventListener("click", () => {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      eyeBtn.innerHTML = reveal ? EYE_OFF_SVG : EYE_OPEN_SVG;
    });

    const saveTestBtn = document.createElement("button");
    saveTestBtn.type = "button";
    saveTestBtn.className = "amd-prov-btn";
    saveTestBtn.textContent = "Kiểm tra";
    saveTestBtn.addEventListener("click", async () => {
      const val = input.value.trim();
      saveTestBtn.disabled = true;
      keyInlineFeedback.set(prov.instanceId, "Đang kiểm tra kết nối & tải mô hình...");
      refreshApiKeysCards();
      const res = val
        ? await reqProviders("setKey", { instanceId: prov.instanceId, key: val })
        : await reqProviders("testProvider", { instanceId: prov.instanceId });
      input.value = "";
      keyInlineFeedback.set(prov.instanceId, res?.test?.message || res?.message || (res?.ok ? "Kết nối thành công." : "Kiểm tra thất bại."));
      saveTestBtn.disabled = false;
      refreshApiKeysCards();
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveTestBtn.click();
      }
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "amd-prov-icon-btn";
    delBtn.title = "Xóa dòng nhà cung cấp & khóa API";
    delBtn.innerHTML = TRASH_SVG;
    delBtn.addEventListener("click", async () => {
      if (delBtn.disabled) return;
      delBtn.disabled = true;
      try {
        await reqProviders("removeInstance", { instanceId: prov.instanceId });
        keyInlineFeedback.delete(prov.instanceId);
        refreshApiKeysCards();
        consoleSectionHandle?.refresh();
      } finally {
        delBtn.disabled = false;
      }
    });

    box.append(input, eyeBtn, saveTestBtn, delBtn);
    row.append(left, box);
    card.append(row);
    wrap.append(card);
  }

  // Quick-add row for remaining Wave 1-3 presets + custom provider
  const unadded = QUICK_PRESETS.filter((p) => !configuredIds.has(p.id));
  if (unadded.length > 0) {
    const addCard = document.createElement("div");
    addCard.className = cardClass;
    const addRow = document.createElement("div");
    addRow.className = "py-2.5 px-4 flex flex-wrap items-center gap-2";
    const title = document.createElement("span");
    title.className = "text-xs text-muted-foreground mr-1";
    title.textContent = `Thêm nhanh nhà cung cấp (${unadded.length}):`;
    addRow.append(title);

    for (const preset of unadded) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "amd-prov-btn";
      chip.style.display = "inline-flex";
      chip.style.alignItems = "center";
      chip.style.gap = "5px";
      chip.append(createIconNode(getProviderIconSpec(preset.id, preset.id, preset.label), 13));
      const t = document.createElement("span");
      t.textContent = preset.label;
      chip.append(t);
      chip.addEventListener("click", async () => {
        await reqProviders("upsertInstance", {
          instanceId: preset.id,
          presetId: preset.id,
          label: preset.label,
          baseUrl: preset.baseUrl,
          enabled: true
        });
        refreshApiKeysCards();
      });
      addRow.append(chip);
    }

    const customBtn = document.createElement("button");
    customBtn.type = "button";
    customBtn.className = "amd-prov-btn";
    customBtn.textContent = "+ Tùy chỉnh";
    customBtn.addEventListener("click", async () => {
      await reqProviders("upsertInstance", {
        presetId: "custom",
        label: "Custom OpenAI-Compatible",
        baseUrl: "https://api.openai.com/v1",
        enabled: true
      });
      refreshApiKeysCards();
    });
    addRow.append(customBtn);
    addCard.append(addRow);
    wrap.append(addCard);
  }

  return wrap;
}

const LEGACY_GEMINI_API_KEY_SELECTOR =
  "[data-amd-native-groq-row], [data-amd-direct-external-row], [data-amd-usage-groq-section], [data-amd-settings-quota-group]";

function cleanupLegacyGeminiApiKeyDom(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll(LEGACY_GEMINI_API_KEY_SELECTOR).forEach((el) => el.remove());
}

function computeApiKeysSig(st) {
  return (
    (st.providers || [])
      .map((p) => `${p.instanceId}:${p.hasKey ? p.keyLast4 : ""}:${p.iconDataUri?.length || 0}:${keyInlineFeedback.get(p.instanceId) || ""}`)
      .join("|") + `|m${(st.externalModels || []).length}`
  );
}

function refreshApiKeysCards() {
  const res = selfCheck.checkSurface("apiKeysScreen", document);
  if (!res.ok || !res.present || !res.anchor?.anchorCard) return;
  const modal = res.anchor.modal;
  cleanupLegacyGeminiApiKeyDom(modal);
  const prev = modal.querySelector(`[${ATTR_API_WRAP}]`);
  if (prev) prev.remove();
  const built = buildApiKeysInjection(res.anchor.anchorCard);
  built.setAttribute("data-sig", computeApiKeysSig(gemini.status()));
  res.anchor.anchorCard.after(built);
}

function tryInjectApiKeysScreen() {
  const res = selfCheck.checkSurface("apiKeysScreen", document);
  if (!res.ok || !res.present || !res.anchor?.anchorCard) return;
  cleanupLegacyGeminiApiKeyDom(res.anchor.modal);
  const st = gemini.status();
  const sig = computeApiKeysSig(st);
  const existing = res.anchor.modal.querySelector(`[${ATTR_API_WRAP}]`);
  if (existing && existing.getAttribute("data-sig") === sig) return;
  if (existing) existing.remove();
  const built = buildApiKeysInjection(res.anchor.anchorCard);
  built.setAttribute("data-sig", sig);
  res.anchor.anchorCard.after(built);
}

// ── Surface 2: Model Picker + Dynamic Effort Popover ─────────────────────────

function activateModel(model, routerSlotEl, chosenEffort) {
  const eff = chosenEffort || getModelEffort(model.providerId, model.modelId, model.reasoningEfforts);
  if (model.supportsThinking) saveModelEffort(model.providerId, model.modelId, eff);
  lastActivatedExternalModel = {
    providerId: model.providerId,
    modelId: model.modelId,
    displayName: model.displayName,
    providerLabel: model.providerLabel,
    presetId: model.presetId,
    supportsThinking: Boolean(model.supportsThinking),
    reasoningEfforts: model.reasoningEfforts
  };
  const sid = detectActiveSessionId();
  void gemini.selectModel(model.providerId, model.modelId, model.supportsThinking ? eff : undefined, sid);

  // Trigger Antigravity's native selection on its exact slotted row (or dynamic M1550 router slot)
  const target = (model.nativeEl && model.nativeEl.isConnected ? model.nativeEl : null) || routerSlotEl;
  if (target && typeof target.click === "function") {
    target.click();
  }
  closeEffortPopoverImmediate();
  setTimeout(enhanceChatModelTrigger, 40);
  setTimeout(enhanceChatModelTrigger, 140);
  showSubtleNotice(`Đã chuyển sang ${model.displayName} · giữ nguyên phiên`);
}

function openEffortPopover(anchorRow, model, routerSlotEl, rowMetrics) {
  cancelCloseEffortPopover();
  if (activeEffortAnchor === anchorRow && activeEffortPopover && activeEffortPopover.isConnected) return;
  closeEffortPopoverImmediate();

  const rawEfforts = Array.isArray(model.reasoningEfforts) && model.reasoningEfforts.length > 0
    ? model.reasoningEfforts
    : ["low", "medium", "high"];
  const efforts = model.reasoningMandatory
    ? rawEfforts.filter((e) => e !== "none")
    : rawEfforts;
  if (efforts.length === 0) return;

  const current = getModelEffort(model.providerId, model.modelId, efforts);
  const pop = document.createElement("div");
  pop.id = EFFORT_POPOVER_ID;
  pop.className = "amd-prov-effort-popover";
  pop.setAttribute("role", "menu");
  // Mirror native Gemini/Model Picker solid opaque panel surface (NEVER transparent)
  if (rowMetrics?.fontFamily) pop.style.fontFamily = rowMetrics.fontFamily;
  pop.style.backgroundColor = rowMetrics?.popupBg || "#14161b";
  if (rowMetrics?.popupBorder) pop.style.border = rowMetrics.popupBorder;
  if (rowMetrics?.popupRadius) pop.style.borderRadius = rowMetrics.popupRadius;
  if (rowMetrics?.popupShadow) pop.style.boxShadow = rowMetrics.popupShadow;

  const title = document.createElement("div");
  title.className = "amd-prov-effort-title";
  const titleLabel = document.createElement("span");
  titleLabel.textContent = "Mức độ suy luận";
  const infoBtn = document.createElement("span");
  infoBtn.className = "amd-prov-effort-info-btn";
  infoBtn.setAttribute("aria-label", "Thông tin mức độ suy luận");
  infoBtn.innerHTML = INFO_ICON_SVG;
  infoBtn.addEventListener("pointerenter", () => showEffortTooltip(infoBtn, rowMetrics));
  infoBtn.addEventListener("pointerleave", closeEffortTooltipImmediate);
  title.append(titleLabel, infoBtn);
  pop.append(title);

  for (const level of efforts) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "amd-prov-effort-item";
    if (rowMetrics?.fontSize) item.style.fontSize = rowMetrics.fontSize;
    if (rowMetrics?.lineHeight) item.style.lineHeight = rowMetrics.lineHeight;
    if (rowMetrics?.textColor) item.style.color = rowMetrics.textColor;
    if (rowMetrics?.rowHeight) item.style.minHeight = `${Math.max(28, Math.min(36, rowMetrics.rowHeight))}px`;
    const span = document.createElement("span");
    span.setAttribute("translate", "no");
    span.textContent = EFFORT_LABELS[level] || level;
    item.append(span);
    if (level === current) {
      const chk = document.createElement("span");
      chk.style.display = "inline-flex";
      chk.style.alignItems = "center";
      chk.innerHTML = CHECK_SVG;
      item.append(chk);
    }
    item.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      activateModel(model, routerSlotEl, level);
    });
    pop.append(item);
  }

  pop.addEventListener("pointerenter", cancelCloseEffortPopover);
  pop.addEventListener("pointerleave", () => scheduleCloseEffortPopover(140));

  document.body.appendChild(pop);
  const rect = anchorRow.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  let left = rect.right + 6;
  if (left + popRect.width > window.innerWidth - 8) {
    left = Math.max(8, rect.left - popRect.width - 6);
  }
  const top = Math.max(8, Math.min(window.innerHeight - popRect.height - 8, rect.top - 4));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  anchorRow.setAttribute("data-open", "true");
  activeEffortAnchor = anchorRow;
  activeEffortPopover = pop;
}

function enhanceModelPickerPopups() {
  // Dọn sạch tuyệt đối nếu từng có dòng model bị chèn nhầm vào menu lệnh `/` hoặc `@`
  document
    .querySelectorAll(
      `[data-mention-menu] [${ATTR_PICKER_ROW}], [data-mention-menu] [${ATTR_PICKER_GROUP}]`
    )
    .forEach((n) => n.remove());

  const check = selfCheck.checkSurface("modelPicker", document);
  if (!check.ok || !check.present) {
    closeEffortPopoverImmediate();
    return;
  }

  const st = gemini.status();
  const models = Array.isArray(st.externalModels) ? st.externalModels : [];
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const byProvider = new Map();
  for (const m of models) {
    const arr = byProvider.get(m.providerId) || [];
    arr.push(m);
    byProvider.set(m.providerId, arr);
  }

  const selected = st.selectedExternalModel;
  const activeTrigger = detectActiveChatModelText(providers);

  for (const popup of check.popups) {
    if (
      popup.matches('[data-mention-menu], .amd-tw-popover, [data-amd-tw-ui]') ||
      popup.closest('[data-mention-menu], .amd-tw-popover, [data-amd-tw-ui]') ||
      popup.querySelector('[data-mention-menu], [data-teamswarm-option], .amd-ts-native-slash-opt')
    ) {
      continue;
    }
    // Hide Antigravity's raw injected external rows + M1550 router slot so we render clean rows with official icons
    let routerSlotEl = null;
    let firstHiddenExternalEl = null;
    let hasNativeCheck = false;
    const nativeExternalSlots = [];
    const allItems = popup.querySelectorAll('[role="menuitem"], [role="option"], button');
    for (const el of allItems) {
      if (el.hasAttribute(ATTR_PICKER_ROW) || el.hasAttribute(ATTR_PICKER_GROUP)) continue;
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (txt.includes("· Active")) {
        routerSlotEl = el;
        if (!firstHiddenExternalEl) firstHiddenExternalEl = el;
        el.setAttribute(ATTR_HIDDEN_NATIVE, "1");
        el.style.display = "none";
        continue;
      }
      let matchedExt = false;
      for (const p of providers) {
        if (txt.startsWith(`${p.label} ·`)) {
          if (!firstHiddenExternalEl) firstHiddenExternalEl = el;
          el.setAttribute(ATTR_HIDDEN_NATIVE, "1");
          el.style.display = "none";
          nativeExternalSlots.push({ el, txtLower: txt.toLowerCase() });
          matchedExt = true;
          break;
        }
      }
      if (!matchedExt && (txt.includes("Gemini") || txt.includes("Claude") || txt.includes("Orchestrator"))) {
        if (elementHasNativeCheckmark(el)) {
          hasNativeCheck = true;
        }
      }
    }

    const externalSelectedActive =
      !hasNativeCheck && (!activeTrigger || !activeTrigger.isNative);

    const sig =
      `${externalSelectedActive ? "ext1" : "ext0"}|${activeTrigger?.text || ""}|${selected?.providerId || ""}/${selected?.modelId || ""}/${selected?.reasoningEffort || ""}|` +
      models
        .map((m) => `${m.providerId}:${m.modelId}:${m.pinned ? 1 : 0}:${getModelEffort(m.providerId, m.modelId, m.reasoningEfforts)}`)
        .join(",");

    if (popup.getAttribute("data-amd-ai-picker-sig") === sig && popup.querySelector(`[${ATTR_PICKER_ROW}]`)) {
      continue;
    }

    popup.querySelectorAll(`[${ATTR_PICKER_ROW}], [${ATTR_PICKER_GROUP}]`).forEach((n) => n.remove());
    popup.setAttribute("data-amd-ai-picker-sig", sig);
    if (models.length === 0) continue;

    const metrics = inspectNativeModelRowMetrics(popup);
    const anchorEl = firstHiddenExternalEl || routerSlotEl;
    const insertParent = anchorEl?.parentElement || popup;
    const insertBeforeNode = anchorEl && anchorEl.parentElement === insertParent ? anchorEl : null;
    const showGroupHeaders = byProvider.size >= 2;

    const insertNode = (node) => {
      if (insertBeforeNode && insertBeforeNode.parentElement === insertParent) {
        insertParent.insertBefore(node, insertBeforeNode);
      } else {
        insertParent.appendChild(node);
      }
    };

    for (const [providerId, provModels] of byProvider.entries()) {
      const provMeta = providers.find((p) => p.instanceId === providerId);
      const label = provMeta?.label || provModels[0]?.providerLabel || providerId;
      const presetId = provMeta?.presetId || provModels[0]?.presetId || providerId;
      const iconSpec = getProviderIconSpec(providerId, presetId, label);

      if (showGroupHeaders) {
        const groupHdr = document.createElement("div");
        groupHdr.setAttribute(ATTR_PICKER_GROUP, providerId);
        groupHdr.className = "amd-prov-picker-group";
        groupHdr.append(createIconNode(iconSpec, 12));
        const gTxt = document.createElement("span");
        gTxt.textContent = label;
        groupHdr.append(gTxt);
        insertNode(groupHdr);
      }

      for (const model of provModels) {
        const nativeEl = findNativeSlotForModel(nativeExternalSlots, model, label);
        const enriched = { ...model, nativeEl };
        const nativeSlotChecked = nativeEl ? elementHasNativeCheckmark(nativeEl) : false;
        const modelKey = `${model.providerId}:${model.modelId}`;
        const cleanLower = cleanModelLabel(model.displayName, label).toLowerCase();
        const triggerMatchesModel = Boolean(
          activeTrigger &&
            activeTrigger.isExt &&
            (activeTrigger.modelKey === modelKey ||
              activeTrigger.text.toLowerCase().includes(String(model.displayName || "").toLowerCase()) ||
              activeTrigger.text.toLowerCase().includes(cleanLower) ||
              (activeTrigger.text.includes("· Active") &&
                selected &&
                selected.providerId === model.providerId &&
                selected.modelId === model.modelId))
        );
        const isChecked =
          externalSelectedActive &&
          (nativeSlotChecked ||
            triggerMatchesModel ||
            (!activeTrigger && Boolean(selected && selected.providerId === model.providerId && selected.modelId === model.modelId)));

        const row = document.createElement("button");
        row.type = "button";
        row.setAttribute("role", "menuitem");
        row.setAttribute(ATTR_PICKER_ROW, providerId);
        row.className = "amd-prov-picker-row";
        row.style.minHeight = `${metrics.rowHeight}px`;
        row.style.fontFamily = metrics.fontFamily;
        row.style.fontSize = metrics.fontSize;
        row.style.fontWeight = metrics.fontWeight;
        row.style.lineHeight = metrics.lineHeight;
        row.style.padding = `${metrics.paddingTop} ${metrics.paddingRight} ${metrics.paddingBottom} ${metrics.paddingLeft}`;

        const left = document.createElement("div");
        left.className = "amd-prov-picker-left";
        left.append(createIconNode(iconSpec, metrics.iconSize));

        const nameSpan = document.createElement("span");
        nameSpan.className = "amd-prov-picker-name";
        nameSpan.textContent = cleanModelLabel(model.displayName, label);
        left.append(nameSpan);

        if (model.supportsThinking) {
          const eff = getModelEffort(model.providerId, model.modelId, model.reasoningEfforts);
          const effEl = document.createElement("span");
          effEl.className = "amd-prov-picker-effort";
          effEl.textContent = EFFORT_LABELS[eff] || eff;
          left.append(effEl);
        }

        if (model.agentEligible === false) {
          const tag = document.createElement("span");
          tag.className = "amd-prov-picker-tag";
          tag.textContent = "Chỉ chat";
          left.append(tag);
        }

        row.append(left);

        const right = document.createElement("span");
        right.style.display = "inline-flex";
        right.style.alignItems = "center";
        if (isChecked) {
          right.innerHTML = CHECK_SVG;
        } else if (model.supportsThinking) {
          right.innerHTML = CHEVRON_RIGHT_SVG;
        }
        if (right.childNodes.length > 0) row.append(right);

        if (model.supportsThinking) {
          row.addEventListener("pointerenter", () => openEffortPopover(row, enriched, routerSlotEl, metrics));
          row.addEventListener("pointerleave", () => scheduleCloseEffortPopover(150));
        } else {
          row.addEventListener("pointerenter", closeEffortPopoverImmediate);
        }
        row.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          activateModel(enriched, routerSlotEl);
        });

        insertNode(row);
      }
    }
  }
}

// ── Surface 3: Chat Model Trigger Button (supports ANY provider) ─────────────

function getTriggerBaseText(btn) {
  let out = "";
  const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
  let tn;
  while ((tn = walker.nextNode())) {
    if (tn.parentElement?.hasAttribute(ATTR_TRIGGER_EFFORT)) continue;
    out += tn.nodeValue || "";
  }
  return out.replace(/\s+/g, " ").trim();
}

function findMatchedExternalModelForTrigger(text, providers, models, selected) {
  const lower = text.toLowerCase();
  if (lower.includes("· active")) {
    if (lastActivatedExternalModel) {
      const fromLast = models.find(
        (m) => m.providerId === lastActivatedExternalModel.providerId && m.modelId === lastActivatedExternalModel.modelId
      );
      if (fromLast) return fromLast;
    }
    if (selected) {
      const fromSel = models.find((m) => m.providerId === selected.providerId && m.modelId === selected.modelId);
      if (fromSel) return fromSel;
    }
  }
  // Match longest clean name / displayName first so GPT OSS 120B never collides with GPT OSS 20B
  const sorted = [...models].sort((a, b) => String(b.displayName || "").length - String(a.displayName || "").length);
  for (const m of sorted) {
    const prov = providers.find((p) => p.instanceId === m.providerId);
    const label = prov?.label || m.providerLabel || m.providerId;
    const disp = String(m.displayName || "").toLowerCase();
    const clean = cleanModelLabel(m.displayName, label).toLowerCase();
    if ((disp && lower === disp) || (disp && lower.startsWith(disp)) || (clean && lower === clean)) {
      return m;
    }
  }
  return null;
}

function enhanceChatModelTrigger() {
  const check = selfCheck.checkSurface("chatTrigger", document);
  if (!check.ok) return;

  const st = gemini.status();
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const models = Array.isArray(st.externalModels) ? st.externalModels : [];
  const selected = st.selectedExternalModel;

  // Remove stale icons/effort badges from buttons switched back to native Gemini/Claude
  document.querySelectorAll(`[${ATTR_TRIGGER_ICON}], [${ATTR_TRIGGER_EFFORT}]`).forEach((node) => {
    const btn = node.closest('button, [role="button"]');
    if (!btn) {
      node.remove();
      return;
    }
    const text = getTriggerBaseText(btn);
    const isNative =
      text.startsWith("Gemini ") || text.startsWith("Claude ") || text.startsWith("Orchestrator ");
    const hasNativeBrandSvg = Boolean(
      btn.querySelector("svg[class*='star'], svg path[fill*='url('], svg linearGradient")
    );
    const matchedModel = isNative ? null : findMatchedExternalModelForTrigger(text, providers, models, selected);
    const matchesAny =
      !isNative &&
      !hasNativeBrandSvg &&
      (Boolean(matchedModel) || providers.some((p) => text.startsWith(`${p.label} ·`)) || text.includes("· Active"));
    if (!matchesAny) {
      node.remove();
      btn.removeAttribute("data-amd-ai-trigger-model");
    }
  });

  const buttons = document.querySelectorAll('button, [role="button"]');
  for (const btn of buttons) {
    if (btn.hasAttribute(ATTR_PICKER_ROW) || btn.closest(`#${EFFORT_POPOVER_ID}`) || btn.closest(".settings-modal-container")) {
      continue;
    }
    const text = getTriggerBaseText(btn);
    if (!text || text.startsWith("Gemini ") || text.startsWith("Claude ") || text.startsWith("Orchestrator ")) {
      continue;
    }
    const rect = btn.getBoundingClientRect();
    if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 420) continue;

    const matchedModel = findMatchedExternalModelForTrigger(text, providers, models, selected);
    const matchedProv =
      (matchedModel ? providers.find((p) => p.instanceId === matchedModel.providerId) : null) ||
      providers.find((p) => text.startsWith(`${p.label} ·`)) ||
      (text.includes("· Active") && selected
        ? providers.find((p) => p.instanceId === selected.providerId)
        : null);
    if (!matchedProv) continue;

    // Rewrite raw `Groq · Active (...)` or `Groq · <Model>` text node cleanly to `<Model>`
    // matching native `[icon] Gemini 4 Neon High v` style
    const targetCleanName = matchedModel
      ? cleanModelLabel(matchedModel.displayName, matchedProv.label)
      : cleanModelLabel(text, matchedProv.label);
    if (targetCleanName && (text.includes("· Active") || text.startsWith(`${matchedProv.label} ·`))) {
      const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = walker.nextNode())) {
        if (tn.parentElement?.hasAttribute(ATTR_TRIGGER_EFFORT)) continue;
        const val = (tn.nodeValue || "").trim();
        if (val && (val.includes("· Active") || val.startsWith(`${matchedProv.label} ·`))) {
          tn.nodeValue = targetCleanName;
          break;
        }
      }
    }

    if (matchedModel) {
      btn.setAttribute("data-amd-ai-trigger-model", `${matchedModel.providerId}:${matchedModel.modelId}`);
    }

    let iconEl = btn.querySelector(`[${ATTR_TRIGGER_ICON}]`);
    if (!iconEl || iconEl.getAttribute(ATTR_TRIGGER_ICON) !== matchedProv.instanceId) {
      if (iconEl) iconEl.remove();
      iconEl = createIconNode(getProviderIconSpec(matchedProv.instanceId, matchedProv.presetId, matchedProv.label), 14);
      iconEl.setAttribute(ATTR_TRIGGER_ICON, matchedProv.instanceId);
      iconEl.style.marginRight = "5px";
      btn.insertBefore(iconEl, btn.firstChild);
    }

    let effortEl = btn.querySelector(`[${ATTR_TRIGGER_EFFORT}]`);
    if (matchedModel?.supportsThinking) {
      const eff = getModelEffort(matchedModel.providerId, matchedModel.modelId, matchedModel.reasoningEfforts);
      const effText = EFFORT_LABELS[eff] || eff;
      if (!effortEl) {
        effortEl = document.createElement("span");
        effortEl.setAttribute(ATTR_TRIGGER_EFFORT, "1");
        effortEl.setAttribute("translate", "no");
        effortEl.className = "amd-prov-trigger-effort";
        const svgs = btn.querySelectorAll("svg");
        const trailingChevron = svgs.length > 0 ? svgs[svgs.length - 1] : null;
        if (trailingChevron && trailingChevron.parentElement) {
          trailingChevron.parentElement.insertBefore(effortEl, trailingChevron);
        } else {
          btn.appendChild(effortEl);
        }
      }
      if (effortEl.textContent !== effText) {
        effortEl.textContent = effText;
      }
    } else if (effortEl) {
      effortEl.remove();
    }
  }
}

// ── Surface 4: Usage Popover & Settings -> Models Quota (Native SVG Rings + Provider Icons) ──

function createQuotaRingSvg(pct, sizePx = 18) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const sz = Math.max(14, Math.min(28, Math.round(Number(sizePx) || 18)));
  const r = 7;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const stroke = clamped <= 15 ? "#d96b6b" : clamped <= 40 ? "#d4a84f" : "#5fa86e";
  return `<svg width="${sz}" height="${sz}" viewBox="0 0 18 18" style="transform:rotate(-90deg);flex-shrink:0;display:block"><circle cx="9" cy="9" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.8"/><circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>`;
}

function resolveDisplayQuotas(st) {
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const models = Array.isArray(st.externalModels) ? st.externalModels : [];
  const rawQuotas = Array.isArray(st.providerQuotas) ? st.providerQuotas : [];
  const byId = new Map();
  for (const q of rawQuotas) {
    if (q && q.providerId) byId.set(q.providerId, q);
  }
  const activeProviderIds = new Set(models.map((m) => m.providerId));
  const out = [];
  for (const prov of providers) {
    if (!prov.enabled || !prov.hasKey) continue;
    if (!activeProviderIds.has(prov.instanceId) && !byId.has(prov.instanceId)) continue;
    const hit = byId.get(prov.instanceId);
    if (hit) {
      out.push(hit);
    } else {
      out.push({
        providerId: prov.instanceId,
        providerLabel: prov.label,
        rateLimitStyle: prov.presetId === "groq" ? "groq_day" : prov.presetId === "openrouter" ? "openrouter_key" : "openai_headers",
        requestsRemainingPct: 100,
        tokensRemainingPct: 100,
        todayRequests: 0,
        todayTokens: 0,
        updatedAtMs: Date.now()
      });
    }
  }
  for (const q of rawQuotas) {
    if (q && !out.some((item) => item.providerId === q.providerId)) {
      out.push(q);
    }
  }
  return out;
}

function getQuotaRowsForDisplay(quota, mode = "popover") {
  const style = quota.rateLimitStyle || "none";
  const rows = [];
  if (style === "groq_day") {
    const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
    const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;
    const dayDetail = quota.requestsLimit
      ? mode === "settings"
        ? `Còn ${quota.requestsRemaining ?? 0}/${quota.requestsLimit} lượt hôm nay${quota.requestsResetText ? `, làm mới sau ${quota.requestsResetText}` : ""}`
        : quota.requestsResetText
          ? `Đặt lại sau ${quota.requestsResetText}`
          : `${quota.requestsRemaining ?? 0}/${quota.requestsLimit} RPD`
      : `Đã dùng ${quota.todayRequests || 0} lượt · tự cập nhật sau lượt chat`;
    const minDetail = quota.tokensLimit
      ? mode === "settings"
        ? `Còn ${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)} token/phút${quota.tokensResetText ? `, làm mới sau ${quota.tokensResetText}` : ""}`
        : quota.tokensResetText
          ? `Đặt lại sau ${quota.tokensResetText}`
          : `${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)} TPM`
      : `Đã dùng ${formatCompactTokens(quota.todayTokens || 0)} tok hôm nay`;
    rows.push(
      { label: mode === "settings" ? "Hạn mức ngày còn lại (RPD)" : "Hạn mức ngày", sub: dayDetail, pct: reqPct },
      { label: mode === "settings" ? "Hạn mức phút còn lại (TPM)" : "Hạn mức phút", sub: minDetail, pct: tokPct }
    );
  } else if (style === "openai_headers") {
    const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
    const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;
    const reqDetail =
      quota.requestsLimit !== undefined
        ? `${quota.requestsRemaining ?? 0}/${quota.requestsLimit}${quota.requestsResetText ? ` · đặt lại: ${quota.requestsResetText}` : ""}`
        : `Đã dùng ${quota.todayRequests || 0} lượt hôm nay`;
    const tokDetail =
      quota.tokensLimit !== undefined
        ? `${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)}${quota.tokensResetText ? ` · đặt lại: ${quota.tokensResetText}` : ""}`
        : `Đã dùng ${formatCompactTokens(quota.todayTokens || 0)} tok hôm nay`;
    rows.push(
      { label: mode === "settings" ? "Hạn mức lượt gọi còn lại" : "Hạn mức lượt gọi", sub: reqDetail, pct: reqPct },
      { label: mode === "settings" ? "Hạn mức token còn lại" : "Hạn mức token", sub: tokDetail, pct: tokPct }
    );
  } else if (style === "openrouter_key") {
    const pct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
    const creditDetail =
      quota.creditLimit !== undefined
        ? `$${Number(quota.creditRemaining ?? 0).toFixed(4)} / $${Number(quota.creditLimit).toFixed(2)}${quota.creditResetText ? ` · đặt lại: ${quota.creditResetText}` : ""}`
        : `${quota.todayRequests || 0} lượt · ${formatCompactTokens(quota.todayTokens || 0)} tok hôm nay`;
    rows.push({
      label: mode === "settings" ? "Tín dụng OpenRouter còn lại" : "Tín dụng OpenRouter",
      sub: creditDetail,
      pct
    });
  } else {
    rows.push({
      label: "Mức sử dụng hôm nay",
      sub: `${quota.todayRequests || 0} lượt · ${formatCompactTokens(quota.todayTokens || 0)} token`,
      pct: 100
    });
  }
  return rows;
}

function measureTextContentRect(el) {
  if (!el || !el.firstChild) return el ? el.getBoundingClientRect() : null;
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();
    if (rect && rect.width > 0) return rect;
  } catch {}
  return el.getBoundingClientRect();
}

function inspectUsageNativeMetrics(popover) {
  const nodes = popover.querySelectorAll("div, span, h3, h4, p");
  let sampleTitle = null;
  let sampleRowLabel = null;
  let samplePctNode = null;
  let sampleResetNode = null;
  for (const n of nodes) {
    if (n.closest(`[${ATTR_USAGE_BLOCK}]`)) continue;
    if (n.children.length > 0) continue;
    const txt = (n.textContent || "").trim();
    if (
      txt === "Mô hình Claude và GPT" ||
      txt === "Mô hình Claude" ||
      txt === "Claude and GPT models" ||
      txt === "Claude models" ||
      txt === "Mô hình Gemini" ||
      txt === "Gemini models"
    ) {
      sampleTitle = n;
    } else if (
      txt === "Hạn mức tuần" ||
      txt === "Weekly limit" ||
      txt === "Hạn mức 5 giờ" ||
      txt === "5-hour limit"
    ) {
      sampleRowLabel = n;
    } else if (/^(?:Còn\s+\d+%|\d+%\s+left)$/i.test(txt)) {
      samplePctNode = n;
    } else if (/^(?:Đặt lại sau|Resets in)/i.test(txt)) {
      sampleResetNode = n;
    }
  }

  // Locate the ACTUAL scrollable container holding Gemini & Claude inside the usage popover
  // so external providers scroll smoothly in the SAME unified frame (NEVER stuck in a rigid footer).
  let scrollContainer = null;
  if (sampleTitle) {
    let walk = sampleTitle.parentElement;
    while (walk && walk !== popover) {
      const cs = window.getComputedStyle(walk);
      const oy = cs.overflowY;
      if (oy === "auto" || oy === "scroll" || oy === "overlay" || walk.scrollHeight > walk.clientHeight + 4) {
        scrollContainer = walk;
        break;
      }
      walk = walk.parentElement;
    }
  }
  const stopBoundary = scrollContainer || popover;

  let host = stopBoundary;
  let insertAfterNode = null;
  if (sampleTitle) {
    let sectionNode = sampleTitle.parentElement;
    while (sectionNode && sectionNode.parentElement) {
      const parent = sectionNode.parentElement;
      const parentText = parent.textContent || "";
      const hasBoth =
        (parentText.includes("Mô hình Gemini") || parentText.includes("Gemini models")) &&
        (parentText.includes("Mô hình Claude") || parentText.includes("Claude and GPT") || parentText.includes("Claude models"));
      if (hasBoth) {
        host = parent;
        insertAfterNode = sectionNode;
        break;
      }
      if (parent === stopBoundary) {
        host = parent;
        insertAfterNode = sectionNode;
        break;
      }
      sectionNode = parent;
    }
  }
  // Safety guarantee: never place host outside scrollContainer if a scrollContainer exists
  if (scrollContainer && host !== scrollContainer && !scrollContainer.contains(host)) {
    host = scrollContainer;
    insertAfterNode = null;
  }

  const hostRect = host.getBoundingClientRect();
  const hostCs = window.getComputedStyle(host);
  const hostContentLeft =
    hostRect.left + (parseFloat(hostCs.borderLeftWidth) || 0) + (parseFloat(hostCs.paddingLeft) || 0);
  const hostContentRight =
    hostRect.right - (parseFloat(hostCs.borderRightWidth) || 0) - (parseFloat(hostCs.paddingRight) || 0);
  const titleRect = sampleTitle ? measureTextContentRect(sampleTitle) : null;
  const rowRect = sampleRowLabel ? measureTextContentRect(sampleRowLabel) : null;
  const padLeft = Math.max(0, Math.round((titleRect ? titleRect.left : rowRect ? rowRect.left : hostContentLeft) - hostContentLeft));

  let sampleRingSvg = null;
  const allSvgs = Array.from(popover.querySelectorAll("svg")).filter((s) => !s.closest(`[${ATTR_USAGE_BLOCK}]`));
  for (let i = allSvgs.length - 1; i >= 0; i -= 1) {
    const sr = allSvgs[i].getBoundingClientRect();
    if (sr.width >= 10 && sr.width <= 24 && sr.height >= 10 && sr.height <= 24 && sr.right > hostRect.left + hostRect.width * 0.6) {
      sampleRingSvg = allSvgs[i];
      break;
    }
  }
  const ringRect = sampleRingSvg ? sampleRingSvg.getBoundingClientRect() : null;
  const padRight = ringRect ? Math.max(0, Math.round(hostContentRight - ringRect.right)) : padLeft;

  const titleCs = sampleTitle ? window.getComputedStyle(sampleTitle) : null;
  const labelCs = sampleRowLabel ? window.getComputedStyle(sampleRowLabel) : null;
  const pctCs = samplePctNode ? window.getComputedStyle(samplePctNode) : labelCs;
  const resetCs = sampleResetNode ? window.getComputedStyle(sampleResetNode) : null;

  return {
    host,
    insertAfterNode,
    padLeft,
    padRight,
    fontFamily: titleCs?.fontFamily || labelCs?.fontFamily || "inherit",
    titleFontSize: titleCs?.fontSize || "13px",
    titleFontWeight: titleCs?.fontWeight || "600",
    titleColor: titleCs?.color || "var(--foreground, inherit)",
    labelFontSize: labelCs?.fontSize || "12.5px",
    labelFontWeight: labelCs?.fontWeight || "400",
    labelColor: labelCs?.color || "var(--muted-foreground, inherit)",
    pctFontSize: pctCs?.fontSize || "12.5px",
    pctColor: pctCs?.color || "var(--foreground, inherit)",
    resetFontSize: resetCs?.fontSize || "11.5px",
    resetColor: resetCs?.color || "var(--muted-foreground, inherit)",
    ringSize: ringRect ? Math.max(14, Math.min(22, Math.round(ringRect.width))) : 18
  };
}

function buildUsageBlock(quota, providers, metrics) {
  const prov = providers.find((p) => p.instanceId === quota.providerId);
  const block = document.createElement("div");
  block.setAttribute(ATTR_USAGE_BLOCK, quota.providerId);
  block.className = "amd-prov-usage-section";

  const isPopover = Boolean(metrics);
  if (isPopover) {
    block.style.marginTop = "14px";
    block.style.paddingLeft = `${metrics.padLeft}px`;
    block.style.paddingRight = `${metrics.padRight}px`;
    block.style.paddingBottom = "4px";
    block.style.fontFamily = metrics.fontFamily;
  }

  const hdr = document.createElement("div");
  hdr.style.display = "flex";
  hdr.style.alignItems = "center";
  hdr.style.justifyContent = "space-between";
  hdr.style.gap = "8px";
  hdr.style.fontSize = isPopover ? metrics.titleFontSize : "13px";
  hdr.style.fontWeight = isPopover ? metrics.titleFontWeight : "600";
  hdr.style.color = isPopover ? metrics.titleColor : "var(--foreground, inherit)";

  const left = document.createElement("span");
  left.style.display = "inline-flex";
  left.style.alignItems = "center";
  left.style.gap = "6px";
  // In the native Usage Popover, keep heading plain text matching "Mô hình Gemini" & "Mô hình Claude" (no icon)
  if (!isPopover) {
    left.append(createIconNode(getProviderIconSpec(quota.providerId, prov?.presetId, quota.providerLabel), 14));
  }
  const lbl = document.createElement("span");
  lbl.textContent = `Mô hình ${quota.providerLabel}`;
  left.append(lbl);
  hdr.append(left);

  if (!isPopover) {
    const right = document.createElement("span");
    right.style.fontSize = "11.5px";
    right.style.fontWeight = "400";
    right.style.opacity = "0.75";
    right.textContent = `${quota.todayRequests || 0} lượt · ${formatCompactTokens(quota.todayTokens || 0)} tok hôm nay`;
    hdr.append(right);
  }
  block.append(hdr);

  const rows = getQuotaRowsForDisplay(quota, isPopover ? "popover" : "settings");
  for (const item of rows) {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.justifyContent = "space-between";
    row.style.gap = "12px";

    const lCol = document.createElement("div");
    lCol.style.display = "flex";
    lCol.style.flexDirection = "column";
    lCol.style.gap = "1px";
    lCol.style.minWidth = "0";

    const mainTxt = document.createElement("div");
    mainTxt.textContent = item.label;
    mainTxt.style.fontSize = isPopover ? metrics.labelFontSize : "12.5px";
    mainTxt.style.fontWeight = isPopover ? metrics.labelFontWeight : "500";
    mainTxt.style.color = isPopover ? metrics.labelColor : "var(--foreground, inherit)";
    lCol.append(mainTxt);

    if (item.sub) {
      const subTxt = document.createElement("div");
      subTxt.textContent = item.sub;
      subTxt.style.fontSize = isPopover ? metrics.resetFontSize : "11.5px";
      subTxt.style.color = isPopover ? metrics.resetColor : "var(--muted-foreground, inherit)";
      subTxt.style.opacity = isPopover ? "0.78" : "0.82";
      lCol.append(subTxt);
    }

    const rCol = document.createElement("div");
    rCol.style.display = "inline-flex";
    rCol.style.alignItems = "center";
    rCol.style.gap = "8px";
    rCol.style.flexShrink = "0";

    const pctTxt = document.createElement("span");
    pctTxt.textContent = `Còn ${Math.max(0, Math.min(100, Math.round(item.pct)))}%`;
    pctTxt.style.fontSize = isPopover ? metrics.pctFontSize : "12.5px";
    pctTxt.style.color = isPopover ? metrics.pctColor : "var(--foreground, inherit)";
    pctTxt.style.whiteSpace = "nowrap";

    const ringWrap = document.createElement("span");
    ringWrap.innerHTML = createQuotaRingSvg(item.pct, isPopover ? metrics.ringSize : 20);
    rCol.append(pctTxt, ringWrap);

    row.append(lCol, rCol);
    block.append(row);
  }

  return block;
}

function hasUsageCoreContent(text) {
  return (
    text.includes("Mô hình Gemini") ||
    text.includes("Gemini models") ||
    text.includes("Mô hình Claude") ||
    text.includes("Claude models") ||
    text.includes("Hạn mức tuần") ||
    text.includes("Weekly limit") ||
    text.includes("Hạn mức 5 giờ") ||
    text.includes("5-hour limit") ||
    text.includes("Mức sử dụng")
  );
}

function suppressUpsellInsideUsagePopover(popover) {
  if (!popover || popover.querySelector('[data-testid="model-selector-panel"]')) return;
  const cues = [
    "Nâng cấp lên AI Ultra",
    "Upgrade to AI Ultra",
    "Hạn mức cao hơn với AI",
    "Higher limits with AI",
    "Google AI Pro"
  ];
  const popoverText = popover.textContent || "";
  if (!cues.some((c) => popoverText.includes(c))) return;

  const nodes = popover.querySelectorAll("button, a, div, span, p");
  for (const node of nodes) {
    if (node.closest(`[${ATTR_USAGE_BLOCK}]`)) continue;
    const ownText = (node.textContent || "").trim();
    if (!ownText || ownText.length > 260) continue;
    const matchesCue =
      ownText.includes("Nâng cấp lên AI Ultra") ||
      ownText.includes("Upgrade to AI Ultra") ||
      ownText.includes("Hạn mức cao hơn với AI") ||
      ownText.includes("Higher limits with AI") ||
      ownText === "Google AI Pro";
    if (!matchesCue) continue;

    // Climb to the highest safe upsell block inside popover without EVER touching quota content
    let block = node;
    while (block.parentElement && block.parentElement !== popover) {
      const parent = block.parentElement;
      const pText = parent.textContent || "";
      if (hasUsageCoreContent(pText)) break;
      block = parent;
    }
    if (block === popover || hasUsageCoreContent(block.textContent || "")) continue;
    block.setAttribute(ATTR_USAGE_HIDE_UPSELL, "1");

    // Hide adjacent horizontal separator lines immediately above/below the upsell block
    for (const sibling of [block.previousElementSibling, block.nextElementSibling]) {
      if (!sibling || sibling === popover || sibling.hasAttribute(ATTR_USAGE_BLOCK)) continue;
      if (hasUsageCoreContent(sibling.textContent || "")) continue;
      const sibTxt = (sibling.textContent || "").trim();
      const sibRect = sibling.getBoundingClientRect();
      if (
        sibling.getAttribute("role") === "separator" ||
        sibling.tagName === "HR" ||
        (sibTxt === "" && sibRect.height <= 4)
      ) {
        sibling.setAttribute(ATTR_USAGE_HIDE_UPSELL, "1");
      }
    }
  }
}

function enhanceUsagePopovers() {
  const check = selfCheck.checkSurface("usagePopover", document);
  if (!check.ok || !check.present) return;

  const st = gemini.status();
  const quotas = resolveDisplayQuotas(st);
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const sig = quotas
    .map(
      (q) =>
        `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.creditRemaining ?? ""}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
    )
    .join("|");

  for (const pop of check.popovers) {
    cleanupLegacyGeminiApiKeyDom(pop);
    suppressUpsellInsideUsagePopover(pop);
    const existing = pop.querySelectorAll(`[${ATTR_USAGE_BLOCK}]`);
    if (pop.getAttribute("data-amd-ai-usage-sig") === sig && existing.length === quotas.length) {
      continue;
    }
    existing.forEach((n) => n.remove());
    pop.setAttribute("data-amd-ai-usage-sig", sig);
    if (quotas.length === 0) continue;

    const metrics = inspectUsageNativeMetrics(pop);
    let anchor = metrics.insertAfterNode;
    for (const q of quotas) {
      const block = buildUsageBlock(q, providers, metrics);
      if (anchor && anchor.parentElement === metrics.host) {
        metrics.host.insertBefore(block, anchor.nextSibling);
        anchor = block;
      } else {
        metrics.host.appendChild(block);
      }
    }
  }
}

function inspectSettingsQuotaMetrics(modal) {
  const rowLabels = Array.from(modal.querySelectorAll("div, span, p, h4, label")).filter((el) => {
    if (el.children.length > 0 || el.closest(`[${ATTR_SETTINGS_QUOTA}]`) || el.closest("[data-bettergravity-screen]")) {
      return false;
    }
    const t = (el.textContent || "").trim();
    return (
      t === "Hạn mức tuần còn lại" ||
      t === "Weekly limit remaining" ||
      t === "Hạn mức 5 giờ còn lại" ||
      t === "5-hour limit remaining"
    );
  });
  if (rowLabels.length === 0) return null;

  const lastLabel = rowLabels[rowLabels.length - 1];
  let cardEl = null;
  let cur = lastLabel.parentElement;
  while (cur && cur !== modal) {
    const txt = cur.textContent || "";
    const has5h = txt.includes("Hạn mức 5 giờ còn lại") || txt.includes("5-hour limit remaining");
    const hasWeek = txt.includes("Hạn mức tuần còn lại") || txt.includes("Weekly limit remaining");
    if (has5h && hasWeek && cur.getBoundingClientRect().width >= 260) {
      const cs = window.getComputedStyle(cur);
      if ((parseFloat(cs.borderTopWidth) || 0) > 0 || (parseFloat(cs.borderRadius) || 0) >= 6) {
        cardEl = cur;
        break;
      }
    }
    cur = cur.parentElement;
  }
  if (!cardEl) return null;

  let anchorSection = cardEl;
  while (anchorSection.parentElement && anchorSection.parentElement !== modal) {
    const parentText = anchorSection.parentElement.textContent || "";
    const bothGroups =
      (parentText.includes("Mô hình Gemini") || parentText.includes("Gemini models")) &&
      (parentText.includes("Mô hình Claude") || parentText.includes("Claude models"));
    if (bothGroups) break;
    anchorSection = anchorSection.parentElement;
  }

  let titleEl = null;
  for (const el of anchorSection.querySelectorAll("div, span, h3, h4, p, label")) {
    if (el.children.length > 0) continue;
    const t = (el.textContent || "").trim();
    if (
      t === "Mô hình Claude" ||
      t === "Mô hình Claude và GPT" ||
      t === "Claude models" ||
      t === "Mô hình Gemini" ||
      t === "Gemini models"
    ) {
      titleEl = el;
      break;
    }
  }

  let sampleRow = lastLabel.parentElement;
  while (sampleRow && sampleRow !== cardEl && sampleRow.parentElement !== cardEl) {
    const rect = sampleRow.getBoundingClientRect();
    if (rect.width >= cardEl.getBoundingClientRect().width * 0.85 && sampleRow.querySelector("svg")) {
      break;
    }
    sampleRow = sampleRow.parentElement;
  }

  let pctEl = null;
  let descEl = null;
  for (const el of (sampleRow || cardEl).querySelectorAll("span, div, p")) {
    if (el.children.length > 0 || el === lastLabel) continue;
    const t = (el.textContent || "").trim();
    if (/^\d+%$/.test(t)) pctEl = el;
    else if (t.length >= 12 && !t.includes("Hạn mức")) descEl = el;
  }

  let ringSvg = null;
  for (const s of cardEl.querySelectorAll("svg")) {
    const r = s.getBoundingClientRect();
    if (r.width >= 14 && r.width <= 30 && r.height >= 14 && r.height <= 30) {
      ringSvg = s;
      break;
    }
  }

  const cardCs = window.getComputedStyle(cardEl);
  const sectionCs = window.getComputedStyle(anchorSection);
  const titleCs = titleEl ? window.getComputedStyle(titleEl) : null;
  const labelCs = window.getComputedStyle(lastLabel);
  const descCs = descEl ? window.getComputedStyle(descEl) : null;
  const pctCs = pctEl ? window.getComputedStyle(pctEl) : null;
  const rowCs = sampleRow ? window.getComputedStyle(sampleRow) : null;
  const ringRect = ringSvg ? ringSvg.getBoundingClientRect() : null;

  let dividerColor = cardCs.borderColor || "rgba(255,255,255,0.1)";
  for (const child of cardEl.querySelectorAll("div")) {
    const cs = window.getComputedStyle(child);
    if (parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomColor) {
      dividerColor = cs.borderBottomColor;
      break;
    }
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor) {
      dividerColor = cs.borderTopColor;
      break;
    }
  }

  return {
    anchorSection,
    marginTop: parseFloat(sectionCs.marginTop) > 0 ? sectionCs.marginTop : "20px",
    fontFamily: labelCs.fontFamily || cardCs.fontFamily || "inherit",
    titleFontSize: titleCs?.fontSize || labelCs.fontSize,
    titleFontWeight: titleCs?.fontWeight || "500",
    titleLineHeight: titleCs?.lineHeight || "1.4",
    titleColor: titleCs?.color || labelCs.color,
    cardBorder: cardCs.border || `1px solid ${dividerColor}`,
    cardRadius: cardCs.borderRadius || "10px",
    cardBg: cardCs.backgroundColor || "transparent",
    dividerColor,
    rowPaddingTop: rowCs?.paddingTop && parseFloat(rowCs.paddingTop) > 0 ? rowCs.paddingTop : "12px",
    rowPaddingBottom: rowCs?.paddingBottom && parseFloat(rowCs.paddingBottom) > 0 ? rowCs.paddingBottom : "12px",
    rowPaddingLeft: rowCs?.paddingLeft && parseFloat(rowCs.paddingLeft) > 0 ? rowCs.paddingLeft : "16px",
    rowPaddingRight: rowCs?.paddingRight && parseFloat(rowCs.paddingRight) > 0 ? rowCs.paddingRight : "16px",
    labelFontSize: labelCs.fontSize,
    labelFontWeight: labelCs.fontWeight,
    labelLineHeight: labelCs.lineHeight,
    labelColor: labelCs.color,
    descFontSize: descCs?.fontSize || "12px",
    descFontWeight: descCs?.fontWeight || "400",
    descLineHeight: descCs?.lineHeight || "1.4",
    descColor: descCs?.color || "rgba(255,255,255,0.58)",
    pctFontSize: pctCs?.fontSize || labelCs.fontSize,
    pctFontWeight: pctCs?.fontWeight || "500",
    pctColor: pctCs?.color || labelCs.color,
    ringSize: ringRect ? Math.max(16, Math.min(26, Math.round(ringRect.width))) : 20
  };
}

function buildSettingsQuotaGroupBlock(quota, providers, metrics) {
  const prov = providers.find((p) => p.instanceId === quota.providerId);
  const group = document.createElement("div");
  group.setAttribute(ATTR_SETTINGS_QUOTA, quota.providerId);
  group.style.display = "flex";
  group.style.flexDirection = "column";
  group.style.gap = "8px";
  group.style.marginTop = metrics.marginTop;
  group.style.fontFamily = metrics.fontFamily;
  group.style.width = "100%";

  const header = document.createElement("div");
  header.style.display = "inline-flex";
  header.style.alignItems = "center";
  header.style.gap = "6px";
  header.style.fontSize = metrics.titleFontSize;
  header.style.fontWeight = metrics.titleFontWeight;
  header.style.lineHeight = metrics.titleLineHeight;
  header.style.color = metrics.titleColor;

  const titleSpan = document.createElement("span");
  titleSpan.textContent = `Mô hình ${quota.providerLabel}`;
  const infoSpan = document.createElement("span");
  infoSpan.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" style="opacity:0.65;display:block"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2V11.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="4.8" r="0.8" fill="currentColor"/></svg>`;
  infoSpan.style.display = "inline-flex";
  infoSpan.style.alignItems = "center";
  infoSpan.title = `Hạn mức thực tế được đồng bộ trực tiếp từ nhà cung cấp ${quota.providerLabel}.`;
  header.append(titleSpan, infoSpan);

  const card = document.createElement("div");
  card.style.border = metrics.cardBorder;
  card.style.borderRadius = metrics.cardRadius;
  card.style.backgroundColor = metrics.cardBg;
  card.style.overflow = "hidden";
  card.style.width = "100%";
  card.style.boxSizing = "border-box";

  const rows = getQuotaRowsForDisplay(quota, "settings");
  rows.forEach((item, idx) => {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.justifyContent = "space-between";
    row.style.gap = "16px";
    row.style.paddingTop = metrics.rowPaddingTop;
    row.style.paddingBottom = metrics.rowPaddingBottom;
    row.style.paddingLeft = metrics.rowPaddingLeft;
    row.style.paddingRight = metrics.rowPaddingRight;
    if (idx < rows.length - 1) {
      row.style.borderBottom = `1px solid ${metrics.dividerColor}`;
    }

    const leftCol = document.createElement("div");
    leftCol.style.display = "flex";
    leftCol.style.flexDirection = "column";
    leftCol.style.gap = "2px";
    leftCol.style.minWidth = "0";

    const lbl = document.createElement("div");
    lbl.textContent = item.label;
    lbl.style.fontSize = metrics.labelFontSize;
    lbl.style.fontWeight = metrics.labelFontWeight;
    lbl.style.lineHeight = metrics.labelLineHeight;
    lbl.style.color = metrics.labelColor;

    const desc = document.createElement("div");
    desc.textContent = item.sub || "";
    desc.style.fontSize = metrics.descFontSize;
    desc.style.fontWeight = metrics.descFontWeight;
    desc.style.lineHeight = metrics.descLineHeight;
    desc.style.color = metrics.descColor;
    leftCol.append(lbl, desc);

    const rightCol = document.createElement("div");
    rightCol.style.display = "inline-flex";
    rightCol.style.alignItems = "center";
    rightCol.style.gap = "10px";
    rightCol.style.flexShrink = "0";

    const pct = document.createElement("span");
    pct.textContent = `${Math.max(0, Math.min(100, Math.round(item.pct)))}%`;
    pct.style.fontSize = metrics.pctFontSize;
    pct.style.fontWeight = metrics.pctFontWeight;
    pct.style.color = metrics.pctColor;

    const ringWrap = document.createElement("span");
    ringWrap.innerHTML = createQuotaRingSvg(item.pct, metrics.ringSize);
    rightCol.append(pct, ringWrap);

    row.append(leftCol, rightCol);
    card.append(row);
  });

  group.append(header, card);
  return group;
}

function tryInjectIntoNativeSettingsModelsQuota() {
  const host = selfCheck.findSettingsModelsQuotaHost(document);
  if (!host?.modal) return;
  const modal = host.modal;
  cleanupLegacyGeminiApiKeyDom(modal);

  const st = gemini.status();
  const quotas = resolveDisplayQuotas(st);
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const existing = modal.querySelectorAll(`[${ATTR_SETTINGS_QUOTA}]`);

  if (quotas.length === 0) {
    existing.forEach((el) => el.remove());
    modal.removeAttribute("data-amd-ai-settings-quota-sig");
    return;
  }

  const sig = quotas
    .map(
      (q) =>
        `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.creditRemaining ?? ""}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
    )
    .join("|");
  if (modal.getAttribute("data-amd-ai-settings-quota-sig") === sig && existing.length === quotas.length) {
    return;
  }

  const metrics = inspectSettingsQuotaMetrics(modal);
  if (!metrics || !metrics.anchorSection || !metrics.anchorSection.parentElement) return;

  existing.forEach((el) => el.remove());
  modal.setAttribute("data-amd-ai-settings-quota-sig", sig);

  let anchor = metrics.anchorSection;
  for (const q of quotas) {
    const block = buildSettingsQuotaGroupBlock(q, providers, metrics);
    anchor.after(block);
    anchor = block;
  }
}

// ── Surface 6: Dedicated "Nhà cung cấp AI" Console + Groq-style Docs Center ──

let activeConsoleTab = "overview";
let modelSearchQuery = "";
let activeDocId = DOC_PAGES[0]?.id || "overview";
let activeCodeLang = "curl";
let auditCache = { audit: [], usage: [] };
let consoleSectionHandle = null;

function renderConsole(container) {
  const st = gemini.status();
  const providers = Array.isArray(st.providers) ? st.providers : [];
  const models = Array.isArray(st.externalModels) ? st.externalModels : [];
  const quotas = resolveDisplayQuotas(st);
  const activeProvidersCount = providers.filter((p) => p.enabled && p.hasKey).length;

  const root = document.createElement("div");
  root.className = "amd-prov-console";

  // Clean page header matching Antigravity's native Settings screens
  const pageHdr = document.createElement("div");
  pageHdr.className = "amd-prov-page-hdr";
  const titleCol = document.createElement("div");
  const titleEl = document.createElement("h1");
  titleEl.className = "amd-prov-page-title";
  titleEl.textContent = "Nhà cung cấp AI";
  const subEl = document.createElement("p");
  subEl.className = "amd-prov-page-sub";
  subEl.textContent = "Quản lý khóa API cá nhân (BYOK), mô hình, hạn mức sử dụng và tài liệu tích hợp trực tiếp trong Antigravity.";
  titleCol.append(titleEl, subEl);

  const summaryPills = document.createElement("div");
  summaryPills.className = "amd-prov-summary-pills";
  const pillActive = document.createElement("span");
  pillActive.className = "amd-prov-pill";
  pillActive.textContent = `${activeProvidersCount} hãng đang bật`;
  const pillModels = document.createElement("span");
  pillModels.className = "amd-prov-pill amd-prov-pill-muted";
  pillModels.textContent = `${models.length} mô hình`;
  const pillDpapi = document.createElement("span");
  pillDpapi.className = "amd-prov-pill amd-prov-pill-muted";
  pillDpapi.textContent = st.dpapiAvailable ? "DPAPI bảo vệ khóa" : "Chưa có DPAPI";
  summaryPills.append(pillActive, pillModels, pillDpapi);

  pageHdr.append(titleCol, summaryPills);
  root.append(pageHdr);

  const tabs = [
    { id: "overview", label: "Tổng quan" },
    { id: "keys", label: "Khóa API" },
    { id: "models", label: `Mô hình (${models.length})` },
    { id: "usage", label: "Giới hạn & Sử dụng" },
    { id: "logs", label: "Nhật ký" },
    { id: "docs", label: "Tài liệu" }
  ];

  const tabBar = document.createElement("div");
  tabBar.className = "amd-prov-tabs";
  for (const t of tabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "amd-prov-tab";
    btn.setAttribute("data-active", String(activeConsoleTab === t.id));
    btn.textContent = t.label;
    btn.addEventListener("click", () => {
      activeConsoleTab = t.id;
      if (t.id === "logs") {
        void reqProviders("getAuditTail", { limit: 80 }).then((res) => {
          if (res?.ok) auditCache = { audit: res.audit || [], usage: res.usage || [] };
          consoleSectionHandle?.refresh();
        });
      }
      consoleSectionHandle?.refresh();
    });
    tabBar.append(btn);
  }
  root.append(tabBar);

  if (activeConsoleTab === "overview") {
    const statusCard = document.createElement("div");
    statusCard.className = "amd-prov-card";
    statusCard.innerHTML = `
      <div class="amd-prov-row">
        <div class="amd-prov-card-title">Trạng thái bộ chuyển dịch Đa nhà cung cấp</div>
        <span class="amd-prov-pill">${st.phase === "routing" ? "Đang hoạt động" : st.phase}</span>
      </div>
      <div class="amd-prov-status-line">${st.message || "Chưa kích hoạt nhà cung cấp nào."}</div>
      <div class="amd-prov-divider"></div>
      <div class="amd-prov-status-line">
        Bảo vệ khóa DPAPI: <strong>${st.dpapiAvailable ? "Đang bật (electron.safeStorage)" : "Không khả dụng — lưu có cảnh báo"}</strong>
        · Đã dịch: <strong>${st.counts?.translated || 0}</strong>
        · Chuyển tiếp gốc: <strong>${st.counts?.passedThrough || 0}</strong>
        · Lỗi: <strong>${st.counts?.failed || 0}</strong>
      </div>
    `;
    root.append(statusCard);

    const contCard = document.createElement("div");
    contCard.className = "amd-prov-card";
    const contTitle = document.createElement("div");
    contTitle.className = "amd-prov-card-title";
    contTitle.textContent = "Giữ nguyên phiên khi đổi model";
    contCard.append(contTitle);

    const cont = st.continuity || { geminiSignatureBridge: true, geminiFallbackTextify: false, maxRecentTurns: 6 };
    const ledger = st.ledgerStats || { entries: 0, sizeBytes: 0 };

    const makeToggleRow = (labelText, descText, checked, onChange) => {
      const r = document.createElement("label");
      r.className = "amd-prov-row";
      r.style.cursor = "pointer";
      r.style.alignItems = "flex-start";
      const left = document.createElement("div");
      left.style.flex = "1";
      left.style.minWidth = "0";
      left.innerHTML = `<div style="font-size:13px;font-weight:500">${labelText}</div><div class="amd-prov-status-line">${descText}</div>`;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = checked;
      cb.style.marginTop = "3px";
      cb.addEventListener("change", () => onChange(cb.checked));
      r.append(left, cb);
      return r;
    };

    contCard.append(
      makeToggleRow(
        "Cầu nối thoughtSignature khi đổi sang Gemini gốc",
        "Chỉ gắn skip_thought_signature_validator lên lượt tool từ model ngoài (call_amd_*); giữ nguyên từng byte cho phiên Gemini/Claude thuần.",
        cont.geminiSignatureBridge,
        (v) => void reqProviders("setContinuity", { geminiSignatureBridge: v })
      ),
      makeToggleRow(
        "Phương án B: Văn bản hóa lượt tool ngoài gửi tới Gemini",
        "Chỉ cần bật nếu máy chủ Cloud Code từ chối validator (hệ thống cũng tự kích hoạt khi gặp HTTP 400).",
        cont.geminiFallbackTextify,
        (v) => void reqProviders("setContinuity", { geminiFallbackTextify: v })
      )
    );

    const ledgerDiv = document.createElement("div");
    ledgerDiv.className = "amd-prov-divider";
    contCard.append(ledgerDiv);

    const ledgerRow = document.createElement("div");
    ledgerRow.className = "amd-prov-row";
    const ledgerInfo = document.createElement("div");
    ledgerInfo.className = "amd-prov-status-line";
    ledgerInfo.textContent = `ReasoningLedger (TTL 7 ngày, tối đa 50 MB): ${ledger.entries} bản ghi · ${(ledger.sizeBytes / 1024).toFixed(1)} KB`;
    const clearLedgerBtn = document.createElement("button");
    clearLedgerBtn.type = "button";
    clearLedgerBtn.className = "amd-prov-btn amd-prov-btn-sm";
    clearLedgerBtn.textContent = "Xóa Ledger phiên";
    clearLedgerBtn.addEventListener("click", async () => {
      await reqProviders("clearLedger");
      showSubtleNotice("Đã xóa ReasoningLedger.");
      consoleSectionHandle?.refresh();
    });
    ledgerRow.append(ledgerInfo, clearLedgerBtn);
    contCard.append(ledgerRow);
    root.append(contCard);
  } else if (activeConsoleTab === "keys") {
    // Quick add presets & custom provider form
    const addCard = document.createElement("div");
    addCard.className = "amd-prov-card";
    const addHead = document.createElement("div");
    addHead.className = "amd-prov-row";
    const addTitle = document.createElement("div");
    addTitle.className = "amd-prov-card-title";
    addTitle.style.marginBottom = "0";
    addTitle.textContent = `Thêm nhà cung cấp (${QUICK_PRESETS.length} preset đã kiểm chứng)`;
    const waveTabs = document.createElement("div");
    waveTabs.style.display = "flex";
    waveTabs.style.gap = "4px";
    waveTabs.style.flexWrap = "wrap";
    for (const [wVal, wLabel] of [
      [0, "Tất cả"],
      [1, "Đợt 1 (7)"],
      [2, "Đợt 2 (13)"],
      [3, "Đợt 3 (4)"]
    ]) {
      const wb = document.createElement("button");
      wb.type = "button";
      wb.className = "amd-prov-tab";
      wb.setAttribute("data-active", String(activePresetWaveFilter === wVal));
      wb.textContent = wLabel;
      wb.addEventListener("click", () => {
        activePresetWaveFilter = wVal;
        consoleSectionHandle?.refresh();
      });
      waveTabs.append(wb);
    }
    addHead.append(addTitle, waveTabs);
    addCard.append(addHead);

    const presetRow = document.createElement("div");
    presetRow.className = "amd-prov-row";
    presetRow.style.justifyContent = "flex-start";
    const existingIds = new Set(providers.map((p) => p.instanceId));
    for (const preset of QUICK_PRESETS) {
      if (existingIds.has(preset.id)) continue;
      if (activePresetWaveFilter !== 0 && preset.wave !== activePresetWaveFilter) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "amd-prov-btn amd-prov-btn-sm";
      b.title = `Đợt ${preset.wave} · ${preset.baseUrl}`;
      b.append(createIconNode(getProviderIconSpec(preset.id, preset.id, preset.label), 14));
      b.append(document.createTextNode(`+ ${preset.label}`));
      b.addEventListener("click", async () => {
        const res = await reqProviders("upsertInstance", {
          instanceId: preset.id,
          presetId: preset.id,
          label: preset.label,
          baseUrl: preset.baseUrl,
          enabled: true
        });
        if (res?.warning) showSubtleNotice(res.warning);
        consoleSectionHandle?.refresh();
      });
      presetRow.append(b);
    }

    const createBorderedTextInput = (placeholder, initialValue = "") => {
      const box = document.createElement("div");
      box.className = "amd-prov-input-box";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.className = "amd-prov-input-box-field";
      inp.placeholder = placeholder;
      if (initialValue) inp.value = initialValue;
      box.append(inp);
      return { box, input: inp };
    };

    const customForm = document.createElement("div");
    customForm.className = "amd-prov-custom-grid";
    const { box: cLabelBox, input: cLabel } = createBorderedTextInput("Tên nhà cung cấp tùy chỉnh");
    const { box: cUrlBox, input: cUrl } = createBorderedTextInput("Base URL (vd: https://api.example.com/v1)");
    const cAdd = document.createElement("button");
    cAdd.type = "button";
    cAdd.className = "amd-prov-btn";
    cAdd.textContent = "+ Thêm tùy chỉnh";
    cAdd.addEventListener("click", async () => {
      if (!cUrl.value.trim()) return;
      const res = await reqProviders("upsertInstance", {
        presetId: "custom",
        label: cLabel.value.trim() || "Custom AI",
        baseUrl: cUrl.value.trim(),
        enabled: true
      });
      if (res?.warning) showSubtleNotice(res.warning);
      cLabel.value = "";
      cUrl.value = "";
      consoleSectionHandle?.refresh();
    });
    customForm.append(cLabelBox, cUrlBox, cAdd);
    if (presetRow.childNodes.length > 0) addCard.append(presetRow);
    addCard.append(customForm);
    root.append(addCard);

    for (const prov of providers) {
      const card = document.createElement("div");
      card.className = "amd-prov-card";

      const head = document.createElement("div");
      head.className = "amd-prov-provider-head";

      const left = document.createElement("div");
      left.style.display = "flex";
      left.style.alignItems = "center";
      left.style.gap = "10px";
      left.style.minWidth = "0";
      left.append(createIconNode(getProviderIconSpec(prov.instanceId, prov.presetId, prov.label), 22));

      const presetMeta = PRESET_BY_ID.get(prov.presetId);
      const requiresKey = prov.requiresKey !== false && presetMeta?.auth?.style !== "none";
      const supportsResponses = presetMeta?.quirks?.supportsResponsesApi === true;
      const isChatOnlyPreset = presetMeta?.agentReady === false;

      const info = document.createElement("div");
      info.style.minWidth = "0";
      const provModelsCount = models.filter((m) => m.providerId === prov.instanceId).length;
      const waveTag = presetMeta?.wave ? `<span class="amd-prov-badge">Đợt ${presetMeta.wave}</span>` : "";
      const chatOnlyTag = isChatOnlyPreset ? `<span class="amd-prov-badge">Chỉ chat</span>` : "";
      const apiModeTag = supportsResponses && prov.apiMode === "responses" ? `<span class="amd-prov-badge">Responses API</span>` : "";
      info.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span style="font-weight:600;font-size:13.5px">${prov.label}</span><span class="amd-prov-badge">${prov.presetId}</span>${waveTag}${chatOnlyTag}${apiModeTag}</div><div class="amd-prov-status-line" style="word-break:break-all">${prov.baseUrl}</div>`;
      left.append(info);

      const statusBadge = document.createElement("span");
      statusBadge.className = prov.hasKey || !requiresKey ? "amd-prov-pill" : "amd-prov-pill amd-prov-pill-muted";
      statusBadge.textContent = !requiresKey
        ? `Cục bộ · Không cần khóa · ${provModelsCount} mô hình`
        : prov.hasKey
          ? `••••${prov.keyLast4} · ${prov.keyEncrypted ? "DPAPI" : "Plain"} · ${provModelsCount} mô hình`
          : "Chưa có khóa";
      head.append(left, statusBadge);

      const controls = document.createElement("div");
      controls.className = "amd-prov-provider-controls";

      // Stable bordered key input container (NO color change on focus)
      const keyWrap = document.createElement("div");
      keyWrap.className = "amd-prov-provider-key-wrap";
      const keyBox = document.createElement("div");
      keyBox.className = "amd-prov-key-input-box";

      const keyInput = document.createElement("input");
      keyInput.type = "password";
      keyInput.autocomplete = "off";
      keyInput.spellcheck = false;
      keyInput.className = "amd-prov-key-input";
      keyInput.placeholder = !requiresKey
        ? "Không cần khóa (tùy chọn)"
        : prov.hasKey
          ? `••••${prov.keyLast4} (nhập để thay)`
          : "Dán khóa API...";

      const eyeBtn = document.createElement("button");
      eyeBtn.type = "button";
      eyeBtn.className = "amd-prov-icon-btn";
      eyeBtn.title = "Hiện / Ẩn khóa đang nhập";
      eyeBtn.innerHTML = EYE_OPEN_SVG;
      eyeBtn.addEventListener("click", () => {
        const reveal = keyInput.type === "password";
        keyInput.type = reveal ? "text" : "password";
        eyeBtn.innerHTML = reveal ? EYE_OFF_SVG : EYE_OPEN_SVG;
      });

      keyBox.append(keyInput, eyeBtn);
      keyWrap.append(keyBox);

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "amd-prov-btn";
      saveBtn.textContent = requiresKey ? "Lưu & Kiểm tra" : "Kết nối & Tải mô hình";
      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = "Đang kiểm tra…";
        const val = keyInput.value.trim();
        const res = val
          ? await reqProviders("setKey", { instanceId: prov.instanceId, key: val })
          : await reqProviders("testProvider", { instanceId: prov.instanceId });
        keyInput.value = "";
        showSubtleNotice(res?.test?.message || res?.message || "Đã cập nhật.");
        saveBtn.disabled = false;
        saveBtn.textContent = requiresKey ? "Lưu & Kiểm tra" : "Kết nối & Tải mô hình";
        consoleSectionHandle?.refresh();
      });

      keyInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveBtn.click();
        }
      });

      const iconUpload = document.createElement("input");
      iconUpload.type = "file";
      iconUpload.accept = "image/png,image/svg+xml,image/x-icon,.ico";
      iconUpload.style.display = "none";
      iconUpload.addEventListener("change", () => {
        const file = iconUpload.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const res = await reqProviders("setCustomIcon", {
            instanceId: prov.instanceId,
            mode: "custom",
            dataUri: String(reader.result || "")
          });
          if (!res?.ok) showSubtleNotice(res?.message || "Không thể đổi icon.");
          consoleSectionHandle?.refresh();
        };
        reader.readAsDataURL(file);
      });

      const changeIconBtn = document.createElement("button");
      changeIconBtn.type = "button";
      changeIconBtn.className = "amd-prov-btn amd-prov-btn-sm";
      changeIconBtn.textContent = "Đổi icon…";
      changeIconBtn.addEventListener("click", () => iconUpload.click());

      const monoBtn = document.createElement("button");
      monoBtn.type = "button";
      monoBtn.className = "amd-prov-btn amd-prov-btn-sm";
      monoBtn.textContent = prov.iconMode === "monogram" ? "Dùng logo" : "Dùng chữ cái";
      monoBtn.addEventListener("click", async () => {
        await reqProviders("setCustomIcon", {
          instanceId: prov.instanceId,
          mode: prov.iconMode === "monogram" ? "auto" : "monogram"
        });
        consoleSectionHandle?.refresh();
      });

      controls.append(keyWrap, saveBtn, iconUpload, changeIconBtn, monoBtn);
      if (supportsResponses) {
        const modeBtn = document.createElement("button");
        modeBtn.type = "button";
        modeBtn.className = "amd-prov-btn amd-prov-btn-sm";
        const isResp = prov.apiMode === "responses";
        modeBtn.textContent = isResp ? "API: Responses" : "API: Chat Completions";
        modeBtn.title = "Chuyển đổi giữa Chat Completions (/chat/completions) và Responses API (/responses)";
        modeBtn.addEventListener("click", async () => {
          const nextMode = isResp ? "chat_completions" : "responses";
          await reqProviders("upsertInstance", {
            instanceId: prov.instanceId,
            presetId: prov.presetId,
            apiMode: nextMode
          });
          showSubtleNotice(`Đã chuyển ${prov.label} sang chế độ ${nextMode === "responses" ? "Responses API" : "Chat Completions"}.`);
          consoleSectionHandle?.refresh();
        });
        controls.append(modeBtn);
      }
      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "amd-prov-btn amd-prov-btn-sm";
      rmBtn.textContent = "Gỡ";
      rmBtn.addEventListener("click", async () => {
        await reqProviders("removeInstance", { instanceId: prov.instanceId });
        consoleSectionHandle?.refresh();
      });
      controls.append(rmBtn);

      card.append(head, controls);

      // Region selector (Qwen, Z.ai, Together, Moonshot, MiniMax, Azure) + editable Base URL row
      const hasRegions = Array.isArray(presetMeta?.regions) && presetMeta.regions.length > 0;
      const needsEditableUrl = hasRegions || prov.presetId === "custom" || prov.presetId === "azure_openai" || prov.presetId === "ollama" || prov.presetId === "lmstudio" || prov.presetId === "amdplus_gateway" || prov.presetId === "qwen";
      if (hasRegions) {
        const regRow = document.createElement("div");
        regRow.className = "amd-prov-row";
        regRow.style.justifyContent = "flex-start";
        regRow.style.gap = "6px";
        const regLbl = document.createElement("span");
        regLbl.className = "amd-prov-status-line";
        regLbl.textContent = "Vùng:";
        regRow.append(regLbl);
        for (const reg of presetMeta.regions) {
          const rb = document.createElement("button");
          rb.type = "button";
          rb.className = "amd-prov-tab";
          const isCur = prov.region === reg.id || (!prov.region && prov.baseUrl === reg.baseUrl);
          rb.setAttribute("data-active", String(isCur));
          rb.textContent = reg.label;
          rb.addEventListener("click", async () => {
            const res = await reqProviders("upsertInstance", {
              instanceId: prov.instanceId,
              presetId: prov.presetId,
              region: reg.id,
              baseUrl: reg.baseUrl
            });
            showSubtleNotice(res?.warning || `Đã đổi vùng ${prov.label} sang ${reg.label}.`);
            consoleSectionHandle?.refresh();
          });
          regRow.append(rb);
        }
        card.append(regRow);
      }
      if (needsEditableUrl) {
        const urlRow = document.createElement("div");
        urlRow.className = "amd-prov-row";
        urlRow.style.gap = "6px";
        const { box: uBox, input: uInput } = createBorderedTextInput("Base URL...", prov.baseUrl);
        uBox.style.flex = "1";
        uBox.style.minWidth = "220px";
        const uSave = document.createElement("button");
        uSave.type = "button";
        uSave.className = "amd-prov-btn amd-prov-btn-sm";
        uSave.textContent = "Lưu Base URL";
        uSave.addEventListener("click", async () => {
          const nextUrl = uInput.value.trim();
          if (!nextUrl) return;
          const res = await reqProviders("upsertInstance", {
            instanceId: prov.instanceId,
            presetId: prov.presetId,
            baseUrl: nextUrl
          });
          showSubtleNotice(res?.warning || `Đã cập nhật Base URL cho ${prov.label}.`);
          consoleSectionHandle?.refresh();
        });
        urlRow.append(uBox, uSave);
        card.append(urlRow);
      }
      if (prov.warning) {
        const w = document.createElement("div");
        w.className = "amd-prov-status-line";
        w.textContent = `⚠ ${prov.warning}`;
        card.append(w);
      }
      root.append(card);
    }
  } else if (activeConsoleTab === "models") {
    const bar = document.createElement("div");
    bar.className = "amd-prov-row";
    const searchBox = document.createElement("div");
    searchBox.className = "amd-prov-input-box";
    searchBox.style.flex = "1";
    searchBox.style.minWidth = "200px";
    searchBox.style.width = "auto";
    const search = document.createElement("input");
    search.type = "text";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.className = "amd-prov-input-box-field";
    search.placeholder = "Tìm model theo tên hoặc nhà cung cấp...";
    search.value = modelSearchQuery;
    searchBox.append(search);

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "amd-prov-btn";
    refreshBtn.textContent = "Tải lại danh sách";
    refreshBtn.addEventListener("click", async () => {
      refreshBtn.disabled = true;
      await gemini.refreshModels(true);
      refreshBtn.disabled = false;
      consoleSectionHandle?.refresh();
    });
    bar.append(searchBox, refreshBtn);
    root.append(bar);

    const tableWrap = document.createElement("div");
    tableWrap.className = "amd-prov-table-wrap";
    const table = document.createElement("table");
    table.className = "amd-prov-table";
    table.innerHTML = "<thead><tr><th>Model</th><th>Context</th><th>Khả năng</th><th>Thao tác</th></tr></thead>";
    const tbody = document.createElement("tbody");

    const populateModelRows = (queryText) => {
      tbody.replaceChildren();
      const q = String(queryText || "").trim().toLowerCase();
      const filtered = q
        ? models.filter((m) => `${m.providerLabel} ${m.modelId} ${m.displayName}`.toLowerCase().includes(q))
        : models;

      if (filtered.length === 0) {
        const emptyTr = document.createElement("tr");
        const emptyTd = document.createElement("td");
        emptyTd.colSpan = 4;
        emptyTd.className = "amd-prov-status-line";
        emptyTd.style.padding = "16px";
        emptyTd.textContent = q ? "Không tìm thấy mô hình phù hợp." : "Chưa có mô hình nào từ nhà cung cấp ngoài.";
        emptyTr.append(emptyTd);
        tbody.append(emptyTr);
        return;
      }

      for (const m of filtered.slice(0, 120)) {
        const tr = document.createElement("tr");
        const tdName = document.createElement("td");
        const nameCell = document.createElement("div");
        nameCell.style.display = "flex";
        nameCell.style.alignItems = "center";
        nameCell.style.gap = "8px";
        nameCell.append(createIconNode(getProviderIconSpec(m.providerId, m.presetId, m.providerLabel), 15));
        const nameWrap = document.createElement("div");
        nameWrap.innerHTML = `<div style="font-weight:500">${m.displayName}</div><div class="amd-prov-status-line">${m.modelId}${m.slotAssigned === false ? " · Router M1550" : ""}</div>`;
        nameCell.append(nameWrap);
        tdName.append(nameCell);

        const tdCtx = document.createElement("td");
        tdCtx.style.whiteSpace = "nowrap";
        tdCtx.textContent = `${Math.round((m.maxTokens || 0) / 1024)}K`;

        const tdCaps = document.createElement("td");
        const badgeWrap = document.createElement("div");
        badgeWrap.className = "amd-prov-badges";
        const badges = [];
        if (m.supportsTools !== false) badges.push("Tools");
        else badges.push("Chỉ chat");
        if (m.supportsImages) badges.push("Vision");
        if (m.supportsThinking) badges.push("Thinking");
        if (m.heuristicOnly) badges.push("Chưa kiểm tra");
        for (const b of badges) {
          const span = document.createElement("span");
          span.className = "amd-prov-badge";
          span.textContent = b;
          badgeWrap.append(span);
        }
        tdCaps.append(badgeWrap);

        const tdAct = document.createElement("td");
        const actWrap = document.createElement("div");
        actWrap.style.display = "flex";
        actWrap.style.gap = "6px";
        actWrap.style.whiteSpace = "nowrap";
        const pinBtn = document.createElement("button");
        pinBtn.type = "button";
        pinBtn.className = "amd-prov-btn amd-prov-btn-sm";
        pinBtn.textContent = m.pinned ? "Bỏ ghim" : "Ghim";
        pinBtn.addEventListener("click", async () => {
          await reqProviders("pinModel", { instanceId: m.providerId, modelId: m.modelId, pinned: !m.pinned });
          consoleSectionHandle?.refresh();
        });

        const probeBtn = document.createElement("button");
        probeBtn.type = "button";
        probeBtn.className = "amd-prov-btn amd-prov-btn-sm";
        probeBtn.textContent = "Kiểm tra sâu";
        probeBtn.addEventListener("click", async () => {
          probeBtn.disabled = true;
          probeBtn.textContent = "Đang đo...";
          const res = await reqProviders("deepProbe", { instanceId: m.providerId, modelId: m.modelId });
          showSubtleNotice(res?.rateLimited ? "Đã dừng kiểm tra sâu do giới hạn 429." : `Đã kiểm tra sâu ${m.modelId}.`);
          probeBtn.disabled = false;
          consoleSectionHandle?.refresh();
        });
        actWrap.append(pinBtn, probeBtn);
        tdAct.append(actWrap);

        tr.append(tdName, tdCtx, tdCaps, tdAct);
        tbody.append(tr);
      }
    };

    // Update only tbody on input so the search field NEVER loses focus while typing
    search.addEventListener("input", () => {
      modelSearchQuery = search.value;
      populateModelRows(modelSearchQuery);
    });

    populateModelRows(modelSearchQuery);
    table.append(tbody);
    tableWrap.append(table);
    root.append(tableWrap);
  } else if (activeConsoleTab === "usage") {
    if (quotas.length === 0) {
      const empty = document.createElement("div");
      empty.className = "amd-prov-card";
      empty.innerHTML = `<div class="amd-prov-status-line">Chưa có dữ liệu hạn mức từ nhà cung cấp ngoài nào. Hãy nhập khóa API ở tab <strong>Khóa API</strong> để bắt đầu theo dõi.</div>`;
      root.append(empty);
    } else {
      for (const q of quotas) {
        const card = document.createElement("div");
        card.className = "amd-prov-card";
        card.append(buildUsageBlock(q, providers, null));
        root.append(card);
      }
    }
  } else if (activeConsoleTab === "logs") {
    const logBar = document.createElement("div");
    logBar.className = "amd-prov-row";
    const logTitle = document.createElement("div");
    logTitle.className = "amd-prov-status-line";
    logTitle.textContent = "Hiển thị tối đa 60 lượt gọi gần nhất (chỉ lưu siêu dữ liệu, không lưu nội dung prompt).";
    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "amd-prov-btn amd-prov-btn-sm";
    refreshBtn.textContent = "Làm mới nhật ký";
    refreshBtn.addEventListener("click", async () => {
      const res = await reqProviders("getAuditTail", { limit: 80 });
      if (res?.ok) auditCache = { audit: res.audit || [], usage: res.usage || [] };
      consoleSectionHandle?.refresh();
    });
    logBar.append(logTitle, refreshBtn);
    root.append(logBar);

    const tableWrap = document.createElement("div");
    tableWrap.className = "amd-prov-table-wrap";
    const table = document.createElement("table");
    table.className = "amd-prov-table";
    table.innerHTML = "<thead><tr><th>Thời gian</th><th>Model</th><th>Tokens</th><th>Độ trễ</th><th>Mã</th></tr></thead>";
    const tbody = document.createElement("tbody");
    const logRows = (auditCache.usage || []).slice(0, 60);
    if (logRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="amd-prov-status-line" style="padding:16px">Chưa có bản ghi nhật ký nào.</td></tr>`;
    } else {
      for (const row of logRows) {
        const tr = document.createElement("tr");
        const ts = row.ts ? new Date(row.ts).toLocaleTimeString() : "";
        tr.innerHTML = `<td>${ts}</td><td>${row.displayName || row.modelId || ""}</td><td>${row.totalTokens || 0}</td><td>${row.latencyMs || 0} ms</td><td>${row.status || 200}</td>`;
        tbody.append(tr);
      }
    }
    table.append(tbody);
    tableWrap.append(table);
    root.append(tableWrap);
  } else if (activeConsoleTab === "docs") {
    const shell = document.createElement("div");
    shell.className = "amd-prov-docs-shell";

    // Left nav grouped like Groq Docs
    const nav = document.createElement("div");
    nav.className = "amd-prov-docs-nav";
    const groups = new Map();
    for (const p of DOC_PAGES) {
      const list = groups.get(p.group) || [];
      list.push(p);
      groups.set(p.group, list);
    }
    for (const [groupName, list] of groups.entries()) {
      const gDiv = document.createElement("div");
      const gTitle = document.createElement("div");
      gTitle.className = "amd-prov-docs-group-title";
      gTitle.textContent = groupName;
      gDiv.append(gTitle);
      for (const page of list) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "amd-prov-docs-link";
        btn.setAttribute("data-active", String(activeDocId === page.id));
        if (page.presetId) {
          btn.append(createIconNode(getProviderIconSpec(page.presetId, page.presetId, page.title), 13));
        }
        btn.append(document.createTextNode(page.title));
        btn.addEventListener("click", () => {
          activeDocId = page.id;
          consoleSectionHandle?.refresh();
        });
        gDiv.append(btn);
      }
      nav.append(gDiv);
    }

    // Center content
    const curPage = DOC_PAGES.find((p) => p.id === activeDocId) || DOC_PAGES[0];
    const body = document.createElement("div");
    body.className = "amd-prov-docs-body";
    if (curPage) {
      const titleBar = document.createElement("div");
      titleBar.style.display = "flex";
      titleBar.style.alignItems = "center";
      titleBar.style.gap = "8px";
      titleBar.style.marginBottom = "10px";
      if (curPage.presetId) {
        titleBar.append(createIconNode(getProviderIconSpec(curPage.presetId, curPage.presetId, curPage.title), 20));
      }
      const h1 = document.createElement("h2");
      h1.style.margin = "0";
      h1.textContent = curPage.title;
      titleBar.append(h1);
      body.append(titleBar);

      const contentDiv = document.createElement("div");
      contentDiv.innerHTML = curPage.html || "";
      // Safety net: wrap any raw <table> that isn't already inside .amd-prov-table-wrap
      contentDiv.querySelectorAll("table").forEach((tbl) => {
        if (tbl.parentElement && tbl.parentElement.classList.contains("amd-prov-table-wrap")) return;
        const wrap = document.createElement("div");
        wrap.className = "amd-prov-table-wrap";
        tbl.parentElement?.insertBefore(wrap, tbl);
        wrap.append(tbl);
      });
      body.append(contentDiv);

      if (curPage.codeSamples) {
        const codeBox = document.createElement("div");
        codeBox.className = "amd-prov-docs-code";
        const codeHdr = document.createElement("div");
        codeHdr.className = "amd-prov-row";
        codeHdr.style.padding = "6px 10px";
        codeHdr.style.borderBottom = "1px solid var(--amd-prov-border)";
        const langGroup = document.createElement("div");
        langGroup.style.display = "flex";
        langGroup.style.gap = "4px";
        for (const lang of ["curl", "python", "javascript"]) {
          const lb = document.createElement("button");
          lb.type = "button";
          lb.className = "amd-prov-tab";
          lb.setAttribute("data-active", String(activeCodeLang === lang));
          lb.textContent = lang === "curl" ? "cURL" : lang === "python" ? "Python" : "JavaScript";
          lb.addEventListener("click", () => {
            activeCodeLang = lang;
            consoleSectionHandle?.refresh();
          });
          langGroup.append(lb);
        }
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "amd-prov-btn amd-prov-btn-sm";
        copyBtn.textContent = "Sao chép";
        copyBtn.addEventListener("click", () => {
          const txt = curPage.codeSamples[activeCodeLang] || "";
          navigator.clipboard?.writeText(txt).catch(() => {});
          showSubtleNotice("Đã sao chép đoạn mã mẫu.");
        });
        codeHdr.append(langGroup, copyBtn);

        const pre = document.createElement("pre");
        pre.textContent = curPage.codeSamples[activeCodeLang] || "";
        codeBox.append(codeHdr, pre);
        body.append(codeBox);
      }
    }

    // Right TOC ("Trên trang này")
    const toc = document.createElement("div");
    toc.className = "amd-prov-docs-toc";
    const tocTitle = document.createElement("div");
    tocTitle.className = "amd-prov-docs-group-title";
    tocTitle.textContent = "Trên trang này";
    toc.append(tocTitle);
    for (const item of curPage?.toc || []) {
      const a = document.createElement("button");
      a.type = "button";
      a.className = "amd-prov-docs-link";
      a.style.paddingLeft = item.level === 3 ? "14px" : "6px";
      a.textContent = item.title;
      a.addEventListener("click", () => {
        const target = body.querySelector(`#${CSS.escape(item.id)}`);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      toc.append(a);
    }

    shell.append(nav, body, toc);
    root.append(shell);
  }

  container.replaceChildren(root);
}

if (plugin.ui && typeof plugin.ui.settingsSection === "function") {
  consoleSectionHandle = plugin.ui.settingsSection({
    id: "ai-providers-console",
    label: "Nhà cung cấp AI",
    render: renderConsole
  });
}

// ── Instant Microtask + rAF-Throttled Observer & Lifecycle Cleanup ───────────

let rafId = 0;
let microtaskScheduled = false;
let disposed = false;

function runInstantPopupSync() {
  microtaskScheduled = false;
  if (disposed) return;
  enhanceUsagePopovers();
  enhanceModelPickerPopups();
  enhanceChatModelTrigger();
}

function runAllEnhancements() {
  rafId = 0;
  if (disposed) return;
  tryInjectApiKeysScreen();
  tryInjectIntoNativeSettingsModelsQuota();
  enhanceModelPickerPopups();
  enhanceChatModelTrigger();
  enhanceUsagePopovers();
}

function scheduleEnhancements() {
  if (disposed) return;
  if (!microtaskScheduled) {
    microtaskScheduled = true;
    queueMicrotask(runInstantPopupSync);
  }
  if (rafId) return;
  if (typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(runAllEnhancements);
  } else {
    rafId = setTimeout(runAllEnhancements, 16);
  }
}

const observer = new MutationObserver((mutations) => {
  for (let i = 0; i < mutations.length; i += 1) {
    const t = mutations[i].target;
    if (
      t instanceof Element &&
      (t.id === EFFORT_POPOVER_ID ||
        t.id === EFFORT_TOOLTIP_ID ||
        t.closest(`#${EFFORT_POPOVER_ID}, #${EFFORT_TOOLTIP_ID}, [${ATTR_API_WRAP}], [${ATTR_PICKER_ROW}], [${ATTR_USAGE_BLOCK}], [${ATTR_SETTINGS_QUOTA}]`))
    ) {
      continue;
    }
    scheduleEnhancements();
    return;
  }
});

const onGlobalPointerDown = (e) => {
  if (!activeEffortPopover) return;
  const target = e.target;
  if (target instanceof Node && (activeEffortPopover.contains(target) || activeEffortAnchor?.contains(target))) {
    return;
  }
  closeEffortPopoverImmediate();
};

const onGlobalKeyDown = (e) => {
  if (e.key === "Escape") closeEffortPopoverImmediate();
};

let bodyMountTimer = null;
let clickFollowupTimer = null;
let observersMounted = false;
let observingBody = false;

const onGlobalUiTrigger = () => {
  if (disposed) return;
  scheduleEnhancements();
  if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
  clickFollowupTimer = setTimeout(() => {
    clickFollowupTimer = null;
    if (!disposed) runAllEnhancements();
  }, 90);
};

function mountUiObservers() {
  if (disposed || typeof document === "undefined") return;
  const target = document.body || document.documentElement;
  if (!target) {
    if (!bodyMountTimer) {
      bodyMountTimer = setTimeout(() => {
        bodyMountTimer = null;
        mountUiObservers();
      }, 25);
    }
    return;
  }

  if (!observersMounted) {
    observersMounted = true;
    document.addEventListener("pointerdown", onGlobalPointerDown, true);
    document.addEventListener("pointerup", onGlobalUiTrigger, true);
    document.addEventListener("click", onGlobalUiTrigger, true);
    document.addEventListener("keydown", onGlobalKeyDown, true);
    window.addEventListener("blur", closeEffortPopoverImmediate);
  }

  // Always upgrade observer from documentElement -> document.body once <body> exists
  if (document.body && !observingBody) {
    observer.disconnect();
    observer.observe(document.body, { childList: true, subtree: true });
    observingBody = true;
    if (bodyMountTimer) {
      clearTimeout(bodyMountTimer);
      bodyMountTimer = null;
    }
  } else if (!observingBody) {
    observer.disconnect();
    observer.observe(target, { childList: true, subtree: true });
    if (!bodyMountTimer) {
      bodyMountTimer = setTimeout(() => {
        bodyMountTimer = null;
        mountUiObservers();
      }, 25);
    }
  }

  scheduleEnhancements();
}

if (typeof document !== "undefined") {
  if (!document.body) {
    document.addEventListener("DOMContentLoaded", mountUiObservers, { once: true });
  }
  mountUiObservers();
}

plugin.onDispose(() => {
  disposed = true;
  if (typeof globalThis === "object" && globalThis) {
    delete globalThis.__amdAiProvidersActive;
  }
  if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
  if (noticeTimer) clearTimeout(noticeTimer);
  if (bodyMountTimer) clearTimeout(bodyMountTimer);
  if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
  observer.disconnect();
  document.removeEventListener("DOMContentLoaded", mountUiObservers);
  document.removeEventListener("pointerdown", onGlobalPointerDown, true);
  document.removeEventListener("pointerup", onGlobalUiTrigger, true);
  document.removeEventListener("click", onGlobalUiTrigger, true);
  document.removeEventListener("keydown", onGlobalKeyDown, true);
  window.removeEventListener("blur", closeEffortPopoverImmediate);
  closeEffortPopoverImmediate();
  noticeEl?.remove();
  noticeEl = null;
  consoleSectionHandle?.dispose?.();
  removeStyles();
  document
    .querySelectorAll(`[${ATTR_API_WRAP}], [${ATTR_PICKER_ROW}], [${ATTR_PICKER_GROUP}], [${ATTR_USAGE_BLOCK}], [${ATTR_SETTINGS_QUOTA}], [${ATTR_TRIGGER_ICON}], [${ATTR_TRIGGER_EFFORT}]`)
    .forEach((n) => n.remove());
  document.querySelectorAll(`[${ATTR_HIDDEN_NATIVE}]`).forEach((n) => {
    n.removeAttribute(ATTR_HIDDEN_NATIVE);
    n.style.removeProperty("display");
  });
  document.querySelectorAll(`[${ATTR_USAGE_HIDE_UPSELL}]`).forEach((n) => {
    n.removeAttribute(ATTR_USAGE_HIDE_UPSELL);
  });
});

plugin.onDispose(
  gemini.onStatusChanged((status) => {
    if (status?.continuityNotice && status.continuityNotice.at > lastContinuityNoticeAt) {
      lastContinuityNoticeAt = status.continuityNotice.at;
      showSubtleNotice(status.continuityNotice.text);
    }
    consoleSectionHandle?.refresh();
    scheduleEnhancements();
  })
);

plugin.onDispose(plugin.settings.onChange(() => void pushGlobalPrefs()));
void pushGlobalPrefs();

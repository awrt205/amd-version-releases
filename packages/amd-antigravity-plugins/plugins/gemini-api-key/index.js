// Multi-Provider API Key (Groq / Gemini / OpenAI-Compatible) — AMD+ Engine V2.0.0
//
// Features:
// 1. Native Settings -> Models -> API Keys: clean native-styled Groq & OpenAI-Compatible
//    API Key rows matching "Khóa Gemini API" with instant live sync (no repatching, no restarts).
// 2. Model Picker: direct 1-click rows with transparent Groq icon, zero duplicates, filtered
//    strictly to agentic-compatible models (>=16K context), plus native "Mức độ suy luận"
//    (Low / Medium / High) hover popover for reasoning models matching Gemini / Claude.
// 3. Usage Popover: "Mô hình Groq" aligned pixel-perfectly with native "Mô hình Gemini" &
//    "Mô hình Claude và GPT", showing real rate limits & actual token usage.

const READY = typeof plugin.gemini === "object" && plugin.gemini !== null;

const GROQ_ICON_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAApXSURBVHhe7VtpcFPXFVbzK/3dpr9apg1hS9gCGG9SbMl2jBcsy4ssW3YDDmCcZqEQCjSknkkDJT/SzrQzpEumHYYSynRSlrYhbZqSEEqAEjxAWdK0ISGF0MkQtrfq6el0vvssg45kS7qSjDvDN/PNaOx37zvffe+de+6597hcd3AHBQUN9H3d+lYgoHd7N+jd1b/Twr5BLeg5p3V4LqvN8wXFb/yty3vM7K551eyp3kj9/mYaWDaB9/d/AXNV9/TIotr1ZqjioN5WplOHmyhYRtReStRSTLGWYrIC8ynaUiyI3/gb/ieuwbUd5YS2ZqjyYKS3fn1sXe90fp9xB6O/ucUM+17X28tj1FFG1FZCZmA+qc1yRFtqLRGDYbSXxyJh3+vWY61+ft/bDmt5oMkK+w6JJ91WSkYKMbkSfWJAcQ8r7DtqjIeBuPZUeEqkp3qPI7yEtBSG55u4h3grQm6K9lTtNlb3TuF2jQn0RbV9VofnOr7ZsRDOKQYiWEqRkOeG/mh9H7evYDi/Y8cXjZ6aLeIJBOaTksK4sSLuDRtgi9FTvYX27bub25tXXB9Y+WUz7D1AofLb8tRHongbOsrJDHsP3hhY9RVud17w+ZplEyJd3lN45bkB44WwLdLtPaWtyXP8cH3dE/eYYe8Z3CBvr7y/iNSmuQ7xm/9fgrANNsLWa2t7vsR1SIH2/epuvct7GA4nZ/F1M0nxTSaleiqp9bNIDRQ7rJ8l/ob/4ZqkdlkwPgh6p/dd2M71ZA2lu2orvi/Vn3yzTKnUPiAEasuayHzpB2S9tZfss8fJvnje4dkTZL29l8yXNpG2zE9K9TTRhveTDeGnYDvXkxWU3rql8LBSDg9PduFcUryTSH8yRNb+PxFFTEqLSERcizZoiz7U5uLk/tNQOMaQm64/UreU68oI+tNLJxodHg1xOu88LYdea7zOke2/ILJtLjM9bJsi239Oat2Mm58Lv08awnYz6Fb1FYvv5frSQu3y7pVyejAU37G/iKJ/f4fLyhrRw2+T6p8nNQhxfwAtXN+oUPoDDXh99BSdpmXjHFIbZlN08BDXIo3o0QOk1M8kdeGc5PulITRAi9Lnr+c6U4KI7lJDlScQb/POMiE8ufXHHVzDTRg6Rff/mczNG8gYeFzQ3LyRovARhs6vHkZk51bHJ6S4ZzpinaKGKgeJ6AtcbxKU5c2Nso4P3lt/po/bPgzrrddI621wpkLfJFJqpjnEb99k0nrrxTUjQX96ESk19yfdNx3jDtHob1nI9SZB6ax8E0ta3kla+otIWTCD7LMnud0CkS0/cZ7ggunJbeNcMF1cg2tTIXr8CCkP3y8VOEGT0lnxJtebACwtkXiQWc/DMH3dUm6zQGTPdlIe+oYT9aVom8CmueJatEkFfUWYlNEGcQRCk9A22vJZW1S7Hpkc3jgT4slZv/8Nt5din/6H1OYi4Rh5mxEpri0SbTkir/xM3hd0lBE0ct3DUDo8R6ScH6apxgfJ/vcZbi+ZL79ISuXE7KawQLFog7YcmF2UhxElynwGJaR1PHSY6xZQB574qt5WZkRkAp+GB0nrrqbYjWuJ1to26Y+1kbpgRnKbdFwwQ7TlQVTs4iekBkqGIsQU7UYhtGmtZab2/ZVf4/pdam9js4j5UzRMy7qZpPUFiKLRRGM//4zUoFtq/hZtgm7RR0KfVy6T2lkp3rikNhkQ6Tt1SVOA63epYd9GpKN5g4yIAehvTX5an+JpOWuCpDbpiDYtJaKPhD6vXiGty5vDAJSRGqp4nut3aeHqndLJjvpZpC2uTwpkYjeuyhs7PACJjjDnAUAOs7t6F9fvUjsrj1FrFo7qVsLY1lKKXbqQYCygr14sFbwUbACgMVQ5yPW71KDnI7tFcgBEFDiVou/+NcFYwEIMUHFv9kvaAg2AjRkm6PmY63epQfcVqaXvEJWqyWT++LkEYwV0lbQlC523IJupUAxAad4HQGgMuq9w/S5sUlo5vAHCoFAFxa5fTTAYiJ4adIIbRHCZDkKB3oAhjZe5/twHYCgajGzdnGBwHNH3DpIa9DhBUSbGj/kA5PgJCGLu9s8j+/yHCUbHEfvvRTJ/9D1S290Jq8BbiaBqeOocy08AjgEOgjfIinAwNdNIezyYNCXeCgQ30SP7yfrDDrJ2b7vJPa84ix1klAo0AMLRBz0fcf0ukTCQnQZvJQbBN8nJC5gjD8JIMH74LClVUwr2CQiNnZXHuH4XggPpQCiJxU42+Nthsi+cTxCQDsYLa519gwK9ASIQClfv5PpdalfFBtmlcEriTYCQdjdZu7YRmUaCkJGQOAAFeAMQ7od9G7l+l7qkISAWCikaSRM+pWG2k+5a2iTW8vYHp0YdDOPF9YmfwCU2AFgMhSrkBwALvt7GZq7fhSUilopSy+FMOLQtBsO1RxuEjzA2riZj0xoyNn3H4QtrRc5QiGuYTVp3FcXUG4kDcOFjZ2AzyS4xQhuW/Fj6c/0CSBaIDGqKxnljk5PjRwpN7AcyCvFiNplK+neTE6zR9/5GqmxesLWEkPThuoeRS0os31QqJpL1lz1cP0W2/bRwKbFckqJpmWlOQEyjk0lf0UVkWVy/EyfUFigpCiB1LJUWH4nxrTIIS7fji2vgAIMesj85x7VT9MRRpw+Z11+kxStHT4sD2DyQ3RhJIgQhHli7hOwP3ydjw0pSvPeJaNEJm4tuHpSonS6WzdryANnn/sm1C6Af0ZbfJw3jGyPY9OF6k4DtIxEV5uoM4+JXfZNIuenJrX2viSSJ2lbm7PwO5fiRAI389pcjTpHW3ledWYTfJwOKTDe2+4ju4npTAhuJ0pujcdbNIuPZfoppCtciEPvsEtmnByl68qiY2kaDfea440Mk5v7hzdH+QAPXOSqkt8dBbJPVPkDRd97gWrIGTo/AJ4jUepaLNentcQCHCnC4QHqJjCfWNJciu37NNWUM643dTl8S4kHYjkMeOOzB9WUEHC+RdogwuHGOM6U900f2P45xfSPCfv8kGc895QRGyCRJiB92fL2SR2TiEIekQpIbJkPEtjmiP2yeYv/Q/tdpZxcpaom5Hmk0+4PTIj+gr18ukiJK1VSp6U7Q78T8OR+SAsQxORw5k/UHw0bNc8JfsR6YI7bStL5mcSoMMT8cnMgKIXmKcJm3z5Diuw+Wkjjal49jcgAOHeb1oCQEIvWFAAnEb2yw8uuy5K0HJXG4k+vICTh+imOo+Uua5J/iqGyX9xSO9XL78wIcRMaBZHxfUo6xQHQcnjgsfQAHurndeQWOpIuj6ePtuPwjNVtwlJ/bWzCgSAHFCnA4t+NtEE+9vZRQtIHiDW7fmABLS5St4Akg3h6LgRDCh2qHUK6Dsh1u15gDBUwoZIrXDhUin+AUTZXGi6YOoVCL23HbgZI2lLYh8QBHibci57I58bTLCKV4KMlDaR6/77gDihxR7IiiR6dwslyicNI9VDhZcVAUYa7qHv+Fk6lAA09OQBksymFRFovyWFEmy0pnRTlt2DeI8lqzy/s8ym1Rdsv7u4M7yC/+B+nut5TXNEXNAAAAAElFTkSuQmCC";

const CHEVRON_RIGHT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.46;flex-shrink:0"><path d="m9 18 6-6-6-6"/></svg>';

const CHECK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.86;flex-shrink:0"><path d="M20 6 9 17l-5-5"/></svg>';

const INFO_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.62;flex-shrink:0"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';

const OPENAI_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.88;flex-shrink:0"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>';

const EYE_OPEN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';

const EYE_OFF_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';

const TRASH_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>';

const OFFLINE_STATUS = {
  phase: "off",
  keyed: false,
  trusted: false,
  restartRequired: false,
  counts: { translated: 0, passedThrough: 0, failed: 0 },
  activeProviders: [],
  externalModels: [],
  providerQuotas: []
};

const gemini = READY
  ? plugin.gemini
  : {
      status: () => OFFLINE_STATUS,
      configure: async () => OFFLINE_STATUS,
      test: async () => ({ ok: false, message: "Hãy khởi động lại Antigravity để kích hoạt bộ dịch API." }),
      selectModel: async () => OFFLINE_STATUS,
      refreshModels: async () => OFFLINE_STATUS,
      onStatusChanged: () => () => {}
    };

const settings = plugin.settings.define({
  groqEnabled: {
    type: "boolean",
    label: "Bật Groq API",
    description: "Kích hoạt mô hình từ Groq trực tiếp trong Model Picker.",
    default: true
  },
  groqApiKey: {
    type: "string",
    label: "Khóa Groq API",
    description: "Lấy tại console.groq.com/keys. Chỉ lưu cục bộ trên máy.",
    default: "",
    placeholder: "gsk_…",
    secret: true
  },
  groqBaseUrl: {
    type: "string",
    label: "Groq Base URL",
    description: "Mặc định dùng https://api.groq.com/openai/v1.",
    default: "https://api.groq.com/openai/v1",
    placeholder: "https://api.groq.com/openai/v1"
  },
  catalogMode: {
    type: "select",
    label: "Hiển thị trong danh sách Mô hình",
    description: "Chọn hiện song song cùng mô hình Antigravity hoặc chỉ hiện mô hình API ngoài.",
    default: "append",
    options: [
      { value: "append", label: "Cùng mô hình Antigravity" },
      { value: "only_external", label: "Chỉ mô hình của API ngoài đang bật" }
    ]
  },
  apiKey: {
    type: "string",
    label: "Khóa Google Gemini API (AI Studio)",
    description: "Tùy chọn: lấy tại aistudio.google.com/apikey.",
    default: "",
    placeholder: "AIza…",
    secret: true
  },
  baseUrl: {
    type: "string",
    label: "Gemini Base URL",
    description: "Để trống dùng mặc định Google.",
    default: "",
    placeholder: "https://generativelanguage.googleapis.com"
  },
  openaiEnabled: {
    type: "boolean",
    label: "Bật API OpenAI-Compatible khác",
    description: "Hỗ trợ OpenRouter, DeepSeek, Cerebras, Together, Ollama.",
    default: false
  },
  openaiLabel: {
    type: "string",
    label: "Tên hiển thị nhà cung cấp",
    description: "Nhãn ngắn hiển thị trong Model Picker.",
    default: "OpenAI-Compatible",
    placeholder: "OpenRouter / DeepSeek"
  },
  openaiApiKey: {
    type: "string",
    label: "Khóa API OpenAI-Compatible",
    description: "Khóa Bearer token cho nhà cung cấp OpenAI-compatible tùy chỉnh.",
    default: "",
    placeholder: "sk-…",
    secret: true
  },
  openaiBaseUrl: {
    type: "string",
    label: "OpenAI-Compatible Base URL",
    description: "Ví dụ: https://openrouter.ai/api/v1 hoặc https://api.deepseek.com/v1.",
    default: "",
    placeholder: "https://openrouter.ai/api/v1"
  },
  stream: {
    type: "boolean",
    label: "Phát trực tiếp từng token (Stream)",
    description: "Hiển thị câu trả lời mượt theo thời gian thực.",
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
    description: "Ghi 1 dòng siêu dữ liệu mỗi lượt gọi.",
    default: false
  },
  testConnection: {
    type: "action",
    label: "Kiểm tra kết nối & Tải mô hình",
    description: "Xác thực khóa API và tải danh sách mô hình chat hỗ trợ.",
    action: "Kiểm tra ngay",
    async onSelect() {
      await push();
      const res = await gemini.test();
      return res.message;
    }
  },
  liveStatus: {
    type: "note",
    label: "Trạng thái bộ chuyển dịch",
    description: "Tình trạng hiện tại của bộ chuyển dịch đa nhà cung cấp AMD+ Engine V2.0.0.",
    read() {
      const st = gemini.status();
      return st.message || st.phase;
    }
  }
});

function buildConfigPayload() {
  return {
    apiKey: String(settings.apiKey || "").trim(),
    baseUrl: String(settings.baseUrl || "").trim(),
    groqApiKey: String(settings.groqApiKey || "").trim(),
    groqBaseUrl: String(settings.groqBaseUrl || "https://api.groq.com/openai/v1").trim(),
    groqEnabled: settings.groqEnabled !== false && String(settings.groqApiKey || "").trim() !== "",
    openaiApiKey: String(settings.openaiApiKey || "").trim(),
    openaiBaseUrl: String(settings.openaiBaseUrl || "").trim(),
    openaiEnabled: settings.openaiEnabled === true && String(settings.openaiApiKey || "").trim() !== "",
    openaiLabel: String(settings.openaiLabel || "OpenAI-Compatible").trim(),
    catalogMode: settings.catalogMode === "only_external" ? "only_external" : "append",
    stream: settings.stream !== false,
    thoughts: settings.thoughts !== false,
    audit: settings.audit === true
  };
}

function isSupersededByAiProviders() {
  return Boolean(typeof globalThis === "object" && globalThis && globalThis.__amdAiProvidersActive);
}

function cleanupSupersededDom() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll(
      "[data-amd-native-groq-row], [data-amd-direct-external-row], [data-amd-usage-groq-section], [data-amd-settings-quota-group]"
    )
    .forEach((el) => el.remove());
}

function push() {
  if (isSupersededByAiProviders()) return Promise.resolve(gemini.status());
  return gemini.configure(buildConfigPayload());
}

// Persisted per-model reasoning effort levels ("low" | "medium" | "high")
const EFFORT_STORAGE_KEY = "amd_groq_reasoning_effort_v1";
const EFFORT_LABELS = { low: "Low", medium: "Medium", high: "High" };

function loadEffortMap() {
  try {
    const raw = localStorage.getItem(EFFORT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const effortByModel = loadEffortMap();

function getModelEffort(providerId, modelId) {
  const val = effortByModel[`${providerId}:${modelId}`];
  return val === "low" || val === "medium" || val === "high" ? val : "medium";
}

function saveModelEffort(providerId, modelId, effort) {
  effortByModel[`${providerId}:${modelId}`] = effort;
  try {
    localStorage.setItem(EFFORT_STORAGE_KEY, JSON.stringify(effortByModel));
  } catch {}
}

const removePluginStyles = plugin.styles.add(`
  .amd-groq-direct-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--foreground, #f3f4f6);
    cursor: pointer;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 400;
    line-height: 1.3;
    text-align: left;
    user-select: none;
    box-sizing: border-box;
    transition: background-color 100ms ease;
  }
  .amd-groq-direct-row:hover,
  .amd-groq-direct-row[data-open="true"] {
    background: var(--accent, rgba(255, 255, 255, 0.08));
  }
  .amd-groq-direct-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .amd-groq-direct-right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .amd-groq-icon {
    width: 14px;
    height: 14px;
    object-fit: contain;
    flex-shrink: 0;
    display: inline-block;
    vertical-align: middle;
  }
  .amd-groq-direct-name {
    font-weight: 450;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .amd-groq-direct-effort {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.48);
    font-weight: 400;
    white-space: nowrap;
  }
  .amd-groq-trigger-effort {
    color: rgba(255, 255, 255, 0.5);
    font-weight: 400;
    margin-left: 4px;
    margin-right: 1px;
    white-space: nowrap;
    pointer-events: none;
  }
  .amd-effort-popover {
    position: fixed;
    z-index: 2147483610;
    min-width: 178px;
    padding: 6px;
    border-radius: 13px;
    background: var(--popover, #151822);
    color: var(--popover-foreground, #e5e7eb);
    border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.28);
    font-family: inherit;
    font-size: 13px;
    box-sizing: border-box;
  }
  .amd-effort-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 6px 10px 8px;
    font-size: 12.5px;
    font-weight: 450;
    color: rgba(255, 255, 255, 0.58);
  }
  .amd-effort-info-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 1px;
    border: none;
    background: transparent;
    color: inherit;
    cursor: default;
    border-radius: 999px;
    opacity: 0.9;
  }
  .amd-effort-info-btn:hover {
    opacity: 1;
  }
  .amd-effort-tooltip {
    position: fixed;
    z-index: 2147483620;
    max-width: 288px;
    padding: 8px 11px;
    border-radius: 10px;
    background: #141720;
    color: #e5e7eb;
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.45;
    pointer-events: none;
    box-sizing: border-box;
  }
  .amd-effort-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 6px 10px;
    min-height: 32px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--foreground, #f3f4f6);
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    font-size: 13px;
    font-weight: 400;
    line-height: 1.35;
    box-sizing: border-box;
    transition: background-color 100ms ease;
  }
  .amd-effort-option:hover {
    background: var(--accent, rgba(255, 255, 255, 0.08));
  }
  .amd-key-input-box {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 262px;
    max-width: 48%;
    min-width: 210px;
    height: 36px;
    padding: 0 8px 0 12px;
    border-radius: 10px;
    border: 1px solid var(--border, rgba(255, 255, 255, 0.16));
    background: transparent;
    box-sizing: border-box;
    flex-shrink: 0;
  }
  .amd-key-input-field {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--foreground, #f3f4f6);
    font-family: inherit;
    font-size: 13.5px;
    line-height: 1.4;
    outline: none;
    padding: 0;
  }
  .amd-key-input-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-foreground, rgba(255, 255, 255, 0.62));
    cursor: pointer;
    flex-shrink: 0;
  }
  .amd-key-input-action:hover {
    color: var(--foreground, #f3f4f6);
    background: rgba(255, 255, 255, 0.08);
  }
  .amd-key-status-line {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 3px;
    font-size: 12.5px;
    line-height: 1.35;
    color: var(--muted-foreground, rgba(255, 255, 255, 0.56));
  }
  .amd-key-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    display: inline-block;
  }
  .amd-native-key-input {
    min-width: 160px;
    padding: 6px 11px;
    font-size: 13px;
    line-height: 1.4;
    border-radius: 9px;
    border: 1px solid var(--border, rgba(255, 255, 255, 0.16));
    background: transparent;
    color: var(--foreground, #f3f4f6);
    outline: none;
  }
  .amd-usage-native-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 14px;
    font-family: inherit;
    box-sizing: border-box;
    width: 100%;
  }
  .amd-usage-native-title {
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--foreground, #f3f4f6);
  }
  .amd-usage-native-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    font-size: 12.5px;
    line-height: 1.38;
    color: var(--muted-foreground, #cbd5e1);
    box-sizing: border-box;
    width: 100%;
  }
  .amd-usage-native-left {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .amd-usage-native-reset {
    font-size: 11.5px;
    color: var(--muted-foreground, #9ca3af);
  }
  .amd-usage-native-right {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
    color: var(--muted-foreground, #cbd5e1);
    font-size: 12.5px;
    flex-shrink: 0;
  }
  [data-amd-usage-hide-upsell="1"] {
    display: none !important;
  }
  [data-amd-usage-popover="1"] {
    z-index: 60 !important;
    isolation: isolate;
  }
`);

// ===========================================================================
// Helpers
// ===========================================================================

function cleanModelLabel(rawName, providerLabel) {
  let s = String(rawName || "").replace(/\s+/g, " ").trim();
  const escapedProv = providerLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  s = s.replace(new RegExp(`^${escapedProv}\\s*[·\\-:]\\s*`, "i"), "").trim();
  s = s.replace(/\u24d8|\(i\)|\u2139\ufe0f?/g, "").trim();
  s = s.replace(new RegExp(`(?:\\s*${escapedProv}\\s*)+$`, "i"), "").trim();
  return s;
}

function normalizeModelKey(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function formatCompactTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
}

function createNativeQuotaRingSvg(pct, sizePx = 15) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const sz = Math.max(12, Math.min(20, Math.round(Number(sizePx) || 15)));
  const r = 6.2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const stroke = clamped <= 15 ? "#d96b6b" : clamped <= 40 ? "#d4a84f" : "#5fa86e";
  return `<svg width="${sz}" height="${sz}" viewBox="0 0 16 16" style="transform:rotate(-90deg);flex-shrink:0"><circle cx="8" cy="8" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/><circle cx="8" cy="8" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>`;
}

function measureTextContentRect(el) {
  if (!el) return null;
  try {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue || "";
      const start = val.search(/\S/);
      if (start < 0) continue;
      let end = val.length;
      while (end > start && /\s/.test(val[end - 1])) end -= 1;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const r = range.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return r;
    }
  } catch {}
  return el.getBoundingClientRect();
}

// ===========================================================================
// 1. Native Settings -> Models -> API Keys (Matches native Gemini API Key card 1:1)
// ===========================================================================

const NATIVE_GROQ_ROW_ATTR = "data-amd-native-groq-row";
const NATIVE_OPENAI_WRAP_ATTR = "data-amd-native-openai-wrap";

let groqSaveTimer = null;
let openaiSaveTimer = null;

// Per-provider live validation state shown inline inside the Settings card (no corner toast spam!)
const providerAuthState = {
  groq: { status: "idle", message: "" },
  openai: { status: "idle", message: "" }
};

function isProviderValidForDisplay(providerId) {
  const hasKey =
    providerId === "groq"
      ? settings.groqEnabled !== false && String(settings.groqApiKey || "").trim() !== ""
      : settings.openaiEnabled === true && String(settings.openaiApiKey || "").trim() !== "";
  if (!hasKey) return false;
  if (providerAuthState[providerId]?.status === "invalid") return false;
  const st = gemini.status();
  const models = Array.isArray(st.externalModels)
    ? st.externalModels.filter(
        (m) =>
          m.providerId === providerId &&
          (!m.maxTokens || m.maxTokens >= 16_384) &&
          !String(m.modelId || "").toLowerCase().includes("allam-")
      )
    : [];
  return models.length > 0;
}

function formatKeyErrorVi(rawMsg) {
  const s = String(rawMsg || "").trim();
  if (!s) return "Khóa API không hợp lệ — Vui lòng kiểm tra lại.";
  if (/401|invalid api key|unauthorized/i.test(s)) {
    return "Khóa API không hợp lệ (HTTP 401) — Vui lòng kiểm tra lại.";
  }
  if (/403|forbidden/i.test(s)) {
    return "Khóa API bị từ chối quyền truy cập (HTTP 403).";
  }
  if (/429|rate limit/i.test(s)) {
    return "Khóa API tạm vượt hạn mức gọi (HTTP 429).";
  }
  return s;
}

function updateInlineStatusDom() {
  if (isSupersededByAiProviders()) {
    cleanupSupersededDom();
    return;
  }
  const st = gemini.status();
  const extModels = Array.isArray(st.externalModels) ? st.externalModels : [];

  for (const provId of ["groq", "openai"]) {
    const statusEl = document.querySelector(`[data-amd-key-status="${provId}"]`);
    if (!statusEl) continue;

    const rawKey = provId === "groq" ? String(settings.groqApiKey || "").trim() : String(settings.openaiApiKey || "").trim();
    const provModels = extModels.filter(
      (m) =>
        m.providerId === provId &&
        (!m.maxTokens || m.maxTokens >= 16_384) &&
        !String(m.modelId || "").toLowerCase().includes("allam-")
    );
    const state = providerAuthState[provId];

    if (!rawKey) {
      statusEl.innerHTML = `<span>Áp dụng tức thì sau khi nhập khóa API hợp lệ.</span>`;
    } else if (state.status === "checking") {
      statusEl.innerHTML = `<span class="amd-key-status-dot" style="background:#f59e0b"></span><span>Đang xác thực khóa API…</span>`;
    } else if (state.status === "invalid") {
      statusEl.innerHTML = `<span class="amd-key-status-dot" style="background:#ef4444"></span><span style="color:#f87171">${state.message || "Khóa API không hợp lệ — Vui lòng kiểm tra lại."}</span>`;
    } else if (provModels.length > 0) {
      statusEl.innerHTML = `<span class="amd-key-status-dot" style="background:#22c55e"></span><span>Đang hoạt động · ${provModels.length} mô hình sẵn sàng</span>`;
    } else {
      statusEl.innerHTML = `<span class="amd-key-status-dot" style="background:#f59e0b"></span><span>Chưa tải được mô hình — Kiểm tra lại khóa API hoặc kết nối.</span>`;
    }
  }
  tryInjectIntoNativeSettingsModelsQuota();
}

function syncNativeApiInputValues() {
  document.querySelectorAll(`[${NATIVE_GROQ_ROW_ATTR}] input[data-amd-key='groq']`).forEach((input) => {
    if (document.activeElement !== input) {
      const curVal = String(settings.groqApiKey || "");
      if (input.value !== curVal) input.value = curVal;
      input.dispatchEvent(new Event("amd-sync-action"));
    }
  });
  document.querySelectorAll(`[${NATIVE_GROQ_ROW_ATTR}] input[data-amd-key='openai']`).forEach((input) => {
    if (document.activeElement !== input) {
      const curVal = String(settings.openaiApiKey || "");
      if (input.value !== curVal) input.value = curVal;
      input.dispatchEvent(new Event("amd-sync-action"));
    }
  });
  updateInlineStatusDom();
}

async function commitGroqKeyLive(rawValue) {
  const trimmed = String(rawValue || "").trim();
  const prev = String(settings.groqApiKey || "").trim();
  if (trimmed === prev && trimmed === "") {
    providerAuthState.groq = { status: "idle", message: "" };
    updateInlineStatusDom();
    return;
  }
  if (trimmed === prev && providerAuthState.groq.status === "valid" && isProviderValidForDisplay("groq")) {
    return;
  }

  settings.groqApiKey = trimmed;
  settings.groqEnabled = trimmed !== "";

  if (!trimmed) {
    providerAuthState.groq = { status: "idle", message: "" };
    await push();
    await gemini.refreshModels?.(true);
    updateInlineStatusDom();
    scheduleUiEnhancements();
    return;
  }

  providerAuthState.groq = { status: "checking", message: "" };
  updateInlineStatusDom();

  await push();
  try {
    const res = await gemini.test();
    const st = (await gemini.refreshModels?.(true)) || gemini.status();
    const groqCount = (Array.isArray(st.externalModels) ? st.externalModels : []).filter(
      (m) => m.providerId === "groq" && (!m.maxTokens || m.maxTokens >= 16_384) && !String(m.modelId || "").toLowerCase().includes("allam-")
    ).length;

    if (groqCount > 0) {
      providerAuthState.groq = { status: "valid", message: "" };
    } else {
      providerAuthState.groq = {
        status: "invalid",
        message: formatKeyErrorVi(res?.message)
      };
    }
  } catch (err) {
    providerAuthState.groq = {
      status: "invalid",
      message: formatKeyErrorVi(err)
    };
  }
  updateInlineStatusDom();
  scheduleUiEnhancements();
}

async function commitOpenAiKeyLive(rawKey, rawUrl, rawLabel) {
  const key = String(rawKey || "").trim();
  const url = String(rawUrl || "").trim();
  const label = String(rawLabel || "").trim() || "OpenAI-Compatible";

  settings.openaiApiKey = key;
  settings.openaiBaseUrl = url;
  settings.openaiLabel = label;
  settings.openaiEnabled = key !== "";

  if (!key) {
    providerAuthState.openai = { status: "idle", message: "" };
    await push();
    await gemini.refreshModels?.(true);
    updateInlineStatusDom();
    scheduleUiEnhancements();
    return;
  }

  providerAuthState.openai = { status: "checking", message: "" };
  updateInlineStatusDom();

  await push();
  try {
    const res = await gemini.test();
    const st = (await gemini.refreshModels?.(true)) || gemini.status();
    const oaCount = (Array.isArray(st.externalModels) ? st.externalModels : []).filter(
      (m) => m.providerId === "openai"
    ).length;
    if (oaCount > 0) {
      providerAuthState.openai = { status: "valid", message: "" };
    } else {
      providerAuthState.openai = {
        status: "invalid",
        message: formatKeyErrorVi(res?.message)
      };
    }
  } catch (err) {
    providerAuthState.openai = {
      status: "invalid",
      message: formatKeyErrorVi(err)
    };
  }
  updateInlineStatusDom();
  scheduleUiEnhancements();
}

function createNativeKeyInputBox({ dataKey, initialValue, onCommit, onDelete, onFocusExtra }) {
  const box = document.createElement("div");
  box.className = "amd-key-input-box";

  const input = document.createElement("input");
  input.type = "password";
  input.setAttribute("data-amd-key", dataKey);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "Nhập khóa API";
  input.value = String(initialValue || "");
  input.className = "amd-key-input-field";

  const actionBtn = document.createElement("button");
  actionBtn.type = "button";
  actionBtn.className = "amd-key-input-action";

  let revealed = false;
  let focused = false;

  const refreshActionIcon = () => {
    const hasVal = input.value.trim().length > 0;
    if (!hasVal) {
      actionBtn.style.display = "none";
      return;
    }
    actionBtn.style.display = "inline-flex";
    if (focused) {
      actionBtn.innerHTML = revealed ? EYE_OFF_SVG : EYE_OPEN_SVG;
      actionBtn.title = revealed ? "Ẩn khóa API" : "Hiện khóa API";
      actionBtn.setAttribute("aria-label", actionBtn.title);
    } else {
      actionBtn.innerHTML = TRASH_SVG;
      actionBtn.title = "Xóa khóa API";
      actionBtn.setAttribute("aria-label", "Xóa khóa API");
    }
  };

  actionBtn.addEventListener("mousedown", (e) => {
    // Keep input focus when toggling reveal eye icon
    if (focused) e.preventDefault();
  });

  actionBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (focused) {
      revealed = !revealed;
      input.type = revealed ? "text" : "password";
      refreshActionIcon();
    } else {
      revealed = false;
      input.type = "password";
      input.value = "";
      refreshActionIcon();
      onDelete();
    }
  });

  input.addEventListener("focus", () => {
    focused = true;
    refreshActionIcon();
    onFocusExtra?.();
  });
  input.addEventListener("blur", () => {
    focused = false;
    revealed = false;
    input.type = "password";
    refreshActionIcon();
    onCommit(0);
  });
  input.addEventListener("input", () => {
    refreshActionIcon();
    onCommit(450);
  });
  input.addEventListener("paste", () => {
    setTimeout(refreshActionIcon, 10);
    onCommit(80);
  });
  input.addEventListener("change", () => {
    refreshActionIcon();
    onCommit(0);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onCommit(0);
    }
  });
  input.addEventListener("amd-sync-action", refreshActionIcon);

  refreshActionIcon();
  box.append(input, actionBtn);
  return { box, input, refreshActionIcon };
}

function buildNativeGroqApiCard(anchorCard) {
  const cardClass = anchorCard.className || "bg-transparent rounded-xl border border-border overflow-hidden";

  const outer = document.createElement("div");
  outer.setAttribute(NATIVE_GROQ_ROW_ATTR, "1");
  outer.className = "mt-3 space-y-2.5";

  // --- Card 1: Khóa Groq API (mirrors native Gemini API Key card 1:1) ---
  const groqCard = document.createElement("div");
  groqCard.className = cardClass;

  const row = document.createElement("div");
  row.className = "py-3 px-4 w-full bg-transparent flex justify-between gap-4 items-center";

  const leftCol = document.createElement("div");
  leftCol.className = "flex flex-col min-w-0";

  const titleRow = document.createElement("div");
  titleRow.className = "flex items-center gap-2 min-w-0";
  const icon = document.createElement("img");
  icon.src = GROQ_ICON_DATA_URI;
  icon.alt = "Groq";
  icon.className = "amd-groq-icon";
  const label = document.createElement("span");
  label.className = "text-sm text-foreground font-medium";
  label.textContent = "Khóa Groq API";
  titleRow.append(icon, label);

  const groqStatus = document.createElement("div");
  groqStatus.className = "amd-key-status-line";
  groqStatus.setAttribute("data-amd-key-status", "groq");

  leftCol.append(titleRow, groqStatus);

  let groqInputRef = null;
  const scheduleGroqCommit = (delayMs) => {
    if (groqSaveTimer) clearTimeout(groqSaveTimer);
    groqSaveTimer = setTimeout(() => {
      groqSaveTimer = null;
      void commitGroqKeyLive(groqInputRef ? groqInputRef.value : "");
    }, delayMs);
  };

  const groqBox = createNativeKeyInputBox({
    dataKey: "groq",
    initialValue: settings.groqApiKey || "",
    onCommit: scheduleGroqCommit,
    onDelete: () => {
      if (groqSaveTimer) {
        clearTimeout(groqSaveTimer);
        groqSaveTimer = null;
      }
      void commitGroqKeyLive("");
    }
  });
  groqInputRef = groqBox.input;

  row.append(leftCol, groqBox.box);
  groqCard.append(row);

  // --- Card 2: Khóa API OpenAI-Compatible (mirrors native Gemini API Key card 1:1 with delete & eye icons) ---
  const openaiWrap = document.createElement("div");
  openaiWrap.setAttribute(NATIVE_OPENAI_WRAP_ATTR, "1");
  openaiWrap.className = cardClass;

  const hasOpenAi = Boolean(String(settings.openaiApiKey || "").trim() || settings.openaiEnabled);
  let expanded = hasOpenAi;

  const headerRow = document.createElement("div");
  headerRow.className = "py-3 px-4 w-full bg-transparent flex justify-between gap-4 items-center";

  const oaLeftCol = document.createElement("div");
  oaLeftCol.className = "flex flex-col min-w-0";

  const oaLeft = document.createElement("button");
  oaLeft.type = "button";
  oaLeft.className = "flex items-center gap-2 bg-transparent border-none p-0 text-left cursor-pointer text-sm text-foreground font-medium";
  oaLeft.innerHTML = `${OPENAI_ICON_SVG}<span>Khóa API OpenAI-Compatible</span>`;

  const oaStatus = document.createElement("div");
  oaStatus.className = "amd-key-status-line";
  oaStatus.setAttribute("data-amd-key-status", "openai");
  oaLeftCol.append(oaLeft, oaStatus);

  const extraBox = document.createElement("div");
  extraBox.className = "px-4 pb-3 pt-2.5 flex flex-wrap gap-2 items-center border-t border-border";
  extraBox.style.display = expanded ? "flex" : "none";

  const labelInput = document.createElement("input");
  labelInput.type = "text";
  labelInput.autocomplete = "off";
  labelInput.spellcheck = false;
  labelInput.placeholder = "Tên (vd: OpenRouter, DeepSeek)";
  labelInput.value = String(settings.openaiLabel || "OpenAI-Compatible");
  labelInput.className = "amd-native-key-input";
  labelInput.style.flex = "1 1 150px";

  const urlInput = document.createElement("input");
  urlInput.type = "text";
  urlInput.autocomplete = "off";
  urlInput.spellcheck = false;
  urlInput.placeholder = "Base URL (vd: https://openrouter.ai/api/v1)";
  urlInput.value = String(settings.openaiBaseUrl || "");
  urlInput.className = "amd-native-key-input";
  urlInput.style.flex = "2 1 220px";

  let oaInputRef = null;
  const scheduleOpenAi = (delayMs) => {
    if (openaiSaveTimer) clearTimeout(openaiSaveTimer);
    openaiSaveTimer = setTimeout(() => {
      openaiSaveTimer = null;
      void commitOpenAiKeyLive(
        oaInputRef ? oaInputRef.value : "",
        urlInput.value,
        labelInput.value
      );
    }, delayMs);
  };

  const oaBox = createNativeKeyInputBox({
    dataKey: "openai",
    initialValue: settings.openaiApiKey || "",
    onCommit: scheduleOpenAi,
    onFocusExtra: () => {
      if (!expanded) {
        expanded = true;
        extraBox.style.display = "flex";
      }
    },
    onDelete: () => {
      if (openaiSaveTimer) {
        clearTimeout(openaiSaveTimer);
        openaiSaveTimer = null;
      }
      expanded = false;
      extraBox.style.display = "none";
      void commitOpenAiKeyLive("", urlInput.value, labelInput.value);
    }
  });
  oaInputRef = oaBox.input;

  oaLeft.addEventListener("click", () => {
    expanded = !expanded;
    extraBox.style.display = expanded ? "flex" : "none";
  });
  labelInput.addEventListener("change", () => scheduleOpenAi(0));
  urlInput.addEventListener("change", () => scheduleOpenAi(0));

  extraBox.append(labelInput, urlInput);
  headerRow.append(oaLeftCol, oaBox.box);
  openaiWrap.append(headerRow, extraBox);
  outer.append(groqCard, openaiWrap);

  queueMicrotask(updateInlineStatusDom);
  return outer;
}

function tryInjectIntoNativeApiKeysScreen() {
  const modal = document.querySelector(".settings-modal-container") || document.body;
  if (!modal) return;
  const existing = modal.querySelector(`[${NATIVE_GROQ_ROW_ATTR}]`);
  if (existing) {
    syncNativeApiInputValues();
    return;
  }

  const candidates = modal.querySelectorAll("span, div, label, p");
  let anchorCard = null;
  for (const node of candidates) {
    if (node.children.length > 0) continue;
    const text = (node.textContent || "").trim();
    if (text === "Gemini API Key" || text === "Khóa Gemini API" || text === "Gemini API key") {
      const container = node.closest(".rounded-xl, [class*='rounded-xl'], [class*='border']");
      if (container && container.parentElement && !container.closest("[data-bettergravity-screen]")) {
        anchorCard = container;
        break;
      }
    }
  }
  if (!anchorCard || !anchorCard.parentElement) return;
  anchorCard.after(buildNativeGroqApiCard(anchorCard));
}

// ===========================================================================
// 2. Model Picker: Direct rows + "Mức độ suy luận" (Low/Medium/High) like Gemini
// ===========================================================================

const PICKER_DIRECT_ATTR = "data-amd-direct-external-row";
const HIDDEN_EXTERNAL_ITEM_ATTR = "data-amd-hidden-external-item";
const EFFORT_POPOVER_ID = "amd-groq-effort-popover";

let lastSelectedModelKey = "";
let lastSelectedModelInfo = null;
let lastPickerRefreshAt = 0;

const EFFORT_TOOLTIP_ID = "amd-groq-effort-tooltip";
const EFFORT_TOOLTIP_TEXT =
  "Điều chỉnh thời gian và hạn mức mô hình dành để suy luận trước khi trả lời. Mức cao giúp tăng độ chính xác cho bài toán khó nhưng phản hồi chậm hơn và tốn nhiều hạn mức hơn.";

let activeEffortPopover = null;
let activeEffortAnchor = null;
let activeEffortTooltip = null;
let effortCloseTimer = null;

function closeEffortTooltipImmediate() {
  if (activeEffortTooltip) {
    activeEffortTooltip.remove();
    activeEffortTooltip = null;
  }
}

function showEffortTooltip(infoBtn) {
  closeEffortTooltipImmediate();
  const tip = document.createElement("div");
  tip.id = EFFORT_TOOLTIP_ID;
  tip.className = "amd-effort-tooltip";
  tip.textContent = EFFORT_TOOLTIP_TEXT;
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

function scheduleCloseEffortPopover(delayMs = 140) {
  if (effortCloseTimer) clearTimeout(effortCloseTimer);
  effortCloseTimer = setTimeout(() => {
    effortCloseTimer = null;
    closeEffortPopoverImmediate();
  }, delayMs);
}

function cancelCloseEffortPopover() {
  if (effortCloseTimer) {
    clearTimeout(effortCloseTimer);
    effortCloseTimer = null;
  }
}

function activateExternalModel(model, routerSlotEl, effort) {
  const chosenEffort = effort || getModelEffort(model.providerId, model.modelId);
  if (model.supportsThinking) {
    saveModelEffort(model.providerId, model.modelId, chosenEffort);
  }
  lastSelectedModelKey = `${model.providerId}:${model.modelId}`;
  lastSelectedModelInfo = { ...model, effort: chosenEffort };
  closeEffortPopoverImmediate();

  void (async () => {
    try {
      if (typeof gemini.selectModel === "function") {
        await gemini.selectModel(model.providerId, model.modelId, chosenEffort);
      }
    } catch {}
    if (model.nativeEl && model.nativeEl.isConnected) {
      model.nativeEl.click();
    } else if (routerSlotEl && routerSlotEl.isConnected) {
      routerSlotEl.click();
    }
    const ownerDoc = model.nativeEl?.ownerDocument || routerSlotEl?.ownerDocument || document;
    setTimeout(() => enhanceChatModelTriggerIcon(ownerDoc), 60);
  })();
}

function openEffortPopover(anchorRow, model, routerSlotEl, rowMetrics) {
  cancelCloseEffortPopover();
  if (activeEffortAnchor === anchorRow && activeEffortPopover && activeEffortPopover.isConnected) {
    return;
  }
  closeEffortPopoverImmediate();

  const ownerDoc = anchorRow?.ownerDocument || document;
  const ownerWin = ownerDoc.defaultView || window;
  const currentEffort = getModelEffort(model.providerId, model.modelId);
  const pop = ownerDoc.createElement("div");
  pop.id = EFFORT_POPOVER_ID;
  pop.className = "amd-effort-popover";
  pop.setAttribute("role", "menu");
  if (rowMetrics?.fontFamily) pop.style.fontFamily = rowMetrics.fontFamily;
  if (rowMetrics?.popupBg) pop.style.backgroundColor = rowMetrics.popupBg;
  if (rowMetrics?.popupBorder) pop.style.border = rowMetrics.popupBorder;
  if (rowMetrics?.popupRadius) pop.style.borderRadius = rowMetrics.popupRadius;
  if (rowMetrics?.popupShadow) pop.style.boxShadow = rowMetrics.popupShadow;
  if (rowMetrics?.popupBackdrop) pop.style.backdropFilter = rowMetrics.popupBackdrop;
  pop.addEventListener("pointerenter", cancelCloseEffortPopover);
  pop.addEventListener("pointerleave", () => scheduleCloseEffortPopover(140));

  const header = document.createElement("div");
  header.className = "amd-effort-header";
  const headerLabel = document.createElement("span");
  headerLabel.textContent = "Mức độ suy luận";
  if (rowMetrics?.effortFontSize) header.style.fontSize = rowMetrics.effortFontSize;
  if (rowMetrics?.effortColor) header.style.color = rowMetrics.effortColor;
  if (rowMetrics?.effortOpacity && rowMetrics.effortOpacity !== "1") {
    headerLabel.style.opacity = rowMetrics.effortOpacity;
  }

  const infoBtn = document.createElement("span");
  infoBtn.className = "amd-effort-info-btn";
  infoBtn.setAttribute("aria-label", "Thông tin mức độ suy luận");
  infoBtn.innerHTML = INFO_ICON_SVG;
  infoBtn.addEventListener("pointerenter", () => showEffortTooltip(infoBtn));
  infoBtn.addEventListener("pointerleave", closeEffortTooltipImmediate);

  header.append(headerLabel, infoBtn);
  pop.appendChild(header);

  for (const level of ["low", "medium", "high"]) {
    const opt = document.createElement("button");
    opt.type = "button";
    opt.className = "amd-effort-option";
    if (rowMetrics?.nameFontSize) opt.style.fontSize = rowMetrics.nameFontSize;
    if (rowMetrics?.nameLineHeight) opt.style.lineHeight = rowMetrics.nameLineHeight;
    opt.style.fontWeight = "400";
    if (rowMetrics?.nameColor) opt.style.color = rowMetrics.nameColor;
    if (rowMetrics?.rowHeight) opt.style.minHeight = `${Math.max(28, Math.min(36, rowMetrics.rowHeight))}px`;

    const lbl = document.createElement("span");
    lbl.setAttribute("translate", "no");
    lbl.textContent = EFFORT_LABELS[level];
    opt.appendChild(lbl);

    if (currentEffort === level) {
      const ck = document.createElement("span");
      ck.style.display = "inline-flex";
      ck.style.alignItems = "center";
      ck.innerHTML = CHECK_SVG;
      opt.appendChild(ck);
    }

    opt.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      activateExternalModel(model, routerSlotEl, level);
    });
    pop.appendChild(opt);
  }

  ownerDoc.body.appendChild(pop);

  const rect = anchorRow.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const vw = ownerWin.innerWidth;
  const vh = ownerWin.innerHeight;
  let left = rect.right + 6;
  if (left + popRect.width > vw - 10) {
    left = Math.max(10, rect.left - popRect.width - 6);
  }
  let top = rect.top - 6;
  if (top + popRect.height > vh - 10) {
    top = Math.max(10, vh - popRect.height - 10);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  anchorRow.setAttribute("data-open", "true");
  activeEffortAnchor = anchorRow;
  activeEffortPopover = pop;
}

function isUsagePopoverText(text) {
  if (!text) return false;
  // Never mistake Model Picker ("Xem mức sử dụng" / "View usage" row) for the Usage Popover!
  if (text.includes("Xem mức sử dụng") || text.includes("View usage")) return false;
  const hasLimitRow =
    text.includes("Hạn mức tuần") ||
    text.includes("Weekly limit") ||
    text.includes("Hạn mức 5 giờ") ||
    text.includes("5-hour limit");
  if (hasLimitRow) return true;
  const hasUsageHeader = text.includes("Mức sử dụng") || /\bUsage\b/.test(text);
  const hasModelGroup =
    text.includes("Mô hình Gemini") ||
    text.includes("Gemini models") ||
    text.includes("Mô hình Claude") ||
    text.includes("Claude models") ||
    text.includes("Claude and GPT");
  return hasUsageHeader && hasModelGroup;
}

function isModelPickerContainer(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.id === EFFORT_POPOVER_ID || el.closest(`#${EFFORT_POPOVER_ID}`)) return false;
  if (el.closest(".settings-modal-container")) return false;
  // Tuyệt đối không nhận nhầm popup lệnh `/`, `@` hoặc popover Teamwork là Model Picker
  if (
    el.matches('[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]') ||
    el.closest('[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]') ||
    el.querySelector('[data-mention-menu], [data-teamswarm-option], .amd-ts-native-slash-opt')
  ) {
    return false;
  }
  const text = el.textContent || "";
  if (text.length < 15 || text.length > 6000) return false;
  if (isUsagePopoverText(text)) return false;

  const isExplicitPanel = el.matches('[data-testid="model-selector-panel"]');
  const hasUsageRow = text.includes("Xem mức sử dụng") || text.includes("View usage");
  const rows = el.querySelectorAll('button, [role="menuitem"], [role="option"], div[tabindex]');
  let modelRows = 0;
  let slashHits = 0;
  for (const row of rows) {
    const rt = (row.textContent || "").replace(/\s+/g, " ").trim();
    if (!rt) continue;
    const firstWord = rt.split(/\s+/)[0].replace(/^\//, "").toLowerCase();
    if (["goal", "compact", "schedule", "browser", "plan", "grill-me", "teamwork", "learn", "teamswarm"].includes(firstWord)) {
      slashHits += 1;
      if (slashHits >= 2 && !isExplicitPanel && !hasUsageRow) return false;
    }
    if (
      rt.length <= 120 &&
      (rt.startsWith("Gemini ") ||
        rt.startsWith("Claude ") ||
        rt.startsWith("Orchestrator") ||
        rt.startsWith("Groq ·"))
    ) {
      modelRows += 1;
    }
  }
  if (!isExplicitPanel && modelRows < 2 && !(modelRows >= 1 && hasUsageRow)) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width >= 200 && rect.width <= 540 && rect.height >= 120 && rect.height <= 820;
}

function findModelPickerPopups(targetDoc = document) {
  const candidates = targetDoc.querySelectorAll(
    '[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], [data-base-ui-popup], div[class*="popover"], div[class*="rounded-xl"][class*="border"], div[class*="rounded-lg"][class*="shadow"]'
  );
  const found = [];
  for (const node of candidates) {
    if (!isModelPickerContainer(node)) continue;
    if (found.some((existing) => existing.contains(node))) {
      const idx = found.findIndex((existing) => existing.contains(node));
      if (idx >= 0) found[idx] = node;
    } else if (!found.some((existing) => node.contains(existing))) {
      found.push(node);
    }
  }
  return found;
}

function collectProviderNativeItems(popup, providerLabel) {
  const items = [];
  let routerSlotEl = null;
  const prefix = `${providerLabel} ·`;
  const clickables = popup.querySelectorAll('button, [role="menuitem"], [role="option"], div[tabindex]');
  for (const el of clickables) {
    if (el.hasAttribute(PICKER_DIRECT_ATTR) || el.closest(`[${PICKER_DIRECT_ATTR}]`)) continue;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!text.startsWith(prefix)) continue;
    if (items.some((x) => x.el.contains(el)) || (routerSlotEl && routerSlotEl.contains(el))) continue;
    if (text.startsWith(`${providerLabel} · Active`)) {
      routerSlotEl = el;
    } else {
      const clean = cleanModelLabel(text, providerLabel);
      const isSelected =
        el.getAttribute("aria-selected") === "true" ||
        el.getAttribute("data-selected") === "true" ||
        Boolean(el.querySelector('svg path[d*="20 6"], svg path[d*="M5 12"], [data-checked="true"]'));
      items.push({ el, text, clean, normKey: normalizeModelKey(clean), isSelected });
    }
  }
  return { items, routerSlotEl };
}

function findUsageRowInPicker(popup) {
  const nodes = popup.querySelectorAll('button, [role="menuitem"], [role="option"], div');
  for (const el of nodes) {
    if (el.children.length > 5) continue;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (txt === "Xem mức sử dụng" || txt === "View usage" || txt.startsWith("Xem mức sử dụng") || txt.startsWith("View usage")) {
      const rect = el.getBoundingClientRect();
      if (rect.height > 18 && rect.height < 64) {
        return el;
      }
    }
  }
  return null;
}

function buildDeduplicatedModels(providerId, providerLabel, nativeItems) {
  const st = gemini.status();
  const statusModels = (Array.isArray(st.externalModels) ? st.externalModels : []).filter(
    (m) => m.providerId === providerId && (!m.maxTokens || m.maxTokens >= 16_384) && !String(m.modelId || "").toLowerCase().includes("allam-")
  );

  const list = [];
  const seenKeys = new Set();

  for (const m of statusModels) {
    const shortName = cleanModelLabel(m.displayName, providerLabel);
    const normKey = normalizeModelKey(shortName);
    const normRemote = normalizeModelKey(m.modelId);
    if (!normKey || seenKeys.has(normKey)) continue;
    seenKeys.add(normKey);
    seenKeys.add(normRemote);

    const nativeMatch = nativeItems.find(
      (item) =>
        item.normKey === normKey ||
        item.normKey === normRemote ||
        item.normKey.includes(normKey) ||
        normKey.includes(item.normKey)
    );

    list.push({
      providerId,
      providerLabel,
      modelId: m.modelId,
      shortName,
      normKey,
      supportsThinking: Boolean(m.supportsThinking),
      nativeEl: nativeMatch?.el || null,
      nativeSelected: Boolean(nativeMatch?.isSelected)
    });
  }

  // Strict: never fall back to stale native DOM items when the API key is invalid/empty
  return list;
}

function inspectNativeModelRowMetrics(popup, insertParent) {
  const candidates = popup.querySelectorAll('button, [role="menuitem"], [role="option"], div[tabindex]');
  let sampleRow = null;
  for (const el of candidates) {
    if (el.hasAttribute(PICKER_DIRECT_ATTR) || el.hasAttribute(HIDDEN_EXTERNAL_ITEM_ATTR)) continue;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (
      txt.startsWith("Claude Sonnet") ||
      txt.startsWith("Claude Opus") ||
      txt.startsWith("Gemini 4 Carbon") ||
      txt.startsWith("Gemini 4 Hydrogen") ||
      txt.startsWith("Gemini 4 Neon")
    ) {
      const r = el.getBoundingClientRect();
      if (r.height >= 20 && r.height <= 46 && r.width >= 150) {
        sampleRow = el;
        if (txt.startsWith("Claude")) break;
      }
    }
  }
  if (!sampleRow) return null;

  const rowRect = sampleRow.getBoundingClientRect();
  const rowCs = getComputedStyle(sampleRow);
  const parentRect = (insertParent || sampleRow.parentElement || popup).getBoundingClientRect();
  const parentCs = getComputedStyle(insertParent || sampleRow.parentElement || popup);
  const parentContentLeft =
    parentRect.left + (parseFloat(parentCs.borderLeftWidth) || 0) + (parseFloat(parentCs.paddingLeft) || 0);
  const parentContentRight =
    parentRect.right - (parseFloat(parentCs.borderRightWidth) || 0) - (parseFloat(parentCs.paddingRight) || 0);

  // Locate leading brand icon SVG (left half of row) & trailing chevron/check SVG (right half of row)
  const svgs = Array.from(sampleRow.querySelectorAll("svg"));
  let brandSvg = null;
  let trailingSvg = null;
  for (const s of svgs) {
    const sr = s.getBoundingClientRect();
    if (sr.width < 8 || sr.height < 8) continue;
    if (!brandSvg && sr.left < rowRect.left + rowRect.width * 0.35) {
      brandSvg = s;
    } else if (sr.right > rowRect.left + rowRect.width * 0.65) {
      trailingSvg = s;
    }
  }

  // Find name span & effort span inside sampleRow
  let nameNode = null;
  let effortNode = null;
  const leafNodes = sampleRow.querySelectorAll("span, div, p");
  for (const n of leafNodes) {
    if (n.children.length > 0) continue;
    const t = (n.textContent || "").trim();
    if (!t) continue;
    if (!nameNode && (t.includes("Claude") || t.includes("Gemini"))) {
      nameNode = n;
    } else if (!effortNode && (t === "Low" || t === "Medium" || t === "High")) {
      effortNode = n;
    }
  }

  const nameCs = nameNode ? getComputedStyle(nameNode) : rowCs;
  const effortCs = effortNode ? getComputedStyle(effortNode) : null;
  const popupCs = getComputedStyle(popup);
  const brandRect = brandSvg ? brandSvg.getBoundingClientRect() : null;
  const nameRect = nameNode ? measureTextContentRect(nameNode) : null;
  const effortRect = effortNode ? measureTextContentRect(effortNode) : null;
  const trailingRect = trailingSvg ? trailingSvg.getBoundingClientRect() : null;

  const iconSize = brandRect ? Math.max(12, Math.min(18, Math.round(brandRect.width))) : 14;
  const padLeft = brandRect
    ? Math.max(0, Math.round(brandRect.left - parentContentLeft))
    : Math.max(0, Math.round(parseFloat(rowCs.paddingLeft) || 8));
  const padRight = trailingRect
    ? Math.max(0, Math.round(parentContentRight - trailingRect.right))
    : Math.max(0, Math.round(parseFloat(rowCs.paddingRight) || 8));
  const iconToNameGap =
    brandRect && nameRect ? Math.max(4, Math.min(14, Math.round(nameRect.left - brandRect.right))) : 8;
  const nameToEffortGap =
    nameRect && effortRect ? Math.max(4, Math.min(12, Math.round(effortRect.left - nameRect.right))) : 6;

  // Ensure the effort label matches native muted tone (never full bright white like the model name!)
  let resolvedEffortColor = effortCs ? effortCs.color : "";
  let resolvedEffortOpacity = effortCs ? effortCs.opacity : "1";
  if (!resolvedEffortColor || (resolvedEffortColor === nameCs.color && Number(resolvedEffortOpacity) >= 0.92)) {
    resolvedEffortColor = "rgba(255, 255, 255, 0.48)";
    resolvedEffortOpacity = "1";
  }

  return {
    rowHeight: Math.round(rowRect.height),
    paddingTop: rowCs.paddingTop,
    paddingBottom: rowCs.paddingBottom,
    padLeft,
    padRight,
    borderRadius: rowCs.borderRadius,
    fontFamily: nameCs.fontFamily || rowCs.fontFamily,
    nameFontSize: nameCs.fontSize,
    nameFontWeight: nameCs.fontWeight,
    nameLineHeight: nameCs.lineHeight,
    nameLetterSpacing: nameCs.letterSpacing,
    nameColor: nameCs.color,
    effortFontSize: effortCs ? effortCs.fontSize : nameCs.fontSize,
    effortFontWeight: "400",
    effortColor: resolvedEffortColor,
    effortOpacity: resolvedEffortOpacity,
    iconSize,
    iconToNameGap,
    nameToEffortGap,
    popupBg:
      popupCs.backgroundColor && popupCs.backgroundColor !== "rgba(0, 0, 0, 0)" && popupCs.backgroundColor !== "transparent"
        ? popupCs.backgroundColor
        : "",
    popupBorder: popupCs.borderWidth && parseFloat(popupCs.borderWidth) > 0 ? popupCs.border : "",
    popupRadius: popupCs.borderRadius && parseFloat(popupCs.borderRadius) > 0 ? popupCs.borderRadius : "",
    popupShadow: popupCs.boxShadow && popupCs.boxShadow !== "none" ? popupCs.boxShadow : "",
    popupBackdrop: popupCs.backdropFilter && popupCs.backdropFilter !== "none" ? popupCs.backdropFilter : ""
  };
}

function enhanceModelPickerPopups(targetDoc = document) {
  const popups = findModelPickerPopups(targetDoc);
  if (popups.length === 0) {
    if (activeEffortPopover && (activeEffortPopover.ownerDocument || document) === targetDoc) {
      closeEffortPopoverImmediate();
    }
    return;
  }

  const now = Date.now();
  if (now - lastPickerRefreshAt > 20_000) {
    const hasKey =
      String(settings.groqApiKey || "").trim() !== "" ||
      String(settings.openaiApiKey || "").trim() !== "";
    if (hasKey && typeof gemini.refreshModels === "function") {
      lastPickerRefreshAt = now;
      void gemini.refreshModels(false);
    }
  }

  const groqValid = isProviderValidForDisplay("groq");
  const openAiValid = isProviderValidForDisplay("openai");
  const openaiLabel = String(settings.openaiLabel || "OpenAI-Compatible").trim() || "OpenAI-Compatible";

  const providersToRender = [
    { id: "groq", label: "Groq", enabled: groqValid },
    { id: "openai", label: openaiLabel, enabled: openAiValid }
  ];

  const activeTriggerModel = readActiveTriggerModelNorm(targetDoc);

  for (const popup of popups) {
    for (const prov of providersToRender) {
      const { items: nativeItems, routerSlotEl } = collectProviderNativeItems(popup, prov.label);

      if (routerSlotEl) {
        routerSlotEl.setAttribute(HIDDEN_EXTERNAL_ITEM_ATTR, "1");
        routerSlotEl.style.setProperty("display", "none", "important");
      }
      for (const item of nativeItems) {
        item.el.setAttribute(HIDDEN_EXTERNAL_ITEM_ATTR, "1");
        item.el.style.setProperty("display", "none", "important");
      }

      const models = prov.enabled ? buildDeduplicatedModels(prov.id, prov.label, nativeItems) : [];
      const sig = models
        .map((m) => {
          const eff = m.supportsThinking ? getModelEffort(prov.id, m.modelId) : "";
          const chk = m.nativeSelected || (activeTriggerModel && activeTriggerModel === m.normKey) ? 1 : 0;
          return `${m.modelId}:${eff}:${chk}`;
        })
        .join("|");

      const existingRows = popup.querySelectorAll(`[${PICKER_DIRECT_ATTR}="${prov.id}"]`);
      if (!prov.enabled || models.length === 0) {
        existingRows.forEach((el) => el.remove());
        popup.removeAttribute(`data-amd-sig-${prov.id}`);
        continue;
      }

      const sigAttr = `data-amd-sig-${prov.id}`;
      if (existingRows.length === models.length && popup.getAttribute(sigAttr) === sig) {
        continue;
      }

      existingRows.forEach((el) => el.remove());
      popup.setAttribute(sigAttr, sig);

      let insertParent = null;
      let insertBeforeNode = null;
      const anchorNative = nativeItems[0]?.el || routerSlotEl;
      if (anchorNative && anchorNative.parentElement) {
        insertParent = anchorNative.parentElement;
        insertBeforeNode = anchorNative;
      } else {
        const usageRow = findUsageRowInPicker(popup);
        if (usageRow && usageRow.parentElement) {
          insertParent = usageRow.parentElement;
          insertBeforeNode = usageRow;
        } else {
          insertParent = popup;
        }
      }

      const rowMetrics = inspectNativeModelRowMetrics(popup, insertParent);

      for (const model of models) {
        const isChecked =
          model.nativeSelected ||
          (activeTriggerModel !== "" && activeTriggerModel === model.normKey) ||
          (lastSelectedModelKey !== "" &&
            lastSelectedModelKey === `${prov.id}:${model.modelId}` &&
            activeTriggerModel === "groqactive");

        const row = document.createElement("button");
        row.type = "button";
        row.setAttribute("role", "menuitem");
        row.setAttribute(PICKER_DIRECT_ATTR, prov.id);
        row.className = "amd-groq-direct-row";
        if (rowMetrics) {
          row.style.minHeight = `${rowMetrics.rowHeight}px`;
          row.style.paddingTop = rowMetrics.paddingTop;
          row.style.paddingBottom = rowMetrics.paddingBottom;
          row.style.paddingLeft = `${rowMetrics.padLeft}px`;
          row.style.paddingRight = `${rowMetrics.padRight}px`;
          if (rowMetrics.borderRadius) row.style.borderRadius = rowMetrics.borderRadius;
          if (rowMetrics.fontFamily) row.style.fontFamily = rowMetrics.fontFamily;
          if (rowMetrics.nameFontSize) row.style.fontSize = rowMetrics.nameFontSize;
          if (rowMetrics.nameLineHeight) row.style.lineHeight = rowMetrics.nameLineHeight;
        }

        const left = document.createElement("div");
        left.className = "amd-groq-direct-left";
        if (rowMetrics) left.style.gap = `${rowMetrics.iconToNameGap}px`;

        if (prov.id === "groq") {
          const img = document.createElement("img");
          img.src = GROQ_ICON_DATA_URI;
          img.alt = "Groq";
          img.className = "amd-groq-icon";
          if (rowMetrics?.iconSize) {
            img.style.width = `${rowMetrics.iconSize}px`;
            img.style.height = `${rowMetrics.iconSize}px`;
          }
          left.appendChild(img);
        } else {
          const ic = document.createElement("span");
          ic.innerHTML = OPENAI_ICON_SVG;
          ic.style.display = "inline-flex";
          left.appendChild(ic);
        }

        const labelWrap = document.createElement("span");
        labelWrap.style.display = "inline-flex";
        labelWrap.style.alignItems = "baseline";
        labelWrap.style.minWidth = "0";
        labelWrap.style.gap = `${rowMetrics?.nameToEffortGap ?? 6}px`;

        const nameSpan = document.createElement("span");
        nameSpan.className = "amd-groq-direct-name";
        nameSpan.textContent = model.shortName;
        if (rowMetrics) {
          if (rowMetrics.nameFontSize) nameSpan.style.fontSize = rowMetrics.nameFontSize;
          if (rowMetrics.nameFontWeight) nameSpan.style.fontWeight = rowMetrics.nameFontWeight;
          if (rowMetrics.nameLineHeight) nameSpan.style.lineHeight = rowMetrics.nameLineHeight;
          if (rowMetrics.nameLetterSpacing) nameSpan.style.letterSpacing = rowMetrics.nameLetterSpacing;
          if (rowMetrics.nameColor) nameSpan.style.color = rowMetrics.nameColor;
        }
        labelWrap.appendChild(nameSpan);

        if (model.supportsThinking) {
          const effort = getModelEffort(prov.id, model.modelId);
          const effSpan = document.createElement("span");
          effSpan.className = "amd-groq-direct-effort";
          effSpan.setAttribute("translate", "no");
          effSpan.textContent = EFFORT_LABELS[effort];
          if (rowMetrics) {
            if (rowMetrics.effortFontSize) effSpan.style.fontSize = rowMetrics.effortFontSize;
            effSpan.style.fontWeight = "400";
            if (rowMetrics.effortColor) effSpan.style.color = rowMetrics.effortColor;
            if (rowMetrics.effortOpacity && rowMetrics.effortOpacity !== "1") {
              effSpan.style.opacity = rowMetrics.effortOpacity;
            }
          }
          labelWrap.appendChild(effSpan);
        }

        left.appendChild(labelWrap);
        row.appendChild(left);

        const right = document.createElement("div");
        right.className = "amd-groq-direct-right";
        if (isChecked) {
          const checkWrap = document.createElement("span");
          checkWrap.style.display = "inline-flex";
          checkWrap.style.alignItems = "center";
          checkWrap.innerHTML = CHECK_SVG;
          right.appendChild(checkWrap);
        } else if (model.supportsThinking) {
          const chev = document.createElement("span");
          chev.style.display = "inline-flex";
          chev.style.alignItems = "center";
          chev.innerHTML = CHEVRON_RIGHT_SVG;
          right.appendChild(chev);
        }
        if (right.childNodes.length > 0) {
          row.appendChild(right);
        }

        if (model.supportsThinking) {
          row.addEventListener("pointerenter", () => {
            openEffortPopover(row, model, routerSlotEl, rowMetrics);
          });
          row.addEventListener("pointerleave", () => {
            scheduleCloseEffortPopover(150);
          });
        } else {
          row.addEventListener("pointerenter", () => {
            closeEffortPopoverImmediate();
          });
        }

        row.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          activateExternalModel(model, routerSlotEl);
        });

        if (insertBeforeNode && insertBeforeNode.parentElement === insertParent) {
          insertParent.insertBefore(row, insertBeforeNode);
        } else {
          insertParent.appendChild(row);
        }
      }

      // Close Groq effort popover immediately if user moves pointer onto any native non-Groq row in this popup
      if (!popup.hasAttribute("data-amd-effort-guard")) {
        popup.setAttribute("data-amd-effort-guard", "1");
        popup.addEventListener("pointerover", (ev) => {
          if (!activeEffortPopover) return;
          const t = ev.target;
          if (t instanceof Element && !t.closest(`[${PICKER_DIRECT_ATTR}]`)) {
            closeEffortPopoverImmediate();
          }
        });
      }
    }
  }
}

function isNativeNonGroqModelText(text) {
  return (
    text.includes("Gemini") ||
    text.includes("Claude") ||
    text.includes("Orchestrator") ||
    text.includes("Opus") ||
    text.includes("Sonnet")
  );
}

function stripTriggerEffortSuffix(text) {
  return String(text || "").replace(/\s+(?:Low|Medium|High)\s*$/i, "").trim();
}

function getButtonBaseTextWithoutInjectedEffort(btn) {
  let out = "";
  const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
  let tn;
  while ((tn = walker.nextNode())) {
    const p = tn.parentElement;
    if (p && p.hasAttribute("data-amd-groq-trigger-effort")) continue;
    out += tn.nodeValue || "";
  }
  return out.replace(/\s+/g, " ").trim();
}

function findGroqModelForTriggerText(baseText) {
  const st = gemini.status();
  const extModels = Array.isArray(st.externalModels) ? st.externalModels : [];
  if (baseText.includes("Groq · Active")) {
    if (lastSelectedModelInfo && lastSelectedModelInfo.providerId === "groq") {
      return lastSelectedModelInfo;
    }
    const sel = st.selectedExternalModel;
    if (sel && sel.providerId === "groq") {
      const m = extModels.find((x) => x.providerId === "groq" && x.modelId === sel.modelId);
      if (m) return { ...m, shortName: cleanModelLabel(m.displayName, "Groq") };
    }
    return null;
  }
  const clean = stripTriggerEffortSuffix(cleanModelLabel(baseText, "Groq"));
  const norm = normalizeModelKey(clean);
  if (!norm) return null;
  for (const m of extModels) {
    if (m.providerId !== "groq") continue;
    const mClean = cleanModelLabel(m.displayName, "Groq");
    const mNorm = normalizeModelKey(mClean);
    const rNorm = normalizeModelKey(m.modelId);
    if (mNorm === norm || rNorm === norm || mNorm.includes(norm) || norm.includes(mNorm)) {
      return { ...m, shortName: mClean };
    }
  }
  // Heuristic fallback for known reasoning models even before status hydrates
  const lower = clean.toLowerCase();
  const heuristicThinking = lower.includes("gpt oss") || lower.includes("qwen3") || lower.includes("r1");
  return { providerId: "groq", modelId: clean, shortName: clean, supportsThinking: heuristicThinking };
}

function readActiveTriggerModelNorm(targetDoc = document) {
  const buttons = targetDoc.querySelectorAll('button, [role="button"]');
  for (const btn of buttons) {
    if (btn.hasAttribute(PICKER_DIRECT_ATTR)) continue;
    const text = getButtonBaseTextWithoutInjectedEffort(btn);
    if (!text.startsWith("Groq ·") || isNativeNonGroqModelText(text)) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 380) continue;
    if (text.includes("Groq · Active")) return "groqactive";
    return normalizeModelKey(stripTriggerEffortSuffix(cleanModelLabel(text, "Groq")));
  }
  return "";
}

function enhanceChatModelTriggerIcon(targetDoc = document) {
  // Step 1: Strictly remove stale Groq icons & effort badges from ANY button that switched away from Groq
  targetDoc
    .querySelectorAll("img[data-amd-groq-trigger-icon], span[data-amd-groq-trigger-effort]")
    .forEach((node) => {
      const btn = node.closest('button, [role="button"]') || node.parentElement;
      if (!btn) {
        node.remove();
        return;
      }
      const text = getButtonBaseTextWithoutInjectedEffort(btn);
      const stillGroq = (text.startsWith("Groq ·") || text === "Groq") && !isNativeNonGroqModelText(text);
      const hasNativeBrandSvg = Boolean(
        btn.querySelector("svg[class*='star'], svg path[fill*='url('], svg linearGradient")
      );
      if (!stillGroq || hasNativeBrandSvg) {
        node.remove();
      }
    });

  // Step 2: Inject Groq icon + native-style Reasoning Effort label (Low/Medium/High) ONLY on the active Groq button
  const buttons = targetDoc.querySelectorAll('button, [role="button"]');
  for (const btn of buttons) {
    if (btn.hasAttribute(PICKER_DIRECT_ATTR) || btn.closest(`#${EFFORT_POPOVER_ID}`)) continue;
    const text = getButtonBaseTextWithoutInjectedEffort(btn);
    if (!text.startsWith("Groq ·") || isNativeNonGroqModelText(text)) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 380) continue;

    let img = btn.querySelector("img[data-amd-groq-trigger-icon]");
    if (!img) {
      img = targetDoc.createElement("img");
      img.setAttribute("data-amd-groq-trigger-icon", "1");
      img.src = GROQ_ICON_DATA_URI;
      img.alt = "Groq";
      img.className = "amd-groq-icon";
      img.style.width = "14px";
      img.style.height = "14px";
      img.style.marginRight = "4px";
      btn.insertBefore(img, btn.firstChild);
    }

    const matchedModel = findGroqModelForTriggerText(text);

    if (text.includes("Groq · Active") && matchedModel?.shortName) {
      const walker = targetDoc.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = walker.nextNode())) {
        if (tn.parentElement?.hasAttribute("data-amd-groq-trigger-effort")) continue;
        if (tn.nodeValue && tn.nodeValue.includes("Groq · Active")) {
          tn.nodeValue = `Groq · ${matchedModel.shortName}`;
        }
      }
    }

    let effortEl = btn.querySelector("span[data-amd-groq-trigger-effort]");
    if (matchedModel?.supportsThinking) {
      const eff = getModelEffort("groq", matchedModel.modelId);
      const effText = EFFORT_LABELS[eff];
      if (!effortEl) {
        effortEl = targetDoc.createElement("span");
        effortEl.setAttribute("data-amd-groq-trigger-effort", "1");
        effortEl.setAttribute("translate", "no");
        effortEl.className = "amd-groq-trigger-effort";
        // Insert right before the trailing dropdown chevron SVG (same placement as "Gemini 4 Neon High v")
        const svgs = btn.querySelectorAll("svg");
        const trailingChevron = svgs.length > 0 ? svgs[svgs.length - 1] : null;
        if (trailingChevron && trailingChevron.parentElement === btn) {
          btn.insertBefore(effortEl, trailingChevron);
        } else if (trailingChevron && trailingChevron.parentElement) {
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

// ===========================================================================
// 3. Usage Popover ("Xem mức sử dụng") — Pixel-aligned & Real Token/Quota Data!
// ===========================================================================

const USAGE_SECTION_ATTR = "data-amd-usage-groq-section";
const USAGE_POPOVER_ATTR = "data-amd-usage-popover";
const USAGE_HIDE_UPSELL_ATTR = "data-amd-usage-hide-upsell";
const SETTINGS_QUOTA_ATTR = "data-amd-settings-quota-group";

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
    if (node.closest(`[${USAGE_SECTION_ATTR}]`)) continue;
    const ownText = (node.textContent || "").trim();
    if (!ownText || ownText.length > 260) continue;
    const matchesCue =
      ownText.includes("Nâng cấp lên AI Ultra") ||
      ownText.includes("Upgrade to AI Ultra") ||
      ownText.includes("Hạn mức cao hơn với AI") ||
      ownText.includes("Higher limits with AI");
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
    block.setAttribute(USAGE_HIDE_UPSELL_ATTR, "1");

    // Also hide the horizontal divider immediately above the upsell block if present
    const prev = block.previousElementSibling;
    if (prev && prev !== popover && !hasUsageCoreContent(prev.textContent || "")) {
      const prevTxt = (prev.textContent || "").trim();
      const prevRect = prev.getBoundingClientRect();
      if (
        prev.getAttribute("role") === "separator" ||
        prev.tagName === "HR" ||
        (prevTxt === "" && prevRect.height <= 4)
      ) {
        prev.setAttribute(USAGE_HIDE_UPSELL_ATTR, "1");
      }
    }
  }
}

function findUsagePopovers(targetDoc = document) {
  const candidates = targetDoc.querySelectorAll(
    '[role="dialog"], [role="menu"], [data-radix-popper-content-wrapper], [data-base-ui-popup], div[class*="rounded-xl"][class*="border"], div[class*="rounded-lg"][class*="shadow"]'
  );
  const found = [];
  for (const node of candidates) {
    if (node.id === EFFORT_POPOVER_ID || node.closest(".settings-modal-container")) continue;
    // Only exclude the outer Model Picker panel itself; NEVER exclude with closest() because
    // Base UI renders the "Mức sử dụng" submenu inside the model picker subtree!
    if (node.matches('[data-testid="model-selector-panel"]') || node.querySelector('[data-testid="model-selector-panel"]')) {
      continue;
    }
    const text = node.textContent || "";
    if (text.length < 30 || text.length > 3500) continue;
    if (!isUsagePopoverText(text)) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 180 || rect.width > 520 || rect.height < 100 || rect.height > 780) continue;
    if (found.some((existing) => existing.contains(node))) {
      const idx = found.findIndex((existing) => existing.contains(node));
      if (idx >= 0) found[idx] = node;
    } else if (!found.some((existing) => node.contains(existing))) {
      found.push(node);
    }
  }
  return found;
}

function inspectUsageNativeMetrics(popover) {
  const nodes = popover.querySelectorAll("div, span, h3, h4, p");
  let sampleTitle = null;
  let sampleRowLabel = null;
  let samplePctNode = null;
  let sampleResetNode = null;
  for (const n of nodes) {
    if (n.closest(`[${USAGE_SECTION_ATTR}]`)) continue;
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

  // Locate the native group wrapper that directly holds both Gemini & Claude sections,
  // plus the last native section inside it so Groq is always inserted right after Claude/Gemini.
  let host = popover;
  let insertAfterNode = null;
  if (sampleTitle) {
    let sectionNode = sampleTitle.parentElement;
    while (sectionNode && sectionNode.parentElement && sectionNode.parentElement !== popover) {
      const parentText = sectionNode.parentElement.textContent || "";
      if (
        (parentText.includes("Mô hình Gemini") || parentText.includes("Gemini models")) &&
        (parentText.includes("Mô hình Claude") || parentText.includes("Claude and GPT") || parentText.includes("Claude models"))
      ) {
        host = sectionNode.parentElement;
        insertAfterNode = sectionNode;
        break;
      }
      sectionNode = sectionNode.parentElement;
    }
  }

  const hostRect = host.getBoundingClientRect();
  const hostCs = getComputedStyle(host);
  const hostContentLeft =
    hostRect.left + (parseFloat(hostCs.borderLeftWidth) || 0) + (parseFloat(hostCs.paddingLeft) || 0);
  const hostContentRight =
    hostRect.right - (parseFloat(hostCs.borderRightWidth) || 0) - (parseFloat(hostCs.paddingRight) || 0);

  // Measure REAL rendered text glyph left edge via Range API (ignores container internal padding!)
  const titleTextRect = sampleTitle ? measureTextContentRect(sampleTitle) : null;
  const rowTextRect = sampleRowLabel ? measureTextContentRect(sampleRowLabel) : null;
  const targetLeft = titleTextRect ? titleTextRect.left : rowTextRect ? rowTextRect.left : hostContentLeft + 12;

  // Measure REAL rendered progress ring SVG right edge & diameter
  let sampleRingSvg = null;
  const allSvgs = Array.from(popover.querySelectorAll("svg")).filter(
    (s) => !s.closest(`[${USAGE_SECTION_ATTR}]`)
  );
  for (let i = allSvgs.length - 1; i >= 0; i -= 1) {
    const sr = allSvgs[i].getBoundingClientRect();
    if (sr.width >= 10 && sr.width <= 24 && sr.height >= 10 && sr.height <= 24 && sr.right > hostRect.left + hostRect.width * 0.6) {
      sampleRingSvg = allSvgs[i];
      break;
    }
  }
  const ringRect = sampleRingSvg ? sampleRingSvg.getBoundingClientRect() : null;
  const pctRect = samplePctNode ? measureTextContentRect(samplePctNode) : null;

  const extraPadLeft = Math.max(0, Math.min(36, Math.round(targetLeft - hostContentLeft)));
  const extraPadRight = ringRect
    ? Math.max(0, Math.min(36, Math.round(hostContentRight - ringRect.right)))
    : extraPadLeft;
  const ringSize = ringRect ? Math.round(ringRect.width) : 15;
  const rightGap =
    ringRect && pctRect ? Math.max(4, Math.min(14, Math.round(ringRect.left - pctRect.right))) : 8;

  const titleCs = sampleTitle ? getComputedStyle(sampleTitle) : null;
  const rowCs = sampleRowLabel ? getComputedStyle(sampleRowLabel) : null;
  const pctCs = samplePctNode ? getComputedStyle(samplePctNode) : null;
  const resetCs = sampleResetNode ? getComputedStyle(sampleResetNode) : null;

  return {
    host,
    insertAfterNode,
    extraPadLeft,
    extraPadRight,
    ringSize,
    rightGap,
    titleFontSize: titleCs?.fontSize || "",
    titleFontWeight: titleCs?.fontWeight || "",
    titleLineHeight: titleCs?.lineHeight || "",
    titleColor: titleCs?.color || "",
    rowFontSize: rowCs?.fontSize || "",
    rowFontWeight: rowCs?.fontWeight || "",
    rowLineHeight: rowCs?.lineHeight || "",
    rowColor: rowCs?.color || "",
    pctFontSize: pctCs?.fontSize || "",
    pctFontWeight: pctCs?.fontWeight || "",
    pctColor: pctCs?.color || "",
    resetFontSize: resetCs?.fontSize || "",
    resetColor: resetCs?.color || ""
  };
}

function buildNativeUsageProviderBlock(quota, metrics) {
  const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
  const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;

  const section = document.createElement("div");
  section.className = "amd-usage-native-group";
  section.setAttribute(USAGE_SECTION_ATTR, quota.providerId);
  section.style.paddingLeft = `${metrics.extraPadLeft}px`;
  section.style.paddingRight = `${metrics.extraPadRight}px`;

  const title = document.createElement("div");
  title.className = "amd-usage-native-title";
  title.textContent = quota.providerId === "groq" ? "Mô hình Groq" : `Mô hình ${quota.providerLabel}`;
  if (metrics.titleFontSize) title.style.fontSize = metrics.titleFontSize;
  if (metrics.titleFontWeight) title.style.fontWeight = metrics.titleFontWeight;
  if (metrics.titleLineHeight) title.style.lineHeight = metrics.titleLineHeight;
  if (metrics.titleColor) title.style.color = metrics.titleColor;

  const applyRowStyle = (rowEl, rightEl, resetEl) => {
    if (metrics.rowFontSize) rowEl.style.fontSize = metrics.rowFontSize;
    if (metrics.rowFontWeight) rowEl.style.fontWeight = metrics.rowFontWeight;
    if (metrics.rowLineHeight) rowEl.style.lineHeight = metrics.rowLineHeight;
    if (metrics.rowColor) rowEl.style.color = metrics.rowColor;
    if (rightEl) {
      rightEl.style.gap = `${metrics.rightGap}px`;
      if (metrics.pctFontSize) rightEl.style.fontSize = metrics.pctFontSize;
      if (metrics.pctFontWeight) rightEl.style.fontWeight = metrics.pctFontWeight;
      if (metrics.pctColor) rightEl.style.color = metrics.pctColor;
    }
    if (resetEl) {
      if (metrics.resetFontSize) resetEl.style.fontSize = metrics.resetFontSize;
      if (metrics.resetColor) resetEl.style.color = metrics.resetColor;
    }
  };

  // Row 1: Daily Request Limit + real token usage count today
  const daySubParts = [];
  if (quota.todayRequests > 0 || quota.todayTokens > 0) {
    daySubParts.push(`Đã dùng ${quota.todayRequests} lượt · ${formatCompactTokens(quota.todayTokens)} token`);
  } else if (quota.requestsLimit) {
    daySubParts.push(
      `Còn ${(quota.requestsRemaining ?? quota.requestsLimit).toLocaleString("vi-VN")} / ${quota.requestsLimit.toLocaleString("vi-VN")} lượt`
    );
  }
  if (quota.requestsResetText) {
    daySubParts.push(`Đặt lại sau ${quota.requestsResetText}`);
  }
  const daySubHtml =
    daySubParts.length > 0
      ? `<span class="amd-usage-native-reset">${daySubParts.join(" · ")}</span>`
      : "";

  const rowDay = document.createElement("div");
  rowDay.className = "amd-usage-native-row";
  rowDay.innerHTML = `
    <div class="amd-usage-native-left">
      <span>Hạn mức ngày</span>
      ${daySubHtml}
    </div>
    <div class="amd-usage-native-right">
      <span>Còn ${reqPct}%</span>
      ${createNativeQuotaRingSvg(reqPct, metrics.ringSize)}
    </div>
  `;
  applyRowStyle(
    rowDay,
    rowDay.querySelector(".amd-usage-native-right"),
    rowDay.querySelector(".amd-usage-native-reset")
  );

  // Row 2: Per-minute Token Limit (TPM)
  const minSubParts = [];
  if (quota.tokensLimit && quota.tokensRemaining !== undefined) {
    minSubParts.push(`${formatCompactTokens(quota.tokensRemaining)} / ${formatCompactTokens(quota.tokensLimit)} token`);
  }
  if (quota.tokensResetText) {
    minSubParts.push(`Đặt lại sau ${quota.tokensResetText}`);
  }
  const minSubHtml =
    minSubParts.length > 0
      ? `<span class="amd-usage-native-reset">${minSubParts.join(" · ")}</span>`
      : "";

  const rowMin = document.createElement("div");
  rowMin.className = "amd-usage-native-row";
  rowMin.innerHTML = `
    <div class="amd-usage-native-left">
      <span>Hạn mức phút</span>
      ${minSubHtml}
    </div>
    <div class="amd-usage-native-right">
      <span>Còn ${tokPct}%</span>
      ${createNativeQuotaRingSvg(tokPct, metrics.ringSize)}
    </div>
  `;
  applyRowStyle(
    rowMin,
    rowMin.querySelector(".amd-usage-native-right"),
    rowMin.querySelector(".amd-usage-native-reset")
  );

  section.append(title, rowDay, rowMin);
  return section;
}

function syncClaudeUsageHeading(root, hasOpenAiApi) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let tn;
  while ((tn = walker.nextNode())) {
    const parent = tn.parentElement;
    if (!parent || parent.closest(`[${USAGE_SECTION_ATTR}]`)) continue;
    const raw = tn.nodeValue || "";
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!hasOpenAiApi) {
      if (trimmed === "Mô hình Claude và GPT") {
        parent.setAttribute("data-amd-claude-orig", trimmed);
        tn.nodeValue = raw.replace("Mô hình Claude và GPT", "Mô hình Claude");
      } else if (trimmed === "Claude and GPT models") {
        parent.setAttribute("data-amd-claude-orig", trimmed);
        tn.nodeValue = raw.replace("Claude and GPT models", "Claude models");
      }
    } else {
      const orig = parent.getAttribute("data-amd-claude-orig");
      if (orig && (trimmed === "Mô hình Claude" || trimmed === "Claude models")) {
        tn.nodeValue = raw.replace(trimmed, orig);
        parent.removeAttribute("data-amd-claude-orig");
      }
    }
  }
}

function inspectSettingsQuotaMetrics(modal) {
  const rowLabels = Array.from(modal.querySelectorAll("div, span, p, h4, label")).filter((el) => {
    if (el.children.length > 0 || el.closest(`[${SETTINGS_QUOTA_ATTR}]`)) return false;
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
  // Find the bordered card wrapping both rows of this native model quota group
  let cardEl = null;
  let cur = lastLabel.parentElement;
  while (cur && cur !== modal) {
    const txt = cur.textContent || "";
    const has5h = txt.includes("Hạn mức 5 giờ còn lại") || txt.includes("5-hour limit remaining");
    const hasWeek = txt.includes("Hạn mức tuần còn lại") || txt.includes("Weekly limit remaining");
    if (has5h && hasWeek && cur.getBoundingClientRect().width >= 260) {
      const cs = getComputedStyle(cur);
      const hasBorder = (parseFloat(cs.borderTopWidth) || 0) > 0 || (parseFloat(cs.borderRadius) || 0) >= 6;
      if (hasBorder) {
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

  // Locate native header title span ("Mô hình Claude" / "Mô hình Gemini")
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

  // Find native row element, description element, percentage text element, and SVG ring inside cardEl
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
    if (/^\d+%$/.test(t)) {
      pctEl = el;
    } else if (t.length >= 12 && !t.includes("Hạn mức")) {
      descEl = el;
    }
  }

  let ringSvg = null;
  for (const s of cardEl.querySelectorAll("svg")) {
    const r = s.getBoundingClientRect();
    if (r.width >= 14 && r.width <= 30 && r.height >= 14 && r.height <= 30) {
      ringSvg = s;
      break;
    }
  }

  const cardCs = getComputedStyle(cardEl);
  const sectionCs = getComputedStyle(anchorSection);
  const titleCs = titleEl ? getComputedStyle(titleEl) : null;
  const labelCs = getComputedStyle(lastLabel);
  const descCs = descEl ? getComputedStyle(descEl) : null;
  const pctCs = pctEl ? getComputedStyle(pctEl) : null;
  const rowCs = sampleRow ? getComputedStyle(sampleRow) : null;
  const ringRect = ringSvg ? ringSvg.getBoundingClientRect() : null;

  let dividerColor = cardCs.borderColor || "rgba(255,255,255,0.1)";
  for (const child of cardEl.querySelectorAll("div")) {
    const cs = getComputedStyle(child);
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

function createSettingsRingSvg(pct, sizePx) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const sz = Math.max(16, Math.min(26, Math.round(Number(sizePx) || 20)));
  const r = 7;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const stroke = clamped <= 15 ? "#d96b6b" : clamped <= 40 ? "#d4a84f" : "#5fa86e";
  return `<svg width="${sz}" height="${sz}" viewBox="0 0 18 18" style="transform:rotate(-90deg);flex-shrink:0"><circle cx="9" cy="9" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.8"/><circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>`;
}

function buildSettingsQuotaGroupBlock(quota, metrics) {
  const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
  const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;

  const group = document.createElement("div");
  group.setAttribute(SETTINGS_QUOTA_ATTR, quota.providerId);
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
  titleSpan.textContent = quota.providerId === "groq" ? "Mô hình Groq" : `Mô hình ${quota.providerLabel}`;

  const infoSpan = document.createElement("span");
  infoSpan.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" style="opacity:0.65;display:block"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2V11.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="4.8" r="0.8" fill="currentColor"/></svg>`;
  infoSpan.style.display = "inline-flex";
  infoSpan.style.alignItems = "center";
  infoSpan.title =
    quota.providerId === "groq"
      ? "Hạn mức thực tế được đồng bộ trực tiếp từ API Groq theo từng lượt gọi và từng phút."
      : `Hạn mức thực tế được theo dõi trực tiếp từ nhà cung cấp ${quota.providerLabel}.`;
  header.append(titleSpan, infoSpan);

  const card = document.createElement("div");
  card.style.border = metrics.cardBorder;
  card.style.borderRadius = metrics.cardRadius;
  card.style.backgroundColor = metrics.cardBg;
  card.style.overflow = "hidden";
  card.style.width = "100%";
  card.style.boxSizing = "border-box";

  const makeRow = (labelText, descText, pct, hasDivider) => {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.justifyContent = "space-between";
    row.style.gap = "16px";
    row.style.paddingTop = metrics.rowPaddingTop;
    row.style.paddingBottom = metrics.rowPaddingBottom;
    row.style.paddingLeft = metrics.rowPaddingLeft;
    row.style.paddingRight = metrics.rowPaddingRight;
    if (hasDivider) {
      row.style.borderBottom = `1px solid ${metrics.dividerColor}`;
    }

    const leftCol = document.createElement("div");
    leftCol.style.display = "flex";
    leftCol.style.flexDirection = "column";
    leftCol.style.gap = "2px";
    leftCol.style.minWidth = "0";

    const lbl = document.createElement("div");
    lbl.textContent = labelText;
    lbl.style.fontSize = metrics.labelFontSize;
    lbl.style.fontWeight = metrics.labelFontWeight;
    lbl.style.lineHeight = metrics.labelLineHeight;
    lbl.style.color = metrics.labelColor;

    const desc = document.createElement("div");
    desc.textContent = descText;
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

    const pctEl = document.createElement("span");
    pctEl.textContent = `${pct}%`;
    pctEl.style.fontSize = metrics.pctFontSize;
    pctEl.style.fontWeight = metrics.pctFontWeight;
    pctEl.style.color = metrics.pctColor;
    pctEl.style.fontVariantNumeric = "tabular-nums";

    const ringWrap = document.createElement("span");
    ringWrap.style.display = "inline-flex";
    ringWrap.style.alignItems = "center";
    ringWrap.innerHTML = createSettingsRingSvg(pct, metrics.ringSize);

    rightCol.append(pctEl, ringWrap);
    row.append(leftCol, rightCol);
    return row;
  };

  const dayDescParts = [];
  if (quota.todayRequests > 0 || quota.todayTokens > 0) {
    dayDescParts.push(`Đã dùng ${quota.todayRequests} lượt · ${formatCompactTokens(quota.todayTokens)} token hôm nay`);
  } else if (quota.requestsLimit) {
    dayDescParts.push(
      `Còn ${(quota.requestsRemaining ?? quota.requestsLimit).toLocaleString("vi-VN")} / ${quota.requestsLimit.toLocaleString("vi-VN")} lượt hôm nay`
    );
  } else {
    dayDescParts.push("Hạn mức theo ngày của bạn đang sẵn sàng.");
  }
  if (quota.requestsResetText) {
    dayDescParts.push(`làm mới sau ${quota.requestsResetText}`);
  }

  const minDescParts = [];
  if (quota.tokensLimit && quota.tokensRemaining !== undefined) {
    minDescParts.push(
      `Còn ${formatCompactTokens(quota.tokensRemaining)} / ${formatCompactTokens(quota.tokensLimit)} token mỗi phút`
    );
  } else {
    minDescParts.push("Hạn mức token mỗi phút hiện đang đầy.");
  }
  if (quota.tokensResetText) {
    minDescParts.push(`làm mới sau ${quota.tokensResetText}`);
  }

  card.append(
    makeRow("Hạn mức ngày còn lại", dayDescParts.join(", "), reqPct, true),
    makeRow("Hạn mức phút còn lại", minDescParts.join(", "), tokPct, false)
  );

  group.append(header, card);
  return group;
}

function tryInjectIntoNativeSettingsModelsQuota() {
  if (isSupersededByAiProviders()) {
    cleanupSupersededDom();
    return;
  }
  const modal = document.querySelector(".settings-modal-container");
  if (!modal) return;

  const st = gemini.status();
  const groqValid = isProviderValidForDisplay("groq");
  const openAiValid = isProviderValidForDisplay("openai");
  const quotas = (Array.isArray(st.providerQuotas) ? st.providerQuotas : []).filter((q) =>
    q.providerId === "groq" ? groqValid : q.providerId === "openai" ? openAiValid : false
  );
  if (groqValid && !quotas.some((q) => q.providerId === "groq")) {
    quotas.unshift({
      providerId: "groq",
      providerLabel: "Groq",
      requestsRemainingPct: 100,
      tokensRemainingPct: 100,
      todayRequests: 0,
      todayTokens: 0,
      updatedAtMs: Date.now()
    });
  }

  const existing = modal.querySelectorAll(`[${SETTINGS_QUOTA_ATTR}]`);
  if (quotas.length === 0) {
    existing.forEach((el) => el.remove());
    modal.removeAttribute("data-amd-settings-quota-sig");
    return;
  }

  const sig = quotas
    .map(
      (q) =>
        `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
    )
    .join("|");
  if (modal.getAttribute("data-amd-settings-quota-sig") === sig && existing.length === quotas.length) {
    return;
  }

  const metrics = inspectSettingsQuotaMetrics(modal);
  if (!metrics || !metrics.anchorSection || !metrics.anchorSection.parentElement) return;

  existing.forEach((el) => el.remove());
  modal.setAttribute("data-amd-settings-quota-sig", sig);

  let anchor = metrics.anchorSection;
  for (const q of quotas) {
    const block = buildSettingsQuotaGroupBlock(q, metrics);
    anchor.after(block);
    anchor = block;
  }
}

function enhanceUsagePopovers(targetDoc = document) {
  const openAiValid = isProviderValidForDisplay("openai");
  // Also normalize "Mô hình Claude và GPT" -> "Mô hình Claude" everywhere (including Settings -> Models)
  if (targetDoc.body) syncClaudeUsageHeading(targetDoc.body, openAiValid);

  const popovers = findUsagePopovers(targetDoc);
  if (popovers.length === 0) return;

  const st = gemini.status();
  const groqValid = isProviderValidForDisplay("groq");

  // Only show usage quotas for providers whose API key is genuinely valid (>= 1 loaded chat model)
  const quotas = (Array.isArray(st.providerQuotas) ? st.providerQuotas : []).filter((q) =>
    q.providerId === "groq" ? groqValid : q.providerId === "openai" ? openAiValid : false
  );

  if (groqValid && !quotas.some((q) => q.providerId === "groq")) {
    quotas.unshift({
      providerId: "groq",
      providerLabel: "Groq",
      requestsRemainingPct: 100,
      tokensRemainingPct: 100,
      todayRequests: 0,
      todayTokens: 0,
      updatedAtMs: Date.now()
    });
  }

  const quotaSig =
    `${openAiValid ? "oa1" : "oa0"}|` +
    quotas
      .map(
        (q) =>
          `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
      )
      .join("|");

  for (const popover of popovers) {
    popover.setAttribute(USAGE_POPOVER_ATTR, "1");
    suppressUpsellInsideUsagePopover(popover);
    popover.querySelectorAll(`[${PICKER_DIRECT_ATTR}]`).forEach((el) => el.remove());
    syncClaudeUsageHeading(popover, openAiValid);
    const existingSections = popover.querySelectorAll(`[${USAGE_SECTION_ATTR}]`);
    // Guard against React re-rendering inner popover content (e.g. when the usage spinner finishes)
    // and wiping our injected section while leaving the outer popover's data-amd-usage-sig intact!
    if (
      popover.getAttribute("data-amd-usage-sig") === quotaSig &&
      existingSections.length === quotas.length
    ) {
      continue;
    }
    popover.setAttribute("data-amd-usage-sig", quotaSig);
    existingSections.forEach((el) => el.remove());
    if (quotas.length === 0) continue;

    const metrics = inspectUsageNativeMetrics(popover);
    let anchor = metrics.insertAfterNode;
    for (const q of quotas) {
      const block = buildNativeUsageProviderBlock(q, metrics);
      if (anchor && anchor.parentElement === metrics.host) {
        metrics.host.insertBefore(block, anchor.nextSibling);
        anchor = block;
      } else {
        metrics.host.appendChild(block);
      }
    }
  }
}

// ===========================================================================
// 4. Unified Instant + Throttled Scheduler (0ms anti-flicker for Usage & Picker)
// ===========================================================================

let scanScheduled = false;
let scanTimer = null;
let microtaskScheduled = false;

function runInstantPopupSync() {
  microtaskScheduled = false;
  if (isSupersededByAiProviders()) {
    cleanupSupersededDom();
    return;
  }
  enhanceUsagePopovers();
  enhanceModelPickerPopups();
  enhanceChatModelTriggerIcon();
}

function runUiEnhancements() {
  scanScheduled = false;
  if (isSupersededByAiProviders()) {
    cleanupSupersededDom();
    return;
  }
  tryInjectIntoNativeApiKeysScreen();
  tryInjectIntoNativeSettingsModelsQuota();
  enhanceModelPickerPopups();
  enhanceChatModelTriggerIcon();
  enhanceUsagePopovers();
}

function scheduleUiEnhancements() {
  // Run popover/usage/picker sync on the immediate microtask (0ms, before next paint)
  // so there is ZERO flicker and React quota refreshes never drop "Mô hình Groq"!
  if (!microtaskScheduled) {
    microtaskScheduled = true;
    queueMicrotask(runInstantPopupSync);
  }
  if (scanScheduled) return;
  scanScheduled = true;
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    scanTimer = null;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(runUiEnhancements);
    } else {
      runUiEnhancements();
    }
  }, 45);
}

const domObserver = new MutationObserver((mutations) => {
  for (const m of mutations) {
    const t = m.target;
    if (
      t instanceof Element &&
      (t.id === EFFORT_POPOVER_ID ||
        t.id === EFFORT_TOOLTIP_ID ||
        t.hasAttribute("data-amd-groq-trigger-effort") ||
        t.closest(`#${EFFORT_POPOVER_ID}, #${EFFORT_TOOLTIP_ID}, [${NATIVE_GROQ_ROW_ATTR}], [${PICKER_DIRECT_ATTR}], [${USAGE_SECTION_ATTR}], [${SETTINGS_QUOTA_ATTR}]`))
    ) {
      continue;
    }
    scheduleUiEnhancements();
    return;
  }
});

const onGlobalPointerDown = (e) => {
  if (!activeEffortPopover) return;
  const target = e.target;
  if (
    target instanceof Node &&
    (activeEffortPopover.contains(target) || (activeEffortAnchor && activeEffortAnchor.contains(target)))
  ) {
    return;
  }
  closeEffortPopoverImmediate();
};

const onGlobalKeyDown = (e) => {
  if (e.key === "Escape") closeEffortPopoverImmediate();
};

let uiDisposed = false;
let bodyMountTimer = null;
let clickFollowupTimer = null;
let observersMounted = false;

const onGlobalUiTrigger = () => {
  if (uiDisposed) return;
  scheduleUiEnhancements();
  if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
  clickFollowupTimer = setTimeout(() => {
    clickFollowupTimer = null;
    if (!uiDisposed) runUiEnhancements();
  }, 120);
};

function mountUiObservers() {
  if (uiDisposed || observersMounted || typeof document === "undefined") return;
  if (!document.body) {
    if (!bodyMountTimer) {
      bodyMountTimer = setTimeout(() => {
        bodyMountTimer = null;
        mountUiObservers();
      }, 30);
    }
    return;
  }
  observersMounted = true;
  if (bodyMountTimer) {
    clearTimeout(bodyMountTimer);
    bodyMountTimer = null;
  }
  domObserver.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("pointerdown", onGlobalPointerDown, true);
  document.addEventListener("pointerup", onGlobalUiTrigger, true);
  document.addEventListener("click", onGlobalUiTrigger, true);
  document.addEventListener("keydown", onGlobalKeyDown, true);
  window.addEventListener("blur", closeEffortPopoverImmediate);
  scheduleUiEnhancements();
}

if (typeof document !== "undefined") {
  if (document.body) {
    mountUiObservers();
  } else {
    document.addEventListener("DOMContentLoaded", mountUiObservers, { once: true });
    mountUiObservers();
  }
}

// Expose zero-overhead shared enhancer for same-origin embedded panes (e.g. Teamwork 3-Pane)
if (typeof window !== "undefined") {
  window.__AMD_GEMINI_ENHANCE_DOC__ = (targetDoc) => {
    if (uiDisposed || !targetDoc || !targetDoc.body || isSupersededByAiProviders()) return;
    try {
      const paneStyleId = "amd-gemini-api-key-pane-styles";
      if (targetDoc.head && !targetDoc.getElementById(paneStyleId)) {
        const hostStyles = document.querySelectorAll('style[data-bettergravity-plugin="gemini-api-key"]');
        const cssText = Array.from(hostStyles).map((s) => s.textContent || "").join("\n");
        if (cssText.trim()) {
          const clone = targetDoc.createElement("style");
          clone.id = paneStyleId;
          clone.textContent = cssText;
          targetDoc.head.appendChild(clone);
        }
      }
      enhanceUsagePopovers(targetDoc);
      enhanceModelPickerPopups(targetDoc);
      enhanceChatModelTriggerIcon(targetDoc);
    } catch {}
  };
}

plugin.onDispose(() => {
  uiDisposed = true;
  try { delete window.__AMD_GEMINI_ENHANCE_DOC__; } catch {}
  if (bodyMountTimer) clearTimeout(bodyMountTimer);
  if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
  if (scanTimer) clearTimeout(scanTimer);
  if (groqSaveTimer) clearTimeout(groqSaveTimer);
  if (openaiSaveTimer) clearTimeout(openaiSaveTimer);
  domObserver.disconnect();
  document.removeEventListener("DOMContentLoaded", mountUiObservers);
  document.removeEventListener("pointerdown", onGlobalPointerDown, true);
  document.removeEventListener("pointerup", onGlobalUiTrigger, true);
  document.removeEventListener("click", onGlobalUiTrigger, true);
  document.removeEventListener("keydown", onGlobalKeyDown, true);
  window.removeEventListener("blur", closeEffortPopoverImmediate);
  closeEffortPopoverImmediate();
  removePluginStyles();
  document
    .querySelectorAll(`[${NATIVE_GROQ_ROW_ATTR}], [${PICKER_DIRECT_ATTR}], [${USAGE_SECTION_ATTR}], [${SETTINGS_QUOTA_ATTR}]`)
    .forEach((el) => el.remove());
  document.querySelectorAll(`[${HIDDEN_EXTERNAL_ITEM_ATTR}]`).forEach((el) => {
    el.removeAttribute(HIDDEN_EXTERNAL_ITEM_ATTR);
    el.style.removeProperty("display");
  });
  document
    .querySelectorAll("img[data-amd-groq-trigger-icon], span[data-amd-groq-trigger-effort]")
    .forEach((el) => el.remove());
});

plugin.onDispose(
  gemini.onStatusChanged((status) => {
    plugin.log.info(`BYOK ${status.phase}${status.message ? `: ${status.message}` : ""}`);
    updateInlineStatusDom();
    scheduleUiEnhancements();
  })
);

plugin.onDispose(plugin.settings.onChange(() => void push()));

void push();

/**
 * Standalone Composer Status Capsule (Quota 5h/Weekly + Context Ring + tok/s)
 *
 * Mounted directly from AMD+ Engine core (`world/index.ts`) so the status bar
 * below the Antigravity chat composer stays 100% visible & live even when:
 * - Antigravity is relaunched after Update/Patch Engine,
 * - Antigravity is launched from a Desktop shortcut,
 * - AMD+.exe is closed, or
 * - individual optional plugins are disabled.
 *
 * Shares the exact `window.__amdpitAntigravityComposer` singleton contract with
 * Rust CDP (`antigravity_composer_status.rs`) so there is NEVER a duplicate bar
 * and CDP quota syncing / language overrides continue working seamlessly.
 */

const FOOTER_CSS = `[data-amdpit-quota-footer]{appearance:none;-webkit-appearance:none;position:fixed;transform:translate(-50%,-50%);z-index:2;display:flex;align-items:center;justify-content:center;gap:0;width:max-content;height:28px;box-sizing:border-box;font:inherit;font-size:12px;font-weight:500;line-height:17px;color:var(--color-token-text-secondary,#737373);background:var(--color-token-main-surface-primary,#fff);border:1px solid rgba(127,127,127,.12);border-radius:9px;padding:0 6px;margin:0;white-space:nowrap;pointer-events:auto;cursor:pointer;box-shadow:none}
[data-amdpit-quota-footer]::before{content:"";width:4px;height:4px;flex:0 0 4px;align-self:center;margin-inline:3px 4px;border-radius:50%;background:#8b7cdf;box-shadow:0 0 0 2px rgba(139,124,223,.10)}
[data-amdpit-quota-details] button{appearance:none;-webkit-appearance:none;font:inherit;font-weight:inherit;line-height:inherit;color:inherit;background:transparent;border:0;padding:0;margin:0;cursor:pointer}
[data-amdpit-quota-footer] [data-amdpit-quota-metric]{display:inline-flex;align-items:baseline;justify-content:center;gap:4px;box-sizing:border-box;border:0;border-radius:0;padding:0 5px;background:transparent;color:var(--color-token-text-primary,inherit);box-shadow:none;font-variant-numeric:tabular-nums}
[data-amdpit-quota-footer] [data-amdpit-metric-label]{font-size:11px;font-weight:400;color:var(--color-token-text-secondary,#737373)}
[data-amdpit-quota-footer] [data-amdpit-metric-value]{font-size:12px;font-weight:500}
[data-amdpit-quota-footer] [data-amdpit-metric-unit]{font-size:10px;font-weight:400;color:var(--color-token-text-secondary,#737373)}
[data-amdpit-quota-footer] [data-amdpit-metric-key="speed"]{border-inline-start:1px solid rgba(127,127,127,.18);margin-inline-start:3px;padding-inline-start:8px}
[data-amdpit-quota-footer] [data-amdpit-metric-key="speed"] [data-amdpit-metric-value],[data-amdpit-quota-footer] [data-amdpit-metric-icon]{color:#3f729f;color:color-mix(in srgb,var(--color-token-text-primary,#202123) 30%,#5594c7)}
[data-amdpit-quota-footer] [data-amdpit-metric-icon]{display:inline-block;width:10px;font-size:11px;font-weight:500;text-align:center}
[data-amdpit-quota-footer] [data-amdpit-quota-tone="high"] [data-amdpit-metric-value]{color:var(--amdpit-quota-high)}
[data-amdpit-quota-footer] [data-amdpit-quota-tone="medium"] [data-amdpit-metric-value]{color:var(--amdpit-quota-medium)}
[data-amdpit-quota-footer] [data-amdpit-quota-tone="low"] [data-amdpit-metric-value]{color:var(--amdpit-quota-low)}
[data-amdpit-quota-footer] [data-amdpit-quota-tone="critical"] [data-amdpit-metric-value]{color:var(--amdpit-quota-critical)}
[data-amdpit-quota-footer] [data-amdpit-metric-unknown] [data-amdpit-metric-value],[data-amdpit-quota-footer] [data-amdpit-metric-unknown] [data-amdpit-metric-icon]{color:var(--color-token-text-secondary,#737373);font-weight:400}
[data-amdpit-quota-footer]:hover{background:var(--color-token-main-surface-secondary,#fafafa)}
[data-amdpit-quota-footer]:disabled{opacity:.5;cursor:default}
[data-amdpit-quota-footer]:focus-visible{outline:2px solid var(--color-token-text-primary,currentColor);outline-offset:2px}
[data-amdpit-quota-footer] [data-amdpit-metric-key="context"]{border-inline-start:1px solid currentColor;margin-inline-start:3px;padding-inline-start:8px;border-inline-start-color:color-mix(in srgb,currentColor 18%,transparent)}
[data-amdpit-quota-footer] [data-amdpit-metric-key="context"]:not([hidden]) + [data-amdpit-metric-key="speed"]{border-inline-start:0;margin-inline-start:0;padding-inline-start:5px}
[data-amdpit-quota-footer] [data-amdpit-context-ring]{position:relative;align-items:center}
[data-amdpit-quota-footer] [data-amdpit-context-ring]::before{content:"";width:16px;height:16px;border-radius:50%;color:var(--color-token-text-secondary,currentColor);background:conic-gradient(currentColor var(--amdpit-context-fill),color-mix(in srgb,currentColor 25%,transparent) 0);mask:radial-gradient(farthest-side,transparent calc(100% - 2px),currentColor calc(100% - 1.5px))}
[data-amdpit-quota-footer] [data-amdpit-context-ring][data-amdpit-metric-unknown]::before{box-sizing:border-box;background:none;border:2px dashed currentColor;mask:none}
[data-amdpit-quota-footer] [data-amdpit-context-reading]{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}`;

const CAPSULE_CSS = `[data-amdpit-ag-capsule],[data-amdpit-ag-details]{
  --color-token-text-primary:var(--foreground);
  --color-token-text-secondary:var(--muted-foreground);
  --color-token-main-surface-primary:var(--background);
  --color-token-main-surface-secondary:var(--secondary);
  --amdpit-quota-high:var(--success,var(--foreground));
  --amdpit-quota-medium:var(--foreground);
  --amdpit-quota-low:var(--warning,var(--foreground));
  --amdpit-quota-critical:var(--destructive,var(--foreground));
}
[data-amdpit-composer-dock="1"]{display:flex;justify-content:center;align-items:center;width:100%;padding-top:6px;pointer-events:none;box-sizing:border-box}
[data-amdpit-composer-dock="1"][hidden]{display:none !important}
[data-amdpit-composer-dock="1"] > [data-amdpit-ag-capsule][data-amdpit-quota-footer]{position:static !important;transform:none !important;left:auto !important;top:auto !important;z-index:auto !important;pointer-events:auto;max-width:100%;overflow:hidden;border-color:var(--border);height:24px}
[data-amdpit-ag-capsule][data-amdpit-ag-compact="true"]{height:22px;padding:0 4px;font-size:11px}
[data-amdpit-ag-capsule][data-amdpit-ag-compact="true"] [data-amdpit-quota-metric]{padding:0 3px;gap:3px}
[data-amdpit-ag-capsule][data-amdpit-ag-compact="true"] [data-amdpit-metric-value]{font-size:11px}
[data-amdpit-ag-capsule][hidden],[data-amdpit-ag-capsule] [hidden],[data-amdpit-ag-details][hidden]{display:none}
[data-amdpit-ag-details]{position:fixed;z-index:65;overflow:auto;max-width:calc(100vw - 24px);width:max-content;max-height:calc(100vh - 24px);box-sizing:border-box;border:1px solid var(--border);border-radius:.75rem;padding:.625rem .75rem;background:var(--background);color:var(--foreground);font:inherit;font-size:12px}
[data-amdpit-ag-details] header{display:flex;justify-content:space-between;align-items:center;gap:.75rem;margin-bottom:.5rem}
[data-amdpit-ag-details] button{appearance:none;font:inherit;font-weight:inherit;line-height:inherit;color:var(--foreground);border:1px solid var(--border);border-radius:.375rem;padding:.125rem .375rem;background:var(--background);cursor:pointer}
[data-amdpit-ag-details] button:hover{background:var(--secondary)}
[data-amdpit-ag-details] dl{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:.25rem .75rem;margin:0}
[data-amdpit-ag-details] dt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground)}
[data-amdpit-ag-details] dd{margin:0;overflow-wrap:anywhere;text-align:end;font-variant-numeric:tabular-nums}`;

interface CapsuleSettings {
  title: string;
  context: string;
  token: string;
  noData: string;
  missing: string;
  responseSpeed: string;
  overallSpeed: string;
  streamingSpeed: string;
  firstResponse: string;
  weekly: string;
  fiveHour: string;
  close: string;
  unknown: string;
  quota: string;
  locale: string;
}

const DEFAULT_VI_SETTINGS: CapsuleSettings = {
  title: "Thống kê sử dụng",
  context: "Ngữ cảnh",
  token: "token",
  noData: "Chưa có dữ liệu",
  missing: "--",
  responseSpeed: "Tốc độ phản hồi",
  overallSpeed: "Tốc độ tổng thể",
  streamingSpeed: "Tốc độ phát trực tiếp",
  firstResponse: "Phản hồi đầu tiên",
  weekly: "Tuần",
  fiveHour: "5 giờ",
  close: "Đóng",
  unknown: "Không rõ",
  quota: "Hạn mức",
  locale: "vi",
};

function createDataHelper() {
  function modelKey(value: unknown): string {
    return typeof value === "string"
      ? value
          .replace(/\s*·\s*\d+\s*[km]\b.*$/i, "")
          .split(" · ")
          .at(-1)!
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim()
          .replace(/(?: (?:extra high|x high|xhigh|extra|minimal|low|medium|high|max|thinking|tiered|none))+$/, "")
          .replace(/^gemini (?=\d)/, "")
      : "";
  }

  function modelConfigs(status: any): any[] {
    return (
      status?.userStatus?.cascadeModelConfigData?.clientModelConfigs ??
      status?.cascadeModelConfigData?.clientModelConfigs ??
      []
    );
  }

  function configNames(config: any): string[] {
    return [
      config.label,
      config.modelDisplayName,
      config.modelId,
      config.model,
      config.modelOrAlias?.model,
      config.modelOrAlias?.alias,
    ]
      .map(modelKey)
      .filter(Boolean);
  }

  function aliases(label: unknown, status: any): Set<string> {
    const key = modelKey(label);
    const configs = modelConfigs(status);
    const matching = configs.filter((config) => configNames(config).includes(key));
    return new Set([key, ...matching.flatMap(configNames)].filter(Boolean));
  }

  function family(value: unknown): string | null {
    const key = modelKey(value);
    if (/^(3p|claude|gpt)( |$)/.test(key)) return "3p";
    if (/^(?:gemini )?(?:\d+ )?carbon( |$)/.test(key)) return "carbon";
    if (/^gemini( |$)|^\d+(?: \d+)* (?:neon|argon|hydrogen|flash|pro|ultra)( |$)/.test(key)) return "gemini";
    return null;
  }

  function retiredArgonBucket(id: unknown): boolean {
    const raw = String(id ?? "").trim().toLowerCase();
    return (
      raw === "argon:weekly" ||
      raw === "argon:5h" ||
      (raw.startsWith("gemini-argon-") && (raw.endsWith("-weekly") || raw.endsWith("-5h")))
    );
  }

  function sharedGeminiBucket(id: unknown): boolean {
    const raw = String(id ?? "").trim().toLowerCase();
    return raw === "gemini-5h" || raw === "gemini:5h" || raw === "gemini-weekly" || raw === "gemini:weekly";
  }

  function retiredArgonGroup(group: any): boolean {
    const buckets = group?.buckets ?? [];
    return buckets.length > 0 && buckets.every((bucket: any) => retiredArgonBucket(bucket.bucketId));
  }

  function quotaModelLabel(label: unknown): unknown {
    if (typeof label !== "string") return label;
    const base = label.trim().split(" · ")[0];
    const planner = /^Orchestrator\s+(.+)$/i.exec(base)?.[1];
    if (!planner) return label;
    if (planner.startsWith("(")) return base;
    return /^(?:Default \(Gemini Pro\)|The Orchestrator's own planner)$/i.test(planner) ? "Orchestrator" : planner;
  }

  function individualQuotaWindows(status: any, selected: Set<string>) {
    const candidates = modelConfigs(status).filter((config) => configNames(config).some((key) => selected.has(key)));
    const own = candidates[0]?.quotaInfo;
    return Number.isFinite(own?.remainingFraction) &&
      own.remainingFraction >= 0 &&
      own.remainingFraction <= 1 &&
      candidates.every(
        ({ quotaInfo }) =>
          quotaInfo?.remainingFraction === own.remainingFraction && quotaInfo?.resetTime === own.resetTime
      )
      ? [{ period: null as string | null, percent: Math.round(100 * own.remainingFraction), reset: own.resetTime }]
      : [];
  }

  function quotaWindows(summary: any, status: any, label: unknown) {
    const groups: any[] = summary?.response?.groups ?? summary?.groups ?? [];
    const model = quotaModelLabel(label);
    const standalone = /^orchestrator (neon|carbon|argon)$/.exec(modelKey(model))?.[1];
    let selected = aliases(model, status);
    if (standalone) selected.add(modelKey(`gemini-pro-orchestrator-${standalone}`));
    const identities = (group: any) =>
      [
        ...(group.modelIds ?? []),
        ...(group.description?.match(/^\s*Models within this group:\s*(.+)$/i)?.[1].split(",") ?? []),
      ]
        .map(modelKey)
        .filter(Boolean);
    const activeGroups = groups.filter((group) => !retiredArgonGroup(group));
    const groupsFor = (names: Set<string>) =>
      activeGroups.filter((group) => identities(group).some((id) => names.has(id)));
    let explicit = groupsFor(selected);
    if (standalone && !explicit.length) {
      const reported = individualQuotaWindows(status, selected);
      if (reported.length) return reported;
      selected = aliases(`Gemini 4 ${standalone}`, status);
      explicit = groupsFor(selected);
    }
    const groupFamily = [...selected].map(family).find(Boolean);
    const inferred = activeGroups.filter(
      (group) =>
        groupFamily &&
        !identities(group).length &&
        group.buckets?.some((bucket: any) => family(bucket.bucketId) === groupFamily)
    );
    let group =
      explicit.length === 1 ? explicit[0] : !explicit.length && inferred.length === 1 ? inferred[0] : null;
    if (!group && !explicit.length && !inferred.length && groupFamily === "gemini" && groups.some(retiredArgonGroup)) {
      group =
        activeGroups.find((item) => item.buckets?.some((bucket: any) => sharedGeminiBucket(bucket.bucketId))) ?? null;
    }
    const byPeriod = new Map<string, { period: string; percent: number; reset: any }>();
    for (const bucket of group?.buckets ?? []) {
      if (retiredArgonBucket(bucket.bucketId)) continue;
      const period =
        bucket.window ||
        (/5h$/i.test(bucket.bucketId) ? "5h" : /weekly$/i.test(bucket.bucketId) ? "weekly" : null);
      const fraction = bucket.remainingFraction;
      if (!period || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) continue;
      const win = { period, percent: Math.round(fraction * 100), reset: bucket.resetTime };
      const existing = byPeriod.get(period);
      if (!existing || win.percent < existing.percent) byPeriod.set(period, win);
    }
    if (byPeriod.size) {
      return [...byPeriod.values()].sort((left, right) => {
        const order = (period: string) => (period === "5h" ? 0 : period === "weekly" ? 1 : 2);
        return order(left.period) - order(right.period);
      });
    }
    return explicit.length || inferred.length ? [] : individualQuotaWindows(status, selected);
  }

  function seconds(duration: unknown): number | null {
    if (typeof duration === "number") return Number.isFinite(duration) && duration >= 0 ? duration : null;
    if (typeof duration !== "string") return null;
    const trimmed = duration.trim();
    if (/^\d+(?:\.\d+)?ms$/i.test(trimmed)) {
      const value = Number(trimmed.slice(0, -2)) / 1000;
      return Number.isFinite(value) ? value : null;
    }
    if (!/^\d+(?:\.\d+)?s$/i.test(trimmed)) return null;
    const value = Number(trimmed.slice(0, -1));
    return Number.isFinite(value) ? value : null;
  }

  function nonNegativeInteger(value: unknown): number | null {
    const num = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return typeof num === "number" && Number.isSafeInteger(num) && num >= 0 ? num : null;
  }

  function computeSpeedSample(model: any, retry: any) {
    const stream = seconds(model.streamingDuration);
    const first = seconds(model.timeToFirstToken);
    if (stream === null || stream < 0.05) return null;
    const usage = retry?.usage ?? model.usage;
    const combined = nonNegativeInteger(usage?.outputTokens);
    const thinking = nonNegativeInteger(usage?.thinkingOutputTokens ?? usage?.thinkingTokens);
    const explicitOutput = nonNegativeInteger(usage?.responseOutputTokens);
    const output = explicitOutput ?? (combined !== null ? Math.max(0, combined - (thinking ?? 0)) : null);
    const total = combined ?? (output !== null && thinking !== null ? output + thinking : null);
    const effectiveOutput = output !== null && output > 0 ? output : total;
    if (effectiveOutput === null || effectiveOutput <= 0) return null;
    const elapsedSeconds = first !== null ? first + stream : stream;
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return null;
    return {
      rate: effectiveOutput / elapsedSeconds,
      overallRate: total === null ? null : total / elapsedSeconds,
      streamingRate: total === null ? null : total / stream,
      first,
      outputTokens: effectiveOutput,
      elapsedSeconds,
      totalTokens: total,
      streamingSeconds: stream,
      hasTextOutput: output !== null && output > 0,
    };
  }

  function sessionMetrics(rows: any[], status: any, label: unknown) {
    const selected = aliases(label, status);
    let context: any = null;
    let fallbackContext: any = null;
    let speed: any = null;
    let fallbackToolSpeed: any = null;
    let fallbackAnyModelSpeed: any = null;
    let hasCompletedSample = false;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i];
      const model = row?.chatModel;
      if (!model) continue;
      const retry = model.retryInfos?.at(-1);
      if (model.error || retry?.error || row.error) continue;
      const win = model.chatStartMetadata?.contextWindowMetadata;
      const used = nonNegativeInteger(win?.estimatedTokensUsed);
      const max = nonNegativeInteger(win?.maxContextTokens);
      if (!fallbackContext && used !== null && max !== null && max > 0) fallbackContext = { used, max };
      const isRowStreaming = Boolean(row.isStreaming || row.status === "streaming");
      const stream = seconds(model.streamingDuration);
      const isRowCompleted = !isRowStreaming && (stream !== null || Boolean(model.finishReason) || row.done === true);
      if (isRowCompleted && !fallbackAnyModelSpeed) {
        const anySample = computeSpeedSample(model, retry);
        if (anySample) {
          const { hasTextOutput: _ignored, ...cleanAny } = anySample;
          fallbackAnyModelSpeed = cleanAny;
        }
      }
      const reported = [
        model.modelDisplayName,
        model.responseModel,
        model.chatStartMetadata?.model,
        model.model,
        model.modelOrAlias?.model,
        model.modelOrAlias?.alias,
      ]
        .map(modelKey)
        .filter(Boolean);
      if (reported.length && !reported.some((id) => selected.has(id))) continue;
      if (!context && used !== null && max !== null && max > 0) context = { used, max };
      if (!isRowCompleted) continue;
      hasCompletedSample = true;
      if (speed) continue;
      const sample = computeSpeedSample(model, retry);
      if (!sample) continue;
      const { hasTextOutput, ...cleanSample } = sample;
      if (hasTextOutput) speed = cleanSample;
      else if (!fallbackToolSpeed) fallbackToolSpeed = cleanSample;
    }
    return {
      context: context ?? fallbackContext,
      speed: speed ?? fallbackToolSpeed ?? (!hasCompletedSample ? fallbackAnyModelSpeed : null),
      hasCompletedSample: hasCompletedSample || Boolean(fallbackAnyModelSpeed),
    };
  }

  function formatQuotaReset(reset: any, locale: string, now = Date.now()): string | null {
    if (reset == null || reset === "") return null;
    const secs = (new Date(reset).getTime() - now) / 1000;
    if (!Number.isFinite(secs)) return null;
    const remaining = Math.max(0, secs);
    const [unit, size]: [Intl.RelativeTimeFormatUnit, number] =
      remaining >= 86400
        ? ["day", 86400]
        : remaining >= 3600
          ? ["hour", 3600]
          : remaining >= 60
            ? ["minute", 60]
            : ["second", 1];
    const amount = remaining === 0 ? 0 : Math.max(1, Math.round(remaining / size));
    return new Intl.RelativeTimeFormat(locale || "vi", {
      numeric: amount === 0 ? "auto" : "always",
      style: "short",
    }).format(amount, unit);
  }

  return { quotaWindows, sessionMetrics, formatQuotaReset };
}

function formatContextUsage(used: any, limit: any, labels: CapsuleSettings, estimated = false) {
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0) {
    const label = `${labels.context} · ${labels.noData}`;
    return { percent: null as string | null, label, amount: null as string | null, tooltip: label };
  }
  const percent = `${Math.round(Math.min(1, used / limit) * 100)}%`;
  const label = `${labels.context} ${percent}`;
  const amount = `${estimated ? "≈ " : ""}${Number(used).toLocaleString()} / ${Number(limit).toLocaleString()}`;
  return { percent, label, amount, tooltip: `${label}\n${amount} ${labels.token}` };
}

function mountComposerCapsule(initialSettings: CapsuleSettings): boolean {
  if (
    typeof window === "undefined" ||
    window.top !== window ||
    (location.protocol !== "https:" && location.protocol !== "http:") ||
    location.hostname !== "127.0.0.1"
  ) {
    return false;
  }
  const win = window as any;
  if (win.__amdpitAntigravityComposer) {
    return Boolean(win.__amdpitAntigravityComposer.refresh?.(initialSettings));
  }
  if (!document.body) return false;

  const data = createDataHelper();
  const footerSelector = "[data-agent-composer-root].agy-composer-footer";
  const pickerSelector = '[data-testid="model-selector-trigger"]';
  const sidePanel = '[data-side-panel-focus-scope="true"]';
  const controlSelector = 'button, a[href], input, [role="button"], [role="combobox"]';
  const viewSelector = '[data-testid="conversation-view"][data-cascade-id]';

  const root: any = { settings: { ...initialSettings } };
  const lifecycle = new AbortController();
  win.__amdpitAntigravityComposer = root;

  const style = document.createElement("style");
  style.textContent = `${FOOTER_CSS}\n${CAPSULE_CSS}`;
  document.head.append(style);

  const dock = document.createElement("div");
  dock.hidden = true;
  dock.setAttribute("data-amdpit-composer-dock", "1");

  const capsule = document.createElement("button");
  capsule.type = "button";
  capsule.hidden = true;
  capsule.setAttribute("data-amdpit-quota-footer", "");
  capsule.setAttribute("data-amdpit-ag-capsule", "");
  capsule.setAttribute("aria-haspopup", "dialog");
  capsule.setAttribute("aria-controls", "amdpit-ag-composer-details");
  capsule.setAttribute("aria-expanded", "false");
  dock.append(capsule);

  const details = document.createElement("div");
  details.id = "amdpit-ag-composer-details";
  details.hidden = true;
  details.setAttribute("data-amdpit-ag-details", "");
  details.setAttribute("role", "dialog");
  const header = document.createElement("header");
  const title = document.createElement("strong");
  const close = document.createElement("button");
  close.type = "button";
  const rows = document.createElement("dl");
  header.append(title, close);
  details.append(header, rows);
  document.body.append(details);

  const visible = (node: Element | null) =>
    Boolean(
      node &&
        node.getClientRects().length > 0 &&
        !node.closest('[inert], [aria-hidden="true"]') &&
        getComputedStyle(node).visibility === "visible"
    );

  function chatScope() {
    const footers = [...document.querySelectorAll(footerSelector)].filter(
      (f) => !f.closest(sidePanel) && visible(f) && visible(f.querySelector(pickerSelector))
    );
    if (footers.length === 0) return null;
    let footer = footers[0];
    if (footers.length > 1) {
      const activeEl = document.activeElement;
      const focusedFooter = activeEl
        ? footers.find((f) => {
            const box = f.closest('[data-testid="agent-input-box"]') || f.parentElement;
            return Boolean(box && box.contains(activeEl));
          })
        : null;
      if (focusedFooter) {
        footer = focusedFooter;
      } else {
        footer = footers.reduce((best, cur) => {
          const br = best.getBoundingClientRect();
          const cr = cur.getBoundingClientRect();
          return cr.width * cr.height > br.width * br.height ? cur : best;
        }, footers[0]);
      }
    }
    const picker = footer.querySelector(pickerSelector) as HTMLElement | null;
    if (!picker) return null;
    const model =
      picker.getAttribute("data-model-label")?.trim() ||
      picker.innerText?.replace(/\s+/g, " ").trim() ||
      picker.textContent?.replace(/\s+/g, " ").trim() ||
      null;
    for (let pane = footer.parentElement; pane && pane !== document.body; pane = pane.parentElement) {
      const views = [...pane.querySelectorAll(viewSelector)].filter((v) => !v.closest(sidePanel) && visible(v));
      if (!views.length) continue;
      const id =
        views.length === 1
          ? views[0].getAttribute("data-cascade-id")
          : views[views.length - 1].getAttribute("data-cascade-id");
      return { footer, model, id: id === "conversation" ? null : id };
    }
    return { footer, model, id: null };
  }

  function authToken(): string | null {
    try {
      return win.__APP_CONFIG__?.csrfToken || localStorage.getItem("agy_session_csrf_token");
    } catch {
      return null;
    }
  }

  async function request(method: string, args: unknown, tok: string) {
    const response = await fetch("/exa.language_server_pb.LanguageServerService/" + method, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-codeium-csrf-token": tok,
      },
      body: JSON.stringify(args),
      signal: AbortSignal.any([lifecycle.signal, AbortSignal.timeout(4000)]),
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const duration = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });
  let quota: { summary: any; status: any } = { summary: null, status: null };
  let quotaUpdatedAt = 0;
  let quotaResponsesFresh = false;
  let token: string | null = null;
  let active: any = null;
  let quotaDue = 0;
  let quotaBusy = false;
  let nextMetadata = 0;
  let lastText = "";
  let scheduled = false;
  let observedFooter: Element | null = null;
  const layout = new ResizeObserver(scheduleRender);

  function refreshQuota(currentToken: string) {
    if (quotaBusy || Date.now() < quotaDue) return;
    quotaBusy = true;
    quotaDue = Date.now() + 30_000;
    void Promise.allSettled([
      request("RetrieveUserQuotaSummary", {}, currentToken),
      request("GetUserStatus", {}, currentToken),
    ])
      .then(([summary, status]) => {
        if (currentToken !== token) return;
        quotaResponsesFresh = summary.status === "fulfilled" && status.status === "fulfilled";
        let updated = false;
        if (summary.status === "fulfilled") {
          quota.summary = summary.value;
          updated = true;
        }
        if (status.status === "fulfilled") {
          quota.status = status.value;
          updated = true;
        }
        if (updated) quotaUpdatedAt = Date.now();
        if (!quota.summary) quotaDue = Date.now() + 5000;
        scheduleRender();
      })
      .finally(() => {
        quotaBusy = false;
      });
  }

  async function refreshMetrics(session: any, currentToken: string) {
    if (session.busy || Date.now() < nextMetadata) return;
    session.busy = true;
    nextMetadata = Date.now() + 1500;
    try {
      let offset = session.offset;
      if (offset === null) {
        const result = await request(
          "GetCascadeTrajectory",
          {
            cascadeId: session.id,
            trajectoryVerbosity: "CLIENT_TRAJECTORY_VERBOSITY_PROD_UI",
            disableRehydration: true,
          },
          currentToken
        );
        const count = Number(result.numTotalGeneratorMetadata ?? result.trajectory?.generatorMetadata?.length);
        if (!Number.isSafeInteger(count) || count < 0) return;
        offset = Math.max(0, count - 12);
      }
      const result = await request(
        "GetCascadeTrajectoryGeneratorMetadata",
        { cascadeId: session.id, generatorMetadataOffset: offset, includeMessages: false },
        currentToken
      );
      if (session !== active || currentToken !== token) return;
      const metadata = result.generatorMetadata ?? [];
      if (!Array.isArray(metadata)) return;
      session.offset = !metadata.length && offset > 0 ? null : Math.max(0, offset + metadata.length - 12);
      const { context, speed, hasCompletedSample } = data.sessionMetrics(metadata, quota.status, session.model);
      if (context) session.metrics.context = context;
      if (speed) session.metrics.speed = speed;
      else if (hasCompletedSample && !session.metrics.speed) session.metrics.speed = null;
      scheduleRender();
    } catch {
      // Keep last sample across transient reloads
    } finally {
      session.busy = false;
    }
  }

  function setOpen(open: boolean, focus = true) {
    details.hidden = !open;
    capsule.setAttribute("aria-expanded", String(open));
    if (open) render();
    if (focus) (open ? close : capsule).focus({ preventScroll: true });
  }

  function setScope(scope: any, currentToken: string | null) {
    if (currentToken !== token) {
      token = currentToken;
      quota = { summary: null, status: null };
      quotaUpdatedAt = 0;
      quotaDue = 0;
      active = null;
    }
    const session = scope?.id && scope.model ? scope : null;
    if (session?.id === active?.id && session?.model === active?.model) return;
    if (!details.hidden) setOpen(false, false);
    const prevMetrics = session && session.id === active?.id ? active.metrics : {};
    active = session ? { id: session.id, model: session.model, offset: null, metrics: prevMetrics } : null;
    nextMetadata = 0;
  }

  function periodLabel(period: string | null) {
    if (period === "5h") return root.settings.fiveHour;
    if (period === "weekly") return root.settings.weekly;
    return period ?? "";
  }

  function quotaTone(value: number) {
    return value >= 80 ? "high" : value >= 40 ? "medium" : value >= 10 ? "low" : "critical";
  }

  function metric(key: string, label: string, value: any, tone?: string | null, tooltip?: string | null) {
    const item = document.createElement("span");
    item.setAttribute("data-amdpit-quota-metric", "");
    item.setAttribute("data-amdpit-metric-key", key);
    if (key === "context") {
      item.setAttribute("data-amdpit-context-ring", "");
      if (value.percent === null) item.setAttribute("data-amdpit-metric-unknown", "");
      else item.style.setProperty("--amdpit-context-fill", value.percent);
      item.title = value.tooltip;
      const reading = document.createElement("span");
      reading.setAttribute("data-amdpit-context-reading", "");
      reading.textContent = value.label;
      item.append(reading);
      return item;
    }
    if (tooltip) item.title = tooltip;
    if (value === null) item.setAttribute("data-amdpit-metric-unknown", "");
    if (tone) item.setAttribute("data-amdpit-quota-tone", tone);
    if (label) {
      const name = document.createElement("span");
      name.setAttribute("data-amdpit-metric-label", "");
      name.textContent = label;
      item.append(name);
    }
    const measurement = document.createElement("span");
    measurement.setAttribute("data-amdpit-metric-value", "");
    measurement.textContent = value ?? `${root.settings.missing} tok/s`;
    item.append(measurement);
    return item;
  }

  function attachDockToComposer(footer: Element): boolean {
    const inputBox = footer.closest('[data-testid="agent-input-box"]') || footer.parentElement;
    if (!inputBox) return false;
    if (dock.parentElement !== inputBox || dock !== inputBox.lastElementChild) {
      inputBox.append(dock);
    }
    const width = inputBox.getBoundingClientRect().width;
    if (width > 0 && width < 400) capsule.setAttribute("data-amdpit-ag-compact", "true");
    else capsule.removeAttribute("data-amdpit-ag-compact");
    return true;
  }

  function renderDetails(windows: any[], contextUsage: any, speed: any) {
    const {
      title: text,
      quota: quotaLabel,
      unknown,
      noData,
      locale,
      context: contextLabel,
      responseSpeed,
      overallSpeed,
      streamingSpeed,
      firstResponse,
    } = root.settings;
    details.setAttribute("aria-label", text);
    title.textContent = text;
    close.textContent = root.settings.close;
    const pairs: Array<[string, string]> = windows.length
      ? windows.map((w) => {
          const remaining = data.formatQuotaReset(w.reset, locale);
          return [periodLabel(w.period) || quotaLabel, w.percent + "%" + (remaining ? " · " + remaining : "")];
        })
      : [[quotaLabel, unknown]];
    const formatSpeed = (rate: any) => (Number.isFinite(rate) ? number.format(rate) + " tok/s" : noData);
    pairs.push(
      [contextLabel, contextUsage.amount ?? noData],
      [responseSpeed, formatSpeed(speed?.rate)],
      [overallSpeed, formatSpeed(speed?.overallRate)],
      [streamingSpeed, formatSpeed(speed?.streamingRate)]
    );
    if (speed?.first != null) pairs.push([firstResponse, number.format(speed.first) + " s"]);
    rows.replaceChildren(
      ...pairs.flatMap(([key, val]) => {
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = key;
        dt.setAttribute("title", key);
        dd.textContent = val;
        return [dt, dd];
      })
    );
    const rect = capsule.getBoundingClientRect();
    const width = details.getBoundingClientRect().width;
    details.style.left = Math.max(12, Math.min((rect.left + rect.right - width) / 2, innerWidth - width - 12)) + "px";
    details.style.bottom = innerHeight - rect.top + 8 + "px";
    details.style.maxHeight = Math.max(0, rect.top - 20) + "px";
  }

  function render() {
    const scope = chatScope();
    setScope(scope, authToken());
    if (observedFooter !== scope?.footer) {
      layout.disconnect();
      observedFooter = scope?.footer ?? null;
      if (observedFooter) {
        layout.observe(observedFooter);
        for (const child of Array.from(observedFooter.children)) layout.observe(child);
      }
    }
    if (!scope || !attachDockToComposer(scope.footer)) {
      dock.hidden = true;
      capsule.hidden = true;
      if (!details.hidden) setOpen(false, false);
      return;
    }
    const windows = data.quotaWindows(quota.summary, quota.status, scope.model).slice(0, 2);
    const { context, speed } = active?.metrics ?? {};
    const contextUsage = formatContextUsage(context?.used, context?.max, root.settings, true);
    const hasStreamingSpeed = Number.isFinite(speed?.streamingRate);
    const hasResponseSpeed = Number.isFinite(speed?.rate);
    const displayRate = hasStreamingSpeed ? speed.streamingRate : hasResponseSpeed ? speed.rate : null;
    const speedTooltip = hasStreamingSpeed
      ? `${root.settings.streamingSpeed}\n${number.format(speed.totalTokens)} ${root.settings.token} / ${duration.format(speed.streamingSeconds)} s`
      : hasResponseSpeed
        ? `${root.settings.responseSpeed}\n${number.format(speed.outputTokens)} ${root.settings.token} / ${duration.format(speed.elapsedSeconds)} s`
        : `${root.settings.streamingSpeed} · ${root.settings.noData}`;
    const values: any[] = windows.map((w) => ["quota", periodLabel(w.period), w.percent + "%", quotaTone(w.percent)]);
    values.push(
      ["context", "", contextUsage],
      ["speed", "", displayRate !== null ? number.format(displayRate) + " tok/s" : null, null, speedTooltip]
    );
    const text = JSON.stringify(values);
    if (lastText !== text) {
      capsule.replaceChildren(...values.map((args) => metric(args[0], args[1], args[2], args[3], args[4])));
      capsule.setAttribute(
        "aria-label",
        [root.settings.title, ...Array.from(capsule.children, (item) => item.textContent)].join(" · ")
      );
      lastText = text;
    }
    const allItems = Array.from(capsule.children) as HTMLElement[];
    allItems.forEach((item) => {
      item.hidden = false;
    });
    const modalOpen = Boolean(document.querySelector(".settings-modal-container"));
    dock.hidden = false;
    capsule.hidden = false;
    if (modalOpen && !details.hidden) setOpen(false, false);
    if (!details.hidden) renderDetails(windows, contextUsage, speed);
  }

  function scheduleRender() {
    if (scheduled || lifecycle.signal.aborted) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (!lifecycle.signal.aborted) render();
    });
  }

  function tick() {
    const scope = chatScope();
    setScope(scope, authToken());
    if (scope && token) {
      refreshQuota(token);
      if (active) void refreshMetrics(active, token);
    }
    scheduleRender();
  }

  capsule.addEventListener("click", () => setOpen(details.hidden));
  close.addEventListener("click", () => setOpen(false));
  const listenerOptions = { signal: lifecycle.signal };
  const captureOptions = { ...listenerOptions, capture: true };
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (details.hidden) return;
      const path = event.composedPath();
      if (!path.includes(details) && !path.includes(capsule)) setOpen(false, false);
    },
    captureOptions
  );
  details.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  });
  window.addEventListener("resize", scheduleRender, listenerOptions);
  window.addEventListener("scroll", scheduleRender, captureOptions);
  const selfTickTimer = window.setInterval(() => {
    if (!lifecycle.signal.aborted && !document.hidden) tick();
  }, 2500);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden && !lifecycle.signal.aborted) tick();
    },
    listenerOptions
  );

  const watched = `${footerSelector}, ${viewSelector}`;
  const mutations = new MutationObserver((records) => {
    if (
      records.some((record) => {
        if (
          record.target instanceof Element &&
          record.target.closest("[data-amdpit-composer-dock], [data-amdpit-ag-details]")
        ) {
          return false;
        }
        if (record.type === "attributes") {
          return (record.target as Element).matches?.(`${watched}, ${pickerSelector}`);
        }
        if ((record.target as Element).closest?.(footerSelector)) return true;
        return [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(
          (node) =>
            node.nodeType === Node.ELEMENT_NODE &&
            !(node as Element).matches?.("[data-amdpit-composer-dock], [data-amdpit-ag-details]") &&
            ((node as Element).matches(watched) || Boolean((node as Element).querySelector(watched)))
        );
      })
    ) {
      scheduleRender();
    }
  });
  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-model-label", "data-cascade-id", "aria-hidden"],
  });

  root.onHostDisconnect = () => true;
  root.dispose = () => {
    window.clearInterval(selfTickTimer);
    lifecycle.abort();
    layout.disconnect();
    mutations.disconnect();
    quota = { summary: null, status: null };
    quotaUpdatedAt = 0;
    dock.remove();
    details.remove();
    style.remove();
    delete win.__amdpitAntigravityComposer;
  };
  root.quotaSnapshot = (since = 0) =>
    quotaUpdatedAt > since && (quota.summary || quota.status)
      ? { updatedAt: quotaUpdatedAt, quotaResponsesFresh, summary: quota.summary, status: quota.status }
      : null;
  root.refresh = (updatedSettings?: Partial<CapsuleSettings>) => {
    if (updatedSettings && typeof updatedSettings === "object") {
      root.settings = { ...root.settings, ...updatedSettings };
    }
    tick();
    return true;
  };

  return root.refresh(initialSettings);
}

export function installStandaloneComposerStatus(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (
    window.top !== window ||
    (location.protocol !== "https:" && location.protocol !== "http:") ||
    location.hostname !== "127.0.0.1"
  ) return;

  const tryMount = () => {
    if (!document.body) {
      window.setTimeout(tryMount, 40);
      return;
    }
    mountComposerCapsule(DEFAULT_VI_SETTINGS);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tryMount, { once: true });
  } else {
    tryMount();
  }
}

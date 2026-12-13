import fs from "node:fs";
import path from "node:path";
import type {
  AmdConversationTelemetry,
  AmdLivePublishPayload,
  AmdLiveTelemetry,
  AmdTelemetryStep
} from "../protocol.js";

const DEFAULT_CONTEXT_LIMIT = 1_000_000;
const TAIL_READ_BYTES = 48 * 1024;

function statSig(file: string): string {
  try {
    const s = fs.statSync(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "";
  }
}

function classifyTool(toolName: string): { kind: AmdTelemetryStep["kind"]; label: string } {
  const n = toolName.toLowerCase();
  if (n.includes("read") || n.includes("outline") || n.includes("slice") || n.includes("view")) {
    return { kind: "read", label: "Đọc tệp" };
  }
  if (n.includes("edit") || n.includes("write") || n.includes("apply") || n.includes("replace")) {
    return { kind: "edit", label: "Chỉnh sửa mã" };
  }
  if (n.includes("command") || n.includes("check") || n.includes("terminal") || n.includes("shell")) {
    return { kind: "cmd", label: "Chạy lệnh" };
  }
  if (n.includes("search") || n.includes("grep") || n.includes("find") || n.includes("web")) {
    return { kind: "search", label: "Tìm kiếm" };
  }
  if (n.includes("step") || n.includes("focus") || n.includes("plan")) {
    return { kind: "plan", label: "Cập nhật kế hoạch" };
  }
  return { kind: "tool", label: toolName || "Thực thi công cụ" };
}

function shortenPath(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const norm = raw.replace(/\\/g, "/").trim();
  const parts = norm.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : norm.slice(0, 40);
}

/**
 * Reads the last 48 KB of a conversation's transcript.jsonl to extract recent
 * tool steps when Antigravity is running locally (even if AMD+ app is closed).
 */
function readTranscriptSteps(homeDir: string, conversationId: string): readonly AmdTelemetryStep[] {
  if (!conversationId || !/^[a-zA-Z0-9_-]{8,80}$/.test(conversationId)) return [];
  const file = path.join(
    homeDir,
    ".gemini",
    "antigravity",
    "brain",
    conversationId,
    ".system_generated",
    "logs",
    "transcript.jsonl"
  );
  try {
    if (!fs.existsSync(file)) return [];
    const stat = fs.statSync(file);
    const start = Math.max(0, stat.size - TAIL_READ_BYTES);
    const fd = fs.openSync(file, "r");
    let raw = "";
    try {
      const buf = Buffer.alloc(stat.size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      raw = buf.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }

    const lines = raw.split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
    const steps: AmdTelemetryStep[] = [];
    for (let i = Math.max(0, lines.length - 40); i < lines.length; i++) {
      try {
        const obj = JSON.parse(lines[i]!) as Record<string, unknown>;
        const toolName =
          typeof obj.toolName === "string"
            ? obj.toolName
            : typeof obj.name === "string"
              ? obj.name
              : typeof obj.tool === "string"
                ? obj.tool
                : undefined;
        if (toolName) {
          const info = classifyTool(toolName);
          const args = (obj.args ?? obj.arguments ?? obj.input ?? {}) as Record<string, unknown>;
          const detail =
            (typeof args.toolSummary === "string" && args.toolSummary.trim()) ||
            (typeof args.focus === "string" && args.focus.trim()) ||
            shortenPath(args.Path ?? args.path ?? args.targetFile) ||
            (typeof args.CommandLine === "string" ? args.CommandLine.trim().slice(0, 48) : undefined);
          steps.push({
            id: `tr-${i}-${toolName}`,
            label: info.label,
            ...(detail ? { detail } : {}),
            status: obj.error ? "error" : "done",
            kind: info.kind
          });
        }
      } catch {
        // Skip partial or malformed line at chunk boundary.
      }
    }
    return steps.slice(-4);
  } catch {
    return [];
  }
}

interface DailyUsageStore {
  date: string;
  conversations: Record<string, { tokens: number; turns: number }>;
}

function localDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function writeAtomicJson(filePath: string, data: unknown): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), "utf8");
    try {
      fs.renameSync(tmp, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(data), "utf8");
      try { fs.unlinkSync(tmp); } catch {}
    }
  } catch {
    // Non-fatal telemetry write error.
  }
}

/**
 * Bridges live AMD+ account quota, daily token usage, and active conversation
 * context window telemetry into Antigravity's Pets HUD — AND maintains 100%
 * standalone live telemetry directly from Antigravity's LanguageServerService
 * even when AMD+.exe is completely closed.
 */
export class AmdTelemetryService {
  private readonly file: string;
  private readonly bridgeFile: string;
  private readonly dailyFile: string;
  private readonly homeDir: string;
  private readonly listeners = new Set<(snapshot: AmdLiveTelemetry) => void>();
  private cached: AmdLiveTelemetry | undefined;
  private liveSnapshot: AmdLivePublishPayload | undefined;
  private dailyUsage: DailyUsageStore;
  private lastBridgeWriteSig = "";
  private lastSig = "";
  private timer: NodeJS.Timeout | undefined;

  constructor(userDataRoot: string, homeDir: string) {
    this.file = path.join(userDataRoot, "amd-live-telemetry.json");
    this.bridgeFile = path.join(userDataRoot, "ag-live-quota-bridge.json");
    this.dailyFile = path.join(userDataRoot, "ag-daily-usage.json");
    this.homeDir = homeDir;
    this.dailyUsage = this.loadDailyUsage();
    this.cached = this.loadDisk();
    this.lastSig = statSig(this.file);
    this.startWatching();
  }

  onChanged(listener: (snapshot: AmdLiveTelemetry) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publishLive(payload: AmdLivePublishPayload): { todayTokens: number; todayTurns: number } {
    const now = Date.now();
    this.liveSnapshot = {
      ...this.liveSnapshot,
      ...payload,
      updatedAtMs: payload.updatedAtMs ?? now
    };

    // Maintain accurate standalone daily totals across all conversations touched today
    const today = localDateKey();
    if (this.dailyUsage.date !== today) {
      this.dailyUsage = { date: today, conversations: {} };
    }
    const conv = payload.activeConversation;
    if (conv && conv.conversationId) {
      const prev = this.dailyUsage.conversations[conv.conversationId] ?? { tokens: 0, turns: 0 };
      const nextTokens = Math.max(prev.tokens, Number(conv.totalTokens) || 0, Number(conv.latestContextTokens) || 0);
      const nextTurns = Math.max(prev.turns, Number(conv.turnCount) || 0);
      const enrichedLastTurnAt =
        conv.lastTurnAtMs ?? (nextTurns > prev.turns ? now : this.liveSnapshot.activeConversation?.lastTurnAtMs);
      if (enrichedLastTurnAt) {
        const elapsedSec = Math.max(0, Math.floor((now - enrichedLastTurnAt) / 1000));
        const ttlRem = Math.max(0, 60 - elapsedSec);
        this.liveSnapshot = {
          ...this.liveSnapshot,
          activeConversation: {
            ...conv,
            lastTurnAtMs: enrichedLastTurnAt,
            cacheTtlSecondsRemaining: ttlRem
          }
        };
      }
      if (nextTokens !== prev.tokens || nextTurns !== prev.turns) {
        this.dailyUsage.conversations[conv.conversationId] = { tokens: nextTokens, turns: nextTurns };
        writeAtomicJson(this.dailyFile, this.dailyUsage);
      }
    }

    // Write live quota bridge file for AMD+ Account Manager 0% drift sync
    if (payload.rawSummary || payload.rawStatus) {
      const bridgeSig = JSON.stringify([
        payload.email ?? this.liveSnapshot.email ?? "",
        payload.accountTier ?? this.liveSnapshot.accountTier ?? "",
        payload.quotaWindows ?? []
      ]);
      const staleBridge = now - (Number((this.liveSnapshot as { _bridgeWrittenAt?: number })._bridgeWrittenAt) || 0) > 12_000;
      if (bridgeSig !== this.lastBridgeWriteSig || staleBridge) {
        this.lastBridgeWriteSig = bridgeSig;
        (this.liveSnapshot as { _bridgeWrittenAt?: number })._bridgeWrittenAt = now;
        writeAtomicJson(this.bridgeFile, {
          updatedAtMs: now,
          email: payload.email ?? this.liveSnapshot.email,
          accountTier: payload.accountTier ?? this.liveSnapshot.accountTier,
          quotaWindows: payload.quotaWindows ?? this.liveSnapshot.quotaWindows ?? [],
          activeConversation: payload.activeConversation ?? this.liveSnapshot.activeConversation,
          rawSummary: payload.rawSummary ?? this.liveSnapshot.rawSummary,
          rawStatus: payload.rawStatus ?? this.liveSnapshot.rawStatus
        });
      }
    }

    return this.computeTodayTotals();
  }

  /**
   * Immediately adds BYOK provider token usage (Groq, Gemini BYOK, OpenAI-compatible)
   * into the daily usage accumulator so Pets HUD & live telemetry reflect external API tokens.
   */
  recordByokUsage(totalTokens: number, providerId = "byok"): void {
    const delta = Math.max(0, Math.floor(totalTokens));
    if (delta <= 0) return;
    const today = localDateKey();
    if (this.dailyUsage.date !== today) {
      this.dailyUsage = { date: today, conversations: {} };
    }
    const bucketKey = `__byok_${providerId}__`;
    const prev = this.dailyUsage.conversations[bucketKey] ?? { tokens: 0, turns: 0 };
    this.dailyUsage.conversations[bucketKey] = {
      tokens: prev.tokens + delta,
      turns: prev.turns + 1
    };
    writeAtomicJson(this.dailyFile, this.dailyUsage);
  }

  private loadDailyUsage(): DailyUsageStore {
    const today = localDateKey();
    try {
      if (fs.existsSync(this.dailyFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.dailyFile, "utf8")) as Partial<DailyUsageStore>;
        if (parsed && parsed.date === today && parsed.conversations && typeof parsed.conversations === "object") {
          return { date: today, conversations: { ...parsed.conversations } };
        }
      }
    } catch {
      // Ignore corrupt daily cache.
    }
    return { date: today, conversations: {} };
  }

  private computeTodayTotals(): { todayTokens: number; todayTurns: number } {
    const today = localDateKey();
    if (this.dailyUsage.date !== today) {
      this.dailyUsage = { date: today, conversations: {} };
    }
    let tokens = 0;
    let turns = 0;
    for (const item of Object.values(this.dailyUsage.conversations)) {
      tokens += Number(item?.tokens) || 0;
      turns += Number(item?.turns) || 0;
    }
    const amdConnected = this.cached && Date.now() - this.cached.updatedAtMs < 30_000;
    if (amdConnected && this.cached) {
      tokens = Math.max(tokens, this.cached.todayTokens || 0);
      turns = Math.max(turns, this.cached.todayTurns || 0);
    }
    return { todayTokens: tokens, todayTurns: turns };
  }

  read(conversationId?: string): AmdLiveTelemetry {
    const sig = statSig(this.file);
    if (sig && sig !== this.lastSig) {
      this.lastSig = sig;
      this.cached = this.loadDisk();
    }

    const diskBase: AmdLiveTelemetry = this.cached ?? {
      updatedAtMs: Date.now(),
      amdConnected: false,
      quotaWindows: [],
      todayTokens: 0,
      todayTurns: 0
    };
    const live = this.liveSnapshot;
    const totals = this.computeTodayTotals();

    const convId = typeof conversationId === "string" ? conversationId.trim() : "";
    let activeConv: AmdConversationTelemetry | undefined =
      (live?.activeConversation && (!convId || live.activeConversation.conversationId === convId)
        ? live.activeConversation
        : undefined) ||
      (convId && diskBase.conversationsById?.[convId]) ||
      live?.activeConversation ||
      diskBase.activeConversation;

    if (convId) {
      const transcriptSteps = readTranscriptSteps(this.homeDir, convId);
      if (activeConv) {
        if (transcriptSteps.length > 0 && (!activeConv.steps || activeConv.steps.length === 0)) {
          activeConv = { ...activeConv, steps: transcriptSteps };
        }
      } else if (transcriptSteps.length > 0) {
        activeConv = {
          conversationId: convId,
          latestContextTokens: 0,
          contextLimitTokens: DEFAULT_CONTEXT_LIMIT,
          contextPercent: 0,
          steps: transcriptSteps
        };
      }
    }

    const quotaWindows =
      live?.quotaWindows && live.quotaWindows.length > 0 ? live.quotaWindows : diskBase.quotaWindows;
    const accountEmail = live?.email || diskBase.accountEmail;
    const accountTier = live?.accountTier || diskBase.accountTier;

    return {
      ...diskBase,
      updatedAtMs: Math.max(diskBase.updatedAtMs, live?.updatedAtMs ?? 0),
      ...(accountEmail ? { accountEmail } : {}),
      ...(accountTier ? { accountTier } : {}),
      quotaWindows,
      todayTokens: totals.todayTokens,
      todayTurns: totals.todayTurns,
      ...(activeConv ? { activeConversation: activeConv } : {})
    };
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.listeners.clear();
  }

  private startWatching(): void {
    this.timer = setInterval(() => {
      const sig = statSig(this.file);
      if (!sig || sig === this.lastSig) return;
      this.lastSig = sig;
      const next = this.loadDisk();
      if (!next) return;
      this.cached = next;
      for (const listener of this.listeners) {
        try {
          listener(next);
        } catch {
          // Isolate subscriber errors.
        }
      }
    }, 1200);
    this.timer.unref?.();
  }

  private loadDisk(): AmdLiveTelemetry | undefined {
    try {
      if (!fs.existsSync(this.file)) return undefined;
      const raw = fs.readFileSync(this.file, "utf8");
      if (!raw.trim()) return undefined;
      const parsed = JSON.parse(raw) as Partial<AmdLiveTelemetry>;
      if (!parsed || typeof parsed !== "object") return undefined;
      const updatedAtMs = typeof parsed.updatedAtMs === "number" ? parsed.updatedAtMs : Date.now();
      return {
        updatedAtMs,
        amdConnected: Date.now() - updatedAtMs < 30_000,
        ...(typeof parsed.accountEmail === "string" ? { accountEmail: parsed.accountEmail } : {}),
        ...(typeof parsed.accountTier === "string" ? { accountTier: parsed.accountTier } : {}),
        quotaWindows: Array.isArray(parsed.quotaWindows) ? parsed.quotaWindows : [],
        todayTokens: typeof parsed.todayTokens === "number" ? parsed.todayTokens : 0,
        todayTurns: typeof parsed.todayTurns === "number" ? parsed.todayTurns : 0,
        ...(parsed.activeConversation ? { activeConversation: parsed.activeConversation } : {}),
        ...(parsed.conversationsById ? { conversationsById: parsed.conversationsById } : {})
      };
    } catch {
      return undefined;
    }
  }
}

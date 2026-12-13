import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AmdSwarmBoardMessage,
  AmdSwarmGitCheckResult,
  AmdSwarmMember,
  AmdSwarmReadOptions,
  AmdSwarmSnapshot,
  AmdSwarmWorkerEdit
} from "../protocol.js";

const VALID_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const MAX_BOARD_BYTES = 8 * 1024 * 1024;
const TRANSCRIPT_TAIL_BYTES = 32 * 1024;
const SWARM_SCAN_TTL_MS = 3000;

const EDIT_TOOL_RE =
  /(?:^|_|\.)(edit_file|write_file|apply_edits|replace_file_content|multi_replace_file_content|write_to_file|create_file|patch_file|edit_notebook|code_action|file_change|write_blob|propose_code)$/i;

interface CachedValue<T> {
  sig: string;
  value: T;
}

function statSig(filePath: string): string {
  try {
    const s = fs.statSync(filePath);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "";
  }
}

export function isValidSwarmConversationId(id: unknown): id is string {
  return typeof id === "string" && VALID_ID_RE.test(id);
}

export function normalizeSwarmMembers(raw: unknown): Record<string, AmdSwarmMember> {
  const out: Record<string, AmdSwarmMember> = {};
  if (!raw || typeof raw !== "object") return out;
  const source =
    "members" in (raw as Record<string, unknown>) &&
    (raw as Record<string, unknown>).members &&
    typeof (raw as Record<string, unknown>).members === "object"
      ? ((raw as Record<string, unknown>).members as Record<string, unknown>)
      : (raw as Record<string, unknown>);

  for (const [name, entry] of Object.entries(source)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const m = entry as Record<string, unknown>;
    const phase = typeof m.phase === "string" && m.phase ? m.phase : "RUNNING";
    const desiredState = typeof m.desired_state === "string" ? m.desired_state : undefined;
    const killed = Boolean(m.killed) || desiredState === "KILLED" || phase === "KILLED";
    const appliedModel = typeof m.applied_model === "string" ? m.applied_model : undefined;
    const desiredModel = typeof m.desired_model === "string" ? m.desired_model : undefined;
    const model =
      (typeof m.model === "string" && m.model) ||
      appliedModel ||
      desiredModel ||
      "";
    const conversationId =
      typeof m.conversation_id === "string"
        ? m.conversation_id
        : typeof m.conversationId === "string"
          ? m.conversationId
          : "";
    out[name] = {
      name,
      conversationId,
      model,
      ...(appliedModel ? { appliedModel } : {}),
      ...(desiredModel ? { desiredModel } : {}),
      phase,
      ...(desiredState ? { desiredState } : {}),
      ...(typeof m.role === "string" && m.role ? { role: m.role } : {}),
      ...(typeof m.workspace_mode === "string" && m.workspace_mode ? { workspaceMode: m.workspace_mode } : {}),
      ...(typeof m.workspace === "string" && m.workspace ? { workspace: m.workspace } : {}),
      ...(typeof m.updated_at === "string" && m.updated_at ? { updatedAt: m.updated_at } : {}),
      killed
    };
  }
  return out;
}

export function parseSwarmBoardLines(rawText: string): AmdSwarmBoardMessage[] {
  const out: AmdSwarmBoardMessage[] = [];
  if (!rawText) return out;
  let fallbackSeq = 0;
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
      fallbackSeq += 1;
      const seqNum = Number(obj.seq);
      const seq = Number.isFinite(seqNum) && seqNum > 0 ? seqNum : fallbackSeq;
      const agent = String(obj.agent ?? obj.from ?? obj.sender ?? "").trim();
      const text = String(obj.text ?? obj.body ?? obj.content ?? "");
      const time = typeof obj.time === "string" ? obj.time : typeof obj.ts === "string" ? obj.ts : "";
      const channel = typeof obj.channel === "string" && obj.channel ? obj.channel : "main";
      out.push({ seq, agent, text, time, channel });
    } catch {
      // Ignore torn/partial trailing line while language_server is appending.
    }
  }
  return out;
}

function normalizeRelativePath(raw: string): string {
  return raw.replace(/\\/g, "/").trim();
}

function extractEditedPathsFromRecord(obj: Record<string, unknown>): string[] {
  const paths: string[] = [];
  const args = (obj.args ?? obj.arguments ?? obj.input ?? obj.payload ?? {}) as Record<string, unknown>;
  const directKeys = ["Path", "path", "TargetFile", "targetFile", "target_file", "file_path", "filePath", "AbsolutePath"];
  for (const key of directKeys) {
    const val = args[key] ?? obj[key];
    if (typeof val === "string" && val.trim()) {
      paths.push(normalizeRelativePath(val));
    }
  }
  if (Array.isArray(args.edits)) {
    for (const item of args.edits) {
      if (item && typeof item === "object" && typeof (item as Record<string, unknown>).path === "string") {
        paths.push(normalizeRelativePath((item as Record<string, unknown>).path as string));
      }
    }
  }
  return paths;
}

function readTailUtf8(filePath: string, maxBytes: number): string {
  const stat = fs.statSync(filePath);
  const start = Math.max(0, stat.size - maxBytes);
  const length = stat.size - start;
  if (length <= 0) return "";
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, start);
    return buf.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

export class AmdSwarmService {
  private readonly appDataDir: string;
  private readonly membersCache = new Map<string, CachedValue<{ title?: string; members: Record<string, AmdSwarmMember> }>>();
  private readonly boardCache = new Map<string, CachedValue<AmdSwarmBoardMessage[]>>();
  private readonly editsCache = new Map<string, CachedValue<AmdSwarmWorkerEdit[]>>();
  private swarmDirListCache: { at: number; ids: string[] } = { at: 0, ids: [] };

  constructor(homeDir: string, appDataDirOverride?: string) {
    this.appDataDir = appDataDirOverride ?? path.join(homeDir, ".gemini", "antigravity");
  }

  private brainDir(): string {
    return path.join(this.appDataDir, "brain");
  }

  private swarmDirFor(convId: string): string {
    return path.join(this.brainDir(), convId, ".system_generated", "swarm");
  }

  private readMembersFile(membersFile: string): { title?: string; members: Record<string, AmdSwarmMember> } | null {
    const sig = statSig(membersFile);
    if (!sig) return null;
    const hit = this.membersCache.get(membersFile);
    if (hit && hit.sig === sig) return hit.value;
    try {
      const raw = JSON.parse(fs.readFileSync(membersFile, "utf8")) as Record<string, unknown>;
      const title = typeof raw?.title === "string" && raw.title.trim() ? raw.title.trim() : undefined;
      const value = { ...(title ? { title } : {}), members: normalizeSwarmMembers(raw) };
      if (this.membersCache.size > 64) this.membersCache.clear();
      this.membersCache.set(membersFile, { sig, value });
      return value;
    } catch {
      return hit?.value ?? null;
    }
  }

  private readBoardFile(boardFile: string): AmdSwarmBoardMessage[] {
    const sig = statSig(boardFile);
    if (!sig) return [];
    const hit = this.boardCache.get(boardFile);
    if (hit && hit.sig === sig) return hit.value;
    try {
      const st = fs.statSync(boardFile);
      const raw = st.size > MAX_BOARD_BYTES ? readTailUtf8(boardFile, MAX_BOARD_BYTES) : fs.readFileSync(boardFile, "utf8");
      const value = parseSwarmBoardLines(raw);
      if (this.boardCache.size > 64) this.boardCache.clear();
      this.boardCache.set(boardFile, { sig, value });
      return value;
    } catch {
      return hit?.value ?? [];
    }
  }

  private readWorkerEdits(memberName: string, workerConvId: string): AmdSwarmWorkerEdit[] {
    if (!isValidSwarmConversationId(workerConvId)) return [];
    const transcriptFile = path.join(
      this.brainDir(),
      workerConvId,
      ".system_generated",
      "logs",
      "transcript.jsonl"
    );
    const sig = statSig(transcriptFile);
    if (!sig) return [];
    const cacheKey = `${memberName}:${transcriptFile}`;
    const hit = this.editsCache.get(cacheKey);
    if (hit && hit.sig === sig) return hit.value;

    const edits: AmdSwarmWorkerEdit[] = [];
    try {
      const raw = readTailUtf8(transcriptFile, TRANSCRIPT_TAIL_BYTES);
      const lines = raw.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]?.trim();
        if (!line || !line.startsWith("{")) continue;
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          const toolName = String(obj.toolName ?? obj.name ?? obj.tool ?? obj.stepType ?? obj.type ?? "").trim();
          if (!toolName || !EDIT_TOOL_RE.test(toolName)) continue;
          const filePaths = extractEditedPathsFromRecord(obj);
          const rawTs = obj.timestamp ?? obj.ts ?? obj.time ?? obj.createdAt;
          const ts =
            typeof rawTs === "number" && Number.isFinite(rawTs)
              ? rawTs
              : typeof rawTs === "string" && Number.isFinite(Date.parse(rawTs))
                ? Date.parse(rawTs)
                : 0;
          for (const filePath of filePaths) {
            edits.push({
              id: `${workerConvId}:${i}:${toolName}:${filePath}`,
              member: memberName,
              conversationId: workerConvId,
              tool: toolName,
              filePath,
              ts
            });
          }
        } catch {
          // Ignore partial boundary line.
        }
      }
    } catch {
      // Unreadable transcript is non-fatal.
    }
    const trimmed = edits.slice(-24);
    if (this.editsCache.size > 64) this.editsCache.clear();
    this.editsCache.set(cacheKey, { sig, value: trimmed });
    return trimmed;
  }

  private listRecentSwarmCoordinatorIds(): string[] {
    const now = Date.now();
    if (now - this.swarmDirListCache.at < SWARM_SCAN_TTL_MS) {
      return this.swarmDirListCache.ids;
    }
    const brain = this.brainDir();
    const found: Array<{ id: string; mtimeMs: number }> = [];
    try {
      for (const entry of fs.readdirSync(brain, { withFileTypes: true })) {
        if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
        const membersPath = path.join(brain, entry.name, ".system_generated", "swarm", "members.json");
        try {
          const st = fs.statSync(membersPath);
          if (st.isFile()) found.push({ id: entry.name, mtimeMs: st.mtimeMs });
        } catch {
          // Not a swarm directory.
        }
      }
    } catch {
      // Brain dir may not exist yet.
    }
    found.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const ids = found.slice(0, 64).map((x) => x.id);
    this.swarmDirListCache = { at: now, ids };
    return ids;
  }

  private locate(conversationId: string): {
    coordinatorId: string;
    swarmDir: string;
    isWorker: boolean;
    selfMemberName?: string;
    parsed: { title?: string; members: Record<string, AmdSwarmMember> };
  } | null {
    const ownDir = this.swarmDirFor(conversationId);
    const ownParsed = this.readMembersFile(path.join(ownDir, "members.json"));
    if (ownParsed) {
      return {
        coordinatorId: conversationId,
        swarmDir: ownDir,
        isWorker: false,
        parsed: ownParsed
      };
    }

    for (const candidateId of this.listRecentSwarmCoordinatorIds()) {
      if (candidateId === conversationId) continue;
      const dir = this.swarmDirFor(candidateId);
      const parsed = this.readMembersFile(path.join(dir, "members.json"));
      if (!parsed) continue;
      for (const [name, member] of Object.entries(parsed.members)) {
        if (member.conversationId === conversationId) {
          return {
            coordinatorId: candidateId,
            swarmDir: dir,
            isWorker: name !== "coordinator",
            selfMemberName: name,
            parsed
          };
        }
      }
    }
    return null;
  }

  read(conversationId: string, options?: AmdSwarmReadOptions): AmdSwarmSnapshot {
    if (!isValidSwarmConversationId(conversationId)) {
      return {
        found: false,
        isWorker: false,
        members: {},
        messages: [],
        totalMessages: 0,
        lastSeq: 0,
        workerEdits: []
      };
    }

    const located = this.locate(conversationId);
    if (!located) {
      return {
        found: false,
        isWorker: false,
        members: {},
        messages: [],
        totalMessages: 0,
        lastSeq: 0,
        workerEdits: []
      };
    }

    const allMessages = this.readBoardFile(path.join(located.swarmDir, "board.jsonl"));
    const sinceSeq = typeof options?.sinceSeq === "number" && Number.isFinite(options.sinceSeq) ? options.sinceSeq : 0;
    const messages = sinceSeq > 0 ? allMessages.filter((m) => m.seq > sinceSeq) : allMessages;
    const lastSeq = allMessages.length > 0 ? allMessages[allMessages.length - 1]!.seq : 0;

    const workerEdits: AmdSwarmWorkerEdit[] = [];
    if (options?.includeEdits) {
      let scanned = 0;
      for (const [name, member] of Object.entries(located.parsed.members)) {
        if (name === "coordinator" || member.killed || !member.conversationId) continue;
        if (scanned >= 6) break;
        scanned += 1;
        workerEdits.push(...this.readWorkerEdits(name, member.conversationId));
      }
    }

    return {
      found: true,
      coordinatorId: located.coordinatorId,
      isWorker: located.isWorker,
      ...(located.selfMemberName ? { selfMemberName: located.selfMemberName } : {}),
      ...(located.parsed.title ? { title: located.parsed.title } : {}),
      members: located.parsed.members,
      messages,
      totalMessages: allMessages.length,
      lastSeq,
      workerEdits
    };
  }

  checkGitWorkspace(workspaceInput: string): AmdSwarmGitCheckResult {
    const raw = String(workspaceInput ?? "").trim();
    if (!raw || raw.includes("\u0000")) return { isGit: false };
    let resolved = raw;
    if (/^file:\/\//i.test(raw)) {
      try {
        resolved = fileURLToPath(raw);
      } catch {
        return { isGit: false };
      }
    }
    try {
      let current = path.resolve(resolved);
      if (fs.existsSync(current) && fs.statSync(current).isFile()) {
        current = path.dirname(current);
      }
      for (let depth = 0; depth < 8; depth += 1) {
        if (fs.existsSync(path.join(current, ".git"))) {
          return { isGit: true, rootPath: current };
        }
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
      }
    } catch {
      // Unreachable path -> not a git workspace.
    }
    return { isGit: false };
  }
}

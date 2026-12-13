/*__AMD_UNIFIED_TEAM_SWARM_1_0_0__*/
// AMD+ Teamwork v3.4 — Native In-Session 3-Column Linked Teamwork & Auto-Delegation (0 iframes, 0 source-patches)
// - Keeps Antigravity's native single window, single sidebar, single shared composer (100% safe boot, zero protocol interception)
// - Compact Teamwork toggle in the composer footer opens 3 model pickers in one row
// - Above-composer target selector pill (matching native pill bar) switches between All 3 (parallel) or Column 1/2/3
// - Splits the active conversation display directly above the shared composer into 3 parallel columns sharing one session
// - Auto-inherits existing conversation history via baseTrajectoryIdentifier when enabled mid-chat

"use strict";

const STORAGE_KEY = "teamSwarm.v2";
const LINKED_CTX_START = "<!-- amd-linked-ctx-start -->";
const LINKED_CTX_END = "<!-- amd-linked-ctx-end -->";
const DELEGATE_TAG_RE = /\[\[DELEGATE:([^\]\r\n]+)\]\]([\s\S]*?)(?:\[\[\/DELEGATE\]\]|(?=\[\[DELEGATE:)|$)/gi;
const MAX_LINKED_CONTEXT_CHARS = 3400;
const MAX_LEDGER_ENTRIES = 18;
const MAX_SAVED_SESSIONS = 30;
const MAX_PRIMARY_LINKS = 40;
const DEFAULT_PANE_NAMES = ["nv1", "nv2", "nv3"];
const ACTIVE_STEP_STATUSES = new Set([1, 2, 8, 9, 11]);
const TEAM_SPLIT_ICON =
  "M120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200q-33 0-56.5-23.5T120-200Zm240-80v-400H200v400h160Zm240 0v-400H440v400h160Zm160 0v-400H600v400h160Z";

// ---------------------------------------------------------------------------
// 1. Pure Testable Helpers (exported on module.exports for node:test)
// ---------------------------------------------------------------------------

function normalizePathRel(raw, workspaceRoot) {
  let text = String(raw || "").trim().replace(/^["'`]|["'`]$/g, "").replace(/\\/g, "/");
  if (!text) return "";
  if (workspaceRoot) {
    const root = String(workspaceRoot).replace(/\\/g, "/").replace(/\/+$/, "");
    if (root && text.toLowerCase().startsWith(root.toLowerCase() + "/")) {
      text = text.slice(root.length + 1);
    }
  }
  return text.replace(/^\.\//, "").replace(/\/+/g, "/");
}

function sanitizePaneName(raw, fallbackIdx) {
  const clean = String(raw || "").replace(/[\r\n\[\]]/g, "").trim().slice(0, 24);
  return clean || DEFAULT_PANE_NAMES[fallbackIdx] || `nv${fallbackIdx + 1}`;
}

function stripLinkedContextMarker(rawText) {
  if (typeof rawText !== "string" || !rawText) return "";
  let current = rawText;
  while (true) {
    const startIdx = current.indexOf(LINKED_CTX_START);
    if (startIdx === -1) break;
    const endIdx = current.indexOf(LINKED_CTX_END, startIdx + LINKED_CTX_START.length);
    if (endIdx === -1) break;
    current = (current.slice(0, startIdx) + current.slice(endIdx + LINKED_CTX_END.length)).replace(/^\s+/, "");
  }
  return current;
}

function buildLinkedContextPayload(ledger, targetPaneIndex, lastSyncedLedgerId, userText, options) {
  const opts = options || {};
  const cleanUser = String(userText || "").trim();
  const entries = Array.isArray(ledger) ? ledger : [];
  const lastId = Number(lastSyncedLedgerId) || 0;
  const paneNames = Array.isArray(opts.paneNames) && opts.paneNames.length === 3
    ? opts.paneNames.map((n, i) => sanitizePaneName(n, i))
    : [...DEFAULT_PANE_NAMES];
  const paneModels = Array.isArray(opts.paneModels) && opts.paneModels.length === 3 ? opts.paneModels : ["", "", ""];
  const selfName = paneNames[targetPaneIndex] || DEFAULT_PANE_NAMES[targetPaneIndex];
  const includeRosterRules = opts.includeRosterRules !== false;
  const allowDelegate = opts.allowDelegate !== false;

  let maxSeenId = lastId;
  const unseen = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const eid = Number(entry.id) || 0;
    if (eid > maxSeenId) maxSeenId = eid;
    if (eid > lastId && entry.paneIndex !== targetPaneIndex) {
      unseen.push(entry);
    }
  }

  if (!includeRosterRules && unseen.length === 0) {
    return { payload: cleanUser, nextSyncedLedgerId: maxSeenId, injectedCount: 0 };
  }

  const lines = [LINKED_CTX_START];
  if (includeRosterRules) {
    const others = [0, 1, 2]
      .filter((idx) => idx !== targetPaneIndex)
      .map((idx) => `"${paneNames[idx]}" (Khung ${idx + 1}${paneModels[idx] ? ` · ${paneModels[idx]}` : ""})`)
      .join(", ");
    lines.push(`[Phiên Teamwork 3 khung liên kết — Bạn là "${selfName}" (Khung ${targetPaneIndex + 1}). Đồng nghiệp cùng phiên: ${others}.]`);
    if (allowDelegate) {
      lines.push(
        `QUY TẮC ỦY QUYỀN: Nếu người dùng yêu cầu bạn kêu/nhờ/giao việc cho một hoặc nhiều đồng nghiệp trong danh sách trên (ví dụ nv2, nv3), KHÔNG tự làm thay việc của họ; hãy phản hồi ngắn gọn đã giao việc và xuất MỖI người 1 dòng đúng định dạng thẻ:`
      );
      lines.push(`[[DELEGATE:<tên_đồng_nghiệp>]] <nội dung yêu cầu cụ thể> [[/DELEGATE]]`);
      lines.push(`Bạn có thể xuất nhiều dòng [[DELEGATE:...]] cùng lúc để các đồng nghiệp chạy song song. Hệ thống sẽ tự chạy việc tại cột của từng đồng nghiệp và gửi đầy đủ kết quả hoàn thành về lại cho bạn để bạn tổng hợp và báo cáo người dùng.`);
    } else {
      lines.push(`Đây là yêu cầu được ủy quyền từ đồng nghiệp (hoặc báo cáo hoàn thành): KHÔNG xuất thẻ [[DELEGATE:...]] để tránh vòng lặp; hãy xử lý trực tiếp phần việc được giao hoặc tổng hợp báo cáo rõ ràng cho người dùng.`);
    }
  }

  let injectedCount = 0;
  if (unseen.length > 0) {
    lines.push("[Cập nhật mới nhất từ đồng nghiệp cùng phiên (chỉ để nắm bối cảnh chung, không cần lặp lại)]:");
    const fixedLen = lines.join("\n").length + LINKED_CTX_END.length + 12;
    const budget = Math.max(400, MAX_LINKED_CONTEXT_CHARS - fixedLen);
    const blocks = [];
    let used = 0;
    for (let i = unseen.length - 1; i >= 0; i -= 1) {
      const e = unseen[i];
      const idx = Number(e.paneIndex) || 0;
      const actor = e.paneName || paneNames[idx] || `Khung ${idx + 1}`;
      const parts = [`- ${actor}${e.modelLabel ? ` (${e.modelLabel})` : ""}:`];
      if (e.userPrompt) parts.push(`  Yêu cầu: ${String(e.userPrompt).replace(/\s+/g, " ").slice(0, 160)}`);
      if (e.assistantSummary) parts.push(`  Kết quả: ${String(e.assistantSummary).replace(/\s+/g, " ").slice(0, 380)}`);
      if (Array.isArray(e.editedFiles) && e.editedFiles.length > 0) {
        parts.push(`  Tệp đã sửa: ${e.editedFiles.slice(0, 8).join(", ")}`);
      }
      const block = parts.join("\n");
      if (used + block.length + 1 > budget && blocks.length > 0) break;
      blocks.unshift(block);
      used += block.length + 1;
    }
    injectedCount = blocks.length;
    lines.push(...blocks);
  }

  lines.push(LINKED_CTX_END);
  const payload = `${lines.join("\n")}\n\n${cleanUser}`;
  return {
    payload,
    nextSyncedLedgerId: maxSeenId,
    injectedCount
  };
}

function resolvePaneIndexByName(rawTarget, paneNames) {
  const needle = String(rawTarget || "").trim().replace(/^@/, "").toLowerCase();
  if (!needle) return -1;
  const names = Array.isArray(paneNames) ? paneNames : DEFAULT_PANE_NAMES;
  for (let i = 0; i < names.length; i += 1) {
    if (String(names[i] || "").trim().toLowerCase() === needle) return i;
  }
  const slotMatch = /^(?:khung|pane|nv|nhân\s*viên|nhan\s*vien|slot|cot|cột|model)?\s*([1-3])$/i.exec(needle);
  if (slotMatch) return Number(slotMatch[1]) - 1;
  return -1;
}

function parseDelegationDirectives(assistantText, paneNames, sourcePaneIndex) {
  const text = String(assistantText || "");
  if (!text.includes("[[DELEGATE:")) return [];
  const results = [];
  const seen = new Set();
  DELEGATE_TAG_RE.lastIndex = 0;
  let m;
  while ((m = DELEGATE_TAG_RE.exec(text)) !== null) {
    const rawTargets = String(m[1] || "").trim();
    const task = String(m[2] || "").trim();
    if (!rawTargets || !task) continue;
    const targets = rawTargets.split(/[,;&+]|\bvà\b|\band\b/i).map((t) => t.trim()).filter(Boolean);
    for (const rawTarget of targets) {
      const targetIdx = resolvePaneIndexByName(rawTarget, paneNames);
      if (targetIdx < 0 || targetIdx > 2 || targetIdx === sourcePaneIndex) continue;
      const key = `${targetIdx}:${task}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        targetPaneIndex: targetIdx,
        targetName: sanitizePaneName((paneNames || DEFAULT_PANE_NAMES)[targetIdx], targetIdx),
        task
      });
    }
  }
  return results;
}

function stripDelegationTags(text) {
  return String(text || "").replace(DELEGATE_TAG_RE, "").replace(/\n{3,}/g, "\n\n").trim();
}

function normalizeSendTarget(raw) {
  if (raw === 0 || raw === 1 || raw === 2) return raw;
  if (raw === "0" || raw === "1" || raw === "2") return Number(raw);
  return "all";
}

function resolveTargetSlots(sendTarget) {
  const norm = normalizeSendTarget(sendTarget);
  return norm === "all" ? [0, 1, 2] : [norm];
}

function normalizeSlotModelRef(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = typeof raw.label === "string" ? raw.label.trim() : "";
  const value = typeof raw.value === "number" || typeof raw.value === "string" ? raw.value : undefined;
  const isCustom = Boolean(raw.isCustom);
  if (!label && value === undefined) return null;
  return {
    ...(value !== undefined ? { value } : {}),
    label,
    isCustom
  };
}

function resolveSlotModelOption(slotRef, modelOptions, customModels, fallbackModel) {
  const options = Array.isArray(modelOptions) ? modelOptions : [];
  const customs = Array.isArray(customModels) ? customModels : [];
  const all = [...options, ...customs];
  const ref = normalizeSlotModelRef(slotRef);

  if (ref) {
    if (ref.isCustom && ref.label) {
      const customHit = customs.find((m) => m && m.label === ref.label);
      if (customHit) return customHit;
    }
    if (ref.label) {
      const labelHit = all.find((m) => m && m.label === ref.label);
      if (labelHit) return labelHit;
    }
    if (ref.value !== undefined) {
      const valHit = all.find((m) => m && m.value === ref.value && Boolean(m.isCustom) === ref.isCustom)
        || all.find((m) => m && m.value === ref.value);
      if (valHit) return valHit;
    }
  }

  return fallbackModel || options[0] || customs[0] || null;
}

function cloneCascadeConfigForModel(baseConfig, modelOption, customModelsMap) {
  if (!baseConfig || typeof baseConfig !== "object") {
    if (!modelOption || modelOption.value === undefined) return undefined;
    return {
      plannerConfig: {
        planModel: modelOption.value,
        ...(modelOption.isCustom && modelOption.label && customModelsMap?.[modelOption.label]
          ? { customModelInfoOverride: customModelsMap[modelOption.label] }
          : {})
      }
    };
  }
  let cloned;
  try {
    cloned = typeof structuredClone === "function" ? structuredClone(baseConfig) : JSON.parse(JSON.stringify(baseConfig));
  } catch {
    cloned = { ...baseConfig, plannerConfig: baseConfig.plannerConfig ? { ...baseConfig.plannerConfig } : {} };
  }
  if (!modelOption || modelOption.value === undefined) return cloned;
  if (!cloned.plannerConfig || typeof cloned.plannerConfig !== "object") {
    cloned.plannerConfig = {};
  }
  cloned.plannerConfig.planModel = modelOption.value;
  if (modelOption.isCustom && modelOption.label && customModelsMap && customModelsMap[modelOption.label]) {
    cloned.plannerConfig.customModelInfoOverride = customModelsMap[modelOption.label];
  } else {
    cloned.plannerConfig.customModelInfoOverride = undefined;
  }
  cloned.checkpointConfig = undefined;
  cloned.plannerConfig.planExecuteConfig = undefined;
  return cloned;
}

function buildParallelCascadePlan({ primaryCascadeId, existingPaneIds, targetSlots, slotModels, workspaceContext }) {
  const slots = Array.isArray(targetSlots) && targetSlots.length > 0 ? targetSlots : [0, 1, 2];
  const paneIds = Array.isArray(existingPaneIds) && existingPaneIds.length === 3
    ? existingPaneIds.map((id) => (typeof id === "string" && id ? id : null))
    : [primaryCascadeId || null, null, null];
  if (primaryCascadeId && !paneIds[0]) paneIds[0] = primaryCascadeId;

  const isFromHome = !primaryCascadeId;
  const actions = slots.map((slotIdx) => {
    const currentId = paneIds[slotIdx];
    const model = Array.isArray(slotModels) ? slotModels[slotIdx] || null : null;
    if (currentId) {
      return {
        slotIdx,
        cascadeId: currentId,
        needsStart: false,
        inheritFromCascadeId: null,
        archiveInSidebar: slotIdx > 0,
        model
      };
    }
    return {
      slotIdx,
      cascadeId: null,
      needsStart: true,
      inheritFromCascadeId: !isFromHome && slotIdx > 0 ? primaryCascadeId : null,
      archiveInSidebar: slotIdx > 0,
      model
    };
  });

  return {
    isFromHome,
    primaryCascadeId: primaryCascadeId || null,
    workspaceContext: workspaceContext || {},
    actions
  };
}

function makeEmptySession(options) {
  const opts = options || {};
  const names = Array.isArray(opts.names) && opts.names.length === 3
    ? opts.names.map((n, i) => sanitizePaneName(n, i))
    : [...DEFAULT_PANE_NAMES];
  const models = Array.isArray(opts.models) && opts.models.length === 3
    ? opts.models.map((m) => String(m || ""))
    : ["", "", ""];
  const now = Date.now();
  return {
    id: opts.id || `tw-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(opts.title || "Teamwork mới"),
    createdAt: Number(opts.createdAt) || now,
    updatedAt: Number(opts.updatedAt) || now,
    workspaceUri: String(opts.workspaceUri || ""),
    workspaceMode: opts.workspaceMode === "worktree" ? "worktree" : "shared",
    linkContextEnabled: opts.linkContextEnabled !== false,
    nextLedgerId: 0,
    ledger: [],
    handledDelegations: [],
    panes: [0, 1, 2].map((i) => ({
      name: names[i],
      cascadeId: null,
      modelKey: models[i] || "",
      lastSyncedLedgerId: 0,
      recordedTurnCount: 0
    }))
  };
}

function normalizeSessionRecord(raw, fallbackNames, fallbackModels) {
  const s = raw && typeof raw === "object" ? raw : {};
  const panesRaw = Array.isArray(s.panes) && s.panes.length === 3 ? s.panes : [{}, {}, {}];
  const panes = [0, 1, 2].map((i) => {
    const p = panesRaw[i] && typeof panesRaw[i] === "object" ? panesRaw[i] : {};
    return {
      name: typeof p.name === "string" && p.name.trim() ? sanitizePaneName(p.name, i) : fallbackNames[i],
      cascadeId: typeof p.cascadeId === "string" && p.cascadeId ? p.cascadeId : null,
      modelKey: typeof p.modelKey === "string" ? p.modelKey : fallbackModels[i] || "",
      lastSyncedLedgerId: Number(p.lastSyncedLedgerId) || 0,
      recordedTurnCount: Number(p.recordedTurnCount) || 0
    };
  });

  const ledgerRaw = Array.isArray(s.ledger) ? s.ledger : [];
  const ledger = ledgerRaw
    .filter((e) => e && typeof e === "object" && Number.isFinite(Number(e.id)))
    .slice(-MAX_LEDGER_ENTRIES)
    .map((e) => ({
      id: Number(e.id),
      paneIndex: Number(e.paneIndex) || 0,
      paneName: String(e.paneName || panes[Number(e.paneIndex) || 0]?.name || ""),
      modelLabel: String(e.modelLabel || ""),
      userPrompt: String(e.userPrompt || ""),
      assistantSummary: String(e.assistantSummary || ""),
      editedFiles: Array.isArray(e.editedFiles) ? e.editedFiles.map((f) => String(f || "")).filter(Boolean) : [],
      ts: Number(e.ts) || 0
    }));

  const handledDelegations = Array.isArray(s.handledDelegations)
    ? s.handledDelegations.filter((x) => typeof x === "string" && x).slice(-80)
    : [];

  return {
    id: typeof s.id === "string" && s.id ? s.id : `tw-${Date.now().toString(36)}`,
    title: typeof s.title === "string" && s.title.trim() ? s.title.trim() : "Teamwork mới",
    createdAt: Number(s.createdAt) || Date.now(),
    updatedAt: Number(s.updatedAt) || Number(s.createdAt) || Date.now(),
    workspaceUri: typeof s.workspaceUri === "string" ? s.workspaceUri : "",
    workspaceMode: s.workspaceMode === "worktree" ? "worktree" : "shared",
    linkContextEnabled: s.linkContextEnabled !== false,
    nextLedgerId: Math.max(Number(s.nextLedgerId) || 0, ledger.reduce((m, x) => Math.max(m, x.id), 0)),
    ledger,
    handledDelegations,
    panes
  };
}

function normalizePrimaryLinkEntry(primaryId, raw) {
  const entry = raw && typeof raw === "object" ? raw : {};
  const rawPanes = Array.isArray(entry.paneCascadeIds) && entry.paneCascadeIds.length === 3
    ? entry.paneCascadeIds
    : [primaryId, null, null];
  const paneCascadeIds = [0, 1, 2].map((i) => {
    const id = rawPanes[i];
    if (i === 0) return typeof id === "string" && id ? id : primaryId;
    return typeof id === "string" && id ? id : null;
  });
  const rawModels = Array.isArray(entry.slotModels) && entry.slotModels.length === 3 ? entry.slotModels : [null, null, null];
  const paneNames = Array.isArray(entry.paneNames) && entry.paneNames.length === 3
    ? entry.paneNames.map((n, i) => sanitizePaneName(n, i))
    : [...DEFAULT_PANE_NAMES];
  const ledgerRaw = Array.isArray(entry.ledger) ? entry.ledger : [];
  const ledger = ledgerRaw
    .filter((e) => e && typeof e === "object" && Number.isFinite(Number(e.id)))
    .slice(-MAX_LEDGER_ENTRIES)
    .map((e) => ({
      id: Number(e.id),
      paneIndex: Number(e.paneIndex) || 0,
      paneName: String(e.paneName || paneNames[Number(e.paneIndex) || 0] || ""),
      modelLabel: String(e.modelLabel || ""),
      userPrompt: String(e.userPrompt || ""),
      assistantSummary: String(e.assistantSummary || ""),
      editedFiles: Array.isArray(e.editedFiles) ? e.editedFiles.map((f) => String(f || "")).filter(Boolean) : [],
      ts: Number(e.ts) || 0
    }));
  const paneSyncedLedgerIds = Array.isArray(entry.paneSyncedLedgerIds) && entry.paneSyncedLedgerIds.length === 3
    ? entry.paneSyncedLedgerIds.map((v) => Number(v) || 0)
    : [0, 0, 0];
  const paneRecordedTurns = Array.isArray(entry.paneRecordedTurns) && entry.paneRecordedTurns.length === 3
    ? entry.paneRecordedTurns.map((v) => Number(v) || 0)
    : [0, 0, 0];
  const handledDelegations = Array.isArray(entry.handledDelegations)
    ? entry.handledDelegations.filter((x) => typeof x === "string" && x).slice(-80)
    : [];
  return {
    enabled: entry.enabled !== false,
    paneCascadeIds,
    slotModels: [0, 1, 2].map((i) => normalizeSlotModelRef(rawModels[i])),
    sendTarget: normalizeSendTarget(entry.sendTarget),
    paneNames,
    nextLedgerId: Math.max(Number(entry.nextLedgerId) || 0, ledger.reduce((m, x) => Math.max(m, x.id), 0)),
    ledger,
    paneSyncedLedgerIds,
    paneRecordedTurns,
    handledDelegations,
    updatedAt: Number(entry.updatedAt) || Date.now()
  };
}

function normalizeStorageState(raw) {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const selectedModels = Array.isArray(base.selectedModels) && base.selectedModels.length === 3
    ? base.selectedModels.map((m) => String(m || ""))
    : ["", "", ""];
  const defaultNames = Array.isArray(base.defaultNames) && base.defaultNames.length === 3
    ? base.defaultNames.map((n, i) => sanitizePaneName(n, i))
    : [...DEFAULT_PANE_NAMES];
  const linkContextEnabled = base.linkContextEnabled !== false;
  const workspaceMode = base.workspaceMode === "worktree" ? "worktree" : "shared";

  let rawList = Array.isArray(base.sessions) ? base.sessions : [];
  if (rawList.length === 0 && base.session && typeof base.session === "object") {
    rawList = [base.session];
  }

  const seenIds = new Set();
  const sessions = [];
  for (const item of rawList) {
    const rec = normalizeSessionRecord(item, defaultNames, selectedModels);
    if (seenIds.has(rec.id)) continue;
    seenIds.add(rec.id);
    sessions.push(rec);
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  const trimmed = sessions.slice(0, MAX_SAVED_SESSIONS);

  if (trimmed.length === 0) {
    trimmed.push(makeEmptySession({ names: defaultNames, models: selectedModels, linkContextEnabled, workspaceMode }));
  }

  const activeSessionId =
    typeof base.activeSessionId === "string" && trimmed.some((s) => s.id === base.activeSessionId)
      ? base.activeSessionId
      : trimmed[0].id;

  const rawByPrimary = base.sessionsByPrimary && typeof base.sessionsByPrimary === "object" && !Array.isArray(base.sessionsByPrimary)
    ? base.sessionsByPrimary
    : {};
  const primaryPairs = Object.entries(rawByPrimary)
    .filter(([k]) => typeof k === "string" && k.trim().length > 0)
    .map(([k, v]) => [k, normalizePrimaryLinkEntry(k, v)])
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, MAX_PRIMARY_LINKS);
  const sessionsByPrimary = Object.fromEntries(primaryPairs);

  const rawDraftModels = Array.isArray(base.draftSlotModels) && base.draftSlotModels.length === 3
    ? base.draftSlotModels
    : [null, null, null];

  return {
    selectedModels,
    defaultNames,
    linkContextEnabled,
    workspaceMode,
    activeSessionId,
    sessions: trimmed,
    draftEnabled: Boolean(base.draftEnabled),
    draftSendTarget: normalizeSendTarget(base.draftSendTarget),
    draftSlotModels: [0, 1, 2].map((i) => normalizeSlotModelRef(rawDraftModels[i])),
    sessionsByPrimary
  };
}

function isStepActiveStatus(status) {
  if (ACTIVE_STEP_STATUSES.has(status)) return true;
  const s = String(status || "").toUpperCase();
  return s.includes("RUNNING") || s.includes("GENERATING") || s.includes("PENDING") || s.includes("QUEUED");
}

function classifyStepInfo(step) {
  if (step?.step && typeof step.step === "object" && typeof step.step.case === "string") {
    return { kind: step.step.case, val: step.step.value || {} };
  }
  const typeStr = String(step?.type || step?.stepType || "");
  if (step?.userInput || /USER_INPUT/i.test(typeStr)) return { kind: "userInput", val: step.userInput || {} };
  if (step?.plannerResponse || /PLANNER_RESPONSE/i.test(typeStr)) return { kind: "plannerResponse", val: step.plannerResponse || {} };
  if (step?.notifyUser || /NOTIFY_USER/i.test(typeStr)) return { kind: "notifyUser", val: step.notifyUser || {} };
  if (step?.errorMessage || /ERROR_MESSAGE/i.test(typeStr)) return { kind: "errorMessage", val: step.errorMessage || {} };
  if (step?.codeAction || /CODE_ACTION|FILE_CHANGE|EDIT_NOTEBOOK|WRITE_BLOB/i.test(typeStr)) {
    return { kind: "codeAction", val: step.codeAction || step.fileChange || {} };
  }
  if (step?.runCommand || /RUN_COMMAND/i.test(typeStr)) return { kind: "runCommand", val: step.runCommand || {} };
  if (step?.viewFile || /VIEW_FILE/i.test(typeStr)) return { kind: "viewFile", val: step.viewFile || {} };
  if (step?.grepSearch || /GREP_SEARCH|FIND_BY_NAME|CODE_SEARCH/i.test(typeStr)) {
    return { kind: "search", val: step.grepSearch || step.findByName || {} };
  }
  return { kind: typeStr || "other", val: step || {} };
}

function extractUserInputText(val) {
  const parts = [];
  if (Array.isArray(val?.items)) {
    for (const it of val.items) {
      if (typeof it === "string") {
        parts.push(it);
      } else if (typeof it?.chunk?.value === "string") {
        parts.push(it.chunk.value);
      } else if (typeof it?.text === "string") {
        parts.push(it.text);
      } else {
        const sc = it?.item?.slashCommand || it?.chunk?.value?.scopeItem?.value;
        const scName = sc?.info?.name;
        const ruleName = it?.item?.rule?.ruleName;
        const fileUri = it?.item?.file?.absoluteUri || it?.item?.directory?.absoluteUri;
        if (typeof scName === "string" && scName) {
          parts.push(`/${scName}`);
        } else if (typeof ruleName === "string" && ruleName) {
          parts.push(`/${ruleName}`);
        } else if (typeof fileUri === "string" && fileUri) {
          const base = fileUri.replace(/\\/g, "/").split("/").filter(Boolean).pop() || fileUri;
          parts.push(`@${base}`);
        }
      }
    }
  }
  let text = parts.join(" ").trim();
  if (!text && typeof val?.userResponse === "string") text = val.userResponse;
  if (!text && typeof val?.query === "string") text = val.query;
  return stripLinkedContextMarker(text.replace(/^\[object Object\]\s*/g, "").trim());
}

function extractEditedFileFromStep(kind, val, workspaceRoot) {
  if (kind !== "codeAction") return "";
  const raw =
    val?.actionSpec?.targetFile ||
    val?.targetFile ||
    val?.filePath ||
    val?.path ||
    val?.absolutePath ||
    val?.uri ||
    "";
  return normalizePathRel(String(raw).replace(/^file:\/\/\//i, ""), workspaceRoot);
}

function normalizeTrajectorySteps(rawSteps, workspaceRoot) {
  const steps = Array.isArray(rawSteps) ? rawSteps : [];
  const turns = [];
  let current = null;
  let isBusy = false;
  let generatorModel = "";

  const ensureTurn = (idx) => {
    if (!current) {
      current = {
        id: `turn-${idx}`,
        userText: "",
        thinking: "",
        toolCalls: [],
        assistantText: "",
        errorText: "",
        editedFiles: [],
        isStreaming: false
      };
      turns.push(current);
    }
    return current;
  };

  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    if (!s || typeof s !== "object") continue;
    const active = isStepActiveStatus(s.status);
    if (active) isBusy = true;

    const genModel = s?.metadata?.generatorModel || s?.metadata?.modelDisplayName;
    if (genModel) generatorModel = String(genModel);

    const { kind, val } = classifyStepInfo(s);

    if (kind === "userInput") {
      const userText = extractUserInputText(val);
      current = {
        id: `turn-${i}`,
        userText,
        thinking: "",
        toolCalls: [],
        assistantText: "",
        errorText: "",
        editedFiles: [],
        isStreaming: false
      };
      turns.push(current);
      continue;
    }

    const turn = ensureTurn(i);
    if (active) turn.isStreaming = true;

    if (kind === "plannerResponse") {
      const resp =
        (typeof val.modifiedResponse === "string" && val.modifiedResponse) ||
        (typeof val.response === "string" && val.response) ||
        (typeof val.content === "string" && val.content) ||
        (typeof val.text === "string" && val.text) ||
        "";
      if (resp.trim()) {
        turn.assistantText = turn.assistantText ? `${turn.assistantText}\n\n${resp.trim()}` : resp.trim();
      }
      const thought = val.thought || val.thinking || "";
      if (typeof thought === "string" && thought.trim()) {
        turn.thinking = turn.thinking ? `${turn.thinking}\n\n${thought.trim()}` : thought.trim();
      }
      if (Array.isArray(val.toolCalls)) {
        for (const tc of val.toolCalls) {
          const name = String(tc?.name || tc?.toolName || "tool");
          turn.toolCalls.push({ label: name, detail: "", isEdit: /edit|write|replace/i.test(name), filePath: "" });
        }
      }
    } else if (kind === "notifyUser") {
      const content = String(val.notificationContent || val.message || "").trim();
      if (content) {
        turn.assistantText = turn.assistantText ? `${turn.assistantText}\n\n${content}` : content;
      }
    } else if (kind === "errorMessage") {
      const err = String(val.error?.userErrorMessage || val.error?.message || val.message || "Đã xảy ra lỗi khi xử lý.").trim();
      if (err) turn.errorText = err;
    } else if (kind === "codeAction") {
      const fp = extractEditedFileFromStep(kind, val, workspaceRoot);
      if (fp && !turn.editedFiles.includes(fp)) turn.editedFiles.push(fp);
      turn.toolCalls.push({ label: "Chỉnh sửa mã", detail: fp, isEdit: true, filePath: fp });
    } else if (kind === "runCommand") {
      const cmd = String(val.commandLine || val.command || "").trim().slice(0, 64);
      turn.toolCalls.push({ label: "Chạy lệnh", detail: cmd, isEdit: false, filePath: "" });
    } else if (kind === "viewFile") {
      const fp = normalizePathRel(String(val.absolutePathUri || val.path || "").replace(/^file:\/\/\//i, ""), workspaceRoot);
      turn.toolCalls.push({ label: "Đọc tệp", detail: fp, isEdit: false, filePath: "" });
    } else if (kind === "search") {
      const q = String(val.query || val.pattern || "").trim().slice(0, 48);
      turn.toolCalls.push({ label: "Tìm kiếm", detail: q, isEdit: false, filePath: "" });
    }
  }

  return { turns, isBusy, generatorModel };
}

function detectSharedFileCollisions(panes) {
  const ownersByFile = new Map();
  for (let i = 0; i < (panes || []).length; i += 1) {
    const pane = panes[i];
    const files = new Set();
    for (const turn of pane?.turns || []) {
      for (const fp of turn.editedFiles || []) {
        if (fp) files.add(fp);
      }
    }
    for (const fp of files) {
      if (!ownersByFile.has(fp)) ownersByFile.set(fp, []);
      ownersByFile.get(fp).push(i);
    }
  }
  const collisions = [];
  for (const [filePath, paneIndices] of ownersByFile.entries()) {
    if (paneIndices.length >= 2) collisions.push({ filePath, paneIndices });
  }
  return collisions;
}

function extractScalarModelEnum(chosenModel) {
  const m = chosenModel?.modelOrAlias?.model ?? chosenModel?.value;
  if (typeof m === "string" && m.trim()) return m.trim();
  if (typeof m === "number" && Number.isFinite(m) && m > 0) return m;
  return undefined;
}

function buildStartCascadePayloads({ cascadeId, workspaceContext, chosenModel, baseCascadeId }) {
  const ctx = workspaceContext || {};
  const scalarModel = extractScalarModelEnum(chosenModel);
  const hasProject = Boolean(ctx.projectId && ctx.projectId !== "outside-of-project");
  const uris = Array.isArray(ctx.workspaceUris) ? ctx.workspaceUris.filter(Boolean) : [];

  const agentProjectEnv = hasProject
    ? {
        projectId: ctx.projectId,
        target: ctx.environmentId
          ? { case: "environmentId", value: ctx.environmentId }
          : { case: "defaultProjectEnvironment", value: {} }
      }
    : undefined;

  const baseTrajectoryIdentifier = baseCascadeId
    ? { identifier: { case: "cascadeId", value: String(baseCascadeId) } }
    : undefined;

  const agentServiceReq = {
    cascadeId,
    source: 1,
    trajectoryType: 4,
    ...(baseTrajectoryIdentifier ? { baseTrajectoryIdentifier } : {}),
    ...(agentProjectEnv ? { projectEnvConfig: agentProjectEnv } : uris.length > 0 ? { workspaceUris: uris } : {}),
    ...(scalarModel !== undefined ? { requestedModel: scalarModel } : {})
  };

  const rpcProjectEnv = hasProject
    ? ctx.environmentId
      ? { projectId: ctx.projectId, environmentId: ctx.environmentId }
      : { projectId: ctx.projectId, defaultProjectEnvironment: {} }
    : undefined;

  const rpcJsonReq = {
    cascadeId,
    source: 1,
    trajectoryType: 4,
    ...(baseCascadeId ? { baseTrajectoryIdentifier: { cascadeId: String(baseCascadeId) } } : {}),
    ...(rpcProjectEnv ? { projectEnvConfig: rpcProjectEnv } : uris.length > 0 ? { workspaceUris: uris } : {}),
    ...(scalarModel !== undefined ? { requestedModel: scalarModel } : {})
  };

  return { agentServiceReq, rpcJsonReq };
}

function filterNativeSlashCommands(currentText) {
  const trimmed = String(currentText || "").trim();
  if (!trimmed.startsWith("/") || /\s/.test(trimmed)) return [];
  const q = trimmed.slice(1).toLowerCase();
  const items = [
    { cmd: "/teamswarm", label: "teamswarm", desc: "Bật / tắt chế độ Teamwork 3 cột song song cùng phiên", badge: "TEAMWORK", action: "open" },
    { cmd: "/chat1", label: "chat1", desc: "Bật Teamwork & chọn gửi riêng Cột 1", badge: "CỘT 1", action: "pane", slot: 0 },
    { cmd: "/chat2", label: "chat2", desc: "Bật Teamwork & chọn gửi riêng Cột 2", badge: "CỘT 2", action: "pane", slot: 1 },
    { cmd: "/chat3", label: "chat3", desc: "Bật Teamwork & chọn gửi riêng Cột 3", badge: "CỘT 3", action: "pane", slot: 2 }
  ];
  if (!q) return items;
  return items.filter((item) => item.label.startsWith(q));
}

function formatRelativeTimeVi(tsMs, nowMs) {
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  const diffSec = Math.max(0, Math.floor((now - (Number(tsMs) || now)) / 1000));
  if (diffSec < 60) return "mới";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}p`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}g`;
  const days = Math.floor(hrs / 24);
  return `${days}n`;
}

const AMD_COMPACT_MODEL_TEXT =
  "ON-DEMAND COMPACTION (AMD+ V2.0 Structured):\n" +
  "The user triggered this compaction. Follow any instructions in their latest message, if present.\n" +
  "Compact this conversation history into a concise, high-density <CONTEXT_SUMMARY> checkpoint covering:\n" +
  "1. Goal & Scope\n" +
  "2. Verified Architecture & Key Decisions\n" +
  "3. Exact Files Created/Modified\n" +
  "4. Open Errors / Blockers & Concrete Next Steps\n" +
  "Prune all prior redundant conversational steps and raw tool dumps so subsequent responses operate strictly from this checkpoint forward.";

const FALLBACK_SLASH_COMMANDS = [
  { name: "plan", title: "Plan", description: "Lập kế hoạch từng bước trước khi triển khai" },
  { name: "compact", title: "Compact", description: "Nén gọn ngữ cảnh khung hiện tại để giải phóng token", modelFacingText: AMD_COMPACT_MODEL_TEXT },
  { name: "boost", title: "Boost", description: "Tư duy sâu đa góc nhìn và kiểm chứng chặt chẽ" },
  { name: "goal", title: "Goal", description: "Tác vụ dài hơi, làm triệt để đến khi đạt mục tiêu" },
  { name: "grill-me", title: "Grill Me", description: "Phỏng vấn chốt các quyết định thiết kế trước khi làm" },
  { name: "learn", title: "Learn", description: "Ghi nhớ quy chuẩn/kinh nghiệm vừa xử lý cho các phiên sau" },
  { name: "schedule", title: "Schedule", description: "Hẹn giờ hoặc tạo lịch chạy định kỳ" }
];

function detectTypeaheadTrigger(text, caretPos) {
  const str = String(text || "");
  const pos = Math.max(0, Math.min(str.length, typeof caretPos === "number" ? caretPos : str.length));
  const before = str.slice(0, pos);
  const m = /(?:^|[\s\n])([/@])([^\s\n/@]*)$/.exec(before);
  if (!m) return null;
  const sigil = m[1];
  const query = m[2] || "";
  const start = pos - query.length - 1;
  return {
    kind: sigil === "/" ? "slash" : "mention",
    query,
    start,
    end: pos
  };
}

function normalizeSlashCatalog(rawCommands, rawWorkflows) {
  const out = [];
  const seen = new Set();
  const pushItem = (entry) => {
    const name = String(entry?.name || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      kind: entry.kind || "slash",
      name,
      title: String(entry.title || name).trim(),
      description: String(entry.description || "").trim(),
      info: entry.info || null,
      path: entry.path || "",
      modelFacingText: entry.modelFacingText || ""
    });
  };

  for (const item of Array.isArray(rawCommands) ? rawCommands : []) {
    if (!item || typeof item !== "object") continue;
    if (item.info && typeof item.info === "object" && typeof item.info.name === "string") {
      pushItem({
        kind: "slash",
        name: item.info.name,
        title: item.title || item.info.displayName || item.info.name,
        description: item.description || "",
        info: item.info
      });
    } else if (typeof item.path === "string" && typeof item.name === "string") {
      pushItem({
        kind: "workflow",
        name: item.name,
        title: item.title || item.name,
        description: item.description || "",
        path: item.path
      });
    } else if (typeof item.name === "string") {
      pushItem({
        kind: "slash",
        name: item.name,
        title: item.title || item.name,
        description: item.description || "",
        modelFacingText: item.modelFacingText || ""
      });
    }
  }

  for (const wf of Array.isArray(rawWorkflows) ? rawWorkflows : []) {
    if (!wf || typeof wf !== "object" || typeof wf.name !== "string") continue;
    pushItem({
      kind: "workflow",
      name: wf.name,
      title: wf.name,
      description: wf.description || "",
      path: wf.path || ""
    });
  }

  const hasServerBuiltins = out.length > 0;
  for (const fb of FALLBACK_SLASH_COMMANDS) {
    if (fb.name === "compact" || !hasServerBuiltins) {
      pushItem({
        kind: "slash",
        name: fb.name,
        title: fb.title,
        description: fb.description,
        modelFacingText: fb.modelFacingText || ""
      });
    }
  }

  return out;
}

function filterSlashCatalog(catalog, query) {
  const list = Array.isArray(catalog) ? catalog : [];
  const q = String(query || "").trim().toLowerCase();
  if (!q) return list.slice(0, 14);
  const starts = [];
  const contains = [];
  for (const item of list) {
    const n = item.name.toLowerCase();
    const t = item.title.toLowerCase();
    const d = item.description.toLowerCase();
    if (n.startsWith(q) || t.startsWith(q)) starts.push(item);
    else if (n.includes(q) || t.includes(q) || d.includes(q)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, 14);
}

function buildCascadeMessageItems({ userText, linkedPrefix, selectedCommands, attachedMentions, slashCatalog }) {
  let cleanUser = String(userText || "").trim();
  const effectiveCommands = Array.isArray(selectedCommands) ? [...selectedCommands] : [];
  const catalog = Array.isArray(slashCatalog) ? slashCatalog : [];

  const leadSlash = /^\/([a-zA-Z0-9_.:-]+)(?:\s+([\s\S]*))?$/.exec(cleanUser);
  if (leadSlash) {
    const typedName = leadSlash[1].toLowerCase();
    const matched = catalog.find((c) => c.name.toLowerCase() === typedName);
    if (matched) {
      if (!effectiveCommands.some((c) => c.name.toLowerCase() === matched.name.toLowerCase())) {
        effectiveCommands.unshift(matched);
      }
      cleanUser = String(leadSlash[2] || "").trim();
    }
  }

  const items = [];
  const commandNames = [];
  for (const cmd of effectiveCommands) {
    if (!cmd || !cmd.name) continue;
    commandNames.push(cmd.name);
    if (cmd.kind === "workflow" && cmd.path) {
      items.push({
        item: {
          rule: {
            rulePath: cmd.path,
            ruleName: cmd.name,
            description: cmd.description || ""
          }
        }
      });
    } else if (cmd.info && typeof cmd.info === "object") {
      items.push({
        item: {
          slashCommand: {
            info: cmd.info,
            argumentValues: {}
          }
        }
      });
    } else {
      items.push({
        item: {
          slashCommand: {
            info: {
              name: cmd.name,
              displayName: cmd.title || cmd.name,
              modelFacingText: cmd.modelFacingText || `/${cmd.name}`,
              type: 1
            },
            argumentValues: {}
          }
        }
      });
    }
  }

  const mentionLabels = [];
  for (const m of Array.isArray(attachedMentions) ? attachedMentions : []) {
    if (m?.scopeItem && typeof m.scopeItem === "object") {
      items.push({ item: m.scopeItem });
      if (m.label) mentionLabels.push(`@${m.label}`);
    }
  }

  const prefix = String(linkedPrefix || "").trim();
  const finalText = prefix && cleanUser
    ? `${prefix}\n\n${cleanUser}`
    : prefix && commandNames.length === 0
      ? prefix
      : cleanUser
        ? cleanUser
        : prefix;

  if (finalText) {
    items.push({ text: finalText });
  }

  const displayParts = [
    ...commandNames.map((n) => `/${n}`),
    ...mentionLabels,
    ...(cleanUser ? [cleanUser] : [])
  ];

  return {
    items,
    displayPrompt: displayParts.join(" ").trim(),
    commandNames
  };
}

function buildNativePaneUrl(origin, cascadeId, slotIdx, sessionId, resetNonce, projectId) {
  const base = String(origin || "").replace(/\/+$/, "");
  const pathPart = cascadeId ? `/c/${encodeURIComponent(String(cascadeId))}` : "/";
  const qs = new URLSearchParams();
  if (projectId) qs.set("project", String(projectId));
  qs.set("amd_ts_pane", String(slotIdx));
  if (sessionId) qs.set("amd_ts_sess", String(sessionId));
  if (resetNonce) qs.set("amd_ts_r", String(resetNonce));
  return `${base}${pathPart}?${qs.toString()}`;
}

function extractProjectFolderName(rawUriOrPath) {
  const clean = String(rawUriOrPath || "")
    .trim()
    .replace(/^file:\/\/\//i, "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "");
  if (!clean) return "";
  try {
    const decoded = decodeURIComponent(clean);
    const parts = decoded.split("/").filter(Boolean);
    return parts[parts.length - 1] || "";
  } catch {
    const parts = clean.split("/").filter(Boolean);
    return parts[parts.length - 1] || "";
  }
}

function encodeProtoVarint(value) {
  let v = Number(value) >>> 0;
  const out = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return new Uint8Array(out);
}

function concatUint8(parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function readProtoVarint(bytes, start) {
  let value = 0;
  let shift = 0;
  let pos = start;
  while (pos < bytes.length) {
    const b = bytes[pos++];
    value += (b & 0x7f) * (2 ** shift);
    if ((b & 0x80) === 0) return { value, next: pos };
    shift += 7;
    if (shift > 56) break;
  }
  return null;
}

function extractCascadeIdFromProto(bytes) {
  const dec = new TextDecoder("utf-8", { fatal: false });
  let pos = 0;
  while (pos < bytes.length) {
    const tag = readProtoVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fieldNum = Math.floor(tag.value / 8);
    const wireType = tag.value & 7;
    if (wireType === 0) {
      const v = readProtoVarint(bytes, pos);
      if (!v) break;
      pos = v.next;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 2) {
      const len = readProtoVarint(bytes, pos);
      if (!len) break;
      const end = len.next + len.value;
      if (end > bytes.length) break;
      if (fieldNum === 1) {
        return dec.decode(bytes.subarray(len.next, end));
      }
      pos = end;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return "";
}

function prependLinkedPrefixToProtoSend(bytes, linkedPrefix) {
  const prefix = String(linkedPrefix || "").trim();
  if (!prefix) return bytes;
  const enc = new TextEncoder();
  const textBytes = enc.encode(`${prefix}\n\n`);
  const innerItem = concatUint8([new Uint8Array([0x0a]), encodeProtoVarint(textBytes.length), textBytes]);
  const itemEntry = concatUint8([new Uint8Array([0x12]), encodeProtoVarint(innerItem.length), innerItem]);
  return concatUint8([itemEntry, bytes]);
}

function injectLinkedPrefixIntoJsonSend(bodyObj, linkedPrefix) {
  const prefix = String(linkedPrefix || "").trim();
  if (!prefix || !bodyObj || typeof bodyObj !== "object") return false;
  const items = Array.isArray(bodyObj.items) ? bodyObj.items : [];
  const isCompact = items.some((it) => {
    const name = it?.item?.slashCommand?.info?.name || it?.chunk?.value?.scopeItem?.value?.info?.name || "";
    return String(name).toLowerCase() === "compact";
  });
  if (isCompact) return false;
  const alreadyHas = items.some((it) => typeof it?.text === "string" && it.text.includes(LINKED_CTX_START));
  if (alreadyHas) return false;
  bodyObj.items = [{ text: `${prefix}\n\n` }, ...items];
  return true;
}

function buildDelegationStepPrompt(fromName, task, priorResults) {
  const results = Array.isArray(priorResults) ? priorResults.filter(Boolean) : [];
  if (results.length === 0) {
    return `[Yêu cầu từ ${fromName}]: ${task}`;
  }
  const priorBlocks = results.map((r) => {
    const body = String(r.summary || "Đã hoàn thành.").trim().slice(0, 1800);
    const files = Array.isArray(r.editedFiles) && r.editedFiles.length > 0 ? `\n(Tệp đã sửa: ${r.editedFiles.join(", ")})` : "";
    return `- ${r.name}:\n${body}${files}`;
  });
  return `[Kết quả từ đồng nghiệp bước trước]:\n${priorBlocks.join("\n\n")}\n\n[Yêu cầu từ ${fromName}]: ${task}`;
}

function buildDelegationReportPrompt(results) {
  const list = Array.isArray(results) ? results.filter(Boolean) : [];
  if (list.length === 1) {
    const r = list[0];
    const filesNote = r.editedFiles?.length ? `\nTệp đã sửa: ${r.editedFiles.join(", ")}` : "";
    return (
      `[Báo cáo hoàn thành từ ${r.name}]: ${r.name} đã xử lý xong yêu cầu "${r.task}".\n` +
      `Tóm tắt kết quả của ${r.name}:\n${String(r.summary || "Đã hoàn thành.").slice(0, 1200)}${filesNote}\n\n` +
      `Hãy báo cáo ngắn gọn cho người dùng biết ${r.name} đã hoàn thành.`
    );
  }
  const lines = list.map((r, idx) => {
    const filesNote = r.editedFiles?.length ? ` (Tệp đã sửa: ${r.editedFiles.join(", ")})` : "";
    return `${idx + 1}. ${r.name} ("${r.task}"):${filesNote}\n${String(r.summary || "Đã hoàn thành.").slice(0, 900)}`;
  });
  return (
    `[Báo cáo hoàn thành từ đồng nghiệp]: Tất cả các bước ủy quyền đã hoàn tất:\n\n${lines.join("\n\n")}\n\n` +
    `Hãy tổng hợp và báo cáo ngắn gọn cho người dùng biết các nhân viên đã hoàn thành.`
  );
}

// ---------------------------------------------------------------------------
// 2. Antigravity Runtime Plugin (v3.1 — Safe DOM + React Fiber, 0 Patches, 0 Iframes)
// ---------------------------------------------------------------------------

function initTeamSwarmPlugin() {
  try {
    if (typeof window !== "undefined" && window.top !== window) return;
  } catch {}

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let disposed = false;

  const settings = plugin.settings.define({
    enableTeamworkLinking: {
      type: "boolean",
      label: "Liên kết bối cảnh & tự động giao việc giữa 3 cột (nv1, nv2, nv3)",
      description: "Cho phép 3 cột nắm bối cảnh chung của nhau trong cùng phiên và tự động chuyển việc (VD: nv1 giao việc cho nv2, nv3 làm rồi nhận kết quả tổng hợp báo cáo). Thẻ kỹ thuật được ẩn hoàn toàn khỏi bong bóng chat.",
      default: true
    },
    hideCompanionInSidebar: {
      type: "boolean",
      label: "Ẩn 2 nhánh phụ khỏi danh sách Sidebar",
      description: "Giữ Sidebar gọn sạch chỉ hiển thị 1 phiên Teamwork duy nhất cho cả 3 cột.",
      default: true
    },
    showTitleBarButton: {
      type: "boolean",
      label: "Hiện nút bật/tắt trên thanh tiêu đề (nếu hỗ trợ)",
      description: "Ngoài nút bật/tắt gọn ngay dưới khung chat và trên Sidebar.",
      default: false
    }
  });

  // ── Host React Fiber / Store / Router / RPC Bridge ────────────────────────
  const Host = {
    getFiber(node) {
      if (!node) return null;
      const keys = Object.keys(node);
      const key = keys.find((k) => k.startsWith("__reactFiber"));
      const fiber = key ? node[key] : null;
      const propsKey = keys.find((k) => k.startsWith("__reactProps"));
      if (propsKey && fiber?.alternate?.memoizedProps === node[propsKey]) return fiber.alternate;
      return fiber;
    },

    findAgentService() {
      const anchors = [
        document.querySelector('[data-testid="conversation-view"]'),
        document.querySelector('[data-testid="agent-input-box"]'),
        document.querySelector('[data-testid="conversation-row-sidebar"]'),
        document.body
      ];
      for (const anchor of anchors) {
        if (!anchor) continue;
        let fiber = this.getFiber(anchor);
        for (let depth = 0; fiber && depth < 45; depth += 1, fiber = fiber.return) {
          if (typeof fiber.memoizedProps?.agentService?.startCascade === "function") return fiber.memoizedProps.agentService;
          if (typeof fiber.memoizedProps?.value?.agentService?.startCascade === "function") return fiber.memoizedProps.value.agentService;
          let dep = fiber.dependencies?.firstContext;
          for (let i = 0; dep && i < 32; i += 1, dep = dep.next) {
            if (typeof dep.memoizedValue?.startCascade === "function") return dep.memoizedValue;
            if (typeof dep.memoizedValue?.agentService?.startCascade === "function") return dep.memoizedValue.agentService;
          }
        }
      }
      return null;
    },

    findRouter() {
      const anchors = [
        document.querySelector('[data-testid="conversation-view"]'),
        document.querySelector('[data-testid="agent-input-box"]'),
        document.body
      ];
      for (const anchor of anchors) {
        if (!anchor) continue;
        let fiber = this.getFiber(anchor);
        for (let depth = 0; fiber && depth < 45; depth += 1, fiber = fiber.return) {
          if (typeof fiber.memoizedProps?.router?.navigate === "function") return fiber.memoizedProps.router;
          const v = fiber.memoizedProps?.value;
          if (typeof v?.router?.navigate === "function") return v.router;
          if (typeof v?.navigate === "function" && typeof v.parseLocation === "function") return v;
          let dep = fiber.dependencies?.firstContext;
          for (let i = 0; dep && i < 32; i += 1, dep = dep.next) {
            if (typeof dep.memoizedValue?.navigate === "function" && dep.memoizedValue.parseLocation) return dep.memoizedValue;
            if (typeof dep.memoizedValue?.router?.navigate === "function") return dep.memoizedValue.router;
          }
        }
      }
      return null;
    },

    findStore() {
      const anchors = [
        document.querySelector('[data-testid="conversation-view"]'),
        document.querySelector('[data-testid="agent-input-box"]'),
        document.querySelector('[data-testid="conversation-row-sidebar"]'),
        document.body
      ];
      for (const anchor of anchors) {
        if (!anchor) continue;
        let fiber = this.getFiber(anchor);
        for (let depth = 0; fiber && depth < 45; depth += 1, fiber = fiber.return) {
          if (typeof fiber.memoizedProps?.store?.getState === "function") return fiber.memoizedProps.store;
          let dep = fiber.dependencies?.firstContext;
          for (let i = 0; dep && i < 32; i += 1, dep = dep.next) {
            if (typeof dep.memoizedValue?.store?.getState === "function") return dep.memoizedValue.store;
          }
        }
      }
      return null;
    },

    inspectModelPickerFiber(inputBox) {
      const trigger = inputBox?.querySelector?.('[data-testid="model-selector-trigger"]:not(.amd-tw-model-btn)');
      if (!trigger) return null;
      let fiber = this.getFiber(trigger);
      for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
        const p = fiber.memoizedProps;
        if (p && Array.isArray(p.modelOptions)) {
          return {
            modelOptions: p.modelOptions,
            customModels: Array.isArray(p.customModels) ? p.customModels : [],
            selectedModel: p.selectedModel || null,
            setSelectedModel: typeof p.setSelectedModel === "function" ? p.setSelectedModel : null
          };
        }
      }
      return null;
    },

    inspectInputBoxFiber(inputBox) {
      if (!inputBox) return {};
      let fiber = this.getFiber(inputBox);
      const out = {};
      for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
        const p = fiber.memoizedProps;
        if (!p || typeof p !== "object") continue;
        if (!out.currentModelConfig && p.currentModelConfig) out.currentModelConfig = p.currentModelConfig;
        if (!out.selectedEnvironment && p.selectedEnvironment) out.selectedEnvironment = p.selectedEnvironment;
        if (!out.cascadeId && typeof p.cascadeId === "string" && p.cascadeId) out.cascadeId = p.cascadeId;
        if (!out.conversationId && typeof p.conversationId === "string" && p.conversationId) out.conversationId = p.conversationId;
        if (!out.cancelInvocation && typeof p.cancelInvocation === "function") out.cancelInvocation = p.cancelInvocation;
      }
      return out;
    },

    getCsrfToken() {
      try {
        return window.__APP_CONFIG__?.csrfToken || localStorage.getItem("agy_session_csrf_token") || null;
      } catch {
        return null;
      }
    },

    async callRpc(method, body, timeoutMs = 10000) {
      const token = this.getCsrfToken();
      if (!token) throw new Error("Thiếu CSRF token của Antigravity.");
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort();
      signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(`/exa.language_server_pb.LanguageServerService/${method}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-codeium-csrf-token": token
          },
          body: JSON.stringify(body || {}),
          signal: ctrl.signal
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(`RPC ${method} lỗi HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ""}`);
        }
        return await res.json();
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      }
    },

    currentConversationId() {
      const view = document.querySelector('[data-testid="conversation-view"]');
      const attr = view?.getAttribute("data-cascade-id") || "";
      if (attr && attr !== "conversation") return attr;
      const m = (window.location?.pathname || "").match(/\/c\/([a-zA-Z0-9_-]+)/i);
      return m ? m[1] : "";
    },

    async navigateToConversation(cascadeId, projectId) {
      if (!cascadeId) return false;
      const router = this.findRouter();
      if (router && typeof router.navigate === "function") {
        try {
          await router.navigate({
            to: "/c/$cascadeId",
            params: { cascadeId },
            search: (prev) => {
              const next = { ...(prev || {}) };
              delete next.q;
              delete next.focused;
              if (projectId && projectId !== "outside-of-project") next.project = projectId;
              return next;
            }
          });
          return true;
        } catch {}
      }
      return false;
    },

    archiveCompanion(agentService, cascadeId) {
      if (!settings.hideCompanionInSidebar || !cascadeId) return;
      const svc = agentService || this.findAgentService();
      if (svc && typeof svc.updateConversationAnnotations === "function") {
        void Promise.resolve(svc.updateConversationAnnotations(cascadeId, { archived: true }, true)).catch(() => {});
      }
    },

    readCustomModelsMap() {
      try {
        const st = this.findStore()?.getState?.();
        return st?.customModels?.customModels || st?.customModels || null;
      } catch {
        return null;
      }
    },

    readWorkspaceContextFor(cascadeId) {
      const qsProject = (() => {
        try { return new URLSearchParams(window.location.search).get("project") || ""; } catch { return ""; }
      })();
      try {
        const st = this.findStore()?.getState?.();
        if (st && typeof st === "object") {
          const summary = cascadeId ? st.trajectorySummaries?.summaries?.[cascadeId] : null;
          const meta = summary?.trajectoryMetadata || {};
          const uris = Array.isArray(meta.workspaceUris) && meta.workspaceUris.length > 0
            ? meta.workspaceUris.filter(Boolean)
            : (Array.isArray(meta.workspaces) ? meta.workspaces.map((w) => w?.workspaceFolderAbsoluteUri).filter(Boolean) : []);
          const projectId = meta.projectId || st.newConvoResourceSelector?.lastSelectedProjectId || qsProject || "";
          const envSel = projectId ? st.newConvoResourceSelector?.selectedEnvironmentByProject?.[projectId] : null;
          const environmentId = meta.environmentId
            || (envSel?.type === "environment" ? envSel.id : envSel?.type === "cloud" ? envSel.environmentId : "")
            || "";
          return { workspaceUris: uris, projectId, environmentId };
        }
      } catch {}
      return { workspaceUris: [], projectId: qsProject, environmentId: "" };
    }
  };

  // ── Persistent & Runtime State ────────────────────────────────────────────
  let persisted = normalizeStorageState(plugin.storage.get(STORAGE_KEY));

  const runtime = {
    modelOptions: [],
    customModels: [],
    primaryNativeModel: null,
    setNativeModel: null,
    modelsLoadedAt: 0,
    maximizedSlot: null,
    mobileActiveSlot: 0,
    activeConversationId: "",
    delegationStatus: "",
    activeDelegations: new Set(),
    panes: [0, 1, 2].map((i) => ({
      index: i,
      turns: [],
      busy: false,
      dispatching: false,
      error: "",
      renderSig: ""
    }))
  };

  function persistNow() {
    persisted = normalizeStorageState(persisted);
    try { plugin.storage.set(STORAGE_KEY, persisted); } catch {}
  }

  function getScopeKey(conversationId) {
    return typeof conversationId === "string" && conversationId && conversationId !== "conversation"
      ? conversationId
      : "";
  }

  function getSessionConfig(conversationId) {
    const key = getScopeKey(conversationId);
    if (!key) {
      return {
        isHome: true,
        primaryId: "",
        enabled: persisted.draftEnabled,
        paneCascadeIds: [null, null, null],
        slotModels: persisted.draftSlotModels,
        sendTarget: persisted.draftSendTarget
      };
    }
    const linked = persisted.sessionsByPrimary[key];
    if (linked) {
      return {
        isHome: false,
        primaryId: key,
        enabled: linked.enabled,
        paneCascadeIds: linked.paneCascadeIds,
        slotModels: linked.slotModels,
        sendTarget: linked.sendTarget
      };
    }
    return {
      isHome: false,
      primaryId: key,
      enabled: false,
      paneCascadeIds: [key, null, null],
      slotModels: persisted.draftSlotModels,
      sendTarget: persisted.draftSendTarget
    };
  }

  function ensurePrimaryEntry(primaryId) {
    const existing = persisted.sessionsByPrimary[primaryId];
    if (existing) return existing;
    const created = normalizePrimaryLinkEntry(primaryId, {
      enabled: true,
      paneCascadeIds: [primaryId, null, null],
      slotModels: persisted.draftSlotModels.map((m) => (m ? { ...m } : null)),
      sendTarget: persisted.draftSendTarget,
      updatedAt: Date.now()
    });
    persisted.sessionsByPrimary[primaryId] = created;
    return created;
  }

  function refreshModelsFromHost(inputBox) {
    const fiberInfo = Host.inspectModelPickerFiber(inputBox || document.querySelector('[data-testid="agent-input-box"]'));
    if (fiberInfo && fiberInfo.modelOptions.length > 0) {
      runtime.modelOptions = fiberInfo.modelOptions;
      runtime.customModels = fiberInfo.customModels;
      if (fiberInfo.selectedModel) runtime.primaryNativeModel = fiberInfo.selectedModel;
      if (fiberInfo.setSelectedModel) runtime.setNativeModel = fiberInfo.setSelectedModel;
      runtime.modelsLoadedAt = Date.now();
      return true;
    }
    // Async RPC fallback if Fiber hasn't populated yet
    if (runtime.modelOptions.length === 0 && Date.now() - runtime.modelsLoadedAt > 4000) {
      runtime.modelsLoadedAt = Date.now();
      void Host.callRpc("GetUserStatus", {}, 6000)
        .then((res) => {
          if (disposed) return;
          const cfgs = res?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
          if (Array.isArray(cfgs) && cfgs.length > 0 && runtime.modelOptions.length === 0) {
            runtime.modelOptions = cfgs
              .filter((m) => m && m.label && !m.disabled)
              .map((m) => ({
                value: m.modelOrAlias?.model ?? m.modelOrAlias?.alias ?? m.label,
                label: String(m.label),
                isCustom: false,
                modelOrAlias: m.modelOrAlias || null,
                iconDetails: m.iconDetails || null
              }));
            scheduleSync();
          }
        })
        .catch(() => {});
    }
    return false;
  }

  function resolveThreeModels(conversationId) {
    const opts = runtime.modelOptions;
    const cust = runtime.customModels;
    const pool = [...opts, ...cust];
    const cfg = getSessionConfig(conversationId);
    const out = [null, null, null];
    for (let i = 0; i < 3; i += 1) {
      const fallback = i === 0
        ? (runtime.primaryNativeModel || pool[0] || null)
        : (pool[Math.min(i, Math.max(0, pool.length - 1))] || runtime.primaryNativeModel || null);
      out[i] = resolveSlotModelOption(cfg.slotModels[i], opts, cust, fallback);
    }
    return out;
  }

  function setTeamworkEnabled(conversationId, nextEnabled) {
    const key = getScopeKey(conversationId !== undefined ? conversationId : Host.currentConversationId());
    for (const p of runtime.panes) p.error = "";
    if (!key) {
      persisted.draftEnabled = Boolean(nextEnabled);
    } else {
      const entry = ensurePrimaryEntry(key);
      entry.enabled = Boolean(nextEnabled);
      entry.updatedAt = Date.now();
    }
    if (!nextEnabled) {
      runtime.maximizedSlot = null;
      closeActivePopover();
      Poller.stop();
    } else {
      refreshModelsFromHost();
      Poller.pokeNow();
    }
    persistNow();
    scheduleSync();
  }

  function toggleTeamworkForActive() {
    const cid = Host.currentConversationId();
    const cur = getSessionConfig(cid);
    setTeamworkEnabled(cid, !cur.enabled);
  }

  function setSlotModel(conversationId, slotIdx, modelOption) {
    if (slotIdx < 0 || slotIdx > 2 || !modelOption) return;
    const ref = normalizeSlotModelRef({
      value: modelOption.value,
      label: modelOption.label,
      isCustom: Boolean(modelOption.isCustom)
    });
    if (!ref) return;
    const key = getScopeKey(conversationId);
    persisted.draftSlotModels[slotIdx] = ref;
    if (key) {
      const entry = ensurePrimaryEntry(key);
      entry.slotModels[slotIdx] = { ...ref };
      entry.updatedAt = Date.now();
    }
    if (slotIdx === 0 && typeof runtime.setNativeModel === "function") {
      try { runtime.setNativeModel(modelOption); } catch {}
    }
    persistNow();
    scheduleSync();
  }

  function setSendTarget(conversationId, nextTarget) {
    const norm = normalizeSendTarget(nextTarget);
    const key = getScopeKey(conversationId);
    persisted.draftSendTarget = norm;
    if (key) {
      const entry = ensurePrimaryEntry(key);
      entry.sendTarget = norm;
      entry.updatedAt = Date.now();
    }
    persistNow();
    scheduleSync();
  }

  // ── SVG Helpers & Minimal Safe Markdown Renderer ──────────────────────────
  function makeSvg(viewBox, pathD, cls) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    if (cls) svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", pathD);
    if (viewBox === "0 -960 960 960") {
      svg.setAttribute("fill", "currentColor");
    } else {
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
    }
    svg.append(p);
    return svg;
  }

  function appendInlineMarkdown(container, text) {
    const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
    let last = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) container.append(document.createTextNode(text.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith("`")) {
        const code = document.createElement("code");
        code.textContent = tok.slice(1, -1);
        container.append(code);
      } else if (tok.startsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = tok.slice(2, -2);
        container.append(strong);
      } else if (tok.startsWith("*")) {
        const em = document.createElement("em");
        em.textContent = tok.slice(1, -1);
        container.append(em);
      } else if (m[2] && m[3]) {
        const a = document.createElement("a");
        a.textContent = m[2];
        a.href = m[3];
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.style.color = "var(--primary, #60a5fa)";
        container.append(a);
      }
      last = m.index + tok.length;
    }
    if (last < text.length) container.append(document.createTextNode(text.slice(last)));
  }

  function renderMarkdownSafe(text) {
    const frag = document.createDocumentFragment();
    const raw = String(text || "");
    const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let m;
    const renderBlocks = (chunk) => {
      const lines = chunk.split(/\r?\n/);
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i += 1; continue; }
        const h = /^(#{1,3})\s+(.+)$/.exec(line);
        if (h) {
          const el = document.createElement(`h${h[1].length}`);
          appendInlineMarkdown(el, h[2]);
          frag.append(el);
          i += 1;
          continue;
        }
        if (/^\s*[-*•]\s+/.test(line)) {
          const ul = document.createElement("ul");
          while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
            const li = document.createElement("li");
            appendInlineMarkdown(li, lines[i].replace(/^\s*[-*•]\s+/, ""));
            ul.append(li);
            i += 1;
          }
          frag.append(ul);
          continue;
        }
        if (/^\s*\d+\.\s+/.test(line)) {
          const ol = document.createElement("ol");
          while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
            const li = document.createElement("li");
            appendInlineMarkdown(li, lines[i].replace(/^\s*\d+\.\s+/, ""));
            ol.append(li);
            i += 1;
          }
          frag.append(ol);
          continue;
        }
        const pLines = [];
        while (i < lines.length && lines[i].trim() && !/^(#{1,3})\s+/.test(lines[i]) && !/^\s*(?:[-*•]|\d+\.)\s+/.test(lines[i])) {
          pLines.push(lines[i]);
          i += 1;
        }
        const p = document.createElement("p");
        pLines.forEach((pl, idx) => {
          if (idx > 0) p.append(document.createElement("br"));
          appendInlineMarkdown(p, pl);
        });
        frag.append(p);
      }
    };

    while ((m = fenceRe.exec(raw)) !== null) {
      if (m.index > last) renderBlocks(raw.slice(last, m.index));
      const lang = (m[1] || "code").trim();
      const body = m[2] || "";
      const wrap = document.createElement("div");
      wrap.className = "amd-tw-code-wrap";
      const head = document.createElement("div");
      head.className = "amd-tw-code-head";
      const langEl = document.createElement("span");
      langEl.textContent = lang;
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "amd-tw-code-copy";
      copyBtn.textContent = "Sao chép";
      copyBtn.addEventListener("click", () => {
        try {
          navigator.clipboard?.writeText(body);
          copyBtn.textContent = "Đã chép";
          setTimeout(() => { if (!disposed) copyBtn.textContent = "Sao chép"; }, 1400);
        } catch {}
      });
      head.append(langEl, copyBtn);
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = body;
      pre.append(code);
      wrap.append(head, pre);
      frag.append(wrap);
      last = m.index + m[0].length;
    }
    if (last < raw.length) renderBlocks(raw.slice(last));
    return frag;
  }

  // ── AI Brand Icon Resolver (native iconDetails → ai-providers → crisp brand SVG) ─
  let iconUidCounter = 0;

  function inferAiBrandKey(label, providerHint) {
    const s = `${String(providerHint || "")} ${String(label || "")}`.toLowerCase();
    if (/\bgroq\b/.test(s)) return "groq";
    if (/\b(?:gemini|nano\s*banana|gemma|imagen|veo)\b/.test(s)) return "gemini";
    if (/\b(?:claude|anthropic|opus|sonnet|haiku)\b/.test(s)) return "claude";
    if (/\b(?:orchestrator|argon|auto\s*router)\b/.test(s)) return "orchestrator";
    if (/\b(?:qwen|qwq|alibaba)\b/.test(s)) return "qwen";
    if (/\bdeepseek\b/.test(s)) return "deepseek";
    if (/\b(?:grok|xai|x\.ai)\b/.test(s)) return "grok";
    if (/\b(?:gpt|openai|chatgpt|codex|o1|o3|o4)\b/.test(s)) return "openai";
    if (/\b(?:llama|meta)\b/.test(s)) return "meta";
    if (/\b(?:mistral|mixtral|codestral|pixtral)\b/.test(s)) return "mistral";
    if (/\bopenrouter\b/.test(s)) return "openrouter";
    return "generic";
  }

  function isSafeIconUrl(uri) {
    if (typeof uri !== "string") return false;
    const u = uri.trim();
    if (!u || u.length > 16384) return false;
    return /^(?:data:image\/(?:png|jpeg|jpg|webp|svg\+xml|gif);|https?:\/\/|\/|\.\/)/i.test(u);
  }

  function findExternalProviderIcon(modelOption) {
    try {
      const st = typeof plugin !== "undefined" && typeof plugin.gemini?.status === "function"
        ? plugin.gemini.status()
        : null;
      if (!st || typeof st !== "object") return { iconDataUri: "", presetId: "" };
      const providers = Array.isArray(st.providers) ? st.providers : [];
      const extModels = Array.isArray(st.externalModels) ? st.externalModels : [];
      const rawLabel = String(modelOption?.label || "").trim().toLowerCase();
      if (!rawLabel) return { iconDataUri: "", presetId: "" };

      const matchedModel = extModels.find((em) => {
        const dn = String(em?.displayName || "").trim().toLowerCase();
        const mid = String(em?.modelId || "").trim().toLowerCase();
        return (dn && (rawLabel === dn || rawLabel.includes(dn) || dn.includes(rawLabel)))
          || (mid && (rawLabel === mid || rawLabel.includes(mid)));
      });
      const prov = (matchedModel ? providers.find((p) => p.instanceId === matchedModel.providerId) : null)
        || providers.find((p) => p?.label && rawLabel.startsWith(`${String(p.label).toLowerCase()} `));
      if (!prov) return { iconDataUri: "", presetId: "" };
      return {
        iconDataUri: isSafeIconUrl(prov.iconDataUri) ? prov.iconDataUri : "",
        presetId: String(prov.presetId || prov.label || "")
      };
    } catch {
      return { iconDataUri: "", presetId: "" };
    }
  }

  function createBrandSvg(brand) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");

    const addEl = (tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.append(el);
      return el;
    };

    if (brand === "gemini") {
      iconUidCounter += 1;
      const gId = `amd-tw-gem-${iconUidCounter}`;
      const defs = document.createElementNS(NS, "defs");
      const grad = document.createElementNS(NS, "linearGradient");
      grad.setAttribute("id", gId);
      grad.setAttribute("x1", "15%");
      grad.setAttribute("y1", "10%");
      grad.setAttribute("x2", "85%");
      grad.setAttribute("y2", "90%");
      [
        ["0%", "#EA4335"],
        ["32%", "#FBBC05"],
        ["66%", "#34A853"],
        ["100%", "#4285F4"]
      ].forEach(([offset, color]) => {
        const stop = document.createElementNS(NS, "stop");
        stop.setAttribute("offset", offset);
        stop.setAttribute("stop-color", color);
        grad.append(stop);
      });
      defs.append(grad);
      svg.append(defs);
      addEl("path", {
        d: "M12 2C12.7 7.1 16.9 11.3 22 12C16.9 12.7 12.7 16.9 12 22C11.3 16.9 7.1 12.7 2 12C7.1 11.3 11.3 7.1 12 2Z",
        fill: `url(#${gId})`
      });
      return svg;
    }

    if (brand === "claude") {
      const rays = [
        "M12 2.5V21.5",
        "M2.5 12H21.5",
        "M5.2 5.2L18.8 18.8",
        "M18.8 5.2L5.2 18.8",
        "M8.2 3.3L15.8 20.7",
        "M20.7 8.2L3.3 15.8"
      ];
      for (const d of rays) {
        addEl("path", {
          d,
          stroke: "#D97757",
          "stroke-width": "2.1",
          "stroke-linecap": "round"
        });
      }
      addEl("circle", { cx: 12, cy: 12, r: 2.3, fill: "#D97757" });
      return svg;
    }

    if (brand === "orchestrator") {
      addEl("path", {
        d: "M6 7L12 12L18 7M12 12V18.5",
        fill: "none",
        stroke: "#94A3B8",
        "stroke-width": "1.8",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      });
      addEl("circle", { cx: 6, cy: 6.5, r: 2.4, fill: "#38BDF8" });
      addEl("circle", { cx: 18, cy: 6.5, r: 2.4, fill: "#A78BFA" });
      addEl("circle", { cx: 12, cy: 12, r: 2.5, fill: "#E2E8F0" });
      addEl("circle", { cx: 12, cy: 18.5, r: 2.4, fill: "#34D399" });
      return svg;
    }

    if (brand === "groq") {
      addEl("circle", { cx: 12, cy: 12, r: 10, fill: "#F55036" });
      addEl("path", {
        d: "M15.4 9.5a3.5 3.5 0 1 0 0 4.6v1.3a3.2 3.2 0 0 1-5.6 2.1",
        fill: "none",
        stroke: "#FFFFFF",
        "stroke-width": "2.1",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      });
      return svg;
    }

    if (brand === "openai") {
      addEl("path", {
        d: "M12 3.2a4.6 4.6 0 0 1 4.1 2.5 4.6 4.6 0 0 1 3.7 6.3 4.6 4.6 0 0 1-1.6 6.7 4.6 4.6 0 0 1-6.2 2.1 4.6 4.6 0 0 1-6.2-2.1 4.6 4.6 0 0 1-1.6-6.7 4.6 4.6 0 0 1 3.7-6.3A4.6 4.6 0 0 1 12 3.2Z",
        fill: "none",
        stroke: "#10A37F",
        "stroke-width": "1.9"
      });
      addEl("polygon", {
        points: "12,7.6 15.8,9.8 15.8,14.2 12,16.4 8.2,14.2 8.2,9.8",
        fill: "none",
        stroke: "#10A37F",
        "stroke-width": "1.7"
      });
      return svg;
    }

    if (brand === "qwen") {
      addEl("polygon", {
        points: "12,2.8 19.8,7.3 19.8,16.7 12,21.2 4.2,16.7 4.2,7.3",
        fill: "none",
        stroke: "#6366F1",
        "stroke-width": "2"
      });
      addEl("circle", { cx: 12, cy: 12, r: 3.1, fill: "#818CF8" });
      return svg;
    }

    if (brand === "deepseek") {
      addEl("circle", { cx: 12, cy: 12, r: 9.5, fill: "#4D6BFE" });
      addEl("path", {
        d: "M7.4 13.4c1.3 2.1 5.4 2.8 8.3.9 1.1-.7 1.7-2.2 1-3.3-.7-1.1-2.5-.9-3.9-.1-1.5.9-3.4.3-4.6-.9-.6 1-.9 2.3-.8 3.4Z",
        fill: "#FFFFFF"
      });
      return svg;
    }

    if (brand === "grok") {
      addEl("circle", { cx: 12, cy: 12, r: 9.2, fill: "none", stroke: "currentColor", "stroke-width": "1.9" });
      addEl("path", { d: "M7.5 16.5L16.5 7.5", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round" });
      return svg;
    }

    if (brand === "meta") {
      addEl("path", {
        d: "M4.5 15.2c0-3.4 2.1-6.4 4.3-6.4 1.6 0 2.7 1.3 3.2 2.6.5-1.3 1.6-2.6 3.2-2.6 2.2 0 4.3 3 4.3 6.4 0 1.8-1 2.8-2.3 2.8-1.5 0-2.8-1.5-5.2-5.4-2.4 3.9-3.7 5.4-5.2 5.4-1.3 0-2.3-1-2.3-2.8Z",
        fill: "none",
        stroke: "#0668E1",
        "stroke-width": "2.1",
        "stroke-linejoin": "round"
      });
      return svg;
    }

    if (brand === "mistral") {
      addEl("rect", { x: 4, y: 5, width: 4, height: 4, rx: 0.7, fill: "#FACC15" });
      addEl("rect", { x: 16, y: 5, width: 4, height: 4, rx: 0.7, fill: "#FACC15" });
      addEl("rect", { x: 4, y: 10, width: 16, height: 4, rx: 0.7, fill: "#F97316" });
      addEl("rect", { x: 4, y: 15, width: 5, height: 4, rx: 0.7, fill: "#EF4444" });
      addEl("rect", { x: 15, y: 15, width: 5, height: 4, rx: 0.7, fill: "#EF4444" });
      return svg;
    }

    addEl("path", {
      d: "M12 3.2L14.4 9.6L20.8 12L14.4 14.4L12 20.8L9.6 14.4L3.2 12L9.6 9.6Z",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linejoin": "round"
    });
    return svg;
  }

  function mountModelIconInto(wrap, modelOption) {
    if (!wrap) return wrap;
    const isDark = !document.body?.classList?.contains("light");
    const nativeUri = (isDark ? modelOption?.iconDetails?.darkUri : modelOption?.iconDetails?.uri)
      || modelOption?.iconDetails?.uri
      || modelOption?.iconDetails?.darkUri
      || "";
    const extInfo = !nativeUri ? findExternalProviderIcon(modelOption) : { iconDataUri: "", presetId: "" };
    const brand = inferAiBrandKey(modelOption?.label, extInfo.presetId);
    const chosenUri = isSafeIconUrl(nativeUri) ? nativeUri : extInfo.iconDataUri;

    if (chosenUri) {
      const img = document.createElement("img");
      img.className = "amd-tw-model-icon";
      img.src = chosenUri;
      img.alt = "";
      img.decoding = "async";
      img.addEventListener("error", () => {
        wrap.replaceChildren(createBrandSvg(brand));
      }, { once: true });
      wrap.replaceChildren(img);
      return wrap;
    }

    wrap.replaceChildren(createBrandSvg(brand));
    return wrap;
  }

  function createModelIconNode(modelOption) {
    const wrap = document.createElement("span");
    wrap.className = "amd-tw-model-icon";
    wrap.setAttribute("aria-hidden", "true");
    return mountModelIconInto(wrap, modelOption);
  }

  // ── Native-Matched Delayed App Tooltip (mirrors Antigravity CompactTooltip) ─
  const AppTooltip = {
    el: null,
    timer: null,
    anchor: null,

    ensureEl() {
      if (this.el && this.el.isConnected) return this.el;
      const el = document.createElement("div");
      el.className = "compact-tooltip surface-glass amd-tw-tooltip";
      el.setAttribute("data-amd-tooltip", "1");
      el.setAttribute("data-amd-tw-ui", "1");
      document.body.append(el);
      this.el = el;
      return el;
    },

    hide() {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.anchor = null;
      if (this.el) {
        this.el.removeAttribute("data-visible");
      }
    },

    showFor(anchorEl) {
      if (disposed || !anchorEl || !anchorEl.isConnected) return;
      const text = anchorEl.getAttribute("data-amd-tw-tip") || "";
      if (!text) return;
      const key = anchorEl.getAttribute("data-amd-tw-tip-key") || "";
      const el = this.ensureEl();
      el.style.removeProperty("opacity");
      el.style.removeProperty("visibility");
      el.replaceChildren(document.createTextNode(text));
      if (key) {
        const k = document.createElement("span");
        k.className = "amd-tw-tooltip-key";
        k.textContent = key;
        el.append(k);
      }
      el.style.left = "-9999px";
      el.style.top = "-9999px";
      el.setAttribute("data-visible", "true");

      const r = anchorEl.getBoundingClientRect();
      const tr = el.getBoundingClientRect();
      const pad = 8;
      let left = r.left + (r.width - tr.width) / 2;
      left = Math.max(pad, Math.min(left, window.innerWidth - tr.width - pad));
      let top = r.top - tr.height - 6;
      if (top < pad) top = r.bottom + 6;
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    },

    scheduleFor(anchorEl) {
      if (this.anchor === anchorEl) return;
      this.hide();
      if (!anchorEl || !anchorEl.getAttribute("data-amd-tw-tip")) return;
      this.anchor = anchorEl;
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.anchor === anchorEl && !disposed) {
          this.showFor(anchorEl);
        }
      }, 320);
    },

    dispose() {
      this.hide();
      try { this.el?.remove(); } catch {}
      this.el = null;
    }
  };

  function setTip(el, text, key) {
    if (!el) return;
    if (el.hasAttribute("title")) el.removeAttribute("title");
    if (text) el.setAttribute("data-amd-tw-tip", String(text));
    else el.removeAttribute("data-amd-tw-tip");
    if (key) el.setAttribute("data-amd-tw-tip-key", String(key));
    else el.removeAttribute("data-amd-tw-tip-key");
  }

  document.addEventListener(
    "pointerover",
    (ev) => {
      const target = ev.target instanceof Element ? ev.target.closest("[data-amd-tw-tip]") : null;
      if (!target) {
        if (AppTooltip.anchor) AppTooltip.hide();
        return;
      }
      AppTooltip.scheduleFor(target);
    },
    { passive: true, signal }
  );

  document.addEventListener(
    "pointerout",
    (ev) => {
      if (!AppTooltip.anchor) return;
      const related = ev.relatedTarget instanceof Element ? ev.relatedTarget : null;
      if (related && AppTooltip.anchor.contains(related)) return;
      AppTooltip.hide();
    },
    { passive: true, signal }
  );

  const upgradedBgTipButtons = new Map();

  function upgradeBetterGravityButtonTooltips() {
    for (const btn of document.querySelectorAll("[data-bettergravity-button]")) {
      const rawTitle = btn.getAttribute("title");
      if (rawTitle) {
        if (!upgradedBgTipButtons.has(btn)) {
          upgradedBgTipButtons.set(btn, rawTitle);
        }
        btn.removeAttribute("title");
        setTip(btn, rawTitle);
      }
    }
  }

  function restoreBetterGravityButtonTooltips() {
    for (const [btn, origTitle] of upgradedBgTipButtons.entries()) {
      try {
        if (btn && btn.isConnected && !btn.hasAttribute("title") && !btn.hasAttribute("data-bg-tooltip")) {
          btn.setAttribute("title", origTitle);
        }
        btn?.removeAttribute?.("data-amd-tw-tip");
      } catch {}
    }
    upgradedBgTipButtons.clear();
  }

  document.addEventListener("scroll", () => AppTooltip.hide(), { capture: true, passive: true, signal });
  window.addEventListener("blur", () => AppTooltip.hide(), { signal });

  // ── Shared Portal Popover (Model Picker & Target Selector) ────────────────
  let activePopover = null;
  let activePopoverAnchor = null;

  function closeActivePopover() {
    if (activePopover) {
      activePopover.remove();
      activePopover = null;
    }
    if (activePopoverAnchor) {
      activePopoverAnchor.setAttribute("aria-expanded", "false");
      activePopoverAnchor = null;
    }
  }

  function positionPopoverAbove(pop, anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    const popW = Math.min(300, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - popW - 8));
    pop.style.left = `${Math.round(left)}px`;
    const spaceAbove = r.top - 12;
    const spaceBelow = window.innerHeight - r.bottom - 12;
    if (spaceAbove >= 200 || spaceAbove >= spaceBelow) {
      pop.style.bottom = `${Math.round(window.innerHeight - r.top + 6)}px`;
      pop.style.top = "auto";
      pop.style.maxHeight = `${Math.min(360, Math.max(160, Math.floor(spaceAbove)))}px`;
    } else {
      pop.style.top = `${Math.round(r.bottom + 6)}px`;
      pop.style.bottom = "auto";
      pop.style.maxHeight = `${Math.min(360, Math.max(160, Math.floor(spaceBelow)))}px`;
    }
  }

  function openModelPickerPopover(anchorEl, slotIdx) {
    if (activePopoverAnchor === anchorEl) {
      closeActivePopover();
      return;
    }
    closeActivePopover();
    refreshModelsFromHost();

    const cid = Host.currentConversationId();
    const currentResolved = resolveThreeModels(cid)[slotIdx];
    const allModels = [...runtime.modelOptions, ...runtime.customModels];

    const pop = document.createElement("div");
    pop.className = "amd-tw-popover";
    pop.setAttribute("role", "presentation");
    pop.setAttribute("data-amd-tw-ui", "1");

    const head = document.createElement("div");
    head.className = "amd-tw-popover-head";
    const search = document.createElement("input");
    search.type = "text";
    search.className = "amd-tw-popover-search";
    search.placeholder = `Tìm model cho Cột ${slotIdx + 1}…`;
    head.append(search);

    const list = document.createElement("div");
    list.className = "amd-tw-popover-list";

    const renderList = (query) => {
      const q = String(query || "").trim().toLowerCase();
      const filtered = q
        ? allModels.filter((m) => String(m?.label || "").toLowerCase().includes(q))
        : allModels;
      const frag = document.createDocumentFragment();
      if (filtered.length === 0) {
        const empty = document.createElement("div");
        empty.style.padding = "10px 8px";
        empty.style.fontSize = "12px";
        empty.style.opacity = "0.7";
        empty.textContent = allModels.length === 0 ? "Đang tải danh sách model…" : "Không tìm thấy model phù hợp.";
        frag.append(empty);
      } else {
        for (const m of filtered) {
          const isSel = currentResolved && m.label === currentResolved.label && Boolean(m.isCustom) === Boolean(currentResolved.isCustom);
          const item = document.createElement("button");
          item.type = "button";
          item.className = "amd-tw-popover-item";
          item.setAttribute("data-amd-ai-provider-row", "tw");
          item.setAttribute("aria-selected", String(Boolean(isSel)));
          const main = document.createElement("span");
          main.className = "amd-tw-popover-item-main";
          main.append(createModelIconNode(m));
          const name = document.createElement("span");
          name.className = "amd-tw-popover-item-name";
          name.textContent = m.label || String(m.value);
          main.append(name);
          item.append(main);
          if (m.isCustom) {
            const tag = document.createElement("span");
            tag.className = "amd-tw-popover-item-tag";
            tag.textContent = "API";
            item.append(tag);
          }
          if (isSel) {
            const ck = document.createElement("span");
            ck.className = "amd-tw-popover-check";
            ck.textContent = "✓";
            item.append(ck);
          }
          item.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            setSlotModel(cid, slotIdx, m);
            closeActivePopover();
          });
          frag.append(item);
        }
      }
      list.replaceChildren(frag);
    };

    search.addEventListener("input", () => renderList(search.value));
    renderList("");

    pop.append(head, list);
    document.body.append(pop);
    positionPopoverAbove(pop, anchorEl);
    activePopover = pop;
    activePopoverAnchor = anchorEl;
    anchorEl.setAttribute("aria-expanded", "true");
    setTimeout(() => { try { search.focus(); } catch {} }, 0);
  }

  function openTargetPickerPopover(anchorEl) {
    if (activePopoverAnchor === anchorEl) {
      closeActivePopover();
      return;
    }
    closeActivePopover();

    const cid = Host.currentConversationId();
    const cfg = getSessionConfig(cid);
    const models = resolveThreeModels(cid);
    const shortLabel = (idx) => {
      const s = models[idx]?.label || `Model ${idx + 1}`;
      return s.length > 26 ? `${s.slice(0, 25)}…` : s;
    };

    const opts = [
      { value: "all", label: "Cả 3 cột (chạy song song)", model: null },
      { value: 0, label: `Cột 1 · ${shortLabel(0)}`, model: models[0] },
      { value: 1, label: `Cột 2 · ${shortLabel(1)}`, model: models[1] },
      { value: 2, label: `Cột 3 · ${shortLabel(2)}`, model: models[2] }
    ];

    const pop = document.createElement("div");
    pop.className = "amd-tw-popover";
    pop.style.width = "276px";
    pop.setAttribute("role", "presentation");
    pop.setAttribute("data-amd-tw-ui", "1");

    const list = document.createElement("div");
    list.className = "amd-tw-popover-list";

    for (const o of opts) {
      const sel = cfg.sendTarget === o.value;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "amd-tw-popover-item";
      btn.setAttribute("data-amd-ai-provider-row", "tw");
      btn.setAttribute("aria-selected", String(sel));
      const main = document.createElement("span");
      main.className = "amd-tw-popover-item-main";
      if (o.model) {
        main.append(createModelIconNode(o.model));
      } else {
        const ic = document.createElement("span");
        ic.className = "amd-tw-model-icon";
        ic.append(makeSvg("0 -960 960 960", TEAM_SPLIT_ICON));
        main.append(ic);
      }
      const nm = document.createElement("span");
      nm.className = "amd-tw-popover-item-name";
      nm.textContent = o.label;
      main.append(nm);
      btn.append(main);
      if (sel) {
        const ck = document.createElement("span");
        ck.className = "amd-tw-popover-check";
        ck.textContent = "✓";
        btn.append(ck);
      }
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        setSendTarget(cid, o.value);
        closeActivePopover();
      });
      list.append(btn);
    }

    pop.append(list);
    document.body.append(pop);
    positionPopoverAbove(pop, anchorEl);
    activePopover = pop;
    activePopoverAnchor = anchorEl;
    anchorEl.setAttribute("aria-expanded", "true");
  }

  // ── UI Elements Mounted Into Native Antigravity DOM ───────────────────────
  const ui = {
    footerWrap: null,
    toggleBtn: null,
    toggleBadge: null,
    slotsGroup: null,
    slotBtns: [],
    targetBar: null,
    targetInline: null,
    targetPill: null,
    targetPillLabel: null,
    targetStatus: null,
    splitWrap: null,
    mobileTabs: null,
    splitGrid: null,
    cols: [],
    hiddenStreamNodes: new Set()
  };

  function ensureFooterControlsMounted(inputBox) {
    if (!inputBox) return;
    const footer = inputBox.querySelector(".agy-composer-footer") || inputBox.querySelector('[data-testid="model-selector-trigger"]:not(.amd-tw-model-btn)')?.closest(".flex");
    const nativeTrigger = inputBox.querySelector('[data-testid="model-selector-trigger"]:not(.amd-tw-model-btn)');
    if (!footer || !nativeTrigger) return;

    if (!ui.footerWrap) {
      const wrap = document.createElement("div");
      wrap.className = "amd-tw-footer-wrap";
      wrap.setAttribute("data-amd-tw-ui", "1");

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "amd-tw-toggle-btn";
      toggleBtn.setAttribute("data-testid", "amd-teamwork-toggle");
      toggleBtn.append(makeSvg("0 -960 960 960", TEAM_SPLIT_ICON));
      const badge = document.createElement("span");
      badge.textContent = "3";
      badge.hidden = true;
      toggleBtn.append(badge);
      toggleBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeActivePopover();
        toggleTeamworkForActive();
      });

      const slotsGroup = document.createElement("div");
      slotsGroup.className = "amd-tw-slots-group";
      slotsGroup.hidden = true;

      const slotBtns = [];
      for (let i = 0; i < 3; i += 1) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "amd-tw-model-btn";
        btn.setAttribute("data-tw-slot", String(i));
        btn.setAttribute("data-amd-ai-provider-row", "tw");
        btn.setAttribute("aria-haspopup", "true");
        btn.setAttribute("aria-expanded", "false");
        const num = document.createElement("span");
        num.className = "amd-tw-slot-num";
        num.textContent = String(i + 1);
        const iconSlot = document.createElement("span");
        iconSlot.className = "amd-tw-model-icon";
        const lbl = document.createElement("span");
        lbl.className = "amd-tw-model-label";
        lbl.textContent = `Model ${i + 1}`;
        const chev = makeSvg("0 0 24 24", "m6 9 6 6 6-6", "amd-tw-chev");
        btn.append(num, iconSlot, lbl, chev);
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          AppTooltip.hide();
          openModelPickerPopover(btn, i);
        });
        slotsGroup.append(btn);
        slotBtns.push({ btn, iconSlot, lbl, iconSig: "" });
      }

      wrap.append(toggleBtn, slotsGroup);
      ui.footerWrap = wrap;
      ui.toggleBtn = toggleBtn;
      ui.toggleBadge = badge;
      ui.slotsGroup = slotsGroup;
      ui.slotBtns = slotBtns;
    }

    const triggerAnchor = nativeTrigger.closest(".no-focus-agent-input") || nativeTrigger;
    const parent = triggerAnchor.parentElement;
    if (parent && ui.footerWrap.parentElement !== parent) {
      parent.insertBefore(ui.footerWrap, triggerAnchor);
    }
  }

  function findNativeTopPillRow(inputBox) {
    if (!inputBox) return null;
    const pickButtons = (root, maxBottom) =>
      Array.from(root.querySelectorAll("button")).filter((b) => {
        if (b.closest("[data-amd-tw-ui]")) return false;
        const r = b.getBoundingClientRect();
        return r.width > 36 && r.height >= 18 && r.height <= 46 && (maxBottom === undefined || r.bottom <= maxBottom);
      });

    // Verified in Antigravity 2.40.0: [data-testid="input-box-bottom-toolbar"] sits inside #antigravity.agentSidePanelInputBox.
    // Its firstElementChild is the horizontal flex row holding [This Computer, Project, Local Checkout].
    const toolbar = inputBox.querySelector('[data-testid="input-box-bottom-toolbar"]');
    if (toolbar && toolbar.offsetParent !== null && toolbar.getBoundingClientRect().height > 10) {
      const tbBtns = pickButtons(toolbar);
      if (tbBtns.length >= 1) {
        const leftRow = toolbar.firstElementChild instanceof HTMLElement ? toolbar.firstElementChild : toolbar;
        return { row: leftRow, afterNode: null, refBtn: tbBtns[0], toolbar, nativeBtns: tbBtns };
      }
    }

    // Fallback scan for any visible horizontal pill row above .surface-composer-card
    const cardInner = inputBox.querySelector(".surface-composer-card");
    const cardTop = cardInner ? cardInner.getBoundingClientRect().top : Infinity;
    const aboveBtns = pickButtons(inputBox, cardTop + 8).filter((b) => !(cardInner && cardInner.contains(b)));
    if (aboveBtns.length >= 2) {
      const firstTop = aboveBtns[0].getBoundingClientRect().top;
      const sameRow = aboveBtns.filter((b) => Math.abs(b.getBoundingClientRect().top - firstTop) < 12);
      const list = sameRow.length > 0 ? sameRow : aboveBtns;
      let row = list[list.length - 1].parentElement;
      while (row && row !== inputBox) {
        const cs = window.getComputedStyle(row);
        if ((cs.display === "flex" || cs.display === "inline-flex") && cs.flexDirection !== "column") {
          return { row, afterNode: null, refBtn: list[0], toolbar: row, nativeBtns: list };
        }
        row = row.parentElement;
      }
    }
    return null;
  }

  let toolbarClassGuardMo = null;
  let toolbarClassGuardHost = null;
  const lockedNativePillBtns = new Set();

  function stripTailwindHoverBgImportant(btn) {
    if (!btn || !btn.classList) return;
    for (const cls of Array.from(btn.classList)) {
      if (cls === "hover:!bg-transparent" || /hover:!bg-|active:!bg-|data-\[popup-open\]:!bg-/i.test(cls)) {
        btn.classList.remove(cls);
      }
    }
  }

  function applyStaticPillInlineStyle(targetBtn, spec, copyGeometry) {
    if (!targetBtn || !spec) return;
    stripTailwindHoverBgImportant(targetBtn);
    if (spec.bg) {
      targetBtn.style.setProperty("background", spec.bg, "important");
      targetBtn.style.setProperty("background-color", spec.bg, "important");
      targetBtn.style.setProperty("background-image", "none", "important");
    }
    if (spec.border) {
      targetBtn.style.setProperty("border-color", spec.border, "important");
    }
    if (spec.fg) {
      targetBtn.style.setProperty("color", spec.fg, "important");
    }
    if (spec.shadow) {
      targetBtn.style.setProperty("box-shadow", spec.shadow, "important");
    }
    if (spec.backdropFilter) {
      targetBtn.style.setProperty("backdrop-filter", spec.backdropFilter, "important");
      targetBtn.style.setProperty("-webkit-backdrop-filter", spec.backdropFilter, "important");
    }
    targetBtn.style.setProperty("transition", "none", "important");
    targetBtn.style.setProperty("filter", "none", "important");
    targetBtn.style.setProperty("opacity", "1", "important");
    targetBtn.style.setProperty("outline", "none", "important");

    if (copyGeometry) {
      if (spec.height) targetBtn.style.setProperty("height", spec.height, "important");
      if (spec.paddingLeft) targetBtn.style.setProperty("padding-left", spec.paddingLeft, "important");
      if (spec.paddingRight) targetBtn.style.setProperty("padding-right", spec.paddingRight, "important");
      if (spec.fontSize) targetBtn.style.setProperty("font-size", spec.fontSize, "important");
      if (spec.fontWeight) targetBtn.style.setProperty("font-weight", spec.fontWeight, "important");
      if (spec.fontFamily) targetBtn.style.setProperty("font-family", spec.fontFamily, "important");
      if (spec.lineHeight) targetBtn.style.setProperty("line-height", spec.lineHeight, "important");
      if (spec.letterSpacing) targetBtn.style.setProperty("letter-spacing", spec.letterSpacing, "important");
      if (spec.borderRadius) targetBtn.style.setProperty("border-radius", spec.borderRadius, "important");
    }
  }

  let cachedStaticPillSpec = null;
  let cachedStaticPillThemeSig = "";

  function resolvePillTextColor(refBtn, fallbackColor) {
    try {
      const spans = refBtn.querySelectorAll("span, div");
      for (const el of spans) {
        if (el.children.length === 0 && (el.textContent || "").trim().length > 0) {
          const c = window.getComputedStyle(el).color;
          if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c;
        }
      }
    } catch {}
    return fallbackColor || "#f8fafc";
  }

  function syncTargetPillStyleWithNative(refBtn, toolbarEl, nativeBtns) {
    const pill = ui.targetPill;
    if (!pill) return;
    if (!refBtn) {
      for (const prop of [
        "height", "padding-left", "padding-right", "font-size", "font-weight",
        "font-family", "line-height", "letter-spacing", "border-radius",
        "background", "background-color", "background-image", "border-color",
        "color", "box-shadow", "backdrop-filter", "-webkit-backdrop-filter",
        "transition", "filter", "opacity", "outline"
      ]) {
        pill.style.removeProperty(prop);
      }
      return;
    }
    try {
      const themeSig = `${document.documentElement.className}|${document.documentElement.getAttribute("data-theme") || ""}|${document.documentElement.getAttribute("data-amd-chat-active") || ""}`;
      const isIdle = !refBtn.matches(":hover, :active, :focus, [aria-expanded='true'], [data-popup-open], [data-state='open']");
      if (!cachedStaticPillSpec || (isIdle && cachedStaticPillThemeSig !== themeSig)) {
        const cs = window.getComputedStyle(refBtn);
        const h = parseFloat(cs.height);
        const pl = parseFloat(cs.paddingLeft);
        const pr = parseFloat(cs.paddingRight);
        const bg = cs.backgroundColor;
        const validBg = bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent" ? bg : "";
        const border = cs.borderTopColor && cs.borderTopWidth && parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : "";
        const shadow = cs.boxShadow && cs.boxShadow !== "none" ? cs.boxShadow : "";
        const backdropFilter = cs.backdropFilter && cs.backdropFilter !== "none" ? cs.backdropFilter : "";
        const textFg = resolvePillTextColor(refBtn, cs.color || "#f8fafc");

        cachedStaticPillThemeSig = themeSig;
        cachedStaticPillSpec = {
          height: Number.isFinite(h) && h >= 22 && h <= 42 ? `${Math.round(h)}px` : "",
          paddingLeft: Number.isFinite(pl) && pl >= 6 && pl <= 20 ? `${Math.round(pl)}px` : "",
          paddingRight: Number.isFinite(pr) && pr >= 6 && pr <= 20 ? `${Math.round(pr)}px` : "",
          fontSize: cs.fontSize || "",
          fontWeight: cs.fontWeight || "",
          fontFamily: cs.fontFamily || "",
          lineHeight: cs.lineHeight || "",
          letterSpacing: cs.letterSpacing || "",
          borderRadius: cs.borderRadius || "",
          bg: validBg || (document.documentElement.getAttribute("data-amd-chat-active") === "true" ? "rgba(12, 16, 26, 0.78)" : ""),
          border: border || "rgba(255, 255, 255, 0.14)",
          fg: textFg,
          shadow: shadow || "0 2px 6px rgba(0, 0, 0, 0.22)",
          backdropFilter
        };
      }

      // Khóa nút Gửi hoàn toàn tĩnh giống nút native cùng hàng ở mọi trạng thái
      applyStaticPillInlineStyle(pill, cachedStaticPillSpec, true);

      // Lock native toolbar pills (especially "Thư mục cục bộ" which carries Tailwind's @layer hover:!bg-transparent)
      const list = Array.isArray(nativeBtns) ? nativeBtns : [];
      for (const nb of list) {
        if (!nb || nb === pill) continue;
        applyStaticPillInlineStyle(nb, cachedStaticPillSpec, false);
        lockedNativePillBtns.add(nb);
      }

      // Guard against React re-adding hover:!bg-transparent when "Thư mục cục bộ" re-renders on click/state change
      if (toolbarEl && toolbarClassGuardHost !== toolbarEl) {
        if (toolbarClassGuardMo) {
          try { toolbarClassGuardMo.disconnect(); } catch {}
        }
        toolbarClassGuardHost = toolbarEl;
        toolbarClassGuardMo = new MutationObserver(() => {
          if (disposed || !cachedStaticPillSpec) return;
          for (const b of toolbarEl.querySelectorAll("button")) {
            if (b.closest("[data-amd-tw-ui]")) continue;
            stripTailwindHoverBgImportant(b);
            applyStaticPillInlineStyle(b, cachedStaticPillSpec, false);
            lockedNativePillBtns.add(b);
          }
        });
        toolbarClassGuardMo.observe(toolbarEl, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
      }
    } catch {}
  }

  function clearLockedNativePillStyles() {
    if (toolbarClassGuardMo) {
      try { toolbarClassGuardMo.disconnect(); } catch {}
      toolbarClassGuardMo = null;
    }
    toolbarClassGuardHost = null;
    for (const nb of lockedNativePillBtns) {
      try {
        for (const prop of [
          "background", "background-color", "background-image", "border-color",
          "color", "box-shadow", "transition", "filter", "opacity", "outline"
        ]) {
          nb.style.removeProperty(prop);
        }
      } catch {}
    }
    lockedNativePillBtns.clear();
  }

  function ensureTargetBarMounted(inputBox) {
    if (!inputBox) return;
    if (!ui.targetBar) {
      const bar = document.createElement("div");
      bar.className = "amd-tw-target-bar";
      bar.setAttribute("data-amd-tw-ui", "1");
      bar.hidden = true;

      const inlineWrap = document.createElement("div");
      inlineWrap.className = "amd-tw-target-inline";
      inlineWrap.setAttribute("data-amd-tw-ui", "1");
      inlineWrap.hidden = true;

      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "amd-tw-target-pill";
      pill.setAttribute("data-amd-ai-provider-row", "tw");
      pill.setAttribute("aria-haspopup", "true");
      pill.setAttribute("aria-expanded", "false");
      setTip(pill, "Chọn cột nhận tin nhắn khi gửi (Cả 3 cột song song hoặc riêng 1 cột)");

      const ic = document.createElement("span");
      ic.className = "amd-tw-target-pill-icon";
      ic.append(makeSvg("0 -960 960 960", TEAM_SPLIT_ICON));
      const lbl = document.createElement("span");
      lbl.className = "amd-tw-target-pill-label";
      lbl.textContent = "Gửi: Cả 3 cột";
      const chev = makeSvg("0 0 24 24", "m6 9 6 6 6-6", "amd-tw-chev");
      pill.append(ic, lbl, chev);
      pill.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        AppTooltip.hide();
        openTargetPickerPopover(pill);
        try { pill.blur(); } catch {}
        if (cachedStaticPillSpec) {
          applyStaticPillInlineStyle(pill, cachedStaticPillSpec, true);
        }
      });

      const status = document.createElement("span");
      status.className = "amd-tw-target-status";

      bar.append(pill, status);
      ui.targetBar = bar;
      ui.targetInline = inlineWrap;
      ui.targetPill = pill;
      ui.targetPillLabel = lbl;
      ui.targetStatus = status;
    }

    const cardOuter = inputBox.querySelector("#antigravity\\.agentSidePanelInputBox") || inputBox.querySelector(".rounded-2xl.bg-card-border") || inputBox.firstElementChild;
    const cardInner = cardOuter?.querySelector?.(".surface-composer-card") || null;
    const fallbackParent = cardInner?.parentElement || cardOuter?.parentElement;
    const fallbackBefore = cardInner || cardOuter;
    if (fallbackParent && ui.targetBar.parentElement !== fallbackParent) {
      fallbackParent.insertBefore(ui.targetBar, fallbackBefore);
    }

    const topPillRow = findNativeTopPillRow(inputBox);
    if (topPillRow && topPillRow.row) {
      if (ui.targetInline.parentElement !== topPillRow.row || topPillRow.row.lastElementChild !== ui.targetInline) {
        topPillRow.row.append(ui.targetInline);
      }
      if (ui.targetPill.parentElement !== ui.targetInline) {
        ui.targetInline.append(ui.targetPill, ui.targetStatus);
      }
      syncTargetPillStyleWithNative(topPillRow.refBtn, topPillRow.toolbar, topPillRow.nativeBtns);
    } else {
      if (ui.targetPill.parentElement !== ui.targetBar) {
        ui.targetBar.append(ui.targetPill, ui.targetStatus);
      }
      if (ui.targetInline) ui.targetInline.hidden = true;
      syncTargetPillStyleWithNative(null, null, null);
    }
  }

  function ensureSplitViewBuilt() {
    if (ui.splitWrap) return ui.splitWrap;
    const wrap = document.createElement("div");
    wrap.className = "amd-tw-split-wrap";
    wrap.setAttribute("data-amd-tw-ui", "1");
    wrap.setAttribute("data-testid", "amd-teamwork-split-view");
    wrap.hidden = true;

    const mobileTabs = document.createElement("div");
    mobileTabs.className = "amd-tw-mobile-tabs";
    mobileTabs.setAttribute("role", "tablist");
    for (let i = 0; i < 3; i += 1) {
      const tb = document.createElement("button");
      tb.type = "button";
      tb.role = "tab";
      tb.className = "amd-tw-mobile-tab";
      tb.addEventListener("click", () => {
        runtime.mobileActiveSlot = i;
        scheduleSync();
      });
      mobileTabs.append(tb);
    }

    const grid = document.createElement("div");
    grid.className = "amd-tw-split-grid";
    const cols = [];

    for (let i = 0; i < 3; i += 1) {
      const col = document.createElement("section");
      col.className = "amd-tw-col";
      col.setAttribute("data-tw-col", String(i));

      const stopBtn = document.createElement("button");
      stopBtn.type = "button";
      stopBtn.className = "amd-tw-col-stop-float";
      setTip(stopBtn, `Dừng riêng Cột ${i + 1}`);
      stopBtn.textContent = "■";
      stopBtn.hidden = true;
      stopBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        AppTooltip.hide();
        const cid = getSessionConfig(Host.currentConversationId()).paneCascadeIds[i];
        if (!cid) return;
        const svc = Host.findAgentService();
        if (svc && typeof svc.cancelCascadeInvocation === "function") {
          void Promise.resolve(svc.cancelCascadeInvocation({ cascadeId: cid })).catch(() => {});
        } else {
          void Host.callRpc("CancelCascadeInvocation", { cascadeId: cid }).catch(() => {});
        }
      });

      const errBar = document.createElement("div");
      errBar.className = "amd-tw-col-error";
      errBar.hidden = true;

      const body = document.createElement("div");
      body.className = "amd-tw-col-body";

      col.append(stopBtn, errBar, body);
      grid.append(col);
      cols.push({ el: col, stopBtn, errBar, body });
    }

    wrap.append(mobileTabs, grid);
    ui.splitWrap = wrap;
    ui.mobileTabs = mobileTabs;
    ui.splitGrid = grid;
    ui.cols = cols;
    return wrap;
  }

  function restoreHiddenNativeStreams() {
    for (const node of ui.hiddenStreamNodes) {
      try { node.removeAttribute("data-amd-tw-hidden-stream"); } catch {}
    }
    ui.hiddenStreamNodes.clear();
  }

  function mountSplitViewIntoConversation(convView, shouldShow) {
    if (!convView) {
      restoreHiddenNativeStreams();
      if (ui.splitWrap) ui.splitWrap.hidden = true;
      return;
    }
    const inputBox = convView.querySelector('[data-testid="agent-input-box"]');
    if (!inputBox) return;

    // Locate the direct child of convView that holds the composer dock (S3d)
    let dockChild = inputBox;
    while (dockChild && dockChild.parentElement && dockChild.parentElement !== convView) {
      dockChild = dockChild.parentElement;
    }
    if (!dockChild || dockChild.parentElement !== convView) return;

    const wrap = ensureSplitViewBuilt();
    if (!shouldShow) {
      wrap.hidden = true;
      restoreHiddenNativeStreams();
      return;
    }

    if (wrap.parentElement !== convView) {
      convView.insertBefore(wrap, dockChild);
    }
    wrap.hidden = false;

    // Hide only the native message stream siblings (above composer dock), never the dock itself
    for (const child of Array.from(convView.children)) {
      if (child === wrap || child === dockChild) continue;
      if (child.getBoundingClientRect().height > 40 || child.querySelector?.('[data-testid="user-input-step"], [data-markdown-root], .overflow-y-auto')) {
        child.setAttribute("data-amd-tw-hidden-stream", "1");
        ui.hiddenStreamNodes.add(child);
      }
    }
  }

  function renderColumnBody(colUi, slotIdx, colCascadeId, modelLabel, primaryCascadeId) {
    const pane = runtime.panes[slotIdx];
    const sig = JSON.stringify({
      cid: colCascadeId || "",
      busy: pane.busy || pane.dispatching,
      modelLabel,
      turns: pane.turns.map((t) => [t.id, t.userText.length, t.thinking.length, t.toolCalls.length, t.assistantText.length, t.errorText, t.isStreaming])
    });
    if (pane.renderSig === sig) return;
    pane.renderSig = sig;

    const body = colUi.body;
    const wasAtBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 64;

    if (pane.turns.length === 0) {
      if (pane.dispatching || pane.busy) {
        const sp = document.createElement("div");
        sp.className = "amd-tw-streaming-pill";
        sp.textContent = "● Đang trả lời…";
        body.replaceChildren(sp);
      } else {
        body.replaceChildren();
      }
      return;
    }

    const frag = document.createDocumentFragment();
    for (const turn of pane.turns) {
      const tEl = document.createElement("div");
      tEl.className = "amd-tw-turn";

      if (turn.userText) {
        const u = document.createElement("div");
        u.className = "amd-tw-user-msg";
        u.textContent = turn.userText;
        tEl.append(u);
      }

      if (turn.thinking) {
        const det = document.createElement("details");
        det.className = "amd-tw-thinking";
        const sum = document.createElement("summary");
        sum.textContent = turn.isStreaming ? "Đang suy luận…" : "Quá trình suy luận";
        const tb = document.createElement("div");
        tb.className = "amd-tw-thinking-body";
        tb.textContent = turn.thinking;
        det.append(sum, tb);
        tEl.append(det);
      }

      if (turn.toolCalls.length > 0) {
        const tools = document.createElement("div");
        tools.className = "amd-tw-tools";
        for (const tc of turn.toolCalls.slice(-12)) {
          const pill = document.createElement("span");
          pill.className = "amd-tw-tool-pill";
          if (tc.isEdit) pill.setAttribute("data-edit", "true");
          pill.textContent = tc.detail ? `${tc.label}: ${tc.detail}` : tc.label;
          setTip(pill, pill.textContent);
          tools.append(pill);
        }
        tEl.append(tools);
      }

      if (turn.assistantText) {
        const cleanAssistant = stripDelegationTags(turn.assistantText);
        const hadDelegateTag = turn.assistantText.includes("[[DELEGATE:");
        const displayAssistant = cleanAssistant || (hadDelegateTag ? "Đã chuyển yêu cầu sang đồng nghiệp cùng phiên…" : "");
        if (displayAssistant) {
          const a = document.createElement("div");
          a.className = "amd-tw-assistant-msg";
          a.append(renderMarkdownSafe(displayAssistant));
          tEl.append(a);
        }
      }

      if (turn.errorText) {
        const err = document.createElement("div");
        err.className = "amd-tw-turn-error";
        err.textContent = turn.errorText;
        tEl.append(err);
      }

      if (turn.isStreaming) {
        const sp = document.createElement("div");
        sp.className = "amd-tw-streaming-pill";
        sp.textContent = "● Đang trả lời…";
        tEl.append(sp);
      }

      frag.append(tEl);
    }

    body.replaceChildren(frag);
    if (wasAtBottom) {
      body.scrollTop = body.scrollHeight;
    }
  }

  // ── Lightweight Adaptive Stream Poller (0% CPU when idle or disabled) ────
  const Poller = {
    timer: null,
    inFlight: false,
    idleTicks: 0,

    pokeNow() {
      this.idleTicks = 0;
      this.schedule(80);
    },

    stop() {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    },

    schedule(ms) {
      this.stop();
      if (disposed || document.hidden) return;
      const cid = Host.currentConversationId();
      const cfg = getSessionConfig(cid);
      if (!cfg.enabled) return;
      if (!cfg.paneCascadeIds.some(Boolean)) return;
      this.timer = setTimeout(() => void this.tick(), typeof ms === "number" ? ms : 900);
    },

    async tick() {
      if (disposed || document.hidden || this.inFlight) return;
      const cid = Host.currentConversationId();
      const cfg = getSessionConfig(cid);
      if (!cfg.enabled) return;

      const targets = [0, 1, 2]
        .map((i) => ({ slotIdx: i, cascadeId: cfg.paneCascadeIds[i] || (i === 0 ? cid : null) }))
        .filter((x) => Boolean(x.cascadeId));
      if (targets.length === 0) return;

      this.inFlight = true;
      let anyBusy = false;
      try {
        await Promise.all(
          targets.map(async ({ slotIdx, cascadeId }) => {
            try {
              const res = await Host.callRpc(
                "GetCascadeTrajectory",
                {
                  cascadeId,
                  trajectoryVerbosity: "CLIENT_TRAJECTORY_VERBOSITY_PROD_UI",
                  disableRehydration: true
                },
                5000
              );
              const rawSteps = res?.trajectory?.steps || [];
              const parsed = normalizeTrajectorySteps(rawSteps, "");
              runtime.panes[slotIdx].turns = parsed.turns;
              runtime.panes[slotIdx].busy = parsed.isBusy;
              if (parsed.isBusy || runtime.panes[slotIdx].dispatching) anyBusy = true;
              if (!parsed.isBusy && !runtime.panes[slotIdx].dispatching && parsed.turns.length > 0) {
                processCompletedPaneTurns(cid, slotIdx, parsed.turns);
              }
            } catch {}
          })
        );
        if (anyBusy) this.idleTicks = 0;
        else this.idleTicks += 1;
      } finally {
        this.inFlight = false;
        scheduleSync();
        if (anyBusy) {
          this.schedule(750);
        } else if (this.idleTicks < 3) {
          this.schedule(2400);
        }
      }
    }
  };

  // ── Main rAF-coalesced UI Sync ────────────────────────────────────────────
  let syncRaf = 0;
  function scheduleSync() {
    if (syncRaf || disposed) return;
    syncRaf = requestAnimationFrame(() => {
      syncRaf = 0;
      if (!disposed) syncAllUi();
    });
  }

  function syncAllUi() {
    if (disposed) return;
    const convId = Host.currentConversationId();
    if (convId !== runtime.activeConversationId) {
      runtime.activeConversationId = convId;
      for (const p of runtime.panes) {
        p.turns = [];
        p.busy = false;
        p.error = "";
        p.renderSig = "";
      }
      if (getSessionConfig(convId).enabled) {
        Poller.pokeNow();
      }
    }

    const inputBox = document.querySelector('[data-testid="agent-input-box"]');
    const convView = document.querySelector('[data-testid="conversation-view"]');
    const cfg = getSessionConfig(convId);

    if (inputBox) {
      refreshModelsFromHost(inputBox);
      ensureFooterControlsMounted(inputBox);
      ensureTargetBarMounted(inputBox);
    }

    if (cfg.enabled) {
      document.documentElement.setAttribute("data-amd-tw-active", "true");
    } else {
      document.documentElement.removeAttribute("data-amd-tw-active");
    }

    sidebarBtn?.setActive?.(Boolean(cfg.enabled));
    titleBarBtn?.setActive?.(Boolean(cfg.enabled));
    upgradeBetterGravityButtonTooltips();

    const models = resolveThreeModels(convId);
    const targetSlots = resolveTargetSlots(cfg.sendTarget);

    if (ui.footerWrap) {
      ui.footerWrap.setAttribute("data-tw-active", String(Boolean(cfg.enabled)));
      ui.toggleBtn.setAttribute("aria-pressed", String(Boolean(cfg.enabled)));
      setTip(
        ui.toggleBtn,
        cfg.enabled
          ? "Tắt Teamwork (về chế độ 1 model bình thường)"
          : "Bật Teamwork 3 cột song song",
        "/teamswarm"
      );
      ui.toggleBadge.hidden = !cfg.enabled;
      ui.slotsGroup.hidden = !cfg.enabled;

      if (cfg.enabled) {
        for (let i = 0; i < 3; i += 1) {
          const item = ui.slotBtns[i];
          const mod = models[i];
          const lbl = mod?.label || `Model ${i + 1}`;
          item.lbl.textContent = lbl;
          const nextIconSig = `${lbl}|${mod?.iconDetails?.darkUri || mod?.iconDetails?.uri || ""}`;
          if (item.iconSig !== nextIconSig) {
            item.iconSig = nextIconSig;
            mountModelIconInto(item.iconSlot, mod);
          }
          setTip(item.btn, `Cột ${i + 1}: ${lbl} — bấm để đổi model`);
          item.btn.setAttribute("data-targeted", String(cfg.sendTarget !== "all" && targetSlots.includes(i)));
          item.btn.setAttribute("data-running", String(Boolean(runtime.panes[i].busy || runtime.panes[i].dispatching)));
        }
      }
    }

    if (ui.targetBar) {
      const isInlineMounted = Boolean(ui.targetInline && ui.targetPill?.parentElement === ui.targetInline);
      ui.targetBar.hidden = !cfg.enabled || isInlineMounted;
      if (ui.targetInline) ui.targetInline.hidden = !cfg.enabled || !isInlineMounted;
      if (cfg.enabled) {
        const shortM = (idx) => {
          const s = models[idx]?.label || `Model ${idx + 1}`;
          return s.length > 22 ? `${s.slice(0, 21)}…` : s;
        };
        ui.targetPillLabel.textContent =
          cfg.sendTarget === "all"
            ? (isInlineMounted ? "Gửi: Cả 3 cột" : "Gửi: Cả 3 cột (song song)")
            : `Gửi: Cột ${cfg.sendTarget + 1} · ${shortM(cfg.sendTarget)}`;
        const runningCount = runtime.panes.filter((p) => p.busy || p.dispatching).length;
        ui.targetStatus.textContent = runtime.delegationStatus
          || (runningCount > 0 ? `Đang chạy ${runningCount}/3 cột…` : "");
      }
    }

    // Mount & update 3-column split view above the shared composer when inside a conversation
    mountSplitViewIntoConversation(convView, Boolean(cfg.enabled && convView));

    if (cfg.enabled && convView && ui.splitWrap && !ui.splitWrap.hidden) {
      const mobileBtns = ui.mobileTabs.querySelectorAll(".amd-tw-mobile-tab");
      mobileBtns.forEach((btn, idx) => {
        const mLbl = models[idx]?.label || `Cột ${idx + 1}`;
        const running = runtime.panes[idx].busy || runtime.panes[idx].dispatching;
        btn.textContent = `${running ? "● " : ""}${idx + 1} · ${mLbl}`;
        btn.setAttribute("aria-selected", String(runtime.mobileActiveSlot === idx));
      });

      for (let i = 0; i < 3; i += 1) {
        const colUi = ui.cols[i];
        const pane = runtime.panes[i];
        const colCid = cfg.paneCascadeIds[i] || (i === 0 ? convId : null);
        const mLbl = models[i]?.label || `Model ${i + 1}`;
        const isRunning = Boolean(pane.busy || pane.dispatching);

        colUi.el.setAttribute("data-running", String(isRunning));
        colUi.el.setAttribute("data-targeted", String(cfg.sendTarget !== "all" && targetSlots.includes(i)));
        colUi.el.setAttribute("data-mobile-hidden", String(runtime.mobileActiveSlot !== i));
        colUi.stopBtn.hidden = !(isRunning && colCid);

        if (pane.error) {
          colUi.errBar.hidden = false;
          colUi.errBar.textContent = pane.error;
        } else {
          colUi.errBar.hidden = true;
        }

        renderColumnBody(colUi, i, colCid, mLbl, convId);
      }
    }
  }

  // ── Parallel Send & Cancel Orchestration (from Native Shared Composer) ────
  function getNativePromptBox() {
    return document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]');
  }

  function getNativeBoxText(box) {
    if (!box) return "";
    return (box.innerText || box.textContent || "").replace(/[\u200B-\u200D\uFEFF\r]/g, "").trim();
  }

  function clearNativeBox(box) {
    try {
      const editor = box?.__lexicalEditor;
      if (editor) {
        editor.update(() => {
          const root = editor._editorState?._nodeMap?.get("root");
          if (root && typeof root.getWritable === "function") root.getWritable().clear();
        });
      } else if (box) {
        box.textContent = "";
      }
    } catch {}
  }

  async function startCascadeSlot(agentService, { cascadeId, modelOption, workspaceContext, inheritFromCascadeId }) {
    const { agentServiceReq, rpcJsonReq } = buildStartCascadePayloads({
      cascadeId,
      workspaceContext,
      chosenModel: modelOption,
      baseCascadeId: inheritFromCascadeId || undefined
    });

    const invoke = async (aReq, jReq) => {
      if (agentService && typeof agentService.startCascade === "function") {
        await agentService.startCascade(aReq);
      } else {
        await Host.callRpc("StartCascade", jReq, 15000);
      }
    };

    try {
      await invoke(agentServiceReq, rpcJsonReq);
      return cascadeId;
    } catch (err) {
      if (inheritFromCascadeId) {
        const fb = buildStartCascadePayloads({ cascadeId, workspaceContext, chosenModel: modelOption });
        await invoke(fb.agentServiceReq, fb.rpcJsonReq);
        return cascadeId;
      }
      throw err;
    }
  }

  async function sendMessageToSlot(agentService, { cascadeId, promptText, modelOption, customModelsMap }) {
    const inputBox = document.querySelector('[data-testid="agent-input-box"]');
    const baseConfig = Host.inspectInputBoxFiber(inputBox)?.currentModelConfig || null;
    const cfg = cloneCascadeConfigForModel(baseConfig, modelOption, customModelsMap);
    if (agentService && typeof agentService.sendUserCascadeMessage === "function") {
      await agentService.sendUserCascadeMessage({
        cascadeId,
        items: [{ chunk: { case: "text", value: promptText } }],
        media: [],
        ...(cfg ? { cascadeConfig: cfg } : {})
      });
    } else {
      await Host.callRpc(
        "SendUserCascadeMessage",
        {
          cascadeId,
          items: [{ text: promptText }],
          ...(cfg ? { cascadeConfig: cfg } : {})
        },
        20000
      );
    }
  }

  function buildPayloadForSlot(entry, slotIdx, rawText, slotModels, options) {
    const opts = options || {};
    if (!settings.enableTeamworkLinking || !entry) return rawText;
    const paneNames = Array.isArray(entry.paneNames) && entry.paneNames.length === 3
      ? entry.paneNames
      : [...DEFAULT_PANE_NAMES];
    const paneModels = [0, 1, 2].map((i) => slotModels?.[i]?.label || "");
    const lastSynced = Number(entry.paneSyncedLedgerIds?.[slotIdx]) || 0;
    const built = buildLinkedContextPayload(entry.ledger, slotIdx, lastSynced, rawText, {
      paneNames,
      paneModels,
      includeRosterRules: opts.includeRosterRules !== false,
      allowDelegate: opts.allowDelegate !== false
    });
    if (!Array.isArray(entry.paneSyncedLedgerIds) || entry.paneSyncedLedgerIds.length !== 3) {
      entry.paneSyncedLedgerIds = [0, 0, 0];
    }
    entry.paneSyncedLedgerIds[slotIdx] = built.nextSyncedLedgerId;
    return built.payload;
  }

  function recordCompletedTurnIntoLedger(entry, slotIdx, turn, modelLabel) {
    if (!entry || !turn) return;
    const cleanSummary = stripDelegationTags(turn.assistantText || "");
    if (!cleanSummary && (!turn.editedFiles || turn.editedFiles.length === 0)) return;
    entry.nextLedgerId = (Number(entry.nextLedgerId) || 0) + 1;
    const paneName = entry.paneNames?.[slotIdx] || DEFAULT_PANE_NAMES[slotIdx];
    const rec = {
      id: entry.nextLedgerId,
      paneIndex: slotIdx,
      paneName,
      modelLabel: String(modelLabel || ""),
      userPrompt: String(turn.userText || "").slice(0, 200),
      assistantSummary: cleanSummary.slice(0, 600),
      editedFiles: Array.isArray(turn.editedFiles) ? turn.editedFiles.slice(0, 12) : [],
      ts: Date.now()
    };
    if (!Array.isArray(entry.ledger)) entry.ledger = [];
    entry.ledger.push(rec);
    if (entry.ledger.length > MAX_LEDGER_ENTRIES) {
      entry.ledger = entry.ledger.slice(-MAX_LEDGER_ENTRIES);
    }
    entry.paneSyncedLedgerIds[slotIdx] = Math.max(Number(entry.paneSyncedLedgerIds[slotIdx]) || 0, rec.id);
  }

  async function waitForSlotTurnCompletion(cascadeId, slotIdx, baselineTurnCount, timeoutMs = 180000) {
    const startedAt = Date.now();
    let sawNewTurn = false;
    let settledIdleCount = 0;
    while (!disposed && !signal.aborted && Date.now() - startedAt < timeoutMs) {
      await new Promise((r) => setTimeout(r, 900));
      if (disposed || signal.aborted) break;
      try {
        const res = await Host.callRpc(
          "GetCascadeTrajectory",
          {
            cascadeId,
            trajectoryVerbosity: "CLIENT_TRAJECTORY_VERBOSITY_PROD_UI",
            disableRehydration: true
          },
          6000
        );
        const parsed = normalizeTrajectorySteps(res?.trajectory?.steps || [], "");
        runtime.panes[slotIdx].turns = parsed.turns;
        runtime.panes[slotIdx].busy = parsed.isBusy;
        scheduleSync();

        const hasNew = parsed.turns.length > baselineTurnCount;
        if (hasNew) sawNewTurn = true;
        const lastTurn = parsed.turns[parsed.turns.length - 1];
        const hasOutput = Boolean(
          lastTurn && (stripDelegationTags(lastTurn.assistantText).length > 0 || lastTurn.errorText)
        );
        if (sawNewTurn && !parsed.isBusy && hasOutput) {
          settledIdleCount += 1;
          if (settledIdleCount >= 2 || lastTurn.errorText) {
            return {
              turns: parsed.turns,
              summary: stripDelegationTags(lastTurn.assistantText || "") || lastTurn.errorText || "Đã hoàn thành.",
              editedFiles: Array.isArray(lastTurn.editedFiles) ? [...lastTurn.editedFiles] : []
            };
          }
        } else {
          settledIdleCount = 0;
        }
      } catch {}
    }
    const fallbackTurns = runtime.panes[slotIdx]?.turns || [];
    const last = fallbackTurns[fallbackTurns.length - 1];
    return {
      turns: fallbackTurns,
      summary: stripDelegationTags(last?.assistantText || "") || last?.errorText || "Đã hết thời gian chờ phản hồi.",
      editedFiles: Array.isArray(last?.editedFiles) ? [...last.editedFiles] : []
    };
  }

  function processCompletedPaneTurns(primaryId, slotIdx, turns) {
    if (!primaryId || !settings.enableTeamworkLinking) return;
    const entry = persisted.sessionsByPrimary[primaryId];
    if (!entry || !entry.enabled) return;
    if (!Array.isArray(entry.paneRecordedTurns) || entry.paneRecordedTurns.length !== 3) {
      entry.paneRecordedTurns = [0, 0, 0];
    }
    const prevCount = Number(entry.paneRecordedTurns[slotIdx]) || 0;
    if (turns.length <= prevCount) return;

    const latestTurn = turns[turns.length - 1];
    if (!latestTurn) return;
    const rawAssistant = String(latestTurn.assistantText || "").trim();
    if (!rawAssistant && (!latestTurn.editedFiles || latestTurn.editedFiles.length === 0)) return;

    entry.paneRecordedTurns[slotIdx] = turns.length;
    const models = resolveThreeModels(primaryId);
    recordCompletedTurnIntoLedger(entry, slotIdx, latestTurn, models[slotIdx]?.label || "");

    const directives = parseDelegationDirectives(rawAssistant, entry.paneNames, slotIdx);
    const freshDirectives = [];
    if (!Array.isArray(entry.handledDelegations)) entry.handledDelegations = [];
    for (const d of directives) {
      const dKey = `${primaryId}:${slotIdx}:${turns.length}:${d.targetPaneIndex}:${d.task.slice(0, 80)}`;
      if (entry.handledDelegations.includes(dKey) || runtime.activeDelegations.has(dKey)) continue;
      entry.handledDelegations.push(dKey);
      runtime.activeDelegations.add(dKey);
      freshDirectives.push({ ...d, dKey });
    }
    if (entry.handledDelegations.length > 80) {
      entry.handledDelegations = entry.handledDelegations.slice(-80);
    }
    entry.updatedAt = Date.now();
    persistNow();

    if (freshDirectives.length > 0) {
      void runDelegationBatch(primaryId, slotIdx, freshDirectives);
    }
  }

  async function runDelegationBatch(primaryId, sourceSlotIdx, directives) {
    const entry = persisted.sessionsByPrimary[primaryId];
    if (!entry || disposed) return;

    const agentService = Host.findAgentService();
    const models = resolveThreeModels(primaryId);
    const customModelsMap = Host.readCustomModelsMap();
    const workspaceContext = Host.readWorkspaceContextFor(primaryId);
    const paneNames = Array.isArray(entry.paneNames) && entry.paneNames.length === 3
      ? entry.paneNames
      : [...DEFAULT_PANE_NAMES];
    const sourceName = paneNames[sourceSlotIdx] || DEFAULT_PANE_NAMES[sourceSlotIdx];
    const targetNames = directives.map((d) => d.targetName).join(", ");

    runtime.delegationStatus = `${sourceName} → đang giao việc cho ${targetNames}…`;
    scheduleSync();

    try {
      // 1. Ensure every delegated colleague slot has an active cascade linked to this session
      const startFailed = new Set();
      await Promise.allSettled(
        directives.map(async (d) => {
          const tIdx = d.targetPaneIndex;
          if (entry.paneCascadeIds[tIdx]) return;
          const newCid = crypto.randomUUID();
          entry.paneCascadeIds[tIdx] = newCid;
          runtime.panes[tIdx].dispatching = true;
          runtime.panes[tIdx].error = "";
          scheduleSync();
          try {
            await startCascadeSlot(agentService, {
              cascadeId: newCid,
              modelOption: models[tIdx],
              workspaceContext,
              inheritFromCascadeId: primaryId
            });
            Host.archiveCompanion(agentService, newCid);
          } catch (err) {
            startFailed.add(tIdx);
            entry.paneCascadeIds[tIdx] = null;
            runtime.panes[tIdx].error = `Không khởi tạo được ${d.targetName}: ${err?.message || String(err)}`;
            runtime.panes[tIdx].dispatching = false;
          }
        })
      );
      entry.updatedAt = Date.now();
      persistNow();

      // 2. Dispatch delegated tasks in parallel and wait for all colleagues to finish
      const completedResults = [];
      await Promise.allSettled(
        directives.map(async (d) => {
          const tIdx = d.targetPaneIndex;
          const targetCid = entry.paneCascadeIds[tIdx];
          if (startFailed.has(tIdx) || !targetCid) {
            completedResults.push({
              name: d.targetName,
              task: d.task,
              summary: runtime.panes[tIdx].error || `Không khởi tạo được ${d.targetName}.`,
              editedFiles: []
            });
            return;
          }
          const baselineCount = Math.max(
            runtime.panes[tIdx].turns.length,
            Number(entry.paneRecordedTurns?.[tIdx]) || 0
          );
          runtime.panes[tIdx].error = "";
          runtime.panes[tIdx].dispatching = true;
          scheduleSync();

          const rawTaskPrompt = buildDelegationStepPrompt(sourceName, d.task, []);
          const payloadText = buildPayloadForSlot(entry, tIdx, rawTaskPrompt, models, {
            includeRosterRules: true,
            allowDelegate: false
          });
          persistNow();

          try {
            await sendMessageToSlot(agentService, {
              cascadeId: targetCid,
              promptText: payloadText,
              modelOption: models[tIdx],
              customModelsMap
            });
          } catch (err) {
            runtime.panes[tIdx].error = `Lỗi gửi việc cho ${d.targetName}: ${err?.message || String(err)}`;
            runtime.panes[tIdx].dispatching = false;
            completedResults.push({
              name: d.targetName,
              task: d.task,
              summary: runtime.panes[tIdx].error,
              editedFiles: []
            });
            return;
          } finally {
            runtime.panes[tIdx].dispatching = false;
          }

          Poller.pokeNow();
          const res = await waitForSlotTurnCompletion(targetCid, tIdx, baselineCount, 180000);
          entry.paneRecordedTurns[tIdx] = Math.max(Number(entry.paneRecordedTurns[tIdx]) || 0, res.turns.length);
          const finishedTurn = res.turns[res.turns.length - 1];
          if (finishedTurn) {
            recordCompletedTurnIntoLedger(entry, tIdx, finishedTurn, models[tIdx]?.label || "");
          }
          completedResults.push({
            name: d.targetName,
            task: d.task,
            summary: res.summary,
            editedFiles: res.editedFiles
          });
        })
      );

      // 3. Report all colleague results back to the delegating slot (e.g. nv1) to synthesize & report
      const sourceCid = entry.paneCascadeIds[sourceSlotIdx] || (sourceSlotIdx === 0 ? primaryId : null);
      if (!disposed && !signal.aborted && sourceCid && completedResults.length > 0) {
        runtime.delegationStatus = `Đang gửi kết quả từ ${targetNames} về ${sourceName} tổng hợp…`;
        runtime.panes[sourceSlotIdx].dispatching = true;
        scheduleSync();
        const reportRaw = buildDelegationReportPrompt(completedResults);
        const reportPayload = buildPayloadForSlot(entry, sourceSlotIdx, reportRaw, models, {
          includeRosterRules: true,
          allowDelegate: false
        });
        persistNow();
        try {
          await sendMessageToSlot(agentService, {
            cascadeId: sourceCid,
            promptText: reportPayload,
            modelOption: models[sourceSlotIdx],
            customModelsMap
          });
        } catch (err) {
          runtime.panes[sourceSlotIdx].error = `Lỗi gửi báo cáo về ${sourceName}: ${err?.message || String(err)}`;
        } finally {
          runtime.panes[sourceSlotIdx].dispatching = false;
        }
        Poller.pokeNow();
      }
    } finally {
      for (const d of directives) runtime.activeDelegations.delete(d.dKey);
      runtime.delegationStatus = "";
      entry.updatedAt = Date.now();
      persistNow();
      scheduleSync();
    }
  }

  let submitInFlight = false;
  async function handleTeamworkSend(promptText, box) {
    if (submitInFlight || disposed) return;
    const text = String(promptText || "").trim();
    if (!text) return;

    const convId = Host.currentConversationId();
    const cfg = getSessionConfig(convId);
    if (!cfg.enabled) return;

    submitInFlight = true;
    try {
      clearNativeBox(box);
      closeActivePopover();

      const agentService = Host.findAgentService();
      const models = resolveThreeModels(convId);
      const targetSlots = resolveTargetSlots(cfg.sendTarget);
      const customModelsMap = Host.readCustomModelsMap();
      const workspaceContext = Host.readWorkspaceContextFor(convId);

      let primaryId = convId;
      let paneIds = [...cfg.paneCascadeIds];
      const isFromHome = !primaryId;

      if (isFromHome) {
        primaryId = crypto.randomUUID();
        paneIds = [primaryId, crypto.randomUUID(), crypto.randomUUID()];
      } else if (!paneIds[0]) {
        paneIds[0] = primaryId;
      }

      const plan = buildParallelCascadePlan({
        primaryCascadeId: isFromHome ? null : primaryId,
        existingPaneIds: isFromHome ? [null, null, null] : paneIds,
        targetSlots,
        slotModels: models,
        workspaceContext
      });

      for (const act of plan.actions) {
        if (!paneIds[act.slotIdx]) paneIds[act.slotIdx] = crypto.randomUUID();
        act.cascadeId = paneIds[act.slotIdx];
      }

      const entry = ensurePrimaryEntry(primaryId);
      entry.enabled = true;
      entry.paneCascadeIds = [paneIds[0], paneIds[1], paneIds[2]];
      entry.slotModels = models.map((m) => normalizeSlotModelRef(m));
      entry.sendTarget = cfg.sendTarget;
      entry.updatedAt = Date.now();
      persistNow();

      for (const s of targetSlots) {
        runtime.panes[s].error = "";
        runtime.panes[s].dispatching = true;
        runtime.panes[s].renderSig = "";
      }
      scheduleSync();

      const startTasks = isFromHome
        ? [0, 1, 2].map((slotIdx) => ({
            slotIdx,
            cascadeId: paneIds[slotIdx],
            model: models[slotIdx],
            inheritFromCascadeId: null,
            archiveInSidebar: slotIdx > 0
          }))
        : plan.actions.filter((a) => a.needsStart);

      const startFailed = new Set();
      if (startTasks.length > 0) {
        await Promise.allSettled(
          startTasks.map(async (task) => {
            try {
              await startCascadeSlot(agentService, {
                cascadeId: task.cascadeId,
                modelOption: task.model,
                workspaceContext,
                inheritFromCascadeId: task.inheritFromCascadeId
              });
              if (task.archiveInSidebar) {
                Host.archiveCompanion(agentService, task.cascadeId);
              }
            } catch (err) {
              startFailed.add(task.slotIdx);
              runtime.panes[task.slotIdx].error = `Không khởi tạo được Cột ${task.slotIdx + 1}: ${err?.message || String(err)}`;
              runtime.panes[task.slotIdx].dispatching = false;
            }
          })
        );
      }

      if (isFromHome && !startFailed.has(0)) {
        await Host.navigateToConversation(primaryId, workspaceContext.projectId);
      }

      await Promise.allSettled(
        plan.actions.map(async (act) => {
          if (startFailed.has(act.slotIdx)) return;
          const payloadText = buildPayloadForSlot(entry, act.slotIdx, text, models, {
            includeRosterRules: true,
            allowDelegate: true
          });
          try {
            await sendMessageToSlot(agentService, {
              cascadeId: act.cascadeId,
              promptText: payloadText,
              modelOption: models[act.slotIdx],
              customModelsMap
            });
          } catch (err) {
            runtime.panes[act.slotIdx].error = `Lỗi gửi Cột ${act.slotIdx + 1}: ${err?.message || String(err)}`;
          } finally {
            runtime.panes[act.slotIdx].dispatching = false;
          }
        })
      );

      entry.updatedAt = Date.now();
      persistNow();
      Poller.pokeNow();
      scheduleSync();
    } finally {
      submitInFlight = false;
    }
  }

  // ── Event Listeners (Composer Submit, Slash Commands, Popover Dismiss) ───
  document.addEventListener(
    "pointerdown",
    (ev) => {
      AppTooltip.hide();
      if (!activePopover) return;
      if (activePopover.contains(ev.target)) return;
      if (activePopoverAnchor && activePopoverAnchor.contains(ev.target)) return;
      closeActivePopover();
    },
    { capture: true, signal }
  );

  window.addEventListener(
    "keydown",
    (ev) => {
      AppTooltip.hide();
      if (ev.key === "Escape" && activePopover) {
        ev.stopPropagation();
        closeActivePopover();
        return;
      }
      if (ev.key !== "Enter" || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
      const box = getNativePromptBox();
      if (!box || !box.contains(ev.target)) return;

      const text = getNativeBoxText(box);
      const slashMatch = /^\/(teamswarm|chat1|chat2|chat3)$/i.exec(text);
      if (slashMatch) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        clearNativeBox(box);
        const cmd = slashMatch[1].toLowerCase();
        const cid = Host.currentConversationId();
        if (cmd === "teamswarm") {
          toggleTeamworkForActive();
        } else {
          const slot = cmd === "chat1" ? 0 : cmd === "chat2" ? 1 : 2;
          setTeamworkEnabled(cid, true);
          setSendTarget(cid, slot);
        }
        return;
      }

      // If Teamwork is enabled and mention/slash popup isn't open, intercept Enter to dispatch in parallel
      const cid = Host.currentConversationId();
      if (!getSessionConfig(cid).enabled) return;
      if (box.getAttribute("aria-expanded") === "true" || document.querySelector("[data-mention-menu]")) return;
      if (!text) return;

      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      void handleTeamworkSend(text, box);
    },
    { capture: true, signal }
  );

  document.addEventListener(
    "click",
    (ev) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target) return;
      const sendBtn = target.closest('[data-testid="send-button"]');
      if (!sendBtn) return;
      const cid = Host.currentConversationId();
      if (!getSessionConfig(cid).enabled) return;
      const box = getNativePromptBox();
      const text = getNativeBoxText(box);
      if (!text) return;

      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      void handleTeamworkSend(text, box);
    },
    { capture: true, signal }
  );

  // ── Native `/` Slash Menu Entrypoints ─────────────────────────────────────
  function updateNativeMentionMenu(menu) {
    if (!menu || disposed) return;
    const box = getNativePromptBox();
    const matched = filterNativeSlashCommands(getNativeBoxText(box));
    const listContainer = menu.querySelector('[class*="max-h-"]') || menu.firstElementChild || menu;
    for (const el of listContainer.querySelectorAll('[data-teamswarm-option="true"]')) el.remove();
    if (matched.length === 0) return;

    const frag = document.createDocumentFragment();
    for (const item of matched) {
      const opt = document.createElement("div");
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", "false");
      opt.setAttribute("data-teamswarm-option", "true");
      opt.className = "amd-ts-native-slash-opt";
      const row = document.createElement("div");
      row.className = "amd-ts-native-slash-row";
      const l = document.createElement("span");
      l.className = "amd-ts-native-slash-label";
      l.textContent = item.label;
      const d = document.createElement("span");
      d.className = "amd-ts-native-slash-desc";
      d.textContent = item.desc;
      const b = document.createElement("span");
      b.className = "amd-ts-native-slash-badge";
      b.textContent = item.badge;
      row.append(l, d, b);
      opt.append(row);

      const activate = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        try { menu.style.display = "none"; } catch {}
        clearNativeBox(box);
        const cid = Host.currentConversationId();
        if (item.action === "pane" && Number.isInteger(item.slot)) {
          setTeamworkEnabled(cid, true);
          setSendTarget(cid, item.slot);
        } else {
          toggleTeamworkForActive();
        }
      };
      opt.addEventListener("pointerdown", activate);
      opt.addEventListener("click", activate);
      frag.append(opt);
    }
    listContainer.prepend(frag);
  }

  let nativeMenuMo = null;
  const stopNativeMenuObserver = plugin.dom.observe("[data-mention-menu]", (menu) => {
    if (nativeMenuMo) {
      try { nativeMenuMo.disconnect(); } catch {}
      nativeMenuMo = null;
    }
    let scheduled = false;
    const refresh = () => {
      if (scheduled || disposed) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        if (!disposed) updateNativeMentionMenu(menu);
      });
    };
    updateNativeMentionMenu(menu);
    nativeMenuMo = new MutationObserver((records) => {
      const onlyOurs = records.every((r) =>
        [...r.addedNodes, ...r.removedNodes].every((n) => n instanceof HTMLElement && n.hasAttribute("data-teamswarm-option"))
      );
      if (!onlyOurs) refresh();
    });
    nativeMenuMo.observe(menu, { childList: true, subtree: true });
  });

  let nativeInputRaf = false;
  window.addEventListener(
    "input",
    (e) => {
      if (disposed) return;
      const box = getNativePromptBox();
      if (!box || !box.contains(e.target)) return;
      const menu = document.querySelector("[data-mention-menu]");
      if (!menu || nativeInputRaf) return;
      nativeInputRaf = true;
      requestAnimationFrame(() => {
        nativeInputRaf = false;
        if (!disposed) updateNativeMentionMenu(menu);
      });
    },
    { capture: true, signal }
  );

  // ── Sidebar / Titlebar Button & Lightweight DOM Observers ─────────────────
  let sidebarBtn = null;
  let titleBarBtn = null;

  function syncButtons() {
    if (!sidebarBtn) {
      sidebarBtn = plugin.ui.button({
        area: "sidebar",
        label: "Teamwork",
        tooltip: "Bật / tắt chế độ Teamwork song song trong phiên hiện tại",
        icon: TEAM_SPLIT_ICON,
        onClick: toggleTeamworkForActive
      });
    }
    if (settings.showTitleBarButton) {
      if (!titleBarBtn) {
        titleBarBtn = plugin.ui.button({
          area: "titleBar",
          label: "Teamwork",
          tooltip: "Bật / tắt Teamwork",
          icon: TEAM_SPLIT_ICON,
          onClick: toggleTeamworkForActive
        });
      }
    } else if (titleBarBtn) {
      titleBarBtn.remove();
      titleBarBtn = null;
    }
  }

  const stopInputBoxObserver = plugin.dom.observe('[data-testid="agent-input-box"]', () => scheduleSync());
  const stopTopToolbarObserver = plugin.dom.observe('[data-testid="input-box-bottom-toolbar"]', () => scheduleSync());
  const stopConvViewObserver = plugin.dom.observe('[data-testid="conversation-view"]', () => scheduleSync());
  const stopModelTriggerObserver = plugin.dom.observe('[data-testid="model-selector-trigger"]', () => scheduleSync());
  const stopBgBtnObserver = plugin.dom.observe("[data-bettergravity-button]", () => upgradeBetterGravityButtonTooltips());

  const routeTimer = setInterval(() => {
    if (disposed) return;
    const cid = Host.currentConversationId();
    if (cid !== runtime.activeConversationId) {
      scheduleSync();
    }
  }, 600);

  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) Poller.stop();
      else if (getSessionConfig(Host.currentConversationId()).enabled) Poller.pokeNow();
    },
    { signal }
  );

  window.addEventListener("popstate", () => scheduleSync(), { signal });
  window.addEventListener("resize", () => { if (activePopover && activePopoverAnchor) positionPopoverAbove(activePopover, activePopoverAnchor); }, { signal, passive: true });

  // Clean up any leftover DOM from legacy versions
  for (const oldEl of document.querySelectorAll('#amd-team-3pane-view, #amd-ts-sidebar-history, [data-amd-ts-launcher="1"]')) {
    try { oldEl.remove(); } catch {}
  }

  syncButtons();
  scheduleSync();

  const stopSettingsWatch = plugin.settings.onChange((key) => {
    if (key === "showTitleBarButton") syncButtons();
  });

  plugin.onDispose(() => {
    disposed = true;
    lifecycle.abort();
    Poller.stop();
    clearInterval(routeTimer);
    if (syncRaf) {
      cancelAnimationFrame(syncRaf);
      syncRaf = 0;
    }
    closeActivePopover();
    AppTooltip.dispose();
    restoreBetterGravityButtonTooltips();
    clearLockedNativePillStyles();
    restoreHiddenNativeStreams();
    try { document.documentElement.removeAttribute("data-amd-tw-active"); } catch {}
    try { ui.footerWrap?.remove(); } catch {}
    try { ui.targetInline?.remove(); } catch {}
    try { ui.targetBar?.remove(); } catch {}
    try { ui.splitWrap?.remove(); } catch {}
    try { nativeMenuMo?.disconnect(); } catch {}
    try { stopNativeMenuObserver?.(); } catch {}
    try { stopInputBoxObserver?.(); } catch {}
    try { stopTopToolbarObserver?.(); } catch {}
    try { stopConvViewObserver?.(); } catch {}
    try { stopModelTriggerObserver?.(); } catch {}
    try { stopBgBtnObserver?.(); } catch {}
    try { stopSettingsWatch?.(); } catch {}
    try { sidebarBtn?.remove(); } catch {}
    try { titleBarBtn?.remove(); } catch {}
    sidebarBtn = null;
    titleBarBtn = null;
    for (const el of document.querySelectorAll('[data-teamswarm-option="true"], [data-amd-tw-ui="1"]')) {
      try { el.remove(); } catch {}
    }
  });
}

if (typeof module !== "undefined" && module && typeof module.exports === "object") {
  module.exports = {
    STORAGE_KEY,
    LINKED_CTX_START,
    LINKED_CTX_END,
    MAX_LINKED_CONTEXT_CHARS,
    MAX_SAVED_SESSIONS,
    DEFAULT_PANE_NAMES,
    normalizePathRel,
    sanitizePaneName,
    stripLinkedContextMarker,
    buildLinkedContextPayload,
    resolvePaneIndexByName,
    parseDelegationDirectives,
    stripDelegationTags,
    normalizeSendTarget,
    resolveTargetSlots,
    normalizeSlotModelRef,
    resolveSlotModelOption,
    cloneCascadeConfigForModel,
    buildParallelCascadePlan,
    makeEmptySession,
    normalizeStorageState,
    normalizeTrajectorySteps,
    detectSharedFileCollisions,
    extractScalarModelEnum,
    buildStartCascadePayloads,
    filterNativeSlashCommands,
    formatRelativeTimeVi,
    detectTypeaheadTrigger,
    normalizeSlashCatalog,
    filterSlashCatalog,
    buildCascadeMessageItems,
    buildNativePaneUrl,
    extractProjectFolderName,
    extractCascadeIdFromProto,
    prependLinkedPrefixToProtoSend,
    injectLinkedPrefixIntoJsonSend,
    buildDelegationStepPrompt,
    buildDelegationReportPrompt
  };
}

if (typeof plugin !== "undefined" && typeof document !== "undefined") {
  initTeamSwarmPlugin();
}

/*__AMD_UNIFIED_LANGPACK_1_0_0__*/
/**
 * AMD+ Antigravity Langpack Plugin (Việt hóa 100% + nút Tắt về Tiếng Anh gốc)
 * - Runs natively inside AMD+ Antigravity Engine (zero external CDP daemon required)
 * - Strict WeakMap instant restoration when switched back to English
 * - Full coverage for Antigravity UI, tool steps (Executed/Reading/Viewed/Hook/...),
 *   native context menus, Appearance settings controls, AI language rule sync,
 *   and optional cached auto-translation for English Thinking summaries & toolSummary tails.
 */
(() => {
  'use strict';

  const LOCALE_OPTIONS = [
    { code: 'vi', label: 'Tiếng Việt (Đầy đủ)' }
  ];

  function normalizeStoredLocale(raw) {
    const s = String(raw || '').trim();
    return s === 'en' ? 'en' : 'vi';
  }

  const LANG_UI_LABELS = {
    en: {
      title: 'Việt hóa Antigravity (Vietnamese)',
      desc: 'Bật để Việt hóa 100% giao diện Antigravity; tắt để quay về giao diện Tiếng Anh gốc.',
      aiTitle: 'Sync AI Thinking & Project Progress Language',
      aiDesc: 'Instruct the agent to write Thinking, progress steps, toolSummary, and replies in Vietnamese.',
      thinkTitle: 'Auto-translate remaining English Thinking & step summaries',
      thinkDesc: 'Automatically translate server-generated English Thinking summaries and tool step descriptions (cached, never touches code).'
    },
    vi: {
      title: 'Việt hóa Antigravity',
      desc: 'Bật để Việt hóa 100% giao diện Antigravity; tắt để quay về giao diện Tiếng Anh gốc (áp dụng tức thì).',
      aiTitle: 'Đồng bộ ngôn ngữ suy luận & thông báo đang làm dự án AI',
      aiDesc: 'Tự động hướng dẫn Agent viết suy luận (Thinking), bước làm dự án, tóm tắt công cụ (toolSummary) và phản hồi bằng Tiếng Việt.',
      thinkTitle: 'Tự động dịch tóm tắt suy nghĩ (Thinking) & mô tả bước tiếng Anh',
      thinkDesc: 'Tự động dịch các đoạn tóm tắt Thinking từ máy chủ hoặc mô tả bước công cụ còn tiếng Anh (có cache, không chạm vào mã nguồn).'
    }
  };

  const HARD_SKIP_CONTAINER_SEL = [
    'code', 'pre', 'kbd', 'samp', 'script', 'style', 'noscript',
    'textarea', 'input', '[contenteditable="true"]',
    '.monaco-editor', '.monaco-diff-editor', '.explorer-folders-view',
    '.tabs-and-actions-container .tab-label', '.breadcrumbs-below-tabs',
    '#status\\.scm', '.xterm',
    '[data-testid="user-message-content"]',
    '[data-testid="conversation-row-sidebar"] a[href^="/c/"]',
    '[data-testid="conversation-row-sidebar"] span.truncate',
    '[data-testid="conversation-row-history"] a[href^="/c/"]',
    '[data-testid="conversation-row-history"] span.truncate',
    '[data-testid="conversation-navigator-turn"]',
    '[data-testid="breadcrumb-segment"]',
    '[data-agi18n-ignore="true"]'
  ].join(', ');

  const MARKDOWN_CONTAINER_SEL = '.prose, .markdown, [data-markdown-root]';
  const SKIP_FORM_PARENT_SEL = [
    '.monaco-editor', '.monaco-diff-editor', '.explorer-folders-view',
    '.tabs-and-actions-container .tab-label', '.breadcrumbs-below-tabs',
    '#status\\.scm', '.xterm', '[data-markdown-root]', '[data-testid="user-message-content"]'
  ].join(', ');

  const PROTECTED_ENTITY_NAME_SEL = [
    '[data-testid="branch-pill-trigger"]',
    '[data-testid="project-branch-picker"]',
    '[data-testid="project-selector-trigger"]',
    '[data-testid="workspace-name"]',
    '[data-testid="sidebar-project-title"]',
    '[data-testid="sidebar-group-title"]'
  ].join(', ');

  const SKIP_NATIVE_MENU_ID_RE =
    /^(?:project-(?!new$|remove$)|group-(?!new$|remove$)|workspace-(?!new$|remove$)|branch-|recent-item-|message-timestamp$)/i;

  const KEEP_UNTRANSLATED_EXACT = new Set([
    'Minimal', 'Low', 'Medium', 'High', 'Extra', 'Extra High', 'XHigh', 'Max',
    'Orchestrator', 'Orchestrator (Carbon)', 'Orchestrator (Argon)', 'Orchestrator (Neon)',
    'Antigravity', 'Antigravity IDE', 'Antigravity Insiders', 'Google Antigravity',
    'Gemini', 'Google', 'Google Data Cloud', 'Claude', 'GitHub', 'Google Drive',
    'Google Cloud', 'VS Code', 'MCP', 'SSH', 'WSL', 'PDF', 'HTML', 'JSON',
    'Markdown', 'Worktree', 'Ctrl', 'Alt', 'Shift', 'Cmd', 'Enter',
    'Ctrl+Enter', 'Cmd+Enter', 'Shift+Enter', 'Tari', 'Nord', 'Google Sans',
    'Google AI Ultra', 'Google AI Pro', 'Desktop Live', 'Chrome Live', 'Colab Workbench'
  ]);

  const MENU_SCOPE_SEL =
    '[role="menu"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="listbox"], [role="option"], [role="tooltip"], [data-testid*="menu"], [data-testid*="popover"], label';
  const CONTROL_SCOPE_SEL = `${MENU_SCOPE_SEL}, button, [role="button"], [role="tab"], [role="combobox"], [role="radio"], [role="switch"], [aria-haspopup], summary, th`;
  const MENU_ONLY_LABELS = new Set(['Repo', 'Subtitle', 'Subtitles', 'Decorations']);
  const CONTROL_ONLY_LABELS = new Set([
    'Fork', 'Branch', 'Send', 'Skip', 'Find', 'Hide', 'Create', 'Preview',
    'Download', 'Dismiss', 'Decline', 'Folders', 'Themes', 'Standalone'
  ]);
  const PROTECTED_ARIA_LABELS = new Set(['Cancel']);

  const RE_LOCALIZED_SCRIPT = /[\u00c0-\u024f\u0400-\u04ff\u0900-\u097f\u0e00-\u0e7f\u1e00-\u1eff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  const RE_ALPHA = /[A-Za-z]/;
  const RE_PURE_ASCII_WORDS = /^\s*[A-Za-z][A-Za-z\s]*\s*$/;

  const UNIT_KEY_NORM = {
    s: 's', sec: 's', secs: 's', second: 's', seconds: 's',
    m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm',
    h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
    d: 'd', day: 'd', days: 'd', w: 'w', mo: 'mo', y: 'y', yr: 'y', yrs: 'y'
  };
  const MONTH_INDEX = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
  };

  function selectPluralForm(numRaw, forms) {
    const cleanNum = Number(String(numRaw ?? '').replace(/,/g, ''));
    const abs = Number.isFinite(cleanNum) ? Math.abs(cleanNum) : 0;
    if (forms.length === 2) return abs === 1 ? forms[0] : forms[1];
    if (forms.length >= 3) {
      if (!Number.isInteger(abs)) return forms[1];
      const mod10 = abs % 10;
      const mod100 = abs % 100;
      if (mod10 === 1 && mod100 !== 11) return forms[0];
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
      return forms[2];
    }
    return forms[0] || '';
  }

  function fillTpl(tpl, vars) {
    if (!tpl) return null;
    return tpl.replace(/\{(\w+)(?::([^{}]+))?\}/g, (_, k, pluralSpec) => {
      const val = vars[k];
      if (val === undefined) return '';
      if (pluralSpec) return selectPluralForm(val, pluralSpec.split('|'));
      return String(val);
    });
  }

  function formatDurationLocalized(rawDur, pat) {
    const s = String(rawDur || '').trim();
    const units = pat?.units || { d: 'd', h: 'h', m: 'm', s: 's' };
    if (s === '<1m' || s === '< 1m') return pat?.lessThanOneMin || '<1m';
    const noSpace = !/\s/.test(pat?.ago?.replace('{0}', '').replace('{unit}', '') || ' ');
    const sep = noSpace ? '' : ' ';
    return s
      .replace(/(\d+)\s*(?:days?|d)\b/gi, `$1${sep}${units.d}`)
      .replace(/(\d+)\s*(?:hours?|hrs?|h)\b/gi, `$1${sep}${units.h}`)
      .replace(/(\d+)\s*(?:minutes?|mins?|m)\b/gi, `$1${sep}${units.m}`)
      .replace(/(\d+)\s*(?:seconds?|secs?|s)\b/gi, `$1${sep}${units.s}`)
      .replace(/,\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function translateStepClauseLocalized(part, pat) {
    if (!pat) return null;
    const low = part.trim().toLowerCase();
    if (pat.stepPhrases && pat.stepPhrases[low]) return pat.stepPhrases[low];
    const m = low.match(/^(explored|edited|ran)\s+(\d+)\s+(files?|artifacts?|commands?)$/);
    if (m && pat.stepVerbs && pat.stepNouns) {
      const verb = pat.stepVerbs[m[1]] || m[1];
      const nounKey = m[3].startsWith('file') ? 'file' : m[3].startsWith('artifact') ? 'artifact' : 'command';
      const noun = pat.stepNouns[nounKey] || m[3];
      return `${verb} ${m[2]} ${noun}`;
    }
    return null;
  }

  function isEnglishSentenceCandidate(text) {
    const t = String(text || '').trim();
    if (t.length < 10 || t.length > 850) return false;
    if (RE_LOCALIZED_SCRIPT.test(t)) return false;
    const words = t.match(/\b[A-Za-z]{2,}\b/g);
    if (!words || words.length < 3) return false;
    if (/^(?:https?:\/\/|[A-Za-z]:\\|\/[\w.-]+\/|[\w.-]+\.(?:ts|tsx|js|jsx|json|rs|css|md|py)$)/i.test(t)) return false;
    return true;
  }

  // Persistent WeakMap across locale switches for zero-artifact restoration
  const textOrigMap = new WeakMap();
  const dynamicTranslatedCache = new Map();

  let disposed = false;
  let buildCounter = 0;
  let currentLocale = normalizeStoredLocale(plugin.storage.get('locale', 'vi'));
  let syncAiOutputLang = plugin.storage.get('syncAiOutputLang', currentLocale !== 'en') !== false;
  let autoTranslateThinking = plugin.storage.get('autoTranslateThinking', true) !== false;
  let activeDict = Object.create(null);
  let lowerMultiWordDict = Object.create(null);
  let activeExemptions = new Set();
  let activePatterns = null;
  let activeCtxOverrides = {};
  let buildId = 'amd-lp-0';
  let dynamicPatternCache = new Map();
  let skipCache = new WeakMap();

  let observer = null;
  let rafId = 0;
  let timerId = 0;
  let outsideClickHandler = null;
  let nativeMenuTrigger = null;
  let nativeMenuKey = null;
  let menuHookTimer = 0;
  let menuHookActive = false;
  const dirtyNodes = new Set();

  // Async batch translation queue for English Thinking summaries & English toolSummary tails
  const pendingAsyncNodes = new Map(); // rawEnglish -> Set<Text>
  const pendingTailNodes = new Map(); // rawEnglish -> Set<{ node: Text, tpl: string, rawFull: string }>
  let asyncTranslateTimer = 0;

  const hasOwn = Object.prototype.hasOwnProperty;
  const origArrayMap = window.__AMD_LP_ORIG_ARRAY_MAP__ || Array.prototype.map;
  window.__AMD_LP_ORIG_ARRAY_MAP__ = origArrayMap;
  const hasNativeContextMenu = typeof window.electronNative?.showContextMenu === 'function';

  function publishLocaleSignal() {
    const effective = currentLocale || 'en';
    window.__AMD_LANGPACK_LOCALE__ = effective;
    window.__AMD_LANGPACK_ENABLED__ = effective !== 'en';
    try {
      window.dispatchEvent(new CustomEvent('amd-langpack-changed', {
        detail: { locale: effective, enabled: effective !== 'en' }
      }));
    } catch {}
  }

  function translateDynamicPattern(trimmed, pat, dict, locale) {
    if (!pat) return null;
    let m;
    const units = pat.units || {};
    const periods = pat.periods || {};
    const dotChar = locale.startsWith('zh') || locale === 'ja' ? '。' : '.';
    const lookupTerm = (rawTerm) => {
      const k = String(rawTerm || '').trim();
      if (!k) return k;
      if (dict && typeof dict[k] === 'string') return dict[k];
      if (lowerMultiWordDict && k.includes(' ')) {
        const hit = lowerMultiWordDict[k.toLowerCase()];
        if (typeof hit === 'string') return hit;
      }
      return k;
    };

    // --- Hook step labels (e.g. "Hook Json SessionStart", "Hook PreToolUse") ---
    if (pat.hookJsonEvent && (m = trimmed.match(/^Hook(?:\s+Json)?\s+([A-Za-z0-9_-]+)$/i))) {
      const evName = m[1];
      const localizedEv = (pat.hookEvents && pat.hookEvents[evName]) ? `${pat.hookEvents[evName]} (${evName})` : evName;
      return fillTpl(pat.hookJsonEvent, { 0: localizedEv });
    }

    // --- Antigravity step / tool execution verbs (Executed, Executing, Read, Viewed, Ran command, Used MCP tool, etc.) ---
    if (pat.failedExecTask && (m = trimmed.match(/^Failed to execute\s+(.+)$/i))) {
      return fillTpl(pat.failedExecTask, { 0: m[1].trim() });
    }
    if (pat.executedTask && (m = trimmed.match(/^Executed\s+(.+)$/))) {
      return fillTpl(pat.executedTask, { 0: m[1].trim() });
    }
    if (pat.executingTask && (m = trimmed.match(/^Executing\s+(.+)$/))) {
      return fillTpl(pat.executingTask, { 0: m[1].trim() });
    }
    if (pat.failedReadTask && (m = trimmed.match(/^Failed to read\s+(.+)$/i))) {
      return fillTpl(pat.failedReadTask, { 0: m[1].trim() });
    }
    if (pat.ranCommandTask && (m = trimmed.match(/^Ran command:\s*(.+)$/i))) {
      return fillTpl(pat.ranCommandTask, { 0: m[1].trim() });
    }
    if (pat.usedMcpTool && (m = trimmed.match(/^Used MCP tool:\s*(.+)$/i))) {
      return fillTpl(pat.usedMcpTool, { 0: m[1].trim() });
    }
    if (pat.usedTool && (m = trimmed.match(/^Used tool:\s*(.+)$/i))) {
      return fillTpl(pat.usedTool, { 0: m[1].trim() });
    }
    if (pat.searchedFor && (m = trimmed.match(/^Searched for\s+"(.+)"$/))) {
      return fillTpl(pat.searchedFor, { 0: m[1].trim() });
    }
    if (pat.searchedFilesPattern && (m = trimmed.match(/^Searched for files:\s*(.+)$/i))) {
      return fillTpl(pat.searchedFilesPattern, { 0: m[1].trim() });
    }
    if (pat.codeSearchFor && (m = trimmed.match(/^Code search:\s*(.+)$/i))) {
      return fillTpl(pat.codeSearchFor, { 0: m[1].trim() });
    }
    if (pat.internalSearchFor && (m = trimmed.match(/^Internal search:\s*(.+)$/i))) {
      return fillTpl(pat.internalSearchFor, { 0: m[1].trim() });
    }
    if (pat.listedDir && (m = trimmed.match(/^Listed directory\s+(.+)$/i))) {
      return fillTpl(pat.listedDir, { 0: m[1].trim() });
    }
    if (pat.browserTask && (m = trimmed.match(/^Browser task:\s*(.+)$/i))) {
      return fillTpl(pat.browserTask, { 0: m[1].trim() });
    }
    if (pat.openedBrowser && (m = trimmed.match(/^Opened browser:\s*(.+)$/i))) {
      return fillTpl(pat.openedBrowser, { 0: m[1].trim() });
    }
    if (pat.readUrl && (m = trimmed.match(/^Read URL:\s*(.+)$/i))) {
      return fillTpl(pat.readUrl, { 0: m[1].trim() });
    }
    if (pat.searchedWeb && (m = trimmed.match(/^Searched web:\s*(.+)$/i))) {
      return fillTpl(pat.searchedWeb, { 0: m[1].trim() });
    }
    if (pat.invokedSubagent && (m = trimmed.match(/^Invoked subagent:\s*(.+)$/i))) {
      return fillTpl(pat.invokedSubagent, { 0: m[1].trim() });
    }
    if (pat.generatedImage && (m = trimmed.match(/^Generated image:\s*(.+)$/i))) {
      return fillTpl(pat.generatedImage, { 0: m[1].trim() });
    }
    if (pat.viewedTask && (m = trimmed.match(/^Viewed\s+(.+)$/))) {
      return fillTpl(pat.viewedTask, { 0: m[1].trim() });
    }
    if (pat.createdTask && (m = trimmed.match(/^Created\s+(.+)$/))) {
      return fillTpl(pat.createdTask, { 0: m[1].trim() });
    }
    if (pat.deletedTask && (m = trimmed.match(/^Deleted\s+(.+)$/))) {
      return fillTpl(pat.deletedTask, { 0: m[1].trim() });
    }
    if (pat.wroteTask && (m = trimmed.match(/^Wrote\s+(.+)$/))) {
      return fillTpl(pat.wroteTask, { 0: m[1].trim() });
    }
    if (pat.readFileTask && (m = trimmed.match(/^Read\s+([^\r\n]{1,160})$/)) && !/^(?:more|the|this|all|our|about)\b/i.test(m[1])) {
      return fillTpl(pat.readFileTask, { 0: m[1].trim() });
    }
    if (pat.thinkingDur && (m = trimmed.match(/^Thinking\s*\(([<0-9smhd\s]+)\)$/i))) {
      return fillTpl(pat.thinkingDur, { 0: formatDurationLocalized(m[1], pat) });
    }

    // --- Active progress verbs ---
    if (pat.writingTask && (m = trimmed.match(/^Writing\s+(.+)$/))) return fillTpl(pat.writingTask, { 0: m[1].trim() });
    if (pat.analyzingTask && (m = trimmed.match(/^Analyzing\s+(.+)$/))) return fillTpl(pat.analyzingTask, { 0: m[1].trim() });
    if (pat.exploringTask && (m = trimmed.match(/^Exploring\s+(.+)$/))) return fillTpl(pat.exploringTask, { 0: m[1].trim() });
    if (pat.inspectingTask && (m = trimmed.match(/^Inspecting\s+(.+)$/))) return fillTpl(pat.inspectingTask, { 0: m[1].trim() });
    if (pat.planningTask && (m = trimmed.match(/^Planning\s+(.+)$/))) return fillTpl(pat.planningTask, { 0: m[1].trim() });
    if (pat.updatingTask && (m = trimmed.match(/^Updating\s+(.+)$/))) return fillTpl(pat.updatingTask, { 0: m[1].trim() });
    if (pat.checkingTask && (m = trimmed.match(/^Checking\s+(.+)$/))) return fillTpl(pat.checkingTask, { 0: m[1].trim() });
    if (pat.buildingTask && (m = trimmed.match(/^Building\s+(.+)$/))) return fillTpl(pat.buildingTask, { 0: m[1].trim() });
    if (pat.testingTask && (m = trimmed.match(/^Testing\s+(.+)$/))) return fillTpl(pat.testingTask, { 0: m[1].trim() });
    if (pat.installingTask && (m = trimmed.match(/^Installing\s+(.+)$/))) return fillTpl(pat.installingTask, { 0: m[1].trim() });
    if (pat.downloadingTask && (m = trimmed.match(/^Downloading\s+(.+)$/))) return fillTpl(pat.downloadingTask, { 0: m[1].trim() });
    if (pat.uploadingTask && (m = trimmed.match(/^Uploading\s+(.+)$/))) return fillTpl(pat.uploadingTask, { 0: m[1].trim() });
    if (pat.loadingTask && (m = trimmed.match(/^Loading\s+(.+)$/))) return fillTpl(pat.loadingTask, { 0: m[1].trim() });
    if (pat.generatingTask && (m = trimmed.match(/^Generating\s+(.+)$/))) return fillTpl(pat.generatingTask, { 0: m[1].trim() });
    if (pat.reviewingTask && (m = trimmed.match(/^Reviewing\s+(.+)$/))) return fillTpl(pat.reviewingTask, { 0: m[1].trim() });
    if (pat.waitingForTask && (m = trimmed.match(/^Waiting for\s+(.+)$/i))) return fillTpl(pat.waitingForTask, { 0: lookupTerm(m[1]) });
    if (pat.startingTask && (m = trimmed.match(/^Starting\s+(.+)$/))) return fillTpl(pat.startingTask, { 0: m[1].trim() });
    if (pat.startedTask && (m = trimmed.match(/^Started\s+(.+)$/)) && !/^(?:from|during)\s+[“"]/i.test(m[1])) {
      return fillTpl(pat.startedTask, { 0: m[1].trim() });
    }
    if (pat.stoppedTask && (m = trimmed.match(/^Stopped\s+(.+)$/))) return fillTpl(pat.stoppedTask, { 0: m[1].trim() });

    // --- New extracted Antigravity Desktop UI templates ---
    if (pat.stopSelected && (m = trimmed.match(/^Stop\s+(\d+)\s+selected$/i))) return fillTpl(pat.stopSelected, { 0: m[1] });
    if (pat.stopTargetQ && (m = trimmed.match(/^Stop\s+([^\r\n]{1,80})\?$/))) return fillTpl(pat.stopTargetQ, { 0: m[1].trim() });
    if (pat.lineRange && (m = trimmed.match(/^Line\s+(\d+)\s*→\s*(\d+)$/i))) return fillTpl(pat.lineRange, { 0: m[1], 1: m[2] });
    if (pat.sortFilterActive && (m = trimmed.match(/^Sort and filter conversations\s*\((\d+)\s+active\)$/i))) {
      return fillTpl(pat.sortFilterActive, { 0: m[1] });
    }
    if (pat.bankedResetLeft && (m = trimmed.match(/^Use banked reset\s*\((\d+)\s+left\)$/i))) {
      return fillTpl(pat.bankedResetLeft, { 0: m[1] });
    }
    if (pat.expiresDaysLeft && (m = trimmed.match(/^·\s*Expires\s+(.+?)\s*\((\d+)d\s+left\)$/i))) {
      return fillTpl(pat.expiresDaysLeft, { 0: m[1].trim(), 1: m[2] });
    }
    if (pat.permissionLabel && (m = trimmed.match(/^Permission:\s*(.+)$/i))) {
      return fillTpl(pat.permissionLabel, { 0: lookupTerm(m[1]) });
    }
    if (pat.micBlockedAllow && (m = trimmed.match(/^Microphone blocked\.\s*Allow in\s+(.+?)\.?$/i))) {
      return fillTpl(pat.micBlockedAllow, { 0: m[1].trim() });
    }
    if (pat.sourceNum && (m = trimmed.match(/^Source\s+(\d+)$/i))) return fillTpl(pat.sourceNum, { 0: m[1] });

    // --- Vietnamese / locale-aware status & upgrade dynamic templates ---
    if (locale === 'vi') {
      if ((m = trimmed.match(/^(Inactive|Active)\s*[—–-]\s*(.+)$/i))) {
        const stLabel = m[1].toLowerCase() === 'active' ? 'Đang hoạt động' : 'Chưa kích hoạt';
        const tail = lookupTerm(m[2].trim());
        return `${stLabel} — ${tail}`;
      }
      if ((m = trimmed.match(/^Upgrade to\s+([^\r\n]{1,60})$/i))) {
        return `Nâng cấp lên ${m[1].trim()}`;
      }
      if ((m = trimmed.match(/^Changes take effect after relaunching\s+([^\r\n.]{1,40})(\.)?$/i))) {
        return `Các thay đổi sẽ có hiệu lực sau khi khởi chạy lại ${m[1].trim()}${m[2] || ''}`;
      }
      if ((m = trimmed.match(/^Changes take effect after restarting\s+([^\r\n.]{1,40})(\.)?$/i))) {
        return `Các thay đổi sẽ có hiệu lực sau khi khởi động lại ${m[1].trim()}${m[2] || ''}`;
      }
      if ((m = trimmed.match(/^Relaunch\s+([^\r\n]{1,40})\s+to apply(\.)?$/i))) {
        return `Khởi chạy lại ${m[1].trim()} để áp dụng${m[2] || ''}`;
      }
      if ((m = trimmed.match(/^Restart\s+([^\r\n]{1,40})\s+to apply(\.)?$/i))) {
        return `Khởi động lại ${m[1].trim()} để áp dụng${m[2] || ''}`;
      }
      if ((m = trimmed.match(/^Higher limits with\s+([^\r\n]{1,40})$/i))) {
        return `Hạn mức cao hơn với ${m[1].trim()}`;
      }
      if ((m = trimmed.match(/^(\d+)\s+models?\s+available$/i))) {
        return `${m[1]} mô hình khả dụng`;
      }
      if ((m = trimmed.match(/^(\d+)\s+plugins?\s+installed$/i))) {
        return `Đã cài ${m[1]} plugin`;
      }
      if ((m = trimmed.match(/^(\d+)\s+updates?\s+available$/i))) {
        return `Có ${m[1]} bản cập nhật mới`;
      }
    }

    // --- Standard dynamic patterns (quotas, durations, steps, greetings, swarm, etc.) ---
    if ((m = trimmed.match(/^(\d+(?:\.\d+)?)%\s*left$/i))) return fillTpl(pat.pctLeft, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s*(s|sec|secs|m|min|mins|h|hr|hrs|d|w|mo|y|yr|yrs)\s+ago$/i))) {
      const uk = UNIT_KEY_NORM[m[2].toLowerCase()] || 's';
      return fillTpl(pat.ago, { 0: m[1], unit: units[uk] || m[2] });
    }
    if ((m = trimmed.match(/^Resets in\s+(.+)$/i))) return fillTpl(pat.resetsIn, { 0: formatDurationLocalized(m[1], pat) });
    if ((m = trimmed.match(/^(\d+)\s*([smhd])\s+limit,\s*resets in\s+(.+)$/i))) {
      return fillTpl(pat.windowLimitResets, { 0: m[1], unit: units[m[2].toLowerCase()] || m[2], 1: formatDurationLocalized(m[3], pat) });
    }
    if ((m = trimmed.match(/^(Weekly|Daily|Monthly)\s+limit,\s*resets in\s+(.+)$/i))) {
      return fillTpl(pat.namedLimitResets, { period: periods[m[1].toLowerCase()] || m[1], 0: formatDurationLocalized(m[2], pat) });
    }
    if (pat.usedHourLimitRefresh && (m = trimmed.match(/^You have used some of your (\d+)-hour limit,\s*it will fully refresh in\s+(.+?)(\.)?$/i))) {
      const sentence = fillTpl(pat.usedHourLimitRefresh, { 0: m[1], 1: formatDurationLocalized(m[2], pat) });
      return sentence ? (m[3] && !sentence.endsWith(dotChar) ? sentence + dotChar : sentence) : null;
    }
    if (pat.usedNamedLimitRefresh && (m = trimmed.match(/^You have used some of your (weekly|daily|monthly) limit,\s*it will fully refresh in\s+(.+?)(\.)?$/i))) {
      const sentence = fillTpl(pat.usedNamedLimitRefresh, { period: periods[m[1].toLowerCase()] || m[1], 0: formatDurationLocalized(m[2], pat) });
      return sentence ? (m[3] && !sentence.endsWith(dotChar) ? sentence + dotChar : sentence) : null;
    }
    if ((m = trimmed.match(/^(.+?)\s+(Weekly|Daily|Monthly)\s+limit$/i))) {
      return fillTpl(pat.modelNamedLimit, { 0: m[1].trim(), period: periods[m[2].toLowerCase()] || m[2] });
    }
    if ((m = trimmed.match(/^(\d+)\s+files?\s+changed$/i))) return fillTpl(pat.filesChanged, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s+tools?$/i))) return fillTpl(pat.toolsCount, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s+tools?\s+excluded$/i))) return fillTpl(pat.toolsExcluded, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s+active\s+conversations$/i))) return fillTpl(pat.activeConvs, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s+updates?$/i))) return fillTpl(pat.updatesCount, { 0: m[1] });
    if ((m = trimmed.match(/^(\d+)\s+projects?$/i))) return fillTpl(pat.projectsCount, { 0: m[1] });
    if ((m = trimmed.match(/^See all\s*\((\d+)\)$/i))) return fillTpl(pat.seeAll, { 0: m[1] });
    if (pat.showMoreCount && (m = trimmed.match(/^Show\s+(\d+)\s+more$/i))) return fillTpl(pat.showMoreCount, { 0: m[1] });
    if ((m = trimmed.match(/^Show\s+(\d+)\s+more\s+subagents?$/i))) return fillTpl(pat.showMoreSubagents, { 0: m[1] });
    if (pat.tasksRunning && (m = trimmed.match(/^(\d+)\s+tasks?\s+running$/i))) return fillTpl(pat.tasksRunning, { 0: m[1] });
    if (pat.subagentsRunning && (m = trimmed.match(/^(\d+)\s+subagents?\s+running$/i))) return fillTpl(pat.subagentsRunning, { 0: m[1] });
    if (pat.bgTasksRunning && (m = trimmed.match(/^(\d+)\s+background\s+tasks?\s+running$/i))) return fillTpl(pat.bgTasksRunning, { 0: m[1] });
    if (pat.pinnedConvs && (m = trimmed.match(/^(\d+)\s+pinned\s+conversations?$/i))) return fillTpl(pat.pinnedConvs, { 0: m[1] });
    if (pat.selectSidebarItem && (m = trimmed.match(/^Select\s+Sidebar\s+Item\s+(\d+)$/i))) return fillTpl(pat.selectSidebarItem, { 0: m[1] });
    if (pat.showBreakdowns && (m = trimmed.match(/^Show\s+(\d+)\s+breakdowns?$/i))) return fillTpl(pat.showBreakdowns, { 0: m[1] });
    if (pat.hideBreakdowns && (m = trimmed.match(/^Hide\s+(\d+)\s+breakdowns?$/i))) return fillTpl(pat.hideBreakdowns, { 0: m[1] });
    if (pat.stepsShowPlan && (m = trimmed.match(/^(\d+)\/(\d+)\s+steps?\.\s*Show plan\.?$/i))) return fillTpl(pat.stepsShowPlan, { 0: m[1], 1: m[2] });
    if (pat.stepsProgress && (m = trimmed.match(/^(\d+)\/(\d+)\s+steps?$/i))) return fillTpl(pat.stepsProgress, { 0: m[1], 1: m[2] });
    if (pat.planStepsDone && (m = trimmed.match(/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps?\s+done$/i))) return fillTpl(pat.planStepsDone, { 0: m[1], 1: m[2] });
    if (pat.pctUsed && (m = trimmed.match(/^(\d+(?:\.\d+)?)%\s+used$/i))) return fillTpl(pat.pctUsed, { 0: m[1] });
    if (pat.tokensOfTotal && (m = trimmed.match(/^([\d.,]+\s*[KMB]?)\s+of\s+([\d.,]+\s*[KMB]?)\s+tokens?$/i))) return fillTpl(pat.tokensOfTotal, { 0: m[1].trim(), 1: m[2].trim() });
    if (pat.contextWindowPctFull && (m = trimmed.match(/^Context window\s+(\d+(?:\.\d+)?)%\s+full$/i))) return fillTpl(pat.contextWindowPctFull, { 0: m[1] });
    if (pat.pctContextWindowUsed && (m = trimmed.match(/^(\d+(?:\.\d+)?)%\s+of the context window used$/i))) return fillTpl(pat.pctContextWindowUsed, { 0: m[1] });
    if (pat.tokenCategoryCount && (m = trimmed.match(/^(Rules|Skills|Mcp Tools|MCP Tools|System|Conversation|Context|Tools|Memory|Files):\s*([\d,]+)\s*tokens?$/i))) {
      const catKey = m[1].trim();
      const catMap = pat.tokenCategories || {};
      return fillTpl(pat.tokenCategoryCount, { 0: catMap[catKey.toLowerCase()] || lookupTerm(catKey), 1: m[2] });
    }
    if (pat.loadOlderShowing && (m = trimmed.match(/^Load older messages,\s*showing\s+(\d+)\s+of\s+(\d+)$/i))) return fillTpl(pat.loadOlderShowing, { 0: m[1], 1: m[2] });
    if (pat.noMoreOlderShowing && (m = trimmed.match(/^No more older messages,\s*showing\s+(\d+)\s+of\s+(\d+)$/i))) return fillTpl(pat.noMoreOlderShowing, { 0: m[1], 1: m[2] });
    if (pat.turnOf && (m = trimmed.match(/^Turn\s+(\d+)\s+of\s+(\d+)$/i))) return fillTpl(pat.turnOf, { 0: m[1], 1: m[2] });
    if (pat.stillThinkingSec && (m = trimmed.match(/^Still thinking,\s*(\d+)\s*seconds?$/i))) return fillTpl(pat.stillThinkingSec, { 0: m[1] });
    if ((m = trimmed.match(/^Worked for\s+([<0-9smhd\s]+?)\s*·\s*(\d+)\s+updates?$/i))) return fillTpl(pat.workedUpdates, { 0: formatDurationLocalized(m[1], pat), 1: m[2] });
    if ((m = trimmed.match(/^Worked for\s+([<0-9smhd]+(?:\s+\d+[smhd])*)$/i))) return fillTpl(pat.workedFor, { 0: formatDurationLocalized(m[1], pat) });
    if ((m = trimmed.match(/^(?:Thought|Thinking)\s+for\s+([<0-9smhd]+(?:\s+\d+[smhd])*)$/i))) return fillTpl(pat.thoughtFor, { 0: formatDurationLocalized(m[1], pat) });
    if ((m = trimmed.match(/^Running for\s+([<0-9smhd]+(?:\s+\d+[smhd])*)$/i))) return fillTpl(pat.runningFor, { 0: formatDurationLocalized(m[1], pat) });
    if (pat.runningTask && (m = trimmed.match(/^Running\s+(.+)$/)) && !/^for\s+\d/i.test(m[1])) return fillTpl(pat.runningTask, { 0: m[1].trim() });
    if (pat.searchingTask && (m = trimmed.match(/^Searching\s+(.+)$/))) return fillTpl(pat.searchingTask, { 0: m[1].trim() });
    if (pat.editingTask && (m = trimmed.match(/^Editing\s+(.+)$/))) return fillTpl(pat.editingTask, { 0: m[1].trim() });
    if (pat.readingTask && (m = trimmed.match(/^Reading\s+(.+)$/))) return fillTpl(pat.readingTask, { 0: m[1].trim() });
    if ((m = trimmed.match(/^Exited with code\s+(-?\d+)(\.)?$/i))) return fillTpl(pat.exitedCode, { 0: m[1] }) + (m[2] ? '.' : '');
    if ((m = trimmed.match(/^([^\r\n]{1,200}?)\s*·\s*Exited with code\s+(-?\d+)$/))) return `${m[1].trim()} · ${fillTpl(pat.exitedCode, { 0: m[2] })}`;
    if ((m = trimmed.match(/^Your Plan:\s*([^\r\n]{1,80})$/i))) return fillTpl(pat.yourPlan, { 0: m[1].trim() });
    if ((m = trimmed.match(/^Available AI Credits:\s*([^\r\n]{1,40})$/i))) return fillTpl(pat.availableCredits, { 0: m[1].trim() });
    if ((m = trimmed.match(/^Started\s+(from|during)\s+[“"](.+)[”"]$/))) return fillTpl(m[1] === 'during' ? pat.startedDuring : pat.startedFrom, { 0: m[2].trim() });
    if ((m = trimmed.match(/^[“"]?(\d+)\s+comments?\s+in\s+([^”"]+)[”"]?$/i))) return fillTpl(pat.commentsInFile, { 0: m[1], 1: m[2].trim() });
    if ((m = trimmed.match(/^Updated\s+(?:([A-Za-z]{3})\s+(\d{1,2}),\s*)?(\d{1,2}:\d{2}(?:\s*[AP]M)?)$/i))) {
      if (m[1] && m[2]) {
        const mon = MONTH_INDEX[m[1].toLowerCase()];
        if (mon) return fillTpl(pat.updatedDate, { mon, day: m[2], time: m[3] });
      }
      return fillTpl(pat.updatedTime, { time: m[3] });
    }
    if (pat.selectModelAfterTurn && (m = trimmed.match(/^Select model,\s*current:\s*(.+?)\.\s*Applies to \/btw and messages sent after this turn\.?$/i))) return fillTpl(pat.selectModelAfterTurn, { 0: m[1].trim() });
    if (pat.selectModelCurrent && (m = trimmed.match(/^Select model,\s*current:\s*(.+)$/i))) return fillTpl(pat.selectModelCurrent, { 0: m[1].trim() });
    if (pat.modelLockedRunning && (m = trimmed.match(/^Model:\s*(.+?),\s*Model cannot be changed while the agent is running$/i))) return fillTpl(pat.modelLockedRunning, { 0: m[1].trim() });
    if (pat.permSelectorCurrent && (m = trimmed.match(/^Agent permissions preset selector,\s*current:\s*(.+)$/i))) return fillTpl(pat.permSelectorCurrent, { 0: lookupTerm(m[1]) });
    if (pat.permLockedRunning && (m = trimmed.match(/^Agent permissions preset:\s*(.+?),\s*Permissions cannot be changed while the agent is running$/i))) return fillTpl(pat.permLockedRunning, { 0: lookupTerm(m[1]) });
    if (pat.addShortcutFor && (m = trimmed.match(/^Add shortcut for\s+(.+)$/i))) return fillTpl(pat.addShortcutFor, { action: lookupTerm(m[1]) });
    if (pat.removeShortcutFor && (m = trimmed.match(/^Remove shortcut\s+(.+?)\s+for\s+(.+)$/i))) return fillTpl(pat.removeShortcutFor, { keys: m[1].trim(), action: lookupTerm(m[2]) });
    if (pat.shortcutFor && (m = trimmed.match(/^Shortcut\s+(.+?)\s+for\s+(.+)$/i))) return fillTpl(pat.shortcutFor, { keys: m[1].trim(), action: lookupTerm(m[2]) });
    if (pat.closeTarget && (m = trimmed.match(/^Close\s+([^\r\n]{1,100})$/))) return fillTpl(pat.closeTarget, { 0: lookupTerm(m[1]) });
    if (pat.toggleTarget && (m = trimmed.match(/^Toggle\s+([^\r\n]{1,100})$/))) return fillTpl(pat.toggleTarget, { 0: lookupTerm(m[1]) });
    if (pat.breadcrumbProject && (m = trimmed.match(/^Project:\s+([^\r\n]{1,120})$/))) return fillTpl(pat.breadcrumbProject, { 0: m[1].trim() });
    if (pat.breadcrumbConversation && (m = trimmed.match(/^Conversation:\s+([^\r\n]{1,120})$/))) return fillTpl(pat.breadcrumbConversation, { 0: m[1].trim() });
    if (pat.sendFeedbackAs && (m = trimmed.match(/^Send feedback as\s+(\S+@\S+)$/i))) return fillTpl(pat.sendFeedbackAs, { 0: m[1].trim() });
    if (pat.justNow && /^(?:just now|now)$/i.test(trimmed)) return pat.justNow;
    if (Array.isArray(pat.greetings) && pat.greetings.length === 7) {
      const gRes = [
        [/^Hi ([\s\S]+?), what can we get done today\?$/, 0],
        [/^Hey (?!there,)([\s\S]+?), what should we build today\?$/, 1],
        [/^Hey there, what should we build today\?$/, 2],
        [/^Welcome back\. Where should we pick up\?$/, 3],
        [/^Welcome back, ([\s\S]+?)\. Where should we pick up\?$/, 4],
        [/^Good to see you\. What's next\?$/, 5],
        [/^Good to see you, ([\s\S]+?)\. What's next\?$/, 6]
      ];
      for (const [re, idx] of gRes) {
        const gm = trimmed.match(re);
        if (gm && pat.greetings[idx]) return pat.greetings[idx].replace(/\{name\}/g, () => (gm[1] || '').trim());
      }
    }
    if (pat.installTarget && (m = trimmed.match(/^Install\s+([^\r\n]{1,80})$/))) return fillTpl(pat.installTarget, { 0: m[1].trim() });
    if (pat.detailsFor && (m = trimmed.match(/^Details for\s+([^\r\n]{1,80})$/))) return fillTpl(pat.detailsFor, { 0: m[1].trim() });
    if (pat.moreActionsFor && (m = trimmed.match(/^More actions for\s+([^\r\n]{1,80})$/))) return fillTpl(pat.moreActionsFor, { 0: m[1].trim() });
    if (pat.seeMoreIn && (m = trimmed.match(/^See more in\s+([^\r\n]{1,80})$/))) return fillTpl(pat.seeMoreIn, { 0: lookupTerm(m[1]) });
    if (pat.pluginsIn && (m = trimmed.match(/^Plugins in\s+([^\r\n]{1,80})$/))) return fillTpl(pat.pluginsIn, { 0: lookupTerm(m[1]) });
    if (pat.filterSkillsRules && (m = trimmed.match(/^Filter skills and rules:\s*(.+)$/i))) return fillTpl(pat.filterSkillsRules, { 0: lookupTerm(m[1]) });
    if (pat.fixWithAgent && (m = trimmed.match(/^Fix with Agent:\s*(.+)$/i))) return fillTpl(pat.fixWithAgent, { 0: m[1].trim() });
    if (pat.plusMore && (m = trimmed.match(/^\+(\d+)\s+more$/i))) return fillTpl(pat.plusMore, { 0: m[1] });
    if (pat.xOfYDone && (m = trimmed.match(/^(\d+)\s+of\s+(\d+)(?:\s+tasks?)?\s+done$/i))) return fillTpl(pat.xOfYDone, { 0: m[1], 1: m[2] });
    if (pat.waitingOnMember && (m = trimmed.match(/^Waiting on\s+@([A-Za-z0-9_-]+)$/i))) return fillTpl(pat.waitingOnMember, { 0: m[1] });
    if (pat.workingForMember && (m = trimmed.match(/^Working for\s+@([A-Za-z0-9_-]+)$/i))) return fillTpl(pat.workingForMember, { 0: m[1] });
    if (pat.stepsCount && (m = trimmed.match(/^(\d+)\s+steps?$/i))) return fillTpl(pat.stepsCount, { 0: m[1] });
    if (pat.moveToGroupNamed && (m = trimmed.match(/^Move to Group:\s*(.+)$/i))) return fillTpl(pat.moveToGroupNamed, { 0: m[1].trim() });
    if (pat.removeFromRecent && (m = trimmed.match(/^Remove\s+(.+?)\s+from\s+Recent$/i))) return fillTpl(pat.removeFromRecent, { 0: m[1].trim() });
    if (pat.systemDefaultApp && (m = trimmed.match(/^System default\s*\((.+)\)$/i))) return fillTpl(pat.systemDefaultApp, { 0: m[1].trim() });
    if (pat.suffixDefault && trimmed.endsWith(' (Default)') && trimmed.length > 10) return fillTpl(pat.suffixDefault, { 0: lookupTerm(trimmed.slice(0, -10).trim()) });
    if (pat.suffixExperimental && /^.+\s+\(experimental\)$/i.test(trimmed) && trimmed.length > 15) return fillTpl(pat.suffixExperimental, { 0: lookupTerm(trimmed.replace(/\s+\(experimental\)$/i, '').trim()) });
    if (pat.fileSizeLimit && (m = trimmed.match(/^File exceeds the (\d+(?:\.\d+)?)MB display limit \((\d+(?:\.\d+)?)MB\),\s*so it can't be opened or downloaded here\.?$/i))) return fillTpl(pat.fileSizeLimit, { 0: m[1], 1: m[2] });
    if (pat.modelRemovedOnDate && (m = trimmed.match(/^(.+?)\s+will be removed from Antigravity on\s+([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})\.?$/i))) {
      const monNum = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
      if (monNum) return fillTpl(pat.modelRemovedOnDate, { model: m[1].trim(), year: m[4], mon: monNum, day: m[3] });
    }
    if (pat.turnsSuffix && (m = trimmed.match(/^(.+?),\s*(\d+)\s+turns?$/i)) && /\d{1,2}:\d{2}/.test(m[1])) return fillTpl(pat.turnsSuffix, { 0: m[1].trim(), 1: m[2] });
    if (pat.threadsOpen && (m = trimmed.match(/^(\d+)\s+threads?\s+open$/i))) return fillTpl(pat.threadsOpen, { 0: m[1] });
    if (pat.postsCount && (m = trimmed.match(/^(\d+)\s+posts?$/i))) return fillTpl(pat.postsCount, { 0: m[1] });
    if (pat.overDuration && (m = trimmed.match(/^over\s+([0-9smhd]+(?:\s+\d+[smhd])*)$/i))) return fillTpl(pat.overDuration, { 0: formatDurationLocalized(m[1], pat) });
    if (pat.leavingOnDate && (m = trimmed.match(/^(?:(.+?)\.\s+)?Leaving on\s+([A-Za-z]{3,9})\s+(\d{1,2})(\.)?$/i))) {
      const monNum = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
      if (monNum) {
        const tail = fillTpl(pat.leavingOnDate, { mon: monNum, day: m[3] });
        if (!m[1]) return tail;
        const cleanPrefix = (dict[`${m[1].trim()}.`] || lookupTerm(m[1].trim())).replace(/[。.]+$/, '');
        return `${cleanPrefix}${pat.sentenceJoiner || ' '}${tail}`;
      }
    }
    if (/^(?:Explored|Edited|Ran)\b/i.test(trimmed)) {
      const parts = trimmed.split(/,\s*/);
      const mapped = [];
      for (const p of parts) {
        const loc = translateStepClauseLocalized(p, pat);
        if (!loc) { mapped.length = 0; break; }
        mapped.push(loc);
      }
      if (mapped.length > 0) return mapped.join(pat.stepJoiner || ', ');
      // Fallback: Edited <file>
      if (pat.editedFileTask && (m = trimmed.match(/^Edited\s+(.+)$/))) return fillTpl(pat.editedFileTask, { 0: m[1].trim() });
    }
    return null;
  }

  function resolveContextOverride(trimmed, el, dictVal, ctxCfg) {
    if (!el || typeof el.closest !== 'function' || !ctxCfg) return dictVal;
    if (trimmed === 'Plan' && el.closest('[role="dialog"]') && ctxCfg.dialogPlan) return ctxCfg.dialogPlan;
    if (trimmed === 'Default') {
      if (el.closest('[data-testid="permissions-default-tag"]') && ctxCfg.globalDefault) return ctxCfg.globalDefault;
      if (el.closest('[data-testid="permissions-preset-option-default"], [data-testid="permissions-selector-trigger"]') && ctxCfg.permDefault) return ctxCfg.permDefault;
    }
    if (trimmed === 'View' && el.closest('button') && !el.closest('[aria-haspopup], [role="menuitem"], [role="menu"], header') && ctxCfg.buttonView) return ctxCfg.buttonView;
    if (trimmed === 'Type' && ctxCfg.promptType && /\band select\b|\/plan\b/i.test(el.parentElement?.textContent || '')) return ctxCfg.promptType;
    if (trimmed === 'System' && ctxCfg.themeSystem && el.closest('.agy-card, [role="radiogroup"], [role="listbox"]')) return ctxCfg.themeSystem;
    if (trimmed === 'Free' && ctxCfg.contextFree && el.closest('[data-testid="context-usage-panel"]')) return ctxCfg.contextFree;
    if (trimmed === 'Add' && ctxCfg.aiStudioLeadAdd !== undefined && el.childElementCount > 0 && /Google AI Studio/i.test(el.textContent || '')) return ctxCfg.aiStudioLeadAdd;
    return dictVal;
  }

  function isInsideNotificationToast(el) {
    let cur = el;
    for (let d = 0; cur && d < 7; d++, cur = cur.parentElement) {
      const role = cur.getAttribute?.('role');
      if (role === 'status' || role === 'alert') return true;
      if (cur.children && cur.children.length <= 5 && cur.querySelector?.('[aria-label="Dismiss notification"], [data-agi18n-orig-aria-label="Dismiss notification"]')) return true;
    }
    return false;
  }

  function isInsideThinkingBlock(el) {
    let cur = el;
    for (let d = 0; cur && d < 8; d++, cur = cur.parentElement) {
      const tid = String(cur.getAttribute?.('data-testid') || '').toLowerCase();
      if (tid.includes('thought') || tid.includes('thinking') || tid.includes('reasoning')) return true;
      // Antigravity thinking panel sits right beneath a button whose original/current text starts with Thought for / Thinking / Đã suy nghĩ / 已思考...
      const prev = cur.previousElementSibling;
      if (prev && prev.tagName === 'BUTTON') {
        const txt = (prev.textContent || '').trim();
        if (/^(?:Thought|Thinking|Still thinking|Đã suy nghĩ|Đang suy nghĩ|已思考|思考中|생각|Размыш|Pensando|Réflexion|Denkt)/i.test(txt)) {
          return true;
        }
      }
    }
    return false;
  }

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const cached = skipCache.get(el);
    if (cached !== undefined) return cached;
    let skip = false;
    if (el.closest(HARD_SKIP_CONTAINER_SEL)) {
      skip = true;
    } else if (el.closest(MARKDOWN_CONTAINER_SEL)) {
      skip = !isInsideNotificationToast(el) && !(autoTranslateThinking && isInsideThinkingBlock(el));
    }
    if (el.isConnected) skipCache.set(el, skip);
    return skip;
  }

  function scheduleAsyncTranslationFlush() {
    if (asyncTranslateTimer || disposed || currentLocale === 'en' || !autoTranslateThinking) return;
    asyncTranslateTimer = setTimeout(async () => {
      asyncTranslateTimer = 0;
      if (disposed || currentLocale === 'en' || !autoTranslateThinking) return;
      const targetLocale = currentLocale;
      const targetBuild = buildId;
      const batchKeys = new Set();
      for (const k of pendingAsyncNodes.keys()) { if (batchKeys.size < 20) batchKeys.add(k); }
      for (const k of pendingTailNodes.keys()) { if (batchKeys.size < 20) batchKeys.add(k); }
      if (batchKeys.size === 0) return;

      const list = Array.from(batchKeys);
      const res = await BetterGravity.langpack.translateDynamic(targetLocale, list).catch(() => null);
      if (disposed || currentLocale !== targetLocale || buildId !== targetBuild) return;

      const map = (res && res.translations) || {};
      for (const rawKey of list) {
        const tr = map[rawKey];
        const cacheKey = `${targetLocale}::${rawKey}`;
        if (tr && tr !== rawKey) dynamicTranslatedCache.set(cacheKey, tr);

        const directNodes = pendingAsyncNodes.get(rawKey);
        pendingAsyncNodes.delete(rawKey);
        if (directNodes && tr && tr !== rawKey) {
          for (const node of directNodes) {
            if (!node.isConnected) continue;
            const rec = textOrigMap.get(node);
            const orig = rec ? rec.original : (node.nodeValue || '');
            const replaced = orig.replace(rawKey, () => tr);
            textOrigMap.set(node, { original: orig, translated: replaced, buildId: targetBuild });
            if (node.nodeValue !== replaced) node.nodeValue = replaced;
          }
        }

        const tailItems = pendingTailNodes.get(rawKey);
        pendingTailNodes.delete(rawKey);
        if (tailItems && tr && tr !== rawKey) {
          for (const item of tailItems) {
            if (!item.node.isConnected) continue;
            const localizedFull = fillTpl(item.tpl, { 0: tr });
            if (!localizedFull) continue;
            const rec = textOrigMap.get(item.node);
            const orig = rec ? rec.original : item.rawFull;
            const nextVal = orig.replace(orig.trim(), () => localizedFull);
            textOrigMap.set(item.node, { original: orig, translated: nextVal, buildId: targetBuild });
            if (item.node.nodeValue !== nextVal) item.node.nodeValue = nextVal;
          }
        }
      }

      if (pendingAsyncNodes.size > 0 || pendingTailNodes.size > 0) {
        scheduleAsyncTranslationFlush();
      }
    }, 140);
  }

  function queueTailTranslation(node, rawFull, tpl, englishTail) {
    if (!autoTranslateThinking || currentLocale === 'en' || !isEnglishSentenceCandidate(englishTail)) return null;
    const cacheKey = `${currentLocale}::${englishTail}`;
    const cached = dynamicTranslatedCache.get(cacheKey);
    if (cached) return fillTpl(tpl, { 0: cached });
    let bucket = pendingTailNodes.get(englishTail);
    if (!bucket) { bucket = new Set(); pendingTailNodes.set(englishTail, bucket); }
    bucket.add({ node, tpl, rawFull });
    scheduleAsyncTranslationFlush();
    return null;
  }

  function queueThinkingTranslation(node, trimmed) {
    if (!autoTranslateThinking || currentLocale === 'en' || !isEnglishSentenceCandidate(trimmed)) return null;
    const cacheKey = `${currentLocale}::${trimmed}`;
    const cached = dynamicTranslatedCache.get(cacheKey);
    if (cached) return cached;
    let bucket = pendingAsyncNodes.get(trimmed);
    if (!bucket) { bucket = new Set(); pendingAsyncNodes.set(trimmed, bucket); }
    bucket.add(node);
    scheduleAsyncTranslationFlush();
    return null;
  }

  function lookupDynamicCached(trimmed) {
    if (dynamicPatternCache.has(trimmed)) return dynamicPatternCache.get(trimmed);
    const res = translateDynamicPattern(trimmed, activePatterns, activeDict, currentLocale);
    if (dynamicPatternCache.size >= 4096) {
      const oldest = dynamicPatternCache.keys().next().value;
      if (oldest !== undefined) dynamicPatternCache.delete(oldest);
    }
    dynamicPatternCache.set(trimmed, res);
    return res;
  }

  function translateRawString(raw, contextEl, textNode = null) {
    if (!raw || currentLocale === 'en') return null;
    const trimmed = raw.trim();
    if (!trimmed || KEEP_UNTRANSLATED_EXACT.has(trimmed) || activeExemptions.has(trimmed)) return null;
    if (contextEl && typeof contextEl.closest === 'function') {
      if (MENU_ONLY_LABELS.has(trimmed) && !contextEl.closest(MENU_SCOPE_SEL)) return null;
      if (CONTROL_ONLY_LABELS.has(trimmed) && !contextEl.closest(CONTROL_SCOPE_SEL)) return null;
      if (!/\s/.test(trimmed) && contextEl.closest(PROTECTED_ENTITY_NAME_SEL)) return null;
    }

    // If inside an expanded Thinking summary block, translate English reasoning paragraphs
    if (textNode && autoTranslateThinking && contextEl && isInsideThinkingBlock(contextEl) && !contextEl.closest('button')) {
      const thinkHit = queueThinkingTranslation(textNode, trimmed);
      if (thinkHit) return raw.replace(trimmed, () => thinkHit);
    }

    let baseLookup = activeDict[trimmed];
    if (typeof baseLookup !== 'string' && trimmed.includes('’')) baseLookup = activeDict[trimmed.replace(/’/g, "'")];
    if (typeof baseLookup !== 'string' && trimmed.includes(' ') && trimmed.length >= 4 && trimmed.length <= 80) {
      baseLookup = lowerMultiWordDict[trimmed.toLowerCase()];
    }
    let hit = resolveContextOverride(trimmed, contextEl, baseLookup, activeCtxOverrides);
    if (typeof hit !== 'string' && trimmed.endsWith('.')) {
      const withoutDot = trimmed.slice(0, -1);
      const base = activeDict[withoutDot] || (withoutDot.includes(' ') ? lowerMultiWordDict[withoutDot.toLowerCase()] : undefined);
      if (typeof base === 'string') {
        const dotChar = currentLocale.startsWith('zh') || currentLocale === 'ja' ? '。' : '.';
        hit = base.endsWith(dotChar) ? base : `${base}${dotChar}`;
      }
    }
    if (typeof hit === 'string') {
      if (hit === '') return '';
      if (/^[,，。、;:]/.test(hit)) return raw.trimStart().replace(trimmed, () => hit);
      if (contextEl && contextEl.childElementCount > 0 && /^(?:zh|ja|ko)/.test(currentLocale)) return hit;
      const keepInlineSpace = Boolean(contextEl && contextEl.childElementCount > 0 && !/^(?:zh|ja|ko)/.test(currentLocale));
      if (!keepInlineSpace && RE_LOCALIZED_SCRIPT.test(hit) && RE_PURE_ASCII_WORDS.test(raw)) return hit;
      return raw.replace(trimmed, () => hit);
    }

    if (!RE_ALPHA.test(trimmed)) return null;

    // Check verb + English toolSummary tail (e.g. "Executed scan langpack, plugins, runtime, and UI upgrade")
    if (textNode && activePatterns && autoTranslateThinking) {
      const tailRules = [
        [/^Executed\s+(.+)$/, activePatterns.executedTask],
        [/^Executing\s+(.+)$/, activePatterns.executingTask],
        [/^Failed to execute\s+(.+)$/i, activePatterns.failedExecTask],
        [/^Running\s+(.+)$/, activePatterns.runningTask],
        [/^Analyzing\s+(.+)$/, activePatterns.analyzingTask],
        [/^Inspecting\s+(.+)$/, activePatterns.inspectingTask],
        [/^Exploring\s+(.+)$/, activePatterns.exploringTask],
        [/^Searching\s+(.+)$/, activePatterns.searchingTask],
        [/^Checking\s+(.+)$/, activePatterns.checkingTask],
        [/^Planning\s+(.+)$/, activePatterns.planningTask]
      ];
      for (const [re, tpl] of tailRules) {
        if (!tpl) continue;
        const tm = trimmed.match(re);
        if (tm && !/^for\s+\d/i.test(tm[1])) {
          const tail = tm[1].trim();
          const asyncFull = queueTailTranslation(textNode, raw, tpl, tail);
          if (asyncFull) return raw.replace(trimmed, () => asyncFull);
        }
      }
    }

    const dyn = lookupDynamicCached(trimmed);
    if (typeof dyn === 'string') return raw.replace(trimmed, () => dyn);
    return null;
  }

  function processTextNode(node) {
    const cur = node.nodeValue;
    if (!cur) return;
    const rec = textOrigMap.get(node);
    if (rec && rec.translated === cur && rec.buildId === buildId) return;
    const sourceRaw = rec && rec.translated === cur ? rec.original : cur;
    const next = translateRawString(sourceRaw, node.parentElement, node);
    if (typeof next === 'string') {
      textOrigMap.set(node, { original: sourceRaw, translated: next, buildId });
      if (node.nodeValue !== next) node.nodeValue = next;
    } else if (rec) {
      if (rec.translated === cur) node.nodeValue = sourceRaw;
      textOrigMap.delete(node);
    }
  }

  function processElementAttributes(el) {
    if (!el || el.nodeType !== 1) return;
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.closest(SKIP_FORM_PARENT_SEL)) return;
    for (const attr of ['title', 'placeholder', 'aria-label']) {
      const cur = el.getAttribute(attr);
      if (!cur) continue;
      if (attr === 'aria-label' && PROTECTED_ARIA_LABELS.has(cur.trim())) continue;
      const origKey = `data-agi18n-orig-${attr}`;
      const lastKey = `data-agi18n-last-${attr}`;
      const verProp = `__amd_lp_ver_${attr}`;
      const savedOrig = el.getAttribute(origKey);
      const savedLast = el.getAttribute(lastKey);
      if (savedOrig !== null && savedLast === cur && el[verProp] === buildId) continue;
      const sourceVal = savedOrig !== null && savedLast === cur ? savedOrig : cur;
      const nextVal = translateRawString(sourceVal, el, null);
      if (typeof nextVal === 'string') {
        el.setAttribute(origKey, sourceVal);
        el.setAttribute(lastKey, nextVal);
        el[verProp] = buildId;
        if (cur !== nextVal) el.setAttribute(attr, nextVal);
      } else if (savedOrig !== null) {
        if (savedLast === cur) el.setAttribute(attr, savedOrig);
        el.removeAttribute(origKey);
        el.removeAttribute(lastKey);
        el[verProp] = buildId;
      }
    }
  }

  function restoreElementAttrs(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return;
    for (const attr of ['title', 'placeholder', 'aria-label']) {
      const origKey = `data-agi18n-orig-${attr}`;
      const lastKey = `data-agi18n-last-${attr}`;
      const origVal = el.getAttribute(origKey);
      if (origVal !== null) {
        if (el.getAttribute(attr) === el.getAttribute(lastKey)) el.setAttribute(attr, origVal);
        el.removeAttribute(origKey);
        el.removeAttribute(lastKey);
      }
    }
  }

  function restoreDom(root = document.body) {
    if (!root) return;
    if (root.nodeType === 3) {
      const saved = textOrigMap.get(root);
      if (saved) {
        if (root.nodeValue === saved.translated) root.nodeValue = saved.original;
        textOrigMap.delete(root);
      }
      return;
    }
    if (root.nodeType === 1) restoreElementAttrs(root);
    const docRef = root.ownerDocument || document;
    const walker = docRef.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const tn = walker.currentNode;
      const saved = textOrigMap.get(tn);
      if (saved) {
        if (tn.nodeValue === saved.translated) tn.nodeValue = saved.original;
        textOrigMap.delete(tn);
      }
    }
    const attrTargets = root.querySelectorAll?.('[data-agi18n-orig-title], [data-agi18n-orig-placeholder], [data-agi18n-orig-aria-label]') || [];
    for (const el of attrTargets) restoreElementAttrs(el);
  }

  function isMultiTextLeaf(el) {
    if (!el || el.nodeType !== 1 || el.childElementCount !== 0) return false;
    const nodes = el.childNodes;
    if (!nodes || nodes.length < 2 || nodes.length > 6) return false;
    for (let i = 0; i < nodes.length; i++) if (nodes[i].nodeType !== 3) return false;
    return true;
  }

  function processMultiTextLeaf(el) {
    const nodes = el.childNodes;
    const len = nodes.length;
    let allCurrent = true;
    for (let i = 0; i < len; i++) {
      const rec = textOrigMap.get(nodes[i]);
      if (!rec || !rec.coalesced || rec.buildId !== buildId || rec.translated !== nodes[i].nodeValue) {
        allCurrent = false;
        break;
      }
    }
    if (allCurrent) return true;
    const parts = new Array(len);
    for (let i = 0; i < len; i++) {
      const tn = nodes[i];
      const rec = textOrigMap.get(tn);
      parts[i] = rec && rec.translated === tn.nodeValue ? rec.original : tn.nodeValue || '';
    }
    const combinedNext = translateRawString(parts.join(''), el, nodes[0]);
    if (typeof combinedNext === 'string') {
      for (let i = 0; i < len; i++) {
        const tn = nodes[i];
        const targetVal = i === 0 ? combinedNext : '';
        textOrigMap.set(tn, { original: parts[i], translated: targetVal, buildId, coalesced: true });
        if (tn.nodeValue !== targetVal) tn.nodeValue = targetVal;
      }
      return true;
    }
    for (let i = 0; i < len; i++) {
      const tn = nodes[i];
      const rec = textOrigMap.get(tn);
      if (rec && rec.coalesced) {
        if (rec.translated === tn.nodeValue) tn.nodeValue = parts[i];
        textOrigMap.delete(tn);
      }
    }
    return false;
  }

  function walkAndLocalize(root) {
    if (!root || currentLocale === 'en') return;
    if (root.nodeType === 3) {
      const parent = root.parentElement;
      if (parent) {
        if (isSkippedElement(parent)) {
          if (textOrigMap.has(root)) restoreDom(root);
        } else {
          if (isMultiTextLeaf(parent) && processMultiTextLeaf(parent)) return;
          processTextNode(root);
        }
      }
      return;
    }
    if (root.nodeType !== 1) return;
    if (isSkippedElement(root)) {
      if (root.tagName === 'INPUT' || root.tagName === 'TEXTAREA') processElementAttributes(root);
      else restoreDom(root);
      return;
    }
    processElementAttributes(root);
    if (isMultiTextLeaf(root) && processMultiTextLeaf(root)) return;

    const docRef = root.ownerDocument || document;
    const walker = docRef.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (isSkippedElement(node)) {
            if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') processElementAttributes(node);
            else restoreDom(node);
            return NodeFilter.FILTER_REJECT;
          }
          processElementAttributes(node);
          if (isMultiTextLeaf(node) && processMultiTextLeaf(node)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) processTextNode(walker.currentNode);
  }

  function readOriginalText(el) {
    if (!el) return '';
    let out = '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const tn = walker.currentNode;
      const saved = textOrigMap.get(tn);
      out += saved ? saved.original : tn.nodeValue || '';
    }
    return out.trim();
  }

  function closePopover() {
    document.getElementById('amd-langpack-popover')?.remove();
    const btn = document.getElementById('amd-langpack-trigger');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function findAppearanceCard() {
    const cards = Array.from(document.querySelectorAll('.agy-card'));
    for (const card of cards) {
      const sec = card.closest('.space-y-2');
      const h3 = sec?.querySelector('h3');
      if (h3 && readOriginalText(h3) === 'Appearance') return card;
    }
    for (const card of cards) {
      if (card.querySelector('[id^="theme-preset-label-"]')) return card;
      const titles = Array.from(card.querySelectorAll(':scope > div span:first-child')).map(readOriginalText);
      if (titles.includes('Theme') && (titles.includes('Font') || titles.includes('Font size') || titles.includes('Font Size'))) return card;
    }
    return null;
  }

  function makeSwitchRow(id, titleText, descText, checked, onToggle) {
    let row = document.getElementById(id);
    if (!row) {
      row = document.createElement('div');
      row.id = id;
      row.setAttribute('data-agi18n-ignore', 'true');
      row.className = 'py-2 px-3 w-full bg-transparent flex justify-between gap-4 items-center';
    }
    if (row.getAttribute('data-rendered-build') === buildId) return row;
    row.setAttribute('data-rendered-build', buildId);
    row.innerHTML = '';

    const left = document.createElement('div');
    left.className = 'flex-1 flex flex-col gap-0.5';
    const tSpan = document.createElement('span');
    tSpan.textContent = titleText;
    const dSpan = document.createElement('span');
    dSpan.className = 'text-sm text-muted-foreground whitespace-pre-wrap';
    dSpan.textContent = descText;
    left.append(tSpan, dSpan);

    const right = document.createElement('div');
    right.className = 'shrink-0 flex items-center';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(checked));
    Object.assign(btn.style, {
      width: '38px', height: '21px', borderRadius: '999px',
      border: '1px solid rgba(128,128,128,0.32)',
      background: checked ? '#3b82f6' : 'rgba(128,128,128,0.28)',
      position: 'relative', cursor: 'pointer', padding: '0', transition: 'background 0.16s ease'
    });
    const knob = document.createElement('span');
    Object.assign(knob.style, {
      position: 'absolute', top: '2px', left: checked ? '19px' : '2px',
      width: '15px', height: '15px', borderRadius: '50%',
      background: '#ffffff', transition: 'left 0.16s ease', boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
    });
    btn.appendChild(knob);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onToggle(!checked);
    });
    right.appendChild(btn);
    row.append(left, right);
    return row;
  }

  function ensureAppearanceRows() {
    const card = findAppearanceCard();
    if (!card) {
      closePopover();
      return;
    }
    const isVietnameseOn = currentLocale !== 'en';
    const uiCopy = isVietnameseOn ? LANG_UI_LABELS.vi : LANG_UI_LABELS.en;
    void LOCALE_OPTIONS;

    const langRow = makeSwitchRow('amd-langpack-row', uiCopy.title, uiCopy.desc, isVietnameseOn, (nextEnabled) => {
      const nextLocale = nextEnabled ? 'vi' : 'en';
      plugin.storage.set('locale', nextLocale);
      void BetterGravity.langpack.syncAiRule(nextLocale, nextEnabled ? syncAiOutputLang : false);
    });
    if (langRow.parentElement !== card || card.firstChild !== langRow) {
      card.insertBefore(langRow, card.firstChild);
    }

    const aiRow = makeSwitchRow('amd-langpack-ai-row', uiCopy.aiTitle, uiCopy.aiDesc, syncAiOutputLang, (nextVal) => {
      plugin.storage.set('syncAiOutputLang', nextVal);
      void BetterGravity.langpack.syncAiRule(currentLocale, nextVal);
    });
    if (aiRow.parentElement !== card || langRow.nextSibling !== aiRow) {
      card.insertBefore(aiRow, langRow.nextSibling);
    }

    const thinkRow = makeSwitchRow('amd-langpack-think-row', uiCopy.thinkTitle, uiCopy.thinkDesc, autoTranslateThinking, (nextVal) => {
      plugin.storage.set('autoTranslateThinking', nextVal);
    });
    if (thinkRow.parentElement !== card || aiRow.nextSibling !== thinkRow) {
      card.insertBefore(thinkRow, aiRow.nextSibling);
    }
  }

  // Native context menu localization (zero idle overhead — armed briefly on right-click/button press)
  function isNativeMenuDescriptorEntry(item) {
    if (!item || typeof item !== 'object' || item.constructor !== Object) return false;
    if (item.type === 'separator') return true;
    if ('$$typeof' in item || !hasOwn.call(item, 'accelerator')) return false;
    if (typeof item.label !== 'string' && item.label !== undefined) return false;
    return (
      (hasOwn.call(item, 'checked') && hasOwn.call(item, 'disabled') && !('onClick' in item)) ||
      (hasOwn.call(item, 'click') && hasOwn.call(item, 'enabled') && typeof item.click === 'function')
    );
  }

  function localizeNativeMenuArray(arr, seen) {
    if (!Array.isArray(arr) || arr.length === 0 || arr.length > 80 || seen.has(arr)) return arr;
    let probe = null;
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (!c || typeof c !== 'object' || c.constructor !== Object) return arr;
      if (c.type === 'separator') continue;
      probe = c;
      break;
    }
    if (!probe || !isNativeMenuDescriptorEntry(probe)) return arr;
    seen.add(arr);
    for (let i = 0; i < arr.length; i++) {
      const entry = arr[i];
      if (!entry || !isNativeMenuDescriptorEntry(entry)) continue;
      if (Array.isArray(entry.submenu) && entry.submenu.length > 0) localizeNativeMenuArray(entry.submenu, seen);
      if (typeof entry.label === 'string' && entry.label) {
        const id = entry.id ? String(entry.id) : '';
        if (id && SKIP_NATIVE_MENU_ID_RE.test(id)) continue;
        const next = translateRawString(entry.label, null, null);
        if (typeof next === 'string' && next) entry.label = next;
      }
    }
    return arr;
  }

  const seenMenuArrays = new WeakSet();
  const patchedArrayMap = function map(cb, thisArg) {
    const res = origArrayMap.call(this, cb, thisArg);
    if (currentLocale === 'en' || !Array.isArray(res) || res.length === 0 || res.length > 80) return res;
    return localizeNativeMenuArray(res, seenMenuArrays);
  };

  function disarmNativeMenuHook() {
    if (menuHookTimer) { clearTimeout(menuHookTimer); menuHookTimer = 0; }
    if (menuHookActive) {
      menuHookActive = false;
      if (Array.prototype.map === patchedArrayMap) {
        Object.defineProperty(Array.prototype, 'map', { value: origArrayMap, writable: true, configurable: true, enumerable: false });
      }
    }
  }

  function armNativeMenuHook() {
    if (currentLocale === 'en' || !hasNativeContextMenu) return;
    if (!menuHookActive) {
      menuHookActive = true;
      Object.defineProperty(Array.prototype, 'map', { value: patchedArrayMap, writable: true, configurable: true, enumerable: false });
    }
    if (menuHookTimer) clearTimeout(menuHookTimer);
    menuHookTimer = setTimeout(disarmNativeMenuHook, 160);
  }

  function flushDirtyQueue() {
    rafId = 0;
    ensureAppearanceRows();
    if (currentLocale === 'en' || dirtyNodes.size === 0) {
      dirtyNodes.clear();
      return;
    }
    if (dirtyNodes.size > 240) {
      dirtyNodes.clear();
      if (!document.hidden && document.body) walkAndLocalize(document.body);
      return;
    }
    const snapshot = Array.from(dirtyNodes);
    dirtyNodes.clear();
    for (const n of snapshot) if (n && n.isConnected) walkAndLocalize(n);
  }

  function scheduleFlush() {
    if (disposed) return;
    if (document.hidden) {
      if (!timerId) timerId = setTimeout(() => { timerId = 0; flushDirtyQueue(); }, 300);
      return;
    }
    if (!rafId) rafId = requestAnimationFrame(flushDirtyQueue);
    if (!timerId) timerId = setTimeout(() => { timerId = 0; flushDirtyQueue(); }, 90);
  }

  async function applyLocaleConfig() {
    if (disposed) return;
    const reqLocale = normalizeStoredLocale(plugin.storage.get('locale', 'vi'));
    const reqSyncAi = plugin.storage.get('syncAiOutputLang', reqLocale !== 'en') !== false;
    const reqAutoThink = plugin.storage.get('autoTranslateThinking', true) !== false;

    currentLocale = reqLocale;
    syncAiOutputLang = reqSyncAi;
    autoTranslateThinking = reqAutoThink;
    buildCounter += 1;
    buildId = `amd-lp-${buildCounter}-${reqLocale}-${reqSyncAi ? 1 : 0}-${reqAutoThink ? 1 : 0}`;
    dynamicPatternCache = new Map();
    skipCache = new WeakMap();
    pendingAsyncNodes.clear();
    pendingTailNodes.clear();
    publishLocaleSignal();

    if (reqLocale === 'en') {
      activeDict = Object.create(null);
      lowerMultiWordDict = Object.create(null);
      activeExemptions = new Set();
      activePatterns = null;
      activeCtxOverrides = {};
      if (document.body) restoreDom(document.body);
      ensureAppearanceRows();
      return;
    }

    const pack = await BetterGravity.langpack.readLocale(reqLocale).catch(() => null);
    if (disposed || currentLocale !== reqLocale) return;

    activeDict = Object.assign(Object.create(null), (pack && pack.dict) || {});
    lowerMultiWordDict = Object.create(null);
    for (const [dk, dv] of Object.entries(activeDict)) {
      if (dk.includes(' ') && dk.length >= 4 && dk.length <= 80 && /^[A-Za-z][A-Za-z0-9\s/-]*$/.test(dk)) {
        const lk = dk.toLowerCase();
        if (lowerMultiWordDict[lk] === undefined) lowerMultiWordDict[lk] = dv;
      }
    }
    activeExemptions = new Set(Array.isArray(pack?.exemptions) ? pack.exemptions : []);
    activePatterns = (pack && pack.patterns) || null;
    activeCtxOverrides = (pack && pack.contextOverrides) || {};

    if (document.body) {
      restoreDom(document.body);
      walkAndLocalize(document.body);
    }
    ensureAppearanceRows();
  }

  // Expose zero-overhead shared localizer for same-origin embedded panes (e.g. Teamwork 3-Pane)
  window.__AMD_LANGPACK_LOCALIZE__ = (rootNode) => {
    if (disposed || currentLocale === 'en' || !rootNode) return;
    try {
      walkAndLocalize(rootNode);
    } catch {}
  };

  function mount() {
    if (disposed) return;
    if (hasNativeContextMenu) {
      nativeMenuTrigger = (ev) => {
        if (ev.type === 'contextmenu' || ev.button === 2) { armNativeMenuHook(); return; }
        const t = ev.target?.nodeType === 1 ? ev.target : ev.target?.parentElement;
        if (t?.closest?.('button, [role="button"], [aria-haspopup], a[href]')) armNativeMenuHook();
      };
      nativeMenuKey = (ev) => {
        if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) armNativeMenuHook();
      };
      window.addEventListener('contextmenu', nativeMenuTrigger, true);
      window.addEventListener('mousedown', nativeMenuTrigger, true);
      window.addEventListener('click', nativeMenuTrigger, true);
      window.addEventListener('keydown', nativeMenuKey, true);
    }

    outsideClickHandler = (ev) => {
      const t = ev.target?.nodeType === 1 ? ev.target : ev.target?.parentElement;
      const pop = document.getElementById('amd-langpack-popover');
      const trig = document.getElementById('amd-langpack-trigger');
      if (pop && (!t || (!pop.contains(t) && (!trig || !trig.contains(t))))) closePopover();
      if (t?.closest?.('button, [role="tab"], [role="button"]')) {
        requestAnimationFrame(ensureAppearanceRows);
      }
    };
    document.addEventListener('click', outsideClickHandler, true);

    observer = new MutationObserver((mutations) => {
      if (disposed) return;
      let sawEl = false;
      for (const m of mutations) {
        if (m.type === 'characterData') {
          if (currentLocale !== 'en') dirtyNodes.add(m.target);
        } else if (m.type === 'attributes') {
          if (m.attributeName === 'contenteditable' || m.attributeName === 'data-agi18n-ignore') {
            skipCache = new WeakMap();
            if (currentLocale !== 'en' && m.target) dirtyNodes.add(m.target);
          } else if (currentLocale !== 'en') {
            processElementAttributes(m.target);
          }
        } else if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            if (added.nodeType === 1) sawEl = true;
            if (currentLocale !== 'en' && (added.nodeType === 1 || added.nodeType === 3)) dirtyNodes.add(added);
          }
        }
      }
      if (dirtyNodes.size > 0 || sawEl) scheduleFlush();
    });
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['title', 'placeholder', 'aria-label', 'contenteditable', 'data-agi18n-ignore']
    });

    void applyLocaleConfig();
  }

  const unsubStorage = plugin.storage.onChange?.((key) => {
    if (key === 'locale' || key === 'syncAiOutputLang' || key === 'autoTranslateThinking') {
      void applyLocaleConfig();
    }
  });

  plugin.onDispose(() => {
    disposed = true;
    unsubStorage?.();
    disarmNativeMenuHook();
    if (nativeMenuTrigger) {
      window.removeEventListener('contextmenu', nativeMenuTrigger, true);
      window.removeEventListener('mousedown', nativeMenuTrigger, true);
      window.removeEventListener('click', nativeMenuTrigger, true);
    }
    if (nativeMenuKey) window.removeEventListener('keydown', nativeMenuKey, true);
    if (outsideClickHandler) document.removeEventListener('click', outsideClickHandler, true);
    observer?.disconnect();
    if (rafId) cancelAnimationFrame(rafId);
    if (timerId) clearTimeout(timerId);
    if (asyncTranslateTimer) clearTimeout(asyncTranslateTimer);
    closePopover();
    document.getElementById('amd-langpack-row')?.remove();
    document.getElementById('amd-langpack-ai-row')?.remove();
    document.getElementById('amd-langpack-think-row')?.remove();
    if (document.body) restoreDom(document.body);
    window.__AMD_LANGPACK_LOCALE__ = 'en';
    window.__AMD_LANGPACK_ENABLED__ = false;
    try { delete window.__AMD_LANGPACK_LOCALIZE__; } catch {}
    try {
      window.dispatchEvent(new CustomEvent('amd-langpack-changed', { detail: { locale: 'en', enabled: false } }));
    } catch {}
  });

  if (document.body) mount();
  else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();

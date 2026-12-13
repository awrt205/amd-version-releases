import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Gauge,
  Image as ImageIcon,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { QwenIcon } from '../components/icons/QwenIcon';
import { ManualHelpIconButton } from '../components/ManualHelpIconButton';
import { PlatformGroupSwitcher } from '../components/platform/PlatformGroupSwitcher';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import { qwenService } from '../services/qwenService';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../utils/mainWindowContentVisibility';
import {
  findGroupByPlatform,
  resolveGroupChildName,
  usePlatformLayoutStore,
} from '../stores/usePlatformLayoutStore';
import type { PlatformId } from '../types/platform';
import type {
  QwenConfig,
  QwenConversation,
  QwenDashboardState,
  QwenEffort,
  QwenHardwareInfo,
  QwenLlamaEnginesOverview,
  QwenLlamaInstallStatus,
  QwenLocalModelsOverview,
  QwenMemoryDrawer,
  QwenMessage,
  QwenModelDownloadStatus,
} from '../types/qwen';
import { getPlatformLabel } from '../utils/platformMeta';
import { useToastState } from '../hooks/useToastState';
import './QwenPage.css';

type QwenTabKey = 'chat' | 'memory' | 'skills' | 'bench' | 'settings';
type MemoryFilterKey = 'ho-so' | 'du-an' | 'viec-hen' | 'cho' | 'sap-quen';

interface PendingAttachment {
  id: string;
  kind: 'image' | 'text';
  name: string;
  dataUrl?: string;
  content?: string;
}

const EFFORT_OPTIONS: Array<{ value: QwenEffort; label: string; hint: string }> = [
  { value: 'off', label: 'Low', hint: 'Trả lời ngay, không suy nghĩ dài' },
  { value: 'low', label: 'Medium', hint: 'Suy nghĩ nhanh gọn' },
  { value: 'high', label: 'High', hint: 'Suy nghĩ sâu cho bài khó' },
  { value: 'xhigh', label: 'Ultra', hint: 'Suy nghĩ tối đa' },
];

const QUICK_SUGGESTIONS = [
  {
    title: 'Tóm tắt & lập kế hoạch công việc',
    prompt: 'Giúp mình lập bảng kế hoạch công việc trong tuần này gồm mục tiêu, ưu tiên và mốc thời gian.',
  },
  {
    title: 'Viết mã & tối ưu thuật toán',
    prompt: 'Phân tích cách tối ưu hiệu năng React + Rust Tauri để giảm thời gian phản hồi giao diện.',
  },
  {
    title: 'Soạn email / tài liệu chuyên nghiệp',
    prompt: 'Giúp mình viết một email chuyên nghiệp bằng tiếng Việt để báo cáo tiến độ dự án cho khách hàng.',
  },
  {
    title: 'Ghi nhớ sở thích cá nhân lâu dài',
    prompt: 'Hãy nhớ giúp mình rằng từ giờ mình thích các câu trả lời ngắn gọn, trình bày dạng gạch đầu dòng và có ví dụ thực tế.',
  },
];

function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatTimeShort(tsSecs: number): string {
  if (!tsSecs) return '';
  try {
    return new Date(tsSecs * 1000).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return '';
  }
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code key={idx} className="qwen-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function QwenMarkdown({
  content,
  onCopyCode,
}: {
  content: string;
  onCopyCode: (code: string) => void;
}) {
  const blocks = useMemo(() => {
    const out: Array<{ type: 'code'; lang: string; code: string } | { type: 'text'; text: string }> = [];
    const normalized = content.replace(/\r\n/g, '\n');
    const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(normalized)) !== null) {
      if (match.index > last) {
        out.push({ type: 'text', text: normalized.slice(last, match.index) });
      }
      out.push({ type: 'code', lang: match[1] || 'text', code: match[2].replace(/\n$/, '') });
      last = regex.lastIndex;
    }
    if (last < normalized.length) {
      out.push({ type: 'text', text: normalized.slice(last) });
    }
    return out;
  }, [content]);

  return (
    <div className="qwen-md">
      {blocks.map((block, bIdx) => {
        if (block.type === 'code') {
          return (
            <div key={bIdx} className="qwen-code-block">
              <div className="qwen-code-head">
                <span>{block.lang}</span>
                <button
                  type="button"
                  className="qwen-meta-btn"
                  onClick={() => onCopyCode(block.code)}
                >
                  <Copy size={12} /> Sao chép
                </button>
              </div>
              <pre>
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }

        const lines = block.text.split('\n');
        const nodes: ReactNode[] = [];
        let i = 0;
        while (i < lines.length) {
          const line = lines[i].trimEnd();
          const trimmed = line.trim();
          if (!trimmed) {
            i += 1;
            continue;
          }
          // Markdown table
          if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim())) {
            const parseRow = (r: string) =>
              r
                .trim()
                .replace(/^\|/, '')
                .replace(/\|$/, '')
                .split('|')
                .map((cell) => cell.trim());
            const headers = parseRow(trimmed);
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
              rows.push(parseRow(lines[i]));
              i += 1;
            }
            nodes.push(
              <table key={`tbl-${i}`}>
                <thead>
                  <tr>
                    {headers.map((h, hIdx) => (
                      <th key={hIdx}>{renderInlineMarkdown(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, rIdx) => (
                    <tr key={rIdx}>
                      {headers.map((_, cIdx) => (
                        <td key={cIdx}>{renderInlineMarkdown(r[cIdx] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>,
            );
            continue;
          }
          if (trimmed.startsWith('### ')) {
            nodes.push(<h4 key={`h-${i}`}>{renderInlineMarkdown(trimmed.slice(4))}</h4>);
            i += 1;
            continue;
          }
          if (trimmed.startsWith('## ')) {
            nodes.push(<h3 key={`h-${i}`}>{renderInlineMarkdown(trimmed.slice(3))}</h3>);
            i += 1;
            continue;
          }
          if (trimmed.startsWith('# ')) {
            nodes.push(<h2 key={`h-${i}`}>{renderInlineMarkdown(trimmed.slice(2))}</h2>);
            i += 1;
            continue;
          }
          if (/^[-*]\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
              items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
              i += 1;
            }
            nodes.push(
              <ul key={`ul-${i}`}>
                {items.map((it, idx) => (
                  <li key={idx}>{renderInlineMarkdown(it)}</li>
                ))}
              </ul>,
            );
            continue;
          }
          if (/^\d+\.\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
              items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
              i += 1;
            }
            nodes.push(
              <ol key={`ol-${i}`}>
                {items.map((it, idx) => (
                  <li key={idx}>{renderInlineMarkdown(it)}</li>
                ))}
              </ol>,
            );
            continue;
          }
          nodes.push(<p key={`p-${i}`}>{renderInlineMarkdown(trimmed)}</p>);
          i += 1;
        }
        return <div key={bIdx}>{nodes}</div>;
      })}
    </div>
  );
}

export interface QwenPageProps {
  isActive?: boolean;
}

export function QwenPage({ isActive = true }: QwenPageProps) {
  const { t } = useTranslation();
  const { platformGroups } = usePlatformLayoutStore();
  const preloadedDashboard = useAppPreloadStore(
    (s) => s.qwenDashboard as QwenDashboardState | null,
  );
  const setPreloadedDashboard = useAppPreloadStore((s) => s.setQwenDashboard);

  const [activeTab, setActiveTab] = useState<QwenTabKey>('chat');
  const [dashboard, setDashboardLocal] = useState<QwenDashboardState | null>(preloadedDashboard);
  const setDashboard = useCallback(
    (next: QwenDashboardState) => {
      setDashboardLocal(next);
      setPreloadedDashboard(next);
    },
    [setPreloadedDashboard],
  );
  const [notice, setNotice] = useToastState<{ text: string; tone: 'success' | 'error' } | null>(null, 'success');
  useEffect(() => {
    if (!notice || notice.tone !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [busyServer, setBusyServer] = useState(false);

  // Chat states
  const [terminalMode, setTerminalMode] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredConvs, setFilteredConvs] = useState<QwenConversation[] | null>(null);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<QwenMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [effort, setEffort] = useState<QwenEffort>(
    () => (preloadedDashboard?.config?.defaultEffort as QwenEffort) || 'low',
  );
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamContent, setStreamContent] = useState('');
  const [streamReasoning, setStreamReasoning] = useState('');
  const [liveSpeed, setLiveSpeed] = useState<number | null>(null);
  const [lastMemoriesUsed, setLastMemoriesUsed] = useState<string[]>([]);
  const [estCtxTokens, setEstCtxTokens] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [compacting, setCompacting] = useState(false);

  // Project modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projFolder, setProjFolder] = useState('');
  const [projInstr, setProjInstr] = useState('');

  // Memory states
  const [memTab, setMemTab] = useState<MemoryFilterKey>('ho-so');
  const [memInput, setMemInput] = useState('');
  const [memDue, setMemDue] = useState('');
  const [memFilter, setMemFilter] = useState('');

  // Skills states
  const [skillFormOpen, setSkillFormOpen] = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillSteps, setSkillSteps] = useState('');

  // Benchmark & hardware states
  const [hwInfo, setHwInfo] = useState<QwenHardwareInfo | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);

  // Settings draft
  const [cfgDraft, setCfgDraft] = useState<QwenConfig | null>(
    () => preloadedDashboard?.config ?? null,
  );
  const [savingCfg, setSavingCfg] = useState(false);

  // Llama.cpp engine manager & local GGUF model states
  const [llamaEngines, setLlamaEngines] = useState<QwenLlamaEnginesOverview | null>(null);
  const [llamaInstallStatus, setLlamaInstallStatus] = useState<QwenLlamaInstallStatus | null>(null);
  const [llamaActionBusy, setLlamaActionBusy] = useState<string | null>(null);
  const [localModels, setLocalModels] = useState<QwenLocalModelsOverview | null>(null);
  const [modelDownloadStatus, setModelDownloadStatus] = useState<QwenModelDownloadStatus | null>(null);
  const [modelDownloadBusy, setModelDownloadBusy] = useState<string | null>(null);
  const [showCustomLlamaDir, setShowCustomLlamaDir] = useState<boolean>(false);
  const [showCustomModelInput, setShowCustomModelInput] = useState<boolean>(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeStreamIdRef = useRef<string | null>(null);

  const currentPlatformId: PlatformId = 'qwen';
  const currentGroup = useMemo(
    () => findGroupByPlatform(platformGroups, currentPlatformId),
    [platformGroups],
  );
  const switchablePlatforms = currentGroup ? currentGroup.platformIds : [currentPlatformId];
  const currentPlatformLabel = getPlatformLabel(currentPlatformId, t);
  const currentDisplayName = useMemo(
    () =>
      currentGroup
        ? resolveGroupChildName(currentGroup, currentPlatformId, currentPlatformLabel)
        : currentPlatformLabel,
    [currentGroup, currentPlatformLabel],
  );
  const switchOptions = useMemo(
    () =>
      switchablePlatforms.map((platformId) => ({
        platformId,
        label: currentGroup
          ? resolveGroupChildName(currentGroup, platformId, getPlatformLabel(platformId, t))
          : getPlatformLabel(platformId, t),
      })),
    [switchablePlatforms, currentGroup, t],
  );

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ text, tone });
  }, []);

  // Giữ thông báo ổn định như các mục khác: không tự ẩn, chỉ ẩn khi chuyển tab hoặc chuyển trang
  useEffect(() => {
    setNotice(null);
  }, [activeTab, isActive]);

  const refreshDashboard = useCallback(async () => {
    try {
      const next = await qwenService.getDashboardState();
      setDashboard(next);
      setCfgDraft((prev) => prev ?? next.config);
    } catch (err) {
      notify(String(err), 'error');
    }
  }, [setDashboard, notify]);

  const refreshLlamaEngines = useCallback(async () => {
    try {
      const overview = await qwenService.listLlamaEngines();
      setLlamaEngines(overview);
      setLlamaInstallStatus(overview.installStatus);
      if (overview.activeDir) {
        setCfgDraft((prev) =>
          prev && (!prev.llamaDir.trim() || prev.llamaDir === 'C:\\llama.cpp')
            ? { ...prev, llamaDir: overview.activeDir }
            : prev,
        );
      }
    } catch {
      // Im lặng khi tải danh sách gói nền
    }
  }, []);

  const refreshLocalModels = useCallback(async () => {
    try {
      const overview = await qwenService.listLocalModels();
      setLocalModels(overview);
      setModelDownloadStatus(overview.downloadStatus);
      if (overview.activeModelPath) {
        setCfgDraft((prev) =>
          prev && !prev.modelPath.trim()
            ? {
                ...prev,
                modelPath: overview.activeModelPath,
                mmprojPath: prev.mmprojPath.trim() ? prev.mmprojPath : overview.activeMmprojPath,
              }
            : prev,
        );
      }
    } catch {
      // Im lặng khi quét model cục bộ
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
    void refreshLlamaEngines();
    void refreshLocalModels();
  }, [refreshDashboard, refreshLlamaEngines, refreshLocalModels]);

  useEffect(() => {
    if (activeTab === 'settings') {
      void refreshLlamaEngines();
      void refreshLocalModels();
    }
  }, [activeTab, refreshLlamaEngines, refreshLocalModels]);

  useEffect(() => {
    return qwenService.subscribeLlamaInstallProgress((status) => {
      setLlamaInstallStatus(status);
      if (status.phase === 'completed') {
        if (status.installedDir) {
          setCfgDraft((prev) => (prev ? { ...prev, llamaDir: status.installedDir! } : prev));
        }
        setShowCustomLlamaDir(false);
        void refreshLlamaEngines();
        void refreshLocalModels();
        void refreshDashboard();
      } else if (status.phase === 'cancelled' || status.phase === 'error') {
        void refreshLlamaEngines();
      }
    });
  }, [refreshLlamaEngines, refreshLocalModels, refreshDashboard]);

  useEffect(() => {
    return qwenService.subscribeModelDownloadProgress((status) => {
      setModelDownloadStatus(status);
      if (status.phase === 'completed') {
        if (status.savedPath) {
          setCfgDraft((prev) => (prev ? { ...prev, modelPath: status.savedPath! } : prev));
        }
        setShowCustomModelInput(false);
        void refreshLocalModels();
        void refreshDashboard();
      } else if (status.phase === 'cancelled' || status.phase === 'error') {
        void refreshLocalModels();
      }
    });
  }, [refreshLocalModels, refreshDashboard]);

  const handleDownloadQuickModel = async (presetId: string, label: string) => {
    setModelDownloadBusy(presetId);
    try {
      const result = await qwenService.downloadGgufModel(presetId);
      setModelDownloadStatus(result);
      if (result.phase === 'completed') {
        if (result.savedPath) {
          setCfgDraft((prev) => (prev ? { ...prev, modelPath: result.savedPath! } : prev));
        }
        notify(result.message || `Đã tải xong ${label} và tự động chọn làm model mặc định.`);
        await Promise.all([refreshLocalModels(), refreshDashboard()]);
      } else if (result.phase === 'cancelled') {
        notify(`Đã hủy tải ${label}.`);
      }
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setModelDownloadBusy(null);
    }
  };

  const handleCancelModelDownload = async () => {
    try {
      await qwenService.cancelModelDownload();
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleQuickSelectModelPath = async (modelPath: string, companionMmproj?: string | null) => {
    if (!cfgDraft) return;
    const nextCfg: QwenConfig = {
      ...cfgDraft,
      modelPath,
      mmprojPath: companionMmproj ?? cfgDraft.mmprojPath,
    };
    setCfgDraft(nextCfg);
    try {
      const saved = await qwenService.saveConfig(nextCfg);
      setCfgDraft(saved);
      notify('Đã tự động áp dụng tệp model Qwen (.gguf).');
      await Promise.all([refreshLocalModels(), refreshDashboard()]);
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleInstallLlamaEngine = async (variant: string, label: string) => {
    setLlamaActionBusy(variant);
    try {
      const result = await qwenService.installLlamaServer(variant);
      setLlamaInstallStatus(result);
      if (result.phase === 'completed') {
        if (result.installedDir) {
          setCfgDraft((prev) => (prev ? { ...prev, llamaDir: result.installedDir! } : prev));
        }
        notify(result.message || `Đã cài đặt ${label} thành công.`);
        await Promise.all([refreshLlamaEngines(), refreshDashboard()]);
      } else if (result.phase === 'cancelled') {
        notify(`Đã hủy cài đặt ${label}.`);
      }
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setLlamaActionBusy(null);
    }
  };

  const handleCancelLlamaInstall = async () => {
    try {
      await qwenService.cancelLlamaInstall();
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleSelectLlamaEngine = async (variant: string, label: string) => {
    setLlamaActionBusy(variant);
    try {
      const updated = await qwenService.selectLlamaEngine(variant);
      setCfgDraft(updated);
      notify(`Đã chuyển sang sử dụng động cơ ${label}.`);
      await Promise.all([refreshLlamaEngines(), refreshDashboard()]);
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setLlamaActionBusy(null);
    }
  };

  const handleUninstallLlamaEngine = async (variant: string, label: string) => {
    setLlamaActionBusy(variant);
    try {
      const overview = await qwenService.uninstallLlamaEngine(variant);
      setLlamaEngines(overview);
      setCfgDraft((prev) => (prev ? { ...prev, llamaDir: overview.activeDir } : prev));
      notify(`Đã gỡ cài đặt gói ${label} và giải phóng dung lượng ổ đĩa.`);
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setLlamaActionBusy(null);
    }
  };

  const formatBytesCompact = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    return `${mb.toFixed(1)} MB`;
  };

  const isLlamaInstalling =
    llamaInstallStatus?.phase === 'resolving' ||
    llamaInstallStatus?.phase === 'downloading' ||
    llamaInstallStatus?.phase === 'extracting';
  const isModelDownloading = modelDownloadStatus?.phase === 'downloading';
  const installedLlamaEngines = (llamaEngines?.engines ?? []).filter((e) => e.installed);

  // Kiểm tra sức khỏe server định kỳ nhẹ (dừng hẳn khi rời trang hoặc cửa sổ ẩn)
  useEffect(() => {
    if (!isActive) return;
    let timer: number | null = null;
    const poll = () => {
      if (!isMainWindowContentVisible()) return;
      void qwenService
        .getServerStatus()
        .then((srv) => {
          setDashboardLocal((prev) => (prev ? { ...prev, server: srv } : prev));
        })
        .catch(() => undefined);
    };
    const start = () => {
      if (timer === null) timer = window.setInterval(poll, 7000);
    };
    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    if (isMainWindowContentVisible()) {
      poll();
      start();
    }
    const unsub = subscribeMainWindowContentVisibility((visible) => {
      if (visible) {
        poll();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      unsub();
    };
  }, [isActive]);

  // Lắng nghe SSE stream từ Rust
  useEffect(() => {
    return qwenService.subscribeStream((payload) => {
      if (activeStreamIdRef.current && payload.streamId !== activeStreamIdRef.current) {
        return;
      }
      if (payload.contentDelta) {
        setStreamContent((prev) => prev + payload.contentDelta);
      }
      if (payload.reasoningDelta) {
        setStreamReasoning((prev) => prev + payload.reasoningDelta);
      }
      if (payload.tokPerSec) {
        setLiveSpeed(payload.tokPerSec);
      }
      if (payload.memoriesUsed && payload.memoriesUsed.length > 0) {
        setLastMemoriesUsed(payload.memoriesUsed);
      }
      if (payload.done) {
        setStreaming(false);
        activeStreamIdRef.current = null;
      }
    });
  }, []);

  // Cuộn mượt xuống cuối khung chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
  }, [messages.length, streamContent, streamReasoning, streaming]);

  // Tải tin nhắn khi đổi cuộc trò chuyện
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      setEstCtxTokens(0);
      return;
    }
    let cancelled = false;
    void qwenService
      .getMessages(activeConvId)
      .then((rows) => {
        if (!cancelled) {
          setMessages(rows);
          const chars = rows.reduce((sum, m) => sum + m.content.length, 0);
          setEstCtxTokens(Math.round(chars / 4));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeConvId]);

  // Lọc cuộc trò chuyện theo dự án & ô tìm kiếm không dấu
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q && selectedProjectId === null) {
      setFilteredConvs(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void qwenService
        .listConversations(selectedProjectId, q || undefined)
        .then(setFilteredConvs)
        .catch(() => undefined);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, selectedProjectId]);

  const handleToggleServer = async () => {
    if (busyServer || !dashboard) return;
    setBusyServer(true);
    try {
      const nextStatus = dashboard.server.running
        ? await qwenService.stopServer()
        : await qwenService.startServer();
      setDashboard({ ...dashboard, server: nextStatus });
      notify(
        nextStatus.running
          ? 'Đã khởi động động cơ Qwen Local (llama-server).'
          : 'Đã dừng động cơ Qwen Local và giải phóng VRAM.',
      );
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setBusyServer(false);
    }
  };

  const readFileAsAttachment = useCallback((file: File) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAttachments((prev) => [
            ...prev.slice(0, 9),
            { id, kind: 'image', name: file.name, dataUrl: reader.result as string },
          ]);
        }
      };
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAttachments((prev) => [
            ...prev.slice(0, 9),
            { id, kind: 'text', name: file.name, content: (reader.result as string).slice(0, 50_000) },
          ]);
        }
      };
      reader.readAsText(file);
    }
  }, []);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) readFileAsAttachment(f);
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files) return;
    for (let i = 0; i < files.length; i += 1) {
      readFileAsAttachment(files[i]);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if ((!text && attachments.length === 0) || streaming) return;

    const currentAttachments = attachments;
    if (!overrideText) setInputText('');
    setAttachments([]);
    setStreamContent('');
    setStreamReasoning('');
    setLiveSpeed(null);
    setLastMemoriesUsed([]);

    const optimisticUserMsg: QwenMessage = {
      id: -Date.now(),
      convId: activeConvId ?? 0,
      role: 'user',
      content: text || '(Đã gửi tệp đính kèm)',
      reasoning: null,
      tokS: null,
      created: Date.now() / 1000,
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const streamId = `qwen-${Date.now()}`;
    activeStreamIdRef.current = streamId;
    setStreaming(true);

    try {
      const res = await qwenService.sendChat({
        streamId,
        convId: activeConvId,
        projectId: selectedProjectId,
        text,
        effort,
        images: currentAttachments
          .filter((a) => a.kind === 'image' && a.dataUrl)
          .map((a) => ({ name: a.name, dataUrl: a.dataUrl! })),
        files: currentAttachments
          .filter((a) => a.kind === 'text' && a.content)
          .map((a) => ({ name: a.name, content: a.content! })),
      });
      setActiveConvId(res.convId);
      setEstCtxTokens(res.estContextTokens);
      setLastMemoriesUsed(res.memoriesUsed);
      const updatedMsgs = await qwenService.getMessages(res.convId);
      setMessages(updatedMsgs);
      setStreamContent('');
      setStreamReasoning('');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
      setStreamContent('');
      setStreamReasoning('');
    } finally {
      setStreaming(false);
      activeStreamIdRef.current = null;
    }
  };

  const handleStopStream = async () => {
    await qwenService.stopChat().catch(() => undefined);
    setStreaming(false);
    activeStreamIdRef.current = null;
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      notify('Không sao chép được vào bảng nhớ tạm.', 'error');
    }
  };

  const handleExportMarkdown = (content: string) => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qwen-reply-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCompact = async () => {
    if (!activeConvId || compacting) return;
    setCompacting(true);
    try {
      await qwenService.compactConversation(activeConvId);
      notify('Đã tóm tắt các tin nhắn cũ để giải phóng bộ nhớ ngữ cảnh.');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setCompacting(false);
    }
  };

  const handleSaveProject = async () => {
    if (!projName.trim()) return;
    try {
      const pid = await qwenService.saveProject({
        name: projName.trim(),
        instructions: projInstr.trim(),
        folder: projFolder.trim(),
      });
      setSelectedProjectId(pid);
      setProjectModalOpen(false);
      setProjName('');
      setProjFolder('');
      setProjInstr('');
      notify('Đã lưu dự án Qwen mới.');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleAddMemory = async () => {
    if (!memInput.trim()) return;
    const drawer: QwenMemoryDrawer =
      memTab === 'ho-so' || memTab === 'du-an' || memTab === 'viec-hen' ? memTab : 'ho-so';
    try {
      await qwenService.addMemory(memInput.trim(), drawer, memTab === 'viec-hen' ? memDue : null);
      setMemInput('');
      setMemDue('');
      notify('Đã lưu ký ức dài hạn mới vào SQLite FTS5.');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleSaveSkill = async () => {
    if (!skillName.trim() || !skillSteps.trim()) return;
    try {
      await qwenService.saveSkill({
        name: skillName.trim(),
        description: skillDesc.trim() || 'Công thức làm việc tùy chỉnh',
        steps: skillSteps.trim(),
        oldSlug: editingSlug,
      });
      setSkillFormOpen(false);
      setEditingSlug(null);
      setSkillName('');
      setSkillDesc('');
      setSkillSteps('');
      notify('Đã lưu Skill Qwen thành công.');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleDetectHardware = async () => {
    try {
      const info = await qwenService.detectHardware();
      setHwInfo(info);
      notify(
        info.gpu
          ? `Phát hiện ${info.gpu} (${info.vramGib} GB VRAM · ${info.ramGib} GB RAM).`
          : `Phát hiện CPU ${info.physicalCores} lõi · ${info.ramGib} GB RAM (không thấy GPU NVIDIA).`,
      );
    } catch (err) {
      notify(String(err), 'error');
    }
  };

  const handleRunBenchmark = async () => {
    if (benchRunning) return;
    setBenchRunning(true);
    try {
      const rec = await qwenService.runBenchmark();
      notify(`Đo tốc độ hoàn tất: Viết ${rec.genTokS} tok/s · Đọc ${rec.promptTokS} tok/s.`);
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setBenchRunning(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!cfgDraft || savingCfg) return;
    setSavingCfg(true);
    try {
      const saved = await qwenService.saveConfig(cfgDraft);
      setCfgDraft(saved);
      notify('Đã lưu cấu hình Qwen AI.');
      await refreshDashboard();
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setSavingCfg(false);
    }
  };

  const pickDirectory = async (onPicked: (path: string) => void) => {
    const selected = await openDialog({ directory: true, multiple: false }).catch(() => null);
    if (typeof selected === 'string' && selected) onPicked(selected);
  };

  const pickGgufFile = async (onPicked: (path: string) => void) => {
    const selected = await openDialog({
      multiple: false,
      filters: [{ name: 'GGUF Model', extensions: ['gguf'] }],
    }).catch(() => null);
    if (typeof selected === 'string' && selected) onPicked(selected);
  };

  const conversations = filteredConvs ?? dashboard?.conversations ?? [];
  const projects = dashboard?.projects ?? [];
  const memories = dashboard?.memories ?? [];
  const skills = dashboard?.skills ?? [];
  const benchmarks = dashboard?.benchmarks ?? [];
  const server = dashboard?.server;
  const usage = dashboard?.usage;
  const maxCtx = dashboard?.config?.ctx || 131072;
  const ctxPct = Math.min(100, Math.round((estCtxTokens / maxCtx) * 100));

  const visibleMemories = useMemo(() => {
    const q = memFilter.trim().toLowerCase();
    return memories.filter((m) => {
      const tabMatch =
        memTab === 'cho'
          ? m.status === 'cho'
          : memTab === 'sap-quen'
            ? m.status === 'sap-quen'
            : m.status === 'that' && m.drawer === memTab;
      if (!tabMatch) return false;
      if (!q) return true;
      return m.text.toLowerCase().includes(q);
    });
  }, [memories, memTab, memFilter]);

  const latestBench = benchmarks[0] ?? null;
  const gaugeArc = 251.3;
  const genOffset = gaugeArc * (1 - Math.min(1, (latestBench?.genTokS ?? 0) / 120));
  const promptOffset = gaugeArc * (1 - Math.min(1, (latestBench?.promptTokS ?? 0) / 1000));

  const tabs: Array<{ key: QwenTabKey; label: string; icon: ReactNode; badge?: number }> = [
    { key: 'chat', label: 'Trò chuyện', icon: <MessageSquare className="tab-icon" /> },
    {
      key: 'memory',
      label: 'Bộ nhớ',
      icon: <Brain className="tab-icon" />,
      badge: memories.length > 0 ? memories.length : undefined,
    },
    {
      key: 'skills',
      label: 'Skills',
      icon: <Zap className="tab-icon" />,
      badge: skills.length > 0 ? skills.length : undefined,
    },
    { key: 'bench', label: 'Đo tốc độ', icon: <Gauge className="tab-icon" /> },
    { key: 'settings', label: 'Cài đặt & Model', icon: <Settings className="tab-icon" /> },
  ];

  const projectOptions = useMemo(
    () => [
      { value: '__all__', label: 'Tất cả cuộc trò chuyện' },
      ...projects.map((p) => ({
        value: String(p.id),
        label: `${p.name} (${p.conversationCount})`,
      })),
    ],
    [projects],
  );

  return (
    <main className="main-content accounts-page qwen-page-root">
      {/* 1. Thanh tiêu đề chuẩn AMD+ */}
      <div className="page-top-strip">
        <div className="page-top-strip-left">
          <span className="page-top-strip-label">Trợ lý AI Qwen</span>
          <ManualHelpIconButton
            className="platform-header-help"
            handbookId="qwen"
            tabId={activeTab}
          />
        </div>
        <div className="page-top-strip-right-placeholder" aria-hidden="true" />
      </div>

      {/* 2. Hàng tab ngang bo tròn đồng bộ AMD+ */}
      <div className="page-tabs-row page-tabs-center page-tabs-row-with-leading">
        <div className="page-tabs-leading">
          <PlatformGroupSwitcher
            currentPlatformId={currentPlatformId}
            currentLabel={currentDisplayName}
            options={switchOptions}
            currentGroupId={currentGroup?.id ?? null}
          />
        </div>
        <div className="page-tabs filter-tabs" role="tablist" aria-label="Các mục Qwen AI">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`filter-tab${activeTab === tab.key ? ' active' : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge ? <span className="muse-tab-badge">{tab.badge}</span> : null}
            </button>
          ))}
        </div>
        <div className="page-tabs-trailing-placeholder" aria-hidden="true" />
      </div>

      {/* 3. Thanh trạng thái trực tiếp 1 dòng */}
      <div className="qwen-status-strip">
        <div className="qwen-status-left">
          <span className="qwen-brand-pill">
            <QwenIcon size={18} />
            <span>{dashboard?.config.assistantName || 'Qwen'}</span>
          </span>
          <span className="qwen-kv">
            <span
              className={`qwen-dot ${
                server?.ready ? 'ready' : server?.loading ? 'loading' : 'off'
              }`}
            />
            <strong>
              {server?.mode === 'api'
                ? `Chế độ API (${server.modelLabel})`
                : server?.ready
                  ? `Sẵn sàng (${server.modelLabel})`
                  : server?.loading
                    ? 'Đang nạp model...'
                    : 'Model đang tắt'}
            </strong>
          </span>
          <span className="qwen-kv">
            Token đã dùng:{' '}
            <strong>{formatCompactNumber(usage?.totalTokens ?? 0)}</strong> (hôm nay{' '}
            {formatCompactNumber(usage?.todayTokens ?? 0)})
          </span>
        </div>

        <div className="qwen-status-right">
          {server?.mode !== 'api' &&
            llamaEngines &&
            !llamaEngines.activeVariant &&
            !llamaEngines.customDirReady && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveTab('settings')}
                title="Tải và cài đặt llama-server.exe ngay trong ứng dụng"
              >
                <Download size={13} />
                <span>Cài đặt llama-server</span>
              </button>
            )}
          {server?.mode !== 'api' && (
            <button
              type="button"
              className={server?.running ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}
              disabled={busyServer}
              onClick={() => void handleToggleServer()}
            >
              {server?.running ? <Square size={12} /> : <Play size={12} />}
              <span>{server?.running ? 'Dừng model' : 'Bật model'}</span>
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${terminalMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTerminalMode((v) => !v)}
            title="Chuyển đổi giao diện Chat / Terminal"
          >
            <Terminal size={13} />
            <span>{terminalMode ? 'Terminal' : 'Chat'}</span>
          </button>
        </div>
      </div>

      {/* Banner thông báo đồng bộ xanh ngọc / đỏ dịu */}
      {notice && (
        <div className={`qwen-banner ${notice.tone}`}>
          <div className="qwen-banner-main">
            {notice.tone === 'error' ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
            <span>{notice.text}</span>
          </div>
        </div>
      )}

      {/* 4. Nội dung chính theo tab */}
      <div className="qwen-workspace">
        {activeTab === 'chat' && (
          <div className="qwen-chat-grid">
            {/* Cột trái: Lịch sử & Dự án */}
            <aside className="qwen-chat-sidebar">
              <div className="qwen-sidebar-top">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setActiveConvId(null);
                    setMessages([]);
                    setEstCtxTokens(0);
                  }}
                >
                  <Plus size={14} /> Trò chuyện mới
                </button>

                <div className="qwen-proj-row">
                  <SingleSelectDropdown
                    value={selectedProjectId === null ? '__all__' : String(selectedProjectId)}
                    options={projectOptions}
                    onChange={(val) =>
                      setSelectedProjectId(val === '__all__' ? null : Number(val))
                    }
                    ariaLabel="Chọn dự án Qwen"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm icon-only"
                    onClick={() => setProjectModalOpen(true)}
                    title="Tạo dự án mới"
                  >
                    <Plus size={13} />
                  </button>
                </div>

                <div className="qwen-search-wrap">
                  <Search size={13} className="qwen-search-icon" />
                  <input
                    className="qwen-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm trong cuộc trò chuyện…"
                  />
                </div>
              </div>

              <div className="qwen-conv-list">
                {conversations.length === 0 ? (
                  <div style={{ padding: '18px 8px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
                    Chưa có cuộc trò chuyện nào.
                  </div>
                ) : (
                  conversations.map((conv) => (
                    <div
                      key={conv.id}
                      className={`qwen-conv-item${activeConvId === conv.id ? ' active' : ''}`}
                      onClick={() => setActiveConvId(conv.id)}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="qwen-conv-meta">
                        <div className="qwen-conv-title">{conv.title}</div>
                        {conv.snippet && <div className="qwen-conv-snippet">{conv.snippet}</div>}
                      </div>
                      <button
                        type="button"
                        className="qwen-conv-del"
                        title="Xoá cuộc trò chuyện"
                        onClick={(e) => {
                          e.stopPropagation();
                          void qwenService.deleteConversation(conv.id).then(() => {
                            if (activeConvId === conv.id) setActiveConvId(null);
                            void refreshDashboard();
                          });
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </aside>

            {/* Cột phải: Khung chat chính */}
            <section
              className={`qwen-chat-main${terminalMode ? ' terminal-mode' : ''}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
            >
              <div className="qwen-chat-scroll">
                {messages.length === 0 && !streaming ? (
                  <div className="qwen-welcome">
                    <div className="qwen-welcome-avatar">
                      <QwenIcon size={44} />
                    </div>
                    <h2>
                      Xin chào{dashboard?.config.userName ? `, ${dashboard.config.userName}` : ''}! Tôi là{' '}
                      {dashboard?.config.assistantName || 'Qwen'}
                    </h2>
                    <p>
                      Trợ lý AI tích hợp sâu trong AMD+ với bộ nhớ dài hạn SQLite FTS5, hỗ trợ suy nghĩ nhiều cấp độ,
                      chạy Local <strong>Qwen4-35B-A3B (llama.cpp)</strong> hoặc kết nối nhanh qua API tương thích OpenAI.
                    </p>
                    <div className="qwen-suggestions">
                      {QUICK_SUGGESTIONS.map((item) => (
                        <button
                          key={item.title}
                          type="button"
                          className="qwen-suggestion-card"
                          onClick={() => void handleSendMessage(item.prompt)}
                        >
                          <strong>{item.title}</strong>
                          <span>{item.prompt}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      return (
                        <div key={msg.id} className={`qwen-msg-row ${isUser ? 'user' : 'assistant'}`}>
                          <div className="qwen-msg-avatar">
                            {isUser ? 'B' : <QwenIcon size={20} />}
                          </div>
                          <div className="qwen-msg-body">
                            {!isUser && msg.reasoning && (
                              <details className="qwen-thinking">
                                <summary>
                                  <Sparkles size={12} /> Quá trình suy nghĩ (Thinking)
                                </summary>
                                <pre>{msg.reasoning}</pre>
                              </details>
                            )}
                            <div className="qwen-bubble">
                              {isUser ? (
                                msg.content
                              ) : (
                                <QwenMarkdown
                                  content={msg.content}
                                  onCopyCode={(code) => void handleCopyText(`code-${msg.id}`, code)}
                                />
                              )}
                            </div>
                            {!isUser && (
                              <div className="qwen-msg-footer">
                                {msg.tokS ? <span className="qwen-meta-pill">{msg.tokS} tok/s</span> : null}
                                <button
                                  type="button"
                                  className="qwen-meta-btn"
                                  onClick={() => void handleCopyText(`msg-${msg.id}`, msg.content)}
                                >
                                  {copiedId === `msg-${msg.id}` ? <Check size={12} /> : <Copy size={12} />}
                                  <span>{copiedId === `msg-${msg.id}` ? 'Đã chép' : 'Sao chép'}</span>
                                </button>
                                <button
                                  type="button"
                                  className="qwen-meta-btn"
                                  onClick={() => handleExportMarkdown(msg.content)}
                                >
                                  <Download size={12} /> Xuất .md
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {streaming && (
                      <div className="qwen-msg-row assistant">
                        <div className="qwen-msg-avatar">
                          <QwenIcon size={20} />
                        </div>
                        <div className="qwen-msg-body">
                          {streamReasoning && (
                            <details className="qwen-thinking" open>
                              <summary>
                                <Sparkles size={12} /> Đang suy nghĩ...
                              </summary>
                              <pre>{streamReasoning}</pre>
                            </details>
                          )}
                          <div className="qwen-bubble">
                            {streamContent ? (
                              <QwenMarkdown
                                content={streamContent}
                                onCopyCode={(code) => void handleCopyText('stream-code', code)}
                              />
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>Qwen đang phản hồi...</span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </>
                )}
              </div>

              {/* Khung nhập tin nhắn */}
              <div className="qwen-composer-wrap">
                <div className="qwen-composer-inner">
                  <div className="qwen-composer-top">
                    <div className="qwen-effort-seg" role="radiogroup" aria-label="Mức suy nghĩ Qwen">
                      {EFFORT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={effort === opt.value ? 'active' : undefined}
                          title={opt.hint}
                          onClick={() => setEffort(opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {lastMemoriesUsed.length > 0 && (
                      <span className="qwen-meta-pill" title={lastMemoriesUsed.join('\n')}>
                        <Brain size={11} /> Đã dùng {lastMemoriesUsed.length} ký ức
                      </span>
                    )}
                  </div>

                  {attachments.length > 0 && (
                    <div className="qwen-att-chips">
                      {attachments.map((att) => (
                        <span key={att.id} className="qwen-att-chip">
                          {att.kind === 'image' ? <ImageIcon size={12} /> : <FileText size={12} />}
                          <span>{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                            }
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="qwen-composer-box">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      hidden
                      accept=".txt,.md,.json,.csv,.py,.ts,.tsx,.js,.rs,.html,.css,.yml,.yaml,.log,image/*"
                      onChange={(e) => {
                        const list = e.target.files;
                        if (list) {
                          for (let i = 0; i < list.length; i += 1) readFileAsAttachment(list[i]);
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm icon-only"
                      onClick={() => fileInputRef.current?.click()}
                      title="Đính kèm tệp văn bản hoặc ảnh (hỗ trợ kéo thả & Ctrl+V)"
                    >
                      <Paperclip size={14} />
                    </button>
                    <textarea
                      rows={1}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      onPaste={handlePaste}
                      placeholder={`Nhắn cho ${dashboard?.config.assistantName || 'Qwen'}… (Enter gửi, Shift+Enter xuống dòng)`}
                    />
                    {streaming ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm icon-only"
                        onClick={() => void handleStopStream()}
                        title="Dừng trả lời"
                      >
                        <Square size={14} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm icon-only"
                        disabled={!inputText.trim() && attachments.length === 0}
                        onClick={() => void handleSendMessage()}
                        title="Gửi tin nhắn"
                      >
                        <Send size={14} />
                      </button>
                    )}
                  </div>

                  <div className="qwen-composer-hint">
                    <div className="qwen-ctx-meter">
                      <span className="qwen-ctx-bar">
                        <span
                          className={`qwen-ctx-fill${
                            ctxPct >= 85 ? ' danger' : ctxPct >= 60 ? ' warn' : ''
                          }`}
                          style={{ width: `${ctxPct}%`, display: 'block' }}
                        />
                      </span>
                      <span>
                        {formatCompactNumber(estCtxTokens)} / {formatCompactNumber(maxCtx)} token
                      </span>
                      {activeConvId && messages.length >= 4 && (
                        <button
                          type="button"
                          className="qwen-meta-btn"
                          disabled={compacting}
                          onClick={() => void handleCompact()}
                        >
                          {compacting ? 'Đang tóm tắt...' : 'Tóm tắt'}
                        </button>
                      )}
                    </div>
                    <span>{liveSpeed ? `${liveSpeed} tok/s` : 'Hỗ trợ kéo thả tệp & dán ảnh Ctrl+V'}</span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: BỘ NHỚ DÀI HẠN */}
        {activeTab === 'memory' && (
          <section className="qwen-panel">
            <div className="qwen-panel-head">
              <div>
                <h3>Bộ Nhớ Dài Hạn (SQLite FTS5)</h3>
                <p>
                  Ký ức được tự động nạp vào mỗi câu hỏi liên quan theo ngữ nghĩa không dấu tiếng Việt, giữ xuyên suốt nhiều cuộc trò chuyện.
                </p>
              </div>
            </div>

            <div className="qwen-pills-row">
              {(
                [
                  ['ho-so', 'Hồ sơ'],
                  ['du-an', 'Dự án'],
                  ['viec-hen', 'Việc hẹn'],
                  ['cho', 'Đang cân nhắc'],
                  ['sap-quen', 'Sắp quên'],
                ] as Array<[MemoryFilterKey, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`qwen-pill-btn${memTab === key ? ' active' : ''}`}
                  onClick={() => setMemTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="qwen-inline-form">
              <input
                className="qwen-input"
                value={memInput}
                onChange={(e) => setMemInput(e.target.value)}
                placeholder="Thêm ký ức mới (ví dụ: Mình thích câu trả lời ngắn gọn, có ví dụ thực tế)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddMemory();
                }}
              />
              {memTab === 'viec-hen' && (
                <input
                  type="date"
                  className="qwen-input"
                  value={memDue}
                  onChange={(e) => setMemDue(e.target.value)}
                />
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAddMemory()}>
                <Plus size={14} /> Thêm ký ức
              </button>
            </div>

            <input
              className="qwen-input"
              value={memFilter}
              onChange={(e) => setMemFilter(e.target.value)}
              placeholder="Lọc ký ức trong ngăn này..."
            />

            <div className="qwen-list">
              {visibleMemories.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  Chưa có ký ức nào trong ngăn này.
                </div>
              ) : (
                visibleMemories.map((m) => (
                  <div key={m.id} className="qwen-list-card">
                    <div className="qwen-list-card-main">
                      <div style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>{m.text}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Nguồn: {m.source}
                        {m.dueDate ? ` · Hạn: ${m.dueDate}` : ''} · {formatTimeShort(m.created)}
                      </div>
                    </div>
                    <div className="qwen-list-card-actions">
                      {m.status !== 'that' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            void qwenService.updateMemory(m.id, 'that').then(() => refreshDashboard())
                          }
                        >
                          Xác nhận nhớ
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm icon-only"
                        title="Xoá ký ức"
                        onClick={() =>
                          void qwenService.deleteMemory(m.id).then(() => refreshDashboard())
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 3: SKILLS */}
        {activeTab === 'skills' && (
          <section className="qwen-panel">
            <div className="qwen-panel-head">
              <div>
                <h3>Skills — Công Thức Làm Việc Của Qwen</h3>
                <p>
                  Mỗi Skill là một quy trình Markdown lưu cục bộ; khi bật, Qwen sẽ tự động áp dụng đúng từng bước khi gặp công việc phù hợp.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setEditingSlug(null);
                  setSkillName('');
                  setSkillDesc('');
                  setSkillSteps('');
                  setSkillFormOpen(true);
                }}
              >
                <Plus size={14} /> Tạo Skill mới
              </button>
            </div>

            {skillFormOpen && (
              <div className="qwen-list-card" style={{ flexDirection: 'column', gap: 10 }}>
                <input
                  className="qwen-input"
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Tên skill (ví dụ: tom-tat-cuoc-hop)"
                />
                <input
                  className="qwen-input"
                  value={skillDesc}
                  onChange={(e) => setSkillDesc(e.target.value)}
                  placeholder="Mô tả ngắn khi nào dùng skill này"
                />
                <textarea
                  className="qwen-textarea"
                  rows={7}
                  value={skillSteps}
                  onChange={(e) => setSkillSteps(e.target.value)}
                  placeholder={'Các bước thực hiện:\n1. Tóm tắt mục tiêu chính\n2. Liệt kê quyết định đã chốt\n3. Bảng công việc & người phụ trách'}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSkillFormOpen(false)}
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleSaveSkill()}
                  >
                    <Save size={13} /> Lưu Skill
                  </button>
                </div>
              </div>
            )}

            <div className="qwen-list">
              {skills.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  Chưa có Skill nào. Bấm "Tạo Skill mới" để thêm công thức làm việc đầu tiên.
                </div>
              ) : (
                skills.map((sk) => (
                  <div key={sk.slug} className="qwen-list-card">
                    <div className="qwen-list-card-main">
                      <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{sk.name}</strong>
                      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        {sk.description}
                      </span>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Đã dùng {sk.used} lần
                      </span>
                    </div>
                    <div className="qwen-list-card-actions">
                      <button
                        type="button"
                        className={`btn btn-sm ${sk.enabled ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() =>
                          void qwenService
                            .toggleSkill(sk.slug, !sk.enabled)
                            .then(() => refreshDashboard())
                        }
                      >
                        {sk.enabled ? 'Đang bật' : 'Đã tắt'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingSlug(sk.slug);
                          setSkillName(sk.name);
                          setSkillDesc(sk.description);
                          setSkillSteps(sk.steps);
                          setSkillFormOpen(true);
                        }}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm icon-only"
                        onClick={() =>
                          void qwenService.deleteSkill(sk.slug).then(() => refreshDashboard())
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 4: ĐO TỐC ĐỘ */}
        {activeTab === 'bench' && (
          <section className="qwen-panel">
            <div className="qwen-panel-head">
              <div>
                <h3>Đo Tốc Độ Phản Hồi Qwen</h3>
                <p>
                  Đo tốc độ sinh chữ (Viết) và tốc độ đọc ngữ cảnh (Đọc) trực tiếp trên động cơ đang cấu hình.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={benchRunning}
                onClick={() => void handleRunBenchmark()}
              >
                <RefreshCw size={14} className={benchRunning ? 'spin' : undefined} />
                <span>{benchRunning ? 'Đang đo...' : 'Bắt đầu đo'}</span>
              </button>
            </div>

            <div className="qwen-gauges-grid">
              <div className="qwen-gauge-card">
                <svg className="qwen-gauge-svg" viewBox="0 0 200 120">
                  <path className="qwen-gauge-track" d="M20 110a80 80 0 0 1 160 0" />
                  <path
                    className="qwen-gauge-fill"
                    d="M20 110a80 80 0 0 1 160 0"
                    strokeDasharray={gaugeArc}
                    strokeDashoffset={genOffset}
                  />
                </svg>
                <div className="qwen-gauge-num">
                  {latestBench ? latestBench.genTokS : '–'}
                  <small>tok/s</small>
                </div>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Tốc độ viết</span>
              </div>

              <div className="qwen-gauge-card">
                <svg className="qwen-gauge-svg" viewBox="0 0 200 120">
                  <path className="qwen-gauge-track" d="M20 110a80 80 0 0 1 160 0" />
                  <path
                    className="qwen-gauge-fill alt"
                    d="M20 110a80 80 0 0 1 160 0"
                    strokeDasharray={gaugeArc}
                    strokeDashoffset={promptOffset}
                  />
                </svg>
                <div className="qwen-gauge-num">
                  {latestBench ? latestBench.promptTokS : '–'}
                  <small>tok/s</small>
                </div>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Tốc độ đọc</span>
              </div>

              <div className="qwen-gauge-card" style={{ alignItems: 'stretch' }}>
                <div className="qwen-spec-list">
                  <div className="qwen-spec-row">
                    <span>Chế độ</span>
                    <strong>{server?.mode === 'api' ? 'OpenAI API' : 'Local llama.cpp'}</strong>
                  </div>
                  <div className="qwen-spec-row">
                    <span>Model</span>
                    <strong>{server?.modelLabel || '–'}</strong>
                  </div>
                  <div className="qwen-spec-row">
                    <span>GPU</span>
                    <strong>{hwInfo?.gpu || latestBench?.note || 'Chưa quét'}</strong>
                  </div>
                  <div className="qwen-spec-row">
                    <span>VRAM</span>
                    <strong>
                      {hwInfo
                        ? `${hwInfo.vramGib} GB`
                        : latestBench
                          ? `${(latestBench.vramMb / 1024).toFixed(1)} GB`
                          : '–'}
                    </strong>
                  </div>
                  <div className="qwen-spec-row">
                    <span>RAM máy</span>
                    <strong>
                      {hwInfo ? `${hwInfo.ramGib} GB` : latestBench ? `${latestBench.ramGb} GB` : '–'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <table className="qwen-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Viết (tok/s)</th>
                  <th>Đọc (tok/s)</th>
                  <th>VRAM</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {benchmarks.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      Chưa có lần đo nào.
                    </td>
                  </tr>
                ) : (
                  benchmarks.map((b) => (
                    <tr key={b.id}>
                      <td>{formatTimeShort(b.created)}</td>
                      <td>
                        <strong>{b.genTokS}</strong>
                      </td>
                      <td>{b.promptTokS}</td>
                      <td>{(b.vramMb / 1024).toFixed(1)} GB</td>
                      <td>{b.note}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        {/* TAB 5: CÀI ĐẶT & MODEL */}
        {activeTab === 'settings' && cfgDraft && (
          <section className="qwen-panel">
            <div className="qwen-panel-head">
              <div>
                <h3>Cài Đặt Động Cơ & Mô Hình Qwen</h3>
                <p>
                  Hỗ trợ chạy Qwen4-35B-A3B 100% cục bộ bằng llama.cpp hoặc kết nối nhanh tới Ollama / LM Studio / Qwen Cloud API.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleDetectHardware()}
                >
                  <Cpu size={14} /> Quét phần cứng PC
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={savingCfg}
                  onClick={() => void handleSaveConfig()}
                >
                  <Save size={14} /> {savingCfg ? 'Đang lưu...' : 'Lưu cấu hình'}
                </button>
              </div>
            </div>

            {hwInfo && (
              <div className="qwen-list-card">
                <div className="qwen-list-card-main">
                  <strong style={{ fontSize: 13.5 }}>
                    {hwInfo.gpu
                      ? `${hwInfo.gpu} (${hwInfo.vramGib} GB VRAM · Driver ${hwInfo.driver || '–'}${hwInfo.cuda ? ` · CUDA ${hwInfo.cuda}` : ''})`
                      : 'Không phát hiện GPU NVIDIA'}
                  </strong>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    RAM: {hwInfo.ramGib} GB · CPU: {hwInfo.physicalCores} lõi thực ({hwInfo.logicalCores} luồng) · Ổ đĩa trống lớn nhất: {hwInfo.diskFreeGib} GB ·{' '}
                    <strong>
                      {hwInfo.fitsQwen435b
                        ? 'Đủ cấu hình chạy Qwen4-35B-A3B UD-Q4_K_M'
                        : 'Khuyến nghị dùng model nhỏ hơn hoặc Chế độ API'}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setCfgDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            ctx: hwInfo.recommendedCtx,
                            moeCacheMib: hwInfo.recommendedMoeCacheMib,
                            threads: hwInfo.recommendedThreads,
                          }
                        : prev,
                    )
                  }
                >
                  Áp dụng thông số tối ưu
                </button>
              </div>
            )}

            <div className="qwen-pills-row">
              <button
                type="button"
                className={`qwen-pill-btn${cfgDraft.mode === 'local' ? ' active' : ''}`}
                onClick={() => setCfgDraft({ ...cfgDraft, mode: 'local' })}
              >
                Local llama.cpp (Qwen4-35B-A3B)
              </button>
              <button
                type="button"
                className={`qwen-pill-btn${cfgDraft.mode === 'api' ? ' active' : ''}`}
                onClick={() => setCfgDraft({ ...cfgDraft, mode: 'api' })}
              >
                API tương thích OpenAI (Ollama / LM Studio / Qwen Cloud)
              </button>
            </div>

            {cfgDraft.mode === 'api' ? (
              <>
                <div className="qwen-pills-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setCfgDraft({
                        ...cfgDraft,
                        apiBaseUrl: 'http://127.0.0.1:11434/v1',
                        apiModel: 'qwen3:latest',
                      })
                    }
                  >
                    Preset Ollama
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setCfgDraft({
                        ...cfgDraft,
                        apiBaseUrl: 'http://127.0.0.1:1234/v1',
                        apiModel: 'qwen',
                      })
                    }
                  >
                    Preset LM Studio
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setCfgDraft({
                        ...cfgDraft,
                        apiBaseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
                        apiModel: 'qwen-plus',
                      })
                    }
                  >
                    Preset Alibaba Qwen Cloud
                  </button>
                </div>

                <div className="qwen-settings-grid">
                  <div className="qwen-field">
                    <label>Base URL (OpenAI-compatible)</label>
                    <input
                      className="qwen-input"
                      value={cfgDraft.apiBaseUrl}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, apiBaseUrl: e.target.value })}
                      placeholder="https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
                    />
                  </div>
                  <div className="qwen-field">
                    <label>Tên Model</label>
                    <input
                      className="qwen-input"
                      value={cfgDraft.apiModel}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, apiModel: e.target.value })}
                      placeholder="qwen-plus / qwen3:32b"
                    />
                  </div>
                  <div className="qwen-field full">
                    <label>API Key (để trống nếu dùng Ollama / LM Studio cục bộ)</label>
                    <input
                      type="password"
                      className="qwen-input"
                      value={cfgDraft.apiKey}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, apiKey: e.target.value })}
                      placeholder="sk-..."
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Trình quản lý nhiều gói llama-server.exe (Cài đặt / Chuyển đổi / Gỡ cài đặt ngay trong app) */}
                <div className="qwen-engine-manager">
                  <div className="qwen-engine-manager-head">
                    <div>
                      <h4>Động cơ Local llama-server.exe (Cài đặt &amp; Gỡ ngay trong ứng dụng)</h4>
                      <p>
                        Tải trực tiếp bản chính thức từ <code>ggml-org/llama.cpp</code>, tự giải nén &amp; cấu hình đường dẫn.
                        {llamaEngines?.gpuLabel
                          ? ` Phần cứng phát hiện: ${llamaEngines.gpuLabel}.`
                          : ' Chọn gói phù hợp với GPU hoặc CPU của máy bạn.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isLlamaInstalling}
                      onClick={() => void refreshLlamaEngines()}
                    >
                      <RefreshCw size={13} /> Làm mới
                    </button>
                  </div>

                  <div className="qwen-engine-grid">
                    {(llamaEngines?.engines ?? []).map((engine) => {
                      const isThisInstalling =
                        isLlamaInstalling && llamaInstallStatus?.variant === engine.variant;
                      const isRowBusy =
                        llamaActionBusy === engine.variant || isLlamaInstalling;
                      return (
                        <div
                          key={engine.variant}
                          className={`qwen-engine-card${engine.active ? ' is-active' : ''}${
                            engine.installed ? ' is-installed' : ''
                          }`}
                        >
                          <div className="qwen-engine-card-top">
                            <div className="qwen-engine-title-row">
                              <strong>{engine.label}</strong>
                              <span className="qwen-engine-pill">{engine.badge}</span>
                              {engine.recommended && (
                                <span className="qwen-engine-pill recommended">Gợi ý</span>
                              )}
                            </div>
                            <span
                              className={`qwen-engine-status ${
                                engine.active
                                  ? 'active'
                                  : engine.installed
                                    ? 'installed'
                                    : 'missing'
                              }`}
                            >
                              {engine.active
                                ? 'Đang dùng'
                                : engine.installed
                                  ? 'Đã cài'
                                  : 'Chưa cài'}
                            </span>
                          </div>

                          <p className="qwen-engine-desc">{engine.description}</p>

                          <div className="qwen-engine-meta">
                            <span>Dung lượng tải: {engine.approxSize}</span>
                            {engine.installed && (
                              <span>
                                {engine.releaseTag ? `Bản ${engine.releaseTag} · ` : ''}
                                Đang chiếm {formatBytesCompact(engine.diskBytes)}
                              </span>
                            )}
                          </div>

                          {isThisInstalling && llamaInstallStatus && (
                            <div className="qwen-engine-progress">
                              <div className="qwen-engine-progress-text">
                                <span>{llamaInstallStatus.message || 'Đang tải...'}</span>
                                <strong>
                                  {llamaInstallStatus.phase === 'downloading' &&
                                  llamaInstallStatus.totalBytes
                                    ? `${formatBytesCompact(llamaInstallStatus.receivedBytes)} / ${formatBytesCompact(llamaInstallStatus.totalBytes)} (${Math.round(llamaInstallStatus.percent)}%)`
                                    : llamaInstallStatus.phase === 'extracting'
                                      ? 'Đang giải nén...'
                                      : 'Đang chuẩn bị...'}
                                </strong>
                              </div>
                              <div className="qwen-engine-progress-bar">
                                <div
                                  className="qwen-engine-progress-fill"
                                  style={{
                                    width: `${Math.max(
                                      6,
                                      Math.min(100, llamaInstallStatus.percent || 12),
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="qwen-engine-actions">
                            {isThisInstalling ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => void handleCancelLlamaInstall()}
                              >
                                <X size={13} /> Hủy tải
                              </button>
                            ) : !engine.installed ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isRowBusy}
                                onClick={() =>
                                  void handleInstallLlamaEngine(engine.variant, engine.label)
                                }
                              >
                                <Download size={13} /> Cài đặt
                              </button>
                            ) : (
                              <>
                                {!engine.active && (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={isRowBusy}
                                    onClick={() =>
                                      void handleSelectLlamaEngine(engine.variant, engine.label)
                                    }
                                  >
                                    <Check size={13} /> Sử dụng
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={isRowBusy}
                                  onClick={() =>
                                    void handleInstallLlamaEngine(engine.variant, engine.label)
                                  }
                                >
                                  <RefreshCw size={13} /> Cập nhật
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm qwen-engine-remove-btn"
                                  disabled={isRowBusy}
                                  onClick={() =>
                                    void handleUninstallLlamaEngine(engine.variant, engine.label)
                                  }
                                >
                                  <Trash2 size={13} /> Gỡ cài đặt
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="qwen-settings-grid">
                <div className="qwen-field">
                  <label>
                    {installedLlamaEngines.length >= 2
                      ? 'Chọn nhanh gói động cơ llama-server.exe đã cài'
                      : 'Động cơ llama-server.exe đang sử dụng'}
                  </label>
                  {installedLlamaEngines.length >= 2 && !showCustomLlamaDir ? (
                    <div className="qwen-field-row">
                      <SingleSelectDropdown
                        variant="compact"
                        className="qwen-input-dropdown"
                        ariaLabel="Chọn gói động cơ llama-server.exe"
                        disabled={isLlamaInstalling || Boolean(llamaActionBusy)}
                        value={
                          installedLlamaEngines.find((e) => e.active)?.variant ??
                          installedLlamaEngines[0]?.variant ??
                          ''
                        }
                        onChange={(val) => {
                          if (val === '__custom__') {
                            setShowCustomLlamaDir(true);
                            return;
                          }
                          const chosen = installedLlamaEngines.find((eng) => eng.variant === val);
                          if (chosen) {
                            void handleSelectLlamaEngine(chosen.variant, chosen.label);
                          }
                        }}
                        options={[
                          ...installedLlamaEngines.map((eng) => ({
                            value: eng.variant,
                            label: `${eng.label}${eng.releaseTag ? ` (${eng.releaseTag})` : ''}${eng.active ? ' · Đang dùng' : ''}`,
                          })),
                          { value: '__custom__', label: 'Chọn thư mục tùy chỉnh khác...' },
                        ]}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        title="Chọn thư mục tùy chỉnh thủ công"
                        onClick={() => setShowCustomLlamaDir(true)}
                      >
                        <FolderOpen size={13} /> Tùy chỉnh
                      </button>
                    </div>
                  ) : installedLlamaEngines.length === 1 && !showCustomLlamaDir ? (
                    <div className="qwen-field-row">
                      <div
                        className="qwen-input"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          opacity: 0.95,
                        }}
                        title={installedLlamaEngines[0].installDir}
                      >
                        <span>
                          Đã tự động chọn: <strong>{installedLlamaEngines[0].label}</strong>
                          {installedLlamaEngines[0].releaseTag
                            ? ` (${installedLlamaEngines[0].releaseTag})`
                            : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowCustomLlamaDir(true)}
                      >
                        <FolderOpen size={13} /> Đổi thư mục
                      </button>
                    </div>
                  ) : (
                    <div className="qwen-field-row">
                      <input
                        className="qwen-input"
                        value={cfgDraft.llamaDir}
                        onChange={(e) => setCfgDraft({ ...cfgDraft, llamaDir: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void pickDirectory((p) => setCfgDraft({ ...cfgDraft, llamaDir: p }))
                        }
                      >
                        <FolderOpen size={13} /> Chọn
                      </button>
                      {installedLlamaEngines.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setShowCustomLlamaDir(false)}
                        >
                          Dùng danh sách
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="qwen-field">
                  <label>
                    {localModels && localModels.models.length > 0
                      ? `Tệp Model Qwen (.gguf) — Đã phát hiện ${localModels.models.length} tệp`
                      : 'Tệp Model Qwen (.gguf)'}
                  </label>
                  {localModels && localModels.models.length > 0 && !showCustomModelInput ? (
                    <div className="qwen-field-row">
                      <SingleSelectDropdown
                        variant="compact"
                        className="qwen-input-dropdown"
                        ariaLabel="Chọn tệp Model Qwen (.gguf)"
                        value={cfgDraft.modelPath}
                        onChange={(val) => {
                          if (val === '__custom__') {
                            setShowCustomModelInput(true);
                            return;
                          }
                          const found = localModels.models.find((m) => m.path === val);
                          void handleQuickSelectModelPath(val, found?.companionMmproj ?? null);
                        }}
                        options={[
                          ...(!localModels.models.some((m) => m.path === cfgDraft.modelPath) && cfgDraft.modelPath
                            ? [{ value: cfgDraft.modelPath, label: cfgDraft.modelPath }]
                            : []),
                          ...localModels.models.map((m) => ({
                            value: m.path,
                            label: `${m.fileName} (${formatBytesCompact(m.sizeBytes)})`,
                          })),
                          { value: '__custom__', label: 'Chọn tệp .gguf từ thư mục khác...' },
                        ]}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        title="Quét lại các tệp .gguf trên máy"
                        onClick={() => void refreshLocalModels()}
                      >
                        <RefreshCw size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void pickGgufFile((p) => void handleQuickSelectModelPath(p))
                        }
                      >
                        <FolderOpen size={13} /> Chọn khác
                      </button>
                    </div>
                  ) : (
                    <div className="qwen-field-row">
                      <input
                        className="qwen-input"
                        value={cfgDraft.modelPath}
                        onChange={(e) => setCfgDraft({ ...cfgDraft, modelPath: e.target.value })}
                        placeholder="Chưa có tệp .gguf — tải nhanh 1-click bên dưới hoặc bấm Chọn"
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void pickGgufFile((p) => void handleQuickSelectModelPath(p))
                        }
                      >
                        <FolderOpen size={13} /> Chọn
                      </button>
                      {localModels && localModels.models.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setShowCustomModelInput(false)}
                        >
                          Dùng danh sách
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Khối tải nhanh Model Qwen (.gguf) 1-click cho người dùng không rành hoặc muốn tải thêm */}
                <div className="qwen-field full">
                  <div className="qwen-engine-manager" style={{ marginTop: 4 }}>
                    <div className="qwen-engine-manager-head">
                      <div>
                        <h4>Tải nhanh Model Qwen (.gguf) 1-click — Tự động chọn đường dẫn</h4>
                        <p>
                          Tải trực tiếp tệp model Qwen chính thức vào{' '}
                          <code>{localModels?.managedModelsDir || 'AMD+ Qwen Models'}</code> và tự
                          động cấu hình ngay sau khi tải xong (không cần tìm hay chọn file thủ
                          công).
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isModelDownloading}
                        onClick={() => void refreshLocalModels()}
                      >
                        <RefreshCw size={13} /> Quét lại model
                      </button>
                    </div>

                    <div className="qwen-engine-grid">
                      {(localModels?.presets ?? []).map((preset) => {
                        const isThisDownloading =
                          isModelDownloading && modelDownloadStatus?.presetId === preset.id;
                        const isPresetBusy =
                          modelDownloadBusy === preset.id || isModelDownloading;
                        const isActiveModel =
                          Boolean(preset.installedPath) &&
                          cfgDraft.modelPath.trim().toLowerCase() ===
                            (preset.installedPath ?? '').trim().toLowerCase();
                        return (
                          <div
                            key={preset.id}
                            className={`qwen-engine-card${isActiveModel ? ' is-active' : ''}${
                              preset.installed ? ' is-installed' : ''
                            }`}
                          >
                            <div className="qwen-engine-card-top">
                              <div className="qwen-engine-title-row">
                                <strong>{preset.label}</strong>
                                <span className="qwen-engine-pill">{preset.badge}</span>
                                {preset.recommended && (
                                  <span className="qwen-engine-pill recommended">Gợi ý</span>
                                )}
                              </div>
                              <span
                                className={`qwen-engine-status ${
                                  isActiveModel
                                    ? 'active'
                                    : preset.installed
                                      ? 'installed'
                                      : 'missing'
                                }`}
                              >
                                {isActiveModel
                                  ? 'Đang dùng'
                                  : preset.installed
                                    ? 'Đã có sẵn'
                                    : 'Chưa tải'}
                              </span>
                            </div>
                            <p className="qwen-engine-desc">{preset.description}</p>
                            <div className="qwen-engine-meta">
                              <span>Dung lượng: {preset.approxSize}</span>
                              <span>Tệp: {preset.fileName}</span>
                            </div>

                            {isThisDownloading && modelDownloadStatus && (
                              <div className="qwen-engine-progress">
                                <div className="qwen-engine-progress-text">
                                  <span>{modelDownloadStatus.message || 'Đang tải model...'}</span>
                                  <strong>
                                    {modelDownloadStatus.totalBytes
                                      ? `${formatBytesCompact(modelDownloadStatus.receivedBytes)} / ${formatBytesCompact(modelDownloadStatus.totalBytes)} (${Math.round(modelDownloadStatus.percent)}%)`
                                      : formatBytesCompact(modelDownloadStatus.receivedBytes)}
                                  </strong>
                                </div>
                                <div className="qwen-engine-progress-bar">
                                  <div
                                    className="qwen-engine-progress-fill"
                                    style={{
                                      width: `${Math.max(
                                        4,
                                        Math.min(100, modelDownloadStatus.percent || 8),
                                      )}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}

                            <div className="qwen-engine-actions">
                              {isThisDownloading ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => void handleCancelModelDownload()}
                                >
                                  <X size={13} /> Hủy tải
                                </button>
                              ) : preset.installed && preset.installedPath ? (
                                !isActiveModel ? (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={isPresetBusy}
                                    onClick={() =>
                                      void handleQuickSelectModelPath(preset.installedPath!)
                                    }
                                  >
                                    <Check size={13} /> Sử dụng ngay
                                  </button>
                                ) : (
                                  <span style={{ fontSize: 12, color: '#10b981', fontWeight: 600 }}>
                                    Đang được chọn mặc định
                                  </span>
                                )
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={isPresetBusy}
                                  onClick={() =>
                                    void handleDownloadQuickModel(preset.id, preset.label)
                                  }
                                >
                                  <Download size={13} /> Tải &amp; Tự chọn
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="qwen-field">
                  <label>Tệp Vision Projector mmproj (.gguf — tuỳ chọn để đọc ảnh)</label>
                  <div className="qwen-field-row">
                    <input
                      className="qwen-input"
                      value={cfgDraft.mmprojPath}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, mmprojPath: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        void pickGgufFile((p) => setCfgDraft({ ...cfgDraft, mmprojPath: p }))
                      }
                    >
                      <FolderOpen size={13} /> Chọn
                    </button>
                  </div>
                </div>
                <div className="qwen-field">
                  <label>Cổng llama-server</label>
                  <input
                    type="number"
                    className="qwen-input"
                    value={cfgDraft.port}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, port: Number(e.target.value) || 8080 })
                    }
                  />
                </div>
                <div className="qwen-field">
                  <label>Cửa sổ ngữ cảnh (Context tokens)</label>
                  <input
                    type="number"
                    className="qwen-input"
                    value={cfgDraft.ctx}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, ctx: Number(e.target.value) || 131072 })
                    }
                  />
                </div>
                <div className="qwen-field">
                  <label>Bộ đệm MoE Cache (MiB) / Luồng CPU</label>
                  <div className="qwen-field-row">
                    <input
                      type="number"
                      className="qwen-input"
                      value={cfgDraft.moeCacheMib}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, moeCacheMib: Number(e.target.value) || 0 })
                      }
                      title="MoE Cache MiB"
                    />
                    <input
                      type="number"
                      className="qwen-input"
                      value={cfgDraft.threads}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, threads: Number(e.target.value) || 6 })
                      }
                      title="Số luồng CPU"
                    />
                  </div>
                </div>
              </div>
              </>
            )}

            <div className="qwen-settings-grid">
              <div className="qwen-field">
                <label>Tên trợ lý</label>
                <input
                  className="qwen-input"
                  value={cfgDraft.assistantName}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, assistantName: e.target.value })}
                />
              </div>
              <div className="qwen-field">
                <label>Tên của bạn (hiển thị ở lời chào)</label>
                <input
                  className="qwen-input"
                  value={cfgDraft.userName}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, userName: e.target.value })}
                />
              </div>
              <div className="qwen-field full">
                <label>Lời dặn hệ thống (System Prompt — để trống để dùng mặc định tiếng Việt)</label>
                <textarea
                  className="qwen-textarea"
                  rows={4}
                  value={cfgDraft.systemPrompt}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, systemPrompt: e.target.value })}
                  placeholder="Để trống để dùng System Prompt tối ưu sẵn của AMD+ Qwen..."
                />
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Modal tạo Dự án mới */}
      {projectModalOpen && (
        <div className="modal-overlay" onClick={() => setProjectModalOpen(false)}>
          <div className="modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Tạo Dự Án Qwen Mới</h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => setProjectModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="qwen-field">
                <label>Tên dự án</label>
                <input
                  className="qwen-input"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Ví dụ: Thiết kế hệ thống, Báo giá khách hàng..."
                />
              </div>
              <div className="qwen-field">
                <label>Thư mục con (tuỳ chọn)</label>
                <input
                  className="qwen-input"
                  value={projFolder}
                  onChange={(e) => setProjFolder(e.target.value)}
                  placeholder="ví dụ: du-an-web"
                />
              </div>
              <div className="qwen-field">
                <label>Lời dặn riêng cho dự án</label>
                <textarea
                  className="qwen-textarea"
                  rows={4}
                  value={projInstr}
                  onChange={(e) => setProjInstr(e.target.value)}
                  placeholder="Qwen sẽ luôn tuân thủ hướng dẫn này trong mọi cuộc trò chuyện của dự án."
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setProjectModalOpen(false)}
              >
                Huỷ
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!projName.trim()}
                onClick={() => void handleSaveProject()}
              >
                Lưu dự án
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default QwenPage;

import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import {
  AlertOctagon,
  AlertTriangle,
  Copy,
  Download,
  Eraser,
  FileText,
  FolderOpen,
  Info,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import {
  getLogSnapshot,
  openLogDirectory,
  type LogClearMarker,
  type LogSnapshot,
} from '../services/logService';
import { useToastState } from '../hooks/useToastState';
import { VirtualList } from '../components/VirtualList';
import { subscribeUiTick } from '../utils/uiTicker';
import './SystemLogsPage.css';

type LevelKey = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE' | 'OTHER';
type LevelFilter = 'ALL' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';

interface ParsedLine {
  index: number;
  time: string;
  level: LevelKey;
  module: string;
  message: string;
  raw: string;
}

const LINE_RE = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:[+-]\d{2}:\d{2}|Z)?)\s+(ERROR|WARN|INFO|DEBUG|TRACE)\s+(.*)$/;
const MODULE_RE = /^\[([^\]]{1,48})\]\s*(.*)$/s;
const LINE_LIMIT_OPTIONS = ['200', '500', '1000', '2000', '5000'];
const POLL_INTERVAL_MS = 2000;
const SEARCH_DEBOUNCE_MS = 200;
const MAX_RENDERED_LINES = 5000;

const LEVEL_META: Record<LevelKey, { label: string; icon: LucideIcon | null }> = {
  ERROR: { label: 'ERROR', icon: AlertOctagon },
  WARN: { label: 'WARN', icon: AlertTriangle },
  INFO: { label: 'INFO', icon: Info },
  DEBUG: { label: 'DEBUG', icon: null },
  TRACE: { label: 'TRACE', icon: null },
  OTHER: { label: '—', icon: null },
};

/** Gộp các dòng tiếp nối (stack trace, JSON nhiều dòng) vào dòng nhật ký phía trước. */
function parseLog(content: string): ParsedLine[] {
  const result: ParsedLine[] = [];
  const lines = content.split(/\r?\n/);
  for (const raw of lines) {
    if (!raw) continue;
    const match = LINE_RE.exec(raw);
    if (match) {
      const [, time, level, rest] = match;
      const moduleMatch = MODULE_RE.exec(rest);
      result.push({
        index: result.length,
        time,
        level: level as LevelKey,
        module: moduleMatch ? moduleMatch[1] : '',
        message: moduleMatch ? moduleMatch[2] : rest,
        raw,
      });
    } else if (result.length > 0) {
      const last = result[result.length - 1];
      last.message += `\n${raw}`;
      last.raw += `\n${raw}`;
    } else {
      result.push({ index: 0, time: '', level: 'OTHER', module: '', message: raw, raw });
    }
  }
  return result;
}

function shortTime(time: string): string {
  if (!time) return '';
  const match = /T(\d{2}:\d{2}:\d{2})(\.\d{1,3})?/.exec(time);
  const datePart = time.slice(5, 10);
  return match ? `${datePart} ${match[1]}${match[2] ?? ''}` : time;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function SystemLogsPage() {
  const [snapshot, setSnapshot] = useState<LogSnapshot | null>(null);
  const [rawContent, setRawContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [lineLimit, setLineLimit] = useState('500');
  const [level, setLevel] = useState<LevelFilter>('ALL');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useToastState('', 'error');
  const [notice, setNotice] = useToastState('', 'success');
  const revisionRef = useRef<string | undefined>(undefined);
  const clearMarkerRef = useRef<LogClearMarker | null>(null);
  const inFlightRef = useRef(false);
  const versionRef = useRef(0);
  const viewRef = useRef<HTMLDivElement>(null);
  const stickBottomRef = useRef(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchDraft.trim().toLowerCase()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const load = useCallback(async (force: boolean) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const version = versionRef.current;
    if (force) setLoading(true);
    try {
      const next = await getLogSnapshot(
        fileName || undefined,
        Number.parseInt(lineLimit, 10),
        force ? undefined : revisionRef.current,
        clearMarkerRef.current ?? undefined,
      );
      if (version !== versionRef.current) return;
      setSnapshot(next);
      setError('');
      revisionRef.current = next.content_revision ?? undefined;
      const marker = clearMarkerRef.current;
      if (marker && (marker.file_identity !== next.file_identity || next.file_size < marker.offset)) {
        clearMarkerRef.current = null;
      }
      if (next.content !== null) setRawContent(next.content);
    } catch (cause) {
      if (version === versionRef.current) setError(String(cause));
    } finally {
      inFlightRef.current = false;
      if (version === versionRef.current) setLoading(false);
    }
  }, [fileName, lineLimit]);

  useEffect(() => {
    versionRef.current++;
    revisionRef.current = undefined;
    clearMarkerRef.current = null;
    void load(true);
  }, [load]);

  // Theo dõi trực tiếp: dùng ticker chung, tự dừng khi cửa sổ ẩn; nhờ content_revision nên không đọc lại khi không đổi.
  useEffect(() => {
    if (!live) return;
    return subscribeUiTick(() => {
      void load(false);
    }, Math.max(1, Math.round(POLL_INTERVAL_MS / 1000)));
  }, [live, load]);

  const parsed = useMemo(() => parseLog(rawContent), [rawContent]);

  const counts = useMemo(() => {
    const result = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
    for (const line of parsed) {
      if (line.level in result) result[line.level as keyof typeof result] += 1;
    }
    return result;
  }, [parsed]);

  const filtered = useMemo(() => {
    const list = parsed.filter((line) => {
      if (level !== 'ALL') {
        if (level === 'DEBUG' ? !(line.level === 'DEBUG' || line.level === 'TRACE') : line.level !== level) {
          return false;
        }
      }
      if (search && !line.raw.toLowerCase().includes(search)) return false;
      return true;
    });
    return list.length > MAX_RENDERED_LINES ? list.slice(-MAX_RENDERED_LINES) : list;
  }, [parsed, level, search]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !stickBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      view.scrollTop = view.scrollHeight;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [filtered]);

  const fileOptions = useMemo(() => (snapshot?.available_files ?? []).map((file) => ({
    value: file.log_file_name,
    label: `${file.log_file_name} · ${formatBytes(file.file_size)}`,
  })), [snapshot?.available_files]);

  const levelOptions = useMemo(() => [
    { value: 'ALL', label: `Tất cả cấp độ (${parsed.length})` },
    { value: 'ERROR', label: `ERROR (${counts.ERROR})` },
    { value: 'WARN', label: `WARN (${counts.WARN})` },
    { value: 'INFO', label: `INFO (${counts.INFO})` },
    { value: 'DEBUG', label: `DEBUG/TRACE (${counts.DEBUG})` },
  ], [parsed.length, counts]);

  const visibleText = useCallback(() => filtered.map((line) => line.raw).join('\n'), [filtered]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(visibleText());
      setNotice(`Đã sao chép ${filtered.length} dòng nhật ký.`);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleExport = async () => {
    try {
      const base = (snapshot?.log_file_name || 'app.log').replace(/\.log.*$/, '');
      const path = await save({
        defaultPath: `amd-${base}-${new Date().toISOString().slice(0, 10)}.log`,
        filters: [{ name: 'Log', extensions: ['log', 'txt'] }],
      });
      if (!path) return;
      await writeTextFile(path, visibleText());
      setNotice(`Đã xuất ${filtered.length} dòng ra ${path}`);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleClearView = () => {
    if (snapshot) {
      clearMarkerRef.current = { file_identity: snapshot.file_identity, offset: snapshot.file_size };
      revisionRef.current = undefined;
    }
    setRawContent('');
    setNotice('Đã làm trống khung xem. Chỉ hiển thị các dòng mới phát sinh (tệp gốc không bị xóa).');
  };

  const handleOpenDir = async () => {
    try {
      await openLogDirectory();
    } catch (cause) {
      setError(String(cause));
    }
  };

  const updatedAt = snapshot?.modified_at_ms ? new Date(snapshot.modified_at_ms).toLocaleString('vi-VN') : '–';

  return (
    <main className="main-content system-logs-page" aria-label="Nhật ký hệ thống">
      <PageTitleStrip
        title="Nhật ký"
        handbookId="system-logs"
        subtitle="Theo dõi nhật ký vận hành của AMD+ theo thời gian thực để chẩn đoán lỗi và bảo trì."
        rightSlot={(
          <div className="logs-actions">
            <button type="button" className={`btn ${live ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setLive((v) => !v)}>
              {live ? <Pause size={14} /> : <Play size={14} />} {live ? 'Đang theo dõi' : 'Theo dõi trực tiếp'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void load(true)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : undefined} /> Làm mới
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void handleOpenDir()}>
              <FolderOpen size={14} /> Mở thư mục
            </button>
          </div>
        )}
      />

      <section className="logs-summary">
        {(['ERROR', 'WARN', 'INFO'] as const).map((key) => {
          const Icon = LEVEL_META[key].icon ?? Info;
          return (
            <button
              key={key}
              type="button"
              className={`logs-summary-card level-${key.toLowerCase()}${level === key ? ' is-active' : ''}`}
              onClick={() => setLevel(level === key ? 'ALL' : key)}
            >
              <span className="logs-summary-icon"><Icon size={16} /></span>
              <span className="logs-summary-value">{counts[key]}</span>
              <span className="logs-summary-label">{key}</span>
            </button>
          );
        })}
        <div className="logs-summary-file">
          <FileText size={15} />
          <div>
            <div className="logs-summary-file-name">{snapshot?.log_file_name ?? '–'}</div>
            <div className="logs-summary-file-meta">
              {snapshot ? `${formatBytes(snapshot.file_size)} · Cập nhật ${updatedAt}` : 'Đang tải…'}
            </div>
          </div>
        </div>
      </section>

      <section className="logs-toolbar">
        <label className="logs-search">
          <Search size={15} />
          <input
            value={searchDraft}
            maxLength={256}
            placeholder="Tìm trong nhật ký…"
            onChange={(event) => setSearchDraft(event.target.value)}
          />
        </label>
        {fileOptions.length > 0 ? (
          <SingleSelectDropdown variant="compact" value={fileName || snapshot?.log_file_name || ''}
            options={fileOptions} onChange={setFileName} ariaLabel="Tệp nhật ký" />
        ) : null}
        <SingleSelectDropdown variant="compact" value={level} options={levelOptions}
          onChange={(value) => setLevel(value as LevelFilter)} ariaLabel="Cấp độ" />
        <SingleSelectDropdown variant="compact" value={lineLimit}
          options={LINE_LIMIT_OPTIONS.map((value) => ({ value, label: `${value} dòng cuối` }))}
          onChange={setLineLimit} ariaLabel="Số dòng" />
        <div className="logs-toolbar-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void handleCopy()} disabled={filtered.length === 0}>
            <Copy size={14} /> Sao chép
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void handleExport()} disabled={filtered.length === 0}>
            <Download size={14} /> Xuất
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleClearView}>
            <Eraser size={14} /> Làm trống
          </button>
        </div>
      </section>

      {error ? <div className="logs-alert is-error" role="alert">{error}</div> : null}
      {notice ? <div className="logs-alert is-success">{notice}</div> : null}

      <section
        className="logs-view"
        ref={viewRef}
        onScroll={(event) => {
          const target = event.currentTarget;
          stickBottomRef.current = target.scrollHeight - target.scrollTop - target.clientHeight <= 32;
        }}
      >
        {filtered.length === 0 ? (
          <div className="logs-empty">
            <ScrollText size={28} />
            <p>{loading ? 'Đang tải nhật ký…' : parsed.length ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có nhật ký.'}</p>
          </div>
        ) : filtered.length > 100 ? (
          <VirtualList
            items={filtered}
            getKey={(line) => `${line.index}-${line.time}`}
            rowHeight={28}
            gap={0}
            overscan={12}
            virtualizeAbove={100}
            useParentScroll
            className="logs-virtual-list"
            renderItem={(line) => (
              <div className={`logs-line level-${line.level.toLowerCase()}`} style={{ display: 'grid', gridTemplateColumns: '112px 68px 180px 1fr', alignItems: 'baseline', gap: 8, padding: '3px 8px', borderBottom: '1px solid var(--border-subtle, rgba(127,127,127,0.08))' }}>
                <span className="logs-col-time">{shortTime(line.time)}</span>
                <span className="logs-col-level"><span className="logs-level-badge">{LEVEL_META[line.level].label}</span></span>
                <span className="logs-col-module">{line.module ? <span className="logs-module">{line.module}</span> : null}</span>
                <span className="logs-col-message">{line.message}</span>
              </div>
            )}
          />
        ) : (
          <table className="logs-table">
            <tbody>
              {filtered.map((line) => (
                <tr key={`${line.index}-${line.time}`} className={`logs-line level-${line.level.toLowerCase()}`}>
                  <td className="logs-col-time">{shortTime(line.time)}</td>
                  <td className="logs-col-level"><span className="logs-level-badge">{LEVEL_META[line.level].label}</span></td>
                  <td className="logs-col-module">{line.module ? <span className="logs-module">{line.module}</span> : null}</td>
                  <td className="logs-col-message">{line.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer className="logs-footer">
        {snapshot ? (
          <>Thư mục: <code>{snapshot.log_dir_path}</code> · Hiển thị {filtered.length.toLocaleString('vi-VN')} / {parsed.length.toLocaleString('vi-VN')} dòng · Nhật ký tự giữ 3 ngày</>
        ) : null}
      </footer>
    </main>
  );
}

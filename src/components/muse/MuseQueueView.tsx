import { useEffect, useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  Ban,
  Clock3,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount, MuseAsset, MuseJob } from '../../types/muse';
import { MuseAvatar } from './MuseAvatar';
import { subscribeUiTick } from '../../utils/uiTicker';

interface MuseQueueViewProps {
  jobs: MuseJob[];
  accounts: MuseAccount[];
  assets: MuseAsset[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
  isActive?: boolean;
}

type QueueFilterKey =
  | 'all'
  | 'chat'
  | 'running'
  | 'waiting'
  | 'needs_review'
  | 'failed'
  | 'completed'
  | 'cancelled';

const FILTERS: Array<{ key: QueueFilterKey; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'chat', label: 'Hỏi đáp' },
  { key: 'running', label: 'Đang chạy' },
  { key: 'waiting', label: 'Đang chờ' },
  { key: 'needs_review', label: 'Cần xem' },
  { key: 'failed', label: 'Lỗi' },
  { key: 'completed', label: 'Xong' },
  { key: 'cancelled', label: 'Đã huỷ' },
];

function formatClockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function MuseQueueView({
  jobs,
  accounts,
  assets,
  onRefresh,
  onNotify,
  isActive = true,
}: MuseQueueViewProps) {
  const [filter, setFilter] = useState<QueueFilterKey>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailJob, setDetailJob] = useState<MuseJob | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const searchRef = useRef<HTMLInputElement | null>(null);

  const hasRunning = jobs.some((j) => j.status === 'running');
  useEffect(() => {
    if (!hasRunning || !isActive) return;
    setNow(Date.now());
    return subscribeUiTick((nowMs) => setNow(nowMs), 1);
  }, [hasRunning, isActive]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const counts = useMemo(() => {
    const c: Record<QueueFilterKey, number> = {
      all: jobs.length,
      chat: 0,
      running: 0,
      waiting: 0,
      needs_review: 0,
      failed: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const j of jobs) {
      if (j.kind === 'chat') c.chat += 1;
      if (j.status === 'running') c.running += 1;
      else if (j.status === 'queued') c.waiting += 1;
      else if (j.status === 'needs_review') c.needs_review += 1;
      else if (j.status === 'failed') c.failed += 1;
      else if (j.status === 'completed') c.completed += 1;
      else if (j.status === 'cancelled') c.cancelled += 1;
    }
    return c;
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (filter === 'chat' && j.kind !== 'chat') return false;
      if (filter === 'running' && j.status !== 'running') return false;
      if (filter === 'waiting' && j.status !== 'queued') return false;
      if (filter === 'needs_review' && j.status !== 'needs_review') return false;
      if (filter === 'failed' && j.status !== 'failed') return false;
      if (filter === 'completed' && j.status !== 'completed') return false;
      if (filter === 'cancelled' && j.status !== 'cancelled') return false;
      if (q && !j.prompt.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [jobs, filter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((j) => j.id)));
    }
  };

  const handleBulkCancel = async () => {
    let ok = 0;
    for (const id of selectedIds) {
      try {
        if (await museService.cancelJob(id)) ok += 1;
      } catch {
        // ignore per-row error
      }
    }
    setSelectedIds(new Set());
    onNotify(`Đã huỷ ${ok} lượt.`);
    await onRefresh();
  };

  const handleBulkRetry = async () => {
    let ok = 0;
    for (const id of selectedIds) {
      try {
        await museService.retryJob(id);
        ok += 1;
      } catch {
        // ignore per-row error
      }
    }
    setSelectedIds(new Set());
    onNotify(`Đã gửi lại ${ok} lượt vào hàng chờ.`);
    await onRefresh();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">Hàng chờ</h1>
          <p className="muse-page-sub">
            {counts.all} lượt · {counts.running} đang chạy · {counts.waiting} đang chờ
          </p>
        </div>
        {selectedIds.size > 0 && (
          <div className="muse-actions-row">
            <span className="muse-pill neutral">Đã chọn {selectedIds.size}</span>
            <button type="button" className="muse-btn sm" onClick={() => void handleBulkRetry()}>
              <RotateCcw size={13} /> Thử lại
            </button>
            <button
              type="button"
              className="muse-btn sm danger"
              onClick={() => void handleBulkCancel()}
            >
              <Ban size={13} /> Huỷ lượt
            </button>
          </div>
        )}
      </div>

      <div className="muse-filter-bar">
        <div className="muse-filter-pills" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`muse-filter-pill${filter === f.key ? ' active' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              <span>{f.label}</span>
              <span className="muse-filter-pill-count">{counts[f.key]}</span>
            </button>
          ))}
        </div>

        <div className="muse-search-box">
          <Search size={14} className="muse-search-icon" />
          <input
            ref={searchRef}
            className="muse-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm prompt (Ctrl+F)"
          />
        </div>
      </div>

      <div className="muse-glass-card muse-queue-table">
        <div className="muse-queue-head">
          <input
            type="checkbox"
            checked={filtered.length > 0 && selectedIds.size === filtered.length}
            onChange={toggleAllVisible}
            aria-label="Chọn tất cả lượt đang hiển thị"
          />
          <span>Kết quả</span>
          <span>Prompt</span>
          <span>Trạng thái</span>
          <span>Tài khoản</span>
          <span>Giờ</span>
          <span style={{ textAlign: 'right' }}>Thời lượng</span>
        </div>

        <div className="muse-scroll">
          {filtered.length === 0 ? (
            <div className="muse-empty">
              <div className="muse-empty-icon">
                <Clock3 size={24} />
              </div>
              <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Chưa có lượt nào khớp bộ lọc</div>
              <div style={{ fontSize: 13 }}>
                Gửi prompt mới tại Trò chuyện hoặc tạo Lô hàng loạt để bắt đầu.
              </div>
            </div>
          ) : (
            filtered.map((j) => {
              const acc = j.accountId ? accById.get(j.accountId) : undefined;
              const firstAsset = j.assetIds
                .map((id) => assetById.get(id))
                .find((x): x is MuseAsset => Boolean(x));
              const running = j.status === 'running';
              const elapsedMs = j.startedAtMs
                ? (j.finishedAtMs ?? (running ? now : j.createdAtMs)) - j.startedAtMs
                : 0;
              const statusTone =
                j.status === 'completed'
                  ? 'ok'
                  : running
                    ? 'accent'
                    : j.status === 'failed'
                      ? 'danger'
                      : j.status === 'needs_review'
                        ? 'attention'
                        : 'neutral';
              const statusLabel =
                j.status === 'running'
                  ? 'Muse đang tạo'
                  : j.status === 'completed'
                    ? 'Xong'
                    : j.status === 'queued'
                      ? 'Đang chờ'
                      : j.status === 'failed'
                        ? 'Lỗi'
                        : j.status === 'needs_review'
                          ? 'Cần xem'
                          : 'Đã huỷ';

              return (
                <div
                  key={j.id}
                  className="muse-queue-row"
                  onClick={() => setDetailJob(j)}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(j.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleSelect(j.id)}
                    aria-label={`Chọn lượt ${j.id}`}
                  />

                  <div className={`muse-queue-tile${running ? ' shimmer' : ''}`}>
                    {firstAsset && !firstAsset.missing ? (
                      firstAsset.kind === 'video' ? (
                        <>
                          <video src={convertFileSrc(firstAsset.localPath)} muted />
                          <span
                            style={{
                              position: 'absolute',
                              width: 24,
                              height: 24,
                              borderRadius: 999,
                              background: 'rgba(20,18,15,0.68)',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Play size={11} fill="currentColor" />
                          </span>
                          <span className="muse-duration-badge">
                            {firstAsset.durationMs
                              ? `${Math.round(firstAsset.durationMs / 1000)}s`
                              : 'Video'}
                          </span>
                        </>
                      ) : (
                        <img src={convertFileSrc(firstAsset.localPath)} alt={firstAsset.filename} />
                      )
                    ) : j.kind === 'chat' && j.responseText ? (
                      <span
                        style={{
                          padding: 6,
                          fontSize: 10.5,
                          lineHeight: 1.35,
                          color: 'var(--m-ink-2)',
                          overflow: 'hidden',
                        }}
                      >
                        {j.responseText.slice(0, 72)}
                      </span>
                    ) : running ? (
                      <>
                        <Loader2
                          size={16}
                          style={{
                            color: 'var(--m-accent-ink)',
                            animation: 'muse-spin 1s linear infinite',
                          }}
                        />
                        <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--m-ink)' }}>
                          Đang tạo
                        </span>
                      </>
                    ) : j.status === 'failed' || j.status === 'needs_review' ? (
                      <>
                        <AlertTriangle
                          size={16}
                          style={{
                            color:
                              j.status === 'failed'
                                ? 'var(--m-danger-ink)'
                                : 'var(--m-attention-ink)',
                          }}
                        />
                        <span style={{ fontSize: 10.5, fontWeight: 600 }}>{statusLabel}</span>
                      </>
                    ) : (
                      <>
                        <Clock3 size={15} style={{ color: 'var(--m-ink-3)' }} />
                        <span style={{ fontSize: 10.5, color: 'var(--m-ink-2)' }}>{statusLabel}</span>
                      </>
                    )}
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 500,
                        color: 'var(--m-ink)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {j.prompt}
                    </div>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        marginTop: 4,
                        fontSize: 11.5,
                        color: 'var(--m-ink-3)',
                      }}
                    >
                      {j.kind === 'image' ? (
                        <ImageIcon size={12} />
                      ) : j.kind === 'chat' ? (
                        <MessageSquare size={12} />
                      ) : (
                        <Film size={12} />
                      )}
                      <span>
                        {j.kind === 'image'
                          ? 'Ảnh'
                          : j.kind === 'chat'
                            ? 'Hỏi đáp'
                            : j.kind === 'video_extend'
                              ? `Kéo dài bước ${j.stepIndex ?? 1}`
                              : 'Video'}
                      </span>
                      {j.batchName && <span>· {j.batchName}</span>}
                    </div>
                  </div>

                  <div>
                    <span className={`muse-pill ${statusTone}`}>
                      <span className="muse-pill-dot" />
                      {statusLabel}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <MuseAvatar
                      avatar={acc?.avatar ?? 0}
                      alias={acc?.alias ?? j.accountAlias ?? 'Tự động'}
                      state={acc?.state ?? 'ready'}
                      size={26}
                      showStatus={false}
                    />
                    <span
                      style={{
                        fontSize: 12.5,
                        color: 'var(--m-ink)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {acc?.alias ?? j.accountAlias ?? 'Tự động'}
                    </span>
                  </div>

                  <span className="muse-mono" style={{ fontSize: 12, color: 'var(--m-ink-2)' }}>
                    {formatClockTime(j.createdAtMs)}
                  </span>

                  <span
                    className="muse-mono"
                    style={{ fontSize: 12, color: 'var(--m-ink-2)', textAlign: 'right' }}
                  >
                    {elapsedMs > 0 ? formatDuration(elapsedMs) : '—'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {detailJob && (
        <div className="muse-backdrop" onClick={() => setDetailJob(null)}>
          <div className="muse-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Chi tiết lượt Muse</h3>
              <button
                type="button"
                className="muse-icon-btn"
                onClick={() => setDetailJob(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>{detailJob.prompt}</div>
            {detailJob.responseText && (
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--m-canvas-deep)',
                  fontSize: 12.5,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {detailJob.responseText}
              </pre>
            )}
            {detailJob.errorMessage && (
              <div className="muse-banner danger" style={{ marginBottom: 0 }}>
                {detailJob.errorMessage}
              </div>
            )}
            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              {(detailJob.status === 'failed' || detailJob.status === 'cancelled') && (
                <button
                  type="button"
                  className="muse-btn primary sm"
                  onClick={async () => {
                    try {
                      await museService.retryJob(detailJob.id);
                      onNotify('Đã gửi lại lượt vào hàng chờ.');
                      setDetailJob(null);
                      await onRefresh();
                    } catch (err) {
                      onNotify(String(err), 'danger');
                    }
                  }}
                >
                  <RotateCcw size={13} /> Thử lại
                </button>
              )}
              {(detailJob.status === 'queued' || detailJob.status === 'running') && (
                <button
                  type="button"
                  className="muse-btn danger sm"
                  onClick={async () => {
                    await museService.cancelJob(detailJob.id);
                    onNotify('Đã huỷ lượt.');
                    setDetailJob(null);
                    await onRefresh();
                  }}
                >
                  <Ban size={13} /> Huỷ lượt
                </button>
              )}
              <button type="button" className="muse-btn sm" onClick={() => setDetailJob(null)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

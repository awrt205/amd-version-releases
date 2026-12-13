import { useMemo, useRef, useState } from 'react';
import { Layers, Plus, Upload, X } from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount, MuseJob } from '../../types/muse';
import { SingleSelectDropdown } from '../SingleSelectDropdown';

interface MuseBatchesViewProps {
  jobs: MuseJob[];
  accounts: MuseAccount[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
  onJumpToQueue: () => void;
}

interface BatchGroupSummary {
  id: string;
  name: string;
  total: number;
  done: number;
  running: number;
  failed: number;
  createdAtMs: number;
}

export function MuseBatchesView({
  jobs,
  accounts,
  onRefresh,
  onNotify,
  onJumpToQueue,
}: MuseBatchesViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [batchName, setBatchName] = useState('');
  const [kind, setKind] = useState<'image' | 'video' | 'chat'>('video');
  const [accountId, setAccountId] = useState('');
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const batches = useMemo<BatchGroupSummary[]>(() => {
    const map = new Map<string, BatchGroupSummary>();
    for (const j of jobs) {
      if (!j.batchId) continue;
      let g = map.get(j.batchId);
      if (!g) {
        g = {
          id: j.batchId,
          name: j.batchName?.trim() || `Lô ${j.batchId.slice(-6)}`,
          total: 0,
          done: 0,
          running: 0,
          failed: 0,
          createdAtMs: j.createdAtMs,
        };
        map.set(j.batchId, g);
      }
      g.total += 1;
      if (j.status === 'completed') g.done += 1;
      if (j.status === 'running' || j.status === 'queued') g.running += 1;
      if (j.status === 'failed') g.failed += 1;
      if (j.createdAtMs > g.createdAtMs) g.createdAtMs = j.createdAtMs;
    }
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [jobs]);

  const parsedPrompts = useMemo(
    () =>
      rawText
        .split(/\r?\n/)
        .map((line) => line.replace(/^"(.*)"$/, '$1').trim())
        .filter(Boolean),
    [rawText],
  );

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    // Bỏ dòng header CSV nếu có
    const cleaned =
      file.name.toLowerCase().endsWith('.csv') && lines[0]?.toLowerCase().startsWith('prompt')
        ? lines.slice(1)
        : lines;
    setRawText(cleaned.join('\n'));
    if (!batchName.trim()) {
      setBatchName(file.name.replace(/\.(txt|csv)$/i, ''));
    }
  };

  const handleCreateBatch = async () => {
    if (parsedPrompts.length === 0 || busy) return;
    setBusy(true);
    try {
      const created = await museService.submitBatch({
        kind,
        prompts: parsedPrompts,
        accountId: accountId || null,
        batchName: batchName.trim() || null,
      });
      onNotify(`Đã tạo lô "${batchName.trim() || 'Lô mới'}" với ${created.length} lượt.`);
      setModalOpen(false);
      setBatchName('');
      setRawText('');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">Hàng loạt</h1>
          <p className="muse-page-sub">
            Nhập danh sách prompt từ tệp .txt hoặc .csv, kiểm từng dòng rồi phân bổ đều cho các tài
            khoản
          </p>
        </div>
        <button type="button" className="muse-btn primary" onClick={() => setModalOpen(true)}>
          <Plus size={15} /> Lô mới
        </button>
      </div>

      <div className="muse-scroll">
        {batches.length === 0 ? (
          <div className="muse-empty">
            <div className="muse-empty-icon">
              <Layers size={24} />
            </div>
            <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Chưa có lô nào</div>
            <div style={{ fontSize: 13, maxWidth: 420 }}>
              Một lô có thể chứa hàng trăm prompt từ tệp TXT/CSV. Hệ thống tự chia đều cho các tài
              khoản Muse đang rảnh.
            </div>
            <button type="button" className="muse-btn primary" onClick={() => setModalOpen(true)}>
              <Plus size={15} /> Tạo lô mới
            </button>
          </div>
        ) : (
          <div className="muse-batches-grid">
            {batches.map((b) => {
              const isRunning = b.running > 0;
              const tone = isRunning ? 'accent' : b.failed > 0 && b.done === 0 ? 'danger' : 'ok';
              const label = isRunning ? 'Đang chạy' : 'Xong';
              const d = new Date(b.createdAtMs);
              const timeStr = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
              const dateStr = d.toLocaleDateString('vi-VN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              });
              return (
                <article
                  key={b.id}
                  className="muse-glass-card muse-batch-card"
                  onClick={onJumpToQueue}
                >
                  <div className="muse-batch-icon">
                    <Layers size={20} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 14.5,
                        fontWeight: 600,
                        color: 'var(--m-ink)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {b.name}
                    </div>
                    <div
                      style={{
                        marginTop: 5,
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12.5,
                        color: 'var(--m-ink-2)',
                      }}
                    >
                      <span className={`muse-pill ${tone}`}>
                        <span className="muse-pill-dot" />
                        {label}
                      </span>
                      <span>
                        {b.done}/{b.total} xong
                      </span>
                      {b.failed > 0 && (
                        <span style={{ color: 'var(--m-danger-ink)' }}>· {b.failed} lỗi</span>
                      )}
                      <span className="muse-mono" style={{ fontSize: 11.5 }}>
                        · {timeStr} · {dateStr}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="muse-backdrop" onClick={() => setModalOpen(false)}>
          <div className="muse-dialog wide" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Tạo lô hàng loạt mới</h3>
              <button
                type="button"
                className="muse-icon-btn"
                onClick={() => setModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px 200px', gap: 10 }}>
              <input
                className="muse-input"
                placeholder="Tên lô (ví dụ: Video bài giảng B-roll)"
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
              />
              <SingleSelectDropdown
                className="muse-dropdown muse-dropdown-full"
                value={kind}
                onChange={(v) => setKind(v as 'image' | 'video' | 'chat')}
                ariaLabel="Loại tác vụ lô"
                options={[
                  { value: 'image', label: 'Ảnh' },
                  { value: 'video', label: 'Video' },
                  { value: 'chat', label: 'Hỏi đáp' },
                ]}
              />
              <SingleSelectDropdown
                className="muse-dropdown muse-dropdown-full"
                value={accountId}
                onChange={setAccountId}
                ariaLabel="Phân phối tài khoản"
                options={[
                  { value: '', label: 'Tự động chia đều' },
                  ...accounts.map((a) => ({
                    value: a.id,
                    label: a.alias,
                  })),
                ]}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, color: 'var(--m-ink-2)' }}>
                Mỗi dòng là 1 prompt ({parsedPrompts.length} dòng hợp lệ)
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.csv"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                className="muse-btn sm"
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={13} /> Chọn tệp .txt / .csv
              </button>
            </div>

            <textarea
              className="muse-textarea"
              rows={9}
              placeholder="Dán danh sách prompt tại đây (mỗi dòng 1 lượt)…"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />

            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="muse-btn" onClick={() => setModalOpen(false)}>
                Huỷ
              </button>
              <button
                type="button"
                className="muse-btn primary"
                disabled={busy || parsedPrompts.length === 0}
                onClick={() => void handleCreateBatch()}
              >
                {busy ? 'Đang tạo…' : `Bắt đầu chạy (${parsedPrompts.length} lượt)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

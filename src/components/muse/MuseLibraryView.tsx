import { useEffect, useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import {
  Copy,
  Download,
  FileWarning,
  Clapperboard,
  FolderOpen,
  Heart,
  Images,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount, MuseAsset, MuseJob } from '../../types/muse';
import { SingleSelectDropdown } from '../SingleSelectDropdown';

interface MuseLibraryViewProps {
  assets: MuseAsset[];
  jobs: MuseJob[];
  accounts: MuseAccount[];
  initialAsset: MuseAsset | null;
  onClearInitialAsset: () => void;
  /** Mở tab Studio với các mục này được chọn sẵn. */
  onOpenStudioWithAssets?: (assetIds: string[]) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

export function MuseLibraryView({
  assets,
  jobs,
  accounts,
  initialAsset,
  onClearInitialAsset,
  onOpenStudioWithAssets,
  onRefresh,
  onNotify,
}: MuseLibraryViewProps) {
  const [kind, setKind] = useState<'all' | 'image' | 'video'>('all');
  const [batchFilter, setBatchFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const [search, setSearch] = useState('');
  const [rescanning, setRescanning] = useState(false);
  const [syncingRemote, setSyncingRemote] = useState(false);
  const [lightbox, setLightbox] = useState<MuseAsset | null>(initialAsset);
  const [extendSteps, setExtendSteps] = useState(2);
  const [extending, setExtending] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialAsset) setLightbox(initialAsset);
  }, [initialAsset]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && lightbox) {
        setLightbox(null);
        onClearInitialAsset();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, onClearInitialAsset]);

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const batchOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const j of jobs) {
      if (j.batchId && !m.has(j.batchId)) {
        m.set(j.batchId, j.batchName?.trim() || `Lô ${j.batchId.slice(-6)}`);
      }
    }
    return Array.from(m.entries());
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (a.kind === 'file') return false;
      if (kind !== 'all' && a.kind !== kind) return false;
      if (onlyFav && !a.favorite) return false;
      if (accountFilter && a.accountId !== accountFilter) return false;
      const job = jobById.get(a.jobId);
      if (batchFilter && job?.batchId !== batchFilter) return false;
      if (q) {
        const hay = `${a.filename} ${job?.prompt ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, kind, onlyFav, accountFilter, batchFilter, search, jobById]);

  const handleRescan = async () => {
    setRescanning(true);
    try {
      const r = await museService.rescanLibrary();
      onNotify(`Quét lại xong: ${r.available} tệp sẵn sàng · ${r.missing} tệp thiếu trên ổ đĩa.`);
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setRescanning(false);
    }
  };

  const handleSyncRemote = async () => {
    if (syncingRemote) return;
    setSyncingRemote(true);
    try {
      const r = await museService.syncRemoteMedia(accountFilter || null);
      if (r.importedCount > 0) {
        onNotify(
          `Đã kéo thành công ${r.importedCount} ảnh/video mới từ Muse về Thư viện (${r.skippedExisting} tệp đã có).`,
        );
      } else if (r.errors.length > 0) {
        onNotify(`Không kéo được tệp mới: ${r.errors.join(' · ')}`, 'danger');
      } else {
        onNotify(
          `Thư viện đã đầy đủ (đã kiểm tra ${r.accountsChecked} tài khoản, ${r.skippedExisting} tệp đã đồng bộ).`,
        );
      }
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setSyncingRemote(false);
    }
  };

  const handleToggleFav = async (asset: MuseAsset) => {
    try {
      await museService.toggleAssetFavorite(asset.id, !asset.favorite);
      if (lightbox?.id === asset.id) {
        setLightbox({ ...asset, favorite: !asset.favorite });
      }
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    }
  };

  const handleTrash = async (asset: MuseAsset) => {
    try {
      await museService.deleteAsset(asset.id);
      if (lightbox?.id === asset.id) {
        setLightbox(null);
        onClearInitialAsset();
      }
      onNotify('Đã chuyển tệp vào thùng rác hệ thống.');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    }
  };

  const handleExtendVideo = async (asset: MuseAsset) => {
    setExtending(true);
    try {
      await museService.startExtendChain({
        sourceAssetId: asset.id,
        mode: 'auto',
        targetSteps: extendSteps,
      });
      onNotify(`Đã bắt đầu chuỗi Kéo dài video (${extendSteps} bước).`);
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setExtending(false);
    }
  };

  const lbJob = lightbox ? jobById.get(lightbox.jobId) : undefined;
  const lbAcc = lightbox?.accountId ? accById.get(lightbox.accountId) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">Thư viện</h1>
          <p className="muse-page-sub">{filtered.length} tác phẩm</p>
        </div>
        <div className="muse-actions-row">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={syncingRemote}
            onClick={() => void handleSyncRemote()}
            title="Kéo toàn bộ ảnh & video đã tạo trên máy chạy Muse về Thư viện cục bộ"
          >
            <Download
              size={14}
              style={syncingRemote ? { animation: 'muse-spin 1s linear infinite' } : undefined}
            />
            <span>{syncingRemote ? 'Đang kéo từ Muse...' : 'Đồng bộ ảnh/video từ Muse'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={rescanning}
            onClick={() => void handleRescan()}
          >
            <RefreshCw
              size={14}
              style={rescanning ? { animation: 'muse-spin 1s linear infinite' } : undefined}
            />
            <span>Quét lại ổ đĩa</span>
          </button>
        </div>
      </div>

      <div className="muse-filter-bar">
        <div className="muse-filter-pills">
          <div className="muse-segmented">
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'all' ? ' active' : ''}`}
              onClick={() => setKind('all')}
            >
              Tất cả
            </button>
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'image' ? ' active' : ''}`}
              onClick={() => setKind('image')}
            >
              Ảnh
            </button>
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'video' ? ' active' : ''}`}
              onClick={() => setKind('video')}
            >
              Video
            </button>
          </div>

          <SingleSelectDropdown
            className="muse-dropdown muse-dropdown-pill"
            variant="compact"
            value={batchFilter}
            onChange={setBatchFilter}
            ariaLabel="Lọc theo lô"
            options={[
              { value: '', label: 'Tất cả lô' },
              ...batchOptions.map(([id, name]) => ({
                value: id,
                label: name,
              })),
            ]}
          />

          <SingleSelectDropdown
            className="muse-dropdown muse-dropdown-pill"
            variant="compact"
            value={accountFilter}
            onChange={setAccountFilter}
            ariaLabel="Lọc theo tài khoản"
            options={[
              { value: '', label: 'Tất cả tài khoản' },
              ...accounts.map((a) => ({
                value: a.id,
                label: a.alias,
              })),
            ]}
          />

          <button
            type="button"
            className={`muse-filter-pill${onlyFav ? ' active' : ''}`}
            onClick={() => setOnlyFav((v) => !v)}
          >
            <Heart size={13} fill={onlyFav ? 'currentColor' : 'none'} /> Yêu thích
          </button>
        </div>

        <div className="muse-search-box">
          <Search size={14} className="muse-search-icon" />
          <input
            ref={searchRef}
            className="muse-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo prompt (Ctrl+F)"
          />
        </div>
      </div>

      <div className="muse-scroll">
        {filtered.length === 0 ? (
          <div className="muse-empty">
            <div className="muse-empty-icon">
              <Images size={24} />
            </div>
            <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Thư viện đang trống</div>
            <div style={{ fontSize: 13 }}>
              Ảnh và video tạo xong từ Trò chuyện hoặc Hàng loạt sẽ tự động lưu tại đây.
            </div>
          </div>
        ) : (
          <div className="muse-library-grid">
            {filtered.map((a) => (
              <div
                key={a.id}
                className="muse-lib-tile"
                onClick={() => setLightbox(a)}
              >
                {a.missing ? (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      color: 'var(--m-attention-ink)',
                      fontSize: 12,
                    }}
                  >
                    <FileWarning size={22} />
                    <span>Không thấy tệp</span>
                  </div>
                ) : a.kind === 'video' ? (
                  <video src={convertFileSrc(a.localPath)} muted preload="metadata" />
                ) : (
                  <img src={convertFileSrc(a.localPath)} alt={a.filename} loading="lazy" />
                )}

                {a.kind === 'video' && (
                  <span className="muse-lib-dur">
                    <Play size={10} fill="currentColor" />
                    {a.durationMs ? `${Math.round(a.durationMs / 1000)}s` : 'Video'}
                  </span>
                )}

                {a.favorite && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 8,
                      right: 8,
                      width: 26,
                      height: 26,
                      borderRadius: 999,
                      background: 'rgba(20,18,15,0.6)',
                      color: '#ff6b81',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Heart size={13} fill="currentColor" />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {lightbox && (
        <div
          className="muse-backdrop"
          onClick={() => {
            setLightbox(null);
            onClearInitialAsset();
          }}
        >
          <div className="muse-lightbox" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                background: '#0f0e0d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 360,
                maxHeight: '88vh',
              }}
            >
              {lightbox.kind === 'video' ? (
                <video
                  src={convertFileSrc(lightbox.localPath)}
                  controls
                  autoPlay
                  style={{ maxWidth: '100%', maxHeight: '86vh' }}
                />
              ) : (
                <img
                  src={convertFileSrc(lightbox.localPath)}
                  alt={lightbox.filename}
                  style={{ maxWidth: '100%', maxHeight: '86vh', objectFit: 'contain' }}
                />
              )}
            </div>

            <div
              style={{
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                overflowY: 'auto',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>{lightbox.filename}</strong>
                <button
                  type="button"
                  className="muse-icon-btn"
                  onClick={() => {
                    setLightbox(null);
                    onClearInitialAsset();
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {lbJob?.prompt && (
                <div
                  style={{
                    fontSize: 13,
                    lineHeight: 1.5,
                    color: 'var(--m-ink)',
                    background: 'var(--m-canvas-deep)',
                    padding: 10,
                    borderRadius: 12,
                  }}
                >
                  {lbJob.prompt}
                </div>
              )}

              <div style={{ fontSize: 12, color: 'var(--m-ink-2)', display: 'grid', gap: 4 }}>
                <span>Tài khoản: {lbAcc?.alias ?? '—'}</span>
                <span>Kích thước: {(lightbox.sizeBytes / 1024).toFixed(1)} KB</span>
                <span>Tạo lúc: {new Date(lightbox.createdAtMs).toLocaleString('vi-VN')}</span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="muse-btn sm"
                  onClick={() => void handleToggleFav(lightbox)}
                >
                  <Heart
                    size={13}
                    fill={lightbox.favorite ? '#e11d48' : 'none'}
                    color={lightbox.favorite ? '#e11d48' : 'currentColor'}
                  />
                  {lightbox.favorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                </button>
                {lbJob?.prompt && (
                  <button
                    type="button"
                    className="muse-btn sm"
                    onClick={async () => {
                      await writeText(lbJob.prompt);
                      onNotify('Đã sao chép prompt.');
                    }}
                  >
                    <Copy size={13} /> Chép prompt
                  </button>
                )}
                <button
                  type="button"
                  className="muse-btn sm"
                  onClick={() =>
                    void museService
                      .openAssetFolder(lightbox.id)
                      .catch((e) => onNotify(String(e), 'danger'))
                  }
                >
                  <FolderOpen size={13} /> Mở thư mục
                </button>
                {onOpenStudioWithAssets &&
                  !lightbox.missing &&
                  (lightbox.kind === 'image' || lightbox.kind === 'video') && (
                    <button
                      type="button"
                      className="muse-btn sm"
                      onClick={() => {
                        const id = lightbox.id;
                        setLightbox(null);
                        onOpenStudioWithAssets([id]);
                      }}
                    >
                      <Clapperboard size={13} /> Đưa vào Studio
                    </button>
                  )}
                <button
                  type="button"
                  className="muse-btn sm danger"
                  onClick={() => void handleTrash(lightbox)}
                >
                  <Trash2 size={13} /> Thùng rác
                </button>
              </div>

              {lightbox.kind === 'video' && (
                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 12,
                    borderTop: '1px solid var(--m-line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: 12.5 }}>Kéo dài video (Extend Chain)</strong>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <SingleSelectDropdown
                        className="muse-dropdown muse-dropdown-full"
                        variant="compact"
                        value={String(extendSteps)}
                        onChange={(v) => setExtendSteps(Number(v) || 1)}
                        ariaLabel="Số bước kéo dài video"
                        options={[1, 2, 3, 4, 5, 6].map((n) => ({
                          value: String(n),
                          label: `+${n} bước nối tiếp`,
                        }))}
                      />
                    </div>
                    <button
                      type="button"
                      className="muse-btn primary sm"
                      disabled={extending}
                      onClick={() => void handleExtendVideo(lightbox)}
                    >
                      <Sparkles size={13} /> {extending ? 'Đang tạo…' : 'Kéo dài'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

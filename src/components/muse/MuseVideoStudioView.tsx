import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Check,
  Clapperboard,
  Download,
  Eye,
  FolderOpen,
  Images,
  Loader2,
  Play,
  Plus,
  Power,
  RefreshCw,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type {
  MuseAsset,
  MuseStudioBounds,
  MuseStudioProject,
  MuseStudioStatus,
} from '../../types/muse';
import { VirtualList } from '../VirtualList';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../../utils/mainWindowContentVisibility';

interface MuseVideoStudioViewProps {
  assets: MuseAsset[];
  isActive: boolean;
  /** Tạm ẩn khung AMD+ Studio nhúng khi chuyển tab, đổi trang hoặc mở hộp thoại overlay. */
  suspended?: boolean;
  /** Mục Thư viện được chọn sẵn khi mở Studio (từ Thư viện › "Đưa vào Studio"). */
  initialSelection?: string[];
  onClearInitialSelection?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

type KindFilter = 'all' | 'image' | 'video';
type StudioViewMode = 'editor' | 'projects';

function formatDate(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const AssetTile = memo(function AssetTile({
  asset,
  order,
  onToggle,
}: {
  asset: MuseAsset;
  order: number;
  onToggle: (id: string) => void;
}) {
  const selected = order > 0;
  return (
    <button
      type="button"
      className="muse-lib-tile"
      style={{
        width: '100%',
        padding: 0,
        outline: selected ? '2px solid var(--accent, var(--primary))' : undefined,
        outlineOffset: -2,
      }}
      onClick={() => onToggle(asset.id)}
      title={asset.filename}
      aria-pressed={selected}
    >
      {asset.kind === 'video' ? (
        <video src={convertFileSrc(asset.localPath)} muted preload="metadata" />
      ) : (
        <img src={convertFileSrc(asset.localPath)} alt={asset.filename} loading="lazy" />
      )}
      {asset.kind === 'video' && (
        <span className="muse-lib-dur">
          <Play size={10} fill="currentColor" />
          {asset.durationMs ? `${Math.round(asset.durationMs / 1000)}s` : 'Video'}
        </span>
      )}
      {selected && (
        <span
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            minWidth: 24,
            height: 24,
            padding: '0 6px',
            borderRadius: 999,
            background: 'var(--accent, var(--primary))',
            color: '#fff',
            fontSize: 12,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {order}
        </span>
      )}
    </button>
  );
});

export function MuseVideoStudioView({
  assets,
  isActive,
  suspended = false,
  initialSelection,
  onClearInitialSelection,
  onRefresh,
  onNotify,
}: MuseVideoStudioViewProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<StudioViewMode>(
    initialSelection && initialSelection.length > 0 ? 'projects' : 'editor',
  );
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null);
  const [kind, setKind] = useState<KindFilter>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [projectName, setProjectName] = useState('');
  const [creating, setCreating] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [projects, setProjects] = useState<MuseStudioProject[]>([]);
  const [status, setStatus] = useState<MuseStudioStatus | null>(null);
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ path: string; stamp: number } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [renderingPath, setRenderingPath] = useState<string | null>(null);
  const [progressLine, setProgressLine] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialSelection && initialSelection.length > 0) {
      setSelected(initialSelection);
      setMode('projects');
      onClearInitialSelection?.();
    }
  }, [initialSelection, onClearInitialSelection]);

  const media = useMemo(
    () =>
      assets.filter(
        (a) =>
          !a.missing &&
          (a.kind === 'image' || a.kind === 'video') &&
          (kind === 'all' || a.kind === kind),
      ),
    [assets, kind],
  );

  const orderById = useMemo(() => {
    const m = new Map<string, number>();
    selected.forEach((id, i) => m.set(id, i + 1));
    return m;
  }, [selected]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const list = await museService.studioListProjects();
      if (mountedRef.current) setProjects(list);
    } catch (err) {
      if (mountedRef.current) onNotify(String(err), 'danger');
    }
  }, [onNotify]);

  // Đo chính xác khung chứa khả dụng trong cửa sổ chính AMD+.exe (không tràn đáy/viền).
  const measureBounds = useCallback((): MuseStudioBounds | null => {
    const el = viewportRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.round(r.left));
    const y = Math.max(0, Math.round(r.top));
    const width = Math.max(240, Math.floor(Math.min(r.width, window.innerWidth - x - 8)));
    const height = Math.max(220, Math.floor(window.innerHeight - y - 8));
    if (Math.abs(r.height - height) > 2) {
      el.style.height = `${height}px`;
    }
    return { x, y, width, height };
  }, []);

  // Danh sách dự án: tải khi mở tab hoặc chuyển sang chế độ Dự án & Media.
  useEffect(() => {
    if (isActive) {
      void loadProjects();
      void museService
        .studioStatus()
        .then((s) => {
          if (mountedRef.current) setStatus(s);
        })
        .catch(() => undefined);
    }
  }, [isActive, mode, loadProjects]);

  const showEmbeddedEditor = isActive && !suspended && mode === 'editor';

  // Mở hoặc hiển thị AMD+ Studio nhúng trực tiếp trong khung viewportRef; ẩn ngay khi chuyển chế độ/tab.
  useEffect(() => {
    if (!showEmbeddedEditor) {
      if (viewportRef.current) {
        viewportRef.current.style.height = '';
      }
      void museService.studioHide().catch(() => undefined);
      return;
    }

    let cancelled = false;
    const syncEditor = async () => {
      if (!isMainWindowContentVisible() || cancelled) return;
      const bounds = measureBounds();
      if (!bounds || cancelled) return;
      setLaunching(true);
      try {
        const nextStatus = await museService.studioOpen(pendingProjectPath, bounds);
        if (!cancelled && mountedRef.current) {
          setStatus(nextStatus);
          if (pendingProjectPath) {
            setActiveProject(pendingProjectPath);
            setPendingProjectPath(null);
          }
        }
      } catch (err) {
        if (!cancelled && mountedRef.current) onNotify(String(err), 'danger');
      } finally {
        if (!cancelled && mountedRef.current) setLaunching(false);
      }
    };

    const raf = window.requestAnimationFrame(() => {
      void syncEditor();
    });

    const unsubVis = subscribeMainWindowContentVisibility((visible) => {
      if (visible) {
        const b = measureBounds();
        if (b) {
          void museService.studioSetBounds(b, true).catch(() => undefined);
        }
      } else {
        void museService.studioHide().catch(() => undefined);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      unsubVis();
    };
  }, [showEmbeddedEditor, pendingProjectPath, measureBounds, onNotify]);

  // Đồng bộ tọa độ AMD+ Studio nhúng theo kích thước cửa sổ thực tế (ResizeObserver + rAF).
  useEffect(() => {
    if (!showEmbeddedEditor) return;
    const el = viewportRef.current;
    if (!el) return;

    let rafId = 0;
    const pushBounds = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        if (!isMainWindowContentVisible()) return;
        const b = measureBounds();
        if (b) {
          void museService.studioSetBounds(b, true).catch(() => undefined);
        }
      });
    };

    const ro = new ResizeObserver(pushBounds);
    ro.observe(el);
    window.addEventListener('resize', pushBounds);
    window.addEventListener('scroll', pushBounds, true);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', pushBounds);
      window.removeEventListener('scroll', pushBounds, true);
    };
  }, [showEmbeddedEditor, measureBounds]);

  // Luôn ẩn AMD+ Studio nhúng khi component unmount.
  useEffect(() => {
    return () => {
      void museService.studioHide().catch(() => undefined);
    };
  }, []);

  // Tiến độ xuất video (backend đã giãn ≥ 250 ms giữa các event).
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<{ line?: string }>('muse-studio-progress', (e) => {
      if (e.payload?.line) setProgressLine(e.payload.line);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleCreate = async () => {
    if (selected.length === 0 || creating) return;
    setCreating(true);
    try {
      const project = await museService.studioNewProjectFromAssets(
        selected,
        projectName.trim() || null,
      );
      onNotify(`Đã tạo dự án "${project.name}" với ${selected.length} mục.`);
      setSelected([]);
      setProjectName('');
      setActiveProject(project.path);
      await loadProjects();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  };

  const handleOpenInEmbeddedEditor = (path?: string | null) => {
    setPendingProjectPath(path ?? null);
    setMode('editor');
    if (mode === 'editor') {
      const b = measureBounds();
      void museService
        .studioOpen(path ?? null, b)
        .then((s) => {
          if (mountedRef.current) setStatus(s);
        })
        .catch((err) => {
          if (mountedRef.current) onNotify(String(err), 'danger');
        });
    }
  };

  const handleCloseEditor = async () => {
    try {
      const nextStatus = await museService.studioClose();
      if (mountedRef.current) {
        setStatus(nextStatus);
        setMode('projects');
      }
      onNotify('Đã đóng phiên AMD+ Studio.');
    } catch (err) {
      onNotify(String(err), 'danger');
    }
  };

  const handleResyncBounds = () => {
    const b = measureBounds();
    if (!b) return;
    void museService.studioSetBounds(b, true).catch(() => undefined);
  };

  const handlePreview = async (path: string) => {
    if (previewing) return;
    setActiveProject(path);
    setPreviewing(true);
    try {
      const png = await museService.studioFrame(path, 0);
      if (mountedRef.current) setPreview({ path: png, stamp: Date.now() });
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      if (mountedRef.current) setPreviewing(false);
    }
  };

  const handleRender = async (path: string) => {
    if (renderingPath) return;
    setActiveProject(path);
    setRenderingPath(path);
    setProgressLine('');
    try {
      await museService.studioRender(path, 'mp4');
      onNotify('Đã xuất video MP4 và thêm vào Thư viện Muse.');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      if (mountedRef.current) {
        setRenderingPath(null);
        setProgressLine('');
      }
    }
  };

  const editorRunning = Boolean(status?.editorRunning);

  return (
    <div className="muse-chrome-shell">
      {/* Thanh chuyển nhanh 2 chế độ ngay trong cửa sổ chính AMD+.exe */}
      <div className="muse-chrome-tabstrip">
        <div className="muse-chrome-tabs-list" role="tablist" aria-label="Chế độ AMD+ Studio">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'editor'}
            className={`muse-chrome-tab${mode === 'editor' ? ' active' : ''}`}
            onClick={() => setMode('editor')}
          >
            <Clapperboard size={14} />
            <span className="muse-chrome-tab-title">Trình dựng AMD+ Studio</span>
            {editorRunning && <span className="muse-live-dot" style={{ background: '#22c55e' }} />}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'projects'}
            className={`muse-chrome-tab${mode === 'projects' ? ' active' : ''}`}
            onClick={() => setMode('projects')}
          >
            <Images size={14} />
            <span className="muse-chrome-tab-title">
              Dự án &amp; Media Muse ({projects.length})
            </span>
          </button>
        </div>

        <div className="muse-chrome-tabstrip-actions">
          {mode === 'editor' ? (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleResyncBounds}
                title="Đồng bộ lại kích thước khung AMD+ Studio theo cửa sổ chính"
              >
                <RefreshCw size={13} />
                <span>Đồng bộ khung</span>
              </button>
              {editorRunning && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleCloseEditor()}
                  title="Đóng tiến trình AMD+ Studio để giải phóng RAM/GPU"
                >
                  <Power size={13} />
                  <span>Đóng Studio</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleOpenInEmbeddedEditor(null)}
                title="Chuyển sang trình dựng AMD+ Studio ngay trong cửa sổ chính"
              >
                <Clapperboard size={13} />
                <span>Mở trình dựng</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadProjects()}
              >
                <RefreshCw size={13} />
                <span>Làm mới</span>
              </button>
            </>
          )}
        </div>
      </div>

      {mode === 'editor' ? (
        <div className="muse-chrome-viewport" ref={viewportRef}>
          <div className="muse-chrome-loading-hint">
            <Loader2 size={18} style={{ animation: 'muse-spin 1s linear infinite' }} />
            <span>
              {launching
                ? 'Đang khởi chạy AMD+ Studio bên trong cửa sổ chính AMD+…'
                : 'AMD+ Studio đang gắn trực tiếp trong cửa sổ chính AMD+'}
            </span>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            gap: 16,
            padding: '12px 14px',
            overflow: 'hidden',
          }}
        >
          {/* Cột trái: chọn ảnh/video từ Thư viện Muse */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 3,
              minWidth: 0,
              minHeight: 0,
            }}
          >
            <div className="muse-filter-bar">
              <div className="muse-filter-pills">
                <div className="muse-segmented">
                  {(
                    [
                      ['all', 'Tất cả'],
                      ['image', 'Ảnh'],
                      ['video', 'Video'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`muse-segmented-btn${kind === k ? ' active' : ''}`}
                      onClick={() => setKind(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="muse-page-sub" style={{ margin: 0 }}>
                  Đã chọn {selected.length} — thứ tự chọn là thứ tự trên timeline
                </span>
              </div>
              {selected.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSelected([])}
                >
                  Bỏ chọn
                </button>
              )}
            </div>

            <div className="muse-scroll">
              {media.length === 0 ? (
                <div className="muse-empty">
                  <div className="muse-empty-icon">
                    <Images size={24} />
                  </div>
                  <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>
                    Chưa có ảnh hay video
                  </div>
                  <div style={{ fontSize: 13 }}>
                    Tạo ảnh/video ở tab Trò chuyện hoặc Hàng loạt, chúng sẽ hiện ở đây để dựng.
                  </div>
                </div>
              ) : (
                <VirtualList
                  items={media}
                  getKey={(a) => a.id}
                  rowHeight={170}
                  minColumnWidth={160}
                  gap={12}
                  useParentScroll
                  scrollRestoreKey="muse-studio-assets"
                  renderItem={(a) => (
                    <AssetTile asset={a} order={orderById.get(a.id) ?? 0} onToggle={toggle} />
                  )}
                />
              )}
            </div>

            <div className="muse-filter-bar" style={{ marginTop: 8 }}>
              <input
                className="muse-input"
                style={{ flex: 1 }}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Tên dự án (tùy chọn)"
                maxLength={60}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={selected.length === 0 || creating}
                onClick={() => void handleCreate()}
              >
                {creating ? (
                  <Loader2 size={14} style={{ animation: 'muse-spin 1s linear infinite' }} />
                ) : (
                  <Plus size={14} />
                )}
                <span>
                  {creating ? 'Đang tạo dự án...' : `Tạo dự án (${selected.length} mục)`}
                </span>
              </button>
            </div>
          </div>

          {/* Cột phải: dự án + xem trước + xuất */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 2,
              minWidth: 280,
              minHeight: 0,
              gap: 12,
            }}
          >
            <div
              className="muse-lib-tile"
              style={{
                aspectRatio: '16 / 9',
                cursor: 'default',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {previewing ? (
                <Loader2 size={22} style={{ animation: 'muse-spin 1s linear infinite' }} />
              ) : preview ? (
                <img
                  src={`${convertFileSrc(preview.path)}?t=${preview.stamp}`}
                  alt="Khung hình đầu"
                />
              ) : (
                <span className="muse-page-sub" style={{ margin: 0 }}>
                  Bấm "Xem" ở một dự án để xem khung hình đầu
                </span>
              )}
            </div>

            {renderingPath && (
              <div
                className="muse-page-sub"
                style={{ margin: 0, display: 'flex', gap: 6, alignItems: 'center' }}
              >
                <Loader2 size={13} style={{ animation: 'muse-spin 1s linear infinite' }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Đang xuất video... {progressLine}
                </span>
              </div>
            )}

            <div className="muse-scroll" style={{ flex: 1 }}>
              {projects.length === 0 ? (
                <div className="muse-empty">
                  <div className="muse-empty-icon">
                    <Clapperboard size={24} />
                  </div>
                  <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Chưa có dự án</div>
                  <div style={{ fontSize: 13 }}>
                    Chọn ảnh/video bên trái rồi bấm "Tạo dự án".
                  </div>
                </div>
              ) : (
                <VirtualList
                  items={projects}
                  getKey={(p) => p.path}
                  rowHeight={64}
                  gap={8}
                  useParentScroll
                  scrollRestoreKey="muse-studio-projects"
                  renderItem={(p) => {
                    const isActiveRow = p.path === activeProject;
                    const isRendering = renderingPath === p.path;
                    return (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '8px 10px',
                          borderRadius: 10,
                          border: `1px solid ${isActiveRow ? 'var(--accent, var(--primary))' : 'var(--border)'}`,
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={p.name}
                          >
                            {isActiveRow && <Check size={12} style={{ marginRight: 4 }} />}
                            {p.name}
                          </div>
                          <div className="muse-page-sub" style={{ margin: 0, fontSize: 12 }}>
                            {formatDate(p.modifiedAtMs)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          title="Mở trực tiếp trong trình dựng AMD+ Studio"
                          onClick={() => handleOpenInEmbeddedEditor(p.path)}
                        >
                          <FolderOpen size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          title="Xem khung hình đầu"
                          disabled={previewing}
                          onClick={() => void handlePreview(p.path)}
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          title="Xuất MP4 vào Thư viện"
                          disabled={Boolean(renderingPath)}
                          onClick={() => void handleRender(p.path)}
                        >
                          {isRendering ? (
                            <Loader2
                              size={13}
                              style={{ animation: 'muse-spin 1s linear infinite' }}
                            />
                          ) : (
                            <Download size={13} />
                          )}
                        </button>
                      </div>
                    );
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default MuseVideoStudioView;

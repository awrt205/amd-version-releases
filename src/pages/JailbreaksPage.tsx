import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { Check, Copy, Download, Eye, FileText, RefreshCw, Search, X } from 'lucide-react';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import './JailbreaksPage.css';

interface JailbreakCategory {
  id: string;
  label: string;
  count: number;
}

interface JailbreakItemMeta {
  id: string;
  categoryId: string;
  categoryLabel: string;
  fileName: string;
  downloadName: string;
  title: string;
  preview: string;
  lineCount: number;
  charCount: number;
  sizeBytes: number;
}

interface JailbreaksCatalog {
  totalFiles: number;
  categories: JailbreakCategory[];
  items: JailbreakItemMeta[];
}

interface JailbreakFileContent {
  id: string;
  fileName: string;
  downloadName: string;
  categoryLabel: string;
  content: string;
  lineCount: number;
  charCount: number;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function triggerDownload(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function JailbreaksPage() {
  const preloadedCatalog = useAppPreloadStore(
    (s) => s.jailbreaksCatalog as JailbreaksCatalog | null,
  );
  const setPreloadedCatalog = useAppPreloadStore((s) => s.setJailbreaksCatalog);
  const [catalog, setCatalogLocal] = useState<JailbreaksCatalog | null>(preloadedCatalog);
  const setCatalog = useCallback(
    (next: JailbreaksCatalog | null) => {
      setCatalogLocal(next);
      if (next) setPreloadedCatalog(next);
    },
    [setPreloadedCatalog],
  );
  const [loading, setLoading] = useState(!preloadedCatalog);
  const [error, setError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<JailbreakFileContent | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [contentCache, setContentCache] = useState<Record<string, JailbreakFileContent>>({});

  const loadCatalog = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await invoke<JailbreaksCatalog>('jailbreaks_list');
      setCatalog(data);
    } catch (err) {
      if (!silent) setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [setCatalog]);

  useEffect(() => {
    void loadCatalog(Boolean(preloadedCatalog));
  }, [loadCatalog]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!previewFile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewFile(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [previewFile]);

  const fetchContent = useCallback(
    async (id: string): Promise<JailbreakFileContent> => {
      const cached = contentCache[id];
      if (cached) return cached;
      const loaded = await invoke<JailbreakFileContent>('jailbreaks_get_content', { id });
      setContentCache((prev) => ({ ...prev, [id]: loaded }));
      return loaded;
    },
    [contentCache],
  );

  const handleCopy = useCallback(
    async (id: string) => {
      if (copyingId) return;
      setCopyingId(id);
      setError('');
      try {
        const file = await fetchContent(id);
        await copyTextToClipboard(file.content);
        setCopiedId(id);
        window.setTimeout(() => {
          setCopiedId((current) => (current === id ? null : current));
        }, 1800);
      } catch (err) {
        setError(`Không thể sao chép tệp: ${String(err)}`);
      } finally {
        setCopyingId(null);
      }
    },
    [copyingId, fetchContent],
  );

  const handlePreview = useCallback(
    async (id: string) => {
      setPreviewLoadingId(id);
      setError('');
      try {
        const file = await fetchContent(id);
        setPreviewFile(file);
      } catch (err) {
        setError(`Không thể mở tệp: ${String(err)}`);
      } finally {
        setPreviewLoadingId(null);
      }
    },
    [fetchContent],
  );

  const handleDownload = useCallback(
    async (id: string) => {
      setError('');
      try {
        const file = await fetchContent(id);
        triggerDownload(file.downloadName, file.content);
      } catch (err) {
        setError(`Không thể tải tệp: ${String(err)}`);
      }
    },
    [fetchContent],
  );

  const filteredItems = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    return catalog.items.filter((item) => {
      if (selectedCategory !== 'all' && item.categoryId !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q)
      );
    });
  }, [catalog, selectedCategory, query]);

  return (
    <main className="main-content jb-page">
      <PageTitleStrip
        title="Jailbreaks"
        subtitle="Thư viện tệp prompt Markdown phân loại theo từng hãng và mô hình AI — xem nhanh nội dung và sao chép trực tiếp để sử dụng."
        handbookId="jailbreaks"
        rightSlot={
          <>
            {catalog && (
              <span
                className="jb-stat-pill"
                title={`Tổng cộng ${catalog.totalFiles} tệp mẫu thuộc ${catalog.categories.length} danh mục`}
              >
                {catalog.totalFiles} tệp · {catalog.categories.length} danh mục
              </span>
            )}
            <button
              type="button"
              className="jb-btn jb-btn-secondary"
              title="Tải lại danh sách tệp prompt từ thư viện"
              onClick={() => void loadCatalog()}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'jb-spin' : ''} />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="jb-error" role="alert">
          {error}
        </div>
      )}

      <div className="jb-toolbar">
        <div className="jb-search-wrap">
          <Search size={15} className="jb-search-icon" />
          <input
            type="text"
            className="jb-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Tìm theo tên tệp .md, mô hình hoặc hãng AI..."
            aria-label="Tìm tệp Jailbreaks"
          />
          {query && (
            <button
              type="button"
              className="jb-search-clear"
              onClick={() => setQuery('')}
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {catalog && (
        <div className="jb-category-bar" role="tablist" aria-label="Danh mục Jailbreaks">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            className={`jb-cat-pill${selectedCategory === 'all' ? ' active' : ''}`}
            onClick={() => setSelectedCategory('all')}
          >
            <span>Tất cả</span>
            <span className="jb-cat-count">{catalog.totalFiles}</span>
          </button>
          {catalog.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.id}
              className={`jb-cat-pill${selectedCategory === cat.id ? ' active' : ''}`}
              onClick={() => setSelectedCategory(cat.id)}
            >
              <span>{cat.label}</span>
              <span className="jb-cat-count">{cat.count}</span>
            </button>
          ))}
        </div>
      )}

      {loading && !catalog ? (
        <div className="jb-empty">Đang tải danh sách tệp Markdown...</div>
      ) : filteredItems.length === 0 ? (
        <div className="jb-empty">Không tìm thấy tệp phù hợp với bộ lọc hiện tại.</div>
      ) : (
        <div className="jb-grid">
          {filteredItems.map((item) => {
            const isCopied = copiedId === item.id;
            const isCopying = copyingId === item.id;
            const isOpening = previewLoadingId === item.id;
            return (
              <article key={item.id} className="jb-card">
                <div className="jb-card-top">
                  <div className="jb-card-title-wrap">
                    <FileText size={16} className="jb-card-icon" />
                    <div className="jb-card-titles">
                      <h3 className="jb-card-title" title={item.fileName}>
                        {item.title}
                      </h3>
                      <span className="jb-card-filename" title={item.id}>
                        {item.downloadName}
                      </span>
                    </div>
                  </div>
                  <span className="jb-card-badge">{item.categoryLabel}</span>
                </div>

                <p className="jb-card-preview">{item.preview || 'Tệp cấu hình prompt Markdown.'}</p>

                <div className="jb-card-footer">
                  <span className="jb-card-meta">
                    {item.lineCount} dòng · {formatSize(item.sizeBytes)}
                  </span>
                  <div className="jb-card-actions">
                    <button
                      type="button"
                      className="jb-btn jb-btn-secondary"
                      onClick={() => void handlePreview(item.id)}
                      disabled={isOpening}
                    >
                      <Eye size={14} />
                      <span>{isOpening ? 'Đang mở...' : 'Xem'}</span>
                    </button>
                    <button
                      type="button"
                      className={`jb-btn ${isCopied ? 'jb-btn-success' : 'jb-btn-primary'}`}
                      onClick={() => void handleCopy(item.id)}
                      disabled={isCopying}
                    >
                      {isCopied ? <Check size={14} /> : <Copy size={14} />}
                      <span>{isCopied ? 'Đã sao chép' : isCopying ? 'Đang chép...' : 'Sao chép'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {previewFile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-overlay"
            style={{ zIndex: 10050 }}
            onClick={() => setPreviewFile(null)}
          >
            <div
              className="modal jb-preview-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="modal-header">
                <div className="jb-preview-header-info">
                  <h2>{previewFile.downloadName}</h2>
                  <span className="jb-preview-sub">
                    {previewFile.categoryLabel} · {previewFile.lineCount} dòng ·{' '}
                    {previewFile.charCount.toLocaleString('vi-VN')} ký tự
                  </span>
                </div>
                <button
                  type="button"
                  className="modal-close"
                  aria-label="Đóng"
                  onClick={() => setPreviewFile(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="modal-body jb-preview-body">
                <pre className="jb-preview-code">{previewFile.content}</pre>
              </div>
              <div className="modal-footer jb-preview-footer">
                <button
                  type="button"
                  className="jb-btn jb-btn-secondary"
                  onClick={() => void handleDownload(previewFile.id)}
                >
                  <Download size={14} />
                  <span>Tải tệp .md</span>
                </button>
                <button
                  type="button"
                  className={`jb-btn ${copiedId === previewFile.id ? 'jb-btn-success' : 'jb-btn-primary'}`}
                  onClick={() => void handleCopy(previewFile.id)}
                >
                  {copiedId === previewFile.id ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedId === previewFile.id ? 'Đã sao chép' : 'Sao chép nội dung'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </main>
  );
}

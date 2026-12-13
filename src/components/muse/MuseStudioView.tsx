import { useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  ArrowUp,
  Coffee,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mountain,
  Play,
  Sparkles,
  Trash2,
  Video,
  Waves,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount, MuseAsset, MuseExtendChain, MuseJob } from '../../types/muse';
import { SingleSelectDropdown } from '../SingleSelectDropdown';
import { MuseAvatar } from './MuseAvatar';

interface MuseStudioViewProps {
  accounts: MuseAccount[];
  jobs: MuseJob[];
  assets: MuseAsset[];
  chains: MuseExtendChain[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
  onOpenLibraryAsset: (asset: MuseAsset) => void;
}

const SUGGESTIONS = [
  {
    icon: Coffee,
    title: 'Tách cà phê buổi sáng',
    prompt:
      'Một tách cà phê trên bàn gỗ, nắng sớm xuyên qua cửa sổ, hơi nước bốc nhẹ, ảnh chụp chân thực',
    kind: 'image' as const,
  },
  {
    icon: Mountain,
    title: 'Núi trong sương',
    prompt:
      'Dãy núi phủ sương lúc bình minh, ánh sáng hồng nhạt, phong cách tranh màu nước tối giản',
    kind: 'image' as const,
  },
  {
    icon: Waves,
    title: 'Sóng biển buổi sớm',
    prompt:
      'Những con sóng nhỏ vỗ vào bờ cát lúc bình minh, máy quay đứng yên, chuyển động chậm',
    kind: 'video' as const,
  },
  {
    icon: Film,
    title: 'Phố đêm sau mưa',
    prompt:
      'Con phố nhỏ sau cơn mưa ban đêm, đèn neon phản chiếu trên mặt đường ướt, máy quay lướt chậm về phía trước',
    kind: 'video' as const,
  },
];

function formatDayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return 'Hôm nay';
  }
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function MuseStudioView({
  accounts,
  jobs,
  assets,
  chains,
  onRefresh,
  onNotify,
  onOpenLibraryAsset,
}: MuseStudioViewProps) {
  const [kind, setKind] = useState<'image' | 'video' | 'chat'>('image');
  const [prompt, setPrompt] = useState('');
  const [accountId, setAccountId] = useState('');
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [syncingMedia, setSyncingMedia] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const readyCount = useMemo(
    () => accounts.filter((a) => a.state === 'ready' || a.state === 'busy').length,
    [accounts],
  );
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const standaloneJobs = useMemo(
    () => jobs.filter((j) => !j.batchId).slice(0, 40).reverse(),
    [jobs],
  );

  const handleSend = async () => {
    const clean = prompt.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      await museService.submitJob({
        kind,
        prompt: clean,
        accountId: accountId || null,
      });
      setPrompt('');
      onNotify('Đã đưa lượt mới vào hàng chờ Muse.');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      const count = await museService.clearStudioChat(null);
      onNotify(
        count > 0
          ? `Đã dọn sạch ${count} lượt khỏi đoạn Trò chuyện (các tệp trong Thư viện vẫn được giữ nguyên).`
          : 'Đoạn Trò chuyện đã trống.',
      );
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setClearing(false);
    }
  };

  const handleSyncMedia = async () => {
    if (syncingMedia) return;
    setSyncingMedia(true);
    try {
      const r = await museService.syncRemoteMedia(accountId || null);
      if (r.importedCount > 0) {
        onNotify(`Đã kéo ${r.importedCount} ảnh/video mới từ Muse về Thư viện.`);
      } else if (r.errors.length > 0) {
        onNotify(`Đồng bộ media gặp lỗi: ${r.errors.join(' · ')}`, 'danger');
      } else {
        onNotify(`Không có ảnh/video mới cần kéo (${r.skippedExisting} tệp đã có trong Thư viện).`);
      }
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setSyncingMedia(false);
    }
  };

  const renderComposer = () => (
    <div className="muse-composer">
      <textarea
        ref={textareaRef}
        className="muse-composer-ta"
        placeholder={
          kind === 'chat'
            ? 'Hỏi Muse bất cứ điều gì… (Enter để gửi, Shift+Enter xuống dòng)'
            : kind === 'video'
              ? 'Mô tả cảnh video muốn tạo… (Enter để gửi, Shift+Enter xuống dòng)'
              : 'Mô tả bức ảnh bạn muốn tạo… (Enter để gửi, Shift+Enter xuống dòng)'
        }
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
          }
        }}
      />
      <div className="muse-composer-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="muse-segmented" role="tablist" aria-label="Loại tác vụ Trò chuyện">
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'image' ? ' active' : ''}`}
              onClick={() => setKind('image')}
            >
              <ImageIcon size={14} /> Ảnh
            </button>
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'video' ? ' active' : ''}`}
              onClick={() => setKind('video')}
            >
              <Video size={14} /> Video
            </button>
            <button
              type="button"
              className={`muse-segmented-btn${kind === 'chat' ? ' active' : ''}`}
              onClick={() => setKind('chat')}
            >
              <MessageSquare size={14} /> Hỏi đáp
            </button>
          </div>
          <SingleSelectDropdown
            className="muse-dropdown muse-dropdown-pill"
            variant="compact"
            value={accountId}
            onChange={setAccountId}
            ariaLabel="Chọn tài khoản Muse"
            options={[
              { value: '', label: 'Tài khoản: Tự động xoay vòng' },
              ...accounts.map((a) => ({
                value: a.id,
                label: `${a.alias} (${a.state})`,
              })),
            ]}
          />
        </div>

        <button
          type="button"
          className="muse-composer-send"
          disabled={sending || !prompt.trim()}
          onClick={() => void handleSend()}
          title="Gửi tới Muse (Enter)"
        >
          {sending ? <Loader2 size={17} style={{ animation: 'muse-spin 1s linear infinite' }} /> : <ArrowUp size={17} />}
        </button>
      </div>
    </div>
  );

  if (standaloneJobs.length === 0) {
    return (
      <div className="muse-studio-empty">
        <h1 className="muse-studio-hero">Hôm nay bạn muốn tạo gì?</h1>
        <p className="muse-studio-sub">
          {readyCount > 0
            ? `${readyCount} tài khoản sẵn sàng · ảnh ~25 giây, video ~1 phút`
            : 'Thêm tài khoản Muse trong mục Tài khoản để bắt đầu tạo ảnh, video & hỏi đáp'}
        </p>
        {renderComposer()}
        <div className="muse-suggestions-grid">
          {SUGGESTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.title}
                type="button"
                className="muse-glass-card muse-suggestion-card"
                onClick={() => {
                  setKind(s.kind);
                  setPrompt(s.prompt);
                  textareaRef.current?.focus();
                }}
              >
                <Icon size={18} style={{ color: 'var(--m-ink-2)' }} />
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--m-ink)' }}>
                  {s.title}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--m-ink-2)',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {s.prompt}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  let lastDay = '';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 12 }}>
      <div
        style={{
          maxWidth: 1020,
          width: '100%',
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 12.5, color: 'var(--m-ink-2)' }}>
          Đang hiển thị <strong>{standaloneJobs.length}</strong> lượt trong phiên Trò chuyện
        </span>
        <div className="muse-actions-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={syncingMedia}
            onClick={() => void handleSyncMedia()}
            title="Kéo toàn bộ ảnh/video đã tạo trên Muse về Thư viện"
          >
            <Download size={13} />
            <span>{syncingMedia ? 'Đang kéo...' : 'Đồng bộ từ Muse'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={clearing}
            onClick={() => void handleClearChat()}
            title="Xóa toàn bộ đoạn chat/lượt cũ khỏi màn hình Trò chuyện (không xóa tệp trong Thư viện)"
          >
            <Trash2 size={13} />
            <span>{clearing ? 'Đang dọn...' : 'Xóa đoạn chat'}</span>
          </button>
        </div>
      </div>
      <div className="muse-scroll" style={{ maxWidth: 1020, width: '100%', margin: '0 auto' }}>
        {chains.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {chains.slice(0, 4).map((c) => (
              <span key={c.id} className="muse-pill accent">
                <Sparkles size={12} /> Chuỗi kéo dài {c.completedSteps}/{c.targetSteps} · {c.status}
              </span>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
          {standaloneJobs.map((j) => {
            const day = formatDayLabel(j.createdAtMs);
            const showSep = day !== lastDay;
            lastDay = day;
            const acc = j.accountId ? accById.get(j.accountId) : undefined;
            const jobAssets = j.assetIds
              .map((id) => assetById.get(id))
              .filter((x): x is MuseAsset => Boolean(x));
            return (
              <div key={j.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {showSep && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: 11.5,
                      color: 'var(--m-ink-3)',
                      padding: '4px 0',
                    }}
                  >
                    <span style={{ flex: 1, height: 1, background: 'var(--m-line)' }} />
                    <span>{day}</span>
                    <span style={{ flex: 1, height: 1, background: 'var(--m-line)' }} />
                  </div>
                )}
                <article className="muse-glass-card" style={{ padding: '14px 16px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <MuseAvatar
                        avatar={acc?.avatar ?? 0}
                        alias={acc?.alias ?? j.accountAlias ?? 'Tự động'}
                        state={acc?.state ?? 'ready'}
                        size={26}
                        showStatus={false}
                      />
                      <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                        {acc?.alias ?? j.accountAlias ?? 'Tự động'}
                      </span>
                      <span className="muse-pill neutral">{j.kind}</span>
                    </div>
                    <span
                      className={`muse-pill ${
                        j.status === 'completed'
                          ? 'ok'
                          : j.status === 'running'
                            ? 'accent'
                            : j.status === 'failed'
                              ? 'danger'
                              : 'attention'
                      }`}
                    >
                      <span className="muse-pill-dot" />
                      {j.status === 'running'
                        ? 'Muse đang tạo'
                        : j.status === 'completed'
                          ? 'Xong'
                          : j.status === 'failed'
                            ? 'Lỗi'
                            : j.status}
                    </span>
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.5, marginBottom: jobAssets.length || j.responseText ? 10 : 0 }}>
                    {j.prompt}
                  </div>
                  {j.responseText && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'var(--m-canvas-deep)',
                        fontSize: 13,
                        lineHeight: 1.55,
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {j.responseText}
                    </div>
                  )}
                  {jobAssets.length > 0 && (
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
                      {jobAssets.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => onOpenLibraryAsset(a)}
                          style={{
                            position: 'relative',
                            width: 148,
                            height: 112,
                            borderRadius: 14,
                            overflow: 'hidden',
                            border: '1px solid var(--m-line)',
                            padding: 0,
                            background: 'var(--m-canvas-deep)',
                            cursor: 'pointer',
                          }}
                        >
                          {a.kind === 'video' ? (
                            <>
                              <video src={convertFileSrc(a.localPath)} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              <span className="muse-lib-dur">
                                <Play size={10} fill="currentColor" /> Video
                              </span>
                            </>
                          ) : (
                            <img src={convertFileSrc(a.localPath)} alt={a.filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  {j.errorMessage && (
                    <div style={{ marginTop: 8, fontSize: 12, color: 'var(--m-danger-ink)' }}>
                      {j.errorMessage}
                    </div>
                  )}
                </article>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ maxWidth: 1020, width: '100%', margin: '0 auto' }}>{renderComposer()}</div>
    </div>
  );
}

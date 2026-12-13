import {
  AppWindow,
  Boxes,
  ChevronDown,
  Database,
  Eraser,
  FileText,
  FolderOpen,
  HardDrive,
  Layers,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { SettingsStorageOverviewSection } from '../components/SettingsStorageOverviewSection';
import {
  clearFootprintItem,
  formatBytes,
  openFootprintItem,
  scanAppFootprint,
  type FootprintItem,
  type FootprintKind,
  type FootprintReport,
} from '../services/appFootprintService';
import { appConfirm } from '../utils/appDialog';
import { toast } from '../utils/toast';
import './StorageUsagePage.css';

const KIND_META: Record<FootprintKind, { label: string; color: string; icon: LucideIcon }> = {
  app: { label: 'Chương trình', color: '#6366f1', icon: AppWindow },
  data: { label: 'Dữ liệu', color: '#0ea5e9', icon: Database },
  cache: { label: 'Bộ nhớ đệm', color: '#f59e0b', icon: Layers },
  log: { label: 'Nhật ký', color: '#14b8a6', icon: FileText },
  component: { label: 'Thành phần đã cài', color: '#ec4899', icon: Boxes },
};

const KIND_ORDER: FootprintKind[] = ['app', 'data', 'component', 'cache', 'log'];

export default function StorageUsagePage() {
  const [report, setReport] = useState<FootprintReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const requestRef = useRef(0);

  const scan = useCallback(async () => {
    const id = ++requestRef.current;
    setScanning(true);
    try {
      const next = await scanAppFootprint();
      if (id === requestRef.current) setReport(next);
    } catch (cause) {
      if (id === requestRef.current) toast.error(cause, 'Quét dung lượng thất bại');
    } finally {
      if (id === requestRef.current) setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const byKind = useMemo(() => {
    const totals = new Map<FootprintKind, number>();
    for (const item of report?.items ?? []) {
      totals.set(item.kind, (totals.get(item.kind) ?? 0) + item.bytes);
    }
    return KIND_ORDER.map((kind) => ({ kind, bytes: totals.get(kind) ?? 0 })).filter((entry) => entry.bytes > 0);
  }, [report]);

  const items = useMemo(
    () => [...(report?.items ?? [])].sort((a, b) => b.bytes - a.bytes),
    [report],
  );

  const total = report?.totalBytes ?? 0;
  const diskUsedShare = report?.diskTotalBytes ? (total / report.diskTotalBytes) * 100 : null;

  const handleOpen = async (item: FootprintItem) => {
    try {
      await openFootprintItem(item.id);
    } catch (cause) {
      toast.error(cause);
    }
  };

  const handleClear = async (item: FootprintItem) => {
    const confirmed = await appConfirm(
      item.id === 'logs'
        ? `Xóa các tệp nhật ký cũ (${formatBytes(item.bytes)}). Tệp nhật ký đang ghi hôm nay được giữ lại.`
        : `Xóa toàn bộ ${item.label.toLowerCase()} (${formatBytes(item.bytes)}). Không thể khôi phục.`,
      { title: `Dọn ${item.label}`, kind: 'danger', okLabel: 'Dọn ngay' },
    );
    if (!confirmed) return;
    setBusyId(item.id);
    try {
      const freed = await clearFootprintItem(item.id);
      toast.success(`Đã giải phóng ${formatBytes(freed)}.`, `Dọn ${item.label}`);
      await scan();
    } catch (cause) {
      toast.error(cause);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="main-content storage-usage-page" aria-label="Dung lượng">
      <PageTitleStrip
        title="Dung lượng"
        handbookId="storage-usage"
        subtitle="Xem AMD+ đang chiếm bao nhiêu dung lượng trên máy, chia theo từng phần, để dễ kiểm tra và dọn dẹp."
        rightSlot={(
          <button type="button" className="btn btn-secondary" onClick={() => void scan()} disabled={scanning}>
            <RefreshCw size={14} className={scanning ? 'spin' : undefined} /> {scanning ? 'Đang quét…' : 'Quét lại'}
          </button>
        )}
      />

      <section className="storage-hero">
        <div className="storage-hero-main">
          <span className="storage-hero-icon"><HardDrive size={22} /></span>
          <div>
            <div className="storage-hero-label">Tổng dung lượng AMD+ đang dùng</div>
            <div className="storage-hero-value">{report ? formatBytes(total) : '—'}</div>
            <div className="storage-hero-sub">
              {report?.diskAvailableBytes != null
                ? `Ổ đĩa còn trống ${formatBytes(report.diskAvailableBytes)} / ${formatBytes(report.diskTotalBytes)}`
                : 'Đang tính dung lượng ổ đĩa…'}
              {diskUsedShare != null ? ` · chiếm ${diskUsedShare.toFixed(2)}% ổ đĩa` : ''}
              {report?.incomplete ? ' · một số thư mục quá lớn, số liệu là ước tính' : ''}
            </div>
          </div>
        </div>
        <div className="storage-bar" aria-label="Phân bổ dung lượng">
          {byKind.map((entry) => (
            <span
              key={entry.kind}
              className="storage-bar-seg"
              style={{ width: `${total ? Math.max(1.5, (entry.bytes / total) * 100) : 0}%`, background: KIND_META[entry.kind].color }}
              title={`${KIND_META[entry.kind].label}: ${formatBytes(entry.bytes)}`}
            />
          ))}
        </div>
        <div className="storage-legend">
          {byKind.map((entry) => (
            <span key={entry.kind} className="storage-legend-item">
              <i style={{ background: KIND_META[entry.kind].color }} />
              {KIND_META[entry.kind].label}
              <strong>{formatBytes(entry.bytes)}</strong>
            </span>
          ))}
        </div>
      </section>

      <section className="storage-list" aria-label="Chi tiết dung lượng">
        {!report && scanning ? <div className="storage-empty">Đang quét dung lượng…</div> : null}
        {items.map((item) => {
          const meta = KIND_META[item.kind] ?? KIND_META.data;
          const Icon = meta.icon;
          const share = total ? (item.bytes / total) * 100 : 0;
          const open = expanded === item.id;
          const hasChildren = item.children.length > 0;
          return (
            <article key={item.id} className={`storage-row${item.exists ? '' : ' is-missing'}`}>
              <div className="storage-row-main">
                <span className="storage-row-icon" style={{ background: meta.color }}><Icon size={16} /></span>
                <div className="storage-row-info">
                  <div className="storage-row-title">
                    <strong>{item.label}</strong>
                    <span className="storage-chip">{meta.label}</span>
                    {!item.exists ? <span className="storage-chip is-muted">Chưa cài / chưa có</span> : null}
                  </div>
                  <div className="storage-row-desc">{item.description}</div>
                  {item.path ? <code className="storage-row-path" title={item.path}>{item.path}</code> : null}
                </div>
                <div className="storage-row-size">
                  <strong>{formatBytes(item.bytes)}</strong>
                  <span>{item.fileCount.toLocaleString('vi-VN')} tệp</span>
                  <div className="storage-row-meter"><i style={{ width: `${share}%`, background: meta.color }} /></div>
                </div>
                <div className="storage-row-actions">
                  {item.exists ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleOpen(item)}>
                      <FolderOpen size={14} /> Mở
                    </button>
                  ) : null}
                  {item.cleanable && item.bytes > 0 ? (
                    <button type="button" className="btn btn-danger btn-sm" disabled={busyId === item.id}
                      onClick={() => void handleClear(item)}>
                      <Eraser size={14} /> {busyId === item.id ? 'Đang dọn…' : 'Dọn'}
                    </button>
                  ) : null}
                  {hasChildren ? (
                    <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open}
                      onClick={() => setExpanded(open ? null : item.id)}>
                      <ChevronDown size={14} className={open ? 'storage-caret is-open' : 'storage-caret'} /> Chi tiết
                    </button>
                  ) : null}
                </div>
              </div>
              {open && hasChildren ? (
                <ul className="storage-children">
                  {item.children.map((child) => (
                    <li key={child.name}>
                      <span title={child.name}>{child.name}</span>
                      <div className="storage-row-meter"><i style={{ width: `${item.bytes ? (child.bytes / item.bytes) * 100 : 0}%`, background: meta.color }} /></div>
                      <strong>{formatBytes(child.bytes)}</strong>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          );
        })}
      </section>

      <section className="storage-instances">
        <h3>Chi tiết phiên bản & dữ liệu nội bộ</h3>
        <SettingsStorageOverviewSection />
      </section>
    </main>
  );
}

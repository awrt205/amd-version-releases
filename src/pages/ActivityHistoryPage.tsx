import { save } from '@tauri-apps/plugin-dialog';
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  Cpu,
  Database,
  Download,
  FolderOpen,
  Globe2,
  Monitor,
  PackagePlus,
  Play,
  Puzzle,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import {
  ACTIVITY_APPENDED_EVENT,
  clearActivity,
  exportActivity,
  getActivityStats,
  listActivity,
  openActivityDirectory,
  type ActivityEntry,
  type ActivityQuery,
  type ActivityStats,
} from '../services/activityService';
import { appConfirm } from '../utils/appDialog';
import { subscribeTauriEvent } from '../utils/tauriEventListener';
import { useToastState } from '../hooks/useToastState';
import { VirtualList } from '../components/VirtualList';
import './ActivityHistoryPage.css';

const PAGE_SIZE = 100;
const SEARCH_DEBOUNCE_MS = 250;
const LIVE_REFRESH_DEBOUNCE_MS = 600;

interface CategoryMeta {
  label: string;
  icon: LucideIcon;
  color: string;
}

const CATEGORY_META: Record<string, CategoryMeta> = {
  account: { label: 'Tài khoản', icon: Users, color: '#3b82f6' },
  install: { label: 'Cài đặt / Gỡ', icon: PackagePlus, color: '#f59e0b' },
  engine: { label: 'AMD+ Engine', icon: Cpu, color: '#8b5cf6' },
  plugin: { label: 'Plugin & Skill', icon: Puzzle, color: '#ec4899' },
  settings: { label: 'Cấu hình', icon: SlidersHorizontal, color: '#64748b' },
  proxy: { label: 'Proxy', icon: Globe2, color: '#10b981' },
  data: { label: 'Dữ liệu', icon: Database, color: '#0ea5e9' },
  instance: { label: 'Phiên bản / Tiến trình', icon: Play, color: '#6366f1' },
  security: { label: 'Bảo mật', icon: ShieldCheck, color: '#eab308' },
  system: { label: 'Hệ thống', icon: Monitor, color: '#14b8a6' },
};

const FALLBACK_META: CategoryMeta = { label: 'Khác', icon: Activity, color: '#94a3b8' };

const STATUS_LABEL: Record<string, string> = {
  success: 'Thành công',
  failed: 'Thất bại',
  info: 'Đã thực hiện',
};

type RangeKey = '24h' | '7d' | '30d' | 'all';

const RANGE_OPTIONS: Array<{ value: RangeKey; label: string }> = [
  { value: '24h', label: '24 giờ qua' },
  { value: '7d', label: '7 ngày qua' },
  { value: '30d', label: '30 ngày qua' },
  { value: 'all', label: 'Toàn bộ' },
];

function rangeStart(range: RangeKey): number | null {
  const now = Date.now();
  switch (range) {
    case '24h':
      return now - 24 * 3600 * 1000;
    case '7d':
      return now - 7 * 24 * 3600 * 1000;
    case '30d':
      return now - 30 * 24 * 3600 * 1000;
    default:
      return null;
  }
}

function metaOf(category: string): CategoryMeta {
  return CATEGORY_META[category] ?? FALLBACK_META;
}

/** `codex_proxy_engine_install` → `Codex proxy engine install`. Câu tiếng Việt giữ nguyên. */
function humanizeAction(action: string): string {
  if (!/^[a-z0-9_:.-]+$/.test(action)) return action;
  const text = action.replace(/[_:.-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : action;
}

function dayKey(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayLabel(ts: number): string {
  const date = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(ts) === dayKey(today.getTime())) return 'Hôm nay';
  if (dayKey(ts) === dayKey(yesterday.getTime())) return 'Hôm qua';
  return date.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function ActivityHistoryPage() {
  const [range, setRange] = useState<RangeKey>('7d');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [stats, setStats] = useState<ActivityStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useToastState('', 'error');
  const [notice, setNotice] = useToastState('', 'success');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const requestVersionRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchDraft.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const query = useMemo<ActivityQuery>(() => ({
    from: rangeStart(range),
    category: category === 'all' ? null : category,
    status: status === 'all' ? null : status,
    search: search || null,
  }), [range, category, status, search]);

  const load = useCallback(async (append: boolean, offset = 0) => {
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError('');
    try {
      const [page, nextStats] = await Promise.all([
        listActivity({ ...query, offset, limit: PAGE_SIZE }),
        append ? Promise.resolve(null) : getActivityStats().catch(() => null),
      ]);
      if (version !== requestVersionRef.current) return;
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setTotal(page.total);
      setHasMore(page.hasMore);
      if (nextStats) setStats(nextStats);
    } catch (cause) {
      if (version === requestVersionRef.current) setError(String(cause));
    } finally {
      if (version === requestVersionRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Cập nhật trực tiếp khi có hoạt động mới (debounce để không render dồn dập).
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let timer: number | null = null;
    const unlisten = subscribeTauriEvent<ActivityEntry>(ACTIVITY_APPENDED_EVENT, () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void loadRef.current(false);
      }, LIVE_REFRESH_DEBOUNCE_MS);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      unlisten();
    };
  }, []);

  const groups = useMemo(() => {
    const result: Array<{ key: string; label: string; entries: ActivityEntry[] }> = [];
    for (const entry of items) {
      const key = dayKey(entry.ts);
      const last = result[result.length - 1];
      if (last && last.key === key) {
        last.entries.push(entry);
      } else {
        result.push({ key, label: dayLabel(entry.ts), entries: [entry] });
      }
    }
    return result;
  }, [items]);

  const categoryOptions = useMemo(() => [
    { value: 'all', label: 'Tất cả nhóm' },
    ...Object.entries(CATEGORY_META).map(([value, meta]) => ({ value, label: meta.label })),
  ], []);

  const statusOptions = useMemo(() => [
    { value: 'all', label: 'Mọi trạng thái' },
    { value: 'success', label: STATUS_LABEL.success },
    { value: 'failed', label: STATUS_LABEL.failed },
    { value: 'info', label: STATUS_LABEL.info },
  ], []);

  const handleExport = async () => {
    setNotice('');
    setError('');
    try {
      const path = await save({
        defaultPath: `amd-activity-${dayKey(Date.now())}.json`,
        filters: [
          { name: 'JSON', extensions: ['json'] },
          { name: 'CSV', extensions: ['csv'] },
        ],
      });
      if (!path) return;
      const count = await exportActivity(path, { ...query, offset: 0 });
      setNotice(`Đã xuất ${count} hoạt động ra ${path}`);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleClear = async () => {
    const confirmed = await appConfirm(
      'Toàn bộ lịch sử hoạt động đã lưu sẽ bị xóa vĩnh viễn và không thể khôi phục.\nBạn có chắc chắn muốn tiếp tục?',
      { title: 'Xóa lịch sử hoạt động', kind: 'danger', okLabel: 'Xóa toàn bộ' },
    );
    if (!confirmed) return;
    try {
      const removed = await clearActivity(null);
      setNotice(`Đã xóa ${removed} tệp lịch sử hoạt động.`);
      void load(false);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleOpenDir = async () => {
    try {
      await openActivityDirectory();
    } catch (cause) {
      setError(String(cause));
    }
  };

  const statCards: Array<{ key: string; label: string; value: number | string; icon: LucideIcon; tone: string }> = [
    { key: 'today', label: 'Hôm nay', value: stats?.today ?? '–', icon: CalendarDays, tone: 'blue' },
    { key: 'week', label: '7 ngày qua', value: stats?.last7Days ?? '–', icon: Activity, tone: 'indigo' },
    { key: 'failed', label: 'Lỗi (7 ngày)', value: stats?.failed7Days ?? '–', icon: AlertTriangle, tone: 'red' },
    { key: 'install', label: 'Cài / Gỡ (7 ngày)', value: stats?.install7Days ?? '–', icon: PackagePlus, tone: 'amber' },
  ];

  return (
    <main className="main-content activity-history-page" aria-label="Lịch sử hoạt động">
      <PageTitleStrip
        title="Lịch sử hoạt động"
        handbookId="activity-history"
        subtitle="Ghi lại đầy đủ mọi thao tác trong AMD+ để dễ quan sát, kiểm tra và bảo trì. Không lưu token, mật khẩu hay khóa API."
        rightSlot={(
          <div className="activity-actions">
            <button type="button" className="btn btn-secondary" onClick={() => void load(false)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : undefined} /> Làm mới
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void handleExport()}>
              <Download size={14} /> Xuất
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void handleOpenDir()}>
              <FolderOpen size={14} /> Mở thư mục
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void handleClear()}>
              <Trash2 size={14} /> Xóa lịch sử
            </button>
          </div>
        )}
      />

      <section className="activity-stats" aria-label="Thống kê">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.key} className={`activity-stat-card tone-${card.tone}`}>
              <span className="activity-stat-icon"><Icon size={18} /></span>
              <div className="activity-stat-texts">
                <span className="activity-stat-value">{card.value}</span>
                <span className="activity-stat-label">{card.label}</span>
              </div>
            </div>
          );
        })}
      </section>

      <section className="activity-filters" aria-label="Bộ lọc">
        <label className="activity-search">
          <Search size={15} />
          <input
            value={searchDraft}
            maxLength={200}
            placeholder="Tìm theo thao tác, nền tảng, chi tiết…"
            onChange={(event) => setSearchDraft(event.target.value)}
          />
        </label>
        <SingleSelectDropdown variant="compact" value={range} options={RANGE_OPTIONS}
          onChange={(value) => setRange(value as RangeKey)} ariaLabel="Khoảng thời gian" />
        <SingleSelectDropdown variant="compact" value={category} options={categoryOptions}
          onChange={setCategory} ariaLabel="Nhóm hoạt động" />
        <SingleSelectDropdown variant="compact" value={status} options={statusOptions}
          onChange={setStatus} ariaLabel="Trạng thái" />
        <span className="activity-total">{total.toLocaleString('vi-VN')} hoạt động</span>
      </section>

      {error ? <div className="activity-alert is-error" role="alert">{error}</div> : null}
      {notice ? <div className="activity-alert is-success">{notice}</div> : null}

      <section className="activity-timeline" aria-live="polite">
        {groups.length === 0 && !loading ? (
          <div className="activity-empty">
            <Activity size={28} />
            <p>Chưa có hoạt động nào khớp với bộ lọc.</p>
          </div>
        ) : null}

        {groups.map((group) => (
          <div key={group.key} className="activity-day">
            <div className="activity-day-header">
              <span>{group.label}</span>
              <span className="activity-day-count">{group.entries.length}</span>
            </div>
            <VirtualList
              items={group.entries}
              getKey={(entry) => entry.id}
              rowHeight={60}
              gap={6}
              overscan={8}
              virtualizeAbove={100}
              disabled={expandedId !== null}
              useParentScroll
              className="activity-list"
              renderItem={(entry) => {
                const meta = metaOf(entry.category);
                const Icon = meta.icon;
                const expanded = expandedId === entry.id;
                const hasDetail = Boolean(entry.detail || entry.target || entry.durationMs != null);
                return (
                  <div className={`activity-row status-${entry.status}${expanded ? ' is-expanded' : ''}`}>
                    <button
                      type="button"
                      className="activity-row-main"
                      onClick={() => setExpandedId(expanded ? null : entry.id)}
                      aria-expanded={expanded}
                    >
                      <span className="activity-row-icon" style={{ background: meta.color }}>
                        <Icon size={15} />
                      </span>
                      <span className="activity-row-body">
                        <span className="activity-row-title">{humanizeAction(entry.action)}</span>
                        <span className="activity-row-meta">
                          <span className="activity-chip">{meta.label}</span>
                          {entry.platform ? <span className="activity-chip is-platform">{entry.platform}</span> : null}
                          {entry.source === 'ui' ? <span className="activity-chip is-muted">Giao diện</span> : null}
                          {entry.source === 'backend' ? <span className="activity-chip is-muted">Hệ thống</span> : null}
                        </span>
                      </span>
                      <span className={`activity-status status-${entry.status}`}>
                        {STATUS_LABEL[entry.status] ?? entry.status}
                      </span>
                      <span className="activity-row-time">{timeLabel(entry.ts)}</span>
                      <ChevronDown size={15} className="activity-row-caret" />
                    </button>
                    {expanded ? (
                      <div className="activity-row-detail">
                        <dl>
                          <dt>Thời điểm</dt><dd>{new Date(entry.ts).toLocaleString('vi-VN')}</dd>
                          <dt>Mã thao tác</dt><dd><code>{entry.action}</code></dd>
                          {entry.target ? (<><dt>Đối tượng</dt><dd>{entry.target}</dd></>) : null}
                          {entry.durationMs != null ? (<><dt>Thời gian xử lý</dt><dd>{entry.durationMs} ms</dd></>) : null}
                          {entry.detail ? (<><dt>Chi tiết</dt><dd className="activity-detail-text">{entry.detail}</dd></>) : null}
                          {!hasDetail ? (<><dt>Ghi chú</dt><dd>Không có thông tin bổ sung.</dd></>) : null}
                        </dl>
                      </div>
                    ) : null}
                  </div>
                );
              }}
            />
          </div>
        ))}

        {hasMore ? (
          <button
            type="button"
            className="btn btn-secondary activity-load-more"
            disabled={loading}
            onClick={() => void load(true, items.length)}
          >
            {loading ? 'Đang tải…' : `Tải thêm (${(total - items.length).toLocaleString('vi-VN')} còn lại)`}
          </button>
        ) : null}
      </section>

      {stats ? (
        <footer className="activity-footer">
          Lưu tại <code>{stats.directory}</code> · {stats.totalFiles} tệp · {formatBytes(stats.totalBytes)} · Tự động giữ 30 ngày
        </footer>
      ) : null}
    </main>
  );
}

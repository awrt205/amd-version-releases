import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  FileArchive,
  FileText,
  IdCard,
  ListChecks,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { museService } from '../../services/museService';
import { SingleSelectDropdown } from '../SingleSelectDropdown';
import type {
  MuseAccount,
  MuseEmployee,
  MuseEmployeeFile,
  MuseEmployeeSnapshot,
  MuseEmployeeSwap,
  MuseEmployeeTask,
} from '../../types/muse';
import { MuseAvatar } from './MuseAvatar';

interface MuseEmployeesViewProps {
  employees: MuseEmployee[];
  accounts: MuseAccount[];
  tasks: MuseEmployeeTask[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

function formatRelativeAgo(ts: number | null | undefined): string {
  if (!ts) return 'chưa sao lưu';
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'vừa xong';
  if (mins < 60) return `${mins} phút trước`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} giờ trước`;
  return `${Math.floor(hrs / 24)} ngày trước`;
}

export function MuseEmployeesView({
  employees,
  accounts,
  tasks,
  onRefresh,
  onNotify,
}: MuseEmployeesViewProps) {
  const [subTab, setSubTab] = useState<'team' | 'tasks'>('team');
  const [search, setSearch] = useState('');
  const [selectedEmp, setSelectedEmp] = useState<MuseEmployee | null>(null);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);

  // Create form
  const [empName, setEmpName] = useState('');
  const [empHandle, setEmpHandle] = useState('');
  const [empRole, setEmpRole] = useState('');
  const [empAccId, setEmpAccId] = useState('');

  // Assign task form
  const [taskEmpRef, setTaskEmpRef] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskBody, setTaskBody] = useState('');

  // Import/Export ZIP path
  const [zipPath, setZipPath] = useState('');

  // Detail state
  const [files, setFiles] = useState<MuseEmployeeFile[]>([]);
  const [snapshots, setSnapshots] = useState<MuseEmployeeSnapshot[]>([]);
  const [swaps, setSwaps] = useState<MuseEmployeeSwap[]>([]);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [editingSha, setEditingSha] = useState<string | null>(null);
  const [swapTargetAccId, setSwapTargetAccId] = useState('');
  const [swapMode, setSwapMode] = useState<'merge' | 'clean'>('merge');
  const [busy, setBusy] = useState(false);

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const workingCount = useMemo(
    () =>
      employees.filter((e) =>
        tasks.some((t) => t.employeeId === e.id && (t.status === 'running' || t.status === 'queued')),
      ).length,
    [employees, tasks],
  );

  const filteredEmployees = useMemo(() => {
    const q = fold(search.trim());
    const base = q
      ? employees.filter((e) =>
          fold(`${e.name} ${e.handle} ${e.role} ${e.accountAlias ?? ''}`).includes(q),
        )
      : employees;
    return [...base].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [employees, search]);

  const openDetail = async (emp: MuseEmployee) => {
    setSelectedEmp(emp);
    setEditingPath(null);
    try {
      const [fl, sn, sw] = await Promise.all([
        museService.listEmployeeFiles(emp.id),
        museService.listEmployeeSnapshots(emp.id),
        museService.listEmployeeSwaps(emp.id),
      ]);
      setFiles(fl);
      setSnapshots(sn);
      setSwaps(sw);
    } catch (err) {
      onNotify(String(err), 'danger');
    }
  };

  if (selectedEmp) {
    const empTasks = tasks.filter((t) => t.employeeId === selectedEmp.id);
    const acc = selectedEmp.accountId ? accById.get(selectedEmp.accountId) : undefined;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 14 }}>
        <div className="muse-topbar" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              className="muse-icon-btn"
              onClick={() => setSelectedEmp(null)}
              title="Quay lại đội nhân viên"
            >
              <ArrowLeft size={18} />
            </button>
            <MuseAvatar
              avatar={acc?.avatar ?? selectedEmp.name.length}
              alias={selectedEmp.name}
              state={selectedEmp.accountId ? acc?.state ?? 'ready' : 'new'}
              size={46}
              showStatus={false}
            />
            <div>
              <h1 className="muse-page-title" style={{ fontSize: 20 }}>
                {selectedEmp.name}
              </h1>
              <p className="muse-page-sub">
                @{selectedEmp.handle} · {selectedEmp.role || 'Nhân viên AI'} · Tài khoản:{' '}
                <strong>{selectedEmp.accountAlias ?? 'Chưa gán'}</strong>
              </p>
            </div>
          </div>

          <div className="muse-actions-row">
            <button
              type="button"
              className="muse-btn sm"
              onClick={async () => {
                await museService.createEmployeeSnapshot(selectedEmp.id, 'Sao lưu thủ công');
                onNotify('Đã tạo bản chụp nhanh (Snapshot) mới.');
                await openDetail(selectedEmp);
                await onRefresh();
              }}
            >
              <Camera size={13} /> Tạo Snapshot
            </button>
            <button
              type="button"
              className="muse-btn sm"
              onClick={async () => {
                const dest = `${selectedEmp.handle}-backup.zip`;
                try {
                  const out = await museService.exportEmployeeZip(selectedEmp.id, dest);
                  onNotify(`Đã xuất ZIP sạch tại: ${out}`);
                } catch (err) {
                  onNotify(String(err), 'danger');
                }
              }}
            >
              <FileArchive size={13} /> Xuất ZIP
            </button>
            <button
              type="button"
              className="muse-btn danger sm"
              onClick={async () => {
                await museService.deleteEmployee(selectedEmp.id);
                setSelectedEmp(null);
                onNotify(`Đã xoá nhân viên ${selectedEmp.name}.`);
                await onRefresh();
              }}
            >
              <Trash2 size={13} /> Xoá
            </button>
          </div>
        </div>

        <div className="muse-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Chuyển tài khoản 7 bước */}
          <section className="muse-glass-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 14 }}>
                <ArrowLeftRight size={15} /> Chuyển tài khoản an toàn 7 bước (7-Step Account Swap)
              </strong>
              <span className="muse-pill ok">Tự sao lưu trước khi ghi</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <div style={{ width: 220 }}>
                <SingleSelectDropdown
                  className="muse-dropdown muse-dropdown-full"
                  variant="compact"
                  value={swapTargetAccId}
                  onChange={setSwapTargetAccId}
                  ariaLabel="Chọn tài khoản Muse đích"
                  options={[
                    { value: '', label: 'Chọn tài khoản Muse đích…' },
                    ...accounts.map((a) => ({
                      value: a.id,
                      label: `${a.alias} (${a.state})`,
                    })),
                  ]}
                />
              </div>
              <div style={{ width: 175 }}>
                <SingleSelectDropdown
                  className="muse-dropdown muse-dropdown-full"
                  variant="compact"
                  value={swapMode}
                  onChange={(v) => setSwapMode(v as 'merge' | 'clean')}
                  ariaLabel="Chế độ chuyển tài khoản"
                  options={[
                    { value: 'merge', label: 'Chế độ Gộp (Merge)' },
                    { value: 'clean', label: 'Chế độ Sạch (Clean)' },
                  ]}
                />
              </div>
              <button
                type="button"
                className="muse-btn primary sm"
                disabled={busy || !swapTargetAccId}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const sw = await museService.runEmployeeSwap(
                      selectedEmp.id,
                      swapTargetAccId,
                      swapMode,
                    );
                    onNotify(`Hoàn tất chuyển tài khoản 7 bước (${sw.filesWritten} tệp đã ghi).`);
                    await onRefresh();
                    await openDetail({ ...selectedEmp, accountId: swapTargetAccId });
                  } catch (err) {
                    onNotify(String(err), 'danger');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Đang chạy 7 bước…' : 'Chạy chuyển tài khoản 7 bước'}
              </button>
            </div>
            {swaps.length > 0 && (
              <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {swaps.slice(0, 3).map((sw) => (
                  <span key={sw.id} className="muse-pill neutral">
                    Bước {sw.currentStep}/7 · {sw.stepLabel} · {sw.status}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Kho tệp CAS SHA-256 & 30 Snapshots */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <section className="muse-glass-card" style={{ padding: 16 }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <FileText size={15} /> Hồ sơ tệp CAS SHA-256 ({files.length})
              </strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                {files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    className="muse-btn sm"
                    style={{ justifyContent: 'space-between', borderRadius: 11 }}
                    onClick={async () => {
                      const res = await museService.readEmployeeFile(selectedEmp.id, f.path);
                      setEditingPath(res.path);
                      setEditingContent(res.content);
                      setEditingSha(res.sha256);
                    }}
                  >
                    <span className="muse-mono">{f.path}</span>
                    <span style={{ fontSize: 11, color: 'var(--m-ink-3)' }}>
                      {f.sizeBytes} B
                    </span>
                  </button>
                ))}
              </div>
              {editingPath && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }} className="muse-mono">
                    Đang sửa: {editingPath}
                  </div>
                  <textarea
                    className="muse-textarea muse-mono"
                    rows={6}
                    value={editingContent}
                    onChange={(e) => setEditingContent(e.target.value)}
                  />
                  <button
                    type="button"
                    className="muse-btn primary sm"
                    style={{ alignSelf: 'flex-end' }}
                    onClick={async () => {
                      await museService.writeEmployeeFile(
                        selectedEmp.id,
                        editingPath,
                        editingContent,
                        editingSha,
                      );
                      onNotify(`Đã lưu ${editingPath}.`);
                      await openDetail(selectedEmp);
                    }}
                  >
                    <Save size={12} /> Lưu tệp
                  </button>
                </div>
              )}
            </section>

            <section className="muse-glass-card" style={{ padding: 16 }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <Camera size={15} /> Bản chụp nhanh ({snapshots.length}/30)
              </strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                {snapshots.length === 0 ? (
                  <span style={{ fontSize: 12.5, color: 'var(--m-ink-2)' }}>Chưa có snapshot nào.</span>
                ) : (
                  snapshots.slice(0, 8).map((sn) => (
                    <div
                      key={sn.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 11,
                        border: '1px solid var(--m-line)',
                      }}
                    >
                      <div style={{ fontSize: 12 }}>
                        <strong>{sn.note || sn.kind}</strong> · {sn.filesCount} tệp
                        <div style={{ color: 'var(--m-ink-3)', fontSize: 11 }}>
                          {new Date(sn.createdAtMs).toLocaleString('vi-VN')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="muse-btn sm"
                        onClick={async () => {
                          const restored = await museService.restoreEmployeeSnapshot(
                            selectedEmp.id,
                            sn.id,
                          );
                          onNotify(`Đã khôi phục ${restored} tệp từ snapshot.`);
                          await openDetail(selectedEmp);
                        }}
                      >
                        <RotateCcw size={12} /> Khôi phục
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {empTasks.length > 0 && (
            <section className="muse-glass-card" style={{ padding: 16 }}>
              <strong style={{ fontSize: 14 }}>Công việc của {selectedEmp.name}</strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                {empTasks.map((t) => (
                  <div
                    key={t.code}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 11,
                      border: '1px solid var(--m-line)',
                    }}
                  >
                    <span>
                      <strong className="muse-mono">{t.code}</strong> · {t.title}
                    </span>
                    <span className="muse-pill neutral">{t.status}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">Nhân viên</h1>
          <p className="muse-page-sub">
            {employees.length} nhân viên · {workingCount} đang làm việc
          </p>
        </div>
        <div className="muse-actions-row">
          <button
            type="button"
            className="muse-btn"
            disabled={employees.length === 0}
            onClick={() => {
              setTaskEmpRef(employees[0]?.handle ?? '');
              setAssignOpen(true);
            }}
          >
            <Send size={14} /> Giao việc
          </button>
          <button type="button" className="muse-btn" onClick={() => setImportOpen(true)}>
            <FileArchive size={14} /> Nhập ZIP
          </button>
          <button type="button" className="muse-btn primary" onClick={() => setCreateOpen(true)}>
            <UserPlus size={14} /> Tạo nhân viên
          </button>
        </div>
      </div>

      <div className="muse-filter-bar">
        <div className="muse-segmented">
          <button
            type="button"
            className={`muse-segmented-btn${subTab === 'team' ? ' active' : ''}`}
            onClick={() => setSubTab('team')}
          >
            <IdCard size={14} /> Đội
          </button>
          <button
            type="button"
            className={`muse-segmented-btn${subTab === 'tasks' ? ' active' : ''}`}
            onClick={() => setSubTab('tasks')}
          >
            <ListChecks size={14} /> Tất cả việc ({tasks.length})
          </button>
        </div>

        <div className="muse-search-box">
          <Search size={14} className="muse-search-icon" />
          <input
            className="muse-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm nhân viên"
          />
        </div>
      </div>

      <div className="muse-scroll">
        {subTab === 'team' ? (
          filteredEmployees.length === 0 ? (
            <div className="muse-empty">
              <div className="muse-empty-icon">
                <IdCard size={24} />
              </div>
              <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Chưa có nhân viên nào</div>
              <div style={{ fontSize: 13, maxWidth: 440 }}>
                Nhân viên là một hồ sơ riêng (tính cách, bộ nhớ, skill) chạy trên tài khoản Muse và
                mang nguyên bộ nhớ theo khi chuyển tài khoản 7 bước.
              </div>
              <button type="button" className="muse-btn primary" onClick={() => setCreateOpen(true)}>
                <UserPlus size={14} /> Tạo nhân viên đầu tiên
              </button>
            </div>
          ) : (
            <div className="muse-emp-grid">
              {filteredEmployees.map((emp, idx) => {
                const openTask = tasks.find(
                  (t) =>
                    t.employeeId === emp.id &&
                    (t.status === 'running' || t.status === 'queued' || t.status === 'waiting_account'),
                );
                const statusTone = openTask
                  ? 'accent'
                  : !emp.accountId
                    ? 'attention'
                    : 'ok';
                const statusLabel = openTask
                  ? 'Đang làm việc'
                  : !emp.accountId
                    ? 'Cần tài khoản'
                    : 'Đang rảnh';
                const acc = emp.accountId ? accById.get(emp.accountId) : undefined;
                return (
                  <article
                    key={emp.id}
                    className="muse-glass-card muse-emp-card"
                    onClick={() => void openDetail(emp)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                        <MuseAvatar
                          avatar={acc?.avatar ?? (idx + 3) % 8}
                          alias={emp.name}
                          state={openTask ? 'busy' : emp.accountId ? 'ready' : 'new'}
                          size={44}
                          showStatus={false}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 15,
                              fontWeight: 700,
                              color: 'var(--m-ink)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {emp.name}
                          </div>
                          <div className="muse-mono" style={{ fontSize: 12, color: 'var(--m-ink-3)' }}>
                            @{emp.handle}
                          </div>
                        </div>
                      </div>
                      <span className={`muse-pill ${statusTone}`}>
                        <span className="muse-pill-dot" />
                        {statusLabel}
                      </span>
                    </div>

                    <div className="muse-emp-meta">
                      <span className="muse-emp-meta-label">Tài khoản</span>
                      <span
                        className="muse-emp-meta-val"
                        style={!emp.accountId ? { color: 'var(--m-attention-ink)' } : undefined}
                      >
                        {emp.accountAlias ?? 'Chưa gán tài khoản'}
                      </span>

                      <span className="muse-emp-meta-label">Công việc</span>
                      <span className="muse-emp-meta-val">
                        {openTask ? (
                          <>
                            <span className="muse-mono">{openTask.code}</span> {openTask.title}
                          </>
                        ) : (
                          'Chưa có việc đang mở'
                        )}
                      </span>

                      <span className="muse-emp-meta-label">Sao lưu</span>
                      <span className="muse-emp-meta-val">
                        {emp.snapshotsCount > 0
                          ? formatRelativeAgo(emp.lastSyncedAtMs ?? emp.createdAtMs)
                          : 'chưa có'}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tasks.length === 0 ? (
              <div className="muse-empty">
                <div className="muse-empty-icon">
                  <ListChecks size={24} />
                </div>
                <div style={{ fontWeight: 600 }}>Chưa có công việc nào được giao</div>
              </div>
            ) : (
              tasks.map((t) => (
                <div
                  key={t.code}
                  className="muse-glass-card"
                  style={{
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      <span className="muse-mono">{t.code}</span> · {t.title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--m-ink-2)', marginTop: 2 }}>
                      @{t.employeeHandle} · {t.turnsCount} lượt trao đổi
                      {t.carried ? ' · Đã mang theo sau chuyển tài khoản' : ''}
                    </div>
                  </div>
                  <span
                    className={`muse-pill ${
                      t.status === 'done'
                        ? 'ok'
                        : t.status === 'running'
                          ? 'accent'
                          : t.status === 'failed'
                            ? 'danger'
                            : 'attention'
                    }`}
                  >
                    <span className="muse-pill-dot" />
                    {t.status}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Modal Tạo nhân viên */}
      {createOpen && (
        <div className="muse-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="muse-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Tạo nhân viên Muse mới</h3>
              <button type="button" className="muse-icon-btn" onClick={() => setCreateOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <input
              className="muse-input"
              placeholder="Tên nhân viên (ví dụ: Editor, Researcher, Scriptwriter)"
              value={empName}
              onChange={(e) => {
                setEmpName(e.target.value);
                if (!empHandle) {
                  setEmpHandle(
                    fold(e.target.value)
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, ''),
                  );
                }
              }}
            />
            <input
              className="muse-input muse-mono"
              placeholder="Handle định danh (ví dụ: editor)"
              value={empHandle}
              onChange={(e) => setEmpHandle(e.target.value)}
            />
            <input
              className="muse-input"
              placeholder="Vai trò / mô tả ngắn"
              value={empRole}
              onChange={(e) => setEmpRole(e.target.value)}
            />
            <SingleSelectDropdown
              className="muse-dropdown muse-dropdown-full"
              value={empAccId}
              onChange={setEmpAccId}
              ariaLabel="Gán tài khoản cho nhân viên"
              options={[
                { value: '', label: 'Chưa gán tài khoản (gán sau)' },
                ...accounts.map((a) => ({
                  value: a.id,
                  label: a.alias,
                })),
              ]}
            />
            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="muse-btn" onClick={() => setCreateOpen(false)}>
                Huỷ
              </button>
              <button
                type="button"
                className="muse-btn primary"
                disabled={!empName.trim() || !empHandle.trim()}
                onClick={async () => {
                  try {
                    await museService.createEmployee({
                      name: empName.trim(),
                      handle: empHandle.trim(),
                      role: empRole.trim() || 'Trợ lý AI',
                      accountId: empAccId || null,
                    });
                    setCreateOpen(false);
                    setEmpName('');
                    setEmpHandle('');
                    setEmpRole('');
                    onNotify('Đã tạo nhân viên Muse mới.');
                    await onRefresh();
                  } catch (err) {
                    onNotify(String(err), 'danger');
                  }
                }}
              >
                Tạo nhân viên
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Giao việc */}
      {assignOpen && (
        <div className="muse-backdrop" onClick={() => setAssignOpen(false)}>
          <div className="muse-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Giao việc cho nhân viên</h3>
              <button type="button" className="muse-icon-btn" onClick={() => setAssignOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <SingleSelectDropdown
              className="muse-dropdown muse-dropdown-full"
              value={taskEmpRef}
              onChange={setTaskEmpRef}
              ariaLabel="Chọn nhân viên nhận việc"
              options={employees.map((e) => ({
                value: e.handle,
                label: `${e.name} (@${e.handle})`,
              }))}
            />
            <input
              className="muse-input"
              placeholder="Tiêu đề công việc (ví dụ: Biên tập bản tin tháng 10)"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
            />
            <textarea
              className="muse-textarea"
              rows={4}
              placeholder="Mô tả yêu cầu chi tiết…"
              value={taskBody}
              onChange={(e) => setTaskBody(e.target.value)}
            />
            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="muse-btn" onClick={() => setAssignOpen(false)}>
                Huỷ
              </button>
              <button
                type="button"
                className="muse-btn primary"
                disabled={!taskEmpRef || !taskTitle.trim()}
                onClick={async () => {
                  try {
                    const t = await museService.createEmployeeTask(
                      taskEmpRef,
                      taskTitle.trim(),
                      taskBody.trim() || taskTitle.trim(),
                    );
                    setAssignOpen(false);
                    setTaskTitle('');
                    setTaskBody('');
                    onNotify(`Đã giao việc ${t.code} thành công.`);
                    await onRefresh();
                  } catch (err) {
                    onNotify(String(err), 'danger');
                  }
                }}
              >
                Giao việc
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nhập ZIP */}
      {importOpen && (
        <div className="muse-backdrop" onClick={() => setImportOpen(false)}>
          <div className="muse-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Nhập hồ sơ nhân viên từ ZIP</h3>
              <button type="button" className="muse-icon-btn" onClick={() => setImportOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <input
              className="muse-input"
              placeholder="Đường dẫn đầy đủ tệp .zip hồ sơ nhân viên"
              value={zipPath}
              onChange={(e) => setZipPath(e.target.value)}
            />
            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="muse-btn" onClick={() => setImportOpen(false)}>
                Huỷ
              </button>
              <button
                type="button"
                className="muse-btn primary"
                disabled={!zipPath.trim()}
                onClick={async () => {
                  try {
                    const emp = await museService.importEmployeeZip(zipPath.trim());
                    setImportOpen(false);
                    setZipPath('');
                    onNotify(`Đã nhập nhân viên ${emp.name} (@${emp.handle}).`);
                    await onRefresh();
                  } catch (err) {
                    onNotify(String(err), 'danger');
                  }
                }}
              >
                Nhập ZIP
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

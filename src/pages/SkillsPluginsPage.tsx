import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  CheckCircle2,
  FolderOpen,
  FolderSearch,
  Layers,
  Network,
  Package,
  Puzzle,
  RefreshCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import { PageTitleStrip } from '../components/PageTitleStrip';
import './SkillsPluginsPage.css';

interface AiSkillTargetSummary {
  id: string;
  name: string;
  skillsDir: string;
  pluginsDir: string | null;
  installedSkillsCount: number;
  totalCatalogSkills: number;
  totalDetectedSkills: number;
  installedPluginsCount: number;
  fullPackInstalled: boolean;
  detectedOnDisk: boolean;
}

interface CatalogSkillItem {
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
  descriptionVi: string;
  descriptionEn: string;
  installed: boolean;
  installPath: string;
}

interface NativePluginItem {
  name: string;
  displayName: string;
  description: string;
  version: string;
  enabled: boolean;
  path: string;
  isBundledPack: boolean;
  isSelf: boolean;
  skillsCount: number;
  sourceLabel: string;
  hasMcp: boolean;
  hasHooks: boolean;
  rulesCount: number;
  commandsCount: number;
  canToggle: boolean;
}

interface CustomSkillItem {
  id: string;
  name: string;
  description: string;
  path: string;
  sourceKind: string;
  sourceLabel: string;
  pluginName: string | null;
  canRemove: boolean;
  enabled: boolean;
  vaultId: string | null;
}

interface ScannedLocationInfo {
  label: string;
  path: string;
  exists: boolean;
  skillsFound: number;
  pluginsFound: number;
}

interface ExtraSkillPackItem {
  id: string;
  name: string;
  repoUrl: string;
  badge: string;
  taglineVi: string;
  descriptionVi: string;
  installed: boolean;
  installedSkillsCount: number;
  totalSkillsCount: number;
  skills: CatalogSkillItem[];
  cliInstallCommand: string | null;
  mcpInstallCommand: string | null;
  platformSetupCommand: string | null;
  slashCommands: string[];
  ruleInstalled: boolean;
  rulePath: string | null;
}

interface SkillsPluginsState {
  activeAiId: string;
  activeAiName: string;
  skillsDir: string;
  pluginsDir: string | null;
  fullPackInstalled: boolean;
  aiTargets: AiSkillTargetSummary[];
  catalogSkills: CatalogSkillItem[];
  extraPacks: ExtraSkillPackItem[];
  installedPlugins: NativePluginItem[];
  customSkills: CustomSkillItem[];
  scannedLocations: ScannedLocationInfo[];
}

const SOURCE_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Tất cả nguồn' },
  { id: 'builtin', label: 'Built-in / Hệ thống' },
  { id: 'plugin', label: 'Từ Plugin' },
  { id: 'user', label: 'Tùy chỉnh' },
  { id: 'shared', label: 'Shared / Workspace' },
  { id: 'command', label: 'Commands & Agents' },
];

const CATEGORY_ORDER: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'meta', label: 'Điều phối' },
  { id: 'define', label: 'Định nghĩa' },
  { id: 'plan', label: 'Lập kế hoạch' },
  { id: 'build', label: 'Xây dựng' },
  { id: 'verify', label: 'Kiểm chứng' },
  { id: 'review', label: 'Đánh giá' },
  { id: 'ship', label: 'Phát hành' },
];

export function SkillsPluginsPage() {
  const [activeAiId, setActiveAiId] = useState<string>('antigravity');
  const cachedByAi = useAppPreloadStore((s) => s.skillsByAi);
  const setCachedSkills = useAppPreloadStore((s) => s.setSkillsState);
  const initialCached = (cachedByAi[activeAiId] as SkillsPluginsState | undefined) ?? null;

  const [state, setStateLocal] = useState<SkillsPluginsState | null>(initialCached);
  const setState = useCallback(
    (next: SkillsPluginsState | null) => {
      setStateLocal(next);
      if (next) setCachedSkills(next.activeAiId, next);
    },
    [setCachedSkills],
  );
  const [loading, setLoading] = useState<boolean>(!initialCached);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [category, setCategory] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [workspacePath, setWorkspacePath] = useState<string>('');
  const workspacePathRef = useRef<string>('');
  workspacePathRef.current = workspacePath;
  const loadSeqRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [showAuditLocations, setShowAuditLocations] = useState<boolean>(false);

  const loadState = useCallback(
    async (aiId: string, wsPath?: string, forceRefresh = false) => {
      const seq = ++loadSeqRef.current;
      const cached = (useAppPreloadStore.getState().skillsByAi[aiId] as
        | SkillsPluginsState
        | undefined) ?? null;
      if (cached && !wsPath && !forceRefresh) {
        setStateLocal(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const next = await invoke<SkillsPluginsState>('skills_plugins_get_state', {
          aiId,
          workspacePath: (wsPath ?? workspacePathRef.current).trim() || null,
          forceRefresh,
        });
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setState(next);
      } catch (cause) {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setError(String(cause));
        }
      } finally {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [setState],
  );

  useEffect(() => {
    void loadState(activeAiId);
  }, [activeAiId, loadState]);

  const handleTogglePack = async (enabled: boolean) => {
    if (busyKey) return;
    setBusyKey('pack');
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_pack', {
        aiId: activeAiId,
        enabled,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSkill = async (skillId: string, enabled: boolean) => {
    if (busyKey) return;
    setBusyKey(`skill:${skillId}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_skill', {
        aiId: activeAiId,
        skillId,
        enabled,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleNativePlugin = async (pluginName: string, enabled: boolean) => {
    if (busyKey) return;
    setBusyKey(`plugin:${pluginName}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_native_plugin', {
        aiId: activeAiId,
        pluginName,
        enabled,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveCustomSkill = async (skillId: string) => {
    if (busyKey) return;
    setBusyKey(`custom:${skillId}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_remove_custom_skill', {
        aiId: activeAiId,
        skillId,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleExtraPack = async (packId: string, enabled: boolean) => {
    if (busyKey) return;
    setBusyKey(`extra-pack:${packId}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_extra_pack', {
        aiId: activeAiId,
        packId,
        enabled,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleExtraPackSkill = async (
    packId: string,
    skillId: string,
    enabled: boolean,
  ) => {
    if (busyKey) return;
    setBusyKey(`extra-skill:${packId}:${skillId}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_extra_pack_skill', {
        aiId: activeAiId,
        packId,
        skillId,
        enabled,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleDetectedItem = async (item: CustomSkillItem, enabled: boolean) => {
    if (busyKey) return;
    setBusyKey(`detected:${item.path}`);
    setError('');
    try {
      const next = await invoke<SkillsPluginsState>('skills_plugins_toggle_detected_item', {
        aiId: activeAiId,
        itemPath: item.path,
        vaultId: item.vaultId,
        name: item.name,
        description: item.description,
        sourceKind: item.sourceKind,
        sourceLabel: item.sourceLabel,
        pluginName: item.pluginName,
        enabled,
        workspacePath: workspacePath.trim() || null,
      });
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenFolder = async (folderPath: string) => {
    try {
      await invoke('open_folder', { path: folderPath });
    } catch (cause) {
      setError(String(cause));
    }
  };

  const filteredSkills = useMemo(() => {
    const items = state?.catalogSkills ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.descriptionVi.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [state?.catalogSkills, search, category]);

  const installedCount = useMemo(
    () => (state?.catalogSkills ?? []).filter((s) => s.installed).length,
    [state?.catalogSkills],
  );
  const totalCount = state?.catalogSkills.length ?? 26;

  const filteredDetectedSkills = useMemo(() => {
    const items = state?.customSkills ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter === 'builtin' && item.sourceKind !== 'builtin' && item.sourceKind !== 'system') {
        return false;
      }
      if (sourceFilter === 'plugin' && item.sourceKind !== 'plugin') return false;
      if (sourceFilter === 'user' && item.sourceKind !== 'user') return false;
      if (sourceFilter === 'shared' && item.sourceKind !== 'shared' && item.sourceKind !== 'workspace') {
        return false;
      }
      if (sourceFilter === 'command' && item.sourceKind !== 'command' && item.sourceKind !== 'agent') {
        return false;
      }
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.sourceLabel.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
      );
    });
  }, [state?.customSkills, sourceFilter, search]);

  const extraInstalledCount = useMemo(
    () => (state?.extraPacks ?? []).reduce((sum, p) => sum + p.installedSkillsCount, 0),
    [state?.extraPacks],
  );
  const totalDetectedSkillsCount =
    installedCount + extraInstalledCount + (state?.customSkills.length ?? 0);

  return (
    <main className="main-content skills-plugins-page">
      <PageTitleStrip
        title="Skill & Plugin"
        subtitle="Chọn ứng dụng AI bên dưới, bật công tắc để Cài đặt hoặc tắt để Gỡ cài đặt Skill & Plugin trực tiếp vào đúng thư mục của ứng dụng đó."
        handbookId="skills-plugins"
        rightSlot={
          <>
            {state?.skillsDir && (
              <button
                type="button"
                className="btn btn-secondary"
                title={`Mở thư mục Skill trên máy: ${state.skillsDir}`}
                onClick={() => void handleOpenFolder(state.skillsDir)}
              >
                <FolderOpen size={15} />
                <span>Mở thư mục Skill</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loading || Boolean(busyKey)}
              title="Quét lại toàn bộ Skill và Plugin của ứng dụng AI đang chọn"
              onClick={() => void loadState(activeAiId, undefined, true)}
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {/* Sub-tabs for each AI application */}
      <div className="sp-ai-tabs" role="tablist" aria-label="Chọn ứng dụng AI">
        {(state?.aiTargets ?? []).map((target) => {
          const isActive = target.id === activeAiId;
          return (
            <button
              key={target.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`sp-ai-tab${isActive ? ' active' : ''}`}
              onClick={() => setActiveAiId(target.id)}
            >
              <span className={`sp-ai-dot${target.detectedOnDisk ? ' detected' : ''}`} />
              <span>{target.name}</span>
              <span className="sp-ai-count">
                {target.totalDetectedSkills}s · {target.installedPluginsCount}p
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="sp-error-banner" role="alert">
          {error}
        </div>
      )}

      {/* Deep Audit Summary Strip */}
      {state && (
        <section className="sp-section">
          <div className="sp-audit-strip">
            <div className="sp-audit-kpi">
              <span>Tổng Skill đã phát hiện</span>
              <strong>{totalDetectedSkillsCount}</strong>
            </div>
            <div className="sp-audit-kpi">
              <span>Plugin đã cài trên {state.activeAiName}</span>
              <strong>{state.installedPlugins.length}</strong>
            </div>
            <div className="sp-audit-kpi">
              <span>Gói Agent Skills chuẩn</span>
              <strong>{installedCount}/{totalCount}</strong>
            </div>
            <div className="sp-audit-kpi">
              <span>Thư mục đã kiểm tra</span>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong>
                  {state.scannedLocations.filter((l) => l.exists).length}/{state.scannedLocations.length}
                </strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowAuditLocations((v) => !v)}
                >
                  <FolderSearch size={13} />
                  <span>{showAuditLocations ? 'Ẩn' : 'Chi tiết'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="sp-ws-row">
            <input
              type="text"
              className="sp-search-input"
              style={{ flex: '1 1 300px' }}
              placeholder="Quét thêm Skill cấp dự án (nhập đường dẫn Workspace tùy chọn, vd: C:\Projects\my-app)..."
              value={workspacePath}
              onChange={(e) => setWorkspacePath(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading}
              onClick={() => void loadState(activeAiId, workspacePath)}
            >
              <FolderSearch size={14} />
              <span>Quét sâu kèm Workspace</span>
            </button>
          </div>

          {showAuditLocations && (
            <div className="sp-audit-panel">
              {state.scannedLocations.map((loc, idx) => (
                <div key={`${loc.path}-${idx}`} className="sp-audit-loc-row">
                  <div>
                    <strong>{loc.label}</strong>
                    <div className="sp-audit-loc-path">{loc.path}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`sp-source-badge ${loc.exists ? 'builtin' : ''}`}>
                      {loc.exists ? 'Tồn tại' : 'Chưa tạo'}
                    </span>
                    {loc.pluginsFound > 0 && (
                      <span className="sp-item-cat">{loc.pluginsFound} plugin</span>
                    )}
                    {loc.skillsFound > 0 && (
                      <span className="sp-item-cat">{loc.skillsFound} skill</span>
                    )}
                    {loc.exists && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleOpenFolder(loc.path)}
                      >
                        <FolderOpen size={12} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Extra Featured Skill Packs: Ponytail 5 & Graphify v8 */}
      {state && state.extraPacks && state.extraPacks.length > 0 && (
        <section className="sp-section">
          <div className="sp-section-head">
            <div className="sp-section-title">
              <Package size={16} />
              <span>Bộ Skill chuyên sâu mới (Ponytail 5 &amp; Graphify v8)</span>
            </div>
          </div>

          <div className="sp-extra-packs-grid">
            {state.extraPacks.map((pack) => {
              const isPackBusy = busyKey === `extra-pack:${pack.id}`;
              const isGraphify = pack.id === 'graphify';
              return (
                <div key={pack.id} className="sp-extra-pack-card">
                  <div className="sp-extra-pack-head">
                    <div className="sp-extra-pack-title-block">
                      <div className="sp-pack-title">
                        {isGraphify ? <Network size={18} /> : <Scissors size={18} />}
                        <span>{pack.name}</span>
                        <span className="sp-item-cat">
                          {pack.installedSkillsCount}/{pack.totalSkillsCount} skill
                        </span>
                        <span className="sp-item-cat">{pack.badge}</span>
                      </div>
                      <p className="sp-pack-desc">{pack.descriptionVi}</p>
                      {pack.rulePath && (
                        <div className="sp-extra-pack-meta">
                          <span className="sp-item-cat">
                            Rule: {pack.ruleInstalled ? 'Đã cài' : 'Chưa bật'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="sp-pack-control">
                      <span className={`sp-toggle-state-text${pack.installed ? ' is-on' : ''}`}>
                        {isPackBusy ? 'Đang xử lý...' : pack.installed ? 'Đã cài đặt' : 'Chưa cài'}
                      </span>
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={pack.installed}
                          disabled={Boolean(busyKey)}
                          onChange={(e) => void handleToggleExtraPack(pack.id, e.target.checked)}
                        />
                        <span className="slider" />
                      </label>
                    </div>
                  </div>

                  {/* Slash commands reference */}
                  {pack.slashCommands.length > 0 && (
                    <div className="sp-extra-cmds">
                      <span className="sp-extra-cmds-label">Lệnh nhanh:</span>
                      {pack.slashCommands.map((cmd) => (
                        <code key={cmd} className="sp-cmd-chip">
                          {cmd}
                        </code>
                      ))}
                    </div>
                  )}

                  {/* Individual skills in this pack */}
                  <div className="sp-extra-skills-list">
                    {pack.skills.map((skill) => {
                      const isSkillBusy =
                        busyKey === `extra-skill:${pack.id}:${skill.id}` || isPackBusy;
                      return (
                        <article key={skill.id} className="sp-extra-skill-row">
                          <div className="sp-item-main">
                            <div className="sp-item-top">
                              <span className="sp-item-name">{skill.name}</span>
                              <span className="sp-item-cat">{skill.categoryLabel}</span>
                            </div>
                            <p className="sp-item-desc">{skill.descriptionVi}</p>
                          </div>
                          <div className="sp-item-right">
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={skill.installed}
                                disabled={Boolean(busyKey)}
                                onChange={(e) =>
                                  void handleToggleExtraPackSkill(
                                    pack.id,
                                    skill.id,
                                    e.target.checked,
                                  )
                                }
                              />
                              <span className="slider" />
                            </label>
                            <span
                              className={`sp-toggle-state-text${skill.installed ? ' is-on' : ''}`}
                            >
                              {isSkillBusy ? '...' : skill.installed ? 'Đã cài' : 'Chưa cài'}
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Agent Skills Plugin Pack Master Toggle */}
      {state && (
        <section className="sp-pack-card">
          <div className="sp-pack-info">
            <div className="sp-pack-title">
              <Package size={18} />
              <span>Gói Agent Skills cho {state.activeAiName}</span>
              <span className="sp-pack-badge">
                {installedCount}/{totalCount} kỹ năng đang bật
              </span>
            </div>
            <p className="sp-pack-desc">
              Bật để cài trọn bộ {totalCount} kỹ năng lập trình chuẩn (Spec, Plan, Build, TDD, Review, Security, Performance, Ship) cùng lệnh/agent tương thích cho {state.activeAiName}. Tắt để gỡ sạch toàn bộ gói này ra khỏi {state.activeAiName}.
            </p>
            <div className="sp-pack-path">
              <span>Thư mục đích: {state.skillsDir}</span>
            </div>
          </div>
          <div className="sp-pack-control">
            <span className={`sp-toggle-state-text${state.fullPackInstalled ? ' is-on' : ''}`}>
              {busyKey === 'pack'
                ? 'Đang xử lý...'
                : state.fullPackInstalled
                  ? 'Đang bật'
                  : 'Đã tắt'}
            </span>
            <label className="switch">
              <input
                type="checkbox"
                checked={state.fullPackInstalled}
                disabled={Boolean(busyKey)}
                onChange={(event) => void handleTogglePack(event.target.checked)}
              />
              <span className="slider" />
            </label>
          </div>
        </section>
      )}

      {/* Native Plugins installed on disk (e.g., Antigravity / Codex plugins) */}
      {state && state.installedPlugins.length > 0 && (
        <section className="sp-section">
          <div className="sp-section-head">
            <div className="sp-section-title">
              <Layers size={16} />
              <span>Plugin đã cài trên {state.activeAiName} ({state.installedPlugins.length})</span>
            </div>
            {state.pluginsDir && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleOpenFolder(state.pluginsDir!)}
              >
                <FolderOpen size={14} />
                <span>Mở thư mục Plugin</span>
              </button>
            )}
          </div>
          <div className="sp-grid">
            {state.installedPlugins.map((plugin) => (
              <article key={`${plugin.sourceLabel}:${plugin.path}`} className="sp-item-card">
                <div className="sp-item-main">
                  <div className="sp-item-top">
                    <span className="sp-item-name">{plugin.displayName}</span>
                    {plugin.version && <span className="sp-item-cat">V{plugin.version}</span>}
                    <span className="sp-source-badge plugin">{plugin.sourceLabel}</span>
                    {plugin.skillsCount > 0 && (
                      <span className="sp-item-cat">{plugin.skillsCount} skill</span>
                    )}
                    {plugin.hasMcp && <span className="sp-item-cat">MCP</span>}
                    {plugin.hasHooks && <span className="sp-item-cat">Hooks</span>}
                    {plugin.rulesCount > 0 && (
                      <span className="sp-item-cat">{plugin.rulesCount} rules</span>
                    )}
                    {plugin.commandsCount > 0 && (
                      <span className="sp-item-cat">{plugin.commandsCount} cmds</span>
                    )}
                  </div>
                  <p className="sp-item-desc">
                    {plugin.description || `Plugin tại ${plugin.path}`}
                  </p>
                  <div className="sp-audit-loc-path" style={{ marginTop: 4 }}>{plugin.path}</div>
                </div>
                <div className="sp-item-right">
                  {plugin.canToggle ? (
                    <>
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={plugin.enabled}
                          disabled={plugin.isSelf || Boolean(busyKey)}
                          onChange={(event) =>
                            void handleToggleNativePlugin(plugin.name, event.target.checked)
                          }
                        />
                        <span className="slider" />
                      </label>
                      <span className={`sp-toggle-state-text${plugin.enabled ? ' is-on' : ''}`}>
                        {plugin.isSelf ? 'Hệ thống' : plugin.enabled ? 'Đang bật' : 'Đã tắt'}
                      </span>
                    </>
                  ) : (
                    <span className="sp-toggle-state-text is-on">
                      <CheckCircle2 size={13} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                      Đã cài
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    title="Mở thư mục Plugin"
                    onClick={() => void handleOpenFolder(plugin.path)}
                  >
                    <FolderOpen size={12} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 26 Individual Agent Skills with Bật/Tắt toggle */}
      <section className="sp-section">
        <div className="sp-section-head">
          <div className="sp-section-title">
            <Puzzle size={16} />
            <span>Danh sách Kỹ năng Agent Skills ({filteredSkills.length}/{totalCount})</span>
          </div>
          <div className="sp-toolbar">
            <input
              type="text"
              className="sp-search-input"
              placeholder="Tìm tên kỹ năng hoặc mô tả..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>

        <div className="sp-category-pills">
          {CATEGORY_ORDER.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`sp-cat-pill${category === cat.id ? ' active' : ''}`}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {loading && !state ? (
          <div className="sp-empty">Đang tải danh sách Skill &amp; Plugin...</div>
        ) : filteredSkills.length === 0 ? (
          <div className="sp-empty">Không tìm thấy kỹ năng phù hợp.</div>
        ) : (
          <div className="sp-grid">
            {filteredSkills.map((skill) => {
              const isBusy = busyKey === `skill:${skill.id}` || busyKey === 'pack';
              return (
                <article key={skill.id} className="sp-item-card">
                  <div className="sp-item-main">
                    <div className="sp-item-top">
                      <span className="sp-item-name">{skill.name}</span>
                      <span className="sp-item-cat">{skill.categoryLabel}</span>
                    </div>
                    <p className="sp-item-desc">{skill.descriptionVi}</p>
                  </div>
                  <div className="sp-item-right">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={skill.installed}
                        disabled={Boolean(busyKey)}
                        onChange={(event) =>
                          void handleToggleSkill(skill.id, event.target.checked)
                        }
                      />
                      <span className="slider" />
                    </label>
                    <span className={`sp-toggle-state-text${skill.installed ? ' is-on' : ''}`}>
                      {isBusy ? '...' : skill.installed ? 'Đã cài' : 'Chưa cài'}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* All Detected Skills on Disk (Built-in, System, Plugin-bundled, Custom, Universal, Workspace, Commands/Agents) */}
      {state && state.customSkills.length > 0 && (
        <section className="sp-section">
          <div className="sp-section-head">
            <div className="sp-section-title">
              <Layers size={16} />
              <span>
                Tất cả Skill, Rule &amp; Command đang có trên {state.activeAiName} ({filteredDetectedSkills.length}/{state.customSkills.length})
              </span>
            </div>
          </div>
          <div className="sp-category-pills">
            {SOURCE_FILTERS.map((sf) => (
              <button
                key={sf.id}
                type="button"
                className={`sp-cat-pill${sourceFilter === sf.id ? ' active' : ''}`}
                onClick={() => setSourceFilter(sf.id)}
              >
                {sf.label}
              </button>
            ))}
          </div>
          {filteredDetectedSkills.length === 0 ? (
            <div className="sp-empty">Không có kỹ năng nào thuộc bộ lọc nguồn này.</div>
          ) : (
            <div className="sp-grid">
              {filteredDetectedSkills.map((skill) => {
                const isItemBusy = busyKey === `detected:${skill.path}`;
                return (
                  <article key={`${skill.sourceKind}:${skill.path}`} className="sp-item-card">
                    <div className="sp-item-main">
                      <div className="sp-item-top">
                        <span className="sp-item-name">{skill.name}</span>
                        <span className="sp-item-cat">{skill.sourceLabel}</span>
                      </div>
                      <p className="sp-item-desc">{skill.description || skill.path}</p>
                      <div className="sp-audit-loc-path" style={{ marginTop: 4 }}>{skill.path}</div>
                    </div>
                    <div className="sp-item-right">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={skill.enabled}
                          disabled={Boolean(busyKey)}
                          onChange={(e) =>
                            void handleToggleDetectedItem(skill, e.target.checked)
                          }
                        />
                        <span className="slider" />
                      </label>
                      <span className={`sp-toggle-state-text${skill.enabled ? ' is-on' : ''}`}>
                        {isItemBusy ? '...' : skill.enabled ? 'Bật' : 'Đã tắt'}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {skill.enabled && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            title="Mở thư mục"
                            onClick={() => void handleOpenFolder(skill.path)}
                          >
                            <FolderOpen size={12} />
                          </button>
                        )}
                        {skill.canRemove && skill.enabled && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={Boolean(busyKey)}
                            title="Xóa vĩnh viễn"
                            onClick={() => void handleRemoveCustomSkill(skill.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </main>
  );
}

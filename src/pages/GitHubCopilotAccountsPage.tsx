import { ExternalAuthorizationAction } from '../components/authorization/ExternalAuthorizationAction';
import { AccountOverviewToolbar } from '../components/AccountOverviewToolbar';
import { ProviderAccountProxyButton } from '../components/codex/ProviderAccountProxyButton';
import { ResponsiveDisclosure } from '../components/ResponsiveDisclosure';
import { useAccountsOverviewFilterState } from '../hooks/useAccountsOverviewFilterState';
import { useState, useMemo, useCallback, Fragment } from 'react';
import {
  Plus,
  RefreshCw,
  Download,
  Upload,
  Trash2,
  X,
  Globe,
  KeyRound,
  Database,
  Copy,
  Check,
  ArrowDown,
  ArrowUp,
  RotateCw,
  CircleAlert,
  LayoutGrid,
  List,
  Search,
  ArrowDownWideNarrow,
  Clock,
  Calendar,
  Tag,
  ChevronDown,
  Play,
  Eye,
  EyeOff,
  Cookie,
} from 'lucide-react';
import { J2TeamCookieImportTab } from '../components/J2TeamCookieImportTab';
import { AccountLastUsed } from '../components/AccountLastUsed';
import { useGitHubCopilotAccountStore } from '../stores/useGitHubCopilotAccountStore';
import * as githubCopilotService from '../services/githubCopilotService';
import { TagEditModal } from '../components/TagEditModal';
import { ExportJsonModal } from '../components/ExportJsonModal';
import { ModalErrorMessage } from '../components/ModalErrorMessage';
import { MfaQuickCodeSelect } from '../components/MfaQuickCodeSelect';
import { PaginationControls } from '../components/PaginationControls';
import { AccountSelectionToolbar } from '../components/AccountSelectionToolbar';
import { usePlatformAccountGroups } from '../hooks/usePlatformAccountGroups';
import { buildGitHubCopilotAccountPresentation } from '../presentation/platformAccountPresentation';

import { GitHubCopilotOverviewTabsHeader, GitHubCopilotTab } from '../components/GitHubCopilotOverviewTabsHeader';
import { GitHubCopilotInstancesContent } from './GitHubCopilotInstancesPage';
import { QuickSettingsPopover } from '../components/QuickSettingsPopover';
import { useProviderAccountsPage } from '../hooks/useProviderAccountsPage';
import { MultiSelectFilterDropdown, type MultiSelectFilterOption } from '../components/MultiSelectFilterDropdown';
import { SingleSelectFilterDropdown } from '../components/SingleSelectFilterDropdown';
import type { GitHubCopilotAccount } from '../types/githubCopilot';
import { getGitHubCopilotPlanBadge, hasGitHubCopilotQuotaData } from '../types/githubCopilot';
import { compareCurrentAccountFirst } from '../utils/currentAccountSort';
import {
  buildValidAccountsFilterOption,
  splitValidityFilterValues,
} from '../utils/accountValidityFilter';
import {
  buildPaginatedGroups,
  buildPaginationPageSizeStorageKey,
  isEveryIdSelected,
  usePagination,
} from '../hooks/usePagination';
import {
  normalizeAccountsOverviewScope,
  readAccountsOverviewFilterPersistenceEnabled,
  readAccountsOverviewFilterStringArray,
} from '../utils/accountsOverviewFilterPersistence';

const GHCP_FLOW_NOTICE_COLLAPSED_KEY = 'agtools.github_copilot.flow_notice_collapsed';
const GHCP_FILTER_PERSISTENCE_SCOPE = normalizeAccountsOverviewScope('GitHubCopilot');
const FILTER_TYPES_FIELD = 'filter_types';
const GHCP_TOKEN_SINGLE_EXAMPLE = `ghu_xxx... / github_pat_xxx...`;
const GHCP_TOKEN_BATCH_EXAMPLE = `[
  {
    "id": "ghcp_demo_1",
    "github_login": "octocat",
    "github_id": 12345,
    "github_access_token": "ghu_xxx...",
    "copilot_token": "copilot_token_xxx",
    "created_at": 1730000000,
    "last_used": 1730000000
  }
]`;

export function GitHubCopilotAccountsPage() {
  const [activeTab, setActiveTab] = useState<GitHubCopilotTab>('overview');
  const [filterTypes, setFilterTypes] = useAccountsOverviewFilterState<string[]>(GHCP_FILTER_PERSISTENCE_SCOPE, FILTER_TYPES_FIELD, () =>
    readAccountsOverviewFilterPersistenceEnabled(GHCP_FILTER_PERSISTENCE_SCOPE)
      ? readAccountsOverviewFilterStringArray(GHCP_FILTER_PERSISTENCE_SCOPE, FILTER_TYPES_FIELD)
      : [],
  );
  const untaggedKey = '__untagged__';

  const store = useGitHubCopilotAccountStore();

  const page = useProviderAccountsPage<GitHubCopilotAccount>({
    platformKey: 'GitHubCopilot',
    oauthLogPrefix: 'GitHubCopilotOAuth',
    flowNoticeCollapsedKey: GHCP_FLOW_NOTICE_COLLAPSED_KEY,
    exportFilePrefix: 'github_copilot_accounts',
    store: {
      accounts: store.accounts,
      currentAccountId: store.currentAccountId,
      loading: store.loading,
      error: store.error,
      fetchAccounts: store.fetchAccounts,
      fetchCurrentAccountId: store.fetchCurrentAccountId,
      deleteAccounts: store.deleteAccounts,
      refreshToken: store.refreshToken,
      refreshAllTokens: store.refreshAllTokens,
      setCurrentAccountId: store.setCurrentAccountId,
      updateAccountTags: store.updateAccountTags,
    },
    oauthService: {
      startLogin: githubCopilotService.startGitHubCopilotOAuthLogin,
      completeLogin: githubCopilotService.completeGitHubCopilotOAuthLogin,
      cancelLogin: githubCopilotService.cancelGitHubCopilotOAuthLogin,
    },
    dataService: {
      importFromJson: githubCopilotService.importGitHubCopilotFromJson,
      importFromLocal: githubCopilotService.importGitHubCopilotFromLocal,
      addWithToken: githubCopilotService.addGitHubCopilotAccountWithToken,
      exportAccounts: githubCopilotService.exportGitHubCopilotAccounts,
      injectToVSCode: githubCopilotService.injectGitHubCopilotToVSCode,
    },
    getDisplayEmail: (account) =>
      account.email ?? account.github_email ?? account.github_login ?? account.id,
  });

  const {
    t, privacyModeEnabled, togglePrivacyMode, maskAccountText,
    viewMode, setViewMode, searchQuery, setSearchQuery,
    sortBy, setSortBy, sortDirection, setSortDirection,
    selected, toggleSelect, toggleSelectAll,
    tagFilter, groupByTag, setGroupByTag, showTagFilter, setShowTagFilter,
    showTagModal, setShowTagModal, tagFilterRef, availableTags,
    toggleTagFilterValue, clearTagFilter, tagDeleteConfirm, tagDeleteConfirmError, tagDeleteConfirmErrorScrollKey, setTagDeleteConfirm,
    deletingTag, requestDeleteTag, confirmDeleteTag, openTagModal, handleSaveTags,
    refreshing, refreshingAll, injecting,
    handleRefresh, handleRefreshAll, handleDelete, handleBatchDelete,
    deleteConfirm, deleteConfirmError, deleteConfirmErrorScrollKey, setDeleteConfirm, deleting, confirmDelete,
    message, setMessage,
    exporting, handleExport, handleExportByIds, getScopedSelectedCount,
    showExportModal, closeExportModal, exportJsonContent, exportJsonHidden,
    toggleExportJsonHidden, exportJsonCopied, copyExportJson,
    savingExportJson, saveExportJson, exportSavedPath,
    canOpenExportSavedDirectory, openExportSavedDirectory, copyExportSavedPath, exportPathCopied,
    showAddModal, addTab, addStatus, addMessage, tokenInput, setTokenInput,
    importing, openAddModal, closeAddModal,
    handleTokenImport, handleImportJsonFile, handleImportFromLocal, handlePickImportFile, importFileInputRef,
    oauthUrl, oauthUrlCopied, oauthUserCode, oauthUserCodeCopied, oauthMeta,
    oauthPrepareError, oauthCompleteError, oauthPolling, oauthTimedOut,
    handleCopyOauthUrl, handleCopyOauthUserCode, handleRetryOauth,
    handleInjectToVSCode,
    isFlowNoticeCollapsed, setIsFlowNoticeCollapsed,
    currentAccountId,
    formatDate,
  } = page;

  const grouping = usePlatformAccountGroups('github_copilot', () => toggleSelectAll(Array.from(selected)));

  const toggleFilterTypeValue = useCallback((value: string) => {
    setFilterTypes((prev) => {
      if (prev.includes(value)) {
        return prev.filter((item) => item !== value);
      }
      return [...prev, value];
    });
  }, []);

  const clearFilterTypes = useCallback(() => {
    setFilterTypes([]);
  }, []);

  const accounts = store.accounts;
  const loading = store.loading;

  // ─── Platform-specific: Presentation & filtering ────────────────────

  const accountPresentations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildGitHubCopilotAccountPresentation>>();
    accounts.forEach((account) => {
      map.set(account.id, buildGitHubCopilotAccountPresentation(account, t));
    });
    return map;
  }, [accounts, t]);

  const resolvePresentation = useCallback(
    (account: GitHubCopilotAccount) =>
      accountPresentations.get(account.id) ??
      buildGitHubCopilotAccountPresentation(account, t),
    [accountPresentations, t],
  );

  const resolveSingleExportBaseName = useCallback(
    (account: GitHubCopilotAccount) => {
      const display = (resolvePresentation(account).displayName || account.id).trim();
      const atIndex = display.indexOf('@');
      return atIndex > 0 ? display.slice(0, atIndex) : display;
    },
    [resolvePresentation],
  );

  const resolvePlanKey = useCallback(
    (account: GitHubCopilotAccount) => getGitHubCopilotPlanBadge(account),
    [],
  );

  const resolveUsageMetric = useCallback(
    (account: GitHubCopilotAccount, metric: 'hourly' | 'weekly' | 'premium') => {
      const quotaItems = resolvePresentation(account).quotaItems;
      const targetKey = metric === 'hourly' ? 'inline' : metric === 'weekly' ? 'chat' : 'premium';
      return quotaItems.find((item) => item.key === targetKey) ?? null;
    },
    [resolvePresentation],
  );

  const resolveQuotaError = useCallback(
    (account: GitHubCopilotAccount) => account.quota_query_last_error?.trim() || null,
    [],
  );

  const parseResetAt = useCallback((value: string | number | null | undefined) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) {
        return Math.floor(parsed / 1000);
      }
    }
    return null;
  }, []);

  const isAbnormalAccount = useCallback((_account: GitHubCopilotAccount) => false, []);

  const tierCounts = useMemo(() => {
    const counts = {
      all: accounts.length,
      VALID: 0,
      FREE: 0,
      PRO: 0,
      PRO_PLUS: 0,
      BUSINESS: 0,
      ENTERPRISE: 0,
      UNKNOWN: 0,
    };
    accounts.forEach((account) => {
      const tier = resolvePlanKey(account);
      if (!isAbnormalAccount(account)) {
        counts.VALID += 1;
      }
      if (tier in counts) {
        counts[tier as keyof typeof counts] += 1;
      }
    });
    return counts;
  }, [accounts, isAbnormalAccount, resolvePlanKey]);

  const tierFilterOptions = useMemo<MultiSelectFilterOption[]>(() => [
    { value: 'FREE', label: `FREE (${tierCounts.FREE})` },
    { value: 'PRO', label: `PRO (${tierCounts.PRO})` },
    { value: 'PRO_PLUS', label: `PRO+ (${tierCounts.PRO_PLUS})` },
    { value: 'BUSINESS', label: `BUSINESS (${tierCounts.BUSINESS})` },
    { value: 'ENTERPRISE', label: `ENTERPRISE (${tierCounts.ENTERPRISE})` },
    { value: 'UNKNOWN', label: `UNKNOWN (${tierCounts.UNKNOWN})` },
    buildValidAccountsFilterOption(t, tierCounts.VALID),
  ], [t, tierCounts]);

  const normalizeTag = (tag: string) => tag.trim().toLowerCase();

  const compareAccountsBySort = useCallback((a: GitHubCopilotAccount, b: GitHubCopilotAccount) => {
    const currentFirstDiff = compareCurrentAccountFirst(a.id, b.id, currentAccountId);
    if (currentFirstDiff !== 0) {
      return currentFirstDiff;
    }

    if (sortBy === 'created_at') {
      const diff = b.created_at - a.created_at;
      return sortDirection === 'desc' ? diff : -diff;
    }

    if (sortBy === 'weekly_reset' || sortBy === 'hourly_reset') {
      const aResetMetric = resolveUsageMetric(a, sortBy === 'weekly_reset' ? 'weekly' : 'hourly');
      const bResetMetric = resolveUsageMetric(b, sortBy === 'weekly_reset' ? 'weekly' : 'hourly');
      const aReset = parseResetAt(aResetMetric?.resetAt);
      const bReset = parseResetAt(bResetMetric?.resetAt);
      if (aReset === null && bReset === null) return 0;
      if (aReset === null) return 1;
      if (bReset === null) return -1;
      const diff = bReset - aReset;
      return sortDirection === 'desc' ? diff : -diff;
    }

    const aValue =
      sortBy === 'weekly'
        ? (resolveUsageMetric(a, 'weekly')?.percentage ?? -1)
        : sortBy === 'hourly'
          ? (resolveUsageMetric(a, 'hourly')?.percentage ?? -1)
          : (resolveUsageMetric(a, 'premium')?.percentage ?? -1);
    const bValue =
      sortBy === 'weekly'
        ? (resolveUsageMetric(b, 'weekly')?.percentage ?? -1)
        : sortBy === 'hourly'
          ? (resolveUsageMetric(b, 'hourly')?.percentage ?? -1)
          : (resolveUsageMetric(b, 'premium')?.percentage ?? -1);
    const diff = bValue - aValue;
    return sortDirection === 'desc' ? diff : -diff;
  }, [currentAccountId, parseResetAt, resolveUsageMetric, sortBy, sortDirection]);

  const sortedAccountsForInstances = useMemo(
    () => [...accounts].sort(compareAccountsBySort),
    [accounts, compareAccountsBySort],
  );

  const filteredAccounts = useMemo(() => {
    let result = [...accounts];

    if (grouping.activeGroupId) {
      result = grouping.filterAccountsByGroup(result);
    }
    
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter((account) =>
        resolvePresentation(account).displayName.toLowerCase().includes(query)
      );
    }

    if (filterTypes.length > 0) {
      const { requireValidAccounts, selectedTypes } = splitValidityFilterValues(filterTypes);
      if (requireValidAccounts) {
        result = result.filter((account) => !isAbnormalAccount(account));
      }
      if (selectedTypes.size > 0) {
        result = result.filter((account) => selectedTypes.has(resolvePlanKey(account)));
      }
    }

    if (tagFilter.length > 0) {
      const selectedTags = new Set(tagFilter.map(normalizeTag));
      result = result.filter((acc) => {
        const tags = (acc.tags || []).map(normalizeTag);
        return tags.some((tag) => selectedTags.has(tag));
      });
    }

    result.sort(compareAccountsBySort);

    return result;
  }, [accounts, grouping.activeGroupId, grouping.filterAccountsByGroup, compareAccountsBySort, filterTypes, isAbnormalAccount, normalizeTag, resolvePlanKey, resolvePresentation, searchQuery, tagFilter]);

  const filteredIds = useMemo(() => filteredAccounts.map((account) => account.id), [filteredAccounts]);
  const exportSelectionCount = getScopedSelectedCount(filteredIds);
  const pagination = usePagination({
    items: filteredAccounts,
    storageKey: buildPaginationPageSizeStorageKey('GitHubCopilot'),
  });
  const paginatedAccounts = pagination.pageItems;
  const paginatedIds = useMemo(() => paginatedAccounts.map((account) => account.id), [paginatedAccounts]);
  const isAllPaginatedSelected = useMemo(
    () => isEveryIdSelected(selected, paginatedIds),
    [paginatedIds, selected],
  );

  const groupedAccounts = useMemo(() => {
    if (!groupByTag) return [] as Array<[string, typeof filteredAccounts]>;
    const groups = new Map<string, typeof filteredAccounts>();
    const selectedTags = new Set(tagFilter.map(normalizeTag));

    filteredAccounts.forEach((account) => {
      const tags = (account.tags || []).map(normalizeTag).filter(Boolean);
      const matchedTags = selectedTags.size > 0
        ? tags.filter((tag) => selectedTags.has(tag))
        : tags;

      if (matchedTags.length === 0) {
        if (!groups.has(untaggedKey)) groups.set(untaggedKey, []);
        groups.get(untaggedKey)?.push(account);
        return;
      }

      matchedTags.forEach((tag) => {
        if (!groups.has(tag)) groups.set(tag, []);
        groups.get(tag)?.push(account);
      });
    });

    return Array.from(groups.entries()).sort(([aKey], [bKey]) => {
      if (aKey === untaggedKey) return -1;
      if (bKey === untaggedKey) return 1;
      return aKey.localeCompare(bKey);
    });
  }, [filteredAccounts, groupByTag, tagFilter, untaggedKey]);

  const paginatedGroupedAccounts = useMemo(
    () => buildPaginatedGroups(groupedAccounts, paginatedAccounts),
    [groupedAccounts, paginatedAccounts],
  );

  const resolveGroupLabel = (groupKey: string) =>
    groupKey === untaggedKey ? t('accounts.defaultGroup', 'Nhóm mặc định') : groupKey;

  // ─── Render helpers ──────────────────────────────────────────────────

  const renderGridCards = (items: typeof filteredAccounts, groupKey?: string) =>
    items.map((account) => {
      const presentation = resolvePresentation(account);
      const maskedDisplayEmail = maskAccountText(presentation.displayName);
      const isSelected = selected.has(account.id);
      const isCurrent = currentAccountId === account.id;
      const accountTags = (account.tags || []).map((tag) => tag.trim()).filter(Boolean);
      const visibleTags = accountTags.slice(0, 2);
      const moreTagCount = Math.max(0, accountTags.length - visibleTags.length);
      const inlineUsage = presentation.quotaItems.find((item) => item.key === 'inline');
      const chatUsage = presentation.quotaItems.find((item) => item.key === 'chat');
      const premiumUsage = presentation.quotaItems.find((item) => item.key === 'premium');
      const quotaError = resolveQuotaError(account);
      const hasQuotaData = hasGitHubCopilotQuotaData(account);

      return (
        <div
          key={groupKey ? `${groupKey}-${account.id}` : account.id}
          className={`ghcp-account-card ${isCurrent ? 'current' : ''} ${isSelected ? 'selected' : ''}`}
        >
          <div className="card-top">
            <div className="card-select">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => toggleSelect(account.id)}
              />
            </div>
            <span className="account-email" title={maskedDisplayEmail}>
              {maskedDisplayEmail}
            </span>
            {isCurrent && (
              <span className="current-tag">
                {t('accounts.status.current')}
              </span>
            )}
            {quotaError && (
              <span className="status-pill warning" title={quotaError}>
                <CircleAlert size={12} />
                {t('common.shared.quota.queryFailed', 'Truy vấn hạn mức thất bại')}
              </span>
            )}
            <span className={`tier-badge ${presentation.planClass}`}>{presentation.planLabel}</span>
          </div>
          <div className="provider-account-proxy-row">
            <ProviderAccountProxyButton platform={'github-copilot'} accountId={account.id} />
          </div>

          {accountTags.length > 0 && (
            <div className="card-tags">
              {visibleTags.map((tag, idx) => (
                <span key={`${account.id}-${tag}-${idx}`} className="tag-pill">
                  {tag}
                </span>
              ))}
              {moreTagCount > 0 && <span className="tag-pill more">+{moreTagCount}</span>}
            </div>
          )}

          <div className="ghcp-quota-section">
            {hasQuotaData ? (
              <>
                <div className="quota-item">
                  <div className="quota-header">
                    <Clock size={14} />
                    <span className="quota-label">{inlineUsage?.label ?? t('common.shared.quota.hourly', 'Inline Suggestions')}</span>
                    <span className={`quota-pct ${inlineUsage?.quotaClass ?? 'high'}`}>
                      {inlineUsage?.valueText ?? '-'}
                    </span>
                  </div>
                  <div className="quota-bar-track">
                    <div
                      className={`quota-bar ${inlineUsage?.quotaClass ?? 'high'}`}
                      style={{ width: `${inlineUsage?.percentage ?? 0}%` }}
                    />
                  </div>
                  {inlineUsage?.resetText && (
                    <span className="quota-reset">
                      {inlineUsage.resetText}
                    </span>
                  )}
                </div>

                <div className="quota-item">
                  <div className="quota-header">
                    <Calendar size={14} />
                    <span className="quota-label">{chatUsage?.label ?? t('common.shared.quota.weekly', 'Chat messages')}</span>
                    <span className={`quota-pct ${chatUsage?.quotaClass ?? 'high'}`}>
                      {chatUsage?.valueText ?? '-'}
                    </span>
                  </div>
                  <div className="quota-bar-track">
                    <div
                      className={`quota-bar ${chatUsage?.quotaClass ?? 'high'}`}
                      style={{ width: `${chatUsage?.percentage ?? 0}%` }}
                    />
                  </div>
                  {chatUsage?.resetText && (
                    <span className="quota-reset">
                      {chatUsage.resetText}
                    </span>
                  )}
                </div>

                <div className="quota-item">
                  <div className="quota-header">
                    <CircleAlert size={14} />
                    <span className="quota-label">{premiumUsage?.label ?? t('githubCopilot.columns.premium', 'Premium requests')}</span>
                    <span className={`quota-pct ${premiumUsage?.quotaClass ?? 'high'}`}>
                      {premiumUsage?.valueText ?? '-'}
                    </span>
                  </div>
                  <div className="quota-bar-track">
                    <div
                      className={`quota-bar ${premiumUsage?.quotaClass ?? 'high'}`}
                      style={{ width: `${premiumUsage?.percentage ?? 0}%` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="quota-empty">{t('common.shared.quota.noData', 'Không có dữ liệu hạn mức')}</div>
            )}
          </div>

          <div className="card-footer">
            <AccountLastUsed accountId={account.id} lastSwitchedAt={account.last_switched_at} createdAt={account.created_at} formatDate={formatDate} />
            <div className="card-actions">
              <button
                className="card-action-btn success"
                onClick={() => handleInjectToVSCode?.(account.id)}
                disabled={!!injecting}
                title={t('githubCopilot.injectToVSCode', 'Switch to VS Code')}
              >
                {injecting === account.id ? (
                  <RefreshCw size={14} className="loading-spinner" />
                ) : (
                  <Play size={14} />
                )}
              </button>
              <button
                className="card-action-btn"
                onClick={() => handleRefresh(account.id)}
                disabled={refreshing === account.id}
                title={t('common.shared.refreshQuota', 'Làm mới hạn mức')}
              >
                <RotateCw
                  size={14}
                  className={refreshing === account.id ? 'loading-spinner' : ''}
                />
              </button>
              <ResponsiveDisclosure variant="card">
                <button
                  className="card-action-btn"
                  onClick={() => openTagModal(account.id)}
                  title={t('accounts.editTags', 'Chỉnh sửa thẻ')}
                >
                  <Tag size={14} />
                </button>
                <button
                  className="card-action-btn export-btn"
                  onClick={() => handleExportByIds([account.id], resolveSingleExportBaseName(account))}
                  title={t('common.shared.export.title', 'Xuất')}
                >
                  <Upload size={14} />
                </button>
                <button
                  className="card-action-btn danger"
                  onClick={() => handleDelete(account.id)}
                  title={t('common.delete', 'Xóa')}
                >
                  <Trash2 size={14} />
                </button>
              </ResponsiveDisclosure>
            </div>
          </div>
        </div>
      );
    });

  const renderTableRows = (items: typeof filteredAccounts, groupKey?: string) =>
    items.map((account) => {
      const presentation = resolvePresentation(account);
      const maskedDisplayEmail = maskAccountText(presentation.displayName);
      const isCurrent = currentAccountId === account.id;
      const inlineUsage = presentation.quotaItems.find((item) => item.key === 'inline');
      const chatUsage = presentation.quotaItems.find((item) => item.key === 'chat');
      const premiumUsage = presentation.quotaItems.find((item) => item.key === 'premium');
      const quotaError = resolveQuotaError(account);
      const hasQuotaData = hasGitHubCopilotQuotaData(account);
      return (
        <tr key={groupKey ? `${groupKey}-${account.id}` : account.id} className={isCurrent ? 'current' : ''}>
          <td>
            <input
              type="checkbox"
              checked={selected.has(account.id)}
              onChange={() => toggleSelect(account.id)}
            />
          </td>
          <td>
            <div className="account-cell">
              <div className="account-main-line">
                <span className="account-email-text" title={maskedDisplayEmail}>
                  {maskedDisplayEmail}
                </span>
                {isCurrent && <span className="mini-tag current">{t('accounts.status.current')}</span>}
              </div>
              {quotaError && (
                <div className="account-sub-line">
                  <span className="status-pill warning" title={quotaError}>
                    <CircleAlert size={12} />
                    {t('common.shared.quota.queryFailed', 'Truy vấn hạn mức thất bại')}
                  </span>
                </div>
              )}
            </div>
          </td>
          <td>
            <span className={`tier-badge ${presentation.planClass}`}>{presentation.planLabel}</span>
          </td>
          <td>
            {hasQuotaData ? (
              <div className="quota-item">
                <div className="quota-header">
                  <span className="quota-name">{inlineUsage?.label ?? t('common.shared.quota.hourly', 'Inline Suggestions')}</span>
                  <span className={`quota-value ${inlineUsage?.quotaClass ?? 'high'}`}>
                    {inlineUsage?.valueText ?? '-'}
                  </span>
                </div>
                <div className="quota-progress-track">
                  <div
                    className={`quota-progress-bar ${inlineUsage?.quotaClass ?? 'high'}`}
                    style={{ width: `${inlineUsage?.percentage ?? 0}%` }}
                  />
                </div>
                {inlineUsage?.resetText && (
                  <div className="quota-footer">
                    <span className="quota-reset">
                      {inlineUsage.resetText}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="quota-empty">{t('common.shared.quota.noData', 'Không có dữ liệu hạn mức')}</div>
            )}
          </td>
          <td>
            {hasQuotaData ? (
              <div className="quota-item">
                <div className="quota-header">
                  <span className="quota-name">{chatUsage?.label ?? t('common.shared.quota.weekly', 'Chat messages')}</span>
                  <span className={`quota-value ${chatUsage?.quotaClass ?? 'high'}`}>
                    {chatUsage?.valueText ?? '-'}
                  </span>
                </div>
                <div className="quota-progress-track">
                  <div
                    className={`quota-progress-bar ${chatUsage?.quotaClass ?? 'high'}`}
                    style={{ width: `${chatUsage?.percentage ?? 0}%` }}
                  />
                </div>
                {chatUsage?.resetText && (
                  <div className="quota-footer">
                    <span className="quota-reset">
                      {chatUsage.resetText}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="quota-empty">{t('common.shared.quota.noData', 'Không có dữ liệu hạn mức')}</div>
            )}
          </td>
          <td>
            {hasQuotaData ? (
              <div className="quota-item">
                <div className="quota-header">
                  <span className="quota-name">{premiumUsage?.label ?? t('githubCopilot.columns.premium', 'Premium requests')}</span>
                  <span className={`quota-value ${premiumUsage?.quotaClass ?? 'high'}`}>
                    {premiumUsage?.valueText ?? '-'}
                  </span>
                </div>
                <div className="quota-progress-track">
                  <div
                    className={`quota-progress-bar ${premiumUsage?.quotaClass ?? 'high'}`}
                    style={{ width: `${premiumUsage?.percentage ?? 0}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="quota-empty">{t('common.shared.quota.noData', 'Không có dữ liệu hạn mức')}</div>
            )}
          </td>
          <td className="sticky-action-cell table-action-cell">
            <div className="action-buttons">
              <button
                className="action-btn success"
                onClick={() => handleInjectToVSCode?.(account.id)}
                disabled={!!injecting}
                title={t('githubCopilot.injectToVSCode', 'Switch to VS Code')}
              >
                {injecting === account.id ? <RefreshCw size={14} className="loading-spinner" /> : <Play size={14} />}
              </button>
              <button
                className="action-btn"
                onClick={() => handleRefresh(account.id)}
                disabled={refreshing === account.id}
                title={t('common.shared.refreshQuota', 'Làm mới hạn mức')}
              >
                <RotateCw size={14} className={refreshing === account.id ? 'loading-spinner' : ''} />
              </button>
              <ResponsiveDisclosure variant="row">
                <button
                  className="action-btn"
                  onClick={() => openTagModal(account.id)}
                  title={t('accounts.editTags', 'Chỉnh sửa thẻ')}
                >
                  <Tag size={14} />
                </button>
                <button
                  className="action-btn"
                  onClick={() => handleExportByIds([account.id], resolveSingleExportBaseName(account))}
                  title={t('common.shared.export.title', 'Xuất')}
                >
                  <Upload size={14} />
                </button>
                <button
                  className="action-btn danger"
                  onClick={() => handleDelete(account.id)}
                  title={t('common.delete', 'Xóa')}
                >
                  <Trash2 size={14} />
                </button>
              </ResponsiveDisclosure>
            </div>
          </td>
        </tr>
      );
    });

  return (
    <div className="ghcp-accounts-page">
      <GitHubCopilotOverviewTabsHeader active={activeTab} onTabChange={setActiveTab} />
      <div className={`ghcp-flow-notice ${isFlowNoticeCollapsed ? 'collapsed' : ''}`} role="note" aria-live="polite">
        <button
          type="button"
          className="ghcp-flow-notice-toggle"
          onClick={() => setIsFlowNoticeCollapsed((prev) => !prev)}
          aria-expanded={!isFlowNoticeCollapsed}
        >
          <div className="ghcp-flow-notice-title">
            <CircleAlert size={16} />
            <span>{t('githubCopilot.flowNotice.title', 'Hướng dẫn tài khoản GitHub Copilot (bấm để mở rộng/thu gọn)')}</span>
          </div>
          <ChevronDown size={16} className={`ghcp-flow-notice-arrow ${isFlowNoticeCollapsed ? 'collapsed' : ''}`} />
        </button>
        {!isFlowNoticeCollapsed && (
          <div className="ghcp-flow-notice-body">
            <div className="ghcp-flow-notice-desc">
              {t(
                'githubCopilot.flowNotice.desc',
                'Switching accounts requires reading VS Code local auth storage and using the system credential service for decrypt/re-encrypt. Data is processed locally only.',
              )}
            </div>
            <ul className="ghcp-flow-notice-list">
              <li>
                {t(
                  'githubCopilot.flowNotice.reason',
                  'Permission scope: read VS Code auth database (state.vscdb) and call system credential capability (Windows DPAPI / macOS Keychain / Linux Secret Service) for decrypt/write-back.',
                )}
              </li>
              <li>
                {t(
                  'githubCopilot.flowNotice.storage',
                  'Data scope: local import reads GitHub auth sessions from VS Code, and switching updates the same entries; OAuth, token import, local-import validation, and quota refresh call GitHub official APIs with required auth fields. state.vscdb and system keys are not uploaded.',
                )}
              </li>
            </ul>
          </div>
        )}
      </div>

      {activeTab === 'overview' && (
        <>

      {message && (
        <div className={`message-bar ${message.tone === 'error' ? 'error' : 'success'}`}>
          {message.text}
          <button onClick={() => setMessage(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      <AccountOverviewToolbar>
        <div className="toolbar-left">
          <div className="search-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder={t('common.shared.search', 'Tìm kiếm tài khoản...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="view-switcher">
            <button
              className={`view-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
              title={t('common.shared.view.list', 'Dạng danh sách')}
            >
              <List size={16} />
            </button>
            <button
              className={`view-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title={t('common.shared.view.grid', 'Dạng thẻ')}
            >
              <LayoutGrid size={16} />
            </button>
          </div>

          <ResponsiveDisclosure variant="filters" label={(filterTypes.length + tagFilter.length) ? t('common.activeFilters', { count: filterTypes.length + tagFilter.length }) : t('accounts.filterLabel')} showLabel>
            <MultiSelectFilterDropdown
              options={tierFilterOptions}
              selectedValues={filterTypes}
              allLabel={t('common.shared.filter.all', { count: tierCounts.all })}
              filterLabel={t('common.shared.filterLabel', 'Bộ lọc')}
              clearLabel={t('accounts.clearFilter', 'Xóa bộ lọc')}
              emptyLabel={t('common.none', 'Không có')}
              ariaLabel={t('common.shared.filterLabel', 'Bộ lọc')}
              onToggleValue={toggleFilterTypeValue}
              onClear={clearFilterTypes}
            />

            <div className="tag-filter" ref={tagFilterRef}>
              <button
                type="button"
                className={`tag-filter-btn ${tagFilter.length > 0 ? 'active' : ''}`}
                onClick={() => setShowTagFilter((prev) => !prev)}
                aria-label={t('accounts.filterTags', 'Lọc thẻ')}
              >
                <Tag size={14} />
                {tagFilter.length > 0 ? `${t('accounts.filterTagsCount', 'Thẻ')}(${tagFilter.length})` : t('accounts.filterTags', 'Lọc thẻ')}
              </button>
              {showTagFilter && (
                <div
                  ref={page.tagFilterPanelRef}
                  className={`tag-filter-panel ${page.tagFilterPanelPlacement === 'top' ? 'open-top' : ''}`}
                >
                  {availableTags.length === 0 ? (
                    <div className="tag-filter-empty">{t('accounts.noAvailableTags', 'Không có thẻ nào')}</div>
                  ) : (
                    <div className="tag-filter-options" style={page.tagFilterScrollContainerStyle}>
                      {availableTags.map((tag) => (
                        <label key={tag} className={`tag-filter-option ${tagFilter.includes(tag) ? 'selected' : ''}`}>
                          <input
                            type="checkbox"
                            checked={tagFilter.includes(tag)}
                            onChange={() => toggleTagFilterValue(tag)}
                          />
                          <span className="tag-filter-name">{tag}</span>
                          <button
                            type="button"
                            className="tag-filter-delete"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              requestDeleteTag(tag);
                            }}
                            aria-label={t('accounts.deleteTagAria', {
                              tag,
                              defaultValue: 'Xóa thẻ {{tag}}',
                            })}
                          >
                            <X size={12} />
                          </button>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="tag-filter-divider" />
                  <label className="tag-filter-group-toggle">
                    <input
                      type="checkbox"
                      checked={groupByTag}
                      onChange={(e) => setGroupByTag(e.target.checked)}
                    />
                    <span>{t('accounts.groupByTag', 'Nhóm theo thẻ')}</span>
                  </label>
                  {(availableTags.length > 0 || tagFilter.length > 0) && (
                    <div className="tag-filter-actions">
                      {availableTags.length > 0 && (
                        <button
                          type="button"
                          className="tag-filter-action-btn"
                          disabled={availableTags.every((tag) => tagFilter.includes(tag))}
                          onClick={() => availableTags.forEach((tag) => { if (!tagFilter.includes(tag)) toggleTagFilterValue(tag); })}
                        >
                          {t('common.selectAll', 'Chọn tất cả')}
                        </button>
                      )}
                      {tagFilter.length > 0 && (
                        <button type="button" className="tag-filter-clear" onClick={clearTagFilter}>
                          {t('accounts.clearFilter', 'Xóa bộ lọc')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <SingleSelectFilterDropdown
              value={sortBy}
              options={[
                { value: 'created_at', label: t('common.shared.sort.createdAt', 'Thời gian tạo') },
                { value: 'weekly', label: t('githubCopilot.sort.weekly', 'Hạn mức tuần') },
                { value: 'hourly', label: t('githubCopilot.sort.hourly', 'Hạn mức 5 giờ') },
                { value: 'premium', label: t('common.shared.quota.usage') },
                { value: 'weekly_reset', label: t('githubCopilot.sort.weeklyReset', 'Thời gian đặt lại theo tuần') },
                { value: 'hourly_reset', label: t('githubCopilot.sort.hourlyReset', 'Thời gian đặt lại 5 giờ') },
              ]}
              ariaLabel={t('common.shared.sortLabel', 'Sắp xếp')}
              icon={<ArrowDownWideNarrow size={14} />}
              onChange={setSortBy}
            />

            <button
              className="sort-direction-btn"
              onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              title={
                sortDirection === 'desc'
                  ? t('common.shared.sort.descTooltip', 'Giảm dần (nhấn để chuyển Tăng dần)')
                  : t('common.shared.sort.ascTooltip', 'Tăng dần (nhấn để chuyển Giảm dần)')
              }
              aria-label={t('common.shared.sort.toggleDirection', 'Đổi hướng sắp xếp')}
            >
              {sortDirection === 'desc' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
            </button>
          </ResponsiveDisclosure>
        </div>
        <div className="toolbar-right">
          <button
            className="btn btn-primary icon-only"
            onClick={() => openAddModal('oauth')}
            title={t('common.shared.addAccount', 'Thêm tài khoản')}
            aria-label={t('common.shared.addAccount', 'Thêm tài khoản')}
          >
            <Plus size={14} />
          </button>
          <button
            className="btn btn-secondary icon-only"
            onClick={handleRefreshAll}
            disabled={refreshingAll || accounts.length === 0}
            title={t('common.shared.refreshAll', 'Làm mới tất cả')}
            aria-label={t('common.shared.refreshAll', 'Làm mới tất cả')}
          >
            <RefreshCw size={14} className={refreshingAll ? 'loading-spinner' : ''} />
          </button>
          <ResponsiveDisclosure>
            <button
              className="btn btn-secondary icon-only"
              onClick={togglePrivacyMode}
              title={
                privacyModeEnabled
                  ? t('privacy.showSensitive', 'Hiện email')
                  : t('privacy.hideSensitive', 'Ẩn email')
              }
              aria-label={
                privacyModeEnabled
                  ? t('privacy.showSensitive', 'Hiện email')
                  : t('privacy.hideSensitive', 'Ẩn email')
              }
            >
              {privacyModeEnabled ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button
              className="btn btn-secondary icon-only"
              onClick={() => openAddModal('token')}
              disabled={importing}
              title={t('common.shared.import.label', 'Nhập')}
              aria-label={t('common.shared.import.label', 'Nhập')}
            >
              <Download size={14} />
            </button>
            <button
              className="btn btn-secondary export-btn icon-only"
              onClick={() => void handleExport(filteredIds)}
              disabled={exporting || filteredIds.length === 0}
              title={exportSelectionCount > 0 ? `${t('common.shared.export.title', 'Xuất')} (${exportSelectionCount})` : t('common.shared.export.title', 'Xuất')}
              aria-label={exportSelectionCount > 0 ? `${t('common.shared.export.title', 'Xuất')} (${exportSelectionCount})` : t('common.shared.export.title', 'Xuất')}
            >
              <Upload size={14} />
            </button>
              <QuickSettingsPopover type="github_copilot" />
          </ResponsiveDisclosure>
        </div>
      </AccountOverviewToolbar>

      {(accounts.length > 0 || grouping.groups.length > 0) && (
        <AccountSelectionToolbar
          selectedCount={selected.size}
          allSelected={isAllPaginatedSelected}
          hasSelectedInScope={paginatedIds.some((id) => selected.has(id))}
          disabled={paginatedIds.length === 0}
          onToggleSelectAll={() => toggleSelectAll(paginatedIds)}
          onClearSelection={() => toggleSelectAll(Array.from(selected))}
          grouping={grouping}
          accounts={accounts}
          selectedIds={Array.from(selected)}
          actions={(
            <button
              className="btn btn-danger icon-only"
              onClick={handleBatchDelete}
              title={`${t('common.delete', 'Xóa')} (${selected.size})`}
              aria-label={`${t('common.delete', 'Xóa')} (${selected.size})`}
            >
              <Trash2 size={14} />
            </button>
          )}
        />
      )}

      {loading && accounts.length === 0 ? (
        <div className="loading-container">
          <RefreshCw size={24} className="loading-spinner" />
          <p>{t('common.loading', 'Đang tải...')}</p>
        </div>
      ) : accounts.length === 0 ? (
        <div className="empty-state">
          <Globe size={48} />
          <h3>{t('common.shared.empty.title', 'Chưa có tài khoản')}</h3>
          <p>{t('githubCopilot.empty.description', 'Nhấn "Thêm tài khoản" để bắt đầu')}</p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginTop: '16px' }}>
            <button className="btn btn-primary" onClick={() => openAddModal('oauth')}>
              <Plus size={16} />
              {t('common.shared.addAccount', 'Thêm tài khoản')}
            </button>
          </div>
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="empty-state">
          <h3>{t('common.shared.noMatch.title', 'Không có tài khoản phù hợp')}</h3>
          <p>{t('common.shared.noMatch.desc', 'Thử điều chỉnh tìm kiếm hoặc bộ lọc')}</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid-view-container">
          {groupByTag ? (
          <div className="tag-group-list">
            {paginatedGroupedAccounts.map(({ groupKey, items, totalCount }) => (
              <div key={groupKey} className="tag-group-section">
                <div className="tag-group-header">
                  <span className="tag-group-title">{resolveGroupLabel(groupKey)}</span>
                  <span className="tag-group-count">{totalCount}</span>
                </div>
                <div className="tag-group-grid ghcp-accounts-grid">
                  {renderGridCards(items, groupKey)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="ghcp-accounts-grid">
            {renderGridCards(paginatedAccounts)}
          </div>
        )}
        </div>
      ) : groupByTag ? (
        <div className="account-table-container grouped">
          <table className="account-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    checked={isAllPaginatedSelected}
                    onChange={() => toggleSelectAll(paginatedIds)}
                  />
                </th>
                <th style={{ width: 260 }}>{t('common.shared.columns.email', 'E-mail')}</th>
                <th style={{ width: 140 }}>{t('common.shared.columns.plan', 'Gói')}</th>
                <th>{t('githubCopilot.columns.hourly', 'Inline Suggestions')}</th>
                <th>{t('githubCopilot.columns.weekly', 'Chat messages')}</th>
                <th>{t('common.shared.quota.usage')}</th>
                <th className="sticky-action-header table-action-header">{t('common.shared.columns.actions', 'Hành động')}</th>
              </tr>
            </thead>
            <tbody>
              {paginatedGroupedAccounts.map(({ groupKey, items, totalCount }) => (
                <Fragment key={groupKey}>
                  <tr className="tag-group-row">
                    <td colSpan={7}>
                      <div className="tag-group-header">
                        <span className="tag-group-title">{resolveGroupLabel(groupKey)}</span>
                        <span className="tag-group-count">{totalCount}</span>
                      </div>
                    </td>
                  </tr>
                  {renderTableRows(items, groupKey)}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="account-table-container">
          <table className="account-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    checked={isAllPaginatedSelected}
                    onChange={() => toggleSelectAll(paginatedIds)}
                  />
                </th>
                <th style={{ width: 260 }}>{t('common.shared.columns.email', 'E-mail')}</th>
                <th style={{ width: 140 }}>{t('common.shared.columns.plan', 'Gói')}</th>
                <th>{t('githubCopilot.columns.hourly', 'Inline Suggestions')}</th>
                <th>{t('githubCopilot.columns.weekly', 'Chat messages')}</th>
                <th>{t('common.shared.quota.usage')}</th>
                <th className="sticky-action-header table-action-header">{t('common.shared.columns.actions', 'Hành động')}</th>
              </tr>
            </thead>
            <tbody>
              {renderTableRows(paginatedAccounts)}
            </tbody>
          </table>
        </div>
      )}

      <PaginationControls
        totalItems={pagination.totalItems}
        currentPage={pagination.currentPage}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        pageSizeOptions={pagination.pageSizeOptions}
        rangeStart={pagination.rangeStart}
        rangeEnd={pagination.rangeEnd}
        canGoPrevious={pagination.canGoPrevious}
        canGoNext={pagination.canGoNext}
        onPageSizeChange={pagination.setPageSize}
        onPreviousPage={pagination.goToPreviousPage}
        onNextPage={pagination.goToNextPage}
      />

      {showAddModal && (
        <div className="modal-overlay">
          <div className="modal-content ghcp-add-modal platform-account-add-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{t('githubCopilot.addModal.title', 'Thêm tài khoản GitHub Copilot')}</h2>
              <button className="modal-close" onClick={closeAddModal} aria-label={t('common.close', 'Đóng')}>
                <X />
              </button>
            </div>

            <div className="modal-tabs">
              <button
                className={`modal-tab ${addTab === 'oauth' ? 'active' : ''}`}
                onClick={() => openAddModal('oauth')}
              >
                <Globe size={14} />
                {t('common.shared.addModal.oauth', 'OAuth Authorization')}
              </button>
              <button
                className={`modal-tab ${addTab === 'token' ? 'active' : ''}`}
                onClick={() => openAddModal('token')}
              >
                <KeyRound size={14} />
                {t('common.shared.addModal.token', 'Token / JSON')}
              </button>
              <button
                className={`modal-tab ${addTab === 'import' ? 'active' : ''}`}
                onClick={() => openAddModal('import')}
              >
                <Database size={14} />
                {t('common.shared.addModal.import', 'Nhập từ máy')}
              </button>
              <button
                className={`modal-tab ${addTab === 'j2team' ? 'active' : ''}`}
                onClick={() => openAddModal('j2team')}
              >
                <Cookie size={14} />
                J2TEAM Cookies
              </button>
            </div>

            <div className="modal-body">
              <MfaQuickCodeSelect />
              {addTab === 'oauth' && (
                <div className="add-section">
                  <p className="section-desc">
                    {t('githubCopilot.oauth.desc', 'Nhấn nút bên dưới và hoàn tất ủy quyền GitHub Copilot trong trình duyệt.')}
                  </p>

                  {oauthPrepareError ? (
                    <div className="add-status error">
                      <CircleAlert size={16} />
                      <span>{oauthPrepareError}</span>
                      <button className="btn btn-sm btn-outline" onClick={handleRetryOauth}>
                        {t('common.shared.oauth.retry', 'Tạo lại thông tin ủy quyền')}
                      </button>
                    </div>
                  ) : oauthUrl ? (
                    <div className="oauth-url-section">
                      <div className="oauth-url-box">
                        <input type="text" value={oauthUrl} readOnly />
                        <button onClick={handleCopyOauthUrl}>
                          {oauthUrlCopied ? <Check size={16} /> : <Copy size={16} />}
                        </button>
                      </div>
                      {!oauthUrl.includes('user_code=') && oauthUserCode && (
                        <div className="oauth-url-box">
                          <input type="text" value={oauthUserCode} readOnly />
                          <button onClick={handleCopyOauthUserCode}>
                            {oauthUserCodeCopied ? <Check size={16} /> : <Copy size={16} />}
                          </button>
                        </div>
                      )}
                      {oauthMeta && (
                        <p className="oauth-hint">
                          {t('common.shared.oauth.meta', 'Hết hạn sau: {{expires}}s; chu kỳ thăm dò: {{interval}}s', {
                            expires: oauthMeta.expiresIn,
                            interval: oauthMeta.intervalSeconds,
                          })}
                        </p>
                      )}
                      <ExternalAuthorizationAction platform="github_copilot" url={oauthUrl} />
                      {oauthPolling && (
                        <div className="add-status loading">
                          <RefreshCw size={16} className="loading-spinner" />
                          <span>{t('common.shared.oauth.waiting', 'Đang chờ ủy quyền...')}</span>
                        </div>
                      )}
                      {oauthCompleteError && (
                        <div className="add-status error">
                          <CircleAlert size={16} />
                          <span>{oauthCompleteError}</span>
                          {oauthTimedOut && (
                            <button className="btn btn-sm btn-outline" onClick={handleRetryOauth}>
                              {t('common.shared.oauth.timeoutRetry', 'Làm mới liên kết ủy quyền')}
                            </button>
                          )}
                        </div>
                      )}
                      <p className="oauth-hint">
                        {t('common.shared.oauth.hint', 'Once authorized, this window will update automatically')}
                      </p>
                    </div>
                  ) : (
                    <div className="oauth-loading">
                      <RefreshCw size={24} className="loading-spinner" />
                      <span>{t('common.shared.oauth.preparing', 'Đang chuẩn bị liên kết ủy quyền...')}</span>
                    </div>
                  )}
                </div>
              )}

              {addTab === 'token' && (
                <div className="add-section">
                  <p className="section-desc">
                    {t('githubCopilot.token.desc', 'Dán token truy cập GitHub Copilot hoặc dữ liệu JSON đã xuất.')}
                  </p>
                  <details className="token-format-collapse">
                    <summary className="token-format-collapse-summary">
                      {t('common.shared.tokenFormat.summary', 'Trường bắt buộc & ví dụ (nhấn để mở rộng)')}
                    </summary>
                    <div className="token-format">
                      <p className="token-format-required">
                        {t(
                          'githubCopilot.token.requiredFields',
                          'Trường bắt buộc: ở chế độ Token hãy dán trực tiếp GitHub access token; chế độ JSON cần có id, github_login, github_id, github_access_token, copilot_token, created_at và last_used.',
                        )}
                      </p>
                      <div className="token-format-group">
                        <div className="token-format-label">
                          {t('common.shared.tokenFormat.singleToken', 'Ví dụ đơn lẻ (Token)')}
                        </div>
                        <pre className="token-format-code">{GHCP_TOKEN_SINGLE_EXAMPLE}</pre>
                      </div>
                      <div className="token-format-group">
                        <div className="token-format-label">
                          {t('common.shared.tokenFormat.batchJson', 'Ví dụ hàng loạt (JSON)')}
                        </div>
                        <pre className="token-format-code">{GHCP_TOKEN_BATCH_EXAMPLE}</pre>
                      </div>
                    </div>
                  </details>
                  <textarea
                    className="token-input"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={t('common.shared.token.placeholder', 'Ví dụ: ghu_xxx / sk-ws-xxx / {"access_token":"eyJ...","refresh_token":"rt_..."} / [{...}]')}
                  />
                  <button
                    className="btn btn-primary btn-full"
                    onClick={handleTokenImport}
                    disabled={importing || !tokenInput.trim()}
                  >
                    {importing ? <RefreshCw size={16} className="loading-spinner" /> : <Download size={16} />}
                    {t('common.shared.token.import', 'Import')}
                  </button>
                </div>
              )}

              {addTab === 'import' && (
                <div className="add-section">
                  <p className="section-desc">
                    {t('githubCopilot.import.localDesc', 'Nhập dữ liệu tài khoản GitHub Copilot từ VS Code cục bộ hoặc tệp JSON.')}
                  </p>
                  <button className="btn btn-secondary btn-full" onClick={() => handleImportFromLocal?.()} disabled={importing}>
                    {importing ? <RefreshCw size={16} className="loading-spinner" /> : <Database size={16} />}
                    {t('githubCopilot.import.localClient', 'Nhập từ VS Code cục bộ')}
                  </button>
                  <div className="oauth-hint" style={{ margin: '8px 0 4px' }}>
                    {t('common.shared.import.orJson', 'Hoặc nhập từ tệp JSON')}
                  </div>
                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept="application/json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      // reset immediately so selecting the same file will trigger change again
                      e.target.value = '';
                      if (!file) return;
                      void handleImportJsonFile(file);
                    }}
                  />
                  <button className="btn btn-primary btn-full" onClick={handlePickImportFile} disabled={importing}>
                    {importing ? <RefreshCw size={16} className="loading-spinner" /> : <Database size={16} />}
                    {t('common.shared.import.pickFile', 'Chọn tệp JSON để nhập')}
                  </button>
                </div>
              )}

              {addTab === 'j2team' && (
                <J2TeamCookieImportTab
                  platform="github_copilot"
                  onImportedAccounts={() => {}}
                  onSwitchToRecommendedTab={() => openAddModal('oauth')}
                  recommendedTabLabel="Đăng nhập OAuth"
                />
              )}

              {addStatus !== 'idle' && addStatus !== 'loading' && (
                <div className={`add-status ${addStatus}`}>
                  {addStatus === 'success' ? <Check size={16} /> : <CircleAlert size={16} />}
                  <span>{addMessage}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ExportJsonModal
        isOpen={showExportModal}
        title={`${t('common.shared.export.title', 'Xuất')} JSON`}
        jsonContent={exportJsonContent}
        hidden={exportJsonHidden}
        copied={exportJsonCopied}
        saving={savingExportJson}
        savedPath={exportSavedPath}
        canOpenSavedDirectory={canOpenExportSavedDirectory}
        pathCopied={exportPathCopied}
        onClose={closeExportModal}
        onToggleHidden={toggleExportJsonHidden}
        onCopyJson={copyExportJson}
        onSaveJson={saveExportJson}
        onOpenSavedDirectory={openExportSavedDirectory}
        onCopySavedPath={copyExportSavedPath}
      />

      {deleteConfirm && (
        <div className="modal-overlay">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{t('common.confirm')}</h2>
              <button
                className="modal-close"
                onClick={() => !deleting && setDeleteConfirm(null)}
                aria-label={t('common.close', 'Đóng')}
              >
                <X />
              </button>
            </div>
            <div className="modal-body">
              <ModalErrorMessage message={deleteConfirmError} scrollKey={deleteConfirmErrorScrollKey} />
              <p>{deleteConfirm.message}</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setDeleteConfirm(null)} disabled={deleting}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-danger" onClick={confirmDelete} disabled={deleting}>
                {t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {tagDeleteConfirm && (
        <div className="modal-overlay">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{t('common.confirm')}</h2>
              <button
                className="modal-close"
                onClick={() => !deletingTag && setTagDeleteConfirm(null)}
                aria-label={t('common.close', 'Đóng')}
              >
                <X />
              </button>
            </div>
            <div className="modal-body">
              <ModalErrorMessage message={tagDeleteConfirmError} scrollKey={tagDeleteConfirmErrorScrollKey} />
              <p>
                {t('accounts.confirmDeleteTag', 'Delete tag "{{tag}}"? This tag will be removed from {{count}} accounts.', { tag: tagDeleteConfirm.tag, count: tagDeleteConfirm.count })}
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setTagDeleteConfirm(null)} disabled={deletingTag}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-danger" onClick={confirmDeleteTag} disabled={deletingTag}>
                {deletingTag ? t('common.processing', 'Đang xử lý...') : t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      <TagEditModal
        isOpen={!!showTagModal}
        initialTags={accounts.find((a) => a.id === showTagModal)?.tags || []}
        availableTags={availableTags}
        onClose={() => setShowTagModal(null)}
        onSave={handleSaveTags}
      />
        </>
      )}

      {activeTab === 'instances' && (
        <GitHubCopilotInstancesContent accountsForSelect={sortedAccountsForInstances} />
      )}
    </div>
  );
}

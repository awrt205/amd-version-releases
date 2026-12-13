import { openProxyManagement } from '../../utils/proxyManagementNavigation';
import { getVersion } from '@tauri-apps/api/app';
import { Settings, GaugeCircle, LayoutGrid, SlidersHorizontal, ChevronDown, PanelLeftClose, PanelLeftOpen, ShieldCheck, Globe2, Puzzle, FileCode2, ArrowRightLeft, Download, RefreshCw, History, ScrollText, HardDrive, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { containsWithScrollbar } from '../../utils/scrollbarContainment';
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import apiKeyFunIcon from '../../assets/icons/apikey-fun.png';
import { Page } from '../../types/navigation';
import { isMenuVisiblePlatform, PlatformId, PLATFORM_PAGE_MAP } from '../../types/platform';
import {
  API_RELAY_LAYOUT_ENTRY_ID,
  ApiRelayLayoutEntryId,
  makePlatformEntryId,
  resolveGroupChildIcon,
  resolveGroupChildName,
  parseGroupEntryId,
  parsePlatformEntryId,
  PlatformLayoutEntryId,
  PlatformLayoutGroup,
  resolveEntryDefaultPlatformId,
  resolveEntryIdForPlatform,
  usePlatformLayoutStore,
} from '../../stores/usePlatformLayoutStore';
import { useSideNavLayoutStore } from '../../stores/useSideNavLayoutStore';
import { useGlobalModal } from '../../hooks/useGlobalModal';
import { getPlatformLabel, renderPlatformIcon } from '../../utils/platformMeta';
import { partitionSideNavEntries, resolveClassicPlatformSections } from '../../utils/sideNavPlatformEntries';
import { useRemoteConfigStore } from '../../stores/useRemoteConfigStore';
import { useApiKeyFunCampaign } from '../../hooks/useApiKeyFunCampaign';
import { useUpdateProgressStore } from '../../stores/useUpdateProgressStore';
import { preloadPageIntent } from '../../utils/pagePreloader';
import {
  API_RELAY_TILE_PALETTE,
  MORE_TILE_PALETTE,
  TOOL_TILE_PALETTE,
  getPlatformTilePalette,
  type SideNavToolKey,
} from '../../utils/sideNavIconPalette';
import { SideNavIconTile, getSideNavTileInnerSize } from './SideNavIconTile';
import './SideNavCampaign.css';
import './SideNavSections.css';

interface SideNavProps {
  classicCollapsed: boolean;
  onToggleClassicCollapsed: () => void;
  page: Page;
  setPage: (page: Page) => void;
  onOpenPlatformLayout: () => void;
  easterEggClickCount: number;
  onEasterEggTriggerClick: () => void;
  hasBreakoutSession: boolean;
  updateActionState: 'hidden' | 'available' | 'downloading' | 'installing' | 'ready';
  updateProgress?: number;
  onUpdateActionClick: () => void;
  updateRemindersEnabled: boolean;
  sponsorEntryVisible: boolean;
  onOpenLogViewer: () => void;
}

type SideNavEntryId = PlatformLayoutEntryId | ApiRelayLayoutEntryId;

interface SideNavEntry {
  id: SideNavEntryId;
  kind: 'platform' | 'api-relay';
  label: string;
  hidden: boolean;
  targetPlatformId: PlatformId | null;
  platformIds: PlatformId[];
  group: PlatformLayoutGroup | null;
  childIcon?: ReturnType<typeof resolveGroupChildIcon>;
}

const PAGE_PLATFORM_MAP: Partial<Record<Page, PlatformId>> = {
  overview: 'antigravity',
  'gemini-desktop': 'gemini_desktop',
  codex: 'codex',
  'codex-api-service': 'codex_api_service',
  claude: 'claude_manager',
  'claude-cli': 'claude_manager',
  'free-claude': 'free_claude',
  zed: 'zed',
  'github-copilot': 'github-copilot',
  windsurf: 'windsurf',
  kiro: 'kiro',
  cursor: 'cursor',
  grok: 'grok',
  codebuddy: 'codebuddy',
  'codebuddy-cn': 'codebuddy_cn',
  qoder: 'qoder',
  'qoder-cn': 'qoder_cn',
  zcode: 'zcode',
  t3code: 't3code',
  trae: 'trae',
  'trae-solo': 'trae_solo',
  'trae-cn': 'trae_cn',
  'trae-solo-cn': 'trae_solo_cn',
  workbuddy: 'workbuddy',
  workbuddy_ai: 'workbuddy_ai',
  minimaxcode: 'minimaxcode',
  muse: 'muse',
  qwen: 'qwen',
};

const CLASSIC_NAV_MIN_SCALE = 0.85;
const CLASSIC_NAV_SCALE_EPSILON = 0.004;
const CLASSIC_NAV_SCROLL_EPSILON = 4;

function SafeCustomIconImage({
  src,
  alt,
  className,
  size,
  fallbackPlatformId,
}: {
  src: string;
  alt: string;
  className: string;
  size: number;
  fallbackPlatformId: PlatformId | null;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (failed || !src) {
    return fallbackPlatformId ? renderPlatformIcon(fallbackPlatformId, size) : null;
  }
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}

function renderEntryIconInner(entry: SideNavEntry, size: number) {
  if (entry.kind === 'api-relay') {
    return (
      <img
        className="nav-item-icon"
        src={apiKeyFunIcon}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
      />
    );
  }

  if (entry.childIcon) {
    const { iconKind, iconCustomDataUrl, iconPlatformId } = entry.childIcon;
    return iconKind === 'custom' && iconCustomDataUrl ? (
      <SafeCustomIconImage
        src={iconCustomDataUrl}
        alt=""
        className="side-nav-group-icon"
        size={size}
        fallbackPlatformId={iconPlatformId}
      />
    ) : renderPlatformIcon(iconPlatformId, size);
  }

  if (entry.group && entry.group.iconKind === 'custom' && entry.group.iconCustomDataUrl) {
    const fallbackPlatform = entry.group.iconPlatformId ?? entry.targetPlatformId;
    return (
      <SafeCustomIconImage
        src={entry.group.iconCustomDataUrl}
        alt={entry.label}
        className="side-nav-group-icon"
        size={size}
        fallbackPlatformId={fallbackPlatform}
      />
    );
  }

  if (entry.group) {
    const iconPlatform = entry.group.iconPlatformId ?? entry.targetPlatformId;
    return iconPlatform ? renderPlatformIcon(iconPlatform, size) : null;
  }

  return entry.targetPlatformId ? renderPlatformIcon(entry.targetPlatformId, size) : null;
}

function resolveEntryPalettePlatform(entry: SideNavEntry): PlatformId | null {
  if (entry.childIcon) return entry.childIcon.iconPlatformId;
  if (entry.group) return entry.group.iconPlatformId ?? entry.targetPlatformId;
  return entry.targetPlatformId;
}

/** Icon nền tảng đặt trong ô vuông màu (kiểu biểu tượng ứng dụng AI). */
function renderEntryIcon(entry: SideNavEntry, size: number) {
  const palette = entry.kind === 'api-relay'
    ? API_RELAY_TILE_PALETTE
    : getPlatformTilePalette(resolveEntryPalettePlatform(entry));
  return (
    <SideNavIconTile palette={palette} size={size}>
      {renderEntryIconInner(entry, getSideNavTileInnerSize(size))}
    </SideNavIconTile>
  );
}

interface SideNavToolItem {
  key: Exclude<SideNavToolKey, 'update'>;
  page: Page;
  label: string;
  tooltip?: string;
  icon: LucideIcon;
  onClick?: () => void;
  /** Giữ hành vi cũ: mục Proxy không bị khóa trạng thái active khi popover "Thêm nền tảng" mở. */
  ignoreMoreLock?: boolean;
}

function renderToolIcon(key: SideNavToolKey, Icon: LucideIcon, size: number, iconClassName?: string) {
  return (
    <SideNavIconTile palette={TOOL_TILE_PALETTE[key]} size={size}>
      <Icon size={getSideNavTileInnerSize(size)} strokeWidth={2.2} className={iconClassName} />
    </SideNavIconTile>
  );
}

function isAntigravitySuitePage(page: Page): boolean {
  return (
    page === 'overview' ||
    page === 'antigravity-usage' ||
    page === 'antigravity-call-details' ||
    page === 'antigravity-ui-upgrade' ||
    page === 'instances' ||
    page === 'wakeup' ||
    page === 'verification'
  );
}

export function SideNav({
  classicCollapsed,
  onToggleClassicCollapsed,
  page,
  setPage,
  onOpenPlatformLayout,
  easterEggClickCount: _easterEggClickCount,
  onEasterEggTriggerClick: _onEasterEggTriggerClick,
  hasBreakoutSession: _hasBreakoutSession,
  updateActionState,
  updateProgress,
  onUpdateActionClick,
  updateRemindersEnabled,
  sponsorEntryVisible,
  onOpenLogViewer: _onOpenLogViewer,
}: SideNavProps) {
  const { t } = useTranslation();
  const campaignActive = useApiKeyFunCampaign();
  const { showModal } = useGlobalModal();
  const [showMore, setShowMore] = useState(false);
  const [appVersion, setAppVersion] = useState('V2.0.0');
  const [classicAdaptiveScale, setClassicAdaptiveScale] = useState(1);

  useEffect(() => {
    let active = true;
    getVersion()
      .then((ver) => {
        if (active && ver) setAppVersion(`V${ver}`);
      })
      .catch(() => {
        if (active) setAppVersion('V2.0.0');
      });
    return () => {
      active = false;
    };
  }, []);
  const [classicNavNeedsScroll, setClassicNavNeedsScroll] = useState(false);
  const [classicHandleTop, setClassicHandleTop] = useState<number | null>(null);
  const [morePopoverPosition, setMorePopoverPosition] = useState({
    top: 120,
    left: 210,
    maxHeight: 560,
  });
  const sideNavLayoutMode = useSideNavLayoutStore((state) => state.mode);
  const classicPlatformSections = useSideNavLayoutStore((state) => state.classicPlatformSections);
  const setSideNavLayoutMode = useSideNavLayoutStore((state) => state.setMode);
  const hideClassicSwitchPrompt = useSideNavLayoutStore((state) => state.hideClassicSwitchPrompt);
  const setHideClassicSwitchPrompt = useSideNavLayoutStore((state) => state.setHideClassicSwitchPrompt);
  const isClassicLayout = sideNavLayoutMode === 'classic';
  const isClassicCollapsed = isClassicLayout && classicCollapsed;
  const showClassicLabels = isClassicLayout && !classicCollapsed;
  const classicSwitchDontAskAgainRef = useRef(false);
  const sideNavRef = useRef<HTMLElement>(null);
  const navItemsRef = useRef<HTMLDivElement>(null);
  const bottomActionsRef = useRef<HTMLDivElement>(null);
  const morePopoverRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  const {
    orderedEntryIds,
    hiddenEntryIds,
    sidebarEntryIds,
    platformGroups,
    apiRelaySidebarVisible,
    apiRelayEntryOrder,
  } = usePlatformLayoutStore();
  const remoteHiddenPlatformIds = useRemoteConfigStore((state) => state.hiddenPlatformIds);

  const currentPlatformId = isAntigravitySuitePage(page)
    ? 'antigravity'
    : PAGE_PLATFORM_MAP[page] ?? null;
  const hiddenSet = useMemo(() => new Set(hiddenEntryIds), [hiddenEntryIds]);
  const sidebarSet = useMemo(() => new Set(sidebarEntryIds), [sidebarEntryIds]);
  const remoteHiddenPlatformSet = useMemo(
    () => new Set(remoteHiddenPlatformIds),
    [remoteHiddenPlatformIds],
  );
  const isPlatformAvailable = useCallback(
    (platformId: PlatformId) =>
      isMenuVisiblePlatform(platformId) && !remoteHiddenPlatformSet.has(platformId),
    [remoteHiddenPlatformSet],
  );
  const apiRelayEntryVisible = sponsorEntryVisible && apiRelaySidebarVisible;

  const orderedEntries = useMemo<SideNavEntry[]>(() => {
    const platformEntries: SideNavEntry[] = orderedEntryIds
      .map<SideNavEntry | null>((entryId) => {
        const platformId = parsePlatformEntryId(entryId);
        if (platformId) {
          if (!isPlatformAvailable(platformId)) {
            return null;
          }
          return {
            id: entryId,
            kind: 'platform' as const,
            label: getPlatformLabel(platformId, t),
            hidden: hiddenSet.has(entryId),
            targetPlatformId: platformId,
            platformIds: [platformId],
            group: null,
          };
        }

        const groupId = parseGroupEntryId(entryId);
        if (!groupId) {
          return null;
        }
        const group = platformGroups.find((item) => item.id === groupId);
        if (!group) {
          return null;
        }

        const visiblePlatformIds = group.platformIds.filter(isPlatformAvailable);
        if (visiblePlatformIds.length === 0) {
          return null;
        }

        const resolvedTargetPlatformId = resolveEntryDefaultPlatformId(entryId, platformGroups);
        const targetPlatformId = resolvedTargetPlatformId && visiblePlatformIds.includes(resolvedTargetPlatformId)
          ? resolvedTargetPlatformId
          : visiblePlatformIds[0];
        if (!targetPlatformId) {
          return null;
        }

        return {
          id: entryId,
          kind: 'platform' as const,
          label: group.name,
          hidden: hiddenSet.has(entryId),
          targetPlatformId,
          platformIds: visiblePlatformIds,
          group,
        };
      })
      .filter((entry): entry is SideNavEntry => !!entry);

    if (!apiRelayEntryVisible) {
      return platformEntries;
    }

    const result = [...platformEntries];
    const insertIndex = Math.max(0, Math.min(apiRelayEntryOrder, result.length));
    result.splice(insertIndex, 0, {
      id: API_RELAY_LAYOUT_ENTRY_ID,
      kind: 'api-relay',
      label: t('nav.apiRelay', 'Trạm chuyển'),
      hidden: false,
      targetPlatformId: null,
      platformIds: [],
      group: null,
    });
    return result;
  }, [
    apiRelayEntryOrder,
    apiRelayEntryVisible,
    orderedEntryIds,
    platformGroups,
    hiddenSet,
    isPlatformAvailable,
    t,
  ]);

  const savedClassicSidebarSet = useMemo(
    () => new Set(classicPlatformSections?.sidebar ?? []),
    [classicPlatformSections],
  );

  const orderedEntriesWithChildren = useMemo(() => orderedEntries.flatMap((entry) => {
    const items = [entry];
    const group = entry.group;
    if (!group) return items;

    for (const platformId of entry.platformIds) {
      const id = makePlatformEntryId(platformId);
      const explicitlyPinnedChild = isClassicLayout
        ? savedClassicSidebarSet.has(id) || sidebarSet.has(id)
        : sidebarSet.has(id);
      if (!explicitlyPinnedChild) continue;
      items.push({
        id,
        kind: 'platform',
        label: resolveGroupChildName(group, platformId, getPlatformLabel(platformId, t)),
        hidden: entry.hidden,
        targetPlatformId: platformId,
        platformIds: [platformId],
        group: null,
        childIcon: resolveGroupChildIcon(group, platformId),
      });
    }
    return items;
  }), [orderedEntries, isClassicLayout, savedClassicSidebarSet, sidebarSet, t]);

  const { sidebar: sidebarMenuEntries, more: classicMoreEntries } = useMemo(() => {
    const legacy = partitionSideNavEntries(orderedEntriesWithChildren, sidebarSet, sideNavLayoutMode);
    if (!isClassicLayout) return legacy;

    const platformEntries = orderedEntriesWithChildren.filter((entry) => entry.kind === 'platform');
    const byId = new Map<string, SideNavEntry>(platformEntries.map((entry) => [entry.id, entry]));
    const sections = resolveClassicPlatformSections([...byId.keys()], sidebarSet, classicPlatformSections);
    const resolve = (ids: string[]) => ids.flatMap((id) => {
      const entry = byId.get(id);
      return entry ? [entry] : [];
    });
    const sidebar = resolve(sections.sidebar);
    const relayIndex = legacy.sidebar.findIndex((entry) => entry.kind === 'api-relay');
    if (relayIndex >= 0) sidebar.splice(relayIndex, 0, legacy.sidebar[relayIndex]);
    return { sidebar, more: resolve(sections.more) };
  }, [orderedEntriesWithChildren, sidebarSet, sideNavLayoutMode, isClassicLayout, classicPlatformSections]);

  const navigateToPlatform = useCallback((platformId: PlatformId) => {
    setPage(PLATFORM_PAGE_MAP[platformId]);
  }, [setPage]);

  const navigateToEntry = useCallback((entry: SideNavEntry) => {
    if (entry.kind === 'api-relay') {
      setPage('api-relay');
      return;
    }
    if (entry.targetPlatformId) {
      navigateToPlatform(entry.targetPlatformId);
    }
  }, [navigateToPlatform, setPage]);

  const prefetchEntry = useCallback((entry: SideNavEntry) => {
    if (entry.kind === 'api-relay') {
      preloadPageIntent('api-relay');
      return;
    }
    if (entry.targetPlatformId) {
      preloadPageIntent(PLATFORM_PAGE_MAP[entry.targetPlatformId]);
    }
  }, []);

  const classicScaleContentKey = useMemo(
    () => sidebarMenuEntries
      .map((entry) => `${entry.id}:${entry.platformIds.join(',')}`)
      .join('|'),
    [sidebarMenuEntries],
  );

  const sidebarMenuEntryIdSet = useMemo(
    () => new Set(sidebarMenuEntries.map((entry) => entry.id)),
    [sidebarMenuEntries],
  );
  let currentEntryId: SideNavEntryId | null = null;
  if (page === 'api-relay') {
    currentEntryId = API_RELAY_LAYOUT_ENTRY_ID;
  } else if (currentPlatformId) {
    const individualEntryId = makePlatformEntryId(currentPlatformId);
    const groupEntryId = resolveEntryIdForPlatform(currentPlatformId, platformGroups);
    const usesVisibleGroup = sidebarMenuEntries.some((entry) => entry.id === groupEntryId
      && entry.targetPlatformId === currentPlatformId);
    const useIndividualEntry = sidebarMenuEntryIdSet.has(individualEntryId)
      || (isClassicLayout && !usesVisibleGroup && classicMoreEntries.some((entry) => entry.id === individualEntryId));
    currentEntryId = useIndividualEntry
      ? individualEntryId
      : groupEntryId;
  }

  const sidebarCoveredPlatformIdSet = useMemo(
    () => new Set(
      sidebarMenuEntries.flatMap((entry) => entry.platformIds),
    ),
    [sidebarMenuEntries],
  );

  const moreMenuEntries = useMemo<SideNavEntry[]>(
    () => {
      if (isClassicLayout) {
        return classicMoreEntries.filter((entry) => {
          if (entry.kind === 'api-relay') return true;
          if (entry.group) {
            return entry.platformIds.some((pid) => !sidebarCoveredPlatformIdSet.has(pid));
          }
          return !entry.targetPlatformId || !sidebarCoveredPlatformIdSet.has(entry.targetPlatformId);
        });
      }

      return orderedEntries
        .map((entry) => {
          if (entry.kind === 'api-relay') {
            return sidebarMenuEntryIdSet.has(entry.id) ? null : entry;
          }
          const remainingPlatformIds = entry.platformIds.filter(
            (platformId) => !sidebarCoveredPlatformIdSet.has(platformId),
          );
          if (remainingPlatformIds.length === 0) {
            return null;
          }
          const resolvedTargetPlatformId = entry.targetPlatformId && remainingPlatformIds.includes(entry.targetPlatformId)
            ? entry.targetPlatformId
            : remainingPlatformIds[0];
          return {
            ...entry,
            targetPlatformId: resolvedTargetPlatformId,
            platformIds: remainingPlatformIds,
          };
        })
        .filter((entry): entry is SideNavEntry => !!entry);
    },
    [isClassicLayout, classicMoreEntries, orderedEntries, sidebarMenuEntryIdSet, sidebarCoveredPlatformIdSet],
  );

  const isMoreActive = !!currentEntryId && !sidebarMenuEntryIdSet.has(currentEntryId);
  const shouldLockActiveOnMore = showMore;

  const recalculateClassicAdaptiveScale = useCallback(() => {
    if (!isClassicLayout || typeof window === 'undefined') {
      setClassicAdaptiveScale((prev) => (prev === 1 ? prev : 1));
      setClassicNavNeedsScroll((prev) => (prev ? false : prev));
      return;
    }

    const navElement = sideNavRef.current;
    const navItemsElement = navItemsRef.current;
    const bottomActionsElement = bottomActionsRef.current;

    if (!navElement || !navItemsElement || !bottomActionsElement) {
      return;
    }

    const parsePixel = (value: string): number => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    const currentScale = classicAdaptiveScale > 0 ? classicAdaptiveScale : 1;
    const navStyles = window.getComputedStyle(navElement);
    const navPaddingTop = parsePixel(navStyles.paddingTop);
    const navPaddingBottom = parsePixel(navStyles.paddingBottom);
    const navGap = parsePixel(navStyles.rowGap || navStyles.gap || '0');

    const navItemsStyles = window.getComputedStyle(navItemsElement);
    const navItemsPaddingTop = parsePixel(navItemsStyles.paddingTop);
    const navItemsPaddingBottom = parsePixel(navItemsStyles.paddingBottom);
    const navItemElements = Array.from(navItemsElement.children).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    let navItemsContentHeight = 0;
    if (navItemElements.length > 0) {
      const firstRect = navItemElements[0].getBoundingClientRect();
      const lastRect = navItemElements[navItemElements.length - 1].getBoundingClientRect();
      navItemsContentHeight = Math.max(0, lastRect.bottom - firstRect.top);
    }
    const navItemsRequiredHeight = navItemsPaddingTop + navItemsContentHeight + navItemsPaddingBottom;

    if (navItemsRequiredHeight <= 0) {
      return;
    }

    const sections: number[] = [
      navItemsRequiredHeight,
      bottomActionsElement.offsetHeight,
    ];

    const sectionsHeight = sections.reduce((sum, height) => sum + height, 0);
    const sectionsGap = Math.max(0, sections.length - 1) * navGap;
    const requiredScaledHeight = navPaddingTop + navPaddingBottom + sectionsHeight + sectionsGap;
    if (requiredScaledHeight <= 0) {
      return;
    }

    const requiredBaseHeight = requiredScaledHeight / currentScale;
    const availableHeight = window.innerHeight;
    if (availableHeight <= 0) {
      return;
    }

    const fitScale = Math.min(1, availableHeight / requiredBaseHeight);
    let nextScale = requiredBaseHeight <= availableHeight + 0.5
      ? 1
      : Math.max(CLASSIC_NAV_MIN_SCALE, fitScale);

    const currentOverflow = navItemsElement.scrollHeight - navItemsElement.clientHeight;
    if (currentOverflow > CLASSIC_NAV_SCROLL_EPSILON && navItemsElement.scrollHeight > 0) {
      const overflowFitScale = currentScale * (navItemsElement.clientHeight / navItemsElement.scrollHeight);
      if (Number.isFinite(overflowFitScale) && overflowFitScale > 0) {
        nextScale = Math.max(CLASSIC_NAV_MIN_SCALE, Math.min(nextScale, overflowFitScale));
      }
    }

    const updateScrollNeed = () => {
      const target = navItemsRef.current;
      if (!target) {
        return;
      }
      const overflow = target.scrollHeight - target.clientHeight;
      const shouldScroll = overflow > CLASSIC_NAV_SCROLL_EPSILON;

      if (
        shouldScroll
        && target.scrollHeight > 0
        && classicAdaptiveScale > CLASSIC_NAV_MIN_SCALE + CLASSIC_NAV_SCALE_EPSILON
      ) {
        const overflowFitScale = classicAdaptiveScale * (target.clientHeight / target.scrollHeight);
        if (Number.isFinite(overflowFitScale) && overflowFitScale > 0) {
          const correctedScale = Math.max(CLASSIC_NAV_MIN_SCALE, overflowFitScale);
          if (classicAdaptiveScale - correctedScale > CLASSIC_NAV_SCALE_EPSILON) {
            setClassicAdaptiveScale(Number(correctedScale.toFixed(5)));
            return;
          }
        }
      }

      setClassicNavNeedsScroll((prev) => (prev === shouldScroll ? prev : shouldScroll));
    };

    if (Math.abs(nextScale - classicAdaptiveScale) > CLASSIC_NAV_SCALE_EPSILON) {
      setClassicAdaptiveScale(Number(nextScale.toFixed(5)));
      window.requestAnimationFrame(updateScrollNeed);
      return;
    }

    updateScrollNeed();
  }, [classicAdaptiveScale, isClassicLayout]);

  useLayoutEffect(() => {
    if (!isClassicLayout || typeof window === 'undefined') {
      return;
    }
    recalculateClassicAdaptiveScale();
    const raf = window.requestAnimationFrame(recalculateClassicAdaptiveScale);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [
    classicCollapsed,
    classicScaleContentKey,
    isClassicLayout,
    recalculateClassicAdaptiveScale,
  ]);

  useEffect(() => {
    if (!isClassicLayout || typeof window === 'undefined') {
      return;
    }
    let scheduledRaf: number | null = null;
    const scheduleRecalculate = () => {
      if (scheduledRaf !== null) return;
      scheduledRaf = window.requestAnimationFrame(() => {
        scheduledRaf = null;
        recalculateClassicAdaptiveScale();
      });
    };

    window.addEventListener('resize', scheduleRecalculate);

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleRecalculate)
      : null;

    if (resizeObserver) {
      if (sideNavRef.current) {
        resizeObserver.observe(sideNavRef.current);
      }
      if (navItemsRef.current) {
        resizeObserver.observe(navItemsRef.current);
      }
    }

    const mutationObserver = typeof MutationObserver !== 'undefined' && navItemsRef.current
      ? new MutationObserver(scheduleRecalculate)
      : null;

    if (mutationObserver && navItemsRef.current) {
      mutationObserver.observe(navItemsRef.current, {
        childList: true,
        subtree: true,
      });
    }

    return () => {
      if (scheduledRaf !== null) window.cancelAnimationFrame(scheduledRaf);
      window.removeEventListener('resize', scheduleRecalculate);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [isClassicLayout, recalculateClassicAdaptiveScale]);

  const classicMainIconSize = Math.max(14, Math.round(20 * classicAdaptiveScale));
  const classicHandleIconSize = Math.max(12, Math.round(16 * classicAdaptiveScale));

  const classicScaleStyle = isClassicLayout
    ? ({ '--side-nav-classic-adaptive-scale': classicAdaptiveScale } as CSSProperties)
    : undefined;

  const classicHandleStyle = ({
    '--side-nav-classic-adaptive-scale': classicAdaptiveScale,
    ...(classicHandleTop == null ? {} : { top: `${classicHandleTop}px` }),
  } as CSSProperties);

  const handleClassicLayoutEntryClick = useCallback(() => {
    if (hideClassicSwitchPrompt) {
      setSideNavLayoutMode('classic');
      return;
    }
    classicSwitchDontAskAgainRef.current = false;
    showModal({
      title: t('nav.switchClassicLayoutTitle', 'Chuyển sang bố cục thanh bên cổ điển'),
      description: t(
        'nav.switchClassicLayoutDesc',
        'Bố cục cổ điển hiển thị đầy đủ điều hướng nền tảng và hỗ trợ thu gọn thanh bên. Bạn có thể chuyển lại bất cứ lúc nào tại Cài đặt > Chung > Bố cục thanh bên.',
      ),
      width: 'sm',
      content: (
        <div className="side-nav-layout-switch-modal-content">
          <label className="side-nav-layout-switch-remember">
            <input
              type="checkbox"
              onChange={(event) => {
                classicSwitchDontAskAgainRef.current = event.target.checked;
              }}
            />
            <span>{t('nav.switchClassicLayoutDontAskAgain', 'Không hiển thị lại thông báo này')}</span>
          </label>
        </div>
      ),
      actions: [
        {
          id: 'classic-switch-cancel',
          label: t('common.cancel', 'Hủy'),
          variant: 'secondary',
        },
        {
          id: 'classic-switch-confirm',
          label: t('nav.switchClassicLayoutConfirm', 'Chuyển ngay'),
          variant: 'primary',
          onClick: () => {
            if (classicSwitchDontAskAgainRef.current) {
              setHideClassicSwitchPrompt(true);
            }
            setSideNavLayoutMode('classic');
          },
        },
      ],
    });
  }, [hideClassicSwitchPrompt, setHideClassicSwitchPrompt, setSideNavLayoutMode, showModal, t]);

  useLayoutEffect(() => {
    if (!isClassicLayout || typeof window === 'undefined') {
      setClassicHandleTop(null);
      return;
    }

    const updateClassicHandleTop = () => {
      const rect = navItemsRef.current?.getBoundingClientRect();
      if (!rect) return;
      setClassicHandleTop(rect.top + 20);
    };

    updateClassicHandleTop();
    const rafId = window.requestAnimationFrame(updateClassicHandleTop);
    const resizeObserver = typeof ResizeObserver !== 'undefined' && navItemsRef.current
      ? new ResizeObserver(() => {
        updateClassicHandleTop();
      })
      : null;

    if (resizeObserver && navItemsRef.current) {
      resizeObserver.observe(navItemsRef.current);
    }

    window.addEventListener('resize', updateClassicHandleTop);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateClassicHandleTop);
      resizeObserver?.disconnect();
    };
  }, [isClassicLayout, isClassicCollapsed]);

  useEffect(() => {
    if (!showMore) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containsWithScrollbar(morePopoverRef.current, target)) return;
      if (containsWithScrollbar(moreButtonRef.current, target)) return;
      setShowMore(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showMore]);

  useEffect(() => {
    if (!showMore) return;

    const updatePopoverPosition = () => {
      const button = moreButtonRef.current;
      const nav = button?.closest('.side-nav');
      const popover = morePopoverRef.current;
      if (!button || !nav || !popover) return;

      const navRect = nav.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const safeTop = 52;
      const safeBottom = 16;
      const popoverHeight = Math.max(180, popover.offsetHeight);
      const preferredTop = buttonRect.top + buttonRect.height / 2 - popoverHeight / 2;
      const maxTop = Math.max(safeTop, window.innerHeight - safeBottom - popoverHeight);
      const top = Math.max(safeTop, Math.min(preferredTop, maxTop));
      const maxHeight = Math.max(180, window.innerHeight - top - safeBottom);

      setMorePopoverPosition({
        top,
        left: navRect.right - 1,
        maxHeight,
      });
    };

    updatePopoverPosition();
    const rafId = window.requestAnimationFrame(updatePopoverPosition);
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    const resizeObserver = typeof ResizeObserver !== 'undefined' && morePopoverRef.current
      ? new ResizeObserver(() => {
        updatePopoverPosition();
      })
      : null;
    if (resizeObserver && morePopoverRef.current) {
      resizeObserver.observe(morePopoverRef.current);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
      resizeObserver?.disconnect();
    };
  }, [showMore, isClassicLayout]);

  const morePopoverContent = showMore ? (
    <div
      className={`side-nav-more-popover${isClassicLayout ? ' side-nav-more-popover-classic' : ''}`}
      ref={morePopoverRef}
      style={{ position: 'fixed', top: `${morePopoverPosition.top}px`, left: `${morePopoverPosition.left}px`, maxHeight: `${morePopoverPosition.maxHeight}px`, transform: 'none' }}
    >
      <div className="side-nav-more-title">{t('nav.morePlatforms', 'Thêm nền tảng')}</div>
      <div className="side-nav-more-list">
        {moreMenuEntries.map((entry) => {
          const active = entry.kind === 'api-relay'
            ? currentEntryId === entry.id
            : isClassicLayout
              ? currentEntryId === entry.id
              : !!currentPlatformId && entry.platformIds.includes(currentPlatformId);
          const showGroupParent =
            !entry.group || !sidebarMenuEntryIdSet.has(entry.id);
          return (
            <div className="side-nav-more-group" key={entry.id}>
              {(isClassicLayout || showGroupParent) && (
                <button
                  className={`side-nav-more-item ${active ? 'active' : ''}`}
                  title={entry.label}
                  onClick={() => {
                    navigateToEntry(entry);
                    setShowMore(false);
                  }}
                >
                  <span className="side-nav-more-item-icon">{renderEntryIcon(entry, 16)}</span>
                  <span className="side-nav-more-item-label">{entry.label}</span>
                  {entry.kind === 'api-relay' && campaignActive && (
                    <span className="api-relay-campaign-badge">{t('apiKeyFun.campaign.badge')}</span>
                  )}
                  {entry.hidden && (
                    <span className="side-nav-more-item-badge">
                      {t('platformLayout.hiddenBadge', 'Ẩn')}
                    </span>
                  )}
                </button>
              )}

              {!isClassicLayout && entry.group && entry.platformIds.length > (showGroupParent ? 1 : 0) && (
                <div className={`side-nav-more-sub-list${showGroupParent ? '' : ' is-flat'}`}>
                  {entry.platformIds.map((platformId) => {
                    const icon = resolveGroupChildIcon(entry.group!, platformId);
                    const label = resolveGroupChildName(
                      entry.group!,
                      platformId,
                      getPlatformLabel(platformId, t),
                    );
                    return (
                      <button
                        key={`${entry.id}:${platformId}`}
                        title={label}
                        className={`${
                          showGroupParent ? 'side-nav-more-sub-item' : 'side-nav-more-item'
                        } ${currentPlatformId === platformId ? 'active' : ''}`}
                        onClick={() => {
                          navigateToPlatform(platformId);
                          setShowMore(false);
                        }}
                      >
                        <span className={showGroupParent ? 'side-nav-more-sub-item-icon' : 'side-nav-more-item-icon'}>
                          <SideNavIconTile
                            palette={getPlatformTilePalette(icon.iconPlatformId)}
                            size={showGroupParent ? 14 : 16}
                          >
                            {icon.iconKind === 'custom' && icon.iconCustomDataUrl ? (
                              <img
                                src={icon.iconCustomDataUrl}
                                alt={label}
                                className="side-nav-group-icon"
                                style={{
                                  width: getSideNavTileInnerSize(showGroupParent ? 14 : 16),
                                  height: getSideNavTileInnerSize(showGroupParent ? 14 : 16),
                                }}
                              />
                            ) : (
                              renderPlatformIcon(icon.iconPlatformId, getSideNavTileInnerSize(showGroupParent ? 14 : 16))
                            )}
                          </SideNavIconTile>
                        </span>
                        <span className={showGroupParent ? 'side-nav-more-sub-item-label' : 'side-nav-more-item-label'}>
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button
        className="side-nav-more-manage"
        title={t('platformLayout.openFromMore', 'Quản lý bố cục nền tảng')}
        onClick={() => {
          setShowMore(false);
          onOpenPlatformLayout();
        }}
      >
        <SlidersHorizontal size={14} />
        <span>{t('platformLayout.openFromMore', 'Quản lý bố cục nền tảng')}</span>
      </button>
    </div>
  ) : null;

  const showUpdateNavAction =
    updateActionState !== 'hidden'
    && (
      updateRemindersEnabled
      || updateActionState === 'downloading'
      || updateActionState === 'installing'
      || updateActionState === 'ready'
    );
  const storeUpdateProgress = useUpdateProgressStore((s) =>
    s.action.state === 'downloading' ? s.action.progress : 0,
  );
  const effectiveUpdateProgress = updateProgress ?? storeUpdateProgress;
  const updateNavLabel =
    updateActionState === 'downloading'
      ? `Đang tải cập nhật (${Math.round(effectiveUpdateProgress)}%)`
      : updateActionState === 'installing'
        ? 'Đang áp dụng cập nhật...'
        : updateActionState === 'ready'
          ? 'Khởi động lại để cập nhật'
          : 'Có phiên bản mới';

  const navIconSize = isClassicLayout ? classicMainIconSize : 20;

  const utilityItems: SideNavToolItem[] = [
    { key: 'handoff-mesh', page: 'handoff-mesh', label: 'Handoff & Mesh', tooltip: 'Handoff & MCP Mesh', icon: ArrowRightLeft },
    { key: 'skills-plugins', page: 'skills-plugins', label: 'Skill & Plugin', icon: Puzzle },
    { key: 'jailbreaks', page: 'jailbreaks', label: 'Jailbreaks', icon: FileCode2 },
    {
      key: 'proxy-management',
      page: 'proxy-management',
      label: t('codex.proxy.management'),
      icon: Globe2,
      onClick: () => openProxyManagement(),
      ignoreMoreLock: true,
    },
    { key: '2fa', page: '2fa', label: t('nav.2faManager', 'Quản lý 2FA'), icon: ShieldCheck },
  ];

  const systemItems: SideNavToolItem[] = [
    { key: 'activity-history', page: 'activity-history', label: t('nav.activityHistory', 'Lịch sử hoạt động'), icon: History },
    { key: 'system-logs', page: 'system-logs', label: t('nav.systemLogs', 'Nhật ký'), icon: ScrollText },
    { key: 'storage-usage', page: 'storage-usage', label: t('nav.storageUsage', 'Dung lượng'), icon: HardDrive },
  ];

  const settingsItem: SideNavToolItem = {
    key: 'settings',
    page: 'settings',
    label: t('nav.settings'),
    tooltip: `${t('nav.settings')} · ${appVersion}`,
    icon: Settings,
  };

  const renderToolButton = (item: SideNavToolItem) => {
    const active = page === item.page && (item.ignoreMoreLock || !shouldLockActiveOnMore);
    const tooltip = item.tooltip ?? item.label;
    return (
      <button
        key={item.key}
        className={`nav-item nav-item-tile ${active ? 'active' : ''}`}
        onMouseEnter={() => preloadPageIntent(item.page)}
        onPointerDown={() => preloadPageIntent(item.page)}
        onClick={() => (item.onClick ? item.onClick() : setPage(item.page))}
        title={showClassicLabels ? item.label : tooltip}
      >
        {renderToolIcon(item.key, item.icon, navIconSize)}
        {showClassicLabels ? (
          <span className="nav-item-text">{item.label}</span>
        ) : !isClassicLayout ? (
          <span className="tooltip">{tooltip}</span>
        ) : null}
      </button>
    );
  };

  const renderSectionHeader = (key: string, label: string) => (
    showClassicLabels ? (
      <div key={key} className="side-nav-section-title" role="presentation">{label}</div>
    ) : (
      <div key={key} className="side-nav-section-divider" role="separator" aria-label={label} title={label} />
    )
  );

  const updateButton = showUpdateNavAction ? (
    <button
      className={`nav-item nav-item-tile nav-update-item is-${updateActionState}`}
      onClick={onUpdateActionClick}
      title={updateNavLabel}
    >
      {updateActionState === 'downloading' || updateActionState === 'installing'
        ? renderToolIcon('update', RefreshCw, navIconSize, 'spin')
        : renderToolIcon('update', Download, navIconSize)}
      <span className="nav-update-dot" />
      {showClassicLabels ? (
        <span className="nav-item-text">{updateNavLabel}</span>
      ) : !isClassicLayout ? (
        <span className="tooltip">{updateNavLabel}</span>
      ) : null}
    </button>
  ) : null;

  return (
    <>
      <nav
        ref={sideNavRef}
        style={classicScaleStyle}
        className={`side-nav side-nav-sectioned${isClassicLayout ? ' side-nav-classic' : ''}${isClassicCollapsed ? ' side-nav-classic-collapsed' : ''}`}
      >
      <div
        className={`nav-items${isClassicLayout && !classicNavNeedsScroll ? ' nav-items-no-scroll' : ''}`}
        ref={navItemsRef}
      >
        <button
          className={`nav-item nav-item-tile ${page === 'dashboard' && !shouldLockActiveOnMore ? 'active' : ''}`}
          onMouseEnter={() => preloadPageIntent('dashboard')}
          onPointerDown={() => preloadPageIntent('dashboard')}
          onClick={() => setPage('dashboard')}
          title={t('nav.dashboard')}
        >
          {renderToolIcon('dashboard', GaugeCircle, navIconSize)}
          {showClassicLabels ? (
            <span className="nav-item-text">{t('nav.dashboard')}</span>
          ) : !isClassicLayout ? (
            <span className="tooltip">{t('nav.dashboard')}</span>
          ) : null}
        </button>

        {renderSectionHeader('section-ai', t('nav.section.aiPlatforms', 'Nền tảng AI'))}

        {sidebarMenuEntries.map((entry) => {
          const active = currentEntryId === entry.id && !shouldLockActiveOnMore;
          return (
            <button
              key={entry.id}
              className={`nav-item nav-item-tile ${active ? 'active' : ''}`}
              onMouseEnter={() => prefetchEntry(entry)}
              onPointerDown={() => prefetchEntry(entry)}
              onClick={() => navigateToEntry(entry)}
              title={entry.kind === 'api-relay' && campaignActive ? `${entry.label} · ${t('apiKeyFun.campaign.title')}` : entry.label}
            >
              {renderEntryIcon(entry, navIconSize)}
              {entry.kind === 'api-relay' && campaignActive && (
                <span className={`api-relay-campaign-badge ${showClassicLabels ? 'with-label' : 'icon-badge'}`}>
                  {t('apiKeyFun.campaign.badge')}
                </span>
              )}
              {showClassicLabels ? (
                <span className="nav-item-text">{entry.label}</span>
              ) : !isClassicLayout ? (
                <span className="tooltip">{entry.label}</span>
              ) : null}
            </button>
          );
        })}

        <button
          ref={moreButtonRef}
          className={`nav-item nav-item-tile ${showMore || isMoreActive ? 'active' : ''}`}
          onClick={() => setShowMore((prev) => !prev)}
          title={t('nav.morePlatforms', 'Thêm nền tảng')}
        >
          <SideNavIconTile palette={MORE_TILE_PALETTE} size={navIconSize}>
            <LayoutGrid size={getSideNavTileInnerSize(navIconSize)} strokeWidth={2.2} />
          </SideNavIconTile>
          {showClassicLabels ? (
            <span className="nav-item-text">{t('nav.morePlatforms', 'Thêm nền tảng')}</span>
          ) : !isClassicLayout ? (
            <span className="tooltip">{t('nav.morePlatforms', 'Thêm nền tảng')}</span>
          ) : null}
        </button>

        {renderSectionHeader('section-utilities', t('nav.section.utilities', 'Tiện ích'))}

        {utilityItems.map(renderToolButton)}

        {morePopoverContent && (
          typeof document !== 'undefined'
            ? createPortal(morePopoverContent, document.body)
            : morePopoverContent
        )}

      </div>

      {isClassicLayout && (
        <div className="nav-bottom-actions" ref={bottomActionsRef}>
          {renderSectionHeader('section-system', t('nav.section.system', 'Hệ thống'))}
          {systemItems.map(renderToolButton)}
          {updateButton}
          {renderToolButton(settingsItem)}
        </div>
      )}

      {!isClassicLayout && (
        <>
          <div className="nav-footer">
            {renderSectionHeader('section-system', t('nav.section.system', 'Hệ thống'))}
            {systemItems.map(renderToolButton)}
            {updateButton}
            {renderToolButton(settingsItem)}
          </div>

          <button
            type="button"
            className="side-nav-layout-switch-trigger"
            onClick={handleClassicLayoutEntryClick}
            title={t('nav.switchClassicLayoutEntry', 'Chuyển sang bố cục cổ điển')}
            aria-label={t('nav.switchClassicLayoutEntry', 'Chuyển sang bố cục cổ điển')}
          >
            <ChevronDown size={16} />
            <span className="tooltip">{t('nav.switchClassicLayoutEntry', 'Chuyển sang bố cục cổ điển')}</span>
          </button>
        </>
      )}

      </nav>

      {isClassicLayout && (
        <button
          type="button"
          className={`side-nav-classic-handle${isClassicCollapsed ? ' side-nav-classic-handle-collapsed' : ''}`}
          onClick={onToggleClassicCollapsed}
          style={classicHandleStyle}
          title={
            classicCollapsed
              ? t('nav.expandSidebar', 'Mở rộng thanh bên')
              : t('nav.collapseSidebar', 'Thu gọn thanh bên')
          }
          aria-label={
            classicCollapsed
              ? t('nav.expandSidebar', 'Mở rộng thanh bên')
              : t('nav.collapseSidebar', 'Thu gọn thanh bên')
          }
        >
          {classicCollapsed
            ? <PanelLeftOpen size={classicHandleIconSize} />
            : <PanelLeftClose size={classicHandleIconSize} />}
        </button>
      )}
    </>
  );
}

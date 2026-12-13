import type { BetterGravityApi } from "../api.js";
import { el } from "../el.js";
import { listSections, onSectionRefresh, onSectionsChanged } from "../ui/sections-registry.js";
import { createCatalogStore } from "./catalog-store.js";
import { NATIVE, NAV_ATTRIBUTE, navButton, navGroup } from "./native.js";
import { buildPluginsScreen, buildSettingsScreen, buildThemesScreen, type SectionCallbacks } from "./sections.js";

const SELECTOR = {
  modal: ".settings-modal-container",
  navItem: "[data-testid^='settings-nav-item-']",
  screens: "div.grow.w-full"
} as const;

const SCREEN_ATTRIBUTE = "data-bettergravity-screen";
const GROUP_ATTRIBUTE = "data-bettergravity-nav-group";
const GROUP_LIST_ATTRIBUTE = "data-bettergravity-nav-list";
const NAV_ACTIVE_MODAL_ATTR = "data-amd-nav-active";
const NAV_SUPPRESSION_STYLE_ID = "amd-settings-nav-suppression";

function ensureNavSuppressionStyle(): void {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById(NAV_SUPPRESSION_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = NAV_SUPPRESSION_STYLE_ID;
  style.textContent = `
    .settings-modal-container[${NAV_ACTIVE_MODAL_ATTR}="1"] [data-testid^="settings-nav-item-"]:not([${NAV_ATTRIBUTE}]) {
      background-color: transparent !important;
    }
    .settings-modal-container[${NAV_ACTIVE_MODAL_ATTR}="1"] [data-testid^="settings-nav-item-"]:not([${NAV_ATTRIBUTE}]):hover {
      background-color: var(--sidebar-muted, rgba(255, 255, 255, 0.06)) !important;
    }
  `;
  document.head.appendChild(style);
}

/** Tiêu đề nhóm cài đặt AMD+ bên trong hộp thoại Cài đặt Antigravity. */
const HEADING = "AMD+";
const PANEL = { settings: "Tổng quan", plugins: "Tiện ích (Plugin)", themes: "Giao diện màu" } as const;
const BUILT_IN_SCREEN_ID = "amd-plus-settings";

export interface NativeSettings {
  /** Rebuilds the screen in place if one of ours is showing. */
  refresh(): void;
  /** Opens Antigravity's settings on BetterGravity's own screen. */
  open(): void;
  /** Leaves our screen without closing Antigravity's settings. */
  close(): void;
  isOpen(): boolean;
  /** Rebuilds a plugin's section if it is the one on screen. */
  refreshSection(id: string): void;
  destroy(): void;
}

/**
 * One entry in the settings sidebar that BetterGravity owns, whether that is
 * one of its own screens or one contributed by a plugin.
 */
interface Panel {
  readonly id: string;
  label: string;
  render: (container: HTMLElement) => void;
  navEntry: HTMLElement | undefined;
  screen: HTMLElement | undefined;
}

const SETTINGS_HEADING_LABELS = new Set(["Cài đặt", "Settings"]);

interface SidebarPlacement {
  readonly anchorBefore: Element;
  readonly sampleItem: HTMLElement;
  readonly sampleHeading: HTMLElement | undefined;
}

/**
 * Locates Antigravity's top "Cài đặt / Settings" sidebar heading (or the first
 * native nav group wrapper) so the AMD+ group is placed cleanly ABOVE "Cài đặt"
 * instead of being inserted between "Chung" and "Ứng dụng", and captures live
 * native samples to mirror the host's exact font family, size, weight & padding.
 */
function findTopSettingsPlacement(modal: Element): SidebarPlacement | undefined {
  const nativeItems = [...modal.querySelectorAll<HTMLElement>(SELECTOR.navItem)].filter(
    (item) => !item.closest(`[${GROUP_ATTRIBUTE}]`)
  );
  if (nativeItems.length === 0) return undefined;

  const firstItem = nativeItems[0]!;
  // Prefer a second item (usually idle) when available so we read normal font weight
  const sampleItem = nativeItems[1] ?? firstItem;

  // Walk up from firstItem to locate the sibling heading "Cài đặt" / "Settings"
  // directly above the first native group in the sidebar scroll column.
  let cur: Element | null = firstItem;
  let anchorBefore: Element = firstItem.parentElement ?? firstItem;
  let sampleHeading: HTMLElement | undefined;

  for (let depth = 0; depth < 6 && cur && cur !== modal; depth += 1) {
    let prev = cur.previousElementSibling;
    while (prev) {
      if (!prev.hasAttribute(GROUP_ATTRIBUTE) && !prev.querySelector("input")) {
        const text = (prev.textContent ?? "").replace(/\s+/g, " ").trim();
        if (SETTINGS_HEADING_LABELS.has(text)) {
          anchorBefore = prev;
          const inner = prev.querySelector<HTMLElement>("h1, h2, h3, h4, span, p, div");
          sampleHeading = inner && (inner.textContent ?? "").trim() === text ? inner : (prev as HTMLElement);
          return { anchorBefore, sampleItem, sampleHeading };
        }
      }
      prev = prev.previousElementSibling;
    }

    // Also check if the parent itself wraps a heading + list (e.g. <div><h2>Cài đặt</h2><div>...</div></div>)
    const parent: HTMLElement | null = cur.parentElement;
    if (parent && parent !== modal && !parent.querySelector("input")) {
      const firstChild = parent.firstElementChild;
      if (firstChild && firstChild !== cur && !firstChild.hasAttribute(GROUP_ATTRIBUTE)) {
        const text = (firstChild.textContent ?? "").replace(/\s+/g, " ").trim();
        if (SETTINGS_HEADING_LABELS.has(text)) {
          anchorBefore = parent;
          const inner = firstChild.querySelector<HTMLElement>("h1, h2, h3, h4, span, p, div");
          sampleHeading = inner && (inner.textContent ?? "").trim() === text ? inner : (firstChild as HTMLElement);
          return { anchorBefore, sampleItem, sampleHeading };
        }
      }
    }
    cur = parent;
  }

  return { anchorBefore, sampleItem, sampleHeading };
}

interface SidebarTypography {
  readonly fontFamily: string;
  readonly itemFontSize: string;
  readonly itemFontWeight: string;
  readonly itemLineHeight: string;
  readonly itemLetterSpacing: string;
  readonly itemPaddingTop: string;
  readonly itemPaddingBottom: string;
  readonly itemPaddingLeft: string;
  readonly itemPaddingRight: string;
  readonly itemBorderRadius: string;
  readonly itemMinHeight: string;
  readonly listPaddingLeft: string;
  readonly listPaddingRight: string;
  readonly listGap: string;
  readonly headingFontSize: string;
  readonly headingFontWeight: string;
  readonly headingLineHeight: string;
  readonly headingLetterSpacing: string;
  readonly headingPaddingLeft: string;
}

function readNativeSidebarTypography(
  sampleItem: HTMLElement,
  sampleHeading: HTMLElement | undefined,
  anchorParent: HTMLElement | null
): SidebarTypography {
  const itemCs = window.getComputedStyle(sampleItem);
  const labelNode = sampleItem.querySelector<HTMLElement>("span, div, p") ?? sampleItem;
  const labelCs = window.getComputedStyle(labelNode);
  const itemRect = sampleItem.getBoundingClientRect();
  const sampleListCs = sampleItem.parentElement ? window.getComputedStyle(sampleItem.parentElement) : undefined;
  const headingCs = sampleHeading ? window.getComputedStyle(sampleHeading) : undefined;

  // Measure real rendered pixel insets of sampleItem & sampleHeading relative to the
  // container where AMD+ is mounted so left/right edges align 1:1 regardless of host nesting.
  let insetLeft = 8;
  let insetRight = 8;
  let headingInsetLeft = 16;

  if (anchorParent && itemRect.width > 0) {
    const pRect = anchorParent.getBoundingClientRect();
    const pCs = window.getComputedStyle(anchorParent);
    const contentLeft = pRect.left + (parseFloat(pCs.paddingLeft) || 0);
    const contentRight = pRect.right - (parseFloat(pCs.paddingRight) || 0);
    insetLeft = Math.max(0, Math.min(32, Math.round(itemRect.left - contentLeft)));
    insetRight = Math.max(0, Math.min(32, Math.round(contentRight - itemRect.right)));

    if (sampleHeading) {
      const hRect = sampleHeading.getBoundingClientRect();
      if (hRect.width > 0) {
        const hPad = parseFloat(headingCs?.paddingLeft || "0") || 0;
        headingInsetLeft = Math.max(0, Math.min(40, Math.round(hRect.left + hPad - contentLeft)));
      }
    } else {
      headingInsetLeft = insetLeft + (parseFloat(itemCs.paddingLeft) || 8);
    }
  } else {
    const parentPadL = parseFloat(sampleListCs?.paddingLeft || "0") || 0;
    const itemMarginL = parseFloat(itemCs.marginLeft || "0") || 0;
    insetLeft = parentPadL + itemMarginL || 8;
    const parentPadR = parseFloat(sampleListCs?.paddingRight || "0") || 0;
    const itemMarginR = parseFloat(itemCs.marginRight || "0") || 0;
    insetRight = parentPadR + itemMarginR || 8;
    headingInsetLeft = parseFloat(headingCs?.paddingLeft || "0") || insetLeft + (parseFloat(itemCs.paddingLeft) || 8);
  }

  const rawGap = sampleListCs?.rowGap && sampleListCs.rowGap !== "normal" ? sampleListCs.rowGap : sampleListCs?.gap;
  const listGap = rawGap && rawGap !== "normal" && parseFloat(rawGap) >= 0 ? rawGap : "2px";

  return {
    fontFamily: labelCs.fontFamily || itemCs.fontFamily || "inherit",
    itemFontSize: labelCs.fontSize || itemCs.fontSize || "14px",
    itemFontWeight: labelCs.fontWeight || itemCs.fontWeight || "400",
    itemLineHeight: labelCs.lineHeight || itemCs.lineHeight || "1.4",
    itemLetterSpacing: labelCs.letterSpacing || "normal",
    itemPaddingTop: itemCs.paddingTop || "6px",
    itemPaddingBottom: itemCs.paddingBottom || "6px",
    itemPaddingLeft: itemCs.paddingLeft || "8px",
    itemPaddingRight: itemCs.paddingRight || "8px",
    itemBorderRadius: itemCs.borderRadius || "8px",
    itemMinHeight: itemRect.height >= 24 && itemRect.height <= 46 ? `${Math.round(itemRect.height)}px` : "",
    listPaddingLeft: `${insetLeft}px`,
    listPaddingRight: `${insetRight}px`,
    listGap,
    headingFontSize: headingCs?.fontSize || "12px",
    headingFontWeight: headingCs?.fontWeight || "500",
    headingLineHeight: headingCs?.lineHeight || "1.35",
    headingLetterSpacing: headingCs?.letterSpacing || "normal",
    headingPaddingLeft: `${headingInsetLeft}px`
  };
}

function applyNavListLayout(
  headingBlock: HTMLElement,
  headingEl: HTMLElement,
  list: HTMLElement,
  typo: SidebarTypography
): void {
  headingBlock.style.marginTop = "4px";
  headingBlock.style.marginBottom = "2px";
  headingBlock.style.paddingLeft = typo.headingPaddingLeft;
  headingBlock.style.paddingRight = typo.listPaddingRight;
  headingEl.style.paddingLeft = "0px";
  headingEl.style.fontFamily = typo.fontFamily;
  headingEl.style.fontSize = typo.headingFontSize;
  headingEl.style.fontWeight = typo.headingFontWeight;
  headingEl.style.lineHeight = typo.headingLineHeight;
  headingEl.style.letterSpacing = typo.headingLetterSpacing;

  list.style.paddingLeft = typo.listPaddingLeft;
  list.style.paddingRight = typo.listPaddingRight;
  list.style.gap = typo.listGap;
  list.style.marginBottom = "8px";
  list.style.boxSizing = "border-box";
}

function applyNavButtonTypography(button: HTMLElement, typo: SidebarTypography | undefined): void {
  if (!typo) return;
  button.style.fontFamily = typo.fontFamily;
  button.style.paddingTop = typo.itemPaddingTop;
  button.style.paddingBottom = typo.itemPaddingBottom;
  button.style.paddingLeft = typo.itemPaddingLeft;
  button.style.paddingRight = typo.itemPaddingRight;
  button.style.marginLeft = "0px";
  button.style.marginRight = "0px";
  button.style.width = "100%";
  button.style.boxSizing = "border-box";
  button.style.borderRadius = typo.itemBorderRadius;
  if (typo.itemMinHeight) button.style.minHeight = typo.itemMinHeight;

  const label = button.firstElementChild as HTMLElement | null;
  if (label) {
    label.style.fontFamily = typo.fontFamily;
    label.style.fontSize = typo.itemFontSize;
    label.style.fontWeight = typo.itemFontWeight;
    label.style.lineHeight = typo.itemLineHeight;
    label.style.letterSpacing = typo.itemLetterSpacing;
  }
}

function nativeScreens(container: Element): readonly HTMLElement[] {
  return [...container.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute(SCREEN_ATTRIBUTE)
  );
}

/**
 * Puts BetterGravity into Antigravity's own settings dialog, as a group in its
 * sidebar rather than a separate window.
 *
 * Antigravity groups its sidebar under small headings — Settings, Projects, Not
 * in Project — so BetterGravity adds one of its own with Settings, Plugins, and
 * Themes under it. Its settings are React-rendered, so the group and the screens
 * are re-added whenever the dialog is rebuilt, and the active screen re-asserts
 * itself if a re-render tries to show a native one underneath it.
 *
 * Plugins can add entries of their own. They go through this host too, because
 * hiding the app's screens and putting them back is a single-owner job: two
 * independent injectors would each restore what the other hid.
 */
export function installNativeSettings(api: BetterGravityApi, report: (message: string) => void): NativeSettings {
  /** Which of our panels is showing, if any. */
  let activeId: string | undefined;

  /**
   * Antigravity toggles its screens with inline `display`, and React will not
   * rewrite a value it believes is already correct. Hiding its screens without
   * remembering them means the screen we hid stays hidden when the user selects
   * it again, leaving the dialog blank. So the originals are restored on the way
   * out rather than left for React to fix.
   */
  const hiddenScreens = new Map<HTMLElement, string>();

  const hideNative = (element: HTMLElement): void => {
    if (!hiddenScreens.has(element)) hiddenScreens.set(element, element.style.display);
    element.style.display = "none";
  };

  const restoreNative = (): void => {
    for (const [element, display] of hiddenScreens) element.style.display = display;
    hiddenScreens.clear();
  };

  let notice: string | undefined;
  let noticeTimer: number | undefined;
  /** Which plugins have their options revealed. Survives a re-render. */
  const expanded = new Set<string>();
  /** Search text per screen, so switching screens does not carry a filter over. */
  const queries = new Map<string, string>();

  const notify = (message: string): void => {
    notice = message;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      notice = undefined;
      renderActive();
    }, 6000);
    renderActive();
  };

  const catalog = createCatalogStore(api, { changed: () => renderActive(), notify });

  const callbacksFor = (panelId: string): SectionCallbacks => ({
    refresh: () => renderActive(),
    notify,
    isExpanded: (pluginId) => expanded.has(pluginId),
    toggleExpanded: (pluginId) => {
      if (!expanded.delete(pluginId)) expanded.add(pluginId);
      renderActive();
    },
    query: queries.get(panelId) ?? "",
    setQuery: (value) => {
      queries.set(panelId, value);
      renderActive();
      // Redrawing replaces the field, so the caret has to be put back.
      const replacement = find(panelId)?.screen?.querySelector<HTMLInputElement>('input[type="search"]');
      replacement?.focus();
      replacement?.setSelectionRange(replacement.value.length, replacement.value.length);
    },
    catalog
  });

  const panel = (id: string, build: (api: BetterGravityApi, callbacks: SectionCallbacks, notice?: string) => HTMLElement): Panel => ({
    id,
    label: id,
    render: (container) => container.replaceChildren(build(api, callbacksFor(id), notice)),
    navEntry: undefined,
    screen: undefined
  });

  const own: readonly Panel[] = [
    panel(PANEL.settings, buildSettingsScreen),
    panel(PANEL.plugins, buildPluginsScreen),
    panel(PANEL.themes, buildThemesScreen)
  ];

  /** Keeps each contributed panel's DOM across re-registrations. */
  const extra = new Map<string, Panel>();

  /**
   * Our own screens first, then whatever plugins have registered. Reconciles
   * against the registry on the way, so a section that has been unregistered
   * takes its sidebar entry and screen with it.
   */
  const panels = (): readonly Panel[] => {
    const contributed: Panel[] = [];
    const live = new Set<string>();

    for (const section of listSections()) {
      live.add(section.id);
      const existing = extra.get(section.id);
      if (existing) {
        existing.label = section.label;
        existing.render = section.render;
        contributed.push(existing);
        continue;
      }
      const added: Panel = {
        id: section.id,
        label: section.label,
        render: section.render,
        navEntry: undefined,
        screen: undefined
      };
      extra.set(section.id, added);
      contributed.push(added);
    }

    for (const [id, entry] of extra) {
      if (live.has(id)) continue;
      entry.navEntry?.remove();
      entry.screen?.remove();
      extra.delete(id);
      if (activeId === id) {
        activeId = undefined;
        restoreNative();
      }
    }

    return [...own, ...contributed];
  };

  const find = (id: string): Panel | undefined => panels().find((entry) => entry.id === id);

  const renderActive = (): void => {
    const active = activeId === undefined ? undefined : find(activeId);
    if (!active?.screen) return;
    try {
      active.render(active.screen);
    } catch (error) {
      report(`${active.id}: rendering its settings section threw: ${String(error)}`);
    }
  };

  /**
   * Dropping a theme is the shortest path from "I found a theme online" to
   * "it is applied". Only the file's text crosses, never a path, so this works
   * without any of Electron's file-path plumbing.
   */
  const acceptDrop = (element: HTMLElement): void => {
    const stop = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };

    element.addEventListener("dragover", (event) => {
      stop(event);
      element.classList.add("ring-2", "ring-primary");
    });
    element.addEventListener("dragleave", () => element.classList.remove("ring-2", "ring-primary"));
    element.addEventListener("drop", (event) => {
      stop(event);
      element.classList.remove("ring-2", "ring-primary");

      const files = [...(event.dataTransfer?.files ?? [])];
      const stylesheets = files.filter((file) => file.name.toLowerCase().endsWith(".css"));
      if (stylesheets.length === 0) {
        notify(files.length > 0 ? "Chỉ hỗ trợ kéo thả tệp giao diện .css vào đây." : "Không có tệp nào để thêm.");
        return;
      }

      void Promise.all(stylesheets.map(async (file) => api.content.addThemeText(file.name, await file.text()))).then(
        (results) => {
          const failure = results.find((result) => !result.ok);
          notify(failure?.message ?? `Đã thêm ${results.length} giao diện màu.`);
        }
      );
    });
  };

  let latestTypography: SidebarTypography | undefined;

  const setNavState = (entry: Panel, isActive: boolean): void => {
    const button = entry.navEntry;
    if (!button) return;
    button.className = `${NATIVE.navItem} ${isActive ? NATIVE.navItemActive : NATIVE.navItemIdle}`;
    const label = button.firstElementChild;
    if (label) label.className = `${NATIVE.navLabel} ${isActive ? NATIVE.navLabelActive : NATIVE.navLabelIdle}`;
    applyNavButtonTypography(button, latestTypography);
  };

  const activate = (id: string): void => {
    const all = panels();
    const target = all.find((entry) => entry.id === id);
    const modal = document.querySelector(SELECTOR.modal);
    const container = modal?.querySelector(SELECTOR.screens);
    if (!target?.screen || !container) return;

    for (const native of nativeScreens(container)) hideNative(native);
    for (const entry of all) {
      const isTarget = entry.id === id;
      if (entry.screen) entry.screen.style.display = isTarget ? "block" : "none";
      setNavState(entry, isTarget);
    }

    ensureNavSuppressionStyle();
    modal?.setAttribute(NAV_ACTIVE_MODAL_ATTR, "1");
    activeId = id;
    renderActive();
    void api.getState().then(() => {
      if (activeId === id) renderActive();
    }).catch(() => {});
  };

  const deactivate = (): void => {
    document.querySelector(SELECTOR.modal)?.removeAttribute(NAV_ACTIVE_MODAL_ATTR);
    if (activeId === undefined) return;
    activeId = undefined;
    for (const entry of panels()) {
      if (entry.screen) entry.screen.style.display = "none";
      setNavState(entry, false);
    }
    restoreNative();
  };

  /** The heading and list our entries live in, placed ABOVE Antigravity's "Cài đặt" group. */
  const ensureGroup = (modal: Element): HTMLElement | undefined => {
    const placement = findTopSettingsPlacement(modal);
    if (!placement) return undefined;

    latestTypography = readNativeSidebarTypography(
      placement.sampleItem,
      placement.sampleHeading,
      placement.anchorBefore.parentElement
    );

    const existingWrapper = modal.querySelector<HTMLElement>(`[${GROUP_ATTRIBUTE}]`);
    const existingList = modal.querySelector<HTMLElement>(`[${GROUP_LIST_ATTRIBUTE}]`);
    if (existingWrapper && existingList) {
      const existingHeadingBlock = existingWrapper.firstElementChild as HTMLElement | null;
      const existingHeadingEl = existingHeadingBlock?.firstElementChild as HTMLElement | null;
      if (existingHeadingBlock && existingHeadingEl) {
        applyNavListLayout(existingHeadingBlock, existingHeadingEl, existingList, latestTypography);
      }
      // Ensure AMD+ stays right before "Cài đặt" even if React re-orders siblings
      if (existingWrapper.nextElementSibling !== placement.anchorBefore && placement.anchorBefore.parentElement) {
        placement.anchorBefore.before(existingWrapper);
      }
      return existingList;
    }

    const group = navGroup(HEADING);
    group.element.setAttribute(GROUP_ATTRIBUTE, "");
    group.list.setAttribute(GROUP_LIST_ATTRIBUTE, "");
    applyNavListLayout(group.headingBlock, group.headingEl, group.list, latestTypography);

    // Placed cleanly ABOVE Antigravity's own "Cài đặt" section (right under the search bar).
    placement.anchorBefore.before(group.element);
    return group.list;
  };

  const inject = (): void => {
    const modal = document.querySelector(SELECTOR.modal);
    if (!modal) {
      // The dialog is closed; anything we added went with it.
      for (const entry of [...own, ...extra.values()]) {
        entry.navEntry = undefined;
        entry.screen = undefined;
      }
      activeId = undefined;
      hiddenScreens.clear();
      return;
    }

    const list = ensureGroup(modal);
    const container = modal.querySelector(SELECTOR.screens);
    if (!list || !container) return;

    for (const entry of panels()) {
      const existingBtn = list.querySelector<HTMLElement>(`[${NAV_ATTRIBUTE}="${CSS.escape(entry.id)}"]`);
      if (!existingBtn) {
        entry.navEntry = navButton(entry.id, entry.label, activeId === entry.id, () => activate(entry.id));
        applyNavButtonTypography(entry.navEntry, latestTypography);
        list.append(entry.navEntry);
      } else {
        entry.navEntry = existingBtn;
        applyNavButtonTypography(existingBtn, latestTypography);
      }

      if (!container.querySelector(`[${SCREEN_ATTRIBUTE}="${CSS.escape(entry.id)}"]`)) {
        // Deliberately imposes no height. Antigravity's own screen wrappers
        // carry no classes at all, and letting this one size to its content is
        // what keeps scrolling on the dialog's outer container, where the
        // scrollbar has a reserved gutter. Constraining it here makes the inner
        // pane scroll instead, which insets the scrollbar by that gutter's width.
        const screen = el("div", {
          [SCREEN_ATTRIBUTE]: entry.id,
          // A stable handle for themes that want to restyle the section.
          id: entry.id === PANEL.settings ? BUILT_IN_SCREEN_ID : undefined,
          class: "rounded-lg transition-shadow"
        });
        screen.style.display = activeId === entry.id ? "block" : "none";
        if (entry.id === PANEL.themes) acceptDrop(screen);
        entry.screen = screen;
        container.append(screen);
        if (activeId === entry.id) renderActive();
      }
    }
  };

  // Clicking one of Antigravity's own entries hands the dialog back to it.
  // Handled on capture so it runs before React shows the native screen, which
  // keeps the re-assert below from fighting the user. Our own entries carry
  // their own handler, so they are left alone here.
  const onClick = (event: Event): void => {
    const target = event.target as Element | null;
    const item = target?.closest?.(SELECTOR.navItem);
    if (item && !item.hasAttribute(NAV_ATTRIBUTE)) deactivate();
  };

  const observer = new MutationObserver(() => {
    inject();
    if (activeId === undefined) return;
    const active = find(activeId);
    const container = active?.screen?.parentElement;
    if (!active?.screen || !container) return;

    // A re-render can restore a native screen underneath ours; put it back.
    for (const native of nativeScreens(container)) {
      if (native.style.display !== "none") hideNative(native);
    }
    if (active.screen.style.display !== "block") active.screen.style.display = "block";
  });

  // Registering or removing a plugin section while the dialog is open should
  // show up without the user having to close and reopen it.
  const stopWatchingSections = onSectionsChanged(() => inject());
  const stopWatchingRefreshes = onSectionRefresh((id) => {
    if (activeId === id) renderActive();
  });

  // The runtime is injected before the document is parsed, so there may be no
  // body to observe yet.
  const startObserving = () => {
    observer.observe(document.body ?? document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    });
    inject();
  };

  document.addEventListener("click", onClick, true);
  if (document.body) startObserving();
  else document.addEventListener("DOMContentLoaded", startObserving, { once: true });

  const openHostSettings = (): boolean => {
    const entry = [...document.querySelectorAll<HTMLElement>("button, a, [role=button]")]
      .filter((candidate) => (candidate.textContent ?? "").trim() === "Settings")
      .pop();
    if (!entry) return false;
    entry.click();
    return true;
  };

  return {
    refresh: () => renderActive(),
    refreshSection: (id) => {
      if (activeId === id) renderActive();
    },
    open: () => {
      if (document.querySelector(SELECTOR.modal)) {
        inject();
        activate(PANEL.settings);
        return;
      }
      if (!openHostSettings()) {
        report("could not find Antigravity's Settings entry to open");
        return;
      }
      // The dialog mounts asynchronously.
      window.setTimeout(() => {
        inject();
        activate(PANEL.settings);
      }, 400);
    },
    // Hands the dialog back to whichever screen Antigravity had selected.
    close: deactivate,
    isOpen: () => activeId !== undefined,
    destroy: () => {
      document.removeEventListener("click", onClick, true);
      stopWatchingSections();
      stopWatchingRefreshes();
      observer.disconnect();
      for (const entry of [...own, ...extra.values()]) {
        entry.screen?.remove();
        entry.navEntry?.remove();
        entry.screen = undefined;
        entry.navEntry = undefined;
      }
      document.querySelector(SELECTOR.modal)?.removeAttribute(NAV_ACTIVE_MODAL_ATTR);
      document.getElementById(NAV_SUPPRESSION_STYLE_ID)?.remove();
      document.querySelector(`[${GROUP_ATTRIBUTE}]`)?.remove();
      extra.clear();
      activeId = undefined;
    }
  };
}

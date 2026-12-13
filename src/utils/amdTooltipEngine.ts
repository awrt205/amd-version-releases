/**
 * AMD+ Universal Glassmorphic Tooltip Engine (V2.0)
 *
 * - Replaces native WebView2 `title` tooltips with a single frosted-glass portal.
 * - Zero-allocation DOM text extraction (no cloneNode per hover) & cached theme detection.
 * - Full coverage across interactive elements, disabled controls, icon-only buttons,
 *   badges/pills/stat cards, sibling tooltips, associated form labels, and truncated text.
 */

const PORTAL_ID = 'amd-floating-tooltip';
const ARROW_ID = 'amd-floating-tooltip-arrow';
const TEXT_ID = 'amd-floating-tooltip-text';

const COLD_SHOW_DELAY_MS = 160;
const WARM_SHOW_DELAY_MS = 40;
const WARM_WINDOW_MS = 380;
const VIEWPORT_PAD = 10;
const GAP_PX = 10;

const CHART_IGNORE_SELECTOR = [
  '.usage-3d-chart',
  '.super-bar-chart',
  '.codex-usage-trend',
  '.usage-editorial-chart',
  '.xterm-screen',
  'canvas',
].join(', ');

const INTERACTIVE_SELECTOR = [
  '[data-amd-tip]',
  '[data-tooltip]',
  '[data-tip]',
  '[aria-label]',
  '[aria-describedby]',
  'button',
  'a',
  'select',
  'input',
  'textarea',
  'summary',
  'th',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="switch"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="combobox"]',
  '[role="slider"]',
  '[role="link"]',
  'label.switch',
  '.nav-item',
  '.side-nav-more-item',
  '.side-nav-more-sub-item',
  '.side-nav-more-manage',
  '.log-entry-fab',
  '.platform-header-help',
  '.page-top-strip-label',
  '.filter-tab',
  '.stat-card',
  '.status-badge',
  '.badge',
  '.pill',
  '.chip',
  '.tag',
  '.account-tag',
  '.tag-chip',
  '.plan-badge',
  '.codex-plan-badge',
  '.tier-badge',
  '.agui-chip',
  '.agui-status-pill',
  '.fcc-status-pill',
  '.sp-source-badge',
  '.sp-item-cat',
  '.sp-ai-tab',
  '.sp-ai-dot',
  '.sp-ai-count',
  '.sp-cat-pill',
  '.hm-tab',
  '.hm-badge',
  '.jb-stat-pill',
  '.jb-cat-pill',
  '.manual-category-pill',
  '.manual-keyword-chip',
  '.pet-demo-chip',
  '.pet-demo-gender',
  '.mfa-code',
  '.mfa-timer',
  '.mfa-storage-info',
  '.quota-item',
  '.quota-row',
].join(', ');

const DISABLED_CONTROL_SELECTOR =
  'button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"]';

const LUCIDE_ICON_LABELS: Record<string, string> = {
  'refresh-cw': 'Làm mới dữ liệu',
  'rotate-cw': 'Tải lại / Khởi động lại',
  'rotate-ccw': 'Khôi phục mặc định',
  copy: 'Sao chép vào khay nhớ tạm',
  'clipboard-copy': 'Sao chép vào khay nhớ tạm',
  check: 'Đã xác nhận',
  'check-circle-2': 'Trạng thái hợp lệ',
  'trash-2': 'Xóa mục này',
  x: 'Đóng',
  plus: 'Thêm mới',
  pencil: 'Chỉnh sửa',
  edit: 'Chỉnh sửa',
  'edit-2': 'Chỉnh sửa',
  'edit-3': 'Chỉnh sửa',
  eye: 'Hiển thị nội dung',
  'eye-off': 'Ẩn nội dung nhạy cảm',
  search: 'Tìm kiếm',
  download: 'Tải xuống',
  upload: 'Tải lên / Nhập dữ liệu',
  'folder-open': 'Mở thư mục trên máy',
  'external-link': 'Mở liên kết ngoài',
  settings: 'Mở cài đặt',
  'settings-2': 'Tùy chỉnh công cụ',
  'sliders-horizontal': 'Tùy chỉnh bộ lọc / bố cục',
  'help-circle': 'Mở Sổ tay hướng dẫn chi tiết',
  info: 'Xem thông tin chi tiết',
  play: 'Khởi chạy / Kích hoạt',
  square: 'Dừng lại',
  power: 'Bật / Tắt',
  tag: 'Quản lý nhãn (Tag)',
  globe: 'Cấu hình Proxy',
  'globe-2': 'Quản lý Proxy',
  lock: 'Đang khóa',
  unlock: 'Mở khóa',
  'qr-code': 'Hiển thị / Quét mã QR',
  'file-text': 'Xem chi tiết / Nhật ký',
  'chevron-down': 'Mở rộng / Thu gọn',
  'chevron-up': 'Thu gọn',
  'chevron-left': 'Trang trước',
  'chevron-right': 'Trang tiếp theo',
  'arrow-left': 'Quay lại',
  'more-horizontal': 'Mở thêm tùy chọn',
  'more-vertical': 'Mở thêm tùy chọn',
  save: 'Lưu thay đổi',
  'volume-2': 'Nghe thử giọng đọc',
  sparkles: 'Hiệu ứng / Tính năng nâng cao',
  'shield-check': 'Bảo mật & Xác minh',
  'layout-grid': 'Chế độ xem lưới / Thêm nền tảng',
  list: 'Chế độ xem danh sách',
  'panel-left-close': 'Thu gọn thanh điều hướng',
  'panel-left-open': 'Mở rộng thanh điều hướng',
};

let installed = false;

function cleanText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function readDirectReadableText(el: Element): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent;
      if (text) out += text;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const child = node as Element;
    const tag = child.tagName;
    if (tag === 'SVG' || tag === 'svg' || tag === 'STYLE' || tag === 'SCRIPT') return;
    if (
      child.classList.contains('tooltip') ||
      child.classList.contains('mfa-storage-tooltip') ||
      child.getAttribute('role') === 'tooltip' ||
      child.getAttribute('aria-hidden') === 'true'
    ) {
      return;
    }
    if (out && !out.endsWith(' ')) out += ' ';
    for (let i = 0; i < child.childNodes.length; i += 1) {
      walk(child.childNodes[i]);
    }
  };
  for (let i = 0; i < el.childNodes.length; i += 1) {
    walk(el.childNodes[i]);
  }
  return cleanText(out);
}

function harvestAndStripNativeTitles(startNode: Element | null): void {
  let node: Element | null = startNode;
  let depth = 0;
  while (node && node !== document.documentElement && depth < 14) {
    if (node.hasAttribute('title')) {
      const val = cleanText(node.getAttribute('title'));
      node.removeAttribute('title');
      if (val) {
        node.setAttribute('data-amd-tip', val);
      }
    }
    if (node instanceof SVGElement) {
      const svgTitle = node.querySelector('title');
      if (svgTitle) {
        const text = cleanText(svgTitle.textContent);
        if (text && !node.getAttribute('data-amd-tip')) {
          node.setAttribute('data-amd-tip', text);
        }
        svgTitle.remove();
      }
    }
    node = node.parentElement;
    depth += 1;
  }
}

function readHiddenTooltipText(el: Element): string {
  const describedBy = cleanText(el.getAttribute('aria-describedby'));
  if (describedBy) {
    for (const id of describedBy.split(' ')) {
      const ref = document.getElementById(id);
      const refText = cleanText(ref?.textContent);
      if (refText) return refText;
    }
  }
  const child = el.querySelector(':scope > .tooltip, :scope > [role="tooltip"]');
  if (child) {
    const text = cleanText(child.textContent);
    if (text) return text;
  }
  const next = el.nextElementSibling;
  if (next && (next.getAttribute('role') === 'tooltip' || next.classList.contains('mfa-storage-tooltip'))) {
    const text = cleanText(next.textContent);
    if (text) return text;
  }
  return '';
}

function readAssociatedLabelText(el: Element): string {
  const id = el.getAttribute('id');
  if (id) {
    try {
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
      const lbl = document.querySelector(`label[for="${escaped}"]`);
      const text = lbl ? readDirectReadableText(lbl) : '';
      if (text && text.length <= 90) return text;
    } catch {
      // Ignore malformed id
    }
  }
  const parentLabel = el.closest('label');
  if (parentLabel && parentLabel !== el) {
    const text = readDirectReadableText(parentLabel);
    if (text && text.length <= 90) return text;
  }
  return '';
}

function inferIconOnlyLabel(el: Element): string {
  const svg = el.querySelector('svg');
  if (!svg) return '';
  const classAttr = svg.getAttribute('class') || '';
  const match = classAttr.match(/\blucide-([a-z0-9-]+)\b/i);
  if (match && match[1]) {
    const key = match[1].toLowerCase();
    if (LUCIDE_ICON_LABELS[key]) return LUCIDE_ICON_LABELS[key];
  }
  const img = el.querySelector('img[alt]');
  const alt = cleanText(img?.getAttribute('alt'));
  return alt;
}

function isTruncatedTextElement(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.children.length > 4) return false;
  const text = cleanText(el.textContent);
  if (text.length < 4 || text.length > 260) return false;
  const style = getComputedStyle(el);
  if (style.overflow === 'hidden' || style.overflowX === 'hidden' || style.textOverflow === 'ellipsis') {
    if (el.scrollWidth > el.clientWidth + 2) return true;
  }
  if (style.webkitLineClamp && style.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2) {
    return true;
  }
  return false;
}

function isElementDisabled(el: Element): boolean {
  return (
    (el as HTMLButtonElement).disabled === true ||
    el.getAttribute('aria-disabled') === 'true'
  );
}

function inferContextualTooltip(el: Element): string {
  // 1. Explicit migrated title or data attribute
  const explicit =
    cleanText(el.getAttribute('data-amd-tip')) ||
    cleanText(el.getAttribute('data-tooltip')) ||
    cleanText(el.getAttribute('data-tip'));
  if (explicit) {
    if (isElementDisabled(el) && !explicit.includes('tạm khóa') && !explicit.toLowerCase().includes('disabled')) {
      return `${explicit} (Đang tạm khóa)`;
    }
    return explicit;
  }

  // 2. Aria-label / aria-describedby / hidden child or sibling tooltip
  const aria = cleanText(el.getAttribute('aria-label'));
  if (aria) {
    return isElementDisabled(el) && !aria.includes('tạm khóa') ? `${aria} (Đang tạm khóa)` : aria;
  }

  const hiddenTip = readHiddenTooltipText(el);
  if (hiddenTip) return hiddenTip;

  // 3. Toggle Switch vs Selection Checkbox / Radio
  const isToggleSwitch =
    el.matches('label.switch, [role="switch"], .agui-inline-switch, .toggle-switch') ||
    Boolean(
      el instanceof HTMLInputElement &&
        el.type === 'checkbox' &&
        el.closest('label.switch, [role="switch"], .agui-inline-switch, .toggle-switch'),
    );
  if (isToggleSwitch) {
    const input =
      el instanceof HTMLInputElement ? el : el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (input) {
      if (input.disabled) return 'Tùy chọn đang tạm khóa';
      return input.checked ? 'Đang bật — bấm để tắt' : 'Đang tắt — bấm để bật';
    }
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') return 'Đang bật — bấm để tắt';
    if (ariaChecked === 'false') return 'Đang tắt — bấm để bật';
  }

  if (el instanceof HTMLInputElement && el.type === 'checkbox') {
    if (el.disabled) return 'Ô chọn đang tạm khóa';
    const labelText = readAssociatedLabelText(el);
    const lowLabel = labelText.toLowerCase();
    if (lowLabel.includes('chọn tất cả') || lowLabel.includes('select all')) {
      return el.checked ? 'Đã chọn tất cả — bấm để bỏ chọn' : 'Chọn tất cả';
    }
    if (el.closest('.account-card, .account-row, .account-table-row, tr, .card-select, .account-checkbox')) {
      return el.checked ? 'Đã tích chọn — bấm để bỏ chọn' : 'Bấm để tích chọn';
    }
    if (labelText && labelText.length <= 60) {
      return el.checked ? `Đã tích chọn: ${labelText} — bấm để bỏ chọn` : `Tích chọn: ${labelText}`;
    }
    return el.checked ? 'Đã tích chọn — bấm để bỏ chọn' : 'Bấm để tích chọn';
  }

  if (el instanceof HTMLInputElement && el.type === 'radio') {
    if (el.disabled) return 'Lựa chọn đang tạm khóa';
    const labelText = readAssociatedLabelText(el);
    if (labelText && labelText.length <= 60) {
      return el.checked ? `Đang chọn: ${labelText}` : `Chọn: ${labelText}`;
    }
    return el.checked ? 'Đang chọn' : 'Bấm để chọn';
  }

  // 4. Form inputs / textareas / selects / custom dropdown triggers
  if (el.matches('.single-select-dropdown-trigger, .single-filter-btn')) {
    const val = readDirectReadableText(el);
    return val ? `Đang chọn: ${val} — bấm để đổi` : 'Bấm để mở danh sách chọn';
  }
  if (el instanceof HTMLInputElement) {
    if (el.type === 'range') {
      const labelText = readAssociatedLabelText(el);
      return labelText ? `${labelText}: ${el.value}` : `Giá trị hiện tại: ${el.value}`;
    }
    const placeholder = cleanText(el.placeholder);
    const labelText = readAssociatedLabelText(el);
    if (placeholder) return el.disabled ? `${placeholder} (Đang tạm khóa)` : placeholder;
    if (labelText) return el.disabled ? `${labelText} (Đang tạm khóa)` : labelText;
    return el.value ? `Giá trị: ${el.value.slice(0, 80)}` : 'Nhập thông tin tại đây';
  }
  if (el instanceof HTMLTextAreaElement) {
    const placeholder = cleanText(el.placeholder);
    if (placeholder) return placeholder;
    const labelText = readAssociatedLabelText(el);
    return labelText || 'Nhập nội dung tại đây';
  }
  if (el instanceof HTMLSelectElement) {
    const selected = cleanText(el.options[el.selectedIndex]?.textContent);
    const labelText = readAssociatedLabelText(el);
    if (selected) {
      return el.disabled
        ? `${selected} (Đang tạm khóa)`
        : labelText
          ? `${labelText}: ${selected} — bấm để đổi`
          : `Đang chọn: ${selected} — bấm để đổi`;
    }
    return labelText || 'Bấm để mở danh sách chọn';
  }

  // 5. Special semantic badges & page headings
  if (el.matches('.sp-ai-dot')) {
    return el.classList.contains('detected')
      ? 'Đã phát hiện ứng dụng AI này trên máy'
      : 'Chưa phát hiện thư mục ứng dụng này trên máy';
  }
  if (el.matches('.sp-ai-count')) {
    const text = readDirectReadableText(el);
    return text ? `Thống kê cài đặt: ${text} (s = Skill, p = Plugin)` : 'Số lượng Skill & Plugin đã cài';
  }
  if (el.matches('.page-top-strip-label')) {
    const text = readDirectReadableText(el);
    return text ? `Trang hiện tại: ${text} (bấm nút ? bên cạnh để xem Sổ tay hướng dẫn)` : '';
  }

  // 6. Interactive buttons, tabs, links, options, stat cards, table headers, pills
  const text = readDirectReadableText(el);
  const disabled = isElementDisabled(el);

  if (el.matches('button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], a, summary')) {
    if (text && text.length <= 130) {
      return disabled ? `${text} (Đang tạm khóa)` : text;
    }
    const iconLabel = inferIconOnlyLabel(el);
    if (iconLabel) {
      return disabled ? `${iconLabel} (Đang tạm khóa)` : iconLabel;
    }
    return disabled ? 'Chức năng đang tạm khóa' : '';
  }

  if (
    el.matches(
      '.stat-card, .status-badge, .badge, .pill, .chip, .tag, .account-tag, .tag-chip, .plan-badge, .codex-plan-badge, .tier-badge, .agui-status-pill, .fcc-status-pill, .agui-chip, .sp-source-badge, .sp-item-cat, .hm-badge, .jb-stat-pill, .pet-demo-gender, .quota-item, .quota-row, .mfa-code, .mfa-timer, th',
    )
  ) {
    if (text && text.length <= 150) {
      if (el.matches('.mfa-code')) return `Mã 2FA: ${text} — bấm để sao chép`;
      return text;
    }
  }

  // 7. Truncated text anywhere in UI
  if (isTruncatedTextElement(el)) {
    return cleanText(el.textContent);
  }

  return '';
}

function findDisabledControlUnderPointer(container: Element, clientX: number, clientY: number): Element | null {
  const disabledNodes = container.querySelectorAll(DISABLED_CONTROL_SELECTOR);
  if (disabledNodes.length === 0) return null;
  for (let i = 0; i < disabledNodes.length && i < 24; i += 1) {
    const node = disabledNodes[i];
    const rect = node.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    ) {
      return node;
    }
  }
  return null;
}

function findTooltipTarget(rawTarget: EventTarget | null): { target: Element; text: string } | null {
  if (!(rawTarget instanceof Element)) return null;
  if (rawTarget.closest(`#${PORTAL_ID}`) || rawTarget.closest(CHART_IGNORE_SELECTOR)) {
    return null;
  }

  harvestAndStripNativeTitles(rawTarget);

  // Fast DOM-only walk (zero getComputedStyle / layout reflow on fast pointerover)
  let cur: Element | null = rawTarget;
  let depth = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && depth < 12) {
    if (cur.matches(INTERACTIVE_SELECTOR)) {
      const text = inferContextualTooltip(cur);
      if (text) {
        return { target: cur, text };
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }

  return null;
}

export function installAmdTooltipEngine(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  installed = true;

  // Sweep any initial native titles in body once
  if (document.body) {
    document.body.querySelectorAll('[title]').forEach((el) => {
      const val = cleanText(el.getAttribute('title'));
      el.removeAttribute('title');
      if (val && !el.getAttribute('data-amd-tip')) {
        el.setAttribute('data-amd-tip', val);
      }
    });
  }

  // Cache theme with a lightweight attribute-only observer on <html>
  let cachedDarkTheme = true;
  const computeDarkTheme = (): boolean => {
    const root = document.documentElement;
    const themeAttr = (
      root.getAttribute('data-theme') ||
      document.body?.getAttribute('data-theme') ||
      ''
    ).toLowerCase();
    if (themeAttr.includes('light')) return false;
    if (themeAttr.includes('dark')) return true;
    if (root.classList.contains('light')) return false;
    if (root.classList.contains('dark')) return true;
    return true;
  };
  cachedDarkTheme = computeDarkTheme();
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    const themeObserver = new MutationObserver(() => {
      cachedDarkTheme = computeDarkTheme();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
  }

  let portal: HTMLDivElement | null = null;
  let textEl: HTMLSpanElement | null = null;
  let arrowEl: HTMLSpanElement | null = null;

  let activeTarget: Element | null = null;
  let activeText = '';
  let showTimer: number | null = null;
  let lastHiddenAt = 0;
  let isVisible = false;
  let disabledCheckRaf: number | null = null;
  let lastPointerX = -1;
  let lastPointerY = -1;
  let visibleWatchdogId: number | null = null;

  const stopWatchdog = () => {
    if (visibleWatchdogId !== null) {
      window.clearInterval(visibleWatchdogId);
      visibleWatchdogId = null;
    }
  };

  const ensureWatchdog = () => {
    if (visibleWatchdogId !== null) return;
    visibleWatchdogId = window.setInterval(() => {
      if (!isVisible || !activeTarget) {
        stopWatchdog();
        return;
      }
      if (!activeTarget.isConnected) {
        hide();
        return;
      }
      const rect = activeTarget.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        hide();
        return;
      }
      if (activeTarget instanceof HTMLElement) {
        const style = getComputedStyle(activeTarget);
        if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
          hide();
          return;
        }
      }
      if (lastPointerX >= 0 && lastPointerY >= 0) {
        if (
          lastPointerX < rect.left - 3 ||
          lastPointerX > rect.right + 3 ||
          lastPointerY < rect.top - 3 ||
          lastPointerY > rect.bottom + 3
        ) {
          hide();
          return;
        }
        const under = document.elementFromPoint(lastPointerX, lastPointerY);
        if (
          under &&
          !isElementDisabled(activeTarget) &&
          !activeTarget.contains(under) &&
          !under.contains(activeTarget)
        ) {
          hide();
        }
      }
    }, 250);
  };

  const ensurePortal = (): HTMLDivElement => {
    if (portal && portal.isConnected) return portal;
    portal = document.createElement('div');
    portal.id = PORTAL_ID;
    portal.className = 'amd-floating-tooltip';
    portal.setAttribute('role', 'presentation');
    portal.setAttribute('aria-hidden', 'true');

    textEl = document.createElement('span');
    textEl.id = TEXT_ID;
    textEl.className = 'amd-floating-tooltip__text';

    arrowEl = document.createElement('span');
    arrowEl.id = ARROW_ID;
    arrowEl.className = 'amd-floating-tooltip__arrow';

    portal.append(textEl, arrowEl);
    document.body.appendChild(portal);
    return portal;
  };

  let hoverFallbackTimer: number | null = null;
  const clearHoverFallback = () => {
    if (hoverFallbackTimer !== null) {
      window.clearTimeout(hoverFallbackTimer);
      hoverFallbackTimer = null;
    }
  };

  const scheduleDelayedFallbackCheck = (rawTarget: Element, clientX: number, clientY: number) => {
    clearHoverFallback();
    hoverFallbackTimer = window.setTimeout(() => {
      hoverFallbackTimer = null;
      if (activeTarget || !rawTarget.isConnected) return;
      if (rawTarget.closest(`#${PORTAL_ID}`) || rawTarget.closest(CHART_IGNORE_SELECTOR)) return;
      if (isTruncatedTextElement(rawTarget)) {
        const full = cleanText(rawTarget.textContent);
        if (full) {
          activeTarget = rawTarget;
          activeText = full;
          positionAndShow(rawTarget, full);
          return;
        }
      }
      const disabledChild = findDisabledControlUnderPointer(rawTarget, clientX, clientY);
      if (disabledChild) {
        harvestAndStripNativeTitles(disabledChild);
        const text = inferContextualTooltip(disabledChild);
        if (text) {
          activeTarget = disabledChild;
          activeText = text;
          positionAndShow(disabledChild, text);
        }
      }
    }, COLD_SHOW_DELAY_MS);
  };

  const clearTimer = () => {
    clearHoverFallback();
    if (showTimer !== null) {
      window.clearTimeout(showTimer);
      showTimer = null;
    }
  };

  const hide = () => {
    clearTimer();
    stopWatchdog();
    activeTarget = null;
    activeText = '';
    if (portal && isVisible) {
      portal.classList.remove('is-visible');
      isVisible = false;
      lastHiddenAt = performance.now();
    }
  };

  const positionAndShow = (target: Element, text: string) => {
    if (!target.isConnected) {
      hide();
      return;
    }
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      hide();
      return;
    }

    const box = ensurePortal();
    if (!textEl || !arrowEl) return;

    box.dataset.theme = cachedDarkTheme ? 'dark' : 'light';
    textEl.textContent = text;

    box.style.left = '-9999px';
    box.style.top = '-9999px';
    box.classList.add('is-measuring');
    const tipRect = box.getBoundingClientRect();
    box.classList.remove('is-measuring');

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const inLeftRail = Boolean(target.closest('.side-nav, .sidebar, nav.side-nav'));

    let placement: 'top' | 'bottom' | 'right' | 'left' = inLeftRail ? 'right' : 'top';
    let x = 0;
    let y = 0;

    if (placement === 'right') {
      x = rect.right + GAP_PX;
      y = rect.top + rect.height / 2 - tipRect.height / 2;
      if (x + tipRect.width > vw - VIEWPORT_PAD) {
        placement = 'left';
      }
    }

    if (placement === 'left') {
      x = rect.left - tipRect.width - GAP_PX;
      y = rect.top + rect.height / 2 - tipRect.height / 2;
      if (x < VIEWPORT_PAD) {
        placement = 'top';
      }
    }

    if (placement === 'top') {
      x = rect.left + rect.width / 2 - tipRect.width / 2;
      y = rect.top - tipRect.height - GAP_PX;
      if (y < VIEWPORT_PAD) {
        placement = 'bottom';
      }
    }

    if (placement === 'bottom') {
      x = rect.left + rect.width / 2 - tipRect.width / 2;
      y = rect.bottom + GAP_PX;
      if (y + tipRect.height > vh - VIEWPORT_PAD && rect.top - tipRect.height - GAP_PX >= VIEWPORT_PAD) {
        placement = 'top';
        y = rect.top - tipRect.height - GAP_PX;
      }
    }

    const clampedX = Math.max(VIEWPORT_PAD, Math.min(vw - tipRect.width - VIEWPORT_PAD, x));
    const clampedY = Math.max(VIEWPORT_PAD, Math.min(vh - tipRect.height - VIEWPORT_PAD, y));

    box.dataset.placement = placement;
    box.style.left = `${Math.round(clampedX)}px`;
    box.style.top = `${Math.round(clampedY)}px`;

    if (placement === 'top' || placement === 'bottom') {
      const targetCx = rect.left + rect.width / 2;
      const arrowX = Math.max(12, Math.min(tipRect.width - 12, targetCx - clampedX));
      arrowEl.style.left = `${Math.round(arrowX)}px`;
      arrowEl.style.top = '';
    } else {
      const targetCy = rect.top + rect.height / 2;
      const arrowY = Math.max(10, Math.min(tipRect.height - 10, targetCy - clampedY));
      arrowEl.style.top = `${Math.round(arrowY)}px`;
      arrowEl.style.left = '';
    }

    box.classList.add('is-visible');
    isVisible = true;
    ensureWatchdog();
  };

  const armTooltip = (resolved: { target: Element; text: string }) => {
    if (resolved.target === activeTarget && resolved.text === activeText && isVisible) {
      return;
    }
    activeTarget = resolved.target;
    activeText = resolved.text;
    clearTimer();

    const isWarm = isVisible || performance.now() - lastHiddenAt < WARM_WINDOW_MS;
    const delay = isWarm ? WARM_SHOW_DELAY_MS : COLD_SHOW_DELAY_MS;
    showTimer = window.setTimeout(() => {
      showTimer = null;
      if (activeTarget === resolved.target) {
        const freshText = inferContextualTooltip(resolved.target) || resolved.text;
        activeText = freshText;
        positionAndShow(resolved.target, freshText);
      }
    }, delay);
  };

  const handleEnter = (event: PointerEvent) => {
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    clearHoverFallback();
    const resolved = findTooltipTarget(event.target);
    if (!resolved) {
      if (activeTarget) hide();
      if (event.target instanceof Element) {
        scheduleDelayedFallbackCheck(event.target, event.clientX, event.clientY);
      }
      return;
    }
    armTooltip(resolved);
  };

  // Early title harvest on mouseover so WebView2 never shows a lingering native tooltip on long hover
  const handleMouseOver = (event: MouseEvent) => {
    if (event.target instanceof Element) {
      harvestAndStripNativeTitles(event.target);
    }
  };

  // Lightweight pointermove: zero querySelectorAll / zero forced layout while sweeping mouse fast
  const handlePointerMove = (event: PointerEvent) => {
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (!activeTarget) {
      if (event.target instanceof Element) {
        scheduleDelayedFallbackCheck(event.target, event.clientX, event.clientY);
      }
      return;
    }
    if (disabledCheckRaf !== null) return;
    const clientX = event.clientX;
    const clientY = event.clientY;
    disabledCheckRaf = window.requestAnimationFrame(() => {
      disabledCheckRaf = null;
      if (!activeTarget) return;
      if (!activeTarget.isConnected) {
        hide();
        return;
      }
      const rect = activeTarget.getBoundingClientRect();
      if (
        (rect.width === 0 && rect.height === 0) ||
        clientX < rect.left - 3 ||
        clientX > rect.right + 3 ||
        clientY < rect.top - 3 ||
        clientY > rect.bottom + 3
      ) {
        hide();
      }
    });
  };

  const handleLeave = (event: PointerEvent) => {
    if (!activeTarget) return;
    const related = event.relatedTarget as Node | null;
    if (related && activeTarget.contains(related)) return;
    // Always hide when leaving activeTarget; handleEnter will seamlessly re-open in WARM_WINDOW_MS if moving to another target
    hide();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) hide();
  };

  document.addEventListener('pointerover', handleEnter, true);
  document.addEventListener('mouseover', handleMouseOver, true);
  document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
  document.addEventListener('pointerout', handleLeave, true);
  document.documentElement?.addEventListener('pointerleave', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('click', hide, true);
  document.addEventListener('contextmenu', hide, true);
  document.addEventListener('dragstart', hide, true);
  document.addEventListener('focusout', hide, true);
  document.addEventListener('scroll', hide, { capture: true, passive: true });
  document.addEventListener('wheel', hide, { capture: true, passive: true });
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('blur', hide);
  window.addEventListener('pagehide', hide);
  window.addEventListener('resize', hide);
  window.addEventListener('hashchange', hide);
  window.addEventListener('popstate', hide);
  window.addEventListener('app-request-navigate', hide);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') hide();
    },
    true,
  );
}

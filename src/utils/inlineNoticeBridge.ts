/**
 * Cầu nối "khung thông báo trong trang/popup → toast góc phải".
 *
 * Mọi khung thông báo (lỗi/thành công/cảnh báo) do các trang & popup render inline sẽ được:
 *   1. đọc nội dung và bắn toast tương ứng (gộp trùng, chống spam ở ToastStore);
 *   2. ẩn khỏi bố cục bằng lớp `app-toastified`.
 * Khung trạng thái "Đang …" (loading) được chuyển thành popup thanh tiến trình, tự ẩn khi khung biến mất.
 *
 * Hiệu năng (tránh đơ UI):
 * - KHÔNG quét lại toàn DOM theo từng mutation: chỉ xét các nút vừa thêm, hoặc chính phần tử vừa đổi
 *   (và khung thông báo cha gần nhất). Portal của tooltip/dropdown thêm vào `body` không kéo theo quét cả trang.
 * - Gom mutation theo microtask, giới hạn số phần tử mỗi lượt; phần dư xử lý lúc rảnh.
 * - Quét toàn trang đúng một lần, sau khi React đã mount.
 * - Bỏ qua phần tử không hiển thị (vd khối lỗi khởi động đang `hidden` trong index.html).
 * Khung có nút thao tác thực sự (Thử lại, Khôi phục…) được giữ nguyên. Đặt `data-keep-inline` để giữ tại chỗ.
 */
import { progress } from '../stores/useProgressStore';
import type { ToastKind } from '../stores/useToastStore';
import { toast } from './toast';

const HIDDEN_CLASS = 'app-toastified';
const EXCLUDED_ROOTS = [
  '#app-boot-splash',
  '.app-toast-region',
  '.app-progress-overlay',
  '.app-dialog-overlay',
  '.silent-update-toast',
  '[data-keep-inline]',
].join(', ');

/** Khung thông báo rõ ràng. */
const EXPLICIT_SELECTOR = ['.add-status', '.add-feedback', '[role="alert"]', '.agui-banner', '.ce2-notice'].join(',');
/** Bộ chọn dùng khi quét cây con của nút vừa thêm. */
const SCAN_SELECTOR = `${EXPLICIT_SELECTOR}, [class*="-error"], [class*="-notice"], [class*="-alert"], [class*="-feedback"]`;

/** Token lớp CSS mang nghĩa khung thông báo (vd `codex-proxy-page-error`, `config-error-message`). */
const NOTICE_TOKEN_RE = /^(?!has-|is-|with-|no-|show-)[a-z0-9-]*-(error|errors|notice|alert|feedback)(-banner|-message|-box|-text)?$/;
const NOTICE_TOKEN_EXCLUDE_RE = /(field-error-hint|error-icon|error-count|alert-icon|notice-icon|-alerts?-(list|panel|section|settings)|error-boundary)/;
const TEXT_TAGS = new Set(['DIV', 'P', 'SPAN', 'SECTION', 'STRONG', 'SMALL', 'LI']);
/** Khung loading chỉ nhận ở các khung thông báo nhỏ, không nhận vùng lớn có aria-busy. */
const LOADING_CAPABLE_SELECTOR = '.add-status, .add-feedback, .agui-banner, .ce2-notice';

const MAX_PER_BATCH = 300;
const SLOW_BATCH_MS = 8;
/** Cầu dao an toàn: quá nhiều lượt trong 1 giây → tạm ngắt theo dõi để không bao giờ treo app. */
const BREAKER_MAX_BATCHES_PER_SEC = 120;
const BREAKER_COOLDOWN_MS = 3000;

/** Thay đổi `class` chỉ khác nhau ở lớp ẩn của cầu nối → do chính cầu nối gây ra, bỏ qua. */
function isOwnClassMutation(mutation: MutationRecord): boolean {
  if (mutation.type !== 'attributes' || mutation.attributeName !== 'class') return false;
  const target = mutation.target as Element;
  const strip = (value: string | null) => (value ?? '')
    .split(/\s+/)
    .filter((token) => token && token !== HIDDEN_CLASS)
    .sort()
    .join(' ');
  return strip(mutation.oldValue) === strip(target.getAttribute('class'));
}

const lastText = new WeakMap<Element, string>();
const loadingKeys = new WeakMap<Element, string>();
const trackedLoading = new Set<Element>();
let nextLoadingId = 1;

function hasNoticeToken(el: Element): boolean {
  for (const token of Array.from(el.classList)) {
    if (NOTICE_TOKEN_RE.test(token) && !NOTICE_TOKEN_EXCLUDE_RE.test(token)) return true;
  }
  return false;
}

function isCandidate(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest(EXCLUDED_ROOTS)) return false;
  if (el.matches(EXPLICIT_SELECTOR)) return true;
  return TEXT_TAGS.has(el.tagName) && hasNoticeToken(el);
}

/** Phần tử đang thực sự hiển thị (bỏ qua chính lớp ẩn do cầu nối gắn). */
function isRendered(el: HTMLElement): boolean {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  const parent = el.parentElement;
  if (!parent) return false;
  const checker = (parent as HTMLElement & { checkVisibility?: (opts?: object) => boolean }).checkVisibility;
  if (typeof checker === 'function') {
    return checker.call(parent, { checkOpacity: false, checkVisibilityCSS: true });
  }
  return parent.getClientRects().length > 0;
}

function isCloseControl(control: Element): boolean {
  const label = `${control.getAttribute('aria-label') ?? ''} ${control.getAttribute('title') ?? ''} ${control.getAttribute('class') ?? ''}`.toLowerCase();
  return /close|đóng|dismiss|clear|×/.test(label) || control.textContent?.trim() === '×';
}

/** Khung chứa nút thao tác thật (không phải nút đóng) → giữ inline để không mất chức năng. */
function hasRealAction(el: Element): boolean {
  const controls = el.querySelectorAll('button, a[href], input, select, textarea, [role="button"]');
  for (const control of Array.from(controls)) {
    if (!isCloseControl(control)) return true;
  }
  return false;
}

function classifyKind(el: Element): ToastKind | 'loading' {
  const cls = (el.getAttribute('class') ?? '').toLowerCase();
  if (el.matches(LOADING_CAPABLE_SELECTOR) && /(^|[\s-])loading(\s|$)/.test(cls)) return 'loading';
  if (/(^|[\s-])(success|ok|done)(\s|$)/.test(cls)) return 'success';
  if (/(^|[\s-])(warning|warn)(\s|$)/.test(cls)) return 'warning';
  if (/(^|[\s-])(error|danger|failed|alert)(\s|$)/.test(cls) || el.getAttribute('role') === 'alert') return 'error';
  if (/(^|[\s-])(info|notice|status)(\s|$)/.test(cls)) return 'info';
  return el.getAttribute('role') === 'status' ? 'info' : 'error';
}

/** Ghép chữ trong phần tử, chèn khoảng trắng giữa các khối con để không dính chữ ("thất bạiCannot…"). */
function readText(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.tagName === 'SVG' || node.tagName === 'svg' || node.tagName === 'BUTTON') return;
    parts.push(' ');
    node.childNodes.forEach(walk);
    parts.push(' ');
  };
  el.childNodes.forEach(walk);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/** Tiêu đề in đậm đứng đầu khung (vd <strong>Thao tác thất bại</strong><div>lý do</div>) → tiêu đề toast. */
function splitTitle(el: Element, text: string): { title?: string; message: string } {
  const first = el.firstElementChild;
  if (!first || !/^(STRONG|B|H[1-6]|DT)$/.test(first.tagName)) return { message: text };
  const title = (first.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!title || title.length > 80 || !text.startsWith(title)) return { message: text };
  const rest = text.slice(title.length).replace(/^[\s·:\-–—]+/, '').trim();
  return rest ? { title, message: rest } : { message: text };
}

/** Dòng chờ tải đơn thuần ("Đang tải…", "Loading…") không phải thông báo → giữ tại chỗ, không bắn toast. */
const PLACEHOLDER_RE = /^(đang\s[\p{L}\s]{1,30}|loading|processing|please wait|vui lòng chờ)(\.{1,3}|…)?$/iu;

function stopLoading(el: Element) {
  const key = loadingKeys.get(el);
  if (key) progress.hide(key);
  loadingKeys.delete(el);
  trackedLoading.delete(el);
}

function processElement(el: Element) {
  if (!isCandidate(el)) return;
  const html = el as HTMLElement;
  // Khung lồng trong một khung thông báo khác: để cấp cha xử lý.
  const outer = html.parentElement?.closest(EXPLICIT_SELECTOR);
  if (outer && !outer.closest(EXCLUDED_ROOTS) && !hasRealAction(outer)) return;
  if (hasRealAction(html)) {
    // Chỉ gỡ khi thật sự có lớp: classList.remove() luôn ghi lại thuộc tính class và sinh mutation,
    // gọi vô điều kiện sẽ tạo vòng lặp vô hạn với MutationObserver (gây treo app).
    if (html.classList.contains(HIDDEN_CLASS)) html.classList.remove(HIDDEN_CLASS);
    return;
  }
  const text = readText(html);
  if (!text || !isRendered(html)) {
    stopLoading(html);
    if (!text) lastText.delete(html);
    return;
  }
  const kind = classifyKind(html);
  const hide = () => {
    if (!html.classList.contains(HIDDEN_CLASS)) html.classList.add(HIDDEN_CLASS);
  };
  if (kind === 'loading') {
    hide();
    let key = loadingKeys.get(html);
    if (!key) {
      key = `inline-loading-${nextLoadingId++}`;
      loadingKeys.set(html, key);
    }
    trackedLoading.add(html);
    progress.show(key, text);
    lastText.set(html, `loading|${text}`);
    return;
  }
  if (loadingKeys.has(html)) stopLoading(html);
  if (kind !== 'error' && PLACEHOLDER_RE.test(text)) {
    // Không phải thông báo: trả lại hiển thị tại chỗ.
    if (html.classList.contains(HIDDEN_CLASS)) html.classList.remove(HIDDEN_CLASS);
    lastText.delete(html);
    return;
  }
  hide();
  const signature = `${kind}|${text}`;
  if (lastText.get(html) === signature) return;
  lastText.set(html, signature);
  const { title, message } = splitTitle(html, text);
  toast.show(kind, message, title ? { title } : undefined);
}

/** Xử lý một nút vừa thêm: chính nó + các khung thông báo bên trong. */
function processAdded(el: Element, budget: { left: number }) {
  if (el.closest(EXCLUDED_ROOTS)) return;
  processElement(el);
  budget.left -= 1;
  if (el.childElementCount === 0) return;
  const found = el.querySelectorAll(SCAN_SELECTOR);
  for (const child of Array.from(found)) {
    if (budget.left <= 0) {
      deferred.add(child);
      continue;
    }
    processElement(child);
    budget.left -= 1;
  }
}

function pruneLoading() {
  for (const el of Array.from(trackedLoading)) {
    if (!el.isConnected || classifyKind(el) !== 'loading' || !readText(el)) stopLoading(el);
  }
}

const deferred = new Set<Element>();
let idleScheduled = false;

function scheduleDeferred() {
  if (idleScheduled || deferred.size === 0) return;
  idleScheduled = true;
  const run = () => {
    idleScheduled = false;
    const batch = Array.from(deferred).slice(0, MAX_PER_BATCH);
    for (const el of batch) {
      deferred.delete(el);
      if (el.isConnected) processElement(el);
    }
    scheduleDeferred();
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') ric(run, { timeout: 500 });
  else window.setTimeout(run, 50);
}

let installed = false;

export function installInlineNoticeBridge(): void {
  if (installed || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  installed = true;

  let windowStart = 0;
  let batchesInWindow = 0;
  let paused = false;

  const observer = new MutationObserver((mutations) => {
    if (paused) return;
    const now = performance.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      batchesInWindow = 0;
    }
    batchesInWindow += 1;
    if (batchesInWindow > BREAKER_MAX_BATCHES_PER_SEC) {
      // Có thứ gì đó đổi DOM liên tục → tạm ngắt để giao diện luôn phản hồi, rồi theo dõi lại.
      paused = true;
      observer.disconnect();
      console.warn('[inlineNoticeBridge] tạm ngắt do DOM thay đổi dồn dập');
      window.setTimeout(() => {
        paused = false;
        batchesInWindow = 0;
        windowStart = performance.now();
        start();
      }, BREAKER_COOLDOWN_MS);
      return;
    }
    const started = now;
    const budget = { left: MAX_PER_BATCH };
    const added = new Set<Element>();
    const changed = new Set<Element>();
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        mutation.addedNodes.forEach((node) => {
          if (node instanceof Element) added.add(node);
          else if (node.parentElement) changed.add(node.parentElement);
        });
        // Nội dung một khung thông báo đổi (thêm/bớt nút con) → xử lý lại riêng khung đó.
        if (mutation.target instanceof Element && mutation.target !== document.body) changed.add(mutation.target);
      } else if (mutation.type === 'characterData') {
        if (mutation.target.parentElement) changed.add(mutation.target.parentElement);
      } else if (isOwnClassMutation(mutation)) {
        continue;
      } else if (mutation.target instanceof Element) {
        // Một vùng vừa được hiện lại (bỏ `hidden`) → xét các khung thông báo bên trong nó.
        if (mutation.attributeName === 'hidden' && !mutation.target.hasAttribute('hidden')) added.add(mutation.target);
        else changed.add(mutation.target);
      }
    }
    for (const el of added) {
      if (budget.left <= 0) {
        deferred.add(el);
        continue;
      }
      if (el.isConnected) processAdded(el, budget);
    }
    for (const el of changed) {
      if (budget.left <= 0) break;
      if (!el.isConnected) continue;
      // Chỉ chính phần tử hoặc khung thông báo cha gần nhất — không quét cây con.
      const host = el.matches(EXPLICIT_SELECTOR) ? el : el.closest(EXPLICIT_SELECTOR);
      if (host) processElement(host);
      else if (hasNoticeToken(el)) processElement(el);
      budget.left -= 1;
    }
    if (trackedLoading.size) pruneLoading();
    scheduleDeferred();
    if (import.meta.env.DEV) {
      const spent = performance.now() - started;
      if (spent > SLOW_BATCH_MS) console.warn(`[inlineNoticeBridge] lượt xử lý chậm: ${spent.toFixed(1)}ms (${mutations.length} mutation)`);
    }
  });

  const start = () => {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['class', 'hidden'],
    });
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

/** Quét toàn trang một lần (gọi sau khi React đã mount) để bắt các khung có sẵn. */
export function scanInlineNoticesOnce(): void {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('root');
  if (!root) return;
  root.querySelectorAll(SCAN_SELECTOR).forEach((el) => deferred.add(el));
  scheduleDeferred();
}

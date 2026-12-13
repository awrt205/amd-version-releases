/**
 * Tắt danh sách gợi ý tự nhập (autocomplete/autofill) của WebView cho mọi ô nhập trong app.
 *
 * Không dùng MutationObserver quét toàn DOM: chỉ gắn thuộc tính ngay khi người dùng chạm/focus
 * vào ô nhập (pointerdown/focusin ở pha capture), trước khi WebView kịp hiện gợi ý.
 * Ô nào muốn giữ gợi ý có thể đặt `data-allow-autocomplete`.
 */
const TEXT_LIKE_TYPES = new Set([
  '', 'text', 'search', 'email', 'url', 'tel', 'number', 'password',
]);

function applyNoAutocomplete(target: EventTarget | null): void {
  if (target instanceof HTMLTextAreaElement) {
    if (target.hasAttribute('data-allow-autocomplete')) return;
    if (target.getAttribute('autocomplete') !== 'off') target.setAttribute('autocomplete', 'off');
    return;
  }
  if (!(target instanceof HTMLInputElement)) return;
  if (target.hasAttribute('data-allow-autocomplete')) return;
  if (!TEXT_LIKE_TYPES.has(target.type)) return;
  // Chromium bỏ qua "off" cho ô mật khẩu; "new-password" tắt cả gợi ý mật khẩu đã lưu.
  const desired = target.type === 'password' ? 'new-password' : 'off';
  if (target.getAttribute('autocomplete') !== desired) target.setAttribute('autocomplete', desired);
  if (!target.hasAttribute('autocorrect')) target.setAttribute('autocorrect', 'off');
  if (!target.hasAttribute('autocapitalize')) target.setAttribute('autocapitalize', 'off');
}

let installed = false;

export function installDisableInputAutofill(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const handler = (event: Event) => applyNoAutocomplete(event.target);
  document.addEventListener('pointerdown', handler, true);
  document.addEventListener('focusin', handler, true);
  // Ô đang có sẵn lúc khởi động (một lần, không theo dõi liên tục).
  document.querySelectorAll('input, textarea').forEach((el) => applyNoAutocomplete(el));
}

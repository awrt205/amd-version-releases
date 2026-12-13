/**
 * Detects account lists that come back from the backend unchanged, so stores can keep
 * the previous array reference. Keeping the reference stops large pages from re-rendering
 * on every periodic refresh and skips rewriting the display cache when nothing changed.
 * Both sides are serialized fresh on every call, so in-place edits elsewhere are never
 * hidden behind a stale signature.
 */
function signatureOf(list: readonly unknown[]): string | null {
  try {
    return JSON.stringify(list);
  } catch {
    return null;
  }
}

/** True when `next` holds exactly the same data as `prev` (deep, order-sensitive). */
export function isSameListContent(prev: readonly unknown[], next: readonly unknown[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  const prevSignature = signatureOf(prev);
  if (prevSignature === null) return false;
  const nextSignature = signatureOf(next);
  return nextSignature !== null && nextSignature === prevSignature;
}

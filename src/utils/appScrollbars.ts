/**
 * Lightweight zero-JS-layout-thrashing scrollbar initializer.
 *
 * Uses native Chromium/WebView2 thin CSS scrollbars (defined in `src/styles/scrollbars.css`)
 * instead of document-wide `MutationObserver` + `querySelectorAll('*')` + `elementsFromPoint()`
 * hit-testing on every pointer move, completely eliminating hover/scroll frame drops.
 */
export function installAppScrollbars(doc: Document = document): () => void {
  const root = doc.documentElement;
  if (root) {
    root.dataset.nativeScrollbars = 'true';
  }
  return () => {
    if (root) {
      delete root.dataset.nativeScrollbars;
    }
  };
}

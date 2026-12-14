import type { RefObject } from 'react';

function findScroller(origin: HTMLElement | null): HTMLElement | null {
  const scoped = origin?.closest<HTMLElement>('[data-app-scroll]');
  if (scoped) return scoped;
  return document.querySelector<HTMLElement>('[data-app-scroll]');
}

/**
 * App scrolling happens inside [data-app-scroll] (body itself is overflow:hidden).
 * Resetting window.scrollY alone leaves long wizard steps opening halfway down.
 * Uses scrollTop directly so it works identically in Chromium/Electron and jsdom.
 */
export function resetAppScroll(origin?: HTMLElement | null): void {
  const scroller = findScroller(origin ?? null);
  if (scroller) {
    scroller.scrollTop = 0;
    scroller.scrollLeft = 0;
  }
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
}

/** Opens any collapsed <details> ancestors so a hidden invalid control can be measured and focused. */
export function openAncestorDisclosures(element: Element | null): void {
  let node = element?.parentElement ?? null;
  while (node) {
    if (node instanceof HTMLDetailsElement && !node.open) node.open = true;
    node = node.parentElement;
  }
}

/** After React commits field/global errors, bring the first invalid control or alert into view. */
export function revealValidationIssue(rootRef: RefObject<HTMLElement | null>): void {
  const run = () => {
    const root = rootRef.current;
    if (!root) return;
    const scope = root.querySelector('main') ?? root;
    const target =
      scope.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      scope.querySelector<HTMLElement>('[role="alert"]');
    if (!target) return;
    openAncestorDisclosures(target);
    const scroller = findScroller(root);
    if (scroller) {
      const scrollerRect = scroller.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const outside =
        targetRect.top < scrollerRect.top + 56 ||
        targetRect.bottom > scrollerRect.bottom - 72 ||
        targetRect.height === 0;
      if (outside) {
        const top = scroller.scrollTop + targetRect.top - scrollerRect.top - 88;
        scroller.scrollTop = Math.max(0, top);
      }
    }
    if (target.matches('input, select, textarea')) {
      target.focus({ preventScroll: true });
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 0);
}

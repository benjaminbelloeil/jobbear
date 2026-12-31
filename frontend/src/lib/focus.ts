/**
 * After a click that took its own button off the page, the focus is on nothing and a keyboard
 * starts again at the top. This puts it on what came instead. Someone who has moved on meanwhile
 * is left alone.
 */
export function focusIfLost(target: () => HTMLElement | null | undefined): void {
  // On the next frame: React has drawn what came instead by then.
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) target()?.focus({ preventScroll: true })
  })
}

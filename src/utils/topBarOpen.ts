/**
 * Whether the page being drawn was opened by a tab of the TV top bar that
 * still has the focus.
 *
 * A tab opens its page while the focus rests on it. A page that asks for the
 * focus as it is drawn (the Home banner) took it from the tab: the banner's
 * sound came on with nothing on screen showing where the focus was, and LEFT
 * and RIGHT changed the banner's slide where the viewer was moving along the
 * tabs. The tab says here that it opened the page; the top bar takes that back
 * as soon as the focus moves within it or leaves it; the banner reads it once,
 * as it mounts, and does not ask for the focus when it is set.
 */
let openedByTopBar = false;

/** A top bar tab is about to open its page. */
export function markPageOpenedByTopBar(): void {
  openedByTopBar = true;
}

/** The focus moved off the tab that opened the page. */
export function clearPageOpenedByTopBar(): void {
  openedByTopBar = false;
}

export function wasPageOpenedByTopBar(): boolean {
  return openedByTopBar;
}

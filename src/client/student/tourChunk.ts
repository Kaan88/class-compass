/**
 * Loads the child's tour (D-359), and really loads it again after a failure: the browser asks again for a
 * module that did not come, but Vite asks only once for a stylesheet, so a second try would show the note
 * without its style. A stylesheet that did not come is put in again first.
 */
export type TourView = typeof import('./StudentTour.tsx').default;

let failed = false;

/** A stylesheet that did not come: none, an empty one (Chromium) or one that cannot be read. */
function lost(link: HTMLLinkElement): boolean {
  try {
    return !link.sheet?.cssRules.length;
  } catch {
    return true;
  }
}
const lostStyles = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter(lost);
const loadStyle = (old: HTMLLinkElement) =>
  new Promise<unknown>((done, fail) => {
    const link = old.cloneNode() as HTMLLinkElement;
    link.onload = done;
    link.onerror = fail;
    old.replaceWith(link);
  });

export async function importTour(): Promise<TourView> {
  try {
    if (failed) await Promise.all(lostStyles().map(loadStyle));
    return (await import('./StudentTour.tsx')).default;
  } catch (e) {
    failed = true;
    throw e;
  }
}

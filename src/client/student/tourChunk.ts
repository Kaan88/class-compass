/**
 * Loads the child's tour (D-359), and really loads it again after a failure: the browser asks again for a
 * module that did not come, but Vite asks only once for a stylesheet, so a second try would show the note
 * without its style. A stylesheet that did not come is put in again first.
 */
export type TourView = typeof import('./StudentTour.tsx').default;

let failed = false;

const lostStyles = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((l) => !l.sheet);
const loadStyle = (lost: HTMLLinkElement) =>
  new Promise<unknown>((done, fail) => {
    const link = lost.cloneNode() as HTMLLinkElement;
    link.onload = done;
    link.onerror = fail;
    lost.replaceWith(link);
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

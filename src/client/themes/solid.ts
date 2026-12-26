/**
 * The solid marker (S56a, D-320; THM-8 with S56c): every component that carries text or controls on a
 * classroom, student-page or hall-board screen has the attribute `data-cc-solid` (one attribute line, no
 * behaviour): the class name, quote, clock and tools of the top bar, each board box's content, the dock,
 * student cards, buttons, tabs, the student page's greeting and avatar, cards, links and headings, the
 * hall board's headings, places and totals. The placement engine (S56c) puts nothing decorative over a
 * marked element's border box, and the composite check compares the pixels inside them. A new component
 * with text or controls on those screens carries it (CONVENTIONS, "Classroom board").
 */
export const SOLID_ATTRIBUTE = 'data-cc-solid';
/** The one selector the placement engine and its tests use. */
export const SOLID_SELECTOR = '[data-cc-solid]';

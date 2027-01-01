/**
 * The Super Speakers board (S12, SSP-2/3/8): a full-screen 16:9 page for a classroom or hall screen,
 * readable from the back of the room, with no scrolling at 1920×1080 or 1280×720.
 *
 * - Layout D, the festival podium (D-365): three plinths with a name plate each, drawn on a fixed canvas (1920×1080, or
 *   an upright one) that `board.css` scales to the screen. Top 3 places of the week: dense ranks, full name, class,
 *   avatar, points. Ties share a place and EVERY tied student is shown: a few large names at a time, in pages that
 *   change every 12 s without animation. A shared first place gets a large panel, with places 2 and 3 beside it.
 *   Empty places keep the placeholder style; with no points at all the friendly placeholder message is shown (both
 *   messages can be changed by the administrator). Students with 0 points never appear.
 * - Class totals: every participating class, including 0, as tiles with the number and a bar (never colour only),
 *   in pages when there are many.
 * - Live: Server-Sent Events signal a new board version; the board refetches (conditional GET). When
 *   the stream is down it reconnects with backoff; it polls every 10 s while disconnected or retrying (D-134).
 *   Even while live, a conditional read and a stream heartbeat check run every three minutes.
 * - A gentle single-play theme motion on a podium change (reduced motion respected); the theme's
 *   celebration and sounds only when the administrator turned board sound on (default off).
 * - The mouse pointer hides after a few seconds without movement.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { boardShape, classPages, namesPerPage, spreadPages, turnPages, type BoardShape, type PageTurn } from '../../domain/boardPages.ts';
import { board as boardEndpoint, exchangeBoardLink, type Board, type BoardPlace } from '../../shared/contracts/superSpeakers.ts';
import { formatDate, pickText, type Locale } from '../../shared/i18n/index.ts';
import { AA, blendHex, pairContrast } from '../../shared/themePackage/contrast.ts';
import { readableInk } from '../../shared/themePackage/wcag.ts';
import { drawsAt, SLOTS } from '../../shared/themePackage/slots.ts';
import type { ThemeColors } from '../../shared/themePackage/tokens.ts';
import { ApiError, call, callConditional } from '../lib/api.ts';
import { useAudience } from '../lib/audience.ts';
import { setDisplay } from '../lib/display.ts';
import { I18nProvider, useI18n } from '../lib/i18n.tsx';
import { readTestSignal } from '../lib/testSignal.ts';
import { celebrate, CelebrationLayer } from '../themes/Celebration.tsx';
import { isTrustedPictureUrl } from '../themes/css.ts';
import { slotPicture, useDecoLevel, useTheme, useThemeMotion } from '../themes/index.tsx';
import { ThemeScene } from '../themes/Scene.tsx';
import { Mascot, ThemeBackdrop, ThemeIllustration } from '../ui/Mascot.tsx';
import { OutlineLayers, useOutline } from '../ui/OutlineFrame.tsx';
import { Avatar } from '../ui/Students.tsx';
import './board.css';

/** Fallback polling while disconnected or retrying a load (D-134). */
export const BOARD_POLL_MS = 10_000;
const BOARD_VERIFY_MS = 180_000;
const BOARD_MAX_STALE_REPLIES = 3;
const BOARD_LOAD_MS = 15_000;
const BOARD_LIVE_GRACE_MS = 2_000;
/** How long one page of tied names or class totals stays (D-365). */
export const BOARD_PAGE_MS = 12_000;
const CURSOR_IDLE_MS = 3_000;
const BOARD_EVENTS_URL = '/api/board/events';

type Phase = 'opening' | 'ready' | 'gone' | 'retry';

async function withBoardDeadline<T>(controller: AbortController, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const { signal } = controller;
  const timeout = setTimeout(() => controller.abort(), BOARD_LOAD_MS);
  try {
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    return await Promise.race([read(signal), aborted]);
  } finally {
    clearTimeout(timeout);
  }
}

/** Board data with live updates: SSE signals a conditional refetch; poll while disconnected or a read needs retrying. */
function useLiveBoard(active: boolean, onGone: () => void) {
  const [board, setBoard] = useState<Board | null>(null);
  const [live, setLive] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!active) return;
    let es: EventSource | null = null;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let streamOpen = false;
    let lastVersionAt: number | null = null;
    let loading = false;
    let needsLoad = true;
    let etag: string | null = null;
    let version: string | null = null;
    let announced: string | null = null;
    let changes = 0;
    let offChanges = 0;
    let offVersion: string | null = null;
    let request: AbortController | null = null;

    const read = async () => {
      const controller = new AbortController();
      request = controller;
      try {
        return await withBoardDeadline(controller, (signal) => callConditional(boardEndpoint, {}, etag, signal));
      } finally {
        request = null;
      }
    };

    const load = async () => {
      if (stopped || loading) return;
      loading = true;
      needsLoad = true;
      // Leave a healthy stamp alone during quick updates, even if a newer signal needs a follow-up.
      const slow = setTimeout(() => { if (!stopped) setLive(false); }, BOARD_LIVE_GRACE_MS);
      try {
        let skipped = 0;
        while (!stopped) {
          const before = changes;
          const beforeOff = offChanges;
          const r = await read();
          if (stopped) return;
          // Never restore names from a request that was in flight when the board switched off.
          if (beforeOff !== offChanges && (r.notModified || r.data.enabled)) continue;
          const stale = changes !== before && announced !== (r.notModified ? version : r.data.version);
          if (stale) {
            skipped += 1;
            const mayShow = !r.notModified && (!r.data.enabled || (offVersion === null && skipped >= BOARD_MAX_STALE_REPLIES));
            if (!mayShow) continue;
          }
          if (!r.notModified) {
            etag = r.etag;
            version = r.data.version;
            setBoard(r.data);
          }
          setLoadFailed(false);
          if (stale) {
            // On a busy stream show a whole reply, but not as Live, and keep catching up.
            setLive(false);
            skipped = 0;
            continue;
          }
          needsLoad = false;
          setLive(streamOpen && lastVersionAt !== null && announced === version);
          return;
        }
      } catch (e) {
        if (stopped) return;
        setLive(false);
        setLoadFailed(true);
        const status = e instanceof ApiError ? e.status : null;
        // An access failure takes the names and their validator off the screen together.
        if (status === 401 || status === 403 || status === 404) {
          setBoard(null);
          etag = version = null;
        }
        if (status === 401) onGone();
      } finally {
        clearTimeout(slow);
        loading = false;
      }
    };

    const open = () => {
      const source = new EventSource(BOARD_EVENTS_URL);
      es = source;
      source.addEventListener('open', () => {
        if (stopped || source !== es) return;
        failures = 0;
        streamOpen = true;
      });
      source.addEventListener('board-off', (e) => {
        if (stopped || source !== es) return;
        offVersion = (e as MessageEvent<string>).data;
        offChanges += 1;
        needsLoad = true;
        etag = version = null;
        setBoard(null);
        setLive(false);
      });
      const onVersion = (e: Event) => {
        if (stopped || source !== es) return;
        lastVersionAt = Date.now();
        const next = (e as MessageEvent<string>).data;
        if (next !== announced) changes += 1;
        announced = next;
        if (offVersion !== next) offVersion = null;
        if (needsLoad || announced !== version) void load();
        else setLive(streamOpen);
      };
      source.addEventListener('version', onVersion);
      source.addEventListener('heartbeat', onVersion);
      source.addEventListener('error', () => {
        if (stopped || source !== es) return;
        streamOpen = false;
        lastVersionAt = null;
        setLive(false);
        // A refused stream (revoked link, server restart) is closed for good: reopen with backoff.
        if (source.readyState === EventSource.CLOSED) {
          source.close();
          es = null;
          failures += 1;
          const delay = Math.min(60_000, 1000 * 2 ** Math.min(6, failures));
          timer = setTimeout(() => {
            if (!stopped) open();
          }, delay);
        }
      });
    };
    void load();
    open();
    const poll = setInterval(() => {
      if (!streamOpen || lastVersionAt === null || needsLoad) void load();
    }, BOARD_POLL_MS);
    const verify = setInterval(() => {
      if (es && (lastVersionAt === null || Date.now() - lastVersionAt >= BOARD_VERIFY_MS)) {
        es.close();
        streamOpen = false;
        lastVersionAt = null;
        setLive(false);
        open();
      }
      void load();
    }, BOARD_VERIFY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      clearInterval(verify);
      request?.abort();
      es?.close();
    };
  }, [active, onGone]);
  return { board, live, loadFailed };
}

const dayMs = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

function WeekRange({ start, end }: { start: string; end: string }) {
  const { t, locale } = useI18n();
  const f = (d: string) => formatDate(dayMs(d), locale, 'UTC', { day: 'numeric', month: 'long' });
  return <p className="cc-board__week">{t('speakers.board.week', { from: f(start), to: f(end) })}</p>;
}

/** The administrator's message for this language, else the built-in translated one. */
function useBoardMessage(text: Board['messages']['placeholder'], fallback: 'speakers.board.placeholder' | 'speakers.board.waitingShort') {
  const { t, locale } = useI18n();
  return (text[locale] ?? '').trim() || t(fallback);
}

/** Smallest text scale the fitting loop goes down to. */
const MIN_FIT = 0.2;

/**
 * Shrinks the text of `ref` (through `--cc-fit`) until its content fits its box and every `data-fit` line fits its
 * own width, and again when the window changes. The pages of a shared place lie on top of each other in one box, so
 * they are fitted together: a name keeps its size from page to page.
 */
export function useFitText(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fits = (scale: number) => {
      el.style.setProperty('--cc-fit', scale.toFixed(3));
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return false;
      return [...el.querySelectorAll<HTMLElement>('[data-fit]')].every((line) => line.scrollWidth <= line.clientWidth + 1);
    };
    // From the largest down in small steps, never by halving: names wrap, so a size can fit where a smaller one does not.
    const fit = () => {
      let scale = 1;
      while (!fits(scale) && scale > MIN_FIT) scale = Math.max(MIN_FIT, scale * 0.97);
    };
    fit();
    let live = true;
    // The theme's web font may arrive after the first layout: fit again once it has.
    void document.fonts?.ready.then(() => {
      if (live) fit();
    });
    window.addEventListener('resize', fit);
    return () => {
      live = false;
      window.removeEventListener('resize', fit);
    };
  }, [ref, key]);
}

const subscribeResize = (fn: () => void) => {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
};
const shapeNow = () => boardShape(window.innerWidth, window.innerHeight);
const useBoardShape = (): BoardShape => useSyncExternalStore(subscribeResize, shapeNow, () => 'wide');

/**
 * Counts the pages on, one step every `BOARD_PAGE_MS`. It is never set back when the board changes: in a busy break
 * points arrive all the time, and the later pages would never be seen.
 */
function usePageTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), BOARD_PAGE_MS);
    return () => clearInterval(timer);
  }, []);
  return tick;
}

/**
 * The page a place or the class totals show now. It lives in the view, not in the place: a place is mounted anew on every
 * podium change (its motion plays again), and the names must go on where they were.
 */
function usePage(pages: ReadonlyArray<readonly string[]>, tick: number): number {
  const [turn, setTurn] = useState<PageTurn | null>(null);
  const next = turnPages(pages, turn, tick);
  if (JSON.stringify(turn) !== JSON.stringify(next)) setTurn(next);
  return next.index;
}

/** "1 / 7" under pages of names or classes; nothing for a single page. */
function PageMark({ page, pages }: { page: number; pages: number }) {
  const { t } = useI18n();
  if (pages <= 1) return null;
  return (
    <p className="cc-board__page" role="img" aria-label={t('speakers.board.page', { page: page + 1, pages })} data-testid="board-page">
      {page + 1} / {pages}
    </p>
  );
}

/** "128 points" with the number large: the words around it stay as each language orders them. */
function Points({ count }: { count: number }) {
  const { t } = useI18n();
  const text = t('speakers.board.points', { count });
  const [, before = '', number = '', after = ''] = /^(\D*)(\d[\d.,]*)(.*)$/su.exec(text) ?? [text, text];
  return (
    <p className="cc-board__points">
      {before}
      <b>{number}</b>
      {after}
    </p>
  );
}

/** The plinths: the colour under them and how much of a decoration colour places 2 and 3 carry. */
const PLINTH = { 1: { base: 'accent', token: 'deco-1', share: 0 }, 2: { base: 'accent-strong', token: 'deco-2', share: 0.28 }, 3: { base: 'accent-strong', token: 'deco-1', share: 0.18 } } as const;
/**
 * The tint and the shading (0 or 1) of a plinth, each left out where the points on it would lose their contrast.
 * Start with the readable ink for the actual base (accent or accent-strong). Verify that ink against
 * the decorative mix and both shadow layers; fall back to the plain base if needed.
 */
export function plinthInk(colors: ThemeColors, slot: 1 | 2 | 3) {
  return readableInk(colors['accent-text'], colors[PLINTH[slot].base]);
}

export function plinthLook(colors: ThemeColors, slot: 1 | 2 | 3): { tint: number; shade: number } {
  const { base, token, share } = PLINTH[slot];
  const ink = plinthInk(colors, slot);
  const shadow = colors['shadow-color'];
  const alpha = shadow.length === 9 ? parseInt(shadow.slice(7), 16) / 255 : 1;
  const readable = ({ tint, shade }: { tint: number; shade: number }) => {
    const plain = blendHex(colors[token], tint, colors[base]);
    const under = (colour: string) => blendHex(shadow.slice(0, 7), alpha * shade, colour);
    return [plain, under(plain), under(under(plain))].every((bg) => pairContrast(ink, bg) >= AA);
  };
  return [{ tint: share, shade: 1 }, { tint: 0, shade: 1 }, { tint: share, shade: 0 }].find(readable) ?? { tint: 0, shade: 0 };
}
/** How much `accent-soft` the name plates and tiles carry: none where the class names on them would lose their contrast. */
export function paperShare(colors: ThemeColors): number {
  const paper = blendHex(colors['accent-soft'], 0.24, colors.surface);
  return pairContrast(colors['text-muted'], paper) >= AA && pairContrast(colors.text, paper) >= AA ? 0.24 : 0;
}

type Student = BoardPlace['students'][number];
/** The students of a place, page by page. */
const studentPages = (place: BoardPlace | undefined, slot: 1 | 2 | 3, shape: BoardShape): Student[][] => {
  const students = place?.students ?? [];
  return spreadPages(students, namesPerPage(shape, slot === 1 && students.length > 1));
};
/** Longer class names stand under the name on the narrow plates of a shared place 2 or 3, not beside it. */
const CLASS_BESIDE = 6;
/** About how wide a class name is, in em, a little on the wide side: capitals take more room than small letters. */
export const classEms = (name: string): number => [...name].reduce((sum, c) => sum + (c === ' ' ? 0.3 : c !== c.toLowerCase() ? 0.74 : 0.57), 0);

function PlaceCard({ place, slot, pages, shown, shape, changed, waiting }: { place: BoardPlace | undefined; slot: 1 | 2 | 3; pages: Student[][]; shown: number; shape: BoardShape; changed: boolean; waiting: string }) {
  const { t } = useI18n();
  const theme = useTheme();
  const level = useDecoLevel();
  const outline = useOutline();
  const motion = useThemeMotion('threshold', changed);
  const names = useRef<HTMLDivElement>(null);
  const students = place?.students ?? [];
  const tied = students.length > 1;
  const panel = tied && slot === 1;
  useFitText(names, JSON.stringify([shape, theme.key, theme.typography, waiting, students.map((s) => [s.fullName, s.className])]));
  const rank = place?.rank ?? slot;
  const { tint, shade } = plinthLook(theme.colors, slot);
  const plinth = { '--cc-plinth-tint': `${tint * 100}%`, '--cc-plinth-shade': `${shade * 100}%`,
    '--cc-plinth-ink': plinthInk(theme.colors, slot) } as CSSProperties;
  return (
    <li
      className={['cc-board__place', `cc-board__place--${slot}`, motion.className].filter(Boolean).join(' ')}
      style={{ ...plinth, ...motion.style }}
      data-testid={`board-place-${slot}`}
      data-empty={place ? undefined : 'yes'}
      data-tied={tied ? 'yes' : undefined}
      data-panel={panel ? 'yes' : undefined}
      data-cc-solid=""
    >
      <span className="cc-board__plinth" aria-hidden="true" />
      <span className="cc-board__rank" role="img" aria-label={t('speakers.board.placeLabel', { rank })}>
        {rank}
      </span>
      <div className="cc-board__plate" data-cc-framed={outline && place && !panel ? '' : undefined}>
        {outline && place && !panel ? <OutlineLayers outline={outline} trim accent={outline.cornerAccent ? slotPicture(theme, 'frame.cornerAccent', level) : null} /> : null}
        <div className="cc-board__names" ref={names} data-count={students.length} data-class-below={students.some((s) => [...s.className].length > CLASS_BESIDE) ? '' : undefined}>
          {place ? (
            pages.map((page, i) => (
              <ul key={page[0]!.id} className="cc-board__names-page" data-shown={i === shown ? 'yes' : 'no'} data-size={page.length}>
                {page.map((s) => (
                  <li key={s.id} className="cc-board__student">
                    <Avatar name={s.fullName} hue={s.avatarHue} initials={s.initials} spec={s.avatar} pictureUrl={s.pictureUrl} size="lg" />
                    <span className="cc-board__who">
                      <span className="cc-board__name" data-fit="">
                        {s.fullName}
                      </span>
                      <span className="cc-board__class" style={{ '--cc-class-ems': classEms(s.className).toFixed(2) } as CSSProperties}>
                        {s.className}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ))
          ) : (
            <p className="cc-board__waiting" data-fit="">
              {waiting}
            </p>
          )}
        </div>
      </div>
      {place ? <Points count={place.points} /> : null}
      <PageMark page={shown} pages={pages.length} />
    </li>
  );
}

function ClassTotals({ classes, tick, shape }: { classes: Board['classes']; tick: number; shape: BoardShape }) {
  const { t } = useI18n();
  const max = Math.max(1, ...classes.map((c) => c.points));
  const { pages, columns, rows, long, wrap } = classPages(classes, shape);
  const shown = usePage(pages.map((p) => p.map((c) => c.classId)), tick);
  const theme = useTheme();
  const tiles = useRef<HTMLDivElement>(null);
  useFitText(tiles, JSON.stringify([shape, theme.key, theme.typography, classes.map((c) => [c.name, c.points])]));
  return (
    <section className="cc-board__classes" aria-labelledby="board-classes-title" data-testid="board-classes" data-rows={rows} data-long={long ? 'yes' : undefined} data-wrap={wrap ? 'yes' : undefined} data-cc-solid="" style={{ '--cc-board-columns': String(columns) } as CSSProperties}>
      <div className="cc-board__classes-head">
        <h2 id="board-classes-title" className="cc-board__subtitle">
          {t('speakers.board.classTotals')}
        </h2>
        <PageMark page={shown} pages={pages.length} />
      </div>
      <div className="cc-board__tiles" ref={tiles}>
        {pages.map((page, i) => (
          <ol key={page[0]!.classId} className="cc-board__tiles-page" data-shown={i === shown ? 'yes' : 'no'}>
            {page.map((c) => (
              <li key={c.classId} className="cc-board__tile">
                <span className="cc-board__tile-name" data-fit="">
                  {c.name}
                </span>
                <span className="cc-board__tile-value">{c.points}</span>
                <span className="cc-board__bar-track" aria-hidden="true">
                  <span className="cc-board__bar" style={{ width: `${(c.points / max) * 100}%` }} />
                </span>
              </li>
            ))}
          </ol>
        ))}
      </div>
    </section>
  );
}

const FLAGS = [
  [74, 72, 24],
  [167, 104, 15],
  [264, 125, 7],
  [365, 126, -8],
  [467, 98, -19],
  [558, 58, -26],
] as const;

/** Bunting, the cheering mascot and three small pictures of the theme, from Balanced on. Decoration only: no words, nothing moves. */
function Festival() {
  const theme = useTheme();
  const level = useDecoLevel();
  if (!drawsAt('balanced', level)) return null;
  const sprites = drawsAt(SLOTS['ambient.sprites'].level, level) ? (theme.pictures['ambient.sprites'] ?? []).filter(isTrustedPictureUrl).slice(0, 3) : [];
  return (
    <div className="cc-board__festival" aria-hidden="true">
      <svg className="cc-board__bunting" viewBox="0 0 1920 240" preserveAspectRatio="none" focusable="false">
        <path className="cc-board__cord" d="M-30 18Q315 239 668 -15M1252 -15Q1603 239 1950 18" />
        {([1, -1] as const).flatMap((side) =>
          FLAGS.map(([x, y, turn], i) => <path key={`${side}${x}`} className="cc-board__flag" data-colour={i % 3} transform={`translate(${side === 1 ? x : 1920 - x} ${y}) rotate(${side * turn})`} d="M-23 -5H23L19 44 0 33 -19 44Z" />),
        )}
      </svg>
      <div className="cc-board__mascot">
        <Mascot pose="cheer" size={180} />
      </div>
      {sprites.map((src, i) => (
        <img key={src} className="cc-board__sprite" data-at={i} src={src} alt="" width={62} height={62} decoding="async" draggable={false} />
      ))}
    </div>
  );
}

/** Nobody has points yet: the administrator's message can be 200 characters long. */
function Placeholder({ text, shape }: { text: string; shape: BoardShape }) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  useFitText(box, JSON.stringify([shape, theme.key, theme.typography, text]));
  return (
    <div className="cc-board__placeholder" ref={box} data-testid="board-placeholder" data-cc-solid="">
      <ThemeIllustration name="emptyState" width={260} />
      <p data-fit="">{text}</p>
    </div>
  );
}

const podiumKey = (b: Board) => b.places.map((p) => `${p.rank}:${p.points}:${p.students.map((s) => s.id).join(',')}`).join('|');

function BoardView({ board, live }: { board: Board; live: boolean }) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  // Only while this board shows, not over "link gone" or "switched off" (S56c, D-326). Its words name nobody.
  useAudience('screen', 'hall-board');
  const key = podiumKey(board);
  const previous = useRef<string | null>(null);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    if (previous.current !== null && previous.current !== key && board.places.length) {
      setChanged((n) => n + 1);
      // The theme's celebration (with its sounds) only when the administrator turned board sound on.
      if (board.sound) celebrate(t('speakers.board.newPodium'));
    }
    previous.current = key;
  }, [key, board.places.length, board.sound, t]);
  const [first, second, third] = board.places;
  const empty = board.places.length === 0;
  const placeholder = useBoardMessage(board.messages.placeholder, 'speakers.board.placeholder');
  const waiting = useBoardMessage(board.messages.waiting, 'speakers.board.waitingShort');
  const title = pickText(board.title, locale) || t('module.superSpeakers');
  const heading = useRef<HTMLHeadingElement>(null);
  const shape = useBoardShape();
  const tick = usePageTick();
  const updated = board.updatedAt ? t('speakers.board.updated', { time: formatDate(board.updatedAt, locale, board.timezone, { hour: '2-digit', minute: '2-digit' }) }) : null;
  useFitText(heading, JSON.stringify([shape, theme.key, theme.typography, title, board.week, locale, live, updated]));
  const at = { shape, changed: changed > 0, waiting };
  const one = studentPages(first, 1, shape);
  const two = studentPages(second, 2, shape);
  const three = studentPages(third, 3, shape);
  const ids = (pages: Student[][]) => pages.map((p) => p.map((s) => s.id));
  const [onOne, onTwo, onThree] = [usePage(ids(one), tick), usePage(ids(two), tick), usePage(ids(three), tick)];
  return (
    <main className="cc-board" data-testid="board" data-version={board.version} data-shape={shape} data-layout={(first?.students.length ?? 0) > 1 ? 'tie' : 'podium'} style={{ '--cc-paper-share': `${paperShare(theme.colors) * 100}%` } as CSSProperties}>
      <div className="cc-board__canvas">
        <Festival />
        <header className="cc-board__head">
          <h1 className="cc-board__title" ref={heading} data-cc-solid="">
            {title}
          </h1>
          <div className="cc-board__stamp" data-cc-solid="">
            <WeekRange start={board.week.start} end={board.week.end} />
            <p className="cc-board__live" data-live={live ? 'yes' : 'no'} role="status">
              <span className="cc-board__live-dot" aria-hidden="true" />
              {live ? t('speakers.board.live') : t('speakers.board.reconnecting')}
              {updated ? <span> · {updated}</span> : null}
            </p>
          </div>
        </header>
        <section className="cc-board__podium-wrap" aria-label={t('speakers.board.podium')}>
          {empty ? (
            <Placeholder text={placeholder} shape={shape} />
          ) : (
            <ol className="cc-board__podium" key={changed}>
              <PlaceCard place={second} slot={2} pages={two} shown={onTwo} {...at} />
              <PlaceCard place={first} slot={1} pages={one} shown={onOne} {...at} />
              <PlaceCard place={third} slot={3} pages={three} shown={onThree} {...at} />
            </ol>
          )}
        </section>
        <ClassTotals classes={board.classes} tick={tick} shape={shape} />
      </div>
    </main>
  );
}

function Message({ title, body, testId }: { title: string; body: string; testId: string }) {
  return (
    <main className="cc-board cc-board--message" data-testid={testId}>
      <ThemeIllustration name="emptyState" width={240} />
      <h1 className="cc-board__title" data-cc-solid="">
        {title}
      </h1>
      <p className="cc-board__week" data-cc-solid="">
        {body}
      </p>
    </main>
  );
}

/** Hides the mouse pointer after a few seconds without movement (a board is not a desktop). */
function useIdleCursor() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const html = document.documentElement;
    const wake = () => {
      html.dataset.cursor = 'on';
      clearTimeout(timer);
      timer = setTimeout(() => (html.dataset.cursor = 'off'), CURSOR_IDLE_MS);
    };
    wake();
    window.addEventListener('pointermove', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      delete html.dataset.cursor;
    };
  }, []);
}

function Inner({ phase, board, live }: { phase: Phase; board: Board | null; live: boolean }) {
  const { t } = useI18n();
  if (phase === 'gone') return <Message testId="board-link-gone" title={t('speakers.board.goneTitle')} body={t('speakers.board.goneBody')} />;
  if (phase === 'retry') return <Message testId="board-retry" title={t('speakers.board.retryTitle')} body={t('speakers.board.retryBody')} />;
  if (!board) return null;
  if (!board.enabled) return <Message testId="board-off" title={t('module.superSpeakers')} body={t('speakers.board.off')} />;
  return <BoardView board={board} live={live} />;
}

export function BoardApp({ token }: { token: string | null }) {
  const [phase, setPhase] = useState<Phase>(token ? 'opening' : 'ready');
  useEffect(() => {
    if (!token) return;
    let attempt = 0;
    let stopped = false;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Nobody may be standing at the board: a busy or unreachable server is retried on its own.
    const tryOpen = async () => {
      request = new AbortController();
      try {
        await withBoardDeadline(request, (signal) => call(exchangeBoardLink, { token }, signal));
        if (!stopped) setPhase('ready');
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 401) return setPhase('gone');
        setPhase('retry');
        attempt += 1;
        timer = setTimeout(() => void tryOpen(), Math.min(60_000, 2000 * 2 ** Math.min(5, attempt)));
      }
    };
    // StrictMode can dispose the first effect before the real mount. Don't post twice.
    queueMicrotask(() => { if (!stopped) void tryOpen(); });
    return () => {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
    };
  }, [token]);
  const gone = useCallback(() => setPhase('gone'), []);
  const { board, live, loadFailed } = useLiveBoard(phase === 'ready', gone);
  const shownPhase = phase === 'ready' && !board && loadFailed ? 'retry' : phase;
  const locale: Locale = board?.language ?? 'en';
  // Nothing of a theme is drawn before the board says which one it has: it would be the default theme's pictures,
  // loaded for nothing (S58a). A message without a board stands on the default theme.
  const [themeKnown, setThemeKnown] = useState(false);
  // A layout effect: the theme is set before the podium below celebrates in the same render (S56c, D-326).
  useLayoutEffect(() => {
    readTestSignal(board);
    if (!board) return;
    setDisplay({ theme: board.theme, locale: board.language, classSounds: board.sound, classAnimations: true });
    setThemeKnown(true);
  }, [board]);
  useIdleCursor();
  return (
    <I18nProvider locale={locale}>
      {themeKnown ? <ThemeScene documentFlag /> : null}
      {themeKnown || shownPhase === 'gone' || shownPhase === 'retry' ? <ThemeBackdrop /> : null}
      <Inner phase={shownPhase} board={themeKnown ? board : null} live={live} />
      <CelebrationLayer themeKnown={themeKnown} />
    </I18nProvider>
  );
}

/**
 * Student-facing display components (CRD-1..3, CNT-6, RPT-5): Avatar, StudentCard, StudentGrid,
 * CounterBar, MetricCell. Designed for 18–20 cards on one 1920×1080 classroom screen; a compact
 * density kicks in automatically for larger classes (34+).
 */
import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { Button as RACButton } from 'react-aria-components';
import { isAway, type EffectiveAttendance } from '../../domain/attendance.ts';
import { generatedAvatar, type AvatarSpecValue } from '../../shared/avatars.ts';
import { AvatarArt } from '../avatars/AvatarArt.tsx';
import { useAvatarEntry } from '../avatars/context.ts';
import { avatarHue, initials as initialsOf } from '../../shared/text/turkish.ts';
import type { DecoLevel } from '../../shared/themePackage/slots.ts';
import { useI18n } from '../lib/i18n.tsx';
import { slotPicture, useDecoLevel, useTheme } from '../themes/index.tsx';
import type { ThemeDefinition } from '../themes/types.ts';
import { Button } from './Button.tsx';
import { FrameOverlay } from './Frame.tsx';
import { IconCheck, IconClock, IconMinus, IconNote, IconPlus, IconStar, IconUserOff } from './icons.tsx';
import { useLayoutFit } from './useLayoutFit.ts';

export function Avatar({
  name,
  id,
  hue,
  initials,
  photoUrl,
  photoAllowed = false,
  size = 'md',
  spec,
  pictureUrl,
  replacementPictureUrl,
}: {
  name: string;
  id?: string;
  hue?: number;
  initials?: string;
  /** Shown only when photos are allowed by the admin media policy AND the student's consent (D-014). */
  photoUrl?: string | null;
  photoAllowed?: boolean;
  size?: 'sm' | 'md' | 'lg';
  /** S13c: an explicit avatar (the student page); otherwise the teacher app's avatar directory is used. */
  spec?: AvatarSpecValue | null;
  /**
   * S24 (D-184): the student's own picture approved by a teacher (the student page, Super Speakers);
   * otherwise the avatar directory's. A picture that cannot be loaded falls back to the avatar.
   */
  pictureUrl?: string | null;
  /** An override only for the view that explicitly passes it. */
  replacementPictureUrl?: string | undefined;
}) {
  const h = hue ?? avatarHue(id ?? name);
  const style = { '--cc-avatar-hue': String(h) } as CSSProperties;
  // A photo that cannot be loaded (removed, no longer allowed) falls back to the initials (IMP-6).
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = photoAllowed && photoUrl && failedUrl !== photoUrl;
  const entry = useAvatarEntry(id);
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  const [failedReplacement, setFailedReplacement] = useState<string | null>(null);
  if (replacementPictureUrl && failedReplacement !== replacementPictureUrl) {
    return (
      <span className={`cc-avatar cc-avatar--picture ${size === 'md' ? '' : `cc-avatar--${size}`}`} aria-hidden="true" data-avatar="replacement">
        <img src={replacementPictureUrl} alt="" onError={() => setFailedReplacement(replacementPictureUrl)} />
      </span>
    );
  }
  const picture = showPhoto ? null : (pictureUrl ?? entry?.pictureUrl ?? null);
  if (picture && failedPicture !== picture) {
    return (
      <span className={`cc-avatar cc-avatar--picture ${size === 'md' ? '' : `cc-avatar--${size}`}`} style={style} aria-hidden="true" data-avatar="picture">
        <img src={picture} alt="" onError={() => setFailedPicture(picture)} />
      </span>
    );
  }
  // A photo (when allowed) first, then the chosen avatar, then the class fallback (generated or initials).
  const art = showPhoto ? null : (spec ?? entry?.spec ?? (entry && entry.fallback === 'generated' && id ? generatedAvatar(id) : null));
  if (art) {
    return (
      <span className={`cc-avatar cc-avatar--art ${size === 'md' ? '' : `cc-avatar--${size}`}`} style={style} aria-hidden="true" data-avatar={art.type}>
        <AvatarArt spec={art} size="100%" />
      </span>
    );
  }
  return (
    <span className={`cc-avatar ${size === 'md' ? '' : `cc-avatar--${size}`}`} style={style} aria-hidden="true">
      {showPhoto ? <img src={photoUrl} alt="" onError={() => setFailedUrl(photoUrl)} /> : (initials ?? initialsOf(name))}
    </span>
  );
}

/**
 * Visual level of an individual count (CNT-6): 0 neutral, 1 amber, 2 deeper amber, 3 red.
 * Never colour alone (UX-7): on a classroom card the number of filled squares carries it.
 */
export type CountLevel = 0 | 1 | 2 | 3;

const LEVEL_KEYS = ['card.level.0', 'card.level.1', 'card.level.2', 'card.level.3'] as const;

/**
 * S46 (D-241, CRD-4): the level on a classroom card without words: three small squares, the first `level` of them
 * filled, and "!" after them at the top level (drawn by the style sheet). The number of filled squares carries the
 * level, the level colour is only a supplement, and a screen reader hears the level word ("Level: Several").
 * The word is shown on no screen; the Counters page sets the thresholds.
 */
export function LevelMeter({ level }: { level: CountLevel }) {
  const { t } = useI18n();
  return (
    <span className="cc-level-meter" data-level={level} role="img" aria-label={t('card.levelMeter', { level: t(LEVEL_KEYS[level]) })}>
      {[0, 1, 2].map((i) => (
        <i key={i} data-filled={i < level ? '' : undefined} />
      ))}
    </span>
  );
}

/**
 * S46 (D-242): a number a module shows in the card's top-right corner (the Class Points total): an icon and the
 * number, read out as `label`. Drawn over the card (absolutely positioned), so it never moves the card's content;
 * the grid keeps the corner free while a module says so (`reservesCorner` of its card add-on).
 */
export interface StudentCardTag {
  value: number;
  /** Accessible name, e.g. "Class points: 12". */
  label: string;
}

/**
 * S46 (D-242): a short line a module draws over the card's counter row for a while (the Class Points "just got"
 * line, D-220): an icon, the signed value and words where they fit, never covering the + button and letting taps
 * through. It is not part of the card's shape, so its arrival and its end move nothing.
 */
export interface StudentCardLine {
  /** A new key replaces the line (and starts its fade again). */
  key: string;
  sign: 'plus' | 'minus';
  /** The signed value as shown, e.g. "+2". */
  value: string;
  /** Words after the value (the rule), shown where the line has room. */
  words: string;
  /** Accessible name, e.g. "+2 Great idea". */
  label: string;
  /** Local time (ms) at which the line goes. */
  endsAt: number;
  /** A plus fades in and out where motion is allowed; a minus never animates (D-220). */
  fade: boolean;
}

/** How long before its end a fading line starts to fade out (the fade itself is a little shorter). */
export const LINE_LEAVE_MS = 450;

/**
 * S46 review (D-242, CPT-10): shows the rule's words in the band only when they fit whole inside it, on as many lines of whole
 * words as the band's height holds (never cut inside a word, never an ellipsis, D-200); otherwise the band shows the icon and
 * the value, and the words stay in its accessible name. The band's size comes from the card (it is drawn over the counter row),
 * so showing the words never changes it.
 */
export function fitJustGotWords(band: HTMLElement): void {
  const words = band.querySelector<HTMLElement>('.cc-student-card__just-got-words');
  if (!words || band.hasAttribute('data-compact')) return;
  band.setAttribute('data-words', '');
  // Inside the band's padding box, not its border box: `overflow: hidden` clips at the padding edge, so words reaching into the
  // (strong) border would lose the top of the first line and the bottom of the last (sixth review).
  const r = band.getBoundingClientRect();
  const top = r.top + band.clientTop;
  const left = r.left + band.clientLeft;
  const b = { top, left, bottom: top + band.clientHeight, right: left + band.clientWidth };
  const w = words.getBoundingClientRect();
  const inside = w.top >= b.top - 0.5 && w.bottom <= b.bottom + 0.5 && w.left >= b.left - 0.5 && w.right <= b.right + 0.5;
  // A word wider than its column overflows the words (no break inside a word).
  const whole = words.scrollWidth <= words.clientWidth + 1;
  if (!inside || !whole || (w.width === 0 && r.width > 0)) band.removeAttribute('data-words');
}

/** What the band covers in the counter row: the count, its period and the level meter (owner item 2). */
const BAND_COVERS = ['cc-student-card__count', 'cc-student-card__week', 'cc-level-meter'];

/**
 * S46 third review, fourth review (D-242): narrows the band from the whole counter row to the count, its period and the meter,
 * so nothing else in the row is hidden for 30 seconds: the attendance chip (Late, which follows the count, the meter and the
 * marks), a module's marks and the counters' double-tap notice on its own line ("Already counted – tap again to add another")
 * stay visible. The band stops at the nearest such item on each side and above or below the count's line. Where that leaves
 * too little room, it tries in turn: the same place with the signed value only (`data-compact`: no icon, no words, little
 * padding; the sign and the minus band's dashed border still tell plus from minus, the accessible name has all); covering the
 * marks too (never the chip or the notice), with the icon, then compact; and as the last resort the whole row above the notice,
 * compact, under the chip (which is drawn over a band; the notice is not, so the band still stops above it, sixth review). A card without a count, whatever else its row holds (a Late chip, a group mark), has
 * the corner twin (D-242; the style sheet keys it on the count) and keeps the style sheet's place. Only the band's own offsets
 * and size change: nothing moves.
 */
export function placeJustGot(band: HTMLElement): void {
  const s = band.style;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) s.removeProperty(side);
  band.removeAttribute('data-compact');
  const meta = band.parentElement?.querySelector<HTMLElement>(':scope > .cc-student-card__meta');
  const count = meta?.querySelector<HTMLElement>(':scope > .cc-student-card__count');
  if (!meta || !count) return;
  const b = band.getBoundingClientRect();
  const c = count.getBoundingClientRect();
  if (!b.width || !c.width) return;
  /** The band's edges when it stops at the row's items that `keep` keeps visible. */
  const edges = (keep: (el: Element) => boolean) => {
    let { top, right, bottom, left } = b;
    for (const el of meta.children) {
      if (BAND_COVERS.some((k) => el.classList.contains(k)) || !keep(el)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.bottom <= c.top + 0.5) top = Math.max(top, r.bottom);
      else if (r.top >= c.bottom - 0.5) bottom = Math.min(bottom, r.top);
      else if (r.right <= c.left + 0.5) left = Math.max(left, r.right);
      else if (r.left >= c.right - 0.5) right = Math.min(right, r.left);
    }
    return { top, right, bottom, left };
  };
  const near = edges(() => true);
  const overMarks = edges((el) => !el.classList.contains('cc-student-card__mark'));
  // The last resort: the whole width (under the chip), never over the notice's own line.
  const whole = edges((el) => el.classList.contains('cc-student-card__notice'));
  const steps = [
    [near, false],
    [near, true],
    [overMarks, false],
    [overMarks, true],
    [whole, true],
  ] as const;
  for (const [e, compact] of steps) {
    s.top = `${e.top - b.top}px`;
    s.bottom = `${b.bottom - e.bottom}px`;
    s.left = `${e.left - b.left}px`;
    s.right = `${b.right - e.right}px`;
    if (compact) band.setAttribute('data-compact', '');
    else band.removeAttribute('data-compact');
    if (band.scrollWidth <= band.clientWidth + 1) return;
  }
}

/** Places the band (`placeJustGot`, measured without its words), then shows the words where they fit (`fitJustGotWords`). */
function fitJustGot(band: HTMLElement): void {
  band.removeAttribute('data-words');
  placeJustGot(band);
  fitJustGotWords(band);
}

function JustGotLine({ line }: { line: StudentCardLine }) {
  const fades = line.fade && line.sign === 'plus';
  const [leaving, setLeaving] = useState(() => fades && line.endsAt - Date.now() <= LINE_LEAVE_MS);
  useEffect(() => {
    if (!fades) return;
    const timer = setTimeout(() => setLeaving(true), Math.max(0, line.endsAt - LINE_LEAVE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [fades, line.endsAt]);
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutFit(ref, fitJustGot, [line.words, line.value]);
  // The counter row's items change under a live band (a double-tap notice comes and goes, a chip or a mark arrives, the count
  // grows a digit): placed again. A change of the card's width reaches the band itself (`useLayoutFit`). No ResizeObserver
  // on the row: it would resize its sibling, the band, inside the observer's callback (a "ResizeObserver loop" error).
  useEffect(() => {
    const band = ref.current;
    const meta = band?.parentElement?.querySelector(':scope > .cc-student-card__meta');
    if (!band || !meta || typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(() => fitJustGot(band));
    mo.observe(meta, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  const Icon = line.sign === 'minus' ? IconMinus : IconPlus;
  return (
    <span ref={ref} className="cc-student-card__just-got" data-sign={line.sign} data-fade={fades ? '' : undefined} data-leaving={fades && leaving ? '' : undefined} role="img" aria-label={line.label}>
      <Icon />
      <span className="cc-student-card__just-got-value">{line.value}</span>
      {line.words ? <span className="cc-student-card__just-got-words">{line.words}</span> : null}
    </span>
  );
}

/**
 * S22c (D-177): a small positive mark a module puts on a classroom card (this lesson's achievements,
 * the group number): an icon and a short value, read out as `label` (never colour alone). Modules
 * add marks through their card add-on (`StudentCardExtras.marks`), so the card never names a module.
 */
export interface StudentCardMark {
  key: string;
  Icon: ComponentType;
  /** Short visible value, e.g. "2" or "3". */
  value: string;
  /** Accessible name, e.g. "2 achievements this lesson". */
  label: string;
}

export interface StudentCardData {
  id: string;
  fullName: string;
  initials?: string;
  avatarHue?: number;
  /** Set by the server only when photos are on, consent is recorded and there is a photo (CRD-1, D-014). */
  photoUrl?: string | null;
}

/**
 * Attendance status as icon + text + border pattern, never colour alone (UX-7, ATT-2).
 * `lessonOnly` marks a lesson exception ("this lesson").
 */
/** `prefix` names what the chip is about where it sits next to other statuses ("Attendance: Absent"). */
export function AttendanceChip({ status, lessonOnly = false, prefix }: { status: EffectiveAttendance; lessonOnly?: boolean; prefix?: string }) {
  const { t } = useI18n();
  const icon = status === 'present' ? <IconCheck /> : status === 'absent' ? <IconUserOff /> : status === 'late' ? <IconClock /> : status === 'excused' ? <IconNote /> : <IconMinus />;
  const word = t(`attendance.status.${status}`);
  return (
    <span className="cc-att-chip" data-status={status}>
      {icon}
      {prefix ? t('attendance.chipPrefixed', { prefix, status: word }) : word}
      {lessonOnly ? <span className="cc-att-chip__scope">{t('attendance.thisLesson')}</span> : null}
    </span>
  );
}

export function StudentCard({
  student,
  weeklyCount,
  level,
  absent = false,
  attendance,
  onAdd,
  disabled = false,
  countLabel,
  periodLabel,
  addLabel,
  notice,
  marks,
  cornerTag,
  justGot,
  replacementPictureUrl,
  onOpen,
}: {
  student: StudentCardData;
  /** Counter values (S6). Omitted = no counter shown (never a fake zero). */
  weeklyCount?: number;
  level?: CountLevel;
  /** Accessible name of the count (default "{count} reminders this week"). */
  countLabel?: string;
  /** Short visible period text next to the count (default "this week"). */
  periodLabel?: string;
  /** Accessible name of the + button (default "Add a reminder for {name}"). */
  addLabel?: string;
  /** Short message shown on the card, e.g. the double-tap guard (announced politely). */
  notice?: string | null;
  absent?: boolean;
  /** S22c (D-177): the modules' marks (icon + value), shown with the count under the name. */
  marks?: readonly StudentCardMark[];
  /** S46 (D-242): a number in the card's top-right corner (nothing at 0). */
  cornerTag?: StudentCardTag | null;
  /** S46 (D-242): a line over the counter row for a while. */
  justGot?: StudentCardLine | null;
  replacementPictureUrl?: string;
  /** Effective attendance for the lesson; absent/excused render the card as away. */
  attendance?: EffectiveAttendance;
  onAdd?: () => void;
  disabled?: boolean;
  /**
   * S14e2 (D-154): the name becomes a button that opens the classroom student card (positive things
   * only). It has its own grid area, apart from the + button, so the two never overlap.
   */
  onOpen?: () => void;
}) {
  const { t } = useI18n();
  const away = absent || (attendance !== undefined && isAway(attendance));
  const counted = !away && weeklyCount !== undefined;
  // The attendance chip leads a card without a count (Absent); beside a count (Late) it follows the count, the meter and the
  // marks, so it never stands between the count and the meter, where the "just got" band goes (S46 review, D-242).
  const status =
    attendance !== undefined && attendance !== 'present' && attendance !== 'not_recorded' ? (
      <AttendanceChip status={attendance} />
    ) : absent ? (
      <span className="cc-chip">
        <IconUserOff />
        {t('card.absent')}
      </span>
    ) : null;
  return (
    <article className="cc-student-card" data-absent={away ? '' : undefined} aria-label={student.fullName} data-cc-solid="">
      {/* Theme frame (S17a, D-166): the edge only, decorative and outside the card's content. */}
      <FrameOverlay surface="studentCards" />
      <Avatar name={student.fullName} id={student.id} hue={student.avatarHue} initials={student.initials} photoUrl={student.photoUrl} photoAllowed={Boolean(student.photoUrl)} replacementPictureUrl={replacementPictureUrl} />
      {onOpen ? (
        <RACButton className="cc-student-card__name cc-student-card__name-btn" aria-haspopup="dialog" onPress={onOpen} data-testid="student-card-name">
          <span className="cc-student-card__name-text">{student.fullName}</span>
        </RACButton>
      ) : (
        <div className="cc-student-card__name">{student.fullName}</div>
      )}
      <div className="cc-student-card__meta">
        {counted ? null : status}
        {counted ? (
          <>
            <span className="cc-student-card__count" role="img" aria-label={countLabel ?? t('card.weeklyCount', { count: weeklyCount })} data-testid="student-count">
              {weeklyCount}
            </span>
            <span className="cc-muted cc-student-card__week" aria-hidden="true">
              {periodLabel ?? t('card.thisWeek')}
            </span>
            {level !== undefined ? <LevelMeter level={level} /> : null}
          </>
        ) : null}
        {marks?.map(({ key, Icon, value, label }) => (
          <span key={key} className="cc-student-card__mark" role="img" aria-label={label} data-mark={key}>
            <Icon />
            {value}
          </span>
        ))}
        {counted ? status : null}
        {notice ? (
          <span className="cc-student-card__notice" role="status">
            {notice}
          </span>
        ) : null}
      </div>
      {cornerTag ? (
        <span className="cc-student-card__tag" role="img" aria-label={cornerTag.label}>
          <IconStar />
          {cornerTag.value}
        </span>
      ) : null}
      {justGot ? <JustGotLine key={justGot.key} line={justGot} /> : null}
      {onAdd && !away ? (
        <Button variant="primary" className="cc-student-card__add" aria-label={addLabel ?? t('card.add', { name: student.fullName })} onPress={onAdd} isDisabled={disabled}>
          <IconPlus />
        </Button>
      ) : null}
    </article>
  );
}

/** The digits the corner is kept for: the class's longest total, at least two (the first point moves nothing; S49, D-296). */
export const cornerDigits = (values: Iterable<number>): number => {
  let most = 2;
  for (const v of values) most = Math.max(most, String(Math.max(0, Math.trunc(v))).length);
  return most;
};

/**
 * Grid of student cards; switches to a compact density above 24 students (CRD-3). `corner` keeps every card's
 * top-right corner free for a `cornerTag` (S46, D-242), whatever the values, so the first point moves nothing; it is as
 * wide as `digits` digits (`cornerDigits` of the class's totals), so a long total keeps the tag's size (S49, D-296).
 */
export function StudentGrid({ children, count, label, corner = false, digits = 2 }: { children: React.ReactNode; count: number; label: string; corner?: boolean; digits?: number }) {
  return (
    <section
      className="cc-student-grid"
      data-density={count > 24 ? 'compact' : 'regular'}
      data-corner={corner ? '' : undefined}
      style={corner ? ({ '--cc-corner-digits': String(digits) } as CSSProperties) : undefined}
      aria-label={label}
    >
      {children}
    </section>
  );
}

/** The smallest side of a counter piece, in CSS pixels: below it the two shapes no longer read apart (the art notes). */
export const COUNTER_PIECE_MIN_PX = 28;

/**
 * Draws the pieces only where each gets at least `COUNTER_PIECE_MIN_PX` (a counter can have 30 steps); else the
 * squares stay. The row is as wide either way, so this never changes its own answer.
 */
export function fitCounterPieces(row: HTMLElement): void {
  row.toggleAttribute('data-pieces', row.clientWidth / Math.max(1, row.childElementCount) >= COUNTER_PIECE_MIN_PX);
}

/** The theme's two counter pieces at `level`, or null: both shapes must be there, else the squares stay (S56d, D-328). */
export function counterPieces(def: ThemeDefinition, level: DecoLevel): { empty: string; filled: string } | null {
  const empty = slotPicture(def, 'counter.empty', level);
  const filled = slotPicture(def, 'counter.filled', level);
  return empty && filled ? { empty, filled } : null;
}

/** A count at its widest: two digits at least, because a count can pass its limit. Digits are all as wide (tabular). */
export const widestCount = (max: number): number => 10 ** (Math.max(2, String(max).length) - 1);

const loadPicture = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

/**
 * The counter row as the theme's pieces (S56d, D-328). The squares are still in the markup and the pieces lie
 * over them, so a narrow box, forced colours and print all show the squares. So does a picture that is still
 * loading or cannot be loaded: the row changes only when both shapes are there, and a tap swaps a piece without
 * an empty moment (`decoding="sync"`).
 */
function CounterPieces({ segs, empty, filled }: { segs: boolean[]; empty: string; filled: string }) {
  const row = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const urls = `${empty} ${filled}`;
  const drawn = loaded === urls;
  useLayoutFit(row, (el) => (drawn ? fitCounterPieces(el) : el.removeAttribute('data-pieces')), [segs.length, drawn]);
  useEffect(() => {
    let alive = true;
    Promise.all([empty, filled].map(loadPicture)).then(
      () => (alive ? setLoaded(`${empty} ${filled}`) : undefined),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [empty, filled]);
  return (
    <div ref={row} className="cc-counterbar__segments cc-counterbar__segments--pictures" aria-hidden="true">
      {segs.map((on, i) => (
        <span key={i} className="cc-counterbar__seg" data-on={on ? '' : undefined}>
          {drawn ? <img className="cc-counterbar__piece" src={on ? filled : empty} alt="" decoding="sync" draggable={false} onError={() => setLoaded(null)} /> : null}
        </span>
      ))}
    </div>
  );
}

/**
 * N segments + a numeric "x / N" label (CNT-1/2). Values above N stay readable (e.g. 12 / 10).
 * `colour` is a counter colour key mapped to semantic tokens in the stylesheet (never raw colours);
 * `reached` adds a heavier outline (pattern, not colour alone).
 * `pieces` (S56d, D-328; THM-7): where the class sees the counter, a picture theme at Full draws its own
 * empty and filled pieces, which differ in shape. Every other level, and every v1 theme, keeps the squares.
 */
export function CounterBar({ value, max, label, colour = 'accent', reached = false, pieces = false }: { value: number; max: number; label: string; colour?: string; reached?: boolean; pieces?: boolean }) {
  const segs = Array.from({ length: Math.max(1, max) }, (_, i) => i < value);
  const theme = useTheme();
  const level = useDecoLevel();
  const own = pieces ? counterPieces(theme, level) : null;
  // With pieces the label keeps the width of its widest text: "9 / 10" to "10 / 10" must not narrow the row and
  // swap all pieces for squares in front of the class.
  const widest = own ? `${widestCount(max)} / ${max}` : undefined;
  return (
    <div
      className="cc-counterbar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={`${value} / ${max}`}
      data-colour={colour}
      data-reached={reached ? '' : undefined}
    >
      {own ? (
        <CounterPieces segs={segs} empty={own.empty} filled={own.filled} />
      ) : (
        <div className="cc-counterbar__segments" aria-hidden="true">
          {segs.map((on, i) => (
            <span key={i} className="cc-counterbar__seg" data-on={on ? '' : undefined} />
          ))}
        </div>
      )}
      <span className="cc-counterbar__label" data-widest={widest} aria-hidden="true">
        {value} / {max}
      </span>
    </div>
  );
}

/**
 * A metric value with optional denominator. `null` means NOT RECORDED and is shown differently from
 * zero (RPT-5).
 */
export function MetricCell({ value, denominator }: { value: number | null; denominator?: number | null }) {
  const { t } = useI18n();
  if (value === null) {
    return (
      <span className="cc-metric" data-state="not-recorded">
        — {t('metric.notRecorded')}
      </span>
    );
  }
  return (
    <span className="cc-metric" data-state="value">
      {value}
      {denominator !== undefined && denominator !== null ? <span className="cc-metric__den"> / {denominator}</span> : null}
    </span>
  );
}

/**
 * The personal student page shell (STU-2, UX-2..4): mobile-first, one column, large touch targets.
 * - S14d (D-151, refines D-085): a home screen and one screen per tile, in short steps. Screens live in
 *   the query string (`nav.ts`), never in the fragment, which carries the link's token. Every screen
 *   change moves the focus to the screen's h1; Back goes back in the page's own history, or home.
 * - S47 (D-266): one frame for both layouts. One top bar on every screen in the same place: Help (with
 *   its word) on home, Back (with its word) and a round Help elsewhere, the EN | TR switch when the class
 *   has two languages, and the place of Listen (S47d). Home has the goal card (the teacher's pin or the
 *   newest open goal, with the last face) and "All my goals (n)" instead of a My goals tile, then the
 *   tiles in the teacher's order (the points total on My points, "{n} to do" on My homework, "New!" on
 *   what is unseen). The screens a child can open (My goals, one goal and the tiles that are on) are
 *   kept apart from the tiles on home (`screensOf` / `tilesOf`). After a save a "Saved" line says so on
 *   the screen the child returns to (D-270).
 * - S47c (D-271 to D-273): a Simple subject gets the Simple screens (two-step New goal, three or five
 *   faces with Write why / Say why, the ways as big tiles, the achievements grid, the avatar without
 *   parts); after a save the well-done card "Great job, {name}!" shows in place of the screen the save
 *   returned to, and OK shows that screen. The avatar screen follows the layout of its subject.
 * - S47d (D-274, D-275): Listen in the top bar reads the screen aloud with the device's voice (when the
 *   teacher leaves it on and the device has a voice for the page's language; the engine is a lazy chunk).
 *   The special pages share the frame: Loading while the link is exchanged and the page loads, "could
 *   not open" with Try again, "link stopped", and "You left your page" after Leave, which asks first and
 *   does not reload. A line on top says when there is no connection; a save that could not reach the
 *   server keeps what the child typed and offers Try again in place (`SaveFailed.tsx`).
 * - Language: English by default; the EN/TR switch is remembered on this device only (localStorage).
 * - Theme: the student's class theme.
 * - A refused or revoked link (401) shows a friendly "this link no longer works" page (STU-3). A busy
 *   server (429), a server error or no connection shows "try again" instead: the token is kept in
 *   memory (never stored) so the student can retry without the link, which has left the address bar.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { studentPage, type StudentGoalsSection, type StudentPage } from '../../shared/contracts/goals.ts';
import { exchangeStudentLink, leaveStudentSession } from '../../shared/contracts/links.ts';
import { pickText, translate, type Locale } from '../../shared/i18n/index.ts';
import { ApiError, call } from '../lib/api.ts';
import { setDisplay } from '../lib/display.ts';
import { I18nProvider, useI18n } from '../lib/i18n.tsx';
import { readTestSignal } from '../lib/testSignal.ts';
import { Button } from '../ui/Button.tsx';
import { Toaster } from '../ui/Feedback.tsx';
import { InlineConfirmButton } from '../ui/InlineConfirm.tsx';
import { IconBack, IconCheck, IconCloudOff, IconDoor, IconHelp, IconLink, IconNext, IconSound, IconStar } from '../ui/icons.tsx';
import { Avatar } from '../ui/Students.tsx';
import { ThemeBackdrop } from '../ui/Mascot.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';
import { useAudience } from '../lib/audience.ts';
import { CelebrationLayer } from '../themes/Celebration.tsx';
import { slotPicture, useDecoLevel, useTheme, useThemeWaiting } from '../themes/index.tsx';
import { AvatarPanel } from './AvatarPanel.tsx';
import { useCelebrateNew } from './PointsCelebration.ts';
import { useStudentNav, type NavApi, type Screen } from './nav.ts';
import { couldNotReach, setSaveFailure, useSaveFailure } from './run.ts';
import { SaveFailed } from './SaveFailed.tsx';
import { useListenVoice } from './listenVoice.ts';
import { importTour, type TourView } from './tourChunk.ts';
import { NavLink } from './NavLink.tsx';
import { DoneCard, homeOrder, preloadSimpleScreens, preloadWritingScreens, screensOf, tilesOf, type Tile } from './sections.tsx';
import { GoalCard, NoGoals } from './screens/MyGoals.tsx';
import { FULL_VIEW, type StudentPageView } from '../../shared/studentPage.ts';
import { displayLocale, type ClassLanguage } from '../../shared/classLanguage.ts';

const LOCALE_KEY = 'cc.studentLocale';
/** The subject chosen on the home screen, remembered on this device (S14d). */
const SUBJECT_KEY = 'cc.studentSubject';
/** The id of every screen's h1: the focus moves there on each screen change. */
export const SCREEN_TITLE_ID = 'student-screen-title';
/** The student and parent guide (docs/guides), loaded only when "Help" is pressed. */
const HelpPanel = lazy(() => import('../help/HelpPanel.tsx'));
// S24 (D-184): "Use my own picture" and its editor are lazy chunks (budget D-151).
const AvatarPictureScreen = lazy(() => import('./AvatarPictureScreen.tsx'));
// D-359: the short tour, on a child's first visit or from Help. Not `lazy`, which would keep a failed load for good:
// a first visit then has no offer, and Help says so and loads it again on the next tap.
let tourView: TourView | null = null;
const loadTour = (): Promise<TourView> => importTour().then((view) => (tourView = view));
// S56d (D-328): only a picture theme draws it. It is decoration: a chunk that cannot be loaded draws nothing.
const StudentStrip = lazy(() => import('./StudentStrip.tsx').catch(() => ({ default: () => null })));

export function readStudentLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_KEY) === 'tr' ? 'tr' : 'en';
  } catch {
    return 'en';
  }
}

function saveLocale(l: Locale) {
  try {
    localStorage.setItem(LOCALE_KEY, l);
  } catch {
    /* private mode: this visit only */
  }
}

function readSubject(): string | null {
  try {
    return localStorage.getItem(SUBJECT_KEY);
  } catch {
    return null;
  }
}

function saveSubject(id: string) {
  try {
    localStorage.setItem(SUBJECT_KEY, id);
  } catch {
    /* private mode: this visit only */
  }
}

/** EN | TR in the top bar (only when the class has two languages): short words, full names for screen readers. */
function LanguageSwitch({ locale, onChange }: { locale: Locale; onChange: (l: Locale) => void }) {
  const { t } = useI18n();
  return (
    <div className="cc-student-lang" role="group" aria-label={t('student.language')}>
      {(['en', 'tr'] as const).map((l) => (
        <Button key={l} size="small" variant={l === locale ? 'primary' : 'ghost'} aria-pressed={l === locale} onPress={() => onChange(l)}>
          {/* "EN" / "TR" on the screen; the button's name is the language's own name (no label that hides the visible words). */}
          <span aria-hidden="true">{l.toUpperCase()}</span>
          <span className="cc-visually-hidden">{translate(l, `student.languageName.${l}`)}</span>
        </Button>
      ))}
    </div>
  );
}

/**
 * The one top bar (S47, D-266), the same on every screen of both layouts: on home Help with its word;
 * elsewhere Back with its word and Help as a round button with its name; then EN | TR. Pills are
 * 46 px (the owner accepted it for the top bar; every main action is at least 56 px). On a narrow phone
 * home's Listen (and on the narrowest also Help) keeps its name but not its word, so the bar stays one
 * row and its buttons stay where they are on every other screen (S47 review).
 */
function TopBar({ place, onBack, onHelp, lang, listen = null }: { place: 'home' | 'screen' | 'help' | 'none'; onBack: () => void; onHelp: () => void; lang: ReactNode; listen?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="cc-student__bar">
      {place === 'home' ? (
        <Button size="small" className="cc-student__pill cc-student__pill--word" onPress={onHelp} data-tour="help">
          <IconHelp />
          <span className="cc-student__pill-word">{t('help.link')}</span>
        </Button>
      ) : place === 'screen' || place === 'help' ? (
        // A worded pill: on a 320 px phone it turns round with its word as its name (S47 review).
        <Button size="small" className="cc-student__pill cc-student__pill--word" onPress={onBack} data-testid="student-back">
          <IconBack />
          <span className="cc-student__pill-word">{t('student.back')}</span>
        </Button>
      ) : (
        <span />
      )}
      <span className="cc-student__bar-end">
        {place === 'screen' ? (
          <Button size="small" className="cc-student__pill cc-student__pill--round" aria-label={t('help.link')} onPress={onHelp}>
            <IconHelp />
          </Button>
        ) : null}
        {lang}
        {listen}
      </span>
    </div>
  );
}

/** Listen's reading engine (`listen.ts`), a lazy chunk: loaded once the button is shown, kept for the next taps. */
type StartReading = (root: Element, locale: Locale, onDone: () => void) => () => void;
let readingEngine: StartReading | null = null;
let readingEngineLoad: Promise<StartReading> | null = null;
function loadReadingEngine(): Promise<StartReading> {
  readingEngineLoad ??= import('./listen.ts').then(
    (m) => (readingEngine = m.startReading),
    (e: unknown) => {
      readingEngineLoad = null; // a failed load is tried again on the next tap
      throw e;
    },
  );
  return readingEngineLoad;
}

/**
 * Listen (S47d, D-274): reads the screen aloud with the device's own voice; a second tap stops, and so
 * does going to another screen, subject or goal (`stopKey`) or changing the language. Hidden where the device has no
 * speech synthesis or no voice of its own for the page's language (D-287). On home it carries its word; elsewhere it is
 * round with its name, like Help. The reading engine is loaded as soon as the button is shown, so the
 * tap itself calls speak() (iOS Safari speaks only from inside a tap; S49, D-287); a tap before it has
 * loaded waits for it.
 */
function ListenButton({ round, stopKey }: { round: boolean; stopKey: string }) {
  const { t, locale } = useI18n();
  const has = useListenVoice(locale);
  const [reading, setReading] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  // Each start has its own number: a stop that comes before the engine has loaded cancels that start.
  const run = useRef(0);
  const halt = useCallback(() => {
    run.current += 1;
    stop.current?.();
    stop.current = null;
    setReading(false);
  }, []);
  useEffect(() => halt, [stopKey, locale, halt]);
  useEffect(() => {
    if (has) void loadReadingEngine().catch(() => undefined);
  }, [has]);
  if (!has) return null;
  const press = () => {
    if (reading) return halt();
    // While the tour is open its note is what the child is looking at: its title and words are read (D-359).
    const root = document.querySelector('[data-testid="tour"]') ?? document.querySelector('[data-testid="student-page"]');
    if (!root) return;
    const mine = ++run.current;
    setReading(true);
    const begin = (startReading: StartReading) => {
      if (run.current !== mine) return;
      stop.current = startReading(root, locale, () => {
        if (run.current !== mine) return;
        stop.current = null;
        setReading(false);
      });
    };
    if (readingEngine) return begin(readingEngine);
    void loadReadingEngine()
      .then(begin)
      .catch(() => setReading(false));
  };
  return (
    <Button
      size="small"
      variant={reading ? 'primary' : 'secondary'}
      className={`cc-student__pill${round ? ' cc-student__pill--round' : ' cc-student__pill--word'}`}
      aria-pressed={reading}
      aria-label={round ? t('student.listen') : undefined}
      onPress={press}
      data-testid="student-listen"
      data-tour="listen"
    >
      <IconSound />
      {round ? null : <span className="cc-student__pill-word">{t('student.listen')}</span>}
    </Button>
  );
}

/** Whether the device says it is online (`navigator.onLine` and its events). */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** The line on top of any screen while there is no connection (S47d, D-275): the page stays to look at. */
function OfflineLine() {
  const { t } = useI18n();
  return (
    <p className="cc-student__offline" role="status" data-testid="student-offline" data-cc-solid="">
      <IconCloudOff />
      <span>{t('student.offline')}</span>
    </p>
  );
}

/**
 * A page of its own in the student frame (S47d, D-275): loading aside, "link stopped", "could not open"
 * and "You left your page" share one calm card with a big icon. The h1 takes the focus when `focus` is
 * set (after Leave, the button that was pressed is gone).
 */
function SpecialPage({ testId, icon, title, body, alert = false, focus = false, children }: { testId: string; icon: ReactNode; title: string; body: string; alert?: boolean; focus?: boolean; children?: ReactNode }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) h1.current?.focus();
  }, [focus]);
  return (
    <main className="cc-page cc-student cc-student__special" data-testid={testId}>
      <section className="cc-card cc-stack cc-student__gone" role={alert ? 'alert' : undefined} data-cc-solid="">
        <span className="cc-student__special-icon" aria-hidden="true">
          {icon}
        </span>
        <h1 ref={h1} id={SCREEN_TITLE_ID} className="cc-h1" tabIndex={-1}>
          {title}
        </h1>
        <p>{body}</p>
        {children}
      </section>
    </main>
  );
}

/** Loading (S47d, D-275): while the link is exchanged and the page loads, instead of an empty screen. */
function Loading() {
  const { t } = useI18n();
  return (
    <main className="cc-page cc-student cc-student__special" data-testid="student-loading">
      <p className="cc-muted cc-student__loading" role="status" data-cc-solid="">
        {t('common.loading')}
      </p>
    </main>
  );
}

function LinkGone() {
  const { t } = useI18n();
  return <SpecialPage testId="student-link-gone" icon={<IconLink />} title={t('student.gone.title')} body={t('student.gone.body')} />;
}

/** After Leave (S47d, D-275): the device has forgotten the page; the card opens it again. No reload. */
function LeftPage() {
  const { t } = useI18n();
  return <SpecialPage testId="student-left" icon={<IconDoor />} title={t('student.left.title')} body={t('student.left.body')} focus />;
}

/** A tile on home: a real link to its screen; the points total with its star, or "{n} to do", on it (S47). */
function TileLink({ tile, subject, go, tour }: { tile: Tile; subject: string | null; go: NavApi['go']; tour?: string | undefined }) {
  const { t } = useI18n();
  const mark = tile.mark;
  return (
    <li>
      <NavLink to={{ screen: tile.screen, subject }} go={go} className="cc-menu-tile cc-student-tile" testId={`student-tile-${tile.screen}`} data-tour={tour}>
        {mark?.kind === 'points' ? (
          <span className="cc-student-tile__icon cc-student-tile__icon--points" aria-hidden="true">
            <IconStar />
            <span>{mark.total}</span>
          </span>
        ) : (
          <span className="cc-student-tile__icon" data-tile={tile.screen}>
            <tile.Icon />
          </span>
        )}
        <span className="cc-student-tile__label">{t(tile.label)}</span>
        {mark?.kind === 'points' ? <span className="cc-visually-hidden">{t('studentPoints.total', { count: mark.total })}</span> : null}
        {mark?.kind === 'todo' ? <span className="cc-chip cc-student-tile__todo">{t('student.tile.todo', { n: mark.count })}</span> : null}
        {tile.isNew ? <span className="cc-chip cc-chip--success cc-student-tile__new">{t('student.tile.new')}</span> : null}
      </NavLink>
    </li>
  );
}

/** The "Saved" line a finished save leaves on the screen the child returns to (D-270). */
function SavedLine({ text }: { text: string | null }) {
  return text ? (
    <p className="cc-student__saved" role="status" data-testid="student-saved" data-cc-solid="">
      <IconCheck />
      <span>{text}</span>
    </p>
  ) : null;
}

/**
 * The place of the theme's strip and idle mascot (S56d, D-328): the strip from Balanced, the mascot at Full. The
 * box is there before its chunk has loaded, and while an imported theme is on its way, so the greeting under it
 * does not move.
 */
export function ThemeStrip() {
  const theme = useTheme();
  const level = useDecoLevel();
  const waiting = useThemeWaiting();
  const scene = slotPicture(theme, 'scene.strip', level);
  const mascot = level === 'full' && slotPicture(theme, 'mascot.idle', level) !== null;
  if (waiting && level !== 'calm') return <div className="cc-student-strip" aria-hidden="true" />;
  if (!scene && !mascot) return null;
  return (
    <Suspense fallback={<div className="cc-student-strip" aria-hidden="true" />}>
      <StudentStrip scene={scene} mascot={mascot} />
    </Suspense>
  );
}

function Home({ page, subject, view, tiles, onSubject, go, saved, onLeave, tour }: { tour: ReactNode; page: StudentPage; subject: StudentPage['subjects'][number] | null; view: StudentPageView; tiles: Tile[]; onSubject: (id: string) => void; go: NavApi['go']; saved: string | null; onLeave: () => void }) {
  const { t, locale } = useI18n();
  const subjectId = subject?.subjectId ?? null;
  const goals = subject?.sections.find((s) => s.key === 'goals')?.data as StudentGoalsSection | undefined;
  const homeGoal = goals?.goals.find((g) => g.id === goals.homeGoalId) ?? null;
  return (
    <>
      <ThemeStrip />
      <header className="cc-row cc-student__head" data-cc-solid="">
        <Avatar
          name={page.student.fullName}
          hue={page.student.avatarHue}
          initials={page.student.initials}
          size="lg"
          spec={page.avatar.spec ?? (page.avatar.fallback === 'generated' ? page.avatar.generated : null)}
          pictureUrl={page.avatar.picture.approvedUrl}
        />
        <div className="cc-stack cc-student__who">
          <h1 id={SCREEN_TITLE_ID} className="cc-h1" tabIndex={-1}>
            {t('student.hello', { name: page.student.fullName })}
          </h1>
          {page.className ? (
            <p className="cc-muted">
              {t('student.className', { name: page.className })}
              {subject && page.subjects.length === 1 ? ` · ${pickText(subject.name, locale)}` : ''}
            </p>
          ) : null}
        </div>
      </header>
      <SavedLine text={saved} />
      {tour}
      {page.subjects.length > 1 ? (
        <div className="cc-student__subjects" role="group" aria-label={t('student.home.subject')} data-testid="student-subjects" data-cc-solid="">
          {page.subjects.map((s) => (
            <Button key={s.subjectId} variant={s.subjectId === subjectId ? 'primary' : 'secondary'} aria-pressed={s.subjectId === subjectId} onPress={() => onSubject(s.subjectId)}>
              {s.subjectId === subjectId ? <IconCheck /> : null}
              {pickText(s.name, locale)}
            </Button>
          ))}
        </div>
      ) : null}
      {page.subjects.length === 0 ? (
        <p className="cc-card" data-cc-solid="">
          {t('student.nothingYet')}
        </p>
      ) : null}
      {goals && subjectId ? (
        <>
          {homeGoal ? <GoalCard goal={homeGoal} data={goals} subjectId={subjectId} go={go} hero /> : null}
          {/* No goal to work on (none yet, or all achieved or archived): one next step (S47 fifth review). */}
          {homeGoal ? null : <NoGoals data={goals} subjectId={subjectId} go={go} canAdd={goals.canWrite && view.newGoal} />}
          {goals.goals.length ? (
            <p className="cc-student__all">
              <NavLink to={{ screen: 'goals', subject: subjectId }} go={go} className="cc-student__all-link" testId="student-all-goals">
                {t('student.home.allGoals', { n: goals.goals.length })}
                <IconNext />
              </NavLink>
            </p>
          ) : goals.feedback.length ? (
            // No goal, but the teacher wrote to the child: "From my teacher" lives on My goals (S47 review).
            <p className="cc-student__all">
              <NavLink to={{ screen: 'goals', subject: subjectId }} go={go} className="cc-student__all-link" testId="student-teacher-feedback">
                {t('student.goals.fromTeacher')}
                <IconNext />
              </NavLink>
            </p>
          ) : null}
        </>
      ) : null}
      {tiles.length ? (
        <nav aria-labelledby="student-tiles-title">
          <h2 id="student-tiles-title" className="cc-h2" data-cc-solid="">
            {t('student.home.tiles')}
          </h2>
          <ul className="cc-student-tiles">
            {tiles.map((tile, i) => (
              <TileLink key={tile.screen} tile={tile} subject={subjectId} go={go} tour={i === 0 ? 'tile' : undefined} />
            ))}
          </ul>
        </nav>
      ) : null}
      <footer className="cc-stack cc-student__foot" data-cc-solid="">
        <p className="cc-muted">{t('student.privacy')}</p>
        {/* Leave asks first (S47d, D-275): coming back needs the card. */}
        <InlineConfirmButton
          size="small"
          variant="ghost"
          destructive={false}
          message={t('student.leaveAsk')}
          confirmLabel={t('student.leaveYes')}
          cancelLabel={t('student.leaveNo')}
          onConfirm={onLeave}
          data-testid="student-leave"
        >
          <IconDoor />
          {t('student.leave')}
        </InlineConfirmButton>
      </footer>
    </>
  );
}

/** A screen under the home screen: the subject (when there are several), the screen's h1 and the "Saved" line. */
function ScreenFrame({ title, subjectName, saved, children }: { title: string; subjectName: string | null; saved?: string | null; children: ReactNode }) {
  return (
    <>
      {subjectName ? (
        <p className="cc-student__nav" data-cc-solid="">
          <span className="cc-chip">{subjectName}</span>
        </p>
      ) : null}
      <h1 id={SCREEN_TITLE_ID} className="cc-h1 cc-student__title" tabIndex={-1} data-cc-solid="">
        {title}
      </h1>
      <SavedLine text={saved ?? null} />
      {children}
    </>
  );
}

function Page({ onLanguage, onThemeKnown, nav, lang, onLeft, firstVisit }: { firstVisit: boolean; onLanguage: (l: ClassLanguage) => void; onThemeKnown: () => void; nav: NavApi; lang: ReactNode; onLeft: () => void }) {
  const { t, locale } = useI18n();
  const online = useOnline();
  const q = useQuery({ queryKey: STUDENT_PAGE_KEY, queryFn: () => call(studentPage, {}) });
  useEffect(() => {
    readTestSignal(q.data);
    // The class switches are applied before anything is celebrated (the celebration effect below runs after this one).
    if (q.data) setDisplay({ theme: q.data.theme, classAnimations: q.data.display.animations, classSounds: q.data.display.sounds, soundVolume: q.data.display.soundVolume, simpleLook: q.data.display.simpleLook === true });
    if (q.data) onLanguage(q.data.language);
    // Also when the page cannot be read: its message then stands on the default theme.
    if (q.data || q.isError) onThemeKnown();
  }, [q.data, q.isError, onLanguage, onThemeKnown]);
  // S26c (D-191): once the page has rendered, fetch the lazy writing screens; one opened after that renders at once.
  const loaded = Boolean(q.data);
  // S47c: the Simple screens only when a subject of this page is Simple.
  const anySimple = Boolean(q.data?.subjects.some((s) => s.page.layout === 'simple'));
  useEffect(() => {
    if (loaded) void preloadWritingScreens();
  }, [loaded]);
  useEffect(() => {
    if (anySimple) void preloadSimpleScreens();
  }, [anySimple]);
  // New achievements (D-122) and new Class Points rewards (S38d) are celebrated on whichever screen the page opens, in ONE celebration.
  const sectionsOf = q.data?.subjects ?? [];
  useCelebrateNew(
    sectionsOf.flatMap((s) => s.sections.flatMap((x) => (x.key === 'achievements' ? [{ subjectId: s.subjectId, data: x.data }] : []))),
    sectionsOf.flatMap((s) => s.sections.flatMap((x) => (x.key === 'classPoints' ? [{ data: x.data }] : []))),
    q.data?.language ?? null,
  );
  // A celebration belongs to this child's page: it ends when the child leaves, the link stops, or the device
  // opens another child's (S56c, D-326).
  const linkGone = q.error instanceof ApiError && q.error.status === 401;
  useAudience('screen', q.data && !linkGone ? `student:${q.data.student.fullName}:${q.data.student.avatarHue}` : '');
  // Every screen change (not the first one) starts at the top with the focus on the screen's h1.
  const { screen, step } = nav.nav;
  // The well-done card (S47c) is a screen of its own for the focus: its title, then the screen's under it.
  const card = nav.card !== null;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo?.(0, 0);
    document.getElementById(SCREEN_TITLE_ID)?.focus({ preventScroll: true });
  }, [screen, step, card]);
  // A save that could not be done belongs to the screen it was tried on (D-275).
  useEffect(() => setSaveFailure(null), [screen, step, card]);
  useEffect(() => () => setSaveFailure(null), []);
  // The tour (D-359) belongs to home. The offer of the first visit is gone once the child has opened something;
  // a tour that runs waits (in memory only: Page's own state) and goes on at the next stop back on home.
  const [tour, setTour] = useState<'off' | 'offer' | 'run'>(firstVisit ? 'offer' : 'off');
  const [tourAt, setTourAt] = useState<string | null>(null);
  const [Tour, setTourView] = useState<TourView | null>(() => tourView);
  const [tourFailed, setTourFailed] = useState(false);
  const screenNow = useRef<Screen | null>(screen);
  useEffect(() => {
    if (screenNow.current === 'home' && screen !== 'home') setTour((s) => (s === 'offer' ? 'off' : s));
    screenNow.current = screen;
    setTourFailed(false);
  }, [screen]);
  useEffect(
    () => () => {
      screenNow.current = null;
    },
    [],
  );
  useEffect(() => {
    if (linkGone) setTour('off');
  }, [linkGone]);
  useEffect(() => {
    if (!firstVisit) return;
    let here = true;
    void loadTour().then(
      (view) => here && setTourView(() => view),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [firstVisit]);
  const startTour = () => {
    setTourFailed(false);
    void loadTour().then(
      (view) => {
        // The child has gone somewhere else while it was loading.
        if (screenNow.current !== 'help') return;
        setTourView(() => view);
        setTourAt(null);
        setTour('run');
        nav.go({ screen: 'home', subject: nav.nav.subject });
      },
      () => setTourFailed(true),
    );
  };
  const help = () => nav.go({ screen: 'help', subject: nav.nav.subject });
  // Leave (D-275): the device forgets the session, then "You left your page". Only a request that got
  // no answer keeps the child here, with "You have not left yet." and Try again (S49, D-290: the
  // session cookie is still on the device, so "You left" would not be true); any answer (also "this
  // link no longer works") leaves. Leave is tried again by itself when the device is back online.
  const leave = async () => {
    setSaveFailure(null);
    try {
      await call(leaveStudentSession, {});
    } catch (err) {
      if (couldNotReach(err)) {
        setSaveFailure({ retry: () => void leave(), leave: true });
        return;
      }
    }
    onLeft();
  };
  /**
   * The view a screen was opened with (S49, D-298): a teacher who switches the layout while a child types on a screen must not
   * swap that screen for the other layout's (its words would go). The screen keeps it until the child leaves it; home and the
   * tiles follow the teacher at once, and the server checks every save against the settings as they are now.
   */
  const heldView = useRef<{ key: string; view: StudentPageView } | null>(null);
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const leaveWaiting = useSaveFailure()?.leave === true;
  useEffect(() => {
    if (!leaveWaiting) return;
    const again = () => void leaveRef.current();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [leaveWaiting]);
  const listenFor = (on: boolean, round: boolean) => (on ? <ListenButton round={round} stopKey={`${screen}|${nav.nav.subject ?? ''}|${nav.nav.goal ?? ''}|${step}|${card ? 1 : 0}|${tour === 'run' ? tourAt : ''}`} /> : null);
  const bar = (place: 'home' | 'screen' | 'help' | 'none', listen = false) => <TopBar place={place} onBack={() => nav.back()} onHelp={help} lang={lang} listen={listenFor(listen, place !== 'home')} />;
  // No connection (D-275): the device says so, or the last refresh of the page could not reach the server.
  const offline = !online || q.error instanceof TypeError;

  // Only a refused link (401) takes the page away. A refetch that fails for another reason (the connection dropped, a busy server)
  // keeps the screen the child is on, with what they typed; a first load that fails offers "Try again" (FR2).
  if (linkGone)
    return (
      <>
        {bar('none')}
        <LinkGone />
      </>
    );
  if (!q.data)
    return (
      <>
        {bar('none')}
        {q.error && !q.isFetching ? <TryAgain onRetry={() => void q.refetch()} /> : <Loading />}
      </>
    );
  const page = q.data;
  const remembered = readSubject();
  const subject = page.subjects.find((s) => s.subjectId === nav.nav.subject) ?? page.subjects.find((s) => s.subjectId === remembered) ?? page.subjects[0] ?? null;
  // The subject's page view (S47, D-260): the teacher's tiles and order; a tile off is a feature off (D-262).
  const view = subject ? subject.page : FULL_VIEW;
  // No subject yet (no teaching context): My avatar is still a tile, as before S47 (S47 review).
  const tiles = tilesOf(subject?.sections ?? [], view);
  const screens = subject ? screensOf(subject.sections, view) : [];
  const avatarOn = homeOrder(view).includes('avatar');
  const placeKey = `${screen}|${subject?.subjectId ?? ''}|${nav.nav.goal ?? ''}`;
  if (heldView.current?.key !== placeKey) heldView.current = { key: placeKey, view };
  const screenView = heldView.current.view;
  const subjectName = subject && page.subjects.length > 1 ? pickText(subject.name, locale) : null;
  const target = screens.find((x) => x.screen === screen);
  let content: ReactNode;
  let shown: Screen = screen;
  if (screen === 'help')
    content = (
      <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
        {/* The guide's h1 is this screen's title; it takes the focus when it has loaded (lazy). */}
        <HelpPanel
          guide="student"
          onClose={() => nav.back()}
          titleId={SCREEN_TITLE_ID}
          underTitle={
            <>
              <Button variant="primary" className="cc-help__tour" onPress={startTour} data-testid="student-tour">
                {t('tour.student.again')}
              </Button>
              {tourFailed ? <p role="alert">{t('tour.student.failed')}</p> : null}
            </>
          }
        />
      </Suspense>
    );
  else if (screen === 'avatar' && avatarOn)
    content = (
      <ScreenFrame title={t('student.tile.avatar')} subjectName={null} saved={nav.saved}>
        {/* The avatar screen follows the layout of the subject it was opened from (S47c, D-272). */}
        <AvatarPanel
          info={page.avatar}
          name={page.student.fullName}
          titleId={SCREEN_TITLE_ID}
          subjectId={subject?.subjectId}
          mode={screenView.layout}
          onPicture={() => nav.go({ screen: 'avatarPicture', subject: nav.nav.subject })}
          // A save ends with the "Saved" line (Full) or the well-done card (Simple), never a toast (S47 review).
          onSaved={(line) => nav.finish({ screen: 'avatar', subject: nav.nav.subject }, line, { card: screenView.layout === 'simple' })}
        />
      </ScreenFrame>
    );
  else if (screen === 'avatarPicture' && avatarOn && page.avatar.picture.state !== 'off')
    content = (
      <ScreenFrame title={t('avatar.picture.title')} subjectName={null} saved={nav.saved}>
        <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
          <AvatarPictureScreen info={page.avatar.picture} name={page.student.fullName} subjectId={subject?.subjectId} />
        </Suspense>
      </ScreenFrame>
    );
  else if (target && subject)
    content = (
      <ScreenFrame title={t(target.label)} subjectName={subjectName} saved={nav.saved}>
        {/* S26c (D-191): the writing screens are lazy chunks; this fallback shows only before their preload has arrived. */}
        <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
          {target.render({ subjectId: subject.subjectId, media: page.media, nav: nav.nav, go: nav.go, finish: nav.finish, back: nav.back, showCard: nav.showCard, titleId: SCREEN_TITLE_ID, view: screenView })}
        </Suspense>
      </ScreenFrame>
    );
  else {
    shown = 'home';
    content = (
      <Home
        page={page}
        subject={subject}
        view={view}
        tiles={tiles}
        go={nav.go}
        saved={nav.saved}
        tour={
          tour === 'off' || !Tour ? null : <Tour running={tour === 'run'} homeId={SCREEN_TITLE_ID} after={tourAt} onStart={() => setTour('run')} onStop={setTourAt} onEnd={() => setTour('off')} />
        }
        onSubject={(id) => {
          saveSubject(id);
          nav.go({ screen: 'home', subject: id }, { replace: true });
        }}
        onLeave={() => void leave()}
      />
    );
  }
  // After a save in Simple: the well-done card in place of the screen; Back or OK show the screen (D-271).
  if (nav.card !== null)
    return (
      <>
        <TopBar place="screen" onBack={nav.closeCard} onHelp={help} lang={lang} listen={listenFor(view.listen, true)} />
        <main className="cc-page cc-student cc-stack" data-testid="student-page" data-screen="done" data-layout={view.layout}>
          {offline ? <OfflineLine /> : null}
          <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
            <DoneCard page={page} message={nav.card} titleId={SCREEN_TITLE_ID} onOk={nav.closeCard} />
          </Suspense>
        </main>
      </>
    );
  return (
    <>
      {bar(shown === 'home' ? 'home' : shown === 'help' ? 'help' : 'screen', view.listen)}
      <main className="cc-page cc-student cc-stack" data-testid="student-page" data-screen={shown} data-layout={shown === 'home' ? view.layout : screenView.layout}>
        {offline ? <OfflineLine /> : null}
        {content}
        <SaveFailed />
      </main>
    </>
  );
}

/** Outcome of posting the link's token: only a 401 means the link itself is refused; `first` is ok, on the child's first visit (D-359). */
export type OpenResult = 'ok' | 'first' | 'invalid' | 'retry';

export async function openLink(token: string): Promise<OpenResult> {
  try {
    const opened = await call(exchangeStudentLink, { token });
    if (!opened.firstVisit) return 'ok';
    // Fetched beside the page itself, so the offer does not push the page down late.
    void loadTour().catch(() => undefined);
    return 'first';
  } catch (e) {
    return e instanceof ApiError && e.status === 401 ? 'invalid' : 'retry';
  }
}

function TryAgain({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <SpecialPage testId="student-link-retry" icon={<IconCloudOff />} title={t('student.retry.title')} body={t('student.retry.body')} alert>
      <Button variant="primary" size="big" className="cc-student-wide" onPress={onRetry}>
        {t('student.retry.button')}
      </Button>
    </SpecialPage>
  );
}

type OpenState = OpenResult | 'opening' | 'none' | 'left';

export function StudentApp({ token, open = openLink }: { token: string | null; open?: (token: string) => Promise<OpenResult> }) {
  const [state, setState] = useState<OpenState>(token ? 'opening' : 'none');
  const [attempt, setAttempt] = useState(0);
  // One exchange per attempt, also under StrictMode's double effects.
  const started = useRef(-1);
  useEffect(() => {
    if (!token || started.current === attempt) return;
    started.current = attempt;
    void open(token).then(setState);
  }, [token, attempt, open]);
  const retry = useCallback(() => {
    setState('opening');
    setAttempt((a) => a + 1);
  }, []);
  const [chosen, setChosen] = useState<Locale>(readStudentLocale);
  // The class language decides (S13a, D-099): its main language, or the student's pick when the class has two.
  const [classLang, setClassLang] = useState<ClassLanguage | null>(null);
  const locale = classLang ? displayLocale(classLang, chosen) : chosen;
  useEffect(() => setDisplay({ locale }), [locale]);
  const change = (l: Locale) => {
    setChosen(l);
    saveLocale(l);
  };
  const nav = useStudentNav();
  const qc = useQueryClient();
  // After Leave (D-275): nothing of the page stays in memory or in the address; no reload.
  const onLeft = useCallback(() => {
    qc.clear();
    window.history.replaceState(null, '', window.location.pathname);
    setState('left');
  }, [qc]);
  const twoLanguages = !classLang || classLang.secondLanguageEnabled;
  const onLanguage = useCallback((l: ClassLanguage) => setClassLang((old) => (old && old.mainLanguage === l.mainLanguage && old.secondLanguageEnabled === l.secondLanguageEnabled ? old : l)), []);
  // Until the child's page says which theme it has, no pattern: it would be the default theme's picture, loaded for
  // nothing by every child whose class has another one (D-328). An imported theme has none either until it is here (`themeOf`).
  const [themeKnown, setThemeKnown] = useState(false);
  const onThemeKnown = useCallback(() => setThemeKnown(true), []);
  const message = state === 'left' || state === 'invalid' || state === 'retry';
  const lang = twoLanguages ? <LanguageSwitch locale={locale} onChange={change} /> : null;
  const plainBar = <TopBar place="none" onBack={nav.back} onHelp={() => undefined} lang={lang} />;
  return (
    <I18nProvider locale={locale}>
      {themeKnown || message ? <ThemeBackdrop /> : null}
      {state === 'opening' ? (
        <>
          {plainBar}
          <Loading />
        </>
      ) : state === 'left' ? (
        <>
          {plainBar}
          <LeftPage />
        </>
      ) : state === 'invalid' ? (
        <>
          {plainBar}
          <LinkGone />
        </>
      ) : state === 'retry' ? (
        <>
          {plainBar}
          <TryAgain onRetry={retry} />
        </>
      ) : (
        <Page onLanguage={onLanguage} onThemeKnown={onThemeKnown} nav={nav} lang={lang} onLeft={onLeft} firstVisit={state === 'first'} />
      )}
      <Toaster />
      {/* The student's own new achievements are celebrated on their page (S13c, D-122). */}
      <CelebrationLayer themeKnown={themeKnown} />
    </I18nProvider>
  );
}

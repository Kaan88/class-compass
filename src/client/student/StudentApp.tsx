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
 * - Language: English by default; the EN/TR switch is remembered on this device only (localStorage).
 * - Theme: the student's class theme.
 * - A refused or revoked link (401) shows a friendly "this link no longer works" page (STU-3). A busy
 *   server (429), a server error or no connection shows "try again" instead: the token is kept in
 *   memory (never stored) so the student can retry without the link, which has left the address bar.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { studentPage, type StudentGoalsSection, type StudentPage } from '../../shared/contracts/goals.ts';
import { exchangeStudentLink, leaveStudentSession } from '../../shared/contracts/links.ts';
import { pickText, translate, type Locale } from '../../shared/i18n/index.ts';
import { ApiError, call } from '../lib/api.ts';
import { setDisplay } from '../lib/display.ts';
import { I18nProvider, useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { Toaster } from '../ui/Feedback.tsx';
import { IconBack, IconBook, IconCheck, IconNext, IconStar } from '../ui/icons.tsx';
import { Avatar } from '../ui/Students.tsx';
import { ThemeBackdrop, ThemeIllustration } from '../ui/Mascot.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';
import { CelebrationLayer } from '../themes/Celebration.tsx';
import { AvatarPanel } from './AvatarPanel.tsx';
import { useCelebrateNew } from './PointsCelebration.ts';
import { useStudentNav, type NavApi, type Screen } from './nav.ts';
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
 * 46 px (the owner accepted it for the top bar; every main action is at least 56 px).
 */
function TopBar({ place, onBack, onHelp, lang }: { place: 'home' | 'screen' | 'help' | 'none'; onBack: () => void; onHelp: () => void; lang: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="cc-student__bar">
      {place === 'home' ? (
        <Button size="small" className="cc-student__pill" onPress={onHelp}>
          <IconBook />
          {t('help.link')}
        </Button>
      ) : place === 'screen' || place === 'help' ? (
        <Button size="small" className="cc-student__pill" onPress={onBack} data-testid="student-back">
          <IconBack />
          {t('student.back')}
        </Button>
      ) : (
        <span />
      )}
      <span className="cc-student__bar-end">
        {place === 'screen' ? (
          <Button size="small" className="cc-student__pill cc-student__pill--round" aria-label={t('help.link')} onPress={onHelp}>
            <IconBook />
          </Button>
        ) : null}
        {lang}
      </span>
    </div>
  );
}

function LinkGone() {
  const { t } = useI18n();
  return (
    <main className="cc-page cc-student" data-testid="student-link-gone">
      <section className="cc-card cc-stack cc-student__gone">
        <ThemeIllustration name="emptyState" width={160} />
        <h1 className="cc-h1">{t('student.gone.title')}</h1>
        <p>{t('student.gone.body')}</p>
      </section>
    </main>
  );
}

/** A tile on home: a real link to its screen; the points total with its star, or "{n} to do", on it (S47). */
function TileLink({ tile, subject, go }: { tile: Tile; subject: string | null; go: NavApi['go'] }) {
  const { t } = useI18n();
  const mark = tile.mark;
  return (
    <li>
      <NavLink to={{ screen: tile.screen, subject }} go={go} className="cc-menu-tile cc-student-tile" testId={`student-tile-${tile.screen}`}>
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
    <p className="cc-student__saved" role="status" data-testid="student-saved">
      <IconCheck />
      <span>{text}</span>
    </p>
  ) : null;
}

function Home({ page, subject, view, tiles, onSubject, go, saved }: { page: StudentPage; subject: StudentPage['subjects'][number] | null; view: StudentPageView; tiles: Tile[]; onSubject: (id: string) => void; go: NavApi['go']; saved: string | null }) {
  const { t, locale } = useI18n();
  const subjectId = subject?.subjectId ?? null;
  const goals = subject?.sections.find((s) => s.key === 'goals')?.data as StudentGoalsSection | undefined;
  const homeGoal = goals?.goals.find((g) => g.id === goals.homeGoalId) ?? null;
  return (
    <>
      <header className="cc-row cc-student__head">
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
      {page.subjects.length > 1 ? (
        <div className="cc-student__subjects" role="group" aria-label={t('student.home.subject')} data-testid="student-subjects">
          {page.subjects.map((s) => (
            <Button key={s.subjectId} variant={s.subjectId === subjectId ? 'primary' : 'secondary'} aria-pressed={s.subjectId === subjectId} onPress={() => onSubject(s.subjectId)}>
              {s.subjectId === subjectId ? <IconCheck /> : null}
              {pickText(s.name, locale)}
            </Button>
          ))}
        </div>
      ) : null}
      {page.subjects.length === 0 ? <p className="cc-card">{t('student.nothingYet')}</p> : null}
      {goals && subjectId ? (
        <>
          {homeGoal ? <GoalCard goal={homeGoal} data={goals} subjectId={subjectId} go={go} hero /> : null}
          {goals.goals.length === 0 ? <NoGoals data={goals} subjectId={subjectId} go={go} canAdd={goals.canWrite && view.newGoal} /> : null}
          {goals.goals.length ? (
            <p className="cc-student__all">
              <NavLink to={{ screen: 'goals', subject: subjectId }} go={go} className="cc-student__all-link" testId="student-all-goals">
                {t('student.home.allGoals', { n: goals.goals.length })}
                <IconNext />
              </NavLink>
            </p>
          ) : null}
        </>
      ) : null}
      {tiles.length ? (
        <nav aria-labelledby="student-tiles-title">
          <h2 id="student-tiles-title" className="cc-h2">
            {t('student.home.tiles')}
          </h2>
          <ul className="cc-student-tiles">
            {tiles.map((tile) => (
              <TileLink key={tile.screen} tile={tile} subject={subjectId} go={go} />
            ))}
          </ul>
        </nav>
      ) : null}
      <footer className="cc-stack cc-student__foot">
        <p className="cc-muted">{t('student.privacy')}</p>
        <Button size="small" variant="ghost" onPress={() => void call(leaveStudentSession, {}).finally(() => window.location.reload())}>
          {t('student.leave')}
        </Button>
      </footer>
    </>
  );
}

/** A screen under the home screen: the subject (when there are several), the screen's h1 and the "Saved" line. */
function ScreenFrame({ title, subjectName, saved, children }: { title: string; subjectName: string | null; saved?: string | null; children: ReactNode }) {
  return (
    <>
      {subjectName ? (
        <p className="cc-student__nav">
          <span className="cc-chip">{subjectName}</span>
        </p>
      ) : null}
      <h1 id={SCREEN_TITLE_ID} className="cc-h1 cc-student__title" tabIndex={-1}>
        {title}
      </h1>
      <SavedLine text={saved ?? null} />
      {children}
    </>
  );
}

function Page({ onLanguage, nav, lang }: { onLanguage: (l: ClassLanguage) => void; nav: NavApi; lang: ReactNode }) {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: STUDENT_PAGE_KEY, queryFn: () => call(studentPage, {}) });
  useEffect(() => {
    // The class switches are applied before anything is celebrated (the celebration effect below runs after this one).
    if (q.data) setDisplay({ theme: q.data.theme, classAnimations: q.data.display.animations, classSounds: q.data.display.sounds, soundVolume: q.data.display.soundVolume });
    if (q.data) onLanguage(q.data.language);
  }, [q.data, onLanguage]);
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
  const help = () => nav.go({ screen: 'help', subject: nav.nav.subject });
  const bar = (place: 'home' | 'screen' | 'help' | 'none') => <TopBar place={place} onBack={() => nav.back()} onHelp={help} lang={lang} />;

  // Only a refused link (401) takes the page away. A refetch that fails for another reason (the connection dropped, a busy server)
  // keeps the screen the child is on, with what they typed; a first load that fails offers "Try again" (FR2).
  if (q.error instanceof ApiError && q.error.status === 401)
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
        {q.error && !q.isFetching ? <TryAgain onRetry={() => void q.refetch()} /> : <p className="cc-page cc-muted">{t('common.loading')}</p>}
      </>
    );
  const page = q.data;
  const remembered = readSubject();
  const subject = page.subjects.find((s) => s.subjectId === nav.nav.subject) ?? page.subjects.find((s) => s.subjectId === remembered) ?? page.subjects[0] ?? null;
  // The subject's page view (S47, D-260): the teacher's tiles and order; a tile off is a feature off (D-262).
  const view = subject ? subject.page : FULL_VIEW;
  const tiles = subject ? tilesOf(subject.sections, view) : [];
  const screens = subject ? screensOf(subject.sections, view) : [];
  const avatarOn = homeOrder(view).includes('avatar');
  const subjectName = subject && page.subjects.length > 1 ? pickText(subject.name, locale) : null;
  const target = screens.find((x) => x.screen === screen);
  let content: ReactNode;
  let shown: Screen = screen;
  if (screen === 'help')
    content = (
      <Suspense fallback={<p className="cc-muted">{t('common.loading')}</p>}>
        {/* The guide's h1 is this screen's title; it takes the focus when it has loaded (lazy). */}
        <HelpPanel guide="student" onClose={() => nav.back()} titleId={SCREEN_TITLE_ID} />
      </Suspense>
    );
  else if (screen === 'avatar' && avatarOn)
    content = (
      <ScreenFrame title={t('student.tile.avatar')} subjectName={null} saved={nav.saved}>
        {/* The avatar screen follows the layout of the subject it was opened from (S47c, D-272). */}
        <AvatarPanel info={page.avatar} name={page.student.fullName} titleId={SCREEN_TITLE_ID} subjectId={subject?.subjectId} mode={view.layout} onPicture={() => nav.go({ screen: 'avatarPicture', subject: nav.nav.subject })} />
      </ScreenFrame>
    );
  else if (screen === 'avatarPicture' && avatarOn && page.avatar.picture.state !== 'off')
    content = (
      <ScreenFrame title={t('avatar.picture.title')} subjectName={null} saved={nav.saved}>
        <Suspense fallback={<p className="cc-muted">{t('common.loading')}</p>}>
          <AvatarPictureScreen info={page.avatar.picture} name={page.student.fullName} subjectId={subject?.subjectId} />
        </Suspense>
      </ScreenFrame>
    );
  else if (target && subject)
    content = (
      <ScreenFrame title={t(target.label)} subjectName={subjectName} saved={nav.saved}>
        {/* S26c (D-191): the writing screens are lazy chunks; this fallback shows only before their preload has arrived. */}
        <Suspense fallback={<p className="cc-muted">{t('common.loading')}</p>}>
          {target.render({ subjectId: subject.subjectId, media: page.media, nav: nav.nav, go: nav.go, finish: nav.finish, back: nav.back, showCard: nav.showCard, titleId: SCREEN_TITLE_ID, view })}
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
        onSubject={(id) => {
          saveSubject(id);
          nav.go({ screen: 'home', subject: id }, { replace: true });
        }}
      />
    );
  }
  // After a save in Simple: the well-done card in place of the screen; Back or OK show the screen (D-271).
  if (nav.card !== null)
    return (
      <>
        <TopBar place="screen" onBack={nav.closeCard} onHelp={help} lang={lang} />
        <main className="cc-page cc-student cc-stack" data-testid="student-page" data-screen="done" data-layout={view.layout}>
          <Suspense fallback={<p className="cc-muted">{t('common.loading')}</p>}>
            <DoneCard page={page} message={nav.card} titleId={SCREEN_TITLE_ID} onOk={nav.closeCard} />
          </Suspense>
        </main>
      </>
    );
  return (
    <>
      {bar(shown === 'home' ? 'home' : shown === 'help' ? 'help' : 'screen')}
      <main className="cc-page cc-student cc-stack" data-testid="student-page" data-screen={shown} data-layout={view.layout}>
        {content}
      </main>
    </>
  );
}

/** Outcome of posting the link's token: only a 401 means the link itself is refused. */
export type OpenResult = 'ok' | 'invalid' | 'retry';

export async function openLink(token: string): Promise<OpenResult> {
  try {
    await call(exchangeStudentLink, { token });
    return 'ok';
  } catch (e) {
    return e instanceof ApiError && e.status === 401 ? 'invalid' : 'retry';
  }
}

function TryAgain({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="cc-page cc-student" data-testid="student-link-retry">
      <section className="cc-card cc-stack cc-student__gone" role="alert">
        <h1 className="cc-h1">{t('student.retry.title')}</h1>
        <p>{t('student.retry.body')}</p>
        <div>
          <Button variant="primary" onPress={onRetry}>
            {t('student.retry.button')}
          </Button>
        </div>
      </section>
    </main>
  );
}

type OpenState = OpenResult | 'opening' | 'none';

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
  const twoLanguages = !classLang || classLang.secondLanguageEnabled;
  const onLanguage = useCallback((l: ClassLanguage) => setClassLang((old) => (old && old.mainLanguage === l.mainLanguage && old.secondLanguageEnabled === l.secondLanguageEnabled ? old : l)), []);
  const lang = twoLanguages ? <LanguageSwitch locale={locale} onChange={change} /> : null;
  const plainBar = <TopBar place="none" onBack={nav.back} onHelp={() => undefined} lang={lang} />;
  return (
    <I18nProvider locale={locale}>
      <ThemeBackdrop />
      {state === 'opening' ? (
        plainBar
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
        <Page onLanguage={onLanguage} nav={nav} lang={lang} />
      )}
      <Toaster />
      {/* The student's own new achievements are celebrated on their page (S13c, D-122). */}
      <CelebrationLayer />
    </I18nProvider>
  );
}

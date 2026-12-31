/**
 * Classroom (UX-1, DSH-1..8, LES-1..4). Entering it engages classroom mode and the PIN lock on this
 * device (PIN-6). Only classroom-safe data is loaded here. The class switcher picks the class+subject
 * (with a "lesson in progress" mark); the banner always names the class and shows the live local
 * date and day in the class timezone. Each context shows its running lesson (resumed from the
 * server after a refresh, reopen or class switch — never a new one, LES-2), the Start Lesson flow,
 * the End Lesson flow or the summary of the lesson just ended.
 *
 * S13a: the screen is shown in the class's language (D-099: main language, or the second one when it
 * is on and picked on this device), with a top bar naming the class on the left, a quote-of-the-day
 * slot in the centre and the date/time + a weather slot on the right (S13b fills the slots; empty
 * slots are not rendered). The Compact / Normal / Large size control of D-103 was removed in S27c
 * (D-195): the board sizes the student cards itself (D-177).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LessonState, LessonSummary } from '../../shared/contracts/lessons.ts';
import * as School from '../../shared/contracts/school.ts';
import { DEFAULT_THEME, isThemeKey } from '../../shared/themes.ts';
import { useThemeManifestList } from '../themes/custom.tsx';
import { formatDate, pickText, type MessageKey } from '../../shared/i18n/index.ts';
import { call } from '../lib/api.ts';
import { useAudience } from '../lib/audience.ts';
import { useClassLocale } from '../lib/classroomPrefs.ts';
import { setDisplay, useDisplay } from '../lib/display.ts';
import { I18nProvider, useI18n } from '../lib/i18n.tsx';
import { useOutboxStatus } from '../lib/outbox-client.ts';
import { useMe } from '../lib/session.ts';
import { LessonBoard } from '../modules/lessons/board/Board.tsx';
import { classLabel } from '../modules/lessons/labels.ts';
import { EndLessonFlow, hasEarlierRefusedEnd, LessonSummaryView, QueuedEndCard, refusedEndsOnDisplay, type EndDecisions, type EndDraft, type EndPart, type EndRefusal } from '../modules/lessons/EndLesson.tsx';
import { QueuedCancelCard } from '../modules/lessons/CancelLesson.tsx';
import { OverdueNote } from '../modules/lessons/OverdueNote.tsx';
import { endRemoveWords, serverNow, useActiveLessons, useLessonState, useQueuedCancel, useQueuedEnd, useQueuedStart, useServerOffset } from '../modules/lessons/lessonClient.ts';
import { emptyStartDraft, QueuedStartCard, StartLessonFlow, StartWarmup, type StartDraft } from '../modules/lessons/StartLesson.tsx';
import { useClassroomScreen } from '../lib/appWorker.ts';
import { setClassroomOpen } from '../lib/offlineClassroom.ts';
import { FullscreenButton } from '../modules/lessons/fullscreen.tsx';
import { preloadTimeUp } from '../modules/lessons/timeUp.ts';
import { BigButton, Button, buttonClass } from '../ui/Button.tsx';
import { EmptyState, OutboxAttentionTray, OutboxLockedNote, OutboxSaveBadge, registerCommandDescription } from '../ui/Feedback.tsx';
import { Toggle } from '../ui/Fields.tsx';
import { IconCalendar, IconCloudOff, IconLock, IconPlay } from '../ui/icons.tsx';
import { ClassSwitcher } from '../ui/Layout.tsx';
import { ClassroomTopBar } from '../ui/ClassroomTopBar.tsx';

const ACTIVE_KEY = 'cc.activeContext';
const readActive = () => {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
};

/** Server time, re-read every 30 s so the date/day roll over at local midnight without a reload (DSH-2). */
function useNow(intervalMs = 30_000) {
  const offset = useServerOffset();
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    setNow(serverNow());
    const h = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(h);
  }, [intervalMs, offset]);
  return now;
}

const COMMAND_TEXT: Record<string, MessageKey> = {
  'lesson.start': 'command.lesson.start',
  'lesson.setStage': 'command.lesson.setStage',
  'lesson.timer.start': 'command.lesson.timer',
  'lesson.timer.pause': 'command.lesson.timer',
  'lesson.timer.reset': 'command.lesson.timer',
  'lesson.timer.set': 'command.lesson.timer',
  'lesson.end': 'command.lesson.end',
  'lesson.cancel': 'command.lesson.cancel',
  'attendance.setDaily': 'command.attendance',
  'attendance.setLessonException': 'command.attendance',
  'attendance.markAllPresent': 'command.attendance',
  'counter.tap': 'command.counter.tap',
  'counter.void': 'command.counter.void',
  'counter.resetLessonBar': 'command.counter.reset',
  'counter.undoReset': 'command.counter.undoReset',
  'secret.draw': 'command.secret.draw',
  'secret.redraw': 'command.secret.redraw',
  'secret.reveal': 'command.secret.reveal',
  'secret.recordOutcome': 'command.secret.outcome',
  'grouping.apply': 'command.grouping.apply',
  'grouping.clear': 'command.grouping.clear',
  'grouping.shuffle': 'command.grouping.shuffle',
  'grouping.restore': 'command.grouping.restore',
  'grouping.move': 'command.grouping.move',
  'grouping.saveToOption': 'command.grouping.saveToOption',
  'lesson.setTopics': 'command.lesson.setTopics',
  'lesson.setDisplay': 'command.lesson.setDisplay',
  'lesson.stillTeaching': 'command.lesson.stillTeaching',
  'assistant.checkDuty': 'command.assistant.checkDuty',
  'lessonGoals.set': 'command.lessonGoals.set',
  'classPoints.chooseCharacter': 'classPoints.character.command',
  'classPoints.give': 'command.classPoints.give',
  'classPoints.undo': 'command.classPoints.undo',
};

/**
 * Screen state per class+subject, including the drafts of the Start / End Lesson flows, so switching
 * away and back restores exactly what this class showed and nothing typed for one class can be sent
 * for another (LES-4).
 */
type Mode =
  /** `kept`: End Lesson answers of a running lesson the teacher went back to (D-356); opened again, it starts at the class part. */
  | { kind: 'idle'; kept?: { lessonId: string; draft: EndDraft | null; decisions: EndDecisions } }
  | { kind: 'starting'; draft: StartDraft }
  /** `lesson`: as it was when End Lesson opened; the flow stays with its draft if the lesson ends underneath (S37). */
  | { kind: 'ending'; lessonId: string; lesson: LessonState; draft: EndDraft | null; decisions: EndDecisions; part?: EndPart; initialRefusal: EndRefusal | null; restored: string[] }
  | { kind: 'summary'; lessonId: string; summary: LessonSummary | null };

export const classroomContextsKey = ['classroom', 'contexts'] as const;

/**
 * What `?endLesson=<contextId>` asks for now (S37, D-218: the teacher home's "still running" notice):
 * an id that is not one of this teacher's class+subjects is dropped; otherwise switch to it, wait for
 * its lesson to be read, then open End Lesson for the running lesson; a lesson that ended meanwhile
 * just shows that class (its start screen).
 */
export function endLessonTarget(a: { wanted: string; ids: readonly string[]; activeId: string | null; lessonLoaded: boolean; lessonId: string | null }): 'clear' | 'switch' | 'wait' | 'open' {
  if (!a.ids.includes(a.wanted)) return 'clear';
  if (a.activeId !== a.wanted) return 'switch';
  if (!a.lessonLoaded) return 'wait';
  return a.lessonId ? 'open' : 'clear';
}

export function ClassroomPage() {
  const me = useMe();
  const { locale: own } = useI18n();
  const contexts = useQuery({ queryKey: classroomContextsKey, queryFn: () => call(School.myContexts, {}), enabled: Boolean(me?.hasPin) });
  const [activeId, setActiveId] = useState<string | null>(readActive);
  const list = useMemo(() => contexts.data?.contexts ?? [], [contexts.data]);
  const active = list.find((c) => c.id === activeId) ?? list[0] ?? null;
  // Save the published manifest for an offline restart even if nobody opened a theme picker.
  useThemeManifestList(Boolean(active && !isThemeKey(active.theme)), true);
  // The classroom speaks the class's language (D-099), not the teacher's own preference.
  const [classLocale, setClassLocale] = useClassLocale(active?.classId ?? null, active);
  return (
    <I18nProvider locale={classLocale ?? own}>
      <ClassroomScreen contexts={contexts} list={list} active={active} setActiveId={setActiveId} onLocale={setClassLocale} />
    </I18nProvider>
  );
}

function ClassroomScreen({
  contexts,
  list,
  active,
  setActiveId,
  onLocale,
}: {
  contexts: { isLoading: boolean; isSuccess: boolean; data?: { timeUpClip: boolean } | undefined };
  list: School.MyContext[];
  active: School.MyContext | null;
  setActiveId: (id: string) => void;
  onLocale: (l: 'en' | 'tr') => void;
}) {
  const { t, locale } = useI18n();
  const me = useMe();
  const navigate = useNavigate();
  const display = useDisplay();
  const now = useNow();
  const qc = useQueryClient();

  const activeLessons = useActiveLessons(Boolean(me?.hasPin));
  const inProgress = useMemo(() => new Set((activeLessons.data?.lessons ?? []).map((l) => l.contextId)), [activeLessons.data]);
  const lessonQ = useLessonState(active?.id ?? null);
  const lesson = lessonQ.data?.data.lesson ?? null;
  const closure = lessonQ.data?.data.today.closure ?? null;
  // Per-class screen state, so switching away and back keeps each class where it was (LES-4).
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const mode: Mode = (active && modes[active.id]) || { kind: 'idle' };
  const setMode = (id: string, m: Mode) => setModes((all) => ({ ...all, [id]: m }));
  /** Update a flow draft of one class; ignored once that class has left the flow. */
  const updateMode = (id: string, fn: (m: Mode) => Mode) => setModes((all) => ({ ...all, [id]: fn(all[id] ?? { kind: 'idle' }) }));

  const openEnd = (id: string, l: LessonState) => {
    const recovered = refusedEndsOnDisplay(outbox.rejected, id, l.id);
    updateMode(id, (m) => ({ kind: 'ending', lessonId: l.id, lesson: l, initialRefusal: recovered.refusal, restored: recovered.restored,
      decisions: m.kind === 'idle' && m.kept?.lessonId === l.id ? m.kept.decisions : new Map(),
      draft: m.kind === 'idle' && m.kept?.lessonId === l.id ? m.kept.draft ?? recovered.draft : recovered.draft }));
  };

  useEffect(() => {
    if (!active) return;
    const hasClip = contexts.data?.timeUpClip ?? false;
    // `=== true`: a class list cached offline before Simple look existed has no such field (S56f).
    setDisplay({ theme: active.theme, classAnimations: active.animationsEnabled, classSounds: active.soundsEnabled, soundVolume: active.soundVolume, timeUpSound: active.timeUpSound, timeUpClip: hasClip, simpleLook: active.simpleLook === true });
    preloadTimeUp(active.timeUpSound, hasClip);
  }, [active, contexts.data?.timeUpClip]);
  // The theme's scene and ambient layer are drawn only while the classroom screen shows (S17b, D-168).
  useEffect(() => {
    setDisplay({ classScreen: true });
    return () => setDisplay({ theme: DEFAULT_THEME, classAnimations: true, classSounds: true, soundVolume: 80, classScreen: false, simpleLook: false });
  }, []);

  // The needs-attention tray names the class of every refused command (LES-4).
  useEffect(() => {
    const labels = new Map(list.map((c) => [c.id, classLabel(c, locale)]));
    for (const [type, key] of Object.entries(COMMAND_TEXT)) {
      registerCommandDescription(type, (op) => t('command.inClass', { cls: (op.contextId ? labels.get(op.contextId) : undefined) ?? t('command.unknownClass'), action: t(key) }));
    }
  }, [list, locale, t]);

  // Polling pauses while this device has unsent commands; read the lesson again once they are out.
  const outbox = useOutboxStatus();
  useEffect(() => {
    if (outbox.pending === 0) void qc.invalidateQueries({ queryKey: ['classroom', 'lesson'] });
  }, [outbox.pending, qc]);

  // Offline cold start (S26b, D-190): while this screen is open its classroom data is copied to this
  // device; a start that waits in the outbox is shown as saved.
  useEffect(() => {
    setClassroomOpen(true);
    return () => setClassroomOpen(false);
  }, []);
  const queuedStart = useQueuedStart(active?.id ?? null, me?.id ?? null);
  const queuedEnd = useQueuedEnd(active?.id ?? null, me?.id ?? null);
  const queuedCancel = useQueuedCancel(active?.id ?? null, me?.id ?? null);
  const cancelQueued = Boolean(lesson && queuedCancel && queuedCancel.lessonId === lesson.id);
  /** The lesson's end or its cancel waits in the outbox: its board is not shown. */
  const endQueued = cancelQueued || Boolean(lesson && queuedEnd && queuedEnd.lessonId === lesson.id);
  // Finish a focus handoff only on the originating class and only if the old control lost focus.
  const [cancelFocus, setCancelFocus] = useState<{ contextId: string; target: 'start' | 'board' | 'queued' } | null>(null);
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!cancelFocus) return;
    if (active?.id !== cancelFocus.contextId) {
      setCancelFocus(null);
      return;
    }
    const selector = { start: '#cc-no-lesson-title', board: '[data-testid="lesson-dashboard"]', queued: '#cc-queued-cancel-title' }[cancelFocus.target];
    const target = main.current?.querySelector<HTMLElement>(selector);
    if (!target) return;
    if (document.activeElement === document.body) target.focus();
    setCancelFocus(null);
  }, [active?.id, cancelFocus, cancelQueued, lesson, mode.kind]);
  const lessonRunning = Boolean(lesson && active) && mode.kind !== 'summary' && !endQueued;
  // Celebrations belong to this class and its running lesson, and to this screen (S56c, D-326).
  useAudience('screen', `classroom:${active?.id ?? ''}:${(lessonRunning && lesson?.id) || ''}`);
  // A new build of the app is loaded only at a quiet moment, never with a lesson on screen.
  useClassroomScreen(lesson && mode.kind !== 'summary' ? 'lesson' : mode.kind === 'idle' ? 'idle' : 'flow');
  const startedFromQueue = (contextId: string) => async () => {
    await qc.refetchQueries({ queryKey: ['classroom', 'lesson', contextId] });
    void qc.invalidateQueries({ queryKey: ['classroom', 'lessons'] });
  };

  const switchTo = (id: string) => {
    setActiveId(id);
    try {
      localStorage.setItem(ACTIVE_KEY, id);
    } catch {
      /* per-tab only */
    }
  };

  // `?endLesson=<contextId>` (S37, D-218: the teacher home's "still running" notice): switch to that
  // class+subject and open End Lesson once its lesson is read; without a running lesson, just the class.
  const wanted = (useSearch({ strict: false }) as { endLesson?: string }).endLesson;
  const listReady = contexts.isSuccess;
  const lessonLoaded = Boolean(lessonQ.data) && !lessonQ.isFetching;
  const lessonId = lesson?.id ?? null;
  useEffect(() => {
    if (!wanted || !listReady) return;
    const step = endLessonTarget({ wanted, ids: list.map((c) => c.id), activeId: active?.id ?? null, lessonLoaded, lessonId });
    if (step === 'switch') return switchTo(wanted);
    if (step === 'wait') return;
    if (step === 'open' && lesson) openEnd(wanted, lesson);
    void navigate({ to: '/classroom', search: {}, replace: true });
  }, [wanted, listReady, list, active?.id, lessonLoaded, lessonId]);

  if (!me) return null;
  if (!me.hasPin) {
    return (
      <main className="cc-page">
        <EmptyState
          title={t('classroom.needPin.title')}
          body={t('classroom.needPin.body')}
          action={
            <Link to="/teacher/$page" params={{ page: 'profile' }} className={buttonClass('primary', 'big')}>
              {t('classroom.needPin.action')}
            </Link>
          }
        />
      </main>
    );
  }

  const body = () => {
    if (!active) return null;
    if (mode.kind === 'summary') {
      return <LessonSummaryView lessonId={mode.lessonId} timezone={active.timezone} initial={mode.summary} onDone={() => setMode(active.id, { kind: 'idle' })} />;
    }
    if (lessonQ.isLoading) return <p data-cc-solid="">{t('common.loading')}</p>;
    // End Lesson stays open with its draft even when the lesson ended underneath (S37, D-218): the
    // teacher's answers are never dropped silently; Save still keeps them (a late End Lesson).
    if (mode.kind === 'ending' && (!lesson || lesson.id === mode.lessonId)) {
      const contextId = active.id;
      const shown = lesson ?? mode.lesson;
      return (
        <EndLessonFlow
          key={`${contextId}:${shown.id}`}
          context={active}
          lesson={shown}
          live={lesson?.id === shown.id && lesson.status === 'active'}
          attendanceOn={Boolean(lessonQ.data && lessonQ.data.data.attendanceStamp !== 'off')}
          draft={mode.draft}
          reviewDecisions={mode.decisions}
          initialRefusal={mode.initialRefusal}
          restoredEnds={mode.restored}
          keptInTeacherMenu={hasEarlierRefusedEnd(outbox.rejected, contextId, shown.id)}
          onDraft={(fn) => updateMode(contextId, (m) => (m.kind === 'ending' && m.lessonId === shown.id ? { ...m, draft: fn(m.draft) } : m))}
          part={mode.part}
          onPart={(part) => updateMode(contextId, (m) => (m.kind === 'ending' && m.lessonId === shown.id ? { ...m, part } : m))}
          onCancel={() => updateMode(contextId, (m) => (m.kind === 'ending' ? { kind: 'idle', kept: { lessonId: m.lessonId, draft: m.draft, decisions: m.decisions } } : { kind: 'idle' }))}
          onEnded={(summary) => setMode(active.id, { kind: 'summary', lessonId: shown.id, summary })}
          onQueued={() => setMode(contextId, { kind: 'idle' })}
          onLessonCancelled={(restoreFocus) => {
            if (restoreFocus) setCancelFocus({ contextId, target: 'start' });
            setMode(contextId, { kind: 'idle' });
            void qc.invalidateQueries({ queryKey: ['classroom', 'lessons'] });
          }}
          // Refused later, the lesson goes on: what was typed here is still in End Lesson.
          onCancelQueued={(restoreFocus) => {
            if (restoreFocus) setCancelFocus({ contextId, target: 'queued' });
            updateMode(contextId, (m) => (m.kind === 'ending' ? { kind: 'idle', kept: { lessonId: m.lessonId, draft: m.draft, decisions: m.decisions } } : { kind: 'idle' }));
          }}
        />
      );
    }
    if (lesson && queuedCancel && cancelQueued) {
      const contextId = active.id;
      return (
        <QueuedCancelCard
          key={queuedCancel.opId}
          context={active}
          opId={queuedCancel.opId}
          lessonId={lesson.id}
          onTakingBack={(restoreFocus) => {
            if (restoreFocus) setCancelFocus({ contextId, target: 'board' });
          }}
          onCancelled={(restoreFocus) => {
            if (restoreFocus) setCancelFocus({ contextId, target: 'start' });
            setMode(contextId, { kind: 'idle' });
            void qc.invalidateQueries({ queryKey: ['classroom', 'lessons'] });
          }}
        />
      );
    }
    // An end that waits (offline, or after a reload offline): never the board of the ended lesson.
    if (lesson && queuedEnd && queuedEnd.lessonId === lesson.id) {
      const contextId = active.id;
      const lessonId = lesson.id;
      return (
        <QueuedEndCard
          key={queuedEnd.opId}
          context={active}
          opId={queuedEnd.opId}
          onTakenBack={(draft) => setMode(contextId, { kind: 'idle', kept: { lessonId, draft, decisions: new Map() } })}
          onEnded={(summary) => {
            setMode(contextId, { kind: 'summary', lessonId, summary });
            void qc.invalidateQueries({ queryKey: ['classroom', 'lessons'] });
          }}
        />
      );
    }
    if (lesson) return <LessonBoard key={active.id} context={active} lesson={lesson} onEnd={() => openEnd(active.id, lesson)} />;
    // The start screen waits for its own start while it can be sent; a start that waits (offline, or
    // after a reload) is shown here.
    if (queuedStart && mode.kind !== 'starting') return <QueuedStartCard key={queuedStart.opId} context={active} opId={queuedStart.opId} onStarted={startedFromQueue(active.id)} />;
    if (mode.kind === 'starting') {
      const contextId = active.id;
      return (
        <StartLessonFlow
          key={contextId}
          context={active}
          draft={mode.draft}
          onDraft={(fn) => updateMode(contextId, (m) => (m.kind === 'starting' ? { ...m, draft: fn(m.draft) } : m))}
          onCancel={() => setMode(active.id, { kind: 'idle' })}
          onStarted={async () => {
            // Show the dashboard only once the lesson is read back from the server (no flash of "no lesson").
            await qc.refetchQueries({ queryKey: ['classroom', 'lesson', active.id] });
            setMode(active.id, { kind: 'idle' });
            void qc.invalidateQueries({ queryKey: ['classroom', 'lessons'] });
          }}
          onQueued={() => setMode(contextId, { kind: 'idle' })}
        />
      );
    }
    return (
      <section className="cc-card cc-stack" data-testid="no-lesson" data-cc-solid="">
        <StartWarmup key={active.id} context={active} />
        <h2 id="cc-no-lesson-title" className="cc-h2" tabIndex={-1}>{t('lesson.noneRunning', { cls: classLabel(active, locale) })}</h2>
        {closure ? (
          // A school holiday (D-186): a calm note; starting a (make-up) lesson stays possible.
          <p className="cc-closure-note" data-testid="closure-note">
            <IconCalendar />
            <span>{t('lesson.closureNote', { name: pickText(closure.name, locale) })}</span>
          </p>
        ) : null}
        <div>
          <BigButton variant="primary" onPress={() => setMode(active.id, { kind: 'starting', draft: emptyStartDraft(active.timezone) })}>
            <IconPlay />
            {t('lesson.start')}
          </BigButton>
        </div>
        {list.length > 1 ? <p className="cc-muted">{t('lesson.pickAnother')}</p> : null}
      </section>
    );
  };

  // Full screen while a lesson runs; Leave full screen whenever the page is in full screen, in any mode
  // (S18, D-167); hidden where the browser has none.
  const tools = (
    <>
      <OutboxSaveBadge />
      <FullscreenButton canEnter={lessonRunning} />
      <Button onPress={() => void navigate({ to: '/teacher' })}>
        <IconLock />
        {t('classroom.teacherArea')}
      </Button>
    </>
  );

  return (
    <div data-testid="classroom-shell" className="cc-classroom" lang={locale}>
      <ClassroomTopBar
        context={active}
        dayLabel={active ? formatDate(now, locale, active.timezone, { weekday: 'long' }) : ''}
        dateLabel={active ? formatDate(now, locale, active.timezone, { day: 'numeric', month: 'long', year: 'numeric' }) : ''}
        timeLabel={active ? formatDate(now, locale, active.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''}
        onLocale={onLocale}
        settings={<Toggle label={t('classroom.sounds')} isSelected={display.deviceSounds} onChange={(v) => setDisplay({ deviceSounds: v })} />}
        // Customise layout (S14b, D-148): only while the board of a running lesson is on screen.
        canCustomise={Boolean(lesson && active) && mode.kind !== 'ending' && mode.kind !== 'summary' && !endQueued}
        tools={tools}
      />
      <main ref={main} className="cc-page cc-page--wide cc-stack cc-classroom__main">
        {contexts.isLoading ? <p data-cc-solid="">{t('common.loading')}</p> : null}
        {contexts.isSuccess && list.length === 0 ? <EmptyState title={t('classroom.noClasses.title')} body={t('classroom.noClasses.body')} /> : null}
        {active ? (
          <>
            {list.length > 1 ? <ClassSwitcher contexts={list} activeId={active.id} onSwitch={switchTo} inProgress={inProgress} /> : null}
            <OutboxAttentionTray remove={(op) => endRemoveWords(op, t)} />
            {outbox.online ? null : (
              <p className="cc-offline-note" role="status" data-testid="offline-note" data-cc-solid="">
                <IconCloudOff />
                <span>{t('classroom.offlineNote')}</span>
              </p>
            )}
            {/* S37 (D-218): a lesson that may be forgotten; floats above the dock, takes no height from the board. */}
            {lesson?.overdue && lessonRunning && mode.kind !== 'ending' ? <OverdueNote lesson={lesson} timezone={active.timezone} /> : null}
            {body()}
            {/* Below the start screen or the summary, so it moves nothing; never over or beside a running lesson's board, where the save badge in the top bar says it. */}
            {!lesson && (mode.kind === 'idle' || mode.kind === 'summary') ? <OutboxLockedNote text={t('lessonFillIn.lockedBoard')} /> : null}
          </>
        ) : null}
      </main>
    </div>
  );
}

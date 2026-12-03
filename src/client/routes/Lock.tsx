/**
 * Presentation-safe teacher area (PIN-1..9, client side; the server enforces with 423).
 * - SensitiveGate wraps every sensitive layout. While the session is in classroom mode and locked it
 *   renders ONLY the neutral LockScreen: no sensitive component mounts and no sensitive query runs.
 * - After unlocking, the teacher menu is shown first (PIN-4) and a persistent banner says the area is
 *   visible on the classroom display (PIN-5). Inactivity relocks (PIN-7).
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '../lib/i18n.tsx';
import { usePinUnlock } from '../lib/pinUnlock.ts';
import { createIdleTimer, CLIENT_IDLE_LOCK_MS } from '../lib/idle.ts';
import { clearPinDestination, isPlainTeacherMenu, offerPinDestination, rememberPinDestination, setMenuFirst, useMenuFirstPending } from '../lib/menuFirst.ts';
import { purgeSensitive } from '../lib/queryClient.ts';
import { isLocked, lockNow, useMe } from '../lib/session.ts';
import { clearSensitiveToasts } from '../lib/toast.ts';
import { Button } from '../ui/Button.tsx';
import { DisplayBanner } from '../ui/Layout.tsx';
import { ThemeIllustration } from '../ui/Mascot.tsx';
import { PinPad } from '../ui/PinPad.tsx';

/**
 * Neutral lock screen: app name, lock icon, PIN pad. Nothing about the page behind it (PIN-2/3).
 * `stay` (the OAuth consent page, S14h2): after the PIN the same page shows again instead of the
 * teacher menu; that page shows nothing about students, only what an AI app asks for.
 */
export function LockScreen({ stay = false }: { stay?: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const me = useMe();
  const { unlock, busy, lockedOut, padError, signOutWarning } = usePinUnlock({
    before: () => {
      if (!stay) setMenuFirst(true); // PIN-4: the menu comes first, whatever URL was requested
    },
    onRefused: () => setMenuFirst(false),
    onUnlocked: async () => {
      if (!stay) {
        offerPinDestination();
        await navigate({ to: '/teacher', search: {}, hash: '' });
      }
      await router.invalidate();
    },
  });

  return (
    <main className="cc-lock" data-testid="lock-screen">
      <ThemeIllustration name="lockScreen" width={220} />
      <svg className="cc-lock__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
      <p className="cc-muted" style={{ margin: 0, fontWeight: 700 }} data-cc-solid="">
        {t('app.name')}
      </p>
      <h1 className="cc-h1" data-cc-solid="">{t('pin.title')}</h1>
      <PinPad onSubmit={unlock} busy={busy} disabled={lockedOut} error={padError} />
      {signOutWarning !== null ? (
        <p className="cc-alert cc-alert--warning" role="status" data-testid="pin-signout-warning" data-cc-solid="">
          {t('pin.signOutWarning', { count: signOutWarning })}
        </p>
      ) : null}
      {me?.classroomMode ? (
        <Button size="big" onPress={() => void navigate({ to: '/classroom' })}>
          {t('teacher.backToClassroom')}
        </Button>
      ) : null}
    </main>
  );
}

/** Relocks after CLIENT_IDLE_LOCK_MS without input (classroom mode only). */
function IdleRelock() {
  const qc = useQueryClient();
  useEffect(() => {
    const timer = createIdleTimer({ ms: CLIENT_IDLE_LOCK_MS, onIdle: () => void lockNow(qc) });
    return () => timer.stop();
  }, [qc]);
  return null;
}

/**
 * The OAuth consent page's gate (S14h2, D-160): the PIN lock screen while locked (the consent is an
 * `account` action, 423 on the server), then the page itself, with the classroom banner and idle relock
 * in classroom mode. No menu-first step: the page holds no student data and must not lose its request.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const locked = isLocked(me);
  useLayoutEffect(() => {
    if (locked) {
      purgeSensitive(qc);
      clearSensitiveToasts();
    }
  }, [locked, qc]);
  if (!me) return null;
  if (locked) return <LockScreen stay />;
  return (
    <>
      {me.classroomMode ? (
        <>
          <DisplayBanner onLock={() => void lockNow(qc)} onClassroom={() => void navigate({ to: '/classroom' })} />
          <IdleRelock />
        </>
      ) : null}
      {children}
    </>
  );
}

export function SensitiveGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  // The pending URL changes before the outlet does. Keep the gate closed until the menu has resolved.
  const href = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).href });
  const goingToMenu = useRouterState({ select: (s) => isPlainTeacherMenu(s.location.href) });
  const onMenu = goingToMenu && isPlainTeacherMenu(href);
  const menuFirst = useMenuFirstPending();
  const locked = isLocked(me);
  const classroomTeacher = me?.classroomMode && me.role === 'teacher';
  // PIN-4 in every tab: if this gate has shown the lock screen and the session is now unlocked (for
  // example the PIN was typed in another tab and `me` was refetched on focus), go to the teacher menu
  // first instead of revealing the deep-linked page. The ref survives re-renders of this gate.
  const sawLocked = useRef(false);
  const lastLocation = useRef<{ href: string; locked: boolean } | null>(null);
  const mustShowMenuFirst = !locked && sawLocked.current && !onMenu;
  useLayoutEffect(() => {
    const previous = lastLocation.current;
    lastLocation.current = { href, locked };
    if (locked) {
      sawLocked.current = true;
      if (classroomTeacher && previous?.href !== href) rememberPinDestination(href);
      else if (!classroomTeacher || !previous?.locked) clearPinDestination(); // relock on a page that was already open
      // Whatever made us locked (refetch, other tab, server expiry): nothing sensitive may remain.
      purgeSensitive(qc);
      clearSensitiveToasts();
      return;
    }
    if (!classroomTeacher) clearPinDestination();
    if (!sawLocked.current) return;
    if (classroomTeacher) offerPinDestination();
    if (onMenu) sawLocked.current = false;
    else if (!goingToMenu) void navigate({ to: '/teacher', search: {}, hash: '' });
  }, [locked, href, goingToMenu, onMenu, classroomTeacher, qc, navigate]);
  if (!me) return null;
  // Lock first, before any role check (D-020): every sensitive URL looks the same while locked.
  if (locked) return <LockScreen />;
  if ((menuFirst || mustShowMenuFirst) && !onMenu) return <LockScreen />;
  return (
    <>
      {me.classroomMode ? (
        <>
          <DisplayBanner onLock={() => void lockNow(qc)} onClassroom={() => void navigate({ to: '/classroom' })} />
          <IdleRelock />
        </>
      ) : null}
      {children}
    </>
  );
}

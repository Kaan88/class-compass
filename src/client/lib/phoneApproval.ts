/**
 * The token of a screen's QR code on the phone (D-357): `/approve-screen#t=<token>`. The fragment never
 * reaches the server; the page's guard takes it out of the address at once and keeps it in this tab's session
 * storage, so it survives the sign-in that may come first (also one that leaves the site and comes back) and
 * never becomes part of `/login?next=…`, which a reload would send to the server. It lives as long as the code
 * itself, and is forgotten as soon as the request was answered.
 */
const KEY = 'cc.screenApproval';
/** As the server's `PHONE_SIGN_IN_MS`: an older token could only be refused. */
const TTL_MS = 2 * 60_000;

/** Keeps the token of this fragment (without `#`); false when it holds none. */
export function keepScreenToken(hash: string): boolean {
  const token = new URLSearchParams(hash.replace(/^#/u, '')).get('t');
  if (!token) return false;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() }));
  } catch {
    /* Storage blocked: the page then says to scan the code again. */
  }
  return true;
}

export function screenToken(): string | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { token?: unknown; at?: unknown } | null;
    if (typeof kept?.token !== 'string' || typeof kept.at !== 'number') return null;
    const age = Date.now() - kept.at;
    if (age >= 0 && age < TTL_MS) return kept.token;
    forgetScreenToken();
    return null;
  } catch {
    return null;
  }
}

export function forgetScreenToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Storage blocked: nothing was kept. */
  }
}

/**
 * This phone's session ended before it could find out what became of its yes, or take it back: the screen may
 * still be signed in, and whoever sits there may have signed the phone out. Kept through the sign-in that comes
 * next, which may finish in another tab (an emailed link), so in local storage; only the account and the time,
 * nothing that opens anything. Forgotten when the teacher goes to the list of sessions, or after 30 minutes.
 */
const LEFT_KEY = 'cc.screenLeftOpen';
const LEFT_TTL_MS = 30 * 60_000;

export function markScreenLeftOpen(userId: string): void {
  try {
    localStorage.setItem(LEFT_KEY, JSON.stringify({ userId, at: Date.now() }));
  } catch {
    /* Storage blocked: the page itself still says it. */
  }
}

/** `userId`: only for this account (somebody else may sign in on the phone); left out on the sign-in page. */
export function screenLeftOpen(userId?: string): boolean {
  try {
    const kept = JSON.parse(localStorage.getItem(LEFT_KEY) ?? 'null') as { userId?: unknown; at?: unknown } | null;
    if (typeof kept?.at !== 'number') return false;
    const age = Date.now() - kept.at;
    if (age < 0 || age >= LEFT_TTL_MS) {
      forgetScreenLeftOpen();
      return false;
    }
    return userId === undefined || kept.userId === userId;
  } catch {
    return false;
  }
}

export function forgetScreenLeftOpen(): void {
  try {
    localStorage.removeItem(LEFT_KEY);
  } catch {
    /* Storage blocked: nothing was kept. */
  }
}

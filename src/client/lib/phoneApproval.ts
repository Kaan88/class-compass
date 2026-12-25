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

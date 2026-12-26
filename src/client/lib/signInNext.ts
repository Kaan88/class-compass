/** Pages that work without a session and must never be a post-sign-in destination. */
export const PUBLIC_PATHS = ['/login', '/reset-password', '/invite', '/signin-link', '/signin-google', '/signin-sso', '/privacy', '/email-stop'];

const KEY = 'cc-signin-next';
const TTL_MS = 30 * 60 * 1000;
const UNSAFE_CHARACTERS = /[\\\p{Cc}]/u;

/** Accept a same-origin path with its query and fragment, including checks before URL normalization. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string' || !next.startsWith('/') || next.trim() !== next || UNSAFE_CHARACTERS.test(next)) return null;
  try {
    const decoded = decodeURI(next);
    const pathname = decoded.split(/[?#]/u, 1)[0]!;
    if (UNSAFE_CHARACTERS.test(decoded) || pathname.includes('//') || /%2f/iu.test(pathname)) return null;
    const segments = pathname.toLowerCase().split('/');
    if (segments.includes('.') || segments.includes('..') || PUBLIC_PATHS.includes(`/${segments[1]}`)) return null;
    return next;
  } catch {
    return null; // malformed URL encoding
  }
}

/** A new email or provider sign-in replaces the previous intent, including when it has no destination. */
export function rememberSignInNext(next: unknown) {
  const href = safeNext(next);
  if (!href) return clearSignInNext();
  try {
    localStorage.setItem(KEY, JSON.stringify({ href, expiresAt: Date.now() + TTL_MS }));
  } catch {
    /* Sign-in still works if storage is blocked. */
  }
}

export function clearSignInNext() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* Storage may be blocked. */
  }
}

/** Consume once across tabs. Expired and malformed entries are discarded on read as well. */
export function takeSignInNext(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    localStorage.removeItem(KEY);
    const saved = JSON.parse(raw) as { href?: unknown; expiresAt?: unknown } | null;
    if (typeof saved?.expiresAt !== 'number' || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) return null;
    return safeNext(saved.href);
  } catch {
    return null;
  }
}

/**
 * Email preferences and the one-click stop link (S56i, D-352; THM-14; owner 2026-12-03: "have page to subscribe
 * and unsubscribe from these, for both teacher and admin"):
 * - one registry (`shared/emails.ts`) covers every `renderEmail` caller, and every optional kind's sender asks
 *   `mayEmail` (a source scan, plus the type: an optional kind cannot be rendered without its links);
 * - `mayEmail` per role, default, stored switch, notification category and account state;
 * - the normaliser keeps the switches stored before S56i (both values, missing keys) and unknown keys;
 * - the Emails page's contract: own account only, the role's kinds only, allow-listed output;
 * - the signed token (wrong kind, wrong account, tampered, another server secret), a GET never changes
 *   anything, a POST (also an RFC 8058 one-click POST with a form body and no cookie) does, the same answer
 *   for every token, an audit row;
 * - the RFC 8058 headers and the footer links on every optional email, none on required ones.
 * Fictional people and addresses only (`example.org`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMAIL_KINDS, EMAIL_KIND_KEYS, emailKindsFor, OPTIONAL_EMAIL_KINDS, REQUIRED_EMAIL_KINDS, type OptionalEmailKind } from '../../src/shared/emails.ts';
import { auditEvents, userSettings, users } from '../../src/server/db/schema.ts';
import { authEmail } from '../../src/server/lib/authEmail.ts';
import { renderEmail, type RenderedEmail } from '../../src/server/lib/emailTemplate.ts';
import { emailChoices, emailLinks, mayEmail, readStopToken, setEmailChoices, stopToken } from '../../src/server/lib/emails.ts';
import { getUserSetting, setUserSetting } from '../../src/server/lib/userSettings.ts';
import { digestMail } from '../../src/server/modules/notifications/digest.ts';
import { lessonAutoEndedMail } from '../../src/server/modules/notifications/lessonEmails.ts';
import { signInSummaryMail } from '../../src/server/modules/notifications/signInSummary.ts';
import { themeApprovalMail, themeDecidedMail, themeEmailsIdle } from '../../src/server/modules/notifications/themeEmails.ts';
import { Client, FakeMailer, makeEnv, seedUser, TEST_ORIGIN, type TestEnv } from '../helpers.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (f: string) => path.relative(ROOT, f).replace(/\\/gu, '/');

describe('the email registry covers every sender (S56i, D-352; THM-14)', () => {
  const sources = walk(path.join(ROOT, 'src', 'server')).filter((f) => f.endsWith('.ts') && !f.endsWith(path.join('lib', 'emailTemplate.ts')));
  const callers = sources.filter((f) => readFileSync(f, 'utf8').includes('renderEmail('));

  it('every renderEmail call names a registry kind; a file that renders an optional kind asks mayEmail', () => {
    expect(callers.map(rel).sort()).toEqual([
      'src/server/lib/authEmail.ts',
      'src/server/modules/notifications/digest.ts',
      'src/server/modules/notifications/lessonEmails.ts',
      'src/server/modules/notifications/signInSummary.ts',
      'src/server/modules/notifications/themeEmails.ts',
    ]);
    const rendered = new Set<string>();
    for (const file of callers) {
      const src = readFileSync(file, 'utf8');
      const calls = [...src.matchAll(/renderEmail\(\s*\w+,\s*\{\s*kind:\s*([^,\n]+),/gu)].map((m) => m[1]!.trim());
      expect(calls.length, rel(file)).toBe(src.split('renderEmail(').length - 1);
      for (const kind of calls) {
        const literal = /^'(\w+)'$/u.exec(kind)?.[1];
        if (!literal) {
          // The account emails pick their (required) kind from a typed table.
          expect(rel(file)).toBe('src/server/lib/authEmail.ts');
          continue;
        }
        expect(EMAIL_KIND_KEYS, `${rel(file)}: ${literal}`).toContain(literal);
        rendered.add(literal);
        if (!EMAIL_KINDS[literal as keyof typeof EMAIL_KINDS].required) expect(src, `${rel(file)} renders ${literal} without asking mayEmail`).toMatch(/\bmayEmail\(/u);
      }
    }
    // Every optional kind of the registry has its sender.
    expect([...rendered].sort()).toEqual([...OPTIONAL_EMAIL_KINDS].sort());
  });

  it('only the senders above hand mail to the mailer', () => {
    const senders = sources.filter((f) => /mailer!?\.send\(|\bsendQuietly\(/u.test(readFileSync(f, 'utf8'))).map(rel).sort();
    expect(senders).toEqual([
      'src/server/modules/auth/emailSignIn.ts',
      'src/server/modules/auth/service.ts',
      'src/server/modules/notifications/digest.ts',
      'src/server/modules/notifications/lessonEmails.ts',
      'src/server/modules/notifications/signInSummary.ts',
      'src/server/modules/notifications/themeEmails.ts',
    ]);
  });

  it('no server file but lib/emails.ts names an email switch or the digest settings (one reader and writer, D-352)', () => {
    // Senders, the notification sink that queues the lesson-end job and every settings endpoint go through
    // emailChoices / setEmailChoices / mayEmail / mayQueueEmail / digestDetails / setDigestDetails.
    const field = /lessonAutoEndedEmail|themeApprovalEmail|themeDecidedEmail|\w\.digest\.(?:enabled|hour|includeNames)\b|\bdigest:\s*\{|\.\.\.\w+\.digest\b/u;
    const naming = sources.map(rel).filter((f) => f !== 'src/server/lib/emails.ts' && field.test(readFileSync(path.join(ROOT, f), 'utf8')));
    expect(naming).toEqual([]);
    expect(readFileSync(path.join(ROOT, 'src/server/lib/emails.ts'), 'utf8')).toMatch(field);
    // The notification settings answer takes its email fields from the registry, not from a spread of the stored row.
    const service = readFileSync(path.join(ROOT, 'src/server/modules/notifications/service.ts'), 'utf8');
    expect(service).toMatch(/notificationSettingsEmailFields\(ctx\.db, user\.id\)/u);
    expect(service).not.toMatch(/\.\.\.\w+,\s*emailReady/u);
    // The notification sink queues the lesson-end email's job only when the registry says yes.
    expect(readFileSync(path.join(ROOT, 'src/server/modules/notifications/writer.ts'), 'utf8')).toMatch(/mayQueueEmail\(deps\.db, userId, 'lessonAutoEnded'\)/u);
  });

  it('required kinds are for both roles and default on; optional kinds name roles, a default and a known category', () => {
    for (const k of REQUIRED_EMAIL_KINDS) expect(EMAIL_KINDS[k]).toMatchObject({ roles: ['teacher', 'admin'], default: true, category: null });
    expect(OPTIONAL_EMAIL_KINDS).toEqual(['digest', 'lessonAutoEnded', 'themeDecided', 'themeApproval', 'signInSummary']);
    expect(emailKindsFor('teacher')).toEqual(['digest', 'lessonAutoEnded', 'themeDecided', 'signIn', 'invite', 'securityCode', 'emailChange']);
    expect(emailKindsFor('admin')).toEqual(['themeApproval', 'signInSummary', 'signIn', 'invite', 'securityCode', 'emailChange']);
    // The digest is off until a teacher asks for it (D-155); the others start on (D-315, D-351, D-231).
    expect(OPTIONAL_EMAIL_KINDS.map((k) => [k, EMAIL_KINDS[k].default])).toEqual([['digest', false], ['lessonAutoEnded', true], ['themeDecided', true], ['themeApproval', true], ['signInSummary', true]]);
  });

  it('renderEmail refuses an optional kind without its links and a required kind with them', () => {
    const base = { locale: 'en' as const, subject: 'S', preheader: 'P', heading: 'H', blocks: [] };
    const links = emailLinks({ SECRET_PEPPER: 'test-pepper-0123456789abcdef', origins: { main: TEST_ORIGIN } }, '0190f0f0-0000-7000-8000-000000000001', 'teacher', 'digest');
    expect(() => renderEmail(TEST_ORIGIN, { ...base, kind: 'digest', footer: { reason: 'R', settings: { label: 'L', url: TEST_ORIGIN } } } as never)).toThrow(/mayEmail/u);
    expect(() => renderEmail(TEST_ORIGIN, { ...base, kind: 'signIn', footer: { reason: 'R', settings: { label: 'L', url: TEST_ORIGIN } }, links } as never)).toThrow(/no stop link/u);
    // A link on another origin is refused for the stop links too.
    const foreign = emailLinks({ SECRET_PEPPER: 'test-pepper-0123456789abcdef', origins: { main: 'https://other.example.org' } }, '0190f0f0-0000-7000-8000-000000000001', 'teacher', 'digest');
    expect(() => renderEmail(TEST_ORIGIN, { ...base, kind: 'digest', footer: { reason: 'R' }, links: foreign })).toThrow(/origin/u);
  });
});

let env: TestEnv;
let mailer: FakeMailer;
let teacher: { id: string };
let admin: { id: string };
let t: Client;
let a: Client;

beforeAll(async () => {
  mailer = new FakeMailer();
  env = await makeEnv({}, { mailer });
  teacher = await seedUser(env, 'teacher', 'mira.teacher');
  admin = await seedUser(env, 'admin', 'lale.admin');
  env.db.update(users).set({ email: 'mira@example.org', locale: 'en' }).where(eq(users.id, teacher.id)).run();
  env.db.update(users).set({ email: 'lale@example.org', locale: 'tr' }).where(eq(users.id, admin.id)).run();
  t = new Client(env);
  await t.login('mira.teacher');
  a = new Client(env);
  await a.login('lale.admin');
});
afterAll(async () => {
  await themeEmailsIdle();
  await env.app.close();
});

const clearSettings = (userId: string) => env.db.delete(userSettings).where(eq(userSettings.userId, userId)).run();
const storeRaw = (userId: string, key: string, value: unknown) =>
  env.db.insert(userSettings).values({ userId, key, valueJson: value, updatedAt: env.clock.now() }).onConflictDoUpdate({ target: [userSettings.userId, userSettings.key], set: { valueJson: value } }).run();
const stopsOf = (userId: string) => env.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'email.stop'), eq(auditEvents.entityId, userId))).all();

describe('mayEmail and the stored switches (S56i, D-352)', () => {
  beforeEach(() => {
    clearSettings(teacher.id);
    clearSettings(admin.id);
    env.db.update(users).set({ email: 'mira@example.org', disabledAt: null }).where(eq(users.id, teacher.id)).run();
  });

  it('answers by role, default, stored switch, category, address and account state', () => {
    // Defaults: the digest is off, the lesson email on.
    expect(mayEmail(env.deps, teacher.id, 'digest')).toBeNull();
    const lesson = mayEmail(env.deps, teacher.id, 'lessonAutoEnded')!;
    expect(lesson).toMatchObject({ kind: 'lessonAutoEnded', userId: teacher.id, to: 'mira@example.org', locale: 'en' });
    // The page's token is in the fragment (never sent to the server or a log); only the RFC 8058 address has it in the query.
    expect(lesson.links.stop).toMatch(new RegExp(`^${TEST_ORIGIN}/email-stop#t=`, 'u'));
    expect(new URL(lesson.links.stop).search).toBe('');
    expect(lesson.links.oneClick).toMatch(new RegExp(`^${TEST_ORIGIN}/api/email/stop\\?t=`, 'u'));
    expect(lesson.links.choose).toBe(`${TEST_ORIGIN}/teacher/emails`);
    // Another role's kind: never.
    expect(mayEmail(env.deps, teacher.id, 'themeApproval')).toBeNull();
    expect(mayEmail(env.deps, admin.id, 'lessonAutoEnded')).toBeNull();
    expect(mayEmail(env.deps, admin.id, 'themeApproval')?.links.choose).toBe(`${TEST_ORIGIN}/admin/emails`);
    // The switch.
    setEmailChoices(env.db, teacher.id, { digest: true, lessonAutoEnded: false }, env.clock.now());
    expect(mayEmail(env.deps, teacher.id, 'digest')).not.toBeNull();
    expect(mayEmail(env.deps, teacher.id, 'lessonAutoEnded')).toBeNull();
    // The category the email is about.
    setEmailChoices(env.db, teacher.id, { lessonAutoEnded: true }, env.clock.now());
    const n = getUserSetting(env.db, teacher.id, 'notifications.settings');
    setUserSetting(env.db, teacher.id, 'notifications.settings', { ...n, categories: { lessonAutoEnded: false } }, env.clock.now());
    expect(mayEmail(env.deps, teacher.id, 'lessonAutoEnded')).toBeNull();
    expect(mayEmail(env.deps, teacher.id, 'digest')).not.toBeNull();
    // No address, a disabled account, an account that does not exist.
    env.db.update(users).set({ email: null }).where(eq(users.id, teacher.id)).run();
    expect(mayEmail(env.deps, teacher.id, 'digest')).toBeNull();
    env.db.update(users).set({ email: 'mira@example.org', disabledAt: env.clock.now() }).where(eq(users.id, teacher.id)).run();
    expect(mayEmail(env.deps, teacher.id, 'digest')).toBeNull();
    expect(mayEmail(env.deps, '0190f0f0-0000-7000-8000-00000000dead', 'digest')).toBeNull();
  });

  it('keeps the switches stored before S56i where they were: both values, and missing keys read their default', () => {
    // An older row: no theme switches at all, the lesson email off, the digest on.
    storeRaw(teacher.id, 'notifications.settings', { categories: { goalCreated: false }, digest: { enabled: true, hour: 7, includeNames: true }, lessonAutoEndedEmail: false });
    expect(emailChoices(env.db, teacher.id)).toEqual({ digest: true, lessonAutoEnded: false, themeDecided: true, themeApproval: true, signInSummary: true });
    storeRaw(teacher.id, 'notifications.settings', { categories: {}, digest: { enabled: false, hour: 7, includeNames: false }, lessonAutoEndedEmail: true, themeDecidedEmail: false, themeApprovalEmail: false });
    expect(emailChoices(env.db, teacher.id)).toMatchObject({ digest: false, lessonAutoEnded: true, themeDecided: false, themeApproval: false });
    // A write changes only what it names and keeps everything else stored (categories, the digest's hour).
    storeRaw(teacher.id, 'notifications.settings', { categories: { goalCreated: false }, digest: { enabled: false, hour: 7, includeNames: true }, lessonAutoEndedEmail: false });
    expect(setEmailChoices(env.db, teacher.id, { digest: true, lessonAutoEnded: false }, env.clock.now())).toEqual(['digest']);
    expect(getUserSetting(env.db, teacher.id, 'notifications.settings')).toMatchObject({ categories: { goalCreated: false }, digest: { enabled: true, hour: 7, includeNames: true }, lessonAutoEndedEmail: false });
  });

  it('a kind with no older home is stored in emails.settings; a key of a later version is kept', () => {
    storeRaw(admin.id, 'emails.settings', { kinds: { futureKind: false } });
    expect(emailChoices(env.db, admin.id).signInSummary).toBe(true);
    expect(setEmailChoices(env.db, admin.id, { signInSummary: false }, env.clock.now())).toEqual(['signInSummary']);
    expect(getUserSetting(env.db, admin.id, 'emails.settings')).toEqual({ kinds: { futureKind: false, signInSummary: false } });
    expect(mayEmail(env.deps, admin.id, 'signInSummary')).toBeNull();
    // An unreadable row reads as the defaults (and is replaced on the next write).
    storeRaw(admin.id, 'emails.settings', { kinds: 'nonsense' });
    expect(emailChoices(env.db, admin.id).signInSummary).toBe(true);
  });
});

describe('the Emails page contract (S56i, D-352)', () => {
  beforeEach(() => {
    clearSettings(teacher.id);
    clearSettings(admin.id);
  });

  it('a teacher sees the teacher kinds, the digest options and nothing else; switches save', async () => {
    const got = await t.get('/api/account/emails');
    expect(got.status).toBe(200);
    expect(Object.keys(got.body).sort()).toEqual(['digest', 'emailReady', 'hasEmail', 'kinds']);
    expect(got.body.kinds.map((k: { kind: string }) => k.kind)).toEqual(emailKindsFor('teacher'));
    for (const k of got.body.kinds) expect(Object.keys(k).sort()).toEqual(['categoryOff', 'kind', 'on', 'required']);
    expect(got.body).toMatchObject({ digest: { hour: 16, includeNames: false }, hasEmail: true, emailReady: true });
    expect(got.body.kinds.find((k: { kind: string }) => k.kind === 'digest')).toEqual({ kind: 'digest', required: false, on: false, categoryOff: null });
    expect(got.body.kinds.find((k: { kind: string }) => k.kind === 'signIn')).toEqual({ kind: 'signIn', required: true, on: true, categoryOff: null });

    const put = await t.put('/api/account/emails', { kinds: { digest: true, themeDecided: false }, digest: { hour: 7 } });
    expect(put.status).toBe(200);
    expect(put.body.digest).toEqual({ hour: 7, includeNames: false });
    expect(emailChoices(env.db, teacher.id)).toMatchObject({ digest: true, themeDecided: false, lessonAutoEnded: true });
    // The page shows when the notification the email needs is off.
    const n = getUserSetting(env.db, teacher.id, 'notifications.settings');
    setUserSetting(env.db, teacher.id, 'notifications.settings', { ...n, categories: { lessonAutoEnded: false } }, env.clock.now());
    const again = await t.get('/api/account/emails');
    expect(again.body.kinds.find((k: { kind: string }) => k.kind === 'lessonAutoEnded')).toMatchObject({ on: true, categoryOff: 'lessonAutoEnded' });
    // The notification settings page, which no longer sends the digest, keeps it (and the hour).
    expect((await t.put('/api/teacher/notification-settings', { categories: { lessonAutoEnded: true } })).status).toBe(200);
    expect(getUserSetting(env.db, teacher.id, 'notifications.settings').digest).toEqual({ enabled: true, hour: 7, includeNames: false });
    // Its answer still has the email fields a page from before S56i reads, from the registry, and never the
    // administrator's theme approval switch (review round 1).
    const view = await t.get('/api/teacher/notification-settings');
    expect(Object.keys(view.body).sort()).toEqual(['categories', 'digest', 'emailReady', 'hasEmail', 'lessonAutoEndedEmail', 'themeDecidedEmail']);
    expect(view.body).toMatchObject({ categories: { lessonAutoEnded: true }, digest: { enabled: true, hour: 7, includeNames: false }, lessonAutoEndedEmail: true, themeDecidedEmail: false });
  });

  it('an administrator sees the administrator kinds and no digest; another role’s kind or the digest is refused', async () => {
    const got = await a.get('/api/account/emails');
    expect(got.body.kinds.map((k: { kind: string }) => k.kind)).toEqual(emailKindsFor('admin'));
    expect(got.body.digest).toBeNull();
    expect((await a.put('/api/account/emails', { kinds: { digest: true } })).status).toBe(403);
    expect((await a.put('/api/account/emails', { digest: { hour: 3 } })).status).toBe(403);
    expect((await t.put('/api/account/emails', { kinds: { themeApproval: false } })).status).toBe(403);
    // A required kind has no switch.
    expect((await a.put('/api/account/emails', { kinds: { signIn: false } })).status).toBe(400);
    expect((await a.put('/api/account/emails', { kinds: { themeApproval: false, signInSummary: false } })).status).toBe(200);
    expect(emailChoices(env.db, admin.id)).toMatchObject({ themeApproval: false, signInSummary: false });
    // Switching back on happens here, signed in.
    expect((await a.put('/api/account/emails', { kinds: { signInSummary: true } })).body.kinds.find((k: { kind: string }) => k.kind === 'signInSummary').on).toBe(true);
  });

  it('needs a signed-in account; says when there is no address or no outgoing mail', async () => {
    expect((await new Client(env).get('/api/account/emails')).status).toBe(401);
    env.db.update(users).set({ email: null }).where(eq(users.id, teacher.id)).run();
    try {
      expect((await t.get('/api/account/emails')).body).toMatchObject({ hasEmail: false, emailReady: true });
    } finally {
      env.db.update(users).set({ email: 'mira@example.org' }).where(eq(users.id, teacher.id)).run();
    }
    const quiet = await makeEnv({}, { mailer: null });
    try {
      await seedUser(quiet, 'teacher', 'quiet.teacher');
      const c = new Client(quiet);
      await c.login('quiet.teacher');
      expect((await c.get('/api/account/emails')).body).toMatchObject({ emailReady: false });
    } finally {
      await quiet.app.close();
    }
  });
});

describe('the signed stop link (S56i, D-352)', () => {
  const pepper = 'test-pepper-0123456789abcdef';
  beforeEach(() => {
    clearSettings(teacher.id);
    clearSettings(admin.id);
  });
  const oneClick = (token: string, headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' }) =>
    env.app.inject({ method: 'POST', url: `/api/email/stop?${new URLSearchParams({ t: token }).toString()}`, headers, payload: 'List-Unsubscribe=One-Click' });

  it('reads only its own tokens: wrong kind, wrong account, tampered, another server secret', () => {
    const token = stopToken(pepper, teacher.id, 'lessonAutoEnded');
    expect(readStopToken(pepper, token)).toEqual({ userId: teacher.id, kind: 'lessonAutoEnded' });
    const [id, , sig] = token.split('.');
    expect(readStopToken(pepper, `${id}.digest.${sig}`)).toBeNull();
    expect(readStopToken(pepper, `${admin.id}.lessonAutoEnded.${sig}`)).toBeNull();
    expect(readStopToken(pepper, `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`)).toBeNull();
    expect(readStopToken('another-pepper-0123456789', token)).toBeNull();
    expect(readStopToken(pepper, `${id}.signIn.${sig}`)).toBeNull();
    for (const bad of ['', 'x', 'a.b.c.d', `${id}.constructor.${sig}`, `${token}.`]) expect(readStopToken(pepper, bad)).toBeNull();
  });

  it('a GET only leads to the page; the POST stops that kind alone, signed out, once, with an audit row', async () => {
    const token = stopToken(pepper, teacher.id, 'lessonAutoEnded');
    const before = emailChoices(env.db, teacher.id);
    // Opening the link (a person, or a link scanner) changes nothing.
    const got = await env.app.inject({ method: 'GET', url: `/api/email/stop?t=${encodeURIComponent(token)}` });
    expect(got.statusCode).toBe(303);
    expect(got.headers.location).toBe(`/email-stop#t=${encodeURIComponent(token)}`);
    expect(emailChoices(env.db, teacher.id)).toEqual(before);
    expect(stopsOf(teacher.id)).toHaveLength(0);
    // The RFC 8058 one-click POST: no cookie, no CSRF header, a form body.
    const posted = await oneClick(token);
    expect(posted.statusCode).toBe(200);
    expect(posted.json()).toEqual({ ok: true });
    expect(emailChoices(env.db, teacher.id)).toEqual({ ...before, lessonAutoEnded: false });
    const rows = stopsOf(teacher.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'system', actorId: null, entity: 'user' });
    expect(JSON.parse(rows[0]!.afterJson!)).toEqual({ kind: 'lessonAutoEnded', on: false, via: 'emailLink' });
    // Again: nothing changes, no second row. The confirmation page's own POST (JSON, signed in or not) works the same.
    expect((await t.post(`/api/email/stop?t=${encodeURIComponent(token)}`)).status).toBe(200);
    expect(stopsOf(teacher.id)).toHaveLength(1);
  });

  it('answers the same to every token and changes nothing for a bad one', async () => {
    const good = stopToken(pepper, teacher.id, 'digest');
    setEmailChoices(env.db, teacher.id, { digest: true }, env.clock.now());
    const otherPepper = stopToken('another-pepper-0123456789', teacher.id, 'digest');
    const otherRole = stopToken(pepper, admin.id, 'digest');
    const nobody = stopToken(pepper, '0190f0f0-0000-7000-8000-00000000dead', 'digest');
    const audited = stopsOf(teacher.id).length;
    for (const token of [otherPepper, otherRole, nobody, `${good}x`, 'garbage', '']) {
      const r = await oneClick(token);
      expect([r.statusCode, r.json()]).toEqual([200, { ok: true }]);
    }
    const bare = await env.app.inject({ method: 'POST', url: '/api/email/stop' });
    expect([bare.statusCode, bare.json()]).toEqual([200, { ok: true }]);
    expect(emailChoices(env.db, teacher.id).digest).toBe(true);
    expect(emailChoices(env.db, admin.id)).toEqual({ digest: false, lessonAutoEnded: true, themeDecided: true, themeApproval: true, signInSummary: true });
    expect(stopsOf(teacher.id)).toHaveLength(audited);
    // A webmail page on its own origin may send the one-click POST: the token is the only credential, and a
    // cookie that comes along (here the administrator's session) is never read.
    const fromWebmail = await a.req('POST', `/api/email/stop?t=${encodeURIComponent(stopToken(pepper, admin.id, 'signInSummary'))}`, undefined, { origin: 'https://webmail.example.org' });
    expect([fromWebmail.status, fromWebmail.body]).toEqual([200, { ok: true }]);
    expect(emailChoices(env.db, admin.id)).toMatchObject({ signInSummary: false, themeApproval: true });
    // A multipart one-click body is accepted too and never read.
    const multipart = await oneClick(good, { 'content-type': 'multipart/form-data; boundary=x' });
    expect(multipart.statusCode).toBe(200);
    expect(emailChoices(env.db, teacher.id).digest).toBe(false);
  });

  it("the token alone decides which account changes: another account's session cookie is ignored", async () => {
    const token = stopToken(pepper, teacher.id, 'lessonAutoEnded');
    const adminBefore = emailChoices(env.db, admin.id);
    const [teacherRows, adminRows] = [stopsOf(teacher.id).length, stopsOf(admin.id).length];
    // The administrator's browser, with its session cookie and without the CSRF header, posts the teacher's link.
    const cookie = [...a.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    expect(cookie).not.toBe('');
    const r = await env.app.inject({ method: 'POST', url: `/api/email/stop?t=${encodeURIComponent(token)}`, headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'List-Unsubscribe=One-Click' });
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true }]);
    expect(emailChoices(env.db, teacher.id).lessonAutoEnded).toBe(false);
    expect(emailChoices(env.db, admin.id)).toEqual(adminBefore);
    // The audit row names the token's account and the system as the actor, never the session's account.
    expect(stopsOf(teacher.id)).toHaveLength(teacherRows + 1);
    expect(stopsOf(teacher.id).at(-1)).toMatchObject({ actorType: 'system', actorId: null });
    expect(stopsOf(admin.id)).toHaveLength(adminRows);
  });

  it('is rate-limited per address', async () => {
    const limited = await makeEnv({}, { mailer: null });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 32; i += 1) codes.push((await limited.app.inject({ method: 'POST', url: '/api/email/stop?t=x', remoteAddress: '192.0.2.7' })).statusCode);
      expect(codes.slice(0, 30).every((c) => c === 200)).toBe(true);
      expect(codes.at(-1)).toBe(429);
    } finally {
      await limited.app.close();
    }
  });
});

describe('footer links and RFC 8058 headers (S56i, D-352)', () => {
  const origin = TEST_ORIGIN;
  const config = { SECRET_PEPPER: 'test-pepper-0123456789abcdef', origins: { main: origin } };
  const id = '0190f0f0-0000-7000-8000-000000000001';
  const at = Date.UTC(2026, 11, 3, 9);
  /** One mail of every optional kind, through its sender's own builder. */
  const OPTIONAL: Record<OptionalEmailKind, (locale: 'en' | 'tr') => RenderedEmail> = {
    digest: (l) => digestMail(l, 'Mira Willow', { total: 2, byCategory: { goalCreated: 2 }, byStudent: [], covered: [] }, false, origin, emailLinks(config, id, 'teacher', 'digest')),
    lessonAutoEnded: (l) => lessonAutoEndedMail(origin, l, { lessonId: 'l1', classLabel: '4-C · English', startedAt: at, endedAt: at, until: at + 86_400_000, timezone: 'Europe/Istanbul', missing: [] }, emailLinks(config, id, 'teacher', 'lessonAutoEnded')),
    themeDecided: (l) => themeDecidedMail(origin, l, { decision: 'approved', themeName: 'Autumn Leaves' }, emailLinks(config, id, 'teacher', 'themeDecided')),
    themeApproval: (l) => themeApprovalMail(origin, l, { themeKey: 'autumn', themeName: 'Autumn Leaves', teacherName: 'Mira Willow' }, emailLinks(config, id, 'admin', 'themeApproval')),
    signInSummary: (l) => signInSummaryMail(l, { total: 1, counts: { password: 1 }, window: { from: at - 86_400_000, to: at }, timezone: 'Europe/Istanbul' }, origin, emailLinks(config, id, 'admin', 'signInSummary')),
  };

  it.each(OPTIONAL_EMAIL_KINDS)('%s carries the stop link, the Emails page and both headers, in EN and TR', (kind) => {
    for (const locale of ['en', 'tr'] as const) {
      const mail = OPTIONAL[kind](locale);
      const links = emailLinks(config, id, EMAIL_KINDS[kind].roles[0], kind);
      expect(mail.headers).toEqual({ 'List-Unsubscribe': `<${links.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
      expect(links.oneClick.startsWith('https://') || links.oneClick.startsWith(origin)).toBe(true);
      const stop = locale === 'en' ? 'Stop these emails' : 'Bu e-postaları durdur';
      const choose = locale === 'en' ? 'Choose your emails' : 'E-postalarınızı seçin';
      expect(mail.text).toContain(`${stop}: ${links.stop}`);
      expect(mail.text).toContain(`${choose}: ${links.choose}`);
      expect(mail.html).toContain(`href="${links.stop.replaceAll('&', '&amp;')}"`);
      expect(mail.html).toContain(`>${stop}</a>`);
      expect(mail.html).toContain(`href="${links.choose}"`);
      // The token names this kind and this account only.
      expect(readStopToken(config.SECRET_PEPPER, new URLSearchParams(new URL(links.stop).hash.slice(1)).get('t')!)).toEqual({ userId: id, kind });
    }
  });

  it('required account emails carry neither the headers nor a stop link', () => {
    const user = { locale: 'en' as const, displayName: 'Mira Willow', role: 'teacher' as const };
    for (const mail of [
      authEmail(origin, user, { kind: 'signin', link: `${origin}/signin-link#token=x`, code: '123456' }),
      authEmail(origin, user, { kind: 'invite', link: `${origin}/invite#token=x`, login: 'mira' }),
      authEmail(origin, user, { kind: 'methodcode', code: '123456' }),
      authEmail(origin, user, { kind: 'emailchanged' }),
    ]) {
      expect(mail.headers).toBeUndefined();
      expect(mail.text).not.toContain('Stop these emails');
      expect(mail.html).not.toContain('/email-stop');
    }
  });

  it('a real send keeps the headers: the theme approval email through the mailer', async () => {
    mailer.sent.length = 0;
    const draft = JSON.parse(readFileSync(path.join(ROOT, 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, unknown>;
    expect((await t.post('/api/teacher/themes/drafts', { source: JSON.stringify({ ...draft, key: 's56i-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' } }) })).status).toBe(200);
    await themeEmailsIdle();
    const sent = mailer.sent.find((m) => m.to === 'lale@example.org')!;
    expect(sent.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const url = /^<(.+)>$/u.exec(sent.headers!['List-Unsubscribe']!)![1]!;
    // The address of the header works as a one-click POST: the administrator's switch goes off.
    const r = await env.app.inject({ method: 'POST', url: url.slice(origin.length), headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'List-Unsubscribe=One-Click' });
    expect(r.statusCode).toBe(200);
    expect(emailChoices(env.db, admin.id).themeApproval).toBe(false);
    expect(getUserSetting(env.db, admin.id, 'notifications.settings').themeApprovalEmail).toBe(false);
    expect((await a.req('DELETE', '/api/admin/themes/s56i-autumn', { confirm: 's56i-autumn' })).status).toBe(200);
  });
});

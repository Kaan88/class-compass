/**
 * S48 (D-282): one email for the email-link accounts that share an address (one person's teacher and
 * administrator accounts, D-108), and the account chooser after its link or code, as after Google
 * (S36, D-216) (ACC-2, ACC-3). Fictional people and addresses only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { users } from '../../src/server/db/schema.ts';
import { CHOICE_TTL_MS } from '../../src/server/modules/auth/providerSignIn.ts';
import { EMAIL_CHOICE_COOKIE } from '../../src/server/modules/auth/emailSignIn.ts';
import { Client, FakeMailer, makeEnv, type TestEnv } from '../helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

let env: TestEnv;
afterEach(async () => env.app.close());

const SMTP = { SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' };
const ADDRESS = 'derya@school.example';
const tokenFrom = (text: string) => /#token=([A-Za-z0-9_-]+)/u.exec(text)![1]!;
const codeFrom = (text: string) => /\n(\d{6})\n/u.exec(text)![1]!;
const count = (sql: string, ...args: unknown[]) => (env.db.$client.prepare(sql).get(...args) as { n: number }).n;
const reason = (r: { body: any }) => r.body?.error?.details?.reason;

/** Two email-link accounts of one person on one address: a teacher and an administrator (passwords off is not needed for this). */
async function school() {
  const mailer = new FakeMailer();
  env = await makeEnv(SMTP, { mailer });
  const s = await buildSchool(env);
  const make = async (login: string, displayName: string, role: 'teacher' | 'admin') =>
    (await ok(s.admin.post('/api/admin/users', { login, displayName, role, email: ADDRESS, setup: 'temporary_password' }))).user as { id: string };
  const teacher = await make('derya.teacher', 'Derya Aksoy', 'teacher');
  const admin = await make('derya.admin', 'Derya Aksoy (office)', 'admin');
  env.db.update(users).set({ signInMethod: 'email_link', passwordHash: '', mustChangePassword: false }).where(inArray(users.id, [teacher.id, admin.id])).run();
  mailer.sent.length = 0;
  return { s, mailer, teacher, admin };
}

async function request(mailer: FakeMailer, address = ADDRESS) {
  const c = new Client(env);
  const { requestId } = await ok(c.post('/api/auth/email-link/request', { email: address }));
  return { c, requestId, mail: mailer.sent.at(-1)! };
}

describe('one email for accounts that share an address (S48, D-282)', () => {
  it('sends one mail with one link and one code; the link answers the list by name and role only, and choosing signs that account in', async () => {
    const { mailer, teacher, admin } = await school();
    const { mail } = await request(mailer);
    expect(mailer.sent).toHaveLength(1);
    expect(mail.to).toBe(ADDRESS);
    // The mail names nobody: the accounts may have different names.
    expect(mail.text).not.toContain('Derya');
    expect(mail.text).toContain('more than one Class Compass account');
    // Each account has its own row (its own limit and wrong-code count), all with the one code.
    expect(count("select count(*) n from one_time_tokens where kind = 'email_signin' and used_at is null")).toBe(2);
    const c = new Client(env);
    const listed = await c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) });
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual({
      choose: [
        { id: teacher.id, displayName: 'Derya Aksoy', role: 'teacher' },
        { id: admin.id, displayName: 'Derya Aksoy (office)', role: 'admin' },
      ],
    });
    expect(JSON.stringify(listed.body)).not.toContain(ADDRESS);
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(true);
    expect(String(listed.headers['set-cookie'])).toMatch(/HttpOnly/iu);
    // Nothing is signed in yet, and the link is used up for both accounts.
    expect((await c.get('/api/auth/me')).status).toBe(401);
    expect(count("select count(*) n from one_time_tokens where kind = 'email_signin' and used_at is null")).toBe(0);
    expect(reason(await new Client(env).post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).toBe('SIGNIN_LINK_INVALID');
    const me = await ok(c.post('/api/auth/email-link/choose', { userId: admin.id }));
    expect(me).toMatchObject({ id: admin.id, role: 'admin' });
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(false);
    expect((await ok(c.get('/api/auth/me'))).id).toBe(admin.id);
    // The session is an email-link session (fresh re-authentication, D-108), audited as one.
    expect(count("select count(*) n from audit_events where action = 'auth.login' and entity_id = ? and after_json like '%email_link%'", admin.id)).toBe(1);
    expect(count("select count(*) n from sessions where user_id = ? and auth_method = 'email_link'", admin.id)).toBe(1);
    expect(count('select count(*) n from sessions where user_id = ?', teacher.id)).toBe(0);
    // The cookie went with the choice: a second press needs a new link.
    expect(reason(await c.post('/api/auth/email-link/choose', { userId: teacher.id }))).toBe('SIGNIN_LINK_INVALID');
  });

  it('the code on the device that asked answers the same list; a wrong code counts against every account of the mail', async () => {
    const { mailer, teacher } = await school();
    const { c, requestId, mail } = await request(mailer);
    const code = codeFrom(mail.text);
    const wrong = code === '000000' ? '111111' : '000000';
    const bad = await c.post('/api/auth/email-link/code', { requestId, code: wrong });
    expect(reason(bad)).toBe('SIGNIN_CODE_INVALID');
    expect(count("select count(*) n from one_time_tokens where kind = 'email_signin' and code_attempts = 1")).toBe(2);
    const listed = await ok(c.post('/api/auth/email-link/code', { requestId, code }));
    expect(listed.choose.map((a: { role: string }) => a.role)).toEqual(['teacher', 'admin']);
    expect((await ok(c.post('/api/auth/email-link/choose', { userId: teacher.id }))).id).toBe(teacher.id);
    // The mailbox was proven for the chosen account: its wrong-code count starts again.
    expect(count('select count(*) n from auth_attempts where key = ?', `emailcode:user:${teacher.id}`)).toBe(0);
  });

  it('one account with the address signs in at once with the named mail, as before', async () => {
    const { mailer, s, admin } = await school();
    env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, admin.id)).run();
    const { mail } = await request(mailer);
    expect(mail.text).toContain('Hello Derya Aksoy,');
    const c = new Client(env);
    expect((await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).role).toBe('teacher');
    void s;
  });

  it('an account that can no longer sign in this way is refused at the choice and the list stays for the other', async () => {
    const { mailer, teacher, admin } = await school();
    const { mail } = await request(mailer);
    const c = new Client(env);
    await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }));
    env.db.update(users).set({ email: 'someone.else@school.example' }).where(eq(users.id, admin.id)).run();
    const refused = await c.post('/api/auth/email-link/choose', { userId: admin.id });
    expect(refused.status).toBe(401);
    expect(reason(refused)).toBe('SIGNIN_ACCOUNT_UNAVAILABLE');
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(true);
    expect((await ok(c.post('/api/auth/email-link/choose', { userId: teacher.id }))).id).toBe(teacher.id);
  });

  it('a list is not a session elsewhere: another browser, an id not on it, a tampered or old cookie, a sign-out', async () => {
    const { mailer, s, teacher, admin } = await school();
    const { mail } = await request(mailer);
    const c = new Client(env);
    await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }));
    expect(reason(await new Client(env).post('/api/auth/email-link/choose', { userId: teacher.id }))).toBe('SIGNIN_LINK_INVALID');
    // An account that has the address but was not on the list (another person's mailbox would not be listed either).
    expect(reason(await c.post('/api/auth/email-link/choose', { userId: s.ayse.id }))).toBe('SIGNIN_LINK_INVALID');
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(true);
    const sealed = c.cookies.get(EMAIL_CHOICE_COOKIE)!;
    c.cookies.set(EMAIL_CHOICE_COOKIE, `${sealed.slice(0, -4)}AAAA`);
    expect(reason(await c.post('/api/auth/email-link/choose', { userId: teacher.id }))).toBe('SIGNIN_LINK_INVALID');
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(false);
    // An old list.
    const again = await request(mailer);
    const c2 = new Client(env);
    await ok(c2.post('/api/auth/email-link/complete', { token: tokenFrom(again.mail.text) }));
    env.clock.advance(CHOICE_TTL_MS + 1000);
    expect(reason(await c2.post('/api/auth/email-link/choose', { userId: admin.id }))).toBe('SIGNIN_LINK_INVALID');
    expect((await c2.get('/api/auth/me')).status).toBe(401);
  });

  it('a new request on the same browser drops the list; sign-out drops it too', async () => {
    const { mailer, teacher } = await school();
    const { mail } = await request(mailer);
    const c = new Client(env);
    await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }));
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(true);
    await ok(c.post('/api/auth/email-link/request', { email: ADDRESS }));
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(false);
    const second = mailer.sent.at(-1)!;
    await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(second.text) }));
    await ok(c.post('/api/auth/email-link/choose', { userId: teacher.id }));
    const third = await request(mailer);
    await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(third.mail.text) }));
    await ok(c.post('/api/auth/logout'));
    expect(c.cookies.has(EMAIL_CHOICE_COOKIE)).toBe(false);
  });

  it('an account at its limit of mails gets no row in the shared mail; the link then opens the other one directly', async () => {
    const { mailer, teacher, admin } = await school();
    // Three mails in 15 minutes per account (D-108): three shared requests use up both.
    for (let i = 0; i < 3; i++) await request(mailer);
    expect(mailer.sent).toHaveLength(3);
    await request(mailer);
    expect(mailer.sent).toHaveLength(3);
    // The administrator's window has passed, the teacher's not: only the administrator gets the next mail, named.
    env.db.$client.prepare("update one_time_tokens set created_at = created_at - 3600000 where user_id = ? and kind = 'email_signin'").run(admin.id);
    const { mail } = await request(mailer);
    expect(mailer.sent).toHaveLength(4);
    expect(mail.text).toContain('Hello Derya Aksoy (office),');
    const c = new Client(env);
    expect((await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).id).toBe(admin.id);
    void teacher;
  });

  it('the link still serves the other accounts after the account holding its token stopped working on its own (S49, D-288)', async () => {
    const { mailer, teacher, admin } = await school();
    // The first account (by name) holds the link's token: the teacher. It is deactivated after the mail.
    const { mail } = await request(mailer);
    env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, teacher.id)).run();
    env.db.$client.prepare("update one_time_tokens set used_at = ? where user_id = ? and kind = 'email_signin'").run(env.clock.now(), teacher.id);
    const c = new Client(env);
    expect((await ok(c.post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).id).toBe(admin.id);
    // Once the mail is used, its link opens nothing.
    expect(reason(await new Client(env).post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).toBe('SIGNIN_LINK_INVALID');
  });

  it('a right code uses up the whole mail, also the row of an account whose code path is locked, so its link is dead too (S49, D-288)', async () => {
    const { mailer, teacher, admin } = await school();
    const { c, requestId, mail } = await request(mailer);
    // The administrator's code path is locked (too many wrong codes elsewhere): the code opens only the teacher.
    env.db.$client.prepare('insert into auth_attempts (key, failures, locked_until, updated_at) values (?, 10, ?, ?)').run(`emailcode:user:${admin.id}`, env.clock.now() + 3_600_000, env.clock.now());
    expect((await ok(c.post('/api/auth/email-link/code', { requestId, code: codeFrom(mail.text) }))).id).toBe(teacher.id);
    expect(count("select count(*) n from one_time_tokens where kind = 'email_signin' and used_at is null")).toBe(0);
    expect(reason(await new Client(env).post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }))).toBe('SIGNIN_LINK_INVALID');
  });

  it('the list is in the audit log: one line for each account it offered (S49, D-288)', async () => {
    const { mailer, teacher, admin } = await school();
    const { mail } = await request(mailer);
    await ok(new Client(env).post('/api/auth/email-link/complete', { token: tokenFrom(mail.text) }));
    for (const id of [teacher.id, admin.id]) expect(count("select count(*) n from audit_events where action = 'auth.account_choice' and entity_id = ? and after_json like '%email_link%'", id)).toBe(1);
  });

  it('the choice is counted with the email-link failures when it is refused (D-231)', async () => {
    const { mailer } = await school();
    await request(mailer);
    const before = count("select coalesce(sum(count), 0) n from sign_in_events where kind = 'emailLink'");
    await new Client(env).post('/api/auth/email-link/choose', { userId: 'nobody' });
    expect(count("select coalesce(sum(count), 0) n from sign_in_events where kind = 'emailLink'")).toBe(before + 1);
  });
});

/**
 * S40 (D-228), the two things S35's review left open (ACC-2, ACC-9, ACC-12):
 * 1. When the address of an account changes (by the person in Profile, or by an administrator in
 *    Admin → Accounts), the other active administrators get a notice through the notification system:
 *    the account's id in the row, never an address; never the administrator who made the change;
 *    never a teacher. Administrators have their own list (`admin` access).
 * 2. Wrong current passwords at the re-authentication step count per account (five are free, then it locks,
 *    escalating), besides the route limit that is per address. Fictional people and addresses only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { REAUTH_RATE_LIMIT_MAX } from '../../src/server/config.ts';
import { tx } from '../../src/server/db/client.ts';
import { notifications } from '../../src/server/db/schema.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import { writeAdminNotification } from '../../src/server/modules/notifications/writer.ts';
import { Client, FakeMailer, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { PASSWORD } from '../mcp-helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

let env: TestEnv;
afterEach(async () => env.app.close());

const SMTP = { SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' };
const START = '/api/auth/email/start';
const CONFIRM = '/api/auth/email/confirm';
const LIST = '/api/admin/notifications';
const PASSWORD_ROUTE = '/api/auth/password';
const PIN_ROUTE = '/api/auth/pin';
const NEW_PASSWORD = 'another-long-test-password';
const codeFrom = (text: string) => /\n(\d{6})\n/u.exec(text)![1]!;
const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const rows = () => env.db.select().from(notifications).all();
const reauthAttempt = (id: string) => env.db.$client.prepare('select failures, locked_until as lockedUntil from auth_attempts where key = ?').get(`reauth:user:${id}`);

async function lockReauth(client: Client) {
  for (let i = 0; i < 6; i++) {
    expect(reason(await client.post(PIN_ROUTE, { currentPassword: 'wrong-test-password', pin: '4821' }))).toBe('WRONG_PASSWORD');
  }
  expect((await client.post(PIN_ROUTE, { currentPassword: PASSWORD, pin: '4821' })).status).toBe(429);
}

async function school() {
  const mailer = new FakeMailer();
  env = await makeEnv(SMTP, { mailer });
  const s = await buildSchool(env);
  const second = await seedUser(env, 'admin', 'second.admin');
  const secondClient = new Client(env);
  await secondClient.login('second.admin');
  await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'ayse@school.example' }));
  // The set-up above is not under test.
  env.db.delete(notifications).run();
  mailer.sent.length = 0;
  return { s, mailer, second, secondClient };
}

/** Ayşe changes her own address in Profile: re-authentication, the code to the new address, the code. */
async function changeOwn(s: Awaited<ReturnType<typeof school>>['s'], mailer: FakeMailer, address: string) {
  await ok(s.teacherA.post(START, { currentPassword: PASSWORD, email: address }));
  await ok(s.teacherA.post(CONFIRM, { code: codeFrom(mailer.sent.find((m) => m.to === address)!.text) }));
}

describe('a notice to administrators when an address changes (S40, D-228)', () => {
  it('the person changes their own address: the other administrators get one notice, with ids only', async () => {
    const { s, mailer, secondClient } = await school();
    expect((await s.admin.get(LIST)).body).toMatchObject({ items: [], unread: 0 });
    await changeOwn(s, mailer, 'ayse.new@school.example');

    for (const c of [s.admin, secondClient]) {
      const l = await ok(c.get(LIST));
      expect(l).toMatchObject({ unread: 1, truncated: false, items: [{ category: 'emailChanged', person: { id: s.ayse.id, displayName: 'Test ayse.teacher' }, localDate: '2026-11-09', detail: null, count: 1, read: false }] });
      // Never an address, old or new, in what the administrator is sent or in the stored row.
      expect(JSON.stringify(l)).not.toMatch(/school\.example/u);
    }
    expect(JSON.stringify(rows())).not.toMatch(/school\.example/u);
    expect(rows().map((r) => ({ user: r.userId, student: r.studentId, ctx: r.contextId, entity: r.entity, entityId: r.entityId }))).toEqual(
      expect.arrayContaining([{ user: s.adminUser.id, student: null, ctx: null, entity: 'user', entityId: s.ayse.id }]),
    );
    // The person themself (a teacher) hears nothing: not through the teacher list, not in the bell.
    expect(await ok(s.teacherA.get('/api/teacher/notifications'))).toMatchObject({ items: [], unread: 0 });
    expect((await s.teacherA.get(LIST)).status).toBe(403);
    // The audit log keeps the addresses (who, what) for the administrator who follows the notice up.
    const audit = env.db.$client.prepare("select before_json b, after_json a from audit_events where action = 'auth.email_change'").all() as Array<{ b: string; a: string }>;
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0]!.a)).toMatchObject({ email: 'ayse.new@school.example' });
  });

  it('an administrator who changes another account’s address gets no notice about it; the other administrators do', async () => {
    const { s, second, secondClient } = await school();
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'ayse.moved@school.example' }));
    expect((await ok(s.admin.get(LIST))).items).toEqual([]);
    expect(await ok(secondClient.get(LIST))).toMatchObject({ unread: 1, items: [{ category: 'emailChanged', person: { id: s.ayse.id } }] });
    // A name or language edit that keeps the address is no change.
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { displayName: 'Ayşe Öğretmen' }));
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'AYSE.MOVED@school.example' }));
    expect(rows().filter((r) => r.userId === second.id)).toHaveLength(1);
    // Adding a first address to an account that had none is a change too.
    await ok(s.admin.patch(`/api/admin/users/${s.mehmet.id}`, { email: 'mehmet@school.example' }));
    expect((await ok(secondClient.get(LIST))).items).toHaveLength(2);
  });

  it('an administrator changing their own address notifies the other administrators, never themselves', async () => {
    const { s, mailer, second, secondClient } = await school();
    // The first address of an own account may be set in Accounts (nothing to lose); the second admin has none yet.
    await ok(secondClient.patch(`/api/admin/users/${second.id}`, { email: 'second@school.example' }));
    expect((await ok(secondClient.get(LIST))).items).toEqual([]);
    expect(await ok(s.admin.get(LIST))).toMatchObject({ unread: 1, items: [{ person: { id: second.id } }] });
    // Changing it later goes through Profile with a code to the new address.
    await ok(secondClient.post(START, { currentPassword: PASSWORD, email: 'second.new@school.example' }));
    await ok(secondClient.post(CONFIRM, { code: codeFrom(mailer.sent.at(-1)!.text) }));
    expect((await ok(secondClient.get(LIST))).items).toEqual([]);
    expect(await ok(s.admin.get(LIST))).toMatchObject({ unread: 1, items: [{ person: { id: second.id }, count: 2 }] });
  });

  it('only active administrators get it; with no other administrator nobody does', async () => {
    const { s, mailer, second } = await school();
    await ok(s.admin.post(`/api/admin/users/${second.id}/deactivate`));
    await changeOwn(s, mailer, 'ayse.new@school.example');
    expect(rows().filter((r) => r.category === 'emailChanged').map((r) => r.userId)).toEqual([s.adminUser.id]);
    // Nobody but the actor: no row at all.
    await ok(s.admin.post(`/api/admin/users/${second.id}/reactivate`));
    await ok(s.admin.post(`/api/admin/users/${second.id}/deactivate`));
    const before = rows().length;
    await ok(s.admin.patch(`/api/admin/users/${s.mehmet.id}`, { email: 'mehmet.new@school.example' }));
    expect(rows().length).toBe(before);
  });

  it('repeated changes while unread are one line with a count; the bell count, read marks and the ETag follow', async () => {
    const { s, mailer, secondClient } = await school();
    await changeOwn(s, mailer, 'ayse.one@school.example');
    await changeOwn(s, mailer, 'ayse.two@school.example');
    const l = await ok(s.admin.get(LIST));
    expect(l.items).toHaveLength(1);
    expect(l.items[0]).toMatchObject({ count: 2, read: false });
    const counted = await s.admin.get('/api/admin/notifications/count');
    expect(counted.body).toEqual({ unread: 1 });
    const etag = counted.headers.etag as string;
    expect((await s.admin.req('GET', '/api/admin/notifications/count', undefined, { 'if-none-match': etag })).status).toBe(304);
    // Another administrator's rows are theirs: someone else's ids match nothing.
    const other = (await ok(secondClient.get(LIST))).items[0].id;
    expect(await ok(secondClient.post('/api/admin/notifications/read', { ids: [l.items[0].id] }))).toEqual({ ok: true, unread: 1 });
    expect(await ok(s.admin.get('/api/admin/notifications/count'))).toEqual({ unread: 1 });
    expect(other).not.toBe(l.items[0].id);
    expect(await ok(s.admin.post('/api/admin/notifications/read', { ids: [l.items[0].id] }))).toEqual({ ok: true, unread: 0 });
    expect((await ok(s.admin.get(`${LIST}?unread=1`))).items).toEqual([]);
    expect((await ok(s.admin.get(LIST))).items[0].read).toBe(true);
  });

  it('a notice for an administrator never reaches a teacher’s page, count or digest, and teachers cannot read or mark them', async () => {
    const { s, mailer } = await school();
    await changeOwn(s, mailer, 'ayse.new@school.example');
    expect((await s.teacherA.get('/api/admin/notifications/count')).status).toBe(403);
    expect((await s.teacherA.post('/api/admin/notifications/read', { all: true })).status).toBe(403);
    expect((await s.admin.get('/api/teacher/notifications')).status).toBe(403);
    // A group filter on the teacher page never lists it either.
    expect(await ok(s.teacherA.get('/api/teacher/notifications?group=other'))).toMatchObject({ items: [] });
    // The digest really runs for the teacher (an address, the switch on, the hour reached): nothing is in it.
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: {}, digest: { enabled: true, hour: 0, includeNames: true } }));
    mailer.sent.length = 0;
    env.clock.advance(60 * 60_000);
    const before = rows();
    await runNotificationTick(env.deps);
    expect(mailer.sent.filter((m) => m.to === 'ayse.new@school.example')).toEqual([]);
    expect(env.db.$client.prepare('select user_id u, status st from notification_digests').all()).toEqual([{ u: s.ayse.id, st: 'empty' }]);
    expect(rows()).toEqual(before); // the administrators' rows are left alone by the teacher digest
  });
});

describe('administrator notice writer dedupe (ACC-9, D-228)', () => {
  it('entity groups only unread rows about the same record', async () => {
    const { s, second, secondClient } = await school();
    const write = (entityId: string) => tx(env.db, () => writeAdminNotification(env.deps, {
      category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId, actorUserId: s.adminUser.id,
    }));
    write(s.ayse.id);
    write(s.ayse.id);
    write(s.mehmet.id);
    expect(rows()).toHaveLength(2);
    const original = rows().find((r) => r.entityId === s.ayse.id)!;
    expect(original).toMatchObject({ count: 2, readAt: null, userId: second.id });
    await ok(secondClient.post(`${LIST}/read`, { ids: [original.id] }));
    write(s.ayse.id);
    const forAyse = rows().filter((r) => r.entityId === s.ayse.id);
    expect(forAyse).toHaveLength(2);
    expect(forAyse).toContainEqual({ ...original, readAt: env.clock.now() });
    expect(forAyse.find((r) => r.id !== original.id)).toMatchObject({ count: 1, readAt: null });
  });

  it.each(['daily', 'dailyOnce'] as const)('%s keeps one row per recipient per school day without a student or entity id', async (dedupe) => {
    const { s, second, secondClient } = await school();
    // Exercise the two general modes before a real daily category is added. The entity kind is
    // required by the schema, but these summaries are not about a record (`entityId: null`).
    const write = (count: number) => tx(env.db, () => writeAdminNotification(env.deps, {
      category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: null, actorUserId: second.id, count,
    }, { excludeActor: false, dedupe, aboutPerson: false, mandatory: false }));
    env.clock.advance((13 * 60 + 59) * 60_000); // 23:59 at school, 20:59 UTC
    write(1);
    const first = rows();
    expect(first).toHaveLength(2);
    expect(first.map((r) => r.userId).sort()).toEqual([s.adminUser.id, second.id].sort());
    for (const row of first) expect(row).toMatchObject({ studentId: null, subjectId: null, contextId: null, entityId: null, localDate: '2026-11-09', count: 1 });
    await ok(s.admin.post(`${LIST}/read`, { all: true }));
    await ok(secondClient.post(`${LIST}/read`, { all: true }));
    const read = rows();
    env.clock.advance(1_000);
    write(2);
    if (dedupe === 'dailyOnce') {
      expect(rows()).toEqual(read);
    } else {
      expect(rows()).toEqual(read.map((r) => ({ ...r, count: 3, digestedCount: 1, readAt: null, updatedAt: env.clock.now() })));
    }
    env.clock.advance(60_000); // next school day, still the same UTC date
    write(4);
    expect(rows()).toHaveLength(4);
    expect(rows().filter((r) => r.localDate === '2026-11-10').map((r) => r.count)).toEqual([4, 4]);
  });

  it('entity with a null entityId always inserts a new row', async () => {
    await school();
    const write = () => tx(env.db, () => writeAdminNotification(env.deps, { category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: null }));
    write();
    write();
    expect(rows()).toHaveLength(4); // two administrators, two events
  });

  it('an event may name the school day it is about: that day is the row date and the daily lookup key', async () => {
    const { second } = await school();
    const write = (localDate?: string) => tx(env.db, () => writeAdminNotification(env.deps, {
      category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: null, actorUserId: second.id, ...(localDate ? { localDate } : {}),
    }, { excludeActor: false, dedupe: 'dailyOnce', aboutPerson: false, mandatory: false }));
    write('2026-11-08'); // written on 2026-11-09 about the day before
    expect(rows().map((r) => r.localDate)).toEqual(['2026-11-08', '2026-11-08']);
    write('2026-11-08'); // the same day again changes nothing
    expect(rows()).toHaveLength(2);
    write(); // today's own row is separate
    expect(rows().map((r) => r.localDate).sort()).toEqual(['2026-11-08', '2026-11-08', '2026-11-09', '2026-11-09']);
    expect(() => write('9 Nov 2026')).toThrow(/localDate/u);
    expect(() => write('2026-11-08x')).toThrow(/localDate/u);
  });
});

describe('wrong passwords at re-authentication count per account (S40, D-228)', () => {
  it('five wrong passwords are free, the sixth locks the account’s re-authentication, even from other addresses and with the right password', async () => {
    const { s } = await school();
    // The route limit is per address (5 per 15 minutes): each try comes from another address, so
    // only the account's own count can stop the guessing.
    for (let i = 1; i <= 6; i++) {
      s.teacherA.ip = `10.1.0.${i}`;
      expect(reason(await s.teacherA.post(START, { currentPassword: `wrong-password-${i}`, email: 'ayse.new@school.example' }))).toBe('WRONG_PASSWORD');
    }
    s.teacherA.ip = '10.1.0.99';
    const locked = await s.teacherA.post(START, { currentPassword: PASSWORD, email: 'ayse.new@school.example' });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('RATE_LIMITED');
    expect(locked.body.error.details.retryAt).toBe(env.clock.now() + 60_000);
    // The lock is the account's: other re-authenticating routes and addresses are refused as well.
    s.teacherA.ip = '10.1.0.100';
    expect((await s.teacherA.post('/api/auth/password', { currentPassword: PASSWORD, newPassword: 'another-long-password-1' })).status).toBe(429);
    expect((await s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' })).status).toBe(429);
    // Another account is not affected.
    s.teacherB.ip = '10.2.0.1';
    await ok(s.teacherB.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' }));
    // After the minute the right password works again and clears the count.
    env.clock.advance(60_001);
    s.teacherA.ip = '10.1.0.101';
    await ok(s.teacherA.post(START, { currentPassword: PASSWORD, email: 'ayse.new@school.example' }));
    expect(env.db.$client.prepare("select count(*) n from auth_attempts where key like 'reauth:user:%'").get()).toEqual({ n: 0 });
  });

  it('a right password clears the count; the lockout escalates (1, 2 minutes …)', async () => {
    const { s } = await school();
    const wrong = (i: number) => {
      s.teacherA.ip = `10.3.${Math.floor(i / 200)}.${(i % 200) + 1}`;
      return s.teacherA.post('/api/auth/pin', { currentPassword: `wrong-${i}`, pin: '4821' });
    };
    for (let i = 0; i < 4; i++) expect(reason(await wrong(i))).toBe('WRONG_PASSWORD');
    s.teacherA.ip = '10.3.250.1';
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' }));
    // The count started over: five more wrong ones are free again, the sixth locks for a minute.
    for (let i = 10; i < 16; i++) expect(reason(await wrong(i))).toBe('WRONG_PASSWORD');
    expect((await wrong(16)).status).toBe(429);
    env.clock.advance(60_001);
    expect(reason(await wrong(17))).toBe('WRONG_PASSWORD'); // the seventh failure: two minutes
    const again = await wrong(18);
    expect(again.status).toBe(429);
    expect(again.body.error.details.retryAt).toBe(env.clock.now() + 2 * 60_000);
  });

  it('admits exactly six password checks in a burst of 30 parallel requests to one account', async () => {
    const { s } = await school();
    const clients = Array.from({ length: 30 }, (_, i) => {
      const client = new Client(env);
      client.cookies = new Map(s.teacherA.cookies);
      client.ip = `192.0.2.${i + 1}`; // Each inject is below the per-address limit.
      return client;
    });
    const results = await Promise.all(clients.map((client) => client.post(PASSWORD_ROUTE, { currentPassword: 'wrong-test-password', newPassword: NEW_PASSWORD })));
    // WRONG_PASSWORD comes from the hash-check path for these valid, non-empty inputs.
    expect(results.filter((r) => r.status === 401 && reason(r) === 'WRONG_PASSWORD')).toHaveLength(6);
    expect(results.filter((r) => r.status === 429 && r.body.error.details.retryAt === env.clock.now() + 60_000)).toHaveLength(24);
    expect(reauthAttempt(s.ayse.id)).toEqual({ failures: 6, lockedUntil: env.clock.now() + 60_000 });
  });

  it.each([
    { path: PASSWORD_ROUTE, missing: { newPassword: NEW_PASSWORD }, invalidStatus: 400 },
    { path: PIN_ROUTE, missing: { pin: '4821' }, invalidStatus: 401 },
  ])('$path limits requests from one address independently of the account lock', async ({ path, missing, invalidStatus }) => {
    const { s } = await school();
    s.teacherA.ip = '192.0.2.50';
    // No password guesses: use the request budget without changing the account's failure count.
    for (let i = 0; i < REAUTH_RATE_LIMIT_MAX; i++) {
      expect((await s.teacherA.post(path, missing)).status).toBe(invalidStatus);
    }
    expect(reauthAttempt(s.ayse.id)).toBeUndefined();
    const valid = { ...missing, currentPassword: PASSWORD };
    const blocked = await s.teacherA.post(path, valid);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    s.teacherA.ip = '192.0.2.51';
    await ok(s.teacherA.post(path, valid));
  });

  it('an omitted current password is refused without incrementing existing failures', async () => {
    const { s } = await school();
    expect(reason(await s.teacherA.post(PIN_ROUTE, { currentPassword: 'wrong-test-password', pin: '4821' }))).toBe('WRONG_PASSWORD');
    for (let i = 0; i < 6; i++) {
      expect(reason(await s.teacherA.post(PIN_ROUTE, { pin: '4821' }))).toBe('WRONG_PASSWORD');
    }
    expect(reauthAttempt(s.ayse.id)).toEqual({ failures: 1, lockedUntil: null });
    await ok(s.teacherA.post(PIN_ROUTE, { currentPassword: PASSWORD, pin: '4821' }));
  });

  it('a successful password sign-in clears the re-authentication lock, and a failed one does not', async () => {
    const { s } = await school();
    await lockReauth(s.teacherA);
    const again = new Client(env);
    expect((await again.post('/api/auth/login', { login: 'ayse.teacher', password: 'wrong-test-password' })).status).toBe(401);
    expect(reauthAttempt(s.ayse.id)).toMatchObject({ failures: 6 });
    await again.login('ayse.teacher');
    expect(reauthAttempt(s.ayse.id)).toBeUndefined();
    await ok(s.teacherA.post(PIN_ROUTE, { currentPassword: PASSWORD, pin: '4821' }));
  });

  it('an administrator reset clears the lock before the person signs in with the temporary password', async () => {
    const { s } = await school();
    await lockReauth(s.teacherA);
    const { temporaryPassword } = await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/reset-password`));
    expect(reauthAttempt(s.ayse.id)).toBeUndefined();
    const again = new Client(env);
    await again.login('ayse.teacher', temporaryPassword);
    await ok(again.post(PASSWORD_ROUTE, { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD }));
  });

  it('completing a mail reset clears the lock before the person signs in again', async () => {
    const { s, mailer } = await school();
    await lockReauth(s.teacherA);
    const again = new Client(env);
    await ok(again.post('/api/auth/password-reset/request', { email: 'ayse@school.example' }));
    const token = /#token=([A-Za-z0-9_-]+)/u.exec(mailer.sent.at(-1)!.text)![1]!;
    expect(reauthAttempt(s.ayse.id)).toMatchObject({ failures: 6 });
    await ok(again.post('/api/auth/password-reset/complete', { token, newPassword: NEW_PASSWORD }));
    expect(reauthAttempt(s.ayse.id)).toBeUndefined();
    await again.login('ayse.teacher', NEW_PASSWORD);
    await ok(again.post(PIN_ROUTE, { currentPassword: NEW_PASSWORD, pin: '4821' }));
  });
});

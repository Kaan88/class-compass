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
import { notifications } from '../../src/server/db/schema.ts';
import { Client, FakeMailer, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { PASSWORD } from '../mcp-helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

let env: TestEnv;
afterEach(async () => env.app.close());

const SMTP = { SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' };
const START = '/api/auth/email/start';
const CONFIRM = '/api/auth/email/confirm';
const LIST = '/api/admin/notifications';
const codeFrom = (text: string) => /\n(\d{6})\n/u.exec(text)![1]!;
const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const rows = () => env.db.select().from(notifications).all();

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
      expect(l).toMatchObject({ unread: 1, truncated: false, items: [{ category: 'emailChanged', person: { id: s.ayse.id, displayName: 'Test ayse.teacher' }, count: 1, read: false }] });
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
    // After the minute the right password works again and the count starts over.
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

  it('the sign-in has its own count: a locked re-authentication does not stop signing in, nor the reverse', async () => {
    const { s } = await school();
    for (let i = 1; i <= 6; i++) {
      s.teacherA.ip = `10.4.0.${i}`;
      await s.teacherA.post('/api/auth/pin', { currentPassword: `wrong-${i}`, pin: '4821' });
    }
    expect(env.db.$client.prepare("select failures f from auth_attempts where key like 'reauth:user:%'").get()).toEqual({ f: 6 });
    const again = new Client(env);
    again.ip = '10.4.1.1';
    await again.login('ayse.teacher');
    expect(env.db.$client.prepare("select count(*) n from auth_attempts where key like 'login:user:%'").get()).toEqual({ n: 0 });
  });
});

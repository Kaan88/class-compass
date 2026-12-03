import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { v7 } from 'uuid';
import { LESSON_AUTO_END_AFTER_MS } from '../../src/shared/lessonLimits.ts';
import { openDatabase } from '../../src/server/db/client.ts';
import { lessonAutoEndEmails, users, userSettings } from '../../src/server/db/schema.ts';
import { sweepForgottenLessons } from '../../src/server/modules/lessons/autoEnd.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import { Client, FakeMailer, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

const settingsPath = '/api/teacher/notification-settings';
const address = 'teacher@example.org';
const otherAddress = 'other@example.org';
let env: TestEnv;
let s: School;
let mailer: FakeMailer;

beforeEach(async () => {
  mailer = new FakeMailer();
  env = await makeEnv({}, { mailer });
  s = await buildSchool(env);
});
afterEach(async () => env.app.close());

async function command(type: string, fields: Record<string, unknown> = {}, client = s.teacherA) {
  const response = await ok(client.post('/api/commands', {
    commands: [{ opId: v7(), type, payload: { contextId: s.ctxA.id, ...fields } }],
  }));
  expect(response.results[0]).toMatchObject({ ok: true });
  return response.results[0].result;
}

const start = async (steps = {}) => (await command('lesson.start', { othersPresent: true, steps })).lessonId as string;
const state = () => ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`));
const mailTick = () => runNotificationTick(env.deps);
const jobs = () => env.db.select().from(lessonAutoEndEmails).all();
const contact = (id = s.ayse.id, email = address) => ok(s.admin.patch(`/api/admin/users/${id}`, { email }));

describe('automatic-end email (S54, LES-3, D-218, D-315)', () => {
  it('sends immediately outside the settle transaction to the notice recipient, with the local facts and an ordinary app link', async () => {
    await contact();
    await contact(s.mehmet.id, otherAddress);
    await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.english.id }));
    await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { timezone: 'Europe/London' }));
    const record = mailer.send.bind(mailer);
    const send = vi.spyOn(mailer, 'send');
    send.mockImplementation(async (msg) => {
      expect(env.db.$client.inTransaction).toBe(false);
      expect(jobs()).toEqual([expect.objectContaining({ userId: s.ayse.id, status: 'sending', attemptedAt: env.clock.now() })]);
      await record(msg);
    });
    const id = await start();
    env.clock.advance(17 * 60_000);
    await command('lesson.stillTeaching', { lessonId: id });
    env.clock.advance(LESSON_AUTO_END_AFTER_MS - 17 * 60_000);
    expect((await state()).lesson).toBeNull();
    await setImmediate();
    expect(mailer.sent).toHaveLength(1);
    const [mail] = mailer.sent;
    expect(mail!.to).toBe(address);
    expect(mail!.html).toContain('<html lang="en">');
    expect(mail!.text).toContain('3-A · English');
    expect(mail!.text).toContain('Monday 9 November');
    expect(mail!.text).toContain('Last activity: 07:17');
    expect(mail!.text).toContain('Fill-in deadline: End of Tuesday 10 November');
    expect(mail!.text).toContain('- Lesson reflection');
    expect(mail!.text).not.toMatch(/- (Reveal|Thank|Answer)/u);
    const link = new URL(mail!.text.match(/Fill in End Lesson: (\S+)/u)![1]!);
    expect(link.origin).toBe(env.config.origins.main);
    expect(link.pathname).toBe('/teacher');
    expect([...link.searchParams]).toEqual([['fillIn', id]]);
    expect(link.hash).toBe('');
    const fillInApi = `/api/teacher/lessons/${link.searchParams.get('fillIn')}/fill-in`;
    const teacher = new Client(env);
    await teacher.login('ayse.teacher');
    expect(await ok(teacher.get(fillInApi))).toMatchObject({ endedAt: env.clock.now() - LESSON_AUTO_END_AFTER_MS + 17 * 60_000 });
    expect((await new Client(env).get(fillInApi)).status).toBe(401);
    expect((await s.teacherB.get(fillInApi)).status).toBe(404);
    await Promise.all([mailTick(), mailTick()]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(jobs()).toEqual([expect.objectContaining({ lessonId: id, status: 'sent' })]);
  });

  it('renders in Turkish and lists only applicable steps, without identities or record text', async () => {
    await contact();
    env.db.update(users).set({ locale: 'tr' }).where(eq(users.id, s.ayse.id)).run();
    const names = ['Lale Bulut', 'Ece Deniz', 'Poyraz Duru'];
    for (const fullName of names) await addStudent(s.teacherA, s.c3a.id, { fullName });
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/lessonGoals`, { enabled: true }));
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/assistant/plan`, {}));
    const privateGoal = 'Bu cümle e-postaya girmeyecek';
    const id = await start({ lessonGoal: { text: privateGoal } });
    await command('secret.draw', { lessonId: id });
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    expect(sweepForgottenLessons(env.deps)).toMatchObject({ ended: 1 });
    await setImmediate();
    expect(mailer.sent).toHaveLength(1);
    const [mail] = mailer.sent;
    expect(mail!.html).toContain('<html lang="tr">');
    expect(mail!.text).toContain('3-A · İngilizce');
    expect(mail!.text).toContain('10 Kasım Salı');
    expect(mail!.text).toContain('Son etkinlik: 10:00');
    for (const label of ['Gizli öğrencileri açıkla', 'Sınıf yardımcısına teşekkür', 'Ders hedefinin sonucu', 'Ders değerlendirmesi']) {
      expect(mail!.text).toContain(`- ${label}`);
      expect(mail!.html).toContain(label);
    }
    for (const value of [...names, privateGoal]) expect(mail!.text + mail!.html).not.toContain(value);
  });

  it('defaults older stored settings without resetting them and honours the email switch', async () => {
    await contact();
    const old = { categories: { goalCreated: false }, digest: { enabled: false, hour: 13, includeNames: true } };
    env.db.insert(userSettings).values({ userId: s.ayse.id, key: 'notifications.settings', valueJson: old, updatedAt: env.clock.now() }).run();
    expect(await ok(s.teacherA.get(settingsPath))).toMatchObject({ ...old, lessonAutoEndedEmail: true });
    expect(await ok(s.teacherA.put(settingsPath, { ...old, lessonAutoEndedEmail: false }))).toMatchObject({ lessonAutoEndedEmail: false });
    expect(await ok(s.teacherA.put(settingsPath, old))).toMatchObject({ ...old, lessonAutoEndedEmail: false });
    await start();
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    expect((await state()).lesson).toBeNull();
    await mailTick();
    expect(mailer.sent).toEqual([]);
    expect(jobs()).toEqual([]);
    const teacher = new Client(env);
    await teacher.login('ayse.teacher');
    expect((await ok(teacher.get('/api/teacher/notifications?group=lessons'))).items).toEqual([expect.objectContaining({ category: 'lessonAutoEnded' })]);
  });

  it.each(['no address', 'deactivated', 'notice switched off', 'ended by the teacher'] as const)('does not mail when %s', async (reason) => {
    if (reason !== 'no address') await contact();
    if (reason === 'notice switched off') {
      const settings = await ok(s.teacherA.get(settingsPath));
      await ok(s.teacherA.put(settingsPath, { ...settings, categories: { lessonAutoEnded: false } }));
    }
    const id = await start();
    if (reason === 'deactivated') await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
    if (reason === 'ended by the teacher') await command('lesson.end', { lessonId: id, steps: {} });
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    sweepForgottenLessons(env.deps);
    await setImmediate();
    await mailTick();
    expect(mailer.sent).toEqual([]);
    expect(jobs()).toEqual([]);
  });

  it('skips a pending job once End Lesson was filled in', async () => {
    await contact();
    const id = await start();
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    // Model a restart before the immediate dispatch by letting the recovery tick see the job.
    sweepForgottenLessons({ ...env.deps, mailer: null });
    expect(jobs()).toEqual([expect.objectContaining({ lessonId: id, status: 'pending' })]);
    await command('lesson.end', { lessonId: id, steps: { reflection: { rating: 3 } } });
    await mailTick();
    expect(mailer.sent).toEqual([]);
    expect(jobs()).toEqual([expect.objectContaining({ lessonId: id, status: 'skipped', attemptedAt: null })]);
  });

  it('records a failure from an immediate send and never retries it on a read or tick', async () => {
    await contact();
    const send = vi.spyOn(mailer, 'send').mockRejectedValue(new Error('fake SMTP failure'));
    const id = await start();
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    expect((await state()).lesson).toBeNull();
    await setImmediate();
    expect(jobs()).toEqual([expect.objectContaining({ lessonId: id, status: 'failed', attemptedAt: env.clock.now() })]);
    expect((await state()).lesson).toBeNull();
    await Promise.all([mailTick(), mailTick()]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('overlapping recovery ticks on separate SQLite connections share the claim', async () => {
    await contact();
    const id = await start();
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    sweepForgottenLessons({ ...env.deps, mailer: null });
    const dir = await mkdtemp(path.join(tmpdir(), 'class-compass-lesson-mail-'));
    const file = path.join(dir, 'school.sqlite');
    await env.db.$client.backup(file);
    const first = openDatabase(file);
    const second = openDatabase(file);
    try {
      const inFlight = Promise.withResolvers<void>();
      const send = vi.spyOn(mailer, 'send').mockReturnValue(inFlight.promise);
      const tickOne = runNotificationTick({ ...env.deps, db: first });
      try {
        await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
        await runNotificationTick({ ...env.deps, db: second });
        expect(send).toHaveBeenCalledTimes(1);
        expect(second.select().from(lessonAutoEndEmails).get()).toMatchObject({ lessonId: id, status: 'sending' });
      } finally {
        inFlight.resolve();
        await tickOne;
      }
      expect(second.select().from(lessonAutoEndEmails).get()).toMatchObject({ lessonId: id, status: 'sent' });
    } finally {
      first.$client.close();
      second.$client.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

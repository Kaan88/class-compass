/**
 * The ODTÜ showcase (seed:showcase, S50, D-300, OPS-5): two password accounts and three ODTÜ classes on the
 * demo school, filled through the demo history engine so the newer features show at the first sign-in.
 * A throw-away in-memory database with the demo seed and a short demo history; the clock is a Wednesday
 * afternoon, so "this week" has past school days. Fictional data only.
 */
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { addDaysIso } from '../../src/shared/byWhen.ts';
import { schoolSettings, users } from '../../src/server/db/schema.ts';
import { notifyGoalsDueSoon } from '../../src/server/modules/notifications/goalsDueSoon.ts';
import { isModuleAvailable, isModuleEnabled } from '../../src/server/modules/school/modules.ts';
import { buildBoard } from '../../src/server/modules/superSpeakers/service.ts';
import { SeedRefused, seedDemo } from '../../src/server/seed/demo.ts';
import { seedDemoHistory } from '../../src/server/seed/history.ts';
import { PASSWORDS_OFF_REFUSAL, SHOWCASE_ACCOUNTS, SHOWCASE_CLASSES, seedShowcase } from '../../src/server/seed/showcase.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { ok } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let env: TestEnv;
afterEach(async () => env?.app.close());

/** Wednesday 2026-12-02 14:00 Istanbul: Monday and Tuesday of this week are history. */
const WEDNESDAY = Date.UTC(2026, 11, 2, 11, 0, 0);
const TODAY = '2026-12-02';
const all = (q: string, ...args: unknown[]) => env.db.$client.prepare(q).all(...args) as Array<Record<string, any>>;
const one = (q: string, ...args: unknown[]) => env.db.$client.prepare(q).get(...args) as Record<string, any>;
const rows = (table: string) => one(`select count(*) as n from ${table}`).n as number;
const TABLES = ['users', 'classes', 'students', 'teaching_contexts', 'lessons', 'goals', 'class_point_events', 'point_events', 'scorer_links', 'notifications', 'student_page_settings', 'audit_events'];

async function demoSchool() {
  env = await makeEnv();
  env.clock.t = WEDNESDAY;
  await seedDemo(env.deps, { fixedPassword: 'demo-showcase-password' });
  seedDemoHistory(env.deps, { weeks: 2 });
}

describe('seed:showcase', () => {
  it('adds the ODTÜ administrator and teacher with classes that show every newer feature, once', async () => {
    await demoSchool();
    const before: Record<string, number> = Object.fromEntries(TABLES.map((t) => [t, rows(t)]));
    const r = await seedShowcase(env.deps);
    if (r.status !== 'created') throw new Error('expected a new showcase');

    // Two accounts in Turkish; strong one-time passwords that sign in; the teacher's PIN unlocks.
    expect(r.accounts.map((a) => [a.login, a.displayName, a.role])).toEqual([
      ['odtu-yonetici@demo.example', 'ODTÜ Yönetici', 'admin'],
      ['odtu-ogretmen@demo.example', 'ODTÜ Öğretmen', 'teacher'],
    ]);
    for (const a of r.accounts) expect(a.password.length).toBeGreaterThanOrEqual(24);
    expect(r.accounts[0]!.password).not.toBe(r.accounts[1]!.password);
    expect(r.teacherPin).toMatch(/^\d{6}$/u);
    const accounts = env.db.select().from(users).all().filter((u) => u.login.startsWith('odtu-'));
    expect(accounts.map((u) => u.locale)).toEqual(['tr', 'tr']);
    expect(accounts.every((u) => !u.mustChangePassword && u.signInMethod === 'password' && u.email === u.login)).toBe(true);
    const admin = new Client(env);
    expect((await admin.login(r.accounts[0]!.login, r.accounts[0]!.password)).status).toBe(200);
    const teacher = new Client(env);
    expect((await teacher.login(r.accounts[1]!.login, r.accounts[1]!.password)).status).toBe(200);
    expect((await teacher.post('/api/auth/pin/unlock', { pin: r.teacherPin })).status).toBe(200);
    // Nothing secret is stored or audited in clear.
    const audit = JSON.stringify(all('select * from audit_events'));
    for (const secret of [...r.accounts.map((a) => a.password), `"${r.teacherPin}"`]) expect(audit).not.toContain(secret);

    // The teacher's classes: three new ODTÜ classes with fictional children, four class+subjects.
    expect(r.classes.map((c) => c.name)).toEqual(SHOWCASE_CLASSES.map((c) => c.name));
    const contexts = (await ok(teacher.get('/api/teacher/contexts'))).contexts as Array<{ id: string; classId: string; className: string; subjectName: { en: string } }>;
    expect(contexts.map((c) => `${c.className} ${c.subjectName.en}`).sort()).toEqual(['ODTÜ 2-A English', 'ODTÜ 3-A English', 'ODTÜ 3-A Mathematics', 'ODTÜ 4-A English']);
    expect(rows('students') - before.students!).toBe(16 + 20 + 22);
    expect(r.history.contexts).toBe(4);
    expect(r.history.lessons).toBeGreaterThan(30);
    const ids = contexts.map((c) => c.id);
    const inOurs = `context_id in (${ids.map(() => '?').join(',')})`;

    // Class Points and Lesson goals on everywhere; a ladder with characters and privileges in all three states.
    for (const id of ids) for (const m of ['classPoints', 'lessonGoals', 'attendance', 'counters'] as const) expect(isModuleEnabled(env.db, id, m), `${m} ${id}`).toBe(true);
    expect(one(`select count(*) n from class_point_steps where ${inOurs}`, ...ids).n).toBe(12);
    expect(one(`select count(*) n from class_point_events where ${inOurs} and value > 0`, ...ids).n).toBeGreaterThan(50);
    expect(one(`select count(*) n from class_point_choices where ${inOurs}`, ...ids).n).toBeGreaterThan(20);
    expect(one(`select count(*) n from class_point_reached where ${inOurs} and kind_snapshot = 'character'`, ...ids).n).toBeGreaterThan(5);
    const privileges = new Set(all(`select privilege_state s from class_point_reached where ${inOurs} and kind_snapshot = 'privilege'`, ...ids).map((x) => x.s));
    expect([...privileges].sort()).toEqual(['done', 'owed', 'planned']);
    // Gives in this week's lessons (Monday and Tuesday).
    expect(one(`select count(*) n from class_point_events where ${inOurs} and local_date >= '2026-11-30'`, ...ids).n).toBeGreaterThan(0);
    // Lesson goals answered at End Lesson; late arrivals this week.
    expect(one(`select count(*) n from lesson_goals where ${inOurs} and outcome is not null`, ...ids).n).toBeGreaterThan(5);
    const classIds = [...new Set(contexts.map((c) => c.classId))];
    expect(one(`select count(*) n from attendance_daily where status = 'late' and local_date >= '2026-11-30' and class_id in (${classIds.map(() => '?').join(',')})`, ...classIds).n).toBeGreaterThan(0);

    // Student page settings: Simple with Listen in 2-A, Full elsewhere, the avatar tile off in Mathematics, 4-A reordered.
    const page = async (name: string, subject: string) => (await ok(teacher.get(`/api/teacher/contexts/${contexts.find((c) => c.className === name && c.subjectName.en === subject)!.id}/student-page`))).settings;
    const simple = await page('ODTÜ 2-A', 'English');
    expect([simple.layout, simple.listen, simple.ways.text]).toEqual(['simple', true, true]);
    expect((await page('ODTÜ 3-A', 'English')).layout).toBe('full');
    expect((await page('ODTÜ 3-A', 'Mathematics')).full.on.avatar).toBe(false);
    expect((await page('ODTÜ 4-A', 'English')).full.order.slice(0, 2)).toEqual(['points', 'homework']);

    // "By when" days relative to today: three Soon per class+subject, more later; one pinned goal per class+subject.
    const soon = all(`select g.id, g.review_on d from goals g where g.status = 'active' and g.deleted_at is null and g.review_on between ? and ? and g.student_id in (select student_id from enrolments where class_id in (${classIds.map(() => '?').join(',')}))`, addDaysIso(TODAY, 1), addDaysIso(TODAY, 3), ...classIds);
    expect(soon.length).toBe(12);
    expect(one(`select count(*) n from goals where pinned_at is not null and status = 'active'`).n).toBe(4);
    // The teacher's reminders come with the notification tick (every five minutes in the app).
    notifyGoalsDueSoon(env.deps);
    const teacherId = accounts.find((u) => u.role === 'teacher')!.id;
    expect(one(`select count(*) n from notifications where user_id = ? and category = 'goalDueSoon'`, teacherId).n).toBe(12);
    // The bell: this week's notifications are new, older ones were read at the end of their week.
    const bell = await ok(teacher.get('/api/teacher/notifications/count'));
    expect(bell.unread).toBeGreaterThan(10);
    expect(one(`select count(*) n from notifications where user_id = ? and read_at is not null`, teacherId).n).toBeGreaterThan(10);

    // The pinned child's page: the pinned goal on home with its Soon day, in the Simple layout.
    const pinned = one(`select g.student_id s, g.id g, g.review_on d from goals g join enrolments e on e.student_id = g.student_id join classes c on c.id = e.class_id where g.pinned_at is not null and c.name = 'ODTÜ 2-A'`);
    const child = await openLink(env, await linkUrl(teacher, contexts.find((c) => c.className === 'ODTÜ 2-A')!.classId, pinned.s));
    const home = await ok(child.get('/api/student/page'));
    expect(home.subjects[0].page.layout).toBe('simple');
    expect(JSON.stringify(home)).toContain(pinned.g);
    expect(pinned.d <= addDaysIso(TODAY, 3)).toBe(true);

    // Super Speakers: on, an ODTÜ scorer link (never printed), and three ODTÜ children on this week's podium.
    expect(isModuleAvailable(env.db, 'superSpeakers')).toBe(true);
    expect(all(`select label from scorer_links`).map((x) => x.label)).toContain('ODTÜ puanlayıcı');
    const board = buildBoard(env.db, env.clock.now());
    expect(board.places.length).toBe(3);
    expect(JSON.stringify(board.places)).toContain('ODTÜ');
    // Reports of this month have data; the administrator sees both new accounts.
    const report = await ok(teacher.get(`/api/teacher/contexts/${ids[0]}/report?from=2026-11-01&to=${TODAY}`));
    expect(JSON.stringify(report).length).toBeGreaterThan(2000);
    const list = JSON.stringify(await ok(admin.get('/api/admin/users')));
    for (const a of SHOWCASE_ACCOUNTS) expect(list).toContain(a.login);

    // A second run reports the accounts and changes nothing.
    const after: Record<string, number> = Object.fromEntries(TABLES.map((t) => [t, rows(t)]));
    expect(after.users! - before.users!).toBe(2);
    const again = await seedShowcase(env.deps);
    expect(again).toEqual({ status: 'exists', logins: ['odtu-ogretmen@demo.example', 'odtu-yonetici@demo.example'] });
    expect(Object.fromEntries(TABLES.map((t) => [t, rows(t)]))).toEqual(after);
  }, 240_000);

  it('refuses in production, outside the demo school, while passwords are off, and when only part of it exists', async () => {
    env = await makeEnv({ NODE_ENV: 'production', isProd: true });
    await expect(seedShowcase(env.deps)).rejects.toThrow(/NODE_ENV=production/);
    await env.app.close();

    env = await makeEnv();
    await expect(seedShowcase(env.deps)).rejects.toThrow(/not the demo school/);
    await seedDemo(env.deps);
    env.db.update(schoolSettings).set({ schoolName: 'Real School' }).run();
    await expect(seedShowcase(env.deps)).rejects.toThrow(/not the demo school/);
    env.db.update(schoolSettings).set({ schoolName: 'Demo Primary School' }).run();

    // Passwords switched off (S30, D-207): the operator switches them back on first; nothing is written.
    const audits = rows('audit_events');
    env.db.update(schoolSettings).set({ passwordsOff: true }).run();
    await expect(seedShowcase(env.deps)).rejects.toThrow(SeedRefused);
    await expect(seedShowcase(env.deps)).rejects.toThrow(PASSWORDS_OFF_REFUSAL);
    expect(rows('audit_events')).toBe(audits);
    env.db.update(schoolSettings).set({ passwordsOff: false }).run();

    // One of the two accounts made by hand: refused, nothing changed.
    await seedUser(env, 'teacher', 'odtu-ogretmen@demo.example');
    const withOne = rows('audit_events');
    await expect(seedShowcase(env.deps)).rejects.toThrow(/Only part of the showcase exists/);
    expect(env.db.select({ n: sql<number>`count(*)` }).from(users).where(eq(users.login, 'odtu-yonetici@demo.example')).get()!.n).toBe(0);
    expect(rows('audit_events')).toBe(withOne);
  });
});

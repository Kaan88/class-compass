/**
 * The ODTÜ showcase (seed:showcase, S50, D-300, OPS-5): two password accounts and three ODTÜ classes on the
 * demo school, filled through the demo history engine so the newer features show at the first sign-in.
 * Throw-away in-memory databases with the demo seed (and, for the main case, a short demo history).
 * Fictional data only. The roll-back of a run that fails part-way is in seed-showcase-rollback.test.ts.
 */
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { addDaysIso } from '../../src/shared/byWhen.ts';
import { pointEvents, schoolSettings, superSpeakersSettings, users } from '../../src/server/db/schema.ts';
import { notifyGoalsDueSoon } from '../../src/server/modules/notifications/goalsDueSoon.ts';
import { isModuleAvailable, isModuleEnabled } from '../../src/server/modules/school/modules.ts';
import { buildBoard, ensureSettings } from '../../src/server/modules/superSpeakers/service.ts';
import { SeedRefused, seedDemo } from '../../src/server/seed/demo.ts';
import { seedDemoHistory } from '../../src/server/seed/history.ts';
import { PASSWORDS_OFF_REFUSAL, SHOWCASE_ACCOUNTS, SHOWCASE_CLASSES, seedShowcase } from '../../src/server/seed/showcase.ts';
import { BELL_KEEP } from '../../src/server/seed/showcase/generator.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { ok } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let env: TestEnv;
afterEach(async () => env?.app.close());

const at = (iso: string) => Date.parse(`${iso}+03:00`); // Istanbul local time
/** Wednesday 2026-12-02 14:00 Istanbul: Monday and Tuesday of this week are history. */
const WEDNESDAY = at('2026-12-02T14:00:00');
const TODAY = '2026-12-02';
const all = (q: string, ...args: unknown[]) => env.db.$client.prepare(q).all(...args) as Array<Record<string, any>>;
const one = (q: string, ...args: unknown[]) => env.db.$client.prepare(q).get(...args) as Record<string, any>;
const origin = () => new URL(env.config.origins.main).host;
const tables = () => all(`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '%drizzle%' order by name`).map((r) => r.name as string);
/** Row count of every table: "nothing was written" means none of them changed. */
const counts = () => Object.fromEntries(tables().map((t) => [t, one(`select count(*) n from "${t}"`).n as number]));
/** Every row of these tables by key, to show that the rows that were there are still the same. */
const KEPT = ['users', 'classes', 'students', 'enrolments', 'teaching_contexts', 'lessons', 'goals', 'homework_assignments', 'class_point_events', 'class_point_reached', 'point_events', 'notifications', 'student_page_settings', 'student_links'];
/** Archives every Ember Dragon stage as it is made, as a teacher who put them away before the run would have (S51 review). */
const archiveDemoCharacter = () => env.db.$client.exec(`create trigger archive_demo_character after insert on class_point_pictures
  when new.starter_key like 'ember-dragon-%' begin update class_point_pictures set archived_at = 1 where id = new.id; end`);
const byKey = (t: string) => new Map(all(`select * from "${t}"`).map((r) => [String(r.id ?? `${r.class_id}:${r.subject_id}`), JSON.stringify(r)]));

async function demoSchool(now: number, history: boolean) {
  env = await makeEnv();
  env.clock.t = now;
  await seedDemo(env.deps, { fixedPassword: 'demo-showcase-password' });
  if (history) seedDemoHistory(env.deps, { weeks: 2 });
}

describe('seed:showcase', () => {
  it('adds the ODTÜ administrator and teacher with classes that show every newer feature, once, leaving the demo rows as they were', async () => {
    await demoSchool(WEDNESDAY, true);
    const before = counts();
    const kept = Object.fromEntries(KEPT.map((t) => [t, byKey(t)]));
    const r = await seedShowcase(env.deps, { origin: origin() });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    expect(r.warnings).toEqual([]);

    // Two accounts in Turkish with strong random passwords (no change asked at the first sign-in, on purpose)
    // that sign in; the teacher's PIN unlocks.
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
    // The passwords and the PIN are nowhere in clear: not in the accounts, the audit log, the command log or the notifications.
    for (const t of ['users', 'audit_events', 'command_log', 'notifications']) {
      const rowsOf = all(`select * from "${t}"`);
      const text = JSON.stringify(rowsOf);
      for (const a of r.accounts) expect(text, t).not.toContain(a.password);
      expect(rowsOf.flatMap((row) => Object.values(row)).some((v) => v === r.teacherPin), t).toBe(false);
      // A string value, also inside a JSON column (escaped quotes); never compared as a number (a PIN like 000100).
      expect(text, t).not.toMatch(new RegExp(String.raw`\\?"${r.teacherPin}\\?"`, 'u'));
    }

    // The rows that were there before are unchanged (inserts only, apart from the school-wide effects in D-300).
    for (const t of KEPT) {
      const now = byKey(t);
      for (const [id, row] of kept[t]!) expect(now.get(id), `${t} ${id}`).toBe(row);
    }

    // The teacher's classes: three new ODTÜ classes with fictional children, four class+subjects.
    expect(r.classes.map((c) => c.name)).toEqual(SHOWCASE_CLASSES.map((c) => c.name));
    const contexts = (await ok(teacher.get('/api/teacher/contexts'))).contexts as Array<{ id: string; classId: string; className: string; subjectName: { en: string } }>;
    expect(contexts.map((c) => `${c.className} ${c.subjectName.en}`).sort()).toEqual(['ODTÜ 2-A English', 'ODTÜ 3-A English', 'ODTÜ 3-A Mathematics', 'ODTÜ 4-A English']);
    expect(counts().students! - before.students!).toBe(16 + 20 + 22);
    // D-359: classes in use, so no child of theirs is on a first visit; nobody else's link was made or touched.
    const newChildren = all(`select student_id id from enrolments where class_id in (select id from classes where name like 'ODTÜ %')`).map((x) => x.id as string);
    expect(newChildren).toHaveLength(58);
    const links = all(`select student_id s, first_visit_at used from student_links`);
    for (const id of newChildren) expect(links.filter((l) => l.s === id).map((l) => l.used !== null), id).toEqual([true]);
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
    // S51 (D-304): in every class+subject the two character steps open Ember Egg, then Ember Hatchling, earned rather than starting.
    const linked = all(`select s.context_id c, p.starting, p.starter_key k from class_point_steps s join class_point_step_pictures l on l.step_id = s.id
      join class_point_pictures p on p.id = l.picture_id where s.${inOurs} and s.kind = 'character' order by s.context_id, s.threshold`, ...ids);
    expect(linked).toEqual([...ids].sort().flatMap((c) => [{ c, starting: 0, k: 'ember-dragon-1' }, { c, starting: 0, k: 'ember-dragon-2' }]));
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
    const soon = all(`select g.id from goals g where g.status = 'active' and g.deleted_at is null and g.review_on between ? and ? and g.student_id in (select student_id from enrolments where class_id in (${classIds.map(() => '?').join(',')}))`, addDaysIso(TODAY, 1), addDaysIso(TODAY, 3), ...classIds);
    expect(soon.length).toBe(12);
    expect(one(`select count(*) n from goals where pinned_at is not null and status = 'active'`).n).toBe(4);

    // A calm bell: before the reminders, only the newest notification of each kind is new (a week of badges was "99+").
    const teacherId = accounts.find((u) => u.role === 'teacher')!.id;
    const unread = () => one(`select count(*) n from notifications where user_id = ? and read_at is null`, teacherId).n as number;
    expect(unread()).toBeGreaterThanOrEqual(5);
    expect(unread()).toBeLessThanOrEqual(BELL_KEEP);
    expect(one(`select count(*) n from notifications where user_id = ? and read_at is not null`, teacherId).n).toBeGreaterThan(50);
    // The reminders come with the notification tick (every five minutes in the app): about 15–25 new in all.
    notifyGoalsDueSoon(env.deps);
    expect(one(`select count(*) n from notifications where user_id = ? and category = 'goalDueSoon' and read_at is null`, teacherId).n).toBe(12);
    const bell = (await ok(teacher.get('/api/teacher/notifications/count'))).unread as number;
    expect(bell).toBeGreaterThanOrEqual(15);
    expect(bell).toBeLessThanOrEqual(25);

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

    // A second run reports the accounts and writes nothing anywhere.
    const after = counts();
    expect(after.users! - before.users!).toBe(2);
    const again = await seedShowcase(env.deps, { origin: origin() });
    expect(again).toEqual({ status: 'exists', logins: ['odtu-ogretmen@demo.example', 'odtu-yonetici@demo.example'] });
    expect(counts()).toEqual(after);
  }, 240_000);

  it('never trips the scorer limit and says what it could not show: Monday 07:00, Monday 09:40, Friday with a small limit', async () => {
    // Monday before school: no school hours this week yet, so no podium; the run still completes.
    await demoSchool(at('2026-11-30T07:00:00'), false);
    let r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    expect(r.warnings.join('\n')).toMatch(/no past school day/u);
    expect(r.warnings.join('\n')).toMatch(/no school hours before the run/u);
    expect(buildBoard(env.db, env.clock.now()).places.length).toBe(0);
    await env.app.close();

    // Monday 09:40: only 08:30–08:40 today; the podium is made inside that window, within the limit.
    await demoSchool(at('2026-11-30T09:40:00'), false);
    r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    expect(r.warnings.join('\n')).not.toMatch(/podium/u);
    expect(buildBoard(env.db, env.clock.now()).places.length).toBe(3);
    await env.app.close();

    // Friday afternoon with an administrator's small scorer limit (4 points in 10 minutes): no refusal stops the run.
    await demoSchool(at('2026-12-04T16:00:00'), false);
    ensureSettings(env.db, env.clock.now());
    env.db.update(superSpeakersSettings).set({ rateLimitMax: 4 }).run();
    r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    const link = one(`select id from scorer_links where label = 'ODTÜ puanlayıcı'`).id as string;
    const times = env.db.select({ t: pointEvents.occurredAt }).from(pointEvents).where(eq(pointEvents.scorerLinkId, link)).all().map((x) => x.t);
    expect(times.length).toBeGreaterThan(10);
    for (const t of times) {
      const n = env.db.select({ n: sql<number>`count(*)` }).from(pointEvents).where(and(eq(pointEvents.scorerLinkId, link), gte(pointEvents.occurredAt, t - 10 * 60_000), lte(pointEvents.occurredAt, t))).get()!.n;
      expect(n).toBeLessThanOrEqual(4);
    }
    expect(buildBoard(env.db, env.clock.now()).places.length).toBe(3);
  }, 240_000);

  it('says so when no ODTÜ class takes part in Super Speakers, and when other children keep the podium (the capped extra points shared round-robin)', async () => {
    const FRIDAY = at('2026-12-04T16:00:00');
    await demoSchool(FRIDAY, false);
    const demoAdmin = new Client(env);
    await demoAdmin.login('admin', 'demo-showcase-password');
    await ok(demoAdmin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
    const c3a = one(`select id from classes where name = '3-A'`).id as string;
    await ok(demoAdmin.put('/api/admin/speakers/settings', { participatingClassIds: [c3a] }));
    let r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    expect(r.warnings.join(' ')).toMatch(/no ODTÜ class is among them/u);
    await env.app.close();

    // A demo child with 70 points this week: the 60 extra points at most cannot beat that, and are shared by the three.
    await demoSchool(at('2026-12-04T09:00:00'), false);
    const admin2 = new Client(env);
    await admin2.login('admin', 'demo-showcase-password');
    await ok(admin2.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
    const link = await ok(admin2.post('/api/admin/speakers/scorers', { label: 'Demo phone' }));
    const phone = new Client(env);
    await ok(phone.post('/api/scorer/session', { token: link.url.slice(link.url.indexOf('#') + 1) }));
    const star = one(`select e.student_id id from enrolments e join classes c on c.id = e.class_id where c.name = '4-C' limit 1`).id as string;
    for (let i = 0; i < 70; i++) {
      env.clock.advance(20_000);
      const res = await ok(phone.post('/api/scorer/commands', { commands: [{ opId: crypto.randomUUID(), type: 'points.award', payload: { studentId: star } }] }));
      expect(res.results[0].ok).toBe(true);
    }
    env.clock.t = FRIDAY;
    r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    expect(r.warnings.join(' ')).toMatch(/not the three chosen ODTÜ children/u);
    const board = buildBoard(env.db, env.clock.now());
    expect(board.places[0]!.students.map((x) => x.id)).toEqual([star]);
    const ours = one(`select id from scorer_links where label = 'ODTÜ puanlayıcı'`).id as string;
    const perChild = all(`select student_id, count(*) n from point_events where scorer_link_id = ? and week_start = '2026-11-30' group by student_id order by n desc limit 3`, ours).map((x) => x.n as number);
    expect(perChild.length).toBe(3);
    expect(perChild[2]!).toBeGreaterThanOrEqual(15);
  }, 240_000);

  it('CPT-12 / S51 review (D-304): with the demo character archived it warns, leaves out the character steps and still completes', async () => {
    await demoSchool(WEDNESDAY, false);
    archiveDemoCharacter();
    const r = await seedShowcase(env.deps, { origin: origin(), weeks: 1 });
    if (r.status !== 'created') throw new Error('expected a new showcase');
    const ids = all(`select t.id from teaching_contexts t join users u on u.id = t.teacher_id where u.login = 'odtu-ogretmen@demo.example'`).map((x) => x.id as string);
    expect(ids.length).toBeGreaterThan(0);
    expect(r.warnings.filter((w) => /the demo character's stages were archived or removed/u.test(w))).toHaveLength(ids.length);
    const inOurs = `context_id in (${ids.map(() => '?').join(',')})`;
    expect(all(`select distinct kind from class_point_steps where ${inOurs}`, ...ids)).toEqual([{ kind: 'privilege' }]);
    expect(one(`select count(*) n from class_point_reached where ${inOurs} and kind_snapshot = 'character'`, ...ids).n).toBe(0);
  }, 240_000);

  it('refuses in production, without this site as --origin, on the production host, outside the demo school, while passwords are off, and when only part of it exists; nothing is written', async () => {
    env = await makeEnv({ NODE_ENV: 'production', isProd: true });
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(/NODE_ENV=production/);
    await env.app.close();

    env = await makeEnv({ PUBLIC_ORIGIN: 'https://sareteacher.com' });
    await seedDemo(env.deps);
    let before = counts();
    await expect(seedShowcase(env.deps, { origin: 'sareteacher.com' })).rejects.toThrow(/production site/u);
    await expect(seedShowcase(env.deps, { origin: 'https://www.sareteacher.com/' })).rejects.toThrow(/production site/u);
    expect(counts()).toEqual(before);
    await env.app.close();

    // The production site since 2026-12-03 (D-308).
    env = await makeEnv({ PUBLIC_ORIGIN: 'https://class-compass.org' });
    await seedDemo(env.deps);
    before = counts();
    await expect(seedShowcase(env.deps, { origin: 'class-compass.org' })).rejects.toThrow(/production site/u);
    await expect(seedShowcase(env.deps, { origin: 'https://www.class-compass.org/' })).rejects.toThrow(/production site/u);
    expect(counts()).toEqual(before);
    await env.app.close();

    env = await makeEnv();
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(/not the demo school/);
    await seedDemo(env.deps);
    before = counts();
    await expect(seedShowcase(env.deps, { origin: '' })).rejects.toThrow(/--origin <host> is required/u);
    await expect(seedShowcase(env.deps, { origin: 'test.sareteacher.com' })).rejects.toThrow(/is not this site/u);
    env.db.update(schoolSettings).set({ schoolName: 'Real School' }).run();
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(/not the demo school/);
    env.db.update(schoolSettings).set({ schoolName: 'Demo Primary School' }).run();
    expect(counts()).toEqual(before);

    // Passwords switched off (S30, D-207): the operator switches them back on first; nothing is written.
    env.db.update(schoolSettings).set({ passwordsOff: true }).run();
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(SeedRefused);
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(PASSWORDS_OFF_REFUSAL);
    expect(counts()).toEqual(before);
    env.db.update(schoolSettings).set({ passwordsOff: false }).run();

    // One of the two accounts made by hand: refused, nothing changed.
    await seedUser(env, 'teacher', 'odtu-ogretmen@demo.example');
    const withOne = counts();
    await expect(seedShowcase(env.deps, { origin: origin() })).rejects.toThrow(/Only part of the showcase exists/);
    expect(env.db.select({ n: sql<number>`count(*)` }).from(users).where(eq(users.login, 'odtu-yonetici@demo.example')).get()!.n).toBe(0);
    expect(counts()).toEqual(withOne);
  });
});

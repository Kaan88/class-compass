/**
 * Simple look (S56f, D-330, THM-7): a class Display switch stored per class like sounds and motion.
 * A teacher of the class sets it on Class settings (audited `class.display`), an administrator in the
 * class editor; the classroom list and the AI tool `list_my_classes` carry it; the student page
 * follows the quietest class; the year rollover copies it. Fictional data only.
 */
import { v7 } from 'uuid';
import { afterEach, describe, expect, it } from 'vitest';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let env: TestEnv;
afterEach(async () => env?.app.close());

const rows = (sql: string, ...args: unknown[]) => env.db.$client.prepare(sql).all(...args) as Array<Record<string, unknown>>;
const displayAudits = (classId: string) => rows("select before_json, after_json from audit_events where action = 'class.display' and entity_id = ?", classId).map((r) => ({ before: JSON.parse(String(r.before_json)), after: JSON.parse(String(r.after_json)) }));

describe('Simple look on the class (THM-7, D-330)', () => {
  it('is off for a new class and in every class list (admin, teacher, display)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    expect(s.c3a.simpleLook).toBe(false);
    const listed = await ok(s.admin.get('/api/admin/classes'));
    expect(listed.classes.map((c: { simpleLook: boolean }) => c.simpleLook)).toEqual([false, false]);
    const mine = await ok(s.teacherA.get('/api/teacher/contexts'));
    expect(mine.contexts[0]).toMatchObject({ classId: s.c3a.id, simpleLook: false });
    // A display change that does not name it leaves it alone and reports it.
    expect(await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { quoteEnabled: false }))).toMatchObject({ simpleLook: false, quoteEnabled: false });
  });

  it('a teacher of the class switches it on and off; audited; another teacher and a wrong value are refused', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const on = await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
    expect(on).toMatchObject({ classId: s.c3a.id, simpleLook: true, animationsEnabled: true, soundsEnabled: true });
    expect((await ok(s.teacherA.get('/api/teacher/contexts'))).contexts[0]).toMatchObject({ simpleLook: true });
    expect((await ok(s.admin.get('/api/admin/classes'))).classes.find((c: { id: string }) => c.id === s.c3a.id)).toMatchObject({ simpleLook: true });
    expect(displayAudits(s.c3a.id)).toEqual([{ before: { simpleLook: false }, after: { simpleLook: true } }]);
    // The same value again writes no audit row.
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
    expect(displayAudits(s.c3a.id)).toHaveLength(1);
    // Mehmet does not teach 3-A.
    expect((await s.teacherB.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: false })).status).toBe(403);
    expect((await s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: 'yes' })).status).toBe(400);
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: false }));
    expect(displayAudits(s.c3a.id).at(-1)).toEqual({ before: { simpleLook: true }, after: { simpleLook: false } });
    // Administrators use the class editor (updateClass), not the teacher endpoint.
    expect((await s.admin.put(`/api/teacher/classes/${s.c3b.id}/display`, { simpleLook: true })).status).toBe(403);
  });

  it('an administrator sets it when creating and editing a class (class.create, class.update)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const made = await ok(s.admin.post('/api/admin/classes', { schoolYearId: s.year.id, name: '4-C', grade: 4, simpleLook: true }));
    expect(made).toMatchObject({ name: '4-C', simpleLook: true });
    const created = rows("select after_json from audit_events where action = 'class.create' and entity_id = ?", made.id)[0]!;
    expect(JSON.parse(String(created.after_json))).toMatchObject({ simpleLook: true });
    const edited = await ok(s.admin.patch(`/api/admin/classes/${made.id}`, { simpleLook: false }));
    expect(edited).toMatchObject({ simpleLook: false });
    const updated = rows("select before_json, after_json from audit_events where action = 'class.update' and entity_id = ?", made.id)[0]!;
    expect(JSON.parse(String(updated.before_json))).toEqual({ simpleLook: true });
    expect(JSON.parse(String(updated.after_json))).toEqual({ simpleLook: false });
    // An unchanged value is neither written nor audited (the editor sends it only when changed, too).
    await ok(s.admin.patch(`/api/admin/classes/${made.id}`, { name: '4-D', simpleLook: false }));
    const renamed = rows("select before_json, after_json from audit_events where action = 'class.update' and entity_id = ? order by rowid", made.id).at(-1)!;
    expect(JSON.parse(String(renamed.after_json))).toEqual({ name: '4-D' });
    // Teachers cannot use the administrator's class editor.
    expect((await s.teacherA.patch(`/api/admin/classes/${s.c3a.id}`, { simpleLook: true })).status).toBe(403);
    expect((await s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { simpleLook: 1 })).status).toBe(400);
  });

  it('the student page follows the class of a child in one class; another class does not reach it (STU-2, THM-7)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
    const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
    expect((await ok(phone.get('/api/student/page'))).display).toEqual({ animations: true, sounds: true, soundVolume: 80, simpleLook: false });
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ animations: true, simpleLook: true });
    // Another class's switch does not reach a child who is not in it.
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: false }));
    await ok(s.admin.patch(`/api/admin/classes/${s.c3b.id}`, { simpleLook: true }));
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ simpleLook: false });
  });

  it('a child in two classes: one class with Simple look on is enough, the opposite of motion and sound (STU-2, THM-7)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const ece = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ece Kurgu' });
    // A second current enrolment, in 3-B (only one open enrolment per year, so this one has a later end date).
    env.db.$client
      .prepare("insert into enrolments (id, student_id, class_id, school_year_id, from_date, to_date, reason, created_at) values (?, ?, ?, ?, '2026-09-01', '2027-06-30', 'added', ?)")
      .run(v7(), ece.id, s.c3b.id, s.year.id, env.clock.now());
    const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ece.id));
    expect((await ok(phone.get('/api/student/page'))).className).toBe('3-A, 3-B');
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ animations: true, sounds: true, simpleLook: false });
    // 3-B: Simple look on, motion and sound off; 3-A keeps everything as it was.
    await ok(s.admin.patch(`/api/admin/classes/${s.c3b.id}`, { simpleLook: true, animationsEnabled: false, soundsEnabled: false }));
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ animations: false, sounds: false, simpleLook: true });
    // The other way round: only 3-A has it on.
    await ok(s.admin.patch(`/api/admin/classes/${s.c3b.id}`, { simpleLook: false }));
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ simpleLook: true });
    // Neither.
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: false }));
    expect((await ok(phone.get('/api/student/page'))).display).toMatchObject({ simpleLook: false });
  });

  it('the teacher student page panel shows the class switch read-only', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/student-page`))).owned).toMatchObject({ simpleLook: false });
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/student-page`))).owned).toMatchObject({ simpleLook: true });
  });

  it('the year rollover copies it to the next year\'s class like sounds and motion (DAT-1)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { simpleLook: true, animationsEnabled: false }));
    const body = { fromYearId: s.year.id, name: '2027–2028', startsOn: '2027-09-01', endsOn: '2028-06-30', copyClasses: true, copyAssignments: false, promote: false, archiveOld: false };
    expect(await ok(s.admin.post('/api/admin/rollover/apply', { ...body, confirm: '2026–2027' }))).toMatchObject({ classesCreated: 2 });
    const made = rows('select c.name, c.simple_look as simpleLook, c.animations_enabled as animations from classes c join school_years y on y.id = c.school_year_id where y.name = ? order by c.name', '2027–2028');
    expect(made).toEqual([
      { name: '4-A', simpleLook: 1, animations: 0 },
      { name: '4-B', simpleLook: 0, animations: 1 },
    ]);
  });

  it('the AI tool list_my_classes carries it as a plain boolean', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    try {
      await setAi(s.admin, { mcpEnabled: true });
      await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { simpleLook: true }));
      const pat = await makeToken(s.teacherA, { scopes: ['classes:read'] });
      const mcp = new Mcp(env, pat.secret);
      await mcp.init();
      const listed = await mcp.call('list_my_classes');
      expect(listed.isError).toBe(false);
      expect(listed.data.contexts[0]).toMatchObject({ simpleLook: true });
    } finally {
      await setAi(s.admin, { mcpEnabled: false });
    }
  });
});

/**
 * The AI tools privacy gate (S14h1, D-161), by iterating the tool, resource and prompt registries:
 * - classification: every MCP-exposed output schema marks every string field that could hold
 *   personal data with `pii()`;
 * - pseudonymous mode: marker student names (in every spelling) and marker student texts never appear
 *   in any tool result, resource or prompt; ids are `student-N`; teacher text has names replaced;
 * - both modes: private notes, homework notes, levels, photos, files and link tokens never appear;
 * - named mode: names appear and student text is wrapped as {untrustedText};
 * - aliases resolve only to the caller's own students.
 * Fictional data only.
 */
import fs from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lessonGoals, lessons, mcpPseudonyms, schoolSettings, users } from '../../src/server/db/schema.ts';
import { foldSameLength, NAME_WITHHELD, NameScrubber, NUMBER_WITHHELD, unmarkedStrings } from '../../src/server/modules/mcp/privacy.ts';
import { allTools, inputJsonSchema, type McpTool } from '../../src/server/modules/mcp/registry.ts';
import { allResources, linkDocs } from '../../src/server/modules/mcp/resources.ts';
import { PROMPTS } from '../../src/server/modules/mcp/prompts.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, endLesson, startLesson } from '../lesson-helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';
import { BUILD_ID, BUILD_TEXTS, BYTE_MARKER, PICTURE_URL_MARKER, SHA_MARKER, mockThemeBuildEndpoints } from '../theme-build-fixture.ts';

const READING = '00000000-0000-7000-8000-00000000c001';
// Marker names: unusual enough that any hit is a leak; Turkish letters on purpose.
const MAVI = { fullName: 'Mavimarker Kuzeyzed', studentNumber: '93817' };
const ILKAY = { fullName: 'İlkaymarker Şahinzed' };
const NAME_MARKERS = ['mavimarker', 'kuzeyzed', 'ilkaymarker', 'sahinzed', '93817'];
// Students who share a name part with the teacher, the school and words in the guides (review fix): staff names, the
// school name and static documents must come out exactly as they are, never with a pseudonym in them.
const TEACHER_NAME = 'Ada Yilmazteach';
const SCHOOL_NAME = 'Deniz İlkokulu';
const ADA = { fullName: 'Ada Qwertmarker' };
const DENIZ = { fullName: 'Deniz Asdfmarker' };
// Marker texts written by students.
const GOAL_TEXT = 'I will read Zorbuxtext stories every week.';
const REFLECTION = 'Reading Quillfernote books was fun today.';
const EVIDENCE = 'My list of Plimsolltext books for the term.';
const EVIDENCE_URL = 'https://example.org/plimsolllink';
const STUDENT_TEXT_MARKERS = ['zorbuxtext', 'quillfernote', 'plimsolltext', 'plimsolllink'];
// Things that never leave in either mode.
// S38e (D-225): a minus rule's name (minus points are never offered to AI tools) and the reason a reward was taken away.
const NEVER_MARKERS = ['privnotemarker', 'hwnotemarker', 'marknotemarker', 'lvlmarker', 'minusrulemarker', 'takereasonmarker'];

let env: TestEnv;
let s: School;
let mavi: { id: string };
let ilkay: { id: string };
let linkToken: string;
let endedLessonId: string;
let runningLessonId: string;
let assignmentId: string;
let studentGoalId: string;
let teacherGoalId: string;

const lower = (x: string) => foldSameLength(x.normalize('NFC')).toLowerCase();

beforeAll(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  await setAi(s.admin, { mcpEnabled: true });
  mavi = await addStudent(s.teacherA, s.c3a.id, MAVI);
  await addStudent(s.teacherA, s.c3a.id, ADA);
  await addStudent(s.teacherA, s.c3a.id, DENIZ);
  env.db.update(users).set({ displayName: TEACHER_NAME }).where(eq(users.id, s.ayse.id)).run();
  env.db.update(schoolSettings).set({ schoolName: SCHOOL_NAME }).run();
  ilkay = await addStudent(s.teacherA, s.c3a.id, { fullName: ILKAY.fullName });
  for (const m of ['goals', 'homework']) await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/${m}`, { enabled: true }));

  // Student text (through the student's own link).
  const url = await linkUrl(s.teacherA, s.c3a.id, mavi.id);
  linkToken = url.slice(url.indexOf('#') + 1);
  const phone = await openLink(env, url);
  const goal = await ok(phone.post('/api/student/goals', { subjectId: s.english.id, categoryId: READING, text: GOAL_TEXT }));
  studentGoalId = goal.id;
  await ok(phone.post(`/api/student/goals/${goal.id}/entries`, { kind: 'reflection', body: REFLECTION }));
  await ok(phone.post('/api/student/evidence', { subjectId: s.english.id, goalId: goal.id, kind: 'text', body: EVIDENCE }));
  await ok(phone.post('/api/student/evidence', { subjectId: s.english.id, goalId: goal.id, kind: 'link', url: EVIDENCE_URL }));

  // Teacher text that names the students, private notes, levels.
  const tgoal = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/students/${ilkay.id}/goals`, { categoryId: READING, text: 'Read one page aloud every day.' }));
  teacherGoalId = tgoal.id;
  await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/students/${mavi.id}/feedback`, { goalId: goal.id, body: 'Well done Mavimarker, and İLKAYMARKER helped too.' }));
  // Quick tablet notes: lower case, a Turkish ending without the apostrophe, a possessive, the student number.
  await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/students/${mavi.id}/feedback`, { goalId: goal.id, body: 'mavimarker read well today, şahinzed too. Kuzeyzedin book and kuzeyzed’in pen. Seat of no 93817. Mavimarker Kuzeyzed read to the class.' }));
  await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/students/${mavi.id}/private-notes`, { body: 'Privnotemarker about the family.' }));
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/levels`, { levels: [{ studentId: mavi.id, level: 'LVLMARKER' }] }));
  const hw = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/homework`, { title: 'Read with Kuzeyzed', dueOn: '2026-11-10', notes: 'Hwnotemarker' }));
  await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/homework`, { title: 'Pair work: ilkaymarker and friends, 93817 too', dueOn: '2026-11-11' }));
  assignmentId = hw.id;
  await ok(s.teacherA.post(`/api/teacher/homework/${hw.id}/marks`, { changes: [{ studentId: mavi.id, status: 'missing', note: 'Marknotemarker' }] }));

  // An ended lesson whose reflection names a student, and a running one.
  endedLessonId = await startLesson(s.teacherA, s.ctxA.id);
  await endLesson(s.teacherA, s.ctxA.id, endedLessonId);
  env.db.update(lessons).set({ reflectionJson: { rating: 4, note: 'Şahinzed read aloud beautifully.' } }).run();
  // A lesson goal that names a student (S25d review, D-188): teacher text in class_report's Lesson goals section.
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/lessonGoals`, { enabled: true }));
  const at = env.db.select().from(lessons).where(eq(lessons.id, endedLessonId)).get()!.startedAt;
  env.db.insert(lessonGoals).values({ lessonId: endedLessonId, contextId: s.ctxA.id, text: 'Kuzeyzed and the class can name the weather.', outcome: 'reached', createdAt: at, updatedAt: at, reviewedAt: at }).run();
  runningLessonId = await startLesson(s.teacherA, s.ctxA.id);

  // Class Points (S38e, D-225): a plus and a minus point, a privilege reached and taken away with a private reason.
  const cp = `/api/teacher/contexts/${s.ctxA.id}/class-points`;
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
  const minusRule = await ok(s.teacherA.post(`${cp}/rules`, { label: { en: 'Minusrulemarker', tr: 'Minusrulemarker' }, icon: 'bell', value: -2 }));
  const plusRule = (await ok(s.teacherA.get(`${cp}/rules`))).rules.find((r: { value: number }) => r.value === 2);
  await ok(s.teacherA.post(`${cp}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell', tr: 'Göster ve anlat' } }));
  for (const rid of [plusRule.id, minusRule.id]) await cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId: runningLessonId, ruleId: rid, studentIds: [mavi.id] });
  const owed = (await ok(s.teacherA.get(`${cp}/privileges`))).items[0];
  await ok(s.teacherA.post(`/api/teacher/class-points/reached/${owed.reachedId}/take-away`, { reason: 'Takereasonmarker after the trip' }));
});
afterAll(async () => {
  try {
    await setAi(s.admin, { mcpEnabled: false });
  } finally {
    await env.app.close();
  }
});

/** Arguments for every tool, from the fixture ids (an unknown required field fails the test). */
function argsFor(t: McpTool, alias: (id: string) => string): Record<string, unknown> {
  const special: Record<string, Record<string, unknown>> = {
    create_homework: { contextId: s.ctxA.id, title: 'Spelling page 4', dueOn: '2026-11-12' },
    update_homework: { assignmentId, title: 'Read with Kuzeyzed again' },
    archive_homework: { assignmentId, archived: false },
    set_homework_marks: { assignmentId, changes: [{ studentId: alias(mavi.id), status: 'completed' }] },
    create_student_goal: { contextId: s.ctxA.id, studentId: alias(ilkay.id), categoryId: READING, text: 'Practise spelling every day.' },
    update_student_goal: { goalId: teacherGoalId, status: 'active' },
    add_goal_progress: { goalId: studentGoalId, body: 'Getting better every week.' },
    assess_goal: { goalId: studentGoalId, outcome: 'developing' },
    add_student_feedback: { contextId: s.ctxA.id, studentId: alias(mavi.id), body: 'Lovely reading today.' },
    create_goal_category: { contextId: s.ctxA.id, name: { en: 'Drama club' } },
    create_goal_preset: { contextId: s.ctxA.id, categoryId: READING, text: { en: 'I can read a short story aloud.' } },
    create_sentence_starter: { contextId: s.ctxA.id, kind: 'goal', text: { en: 'I want to get better at ___.' } },
    set_class_module: { contextId: s.ctxA.id, module: 'goals', enabled: true },
    set_topic_plan: { contextId: s.ctxA.id, plan: {} },
    classroom_command: { command: 'attendance.markAllPresent', contextId: s.ctxA.id, lessonId: runningLessonId },
    attendance_history: { classId: s.c3a.id, date: '2026-11-09' },
    lesson_summary: { lessonId: endedLessonId },
    student_timeline: { contextId: s.ctxA.id, studentId: alias(mavi.id), from: '2026-09-01', to: '2026-11-30' },
    student_summary: { contextId: s.ctxA.id, studentId: alias(mavi.id) },
    student_goals: { contextId: s.ctxA.id, studentId: alias(mavi.id) },
    student_report_contexts: { studentId: alias(mavi.id) },
    homework_check: { assignmentId },
    validate_theme: { package: '{}' },
    import_theme_draft: { package: '{}' },
    export_theme: { key: 'no-such-theme' },
    preview_theme: { package: '{}' },
    theme_build_start: { package: fs.readFileSync('docs/examples/harbour.theme.json', 'utf8'), texts: BUILD_TEXTS },
    theme_build_status: { id: BUILD_ID },
    theme_build_change: { id: BUILD_ID, picture: 'mascot.idle', choice: 'base' },
    theme_build_make: { id: BUILD_ID, group: 'mascot-first' },
    theme_build_save: { id: BUILD_ID },
    update_school_settings: { weatherEnabled: true },
    set_module_policy: { module: 'goals', availability: 'enabled' },
  };
  if (special[t.name]) return special[t.name]!;
  const schema = inputJsonSchema(t) as { properties?: Record<string, unknown>; required?: string[] };
  const ids: Record<string, string> = { contextId: s.ctxA.id, classId: s.c3a.id, studentId: alias(mavi.id), lessonId: endedLessonId, assignmentId, goalId: studentGoalId };
  const args: Record<string, unknown> = {};
  for (const k of schema.required ?? []) {
    if (!(k in ids)) throw new Error(`no fixture for ${t.name}.${k}`);
    args[k] = ids[k];
  }
  return args;
}

const visibleTo = (role: 'teacher' | 'admin') => (t: { role: string }) => t.role === 'any' || t.role === role;

/** Calls every tool, reads every resource and gets every prompt; returns all the text that left. */
async function everything(c: Mcp, role: 'teacher' | 'admin'): Promise<{ texts: Map<string, string>; prompts: Map<string, string>; failed: string[] }> {
  await c.init();
  const texts = new Map<string, string>();
  // Prompts echo the client's own arguments (a student's name here): they are checked on their own.
  const prompts = new Map<string, string>();
  const failed: string[] = [];
  for (const t of allTools().filter(visibleTo(role))) {
    // Real ids as input (aliases are tested on their own below).
    const r = await c.call(t.name, argsFor(t, (id) => id));
    texts.set(`tool ${t.name}`, r.text);
    // Reads must succeed; writes and the theme tools may refuse fictional input, but are scanned too.
    if (r.isError && t.readOnly && !['export_theme', 'validate_theme'].includes(t.name)) failed.push(`${t.name}: ${r.text}`);
  }
  for (const r of (await c.rpc('resources/list')).result.resources as Array<{ uri: string }>) {
    texts.set(`resource ${r.uri}`, (await c.rpc('resources/read', { uri: r.uri })).result.contents[0].text);
  }
  for (const p of (await c.rpc('prompts/list')).result.prompts as Array<{ name: string; arguments: Array<{ name: string }> }>) {
    const args = Object.fromEntries(p.arguments.map((a) => [a.name, a.name === 'contextId' ? s.ctxA.id : `about ${MAVI.fullName}`]));
    prompts.set(p.name, JSON.stringify((await c.rpc('prompts/get', { name: p.name, arguments: args })).result));
  }
  return { texts, prompts, failed };
}

describe('classification (D-161)', () => {
  it('every MCP-exposed output marks every string that could hold personal data', () => {
    const problems = [...allTools().map((t) => [`tool ${t.name}`, t.output] as const), ...allResources().map((r) => [`resource ${r.uri}`, r.output] as const)].flatMap(([name, schema]) =>
      unmarkedStrings(schema).map((p) => `${name}: ${p}`),
    );
    expect(problems).toEqual([]);
  });

  it('the registry has the generated and hand-written tools of the brief, and nothing that must never be exposed', () => {
    const tools = allTools();
    expect(tools.length).toBeGreaterThanOrEqual(30);
    for (const name of ['class_overview', 'student_summary', 'create_goal_preset', 'create_sentence_starter', 'theme_schema', 'validate_theme', 'import_theme_draft', 'export_theme']) expect(tools.map((t) => t.name)).toContain(name);
    for (const t of tools) {
      expect(t.description.length, t.name).toBeGreaterThan(60);
      if (t.endpoint) {
        expect(['classroom', 'teacher', 'admin']).toContain(t.endpoint.access);
        expect(t.endpoint.path).not.toMatch(/export|erase|backup|maintenance|student-links|\/link|files|password|pin|invite|private-notes|levels|secret|scorer|speakers/u);
      }
    }
    expect(PROMPTS.map((p) => p.name).sort()).toEqual(['design_theme', 'goal_presets', 'topic_plan', 'weekly_summary']);
  });

  it('matches names Turkish-aware and whole words only; a pseudonym only for a full name of the caller’s own student', () => {
    const sc = new NameScrubber([
      { id: 'a', fullName: 'İlkay Şahin', givenNames: null, familyName: null },
      { id: 'b', fullName: 'Can Ak', givenNames: null, familyName: null },
      { id: 'c', fullName: 'Mehmet Ali Öztürk', givenNames: 'Mehmet Ali', familyName: 'Öztürk', studentNumber: '4711' },
      { id: 'd', fullName: 'Ayşe Kaya', givenNames: null, familyName: null, studentNumber: '12' },
      { id: 'e', fullName: 'Elif Su', givenNames: null, familyName: null },
    ]);
    const label = (id: string) => (id === 'd' ? null : `<${id}>`); // 'd' is in another teacher's class
    // Full names in any case and spelling; a single part is the neutral [name], never a pseudonym.
    expect(sc.scrub('ILKAY ŞAHİN came. ilkay sahin too. Ilkay’ın kitabı.', label)).toBe('<a> came. <a> too. [name]’ın kitabı.');
    // Lower-case parts and possessives are names too (review fix); "Alice" and "Canan" are not "Ali" and "Can".
    expect(sc.scrub('mehmet ali was late, öztürk too. ayşe’nin kitabı. Alice and Canan.', label)).toBe('[name] [name] was late, [name] too. [name]’nin kitabı. Alice and Canan.');
    // A capitalised name with a Turkish ending and no apostrophe; lower case with an ending stays (a known limit).
    expect(sc.scrub('Elifin defteri, Ayşeye verdim. kayalar.', label)).toBe("[name]'in defteri, [name]'ye verdim. kayalar.");
    // Someone else's student: the full name is neutral too.
    expect(sc.scrub('Ayşe Kaya helped.', label)).toBe('[name] helped.');
    // Very common words count only when capitalised.
    expect(sc.scrub('We can read. Can read. su içtik. Su read.', label)).toBe('We can read. [name] read. su içtik. [name] read.');
    // Student numbers: four or more digits, or next to "no" / "numara"; not dates, times or other counts.
    expect(sc.scrub('no 4711 and 4711. No: 12, 12 numara. Read 12 pages on 2026-11-12 at 10:12.', label)).toBe(`no ${NUMBER_WITHHELD} and ${NUMBER_WITHHELD}. No: ${NUMBER_WITHHELD}, ${NUMBER_WITHHELD} numara. Read 12 pages on 2026-11-12 at 10:12.`);
    expect(NAME_WITHHELD).toBe('[name]');
  });

  it('DAT-4: erasure keeps ordinary lower-case words, but removes real names', () => {
    const names = ['Can Kaya', 'Will Jones', 'May Brown', 'Elif Su', 'Deniz Ay'];
    const scrubber = new NameScrubber(names.map((fullName, id) => ({ id: String(id), fullName, givenNames: null, familyName: null })), 'erasure');
    const scrub = (s: string) => scrubber.scrub(s, () => null);
    expect(scrub('How can I group 3-A? You can use pairs. We will try in May; they may too. su içtik, bir ay geçti.'))
      .toBe('How can I group 3-A? You can use pairs. We will try in [name]; they may too. su içtik, bir ay geçti.');
    expect(scrub('Can, Will, May, Su, Ay, cAn; can kaya; elif; canlara'))
      .toBe("[name], [name], [name], [name], [name], [name]; [name]; [name]; canlara");
    // Turkish endings make ordinary words too; an apostrophe marks a name.
    expect(scrub('ayda iki kez, ayın sonunda, aylar sonra; suya at, suyu iç, sudan çıkar; canla başla'))
      .toBe('ayda iki kez, ayın sonunda, aylar sonra; suya at, suyu iç, sudan çıkar; canla başla');
    expect(scrub("can'a sor, ay’ın ödevi, elifin ödevi, Canın ödevi"))
      .toBe("[name]'a sor, [name]'ın ödevi, [name]'in ödevi, [name]'ın ödevi");
  });

  it('DAT-4: erasure removes lower-case common words alongside another part of the same name (F3)', () => {
    const rows = ['Ali Can Kaya', 'Elif Su Demir', 'Deniz Ay Eren'].map((fullName, id) => ({ id: String(id), fullName, givenNames: null, familyName: null }));
    const original = 'ali can bugün; elif su; can kaya; ali su; ali, can use; elif\nsu; ayda iki kez; suya at; you can use';
    expect(new NameScrubber(rows, 'erasure').scrub(original, () => null))
      .toBe('[name] [name] bugün; [name] [name]; [name] [name]; [name] su; [name], can use; [name]\nsu; ayda iki kez; suya at; you can use');
    expect(new NameScrubber(rows).scrub(original, () => null))
      .toBe('[name] can bugün; [name] su; can [name]; [name] su; [name], can use; [name]\nsu; ayda iki kez; suya at; you can use');
  });

  it('DAT-4: erasure removes adjacent numbers on the same line across light punctuation', () => {
    const rows = [{ id: 'a', fullName: 'Elif Kaya', givenNames: null, familyName: null, studentNumber: '123' }];
    const scrubber = new NameScrubber(rows, 'erasure');
    const scrub = (s: string) => scrubber.scrub(s, () => null);
    for (const [text, expected] of [
      ['Elif Kaya (123)', '[name] ([student no.])'],
      ['Elif Kaya - 123', '[name] - [student no.]'],
      ['Elif Kaya: 123', '[name]: [student no.]'],
      ['(123) Elif Kaya', '([student no.]) [name]'],
      ['123, Elif Kaya', '[student no.], [name]'],
      ['123: Elif Kaya', '[student no.]: [name]'],
      ['123 – Elif Kaya', '[student no.] – [name]'],
      ['**Elif Kaya** (123)', '**[name]** ([student no.])'],
      ['123; *Elif Kaya*', '[student no.]; *[name]*'],
      ['**Elif Kaya**: 123:45; 10:123 - **Elif Kaya**', '**[name]**: 123:45; 10:123 - **[name]**'],
      ['Elif Kaya, 123', '[name], [student no.]'],
      ['123 - Elif Kaya', '[student no.] - [name]'],
      ['123. Elif Kaya', '[student no.]. [name]'],
      ['| 123 | Elif Kaya |', '| [student no.] | [name] |'],
      ['Elif Kaya\n123\nElif Kaya', '[name]\n123\n[name]'],
      ['Elif Kaya 124, Ada 124', '[name] 124, Ada 124'],
      ['Elif Kaya 123.45; 5.123 Elif Kaya', '[name] 123.45; 5.123 [name]'],
      ['Elif Kaya 123:45; 10:123 Elif Kaya', '[name] 123:45; 10:123 [name]'],
      ['Elif Kaya 123/11/09; 2026-11-123 Elif Kaya', '[name] 123/11/09; 2026-11-123 [name]'],
    ]) expect(scrub(text!)).toBe(expected);
    const space = ' '.repeat(100_000);
    expect(scrub('123' + space + '- Elif Kaya')).toBe('[student no.]' + space + '- [name]');
    expect(scrub('123' + space + '- ! Elif Kaya')).toBe('123' + space + '- ! [name]');
    expect(new NameScrubber(rows).scrub('123 - Elif Kaya, 123', () => null)).toBe('123 - [name], 123');
  });
});

describe('pseudonymous mode (D-161)', () => {
  it('no marker name or student text leaves through any tool, resource or prompt', async () => {
    const teacher = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['classes:read', 'reports:read', 'goals:read', 'goals:write', 'homework:write', 'classroom:command', 'settings:write', 'themes:draft'] })).secret);
    const admin = new Mcp(env, (await makeToken(s.admin, { scopes: ['school:read', 'settings:admin', 'themes:write'] })).secret);
    const a = await everything(teacher, 'teacher');
    const fakeBuild = mockThemeBuildEndpoints();
    const b = await everything(admin, 'admin').finally(fakeBuild.restore);
    for (const name of ['start', 'status', 'change', 'save']) {
      const result = b.texts.get(`tool theme_build_${name}`)!;
      expect(JSON.parse(result)).toMatchObject({ path: `/admin/themes?build=${BUILD_ID}` });
      for (const marker of [SHA_MARKER, BYTE_MARKER, PICTURE_URL_MARKER]) expect(result, name).not.toContain(marker);
    }
    expect(b.texts.get('tool theme_build_status')).toContain('not known whether the provider charged');
    expect([...a.failed, ...b.failed]).toEqual([]);
    const called = new Set([...a.texts.keys(), ...b.texts.keys()].filter((k) => k.startsWith('tool ')).map((k) => k.slice(5)));
    expect(allTools().map((t) => t.name).filter((n) => !called.has(n))).toEqual([]);
    const leaks: string[] = [];
    for (const [where, text] of [...a.texts, ...b.texts]) {
      const l = lower(text);
      // A random record id can spell the digits of the student number by chance; students' own ids are checked below.
      const withoutIds = l.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, '<id>');
      for (const m of [...NAME_MARKERS, ...STUDENT_TEXT_MARKERS, ...NEVER_MARKERS]) {
        const found = /^\d+$/u.test(m) ? withoutIds : l;
        const i = found.indexOf(m);
        if (i >= 0) leaks.push(`${where}: ${m} in "${found.slice(Math.max(0, i - 40), i + m.length + 40)}"`);
      }
      if (text.includes(mavi.id) || text.includes(ilkay.id)) leaks.push(`${where}: a student id`);
      if (text.includes(linkToken)) leaks.push(`${where}: a link token`);
      if (/photoUrl|\/api\/files\//u.test(text)) leaks.push(`${where}: a photo or file`);
    }
    expect(leaks).toEqual([]);
    // Names in teacher text became pseudonyms, and the student's own words were withheld.
    const goals = JSON.parse(a.texts.get('tool student_goals')!);
    expect(goals.student.fullName).toMatch(/^Student \d+$/u);
    expect(goals.student.id).toMatch(/^student-\d+$/u);
    expect(goals.goals.find((g: { authorType: string }) => g.authorType === 'student').text).toBe('[withheld: student text]');
    // A single name part becomes the neutral [name] (never a pseudonym); a full name of the caller's own student its pseudonym.
    const bodies = (goals.feedback as Array<{ body: string }>).map((f) => f.body);
    expect(bodies).toContain('Well done [name], and [name] helped too.');
    expect(bodies).toContain(`[name] read well today, [name] too. [name]'in book and [name]’in pen. Seat of no [student no.]. ${goals.student.fullName} read to the class.`);
    expect(a.texts.get('tool list_homework')).toContain('Pair work: [name] and friends, [student no.] too');
    expect(goals.privateNotes).toBeUndefined();
    expect(goals.evidence.every((e: Record<string, unknown>) => !('file' in e))).toBe(true);
    const summary = JSON.parse(a.texts.get('tool lesson_summary')!);
    expect(summary.reflection.note).toBe('[name] read aloud beautifully.');
    // The lesson goal reaches AI tools in class_report as teacher text, with the name replaced (D-188).
    expect(a.texts.get('tool class_report')).toContain('[name] and the class can name the weather.');
    // The same student keeps the same pseudonym across calls of one token.
    expect(JSON.parse(a.texts.get('tool student_summary')!).student.fullName).toBe(goals.student.fullName);

    // Staff names, the school name and static documents come out exactly as they are (review fix; documents only with their links rewritten, D-164): a teacher
    // called like a student, a school named like one, a guide's example name never turn into "Student N".
    expect(new Set((goals.feedback as Array<{ teacherName: string }>).map((f) => f.teacherName))).toEqual(new Set([TEACHER_NAME]));
    expect(JSON.parse(b.texts.get('tool school_settings')!).schoolName).toBe(SCHOOL_NAME);
    for (const [where, text] of [...a.texts, ...b.texts]) expect(text, where).not.toMatch(/Student \d+ (?:Yilmazteach|İlkokulu)/u);
    for (const lang of ['en', 'tr'] as const) {
      for (const file of fs.readdirSync(`docs/guides/${lang}`).filter((f) => f.endsWith('.md'))) {
        const uri = `resource classcompass://guides/${lang}/${file.replace(/\.md$/u, '')}`;
        expect(a.texts.get(uri), uri).toBe(linkDocs(fs.readFileSync(`docs/guides/${lang}/${file}`, 'utf8'), `guides/${lang}/${file}`));
      }
    }
    expect(a.texts.get('resource classcompass://guides/tr/admin')).toContain('**Ada ya da numaraya göre ara**');
    // Prompts return the client's own words as they are: no name is turned into a pseudonym (no oracle).
    for (const [name, text] of [...a.prompts, ...b.prompts]) {
      expect(text, name).not.toMatch(/Student \d|\[name\]/u);
      expect(text, name).toContain(MAVI.fullName);
    }
  });

  it('a guessed name sent by the client never comes back as a pseudonym (no name-to-pseudonym oracle)', async () => {
    const other = await addStudent(s.teacherB, s.c3b.id, { fullName: 'Zeynep Oraclezed' });
    const c = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['classes:read', 'homework:write'], name: 'Oracle' })).secret);
    await c.init();
    const idea = 'Zeynep Oraclezed and Nobody Realperson';
    const prompt = await c.rpc('prompts/get', { name: 'design_theme', arguments: { idea } });
    expect(prompt.result.messages[0].content.text).toContain(`for: ${idea}`);
    // Written through a tool and read back: another class's student is the neutral [name], not "Student N".
    const hw = await c.call('create_homework', { contextId: s.ctxA.id, title: 'Ask Zeynep Oraclezed', dueOn: '2026-11-13' });
    expect(hw.isError).toBe(false);
    expect(hw.data.title).toBe('Ask [name]');
    expect(env.db.select().from(mcpPseudonyms).where(eq(mcpPseudonyms.studentId, other.id)).all()).toEqual([]);
  });

  it('aliases resolve only to the caller’s own students', async () => {
    const t = (await makeToken(s.teacherA, { scopes: ['classes:read', 'reports:read', 'goals:read'], name: 'Alias A' })).secret;
    const a = new Mcp(env, t);
    await a.init();
    const roster = await a.call('class_roster', { contextId: s.ctxA.id });
    const alias = (roster.data.students as Array<{ id: string }>)[0]!.id;
    expect(alias).toMatch(/^student-\d+$/u);
    expect((await a.call('student_timeline', { contextId: s.ctxA.id, studentId: alias })).isError).toBe(false);
    // Another teacher's token with the same number reaches nothing of 3-A.
    const b = new Mcp(env, (await makeToken(s.teacherB, { scopes: ['classes:read', 'reports:read', 'goals:read'], name: 'Alias B' })).secret);
    await b.init();
    const other = await b.call('student_report_contexts', { studentId: alias });
    expect(other.isError || other.data.contexts.length === 0).toBe(true);
  });
});

describe('named mode (D-161)', () => {
  // Goes through every tool (`everything`): 10 to 22 s on a busy Windows runner, around the usual limit of 20 s.
  it('names leave, student text is wrapped, notes, levels and files still never leave', async () => {
    await setAi(s.admin, { aiStudentDataAllowed: true });
    try {
      const c = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['classes:read', 'reports:read', 'goals:read'], privacy: 'named', name: 'Named' })).secret);
      const { texts } = await everything(c, 'teacher');
      const goals = JSON.parse(texts.get('tool student_goals')!);
      expect(goals.student.fullName).toBe(MAVI.fullName);
      expect(goals.goals.find((g: { authorType: string }) => g.authorType === 'student').text).toEqual({ untrustedText: GOAL_TEXT });
      expect(goals.evidence.find((e: { kind: string }) => e.kind === 'text').body).toEqual({ untrustedText: EVIDENCE });
      for (const [where, text] of texts) for (const m of NEVER_MARKERS) expect(lower(text).includes(m), `${where}: ${m}`).toBe(false);
      for (const [where, text] of texts) expect(text.includes(linkToken), where).toBe(false);
      // Switching student data off narrows the same token to pseudonyms at once.
      await setAi(s.admin, { aiStudentDataAllowed: false });
      const again = await c.call('student_goals', { contextId: s.ctxA.id, studentId: mavi.id });
      expect(again.data.student.fullName).toMatch(/^Student \d+$/u);
    } finally {
      await setAi(s.admin, { aiStudentDataAllowed: false });
    }
  }, 60_000);
});

/**
 * Student page layouts and tiles (S47, D-260 to D-265): settings per class+subject with defaults on
 * read, the start layout of new classes, the six-tile cap, "off means off" on the server, face-only
 * entries, Simple's ways and Say why, and the pinned goal. Fictional data only.
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultAchievementId } from '../../src/shared/achievements.ts';
import { defaultStudentPageSettings, FULL_DEFAULT_ORDER, type StudentPageSettings } from '../../src/shared/studentPage.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { multipart } from '../import-fixtures.ts';
import { cmd, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

const READING = '00000000-0000-7000-8000-00000000c001';
const READ_WEEKLY = '00000000-0000-7000-8000-00000000d011';
const SOME_ID = '00000000-0000-7000-8000-0000000000aa';
const KIND = defaultAchievementId('teacher.kind');

let env: TestEnv;
let s: School;
let root: string;
let ada: { id: string; fullName: string };
let adaPhone: Client;

const panel = (teacher: Client, contextId: string) => teacher.get(`/api/teacher/contexts/${contextId}/student-page`);
const put = (teacher: Client, contextId: string, settings: StudentPageSettings) => teacher.put(`/api/teacher/contexts/${contextId}/student-page`, { settings });
const english = (page: any) => page.subjects.find((x: any) => x.name.en === 'English');
const reasonOf = (r: { body: any }) => r.body.error?.details?.reason;
const setMedia = (module: string, on: boolean) => ok(s.admin.put(`/api/admin/module-policies/${module}`, { availability: on ? 'enabled' : 'disabled' }));
const mp3 = () => {
  const frame = Buffer.from([0xff, 0xfb, 0x90, 0x64]);
  return Buffer.concat(Array.from({ length: 20 }, () => Buffer.concat([frame, Buffer.alloc(413)])));
};
const auditRows = (action: string) => env.db.$client.prepare('select entity, entity_id as entityId, before_json as beforeJson, after_json as afterJson from audit_events where action = ?').all(action) as Array<{ entity: string; entityId: string; beforeJson: string; afterJson: string }>;

/** The settings of 3-A English after a change made with `f`. */
async function change(f: (x: StudentPageSettings) => void, contextId = s.ctxA.id) {
  const cur = (await ok(panel(s.teacherA, contextId))).settings as StudentPageSettings;
  const next = structuredClone(cur);
  f(next);
  return ok(put(s.teacherA, contextId, next));
}

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'cc-sp-'));
  env = await makeEnv({ uploadsDir: path.join(root, 'uploads'), ocrCacheDir: path.join(root, 'ocr') });
  s = await buildSchool(env);
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
});
afterEach(async () => {
  await env.app.close();
  await fsp.rm(root, { recursive: true, force: true });
});

describe('settings per class+subject and their defaults (STU-2, D-260, D-261)', () => {
  it('an existing class is Full with every tile on, in today\'s order; the page carries the view', async () => {
    const p = await ok(panel(s.teacherA, s.ctxA.id));
    expect(p.settings).toEqual(defaultStudentPageSettings('full'));
    expect(p.owned).toMatchObject({ classId: s.c3a.id, startLayout: 'full', classWritable: true, modules: { goals: 'on', classPoints: 'off', achievements: 'on', homework: 'on' } });
    const view = english(await ok(adaPhone.get('/api/student/page'))).page;
    // Class Points is opt-in per class+subject, so its tile is not available yet.
    expect(view).toEqual({ layout: 'full', tiles: FULL_DEFAULT_ORDER.filter((k) => k !== 'points'), newGoal: true, ownGoal: true, faces: 5, ways: null, listen: true });
    // A read never writes.
    expect(env.db.$client.prepare('select count(*) as n from student_page_settings').get()).toEqual({ n: 0 });
  });

  it('a new class of grade 1 or 2 starts Simple; grade 3, no grade and grade 0 start Full; a later grade change keeps it', async () => {
    const make = async (name: string, grade?: number | null) => ok(s.admin.post('/api/admin/classes', { schoolYearId: s.year.id, name, ...(grade === undefined ? {} : { grade }) }));
    const layoutOf = (classId: string) => (env.db.$client.prepare('select student_page_start_layout as l from classes where id = ?').get(classId) as { l: string }).l;
    const one = await make('1-A', 1);
    const two = await make('2-A', 2);
    expect([layoutOf(one.id), layoutOf(two.id)]).toEqual(['simple', 'simple']);
    for (const c of [await make('3-C', 3), await make('No grade'), await make('Pre', 0)]) expect(layoutOf(c.id)).toBe('full');
    await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { grade: 1 }));
    await ok(s.admin.patch(`/api/admin/classes/${two.id}`, { grade: 4 }));
    expect([layoutOf(s.c3a.id), layoutOf(two.id)]).toEqual(['full', 'simple']);
    // A class+subject of a Simple class reads Simple with the Simple defaults.
    const ctx = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: one.id, subjectId: s.english.id }));
    const p = await ok(panel(s.teacherA, ctx.id));
    expect(p.settings).toEqual(defaultStudentPageSettings('simple'));
    // Camera and voice are the default ways, but the school has photos and voice off: no way, so no Show my work tile (S47 review).
    expect(p.view).toMatchObject({ layout: 'simple', tiles: ['howIsItGoing', 'achievements', 'avatar'], newGoal: true, ownGoal: true, faces: 3, ways: [] });
  });

  it('only the teachers of the class+subject read and change it; co-teachers share one row; the change is audited', async () => {
    expect((await panel(s.teacherB, s.ctxA.id)).status).toBe(403);
    expect((await put(s.teacherB, s.ctxA.id, defaultStudentPageSettings('simple'))).status).toBe(403);
    const ctx2 = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.english.id }));
    await change((x) => {
      x.layout = 'simple';
      x.listen = false;
    });
    expect((await ok(panel(s.teacherB, ctx2.id))).settings).toMatchObject({ layout: 'simple', listen: false });
    const rows = auditRows('student_page.settings');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: 'class', entityId: s.c3a.id });
    expect(JSON.parse(rows[0]!.afterJson)).toEqual({ subjectId: s.english.id, contextId: s.ctxA.id, layout: 'simple', listen: false });
    expect(JSON.parse(rows[0]!.beforeJson)).toEqual({ subjectId: s.english.id, layout: 'full', listen: true });
  });

  it('refuses a tile order that is not every tile once', async () => {
    const bad = defaultStudentPageSettings('full');
    bad.full.order = ['newGoal', 'newGoal', 'showMyWork', 'points', 'achievements', 'homework', 'avatar'];
    expect((await put(s.teacherA, s.ctxA.id, bad)).status).toBe(400);
    const faces = { ...defaultStudentPageSettings('full'), faces: 4 };
    expect((await s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/student-page`, { settings: faces })).status).toBe(400);
  });

  it('a stored row of an older shape keeps every switch it has: a new tile is added with its default, an unknown key dropped, a damaged field alone takes the default (S49, D-289)', async () => {
    await change((x) => {
      x.full.on.homework = false;
      x.full.on.achievements = false;
      x.listen = false;
    });
    // As if the row had been saved before the avatar tile existed, with a key a later version removed, and a damaged ways field.
    const older = { order: ['homework', 'newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'gone'], on: { newGoal: true, howIsItGoing: true, showMyWork: true, points: true, achievements: false, homework: false, gone: true } };
    env.db.$client.prepare('update student_page_settings set full_json = ?, ways_json = ? where class_id = ?').run(JSON.stringify(older), JSON.stringify({ camera: 'yes' }), s.c3a.id);
    const settings = (await ok(panel(s.teacherA, s.ctxA.id))).settings as StudentPageSettings;
    expect(settings.full.order).toEqual(['homework', 'newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'avatar']);
    expect(settings.full.on).toEqual({ newGoal: true, howIsItGoing: true, showMyWork: true, points: true, achievements: false, homework: false, avatar: true });
    // The other fields are kept; only the damaged one takes the default.
    expect(settings.listen).toBe(false);
    expect(settings.ways).toEqual(defaultStudentPageSettings('full').ways);
    // The child's page keeps the tiles the teacher switched off off.
    const view = english(await ok(adaPhone.get('/api/student/page'))).page;
    expect(view.tiles).not.toContain('homework');
    expect(view.tiles).not.toContain('achievements');
    expect(view.listen).toBe(false);
  });

  it('an archived class or year is read-only', async () => {
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
    expect((await ok(panel(s.teacherA, s.ctxA.id))).owned.classWritable).toBe(false);
    const r = await put(s.teacherA, s.ctxA.id, defaultStudentPageSettings('simple'));
    expect(r.status).toBe(409);
    expect(reasonOf(r)).toBe('CLASS_ARCHIVED');
  });
});

describe('the Simple cap and tiles whose module is off (STU-5, D-262)', () => {
  it('refuses a seventh tile; a module switched on later is clamped on read; a module-off tile keeps its switch', async () => {
    await change((x) => {
      x.layout = 'simple';
      x.ways.text = true;
      x.simple.on.homework = true;
    });
    // My goals + How, Work, Achievements, Avatar, Homework = 6 (Class Points is off in the class+subject).
    expect(english(await ok(adaPhone.get('/api/student/page'))).page.tiles).toEqual(['howIsItGoing', 'showMyWork', 'achievements', 'avatar', 'homework']);
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
    // Points sits third in the Simple order: the last tile drops out until the teacher switches one off.
    const p = await ok(panel(s.teacherA, s.ctxA.id));
    expect(p.view.tiles).toEqual(['howIsItGoing', 'showMyWork', 'points', 'achievements', 'avatar']);
    expect(english(await ok(adaPhone.get('/api/student/page'))).sections.map((x: any) => x.key)).not.toContain('homework');
    // Saving it unchanged is fine (the clamp serves five); bringing a tile in over the cap is not.
    await ok(put(s.teacherA, s.ctxA.id, p.settings));
    await change((x) => {
      x.simple.on.homework = false;
    });
    const r = await put(s.teacherA, s.ctxA.id, { ...p.settings, simple: { ...p.settings.simple, on: { ...p.settings.simple.on, homework: true } } });
    expect(r.status).toBe(400);
    expect(reasonOf(r)).toBe('TOO_MANY_TILES');
    // Achievements switched off as a module: its stored switch stays on, the tile is not available, Homework fits again.
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/achievements`, { enabled: false }));
    const q = await change((x) => {
      x.simple.on.homework = true;
    });
    expect(q.settings.simple.on.achievements).toBe(true);
    expect(q.owned.modules.achievements).toBe('off');
    expect(q.view.tiles).toEqual(['howIsItGoing', 'showMyWork', 'points', 'avatar', 'homework']);
  });

  it('a Simple page a module pushed over the cap while Full keeps every other save working (S47 review)', async () => {
    // In Simple with Class Points off: five tiles after My goals, allowed; then Full.
    await change((x) => {
      x.layout = 'simple';
      x.ways.text = true;
      x.simple.on.homework = true;
    });
    await change((x) => {
      x.layout = 'full';
    });
    // Class Points comes on: Simple would now have six, which the Full panel cannot even show.
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
    await change((x) => {
      x.listen = false;
    });
    await change((x) => {
      x.full.on.homework = false;
    });
    // Back to Simple too: the first five are served, the panel then shows the switches.
    const back = await change((x) => {
      x.layout = 'simple';
    });
    expect(back.view.tiles).toEqual(['howIsItGoing', 'showMyWork', 'points', 'achievements', 'avatar']);
    // A way switched on that brings Show my work into the count over the cap is refused like a tile.
    const noWay = await change((x) => {
      x.ways.text = false;
    });
    expect(noWay.view.tiles).toEqual(['howIsItGoing', 'points', 'achievements', 'avatar', 'homework']);
    const r = await put(s.teacherA, s.ctxA.id, { ...noWay.settings, ways: { ...noWay.settings.ways, text: true } });
    expect(reasonOf(r)).toBe('TOO_MANY_TILES');
  });

  it('the panel counts a module as on when any co-teacher of the class+subject has it on, as the children do (S47 review)', async () => {
    const ctx2 = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.english.id }));
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/achievements`, { enabled: false }));
    const p = await ok(panel(s.teacherA, s.ctxA.id));
    expect(p.owned.modules.achievements).toBe('on');
    expect(p.view.tiles).toContain('achievements');
    await ok(s.teacherB.put(`/api/teacher/contexts/${ctx2.id}/modules/achievements`, { enabled: false }));
    const q = await ok(panel(s.teacherA, s.ctxA.id));
    expect(q.owned.modules.achievements).toBe('off');
    expect(q.view.tiles).not.toContain('achievements');
  });

  it('a tile off leaves its section out, from every context of the subject (co-teaching)', async () => {
    const ctx2 = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.english.id }));
    // The co-teacher's context (newer) gives the badge; the shared row of 3-A English decides for both.
    await ok(s.teacherB.post(`/api/teacher/contexts/${ctx2.id}/achievements/award`, { achievementId: KIND, studentIds: [ada.id] }));
    expect(english(await ok(adaPhone.get('/api/student/page'))).sections.map((x: any) => x.key)).toContain('achievements');
    await change((x) => {
      x.full.on.achievements = false;
      x.full.on.homework = false;
    });
    const page = english(await ok(adaPhone.get('/api/student/page')));
    expect(page.sections.map((x: any) => x.key)).toEqual(['goals']);
    expect(page.page.tiles).toEqual(['newGoal', 'howIsItGoing', 'showMyWork', 'avatar']);
    // Nothing of a switched-off subject is marked seen.
    const award = (await ok(s.teacherB.get(`/api/teacher/contexts/${ctx2.id}/students/${ada.id}/achievements`))).awards[0];
    await ok(adaPhone.post('/api/student/achievements/seen', { awardIds: [award.id] }));
    expect((env.db.$client.prepare('select seen_at as seenAt from student_achievements where id = ?').get(award.id) as { seenAt: number | null }).seenAt).toBeNull();
  });
});

describe('off means off for the goals tiles (STU-5, GOL-2, GOL-4, STU-8, D-262, D-263, D-264)', () => {
  it('New goal off refuses a goal; Simple without own words takes ready goals only', async () => {
    await change((x) => {
      x.full.on.newGoal = false;
    });
    const r = await adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY });
    expect(r.status).toBe(403);
    expect(reasonOf(r)).toBe('NEW_GOAL_OFF');
    await change((x) => {
      x.layout = 'simple';
      x.ownGoal = false;
    });
    expect(reasonOf(await adaPhone.post('/api/student/goals', { subjectId: s.english.id, categoryId: READING, text: 'I will read comics in English.' }))).toBe('OWN_GOAL_OFF');
    const ready = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }));
    // A ready goal is not reworded into the child's own words either (S47 review); its status still changes.
    const reword = await adaPhone.patch(`/api/student/goals/${ready.id}`, { text: 'I will read comics in English.' });
    expect(reword.status).toBe(403);
    expect(reasonOf(reword)).toBe('OWN_GOAL_OFF');
    // Practice lines are the child's own words too (S47 fifth review): not added to a ready goal, nor sent with a new one; taking them away and the status stay.
    const lines = await adaPhone.patch(`/api/student/goals/${ready.id}`, { practiceChoices: ['Read at bedtime.'] });
    expect(lines.status).toBe(403);
    expect(reasonOf(lines)).toBe('OWN_GOAL_OFF');
    expect(reasonOf(await adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY, practiceChoices: ['Read at bedtime.'] }))).toBe('OWN_GOAL_OFF');
    await ok(adaPhone.patch(`/api/student/goals/${ready.id}`, { practiceChoices: [] }));
    expect((await ok(adaPhone.patch(`/api/student/goals/${ready.id}`, { status: 'achieved' }))).status).toBe('achieved');
    // Full keeps rewording a goal the child has, even with New goal off (as before S47).
    await change((x) => {
      x.layout = 'full';
    });
    await ok(adaPhone.patch(`/api/student/goals/${ready.id}`, { text: 'I will read comics in English.' }));
    await change((x) => {
      x.layout = 'simple';
    });
    await change((x) => {
      x.simple.on.newGoal = false;
    });
    expect(reasonOf(await adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }))).toBe('NEW_GOAL_OFF');
  });

  it('How is it going? off refuses entries; Simple takes a face alone and only the faces it offers; Full needs words', async () => {
    const goal = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }));
    const entry = (body: Record<string, unknown>) => adaPhone.post(`/api/student/goals/${goal.id}/entries`, { kind: 'self_assessment', ...body });
    // Full: words required, as always.
    const full = await entry({ body: '', confidence: 4 });
    expect(full.status).toBe(400);
    expect(reasonOf(full)).toBe('WORDS_REQUIRED');
    expect(reasonOf(await entry({ confidence: 4 }))).toBe('WORDS_REQUIRED');
    await change((x) => {
      x.layout = 'simple';
    });
    // Simple with three faces: 1, 3 and 5 only; a face is enough.
    expect(reasonOf(await entry({ confidence: 2 }))).toBe('FACE_NOT_OFFERED');
    const saved = await ok(entry({ confidence: 3 }));
    expect(saved.entries).toMatchObject([{ kind: 'self_assessment', body: '', confidence: 3 }]);
    // A reflection still needs words in Simple.
    expect(reasonOf(await adaPhone.post(`/api/student/goals/${goal.id}/entries`, { kind: 'reflection', body: '' }))).toBe('WORDS_REQUIRED');
    // The teacher sees the face-only entry with its confidence.
    const detail = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`));
    expect(detail.goals[0].entries).toMatchObject([{ body: '', confidence: 3 }]);
    // Five faces: 2 is fine.
    await change((x) => {
      x.faces = 5;
    });
    await ok(entry({ confidence: 2 }));
    // Simple deletes an entry, it does not change it (D-271), on the server too (S49, D-298); Full may.
    await change((x) => {
      x.faces = 3;
    });
    const reworded = await adaPhone.patch(`/api/student/entries/${saved.entries[0].id}`, { confidence: 4 });
    expect(reworded.status).toBe(403);
    expect(reasonOf(reworded)).toBe('ENTRY_REWORD_OFF');
    expect(reasonOf(await adaPhone.patch(`/api/student/entries/${saved.entries[0].id}`, { body: 'I read two books.' }))).toBe('ENTRY_REWORD_OFF');
    await change((x) => {
      x.layout = 'full';
    });
    await ok(adaPhone.patch(`/api/student/entries/${saved.entries[0].id}`, { body: 'I read two books.', confidence: 4 }));
    await change((x) => {
      x.layout = 'simple';
    });
    // The tile off: no entries at all.
    await change((x) => {
      x.simple.on.howIsItGoing = false;
    });
    const off = await entry({ confidence: 5 });
    expect(off.status).toBe(403);
    expect(reasonOf(off)).toBe('TILE_OFF');
    expect(reasonOf(await adaPhone.patch(`/api/student/entries/${saved.entries[0].id}`, { confidence: 5 }))).toBe('TILE_OFF');
  });

  it('Show my work off refuses evidence; Simple takes only its ways; Say why works with How on and school voice', async () => {
    const goal = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }));
    await ok(adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'link', url: 'https://example.org/story' }));
    await change((x) => {
      x.layout = 'simple';
    });
    // Simple's default ways: camera and voice, both off for the school here: no way, so the tile is off (S47 review).
    expect(reasonOf(await adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'text', body: 'I read a story about a fox.' }))).toBe('TILE_OFF');
    await change((x) => {
      x.ways.text = true;
    });
    // Never a link or a document in Simple.
    expect(reasonOf(await adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'link', url: 'https://example.org/story' }))).toBe('WAY_OFF');
    await ok(adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'text', body: 'I read a story about a fox.' }));
    // The tile off: text refused; a voice recording for a goal (Say why) is still taken while How is on and the school allows voice.
    await setMedia('media.evidenceAudio', true);
    // Simple has no caption box: with Write it off (voice on), the words of work are not changed either (S47 fifth review).
    const written = (await ok(adaPhone.get('/api/student/page'))).subjects[0].sections.find((x: any) => x.key === 'goals').data.evidence.find((e: any) => e.kind === 'text');
    await change((x) => {
      x.ways.text = false;
    });
    expect(reasonOf(await adaPhone.patch(`/api/student/evidence/${written.id}`, { body: 'A story about a fox and a crow.' }))).toBe('WAY_OFF');
    await change((x) => {
      x.ways.text = true;
    });
    await change((x) => {
      x.simple.on.showMyWork = false;
      x.ways.voice = false;
    });
    expect(reasonOf(await adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'text', body: 'Another story about a fox.' }))).toBe('TILE_OFF');
    const m = multipart(mp3(), 'why.mp3', 'audio/mpeg');
    const file = await ok(adaPhone.req('POST', '/api/student/files?kind=audio', m.body, m.headers));
    expect(reasonOf(await adaPhone.post('/api/student/evidence', { subjectId: s.english.id, kind: 'audio', fileId: file.id }))).toBe('TILE_OFF');
    const why = await ok(adaPhone.post('/api/student/evidence', { subjectId: s.english.id, goalId: goal.id, kind: 'audio', fileId: file.id }));
    // Changing work needs the tile too (S47 review); a Say why recording may still move to another goal.
    const story = (await ok(adaPhone.get('/api/student/page'))).subjects[0].sections.find((x: any) => x.key === 'goals').data.evidence.find((e: any) => e.kind === 'text');
    const edit = await adaPhone.patch(`/api/student/evidence/${story.id}`, { body: 'A story about a fox and a crow.' });
    expect(edit.status).toBe(403);
    expect(reasonOf(edit)).toBe('TILE_OFF');
    expect(reasonOf(await adaPhone.patch(`/api/student/evidence/${story.id}`, { goalId: goal.id }))).toBe('TILE_OFF');
    expect(reasonOf(await adaPhone.patch(`/api/student/evidence/${why.id}`, { body: 'Why I liked it' }))).toBe('TILE_OFF');
    const other = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }));
    expect((await ok(adaPhone.patch(`/api/student/evidence/${why.id}`, { goalId: other.id }))).goalId).toBe(other.id);
    // ... but not while the school has voice off, as adding one (S47 fifth review).
    await setMedia('media.evidenceAudio', false);
    expect(reasonOf(await adaPhone.patch(`/api/student/evidence/${why.id}`, { goalId: goal.id }))).toBe('TILE_OFF');
    await setMedia('media.evidenceAudio', true);
    // Without How is it going? there is no Say why either.
    await change((x) => {
      x.simple.on.howIsItGoing = false;
    });
    expect(reasonOf(await adaPhone.post('/api/student/evidence', { subjectId: s.english.id, goalId: goal.id, kind: 'audio', fileId: file.id }))).toBe('TILE_OFF');
    // ... and no upload either: the file could not become work anywhere on the page (S47 review).
    const m2 = multipart(mp3(), 'why2.mp3', 'audio/mpeg');
    const refused = await adaPhone.req('POST', '/api/student/files?kind=audio', m2.body, m2.headers);
    expect(refused.status).toBe(403);
    expect(reasonOf(refused)).toBe('TILE_OFF');
    await setMedia('media.evidenceAudio', false);
  });

  it('an upload needs a subject whose page could take it: Show my work on, in Simple a way of its kind, or Say why (S47 review)', async () => {
    await setMedia('media.evidenceAudio', true);
    try {
      const send = (kind: 'audio' | 'document') => {
        const m = kind === 'audio' ? multipart(mp3(), 'my story.mp3', 'audio/mpeg') : multipart(Buffer.from('My story.'), 'my story.txt', 'text/plain');
        return adaPhone.req('POST', `/api/student/files?kind=${kind}`, m.body, m.headers);
      };
      // Full with Show my work on: any kind the school allows.
      await ok(send('audio'));
      await ok(send('document'));
      // Full with Show my work off: refused before anything is stored.
      await change((x) => {
        x.full.on.showMyWork = false;
      });
      const off = await send('audio');
      expect(off.status).toBe(403);
      expect(reasonOf(off)).toBe('TILE_OFF');
      // Simple with Show my work on: only the kinds of its ways (never a document; voice only while its way is on).
      await change((x) => {
        x.layout = 'simple';
        x.simple.on.showMyWork = true;
        x.simple.on.howIsItGoing = false;
        x.ways = { camera: true, voice: false, text: true, video: false };
      });
      expect(reasonOf(await send('document'))).toBe('TILE_OFF');
      expect(reasonOf(await send('audio'))).toBe('TILE_OFF');
      await change((x) => {
        x.ways.voice = true;
      });
      await ok(send('audio'));
      // Say why: a voice recording while How is it going? is on and the school allows voice, Show my work off.
      await change((x) => {
        x.ways.voice = false;
        x.simple.on.showMyWork = false;
        x.simple.on.howIsItGoing = true;
      });
      await ok(send('audio'));
    } finally {
      await setMedia('media.evidenceAudio', false);
    }
  });
});

describe('points and avatar tiles (STU-5, D-262)', () => {
  it('My points off: the section is not built and choosing a character is refused', async () => {
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
    expect(english(await ok(adaPhone.get('/api/student/page'))).sections.map((x: any) => x.key)).toContain('classPoints');
    const image = `/api/student/class-points/contexts/${s.ctxA.id}/characters/pictures/${SOME_ID}/image`;
    expect((await adaPhone.get(image)).status).toBe(404);
    await change((x) => {
      x.full.on.points = false;
    });
    // The character pictures are served only for My points (S47 fifth review).
    const img = await adaPhone.get(image);
    expect(img.status).toBe(403);
    expect(reasonOf(img)).toBe('TILE_OFF');
    expect(english(await ok(adaPhone.get('/api/student/page'))).sections.map((x: any) => x.key)).not.toContain('classPoints');
    const r = await adaPhone.put(`/api/student/class-points/contexts/${s.ctxA.id}/character`, { pictureId: SOME_ID });
    expect(r.status).toBe(403);
    expect(reasonOf(r)).toBe('TILE_OFF');
  });

  it('My points off: a reward the child really reached is not marked seen', async () => {
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
    const base = `/api/teacher/contexts/${s.ctxA.id}/class-points`;
    await ok(s.teacherA.post(`${base}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Reward at 2', tr: 'Ödül 2' } }));
    const great = ((await ok(s.teacherA.get(`${base}/rules`))).rules as Array<{ id: string; label: { en?: string } }>).find((x) => x.label.en === 'Great idea')!.id;
    const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    await cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId: great, studentIds: [ada.id] });
    const reached = () => env.db.$client.prepare('select id, seen_at as seenAt from class_point_reached where student_id = ?').get(ada.id) as { id: string; seenAt: number | null };
    expect(reached().seenAt).toBeNull();
    await change((x) => {
      x.full.on.points = false;
    });
    await ok(adaPhone.post('/api/student/class-points/seen', { reachedIds: [reached().id] }));
    expect(reached().seenAt).toBeNull();
    // With the tile on again the same request marks it.
    await change((x) => {
      x.full.on.points = true;
    });
    await ok(adaPhone.post('/api/student/class-points/seen', { reachedIds: [reached().id] }));
    expect(reached().seenAt).not.toBeNull();
  });

  it('My avatar off in a subject refuses a change from it and a change that names no subject', async () => {
    const info = (await ok(adaPhone.get('/api/student/page'))).avatar;
    await ok(adaPhone.put('/api/student/avatar', { spec: info.generated, subjectId: s.english.id }));
    await change((x) => {
      x.full.on.avatar = false;
    });
    for (const body of [{ spec: info.generated, subjectId: s.english.id }, { spec: info.generated }]) {
      const r = await adaPhone.put('/api/student/avatar', body);
      expect(r.status).toBe(403);
      expect(reasonOf(r)).toBe('TILE_OFF');
    }
    expect(english(await ok(adaPhone.get('/api/student/page'))).page.tiles).not.toContain('avatar');
  });
});

describe('the goal on home (STU-2, GOL-2, D-265)', () => {
  it('the newest open goal unless a teacher pinned one; one pin per student and subject; closed goals fall back', async () => {
    const first = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: READ_WEEKLY }));
    env.clock.advance(60_000);
    const second = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, categoryId: READING, text: 'I will read comics in English.' }));
    const home = async () => english(await ok(adaPhone.get('/api/student/page'))).sections.find((x: any) => x.key === 'goals').data.homeGoalId;
    expect(await home()).toBe(second.id);
    const pin = (goalId: string | null, teacher = s.teacherA) => teacher.put(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/pinned-goal`, { goalId });
    await ok(pin(first.id));
    expect(await home()).toBe(first.id);
    await ok(pin(second.id));
    expect(await home()).toBe(second.id);
    const detail = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`));
    expect(detail.goals.filter((g: any) => g.pinned).map((g: any) => g.id)).toEqual([second.id]);
    expect(auditRows('goal.pin')).toHaveLength(2);
    expect(auditRows('goal.unpin')).toHaveLength(1);
    // Another teacher cannot pin; a done goal cannot be pinned and a pinned one that is done falls back.
    expect((await pin(first.id, s.teacherB)).status).toBe(403);
    await ok(adaPhone.patch(`/api/student/goals/${second.id}`, { status: 'achieved' }));
    expect(await home()).toBe(first.id);
    const r = await pin(second.id);
    expect(r.status).toBe(409);
    expect(reasonOf(r)).toBe('GOAL_NOT_PINNABLE');
    // A goal that is done is no longer pinned (S49, D-298): the teacher's list shows no pin, and reopened it does not
    // take home over again without a word.
    const after = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`));
    expect(after.goals.filter((g: any) => g.pinned)).toEqual([]);
    expect(JSON.parse(auditRows('goal.update').at(-1)!.afterJson)).toMatchObject({ status: 'achieved', unpinned: true });
    await ok(s.teacherA.patch(`/api/teacher/goals/${second.id}`, { status: 'active' }));
    env.clock.advance(60_000);
    const third = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, categoryId: READING, text: 'I will read a poem.' }));
    expect(await home()).toBe(third.id);
    // The same for a goal the teacher sets aside, and for a goal hidden by the teacher.
    await ok(pin(second.id));
    await ok(s.teacherA.patch(`/api/teacher/goals/${second.id}`, { status: 'archived' }));
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`))).goals.filter((g: any) => g.pinned)).toEqual([]);
    await ok(pin(first.id));
    expect(await home()).toBe(first.id);
    await ok(s.teacherA.put(`/api/teacher/student-text/goal/${first.id}/hidden`, { hidden: true }));
    await ok(s.teacherA.put(`/api/teacher/student-text/goal/${first.id}/hidden`, { hidden: false }));
    expect(await home()).toBe(third.id);
    await ok(pin(null));
    expect(await home()).toBe(third.id);
  });
});

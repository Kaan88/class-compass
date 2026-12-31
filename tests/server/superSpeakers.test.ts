/**
 * Super Speakers (S12, SSP-1..12, D-127..D-134): the school-wide module switch, scorer and board links
 * (fragment token exchange, revoke and regenerate take effect at once), pairing codes for the installed
 * iPhone app, +1 and own undo through the idempotent scorer outbox endpoint, the per-scorer rate limit,
 * participating classes, the board (dense podium, class totals with zeros, placeholder, weekly window,
 * ETag), the Server-Sent Events stream, admin void and award log, the weekly history with CSV, the
 * class+subject report section, the Super Speakers badges and the token-never-logged check.
 * Fictional data only.
 */
import { v7 } from 'uuid';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultAchievementId } from '../../src/shared/achievements.ts';
import { SCHOOL_MODULES } from '../../src/shared/modules.ts';
import { SERVER_MODULES } from '../../src/server/modules/index.ts';
import { NEVER_EXPORTED, SECRET_COLUMN } from '../../src/server/modules/maintenance/exports.ts';
import { MAX_OFFLINE_AGE_MS, PAIRING_GUARD_FAILURES, pairWithCode, tapTime } from '../../src/server/modules/superSpeakers/service.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { fetchablePort } from '../ports.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

const tokenOf = (url: string) => url.slice(url.indexOf('#') + 1);
const DAY = 24 * 3600_000;

let env: TestEnv;
let s: School;
let logs: string[];
let isik: { id: string; fullName: string };
let ada: { id: string; fullName: string };
let cem: { id: string; fullName: string };

async function enable() {
  await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
}

async function newScorer(label = 'Ms Deniz', extra: Record<string, unknown> = {}) {
  const link = await ok(s.admin.post('/api/admin/speakers/scorers', { label, ...extra }));
  const phone = new Client(env);
  await ok(phone.post('/api/scorer/session', { token: tokenOf(link.url) }));
  return { link, phone };
}

async function newBoard(label = 'Hall screen') {
  const link = await ok(s.admin.post('/api/admin/speakers/displays', { label }));
  const screen = new Client(env);
  await ok(screen.post('/api/board/session', { token: tokenOf(link.url) }));
  return { link, screen };
}

type Res = { opId: string; ok: boolean; replayed: boolean; result?: any; error?: { code: string; reason?: string } };
async function send(phone: Client, type: string, payload: Record<string, unknown>, opId = v7(), asScorer?: string): Promise<Res> {
  const r = await ok(phone.post('/api/scorer/commands', { commands: [{ opId, type, payload }], ...(asScorer ? { asScorer } : {}) }));
  return r.results[0] as Res;
}
const award = (phone: Client, studentId: string, opId?: string) => send(phone, 'points.award', { studentId }, opId);

beforeEach(async () => {
  logs = [];
  env = await makeEnv({ SPEAKERS_HEARTBEAT_MS: 500 }, { logStream: { write: (line: string) => void logs.push(line) } });
  s = await buildSchool(env);
  isik = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Işık Yıldız', studentNumber: '1203' });
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  cem = await addStudent(s.teacherB, s.c3b.id, { fullName: 'Cem Örnek' });
});
afterEach(() => env.app.close());

describe('module and settings (D-127, D-131)', () => {
  it('is a school-wide module, off by default, with its own policy key', async () => {
    expect(SCHOOL_MODULES).toContain('superSpeakers');
    expect(SERVER_MODULES.find((m) => m.key === 'superSpeakers')?.policyKey).toBe('superSpeakers');
    const o = await ok(s.admin.get('/api/admin/speakers'));
    expect(o.enabled).toBe(false);
    expect(o.settings).toMatchObject({ weekStartsOn: 1, participatingClassIds: null, undoWindowMinutes: 10, rateLimitMax: 60, rateLimitWindowMinutes: 10, boardSound: false, theme: 'explorer' });
    // The badges go to the subject named "English" by default.
    expect(o.badgeSubject?.id).toBe(s.english.id);
    expect(o.classes.map((c: any) => c.name)).toEqual(['3-A', '3-B']);
  });

  it('refuses points while switched off, and keeps the links working for when it is on again', async () => {
    const { phone } = await newScorer();
    expect((await ok(phone.get('/api/scorer/me'))).enabled).toBe(false);
    expect((await phone.get('/api/scorer/students')).status).toBe(403);
    const r = await award(phone, isik.id);
    expect(r).toMatchObject({ ok: false, error: { reason: 'SPEAKERS_OFF' } });
    await enable();
    expect((await award(phone, isik.id)).ok).toBe(true);
  });

  it('validates settings and audits changes', async () => {
    expect((await s.admin.put('/api/admin/speakers/settings', { participatingClassIds: ['0190f0f0-0000-7000-8000-000000000000'] })).body.error.details.reason).toBe('UNKNOWN_CLASS');
    expect((await s.admin.put('/api/admin/speakers/settings', { undoWindowMinutes: 0 })).status).toBe(400);
    const saved = await ok(s.admin.put('/api/admin/speakers/settings', { participatingClassIds: [s.c3b.id], boardTitle: { en: 'English Stars', tr: 'İngilizce Yıldızları' } }));
    expect(saved.participatingClassIds).toEqual([s.c3b.id]);
    const n = env.db.$client.prepare(`select count(*) as n from audit_events where action = 'speakers.settings'`).get() as { n: number };
    expect(n.n).toBe(1);
    // Teachers cannot change anything here.
    expect((await s.teacherA.put('/api/admin/speakers/settings', { boardSound: true })).status).toBe(403);
  });
});

describe('scorer links, sessions and commands (D-128, D-130)', () => {
  beforeEach(enable);

  it('exchanges the fragment token for a scorer session that sees only participating students', async () => {
    const { link, phone } = await newScorer('Ms Deniz', { locale: 'tr', userId: s.ayse.id });
    expect(link.url).toMatch(/\/p#.{20,}$/u);
    expect(link).toMatchObject({ label: 'Ms Deniz', locale: 'tr', userName: expect.any(String), revokedAt: null });
    expect([...phone.cookies.keys()]).toEqual(['ccp']);
    expect(await ok(phone.get('/api/scorer/me'))).toMatchObject({ id: link.id, label: 'Ms Deniz', locale: 'tr', enabled: true, undoWindowMinutes: 10 });
    const list = await ok(phone.get('/api/scorer/students'));
    expect(list.students.map((x: any) => x.fullName)).toEqual(['Ada Kurgu', 'Cem Örnek', 'Işık Yıldız']);
    expect(list.students.find((x: any) => x.id === isik.id)).toMatchObject({ className: '3-A', studentNumber: '1203', initials: 'IY' });
    // Only the classes taking part.
    await ok(s.admin.put('/api/admin/speakers/settings', { participatingClassIds: [s.c3b.id] }));
    expect((await ok(phone.get('/api/scorer/students'))).students.map((x: any) => x.fullName)).toEqual(['Cem Örnek']);
    expect(await award(phone, isik.id)).toMatchObject({ ok: false, error: { reason: 'NOT_PARTICIPATING' } });
    expect((await award(phone, cem.id)).ok).toBe(true);
  });

  it('refuses a wrong or revoked token with the same answer', async () => {
    const stranger = new Client(env);
    const bad = await stranger.post('/api/scorer/session', { token: 'x'.repeat(43) });
    expect(bad.status).toBe(401);
    expect(bad.body.error.details.reason).toBe('LINK_INVALID');
  });

  it('applies +1 once per opId (idempotent replay) and records the scorer link, class snapshot and audit', async () => {
    const { link, phone } = await newScorer('Mr Can', { userId: s.ayse.id });
    const opId = v7();
    const first = await award(phone, isik.id, opId);
    expect(first).toMatchObject({ ok: true, replayed: false, result: { eventId: opId, studentId: isik.id } });
    const again = await award(phone, isik.id, opId);
    expect(again).toMatchObject({ ok: true, replayed: true });
    const rows = env.db.$client.prepare('select * from point_events').all() as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: opId, student_id: isik.id, scorer_link_id: link.id, user_id: s.ayse.id, class_id_snapshot: s.c3a.id, class_name_snapshot: '3-A', local_date: '2026-11-09', week_start: '2026-11-09' });
    const auditRow = env.db.$client.prepare(`select actor_type, actor_id from audit_events where action = 'speakers.award'`).get() as any;
    expect(auditRow).toEqual({ actor_type: 'scorer', actor_id: link.id });
    const mine = await ok(phone.get('/api/scorer/awards'));
    expect(mine.today).toMatchObject([{ id: opId, fullName: 'Işık Yıldız', className: '3-A', voidedAt: null }]);
    expect(mine.recentStudentIds).toEqual([isik.id]);
  });

  it('refuses commands queued under another scorer link and anything but points', async () => {
    const { phone } = await newScorer();
    const other = await newScorer('Other');
    const r = await phone.post('/api/scorer/commands', { commands: [{ opId: v7(), type: 'points.award', payload: { studentId: isik.id } }], asScorer: other.link.id });
    expect(r.status).toBe(409);
    expect(r.body.error.details.reason).toBe('WRONG_ACCOUNT');
    expect(await send(phone, 'counter.increment', { studentId: isik.id })).toMatchObject({ ok: false, error: { reason: 'SCORER_ONLY' } });
    // A teacher's classroom outbox cannot give Super Speakers points.
    const t = await ok(s.teacherA.post('/api/commands', { commands: [{ opId: v7(), type: 'points.award', payload: { studentId: isik.id } }] }));
    expect(t.results[0]).toMatchObject({ ok: false, error: { reason: 'SCORER_ONLY' } });
  });

  it('lets a scorer undo only their own points, only within the undo window', async () => {
    const { phone } = await newScorer();
    const other = await newScorer('Other');
    const a = await award(phone, isik.id);
    expect(await send(other.phone, 'points.voidOwn', { eventId: a.opId })).toMatchObject({ ok: false, error: { reason: 'NOT_YOUR_AWARD' } });
    expect((await send(phone, 'points.voidOwn', { eventId: a.opId })).ok).toBe(true);
    expect((env.db.$client.prepare('select voided_at, voided_by from point_events where id = ?').get(a.opId) as any).voided_by).toMatch(/^scorer:/u);
    const b = await award(phone, isik.id);
    env.clock.advance(10 * 60_000 + 1);
    expect(await send(phone, 'points.voidOwn', { eventId: b.opId })).toMatchObject({ ok: false, error: { reason: 'POINT_UNDO_PASSED' } });
  });

  it('limits awards per scorer link in the rate window', async () => {
    await ok(s.admin.put('/api/admin/speakers/settings', { rateLimitMax: 5, rateLimitWindowMinutes: 10 }));
    const { phone } = await newScorer();
    const other = await newScorer('Other');
    for (let i = 0; i < 5; i++) expect((await award(phone, isik.id)).ok).toBe(true);
    expect(await award(phone, isik.id)).toMatchObject({ ok: false, error: { reason: 'SCORER_RATE_LIMIT' } });
    // Another scorer is not affected; the window moves on.
    expect((await award(other.phone, isik.id)).ok).toBe(true);
    env.clock.advance(10 * 60_000 + 1);
    expect((await award(phone, isik.id)).ok).toBe(true);
  });

  it('revoke and regenerate take effect at once; regenerate keeps the history on the same link', async () => {
    const { link, phone } = await newScorer();
    expect((await award(phone, isik.id)).ok).toBe(true);
    const fresh = await ok(s.admin.post(`/api/admin/speakers/scorers/${link.id}/regenerate`));
    expect(fresh.id).toBe(link.id);
    expect(fresh.generation).toBe(link.generation + 1);
    expect((await phone.get('/api/scorer/me')).status).toBe(401);
    expect((await new Client(env).post('/api/scorer/session', { token: tokenOf(link.url) })).status).toBe(401);
    const again = new Client(env);
    await ok(again.post('/api/scorer/session', { token: tokenOf(fresh.url) }));
    expect((await ok(again.get('/api/scorer/awards'))).today).toHaveLength(1);
    await ok(s.admin.post(`/api/admin/speakers/scorers/${link.id}/revoke`));
    expect((await again.get('/api/scorer/me')).status).toBe(401);
    expect((await new Client(env).post('/api/scorer/session', { token: tokenOf(fresh.url) })).status).toBe(401);
    const listed = (await ok(s.admin.get('/api/admin/speakers'))).scorerLinks[0];
    expect(listed).toMatchObject({ id: link.id, url: null, revokedAt: expect.any(Number) });
  });

  it('only links scorer links to active teacher accounts', async () => {
    const r = await s.admin.post('/api/admin/speakers/scorers', { label: 'Admin', userId: s.adminUser.id });
    expect(r.body.error.details.reason).toBe('NOT_A_TEACHER');
  });
});

describe('pairing codes for the installed app (D-129)', () => {
  beforeEach(enable);

  it('are six digits, single use and expire after 10 minutes', async () => {
    const { link, phone } = await newScorer();
    const { code, expiresAt } = await ok(phone.post('/api/scorer/pairing'));
    expect(code).toMatch(/^\d{6}$/u);
    expect(expiresAt - env.clock.now()).toBe(10 * 60_000);
    const app = new Client(env);
    await ok(app.post('/api/scorer/pair', { code }));
    expect((await ok(app.get('/api/scorer/me'))).id).toBe(link.id);
    const second = new Client(env);
    const reused = await second.post('/api/scorer/pair', { code });
    expect(reused.status).toBe(401);
    expect(reused.body.error.details.reason).toBe('PAIRING_CODE_INVALID');
    const late = (await ok(phone.post('/api/scorer/pairing'))).code;
    env.clock.advance(10 * 60_000);
    expect((await second.post('/api/scorer/pair', { code: late })).status).toBe(401);
    // A newer code replaces an unused older one.
    const c1 = (await ok(phone.post('/api/scorer/pairing'))).code;
    const c2 = (await ok(phone.post('/api/scorer/pairing'))).code;
    if (c1 !== c2) expect((await second.post('/api/scorer/pair', { code: c1 })).status).toBe(401);
    await ok(second.post('/api/scorer/pair', { code: c2 }));
    // Revoking the link ends the paired app's session too.
    await ok(s.admin.post(`/api/admin/speakers/scorers/${link.id}/revoke`));
    expect((await app.get('/api/scorer/me')).status).toBe(401);
    expect((await second.get('/api/scorer/me')).status).toBe(401);
  });

  it('stops guessing after 10 wrong codes from one address', async () => {
    const guesser = new Client(env);
    for (let i = 0; i < 10; i++) expect((await guesser.post('/api/scorer/pair', { code: String(100000 + i) })).status).toBe(401);
    expect((await guesser.post('/api/scorer/pair', { code: '123456' })).status).toBe(429);
  });
});

describe('the board (SSP-1..3, D-133)', () => {
  beforeEach(enable);

  it('shows the placeholder state and every class with 0 before any point', async () => {
    const { screen } = await newBoard();
    expect([...screen.cookies.keys()]).toEqual(['ccb']);
    const b = await ok(screen.get('/api/board'));
    expect(b).toMatchObject({ enabled: true, places: [], updatedAt: null, week: { start: '2026-11-09', end: '2026-11-15' }, timezone: 'Europe/Istanbul', sound: false });
    expect(b.classes).toEqual([
      { classId: s.c3a.id, name: '3-A', points: 0 },
      { classId: s.c3b.id, name: '3-B', points: 0 },
    ]);
  });

  it('ranks the top three densely with full names and classes, hides zero and voided points, and answers 304 when unchanged', async () => {
    const { phone } = await newScorer();
    const { screen } = await newBoard();
    const bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
    const deniz = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Deniz Su' });
    for (let i = 0; i < 3; i++) await award(phone, isik.id);
    for (let i = 0; i < 2; i++) await award(phone, ada.id);
    for (let i = 0; i < 2; i++) await award(phone, cem.id);
    await award(phone, bora.id);
    const voided = await award(phone, deniz.id);
    await ok(s.admin.post(`/api/admin/speakers/awards/${voided.opId}/void`, { reason: 'Given by mistake' }));
    const r = await screen.req('GET', '/api/board');
    const b = r.body;
    expect(b.places.map((p: any) => [p.rank, p.points, p.students.map((x: any) => `${x.fullName} (${x.className})`)])).toEqual([
      [1, 3, ['Işık Yıldız (3-A)']],
      [2, 2, ['Ada Kurgu (3-A)', 'Cem Örnek (3-B)']],
      [3, 1, ['Bora Kurgu (3-A)']],
    ]);
    expect(JSON.stringify(b)).not.toContain('Deniz Su');
    expect(b.classes).toEqual([
      { classId: s.c3a.id, name: '3-A', points: 6 },
      { classId: s.c3b.id, name: '3-B', points: 2 },
    ]);
    const etag = r.headers.etag as string;
    expect((await screen.req('GET', '/api/board', undefined, { 'if-none-match': etag })).status).toBe(304);
    await award(phone, bora.id);
    expect((await screen.req('GET', '/api/board', undefined, { 'if-none-match': etag })).status).toBe(200);
  });

  it('starts fresh at the start of the next week (time window only; history kept)', async () => {
    const { phone } = await newScorer();
    const { screen } = await newBoard();
    await award(phone, isik.id);
    const before = await ok(screen.get('/api/board'));
    expect(before.places).toHaveLength(1);
    // Sunday 23:59 Istanbul: still this week.
    env.clock.t = Date.UTC(2026, 10, 15, 20, 59, 0);
    expect((await ok(screen.get('/api/board'))).places).toHaveLength(1);
    // Monday 00:00 Istanbul: a new week.
    env.clock.t = Date.UTC(2026, 10, 15, 21, 0, 0);
    const after = await ok(screen.get('/api/board'));
    expect(after.places).toEqual([]);
    expect(after.week).toEqual({ start: '2026-11-16', end: '2026-11-22' });
    expect(after.version).not.toBe(before.version);
    await s.admin.login('root.admin');
    const hist = await ok(s.admin.get('/api/admin/speakers/history?from=2026-11-01&to=2026-11-30'));
    expect(hist.section.tables.find((t: any) => t.key === 'winners').rows).toHaveLength(1);
  });

  it('display sessions can only read the board; revoking the link stops it at once', async () => {
    const { link, screen } = await newBoard();
    expect((await screen.get('/api/scorer/me')).status).toBe(401);
    expect((await screen.get('/api/admin/speakers')).status).toBe(401);
    await ok(s.admin.post(`/api/admin/speakers/displays/${link.id}/revoke`));
    expect((await screen.get('/api/board')).status).toBe(401);
  });

  it('shows the board as off while the module is off', async () => {
    const { screen } = await newBoard();
    await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'disabled' }));
    expect(await ok(screen.get('/api/board'))).toMatchObject({ enabled: false, places: [], classes: [] });
  });
});

describe('board events (SSE, D-134)', () => {
  beforeEach(enable);

  it('sends the version at once, a new version after an award, and heartbeats', async () => {
    const { phone } = await newScorer();
    const { screen } = await newBoard();
    // A port fetch accepts (listen on 0 once landed on a "bad port" and failed the fetch below).
    const port = await fetchablePort();
    await env.app.listen({ port, host: '127.0.0.1' });
    const ctl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/board/events`, { headers: { cookie: [...screen.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }, signal: ctl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/event-stream/u);
    expect(res.headers.get('cache-control')).toBe('no-store, no-transform');
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    const reader = res.body!.getReader();
    let text = '';
    const until = async (pred: () => boolean, ms = 4000) => {
      const end = Date.now() + ms;
      while (!pred() && Date.now() < end) {
        const { value, done } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
      return pred();
    };
    const versions = () => [...text.matchAll(/event: version\ndata: (\w+)/gu)].map((m) => m[1]);
    expect(await until(() => versions().length === 1)).toBe(true);
    expect(versions()[0]).toBe((await ok(screen.get('/api/board'))).version);
    await award(phone, isik.id);
    expect(await until(() => versions().length === 2)).toBe(true);
    expect(versions()[1]).toBe((await ok(screen.get('/api/board'))).version);
    expect(await until(() => text.includes(': hb') && text.includes(`event: heartbeat\ndata: ${versions()[1]}`))).toBe(true);
    await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'disabled' }));
    const off = (await ok(screen.get('/api/board'))).version;
    expect(await until(() => text.includes(`event: board-off\ndata: ${off}\n\nevent: version\ndata: ${off}`))).toBe(true);
    ctl.abort();
    // An unauthenticated stream is refused before it opens.
    expect((await fetch(`http://127.0.0.1:${port}/api/board/events`)).status).toBe(401);
  });
});

describe('admin: award log, void, history, report section, badges (SSP-9..12, D-132)', () => {
  beforeEach(enable);

  it('lists awards with filters and voids with a reason (audited)', async () => {
    const { link, phone } = await newScorer('Ms Deniz');
    const a = await award(phone, isik.id);
    await award(phone, cem.id);
    const all = await ok(s.admin.get('/api/admin/speakers/awards'));
    expect(all.awards.map((x: any) => x.fullName).sort()).toEqual(['Cem Örnek', 'Işık Yıldız']);
    const only3b = await ok(s.admin.get(`/api/admin/speakers/awards?classId=${s.c3b.id}`));
    expect(only3b.awards.map((x: any) => x.fullName)).toEqual(['Cem Örnek']);
    expect((await ok(s.admin.get(`/api/admin/speakers/awards?scorerLinkId=${link.id}`))).awards).toHaveLength(2);
    expect((await s.admin.post(`/api/admin/speakers/awards/${a.opId}/void`, { reason: 'x' })).status).toBe(400);
    const v = await ok(s.admin.post(`/api/admin/speakers/awards/${a.opId}/void`, { reason: 'Not in English' }));
    expect(v).toMatchObject({ voidedByKind: 'admin', voidReason: 'Not in English' });
    expect((await ok(s.admin.get('/api/admin/speakers/awards?includeVoided=0'))).awards.map((x: any) => x.fullName)).toEqual(['Cem Örnek']);
    const row = env.db.$client.prepare(`select actor_type from audit_events where action = 'speakers.void'`).get() as any;
    expect(row.actor_type).toBe('user');
  });

  it('gives the weekly history with winners, class, scorer and student tables, and CSV', async () => {
    const { phone } = await newScorer('Ms Deniz');
    await award(phone, isik.id);
    await award(phone, isik.id);
    await award(phone, cem.id);
    env.clock.advance(7 * DAY);
    await award(phone, ada.id);
    await s.admin.login('root.admin');
    const h = await ok(s.admin.get('/api/admin/speakers/history?from=2026-11-09&to=2026-11-22'));
    const tbl = (k: string) => h.section.tables.find((t: any) => t.key === k);
    expect(tbl('winners').rows).toHaveLength(3);
    expect(tbl('classes').rows.length).toBeGreaterThanOrEqual(2);
    expect(tbl('scorers').rows).toHaveLength(1);
    expect(tbl('students').rows).toHaveLength(3);
    const csv = await s.admin.req('GET', '/api/admin/speakers/history.csv?from=2026-11-09&to=2026-11-22&table=students');
    expect(csv.status).toBe(200);
    expect(String(csv.headers['content-type'])).toMatch(/^text\/csv/u);
    expect(String(csv.body)).toContain('Işık Yıldız');
    expect((await s.admin.get('/api/admin/speakers/history?from=2026-11-22&to=2026-11-09')).body.error.details.reason).toBe('BAD_PERIOD');
  });

  it('SSP-9: weeks, students and scorers add up the same when the rows are grouped once (S15a review, D-162)', async () => {
    const one = await newScorer('Ms Deniz');
    const two = await newScorer('Mr Arın');
    await award(one.phone, isik.id);
    await award(one.phone, isik.id);
    await award(one.phone, ada.id);
    await award(two.phone, cem.id);
    const voided = await award(two.phone, isik.id);
    await ok(s.admin.post(`/api/admin/speakers/awards/${voided.opId}/void`, { reason: 'Given by mistake' }));
    env.clock.advance(7 * DAY); // Monday 2026-11-16
    await award(one.phone, isik.id);
    await s.admin.login('root.admin');
    await s.teacherA.login('ayse.teacher');
    const nums = (cs: any[]) => cs.filter((c) => c.t === 'n').map((c) => (c.d === undefined ? [c.v] : [c.v, c.d]));
    const rowsOf = (sec: any, t: string) => Object.fromEntries(sec.tables.find((x: any) => x.key === t).rows.map((r: any) => [r.key, nums(r.cells)]));

    const rep = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?from=2026-11-09&to=2026-11-22`));
    const sec = rep.sections.find((x: any) => x.key === 'superSpeakers');
    expect(rowsOf(sec, 'students')).toEqual({ [isik.id]: [[3], [2, 2]], [ada.id]: [[1], [1, 2]] });
    expect(rowsOf(sec, 'weeks')).toEqual({ '2026-11-09': [[3], [2, 2]], '2026-11-16': [[1], [1, 2]] });

    const h = (await ok(s.admin.get('/api/admin/speakers/history?from=2026-11-09&to=2026-11-22'))).section;
    expect(rowsOf(h, 'students')).toEqual({ [isik.id]: [[3], [2, 2]], [ada.id]: [[1], [1, 2]], [cem.id]: [[1], [1, 2]] });
    expect(rowsOf(h, 'scorers')).toEqual({ [one.link.id]: [[4], [0], [2]], [two.link.id]: [[1], [1], [1]] });
    expect(rowsOf(h, 'classes')).toEqual({ [`2026-11-09:${s.c3a.id}`]: [[3]], [`2026-11-09:${s.c3b.id}`]: [[1]], [`2026-11-16:${s.c3a.id}`]: [[1]], [`2026-11-16:${s.c3b.id}`]: [[0]] });
    expect(Object.keys(rowsOf(h, 'winners'))).toEqual([`2026-11-09:1:${isik.id}`, `2026-11-09:2:${ada.id}`, `2026-11-09:2:${cem.id}`, `2026-11-16:1:${isik.id}`]);
  });

  it('adds a section to the class report of the badge subject only', async () => {
    const { phone } = await newScorer();
    await award(phone, isik.id);
    const en = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?from=2026-11-01&to=2026-11-30`));
    const sec = en.sections.find((x: any) => x.key === 'superSpeakers');
    expect(sec).toBeTruthy();
    expect(sec.metrics.find((m: any) => m.key === 'points').cell).toMatchObject({ v: 1 });
    const maths = await ok(s.teacherB.get(`/api/teacher/contexts/${s.ctxB.id}/report?from=2026-11-01&to=2026-11-30`));
    expect(maths.sections.find((x: any) => x.key === 'superSpeakers')).toBeUndefined();
  });

  it('awards the Super Speakers badges in the English class; voided points do not count and badges stay', async () => {
    const { phone } = await newScorer();
    // The English class starts its automatic badges from now on (S13c).
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'fresh' }));
    const badges = () =>
      (env.db.$client.prepare('select achievement_id, revoked_at from student_achievements where student_id = ?').all(isik.id) as any[]).filter((r) => String(r.achievement_id).length > 0);
    const FIRST = defaultAchievementId('speakers.first');
    const P5 = defaultAchievementId('speakers.p5');
    const first = await award(phone, isik.id);
    expect(badges().map((b) => b.achievement_id)).toContain(FIRST);
    await ok(s.admin.post(`/api/admin/speakers/awards/${first.opId}/void`, { reason: 'Given by mistake' }));
    // Not taken back automatically (D-132).
    expect(badges().find((b) => b.achievement_id === FIRST)?.revoked_at).toBeNull();
    for (let i = 0; i < 4; i++) await award(phone, isik.id);
    // 4 live points (one voided): no 5-point badge yet.
    expect(badges().map((b) => b.achievement_id)).not.toContain(P5);
    await award(phone, isik.id);
    expect(badges().map((b) => b.achievement_id)).toContain(P5);
  });
});

describe('secrets never reach the logs (STU-6, D-128)', () => {
  beforeEach(enable);

  it('logs neither link tokens, session cookies nor pairing codes', async () => {
    const { link, phone } = await newScorer();
    const board = await newBoard();
    const { code } = await ok(phone.post('/api/scorer/pairing'));
    await ok(new Client(env).post('/api/scorer/pair', { code }));
    await award(phone, isik.id);
    await new Client(env).post('/api/scorer/session', { token: tokenOf(link.url) });
    // Everything the server logged at debug level, and the audit trail.
    const all = logs.join('\n') + JSON.stringify(env.db.$client.prepare('select * from audit_events').all());
    for (const secret of [tokenOf(link.url), tokenOf(board.link.url), phone.cookies.get('ccp')!, board.screen.cookies.get('ccb')!, code]) {
      expect(all).not.toContain(secret);
    }
  });
});

describe('S12 review fixes', () => {
  beforeEach(enable);

  it('a valid pairing code still pairs after 10 wrong codes from the same (shared school) address (D-129)', async () => {
    const { link, phone } = await newScorer();
    const { code } = await ok(phone.post('/api/scorer/pairing'));
    const guesser = new Client(env);
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 10; i++) expect((await guesser.post('/api/scorer/pair', { code: wrong })).status).toBe(401);
    expect((await guesser.post('/api/scorer/pair', { code: wrong })).status).toBe(429);
    // A teacher's installed app behind the same address: the right code works.
    const app = new Client(env);
    await ok(app.post('/api/scorer/pair', { code }));
    expect((await ok(app.get('/api/scorer/me'))).id).toBe(link.id);
  });

  it('ends every unused pairing code after 100 wrong codes school-wide, so guessing stays bounded (D-129)', async () => {
    const { phone } = await newScorer();
    const { code } = await ok(phone.post('/api/scorer/pairing'));
    const deps = { db: env.db, now: env.clock.now, config: env.config };
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < PAIRING_GUARD_FAILURES - 1; i++) expect(() => pairWithCode(deps, `10.0.${i}.1`, wrong)).toThrow();
    // Still valid after 99 wrong ones; the 100th ends it (audited, no code in the audit row).
    const fresh = await ok(phone.post('/api/scorer/pairing'));
    expect(() => pairWithCode(deps, '10.9.9.9', fresh.code === wrong ? '000002' : wrong)).toThrow();
    expect(() => pairWithCode(deps, '10.9.9.8', fresh.code)).toThrow(/does not work/u);
    const guard = env.db.$client.prepare(`select after_json as after from audit_events where action = 'speakers.pairing.guard'`).all() as Array<{ after: string }>;
    expect(guard).toHaveLength(1);
    expect(guard[0]!.after).not.toContain(fresh.code);
    // A new code works again.
    const again = await ok(phone.post('/api/scorer/pairing'));
    expect(pairWithCode(deps, '10.9.9.7', again.code).token).toBeTruthy();
  });

  it('never exports pairing codes or any other sign-in secret column (DAT-4/5)', () => {
    expect(NEVER_EXPORTED).toContain('scorer_pairings');
    expect(SECRET_COLUMN.test('code_hash')).toBe(true);
    // Schema-wide guard: every hash or encrypted column of an exported table is blanked.
    const tables = env.db.$client.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all() as Array<{ name: string }>;
    for (const { name } of tables) {
      if ((NEVER_EXPORTED as readonly string[]).includes(name)) continue;
      const cols = env.db.$client.prepare('select name from pragma_table_info(?)').all(name) as Array<{ name: string }>;
      for (const c of cols) {
        if (!/_hash$|_cipher$/u.test(c.name)) continue;
        expect(SECRET_COLUMN.test(c.name), `${name}.${c.name} must be blanked in exports`).toBe(true);
      }
    }
  });

  it('dates a point queued offline at its tap time (within 4 days), else at the server time (D-130)', async () => {
    const { phone } = await newScorer();
    const { screen } = await newBoard();
    const now = env.clock.now(); // Monday 2026-11-09 10:00 Istanbul
    const friday = Date.UTC(2026, 10, 6, 12, 0, 0); // Friday 15:00 Istanbul, last week
    const at = async (clientTime: number) => {
      const opId = v7();
      const r = await ok(phone.post('/api/scorer/commands', { commands: [{ opId, type: 'points.award', payload: { studentId: isik.id }, clientTime }] }));
      expect(r.results[0].ok).toBe(true);
      return env.db.$client.prepare('select occurred_at as occurredAt, local_date as localDate, week_start as weekStart from point_events where id = ?').get(opId) as { occurredAt: number; localDate: string; weekStart: string };
    };
    expect(await at(friday)).toEqual({ occurredAt: friday, localDate: '2026-11-06', weekStart: '2026-11-02' });
    // Last week's point is not on this week's board.
    expect((await ok(screen.get('/api/board'))).places).toEqual([]);
    // A device clock in the future, or more than 4 days behind, is not trusted.
    expect((await at(now + 60_000)).occurredAt).toBe(now);
    expect((await at(now - MAX_OFFLINE_AGE_MS - 1)).occurredAt).toBe(now);
    expect(tapTime(now, undefined)).toBe(now);
  });

  it('measures the rate limit on tap times, so a long offline backlog is not refused (D-130)', async () => {
    await ok(s.admin.put('/api/admin/speakers/settings', { rateLimitMax: 5, rateLimitWindowMinutes: 10 }));
    const { phone } = await newScorer();
    const start = env.clock.now() - 60 * 60_000;
    // 12 taps over an hour (one every 5 minutes) arrive together: none is refused.
    const commands = Array.from({ length: 12 }, (_, i) => ({ opId: v7(), type: 'points.award', payload: { studentId: isik.id }, clientTime: start + i * 5 * 60_000 }));
    const r = await ok(phone.post('/api/scorer/commands', { commands }));
    expect(r.results.every((x: Res) => x.ok)).toBe(true);
    // Six taps within one minute are still limited.
    const burst = Array.from({ length: 6 }, (_, i) => ({ opId: v7(), type: 'points.award', payload: { studentId: ada.id }, clientTime: env.clock.now() - 60_000 + i * 1000 }));
    const b = await ok(phone.post('/api/scorer/commands', { commands: burst }));
    expect(b.results.filter((x: Res) => !x.ok).map((x: Res) => x.error?.reason)).toContain('SCORER_RATE_LIMIT');
  });

  it('builds the weekly winners and class totals from whole weeks when the period starts mid-week (SSP-9)', async () => {
    const { phone } = await newScorer();
    await award(phone, isik.id); // Monday 2026-11-09
    await award(phone, isik.id);
    env.clock.advance(2 * DAY); // Wednesday 2026-11-11
    await award(phone, cem.id);
    await s.admin.login('root.admin');
    const h = await ok(s.admin.get('/api/admin/speakers/history?from=2026-11-11&to=2026-11-12'));
    const tbl = (k: string) => h.section.tables.find((t: any) => t.key === k);
    const text = JSON.stringify(tbl('winners').rows);
    expect(tbl('winners').rows).toHaveLength(2);
    expect(text).toContain('Işık Yıldız');
    expect(text).toContain('Cem Örnek');
    expect(tbl('winners').rows[0].key).toBe(`2026-11-09:1:${isik.id}`);
    // Class totals of that whole week: 3-A has Işık's 2 points, 3-B has Cem's 1.
    expect(JSON.stringify(tbl('classes').rows.map((r: any) => r.cells.slice(1)))).toMatch(/3-A.*2.*3-B.*1/u);
    // The per-student table covers exactly the chosen days.
    expect(tbl('students').rows.map((r: any) => r.key)).toEqual([cem.id]);
  });

  it('lets the administrator change the board messages; empty means the built-in message', async () => {
    const { screen } = await newBoard();
    expect((await ok(screen.get('/api/board'))).messages).toEqual({ placeholder: {}, waiting: {} });
    const saved = await ok(s.admin.put('/api/admin/speakers/settings', { boardMessages: { placeholder: { en: 'Who will speak first?', tr: 'İlk kim konuşacak?' }, waiting: { en: 'Your turn next!' } } }));
    expect(saved.boardMessages.placeholder.tr).toBe('İlk kim konuşacak?');
    const b = await ok(screen.get('/api/board'));
    expect(b.messages).toEqual({ placeholder: { en: 'Who will speak first?', tr: 'İlk kim konuşacak?' }, waiting: { en: 'Your turn next!' } });
    expect((await s.admin.put('/api/admin/speakers/settings', { boardMessages: { placeholder: { en: 'x'.repeat(201) }, waiting: {} } })).status).toBe(400);
  });
});

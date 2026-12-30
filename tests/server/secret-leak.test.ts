/**
 * Secret Student secrecy leak scan (SEC-3, STU-5, ENG-3 "Secret Student secrecy", D-064).
 *
 * After a draw, every GET endpoint registered on the server is called as the teacher and as the
 * administrator (path parameters filled with real ids), together with the command answers, the audit
 * API and everything the server logged. Two checks:
 *  1. Differential: the chosen students are swapped for others directly in the database; every
 *     response (status + ETag + body) must be byte-identical before and after, i.e. nothing a client can
 *     read depends on WHO was chosen. A difference is reported as the FIRST differing route, actor,
 *     status, ETag and JSON path, so a failure says what leaked (or what else changed) at once.
 *  2. Direct scan: command answers, the audit API, the lesson state's secret part and the logs never
 *     contain the chosen students' ids or names.
 * After the reveal the same differential must DETECT the change, in the endpoint that is meant to
 * show it (the classroom reveal read), in the field that holds the names: the scan can see names.
 *
 * Deterministic on purpose (S42 third pass, D-230): the draw is random, so the rows are pinned to
 * named students right after it (and after the silent replacement of a student marked absent); the
 * fixture's data folder is its own temporary one; the host's disk statistics are fixed (the
 * maintenance page reads them); and every GET answers a status that is declared for its access
 * class and actor below (nothing is "whatever it answered"). Nothing in a response is normalised: the privacy
 * assertion is unchanged.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Endpoint } from '../../src/shared/contracts/define.ts';
import { refusedBuildPicture, themeBuildPicture } from '../../src/shared/contracts/themeBuilds.ts';
import { adminThemePicture } from '../../src/shared/contracts/themes.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import type { Client } from '../helpers.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
let s: School;
let logs: string[];
let kids: Array<{ id: string; fullName: string }>;
let dataDir: string;

beforeEach(async () => {
  logs = [];
  // Its own data folder: the maintenance read lists real files (database, uploads, backups), and another test file writing to the shared
  // ./data-test while this one runs would be a genuine difference between two snapshots that has nothing to do with a chosen child.
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-secret-leak-'));
  // The host's disk (maintenance page, `statfs`): fixed, so what else runs on the machine cannot change an answer.
  vi.spyOn(fs, 'statfsSync').mockReturnValue({ type: 0, bsize: 4096, blocks: 1_000_000, bfree: 500_000, bavail: 400_000, files: 0, ffree: 0 } as unknown as fs.StatsFs);
  env = await makeEnv({ DATA_DIR: dataDir }, { logStream: { write: (line: string) => void logs.push(line) } });
  s = await buildSchool(env);
  kids = [];
  for (const fullName of ['Ece Deniz Kaya', 'Arda Yıldız', 'Işıl Çınar', 'Oliver Clarke', 'Zeynep Aksoy', 'Mert Doğan', 'Defne Şahin', 'Kerem Öztürk']) {
    kids.push(await addStudent(s.teacherA, s.c3a.id, { fullName }));
  }
});
afterEach(async () => {
  await env.app.close();
  vi.restoreAllMocks();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function uniqueGets(): Endpoint[] {
  const seen = new Set<string>();
  return registeredEndpoints.filter((e) => {
    const k = `${e.method} ${e.path}`;
    if (e.method !== 'GET' || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

interface Seen {
  actor: string;
  route: string;
  pathTemplate: string;
  access: string;
  status: number;
  etag: string;
  body: unknown;
}

/** Every GET endpoint as every actor: the key is `<actor> GET <url>`. Nothing in a response is normalised or masked. */
async function snapshot(clients: Array<[string, Client]>, params: Record<string, string>) {
  const out = new Map<string, Seen>();
  for (const e of uniqueGets()) {
    const url = e.path.replace(/:([A-Za-z0-9_]+)/g, (_m, k: string) => params[k] ?? '0190f0f0-0000-7000-8000-000000000000');
    for (const [who, c] of clients) {
      const r = await c.get(url);
      out.set(`${who} GET ${url}`, { actor: who, route: url, pathTemplate: e.path, access: e.access, status: r.status, etag: String(r.headers.etag ?? ''), body: r.body });
    }
  }
  return out;
}

/** The first JSON path at which two bodies differ ("$.reveal.selections[0].student.id"), or null when equal. */
function firstDifferingPath(a: unknown, b: unknown, at = '$'): string | null {
  if (Object.is(a, b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = firstDifferingPath(a[i], b[i], `${at}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const d = firstDifferingPath((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return at;
}

/** One line per differing answer: actor, route, status, ETag and the first differing JSON path (values are not printed: they may hold names). */
function differences(before: Map<string, Seen>, after: Map<string, Seen>): string[] {
  const out: string[] = [];
  for (const [k, x] of before) {
    const y = after.get(k);
    if (!y) {
      out.push(`${k}: missing after`);
      continue;
    }
    const diffPath = firstDifferingPath(x.body, y.body);
    if (x.status !== y.status || x.etag !== y.etag || diffPath) {
      out.push(`actor=${x.actor} route=${x.route} status ${x.status}->${y.status} etag ${x.etag === y.etag ? 'same' : `${x.etag} -> ${y.etag}`} first differing path ${diffPath ?? '(none: only status or ETag)'}`);
    }
  }
  return out;
}

/**
 * The statuses a GET may answer to each actor, by the endpoint's access class. A status outside the list fails the scan (an
 * unexpected 500, or a route that stopped answering the teacher), and an access class that is not listed must be declared here.
 * `teacher` and `other-teacher` are two accounts (the second does not teach the scanned class), `admin` the administrator.
 */
const TEACHERS = ['teacher', 'other-teacher'];
const ALLOWED: Record<string, { teachers: number[]; admin: number[]; why: string }> = {
  account: { teachers: [200, 403, 404], admin: [200, 403, 404], why: 'own-account reads; 403 where a PIN or a second step is needed, 404 for the placeholder ids' },
  admin: { teachers: [403], admin: [200, 400, 404, 409], why: 'administrator only: a teacher is refused' },
  classroom: { teachers: [200, 400, 403, 404], admin: [403, 404], why: 'the teacher of the class reads; another teacher gets 403/404 for a class that is not theirs; the administrator has no classroom' },
  display: { teachers: [401], admin: [401], why: 'a display token is needed; none is sent' },
  emailLink: { teachers: [303], admin: [303], why: 'a signed email link: a GET only leads to the stop page (S56i, D-352)' },
  oauth: { teachers: [303, 404], admin: [303, 404], why: 'sign-in redirects of the AI tools server' },
  public: { teachers: [200, 400, 404], admin: [200, 400, 404], why: 'reachable without an account' },
  scorer: { teachers: [401], admin: [401], why: 'a scorer token is needed; none is sent' },
  student: { teachers: [401, 404], admin: [401, 404], why: 'a student link session is needed; none is sent' },
  teacher: { teachers: [200, 400, 403, 404], admin: [403, 404], why: 'the teacher area; 403 for another teacher’s data, the administrator is refused' },
  user: { teachers: [200], admin: [200], why: 'any signed-in account' },
};
function assertDeclaredStatuses(seen: Map<string, Seen>) {
  const bad: string[] = [];
  for (const [k, x] of seen) {
    const rule = ALLOWED[x.access];
    if (!rule) {
      bad.push(`${k}: access class "${x.access}" has no declared statuses in this test`);
      continue;
    }
    // These exact admin picture routes conceal rejected sessions. Other admin GETs still require 403 for teachers.
    const allowed = TEACHERS.includes(x.actor)
      ? [adminThemePicture.path, themeBuildPicture.path, refusedBuildPicture.path].includes(x.pathTemplate) ? [404] : rule.teachers
      : rule.admin;
    if (!allowed.includes(x.status)) bad.push(`${k}: ${x.status} is not one of [${allowed.join(', ')}] for access "${x.access}" (${rule.why})`);
  }
  expect(bad).toEqual([]);
}

const rowsOf = (lessonId: string, status: string) =>
  env.db.$client.prepare("select s.id, s.student_id studentId from secret_selections s join secret_rounds r on r.id = s.round_id where r.lesson_id = ? and r.status = 'live' and s.status = ? order by s.rowid").all(lessonId, status) as Array<{ id: string; studentId: string }>;
const chosenRows = (lessonId: string) => rowsOf(lessonId, 'sealed');
/**
 * Gives the rows of the live round the named students, by status, in row order. The table has a unique (round, student) index, so
 * the rows are copied out, deleted and put back (same ids, same other columns) instead of being updated one by one.
 */
function pinRound(lessonId: string, plan: Record<string, string[]>) {
  const raw = env.db.$client;
  const rows = raw.prepare("select s.* from secret_selections s join secret_rounds r on r.id = s.round_id where r.lesson_id = ? and r.status = 'live' order by s.rowid").all(lessonId) as Array<Record<string, unknown>>;
  const next = new Map(Object.entries(plan).map(([status, ids]) => [status, [...ids]]));
  raw.pragma('foreign_keys = OFF');
  try {
    raw.prepare("delete from secret_selections where round_id in (select id from secret_rounds where lesson_id = ? and status = 'live')").run(lessonId);
    for (const row of rows) {
      const ids = next.get(String(row.status));
      if (ids) row.student_id = ids.shift();
      const cols = Object.keys(row);
      raw.prepare(`insert into secret_selections (${cols.join(', ')}) values (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c]));
    }
  } finally {
    raw.pragma('foreign_keys = ON');
  }
}

describe('pre-reveal secrecy (SEC-3)', () => {
  it('no endpoint, command answer, audit entry or log line depends on who was chosen', async () => {
    const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/secret/settings`, { count: 3 }));
    const drawn = await cmd(s.teacherA, 'secret.draw', { contextId: s.ctxA.id, lessonId });
    const again = await cmd(s.teacherA, 'secret.draw', { contextId: s.ctxA.id, lessonId });
    // The draw is random: the three rows are pinned to named students (the draw itself is tested in secret.test.ts).
    const [k0, k1, k2, k3, k4, k5, k6, k7] = kids.map((k) => k.id) as [string, string, string, string, string, string, string, string];
    expect(chosenRows(lessonId)).toHaveLength(3);
    pinRound(lessonId, { sealed: [k0, k1, k2] });
    const counter = env.db.$client.prepare('select id from counters limit 1').get() as { id: string } | undefined;

    // A chosen student (k0) and a student who was not chosen (k3) are marked absent: the answers have the same shape.
    const absentChosen = await cmd(s.teacherA, 'attendance.setLessonException', { contextId: s.ctxA.id, lessonId, studentId: k0, status: 'absent' });
    const absentOther = await cmd(s.teacherA, 'attendance.setLessonException', { contextId: s.ctxA.id, lessonId, studentId: k3, status: 'absent' });
    const norm = (r: any) => JSON.stringify({ ...r, opId: 'x', result: { ...r.result, studentId: 'x' } });
    expect(norm(absentChosen)).toBe(norm(absentOther));

    // The silent replacement of the absent chosen student drew a random student (maybe the second absent one, who was then replaced in turn):
    // pin everything that is secret now. Three sealed rows; the withdrawn rows are the absent students (k0, and k3 when it was picked).
    expect(chosenRows(lessonId)).toHaveLength(3);
    pinRound(lessonId, { sealed: [k1, k2, k4], withdrawn_absent: [k0, k3] });
    const chosenIds = [k1, k2, k4];
    const params: Record<string, string> = {
      contextId: s.ctxA.id,
      classId: s.c3a.id,
      lessonId,
      studentId: k1,
      yearId: s.year.id,
      subjectId: s.english.id,
      userId: s.ayse.id,
      counterId: counter?.id ?? 'none',
      templateId: 'builtin:default',
      module: 'secretStudents',
    };
    const clients: Array<[string, Client]> = [
      ['teacher', s.teacherA],
      ['admin', s.admin],
      ['other-teacher', s.teacherB],
    ];

    await snapshot(clients, params); // warm-up: reads that create defaults (counters, assistant plan) run once
    const before = await snapshot(clients, params);
    assertDeclaredStatuses(before);

    // Swap the sealed selections for different students (same count), as if others had been chosen.
    const sealedNow = chosenRows(lessonId);
    expect(sealedNow.map((r) => r.studentId)).toEqual(chosenIds);
    const swapTo = [k5, k6, k7];
    pinRound(lessonId, { sealed: swapTo });
    const after = await snapshot(clients, params);
    assertDeclaredStatuses(after);

    expect(differences(before, after)).toEqual([]);
    expect(before.size).toBeGreaterThan(60);
    // The scan reached the interesting endpoints with real ids (not just 4xx answers), and enough of the teacher's own area.
    for (const k of [
      `teacher GET /api/classroom/contexts/${s.ctxA.id}/lesson`,
      `teacher GET /api/classroom/lessons/${lessonId}/secret`,
      `teacher GET /api/teacher/contexts/${s.ctxA.id}/secret/history`,
      `teacher GET /api/classroom/contexts/${s.ctxA.id}/roster`,
      `teacher GET /api/teacher/classes/${s.c3a.id}/attendance`,
      `teacher GET /api/teacher/contexts/${s.ctxA.id}/assistant/plan`,
      `admin GET /api/admin/audit`,
      `admin GET /api/admin/students/${k1}`,
    ]) {
      expect(before.get(k)?.status, k).toBe(200);
    }
    expect([...before.values()].filter((x) => x.actor === 'teacher' && x.status === 200).length).toBeGreaterThan(60);

    // Direct scan of channels that must never carry any chosen identity before the reveal.
    const secretIdentities = [...chosenIds, ...swapTo, k0];
    const names = kids.filter((k) => secretIdentities.includes(k.id)).map((k) => k.fullName);
    const auditApi = await ok(s.admin.get('/api/admin/audit?pageSize=200'));
    const state = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`));
    const secretAudit = env.db.$client.prepare("select action, before_json, after_json from audit_events where action like 'secret.%'").all();
    const scanned = JSON.stringify([drawn, again, auditApi.items.filter((e: any) => String(e.action).startsWith('secret.')), state.secret, secretAudit, logs]);
    for (const id of secretIdentities) expect(scanned).not.toContain(id);
    for (const n of names) expect(scanned).not.toContain(n);

    // Positive control: the reveal changes the endpoint that is MEANT to show it, in the field that holds the names. The same comparison
    // that found nothing above must therefore be able to find something.
    const revealRoute = `teacher GET /api/classroom/lessons/${lessonId}/secret`;
    expect((after.get(revealRoute)!.body as { reveal: unknown }).reveal).toBeNull();
    const rv = await cmd(s.teacherA, 'secret.reveal', { contextId: s.ctxA.id, lessonId });
    expect(rv.ok).toBe(true);
    const revealed = await snapshot(clients, params);
    const changed = differences(after, revealed);
    expect(changed.some((d) => d.includes(`route=/api/classroom/lessons/${lessonId}/secret`) && d.includes('first differing path $.reveal'))).toBe(true);
    const shown = (revealed.get(revealRoute)!.body as { reveal: { selections: Array<{ student: { id: string } }> } }).reveal.selections.map((x) => x.student.id).sort();
    expect(shown).toEqual([...swapTo].sort());
    expect((rv.result as { selections: Array<{ student: { id: string } }> }).selections.map((x) => x.student.id).sort()).toEqual([...swapTo].sort());
  }, 60_000);
});

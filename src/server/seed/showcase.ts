/**
 * The ODTÜ showcase (seed:showcase, S50, D-300): two new accounts on the demo school of the test site, an
 * administrator "ODTÜ Yönetici" and a teacher "ODTÜ Öğretmen" (Turkish, password sign-in), and three new
 * classes the teacher teaches (ODTÜ 2-A English, ODTÜ 3-A English and Mathematics, ODTÜ 4-A English) with
 * fictional children, filled with a few weeks of history through the demo history engine and its
 * generators plus the showcase generator (`showcase/generator.ts`), so every newer feature shows at the
 * first sign-in: Class Points, the board with Today's goal and the points box, the student page layouts,
 * "by when" days, Super Speakers this week, notifications and reports.
 *
 * - Refuses with NODE_ENV=production, without `--origin <host>` equal to PUBLIC_ORIGIN's host or with a
 *   production host (`PRODUCTION_HOSTS`), on a school that is not the demo school (`assertDemoSchool`, the
 *   check seed:demo-history uses), while the school has passwords switched off (S30, D-207: the printed
 *   passwords could not be used; the operator decides), and when only some of what it makes exists.
 *   Every check runs before the first write.
 * - Runs once: when both accounts exist it reports that and changes nothing.
 * - Passwords (random, 18 bytes) and the teacher's PIN (6 random digits) are returned to the caller to
 *   print once; only their hashes are stored. Nothing else is printed or logged about them.
 * - Everything goes through the app's services and commands, on the real clock for the accounts, the
 *   classes and the children, then on the backdated history clock (`runHistory`). Direct writes, where no
 *   service exists without a signed-in session: the account rows (`insertUser`, as seed:demo does) and the
 *   teacher's PIN hash (with its `auth.pin_set` audit row), plus the engine's one write that moves the new
 *   teaching assignments' start to the school year's start.
 * - One transaction: a failure leaves nothing behind.
 */
import crypto from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { createClass as createClassEp, assignTeachingContext as assignEp } from '../../shared/contracts/school.ts';
import { tx } from '../db/client.ts';
import { classes, schoolSettings, studentLinks, students, subjects, users } from '../db/schema.ts';
import { audit } from '../lib/audit.ts';
import type { Actor, AppDeps, RequestContext, UserRow } from '../lib/context.ts';
import { hashPassword, hashPin, randomToken } from '../lib/crypto.ts';
import { ensureAchievementDefaults } from '../modules/achievements/defaults.ts';
import { insertUser, normaliseLogin } from '../modules/auth/service.ts';
import { passwordBlocked } from '../modules/auth/signInPolicy.ts';
import { ensureGoalDefaults } from '../modules/goals/library.ts';
import { installModules } from '../modules/index.ts';
import { ensureSchoolDefaults } from '../modules/school/defaults.ts';
import { getClass } from '../modules/school/policy.ts';
import { assignTeachingContext, createClass } from '../modules/school/service.ts';
import { ensureLinkFor } from '../modules/links/service.ts';
import { createStudentInClass } from '../modules/students/service.ts';
import { demoNames, mulberry32, SeedRefused } from './demo.ts';
import { assertDemoSchool, runHistory, type HistoryResult } from './history.ts';
import { HISTORY_GENERATORS } from './history/generators.ts';
import { makeShowcaseGenerator, SHOWCASE_KEY } from './showcase/generator.ts';

export const SHOWCASE_ACCOUNTS = [
  { login: 'odtu-yonetici@demo.example', displayName: 'ODTÜ Yönetici', role: 'admin' as const },
  { login: 'odtu-ogretmen@demo.example', displayName: 'ODTÜ Öğretmen', role: 'teacher' as const },
] as const;

/** The classes the showcase adds: name, grade, theme, size and the subjects the ODTÜ teacher teaches there. */
export const SHOWCASE_CLASSES = [
  { name: 'ODTÜ 2-A', grade: 2, theme: 'animals', size: 16, subjects: ['English'] },
  { name: 'ODTÜ 3-A', grade: 3, theme: 'explorer', size: 20, subjects: ['English', 'Mathematics'] },
  { name: 'ODTÜ 4-A', grade: 4, theme: 'classroom', size: 22, subjects: ['English'] },
] as const;

export const PASSWORDS_OFF_REFUSAL =
  'Passwords are switched off at this school (Admin -> Accounts -> "Nobody signs in with a password"), so the showcase passwords could not be used. Switch passwords back on first (Admin -> Accounts, or on the server: signin:allow-passwords), then run seed:showcase again.';

/**
 * Hosts the showcase never runs on, whatever the database says (the production site, D-300). Production
 * moved to class-compass.org on 2026-12-03 (D-308); the old names stay listed while they redirect there.
 */
export const PRODUCTION_HOSTS: readonly string[] = ['class-compass.org', 'www.class-compass.org', 'sareteacher.com', 'www.sareteacher.com'];

export interface ShowcaseOptions {
  /** Full school weeks of history before this one (1–12, default 5). */
  weeks?: number;
  /**
   * Required: the host the operator means (e.g. test.sareteacher.com). It must be PUBLIC_ORIGIN's host
   * and never a production host: a second guard beside the demo-school check, because the documented
   * one-off command overrides NODE_ENV (D-300).
   */
  origin: string;
}

export interface ShowcaseAccount {
  login: string;
  displayName: string;
  role: 'admin' | 'teacher';
  password: string;
}

export type ShowcaseResult =
  | { status: 'exists'; logins: string[] }
  | {
      status: 'created';
      /** What the run could not show (no school hours this week yet, a podium that is not full). */
      warnings: string[];
      accounts: ShowcaseAccount[];
      teacherPin: string;
      classes: Array<{ name: string; students: number; subjects: string[] }>;
      history: HistoryResult;
    };

const SYSTEM: Actor = { type: 'system', id: null };

/** A PIN of six random digits, never one digit repeated or a plain run (123456). */
function randomPin(): string {
  for (;;) {
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const same = /^(\d)\1+$/u.test(pin);
    const run = '0123456789012345'.includes(pin) || '9876543210987654'.includes(pin);
    if (!same && !run) return pin;
  }
}

/** The host of PUBLIC_ORIGIN and the school's name, for the operator to see before anything is written. */
export function showcaseTarget(deps: AppDeps): { host: string; schoolName: string | null } {
  const row = deps.db.select({ name: schoolSettings.schoolName }).from(schoolSettings).where(eq(schoolSettings.id, 1)).get();
  return { host: new URL(deps.config.origins.main).host.toLowerCase(), schoolName: row?.name ?? null };
}

export async function seedShowcase(deps: AppDeps, opts: ShowcaseOptions): Promise<ShowcaseResult> {
  // Every check comes before the first write; nothing is written outside the one transaction below.
  if (deps.config.isProd) throw new SeedRefused('Refusing to seed the showcase when NODE_ENV=production.');
  const weeks = opts.weeks ?? 5;
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) throw new SeedRefused('--weeks must be a whole number from 1 to 12.');
  const target = showcaseTarget(deps);
  const asked = (opts.origin ?? '').trim().toLowerCase().replace(/^https?:\/\//u, '').replace(/\/+$/u, '');
  if (!asked) throw new SeedRefused(`--origin <host> is required: the host of this site (PUBLIC_ORIGIN here is ${target.host}).`);
  if (PRODUCTION_HOSTS.includes(asked.replace(/:\d+$/u, ''))) throw new SeedRefused(`${asked} is the production site: the showcase runs on the test site only. Nothing was changed.`);
  if (asked !== target.host) throw new SeedRefused(`--origin ${asked} is not this site: PUBLIC_ORIGIN here is ${target.host}. Nothing was changed.`);
  if (target.schoolName === null) throw new SeedRefused('This is not the demo school (no school yet). Run seed:demo on an empty database first.');
  installModules();
  const demo = assertDemoSchool(deps);

  const logins = SHOWCASE_ACCOUNTS.map((a) => normaliseLogin(a.login));
  const existing = deps.db.select({ login: users.login }).from(users).where(inArray(users.login, logins)).all();
  if (existing.length === SHOWCASE_ACCOUNTS.length) return { status: 'exists', logins: existing.map((u) => u.login).sort() };
  if (existing.length) throw new SeedRefused(`Only part of the showcase exists (${existing.map((u) => u.login).join(', ')}). Nothing was changed; remove or rename that account first.`);
  const taken = deps.db
    .select({ name: classes.name })
    .from(classes)
    .where(and(eq(classes.schoolYearId, demo.year.id), inArray(classes.name, SHOWCASE_CLASSES.map((c) => c.name))))
    .all();
  if (taken.length) throw new SeedRefused(`The demo school year already has a class named ${taken.map((c) => c.name).join(', ')}. Nothing was changed.`);
  if (passwordBlocked(deps.db)) throw new SeedRefused(PASSWORDS_OFF_REFUSAL);
  const liveSubjects = deps.db.select().from(subjects).where(isNull(subjects.archivedAt)).all();
  const subjectId = (en: string) => {
    const s = liveSubjects.find((x) => x.name.en?.trim().toLowerCase() === en.toLowerCase());
    if (!s) throw new SeedRefused(`The demo subject "${en}" is missing or archived. Nothing was changed.`);
    return s.id;
  };
  const subjectIds = Object.fromEntries(SHOWCASE_CLASSES.flatMap((c) => c.subjects).map((en) => [en, subjectId(en)]));

  // Hash first (async), then write everything in ONE transaction.
  const passwords = SHOWCASE_ACCOUNTS.map(() => randomToken(18));
  const hashes = await Promise.all(passwords.map((p) => hashPassword(p)));
  const teacherPin = randomPin();
  const pinHash = await hashPin(deps.config.SECRET_PEPPER, teacherPin);
  const realNow = deps.now();
  const fixed: AppDeps = { ...deps, now: () => realNow };

  const warnings: string[] = [];
  return tx(deps.db, () => {
    // What the app writes at start-up, in case this database never ran the app (normally nothing to do).
    ensureSchoolDefaults(deps);
    ensureGoalDefaults(deps.db, realNow);
    ensureAchievementDefaults(deps.db, realNow);
    const rows: UserRow[] = SHOWCASE_ACCOUNTS.map((a, i) =>
      insertUser(deps.db, { login: a.login, displayName: a.displayName, role: a.role, email: a.login, locale: 'tr' }, hashes[i]!, SYSTEM, realNow),
    );
    const [admin, teacher] = rows as [UserRow, UserRow];
    // The PIN of classroom mode; the app sets it only from a signed-in session (`setPin`), so the hash is written here, audited the same way.
    deps.db.update(users).set({ pinHash, updatedAt: realNow }).where(eq(users.id, teacher.id)).run();
    audit(deps.db, SYSTEM, { action: 'auth.pin_set', entity: 'user', entityId: teacher.id, after: { via: 'seed:showcase' } }, realNow);

    const adminCtx: RequestContext = { ...fixed, mailer: null, ip: '127.0.0.1', session: null, user: admin, student: null, actor: { type: 'user', id: admin.id, role: 'admin' } };
    // Fictional names, none the school has already.
    const used = new Set(deps.db.select({ n: students.fullName }).from(students).all().map((s) => s.n));
    const rand = mulberry32(20261202);
    const made: Array<{ name: string; students: number; subjects: string[] }> = [];
    const classIds = new Set<string>();
    const studentIds: string[] = [];
    for (const spec of SHOWCASE_CLASSES) {
      const dto = createClass(adminCtx, createClassEp.input.parse({ schoolYearId: demo.year.id, name: spec.name, grade: spec.grade, theme: spec.theme, mainLanguage: 'tr' }));
      const cls = getClass(deps.db, dto.id);
      classIds.add(cls.id);
      for (const n of demoNames(spec.size, rand, used)) {
        const child = createStudentInClass(fixed, adminCtx.actor, cls, { ...n, studentNumber: null, allowDuplicateName: true }, { visibleClassIds: 'all', fromDate: demo.year.startsOn });
        studentIds.push(child.id);
      }
      for (const en of spec.subjects) assignTeachingContext(adminCtx, assignEp.input.parse({ teacherId: teacher.id, classId: cls.id, subjectId: subjectIds[en]! }));
      made.push({ name: spec.name, students: spec.size, subjects: [...spec.subjects] });
    }
    // Classes in use, like the demo's: their children have opened their pages, so none is on a first visit
    // (D-359). Only the students made here: everybody else's links stay as they are.
    for (const id of studentIds) ensureLinkFor(fixed, id);
    deps.db.update(studentLinks).set({ lastUsedAt: realNow, firstVisitAt: realNow }).where(inArray(studentLinks.studentId, studentIds)).run();

    // The school-wide Super Speakers generator of the demo history stays out: the showcase makes its own link and points.
    const generators = HISTORY_GENERATORS.filter((g) => g.module !== 'superSpeakers');
    const at = generators.findIndex((g) => g.key === 'classPoints');
    const list = [...generators.slice(0, at), makeShowcaseGenerator((m) => warnings.push(m)), ...generators.slice(at)];
    const history = runHistory(fixed, { year: demo.year, classIds, admin, weeks, generators: list, seed: 20261202, auditAction: 'demo.seed_showcase' });
    if (!history.counts[SHOWCASE_KEY]) throw new Error('seed:showcase: the showcase generator did nothing');
    return {
      status: 'created',
      warnings,
      accounts: SHOWCASE_ACCOUNTS.map((a, i) => ({ login: rows[i]!.login, displayName: a.displayName, role: a.role, password: passwords[i]! })),
      teacherPin,
      classes: made,
      history,
    };
  });
}

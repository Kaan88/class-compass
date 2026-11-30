/**
 * Class Points (S38a, D-219, D-220): rules, the point ledger, resets and totals of a class+subject.
 * The only code that reads or writes `class_point_rules`, `class_point_events` and
 * `class_point_resets` (single owner, test-enforced). Gives and Undo arrive as outbox commands; rules,
 * resets, history and voids are teacher-area writes. Totals are computed, never stored
 * (`domain/classPoints.ts`). Nothing here sends the classroom a child's minus points from earlier
 * lessons: totals and the running lesson's gives only (CONVENTIONS "Class points").
 */
import { and, asc, count, countDistinct, desc, eq, gt, inArray, isNotNull, isNull, lte, max, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { isAway } from '../../../domain/attendance.ts';
import { localDate } from '../../../domain/dates.ts';
import type { BadgeIcon } from '../../../shared/achievements.ts';
import { completeDefault, inLocales, seedLocales } from '../../../shared/classLanguage.ts';
import { CLASS_POINTS_UNDO_MS, GIVE_LIMIT, GIVE_LIMIT_WINDOW_MS, HISTORY_PAGE_SIZE, MAX_ACTIVE_RULES_PER_SIGN, MINUS_SHOWN_MS, STARTER_RULES } from '../../../shared/classPoints.ts';
import type * as C from '../../../shared/contracts/classPoints.ts';
import type { ClassroomCardItem } from '../../../shared/contracts/classroomCard.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { initials, normaliseName, sortByName } from '../../../shared/text/turkish.ts';
import { tx, type Db } from '../../db/client.ts';
import { classPointEvents, classPointResets, classPointRules, commandLog, lessons, students, teachingContexts } from '../../db/schema.ts';
import { emitStudentActivity, retractStudentActivity } from '../../lib/activity.ts';
import { audit } from '../../lib/audit.ts';
import type { CommandMeta } from '../../lib/commands.ts';
import type { RequestContext } from '../../lib/context.ts';
import { newId, sha256 } from '../../lib/crypto.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { rosterWithAttendance } from '../attendance/service.ts';
import { MODULE, userId, writableContext } from './access.ts';
import { allocateSeq, lastSeq, lessonLiveGives, totalsOf } from './ledger.ts';
import { cardRewards, hasReached, lessonStepState, reachAfterGive, reachQuietly, rewardsByStudent, stepsStamp, undoReachedRows } from './steps.ts';
import type { ClassroomCardInput } from '../manifest.ts';
import { activeSettled, lessonForCommand, updateLesson } from '../lessons/service.ts';
import { assertModuleEnabled, isModuleEnabled } from '../school/modules.ts';
import { assertClassWritable, assertOwnsContext, effectiveTimezone, getClass, getYear, todayFor, type ClassRow, type ContextRow } from '../school/policy.ts';
import { rosterRowsOn } from '../students/service.ts';
import { boardCharacters, cardCharacter, characterStamp, ensureCharacterStarters } from './characters.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
type P<T extends keyof typeof C.ClassPointsCommands> = z.infer<(typeof C.ClassPointsCommands)[T]>;
type RuleRow = typeof classPointRules.$inferSelect;
type EventRow = typeof classPointEvents.$inferSelect;
type LessonRow = typeof lessons.$inferSelect;


const ruleDto = (r: RuleRow): C.PointRule => ({ id: r.id, label: r.labelJson, icon: r.icon as BadgeIcon, value: r.value, archived: r.archivedAt !== null });

const cleanLabel = (t: LocalizedTextValue): LocalizedTextValue => {
  const out: LocalizedTextValue = {};
  if (t.en?.trim()) out.en = normaliseName(t.en);
  if (t.tr?.trim()) out.tr = normaliseName(t.tr);
  return out;
};

const rulesOf = (db: Db, contextId: string, includeArchived = false) =>
  db
    .select()
    .from(classPointRules)
    .where(includeArchived ? eq(classPointRules.contextId, contextId) : and(eq(classPointRules.contextId, contextId), isNull(classPointRules.archivedAt)))
    .orderBy(asc(classPointRules.sortOrder), asc(classPointRules.createdAt), asc(classPointRules.id))
    .all();

const hasRules = (db: Db, contextId: string) => Boolean(db.select({ id: classPointRules.id }).from(classPointRules).where(eq(classPointRules.contextId, contextId)).limit(1).get());

const nextSortOrder = (db: Db, contextId: string) => (db.select({ m: max(classPointRules.sortOrder) }).from(classPointRules).where(eq(classPointRules.contextId, contextId)).get()?.m ?? -1) + 1;

/**
 * The starter set, written once: the first time the module is on for a class+subject that has no rule
 * at all (even removed ones), in the class's languages. Never in an archived class or school year, so
 * reading a read-only year never writes (DAT-1).
 */
export function ensureStarterRules(ctx: RequestContext, context: ContextRow, cls: ClassRow): void {
  if (!isModuleEnabled(ctx.db, context.id, MODULE) || hasRules(ctx.db, context.id)) return;
  if (cls.archivedAt || getYear(ctx.db, cls.schoolYearId).archivedAt) return;
  tx(ctx.db, () => {
    if (hasRules(ctx.db, context.id)) return;
    const now = ctx.now();
    const locales = seedLocales(cls);
    ctx.db
      .insert(classPointRules)
      .values(
        STARTER_RULES.map((r, i) => ({
          id: newId(),
          contextId: context.id,
          defaultKey: r.key,
          labelJson: inLocales(r.label, locales),
          icon: r.icon,
          value: r.value,
          sortOrder: i,
          archivedAt: null,
          createdBy: context.teacherId,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.rules_seeded', entity: 'teaching_context', entityId: context.id, after: { rules: STARTER_RULES.length } }, now);
  });
}

/**
 * `onClassLanguageChanged` listener (D-172): starter rules the teacher never renamed get the language
 * just switched on; edited ones are left alone (the editor marks them "Needs translation").
 */
export function completeStarterLabels(ctx: RequestContext, cls: ClassRow): void {
  const locales = seedLocales(cls);
  let changed = 0;
  for (const context of ctx.db.select().from(teachingContexts).where(eq(teachingContexts.classId, cls.id)).all()) {
    for (const row of rulesOf(ctx.db, context.id, true)) {
      const seeded = STARTER_RULES.find((r) => r.key === row.defaultKey);
      const labelJson = seeded ? completeDefault(row.labelJson, seeded.label, locales) : null;
      if (!labelJson) continue;
      ctx.db.update(classPointRules).set({ labelJson, updatedAt: ctx.now() }).where(eq(classPointRules.id, row.id)).run();
      changed++;
    }
  }
  if (changed) audit(ctx.db, ctx.actor, { action: 'classPoints.defaults_translated', entity: 'class', entityId: cls.id, after: { rules: changed, locales } }, ctx.now());
}

// ---------------------------------------------------------------- lesson state (classroom)
/**
 * Changes with the ledger (`seq`, the row count), teacher-area voids, resets, the module switch and the roster of the
 * lesson's day (the totals and the change lines are bound to the children in the class, so a child who left must not
 * keep a cached total on a 304); gives bump the lesson version. It does NOT cover rule edits (a give keeps a snapshot of
 * the rule's label and icon, and the give screen reads the rules from its own GET). Reads only: the starter rules are
 * written by the module's own GET and the teacher area.
 */
export function classPointsStamp(ctx: RequestContext, context: ContextRow, lesson: LessonRow | null = null): string {
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return 'off';
  // The state is bound to the children in the class on the lesson's day, so a child who joins or leaves (or is deactivated)
  // changes the stamp (Astra review 2026-11-30); the count of rows moves when an erasure deletes some.
  const roster = lesson ? sha256(rosterRowsOn(ctx.db, context.classId, lesson.localDate).map((r) => r.student.id).sort().join(',')).slice(0, 12) : 'none';
  const rows = ctx.db.select({ n: count() }).from(classPointEvents).where(eq(classPointEvents.contextId, context.id)).get()?.n ?? 0;
  const voids = ctx.db
    .select({ n: count(), m: max(classPointEvents.voidedAt) })
    .from(classPointEvents)
    .where(and(eq(classPointEvents.contextId, context.id), isNotNull(classPointEvents.voidedAt)))
    .get();
  const resets = ctx.db
    .select({ n: count(), m: max(classPointResets.resetAt), u: max(classPointResets.undoneAt) })
    .from(classPointResets)
    .where(eq(classPointResets.contextId, context.id))
    .get();
  return `${lastSeq(ctx.db, context.id)}-${rows}-${roster}-${voids?.n ?? 0}-${voids?.m ?? 0}-${resets?.n ?? 0}-${resets?.m ?? 0}-${resets?.u ?? 0}-${characterStamp(ctx.db, context)}-${stepsStamp(ctx.db, context.id, context.teacherId)}`;
}

/**
 * When each give ARRIVED on the server (`accepted_at`, `ctx.now()` when it was applied). The 10 minutes of an
 * Undo count from here, never from `occurredAt`, which a device may have claimed (a give tapped offline keeps
 * its tap time there). A row from before the column falls back to the command log's time, then `occurredAt`.
 */
function arrivals(db: Db, rows: readonly EventRow[]): Map<string, number> {
  // The row's own `accepted_at` is the server's time of arrival and survives the erasure of a recipient (which deletes the
  // command-log row of a group give). Only rows from before the column fall back to the log, then to the tap time.
  const old = [...new Set(rows.filter((r) => r.acceptedAt === null).map((r) => r.batchId))];
  const logged = new Map(old.length ? db.select({ opId: commandLog.opId, at: commandLog.createdAt }).from(commandLog).where(inArray(commandLog.opId, old)).all().map((r) => [r.opId, r.at] as const) : []);
  const out = new Map<string, number>();
  for (const r of rows) if (!out.has(r.batchId)) out.set(r.batchId, r.acceptedAt ?? logged.get(r.batchId) ?? r.occurredAt);
  return out;
}

/** One line per give (batch) of the rows, newest first; `live` keeps only the children whose point still counts. */
function batchesOf(rows: readonly EventRow[]): Array<{ first: EventRow; live: EventRow[] }> {
  const batches = new Map<string, EventRow[]>();
  for (const r of rows) {
    const list = batches.get(r.batchId);
    if (list) list.push(r);
    else batches.set(r.batchId, [r]);
  }
  return [...batches.values()].map((list) => ({ first: list[0]!, live: list.filter((r) => r.voidedAt === null) })).filter((b) => b.live.length > 0);
}

/**
 * The classroom's view of this lesson's gives (D-220): the live gives that are less than 30 seconds old
 * (plus and minus) and the last plus of the lesson. Nothing else of the ledger leaves the server here.
 */
function lessonChanges(db: Db, lessonId: string, now: number, roster: ReadonlySet<string>): { recent: C.PointChange[]; lastPlus: C.PointChange | null } {
  // Only children in the class on the lesson's day: a child who left is in no line of any screen (the same roster as the totals).
  const rows = db.select().from(classPointEvents).where(and(eq(classPointEvents.lessonId, lessonId), isNull(classPointEvents.voidedAt))).orderBy(desc(classPointEvents.seq)).all().filter((r) => roster.has(r.studentId));
  const lines = batchesOf(rows).map(({ first, live }): C.PointChange => ({
    batchId: first.batchId,
    label: first.labelSnapshotJson,
    icon: first.iconSnapshot as BadgeIcon,
    value: first.value,
    studentIds: live.map((r) => r.studentId),
    ageMs: Math.max(0, now - first.occurredAt),
  }));
  return { recent: lines.filter((l) => l.ageMs < MINUS_SHOWN_MS), lastPlus: lines.find((l) => l.value > 0) ?? null };
}

export function classPointsState(ctx: RequestContext, context: ContextRow, lesson: LessonRow | null): C.ClassPointsLessonState | null {
  if (!lesson || !isModuleEnabled(ctx.db, context.id, MODULE)) return null;
  const roster = rosterRowsOn(ctx.db, context.classId, lesson.localDate).map((r) => r.student.id);
  const characters = boardCharacters(ctx, context, roster);
  return {
    totals: Object.fromEntries([...totalsOf(ctx.db, context.id, roster)].filter(([, total]) => total > 0)),
    ...(Object.keys(characters).length ? { characterPictures: characters } : {}),
    ...lessonChanges(ctx.db, lesson.id, ctx.now(), new Set(roster)),
    ...lessonStepState(ctx.db, context.id, roster, lessonLiveGives(ctx.db, lesson.id), ctx.now(), context.teacherId),
  };
}

/** The give screen's GET (the module's own classroom endpoint): the active rules and this lesson's gives. */
export function classroomView(ctx: RequestContext, contextId: string, lessonId: string | undefined) {
  const context = assertOwnsContext(ctx, contextId);
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return { enabled: false, pointRules: [], gives: [] };
  ensureStarterRules(ctx, context, getClass(ctx.db, context.classId));
  // The starting pictures are seeded on the teacher's side, never in a student's page read (S38d).
  ensureCharacterStarters(ctx, context.teacherId);
  // Settled first: a lesson that ran past its idle limit or midnight is ended here, never listed as running (Astra review 2026-11-30).
  const active = activeSettled(ctx, context.id);
  const now = ctx.now();
  const lessonRows = active && active.id === lessonId ? ctx.db.select().from(classPointEvents).where(eq(classPointEvents.lessonId, active.id)).orderBy(desc(classPointEvents.seq)).all() : [];
  const arrived = arrivals(ctx.db, lessonRows);
  const gives =
    active && active.id === lessonId
      ? batchesOf(lessonRows).map(
          ({ first, live }): C.PointGive => ({
            batchId: first.batchId,
            ruleId: first.ruleId,
            label: first.labelSnapshotJson,
            icon: first.iconSnapshot as BadgeIcon,
            value: first.value,
            studentIds: live.map((r) => r.studentId),
            undoable: now - (arrived.get(first.batchId) ?? first.occurredAt) <= CLASS_POINTS_UNDO_MS,
          }),
        )
      : [];
  return { enabled: true, pointRules: rulesOf(ctx.db, context.id).map(ruleDto), gives };
}

/** The classroom student card (D-154, D-220, D-223): the child's total and their selected picture. */
export function classPointsCard(ctx: RequestContext, input: ClassroomCardInput): Extract<ClassroomCardItem, { key: 'classPoints' }>['data'] {
  const character = cardCharacter(ctx.db, input.context, input.studentId);
  const total = totalsOf(ctx.db, input.context.id).get(input.studentId) ?? 0;
  return { total, ...(character ? { character } : {}), ...cardRewards(ctx.db, input.context.id, input.studentId, total) };
}

// ---------------------------------------------------------------- commands
export function give(ctx: RequestContext, p: P<'classPoints.give'>, meta: CommandMeta) {
  const { context, cls, lesson } = lessonForCommand(ctx, p, meta);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  const rule = ctx.db.select().from(classPointRules).where(eq(classPointRules.id, p.ruleId)).get();
  if (!rule || rule.contextId !== context.id || rule.archivedAt !== null) throw new AppError('CONFLICT', 'This rule is not in use in this class', { reason: 'RULE_NOT_AVAILABLE' });
  // A give carries the value the teacher saw at the tap: a rule that changed since (a +1 turned into a -1) is refused, never
  // given as something else (Astra review 2026-11-30). A give without it (queued by a version before this check, or an old tab)
  // cannot say what was shown, so its FIRST execution is refused with a calm "choose again" (third pass 2026-11-30, D-219);
  // a REPLAY of one that already ran never gets here (the command log answers it, see `giveReplay`).
  if (p.ruleValue === undefined) throw new AppError('CONFLICT', 'The value of this rule at the tap is unknown', { reason: 'RULE_NOT_CONFIRMED' });
  if (p.ruleValue !== rule.value) throw new AppError('CONFLICT', 'This rule has changed since you tapped it', { reason: 'RULE_CHANGED' });

  const roster = rosterWithAttendance(ctx.db, cls.id, lesson.localDate, lesson.id, isModuleEnabled(ctx.db, context.id, 'attendance'));
  const chosen = p.studentIds.map((id) => {
    const s = roster.find((x) => x.id === id);
    if (!s) throw new AppError('CONFLICT', 'This student is not in the class on this day', { reason: 'STUDENT_NOT_IN_CLASS' });
    return s;
  });
  // Absent (or excused) children are not in the room: they are left out of a group give.
  const studentIds = chosen.filter((s) => !isAway(s.effective)).map((s) => s.id);
  if (!studentIds.length) throw new AppError('CONFLICT', 'This student is marked absent for this lesson', { reason: 'STUDENT_ABSENT' });

  // When she tapped: a give queued offline keeps its time (never before the lesson, never in the future).
  const now = ctx.now();
  const at = p.givenAt === undefined ? now : Math.min(now, Math.max(p.givenAt, lesson.startedAt));
  // The limit counts gives ACCEPTED in the last 10 minutes on the server's clock, never a window around a tap time a device claimed.
  const recent = ctx.db
    .select({ n: countDistinct(classPointEvents.batchId) })
    .from(classPointEvents)
    .where(and(eq(classPointEvents.contextId, context.id), gt(sql`coalesce(${classPointEvents.acceptedAt}, ${classPointEvents.occurredAt})`, now - GIVE_LIMIT_WINDOW_MS)))
    .get();
  if ((recent?.n ?? 0) >= GIVE_LIMIT) throw new AppError('RATE_LIMITED', 'Too many points given in a short time', { reason: 'TOO_MANY_GIVES' });

  const firstSeq = allocateSeq(ctx.db, context.id, studentIds.length);
  const tz = effectiveTimezone(ctx.db, cls);
  const by = userId(ctx);
  ctx.db
    .insert(classPointEvents)
    .values(
      studentIds.map((studentId, i) => ({
        id: newId(),
        batchId: meta.opId,
        contextId: context.id,
        lessonId: lesson.id,
        studentId,
        ruleId: rule.id,
        seq: firstSeq + i, // one number per row: the ledger order (D-219), unique in the class+subject
        value: rule.value,
        labelSnapshotJson: rule.labelJson,
        iconSnapshot: rule.icon,
        occurredAt: at,
        acceptedAt: now,
        localDate: localDate(at, tz),
        givenBy: by,
        voidedAt: null,
        voidedBy: null,
        voidReason: null,
      })),
    )
    .run();
  audit(ctx.db, ctx.actor, { action: 'classPoints.give', entity: 'class_point_batch', entityId: meta.opId, opId: meta.opId, after: { contextId: context.id, lessonId: lesson.id, ruleId: rule.id, value: rule.value, studentIds } }, now);
  // The steps this give reaches are written in the same transaction; the board celebrates them (D-224).
  reachAfterGive(ctx, context, { batchId: meta.opId, studentIds, value: rule.value });
  // Plus points feed the lifetime achievements (S38e, D-225); a minus feeds nothing, so it never blocks one.
  if (rule.value > 0) emitStudentActivity(ctx, { source: 'classPoints', studentIds, contextId: context.id, batchId: meta.opId });
  updateLesson(ctx, lesson, {});
  // An acknowledgement only: the stored (and replayed) result never names a child or carries a minus value, so an outbox retry after the lesson ended reveals nothing.
  return { batchId: meta.opId };
}

/**
 * What a replay of a give may return (`CommandDef.redactReplay`, D-230): the acknowledgement and nothing else, whatever was
 * stored. A success row written before the acknowledgement-only result (it carried the children and the minus value) is
 * projected here too, so a retry after the lesson ended can never disclose a named deduction.
 */
export const giveReplay = (_ctx: RequestContext, _stored: unknown, _p: P<'classPoints.give'>, meta: CommandMeta) => ({ batchId: meta.opId });

export function undo(ctx: RequestContext, p: P<'classPoints.undo'>, meta: CommandMeta) {
  const { context, lesson } = lessonForCommand(ctx, p, meta);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  const rows = ctx.db
    .select()
    .from(classPointEvents)
    .where(and(eq(classPointEvents.batchId, p.batchId), eq(classPointEvents.contextId, context.id)))
    .all();
  if (!rows.length || rows[0]!.lessonId !== lesson.id) throw new AppError('CONFLICT', 'These points do not belong to the current lesson', { reason: 'GIVE_NOT_IN_LESSON' });
  const live = rows.filter((r) => r.voidedAt === null);
  if (!live.length) return { batchId: p.batchId, alreadyUndone: true };
  const now = ctx.now();
  // The 10 minutes are the server's: from the give's arrival to the Undo's arrival, both `ctx.now()`. Neither
  // the envelope's `clientTime` (a device clock) nor a time the device claims is used, so an Undo that waited
  // in an offline queue past the window is refused; the give stays and can be taken back in the teacher area.
  if (now - (arrivals(ctx.db, rows).get(p.batchId) ?? rows[0]!.occurredAt) > CLASS_POINTS_UNDO_MS) throw new AppError('CONFLICT', 'Points can only be taken back for 10 minutes', { reason: 'POINTS_UNDO_PASSED' });
  ctx.db
    .update(classPointEvents)
    .set({ voidedAt: now, voidedBy: userId(ctx) })
    .where(and(eq(classPointEvents.batchId, p.batchId), eq(classPointEvents.contextId, context.id), isNull(classPointEvents.voidedAt)))
    .run();
  audit(
    ctx.db,
    ctx.actor,
    { action: 'classPoints.undo', entity: 'class_point_batch', entityId: p.batchId, before: { lessonId: lesson.id, studentIds: live.map((r) => r.studentId), value: rows[0]!.value }, after: { voided: true }, opId: meta.opId },
    now,
  );
  undoReachedRows(ctx, context, p.batchId, live.map((r) => r.studentId));
  // The automatic Class Points achievements this very give earned (they carry its batch id) are taken back if they no longer hold (D-221 row 21, D-225).
  // Never by time: a give queued offline keeps its tap time and an unrelated award can sit after it.
  if (live[0]!.value > 0) retractStudentActivity(ctx, { source: 'classPoints', studentIds: live.map((r) => r.studentId), contextId: context.id, batchId: p.batchId });
  updateLesson(ctx, lesson, {});
  return { batchId: p.batchId, alreadyUndone: false };
}

// ---------------------------------------------------------------- rules (teacher area)
function ownRule(ctx: RequestContext, ruleId: string): RuleRow {
  const rule = ctx.db.select().from(classPointRules).where(eq(classPointRules.id, ruleId)).get();
  if (!rule) throw notFound('Rule');
  writableContext(ctx, rule.contextId);
  return rule;
}

/** Room for one more active rule of this sign (not counting `except`). */
const roomFor = (db: Db, contextId: string, value: number, except?: string) =>
  rulesOf(db, contextId).filter((r) => r.id !== except && Math.sign(r.value) === Math.sign(value)).length < MAX_ACTIVE_RULES_PER_SIGN;

function assertRoom(db: Db, contextId: string, value: number, except?: string): void {
  if (!roomFor(db, contextId, value, except)) {
    const reason = value > 0 ? 'TOO_MANY_PLUS_RULES' : 'TOO_MANY_MINUS_RULES';
    throw new AppError('CONFLICT', 'The class already has the most rules of this kind', { reason });
  }
}

const getRule = (db: Db, id: string) => db.select().from(classPointRules).where(eq(classPointRules.id, id)).get()!;

export function listRules(ctx: RequestContext, contextId: string) {
  const context = assertOwnsContext(ctx, contextId);
  // Module off: an empty, disabled listing (the rules are kept, but nothing serves them while it is off; Astra review 2026-11-30).
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return { enabled: false, rules: [] };
  ensureStarterRules(ctx, context, getClass(ctx.db, context.classId));
  ensureCharacterStarters(ctx, context.teacherId);
  const all = rulesOf(ctx.db, context.id, true);
  return { enabled: true, rules: [...all.filter((r) => r.archivedAt === null), ...all.filter((r) => r.archivedAt !== null)].map(ruleDto) };
}

export function createRule(ctx: RequestContext, input: In<typeof C.createPointRule>) {
  return tx(ctx.db, () => {
    const { context, cls } = writableContext(ctx, input.contextId);
    ensureStarterRules(ctx, context, cls);
    assertRoom(ctx.db, context.id, input.value);
    const now = ctx.now();
    const row: RuleRow = {
      id: newId(),
      contextId: context.id,
      defaultKey: null,
      labelJson: cleanLabel(input.label),
      icon: input.icon,
      value: input.value,
      sortOrder: nextSortOrder(ctx.db, context.id),
      archivedAt: null,
      createdBy: userId(ctx),
      createdAt: now,
      updatedAt: now,
    };
    ctx.db.insert(classPointRules).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.rule_create', entity: 'class_point_rule', entityId: row.id, after: { contextId: context.id, label: row.labelJson, icon: row.icon, value: row.value } }, now);
    return ruleDto(row);
  });
}

export function updateRule(ctx: RequestContext, input: In<typeof C.updatePointRule>) {
  return tx(ctx.db, () => {
    const rule = ownRule(ctx, input.ruleId);
    if (rule.archivedAt !== null) throw new AppError('CONFLICT', 'This rule was removed', { reason: 'RULE_NOT_AVAILABLE' });
    if (input.value !== undefined && Math.sign(input.value) !== Math.sign(rule.value)) assertRoom(ctx.db, rule.contextId, input.value, rule.id);
    const patch: Partial<RuleRow> = { updatedAt: ctx.now() };
    if (input.label) patch.labelJson = cleanLabel(input.label);
    if (input.icon) patch.icon = input.icon;
    if (input.value !== undefined) patch.value = input.value;
    ctx.db.update(classPointRules).set(patch).where(eq(classPointRules.id, rule.id)).run();
    const after = getRule(ctx.db, rule.id);
    audit(ctx.db, ctx.actor, { action: 'classPoints.rule_update', entity: 'class_point_rule', entityId: rule.id, before: ruleDto(rule), after: ruleDto(after) }, ctx.now());
    return ruleDto(after);
  });
}

export function setRuleArchived(ctx: RequestContext, ruleId: string, archived: boolean) {
  return tx(ctx.db, () => {
    const rule = ownRule(ctx, ruleId);
    if ((rule.archivedAt !== null) !== archived) {
      if (!archived) assertRoom(ctx.db, rule.contextId, rule.value);
      const now = ctx.now();
      // A rule used again goes to the end of the list.
      const patch = archived ? { archivedAt: now, updatedAt: now } : { archivedAt: null, updatedAt: now, sortOrder: nextSortOrder(ctx.db, rule.contextId) };
      ctx.db.update(classPointRules).set(patch).where(eq(classPointRules.id, rule.id)).run();
      audit(ctx.db, ctx.actor, { action: archived ? 'classPoints.rule_archive' : 'classPoints.rule_unarchive', entity: 'class_point_rule', entityId: rule.id }, now);
    }
    return ruleDto(getRule(ctx.db, rule.id));
  });
}

export function orderRules(ctx: RequestContext, input: In<typeof C.orderPointRules>) {
  return tx(ctx.db, () => {
    const { context } = writableContext(ctx, input.contextId);
    const active = rulesOf(ctx.db, context.id);
    const wanted = new Set(input.ruleIds);
    if (wanted.size !== input.ruleIds.length || wanted.size !== active.length || active.some((r) => !wanted.has(r.id))) {
      throw new AppError('CONFLICT', 'The list of rules has changed', { reason: 'RULES_CHANGED' });
    }
    const now = ctx.now();
    input.ruleIds.forEach((id, i) => ctx.db.update(classPointRules).set({ sortOrder: i, updatedAt: now }).where(eq(classPointRules.id, id)).run());
    audit(ctx.db, ctx.actor, { action: 'classPoints.rules_order', entity: 'teaching_context', entityId: context.id, before: { ruleIds: active.map((r) => r.id) }, after: { ruleIds: input.ruleIds } }, now);
    return { ok: true as const };
  });
}

const sameLabel = (a: LocalizedTextValue, b: LocalizedTextValue) =>
  (['en', 'tr'] as const).some((l) => Boolean(a[l]) && a[l]!.trim().toLocaleLowerCase(l) === b[l]?.trim().toLocaleLowerCase(l));

export function copyRules(ctx: RequestContext, input: In<typeof C.copyPointRules>) {
  return tx(ctx.db, () => {
    const { context, cls } = writableContext(ctx, input.contextId);
    const from = assertOwnsContext(ctx, input.fromContextId);
    if (from.id === context.id) throw new AppError('CONFLICT', 'Choose another class', { reason: 'SAME_CLASS_SUBJECT' });
    // The source's rules are served only while the module is on there too (a disabled source reads as empty, never copied).
    assertModuleEnabled(ctx.db, from.id, MODULE);
    ensureStarterRules(ctx, context, cls);
    const now = ctx.now();
    let added = 0;
    let skipped = 0;
    for (const source of rulesOf(ctx.db, from.id)) {
      const mine = rulesOf(ctx.db, context.id);
      const have = mine.some((r) => Math.sign(r.value) === Math.sign(source.value) && sameLabel(r.labelJson, source.labelJson));
      if (have || !roomFor(ctx.db, context.id, source.value)) {
        skipped++;
        continue;
      }
      ctx.db
        .insert(classPointRules)
        .values({ ...source, id: newId(), contextId: context.id, sortOrder: nextSortOrder(ctx.db, context.id), createdBy: userId(ctx), createdAt: now, updatedAt: now })
        .run();
      added++;
    }
    audit(ctx.db, ctx.actor, { action: 'classPoints.rules_copy', entity: 'teaching_context', entityId: context.id, after: { fromContextId: from.id, added, skipped } }, now);
    return { added, skipped };
  });
}

// ---------------------------------------------------------------- overview, history, resets (teacher area)
export function overview(ctx: RequestContext, contextId: string) {
  const context = assertOwnsContext(ctx, contextId);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  const cls = getClass(ctx.db, context.classId);
  const roster = rosterRowsOn(ctx.db, cls.id, todayFor(ctx, cls));
  const totals = totalsOf(ctx.db, context.id, roster.map((r) => r.student.id));
  const rewards = rewardsByStudent(ctx.db, context, roster.map((r) => r.student.id));
  return {
    enabled: true,
    students: roster.map(({ student: s }) => ({
      id: s.id,
      fullName: s.fullName,
      initials: initials(s.fullName),
      avatarHue: s.avatarHue,
      total: totals.get(s.id) ?? 0,
      rewards: rewards.get(s.id) ?? [],
    })),
  };
}

const namesOf = (db: Db, ids: readonly string[]): Map<string, string> =>
  new Map(ids.length ? db.select({ id: students.id, fullName: students.fullName }).from(students).where(inArray(students.id, [...new Set(ids)])).all().map((s) => [s.id, s.fullName]) : []);

function resetLines(ctx: RequestContext, contextId: string, studentId: string | undefined): C.PointResetLine[] {
  const rows = ctx.db.select().from(classPointResets).where(eq(classPointResets.contextId, contextId)).orderBy(desc(classPointResets.resetAt), desc(classPointResets.id)).all();
  const batches = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) batches.set(r.batchId, [...(batches.get(r.batchId) ?? []), r]);
  const shown = [...batches.values()].filter((list) => !studentId || list.some((r) => r.studentId === studentId)).slice(0, HISTORY_PAGE_SIZE);
  const names = namesOf(ctx.db, shown.filter((l) => l.length === 1).map((l) => l[0]!.studentId));
  const now = ctx.now();
  return shown.map((list) => {
    const first = list[0]!;
    const until = first.resetAt + CLASS_POINTS_UNDO_MS;
    return {
      batchId: first.batchId,
      at: first.resetAt,
      students: list.length,
      fullName: list.length === 1 ? (names.get(first.studentId) ?? null) : null,
      undoneAt: first.undoneAt,
      undoUntil: first.undoneAt === null && now <= until ? until : null,
    };
  });
}

export function history(ctx: RequestContext, input: In<typeof C.classPointsHistory>) {
  const context = assertOwnsContext(ctx, input.contextId);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  const where = and(
    eq(classPointEvents.contextId, context.id),
    input.studentId ? eq(classPointEvents.studentId, input.studentId) : undefined,
    input.sign === 'plus' ? gt(classPointEvents.value, 0) : input.sign === 'minus' ? lte(classPointEvents.value, 0) : undefined,
  );
  const total = ctx.db.select({ n: count() }).from(classPointEvents).where(where).get()?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const page = Math.min(input.page, pages);
  const rows = ctx.db
    .select()
    .from(classPointEvents)
    .where(where)
    .orderBy(desc(classPointEvents.seq), asc(classPointEvents.id))
    .limit(HISTORY_PAGE_SIZE)
    .offset((page - 1) * HISTORY_PAGE_SIZE)
    .all();
  const names = namesOf(
    ctx.db,
    rows.map((r) => r.studentId),
  );
  return {
    timezone: effectiveTimezone(ctx.db, getClass(ctx.db, context.classId)),
    page,
    pages,
    lines: sortWithinBatch(
      rows.map((r) => ({
        batchId: r.batchId,
        eventId: r.id,
        studentId: r.studentId,
        fullName: names.get(r.studentId) ?? '',
        label: r.labelSnapshotJson,
        icon: r.iconSnapshot as BadgeIcon,
        value: r.value,
        at: r.occurredAt,
        voidedAt: r.voidedAt,
        voidReason: r.voidReason,
      })),
    ),
    resets: resetLines(ctx, context.id, input.studentId),
  };
}

/** Newest give first; the children of one give in name order. */
function sortWithinBatch<T extends { batchId: string; fullName: string }>(rows: T[]): T[] {
  const batches = new Map<string, T[]>();
  for (const r of rows) batches.set(r.batchId, [...(batches.get(r.batchId) ?? []), r]);
  return [...batches.values()].flatMap((list) => sortByName(list, (r) => r.fullName));
}

export function voidPoint(ctx: RequestContext, eventId: string, reason: string) {
  return tx(ctx.db, () => {
    const event = ctx.db.select().from(classPointEvents).where(eq(classPointEvents.id, eventId)).get();
    if (!event) throw notFound('Point');
    const context = assertOwnsContext(ctx, event.contextId);
    assertClassWritable(ctx.db, getClass(ctx.db, context.classId));
    assertModuleEnabled(ctx.db, context.id, MODULE);
    if (event.voidedAt !== null) throw new AppError('CONFLICT', 'This line was already taken back', { reason: 'POINT_ALREADY_VOIDED' });
    const now = ctx.now();
    ctx.db.update(classPointEvents).set({ voidedAt: now, voidedBy: userId(ctx), voidReason: reason }).where(eq(classPointEvents.id, event.id)).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.void', entity: 'class_point_event', entityId: event.id, before: { studentId: event.studentId, value: event.value, voided: false }, after: { voided: true, reason } }, now);
    // A void of a minus can lift the total past a step: reached quietly. A reward is never taken back by a void (D-221).
    reachQuietly(ctx, context, 'void', [event.studentId]);
    return { ok: true as const };
  });
}

export function reset(ctx: RequestContext, input: In<typeof C.resetPoints>) {
  return tx(ctx.db, () => {
    const { context, cls } = writableContext(ctx, input.contextId);
    const roster = rosterRowsOn(ctx.db, cls.id, todayFor(ctx, cls)).map((r) => r.student.id);
    if (input.studentId && !roster.includes(input.studentId)) throw new AppError('CONFLICT', 'This student is not in the class on this day', { reason: 'STUDENT_NOT_IN_CLASS' });
    const targets = input.studentId ? [input.studentId] : roster;
    if (!targets.length) throw new AppError('CONFLICT', 'There is nobody to reset', { reason: 'NO_STUDENTS' });
    const now = ctx.now();
    const batchId = newId();
    const afterSeq = lastSeq(ctx.db, context.id);
    const by = userId(ctx);
    const before = totalsOf(ctx.db, context.id);
    ctx.db
      .insert(classPointResets)
      .values(targets.map((studentId) => ({ id: newId(), batchId, contextId: context.id, studentId, afterSeq, resetAt: now, resetBy: by, undoneAt: null, undoneBy: null })))
      .run();
    audit(
      ctx.db,
      ctx.actor,
      { action: 'classPoints.reset', entity: 'class_point_reset', entityId: batchId, before: { totals: Object.fromEntries(targets.map((id) => [id, before.get(id) ?? 0])) }, after: { contextId: context.id, students: targets.length, wholeClass: input.studentId === null } },
      now,
    );
    return { batchId, students: targets.length };
  });
}

export function undoReset(ctx: RequestContext, batchId: string) {
  return tx(ctx.db, () => {
    const rows = ctx.db.select().from(classPointResets).where(eq(classPointResets.batchId, batchId)).all();
    if (!rows.length) throw notFound('Reset');
    const context = assertOwnsContext(ctx, rows[0]!.contextId);
    assertClassWritable(ctx.db, getClass(ctx.db, context.classId));
    assertModuleEnabled(ctx.db, context.id, MODULE);
    if (rows.every((r) => r.undoneAt !== null)) return { ok: true as const };
    const now = ctx.now();
    if (now - rows[0]!.resetAt > CLASS_POINTS_UNDO_MS) throw new AppError('CONFLICT', 'A reset can only be undone for 10 minutes', { reason: 'POINTS_RESET_UNDO_PASSED' });
    ctx.db.update(classPointResets).set({ undoneAt: now, undoneBy: userId(ctx) }).where(eq(classPointResets.batchId, batchId)).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.reset_undo', entity: 'class_point_reset', entityId: batchId, after: { students: rows.length } }, now);
    reachQuietly(ctx, context, 'reset_undo', rows.map((r) => r.studentId));
    return { ok: true as const };
  });
}

/** Has anything been recorded for the student in these class+subjects? (The import revert, IMP-5.) */
export function hasClassPoints(db: Db, studentId: string, contextIds: readonly string[]): boolean {
  if (!contextIds.length) return false;
  const ids = [...contextIds];
  return (
    Boolean(db.select({ id: classPointEvents.id }).from(classPointEvents).where(and(eq(classPointEvents.studentId, studentId), inArray(classPointEvents.contextId, ids))).limit(1).get()) ||
    Boolean(db.select({ id: classPointResets.id }).from(classPointResets).where(and(eq(classPointResets.studentId, studentId), inArray(classPointResets.contextId, ids))).limit(1).get()) ||
    hasReached(db, studentId, ids)
  );
}

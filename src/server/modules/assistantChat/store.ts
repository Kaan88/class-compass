/**
 * Chats and messages of the assistant (S19b, D-180): private to their owner (another account's chat is
 * a 404), stored as sent to the provider, shown with real names (`toBrowser`), searched, renamed,
 * archived and deleted by their owner, exported by their owner, scrubbed when a student is erased.
 */
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AiEffort } from '../../../shared/aiConnections.ts';
import { ASSISTANT_CHATS_MAX, ASSISTANT_NOTES, type AssistantNote } from '../../../shared/assistantChat.ts';
import type * as C from '../../../shared/contracts/assistantChat.ts';
import type { AssistantChangeLine } from '../../../shared/contracts/assistantChat.ts';
import { pickText, translate } from '../../lib/i18n.ts';
import type { ThemeStartCall } from './themeFlow.ts';
import { BUILD_PICTURES, themeBuildPath } from '../../../shared/contracts/themeBuilds.ts';
import { themeBuildName } from '../themes/builds/service.ts';
import type { LocalizedTextValue as LocalizedText } from '../../../shared/contracts/define.ts';
import { DEFAULT_GOAL_OUTCOMES } from '../../../shared/contracts/goals.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { tx, type Db } from '../../db/client.ts';
import {
  assistantChats,
  assistantMessages,
  assistantResponsibilities,
  classes,
  goalPresets,
  goals,
  homeworkAssignments,
  lessons,
  skillCategories,
  subjects,
  teachingContexts,
  type AssistantAttachmentJson,
  type AssistantToolCallJson,
  type HomeworkStatusJson,
} from '../../db/schema.ts';
import type { ChatMessage, ThinkingTurn, ToolCall } from '../aiConnections/adapters/types.ts';
import { audit } from '../../lib/audit.ts';
import { requireUser, type RequestContext, type UserRow } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { conflict, notFound } from '../../lib/errors.ts';
import { categoryName, categoryNamesOf } from '../goals/library.ts';
import { ATTACHMENT_TOOLS, assistantPseudonymsOf, assistantToolByName, parseAssistantArgs, RESULT_PREFIX, studentNameFor, toBrowser, toBrowserAnswer, type AssistantPrivacy } from '../mcp/assistant.ts';
import { foldSameLength, NameScrubber, studentScrubKeys } from '../mcp/privacy.ts';
import { BUILD_APPEARANCE, THEME_BUILD_MAKE, themeBuildCardPath } from '../mcp/tools.ts';
import { beforeThemePurge } from '../themes/service.ts';
import { LOOK_AT_THEME_PICTURES, lookInput } from './themePictures.ts';

export type ChatRow = typeof assistantChats.$inferSelect;
export type MessageRow = typeof assistantMessages.$inferSelect;
type CallView = z.infer<typeof C.AssistantCallView>;

/** The caller's chat; anything else (missing, another account's) is a 404. */
export function loadChat(ctx: RequestContext, chatId: string): ChatRow {
  const user = requireUser(ctx);
  const row = ctx.db.select().from(assistantChats).where(eq(assistantChats.id, chatId)).get();
  if (!row || row.ownerUserId !== user.id) throw notFound('Chat');
  return row;
}

export const messagesOf = (db: Db, chatId: string): MessageRow[] => db.select().from(assistantMessages).where(eq(assistantMessages.chatId, chatId)).orderBy(asc(assistantMessages.seq)).all();

export function summaryOf(p: AssistantPrivacy, row: ChatRow): z.infer<typeof C.AssistantChatSummary> {
  return { id: row.id, title: toBrowser(p, row.title), createdAt: row.createdAt, lastMessageAt: row.lastMessageAt, archived: row.archivedAt !== null, connectionId: row.connectionId, model: row.model };
}

// ---------------------------------------------------------------- what a card and an activity line say
/**
 * Looks up, for the browser only, what a call's ids stand for among the teacher's own things: a
 * class+subject ("3-A English"), a homework (title and status labels), a goal (the student and its
 * text), a lesson, a category, a preset, a responsibility. Anything that is not the teacher's own stays
 * unresolved (the card says so and the endpoint refuses the change). Results are cached per id.
 */
export class CardLookup {
  private db: Db;
  private user: UserRow;
  private p: AssistantPrivacy;
  private ctxs: Map<string, string> | null = null;
  private ctxSubjects = new Map<string, string>();
  private cache = new Map<string, unknown>();
  constructor(db: Db, user: UserRow, p: AssistantPrivacy) {
    this.db = db;
    this.user = user;
    this.p = p;
  }
  private once<T>(key: string, f: () => T): T {
    if (!this.cache.has(key)) this.cache.set(key, f());
    return this.cache.get(key) as T;
  }
  private text(t: LocalizedText | null | undefined) {
    return pickText(t, this.user.locale);
  }
  /** "3-A English" for a class+subject of this teacher (or one they had). */
  context(id: unknown): string | null {
    if (typeof id !== 'string') return null;
    if (!this.ctxs) {
      const rows = this.db
        .select({ id: teachingContexts.id, className: classes.name, subject: subjects.name, subjectId: teachingContexts.subjectId })
        .from(teachingContexts)
        .innerJoin(classes, eq(classes.id, teachingContexts.classId))
        .innerJoin(subjects, eq(subjects.id, teachingContexts.subjectId))
        .where(eq(teachingContexts.teacherId, this.user.id))
        .all();
      this.ctxs = new Map(rows.map((r) => [r.id, `${r.className} ${this.text(r.subject)}`.trim()]));
      this.ctxSubjects = new Map(rows.map((r) => [r.id, r.subjectId]));
    }
    return this.ctxs.get(id) ?? null;
  }
  student(id: unknown): string | null {
    return studentNameFor(this.p, id);
  }
  assignment(id: unknown): { title: string; context: string; statuses: HomeworkStatusJson[] } | null {
    if (typeof id !== 'string') return null;
    return this.once(`a:${id}`, () => {
      const r = this.db.select({ title: homeworkAssignments.title, contextId: homeworkAssignments.contextId, statuses: homeworkAssignments.statusSetJson }).from(homeworkAssignments).where(eq(homeworkAssignments.id, id)).get();
      const context = r ? this.context(r.contextId) : null;
      return r && context ? { title: r.title, context, statuses: r.statuses } : null;
    });
  }
  goal(id: unknown): { student: string; text: string; context: string | null } | null {
    if (typeof id !== 'string') return null;
    return this.once(`g:${id}`, () => {
      const r = this.db.select({ studentId: goals.studentId, text: goals.text, contextId: goals.contextId }).from(goals).where(eq(goals.id, id)).get();
      const student = r ? this.student(r.studentId) : null;
      return r && student ? { student, text: r.text, context: r.contextId ? this.context(r.contextId) : null } : null;
    });
  }
  lesson(id: unknown): string | null {
    if (typeof id !== 'string') return null;
    return this.once(`l:${id}`, () => {
      const r = this.db.select({ contextId: lessons.contextId, teacherId: lessons.teacherId, localDate: lessons.localDate }).from(lessons).where(eq(lessons.id, id)).get();
      const context = r && r.teacherId === this.user.id ? this.context(r.contextId) : null;
      return context ? `${context} · ${r!.localDate}` : null;
    });
  }
  classOf(id: unknown): string | null {
    if (typeof id !== 'string') return null;
    return this.once(`c:${id}`, () => {
      const owns = this.db.select({ name: classes.name }).from(teachingContexts).innerJoin(classes, eq(classes.id, teachingContexts.classId)).where(and(eq(teachingContexts.classId, id), eq(teachingContexts.teacherId, this.user.id))).get();
      return owns?.name ?? null;
    });
  }
  /** The subject of a call's class+subject (its `contextId`, or the context of its lesson, goal or homework), when it is this teacher's. */
  subjectOf(args: Record<string, unknown>): string | null {
    const own = (contextId: unknown) => (this.context(contextId) ? (this.ctxSubjects.get(contextId as string) ?? null) : null);
    if (typeof args.contextId === 'string') return own(args.contextId);
    const id = (v: unknown) => (typeof v === 'string' ? v : '');
    const via = args.lessonId
      ? this.db.select({ c: lessons.contextId }).from(lessons).where(eq(lessons.id, id(args.lessonId))).get()
      : args.goalId
        ? this.db.select({ c: goals.contextId }).from(goals).where(eq(goals.id, id(args.goalId))).get()
        : args.assignmentId
          ? this.db.select({ c: homeworkAssignments.contextId }).from(homeworkAssignments).where(eq(homeworkAssignments.id, id(args.assignmentId))).get()
          : undefined;
    return via?.c ? own(via.c) : null;
  }
  /**
   * A goal category (lesson topic) by the name this teacher sees in the call's subject: a default they
   * renamed there by their own name (D-176, `categoryNamesOf`). Another teacher's own category is not
   * this teacher's to use: it stays unresolved (a `missing` line).
   */
  category(id: unknown, subjectId: string | null = null): string | null {
    if (typeof id !== 'string') return null;
    return this.once(`k:${id}:${subjectId ?? ''}`, () => {
      const r = this.db.select({ id: skillCategories.id, name: skillCategories.name, createdBy: skillCategories.createdBy, subjectId: skillCategories.subjectId }).from(skillCategories).where(eq(skillCategories.id, id)).get();
      if (!r || (r.createdBy !== null && r.createdBy !== this.user.id)) return null;
      const subject = r.subjectId ?? subjectId;
      return this.text(categoryName(r, subject ? categoryNamesOf(this.db, this.user.id, subject) : undefined)) || null;
    });
  }
  preset(id: unknown): string | null {
    if (typeof id !== 'string') return null;
    return this.once(`p:${id}`, () => {
      const r = this.db.select({ text: goalPresets.text }).from(goalPresets).where(eq(goalPresets.id, id)).get();
      return r ? this.text(r.text) || null : null;
    });
  }
  responsibility(id: unknown): string | null {
    if (typeof id !== 'string') return null;
    return this.once(`r:${id}`, () => {
      const r = this.db.select({ label: assistantResponsibilities.labelJson, contextId: assistantResponsibilities.contextId }).from(assistantResponsibilities).where(eq(assistantResponsibilities.id, id)).get();
      return r && this.context(r.contextId) ? this.text(r.label) || null : null;
    });
  }
  weekday(day: string): string {
    // ISO weekday 1 (Monday) … 7: 2024-01-01 was a Monday.
    const n = Number(day);
    if (!Number.isInteger(n) || n < 1 || n > 7) return day;
    return new Intl.DateTimeFormat(this.user.locale === 'tr' ? 'tr-TR' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2024, 0, n));
  }
  get locale() {
    return this.user.locale;
  }
  get role() {
    return this.user.role;
  }
  get database() {
    return this.db;
  }
}

/**
 * A theme package on a card (S27d, D-196): what it is, never the whole JSON: the key, the names, the base
 * theme, the size and the warnings, and what happens next (a teacher's draft waits for an administrator).
 */
function themePackageLines(look: CardLookup, v: unknown, writtenAt: number | undefined): AssistantChangeLine[] {
  const { report, pkg } = validateThemePackage(typeof v === 'string' ? v : JSON.stringify(v));
  // S58a: a package from before the theme update that is no longer valid was not the teacher's mistake.
  if (!pkg) return [writtenAt !== undefined && beforeThemePurge(look.database, writtenAt) ? line('package', 'option', 'removed', [], 'assistantChat.value.themeRemoved') : line('package', 'missing')];
  return [
    line('themeKey', 'text', pkg.key),
    line('themeName', 'list', '', [`EN: ${pkg.name.en}`, `TR: ${pkg.name.tr}`]),
    line('themeBase', 'option', pkg.base, [], `theme.${pkg.base}`),
    line('themeSize', 'text', `${Math.max(1, Math.round(report.stats.bytes / 1024))} KB`),
    line('themeWarnings', 'text', String(report.warnings.length)),
    line('themeNext', 'option', look.role, [], look.role === 'admin' ? 'assistantChat.value.themeNext.admin' : 'assistantChat.value.themeNext.teacher'),
  ];
}

/** Arguments a card never shows (retry keys). */
const SKIP_KEYS = new Set(['opId', 'batchId', 'lookVersion']);
/** Ids the card shows as its "about" line; one that is not the teacher's own becomes a `missing` line. */
const TARGET_KEYS = ['contextId', 'classId', 'lessonId', 'assignmentId', 'studentId', 'goalId'] as const;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLocalized = (v: unknown): boolean => isRecord(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => (k === 'en' || k === 'tr') && (typeof x === 'string' || x === undefined || x === null));

/** The page's own words for a fixed choice of a tool (`optionKey`): i18n keys the page already has, or the chat's own. */
function optionKeyOf(tool: string, key: string, value: string): string | null {
  if (key === 'module') return `module.${value}`;
  if (key === 'kind' && tool === 'create_sentence_starter') return `goals.starters.kind.${value}`;
  if (key === 'status' && tool === 'update_student_goal') return `goals.status.${value}`;
  if (key === 'status' && tool === 'classroom_command') return `attendance.status.${value}`;
  if (key === 'command') return `assistantChat.value.command.${value}`;
  return null;
}

const line = (key: string, kind: AssistantChangeLine['kind'], value = '', items: string[] = [], optionKey: string | null = null): AssistantChangeLine => ({ key, kind, value, optionKey, items });
const NONE = (key: string) => line(key, 'option', 'none', [], 'assistantChat.value.none');

/** A nested value as one plain line (a fallback for shapes no tool uses today). */
function plain(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return '—';
  if (typeof v !== 'object') return String(v);
  return JSON.stringify(v);
}

/**
 * The lines of a change card: every argument the change will use, free text exactly as it will be
 * written (never with names put in: a call whose text holds a pseudonym is refused before it gets a
 * card), ids as the names of the teacher's own things, lists in full (one line per item, never cut).
 */
export function buildPictureLabel(locale: CardLookup['locale'], id: string): string {
  if (!BUILD_PICTURES.includes(id)) return '—';
  const sprite = /\.(\d+)$/u.exec(id);
  return translate(locale, `themes.build.picture.${sprite ? id.slice(0, sprite.index) : id}`, { number: Number(sprite?.[1] ?? 0) + 1 });
}

export function changeLines(look: CardLookup, tool: string, args: Record<string, unknown>, writtenAt?: number): AssistantChangeLine[] {
  const out: AssistantChangeLine[] = [];
  // Categories are named as the teacher named them in the call's subject (D-176).
  let subjectId: string | null | undefined;
  const subject = () => (subjectId === undefined ? (subjectId = look.subjectOf(args)) : subjectId);
  for (const [key, v] of Object.entries(args)) {
    if (SKIP_KEYS.has(key)) continue;
    if (tool === 'theme_build_change' || tool === 'theme_build_save') {
      if (key === 'id' && typeof v === 'string') {
        const name = themeBuildName(look.database, v);
        if (name) out.push(line('themeName', 'name', pickText(name, look.locale)));
        continue;
      }
      if (key === 'picture' && typeof v === 'string') {
        out.push(line(key, 'name', buildPictureLabel(look.locale, v)));
        continue;
      }
      if (key === 'choice' && (v === 'own' || v === 'base' || v === 'none')) {
        out.push(line(key, 'name', translate(look.locale, `themes.build.choice.${v}`)));
        continue;
      }
    }
    if (key === 'remove' && tool === 'theme_build_change' && Array.isArray(v)) {
      out.push(line(key, 'list', '', v.map((part: string) => translate(look.locale, `assistantChat.look.${part}`))));
      continue;
    }
    if (key === 'package' && tool === 'theme_build_change') {
      out.push(line('themeLook', 'list', '', BUILD_APPEARANCE.map((part) => translate(look.locale, `assistantChat.look.${part}`))));
      continue;
    }
    if (key === 'package' && (tool === 'import_theme_draft' || tool === 'theme_build_start')) {
      const lines = themePackageLines(look, v, writtenAt);
      out.push(...(tool === 'theme_build_start' ? lines.filter((l) => l.key !== 'themeNext' && l.key !== 'themeKey' && l.key !== 'themeSize').map((l) =>
        l.key === 'themeBase' ? { ...l, key: 'themeStartingPoint' } : l) : lines));
      continue;
    }
    if (key === 'texts' && tool.startsWith('theme_build_') && isRecord(v)) {
      for (const field of ['mascot', 'scene', 'style']) if (typeof v[field] === 'string') out.push(line(field, 'text', v[field]));
      continue;
    }
    if ((TARGET_KEYS as readonly string[]).includes(key)) {
      const found = key === 'contextId' ? look.context(v) : key === 'classId' ? look.classOf(v) : key === 'lessonId' ? look.lesson(v) : key === 'assignmentId' ? look.assignment(v) : key === 'studentId' ? look.student(v) : look.goal(v);
      if (!found && v !== null && v !== undefined) out.push(line(key, 'missing'));
      continue;
    }
    if (v === null || v === undefined) {
      out.push(NONE(key));
      continue;
    }
    if (key === 'categoryId') {
      const name = look.category(v, subject());
      out.push(name ? line(key, 'name', name) : line(key, 'missing'));
      continue;
    }
    if (key === 'presetId') {
      const text = look.preset(v);
      out.push(text ? line(key, 'name', text) : line(key, 'missing'));
      continue;
    }
    if (key === 'responsibilityId') {
      const label = look.responsibility(v);
      out.push(label ? line(key, 'name', label) : line(key, 'missing'));
      continue;
    }
    if (key === 'topicIds' && Array.isArray(v)) {
      out.push(line(key, 'list', '', v.map((x) => look.category(x, subject()) ?? plain(x))));
      continue;
    }
    if (key === 'outcome' && typeof v === 'string') {
      const def = DEFAULT_GOAL_OUTCOMES.find((o) => o.key === v);
      out.push(def ? line(key, 'name', pickText(def.label, look.locale)) : line(key, 'text', v));
      continue;
    }
    if (key === 'changes' && tool === 'set_homework_marks' && Array.isArray(v)) {
      const a = look.assignment(args.assignmentId);
      const label = (status: unknown) => {
        const def = a?.statuses.find((x) => x.key === status);
        return def ? pickText(def.label, look.locale) || String(status) : plain(status);
      };
      out.push(
        line(
          key,
          'list',
          '',
          v.map((c) => {
            const m = isRecord(c) ? c : {};
            const note = typeof m.note === 'string' && m.note.trim() ? ` (${m.note})` : '';
            return `${look.student(m.studentId) ?? '—'}: ${label(m.status)}${note}`;
          }),
        ),
      );
      continue;
    }
    if (key === 'plan' && tool === 'set_topic_plan' && isRecord(v)) {
      out.push(line(key, 'list', '', Object.entries(v).map(([day, ids]) => `${look.weekday(day)}: ${Array.isArray(ids) && ids.length ? ids.map((x) => look.category(x, subject()) ?? plain(x)).join(', ') : '—'}`)));
      continue;
    }
    if (typeof v === 'boolean') {
      out.push(line(key, 'flag', String(v)));
      continue;
    }
    if (typeof v === 'number') {
      out.push(line(key, 'text', String(v)));
      continue;
    }
    if (typeof v === 'string') {
      const optionKey = optionKeyOf(tool, key, v);
      out.push(optionKey ? line(key, 'option', v, [], optionKey) : line(key, 'text', v));
      continue;
    }
    if (isLocalized(v)) {
      const t = v as LocalizedText;
      out.push(line(key, 'list', '', (['en', 'tr'] as const).flatMap((l) => (t[l]?.trim() ? [`${l.toUpperCase()}: ${t[l]}`] : []))));
      continue;
    }
    if (Array.isArray(v)) {
      out.push(line(key, 'list', '', v.map(plain)));
      continue;
    }
    out.push(line(key, 'list', '', Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${plain(x)}`)));
  }
  return out;
}

/** What a call is about, for its activity line and card: the class+subject, the homework, the student, the goal. */
export function targetOf(look: CardLookup, args: Record<string, unknown>): string | null {
  const parts: string[] = [];
  const add = (s: string | null | undefined) => {
    if (s && !parts.includes(s)) parts.push(s);
  };
  const assignment = look.assignment(args.assignmentId);
  const goal = look.goal(args.goalId);
  const lesson = look.lesson(args.lessonId);
  if (lesson) add(lesson);
  else add(look.context(args.contextId) ?? assignment?.context ?? goal?.context ?? look.classOf(args.classId));
  if (assignment) add(`“${assignment.title}”`);
  add(look.student(args.studentId) ?? goal?.student);
  if (goal) add(`“${goal.text}”`);
  if (!parts.length && typeof args.guide === 'string') add(args.guide);
  return parts.length ? parts.join(' · ') : null;
}

// ---------------------------------------------------------------- attached files (S27d review, D-196)
/** The next reference for a file attached in this chat (`file-1`, `file-2` …). */
export function nextAttachmentRef(db: Db, chatId: string): string {
  const n = db.select({ n: sql<number>`count(*)` }).from(assistantMessages).where(and(eq(assistantMessages.chatId, chatId), isNotNull(assistantMessages.attachmentJson))).get()?.n ?? 0;
  return `file-${n + 1}`;
}

/** The .json file attached in this chat under `ref`, exactly as attached, or null. */
export function attachmentOf(db: Db, chatId: string, ref: string): AssistantAttachmentJson | null {
  const rows = db
    .select({ a: assistantMessages.attachmentJson })
    .from(assistantMessages)
    .where(and(eq(assistantMessages.chatId, chatId), eq(assistantMessages.role, 'user'), isNotNull(assistantMessages.attachmentJson)))
    .all();
  return rows.find((r) => r.a?.ref === ref)?.a ?? null;
}

/**
 * A theme tool's arguments with `attachment: "file-N"` replaced by the attached file's text (the model
 * never copies a package back: its output limit would cut a real one, and the copy it saw went through
 * the name filter). Other tools and calls with `package` are unchanged; a reference to nothing, or both
 * at once, is refused with a message the model can act on.
 */
export function resolveAttachmentArgs(db: Db, chatId: string, toolName: string, args: Record<string, unknown>): { ok: true; args: Record<string, unknown> } | { ok: false; content: string } {
  if (!ATTACHMENT_TOOLS.includes(toolName) || args.attachment === undefined) return { ok: true, args };
  const fail = (message: string) => ({ ok: false as const, content: RESULT_PREFIX + JSON.stringify({ error: { code: 'VALIDATION', message } }) });
  if (args.package !== undefined) return fail('Not done: pass either package or attachment, not both.');
  const file = typeof args.attachment === 'string' ? attachmentOf(db, chatId, args.attachment) : null;
  if (!file) return fail(`Not done: there is no attached .json file "${String(args.attachment).slice(0, 20)}" in this chat. Use the reference written next to the attached file (attachment file-N).`);
  const rest = { ...args };
  delete rest.attachment;
  return { ok: true, args: { ...rest, package: file.text } };
}

/** Use the page’s picture labels; a card is not a display of tool arguments or IDs. */
function picturePlanLines(look: CardLookup, plan: NonNullable<AssistantToolCallJson['picturePlan']>): AssistantChangeLine[] {
  const name = plan.name ?? themeBuildName(look.database, plan.id);
  const label = (id: string) => buildPictureLabel(look.locale, id);
  const out = [
    name ? line('themeName', 'name', pickText(name, look.locale)) : line('themeName', 'missing'),
    line('pictures', 'list', '', plan.pictures.map(label)),
  ];
  const missing = plan.shown?.filter((p) => p.reference === 'missing').map((p) => label(p.id));
  if (missing?.length) out.push(line('pictureNoReference', 'list', '', missing));
  if ('omitted' in plan && Array.isArray(plan.omitted) && plan.omitted.length) {
    out.push(line('pictureOmitted', 'list', '', plan.omitted.map(label)));
  }
  const prompts = plan.shown?.flatMap((p) => p.prompt ? [`${label(p.id)}: ${p.prompt}`] : []);
  if (prompts?.length) out.push(line('picturePrompts', 'list', '', prompts));
  return out;
}

/** A stored call as the browser sees it (`result`: its tool row, when it ran; `writtenAt`: its message's time, for a stored chat). */
export function callView(p: AssistantPrivacy, look: CardLookup, call: AssistantToolCallJson, result: MessageRow | undefined, chatId: string, writtenAt?: number): CallView {
  const tool = assistantToolByName(look.role, call.name);
  const namedLook = call.name === LOOK_AT_THEME_PICTURES;
  const readOnly = tool?.readOnly ?? true;
  // The arguments as the tool will get them (an attached file read by its reference; parsed: trimmed,
  // defaults), so the card shows what is written.
  const resolved = tool && !readOnly ? resolveAttachmentArgs(look.database, chatId, call.name, call.arguments) : null;
  const parsed = tool && !readOnly && resolved?.ok ? parseAssistantArgs(tool, resolved.args, p) : null;
  const args = parsed?.ok && isRecord(parsed.data) ? parsed.data : call.arguments;
  const plan = tool?.name === THEME_BUILD_MAKE ? call.picturePlan : undefined;
  const start = tool?.name === 'theme_build_start' ? (call as ThemeStartCall).startFlow : undefined;
  const startFailure = tool?.name === 'theme_build_start' ? (call as ThemeStartCall).themeStartFailure : undefined;
  const changes = readOnly || call.state === 'refused' || startFailure ? [] : call.name === THEME_BUILD_MAKE
    ? plan ? picturePlanLines(look, plan) : []
    : [...changeLines(look, call.name, args, writtenAt),
      ...(start?.prompt ? [line('picturePrompts', 'list', '', [start.prompt])] : [])];
  const theme = !!tool && THEME_PREVIEW_TOOLS.includes(call.name) && call.state !== 'refused' && !call.invalidArguments && !startFailure
    && (call.name !== 'theme_build_change' || args.package !== undefined);
  let path: string | undefined;
  if (tool?.name.startsWith('theme_build_') && result && !result.isError && result.content.startsWith(RESULT_PREFIX)) {
    try {
      path = themeBuildCardPath(JSON.parse(result.content.slice(RESULT_PREFIX.length)));
    } catch {
      // An incomplete or non-JSON historical tool result cannot supply a link.
    }
  }
  return {
    id: call.id, tool: tool || namedLook ? call.name : 'unknown', readOnly, state: call.state, target: targetOf(look, args),
    changes, failed: result ? result.isError : null, theme,
    ...(plan ? { pictureCount: plan.pictures.length, pictureLeft: plan.left, pictureLimited: plan.limited, pictureWaiting: plan.waiting } : {}),
    ...(start ? { pictureCount: 1, pictureLeft: start.left, target: pickText(start.name, look.locale),
      ...(call.state === 'pending' && start.look ? { themeStartLook: start.look } : {}) } : {}),
    ...(start?.buildId ? { themeFlow: true, themeBuildPath: themeBuildPath(start.buildId) } : path ? { themeBuildPath: path } : {}),
    ...(startFailure ? { themeStartFailure: startFailure } : {}),
    ...((call.state === 'refused' || result?.isError) && (tool || namedLook) && (call.state === 'refused' && startFailure || call.invalidArguments ||
      (namedLook ? lookInput : tool!.input).safeParse(resolved?.ok ? resolved.args : call.arguments).success === false)
      ? { argumentRefusal: true } : {}),
  };
}

/** Calls whose theme package the page can preview (the model showing a theme, or offering to save it). */
export const THEME_PREVIEW_TOOLS: readonly string[] = ['preview_theme', 'import_theme_draft', 'theme_build_start', 'theme_build_change'];

/**
 * The theme package of one call in the owner's chat, validated again (owner 2026-11-12): the page
 * renders the same preview as Admin → Themes from it. 404 for anything else: another teacher's chat,
 * a message or call that is not there, a tool without a package, a refused call or a file that is gone.
 */
export function callTheme(ctx: RequestContext, input: { chatId: string; messageId: string; callId: string }) {
  const user = requireUser(ctx);
  const chat = loadChat(ctx, input.chatId);
  const msg = ctx.db.select().from(assistantMessages).where(and(eq(assistantMessages.id, input.messageId), eq(assistantMessages.chatId, chat.id))).get();
  const call = msg?.role === 'assistant' ? (msg.toolCallsJson ?? []).find((c) => c.id === input.callId) : undefined;
  if (!call || !THEME_PREVIEW_TOOLS.includes(call.name) || call.state === 'refused' || (call as ThemeStartCall).themeStartFailure || call.invalidArguments || !assistantToolByName(user.role, call.name)) throw notFound('Theme');
  const resolved = resolveAttachmentArgs(ctx.db, chat.id, call.name, call.arguments);
  const pkg = resolved.ok ? resolved.args.package : undefined;
  if (pkg === undefined || pkg === null) throw notFound('Theme');
  const { report, pkg: valid } = validateThemePackage(typeof pkg === 'string' ? pkg : JSON.stringify(pkg));
  return { report, package: valid as unknown as z.infer<typeof C.assistantCallTheme.output>['package'], removed: !valid && beforeThemePurge(ctx.db, msg!.createdAt) };
}

/**
 * `error_code` of an answer: its failure code, if any, then its note with the thinking level it is about
 * (`OUT_OF_TOKENS EFFORT_REFUSED:max`; D-358).
 */
export const answerCode = (failure: string | null, note: StoredNote | null): string | null => [failure, note].filter(Boolean).join(' ') || null;
/** A note as it is stored: what is said, and about which level. */
export type StoredNote = `${AssistantNote}:${AiEffort}`;

/** Whether this chat already said this about this model: it is said once per chat (D-358). */
export const alreadySaid = (rows: MessageRow[], connectionId: string, model: string, note: StoredNote): boolean =>
  rows.some((r) => r.role === 'assistant' && r.connectionId === connectionId && r.model === model && (r.errorCode ?? '').split(' ').includes(note));

function noteOf(r: MessageRow): { errorCode: string | null; note?: AssistantNote } {
  const parts = (r.errorCode ?? '').split(' ').filter(Boolean);
  const note = ASSISTANT_NOTES.find((n) => parts.some((x) => x.startsWith(`${n}:`)));
  return note ? { errorCode: parts.find((x) => !x.startsWith(`${note}:`)) ?? null, note } : { errorCode: r.errorCode };
}

export function messageViews(p: AssistantPrivacy, look: CardLookup, rows: MessageRow[]): Array<z.infer<typeof C.AssistantMessageView>> {
  const results = new Map(rows.filter((r) => r.role === 'tool' && r.toolCallId).map((r) => [r.toolCallId!, r]));
  return rows
    .filter((r) => r.role !== 'tool')
    .map((r) => ({
      id: r.id,
      role: r.role as 'user' | 'assistant',
      // An answer is Markdown: names never go into a link's address (toBrowserAnswer).
      text: r.role === 'assistant' ? toBrowserAnswer(p, r.content) : toBrowser(p, r.content),
      createdAt: r.createdAt,
      status: r.status,
      ...noteOf(r),
      calls: (r.toolCallsJson ?? []).map((c) => callView(p, look, c, results.get(c.id), r.chatId, r.createdAt)),
    }));
}

// ---------------------------------------------------------------- what the provider gets
/** Tool names every provider accepts back in a chat (OpenAI's and Anthropic's rule; Gemini's is wider). */
const PROVIDER_TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/u;
/**
 * A stored call's name as the provider gets it back: a name it would refuse (empty, a dot or other
 * characters, too long: never one of our tools, so the call was refused as unknown) is sent as
 * `invalid_tool_name`, so one bad call does not make every later request of the chat fail.
 */
export const providerToolName = (name: string): string => (PROVIDER_TOOL_NAME.test(name) ? name : 'invalid_tool_name');

/**
 * The chat as provider messages, from the last summary on: every tool call is followed by its result
 * (a call that never ran, refused or declined or expired, gets a short result that says so).
 * `reasoning` (the running agent's memory, by message id; D-203) is attached to the matching assistant
 * message with tool calls; it is never stored. `thinking` likewise holds whole Anthropic replies (D-358).
 */
export function historyFor(chat: ChatRow, rows: MessageRow[], reasoning?: ReadonlyMap<string, string>, thinking?: ReadonlyMap<string, ThinkingTurn>): ChatMessage[] {
  const out: ChatMessage[] = [];
  const results = new Map(rows.filter((r) => r.role === 'tool' && r.toolCallId).map((r) => [r.toolCallId!, r]));
  for (const r of rows) {
    if (r.seq <= chat.summarySeq) continue;
    if (r.role === 'user') out.push({ role: 'user', content: r.content });
    else if (r.role === 'assistant') {
      const calls = r.toolCallsJson ?? [];
      // An empty reply (cut off or failed before any output) is not sent back: providers refuse an
      // assistant message with neither text nor tool calls (DeepSeek answers HTTP 400).
      if (!r.content.trim() && !calls.length) continue;
      // A call still waiting for the teacher is not sent (the model gets it back once it is answered).
      if (calls.some((c) => c.state === 'pending')) {
        if (r.content.trim()) out.push({ role: 'assistant', content: r.content });
        continue;
      }
      const toolCalls: ToolCall[] = calls.map((c) => ({
        id: c.id,
        ...(c.generatedId ? { generatedId: true as const } : {}),
        name: providerToolName(c.name),
        arguments: c.arguments,
        ...(c.invalidArguments ? { invalidArguments: true as const } : {}),
        ...(c.signature ? { signature: c.signature } : {}),
      }));
      const thought = toolCalls.length ? reasoning?.get(r.id) : undefined;
      const turn = toolCalls.length ? thinking?.get(r.id) : undefined;
      out.push(toolCalls.length ? { role: 'assistant', content: r.content, toolCalls, ...(thought ? { reasoning: thought } : {}), ...(turn ? { thinkingTurn: turn } : {}) } : { role: 'assistant', content: r.content });
      for (const c of calls) {
        const res = results.get(c.id);
        if (res) out.push({ role: 'tool', toolCallId: c.id, name: providerToolName(c.name), content: res.content, ...(res.isError ? { isError: true } : {}) });
        else out.push({ role: 'tool', toolCallId: c.id, name: providerToolName(c.name), content: c.state === 'expired' ? 'Not done: the teacher moved on without answering.' : 'Not done.', isError: true });
      }
    }
  }
  // Leading assistant or tool messages after a summary cut are dropped (providers want a user turn first).
  while (out.length && out[0]!.role !== 'user') out.shift();
  return out;
}

// ---------------------------------------------------------------- writing
/** Appends a message with the chat's next number (inside the caller's transaction). */
export function appendMessage(db: Db, chatId: string, now: number, m: Omit<typeof assistantMessages.$inferInsert, 'id' | 'chatId' | 'seq' | 'createdAt'> & { id?: string }): MessageRow {
  const chat = db.select({ nextSeq: assistantChats.nextSeq }).from(assistantChats).where(eq(assistantChats.id, chatId)).get();
  if (!chat) throw notFound('Chat');
  const row = { ...m, id: m.id ?? newId(), chatId, seq: chat.nextSeq, createdAt: now };
  db.insert(assistantMessages).values(row).run();
  db.update(assistantChats).set({ nextSeq: chat.nextSeq + 1, lastMessageAt: now, updatedAt: now }).where(eq(assistantChats.id, chatId)).run();
  return db.select().from(assistantMessages).where(eq(assistantMessages.id, row.id)).get()!;
}

export function createChat(ctx: RequestContext, choice: { connectionId: string | null; model: string | null }): ChatRow {
  const user = requireUser(ctx);
  const now = ctx.now();
  return tx(ctx.db, () => {
    const n = ctx.db.select({ n: sql<number>`count(*)` }).from(assistantChats).where(eq(assistantChats.ownerUserId, user.id)).get()?.n ?? 0;
    if (n >= ASSISTANT_CHATS_MAX) throw conflict('Too many chats: delete old ones first', { reason: 'ASSISTANT_TOO_MANY_CHATS', max: ASSISTANT_CHATS_MAX });
    const row: ChatRow = { id: newId(), ownerUserId: user.id, title: '', titleSet: false, connectionId: choice.connectionId, model: choice.model, summary: null, summarySeq: 0, nextSeq: 1, createdAt: now, updatedAt: now, lastMessageAt: now, archivedAt: null };
    ctx.db.insert(assistantChats).values(row).run();
    return row;
  });
}

export function updateChat(ctx: RequestContext, chat: ChatRow, patch: { title?: string; archived?: boolean; connectionId?: string | null; model?: string | null }, toProvider: (s: string) => string): ChatRow {
  const now = ctx.now();
  const set: Partial<ChatRow> = {};
  // A title the teacher types is stored like a message (as it would be sent), so erasure and pseudonyms treat it the same.
  if (patch.title !== undefined) {
    set.title = toProvider(patch.title);
    set.titleSet = true;
  }
  if (patch.archived !== undefined) set.archivedAt = patch.archived ? (chat.archivedAt ?? now) : null;
  if (patch.connectionId !== undefined) set.connectionId = patch.connectionId;
  if (patch.model !== undefined) set.model = patch.model;
  if (!Object.keys(set).length) return chat;
  ctx.db
    .update(assistantChats)
    .set({ ...set, updatedAt: now })
    .where(eq(assistantChats.id, chat.id))
    .run();
  return { ...chat, ...set, updatedAt: now };
}

export function deleteChat(ctx: RequestContext, chat: ChatRow) {
  // Messages go with it (cascade). Only a count is audited, never the content.
  tx(ctx.db, () => {
    const n = ctx.db.select({ n: sql<number>`count(*)` }).from(assistantMessages).where(eq(assistantMessages.chatId, chat.id)).get()?.n ?? 0;
    ctx.db.delete(assistantMessages).where(eq(assistantMessages.chatId, chat.id)).run();
    ctx.db.delete(assistantChats).where(eq(assistantChats.id, chat.id)).run();
    audit(ctx.db, ctx.actor, { action: 'assistant_chat.delete', entity: 'assistant_chat', entityId: chat.id, after: { messages: n } }, ctx.now());
  });
}

/** The teacher's chats, newest first; `q` searches titles and messages as the teacher sees them (with names). */
export function listChats(ctx: RequestContext, p: AssistantPrivacy, q: string | undefined, archived: boolean): Array<z.infer<typeof C.AssistantChatSummary>> {
  const user = requireUser(ctx);
  const rows = ctx.db
    .select()
    .from(assistantChats)
    .where(and(eq(assistantChats.ownerUserId, user.id), archived ? isNotNull(assistantChats.archivedAt) : isNull(assistantChats.archivedAt)))
    .orderBy(desc(assistantChats.lastMessageAt))
    .all();
  const needle = q?.trim() ? foldSameLength(q.trim().normalize('NFC')) : null;
  if (!needle) return rows.map((r) => summaryOf(p, r));
  return rows
    .filter((r) => {
      if (foldSameLength(toBrowser(p, r.title)).includes(needle)) return true;
      return ctx.db
        .select({ content: assistantMessages.content })
        .from(assistantMessages)
        .where(and(eq(assistantMessages.chatId, r.id), sql`${assistantMessages.role} in ('user','assistant')`))
        .all()
        .some((m) => foldSameLength(toBrowser(p, m.content)).includes(needle));
    })
    .map((r) => summaryOf(p, r));
}

/** The teacher's own data export of their chats (as they see them, with names). A GET without side effects: their own data, not audited. */
export function exportChats(ctx: RequestContext, p: AssistantPrivacy) {
  const user = requireUser(ctx);
  const look = new CardLookup(ctx.db, user, p);
  const chats = ctx.db.select().from(assistantChats).where(eq(assistantChats.ownerUserId, user.id)).orderBy(asc(assistantChats.createdAt)).all();
  const out = {
    format: 'class-compass-assistant-chats',
    version: 1,
    exportedAt: new Date(ctx.now()).toISOString(),
    account: user.displayName,
    chats: chats.map((c) => ({
      title: toBrowser(p, c.title),
      createdAt: new Date(c.createdAt).toISOString(),
      lastMessageAt: new Date(c.lastMessageAt).toISOString(),
      archived: c.archivedAt !== null,
      model: c.model,
      messages: messageViews(p, look, messagesOf(ctx.db, c.id)).map((m) => ({
        role: m.role,
        at: new Date(m.createdAt).toISOString(),
        text: m.text,
        status: m.status,
        actions: m.calls.map((x) => ({ tool: x.tool, state: x.state, about: x.target, changes: x.changes,
          ...(x.tool === LOOK_AT_THEME_PICTURES ? { label: translate(user.locale, 'assistantChat.tool.look_at_theme_pictures') } : {}),
        })),
      })),
    })),
  };
  return out;
}

// ---------------------------------------------------------------- erasure (D-109)

/**
 * Erasing a student: their name (full or a part, any case) and their pseudonyms in the teachers'
 * assistant families become `[name]` in every stored chat title, summary, message and tool call. Called
 * inside the erasure transaction, before the student row and their pseudonyms are deleted.
 */
export function scrubStudentFromChats(db: Db, student: { id: string; fullName: string; givenNames: string | null; familyName: string | null; studentNumber: string | null }): number {
  const scrubber = new NameScrubber([student], 'erasure');
  const pseudonyms = assistantPseudonymsOf(db, student.id);
  const byUser = new Map<string, RegExp>();
  for (const ps of pseudonyms) byUser.set(ps.userId, new RegExp(`\\b(?:Student ${ps.number}|student-${ps.number})\\b`, 'gu'));
  const scrubFor = (userId: string) => (s: string) => {
    const re = byUser.get(userId);
    const t = scrubber.scrub(s, () => null).replaceAll(student.id, '[name]');
    return re ? t.replace(re, '[name]') : t;
  };
  const deep = (f: (s: string) => string, v: unknown, scrubKeys = false): unknown => {
    if (typeof v === 'string') return f(v);
    if (Array.isArray(v)) return v.map((x) => deep(f, x, scrubKeys));
    if (isRecord(v)) {
      if (!scrubKeys) return Object.fromEntries(Object.entries(v).map(([key, value]) => [key, deep(f, value)]));
      const used = new Set(Object.keys(v).filter((key) => f(key) === key));
      return Object.fromEntries(Object.entries(v).map(([key, value]) => {
        const clean = f(key);
        let output = clean;
        // Two names (or a pre-existing placeholder) can share a redaction. Keep both values.
        if (clean !== key) for (let n = 2; used.has(output); n++) output = `${clean} (${n})`;
        used.add(output);
        return [output, deep(f, value, true)];
      }));
    }
    return v;
  };
  // Only chats that could mention the student: names, number, id or a pseudonym.
  const { full, parts, number } = studentScrubKeys(student);
  const keys = [full, ...parts, number].filter(Boolean);
  let changed = 0;
  for (const chat of db.select().from(assistantChats).all()) {
    const f = scrubFor(chat.ownerUserId);
    const pseudo = byUser.get(chat.ownerUserId);
    const might = (s: string | null) => {
      if (!s) return false;
      const folded = foldSameLength(s.normalize('NFC').replace(/\s+/gu, ' '));
      return keys.some((x) => folded.includes(x)) || s.includes(student.id) || !!pseudo && s.search(pseudo) >= 0;
    };
    const mightDeep = (value: unknown): boolean => typeof value === 'string'
      ? might(value)
      : Array.isArray(value) ? value.some(mightDeep) : isRecord(value) && Object.entries(value).some(([key, item]) => might(key) || mightDeep(item));
    if (might(chat.title) || might(chat.summary)) {
      db.update(assistantChats)
        .set({ title: f(chat.title), summary: chat.summary === null ? null : f(chat.summary) })
        .where(eq(assistantChats.id, chat.id))
        .run();
      changed += 1;
    }
    for (const m of messagesOf(db, chat.id)) {
      if (!might(m.content) && !mightDeep(m.toolCallsJson) && !might(m.attachmentJson?.text ?? null)) continue;
      db.update(assistantMessages)
        .set({
          content: f(m.content),
          toolCallsJson: m.toolCallsJson?.map(({ arguments: args, ...call }) => ({
            ...deep(f, call) as Omit<AssistantToolCallJson, 'arguments'>,
            arguments: deep(f, args, true) as typeof args,
          })) ?? null,
          attachmentJson: m.attachmentJson ? { ...m.attachmentJson, text: f(m.attachmentJson.text) } : null,
        })
        .where(eq(assistantMessages.id, m.id))
        .run();
      changed += 1;
    }
  }
  return changed;
}


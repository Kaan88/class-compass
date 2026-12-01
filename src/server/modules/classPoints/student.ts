/**
 * Class Points on the student page (S38d, D-221, D-223): the section "My points", choosing a character at home
 * and marking celebrated rewards as seen. Everything starts from the student of the link session and
 * `studentScope`; the section holds only that child's own positive things (D-220): the total, the ladder, rewards
 * reached (never one taken away or the teacher's reason), privileges and the character. No minus point, no
 * history, no other child, no rank. This file reads no table itself (the owners are `ledger.ts`, `steps.ts` and
 * `characters.ts`).
 */
import type { StudentClassPointsSection, StudentPointsClass } from '../../../shared/contracts/classPointsStudent.ts';
import { tx } from '../../db/client.ts';
import { requireStudent, type RequestContext } from '../../lib/context.ts';
import type { StudentPageInput } from '../manifest.ts';
import { studentScope } from '../links/scope.ts';
import { studentPageViews } from '../links/studentPageSettings.ts';
import { isModuleEnabled } from '../school/modules.ts';
import { choicesClosed, studentCharacterState } from './characters.ts';
import { totalsOf } from './ledger.ts';
import { MODULE } from './access.ts';
import { markRewardsSeen, studentRewards } from './steps.ts';

export function studentPointsSection(ctx: RequestContext, input: StudentPageInput): StudentClassPointsSection | null {
  const { studentId, context, cls } = input;
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return null;
  const total = totalsOf(ctx.db, context.id, [studentId]).get(studentId) ?? 0;
  const character = studentCharacterState(ctx, context, cls, studentId);
  const rewards = studentRewards(ctx.db, context.id, studentId, total);
  // The records of a class that can no longer be written stay readable, but nothing in them is new: no celebration is offered and nothing is marked seen (S38d review).
  return { contextId: context.id, className: cls.name, others: [], total, canChoose: character.canChoose, character: character.current, options: character.options, ...rewards, fresh: character.canChoose ? rewards.fresh : [] };
}

/** A child in two classes of one subject: the later class's section is listed beside the first one, never added to it. */
export function mergeStudentPoints(first: StudentClassPointsSection, other: StudentClassPointsSection): StudentClassPointsSection {
  const { others: _others, ...own } = other;
  return { ...first, others: [...first.others, own satisfies StudentPointsClass] };
}

/** Marks rewards seen only where the page offers a celebration at all: the same predicate as `fresh` above (a class or year still writable and a teacher still active, `choicesClosed`; third pass 2026-11-30). */
export function markSeen(ctx: RequestContext, reachedIds: readonly string[]) {
  const { studentId } = requireStudent(ctx);
  if (!reachedIds.length) return { ok: true as const };
  const scope = studentScope(ctx, studentId);
  // A subject whose My points tile is off shows no reward, so nothing of it is marked seen (S47, D-262).
  const views = studentPageViews(ctx, scope);
  const contextIds = scope.contexts
    .filter((c) => views.get(c.subject.id)?.view.tiles.includes('points') && isModuleEnabled(ctx.db, c.context.id, MODULE) && !choicesClosed(ctx.db, c.context, c.cls))
    .map((c) => c.context.id);
  tx(ctx.db, () => markRewardsSeen(ctx.db, studentId, contextIds, reachedIds, ctx.now()));
  return { ok: true as const };
}

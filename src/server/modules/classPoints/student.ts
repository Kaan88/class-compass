/**
 * Class Points on the student page (S38d, D-221, D-223): the section "My points", choosing a character at home
 * and marking celebrated rewards as seen. Everything starts from the student of the link session and
 * `studentScope`; the section holds only that child's own positive things (D-220): the total, the ladder, rewards
 * reached (never one taken away or the teacher's reason), privileges and the character. No minus point, no
 * history, no other child, no rank. This file reads no table itself (the owners are `ledger.ts`, `steps.ts` and
 * `characters.ts`).
 */
import type { StudentClassPointsSection } from '../../../shared/contracts/classPointsStudent.ts';
import { tx } from '../../db/client.ts';
import { requireStudent, type RequestContext } from '../../lib/context.ts';
import type { StudentPageInput } from '../manifest.ts';
import { studentScope } from '../links/scope.ts';
import { isModuleEnabled } from '../school/modules.ts';
import { studentCharacterState } from './characters.ts';
import { totalsOf } from './ledger.ts';
import { markRewardsSeen, studentRewards } from './steps.ts';

const MODULE = 'classPoints';

export function studentPointsSection(ctx: RequestContext, input: StudentPageInput): StudentClassPointsSection | null {
  const { studentId, context, cls } = input;
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return null;
  const total = totalsOf(ctx.db, context.id, [studentId]).get(studentId) ?? 0;
  const character = studentCharacterState(ctx, context, cls, studentId);
  return { contextId: context.id, total, canChoose: character.canChoose, character: character.current, options: character.options, ...studentRewards(ctx.db, context.id, studentId, total) };
}

export function markSeen(ctx: RequestContext, reachedIds: readonly string[]) {
  const { studentId } = requireStudent(ctx);
  if (!reachedIds.length) return { ok: true as const };
  const contextIds = studentScope(ctx, studentId).contexts.filter((c) => isModuleEnabled(ctx.db, c.context.id, MODULE)).map((c) => c.context.id);
  tx(ctx.db, () => markRewardsSeen(ctx.db, studentId, contextIds, reachedIds, ctx.now()));
  return { ok: true as const };
}

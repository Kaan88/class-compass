/** Class Points: the module key and the ownership checks every write of the module starts with (S38a/S38b). */
import { actorUserId, requireUser, type RequestContext } from '../../lib/context.ts';
import { assertModuleEnabled } from '../school/modules.ts';
import { assertClassWritable, assertOwnsContext, getClass, type ClassRow, type ContextRow } from '../school/policy.ts';

export const MODULE = 'classPoints';

/** The account behind the actor (an AI tool acts as `mcp` for an account, so never read `ctx.user` directly). */
export const userId = (ctx: RequestContext): string => actorUserId(ctx.actor) ?? requireUser(ctx).id;

/** The teacher's own class+subject, in a class that can still be written, with the module on. */
export function writableContext(ctx: RequestContext, contextId: string): { context: ContextRow; cls: ClassRow } {
  const context = assertOwnsContext(ctx, contextId);
  const cls = getClass(ctx.db, context.classId);
  assertClassWritable(ctx.db, cls);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  return { context, cls };
}

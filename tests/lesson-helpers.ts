/** Command helpers for lesson-scoped tests (S5+). Fictional data only. */
import { expect } from 'vitest';
import { v7 } from 'uuid';
import type { Client } from './helpers.ts';
import { ok } from './school-fixture.ts';

export type CmdResult = { opId: string; ok: boolean; replayed: boolean; result?: any; error?: { code: string; reason?: string } };

/**
 * Sends one command. A `classPoints.give` without a `ruleValue` key gets the rule's current value, like the app's client (the
 * server refuses a give that cannot say what the teacher saw, D-219 third pass); pass `ruleValue: undefined` to send it unversioned.
 */
export async function cmd(c: Client, type: string, payload: Record<string, unknown>, meta: { opId?: string } = {}): Promise<CmdResult> {
  const opId = meta.opId ?? v7();
  if (type === 'classPoints.give' && !('ruleValue' in payload)) {
    const r = await c.get(`/api/classroom/contexts/${payload.contextId}/class-points?lessonId=${payload.lessonId}`);
    const value = (r.body?.pointRules as Array<{ id: string; value: number }> | undefined)?.find((x) => x.id === payload.ruleId)?.value;
    if (value !== undefined) payload = { ...payload, ruleValue: value };
  }
  const r = await ok(c.post('/api/commands', { commands: [{ opId, type, payload, contextId: payload.contextId, ...(payload.lessonId ? { lessonId: payload.lessonId } : {}) }] }));
  return r.results[0] as CmdResult;
}

export async function startLesson(c: Client, contextId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await cmd(c, 'lesson.start', { contextId, ...extra });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.result.lessonId as string;
}

export async function endLesson(c: Client, contextId: string, lessonId: string, steps: Record<string, unknown> = {}) {
  const r = await cmd(c, 'lesson.end', { contextId, lessonId, steps });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.result;
}

export const lessonState = (c: Client, contextId: string) => ok(c.get(`/api/classroom/contexts/${contextId}/lesson`));

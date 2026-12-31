/**
 * Command outbox (UX-10, UX-11, CNT-5, ENG-3 "duplicate submissions", "offline/abort-after-commit").
 * Runs the real Dexie code on fake-indexeddb against a fake server that deduplicates by opId exactly
 * like /api/commands does.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommandEnvelope, CommandResult } from '../../src/shared/contracts/commands.ts';
import { en as enMain } from '../../src/shared/i18n/en.ts';
import { tr as trMain } from '../../src/shared/i18n/tr.ts';
import { lessonInvalidation } from '../../src/client/modules/lessons/lessonClient.ts';
import { backoffDelay,classifyFailure, createOutbox, isRetryable, needsUnlock, saveStateOf, type Outbox, type OutboxOptions } from '../../src/client/lib/outbox.ts';

/** Fake /api/commands: idempotent by opId, records what was applied. */
class FakeServer {
  /** The account whose session cookie the browser currently sends. */
  actor = 'teacher-a';
  appliedBy: string[] = [];
  applied: CommandEnvelope[] = [];
  requests: string[][] = [];
  log = new Map<string, CommandResult & { actor: string }>();
  /** Throw after committing (response lost) for the next N requests. */
  loseResponses = 0;
  /** Fail before committing for the next N requests. */
  failBefore = 0;
  failStatus: number | undefined = undefined;
  reject = new Set<string>(); // command types the server refuses
  send = async (cmds: CommandEnvelope[], asUser?: string): Promise<CommandResult[]> => {
    this.requests.push(cmds.map((c) => c.opId));
    if (asUser !== undefined && asUser !== this.actor) {
      throw Object.assign(new Error('wrong account'), { status: 409, code: 'CONFLICT', details: { reason: 'WRONG_ACCOUNT' } });
    }
    if (this.failBefore > 0) {
      this.failBefore--;
      throw Object.assign(new Error('network down'), this.failStatus ? { status: this.failStatus } : {});
    }
    const results = cmds.map((c) => {
      const prev = this.log.get(c.opId);
      if (prev && prev.actor !== this.actor) {
        // Same as src/server/lib/commands.ts: an opId replayed by another account is a conflict.
        return { opId: c.opId, ok: false, replayed: true, error: { code: 'CONFLICT', message: 'Operation id reused with different content', reason: 'OP_ID_REUSED' } };
      }
      if (prev) return { opId: prev.opId, ok: prev.ok, result: prev.result, error: prev.error, replayed: true };
      const r: CommandResult = this.reject.has(c.type)
        ? { opId: c.opId, ok: false, replayed: false, error: { code: 'CONFLICT', message: 'refused' } }
        : { opId: c.opId, ok: true, replayed: false, result: { n: this.applied.length + 1 } };
      if (r.ok) {
        this.applied.push(c);
        this.appliedBy.push(this.actor);
      }
      this.log.set(c.opId, { ...r, actor: this.actor });
      return r;
    });
    if (this.loseResponses > 0) {
      this.loseResponses--;
      throw new TypeError('Failed to fetch'); // committed, but the client never hears back
    }
    return results;
  };
}

/** Manual timers so backoff is deterministic. */
class ManualTimers {
  queue: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  schedule = (fn: () => void, ms: number) => {
    const t = { fn, ms, cancelled: false };
    this.queue.push(t);
    return { cancel: () => (t.cancelled = true) };
  };
  async fireAll() {
    const due = this.queue.filter((t) => !t.cancelled);
    this.queue = [];
    for (const t of due) t.fn();
    await new Promise((r) => setTimeout(r, 0));
  }
  get delays() {
    return this.queue.filter((t) => !t.cancelled).map((t) => t.ms);
  }
}

let n = 0;
const boxes: Outbox[] = [];
function make(server: FakeServer, extra: Partial<OutboxOptions> & { dbName?: string } = {}) {
  const box = createOutbox({ dbName: extra.dbName ?? `test-outbox-${++n}`, send: server.send, events: null, owner: 'teacher-a', ...extra });
  boxes.push(box);
  return box;
}
afterEach(() => {
  while (boxes.length) boxes.pop()!.close();
});

describe('command outbox', () => {
  it('lets a second tab finish following an accepted End Lesson, with an account-scoped receipt only (B6)', async () => {
    let online = false;
    const server = new FakeServer();
    const dbName = `test-outbox-${++n}`;
    const tabChannel = (name: string) => new BroadcastChannel(name);
    const receiving = make(server, { dbName, tabChannel, isOnline: () => false });
    const otherAccount = make(server, { dbName, tabChannel, owner: 'teacher-b', isOnline: () => false });
    const sender = make(server, { dbName, tabChannel, isOnline: () => online, send: async (commands, asUser) =>
      (await server.send(commands, asUser)).map((r) => ({ ...r, result: { notApplied: ['lessonGoal'], reflection: { note: 'Private draft' } } })) });
    const success = vi.fn();
    const hidden = vi.fn();
    receiving.onSuccess(success);
    otherAccount.onSuccess(hidden);
    for (const box of [receiving, sender, otherAccount]) await box.start();
    const opId = await receiving.enqueue('lesson.end', { steps: { reflection: { note: 'Private draft' } } }, { contextId: 'context', lessonId: 'lesson' });
    online = true;
    await sender.flush();
    await vi.waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ opId, type: 'lesson.end', lessonId: 'lesson', payload: null }),
      { opId, ok: true, replayed: false, result: { notApplied: ['lessonGoal'] } },
    ));
    expect(hidden).not.toHaveBeenCalled();
    expect(server.applied).toHaveLength(1);
    await vi.waitFor(() => expect(receiving.getStatus().pending).toBe(0));
  });
  it('persists before sending, sends in enqueue order and empties the queue (UX-11)', async () => {
    const server = new FakeServer();
    let persistedBeforeSend = false;
    const ref: { box?: Outbox } = {};
    const send = async (cmds: CommandEnvelope[]) => {
      persistedBeforeSend = (await ref.box!.all()).some((o) => o.opId === cmds[0]!.opId);
      return server.send(cmds);
    };
    const box = (ref.box = make(server, { send }));
    await box.start();
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await box.enqueue('counter.add', { i }, { lessonId: 'L1', contextId: 'C1' }));
    await box.flush();
    expect(persistedBeforeSend).toBe(true);
    expect(server.applied.map((c) => (c.payload as { i: number }).i)).toEqual([0, 1, 2, 3, 4]);
    expect(server.applied[0]).toMatchObject({ lessonId: 'L1', contextId: 'C1', type: 'counter.add' });
    expect(await box.all()).toEqual([]);
    expect(saveStateOf(box.getStatus())).toEqual({ kind: 'saved' });
    // opIds are UUIDv7 (time-ordered)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('never duplicates an action when the response is lost after the server committed (CNT-5)', async () => {
    const server = new FakeServer();
    const timers = new ManualTimers();
    const box = make(server, { schedule: timers.schedule });
    await box.start();
    server.loseResponses = 1;
    const opId = await box.enqueue('counter.add', { student: 's1' });
    await box.flush();
    // Committed once on the server, but the client did not hear back → still queued with the SAME opId.
    expect(server.applied).toHaveLength(1);
    expect((await box.all()).map((o) => o.opId)).toEqual([opId]);
    expect(saveStateOf(box.getStatus()).kind).toBe('offline');
    await timers.fireAll();
    await box.flush();
    expect(server.requests.map((r) => r[0])).toEqual([opId, opId]); // retried with the same id
    expect(server.applied).toHaveLength(1); // …and applied exactly once (replayed)
    expect(await box.all()).toEqual([]);
  });

  it('counts a command as pending from the moment it is queued, before the IndexedDB write (no "empty queue" gap)', async () => {
    const server = new FakeServer();
    const box = make(server);
    await box.start();
    const seen: number[] = [];
    box.subscribe(() => seen.push(box.getStatus().pending));
    const queued = box.enqueue('counter.tap', { i: 1 });
    expect(box.getStatus().pending).toBe(1);
    await queued;
    await box.flush();
    expect(server.applied).toHaveLength(1);
    expect(box.getStatus().pending).toBe(0);
    // It went 1 → 0 once: never 0 while it was still waiting to be written or sent.
    const firstZero = seen.indexOf(0);
    expect(firstZero).toBeGreaterThan(0);
    expect(seen.slice(0, firstZero).every((p) => p === 1)).toBe(true);
    expect(seen.slice(firstZero).every((p) => p === 0)).toBe(true);
  });

  it('single-flight: concurrent flushes and double taps do not send a command twice', async () => {
    const server = new FakeServer();
    const box = make(server);
    await box.start();
    await Promise.all([box.enqueue('a', 1), box.enqueue('b', 2)]);
    await Promise.all([box.flush(), box.flush(), box.flush()]);
    const sent = server.requests.flat();
    expect(new Set(sent).size).toBe(sent.length);
    expect(server.applied.map((c) => c.type)).toEqual(['a', 'b']);
  });

  it('queues while offline and sends in order when the connection returns', async () => {
    const server = new FakeServer();
    let online = false;
    const events = new EventTarget();
    const box = make(server, { isOnline: () => online, events });
    await box.start();
    await box.enqueue('first', 1);
    await box.enqueue('second', 2);
    await box.flush();
    expect(server.requests).toEqual([]);
    expect(saveStateOf(box.getStatus())).toEqual({ kind: 'offline', count: 2 });
    online = true;
    events.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 10));
    await box.flush();
    expect(server.applied.map((c) => c.type)).toEqual(['first', 'second']);
    expect(box.getStatus().pending).toBe(0);
  });

  it('survives a reload: a new outbox on the same database resumes the queue', async () => {
    const server = new FakeServer();
    const dbName = `reload-${++n}`;
    const first = make(server, { dbName, isOnline: () => false });
    await first.start();
    const a = await first.enqueue('one', 1);
    const b = await first.enqueue('two', 2);
    first.close(); // page closed before anything was sent
    expect(server.requests).toEqual([]);

    const second = make(server, { dbName });
    await second.start();
    await second.flush();
    expect(server.applied.map((c) => c.opId)).toEqual([a, b]);
    expect(await second.all()).toEqual([]);
  });

  it('backs off exponentially on transient failures and keeps order', async () => {
    const server = new FakeServer();
    const timers = new ManualTimers();
    const box = make(server, { schedule: timers.schedule, baseDelayMs: 1000, maxDelayMs: 8000 });
    await box.start();
    server.failBefore = 4;
    server.failStatus = 503;
    await box.enqueue('x', 1);
    await box.enqueue('y', 2);
    await box.flush();
    const delays: number[] = [];
    for (let i = 0; i < 4; i++) {
      delays.push(...timers.delays);
      await timers.fireAll();
      await box.flush();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000]);
    expect(server.applied.map((c) => c.type)).toEqual(['x', 'y']);
    expect(box.getStatus().failures).toBe(0);
    expect(backoffDelay(10, 1000, 30000)).toBe(30000);
  });

  it('moves server-rejected commands to the needs-attention list; Retry uses a new opId, Dismiss removes', async () => {
    const server = new FakeServer();
    server.reject.add('bad');
    const box = make(server);
    await box.start();
    await box.enqueue('good', 1);
    const badId = await box.enqueue('bad', 2);
    await box.enqueue('good', 3);
    await box.flush();
    expect(server.applied.map((c) => c.payload)).toEqual([1, 3]); // the rejection does not block later commands
    const st = box.getStatus();
    expect(st.rejected.map((o) => o.opId)).toEqual([badId]);
    expect(st.rejected[0]!.error).toEqual({ code: 'CONFLICT', message: 'refused' });
    expect(saveStateOf(st)).toEqual({ kind: 'error', count: 1 });

    server.reject.clear();
    await box.retry(badId);
    await box.flush();
    expect(server.applied.map((c) => c.payload)).toEqual([1, 3, 2]);
    expect(server.applied[2]!.opId).not.toBe(badId);
    expect(box.getStatus().rejected).toEqual([]);

    server.reject.add('bad');
    const again = await box.enqueue('bad', 4);
    await box.flush();
    await box.dismiss(again);
    expect(box.getStatus().rejected).toEqual([]);
    expect(await box.all()).toEqual([]);
  });

  it('pauses on 401 until resumed after signing in again', async () => {
    const server = new FakeServer();
    const box = make(server);
    await box.start();
    server.failBefore = 1;
    server.failStatus = 401;
    await box.enqueue('x', 1);
    await box.flush();
    expect(box.getStatus().authPaused).toBe(true);
    expect(saveStateOf(box.getStatus()).kind).toBe('offline');
    await box.resume();
    expect(server.applied).toHaveLength(1);
  });

  it('runs success listeners for fresh and replayed results (query invalidation hook)', async () => {
    const server = new FakeServer();
    const timers = new ManualTimers();
    const box = make(server, { schedule: timers.schedule });
    const seen: Array<[string, boolean]> = [];
    box.onSuccess((op, r) => seen.push([op.type, r.replayed]));
    await box.start();
    await box.enqueue('fresh', 1);
    await box.flush();
    server.loseResponses = 1;
    await box.enqueue('lost', 2);
    await box.flush();
    await timers.fireAll();
    await box.flush();
    expect(seen).toEqual([
      ['fresh', false],
      ['lost', true],
    ]);
  });

  it("never sends one teacher's queued commands under another teacher's session (ACC-9, UX-11)", async () => {
    const server = new FakeServer();
    const dbName = `shared-pc-${++n}`;
    let online = false;
    const box = make(server, { dbName, isOnline: () => online });
    await box.start();
    const a1 = await box.enqueue('counter.add', { s: 1 });
    const a2 = await box.enqueue('counter.add', { s: 2 });
    // Teacher A signs out with commands still queued (offline); teacher B signs in on the same PC.
    await box.setOwner(null);
    await expect(box.enqueue('x', 0)).rejects.toThrow(/no signed-in account/);
    server.actor = 'teacher-b';
    online = true;
    await box.resume('teacher-b');
    const b1 = await box.enqueue('counter.add', { s: 3 });
    await box.flush();
    expect(server.applied.map((c) => c.opId)).toEqual([b1]); // only B's own command
    expect(server.appliedBy).toEqual(['teacher-b']);
    // A's commands are neither counted nor shown to B, and B cannot dismiss them.
    expect(box.getStatus()).toMatchObject({ pending: 0, rejected: [], otherAccounts: 2 });
    await box.dismiss(a1);
    expect((await box.all()).map((o) => o.opId)).toEqual([a1, a2]);
    // A reload while B is signed in does not send them either.
    box.close();
    const reloaded = make(server, { dbName, owner: 'teacher-b' });
    await reloaded.start();
    await reloaded.flush();
    expect(server.applied).toHaveLength(1);
    // Teacher A signs in again: their commands go out, in order, as A.
    server.actor = 'teacher-a';
    await reloaded.resume('teacher-a');
    await reloaded.flush();
    expect(server.applied.map((c) => c.opId)).toEqual([b1, a1, a2]);
    expect(server.appliedBy).toEqual(['teacher-b', 'teacher-a', 'teacher-a']);
    expect(await reloaded.all()).toEqual([]);
  });

  it('pauses instead of sending when the browser session belongs to another account (WRONG_ACCOUNT)', async () => {
    const server = new FakeServer();
    const box = make(server);
    await box.start();
    server.actor = 'teacher-b'; // e.g. B signed in from another tab; this tab still thinks it is A
    await box.enqueue('counter.add', 1);
    await box.flush();
    expect(server.applied).toEqual([]);
    expect(box.getStatus()).toMatchObject({ authPaused: true, pending: 1, rejected: [] }); // parked, not rejected
    await box.setOwner('teacher-b'); // `me` refetched: the owner switches; A's command stays parked
    await box.flush();
    expect(server.applied).toEqual([]);
    expect(box.getStatus()).toMatchObject({ authPaused: false, pending: 0, otherAccounts: 1 });
  });

  it('offers no Retry for an opId conflict, so a possibly committed action is never applied twice', async () => {
    const server = new FakeServer();
    const timers = new ManualTimers();
    // What the guard protects against: the server committed A's command but the response was lost,
    // and the same opId is later replayed under B's session (a client without `asUser`).
    const box = make(server, { schedule: timers.schedule, send: (cmds) => server.send(cmds) });
    await box.start();
    server.loseResponses = 1;
    const opId = await box.enqueue('counter.add', 1);
    await box.flush();
    expect(server.applied).toHaveLength(1);
    server.actor = 'teacher-b';
    await timers.fireAll();
    await box.flush();
    const [rejected] = box.getStatus().rejected;
    expect(rejected).toMatchObject({ opId, error: { code: 'CONFLICT', reason: 'OP_ID_REUSED' } });
    expect(isRetryable(rejected!)).toBe(false);
    await box.retry(opId);
    await box.flush();
    expect(server.applied).toHaveLength(1); // not applied a second time
    expect((await box.all()).map((o) => o.state)).toEqual(['rejected']);
    await box.dismiss(opId);
    expect(await box.all()).toEqual([]);
  });

  it('Class Points: an Undo that came too late and a give whose rule changed are dismiss-only, with EN and TR words that name the teacher area (Astra review 2026-11-30)', () => {
    const op = (type: string, reason: string) => ({ opId: 'op-1', type, payload: {}, state: 'rejected', error: { code: 'CONFLICT', message: 'x', reason } }) as unknown as Parameters<typeof isRetryable>[0];
    expect(isRetryable(op('classPoints.undo', 'POINTS_UNDO_PASSED'))).toBe(false);
    expect(isRetryable(op('classPoints.give', 'RULE_CHANGED'))).toBe(false);
    // A give queued before the value was sent (third pass 2026-11-30, H5): dismiss-only too, with its calm words.
    expect(isRetryable(op('classPoints.give', 'RULE_NOT_CONFIRMED'))).toBe(false);
    // A give refused for another reason (a rule removed) can still be sent again.
    expect(isRetryable(op('classPoints.give', 'TOO_MANY_GIVES'))).toBe(true);
    for (const key of ['error.POINTS_UNDO_PASSED', 'error.RULE_CHANGED', 'error.RULE_NOT_CONFIRMED'] as const) {
      expect(enMain[key]).toBeTruthy();
      expect(trMain[key]).toBeTruthy();
      expect(trMain[key]).not.toBe(enMain[key]);
    }
    expect(enMain['error.POINTS_UNDO_PASSED']).toContain('teacher area');
  });

  it('review of the audit fixes (point 7): a lesson start refused as START_STALE is dismiss-only, with its own EN/TR explanation', () => {
    const op = (reason: string) => ({ opId: 'op-1', type: 'lesson.start', payload: {}, state: 'rejected', error: { code: 'CONFLICT', message: 'x', reason } }) as unknown as Parameters<typeof isRetryable>[0];
    expect(isRetryable(op('START_STALE'))).toBe(false);
    expect(isRetryable(op('OP_ID_REUSED'))).toBe(false);
    expect(isRetryable(op('UNKNOWN_COMMAND'))).toBe(false);
    // Another refusal can still be retried.
    expect(isRetryable(op('CLASS_ARCHIVED'))).toBe(true);
    expect(enMain['error.START_STALE']).toBeTruthy();
    expect(trMain['error.START_STALE']).toBeTruthy();
    expect(trMain['error.START_STALE']).not.toBe(enMain['error.START_STALE']);
  });

  it('an accepted lesson end drops the earlier refused one of the same lesson, and only that (D-356)', async () => {
    const server = new FakeServer();
    const box = make(server, { settles: (op) => op.type === 'lesson.end' });
    await box.start();
    server.reject.add('lesson.end').add('counter.add');
    await box.enqueue('lesson.end', { n: 1 }, { lessonId: 'L1', contextId: 'C1' });
    const other = await box.enqueue('lesson.end', { n: 2 }, { lessonId: 'L2', contextId: 'C2' });
    const counter = await box.enqueue('counter.add', 1, { lessonId: 'L1', contextId: 'C1' });
    await box.flush();
    expect(box.getStatus().rejected).toHaveLength(3);
    server.reject.clear();
    await box.enqueue('lesson.end', { n: 3 }, { lessonId: 'L1', contextId: 'C1' });
    await box.flush();
    expect(box.getStatus().rejected.map((o) => o.opId)).toEqual([other, counter]);
  });

  describe('several refused ends of one lesson: only the newest stays, by the order they were made (D-356)', () => {
    /** As the lessons module declares it: an end that leaves a step for later (null) does not answer the lesson. */
    const settles = (op: { type: string; payload: unknown }) => op.type === 'lesson.end' && !Object.values((op.payload as { steps: Record<string, unknown> }).steps).includes(null);
    const end = (box: Outbox, note: string | null, lessonId = 'L1') => box.enqueue('lesson.end', { steps: { reflection: note === null ? null : { note } } }, { lessonId, contextId: 'C1' });
    const notes = (box: Outbox) => box.getStatus().rejected.map((o) => (o.payload as { steps: { reflection: { note: string } | null } }).steps.reflection?.note ?? null);
    const locked = () => {
      const server = new FakeServer();
      server.reject.add('lesson.end');
      return server;
    };

    it('a corrected save replaces the refused one, and Try again sends the corrected text', async () => {
      const server = locked();
      const box = make(server, { settles });
      await box.start();
      await end(box, 'old');
      await box.flush();
      await end(box, 'corrected');
      await box.flush();
      expect(notes(box)).toEqual(['corrected']);
      server.reject.clear();
      await box.retry(box.getStatus().rejected[0]!.opId);
      await box.flush();
      expect(server.applied.map((c) => (c.payload as any).steps.reflection.note)).toEqual(['corrected']);
      expect(await box.all()).toEqual([]);
    });

    it('the same after a reload between the two, and after a retry in between, whatever the clocks say', async () => {
      const server = locked();
      const dbName = `test-outbox-reload-${++n}`;
      const first = make(server, { settles, dbName, now: () => 9_000_000 });
      await first.start();
      await end(first, 'old');
      await first.flush();
      await first.retry(first.getStatus().rejected[0]!.opId);
      await first.flush();
      first.close();
      const box = make(server, { settles, dbName, now: () => 5 });
      await box.start();
      expect(notes(box)).toEqual(['old']);
      await end(box, 'corrected');
      await box.flush();
      expect(notes(box)).toEqual(['corrected']);
    });

    it('a retry never overtakes a newer save that waits: that one goes instead', async () => {
      const server = locked();
      let online = true;
      const box = make(server, { settles, isOnline: () => online });
      await box.start();
      const old = await end(box, 'old');
      await box.flush();
      online = false;
      const corrected = await end(box, 'corrected');
      expect(await box.retry(old)).toBe(corrected);
      expect((await box.all()).map((o) => `${(o.payload as any).steps.reflection.note}:${o.state}`)).toEqual(['old:rejected', 'corrected:pending']);
      online = true;
      await box.flush();
      expect(notes(box)).toEqual(['corrected']);
    });

    it('the older one refused after the newer one: the older one goes, also when it was sent again meanwhile', async () => {
      const server = locked();
      const timers = new ManualTimers();
      let online = true;
      let withhold = false;
      const box = make(server, {
        settles,
        isOnline: () => online,
        schedule: timers.schedule,
        // The answer to the older one is lost once, so the newer one is refused first.
        send: async (cmds, who) => {
          const results = await server.send(cmds, who);
          if (!withhold) return results;
          withhold = false;
          return results.slice(1);
        },
      });
      await box.start();
      const old = await end(box, 'old');
      await box.flush();
      online = false;
      await box.retry(old);
      await end(box, 'newer');
      online = true;
      withhold = true;
      await box.flush();
      expect((await box.all()).map((o) => `${(o.payload as any).steps.reflection.note}:${o.state}`)).toEqual(['old:pending', 'newer:rejected']);
      await timers.fireAll();
      await box.flush();
      expect(notes(box)).toEqual(['newer']);
      expect(await box.all()).toHaveLength(1);
    });
    it('never touches another lesson, another type, another teacher or a waiting command', async () => {
      const server = locked();
      server.reject.add('counter.add');
      let online = true;
      const box = make(server, { settles, isOnline: () => online });
      await box.start();
      await end(box, 'other lesson', 'L2');
      await box.enqueue('counter.add', { steps: {} }, { lessonId: 'L1', contextId: 'C1' });
      await end(box, 'mine');
      await box.flush();
      await box.setOwner('teacher-b');
      server.actor = 'teacher-b';
      await end(box, 'theirs');
      await box.flush();
      online = false;
      await end(box, 'waiting');
      expect((await box.all()).map((o) => `${o.ownerId}:${o.type}:${o.lessonId}:${o.state}`)).toEqual([
        'teacher-a:lesson.end:L2:rejected', 'teacher-a:counter.add:L1:rejected', 'teacher-a:lesson.end:L1:rejected', 'teacher-b:lesson.end:L1:rejected', 'teacher-b:lesson.end:L1:pending',
      ]);
    });

    it('a retry stays as old as the save it repeats: refused again, it does not drop what was made after it', async () => {
      const server = locked();
      const box = make(server, { settles });
      await box.start();
      const typed = await end(box, 'typed');
      await box.flush();
      await end(box, null);
      await box.flush();
      await box.retry(typed);
      await box.flush();
      expect(notes(box)).toEqual([null, 'typed']);
    });

    it('Finish later, accepted or refused, never takes typed answers with it', async () => {
      const server = locked();
      const box = make(server, { settles });
      await box.start();
      await end(box, 'typed');
      await box.flush();
      await end(box, null);
      await box.flush();
      expect(notes(box)).toEqual(['typed', null]);
      server.reject.clear();
      await end(box, null);
      await box.flush();
      expect(notes(box)).toEqual(['typed', null]);
    });
  });

  it.each([false, true])('keeps refused typed answers across a reopen and settles them only with a complete save (R1; offline: %s)', async (offline) => {
    let online = !offline;
    let enabled = true;
    let skip = false;
    const server = new FakeServer();
    const dbName = `test-outbox-review-${++n}`;
    const send: OutboxOptions['send'] = async (commands, asUser) => {
      const skipped = skip ? ['secretStudents'] : [];
      server.reject = new Set(enabled ? [] : ['lesson.end']);
      return (await server.send(commands, asUser)).map((r) => r.ok
        ? { ...r, result: { notApplied: skipped } }
        : { ...r, error: { code: 'CONFLICT', message: 'refused', reason: 'END_STEP_DISABLED', step: 'secretStudents' } });
    };
    const open = () => make(server, { dbName, settles: lessonInvalidation.settles!, isOnline: () => online, send });
    const first = open();
    const meta = { lessonId: 'L1', contextId: 'C1' };
    const pick = { selectionId: 's1', expectedRevision: null, outcome: 'goal_met', note: 'Typed note' };
    const steps = { reflection: { rating: 4, note: 'Typed reflection' }, secretStudents: { outcomes: [pick, { ...pick, selectionId: 's2' }] } };
    await first.start();
    enabled = false;
    const original = await first.enqueue('lesson.end', { steps }, meta);
    if (offline) expect((await first.all())[0]?.state).toBe('pending');
    online = true;
    await first.flush();
    expect(first.getStatus().rejected).toMatchObject([{ opId: original, error: { reason: 'END_STEP_DISABLED' } }]);
    first.close();
    enabled = true;
    const box = open();
    await box.start();
    const save = async (answers: object) => {
      await box.enqueue('lesson.end', { steps: answers }, meta);
      await box.flush();
    };
    const kept = () => expect(box.getStatus().rejected).toMatchObject([{ opId: original, payload: { steps } }]);
    await save({ reflection: { rating: null, note: null }, secretStudents: {} });
    kept();
    await save({ reflection: steps.reflection, secretStudents: { outcomes: [pick] } });
    kept();
    await save({ reflection: { rating: 2 }, secretStudents: steps.secretStudents });
    kept();
    skip = true;
    await save(steps);
    kept();
    skip = false;
    await save({ ...steps, reflection: { rating: 2, note: 'Updated reflection' } });
    expect(await box.all()).toEqual([]);
  });

  it.each(['use saved', 'omit', 'clear note', 'untick goal', 'partial'] as const)(
    'LES-4: a reviewed end settles only its named, same-account, same-lesson refusals (%s)', async (choice) => {
      let online = true;
      const server = new FakeServer();
      const dbName = `test-reviewed-end-${++n}`;
      const send: OutboxOptions['send'] = async (cmds, asUser) => {
        for (const cmd of cmds) expect(cmd).not.toHaveProperty('reviewedEndIds');
        return (await server.send(cmds, asUser)).map((r) => !r.ok || choice === 'untick goal' ? r : {
          ...r, result: { notApplied: choice === 'partial' ? ['secretStudents'] : [] },
        });
      };
      const open = (owner = 'teacher-a') => make(server, { dbName, owner, settles: lessonInvalidation.settles!, isOnline: () => online, send });
      let box = open();
      await box.start();
      server.reject.add('lesson.end');
      const meta = { lessonId: 'L1', contextId: 'C1' };
      const secretStudents = { outcomes: [{ selectionId: 's1', expectedRevision: null, outcome: 'goal_met' }] };
      const oldSteps = choice === 'clear note' ? { reflection: { rating: 4, note: 'Typed note' } }
        : choice === 'untick goal' ? { lessonGoal: { outcome: 'reached' } } : { secretStudents };
      const nextSteps = choice === 'clear note' ? { reflection: { rating: 4, note: null } }
        : choice === 'untick goal' ? { lessonGoal: { outcome: null } }
        : choice === 'omit' ? {} : { secretStudents: { outcomes: [] } };
      const park = async (steps: unknown, where = meta) => {
        const id = await box.enqueue('lesson.end', { steps }, where);
        await box.flush();
        return id;
      };
      const unseen = await park({ assistantThanks: { thanked: true } });
      const shown = await park(oldSteps);
      const otherLesson = await park(oldSteps, { ...meta, lessonId: 'L2' });
      await box.setOwner('teacher-b');
      server.actor = 'teacher-b';
      const otherAccount = await park(oldSteps);
      server.actor = 'teacher-a';
      await box.setOwner('teacher-a');
      online = false;
      const queued = await box.enqueue('lesson.end', { steps: nextSteps }, {
        ...meta, reviewedEndIds: [shown, otherLesson, otherAccount],
      });
      await box.flush();
      box.close();

      // The sender after a reload (or in another tab) uses the persisted metadata even on a replay.
      server.reject.clear();
      server.loseResponses = 1;
      online = true;
      box = open();
      await box.start();
      expect(box.getStatus().rejected.map((o) => o.opId)).toContain(shown);
      box.close();
      box = open();
      const accepted = vi.fn();
      box.onSuccess(accepted);
      await box.start();
      expect(accepted).toHaveBeenCalledWith(expect.objectContaining({ opId: queued }), expect.objectContaining({ ok: true, replayed: true }));
      expect((await box.all()).map((o) => o.opId)).toEqual(
        choice === 'partial' ? [unseen, shown, otherLesson, otherAccount] : [unseen, otherLesson, otherAccount],
      );
    },
  );

  it('a save refused because the teacher area was locked can be sent again, but only after unlocking (D-356)', () => {
    const op = (reason: string) => ({ opId: 'op-1', type: 'lesson.end', payload: {}, state: 'rejected', error: { code: 'CONFLICT', message: 'x', reason } }) as unknown as Parameters<typeof isRetryable>[0];
    expect([isRetryable(op('LESSON_FILL_IN_LOCKED')), needsUnlock(op('LESSON_FILL_IN_LOCKED'))]).toEqual([true, true]);
    expect(needsUnlock(op('LESSON_ENDED'))).toBe(false);
  });

  it('classifies failures by HTTP status', () => {
    expect(classifyFailure(new TypeError('Failed to fetch'))).toBe('transient');
    expect(classifyFailure({ status: 500 })).toBe('transient');
    expect(classifyFailure({ status: 429 })).toBe('transient');
    expect(classifyFailure({ status: 401 })).toBe('auth');
    expect(classifyFailure({ status: 400 })).toBe('reject');
    expect(classifyFailure({ status: 403 })).toBe('reject');
    expect(classifyFailure({ status: 409, details: { reason: 'WRONG_ACCOUNT' } })).toBe('auth');
    expect(classifyFailure({ status: 403, details: { reason: 'MUST_CHANGE_PASSWORD' } })).toBe('auth');
  });
});

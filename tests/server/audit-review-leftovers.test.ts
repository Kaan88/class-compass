/**
 * Leftover points from the review of the 2026-11-12 audit fixes: a discarded assistant run ends the
 * streams that follow it (D-180), and a ChatGPT token refreshed while its connection was deleted is
 * never written back or used (D-179).
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiConnections, users } from '../../src/server/db/schema.ts';
import type { RequestContext } from '../../src/server/lib/context.ts';
import { finishOAuth, startOAuth } from '../../src/server/modules/aiConnections/oauth.ts';
import { openConnectionSecret, sealChatgptTokens, targetOf, type ConnectionRow } from '../../src/server/modules/aiConnections/provider.ts';
import { testConnection } from '../../src/server/modules/aiConnections/testConnection.ts';
import { RunRegistry } from '../../src/server/modules/assistantChat/runs.ts';
import { FakeProvider, openAiStream } from '../ai-fake.ts';
import { makeEnv, seedUser, type TestEnv } from '../helpers.ts';

describe('a discarded run ends like a stopped one (review of the audit fixes, point 1)', () => {
  it('listeners hear an end event and the run is done, so an open stream closes', async () => {
    const registry = new RunRegistry();
    const run = registry.start('chat-1', 'user-1', 1000);
    let heard = 0;
    run.listeners.add(() => {
      heard += 1;
    });
    registry.discard(run);
    expect(heard).toBeGreaterThan(0);
    expect(run.done).toBe(true);
    expect(run.events).toEqual([{ type: 'end', end: 'cancelled', reason: null, seq: 1 }]);
    await run.finished;
    // The slot is free again and the run is forgotten.
    expect(registry.activeFor('chat-1')).toBeNull();
    expect(() => registry.get(run.id, 'user-1')).toThrow();
  });

  it('a run that already wrote something is not discarded', () => {
    const registry = new RunRegistry();
    const run = registry.start('chat-2', 'user-1', 1000);
    registry.emit(run, { type: 'text', messageId: 'm1', text: 'Hi' });
    registry.discard(run);
    expect(run.done).toBe(false);
    expect(registry.activeFor('chat-2')).toBe(run);
  });
});

describe('ChatGPT token refresh (AI-1, D-179)', () => {
  let env: TestEnv;
  let fake: FakeProvider;
  let onRefresh: () => string | number | Promise<string | number>;
  beforeEach(() => {
    onRefresh = () => 'fresh-access-token';
  });
  beforeAll(async () => {
    fake = new FakeProvider();
    fake.override = (req, res) => {
      if (req.path === '/api/chat/completions') {
        openAiStream(res, req.body);
        return true;
      }
      if (req.path !== '/token') return false;
      const grant = new URLSearchParams(req.raw.toString()).get('grant_type');
      void Promise.resolve(grant === 'authorization_code' ? 'signed-in-access-token' : onRefresh()).then((reply) => {
        res.writeHead(typeof reply === 'number' ? reply : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(typeof reply === 'number' ? { error: 'invalid_grant' } : { access_token: reply, refresh_token: 'fresh-refresh-token', expires_in: 3600 }));
      });
      return true;
    };
    const base = await fake.start();
    env = await makeEnv(
      { AI_CHATGPT_SIGNIN: true, AI_CHATGPT_CLIENT_ID: 'test-client', AI_CHATGPT_AUTHORIZE_URL: 'https://auth.example.org/authorize', AI_CHATGPT_TOKEN_URL: 'https://auth.example.org/token', AI_CHATGPT_API_BASE: 'https://api.example.org' },
      { aiProviderUrls: { chatgpt: `${base}/api`, chatgptToken: `${base}/token` } },
    );
  });
  afterAll(async () => {
    await env.app.close();
    await fake.close();
  });

  const readConnection = (id: string) => env.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get()!;

  function adminContext(row: ConnectionRow): RequestContext {
    const user = env.db.select().from(users).where(eq(users.id, row.createdBy!)).get()!;
    return { ...env.deps, ip: '127.0.0.1', session: null, user, student: null, actor: { type: 'user', id: user.id, role: user.role } };
  }

  function holdRefreshes(count: number) {
    const replies: Array<ReturnType<typeof Promise.withResolvers<string | number>>> = [];
    onRefresh = () => {
      if (replies.length === count) return 400;
      const next = Promise.withResolvers<string | number>();
      replies.push(next);
      return next.promise;
    };
    return {
      waitFor: (n: number) => vi.waitFor(() => expect(replies).toHaveLength(n)),
      reply: (i: number, value: string | number) => replies[i]!.resolve(value),
      finish: () => replies.forEach((r) => r.resolve(400)),
    };
  }

  const insertConnection = async (id: string): Promise<ConnectionRow> => {
    const admin = await seedUser(env, 'admin', `admin-${id}`);
    const now = env.clock.now();
    env.db
      .insert(aiConnections)
      .values({ id, ownerUserId: null, type: 'chatgpt', name: 'ChatGPT', modelsJson: [{ name: 'gpt-x', testedAt: null, text: null, tools: null }], kvkkConfirmedAt: now, kvkkConfirmedBy: admin.id, createdBy: admin.id, createdAt: now, updatedAt: now })
      .run();
    // An access token about to expire, with a refresh token.
    const sealed = sealChatgptTokens(env.deps, id, { accessToken: 'old-access-token', refreshToken: 'old-refresh-token', expiresAt: now + 1000 });
    env.db.update(aiConnections).set({ secretCipher: sealed, secretSource: 'oauth' }).where(eq(aiConnections.id, id)).run();
    return readConnection(id);
  };

  it('a live connection gets the refreshed token, stored again', async () => {
    const row = await insertConnection('conn-live');
    const target = await targetOf(env.deps, row);
    expect(target.secret).toBe('fresh-access-token');
    const stored = readConnection(row.id);
    expect(openConnectionSecret(env.deps, stored)).toContain('fresh-access-token');
  });

  it.each([200, 400])('two concurrent refreshes both work when the slower reply is %s; Test connection still finishes (AI-1)', async (status) => {
    const row = await insertConnection(`conn-concurrent-${status}`);
    const held = holdRefreshes(2);
    const first = targetOf(env.deps, row);
    const from = fake.requests.length;
    try {
      await held.waitFor(1);
      const second = testConnection(adminContext(row), row, 'gpt-x');
      await held.waitFor(2);
      held.reply(0, 'winning-access-token');
      await expect(first).resolves.toMatchObject({ secret: 'winning-access-token' });
      held.reply(1, status === 200 ? 'late-access-token' : status);
      await expect(second).resolves.toMatchObject({ ok: true, text: true, tools: true, failure: null });
      const stored = readConnection(row.id);
      expect(stored.updatedAt).toBe(row.updatedAt); // Refresh does not invalidate a running test.
      expect(stored.modelsJson[0]).toMatchObject({ testedAt: env.clock.now(), text: true, tools: true });
      expect(openConnectionSecret(env.deps, stored)).toContain('winning-access-token');
      const chats = fake.requests.slice(from).filter((r) => r.path === '/api/chat/completions');
      expect(chats.length).toBeGreaterThanOrEqual(2);
      expect(new Set(chats.map((r) => r.headers.authorization))).toEqual(new Set(['Bearer winning-access-token']));
    } finally {
      held.finish();
    }
  });

  it('a new sign-in during refresh is kept and its access token is used (AI-1)', async () => {
    const row = await insertConnection('conn-sign-in');
    const ctx = adminContext(row);
    const { authorizeUrl } = startOAuth(ctx, row.id, 'school');
    const state = new URL(authorizeUrl).searchParams.get('state')!;
    const held = holdRefreshes(1);
    const refreshing = targetOf(env.deps, row);
    try {
      await held.waitFor(1);
      await finishOAuth(ctx, { state, code: 'fake-chatgpt-code' });
      const signedIn = readConnection(row.id);
      expect(signedIn.updatedAt).toBeGreaterThan(row.updatedAt);
      held.reply(0, 'late-access-token');
      await expect(refreshing).resolves.toMatchObject({ secret: 'signed-in-access-token' });
      expect(readConnection(row.id).secretCipher).toBe(signedIn.secretCipher);
    } finally {
      held.finish();
    }
  });

  it.each([200, 400])('deleted during refresh with reply %s: no token is stored or used (AI-1)', async (status) => {
    const row = await insertConnection(`conn-deleted-${status}`);
    onRefresh = () => {
      env.db.update(aiConnections).set({ deletedAt: env.clock.now(), secretCipher: null }).where(eq(aiConnections.id, row.id)).run();
      return status === 200 ? 'fresh-access-token' : status;
    };
    await expect(targetOf(env.deps, row)).rejects.toMatchObject({ failure: 'NEEDS_KEY' });
    const stored = readConnection(row.id);
    expect(stored.deletedAt).not.toBeNull();
    expect(stored.secretCipher).toBeNull();
    expect(row.secretCipher).not.toBeNull();
  });

  it('reports a refused refresh when the stored token has not changed (AI-1)', async () => {
    const row = await insertConnection('conn-refused');
    onRefresh = () => 400;
    await expect(targetOf(env.deps, row)).rejects.toMatchObject({ httpStatus: 400 });
    expect(readConnection(row.id).secretCipher).toBe(row.secretCipher);
  });
});

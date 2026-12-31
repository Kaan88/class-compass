import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiConnections } from '../../src/server/db/schema.ts';
import { aiRequest, type AiHttpResponse } from '../../src/server/modules/aiConnections/http.ts';
import { sealChatgptTokens, targetOf, type ConnectionRow } from '../../src/server/modules/aiConnections/provider.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';

vi.mock(import('../../src/server/modules/aiConnections/http.ts'), async (original) => ({
  ...await original(), aiRequest: vi.fn(),
}));

describe('ChatGPT connections refresh one rotating token at a time (D-179)', () => {
  let env: TestEnv;
  beforeEach(async () => {
    vi.resetAllMocks();
    env = await makeEnv({
      AI_CHATGPT_SIGNIN: true,
      AI_CHATGPT_CLIENT_ID: 'fictional-client',
      AI_CHATGPT_AUTHORIZE_URL: 'https://auth.example.org/authorize',
      AI_CHATGPT_TOKEN_URL: 'https://auth.example.org/token',
      AI_CHATGPT_API_BASE: 'https://api.example.org',
    });
  });
  afterEach(async () => env.app.close());

  function connection(id: string): ConnectionRow {
    const now = env.clock.now();
    return env.db.insert(aiConnections).values({
      id, type: 'chatgpt', name: 'Fictional connection', modelsJson: [],
      kvkkConfirmedAt: now, kvkkConfirmedBy: 'fictional-admin', createdBy: 'fictional-admin', createdAt: now, updatedAt: now,
      secretCipher: sealChatgptTokens(env.deps, id, { accessToken: 'expired', refreshToken: 'old-refresh', expiresAt: now - 1 }),
    }).returning().get();
  }

  function reply(status = 200): AiHttpResponse {
    return {
      status, contentType: 'application/json', cancel: vi.fn(),
      body: (async function* () {
        yield Buffer.from(JSON.stringify({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 }));
      })(),
    };
  }

  it('shares one refresh between callers and reuses the stored result even with an older row', async () => {
    const row = connection('first');
    const pending = Promise.withResolvers<AiHttpResponse>();
    vi.mocked(aiRequest).mockReturnValueOnce(pending.promise);
    const calls = [targetOf(env.deps, row), targetOf(env.deps, row)];
    const buffered = Promise.all(calls);
    pending.resolve(reply());
    expect((await buffered).map(({ secret }) => secret)).toEqual(['new-access', 'new-access']);
    expect((await targetOf(env.deps, row)).secret).toBe('new-access');
    expect(aiRequest).toHaveBeenCalledTimes(1);
  });

  it('gives back a failed refresh slot so another request can retry', async () => {
    const row = connection('first');
    vi.mocked(aiRequest).mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply());
    const failed = await Promise.allSettled([targetOf(env.deps, row), targetOf(env.deps, row)]);
    expect(failed.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(aiRequest).toHaveBeenCalledTimes(1);
    expect((await targetOf(env.deps, row)).secret).toBe('new-access');
    expect(aiRequest).toHaveBeenCalledTimes(2);
  });
});

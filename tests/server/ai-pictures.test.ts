/**
 * Theme pictures on the school's picture connection (S60, D-344, THM-9): `generateImage` per wire
 * format against the local fake (never a real provider), inline pictures only (a returned URL is never
 * fetched), the 16 MB cap, refusals as `BLOCKED` with codes only in the log; the `vision` mark of the
 * chat test and "Test picture generation" (`image`, `imageReference`); the picture settings; who may generate
 * (every combination of role, tested picture connection, teacher switch, a teacher's own connection and
 * the AI tools switch); and the picture budgets counted in the limit transaction. Switches are restored
 * in `finally`. Fictional data only.
 */
import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiConnections, aiConnectionUsage, auditEvents, users } from '../../src/server/db/schema.ts';
import type { RequestContext } from '../../src/server/lib/context.ts';
import { AppError } from '../../src/server/lib/errors.ts';
import type { ImageInput } from '../../src/server/modules/aiConnections/adapters/types.ts';
import { AiCallError } from '../../src/server/modules/aiConnections/http.ts';
import { generateImage, type ConnectionRow } from '../../src/server/modules/aiConnections/provider.ts';
import { assertMayGenerate, connectionSettings, mayHaveCharged, recordImageTest, refundPictures, reservePictures, reservePicturesOn, usageOf } from '../../src/server/modules/aiConnections/service.ts';
import { namesColour, testPictures } from '../../src/server/modules/aiConnections/testConnection.ts';
import { FAKE_BLOCK_WORD, FAKE_KEYS, FAKE_MODERATE_WORD, FAKE_REFUSAL_NAME, FakeProvider } from '../ai-fake.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { setAi } from '../mcp-helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
let s: School;
let fake: FakeProvider;
let base: string;
const logs: string[] = [];

beforeAll(async () => {
  fake = new FakeProvider();
  base = await fake.start();
  env = await makeEnv({}, { logStream: { write: (l) => logs.push(l) }, aiProviderUrls: { anthropic: base, openai: `${base}/v1`, gemini: base, openrouter: `${base}/api/v1` } });
  s = await buildSchool(env);
});
afterAll(async () => {
  await fake.close();
  await env.app.close();
});

const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const rowOf = (id: string): ConnectionRow => env.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get()!;
function ctxOf(userId: string): RequestContext {
  const user = env.db.select().from(users).where(eq(users.id, userId)).get()!;
  return { ...env.deps, ip: '127.0.0.1', session: null, user, student: null, actor: { type: 'user', id: user.id, role: user.role } };
}
/** Adds a school connection; the school has at most 20, so all but the newest five earlier ones are deleted first. */
async function school(type: string, models: string[], extra: Record<string, unknown> = {}): Promise<string> {
  const live = (await ok(s.admin.get('/api/admin/ai-connections'))).connections as Array<{ id: string }>;
  for (const c of live.slice(0, Math.max(0, live.length - 5))) await ok(s.admin.del(`/api/admin/ai-connections/${c.id}`));
  const key: Record<string, string> = { openai: FAKE_KEYS.openai, gemini: FAKE_KEYS.gemini, openrouter: FAKE_KEYS.openrouter, anthropic: FAKE_KEYS.anthropic, openaiCompatible: FAKE_KEYS.compatible };
  const body = { type, name: `${type} pictures`, models, apiKey: key[type], kvkkConfirmed: true, ...(type === 'openaiCompatible' ? { baseUrl: `${base}/v1`, localNetwork: true } : {}), ...extra };
  return (await ok(s.admin.post('/api/admin/ai-connections', body))).id;
}
const errOf = async (p: Promise<unknown>): Promise<AiCallError> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AiCallError) return e;
    throw e;
  }
  throw new Error('expected a failure');
};
const lastTo = (suffix: string) => fake.requests.filter((r) => r.path.endsWith(suffix)).pop()!;
const ref = (): ImageInput => ({ mimeType: 'image/png', bytes: fake.picture });

describe('THM-9: generateImage per wire format (inline pictures only)', () => {
  it('OpenAI GPT image models: generations without references, edits (multipart) with them', async () => {
    const id = await school('openai', ['gpt-image-1', 'dall-e-3']);
    const row = rowOf(id);
    const img = await generateImage(env.deps, { connection: row, model: 'gpt-image-1', prompt: 'A plain fictional tree.', shape: 'landscape', background: 'transparent', quality: 'low' });
    expect(img).toMatchObject({ mimeType: 'image/png', inputTokens: 11, outputTokens: 22 });
    expect(img.bytes.equals(fake.picture)).toBe(true);
    const gen = lastTo('/v1/images/generations');
    expect(gen.headers.authorization).toBe(`Bearer ${FAKE_KEYS.openai}`);
    expect(gen.body).toEqual({ model: 'gpt-image-1', prompt: 'A plain fictional tree.', n: 1, size: '1536x1024', background: 'transparent', quality: 'low' });
    // DALL·E is asked for base64 explicitly, at its own sizes.
    await generateImage(env.deps, { connection: row, model: 'dall-e-3', prompt: 'A plain fictional tree.', shape: 'portrait' });
    expect(lastTo('/v1/images/generations').body).toMatchObject({ model: 'dall-e-3', size: '1024x1792', response_format: 'b64_json' });
    // References go as files of a multipart body, never as a URL.
    await generateImage(env.deps, { connection: row, model: 'gpt-image-1', prompt: 'The same tree in blue.', references: [ref(), ref()] });
    const edit = lastTo('/v1/images/edits');
    expect(String(edit.headers['content-type'])).toMatch(/^multipart\/form-data; boundary=cc-/u);
    expect(edit.raw.toString('latin1').match(/name="image\[\]"; filename="reference-\d\.png"/gu)).toHaveLength(2);
    expect(edit.raw.includes(fake.picture)).toBe(true);
  });

  it('an OpenAI-compatible server uses the same Images API at its own address', async () => {
    const row = rowOf(await school('openaiCompatible', ['local-picture-model']));
    await generateImage(env.deps, { connection: row, model: 'local-picture-model', prompt: 'A fictional boat.' });
    expect(lastTo('/v1/images/generations').body).toMatchObject({ model: 'local-picture-model', size: '1024x1024', response_format: 'b64_json' });
  });

  it('OpenRouter: chat completions with modalities, the picture as a data URL', async () => {
    const row = rowOf(await school('openrouter', ['vendor/picture-model']));
    const img = await generateImage(env.deps, { connection: row, model: 'vendor/picture-model', prompt: 'A fictional kite.', shape: 'landscape', references: [ref()] });
    expect(img).toMatchObject({ mimeType: 'image/png', inputTokens: 5, outputTokens: 7 });
    const sent = lastTo('/api/v1/chat/completions');
    expect(sent.body).toMatchObject({ model: 'vendor/picture-model', modalities: ['image', 'text'], image_config: { aspect_ratio: '3:2' }, stream: false });
    expect(sent.body.messages[0].content[1].image_url.url).toBe(`data:image/png;base64,${fake.picture.toString('base64')}`);
  });

  it('Gemini: generateContent with inline references; Imagen through predict, and no references for it', async () => {
    const row = rowOf(await school('gemini', ['gemini-picture', 'imagen-fake']));
    const img = await generateImage(env.deps, { connection: row, model: 'gemini-picture', prompt: 'A fictional lighthouse.', references: [ref()] });
    expect(img).toMatchObject({ mimeType: 'image/png', inputTokens: 4, outputTokens: 9 });
    const sent = lastTo(':generateContent');
    expect(sent.path).toBe('/v1beta/models/gemini-picture:generateContent');
    expect(sent.headers['x-goog-api-key']).toBe(FAKE_KEYS.gemini);
    expect(sent.body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'] });
    expect(sent.body.contents[0].parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: fake.picture.toString('base64') } });
    expect((await generateImage(env.deps, { connection: row, model: 'imagen-fake', prompt: 'A fictional lighthouse.', shape: 'portrait' })).bytes.equals(fake.picture)).toBe(true);
    expect(lastTo(':predict').body).toEqual({ instances: [{ prompt: 'A fictional lighthouse.' }], parameters: { sampleCount: 1, aspectRatio: '3:4' } });
    const before = fake.requests.length;
    const e = await errOf(generateImage(env.deps, { connection: row, model: 'imagen-fake', prompt: 'x', references: [ref()] }));
    expect(e).toMatchObject({ failure: 'NOT_AVAILABLE', sent: false });
    expect(fake.requests.length).toBe(before);
  });

  it('Anthropic draws no pictures: refused before any request', async () => {
    const row = rowOf(await school('anthropic', ['claude-fake']));
    const before = fake.requests.length;
    expect(await errOf(generateImage(env.deps, { connection: row, model: 'claude-fake', prompt: 'x' }))).toMatchObject({ failure: 'NOT_AVAILABLE', sent: false });
    expect(fake.requests.length).toBe(before);
  });

  it('a returned URL is never fetched; text instead of a picture, or bytes that are not a picture, are BAD_RESPONSE', async () => {
    const openai = rowOf(await school('openai', ['url-only-model']));
    expect(await errOf(generateImage(env.deps, { connection: openai, model: 'url-only-model', prompt: 'x' }))).toMatchObject({ failure: 'BAD_RESPONSE', detail: 'NO_IMAGE' });
    expect(fake.requests.some((r) => r.path === '/fake-picture.png')).toBe(false);
    const router = rowOf(await school('openrouter', ['words-only-model']));
    expect(await errOf(generateImage(env.deps, { connection: router, model: 'words-only-model', prompt: 'x' }))).toMatchObject({ failure: 'BAD_RESPONSE', detail: 'NO_IMAGE' });
    const gemini = rowOf(await school('gemini', ['words-only-model']));
    expect(await errOf(generateImage(env.deps, { connection: gemini, model: 'words-only-model', prompt: 'x' }))).toMatchObject({ failure: 'BAD_RESPONSE', detail: 'NO_IMAGE' });
    fake.override = (r, res) => {
      if (!r.path.endsWith('/images/generations')) return false;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ b64_json: Buffer.from('<html>not a picture</html>').toString('base64') }] }));
      return true;
    };
    try {
      expect(await errOf(generateImage(env.deps, { connection: openai, model: 'url-only-model', prompt: 'x' }))).toMatchObject({ failure: 'BAD_RESPONSE', detail: 'NOT_AN_IMAGE' });
    } finally {
      fake.override = null;
    }
    // A reference that is not a picture is refused before anything is sent.
    const before = fake.requests.length;
    expect(await errOf(generateImage(env.deps, { connection: openai, model: 'url-only-model', prompt: 'x', references: [{ mimeType: 'image/png', bytes: Buffer.from('not a picture') }] }))).toMatchObject({ sent: false });
    expect(fake.requests.length).toBe(before);
  });

  it('the 16 MB cap: a larger answer is BAD_RESPONSE (BODY_TOO_LARGE)', async () => {
    const row = rowOf(await school('openai', ['huge-picture-model']));
    expect(await errOf(generateImage(env.deps, { connection: row, model: 'huge-picture-model', prompt: 'x' }))).toMatchObject({ failure: 'BAD_RESPONSE', detail: 'BODY_TOO_LARGE' });
  });

  it('a safety refusal is BLOCKED for every format; the log hint holds codes only, never the provider’s sentence (D-229)', async () => {
    const openai = rowOf(await school('openai', ['gpt-image-1']));
    const e = await errOf(generateImage(env.deps, { connection: openai, model: 'gpt-image-1', prompt: `A ${FAKE_BLOCK_WORD} tree` }));
    expect(e).toMatchObject({ failure: 'BLOCKED', httpStatus: 400 });
    expect(e.providerHint).toBe('image_generation_user_error moderation_blocked OTHER');
    expect(JSON.stringify(e)).not.toContain(FAKE_REFUSAL_NAME);
    expect(e.message).not.toContain(FAKE_REFUSAL_NAME);
    const router = rowOf(await school('openrouter', ['vendor/picture-model']));
    expect(await errOf(generateImage(env.deps, { connection: router, model: 'vendor/picture-model', prompt: FAKE_BLOCK_WORD }))).toMatchObject({ failure: 'BLOCKED' });
    const gemini = rowOf(await school('gemini', ['gemini-picture', 'imagen-fake']));
    expect(await errOf(generateImage(env.deps, { connection: gemini, model: 'gemini-picture', prompt: FAKE_BLOCK_WORD }))).toMatchObject({ failure: 'BLOCKED' });
    expect(await errOf(generateImage(env.deps, { connection: gemini, model: 'imagen-fake', prompt: FAKE_BLOCK_WORD }))).toMatchObject({ failure: 'BLOCKED' });
  });

  it('OpenRouter’s moderation refuses with 403 and reasons in error.metadata: BLOCKED with the status (given back), not a refused key; the flagged prompt is never kept', async () => {
    const router = rowOf(await school('openrouter', ['vendor/picture-model']));
    const e = await errOf(generateImage(env.deps, { connection: router, model: 'vendor/picture-model', prompt: `A ${FAKE_MODERATE_WORD} tree` }));
    expect(e).toMatchObject({ failure: 'BLOCKED', httpStatus: 403 });
    expect(mayHaveCharged(e)).toBe(false);
    expect(e.providerHint).toBe('error moderation_flagged OTHER');
    expect(JSON.stringify({ hint: e.providerHint, detail: e.detail, message: e.message })).not.toMatch(/Elif|Kayao|tree|violence/u);
    // A 403 without moderation metadata is still the key's refusal.
    fake.override = (r, res) => {
      if (!r.path.endsWith('/chat/completions')) return false;
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 403, message: 'Key disabled' } }));
      return true;
    };
    try {
      expect(await errOf(generateImage(env.deps, { connection: router, model: 'vendor/picture-model', prompt: 'A plain square' }))).toMatchObject({ failure: 'KEY_REJECTED', httpStatus: 403 });
    } finally {
      fake.override = null;
    }
  });
});

describe('THM-9: the vision mark of the chat test', () => {
  it('a model that reads the red square is marked; one without picture input still passes text and tools', async () => {
    const id = await school('openai', ['fake-model', 'text-only-model']);
    const before = fake.requests.length;
    const t = await ok(s.admin.post(`/api/admin/ai-connections/${id}/test`, { model: 'fake-model' }));
    expect(t).toMatchObject({ ok: true, text: true, tools: true, vision: true });
    const sent = fake.requests.slice(before).filter((r) => r.path === '/v1/chat/completions');
    // The three questions carry no thinking level; one more asks for one (D-358).
    expect(sent.filter((r) => r.body.reasoning_effort === undefined)).toHaveLength(3);
    expect(sent).toHaveLength(4);
    const probe = sent.find((r) => Array.isArray(r.body.messages[1]?.content))!;
    expect(probe.body.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/u);
    expect(probe.body.tools).toBeUndefined();
    const t2 = await ok(s.admin.post(`/api/admin/ai-connections/${id}/test`, { model: 'text-only-model' }));
    expect(t2).toMatchObject({ ok: true, text: true, tools: true, vision: false, failure: null });
    const models = (await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((c: any) => c.id === id).models;
    expect(models).toEqual([
      expect.objectContaining({ name: 'fake-model', vision: true, image: null, imageTestedAt: null }),
      expect.objectContaining({ name: 'text-only-model', vision: false }),
    ]);
  });

  it('the probe square has a random colour (never red) and only a short answer naming that colour counts: a model that guesses is not marked', async () => {
    const id = await school('openai', ['fake-model', 'guessing-model']);
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const before = fake.requests.length;
      expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test`, { model: 'fake-model' }))).toMatchObject({ ok: true, vision: true });
      const probe = fake.requests.slice(before).find((r) => Array.isArray(r.body?.messages?.[1]?.content))!;
      seen.add(probe.seen!);
    }
    expect(seen.has('Red')).toBe(false);
    expect([...seen].every((c) => ['Green', 'Blue', 'Yellow', 'Purple'].includes(c))).toBe(true);
    // A server that drops the picture lets the model guess "Red.": no vision mark.
    expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test`, { model: 'guessing-model' }))).toMatchObject({ ok: true, vision: false });
    // The square really is that colour (its first pixel).
    const probe = fake.requests.filter((r) => Array.isArray(r.body?.messages?.[1]?.content)).pop()!;
    const px = await sharp(Buffer.from(String(probe.body.messages[1].content[1].image_url.url).split(',')[1]!, 'base64')).raw().toBuffer();
    expect(px[0]! > 200 && px[1]! < 60 && px[2]! < 60).toBe(false);
  });

  it('namesColour: one short answer with the colour, in English or Turkish; hedges, other colours and long answers do not count', () => {
    for (const yes of ['Blue', 'blue.', '**Blue**', 'It is blue', 'Mavi.', 'MAVİ']) expect(namesColour(yes, 'blue'), yes).toBe(true);
    expect(namesColour('SARI', 'yellow')).toBe(true);
    expect(namesColour('Violet', 'purple')).toBe(true);
    for (const no of ['Red', 'Red.', 'Blue or green', 'I cannot see the picture, but if it is blue then blue', '', 'Kırmızı']) expect(namesColour(no, 'blue'), no).toBe(false);
  });

  it('Anthropic and Gemini get the picture in their own formats', async () => {
    for (const [type, path] of [['anthropic', '/v1/messages'], ['gemini', ':streamGenerateContent?alt=sse']] as const) {
      const id = await school(type, ['fake-model']);
      const before = fake.requests.length;
      expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test`, { model: 'fake-model' }))).toMatchObject({ ok: true, vision: true });
      const probe = fake.requests.slice(before).filter((r) => r.path.endsWith(path)).find((r) => JSON.stringify(r.body).includes('What colour'))!;
      if (type === 'anthropic') expect(probe.body.messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } });
      else expect(probe.body.contents[0].parts[1].inlineData.mimeType).toBe('image/png');
    }
  });
});

describe('THM-9: Test picture generation (school connections that make pictures, administrators only)', () => {
  it('makes a picture, then one from it as a reference; marks the model; both are counted', async () => {
    const id = await school('openai', ['gpt-image-1']);
    const t = await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'gpt-image-1' }));
    expect(t).toMatchObject({ ok: true, image: true, imageReference: true, failure: null, httpStatus: null });
    const gen = lastTo('/v1/images/generations');
    expect(gen.body).toMatchObject({ model: 'gpt-image-1', size: '1024x1024', quality: 'low' });
    // The prompts hold shapes and colours, nothing of the school.
    expect(gen.body.prompt).toMatch(/^A single plain red circle/u);
    expect(lastTo('/v1/images/edits').raw.includes(fake.picture)).toBe(true);
    const c = (await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((x: any) => x.id === id);
    expect(c.models[0]).toMatchObject({ image: true, imageReference: true, imageTestedAt: expect.any(Number), testedAt: null });
    expect(c.usage).toMatchObject({ monthImages: 2, todayImages: 2 });
  });

  it.each([[408, 1], [500, 1], [504, 1], [524, 1], [402, 0]])('Test picture generation accounts for HTTP %s', async (status, charged) => {
    const id = await school('openai', ['gpt-image-1']);
    fake.override = (r, res) => {
      if (!r.path.endsWith('/images/generations')) return false;
      res.writeHead(status).end('{}');
      return true;
    };
    try {
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: false, httpStatus: status });
      expect(usageOf(env.deps, id, s.adminUser.id).monthImages).toBe(charged);
    } finally {
      fake.override = null;
    }
  });

  it('a model that refuses references: pictures yes, references no; the refused request is not counted', async () => {
    const id = await school('openai', ['no-reference-model']);
    const t = await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'no-reference-model' }));
    expect(t).toMatchObject({ ok: true, image: true, imageReference: false, failure: 'PROVIDER_ERROR', httpStatus: 400 });
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((x: any) => x.id === id).usage.monthImages).toBe(1);
  });

  it('Imagen takes no references: not a failure of the connection', async () => {
    const id = await school('gemini', ['imagen-fake']);
    expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'imagen-fake' }))).toMatchObject({ ok: true, image: true, imageReference: false, failure: null });
  });

  it('a refusal is BLOCKED, not counted, and logged as codes only', async () => {
    const id = await school('openai', ['gpt-image-1']);
    fake.override = (r, res) => {
      if (!r.path.endsWith('/images/generations')) return false;
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'moderation_blocked', type: 'image_generation_user_error', message: `Rejected: '${FAKE_REFUSAL_NAME}'` } }));
      return true;
    };
    const logged = logs.length;
    try {
      expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'gpt-image-1' }))).toMatchObject({ ok: false, image: false, imageReference: false, failure: 'BLOCKED', httpStatus: 400 });
    } finally {
      fake.override = null;
    }
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((x: any) => x.id === id).usage.monthImages).toBe(0);
    const line = logs.slice(logged).find((l) => l.includes('aiPictureTestFailure'))!;
    expect(JSON.parse(line).aiPictureTestFailure).toMatchObject({ step: 'image', failure: 'BLOCKED', providerHint: 'image_generation_user_error moderation_blocked OTHER', httpStatus: 400, connectionType: 'openai', model: 'gpt-image-1' });
    expect(logs.join('\n')).not.toContain(FAKE_REFUSAL_NAME);
    expect(logs.join('\n')).not.toContain('red circle');
  });

  // These call `testPictures` directly: the route allows 10 picture tests per 15 minutes per address.
  it('OpenRouter’s moderation refusal in Test picture generation: BLOCKED (not "the provider refused the key") and not counted', async () => {
    const id = await school('openrouter', ['vendor/picture-model']);
    fake.override = (r, res) => {
      if (!r.path.endsWith('/chat/completions') || !Array.isArray(r.body?.modalities)) return false;
      r.body.messages[0].content[0].text = `${FAKE_MODERATE_WORD} ${r.body.messages[0].content[0].text}`;
      fake.answer(r, res);
      return true;
    };
    try {
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'vendor/picture-model')).toMatchObject({ ok: false, image: false, failure: 'BLOCKED', httpStatus: 403, pictureLimit: null });
    } finally {
      fake.override = null;
    }
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((x: any) => x.id === id).usage.monthImages).toBe(0);
  });

  it('a used-up picture budget: Test picture generation names the limit, sends nothing more, and keeps the earlier reference mark', async () => {
    const id = await school('openai', ['gpt-image-1']);
    const marks = async () => (await ok(s.admin.get('/api/admin/ai-connections'))).connections.find((x: any) => x.id === id).models[0];
    expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: true, imageReference: true, pictureLimit: null, connectionChanged: false });
    const sent = () => fake.requests.filter((r) => r.path.endsWith('/images/generations') || r.path.endsWith('/images/edits')).length;
    try {
      // Room for one more picture this month on the connection: the reference request is not sent.
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureMonthlyLimit: 3, pictureDailyLimit: 1000 }));
      let before = sent();
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: true, image: true, imageReference: false, failure: null, httpStatus: null, pictureLimit: 'month' });
      expect(sent()).toBe(before + 1);
      expect(await marks()).toMatchObject({ image: true, imageReference: true });
      // No room at all: nothing is sent, and the marks stay.
      before = sent();
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: false, image: false, failure: null, pictureLimit: 'month' });
      expect(sent()).toBe(before);
      expect(await marks()).toMatchObject({ image: true, imageReference: true });
      // The administrator's own day: named as the day's limit.
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureMonthlyLimit: 150, pictureDailyLimit: 1 }));
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: false, failure: null, pictureLimit: 'day' });
      expect(sent()).toBe(before);
    } finally {
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 60 }));
    }
  });

  it('Test pictures does not send a reference after the first reply uses up the token budget (THM-9)', async () => {
    const id = await school('openai', ['gpt-image-1']);
    const url = `/api/admin/ai-connections/${id}`;
    try {
      await ok(s.admin.patch(url, { monthlyTokenBudget: 1 }));
      const before = fake.requests.length;
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({
        ok: true, image: true, imageReference: false, failure: 'OVER_BUDGET', connectionChanged: false,
      });
      expect(fake.requests.length - before).toBe(1);
      expect(usageOf(env.deps, id, s.adminUser.id).monthImages).toBe(1);
      expect(rowOf(id).modelsJson[0]).toMatchObject({ image: true, imageReference: null });
    } finally {
      await ok(s.admin.del(url));
    }
  });

  it('a new address or a new key clears the picture marks: the model must pass Test picture generation again (THM-9)', async () => {
    const id = await school('openaiCompatible', ['gpt-image-1']);
    recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id }));
    try {
      const admin = ctxOf(s.adminUser.id);
      expect(assertMayGenerate(admin)).toMatchObject({ row: { id }, model: 'gpt-image-1' });
      // A new name keeps them.
      await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { name: 'Renamed pictures' }));
      expect(assertMayGenerate(admin)).toMatchObject({ row: { id } });
      // Another address with a key in the same request: ready, but not tested.
      await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { baseUrl: `${base}/v2`, apiKey: FAKE_KEYS.compatible }));
      expect(() => assertMayGenerate(admin)).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_NOT_TESTED' } }));
      expect(rowOf(id).modelsJson[0]).toMatchObject({ image: null, imageReference: null, imageTestedAt: null });
      // The same for a new key on its own.
      recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
      await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { apiKey: FAKE_KEYS.compatible }));
      expect(() => assertMayGenerate(admin)).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_NOT_TESTED' } }));
      const audit = env.db.select().from(auditEvents).where(eq(auditEvents.entityId, id)).all().filter((a) => a.action === 'ai_connection.update');
      expect(audit.filter((a) => String(a.afterJson).includes('pictureMarksCleared'))).toHaveLength(2);
    } finally {
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: null }));
    }
  });

  it.each([
    ['a new key', () => ({ apiKey: FAKE_KEYS.compatible })],
    ['a new address', () => ({ baseUrl: `${base}/v2`, apiKey: FAKE_KEYS.compatible })],
    ['a removed key', () => ({ removeSecret: true })],
  ])('%s saved while Test picture generation runs: the old test does not bring the marks back or send a reference (D-344)', async (_what, change) => {
    const id = await school('openaiCompatible', ['gpt-image-1']);
    recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
    let saved = 0;
    const before = fake.requests.length;
    fake.override = (r, res) => {
      if (!r.path.endsWith('/images/generations')) return false;
      fake.override = null;
      void s.admin.patch(`/api/admin/ai-connections/${id}`, change()).then((x) => {
        saved = x.status;
        fake.answer(r, res);
      });
      return true;
    };
    try {
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: false, image: true, connectionChanged: true });
    } finally {
      fake.override = null;
    }
    expect(saved).toBe(200);
    expect(fake.requests.length - before).toBe(1);
    expect(usageOf(env.deps, id, s.adminUser.id).monthImages).toBe(1);
    expect(rowOf(id).modelsJson[0]).toMatchObject({ image: null, imageReference: null, imageTestedAt: null });
  });

  it.each(['pause', 'delete'] as const)('Test pictures sends and counts only the first request if an administrator chooses %s during it (THM-9)', async (change) => {
    const id = await school('openaiCompatible', ['gpt-image-1']);
    const url = `/api/admin/ai-connections/${id}`;
    const before = fake.requests.length;
    let saved: Promise<unknown> | undefined;
    fake.override = (r, res) => {
      if (!r.path.endsWith('/images/generations')) return false;
      saved = ok(change === 'pause' ? s.admin.patch(url, { enabled: false }) : s.admin.del(url));
      void saved.then(() => fake.answer(r, res), () => res.writeHead(500).end());
      return true;
    };
    try {
      expect(await testPictures(ctxOf(s.adminUser.id), rowOf(id), 'gpt-image-1')).toMatchObject({ ok: false, image: true, imageReference: false, connectionChanged: true });
      await saved;
      expect(fake.requests.length - before).toBe(1);
      expect(usageOf(env.deps, id, s.adminUser.id).monthImages).toBe(1);
      expect(rowOf(id).modelsJson[0]!.imageTestedAt ?? null).toBeNull();
    } finally {
      fake.override = null;
      if (rowOf(id).deletedAt === null) await ok(s.admin.del(url));
    }
  });

  it('D-229: a name in any quoting style (or none) in a refusal never reaches the error the log is made from', async () => {
    const id = await school('openai', ['gpt-image-1']);
    const sentences = [`Rejected: "${FAKE_REFUSAL_NAME}"`, `Rejected: “${FAKE_REFUSAL_NAME}”`, `Rejected: «${FAKE_REFUSAL_NAME}»`, `Rejected: \`${FAKE_REFUSAL_NAME}\``, `Rejected because ${FAKE_REFUSAL_NAME} is named`];
    for (const message of sentences) {
      fake.override = (r, res) => {
        if (!r.path.endsWith('/images/generations')) return false;
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'moderation_blocked', type: 'image_generation_user_error', message, param: 'prompt' } }));
        return true;
      };
      try {
        const e = await errOf(generateImage(env.deps, { connection: rowOf(id), model: 'gpt-image-1', prompt: 'A plain square' }));
        expect(e, message).toMatchObject({ failure: 'BLOCKED', httpStatus: 400 });
        expect(e.providerHint, message).toMatch(/^image_generation_user_error moderation_blocked /u);
        expect(JSON.stringify({ hint: e.providerHint, detail: e.detail, message: e.message }), message).not.toMatch(/Elif|Kayao/u);
      } finally {
        fake.override = null;
      }
    }
  });

  it('refused for a kind that makes no pictures, for teachers, and for a teacher’s own connection; nothing sent while paused', async () => {
    const claude = await school('anthropic', ['claude-fake']);
    expect(reason(await s.admin.post(`/api/admin/ai-connections/${claude}/test-pictures`, { model: 'claude-fake' }))).toBe('AI_PICTURES_NOT_FOR_TYPE');
    const id = await school('openai', ['gpt-image-1']);
    expect((await s.teacherA.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'gpt-image-1' })).status).toBe(403);
    await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: true }));
    try {
      const own = (await ok(s.teacherA.post('/api/teacher/ai-connections', { type: 'openai', name: 'Mine', models: ['gpt-image-1'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true }))).id;
      expect((await s.admin.post(`/api/admin/ai-connections/${own}/test-pictures`, { model: 'gpt-image-1' })).status).toBe(404);
      await ok(s.teacherA.del(`/api/teacher/ai-connections/${own}`));
    } finally {
      await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: false }));
    }
    await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { enabled: false }));
    const before = fake.requests.length;
    expect(await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'gpt-image-1' }))).toMatchObject({ ok: false, failure: 'PAUSED' });
    expect(fake.requests.length).toBe(before);
  });
});

describe('THM-9: the picture settings', () => {
  it('defaults: no picture connection, teachers off, budgets 150 / 20 / 60; not ready', async () => {
    const v = await ok(s.admin.get('/api/admin/ai-connections'));
    expect(v.settings).toMatchObject({ pictureConnectionId: null, pictureModel: null, teacherPicturesAllowed: false, pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 60 });
    expect(v.pictures).toEqual({ ready: false, reason: 'noConnection', monthImages: 0 });
    expect((await s.teacherA.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: true })).status).toBe(403);
  });

  it('only a school connection that makes pictures, and one of its models (a tested one first)', async () => {
    const claude = await school('anthropic', ['claude-fake']);
    expect(reason(await s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: claude }))).toBe('AI_PICTURES_NOT_FOR_TYPE');
    const id = await school('openai', ['dall-e-3', 'gpt-image-1']);
    expect(reason(await s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id, pictureModel: 'not-listed' }))).toBe('AI_MODEL_NOT_ALLOWED');
    recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
    expect(await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id }))).toMatchObject({ pictureConnectionId: id, pictureModel: 'gpt-image-1' });
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).pictures).toMatchObject({ ready: true, reason: null });
    expect((await s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 0 })).status).toBe(400);
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureMonthlyLimit: 300, pictureDailyLimit: 25, pictureBuildLimit: 40 }));
    // Removing the model from the list clears it; deleting the connection clears both.
    await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { models: ['dall-e-3'] }));
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).settings).toMatchObject({ pictureConnectionId: id, pictureModel: null });
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).pictures.reason).toBe('noConnection');
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureModel: 'dall-e-3' }));
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).pictures.reason).toBe('notTested');
    await ok(s.admin.del(`/api/admin/ai-connections/${id}`));
    expect((await ok(s.admin.get('/api/admin/ai-connections'))).settings).toMatchObject({ pictureConnectionId: null, pictureModel: null, pictureMonthlyLimit: 300, pictureDailyLimit: 25, pictureBuildLimit: 40 });
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 60 }));
  });

  it('every change is audited (settings before and after, the clearing on delete)', () => {
    const rows = env.db.select().from(auditEvents).all();
    expect(rows.some((r) => r.action === 'ai_connection.settings' && r.afterJson?.includes('"pictureModel":"gpt-image-1"'))).toBe(true);
    expect(rows.some((r) => r.action === 'ai_connection.update' && r.afterJson?.includes('"pictureModelCleared":true'))).toBe(true);
    expect(rows.some((r) => r.action === 'ai_connection.delete' && r.afterJson?.includes('"pictureConnectionCleared":true'))).toBe(true);
  });
});

describe('THM-9: who may generate (assertMayGenerate), every combination', () => {
  it('admins when the picture connection is tested; teachers only with the switch on as well; never a teacher’s own connection; the AI tools switch makes no difference', async () => {
    const id = await school('openai', ['gpt-image-1']);
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id, pictureModel: 'gpt-image-1', teacherConnectionsAllowed: true }));
    let own: string | null = null;
    const results: string[] = [];
    try {
      for (const role of ['admin', 'teacher'] as const)
        for (const tested of [true, false])
          for (const toggle of [true, false])
            for (const ownConnection of [true, false])
              for (const mcp of [true, false]) {
                recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: tested, imageReference: false }, env.clock.now());
                await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: toggle }));
                await setAi(s.admin, { mcpEnabled: mcp });
                if (ownConnection && !own) own = (await ok(s.teacherA.post('/api/teacher/ai-connections', { type: 'openai', name: 'My pictures', models: ['gpt-image-1'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true }))).id;
                if (own) recordImageTest(env.db, rowOf(own), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
                if (!ownConnection && own) {
                  await ok(s.teacherA.del(`/api/teacher/ai-connections/${own}`));
                  own = null;
                }
                const ctx = ctxOf(role === 'admin' ? s.adminUser.id : s.ayse.id);
                const expected = tested && (role === 'admin' || toggle);
                const label = `${role} tested=${tested} toggle=${toggle} own=${ownConnection} mcp=${mcp}`;
                try {
                  const used = assertMayGenerate(ctx);
                  expect(expected, label).toBe(true);
                  // Always the school's picture connection, never the teacher's own.
                  expect(used, label).toMatchObject({ model: 'gpt-image-1', row: { id, ownerUserId: null } });
                  results.push(`${label}: yes`);
                } catch (e) {
                  expect(e, label).toBeInstanceOf(AppError);
                  expect(expected, label).toBe(false);
                  const why = (e as AppError).details as { reason: string };
                  expect(why.reason, label).toBe(role === 'teacher' && !toggle ? 'AI_PICTURES_TEACHERS_OFF' : 'AI_PICTURES_NOT_TESTED');
                  results.push(`${label}: no`);
                }
              }
    } finally {
      await setAi(s.admin, { mcpEnabled: false });
      await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: false, teacherConnectionsAllowed: false, pictureConnectionId: null }));
      if (own) await s.teacherA.del(`/api/teacher/ai-connections/${own}`);
    }
    expect(results).toHaveLength(32);
    expect(results.filter((r) => r.endsWith('yes'))).toHaveLength(12);
  });

  it('nothing chosen, or a paused picture connection: refused for everyone, with the reason', async () => {
    expect(() => assertMayGenerate(ctxOf(s.adminUser.id))).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_NO_CONNECTION' } }));
    const id = await school('gemini', ['gemini-picture']);
    recordImageTest(env.db, rowOf(id), 'gemini-picture', { image: true, imageReference: true }, env.clock.now());
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id }));
    try {
      await ok(s.admin.patch(`/api/admin/ai-connections/${id}`, { enabled: false }));
      expect(() => assertMayGenerate(ctxOf(s.adminUser.id))).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_NOT_READY' } }));
      expect((await ok(s.admin.get('/api/admin/ai-connections'))).pictures.reason).toBe('notReady');
    } finally {
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: null }));
    }
  });
});

describe('THM-9: picture budgets, counted in the limit transaction', () => {
  let id: string;
  const monthImages = () => usageOf(env.deps, id, null).monthImages;

  it('the month on the picture connection, the day per account and the build; a refusal counts nothing', async () => {
    id = await school('openai', ['gpt-image-1']);
    recordImageTest(env.db, rowOf(id), 'gpt-image-1', { image: true, imageReference: true }, env.clock.now());
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id, teacherPicturesAllowed: true, pictureMonthlyLimit: 6, pictureDailyLimit: 3, pictureBuildLimit: 4 }));
    try {
      const teacher = ctxOf(s.ayse.id);
      const admin = ctxOf(s.adminUser.id);
      expect(reservePictures(teacher, { count: 2 })).toMatchObject({ row: { id }, model: 'gpt-image-1' });
      expect(() => reservePictures(teacher, { count: 2 })).toThrow(expect.objectContaining({ code: 'RATE_LIMITED', details: { reason: 'AI_PICTURES_DAY_LIMIT', limit: 3 } }));
      reservePictures(teacher);
      expect(monthImages()).toBe(3);
      // The administrator made test pictures earlier today: give the day room for the rest.
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureDailyLimit: 50 }));
      // The build budget: the build's own count is read inside the same transaction.
      expect(() => reservePictures(admin, { count: 2, build: { used: () => 3 } })).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_BUILD_LIMIT', limit: 4 } }));
      reservePictures(admin, { count: 1, build: { used: () => 3 } });
      const { day } = reservePictures(admin, { count: 2 });
      expect(monthImages()).toBe(6);
      expect(() => reservePictures(admin)).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_MONTH_LIMIT', limit: 6 } }));
      expect(monthImages()).toBe(6);
      // Given back when nothing was charged; never below zero.
      refundPictures(env.deps, id, s.adminUser.id, day, 1);
      expect(monthImages()).toBe(5);
      refundPictures(env.deps, id, s.mehmet.id, day, 5);
      expect(monthImages()).toBe(5);
      // A teacher refused by the switch counts nothing.
      await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: false }));
      expect(() => reservePictures(ctxOf(s.mehmet.id))).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_TEACHERS_OFF' } }));
      expect(monthImages()).toBe(5);
      // The next day the day budget starts again; the month does not.
      env.clock.advance(24 * 60 * 60 * 1000);
      // Sessions do not survive a day of idleness: sign in again.
      await s.admin.login('root.admin');
      await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: true }));
      reservePictures(teacher);
      expect(() => reservePictures(teacher)).toThrow(expect.objectContaining({ details: { reason: 'AI_PICTURES_MONTH_LIMIT', limit: 6 } }));
      expect(usageOf(env.deps, id, s.ayse.id)).toMatchObject({ todayImages: 1, monthImages: 4 });
    } finally {
      await s.admin.login('root.admin');
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: null, teacherPicturesAllowed: false, pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 60 }));
    }
  });

  it('a refund goes to the day the picture was counted on, also when it comes after midnight', async () => {
    const cid = await school('openai', ['gpt-image-1']);
    const rows = () => env.db.select().from(aiConnectionUsage).where(and(eq(aiConnectionUsage.connectionId, cid), eq(aiConnectionUsage.userId, s.ayse.id))).all();
    const day = reservePicturesOn(env.deps, connectionSettings(env.db), cid, s.ayse.id, 2);
    expect(rows()).toEqual([expect.objectContaining({ localDate: day, images: 2 })]);
    // The provider refuses the call a day later: the earlier day gets the picture back, the new day is untouched.
    const tomorrow = { db: env.db, now: () => env.clock.now() + 24 * 60 * 60 * 1000 };
    refundPictures(tomorrow, cid, s.ayse.id, day, 1);
    expect(rows()).toEqual([expect.objectContaining({ localDate: day, images: 1 })]);
  });

  it('a failed call stays counted when it may have cost money', () => {
    expect(mayHaveCharged(new AiCallError('UNREACHABLE', null, false))).toBe(false);
    expect(mayHaveCharged(new AiCallError('BLOCKED', 400))).toBe(false);
    expect(mayHaveCharged(new AiCallError('TIMEOUT'))).toBe(true);
    expect(mayHaveCharged(new AiCallError('BLOCKED'))).toBe(true);
    expect(mayHaveCharged(new Error('a bug'))).toBe(true);
  });
});

/**
 * The classroom's last data on this device for an offline cold start (S26b, D-190; D-006, UX-11,
 * PIN-8): which queries are kept, for whom, how long, and when the copy is forgotten.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { getCustomTheme, removeCustomTheme } from '../../src/client/themes/registry.ts';
import { QueryClient } from '@tanstack/react-query';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createOfflineStore,
  installOfflineClassroom,
  isOfflineKey,
  restorable,
  isUnreachable,
  lockedMe,
  MAX_AGE_MS,
  restoreOfflineClassroom,
  setClassroomOpen,
  setOfflineStoreForTests,
  type OfflineStore,
} from '../../src/client/lib/offlineClassroom.ts';
import { ApiError } from '../../src/client/lib/api.ts';
import type { Me } from '../../src/client/lib/session.ts';

const teacher: Me = {
  kind: 'user',
  id: 'u-ayse',
  displayName: 'Ayşe Demo',
  role: 'teacher',
  locale: 'tr',
  textScale: 1,
  density: 'normal',
  mustChangePassword: false,
  hasPin: true,
  signInMethod: 'password',
  hasEmail: false,
  reauthFresh: true,
  classroomMode: false,
  pinUnlockedUntil: 123,
  pinUnlocked: true,
} as Me;
const roster = { students: [{ id: 's1', displayName: 'Deniz Örnek' }] };

let n = 0;
let clock = 1_700_000_000_000;
let store: OfflineStore;
const settle = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  n += 1;
  clock = 1_700_000_000_000;
  store = createOfflineStore({ dbName: `cc-offline-test-${n}`, now: () => clock });
  setOfflineStoreForTests(store);
});
afterEach(() => {
  setOfflineStoreForTests(null);
  store.close();
});

it('D3 registers a restored published theme without opening a picker, and does not extend its seven-day lifetime', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
  const key = ['themes', 'available'];
  const draftKey = ['sensitive', 'admin', 'theme-draft'];
  await store.saveSession(teacher);
  await store.saveQuery(teacher.id, key, { themes: [{ ...pkg, revision: 7, pictures: { pattern: { file: 'assets/pattern.webp' } }, assetHashes: { pattern: 'b'.repeat(64) } }] });
  await store.saveQuery(teacher.id, draftKey, { themes: [{ ...pkg, key: 'draft-harbour' }] });
  const qc = new QueryClient();
  try {
    await restoreOfflineClassroom(qc);
    expect(getCustomTheme('harbour')?.pictures.pattern).toBe(`/theme-assets/harbour/${'b'.repeat(64)}.webp`);
    expect(getCustomTheme('draft-harbour')).toBeUndefined();
    expect(qc.getQueryState(key)?.dataUpdatedAt).toBe(clock);
    removeCustomTheme('harbour');
    clock += MAX_AGE_MS + 1;
    await store.saveSession(teacher);
    await restoreOfflineClassroom(new QueryClient());
    expect(getCustomTheme('harbour')).toBeUndefined();
  } finally {
    removeCustomTheme('harbour');
  }
});

describe('which data is kept (D-190)', () => {
  it('keeps only classroom-safe keys the board and the start need', () => {
    for (const k of [
      ['classroom', 'contexts'],
      ['classroom', 'lesson', 'c1'],
      ['classroom', 'roster', 'c1', 'today'],
      ['classroom', 'lessons', 'active'],
      ['classroom', 'routines', 'c1'],
      ['classroom', 'avatars'],
      ['classroom', 'layout', 'c1'],
      ['classroom', 'lessonPrefs'],
      ['classroom', 'topics', 'c1'],
      ['classroom', 'assistant', 'today', 'c1'],
      ['classroom', 'classPoints', 'c1', 'l1'],
      ['themes', 'available'],
    ])
      expect(isOfflineKey(k), JSON.stringify(k)).toBe(true);
    for (const k of [
      ['sensitive', 'teacher', 'reports'],
      ['classroom', 'secret', 'l1'],
      ['classroom', 'studentCard', 'c1', 's1'],
      ['classroom', 'summary', 'l1'],
      ['classroom', 'assistant', 'week', 'c1'],
      ['classroom', 'achievements', 'c1', null],
      ['classroom', 'weather'],
      ['me'],
      ['public', 'signin'],
      ['themes', 'available', 'x'],
    ])
      expect(isOfflineKey(k), JSON.stringify(k)).toBe(false);
  });

  it('stores the account PIN-locked and in classroom mode (PIN-8)', () => {
    expect(lockedMe(teacher)).toMatchObject({ classroomMode: true, pinUnlocked: false, pinUnlockedUntil: null, reauthFresh: false });
  });

  it('counts a missing connection or a gateway error as unreachable, never an answer of the server', () => {
    expect(isUnreachable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isUnreachable(new ApiError(503, 'X', 'down'))).toBe(true);
    expect(isUnreachable(new ApiError(401, 'UNAUTHENTICATED', 'no'))).toBe(false);
    expect(isUnreachable(new ApiError(423, 'PIN_REQUIRED', 'no'))).toBe(false);
    expect(isUnreachable(new Error('x'))).toBe(false);
  });
});

describe('the store (D-190)', () => {
  it('loads what was saved for the account, the lesson state without its ETag', async () => {
    await store.saveSession(teacher);
    await store.saveQuery(teacher.id, ['classroom', 'roster', 'c1', 'today'], roster);
    await store.saveQuery(teacher.id, ['classroom', 'lesson', 'c1'], { etag: 'W/"7"', data: { lesson: null } });
    const snap = await store.load();
    expect(snap?.me).toMatchObject({ id: teacher.id, pinUnlocked: false });
    expect(snap?.queries.find((q) => q.queryKey[1] === 'roster')?.data).toEqual(roster);
    expect(snap?.queries.find((q) => q.queryKey[1] === 'lesson')?.data).toEqual({ etag: null, data: { lesson: null } });
  });

  it('never stores the Class Points change lines of a lesson state, so a reload shows no old minus (S38a, D-220, CPT-8)', async () => {
    await store.saveSession(teacher);
    const state = { totals: { s1: 2 }, recent: [{ batchId: 'b', label: { en: 'Did not listen' }, icon: 'x', value: -1, studentIds: ['s1'], ageMs: 5000 }], lastPlus: null, characterPictures: { s1: 'p1' } };
    await store.saveQuery(teacher.id, ['classroom', 'lesson', 'c1'], { etag: 'W/"7"', data: { lesson: null, classPoints: state } });
    const stored = (await store.load())?.queries.find((q) => q.queryKey[1] === 'lesson')?.data as { data: { classPoints: { totals: unknown; recent: unknown[] } } };
    expect(stored.data.classPoints.recent).toEqual([]);
    expect(stored.data.classPoints.totals).toEqual({ s1: 2 });
    // CPT-12: the offline board uses the ordinary avatars rather than persisting private art references.
    expect(stored.data.classPoints).not.toHaveProperty('characterPictures');
  });

  it('never stores the cues of steps reached either, so a reload does not celebrate an old step again (S38b, D-224)', async () => {
    await store.saveSession(teacher);
    const cue = { key: 'b:s1:st1', batchId: 'b', studentId: 's1', stepId: 'st1', kind: 'privilege', threshold: 2, label: { en: 'Sit next to a friend' }, ageMs: 100 };
    const state = { totals: { s1: 2 }, recent: [], lastPlus: null, steps: [{ id: 'st1', threshold: 2, kind: 'privilege', label: { en: 'Sit next to a friend' } }], reachedIds: { s1: ['st1'] }, reached: [cue] };
    await store.saveQuery(teacher.id, ['classroom', 'lesson', 'c1'], { etag: 'W/"7"', data: { lesson: null, classPoints: state } });
    const stored = (await store.load())?.queries.find((q) => q.queryKey[1] === 'lesson')?.data as { data: { classPoints: { reached: unknown[]; reachedIds: unknown; steps: unknown[] } } };
    expect(stored.data.classPoints.reached).toEqual([]);
    // The ladder and who has a row are not personal lines and stay: the offline give predicts from them.
    expect(stored.data.classPoints.reachedIds).toEqual({ s1: ['st1'] });
    expect(stored.data.classPoints.steps).toHaveLength(1);
  });

  it('keeps the give screen’s rules for an offline reload but never its named list of gives (Astra review 2026-11-30, D-220)', async () => {
    await store.saveSession(teacher);
    const rules = [{ id: 'r1', label: { en: 'Raised hand' }, icon: 'star', value: 1, archived: false }, { id: 'r2', label: { en: 'Did not listen' }, icon: 'bell', value: -1, archived: false }];
    const gives = [{ batchId: 'b', ruleId: 'r2', label: { en: 'Did not listen' }, icon: 'bell', value: -1, studentIds: ['s1'], undoable: true }];
    await store.saveQuery(teacher.id, ['classroom', 'classPoints', 'c1', 'l1'], { enabled: true, pointRules: rules, gives });
    const stored = (await store.load())?.queries.find((q) => q.queryKey[1] === 'classPoints')?.data;
    expect(stored).toEqual({ enabled: true, pointRules: rules, gives: [] });
  });

  it('a lesson state saved by an older build (no steps, no rows, no cues) comes back with them empty, so nothing throws (Astra review 2026-11-30)', async () => {
    const old = { etag: null, data: { lesson: null, classPoints: { totals: { s1: 1 }, recent: [], lastPlus: null } } };
    expect(restorable(['classroom', 'lesson', 'c1'], old)).toEqual({ etag: null, data: { lesson: null, classPoints: { totals: { s1: 1 }, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [] } } });
    // Other queries and a lesson without Class Points are untouched.
    const other = { contexts: [] };
    expect(restorable(['classroom', 'contexts'], other)).toBe(other);
    const none = { etag: null, data: { lesson: null, classPoints: null } };
    expect(restorable(['classroom', 'lesson', 'c1'], none)).toBe(none);
  });

  it('drops the imported themes an older build stored and keeps the rest; its own copy comes back (S58a)', async () => {
    const themes = { themes: [{ format: 'class-compass-theme', version: 1, key: 'old-look' }] };
    await store.saveSession(teacher);
    await store.saveQuery(teacher.id, ['classroom', 'roster', 'c1', 'today'], roster);
    await store.saveQuery(teacher.id, ['themes', 'available'], themes);
    expect((await store.load())?.queries.find((q) => q.queryKey[0] === 'themes')?.data).toEqual(themes);
    // The row as every older build wrote it: the same database, without the stamp.
    const db = new Dexie(`cc-offline-test-${n}`);
    await db.open();
    const table = db.table('queries');
    const key = JSON.stringify(['themes', 'available']);
    const old = (await table.get(key)) as Record<string, unknown>;
    expect(old.themes).toBeDefined();
    delete old.themes;
    await table.put(old);
    const snap = await store.load();
    expect(snap?.queries.map((q) => q.queryKey[1])).toEqual(['roster']);
    expect(await table.get(key)).toBeUndefined();
    db.close();
    await store.saveQuery(teacher.id, ['themes', 'available'], themes);
    expect((await store.load())?.queries).toHaveLength(2);
  });

  it('S61 keeps pre-update and motion-aware theme snapshots in separate offline keys', async () => {
    const legacy = ['themes', 'available'];
    const modern = [...legacy, 'motion'];
    const plain = { themes: [{ format: 'class-compass-theme', version: 2, key: 'quiet-bay' }] };
    const motion = { themes: [{ ...plain.themes[0], ambient: { density: 'many', moves: ['flap'] } }] };
    await store.saveSession(teacher);
    await store.saveQuery(teacher.id, modern, motion);
    // A tab still open on the previous release writes to its old key.
    await store.saveQuery(teacher.id, legacy, plain);
    const copies = (await store.load())?.queries;
    expect(copies?.find((q) => q.queryKey.length === 2)?.data).toEqual(plain);
    expect(copies?.find((q) => q.queryKey.length === 3)?.data).toEqual(motion);
    const qc = new QueryClient();
    await restoreOfflineClassroom(qc);
    expect(qc.getQueryData(modern)).toEqual(motion);
    expect(qc.getQueryData(legacy)).toBeUndefined();
  });

  it('keeps nothing for a query without a saved account, or of another account', async () => {
    await store.saveQuery(teacher.id, ['classroom', 'contexts'], { contexts: [] });
    expect(await store.load()).toBeNull();
    await store.saveSession(teacher);
    await store.saveQuery('u-other', ['classroom', 'contexts'], { contexts: [] });
    expect((await store.load())?.queries).toEqual([]);
  });

  it('forgets a copy older than 7 days', async () => {
    await store.saveSession(teacher);
    await store.saveQuery(teacher.id, ['classroom', 'contexts'], { contexts: [] });
    clock += MAX_AGE_MS - 1000;
    expect(await store.load()).not.toBeNull();
    clock += 2000;
    expect(await store.load()).toBeNull();
    clock -= 2000; // even a clock set back cannot bring it back: it is deleted
    expect(await store.load()).toBeNull();
  });

  it('another account signing in on this device clears the previous one’s data', async () => {
    await store.saveSession(teacher);
    await store.saveQuery(teacher.id, ['classroom', 'contexts'], { contexts: [] });
    await store.saveSession({ ...teacher, id: 'u-mehmet' });
    const snap = await store.load();
    expect(snap?.me.id).toBe('u-mehmet');
    expect(snap?.queries).toEqual([]);
  });
});

describe('following the query cache (D-190)', () => {
  it('copies classroom data only while the classroom is open, and restores it PIN-locked', async () => {
    const qc = new QueryClient();
    installOfflineClassroom(qc);
    qc.setQueryData(['me'], teacher);
    // Signed in through the server (not a manual write): the fetch path.
    await qc.fetchQuery({ queryKey: ['me'], queryFn: () => teacher, staleTime: 0 });
    await qc.fetchQuery({ queryKey: ['classroom', 'contexts'], queryFn: () => ({ contexts: [{ id: 'c1' }] }) });
    await settle();
    expect(await store.load()).toBeNull(); // not yet: the classroom was not open
    setClassroomOpen(true);
    await settle();
    await qc.fetchQuery({ queryKey: ['classroom', 'roster', 'c1', 'today'], queryFn: () => roster });
    await qc.fetchQuery({ queryKey: ['sensitive', 'teacher', 'notes'], queryFn: () => ({ notes: ['private'] }) });
    await qc.fetchQuery({ queryKey: ['classroom', 'secret', 'l1'], queryFn: () => ({ studentId: 's1' }) });
    await settle();
    setClassroomOpen(false);

    const fresh = new QueryClient();
    const me = await restoreOfflineClassroom(fresh);
    expect(me).toMatchObject({ id: teacher.id, pinUnlocked: false, classroomMode: true });
    expect(fresh.getQueryData(['me'])).toEqual(me);
    expect(fresh.getQueryData(['classroom', 'contexts'])).toEqual({ contexts: [{ id: 'c1' }] });
    expect(fresh.getQueryData(['classroom', 'roster', 'c1', 'today'])).toEqual(roster);
    expect(fresh.getQueryData(['sensitive', 'teacher', 'notes'])).toBeUndefined();
    expect(fresh.getQueryData(['classroom', 'secret', 'l1'])).toBeUndefined();
  });

  it('forgets the copy when the device is signed out (sign-out, or a 401 after a revoked session)', async () => {
    const qc = new QueryClient();
    installOfflineClassroom(qc);
    setClassroomOpen(true);
    await qc.fetchQuery({ queryKey: ['me'], queryFn: () => teacher });
    await qc.fetchQuery({ queryKey: ['classroom', 'contexts'], queryFn: () => ({ contexts: [] }) });
    await settle();
    expect(await store.load()).not.toBeNull();
    // resetSignedOut writes the signed-out state by hand.
    qc.setQueryData(['me'], null);
    await settle();
    expect(await store.load()).toBeNull();
    setClassroomOpen(false);
  });

  it('a restored copy does not renew its own age: only the server confirming the session does', async () => {
    const qc = new QueryClient();
    installOfflineClassroom(qc);
    setClassroomOpen(true);
    await qc.fetchQuery({ queryKey: ['me'], queryFn: () => teacher });
    await settle();
    setClassroomOpen(false);
    const savedAt = (await store.load())!.savedAt;

    clock += 3 * 24 * 60 * 60 * 1000;
    const offline = new QueryClient();
    installOfflineClassroom(offline);
    await restoreOfflineClassroom(offline);
    setClassroomOpen(true);
    await settle();
    expect((await store.load())!.savedAt).toBe(savedAt);

    // Back online: the server answers, the copy is renewed.
    await offline.fetchQuery({ queryKey: ['me'], queryFn: () => teacher, staleTime: 0 });
    await settle();
    expect((await store.load())!.savedAt).toBe(clock);
    setClassroomOpen(false);
  });

  it('nothing to restore gives null (the route then waits for the server as before)', async () => {
    expect(await restoreOfflineClassroom(new QueryClient())).toBeNull();
  });
});

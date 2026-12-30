/**
 * Theme approvals by email (S56h, D-351; THM-13; owner 2026-12-03: "admin theme approvals should be
 * emailed"). A teacher's proposal writes the administrators' notice `themeApproval` and emails every
 * active administrator with an address and the switch on, in each one's language, once per waiting draft;
 * enabling (approving) or deleting (declining) the draft tells the teacher who proposed it with the
 * personal notice `themeDecided` and an email; nothing when an administrator decides their own draft.
 * Mail goes through the test-only file transport (the one `CC_TEST_MAIL_DIR` selects), so every message
 * is read back as it would leave. Fictional people and addresses only (`example.org`).
 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tx } from '../../src/server/db/client.ts';
import { customThemes, notifications, users } from '../../src/server/db/schema.ts';
import { createFileMailer } from '../../src/server/lib/mailer.ts';
import { digestContent } from '../../src/server/modules/notifications/digest.ts';
import { notifyThemeApproval, setThemeEmailReporter, themeEmailsIdle } from '../../src/server/modules/notifications/themeEmails.ts';
import { saveBundleDraft, validOrThrow } from '../../src/server/modules/themes/service.ts';
import { Client, makeEnv, seedUser, TEST_ORIGIN, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

const HARBOUR = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, unknown>;
const themeWith = (key: string, en = 'Autumn Leaves', tr = 'Sonbahar Yaprakları') => JSON.stringify({ ...HARBOUR, key, name: { en, tr } });

interface Mail { to: string; subject: string; html: string; text: string }

let env: TestEnv;
let s: School;
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cc-theme-mail-'));
  env = await makeEnv({}, { mailer: createFileMailer(dir) });
  s = await buildSchool(env);
});
afterEach(async () => {
  await themeEmailsIdle();
  await env.app.close();
  await rm(dir, { recursive: true, force: true });
});

/** Every email the file transport wrote so far, oldest first. */
async function mails(): Promise<Mail[]> {
  await themeEmailsIdle();
  const files = (await readdir(dir)).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(dir, f), 'utf8')) as Mail));
}

const setUser = (id: string, values: Partial<typeof users.$inferInsert>) => env.db.update(users).set(values).where(eq(users.id, id)).run();
const rowsOf = (userId: string, category: 'themeApproval' | 'themeDecided') =>
  env.db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.category, category))).all();
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/gu)].map((m) => m[1]!.replaceAll('&amp;', '&'));

/** The administrator's theme approval switch in an Emails page view (S56i, D-352). */
const themeApprovalOn = (view: { kinds: Array<{ kind: string; on: boolean }> }) => view.kinds.find((k) => k.kind === 'themeApproval')?.on;

/** Four more administrators beside root.admin: Turkish with an address, no address, disabled, switch off. */
async function admins() {
  setUser(s.adminUser.id, { email: 'root.admin@example.org', locale: 'en' });
  const tr = await seedUser(env, 'admin', 'tr.admin');
  setUser(tr.id, { email: 'tr.admin@example.org', locale: 'tr' });
  const noAddress = await seedUser(env, 'admin', 'plain.admin');
  const disabled = await seedUser(env, 'admin', 'gone.admin');
  setUser(disabled.id, { email: 'gone.admin@example.org', disabledAt: env.clock.now() });
  const quiet = await seedUser(env, 'admin', 'quiet.admin');
  setUser(quiet.id, { email: 'quiet.admin@example.org' });
  const quietClient = new Client(env);
  await quietClient.login('quiet.admin');
  // The switch is on the Emails page (S56i, D-352).
  expect(themeApprovalOn(await ok(quietClient.put('/api/account/emails', { kinds: { themeApproval: false } })))).toBe(false);
  return { tr, noAddress, disabled, quiet, quietClient };
}

describe('a teacher proposes a theme: administrators are told (S56h, D-351, THM-13)', () => {
  it('emails every active administrator with an address and the switch on, each in their language, with one same-origin button to the draft', async () => {
    const a = await admins();
    env.clock.advance(1000);
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    const sent = await mails();
    expect(sent.map((m) => m.to).sort()).toEqual(['root.admin@example.org', 'tr.admin@example.org']);
    const en = sent.find((m) => m.to === 'root.admin@example.org')!;
    const tr = sent.find((m) => m.to === 'tr.admin@example.org')!;
    expect(en.subject).toBe('Class Compass: a theme waits for your approval');
    expect(tr.subject).toBe('Sınıf Pusulası: onayınızı bekleyen bir tema var');
    expect(en.text).toContain('Autumn Leaves');
    expect(en.text).toContain('Test ayse.teacher');
    expect(tr.text).toContain('Sonbahar Yaprakları');
    for (const m of sent) {
      expect(m.html.startsWith('<!doctype html>')).toBe(true);
      // The button opens the draft on Admin → Themes; every link stays on the app's own origin.
      expect(hrefs(m.html)).toContain(`${TEST_ORIGIN}/admin/themes?draft=teacher-autumn`);
      for (const h of hrefs(m.html)) expect(new URL(h).origin).toBe(TEST_ORIGIN);
      // Never the package: no colours, sounds or art from it.
      expect(m.html).not.toMatch(/#[0-9a-f]{6}\b.*harbour|"colors"|"sounds"|<svg/iu);
      expect(m.text).not.toContain('"format"');
    }
    // The in-app notice: every active administrator (switch or not, address or not), never the disabled one.
    for (const id of [s.adminUser.id, a.tr.id, a.noAddress.id, a.quiet.id]) expect(rowsOf(id, 'themeApproval')).toHaveLength(1);
    expect(rowsOf(a.disabled.id, 'themeApproval')).toEqual([]);
    expect(rowsOf(s.ayse.id, 'themeApproval')).toEqual([]);
  });

  it('AC1/A3/AC2: a new wait on a live theme sends a new-version message and keeps the old proposal separate after key reuse', async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org', locale: 'en' });
    const maker = await seedUser(env, 'admin', 'theme.maker');
    const key = 'teacher-autumn';
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith(key) }));
    const first = (await ok(s.admin.get('/api/admin/notifications'))).items[0];
    expect(await mails()).toHaveLength(1);
    await ok(s.admin.post(`/api/admin/themes/${key}/enable`));
    const { pkg, report } = validOrThrow(themeWith(key, 'Autumn Version Two', 'Sonbahar İkinci Sürüm'));
    const ctx = { ...env.deps, actor: { type: 'user', id: maker.id, role: 'admin' } as const, user: maker, session: null, student: null, ip: '192.0.2.10' };
    saveBundleDraft(ctx, pkg, report, [], 1);
    const revisionEmail = (await mails()).filter((m) => m.to === 'root.admin@example.org')[1];
    expect(revisionEmail?.text).toContain('Autumn Version Two');
    expect(revisionEmail?.text).toContain('The published version has not changed');
    expect(revisionEmail?.text).not.toMatch(/no class sees|delete it|ayse.teacher|teacher hears/iu);
    const notices = (await ok(s.admin.get('/api/admin/notifications'))).items;
    expect(notices.find((n: { id: string }) => n.id !== first.id)).toMatchObject({
      person: null, theme: { name: { en: 'Autumn Version Two' }, status: 'pending' },
    });
    await ok(s.admin.req('DELETE', `/api/admin/themes/${key}`, { confirm: key }));
    await ok(s.teacherB.post('/api/teacher/themes/drafts', { source: themeWith(key, 'Restored by another teacher') }));
    const again = (await ok(s.admin.get('/api/admin/notifications'))).items;
    expect(again.find((n: { id: string }) => n.id === first.id)).toMatchObject({
      person: { id: s.ayse.id }, theme: { name: { en: 'Autumn Leaves' }, status: null },
    });
  });

  it('the notice reads back with the theme now and the teacher who proposed it, allow-listed; it is done once the draft is decided', async () => {
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    const list = await ok(s.admin.get('/api/admin/notifications'));
    expect(list.items).toHaveLength(1);
    const [item] = list.items;
    expect(Object.keys(item).sort()).toEqual(['category', 'count', 'createdAt', 'detail', 'id', 'localDate', 'person', 'read', 'theme', 'updatedAt']);
    expect(item).toMatchObject({
      category: 'themeApproval', read: false, detail: null,
      person: { id: s.ayse.id, displayName: 'Test ayse.teacher' },
      theme: { key: 'teacher-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' }, status: 'draft' },
    });
    expect(list.unread).toBe(1);
    env.clock.advance(1000);
    await ok(s.admin.post('/api/admin/themes/teacher-autumn/enable'));
    const after = await ok(s.admin.get('/api/admin/notifications'));
    expect(after.items[0]).toMatchObject({ read: true, theme: { status: 'enabled' } });
    expect(after.unread).toBe(0);
    // Once deleted, the notice still reads: no state, but the name and the proposer from the audit records.
    await ok(s.admin.req('DELETE', '/api/admin/themes/teacher-autumn', { confirm: 'teacher-autumn' }));
    const gone = (await ok(s.admin.get('/api/admin/notifications'))).items[0];
    expect(gone.theme).toEqual({ key: 'teacher-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' }, status: null });
    expect(gone.person).toEqual({ id: s.ayse.id, displayName: 'Test ayse.teacher' });
    // Teachers cannot read the administrators' notices or set their switch (S56i, D-352: the Emails page refuses another role's kind).
    expect((await s.teacherA.get('/api/admin/notifications')).status).toBe(403);
    expect((await s.teacherA.put('/api/account/emails', { kinds: { themeApproval: false } })).status).toBe(403);
  });

  it('one email per waiting draft: a repeated event for the same wait, an administrator replacing the draft or reading the notice sends none', async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    const waitingSince = env.clock.now();
    expect(await mails()).toHaveLength(1);
    env.clock.advance(60_000);
    await ok(s.admin.post('/api/admin/notifications/read', { all: true }));
    // A later approval point (S59's revision of a draft that still waits) passes the start of the same wait.
    notifyThemeApproval(env.deps, { themeKey: 'teacher-autumn', waitingSince, actorUserId: s.ayse.id });
    await ok(s.admin.req('PUT', '/api/admin/themes/teacher-autumn', { revision: 1, source: themeWith('teacher-autumn', 'Autumn Leaves 2', 'Sonbahar 2') }));
    expect(await mails()).toHaveLength(1);
    // A new wait (the draft was declined and proposed again) is a new email.
    await ok(s.admin.req('DELETE', '/api/admin/themes/teacher-autumn', { confirm: 'teacher-autumn' }));
    env.clock.advance(60_000);
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    expect(await mails()).toHaveLength(2);
  });

  it("an administrator's own import tells nobody; the dispatch re-reads everything, so a theme that no longer waits sends nothing", async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    const other = await seedUser(env, 'admin', 'other.admin');
    setUser(other.id, { email: 'other.admin@example.org' });
    await ok(s.admin.post('/api/admin/themes', { source: themeWith('admin-winter', 'Winter', 'Kış') }));
    expect(rowsOf(other.id, 'themeApproval')).toEqual([]);
    // No such theme (a write that rolled back): the notice is written, the email is not sent.
    notifyThemeApproval(env.deps, { themeKey: 'never-saved', waitingSince: env.clock.now(), actorUserId: null });
    expect(rowsOf(other.id, 'themeApproval')).toHaveLength(1);
    expect(await mails()).toEqual([]);
  });

  it('escapes a hostile theme name and teacher name in the HTML (D-316)', async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    setUser(s.ayse.id, { displayName: '<b onmouseover="x">Ayşe</b>' });
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('hostile', '<img src=x onerror=alert(1)>', '"><script>1</script>') }));
    const [mail] = await mails();
    expect(mail!.html).not.toContain('<img src=x');
    expect(mail!.html).not.toContain('<b onmouseover');
    expect(mail!.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(mail!.text).toContain('<img src=x onerror=alert(1)>');
  });

  it('a failed send is tried once and logs the fixed code theme_email_failed, never the address or the error (D-351)', async () => {
    await env.app.close();
    let attempts = 0;
    env = await makeEnv({}, { mailer: { send: () => { attempts += 1; return Promise.reject(new Error('smtp down for root.admin@example.org')); } } });
    s = await buildSchool(env);
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    const codes: unknown[][] = [];
    setThemeEmailReporter((...args: unknown[]) => void codes.push(args));
    try {
      await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
      await themeEmailsIdle();
      expect(attempts).toBe(1);
      expect(codes).toEqual([['theme_email_failed']]);
      expect(rowsOf(s.adminUser.id, 'themeApproval')).toHaveLength(1);
    } finally {
      setThemeEmailReporter(() => {});
    }
  });

  it('works without a mailer: the notice is written and nothing is sent', async () => {
    await env.app.close();
    env = await makeEnv({}, { mailer: null });
    s = await buildSchool(env);
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    expect(rowsOf(s.adminUser.id, 'themeApproval')).toHaveLength(1);
    expect(await ok(s.admin.get('/api/account/emails'))).toMatchObject({ emailReady: false, hasEmail: true });
    expect(themeApprovalOn(await ok(s.admin.get('/api/account/emails')))).toBe(true);
    expect(await mails()).toEqual([]);
  });
});

describe("the administrator's email switch (S56h, D-351)", () => {
  it('defaults to on, is stored per account, and a teacher-side save never resets it', async () => {
    // Since S56i (D-352) on the Emails page; the S56h endpoint pair is gone.
    const view = await ok(s.admin.get('/api/account/emails'));
    expect(view).toMatchObject({ emailReady: true, hasEmail: false });
    expect(themeApprovalOn(view)).toBe(true);
    expect(themeApprovalOn(await ok(s.admin.put('/api/account/emails', { kinds: { themeApproval: false } })))).toBe(false);
    expect((await s.admin.put('/api/account/emails', { kinds: { themeApproval: 'no' } })).status).toBe(400);
    expect(themeApprovalOn(await ok(s.admin.get('/api/account/emails')))).toBe(false);
    expect((await s.admin.get('/api/admin/notification-settings')).status).toBe(404);
    // A1: a previously open notification tab cannot restore a switch or student names.
    await ok(s.teacherA.put('/api/account/emails', { kinds: { digest: true }, digest: { includeNames: true } }));
    const stale = await ok(s.teacherA.get('/api/teacher/notification-settings'));
    await ok(s.teacherA.put('/api/account/emails', { kinds: { digest: false }, digest: { includeNames: false } }));
    const refused = await s.teacherA.put('/api/teacher/notification-settings', { ...stale, categories: { goalCreated: false } });
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('EMAIL_SETTINGS_CHANGED');
    expect(await ok(s.teacherA.get('/api/teacher/notification-settings'))).toMatchObject({
      categories: stale.categories, digest: { enabled: false, includeNames: false },
    });
    // The teacher's own settings keep both theme email switches when a save leaves them out.
    const before = await ok(s.teacherA.get('/api/teacher/notification-settings'));
    expect(before).toMatchObject({ themeDecidedEmail: true, lessonAutoEndedEmail: true });
    await ok(s.teacherA.put('/api/account/emails', { kinds: { themeDecided: false } }));
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: {}, digest: before.digest }));
    expect((await ok(s.teacherA.get('/api/teacher/notification-settings'))).themeDecidedEmail).toBe(false);
  });
});

describe('the teacher hears the decision (S56h, D-351, THM-13)', () => {
  beforeEach(() => {
    setUser(s.ayse.id, { email: 'ayse.teacher@example.org', locale: 'en' });
    setUser(s.mehmet.id, { email: 'mehmet.teacher@example.org', locale: 'tr' });
  });

  it('approved: a notice in "Your themes" and an email with a button to Class settings; the administrators’ notices are done', async () => {
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    env.clock.advance(60_000);
    await ok(s.admin.post('/api/admin/themes/teacher-autumn/enable'));
    const sent = await mails();
    expect(sent.map((m) => m.to)).toEqual(['ayse.teacher@example.org']);
    expect(sent[0]!.subject).toBe('Class Compass: your theme was approved');
    expect(sent[0]!.text).toContain('Autumn Leaves');
    expect(hrefs(sent[0]!.html)).toContain(`${TEST_ORIGIN}/teacher/classes`);
    for (const h of hrefs(sent[0]!.html)) expect(new URL(h).origin).toBe(TEST_ORIGIN);
    const list = await ok(s.teacherA.get('/api/teacher/notifications'));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ category: 'themeDecided', student: null, context: null, students: null, read: false, theme: { key: 'teacher-autumn', decision: 'approved', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' } } });
    expect((await ok(s.teacherA.get('/api/teacher/notifications?group=themes'))).items).toHaveLength(1);
    expect((await ok(s.teacherA.get('/api/teacher/notifications?group=lessons'))).items).toEqual([]);
    expect((await ok(s.teacherA.get('/api/teacher/notifications/count'))).unread).toBe(1);
    // Only the proposer sees it.
    expect((await ok(s.teacherB.get('/api/teacher/notifications'))).items).toEqual([]);
    expect(rowsOf(s.adminUser.id, 'themeApproval')[0]!.readAt).not.toBeNull();
    // Disabling it later is not a decision on a draft: nothing more.
    await ok(s.admin.post('/api/admin/themes/teacher-autumn/disable'));
    expect(await mails()).toHaveLength(1);
  });

  it('declined (deleted): the email says so in Turkish with a button to the Assistant; the notice keeps the name the draft had', async () => {
    await ok(s.teacherB.post('/api/teacher/themes/drafts', { source: themeWith('mehmet-draft', 'Rainy Day', 'Yağmurlu Gün') }));
    env.clock.advance(60_000);
    await ok(s.admin.req('DELETE', '/api/admin/themes/mehmet-draft', { confirm: 'mehmet-draft' }));
    const [mail] = await mails();
    expect(mail).toMatchObject({ to: 'mehmet.teacher@example.org', subject: 'Sınıf Pusulası: temanız onaylanmadı' });
    expect(mail!.text).toContain('Yağmurlu Gün');
    expect(hrefs(mail!.html)).toContain(`${TEST_ORIGIN}/teacher/ai-assistant`);
    const [item] = (await ok(s.teacherB.get('/api/teacher/notifications'))).items;
    expect(item).toMatchObject({ category: 'themeDecided', theme: { key: 'mehmet-draft', decision: 'declined', name: { en: 'Rainy Day', tr: 'Yağmurlu Gün' } } });
  });

  it('the teacher’s switches: email off keeps the notice; the category off writes neither; a disabled teacher gets nothing', async () => {
    await ok(s.teacherA.put('/api/account/emails', { kinds: { themeDecided: false } }));
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('quiet-one') }));
    await ok(s.admin.post('/api/admin/themes/quiet-one/enable'));
    expect(rowsOf(s.ayse.id, 'themeDecided')).toHaveLength(1);
    await ok(s.teacherA.put('/api/account/emails', { kinds: { themeDecided: true } }));
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: { themeDecided: false } }));
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('silent-one') }));
    await ok(s.admin.post('/api/admin/themes/silent-one/enable'));
    expect(rowsOf(s.ayse.id, 'themeDecided')).toHaveLength(1);
    await ok(s.teacherB.post('/api/teacher/themes/drafts', { source: themeWith('left-school') }));
    setUser(s.mehmet.id, { disabledAt: env.clock.now() });
    await ok(s.admin.req('DELETE', '/api/admin/themes/left-school', { confirm: 'left-school' }));
    expect(rowsOf(s.mehmet.id, 'themeDecided')).toEqual([]);
    expect(await mails()).toEqual([]);
  });

  it('the daily digest counts the decision like any notice the teacher has on, as it counts lessonAutoEnded (D-351)', async () => {
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    env.clock.advance(60_000);
    await ok(s.admin.post('/api/admin/themes/teacher-autumn/enable'));
    const content = digestContent(env.deps, s.ayse.id, 0);
    expect(content.byCategory).toEqual({ themeDecided: 1 });
    expect(content.byStudent).toEqual([]);
    expect(digestContent(env.deps, s.mehmet.id, 0).total).toBe(0);
  });

  it("nothing when the administrator decides their own draft or one an administrator imported", async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    await ok(s.admin.post('/api/admin/themes', { source: themeWith('admin-winter', 'Winter', 'Kış') }));
    await ok(s.admin.post('/api/admin/themes/admin-winter/enable'));
    await ok(s.admin.post('/api/admin/themes', { source: themeWith('admin-spring', 'Spring', 'Bahar') }));
    await ok(s.admin.req('DELETE', '/api/admin/themes/admin-spring', { confirm: 'admin-spring' }));
    expect(env.db.select().from(notifications).where(eq(notifications.category, 'themeDecided')).all()).toEqual([]);
    expect(await mails()).toEqual([]);
  });

  it('mail waits for the commit: a write that rolls back after queuing sends nothing (D-315 style dispatch)', async () => {
    setUser(s.adminUser.id, { email: 'root.admin@example.org' });
    await ok(s.teacherA.post('/api/teacher/themes/drafts', { source: themeWith('teacher-autumn') }));
    expect(await mails()).toHaveLength(1);
    await ok(s.admin.req('DELETE', '/api/admin/themes/teacher-autumn', { confirm: 'teacher-autumn' }));
    env.clock.advance(60_000);
    // The same draft proposed again, but the write fails after the helper queued the email.
    expect(() =>
      tx(env.db, () => {
        env.db.insert(customThemes).values({ key: 'teacher-autumn', packageJson: JSON.parse(themeWith('teacher-autumn')), reportJson: {}, status: 'draft', bytes: 1, createdBy: s.ayse.id, updatedBy: s.ayse.id, createdAt: env.clock.now(), updatedAt: env.clock.now() }).run();
        notifyThemeApproval(env.deps, { themeKey: 'teacher-autumn', waitingSince: env.clock.now(), actorUserId: s.ayse.id });
        throw new Error('rolled back');
      }),
    ).toThrow('rolled back');
    // The first proposal's email and the teacher's "not approved" email; no second one to the administrator.
    expect((await mails()).map((m) => m.to)).toEqual(['root.admin@example.org', 'ayse.teacher@example.org']);
  });
});

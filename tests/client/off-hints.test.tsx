// @vitest-environment jsdom
/**
 * S45 item 7 (D-233): a teacher-facing control that depends on a switch somebody else owns is replaced
 * by a calm note (`OffHint`) that says what is off and who can turn it on; it is never left out without
 * a word. Component tests for the main places, and two source guards: every school media switch has a
 * place that explains it, and no hint is built into a screen the class or a student sees.
 * Fictional data only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { MEDIA_MODULES, type MediaModule } from '../../src/shared/modules.ts';

let answers: Record<string, unknown> = {};
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string; method: string }) => {
    const a = answers[`${ep.method} ${ep.path}`];
    return a === undefined ? new Promise(() => undefined) : Promise.resolve(a);
  },
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ invalidate: () => Promise.resolve() }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));

const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ME_KEY } = await import('../../src/client/lib/session.ts');
const { OffHint } = await import('../../src/client/ui/OffHint.tsx');
const { TeacherStudentsPage } = await import('../../src/client/routes/teacher/Classes.tsx');
const { EvidenceOffHint } = await import('../../src/client/routes/teacher/Goals.tsx');
const { AvatarsPage } = await import('../../src/client/modules/avatars/AvatarsPage.tsx');
const { OwnAiConnectionsSection, AiConnectionsAdminSection } = await import('../../src/client/routes/AiConnections.tsx');
const School = await import('../../src/shared/contracts/school.ts');
const Students = await import('../../src/shared/contracts/students.ts');
const Av = await import('../../src/shared/contracts/avatars.ts');
const { en } = await import('../../src/shared/i18n/areas/staff/en.ts');
const { tr } = await import('../../src/shared/i18n/areas/staff/tr.ts');

const me = { id: 'u1', role: 'teacher', displayName: 'Deniz Öğretmen', classroomMode: false, pinUnlocked: true, locale: 'en' };
const key = (ep: { method: string; path: string }) => `${ep.method} ${ep.path}`;

function wrap(node: ReactNode, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_KEY, me);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

const media = (on: Partial<Record<MediaModule, boolean>> = {}) => Object.fromEntries(MEDIA_MODULES.map((m) => [m, on[m] ?? false]));
const context = { id: 'ctx1', classId: 'c1', className: '3-A', subjectId: 's1', subjectName: { en: 'English', tr: 'İngilizce' }, timezone: 'Europe/Istanbul', modules: {} };
const contexts = (on: Partial<Record<MediaModule, boolean>> = {}) => ({ contexts: [context], media: media(on), available: {}, timeUpClip: false });
const student = { id: 'st1', fullName: 'Ada Yıldız', initials: 'AY', avatarHue: 120, photoUrl: null, studentNumber: '12', enrolledFrom: '2026-09-14' };

beforeEach(() => {
  answers = {};
});
afterEach(cleanup);

describe('S45 item 7: OffHint', () => {
  it('is a note, not an alert: what is off, then who can turn it on', () => {
    wrap(<OffHint who="adminModules">{en['catalog.sampleOff']}</OffHint>);
    const note = screen.getByRole('note');
    expect(note.textContent).toBe(`${en['catalog.sampleOff']} ${en['offHint.who.adminModules']}`);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(note.className).toBe('cc-off-hint');
  });

  it('every owner of a switch has its sentence in English and Turkish', () => {
    for (const who of ['admin', 'adminModules', 'adminAi', 'teacher', 'you'] as const) {
      const k = `offHint.who.${who}` as const;
      expect(en[k]).toBeTruthy();
      expect(tr[k]).toBeTruthy();
      expect(tr[k]).not.toBe(en[k]);
      cleanup();
      wrap(<OffHint who={who}>{tr['catalog.sampleOff']}</OffHint>, 'tr');
      expect(screen.getByRole('note').textContent).toContain(tr[k]);
    }
  });
});

describe('S45 item 7: Students page and the student photos switch', () => {
  it('photos off: one note above the list instead of a photo button in every row', async () => {
    answers[key(School.myContexts)] = contexts();
    answers[key(Students.teacherRoster)] = { students: [student] };
    wrap(<TeacherStudentsPage />);
    const hint = await screen.findByTestId('photos-off-hint');
    expect(hint.textContent).toBe(`${en['students.photo.off']} ${en['offHint.who.adminModules']}`);
    expect(await screen.findByText('Ada Yıldız')).toBeTruthy();
    expect(screen.queryByText(en['students.photo.add'])).toBeNull();
    expect(screen.getAllByTestId('photos-off-hint')).toHaveLength(1);
  });

  it('photos on: the photo button, no note', async () => {
    answers[key(School.myContexts)] = contexts({ 'media.studentPhotos': true });
    answers[key(Students.teacherRoster)] = { students: [student] };
    wrap(<TeacherStudentsPage />);
    expect(await screen.findByText(en['students.photo.add'])).toBeTruthy();
    expect(screen.queryByTestId('photos-off-hint')).toBeNull();
  });

  it('nothing is said before the school switches are known', () => {
    wrap(<TeacherStudentsPage />);
    expect(screen.queryByTestId('photos-off-hint')).toBeNull();
  });
});

describe('S45 item 7: evidence kinds the school switched off (teacher Goals page)', () => {
  it('names only the kinds that are off, in one note', () => {
    wrap(<EvidenceOffHint media={{ photos: false, audio: false, documents: true, video: false }} />);
    const hint = screen.getByTestId('evidence-off-hint');
    expect(hint.textContent).toBe(`Adding pictures, voice recordings, and videos is switched off for this school. ${en['offHint.who.adminModules']}`);
  });

  it('Turkish reads as a sentence', () => {
    wrap(<EvidenceOffHint media={{ photos: true, audio: false, documents: true, video: false }} />, 'tr');
    expect(screen.getByTestId('evidence-off-hint').textContent).toBe(`Bu okulda ses kaydı ve video ekleme kapalı. ${tr['offHint.who.adminModules']}`);
  });

  it('every kind on: no note', () => {
    const { container } = wrap(<EvidenceOffHint media={{ photos: true, audio: true, documents: true, video: true }} />);
    expect(container.textContent).toBe('');
  });
});

describe('S45 item 7: Avatars page and the own pictures switch', () => {
  const settings = (picturesAvailable: boolean) => ({ locked: false, fallback: 'generated', uploads: false, picturesAvailable });

  it('own pictures off for the school: a note in place of the switch', async () => {
    answers[key(School.myContexts)] = contexts();
    answers[key(Av.getAvatarSettings)] = settings(false);
    wrap(<AvatarsPage search={{}} />);
    const hint = await screen.findByTestId('avatar-uploads-off-hint');
    expect(hint.textContent).toBe(`${en['avatar.uploadsOff']} ${en['offHint.who.adminModules']}`);
    expect(screen.queryByText(en['avatar.uploads'])).toBeNull();
  });

  it('own pictures on for the school: the switch, no note', async () => {
    answers[key(School.myContexts)] = contexts({ 'media.avatarPictures': true });
    answers[key(Av.getAvatarSettings)] = settings(true);
    wrap(<AvatarsPage search={{}} />);
    expect(await screen.findByText(en['avatar.uploads'])).toBeTruthy();
    expect(screen.queryByTestId('avatar-uploads-off-hint')).toBeNull();
  });
});

describe('S45 item 7: Profile and teachers’ own assistant connections', () => {
  it('not allowed: a note says so and who can allow it; allowed: the Add button', async () => {
    const C = await import('../../src/shared/contracts/aiConnections.ts');
    answers[key(C.ownAiConnections)] = { allowed: false, connections: [], schoolDefault: null, chatgptAvailable: false, proof: 'none' };
    wrap(<OwnAiConnectionsSection />);
    const hint = await screen.findByTestId('ai-own-off-hint');
    expect(within(hint).getByText(/An administrator can turn it on under AI tools\./u)).toBeTruthy();
    expect(screen.queryByTestId('ai-conn-add')).toBeNull();
    cleanup();
    answers[key(C.ownAiConnections)] = { allowed: true, connections: [], schoolDefault: null, chatgptAvailable: false, proof: 'none' };
    wrap(<OwnAiConnectionsSection />);
    expect(await screen.findByTestId('ai-conn-add')).toBeTruthy();
    expect(screen.queryByTestId('ai-own-off-hint')).toBeNull();
  });
});

describe('S60 (THM-9): Admin → AI tools → Theme pictures ships dark with a note', () => {
  const admin = (pictures: { ready: boolean; reason: string | null }) => ({
    connections: [],
    settings: { defaultConnectionId: null, defaultModel: null, teacherConnectionsAllowed: false, pictureConnectionId: null, pictureModel: null, teacherPicturesAllowed: false, pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 60 },
    chatgptAvailable: false,
    personalConnections: 0,
    pictures: { ...pictures, monthImages: 0 },
  });

  it('no tested picture connection: a calm note says what is missing, without "an administrator can turn it on" (the reader is that administrator)', async () => {
    const C = await import('../../src/shared/contracts/aiConnections.ts');
    answers[key(C.aiConnectionsAdmin)] = admin({ ready: false, reason: 'notTested' });
    wrap(<AiConnectionsAdminSection />);
    const hint = await screen.findByTestId('ai-pictures-off-hint');
    expect(hint.getAttribute('role')).toBe('note');
    expect(hint.className).toBe('cc-off-hint');
    expect(hint.textContent).toContain('the picture model has not passed “Test picture generation”');
    expect(screen.getByTestId('ai-pictures').textContent).toContain('“Test picture generation” makes two small test pictures');
    expect(hint.textContent).not.toContain(en['offHint.who.adminAi']);
  });
});

// ---------------------------------------------------------------- source guards
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Where a teacher is told that a school media switch is off: the file that renders the `OffHint` and
 * the text in it that ties the hint to the switch. A new `media.*` key must be added here (the type
 * and the test below say so), which means: find the teacher screen that loses a control and explain it.
 */
const MEDIA_HINTS: Record<MediaModule, { file: string; needle: string }> = {
  'media.studentPhotos': { file: 'src/client/routes/teacher/Classes.tsx', needle: "t('students.photo.off')" },
  'media.evidencePhotos': { file: 'src/client/routes/teacher/Goals.tsx', needle: "'photos'" },
  'media.evidenceAudio': { file: 'src/client/routes/teacher/Goals.tsx', needle: "'audio'" },
  'media.evidenceDocuments': { file: 'src/client/routes/teacher/Goals.tsx', needle: "'documents'" },
  'media.evidenceVideo': { file: 'src/client/routes/teacher/Goals.tsx', needle: "'video'" },
  'media.avatarPictures': { file: 'src/client/modules/avatars/AvatarsPage.tsx', needle: "t('avatar.uploadsOff')" },
  // The "My characters" page of Class Points (the picture upload).
  'media.characterPictures': { file: 'src/client/modules/classPoints/CharacterLibrary.tsx', needle: 'uploadsEnabled' },
};

describe('S45 item 7: the rule is guarded', () => {
  it('every school media switch has a teacher screen that says it is off', () => {
    expect(Object.keys(MEDIA_HINTS).sort()).toEqual([...MEDIA_MODULES].sort());
    for (const m of MEDIA_MODULES) {
      const { file, needle } = MEDIA_HINTS[m];
      const src = read(file);
      expect(src.includes('<OffHint'), `${m}: ${file} renders an OffHint`).toBe(true);
      expect(src.includes(needle), `${m}: ${file} holds ${needle}`).toBe(true);
    }
  });

  it('no hint is built into a screen the class or a student sees', () => {
    const classFacing = ['src/client/student', 'src/client/board', 'src/client/scorer', 'src/client/modules/lessons/board', 'src/client/modules/goals'];
    const walk = (dir: string): string[] =>
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/u.test(e.name) ? [`${dir}/${e.name}`] : []));
    const using = classFacing.flatMap(walk).filter((f) => read(f).includes('OffHint'));
    expect(using).toEqual([]);
  });
});

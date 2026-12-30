/** S62: contract fixtures for tests that must not call a provider or need the S61 server. */
import { vi } from 'vitest';
import * as B from '../src/shared/contracts/themeBuilds.ts';
import { AppError } from '../src/server/lib/errors.ts';
import * as http from '../src/server/lib/http.ts';

export const BUILD_TOOLS = ['theme_build_change', 'theme_build_make', 'theme_build_save', 'theme_build_start', 'theme_build_status'];
export const BUILD_ID = 'test-fox-build';
export const SHA_MARKER = 'af'.repeat(32);
export const BYTE_MARKER = 'RklDVElPTkFMUElDVFVSRQ==';
export const PICTURE_URL_MARKER = `/api/admin/theme-builds/${BUILD_ID}/pictures/mascot.idle/${SHA_MARKER}.webp`;
export const BUILD_TEXTS = { mascot: 'A fox with a yellow scarf', scene: 'An autumn forest', style: 'Soft watercolours' };

export function mockThemeBuildEndpoints() {
  const real = http.registeredHandler;
  const b: B.ThemeBuild = {
    id: BUILD_ID, key: 'test-fox', name: { en: 'Test Fox', tr: 'Deneme Tilkisi' },
    version: 7, ready: 1, working: 1, total: 6, savedRevision: null, createdAt: 0, updatedAt: 0,
    package: { key: 'test-fox', scheme: 'light', format: 'fixture', version: 1, bytes: BYTE_MARKER, url: PICTURE_URL_MARKER },
    texts: { ...BUILD_TEXTS },
    pictures: [
      { id: 'mascot.idle', state: 'ready', choice: 'own', sha: SHA_MARKER, origin: 'uploaded', failure: null, note: '', prompt: PICTURE_URL_MARKER, reference: null, attempts: 0 },
      { id: 'pattern', state: 'empty', choice: 'base', sha: null, origin: null, failure: null, note: '', prompt: null, reference: null, attempts: 0 },
      { id: 'texture', state: 'making', choice: 'base', sha: null, origin: null, failure: null, note: '', prompt: null, reference: null, attempts: 1 },
      { id: 'topBand', state: 'failed', choice: 'base', sha: null, origin: null, failure: 'uncertain', note: BYTE_MARKER, prompt: null, reference: null, attempts: 1 },
      { id: 'scene.strip', state: 'empty', choice: 'base', sha: null, origin: 'derived', failure: null, note: '', prompt: null, reference: null, attempts: 0 },
      { id: 'scene.back', state: 'empty', choice: 'base', sha: null, origin: null, failure: null, note: '', prompt: null, reference: null, attempts: 0 },
    ],
    used: 3, limit: 20, maker: 'opaque-picture-maker', left: { today: 17, month: 147, build: 17 }, bandColor: null,
  };
  let notReady: 'noConnection' | 'notReady' | 'notTested' | null = null;
  const make = vi.fn<(input: { id: string; opId: string; pictures: string[]; version: number; maker: string }) => B.ThemeBuild>(() => b);
  const create = vi.fn((input: { texts: B.BuildTexts }) => {
    if (input.texts.mascot.includes('Fictionalname')) throw new AppError('VALIDATION', `NAME_IN_PROMPT: Fictionalname ${PICTURE_URL_MARKER}`, { reason: 'NAME_IN_PROMPT' });
    return b;
  });
  const change = vi.fn(() => b);
  const save = vi.fn(() => ({
    theme: null,
    report: {
      ok: false, key: b.key,
      errors: [{ code: 'SCHEMA', path: 'pictures.mascot.idle', message: `Check the image at ${PICTURE_URL_MARKER}.` }],
      warnings: [],
      stats: { bytes: 0 },
    },
  }));
  const spy = vi.spyOn(http, 'registeredHandler').mockImplementation((app, ep) => {
    if (ep === B.listThemeBuilds) return () => ({ builds: [b], notReady });
    if (ep === B.getThemeBuild) return () => b;
    if (ep === B.createThemeBuild) return (_ctx, input) => create(input as Parameters<typeof create>[0]);
    if (ep === B.updateThemeBuild || ep === B.updateBuildPicture) return change;
    if (ep === B.makeBuildPictures) return (_ctx, input) => make(input as Parameters<typeof make>[0]);
    if (ep === B.saveThemeBuild) return save;
    return real(app, ep);
  });
  return { b, make, create, change, save, setNotReady: (value: typeof notReady | 'noConnection' | 'notReady' | 'notTested') => { notReady = value; }, restore: () => spy.mockRestore() };
}

/**
 * Picture fixture page (/dev/avatar-fixtures, signed-in users only; S53, D-313). `e2e/avatar-fixtures.spec.ts`
 * calls `window.__ccAvatarFixture(state, px)` for each of the owner's 54 approved renders (the manifest's own
 * options, which include the forehead eye of a person the creator cannot make), reads the pixels back and
 * compares them with the approved pictures. Draws with the default theme's colours (this page sits in the
 * default theme). Catalogue keys only; no student data.
 */
import { useEffect } from 'react';
import type { State } from '../avatars/compose.ts';

declare global {
  interface Window {
    __ccAvatarFixture?: (state: State, px: number) => Promise<string | null>;
  }
}

export function AvatarFixturesPage() {
  useEffect(() => {
    let alive = true;
    void import('../avatars/render.ts').then((r) => {
      if (!alive) return;
      const host = document.body;
      window.__ccAvatarFixture = async (state, px) => {
        const canvas = await r.renderState(state, r.paletteOf(host), px, false);
        return canvas ? canvas.toDataURL('image/png') : null;
      };
      document.body.dataset.avatarFixtures = 'ready';
    });
    return () => {
      alive = false;
      delete window.__ccAvatarFixture;
      delete document.body.dataset.avatarFixtures;
    };
  }, []);
  return <main data-testid="avatar-fixtures" />;
}

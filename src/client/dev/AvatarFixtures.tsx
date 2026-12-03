/**
 * Picture fixture page (/dev/avatar-fixtures, signed-in users only; S53, D-313). `e2e/avatar-fixtures.spec.ts`
 * calls `window.__ccAvatarFixture(state, px)` for each of the owner's 54 approved renders (the manifest's own
 * options, which include the forehead eye of a person the creator cannot make), reads the pixels back and
 * compares them with the approved pictures. Draws with the manifest's own palette (the colours the renders were made with), whatever theme is active. Catalogue keys only; no student data.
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
    void Promise.all([import('../avatars/render.ts'), import('../avatars/compose.ts')]).then(([r, c]) => {
      if (!alive) return;
      window.__ccAvatarFixture = async (state, px) => {
        const canvas = await r.renderState(state, c.MANIFEST_PALETTE, px, false);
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

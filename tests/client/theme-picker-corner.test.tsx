// @vitest-environment jsdom
/** The picker tile of a picture theme shows one of its own pictures in a corner (S57b, D-332; THM-2, THM-3). */
import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { removeCustomTheme, setCustomTheme, THEMES } from '../../src/client/themes/registry.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';
import { ThemePreview } from '../../src/client/ui/ThemePreview.tsx';

const KEY = 'corner-sample';
const show = (def: ThemeDefinition, compact = true) => {
  setCustomTheme({ ...def, key: KEY });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider locale="en">
        <ThemePreview theme={KEY} compact={compact} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return container.querySelector<HTMLImageElement>('.cc-preview__corner');
};

afterEach(() => {
  cleanup();
  removeCustomTheme(KEY);
});

describe('the corner picture of a picker tile', () => {
  const { pictures } = THEMES.deepsea;

  it('is the theme’s corner accent, decorative', () => {
    const img = show(THEMES.deepsea)!;
    expect(img.getAttribute('src')).toBe(pictures!['frame.cornerAccent']);
    expect([img.alt, img.getAttribute('aria-hidden'), img.dataset.crop]).toEqual(['', 'true', undefined]);
  });

  it('is a crop of the scene when the theme has no corner accent, and nothing without either', () => {
    const img = show({ ...THEMES.deepsea, pictures: { ...pictures, 'frame.cornerAccent': undefined } })!;
    expect(img.getAttribute('src')).toBe(pictures!['scene.back']);
    expect(img.dataset.crop).toBe('');
    cleanup();
    expect(show({ ...THEMES.deepsea, pictures: { 'mascot.idle': pictures!['mascot.idle'] } })).toBeNull();
  });

  it('is only on the compact tile, and never on a drawn theme', () => {
    expect(show(THEMES.deepsea, false)).toBeNull();
    cleanup();
    expect(show(THEMES.classroom)).toBeNull();
  });
});

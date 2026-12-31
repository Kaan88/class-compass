/**
 * The parts of the theme package vocabulary that the shared themes contract names: the report's issue
 * codes (S14g, D-158) and the key slug. In a file of their own (S26c, D-191) because every page that
 * shows an imported theme loads that contract (`publicCustomTheme`), the student page too, while the
 * package schema (`schema.ts`) and the checks (`validate.ts`) are needed only when a package is drawn
 * (a lazy chunk), checked or stored. `schema.ts` and `validate.ts` re-export them.
 */
import { z } from 'zod';
import { THEME_SLUG } from '../themes.ts';

export const THEME_ISSUE_CODES = [
  'TOO_LARGE',
  'NOT_JSON',
  'SCHEMA',
  'KEY_BUILTIN',
  'BASE_REMOVED',
  'CONTRAST',
  'HUE',
  'SOUND',
  'SILENT',
  'BUNDLE',
  'SCRIM_DEFAULT',
  'TILE_LEFT_OUT',
  // S58a (D-338): fields of packages from before the theme update that are read and left out.
  'ART_DROPPED',
  'FRAME_DROPPED',
  'AMBIENT_DROPPED',
  'MASCOT_FROM_BASE',
  'BUILD_PARTIAL_MASCOT',
  'BUILD_REUSE_IDLE_MASCOT',
  'BUILD_GROUND_LEFT_OUT',
  'DECO_DROPPED',
] as const;
export type ThemeIssueCode = (typeof THEME_ISSUE_CODES)[number];

export const ThemeSlug = z.string().regex(THEME_SLUG, 'a slug: 3-32 lower-case letters, digits and single hyphens, starting with a letter');

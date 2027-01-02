/**
 * Theme packages (S14g, D-158): administrators import, preview, enable, disable, export and delete
 * themes made as JSON packages (`shared/themePackage`). Enabled packages are offered next to the
 * built-in themes for classes and the Super Speakers board.
 */
import { z } from 'zod';
import { THEME_ISSUE_CODES, ThemeSlug } from '../themePackage/contractParts.ts';
import { THEME_KEYS } from '../themes.ts';
import { SHA256 } from '../themePackage/bundle.ts';
import { endpoint, Empty, pii } from './define.ts';

export const CUSTOM_THEME_STATUSES = ['draft', 'enabled', 'disabled'] as const;
/**
 * Drafts a teacher may have waiting at once (S27d, D-196): a teacher proposes a package through the AI
 * assistant (or an AI app with `themes:draft`); an administrator looks at it, enables or deletes it.
 */
export const THEME_DRAFTS_PER_TEACHER = 5;
/**
 * All teachers' waiting drafts together (S27d review, D-196; 409 `THEME_DRAFTS_SCHOOL_LIMIT`). They do
 * not count against `PACKAGE_LIMITS.maxCustomThemes` for administrators' imports, so teachers can never
 * block those.
 */
export const THEME_DRAFTS_PER_SCHOOL = 10;
export type CustomThemeStatus = (typeof CUSTOM_THEME_STATUSES)[number];

/**
 * `path`, `message` and the texts in `params` may quote the package (an unknown field's name), and a package can be
 * an attached file the AI model only saw filtered, so they are free text for the name filter (D-161). The keys of
 * `params` are the app's own words.
 */
const Issue = z.object({
  code: z.enum(THEME_ISSUE_CODES),
  path: z.string().meta(pii('teacherText')),
  message: z.string().meta(pii('teacherText')),
  params: z.record(z.string(), z.union([z.string().meta(pii('teacherText')), z.number()])).optional().meta(pii('none')),
});
export const ThemeReport = z.object({
  ok: z.boolean(),
  key: z.string().nullable(),
  errors: z.array(Issue),
  warnings: z.array(Issue),
  stats: z.object({ bytes: z.number() }),
});
export type ThemeReportDto = z.infer<typeof ThemeReport>;

/**
 * A stored package as the server sends it. It passed `ThemePackage` when it was imported; the client
 * parses it again with `StoredThemePackage` before drawing anything (an older package may lack colour
 * tokens added later, which then come from its base theme).
 */
export const PackageDto = z
  .object({ format: z.string(), version: z.number(), key: z.string() })
  .catchall(z.unknown());
export type PackageDto = z.infer<typeof PackageDto>;

const Labels = z.object({ en: z.string(), tr: z.string() }).meta(pii('label'));
export const CustomThemeSummary = z.object({
  key: z.string(),
  status: z.enum(CUSTOM_THEME_STATUSES),
  name: Labels,
  base: z.enum(THEME_KEYS),
  /** Classes whose stored theme is this key (they fall back to the default while it is not enabled). */
  classCount: z.number().int(),
  /** The Super Speakers board uses it. */
  board: z.boolean(),
  warnings: z.number().int(),
  bytes: z.number().int(),
  revision: z.number().int().optional(),
  publishedRevision: z.number().int().nullable().optional(),
  pendingRevision: z.number().int().nullable().optional(),
  returned: z.literal(true).optional(),
  bundle: z.boolean().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  /** The teacher who proposed it as a draft (S27d, D-196); null for a package an administrator imported. */
  proposedBy: z.object({ id: z.string(), name: z.string().meta(pii('staffName')) }).nullable(),
});
export type CustomThemeSummary = z.infer<typeof CustomThemeSummary>;

/** The package file text (JSON). Kept as text so the size and JSON syntax are checked like a file. */
const Source = z.object({ source: z.string().min(1).max(700_000) });
const KeyParam = z.object({ key: ThemeSlug });
const Revision = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const ExactRevision = KeyParam.extend({ revision: Revision });
const SelectRevision = KeyParam.extend({ revision: Revision.optional() });

export const listCustomThemes = endpoint({
  method: 'GET',
  path: '/api/admin/themes',
  access: 'admin',
  input: Empty,
  output: z.object({ themes: z.array(CustomThemeSummary), limit: z.number().int(), assetBytes: z.number().int().optional() }),
  mcp: { scope: 'themes:write', tool: 'list_custom_themes', readOnly: true, description: 'Administrators: the imported theme packages (key, names, base theme, status draft/enabled/disabled, how many classes use each, warnings). Use export_theme for a package itself. No personal data.' },
});
export const getCustomTheme = endpoint({
  method: 'GET',
  path: '/api/admin/themes/:key',
  access: 'admin',
  input: SelectRevision,
  output: z.object({ summary: CustomThemeSummary, package: PackageDto, report: ThemeReport, selectedRevision: z.number().int(), reviewDigest: z.string().regex(SHA256) }),
});
/** Checks a package without saving anything: the report, and the package when it has no errors. */
export const validateCustomTheme = endpoint({
  method: 'POST',
  path: '/api/admin/themes/validate',
  access: 'admin',
  input: Source,
  output: z.object({ report: ThemeReport, package: PackageDto.nullable(), exists: z.boolean(), existingRevision: Revision.nullable() }),
});
/** Saves a package that has no errors as a new draft (audited). */
export const createCustomTheme = endpoint({ method: 'POST', path: '/api/admin/themes', access: 'admin', input: Source, output: CustomThemeSummary });
/**
 * A teacher proposes a package (S27d, D-196): saved as a draft that records the teacher, exactly like an
 * administrator's import but never enabled or assigned; at most `THEME_DRAFTS_PER_TEACHER` waiting
 * drafts per teacher (409 `THEME_DRAFT_LIMIT`) and `THEME_DRAFTS_PER_SCHOOL` from all teachers together
 * (409 `THEME_DRAFTS_SCHOOL_LIMIT`). Used by the AI tool `import_theme_draft` for teachers.
 */
export const proposeCustomTheme = endpoint({ method: 'POST', path: '/api/teacher/themes/drafts', access: 'teacher', input: Source, output: CustomThemeSummary });
/** Replaces the package of an existing theme with the same key; its status stays (audited). */
export const replaceCustomTheme = endpoint({ method: 'PUT', path: '/api/admin/themes/:key', access: 'admin', input: ExactRevision.extend(Source.shape), output: CustomThemeSummary });
export const enableCustomTheme = endpoint({ method: 'POST', path: '/api/admin/themes/:key/enable', access: 'admin', input: KeyParam, output: CustomThemeSummary });
/** Classes and the board keep the key and show the default theme until it is enabled again (audited). */
export const disableCustomTheme = endpoint({ method: 'POST', path: '/api/admin/themes/:key/disable', access: 'admin', input: KeyParam, output: CustomThemeSummary });
/** Deletes the theme; its classes and the board move to the default theme (typed confirmation, audited). */
export const deleteCustomTheme = endpoint({
  method: 'DELETE',
  path: '/api/admin/themes/:key',
  access: 'admin',
  input: KeyParam.extend({ confirm: z.string() }),
  output: z.object({ ok: z.literal(true), movedClasses: z.number().int(), movedBoard: z.boolean() }),
});

/** Enabled imported themes, for the theme pickers (signed-in teachers and administrators). */
export const availableThemes = endpoint({ method: 'GET', path: '/api/themes/available', access: 'user', input: z.object({ motion: z.enum(['1', '2']).optional() }), output: z.object({ themes: z.array(PackageDto) }) });
/**
 * One enabled theme package (public: the classroom, student page, board and scorer app draw a class or
 * board theme with it; it holds no school data). A draft, disabled or unknown key answers 404.
 */
export const publicCustomTheme = endpoint({ method: 'GET', path: '/api/themes/custom/:key', access: 'public', input: KeyParam.extend({ pair: z.enum(['1', '2']).optional() }), output: PackageDto.extend({ idleCelebrationPair: z.boolean().optional() }) });

const Asset = KeyParam.extend({ sha: z.string().regex(SHA256) });
export const themePicture = endpoint({ method: 'GET', path: '/theme-assets/:key/:sha.webp', access: 'public', input: z.object({ key: z.string(), sha: z.string() }), output: Empty });
export const adminThemePicture = endpoint({ method: 'GET', path: '/api/admin/themes/:key/revisions/:revision/pictures/:sha.webp', access: 'admin', concealImageAccess: true, input: Asset.extend({ revision: Revision }), output: Empty });
export const teacherThemePicture = endpoint({ method: 'GET', path: '/api/teacher/themes/:key/revisions/:revision/pictures/:sha.webp', access: 'teacher', concealImageAccess: true, input: Asset.extend({ revision: Revision }), output: Empty });
export const importThemeBundle = endpoint({
  method: 'POST', path: '/api/admin/themes/bundle', access: 'admin',
  input: z.object({ replaceRevision: Revision.optional(), replaceKey: ThemeSlug.optional() }), output: CustomThemeSummary,
});
export const exportThemeBundle = endpoint({ method: 'GET', path: '/api/admin/themes/:key/bundle', access: 'admin', input: SelectRevision, output: Empty });
export const publishThemeRevision = endpoint({
  method: 'POST', path: '/api/admin/themes/:key/publish', access: 'admin',
  input: ExactRevision.extend({ reviewed: z.literal(true), reviewDigest: z.string().regex(SHA256) }), output: CustomThemeSummary,
});
export const sendBackThemeRevision = endpoint({
  method: 'POST', path: '/api/admin/themes/:key/send-back', access: 'admin',
  input: ExactRevision.extend({ note: z.string().trim().min(1).max(500).refine((note) => !/[\p{Cc}\p{Cf}]/u.test(note.replace(/[\n\r\u200D]/gu, ''))) }), output: CustomThemeSummary,
});
export const rollbackThemeRevision = endpoint({
  method: 'POST', path: '/api/admin/themes/:key/rollback', access: 'admin',
  input: ExactRevision.extend({ reviewed: z.literal(true) }), output: CustomThemeSummary,
});

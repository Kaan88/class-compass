/**
 * Theme builds (S61, D-345, D-346; THM-10): an administrator makes the pictures of a new theme slot by slot on the
 * school's picture connection, looks at them, and saves the result as a draft on Admin → Themes, where publishing
 * stays the existing human step (`publishThemeRevision`). Teachers may work on their own builds (D-366).
 *
 * A build holds a recolour package (colours, frame, sounds), texts about its look, and one entry per picture.
 * Making pictures costs money: jobs are rows written before anything is sent, and a paid call is never sent twice.
 */
import { z } from 'zod';
import { SHA256, type PictureManifest, type PictureRef } from '../themePackage/bundle.ts';
import { THEME_KEYS } from '../themes.ts';
import { ThemeSlug } from '../themePackage/contractParts.ts';
import { LookPath, LookSettings, OptionalLookField, OPTIONAL_LOOK_FIELDS } from '../themePackage/customLook.ts';
import { HexColor, Sounds, Typography } from '../themePackage/schema.ts';
import { ThemeOutlineSchema } from '../themePackage/frame.ts';
import { MASCOT_SLOTS, PICTURE_SLOTS, SPRITE_SLOTS } from '../themePackage/slots.ts';
import { endpoint, Empty, pii } from './define.ts';
import { CustomThemeSummary, PackageDto, ThemeReport } from './themes.ts';

/** Sprite slots are made three at a time: `ambient.sprites.0` to `.2`, the ids `bundlePictures` uses. */
export const BUILD_SPRITES = 3;
export const BUILD_PICTURES: readonly string[] = PICTURE_SLOTS.flatMap((slot) =>
  (SPRITE_SLOTS as readonly string[]).includes(slot) ? Array.from({ length: BUILD_SPRITES }, (_, i) => `${slot}.${i}`) : [slot],
);
/** Cut from the scene by the app, never asked from the provider. */
export const DERIVED_PICTURES: readonly string[] = ['scene.strip'];
export const pictureTakesExtraWords = (id: string) => id !== 'texture' && !DERIVED_PICTURES.includes(id);
export const BuildPictureId = z.string().max(64).refine((id) => BUILD_PICTURES.includes(id), 'Unknown picture');

/** The saved slot a resumed build started from. */
export function savedPictureRef(pictures: PictureManifest | undefined, id: string): PictureRef | undefined {
  const slot = id.replace(/\.\d+$/u, '');
  const entry = pictures?.[slot];
  return (Array.isArray(entry) ? entry[savedSpriteIndex(entry, id)] : entry) as PictureRef | undefined;
}

export const savedSpriteIndex = (entry: PictureRef[], id: string) =>
  entry.findIndex((ref, index) => (ref.spriteIndex ?? index) === Number(id.at(-1)));

export function savedPictureId(pictures: PictureManifest | undefined, id: string) {
  const entry = pictures?.[id.replace(/\.\d+$/u, '')];
  return Array.isArray(entry) ? id.slice(0, -1) + savedSpriteIndex(entry, id) : id;
}
export const savedPictureChoice = (ref: PictureRef | undefined): BuildPicture['choice'] => ref ? 'from' in ref ? 'base' : 'own' : 'none';

export const BUILD_TEXT_LIMITS = { mascot: 300, scene: 300, style: 500, note: 300 } as const;
export const BUILD_TEXT_FIELDS = ['mascot', 'scene', 'style', 'note'] as const;
export const BuildTextField = z.enum(BUILD_TEXT_FIELDS);
export type BuildTextField = z.infer<typeof BuildTextField>;

export const BuildTexts = z.object({
  /** Who the mascot is, e.g. "a small red fox with a blue scarf". The same words go with every pose. */
  mascot: z.string().trim().min(1).max(BUILD_TEXT_LIMITS.mascot).meta(pii('teacherText')),
  /** The place the scene shows. */
  scene: z.string().trim().min(1).max(BUILD_TEXT_LIMITS.scene).meta(pii('teacherText')),
  /** How everything is drawn (materials, light, colours). */
  style: z.string().trim().min(1).max(BUILD_TEXT_LIMITS.style).meta(pii('teacherText')),
});
export type BuildTexts = z.infer<typeof BuildTexts>;

/**
 * `empty`: nothing yet. `queued`, `making`: a job is waiting or running. `ready`: a picture to look at.
 * `failed`: the last job failed (an earlier picture, if any, stays chosen).
 * Failures: `cutOff`: the subject or painted ground reaches the source picture edge. `makerChanged`: the picture connection or
 * its model is not the confirmed one any more; nothing was sent.
 */
export const BUILD_PICTURE_STATES = ['empty', 'queued', 'making', 'ready', 'failed'] as const;
export const BUILD_FAILURES = ['blocked', 'provider', 'budget', 'notReady', 'unusable', 'uncertain', 'cancelled', 'keyRejected', 'rateLimited', 'badModel', 'cutOff', 'makerChanged'] as const;
/** What the theme uses for a picture: its own one, the base theme's, or nothing (plain). */
export const BUILD_CHOICES = ['own', 'base', 'none'] as const;

export const BuildPicture = z.object({
  id: z.string().meta(pii('none')),
  state: z.enum(BUILD_PICTURE_STATES),
  choice: z.enum(BUILD_CHOICES),
  /** The maker chose the built-in picture, rather than just seeing it as a fallback. */
  baseChosen: z.literal(true).optional(),
  /** The current own picture (`themeBuildPicture`), or null. */
  sha: z.string().nullable().meta(pii('none')),
  origin: z.enum(['generated', 'uploaded', 'derived']).nullable(),
  /** Inferred from the currently selected file, not a move set by the teacher. */
  autoFlap: z.literal(true).optional(),
  failure: z.enum(BUILD_FAILURES).nullable(),
  /** Build page only: opaque id of the last refused source thumbnail. */
  refusedFile: z.uuid().optional().meta(pii('none')),
  /** Extra words for this one picture. */
  note: z.string().meta(pii('teacherText')),
  /** Exactly what is sent when this picture is made now; null for derived pictures. */
  prompt: z.string().nullable().meta(pii('teacherText')),
  /** Whether the picture it should match (resting mascot, empty counter) goes along now; null when it needs none. */
  reference: z.enum(['sent', 'missing']).nullable(),
  /** Opaque identifier of the exact reference or dependency quoted to the administrator. */
  referenceKey: z.string().optional().meta(pii('none')),
  /** Server-composed alternative for a confirmation that buys the anchor in the same batch. */
  withAnchor: z.object({
    id: z.string().meta(pii('none')),
    prompt: z.string().meta(pii('teacherText')),
    reference: z.enum(['sent', 'missing']),
  }).optional(),
  /** How often it was made. */
  attempts: z.number().int(),
  /** The last two paid attempts after the last upload were picture refusals. */
  repeatedRefusal: z.boolean().optional(),
});
export type BuildPicture = z.infer<typeof BuildPicture>;

/** Use this after limiting the batch: a reference to a future job is only valid if it is also confirmed. */
export function quoteBuildPictures<T extends Pick<BuildPicture, 'id' | 'withAnchor'>>(pictures: T[]) {
  const included = new Set(pictures.map((p) => p.id));
  return pictures.map((p) => p.withAnchor && included.has(p.withAnchor.id)
    ? { ...p, prompt: p.withAnchor.prompt, reference: p.withAnchor.reference, referenceKey: `batch:${p.withAnchor.id}` }
    : p);
}

export function samePictureQuote(
  a: Pick<BuildPicture, 'id' | 'prompt' | 'state' | 'reference' | 'referenceKey' | 'choice' | 'baseChosen' | 'sha' | 'attempts'>,
  b: BuildPicture,
): boolean {
  return a.id === b.id && a.prompt === b.prompt && a.state === b.state && a.reference === b.reference &&
    a.referenceKey === b.referenceKey && a.choice === b.choice && a.baseChosen === b.baseChosen && a.sha === b.sha && a.attempts === b.attempts;
}

export const ThemeBuildSummary = z.object({
  id: z.string().meta(pii('none')),
  key: z.string().meta(pii('none')),
  name: z.object({ en: z.string(), tr: z.string() }).meta(pii('label')),
  /** Grows with every change, also when a job ends. */
  version: z.number().int(),
  builtinCopy: z.literal(true).optional(),
  keepsBuiltinPictures: z.literal(true).optional(),
  ready: z.number().int(),
  working: z.number().int(),
  total: z.number().int(),
  /** The draft it was last saved as, or null. */
  savedRevision: z.number().int().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type ThemeBuildSummary = z.infer<typeof ThemeBuildSummary>;
const PictureLimits = z.object({ today: z.number().int().nonnegative(), month: z.number().int().nonnegative(), build: z.number().int().nonnegative(), teacherMonth: z.number().int().nonnegative().optional() });
export const BuildPicturesLeft = PictureLimits.extend({ limits: PictureLimits.optional() });
export type BuildPicturesLeft = z.infer<typeof BuildPicturesLeft>;
export const picturesAvailable = ({ today, month, build, teacherMonth = Infinity }: BuildPicturesLeft) => Math.min(today, month, build, teacherMonth);
export const PICTURE_LIMIT_BLOCKS = ['today', 'month', 'build', 'teacherMonth', 'todayLimit', 'monthLimit', 'teacherMonthLimit'] as const;
export function pictureLimitBlock(left: BuildPicturesLeft, needed: number): (typeof PICTURE_LIMIT_BLOCKS)[number] | null {
  if (needed <= picturesAvailable(left)) return null;
  // Waiting won't help when the configured limit itself is too small.
  if (left.limits && needed > left.limits.build) return 'build';
  if (needed > (left.limits?.teacherMonth ?? Infinity)) return 'teacherMonthLimit';
  if (needed > (left.limits?.month ?? Infinity)) return 'monthLimit';
  if (needed > (left.limits?.today ?? Infinity)) return 'todayLimit';
  const first = picturesAvailable(left);
  return first === left.build ? 'build' : first === left.teacherMonth ? 'teacherMonth' : first === left.month ? 'month' : 'today';
}
export const paidThemePictures = (look: { scheme: 'light' | 'dark' }) =>
  BUILD_PICTURES.filter((id) => !DERIVED_PICTURES.includes(id) && pictureOffered(id, look));
/** A source slot keeps its current choice and saved reference; null forces the theme's base. */
export function buildMascotPlan(own: (id: string) => boolean) {
  const idle = own('mascot.idle');
  const usesBase = !idle && MASCOT_SLOTS.some(own);
  return {
    usesBase,
    reusesIdle: idle && MASCOT_SLOTS.some((pose) => !own(pose)),
    source: (pose: string) => usesBase ? null : idle && !own(pose) ? 'mascot.idle' : pose,
  };
}

/** Slots that can use a generated resting mascot as a provider reference, not a payment guard. */
export const needsIdleMascot = (picture: string) => picture !== 'mascot.idle' && (picture.startsWith('mascot.') || picture.startsWith('illustration.'));

/** Pictures that are worth making for this look: a card texture is never readable on a dark theme. */
export const pictureOffered = (picture: string, look: { scheme: 'light' | 'dark' }) => !(picture === 'texture' && look.scheme === 'dark');

const TeacherReviewState = z.enum(['making', 'waiting', 'published', 'declined', 'superseded', 'returned']);
export const ThemeBuild = ThemeBuildSummary.extend({
  lookNeedsSave: z.boolean().optional(),
  teacherReview: TeacherReviewState.optional(),
  ownerName: z.string().nullable().optional().meta(pii('staffName')),
  teacherOwned: z.literal(true).optional(),
  package: PackageDto,
  copyMotion: z.object({ original: LookSettings.shape.ambient.unwrap().nullable(), pins: z.array(LookPath) }).optional(),
  texts: BuildTexts,
  pictures: z.array(BuildPicture),
  /** Paid pictures this build has used, and the most it may use. */
  used: z.number().int(),
  limit: z.number().int(),
  left: BuildPicturesLeft,
  /** Stands for the picture connection and model used now (opaque, not their names); null when none is ready. */
  maker: z.string().max(64).nullable().meta(pii('none')),
  olderThanDraft: z.literal(true).optional().meta(pii('none')),
  bandColor: z.string().regex(/^#[0-9a-f]{6}$/u).nullable().meta(pii('none')),
});
export type ThemeBuild = z.infer<typeof ThemeBuild>;

const Id = z.object({ id: z.string().min(1).max(64) });
const Picture = Id.extend({ picture: BuildPictureId });
/** A recolour package as JSON text, as `createCustomTheme` takes it (400 `THEME_INVALID` with the errors). */
const Source = z.string().min(1).max(700_000);

export const listThemeBuilds = endpoint({
  method: 'GET', path: '/api/admin/theme-builds', access: 'admin', input: Empty,
  output: z.object({
    builds: z.array(ThemeBuildSummary.extend({ ownerName: z.string().nullable().optional().meta(pii('staffName')), teacherOwned: z.literal(true).optional(), guided: z.literal(true).optional(), used: z.number().int().optional() })),
    /** Why pictures cannot be made now (the reasons of `pictureReadiness`), or null when they can. */
    notReady: z.enum(['noConnection', 'notReady', 'notTested']).nullable(),
  }),
});
export const getThemeBuild = endpoint({ method: 'GET', path: '/api/admin/theme-builds/:id', access: 'admin', background: true, input: Id, output: ThemeBuild });
/** Starts a build; nothing is sent to a provider. 409 `THEME_KEY_TAKEN`; 400 `NAME_IN_PROMPT`. */
export const createThemeBuild = endpoint({ method: 'POST', path: '/api/admin/theme-builds', access: 'admin', input: z.object({ source: Source, texts: BuildTexts }), output: ThemeBuild });
const BuiltinCopyInput = z.strictObject({ key: z.enum(THEME_KEYS), opId: z.uuid() });
/** Starts a free working copy from the server's built-in look. No picture or review action. */
export const copyBuiltinTheme = endpoint({ method: 'POST', path: '/api/admin/theme-builds/copy', access: 'admin', input: BuiltinCopyInput, output: Id });
export const resumeThemeBuild = endpoint({
  method: 'POST', path: '/api/admin/theme-builds/resume', access: 'admin',
  input: z.object({ key: ThemeSlug, revision: z.number().int().positive(), lookOnly: z.boolean().optional() }), output: ThemeBuild,
});
export const updateThemeBuild = endpoint({
  method: 'PATCH', path: '/api/admin/theme-builds/:id', access: 'admin',
  // `was`: the texts the person started from; 409 `BUILD_TEXTS_CHANGED` when the stored ones differ.
  input: Id.extend({ source: Source.optional(), texts: BuildTexts.optional(), was: BuildTexts.optional(),
    appearance: LookSettings.omit({ name: true, description: true, base: true }).extend({
      artPalette: LookSettings.shape.artPalette.nullable(), outline: LookSettings.shape.outline.nullable(),
      scheme: LookSettings.shape.scheme.nullable(),
    }).partial().optional(),
    removeAppearance: z.array(OptionalLookField).min(1).max(OPTIONAL_LOOK_FIELDS.length).optional(),
    version: z.number().int().positive().optional(), lookVersion: z.number().int().positive().optional() }),
  output: ThemeBuild.extend({ keptPins: z.array(LookPath).optional(), changed: z.array(LookPath).optional(), releasedPins: z.array(LookPath).optional() }),
});
/** Extra words for one picture, or what the theme uses for it. */
export const updateBuildPicture = endpoint({
  method: 'PATCH', path: '/api/admin/theme-builds/:id/pictures/:picture', access: 'admin',
  input: Picture.extend({ note: z.string().trim().max(BUILD_TEXT_LIMITS.note).optional(), was: z.string().max(BUILD_TEXT_LIMITS.note).optional(), choice: z.enum(BUILD_CHOICES).optional() }), output: ThemeBuild,
});
/**
 * Queues pictures (each costs money) and answers at once; the page asks `getThemeBuild` again while `working` is over 0.
 * Derived pictures are refused (`BUILD_PICTURE_DERIVED`), one that is queued or being made is left as it is. `opId`
 * makes a repeated request harmless. `version` and `maker` are those of the build the person confirmed: 409
 * `BUILD_CHANGED`, `BUILD_MAKER_CHANGED` or `BUILD_LIMIT_CHANGED` queues nothing.
 */
export const makeBuildPictures = endpoint({
  method: 'POST', path: '/api/admin/theme-builds/:id/make', access: 'admin',
  input: Id.extend({ pictures: z.array(BuildPictureId).min(1).max(BUILD_PICTURES.length), opId: z.uuid(), version: z.number().int(), maker: z.string().max(64) }), output: ThemeBuild,
});
/** Drops the waiting jobs; those already sent still count. */
export const cancelBuildPictures = endpoint({ method: 'POST', path: '/api/admin/theme-builds/:id/cancel', access: 'admin', input: Id, output: ThemeBuild });
/** Multipart, one part `file` (PNG, JPEG or WebP); `rights` is the administrator's statement about the picture. */
export const uploadBuildPicture = endpoint({
  method: 'POST', path: '/api/admin/theme-builds/:id/pictures/:picture/upload', access: 'admin',
  input: Picture.extend({ rights: z.literal('yes') }), output: ThemeBuild,
});
export const refusedBuildPicture = endpoint({
  method: 'GET', path: '/api/admin/theme-builds/:id/pictures/:picture/refused/:file.webp', access: 'admin', concealImageAccess: true,
  input: Picture.extend({ file: z.uuid() }), output: Empty,
});
export const themeBuildPicture = endpoint({
  method: 'GET', path: '/api/admin/theme-builds/:id/pictures/:picture/:sha.webp', access: 'admin', concealImageAccess: true,
  input: Picture.extend({ sha: z.string().regex(SHA256) }), output: Empty,
});
/**
 * Checks everything like an imported bundle and saves it as a draft on Admin → Themes (never published here).
 * With problems nothing is saved: `theme` is null and `report` says why. 409 `THEME_REVISION_CHANGED` carries the
 * stored draft's `revision`; `replace` is that number, so only the draft the person was asked about is replaced.
 */
export const saveThemeBuild = endpoint({
  method: 'POST', path: '/api/admin/theme-builds/:id/save', access: 'admin', input: Id.extend({ replace: z.number().int().optional(), version: z.number().int().optional() }),
  output: z.object({ theme: CustomThemeSummary.nullable(), report: ThemeReport }),
});
export const deleteThemeBuild = endpoint({ method: 'DELETE', path: '/api/admin/theme-builds/:id', access: 'admin', input: Id, output: z.object({ ok: z.literal(true) }) });

/** Teachers get a positive list, including the quoted picture request, never a raw build, package or model record. */
export const TeacherBuildSummary = ThemeBuildSummary.pick({
  id: true, name: true, version: true, builtinCopy: true, ready: true, working: true, total: true, createdAt: true, updatedAt: true,
}).extend({
  readyToSend: z.literal(true).optional(),
  review: z.discriminatedUnion('state', [
    z.object({ state: z.enum(['making', 'waiting', 'published', 'declined', 'superseded']) }),
    z.object({ state: z.literal('returned'), note: z.string().max(500) }),
  ]),
});
/** Enough to preview the look and sound after a reload, not a reusable theme package. */
export const ThemeLook = z.object({
  palette: z.array(HexColor).max(8),
  sample: z.object({ bg: HexColor, surface: HexColor, text: HexColor, bar: HexColor, button: HexColor, buttonText: HexColor, border: HexColor }).optional(),
  letters: Typography, frame: ThemeOutlineSchema.nullable(),
  sounds: Sounds, scheme: z.enum(['light', 'dark']),
});
/** Save uses a new pose only if the theme also uses a resting mascot of its own. */
export const isMascotPose = (picture: string) => picture !== 'mascot.idle' && picture.startsWith('mascot.');
export const poseNeedsOwnIdle = (picture: string, ownIdle: boolean) => isMascotPose(picture) && !ownIdle;
export const usesOwnPicture = (picture: Pick<BuildPicture, 'choice' | 'sha'> | undefined) =>
  picture?.choice === 'own' && Boolean(picture.sha);

type WorkPicture = Pick<BuildPicture, 'id' | 'choice' | 'baseChosen' | 'sha' | 'attempts'>;
export const pictureSettled = (picture: Pick<WorkPicture, 'choice' | 'baseChosen'> | undefined) =>
  picture?.choice === 'none' || picture?.baseChosen === true;

/** Same completeness rule on the guided pages and in the teacher's list. */
export function guidedPictures<T extends WorkPicture>(pictures: T[], look: { scheme: 'light' | 'dark' }) {
  const idle = pictures.find((p) => p.id === 'mascot.idle');
  const ownIdle = usesOwnPicture(idle);
  const mascotDone = ownIdle || pictureSettled(idle);
  // Before the resting choice is made, include poses in the planned total, not in a paid request.
  const other = pictures.filter((p) => p.id !== 'mascot.idle' && !DERIVED_PICTURES.includes(p.id) &&
    pictureOffered(p.id, look) && !pictureSettled(p) && !p.sha && !(mascotDone && poseNeedsOwnIdle(p.id, ownIdle)));
  const confirmed = pictures.some((p) => !DERIVED_PICTURES.includes(p.id) && p.id !== 'mascot.idle' && (p.attempts > 0 || p.sha));
  return { mascotDone, other, confirmed };
}

export const TeacherBuild = TeacherBuildSummary.extend({
  lookNeedsSave: z.boolean().optional(),
  savedOwnMascot: z.boolean().optional(),
  look: ThemeLook,
  pictures: z.array(BuildPicture.pick({ id: true, state: true, sha: true, failure: true, choice: true, baseChosen: true, autoFlap: true, attempts: true, note: true, repeatedRefusal: true, prompt: true, withAnchor: true }).partial({ prompt: true })),
  used: z.number().int(),
  left: BuildPicturesLeft,
  maker: z.string().max(64).nullable(),
});
export type TeacherBuild = z.infer<typeof TeacherBuild>;
const teacherBuildPath = '/api/teacher/theme-builds' as const;
export const teacherBuilds = endpoint({ method: 'GET', path: teacherBuildPath, access: 'teacher', input: Empty,
  output: z.object({ builds: z.array(TeacherBuildSummary), picturesAllowed: z.boolean() }) });
export const teacherCopyBuiltinTheme = endpoint({ method: 'POST', path: `${teacherBuildPath}/copy`, access: 'teacher', input: BuiltinCopyInput, output: Id });
export const teacherBuild = endpoint({ method: 'GET', path: `${teacherBuildPath}/:id`, access: 'teacher', background: true, input: Id, output: TeacherBuild });
export const teacherMakeBuildPictures = endpoint({ method: 'POST', path: `${teacherBuildPath}/:id/make`, access: 'teacher', input: makeBuildPictures.input, output: TeacherBuild });
export const teacherCancelBuildPictures = endpoint({ method: 'POST', path: `${teacherBuildPath}/:id/cancel`, access: 'teacher', input: Id, output: TeacherBuild });
export const teacherUpdateBuildPicture = endpoint({ method: 'PATCH', path: `${teacherBuildPath}/:id/pictures/:picture`, access: 'teacher', input: updateBuildPicture.input, output: TeacherBuild });
export const teacherBuildPicture = endpoint({ method: 'GET', path: `${teacherBuildPath}/:id/pictures/:picture/:sha.webp`, access: 'teacher', concealImageAccess: true, input: themeBuildPicture.input, output: Empty });
export const teacherSaveThemeBuild = endpoint({ method: 'POST', path: `${teacherBuildPath}/:id/save`, access: 'teacher',
  input: Id.extend({ version: z.number().int() }), output: z.object({ saved: z.boolean(), build: TeacherBuild }) });
export const teacherDeleteThemeBuild = endpoint({ method: 'DELETE', path: `${teacherBuildPath}/:id`, access: 'teacher', input: Id, output: deleteThemeBuild.output });

/** The page of one build, also linked from the Assistant. */
export const themeBuildPath = (id: string) => `/admin/themes?build=${encodeURIComponent(id)}`;

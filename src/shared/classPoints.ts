/**
 * Class Points (S38a, D-219, D-220): limits and the starter rules shared by the server and the client.
 * A rule is a named reason with a value from -10 to +10, never 0.
 */
import type { BadgeIcon } from './achievements.ts';
import type { LocalizedTextValue } from './contracts/define.ts';

export const RULE_VALUE_MAX = 10;
/** Active rules per class+subject: at most this many plus rules, and as many minus rules (16 in all). */
export const MAX_ACTIVE_RULES_PER_SIGN = 8;

/** How long a give can be undone on the give screen, and a reset in the teacher area. */
export const CLASS_POINTS_UNDO_MS = 10 * 60_000;
/** How long a minus point shows on the child's card (the rule 7 exception, D-220). */
export const MINUS_SHOWN_MS = 30_000;
/** At most this many gives per class+subject within the window (a stuck button, not a real lesson). */
export const GIVE_LIMIT = 100;
export const GIVE_LIMIT_WINDOW_MS = 10 * 60_000;
export const MAX_GIVE_CHILDREN = 40;
export const HISTORY_PAGE_SIZE = 50;

export interface StarterRule {
  key: string;
  label: LocalizedTextValue;
  icon: BadgeIcon;
  value: number;
}

const rule = (key: string, en: string, tr: string, icon: BadgeIcon, value: number): StarterRule => ({ key, label: { en, tr }, icon, value });

/** Seeded in the class's languages the first time the module is on; the teacher edits them freely. */
export const STARTER_RULES: readonly StarterRule[] = [
  rule('raised_hand', 'Raised hand', 'Parmak kaldırdı', 'thumbsUp', 1),
  rule('helped_friend', 'Helped a friend', 'Arkadaşına yardım etti', 'heartHands', 1),
  rule('listened', 'Listened carefully', 'Dikkatle dinledi', 'headphones', 1),
  rule('tried_hard', 'Tried hard', 'Çok çabaladı', 'rocket', 1),
  rule('team_work', 'Worked well in a team', 'Takımda güzel çalıştı', 'handshake', 1),
  rule('great_idea', 'Great idea', 'Harika fikir', 'bulb', 2),
  rule('did_not_listen', 'Did not listen', 'Dinlemedi', 'bell', -1),
  rule('interrupted', 'Interrupted a friend', 'Arkadaşının sözünü kesti', 'speech', -1),
  rule('did_not_wait', 'Did not wait for a turn', 'Sırasını beklemedi', 'hourglass', -1),
];

/** "+2" or "−1" (a real minus sign, so it reads as one at a distance). */
export const signedValue = (value: number): string => (value < 0 ? `−${-value}` : `+${value}`);

// ---------------------------------------------------------------- reward steps (S38b, D-221, D-222, D-224)
/** The highest threshold a step can have (rules are worth at most 10 a time). */
export const STEP_THRESHOLD_MAX = 10_000;
/** Live steps per class+subject (a ladder a teacher can keep in her head and a card can list). */
export const MAX_LIVE_STEPS = 30;
/** How long the lesson state carries a step reached by a give, for the boards that did not give it (D-224). */
export const REACHED_CUE_WINDOW_MS = 2 * 60_000;
/** A board plays a cue only when the server answered within this long of the give (a board opened later stays quiet). */
export const REACHED_CUE_FRESH_MS = 15_000;
/** A reason for taking a reward away: only the teacher sees it. */
export const TAKE_REASON_MIN = 3;
export const TAKE_REASON_MAX = 200;

/**
 * A short reference of a character picture (D-223 second review): the last six characters of its id, so a teacher and
 * an administrator can tell two uploads with the same owner and name apart. Shown on the library card and in the
 * administrator's list; never a secret and not unique by itself.
 */
export const pictureRef = (id: string): string => id.replace(/-/gu, '').slice(-6).toUpperCase();

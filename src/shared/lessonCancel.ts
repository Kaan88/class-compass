/**
 * Cancelling a lesson started by mistake (D-360): offered in its first minutes only, and only while nothing was
 * recorded in it. The server decides with its own clock; the client uses the same window to show the button.
 */
export const LESSON_CANCEL_WINDOW_MS = 10 * 60_000;
/** The server still accepts a cancel this long after the window: the button was on the screen when it was pressed. */
export const LESSON_CANCEL_GRACE_MS = 60_000;

/**
 * What was recorded in a lesson, by kind: why it cannot be cancelled. Shown on a classroom screen, so never who, how
 * many or which. `other` names nothing on purpose: an automatic achievement is never announced there.
 */
export const LESSON_CANCEL_BLOCKS = ['classPoints', 'achievements', 'counters', 'attendance', 'secretStudents', 'groups', 'lessonGoal', 'topics', 'assistant', 'homework', 'other'] as const;
export type LessonCancelBlock = (typeof LESSON_CANCEL_BLOCKS)[number];

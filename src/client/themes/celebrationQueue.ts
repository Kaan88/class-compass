/**
 * The celebrations of a picture theme in line (S56c, D-326; THM-5, THM-8): one on screen, at most
 * `MAX_WAITING` behind it. What a class earned is saved and stands on its card and on the student's page, so
 * a picture that is not shown loses nothing; a name that comes late, over another class or another person's
 * screen, would be a fault. Therefore the line is short, it forgets after `WAIT_MAX_MS`, and it is emptied when
 * the audience changes (`lib/audience.ts`). No React and no DOM here: `Celebration.tsx` draws what `now()` says.
 */
export interface Turn {
  id: number;
  /** Null: "Well done!". */
  message: string | null;
  /** What it is for (award or give ids); equal words for different causes are two celebrations. */
  causes: readonly string[];
}

export const MAX_WAITING = 3;
/** One that has waited longer comes too late (also after a hidden tab or a sleeping device: the wall clock counts). */
export const WAIT_MAX_MS = 10_000;
/** So many celebrations share one dimmed screen at most. */
export const MOMENT_TURNS = 3;
/**
 * After a dimmed screen the page is clear for at least as long as it was dark, and never less than this: then
 * the brightness changes at most twice in any second, also when a dimmed screen was ended early.
 */
export const CLEAR_MIN_MS = 1000;

/** `gone`: the picture goes now, without its words. `run`: a new one for each layer. */
export interface Shown {
  turn: Turn | null;
  run: number;
  gone: boolean;
}
/** The cues of a celebration: `start` gives their length in ms, `stop` drops those that did not sound yet. */
export interface Cues {
  start: () => number;
  stop: () => void;
}

const open = new Set<CelebrationQueue>();

export class CelebrationQueue {
  private readonly cues: Cues;
  private readonly listeners = new Set<() => void>();
  private waiting: ReadonlyArray<{ turn: Turn; at: number }> = [];
  private shown: Shown = { turn: null, run: 0, gone: false };
  private fading = false;
  private clear: ReturnType<typeof setTimeout> | undefined;
  private soundEnds = 0;

  constructor(cues: Cues) {
    this.cues = cues;
  }

  now = () => this.shown;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  open() {
    open.add(this);
  }
  close() {
    open.delete(this);
    clearTimeout(this.clear);
    this.clear = undefined;
    this.waiting = [];
    this.cues.stop();
    this.set({ turn: null, run: this.shown.run + 1, gone: false });
  }

  /** Shows it at once, or puts it in line. One that gets no picture still sounds, unless one is sounding. */
  add(turn: Turn) {
    this.forgetOld();
    if (!this.shown.turn && this.clear === undefined) return this.show(turn);
    const same = (t: Turn) => t.message === turn.message && t.causes.join() === turn.causes.join();
    const onScreen = this.shown.turn && !this.fading && !this.shown.gone && same(this.shown.turn);
    if (onScreen || this.waiting.some((w) => same(w.turn)) || this.waiting.length >= MAX_WAITING) {
      if (Date.now() >= this.soundEnds) this.sound();
      return;
    }
    this.waiting = [...this.waiting, { turn, at: Date.now() }];
  }

  /** The picture begins to go: whether the next one follows in the same layer (`room`: this dimmed screen has a turn left). */
  fade(room: boolean): boolean {
    this.fading = true;
    this.forgetOld();
    return room && this.waiting.length > 0;
  }
  /** The next one takes over the layer. If it was dropped at the last moment, the layer goes without words. */
  next() {
    if (!this.showNext()) this.leave();
  }
  /** The layer is gone, after `dimmedMs` of dimmed screen. */
  end(dimmedMs: number) {
    this.set({ turn: null, run: this.shown.run + 1, gone: false });
    if (dimmedMs === 0) return void this.showNext();
    this.clear = setTimeout(
      () => {
        this.clear = undefined;
        this.showNext();
      },
      Math.max(CLEAR_MIN_MS, dimmedMs),
    );
  }

  /** Another audience, or no picture theme any more: nothing waits, and what is on screen goes. */
  leave() {
    this.waiting = [];
    this.cues.stop();
    this.soundEnds = 0;
    if (this.shown.turn && !this.shown.gone) this.set({ ...this.shown, gone: true });
  }
  takeBack(causes: readonly string[]) {
    this.waiting = this.waiting.filter((w) => !w.turn.causes.some((c) => causes.includes(c)));
  }

  private forgetOld() {
    this.waiting = this.waiting.filter((w) => Math.abs(Date.now() - w.at) <= WAIT_MAX_MS);
  }
  private showNext(): boolean {
    this.forgetOld();
    const [first, ...rest] = this.waiting;
    if (!first) return false;
    this.waiting = rest;
    this.show(first.turn);
    return true;
  }
  private show(turn: Turn) {
    this.fading = false;
    this.set({ turn, run: this.shown.run, gone: false });
    this.sound();
  }
  private sound() {
    this.soundEnds = Date.now() + this.cues.start();
  }
  private set(next: Shown) {
    this.shown = next;
    this.listeners.forEach((l) => l());
  }
}

/** What these ids stood for was taken back (Undo): its celebration is not shown if it still waits. */
export function takeBackCelebration(...causes: readonly string[]) {
  for (const q of open) q.takeBack(causes);
}
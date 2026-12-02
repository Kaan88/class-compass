/**
 * Listen (S47d, D-274): reads the screen aloud with the device's own voice, top to bottom, with an
 * outline on the part being read. A lazy chunk, loaded on the first tap (budget D-151).
 *
 * What is read: inside the screen (`main`), the headings, paragraphs, labels, list items, links and
 * buttons, and anything marked `data-say`, in page order; a part inside another part is read with it,
 * not twice, except a button in a list item (Delete on a goal entry or a piece of work), which is read
 * on its own after the item's words, so it never sounds like part of what was written (S47 fourth
 * review, D-280); the same holds for what sits in a block of its own inside a list item (Delete's
 * question with Yes / No, a `role="group"`, a fieldset or form, or "Change my words" marked
 * `data-say-apart`): each of its parts is read on its own (S47 fifth review). A field's hint and its
 * error line are parts too, so a child who cannot read them hears them. Hidden parts (`hidden`, `aria-hidden`, `inert`, not drawn) are skipped, and so is what a
 * screen marks `data-say="no"`. The words read are the visible ones plus the names written for screen
 * readers only (e.g. "7 points" beside the star on My points); icons are not read.
 * One utterance per part, so the outline follows the voice (its `start` event), not a guess of the time.
 */
import type { Locale } from '../../shared/i18n/index.ts';
import { getDisplay, motionAllowed } from '../lib/display.ts';
import { speechEngine, voiceFor } from './listenVoice.ts';
import './listen.css';

const PARTS = 'h1, h2, h3, p, legend, label, li, a, button, .cc-field__hint, .cc-field__error, [data-say]';
/** What is never read as part of a list item's words: a button, and a block of its own (Delete's question, "Change my words"). */
const APART = 'button, [role="group"], fieldset, form, [data-say-apart]';
const MARK = 'cc-say';
/** How long the first part may take to start before the reading is given up (the watchdog). */
export const LISTEN_START_WAIT_MS = 5000;

function hidden(el: Element): boolean {
  if (el.closest('[hidden], [aria-hidden="true"], [inert], [data-say="no"]')) return true;
  const check = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return typeof check === 'function' ? !check.call(el) : false;
}

/**
 * A button in a list item, or anything in a block of its own inside the item (Delete's question with
 * Yes / No), is a part of its own, read after the item's words (D-280, S47 fifth review).
 */
function ownPart(el: Element, outer: Element): boolean {
  if (outer.tagName !== 'LI') return false;
  const block = el.closest(APART);
  return block !== null && block !== outer && outer.contains(block);
}

/** The words of a part: its text without icons, without what is hidden from everyone and without the parts of its own inside it. */
export function wordsOf(el: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) out += n.textContent ?? '';
    else if (n instanceof Element) {
      if (n.getAttribute('aria-hidden') === 'true' || n.tagName.toLowerCase() === 'svg' || n.hasAttribute('hidden')) return;
      if (n !== el && ownPart(n, el) && n.parentElement?.closest(PARTS) === el) return;
      if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement || n instanceof HTMLSelectElement) return;
      out += ' ';
      n.childNodes.forEach(walk);
      out += ' ';
    }
  };
  walk(el);
  return out.replace(/\s+/gu, ' ').trim();
}

/** The parts of `root` to read, in page order, each with its words. */
export function partsOf(root: Element): { el: Element; text: string }[] {
  const all = Array.from(root.querySelectorAll(PARTS));
  const out: { el: Element; text: string }[] = [];
  for (const el of all) {
    const outer = el.parentElement?.closest(PARTS);
    if (outer && root.contains(outer) && !ownPart(el, outer)) continue;
    if (hidden(el)) continue;
    const text = wordsOf(el);
    if (text) out.push({ el, text });
  }
  return out;
}

/**
 * Start reading `root` aloud in `locale`. Returns `stop`, which also clears the outline; `onDone` runs
 * once, when the reading ends or is stopped. Does nothing (and calls `onDone`) without a voice.
 */
export function startReading(root: Element, locale: Locale, onDone: () => void): () => void {
  const synth = speechEngine();
  const voice = synth ? voiceFor(synth.getVoices(), locale) : null;
  const parts = partsOf(root);
  let over = false;
  let marked: Element | null = null;
  const unmark = () => {
    marked?.classList.remove(MARK);
    marked = null;
  };
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  const end = () => {
    if (over) return;
    over = true;
    if (watchdogTimer !== null) clearTimeout(watchdogTimer);
    unmark();
    onDone();
  };
  if (!synth || !voice || !parts.length) {
    end();
    return () => undefined;
  }
  // A watchdog: an engine that takes the words but never starts (iOS Safari when speak() came too late
  // after the tap, a voice that went away) would leave the button pressed with nothing heard. Without a
  // first `start` in time the reading ends, so the next tap starts again (S49, D-287).
  let started = false;
  watchdogTimer = setTimeout(() => {
    if (started || over) return;
    synth.cancel();
    end();
  }, LISTEN_START_WAIT_MS);
  // The class's Movement switch and the device's reduced motion, as everywhere else (S47 review).
  const calm = !motionAllowed(getDisplay());
  synth.cancel();
  parts.forEach(({ el, text }, i) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    u.onstart = () => {
      if (over) return;
      started = true;
      unmark();
      marked = el;
      el.classList.add(MARK);
      try {
        el.scrollIntoView?.({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
      } catch {
        /* older engines */
      }
    };
    if (i === parts.length - 1) u.onend = end;
    u.onerror = end;
    synth.speak(u);
  });
  return () => {
    if (over) return;
    synth.cancel();
    end();
  };
}

/**
 * Listen (S47d, D-274), the part the page needs before the first tap: is there a device voice for the
 * page's language? The reading itself is a lazy chunk (`listen.ts`). Only the device's own speech
 * synthesis is used: nothing is sent anywhere by this page (some platforms' voices are online voices of
 * the device maker; the student guide's note for parents says so). The availability check follows
 * `lessons/timeUp.ts`: the voice list fills asynchronously and changes later (`voiceschanged`).
 */
import { useEffect, useState } from 'react';
import type { Locale } from '../../shared/i18n/index.ts';

type VoiceLike = Pick<SpeechSynthesisVoice, 'lang' | 'localService'>;

export function speechEngine(): SpeechSynthesis | null {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
  } catch {
    return null;
  }
}

/**
 * The voice for the page's language: Turkish `tr-*`; English en-GB, then en-US, then any `en-*`.
 * Voices on the device itself always first, whatever their dialect (they send nothing anywhere and also
 * work offline); an online voice only when the device has no voice of its own. Null when it has none.
 */
export function voiceFor<V extends VoiceLike>(voices: readonly V[], locale: Locale): V | null {
  const mine = voices.filter((v) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    return lang === locale || lang.startsWith(`${locale}-`);
  });
  // Where the voice runs comes before the dialect: an online voice sends the words it reads (a child's
  // name, goal, entries) to a speech service, so any voice on the device wins over any online one.
  const dialect = (v: V) => (locale === 'en' ? (/^en[-_]gb/iu.test(v.lang) ? 0 : /^en[-_]us/iu.test(v.lang) ? 1 : 2) : 0);
  const rank = (v: V) => (v.localService ? 0 : 3) + dialect(v);
  return [...mine].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** True while this device can read the page aloud in `locale` (it has speech synthesis and a voice for it). */
export function useListenVoice(locale: Locale): boolean {
  const [has, setHas] = useState(() => {
    const synth = speechEngine();
    return synth ? voiceFor(synth.getVoices(), locale) !== null : false;
  });
  useEffect(() => {
    const synth = speechEngine();
    if (!synth) return;
    const check = () => setHas(voiceFor(synth.getVoices(), locale) !== null);
    check();
    try {
      synth.addEventListener('voiceschanged', check);
      return () => synth.removeEventListener('voiceschanged', check);
    } catch {
      return undefined;
    }
  }, [locale]);
  return has;
}

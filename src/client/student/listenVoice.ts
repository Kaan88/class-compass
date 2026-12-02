/**
 * Listen (S47d, D-274), the part the page needs before the first tap: is there a device voice for the
 * page's language? The reading itself is a lazy chunk (`listen.ts`). Only a voice that runs on the
 * device itself (`localService`) is used, never an online voice of the device maker, which would send
 * the words it reads (a child's name, goals, entries, a teacher's feedback) to a speech service (S49,
 * D-287): a device with no voice of its own for the page's language gets no Listen button. The
 * availability check follows `lessons/timeUp.ts`: the voice list fills asynchronously and changes later
 * (`voiceschanged`).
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
 * The device's own voice for the page's language: Turkish `tr-*`; English en-GB, then en-US, then any
 * `en-*`. Online voices (`localService: false`) are never chosen, whatever their dialect: they send the
 * words they read to a speech service (S49, D-287). Null when the device has no voice of its own.
 */
export function voiceFor<V extends VoiceLike>(voices: readonly V[], locale: Locale): V | null {
  const mine = voices.filter((v) => {
    if (v.localService !== true) return false;
    const lang = v.lang.toLowerCase().replace('_', '-');
    return lang === locale || lang.startsWith(`${locale}-`);
  });
  const rank = (v: V) => (locale === 'en' ? (/^en[-_]gb/iu.test(v.lang) ? 0 : /^en[-_]us/iu.test(v.lang) ? 1 : 2) : 0);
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

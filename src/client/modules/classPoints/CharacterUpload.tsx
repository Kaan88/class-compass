/**
 * One upload flow for character pictures (S46, D-244, CPT-20): one picture, many or a .zip. A teacher-area screen with the
 * plain app look (no class theme).
 *
 * Chosen (or dropped) pictures show at once as round thumbnails, exactly what children will see (the server keeps the
 * centre square, the circle shows it), with the file name and a name field prefilled from the file name when it is usable
 * (`nameFromFileName`), otherwise empty and marked "Name needed" (an icon and words). Each has "Adjust (optional)" (move
 * and zoom in the circle, `CircleAdjust`) and "Remove". A .zip is opened here into its pictures (`zipEntries`); a
 * browser that cannot sends it as it is. Files too big or not a picture are shown with the reason and left out.
 *
 * The confirmation is the app's big tick, shown with the thumbnails. The button says what it does ("Add 5 pictures"); it is
 * never silently disabled: while something is missing it is `aria-disabled`, described by the line under it that says
 * what is missing, and pressing it emphasises that line and moves the focus to the first missing thing. The pictures go
 * in requests of at most 50 pictures and 90 MB (`CHARACTER_BATCH`), one after another, each with the names of its
 * pictures (`names`). After adding, "N pictures added" takes the focus, the new pictures are marked "New" in the library
 * (`onAdded`), and pictures the server refused stay listed with their reason and "Try these again".
 *
 * Review fixes: pictures chosen or dropped while an upload runs (or while a .zip is still opening) stay in the list (only the
 * pictures that were sent are cleared), and Add waits for a .zip that is still opening; "Adjust" says "Opening the picture…"
 * while it decodes, can be cancelled (Cancel or Escape) and gives the focus back to its picture's Adjust button.
 *
 * Second review: the requests are paced (`paceDelay`) so that no minute holds more than the route's requests
 * (`CHARACTER_BATCH.requestsPerMinute`) or the account's picture budget (`CHARACTER_PICTURES_PER_MINUTE`); while it waits the
 * page says when the next part goes. Pictures waiting for "Try these again" stay listed when more files are chosen or another
 * upload ends (they are never dropped unseen). When nothing was added the line says so with a warning icon, not a success tick.
 *
 * Third review: a request counts for pacing from when its answer came, not from when it went (the server spends the budget
 * while it processes the request). "Remove" gives the focus to the next picture's Remove button (or the one before, or the
 * file picker when the list is empty) instead of dropping it to the top of the page.
 *
 * Fifth review: the pacing log lives as long as the tab (`sentLog`), not as long as this section (the server still counts the
 * requests of a visit that left and came back within the minute). "Adjust" stays where it is (busy) while the picture opens,
 * and a picture that cannot be opened gives the focus to the message's Close button. The original preview of an adjusted
 * picture is released when the adjusted one replaces it, and the decoded picture when its editor closes. Pictures a .zip
 * opened here holds beyond its unpacking limit, and a .zip that cannot be opened at all, say what to do (split the .zip or
 * choose the pictures), not "upload it in the next group".
 *
 * Sixth review: names from file names get Turkish casing only when the name fields are Turkish only (as on the server), not
 * on every Turkish page. A picture decoded for an Adjust that was superseded while it opened (another Adjust, Remove, Add, or
 * the page left) is released at once. The waiting line counts down (visible) and is said once per wait, in the singular for
 * one second. A .zip sent as it is says what to do with its pictures past the limit (split the .zip), not "the next group". A
 * HEIC picture says to save it as a JPG, not "not a picture".
 *
 * S49 (D-293): the pictures a .zip opened here are held in memory (chosen pictures are files on the device), so the page
 * holds at most `ZIP_MEMORY_BYTES` of them at a time: a .zip opened past that brings no more pictures and says to add those
 * first. Thumbnails are decoded off the main thread and only when they come into view (`decoding`, `loading`). The list is
 * changed only through `commit`, which computes the next list first and then calls the setters (never a setter or a
 * release inside a state updater, which React may run twice).
 */
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { nameFromFileName } from '../../../shared/characterNames.ts';
import * as C from '../../../shared/contracts/classPointCharacters.ts';
import { UPLOAD_LIMITS } from '../../../shared/contracts/files.ts';
import { upload } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { formatBytes, isHeic } from '../../lib/images.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { useEditorLocales } from '../../ui/LangFields.tsx';
import { IconAlert, IconCheck, IconImage, IconMove, IconNote, IconTrash, IconUndo, IconUpload, IconX } from '../../ui/icons.tsx';
import type { EditState, PictureSource } from '../../ui/pictureCrop.ts';
import { CHARACTER_LIBRARY_KEY as LIBRARY_KEY } from './classPointsClient.ts';
import { CircleAdjust, openPicture } from './CircleAdjust.tsx';
import { canOpenZips, isZip, zipEntries } from './zipEntries.ts';

type Text = { key: Parameters<ReturnType<typeof useI18n>['t']>[0]; values?: Record<string, string | number> };

export interface UploadItem {
  id: string;
  /** What is sent: the picture (or, without a zip reader, the zip as it is). */
  file: File;
  kind: 'picture' | 'zip';
  /** Preview URL (an object URL of the picture, or of the adjusted square). */
  url: string | null;
  name: string;
  /** The zip a picture came out of. */
  zipName?: string;
  /** Why it is left out (shown in words). */
  refused: Text | null;
  /** The adjusted 512 × 512 square, when "Adjust" was used. */
  adjusted: Blob | null;
  edit: EditState | null;
}

const PICTURE_TYPES = /^image\/(?:jpeg|png|webp)$/u;
const PICTURE_NAMES = /\.(?:jpe?g|png|webp)$/iu;
const MB = 1024 * 1024;
/** Bytes of pictures from .zip files the page holds in memory at a time (S49, D-293): twice one zip's unpacking limit. */
export const ZIP_MEMORY_BYTES = 2 * C.CHARACTER_BATCH.zipMaxInflatedBytes;
/** Bytes of the listed pictures that live in memory (unpacked from a .zip here). */
const heldBytes = (items: readonly UploadItem[]) => items.reduce((n, i) => n + (i.zipName && !i.refused ? i.file.size : 0), 0);
/** Room for the multipart headers of a request (the server counts the files' bytes only, but a proxy counts the body). */
const REQUEST_BYTES = C.CHARACTER_BATCH.maxBytes - MB;
let seq = 0;

/** Splits the pictures into requests of at most `maxPictures` pictures and `maxBytes` bytes, in order. */
export function requestsOf<T>(items: readonly T[], size: (item: T) => number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let bytes = 0;
  for (const it of items) {
    const n = size(it);
    if (cur.length && (cur.length >= C.CHARACTER_BATCH.maxPictures || bytes + n > REQUEST_BYTES)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(it);
    bytes += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

const MINUTE_MS = 60_000;
/** A little more than a minute: the server's window and this clock are not the same clock. */
const PACE_WINDOW_MS = MINUTE_MS + 1_000;
export interface SentRequest {
  at: number;
  pictures: number;
}
/**
 * The requests this tab sent, each logged when its answer came, for pacing (`paceDelay`). Module state, like `seq`: the
 * server's limits count per address and per account, so a section that unmounts and comes back within the minute must still
 * see them (fifth review).
 */
let sentLog: SentRequest[] = [];
/** Forgets the pacing log (tests start each case with a fresh tab). */
export const clearPacingLog = () => {
  sentLog = [];
};

/**
 * How long to wait before sending a request of `pictures` pictures so that no window of a minute (and a second) holds more
 * than `CHARACTER_BATCH.requestsPerMinute` requests or `CHARACTER_PICTURES_PER_MINUTE` pictures, given the requests this page
 * already sent (`log`, oldest first, each at the time its answer came). 0 when it may go now.
 */
export function paceDelay(log: readonly SentRequest[], now: number, pictures: number): number {
  const fits = (t: number) => {
    const recent = log.filter((r) => r.at > t - PACE_WINDOW_MS);
    return recent.length < C.CHARACTER_BATCH.requestsPerMinute && recent.reduce((n, r) => n + r.pictures, 0) + pictures <= C.CHARACTER_PICTURES_PER_MINUTE;
  };
  if (fits(now)) return 0;
  // The window only gets roomier as requests leave it: the first moment a request leaves and the rest fits is the answer.
  for (const r of log) {
    const t = r.at + PACE_WINDOW_MS;
    if (t > now && fits(t)) return t - now;
  }
  return PACE_WINDOW_MS;
}

type Failure = { item: UploadItem | null; file: string; reason: Text | string };

/** What still keeps the pictures from being added, as the line under the button says it; null when nothing does. */
export function missingLine(items: readonly UploadItem[], ticked: boolean, opening = false): Text | null {
  if (opening && items.length) return { key: 'classPoints.upload.missing.opening' };
  const usable = items.filter((i) => !i.refused);
  if (!usable.length) return items.length ? { key: 'classPoints.upload.missing.none' } : null;
  const unnamed = usable.filter((i) => i.kind === 'picture' && !i.name.trim()).length;
  if (unnamed) return { key: ticked ? 'classPoints.upload.missing.names' : 'classPoints.upload.missing.namesThenTick', values: { count: unnamed } };
  return ticked ? null : { key: 'classPoints.upload.missing.tick' };
}

/** Releases a decoded picture (an ImageBitmap) instead of leaving it to the garbage collector. */
function release(source: PictureSource | null | undefined): void {
  const draw = source?.draw as { close?: () => void } | undefined;
  if (typeof draw?.close === 'function') draw.close();
}

export function CharacterUpload({ onAdded }: { onAdded: (pictureIds: string[]) => void }) {
  const { t, locale } = useI18n();
  const locales = useEditorLocales();
  const qc = useQueryClient();
  const uid = useId();
  const [items, setItems] = useState<UploadItem[]>([]);
  /** The list as last committed: what the next change starts from, also in an async step that began before a render. */
  const itemsNow = useRef<UploadItem[]>([]);
  const commit = (next: UploadItem[]) => {
    itemsNow.current = next;
    setItems(next);
  };
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tooMany, setTooMany] = useState(false);
  const [emphasis, setEmphasis] = useState(0);
  const [opening, setOpening] = useState(0);
  /** The picture being adjusted: its source, `undefined` while it opens, `null` when it cannot be opened here. */
  const [adjusting, setAdjusting] = useState<{ id: string; source: PictureSource | null | undefined } | null>(null);
  /** The picture whose Adjust button takes the focus back when its editor closes. */
  const refocus = useRef<string | null>(null);
  /** The element (by id) that takes the focus once the list has changed (after Remove). */
  const focusAfter = useRef<string | null>(null);
  const [outcome, setOutcome] = useState<{ added: number; failed: Failure[] } | null>(null);
  /** While the page waits before the next request: about how many seconds are left (shown) and were at the start (said once). */
  const [waiting, setWaiting] = useState<{ left: number; said: number } | null>(null);
  const tick = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const urls = useRef(new Set<string>());
  // The names a file name gives follow the page's name fields: Turkish casing when they are Turkish only (the server's rule
  // for a .zip it names, characterBatch.ts), not on every Turkish page: the name goes into the English field too (sixth review).
  const nameLocale = locales.length === 1 ? locales[0]! : 'en';
  /** The picture being adjusted, as the latest Adjust, Remove or Add left it (a decode that ends later checks it). */
  const adjustingId = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const adjust = (next: { id: string; source: PictureSource | null | undefined } | null) => {
    adjustingId.current = next?.id ?? null;
    setAdjusting(next);
  };

  const makeUrl = (blob: Blob) => {
    if (typeof URL.createObjectURL !== 'function') return null;
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  };
  const dropUrl = (url: string | null) => {
    if (!url || !urls.current.has(url)) return;
    urls.current.delete(url);
    URL.revokeObjectURL(url);
  };
  // Every preview goes with the page.
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
      urls.current.clear();
    },
    [],
  );
  useEffect(() => {
    if (outcome) status.current?.focus();
  }, [outcome]);
  useEffect(() => {
    if (!focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = null;
  }, [items]);
  useEffect(() => {
    if (adjusting || !refocus.current) return;
    document.getElementById(`${uid}-adjust-${refocus.current}`)?.focus();
    refocus.current = null;
  }, [adjusting, uid]);
  // A picture that cannot be opened here: the focus goes from its (busy) Adjust button to the message's Close button.
  useEffect(() => {
    if (adjusting?.source === null) document.getElementById(`${uid}-adjust-close-${adjusting.id}`)?.focus();
  }, [adjusting, uid]);
  // The decoded picture is released when its editor closes (or another picture's opens), not left to the garbage collector.
  const openSource = adjusting?.source;
  useEffect(() => () => release(openSource), [openSource]);

  const pictureItem = (file: File, zipName?: string): UploadItem => {
    const tooBig = file.size > UPLOAD_LIMITS.character_picture;
    const picture = file.size > 0 && (PICTURE_TYPES.test(file.type) || (!file.type && PICTURE_NAMES.test(file.name)) || (file.type === 'application/octet-stream' && PICTURE_NAMES.test(file.name)));
    // A HEIC picture (an iPhone's, or a .zip of them) says what to do, as the server did before S46 (sixth review).
    const notPicture: Text = isHeic(file) ? { key: 'classPoints.character.batch.reason.IMAGE_HEIC' } : { key: 'classPoints.upload.reason.notPicture' };
    const refused: Text | null = tooBig ? { key: 'classPoints.upload.reason.tooBig', values: { size: formatBytes(file.size, locale), max: formatBytes(UPLOAD_LIMITS.character_picture, locale) } } : picture ? null : notPicture;
    return { id: `u${(seq += 1)}`, file, kind: 'picture', url: picture && !tooBig ? makeUrl(file) : null, name: refused ? '' : nameFromFileName(file.name, nameLocale), ...(zipName ? { zipName } : {}), refused, adjusted: null, edit: null };
  };
  const refusedItem = (fileName: string, reason: Text): UploadItem => ({ id: `u${(seq += 1)}`, file: new File([], fileName), kind: 'picture', url: null, name: '', refused: reason, adjusted: null, edit: null });

  async function addFiles(files: File[]) {
    if (!files.length) return;
    // An earlier result goes, unless it still holds pictures waiting for "Try these again": those stay listed until tried again.
    setOutcome((cur) => (cur?.failed.some((f) => f.item) ? cur : null));
    const next: UploadItem[] = [];
    // While a zip opens, Add waits (the line under it says so) instead of sending the list without its pictures.
    const opens = canOpenZips() && files.some(isZip);
    if (opens) setOpening((n) => n + 1);
    try {
      for (const f of files) {
        if (!isZip(f)) next.push(pictureItem(f));
        else if (!canOpenZips()) next.push({ id: `u${(seq += 1)}`, file: f, kind: 'zip', url: null, name: '', refused: null, adjusted: null, edit: null });
        else {
          // What is left of the page's memory for unpacked pictures (D-293): the list now plus what this choice opened so far.
          const left = ZIP_MEMORY_BYTES - heldBytes(itemsNow.current) - heldBytes(next);
          const memoryFull = { key: 'classPoints.upload.reason.zipMemory', values: { size: formatBytes(ZIP_MEMORY_BYTES, locale) } } as const;
          if (left <= 0) {
            next.push(refusedItem(f.name, memoryFull));
            continue;
          }
          const inside = await zipEntries(f, Math.min(left, C.CHARACTER_BATCH.zipMaxInflatedBytes));
          // Advice that fits a .zip opened here: nothing of it is sent, so there is no "next group" (fifth review).
          if (inside === 'ZIP_UNREADABLE') next.push(refusedItem(f.name, { key: 'classPoints.upload.reason.zipUnreadable' }));
          else if (typeof inside === 'string') next.push(refusedItem(f.name, { key: `classPoints.character.batch.reason.${inside}` }));
          else {
            for (const p of inside.files) next.push(pictureItem(p, f.name));
            // A picture past the budget: the zip's own unpacking limit, or the page's memory when that was the smaller one.
            const overBudget =
              left < C.CHARACTER_BATCH.zipMaxInflatedBytes
                ? t('classPoints.upload.reason.zipMemoryPicture', memoryFull.values)
                : t('classPoints.upload.reason.zipUnpackLimit', { size: formatBytes(C.CHARACTER_BATCH.zipMaxInflatedBytes, locale) });
            for (const r of inside.refused) next.push(refusedItem(r.name, { key: 'classPoints.upload.reason.inZip', values: { zip: f.name, reason: r.reason === 'BATCH_TOO_LARGE' ? overBudget : t(`classPoints.character.batch.reason.${r.reason}`) } }));
          }
        }
      }
    } finally {
      if (opens) setOpening((n) => n - 1);
    }
    const cur = itemsNow.current;
    const room = C.CHARACTER_PICTURES_PER_MINUTE - cur.filter((i) => !i.refused).length;
    const kept: UploadItem[] = [];
    const dropped: UploadItem[] = [];
    let used = 0;
    for (const it of next) {
      if (it.refused || used < room) {
        kept.push(it);
        if (!it.refused) used += 1;
      } else dropped.push(it);
    }
    commit([...cur, ...kept]);
    for (const it of dropped) dropUrl(it.url);
    setTooMany(dropped.length > 0);
  }

  const update = (id: string, patch: Partial<UploadItem>) => commit(itemsNow.current.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  /** Remove gives the focus to the next picture's Remove button, or the one before, or the file picker when none is left. */
  const remove = (id: string) => {
    const cur = itemsNow.current;
    const at = cur.findIndex((i) => i.id === id);
    const next = cur[at + 1] ?? cur[at - 1];
    focusAfter.current = next ? `${uid}-remove-${next.id}` : `${uid}-files`;
    const it = cur[at];
    commit(cur.filter((i) => i.id !== id));
    if (it) dropUrl(it.url);
    if (adjustingId.current === id) adjust(null);
  };
  const startAdjust = async (it: UploadItem) => {
    adjust({ id: it.id, source: undefined });
    const source = await openPicture(it.file);
    // Superseded while it opened (another picture's Adjust, Remove, Add, or the page left): released now, never shown (sixth review).
    if (!mounted.current || adjustingId.current !== it.id) release(source);
    else adjust({ id: it.id, source });
  };
  /** Closes the editor (or its message) of one picture and gives the focus back to that picture's Adjust button. */
  const closeAdjust = (id: string) => {
    refocus.current = id;
    if (adjustingId.current === id) adjust(null);
  };

  const usable = items.filter((i) => !i.refused);
  const missing = missingLine(items, ticked, opening > 0);
  const unnamed = usable.filter((i) => i.kind === 'picture' && !i.name.trim()).length;
  const missingId = `${uid}-missing`;

  function pressAdd() {
    if (busy) return;
    if (missing) {
      setEmphasis((n) => n + 1);
      const firstEmpty = usable.find((i) => i.kind === 'picture' && !i.name.trim());
      if (firstEmpty) document.getElementById(`${uid}-name-${firstEmpty.id}`)?.focus();
      else if (!ticked) tick.current?.focus();
      return;
    }
    void send();
  }

  async function send() {
    setBusy(true);
    adjust(null);
    const en = locales.includes('en');
    const tr = locales.includes('tr');
    const pictures = usable.filter((i) => i.kind === 'picture');
    const zips = usable.filter((i) => i.kind === 'zip');
    const added: string[] = [];
    const failed: Failure[] = [];
    const blobOf = (i: UploadItem) => (i.adjusted ? new File([i.adjusted], i.file.name, { type: 'image/png' }) : i.file);
    // Pictures chosen or dropped while this runs are not part of it: only these leave the list at the end.
    const sent = itemsNow.current;
    /**
     * Waits (saying so) until the request may go without passing the route's or the budget's minute. The request is logged
     * when its answer comes (`settled`): the server spends the budget while it reads and re-encodes each picture, which can
     * be many seconds after the request went, and the answer comes after every one of those charges. That is later than
     * the server counts the request itself (on arrival), so the route's limit is kept too.
     */
    const paced = async (count: number) => {
      for (let wait = paceDelay(sentLog, Date.now(), count); wait > 0; wait = paceDelay(sentLog, Date.now(), count)) {
        // The figure counts down each second (sixth review); the status line says the figure the wait started with, once.
        const said = Math.ceil(wait / 1000);
        const until = Date.now() + wait;
        for (let left = wait; left > 0; left = until - Date.now()) {
          setWaiting({ left: Math.ceil(left / 1000), said });
          await new Promise((res) => setTimeout(res, left % 1000 || 1000));
        }
      }
      setWaiting(null);
    };
    const settled = (count: number) => {
      const now = Date.now();
      sentLog = [...sentLog.filter((r) => r.at > now - PACE_WINDOW_MS), { at: now, pictures: count }];
    };
    for (const group of requestsOf(pictures, (i) => (i.adjusted ?? i.file).size)) {
      await paced(group.length);
      try {
        const r = await upload(C.uploadCharacterBatch, { confirmed: true, en, tr }, group.map(blobOf), undefined, undefined, { names: JSON.stringify(group.map((i) => i.name.trim())) });
        // One answer per picture sent (the server answers a named part once). Should that ever not hold, the answers are
        // listed by their own file names rather than put on the wrong thumbnails.
        if (r.results.length === group.length) {
          group.forEach((item, k) => {
            const res = r.results[k]!;
            if (res.picture) added.push(res.picture.id);
            else failed.push({ item, file: item.file.name, reason: { key: `classPoints.character.batch.reason.${res.reason ?? 'FAILED'}` } });
          });
        } else {
          for (const res of r.results) {
            if (res.picture) added.push(res.picture.id);
            else failed.push({ item: null, file: res.file, reason: { key: `classPoints.character.batch.reason.${res.reason ?? 'FAILED'}` } });
          }
        }
      } catch (err) {
        for (const item of group) failed.push({ item, file: item.file.name, reason: errorText(t, err) });
      } finally {
        settled(group.length);
      }
    }
    // A zip sent as it is (no zip reader here): one request of its own, so every answer is about its pictures. Pictures past the
    // server's limits for one request have no "next group" to go in: the teacher splits the .zip or chooses them (sixth review).
    const zipReason = (reason: string | null): Text =>
      reason === 'BATCH_FULL'
        ? { key: 'classPoints.upload.reason.zipPictureLimit', values: { max: C.CHARACTER_BATCH.maxPictures } }
        : reason === 'BATCH_TOO_LARGE'
          ? { key: 'classPoints.upload.reason.zipUnpackLimit', values: { size: formatBytes(C.CHARACTER_BATCH.zipMaxInflatedBytes, locale) } }
          : { key: `classPoints.character.batch.reason.${reason ?? 'FAILED'}` as Text['key'] };
    for (const z of zips) {
      // The server tries at most `maxPictures` pictures of one request, zip entries included.
      await paced(C.CHARACTER_BATCH.maxPictures);
      try {
        const r = await upload(C.uploadCharacterBatch, { confirmed: true, en, tr }, [z.file]);
        for (const res of r.results) {
          if (res.picture) added.push(res.picture.id);
          else failed.push({ item: null, file: res.file, reason: zipReason(res.reason) });
        }
      } catch (err) {
        failed.push({ item: z, file: z.file.name, reason: errorText(t, err) });
      } finally {
        settled(C.CHARACTER_BATCH.maxPictures);
      }
    }
    await qc.invalidateQueries({ queryKey: LIBRARY_KEY });
    // The thumbnails clear (their previews go, except those of pictures to try again) and the tick is asked again next time.
    const keep = new Set(failed.flatMap((f) => (f.item ? [f.item.id] : [])));
    for (const i of sent) if (!keep.has(i.id)) dropUrl(i.url);
    const sentIds = new Set(sent.map((i) => i.id));
    commit(itemsNow.current.filter((i) => !sentIds.has(i.id)));
    setTicked(false);
    setTooMany(false);
    setBusy(false);
    // Pictures of an earlier result still waiting for "Try these again" stay listed before this result's.
    setOutcome((cur) => ({ added: added.length, failed: [...(cur?.failed.filter((f) => f.item) ?? []), ...failed] }));
    if (added.length) onAdded(added);
  }

  const retry = () => {
    if (!outcome) return;
    const back = outcome.failed.flatMap((f) => (f.item ? [f.item] : []));
    commit([...itemsNow.current, ...back]);
    setOutcome({ ...outcome, failed: outcome.failed.filter((f) => !f.item) });
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    void addFiles([...(e.dataTransfer?.files ?? [])]);
  };
  const textOf = (x: Text | string) => (typeof x === 'string' ? x : t(x.key, x.values));

  return (
    <section className="cc-card cc-stack cc-character-upload" aria-labelledby={`${uid}-title`} data-testid="character-upload">
      <h2 id={`${uid}-title`} className="cc-h2">
        {t('classPoints.upload.title')}
      </h2>
      <p>{t('classPoints.character.rules')}</p>
      <p className="cc-muted">{t('classPoints.character.fileHint')}</p>
      <div className="cc-upload-drop" onDragOver={(e) => e.preventDefault()} onDrop={onDrop} data-testid="character-drop">
        <IconImage />
        <p>{t('classPoints.upload.drop')}</p>
        <FilePick id={`${uid}-files`} testId="character-files" label={t('classPoints.upload.choose')} icon={<IconImage />} accept={C.CHARACTER_BATCH_ACCEPT} multiple onFiles={(files) => void addFiles(files)} />
      </div>
      {opening ? (
        <p className="cc-muted" role="status" data-testid="character-opening-zip">
          {t('classPoints.upload.openingZip')}
        </p>
      ) : null}
      {tooMany ? (
        <p className="cc-row cc-upload-note" role="status">
          <IconAlert />
          {t('classPoints.upload.tooMany', { max: C.CHARACTER_PICTURES_PER_MINUTE })}
        </p>
      ) : null}
      {items.length ? (
        <>
          <p className="cc-upload-count" role="status" data-testid="character-upload-count">
            {unnamed ? t('classPoints.upload.readyNeed', { ready: t('classPoints.upload.ready', { count: usable.length }), missing: t('classPoints.upload.needName', { count: unnamed }) }) : t('classPoints.upload.ready', { count: usable.length })}
          </p>
          <ul className="cc-upload-list" aria-label={t('classPoints.upload.list')}>
            {items.map((it) => {
              const fileId = `${uid}-file-${it.id}`;
              const open = adjusting?.id === it.id;
              return (
                <li key={it.id} className="cc-upload-item" data-refused={it.refused ? '' : undefined} data-adjusting={open ? '' : undefined} data-testid="character-upload-item">
                  {it.url ? (
                    <img className="cc-character-art cc-upload-item__art" src={it.url} alt="" decoding="async" loading="lazy" onError={() => !it.refused && !it.adjusted && update(it.id, { refused: { key: 'classPoints.upload.reason.notPicture' }, name: '' })} />
                  ) : (
                    <span className="cc-character-art cc-upload-item__art cc-upload-item__none" aria-hidden="true">
                      {it.kind === 'zip' ? <IconNote /> : <IconImage />}
                    </span>
                  )}
                  <p id={fileId} className="cc-upload-item__file">
                    {it.zipName ? t('classPoints.upload.fileInZip', { zip: it.zipName, file: it.file.name }) : it.file.name}
                  </p>
                  {it.refused ? (
                    <p className="cc-row cc-upload-item__reason" data-testid="character-upload-reason">
                      <IconAlert />
                      {textOf(it.refused)}
                    </p>
                  ) : it.kind === 'zip' ? (
                    <p className="cc-muted">{t('classPoints.upload.zipAsOne')}</p>
                  ) : (
                    <div className="cc-field">
                      <label htmlFor={`${uid}-name-${it.id}`} className="cc-field__label">
                        {t('classPoints.upload.nameLabel', { file: it.file.name })}
                      </label>
                      <input
                        id={`${uid}-name-${it.id}`}
                        className="cc-input"
                        value={it.name}
                        maxLength={C.CHARACTER_NAME_MAX}
                        aria-invalid={it.name.trim() ? undefined : true}
                        aria-describedby={it.name.trim() ? undefined : `${uid}-need-${it.id}`}
                        onChange={(e) => update(it.id, { name: e.target.value })}
                        disabled={busy}
                        data-testid="character-upload-name"
                      />
                      {it.name.trim() ? null : (
                        <p id={`${uid}-need-${it.id}`} className="cc-row cc-upload-item__need" data-testid="character-name-needed">
                          <IconAlert />
                          {t('classPoints.upload.nameNeeded')}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="cc-row cc-wrap cc-upload-item__tools">
                    {!it.refused && it.kind === 'picture' && (!open || adjusting.source === undefined) ? (
                      // While the picture opens the button stays (busy), so the focus stays on it (fifth review).
                      <Button
                        id={`${uid}-adjust-${it.id}`}
                        size="small"
                        aria-describedby={fileId}
                        aria-disabled={open ? true : undefined}
                        onPress={() => (open ? undefined : void startAdjust(it))}
                        isDisabled={busy}
                        data-busy={open ? '' : undefined}
                        data-testid="character-adjust"
                      >
                        <IconMove />
                        {t('classPoints.upload.adjust')}
                      </Button>
                    ) : null}
                    <Button id={`${uid}-remove-${it.id}`} size="small" aria-describedby={fileId} onPress={() => remove(it.id)} isDisabled={busy} data-testid="character-remove">
                      <IconTrash />
                      {t('classPoints.upload.remove')}
                    </Button>
                  </div>
                  {open ? (
                    adjusting.source ? (
                      <CircleAdjust
                        source={adjusting.source}
                        fileName={it.file.name}
                        {...(it.edit ? { initial: it.edit } : {})}
                        onDone={(blob, edit) => {
                          if (blob) {
                            // The new preview replaces the one before (the original picture's, or an earlier square's): that one is released.
                            const url = makeUrl(blob);
                            if (url) dropUrl(it.url);
                            update(it.id, { adjusted: blob, edit, url: url ?? it.url });
                          }
                          closeAdjust(it.id);
                        }}
                        onCancel={() => closeAdjust(it.id)}
                      />
                    ) : adjusting.source === undefined ? (
                      <p className="cc-muted" role="status" data-testid="character-adjust-opening">
                        {t('classPoints.upload.openingPicture')}
                      </p>
                    ) : (
                      <div className="cc-row cc-wrap">
                        <p className="cc-muted" role="status" data-testid="character-adjust-failed">
                          {t('classPoints.upload.cannotOpen')}
                        </p>
                        <Button id={`${uid}-adjust-close-${it.id}`} size="small" aria-describedby={fileId} onPress={() => closeAdjust(it.id)} data-testid="character-adjust-close">
                          <IconX />
                          {t('classPoints.upload.closeMessage')}
                        </Button>
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
          <label className="cc-tick cc-tick--choice">
            <input ref={tick} type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={busy} data-testid="character-confirm" />
            <span>{t('classPoints.upload.confirm', { count: Math.max(1, usable.length) })}</span>
          </label>
          <div className="cc-stack cc-upload-send">
            <Button variant="primary" size="big" onPress={pressAdd} aria-disabled={missing || busy ? true : undefined} aria-describedby={missing ? missingId : undefined} data-testid="character-add">
              <IconUpload />
              {t('classPoints.upload.add', { count: usable.length })}
            </Button>
            {missing ? (
              <p id={missingId} key={emphasis} className="cc-row cc-upload-missing" data-emphasis={emphasis ? '' : undefined} data-testid="character-missing">
                <IconNote />
                {textOf(missing)}
              </p>
            ) : null}
          </div>
        </>
      ) : null}
      {busy ? <p role="status">{t('classPoints.character.uploading')}</p> : null}
      {waiting !== null ? (
        <p className="cc-muted" data-testid="character-upload-waiting">
          <span aria-hidden="true" data-testid="character-upload-countdown">
            {t('classPoints.upload.waiting', { count: waiting.left })}
          </span>
          <span className="cc-visually-hidden" role="status">
            {t('classPoints.upload.waiting', { count: waiting.said })}
          </span>
        </p>
      ) : null}
      {outcome ? (
        <div className="cc-stack cc-character-results" data-testid="character-upload-outcome">
          <p ref={status} tabIndex={-1} className="cc-row cc-upload-added" data-none={outcome.added ? undefined : ''} role="status" data-testid="character-added">
            {outcome.added ? <IconCheck /> : <IconAlert />}
            {outcome.added ? t('classPoints.upload.added', { count: outcome.added }) : t('classPoints.upload.noneAdded')}
          </p>
          {outcome.failed.length ? (
            <>
              <h3 className="cc-h3">{t('classPoints.upload.notAdded')}</h3>
              <ul>
                {outcome.failed.map((f, i) => (
                  <li key={i} data-ok="false">
                    <IconAlert />
                    <span>
                      <strong>{f.file}</strong>{' '}{textOf(f.reason)}
                    </span>
                  </li>
                ))}
              </ul>
              {outcome.failed.some((f) => f.item) ? (
                <Button onPress={retry} data-testid="character-retry">
                  <IconUndo />
                  {t('classPoints.upload.retry')}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

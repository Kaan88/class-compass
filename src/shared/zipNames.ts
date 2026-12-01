/**
 * S46 review (D-244): the name of a .zip entry, the same on the upload page (`zipEntries`) and on the server (`listZip`).
 * With the UTF-8 flag (bit 11) it is UTF-8. Without it, a name in plain ASCII or valid UTF-8 (macOS writes UTF-8 without the
 * flag) is read as such; anything else is read as the DOS code page Windows' own zip and 7-Zip use on a Turkish system,
 * CP857 (ç ş ı ğ İ Ş Ğ and the Western letters of CP437 at the same places), so "Çiçek_kedi.png" zipped on a Turkish PC
 * keeps its letters. The three positions CP857 leaves empty read as U+FFFD, which `nameFromFileName` treats as no name.
 */

/** Bytes 0x80 to 0xFF of CP857. */
const CP857 = '\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u0131\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u0130\u00d6\u00dc\u00f8\u00a3\u00d8\u015e\u015f\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u011e\u011f\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u00c0\u00a9\u2563\u2551\u2557\u255d\u00a2\u00a5\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u00e3\u00c3\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u00ba\u00aa\u00ca\u00cb\u00c8\ufffd\u00cd\u00ce\u00cf\u2518\u250c\u2588\u2584\u00a6\u00cc\u2580\u00d3\u00df\u00d4\u00d2\u00f5\u00d5\u00b5\ufffd\u00d7\u00da\u00db\u00d9\u00ec\u00ff\u00af\u00b4\u00ad\u00b1\ufffd\u00be\u00b6\u00a7\u00f7\u00b8\u00b0\u00a8\u00b7\u00b9\u00b3\u00b2\u25a0\u00a0';

export function zipEntryName(raw: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag || raw.every((b) => b < 0x80)) return new TextDecoder('utf-8').decode(raw);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    let out = '';
    for (const b of raw) out += b < 0x80 ? String.fromCharCode(b) : CP857[b - 0x80]!;
    return out;
  }
}

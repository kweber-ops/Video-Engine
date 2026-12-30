// Subtitles from the times of the spoken words: at most two lines, broken where one would take a breath.
import type { Film } from '../engine/types.ts';

export interface SubtitleCue { from: number; to: number; text: string }
type Word = Film['lines'][number]['words'][number];

/** The words in one or two lines of at most `letters`, or null if they need more. */
function rows(words: Word[], letters: number): string | null {
  const all = words.map(w => w.text), whole = all.join(' ');
  if (whole.length <= letters || all.length === 1) return whole;
  const splits = all.slice(1).map((_, i) => [all.slice(0, i + 1).join(' '), all.slice(i + 1).join(' ')] as const).filter(x => x.every(r => r.length <= letters));
  const even = ([a, b]: readonly [string, string]): number => Math.abs(a.length - b.length) - (/[,.;:!?]$/.test(a) ? 8 : 0);
  return splits.length ? splits.sort((a, b) => even(a) - even(b))[0]!.join('\n') : null;
}

export function cuesOf(lines: Film['lines'], { letters }: { letters: number }): SubtitleCue[] {
  const groups: Word[][] = [];
  for (const line of lines) {
    let left = line.words, before = groups.at(-1);
    // Single words that follow each other quickly stand together, otherwise the text would flicker.
    if (before && left[0] && left[0].a - before[0]!.a < 1.2 && rows([...before, ...left], letters)) { before.push(...left); continue; }
    while (left.length) {
      let n = left.findIndex((_, i) => rows(left.slice(0, i + 1), letters) === null); if (n < 0) n = left.length;
      const pause = n < left.length ? left.slice(0, n).findLastIndex(w => /[,.;:!?]$/.test(w.text)) + 1 : 0;
      before = left.slice(0, pause > n * .4 ? pause : n); groups.push(before); left = left.slice(before.length);
    }
  }
  // A text stays a little longer than its last word, but never into the next one.
  return groups.map((g, i) => ({ from: g[0]!.a, to: Math.max(g.at(-1)!.b, Math.min(groups[i + 1]?.[0]!.a ?? Infinity, g.at(-1)!.b + .6)), text: rows(g, letters)! }));
}

/** Rounded first, then split: otherwise 59.9996 seconds become "00:60.000", and the browser leaves out a subtitle with such a time. */
const clock = (t: number): string => { const ms = Math.round(t * 1000); return `${String(Math.floor(ms / 60_000)).padStart(2, '0')}:${(ms % 60_000 / 1000).toFixed(3).padStart(6, '0')}`; };
export const vttOf = (cues: SubtitleCue[]): string => `WEBVTT\n\n${cues.map(c => `${clock(c.from)} --> ${clock(c.to)}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')}`;

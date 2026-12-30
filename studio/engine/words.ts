// Words are the anchors of the film: a cue names a word, and the voice says when it is spoken.
import type { Words } from './types.ts';

const isWord = (w: string): boolean => /[\p{L}\p{N}]/u.test(w);

/** Splits like the voice does: at spaces. A dash that stands alone is not a word. */
export const wordsOf = (text: string): string[] => text.split(/\s+/).filter(isWord);

/** The same words for the eye: a sign that stands alone belongs to the word before it, as in "49 €" or "Fragen & Antworten". */
export function wordsWithSigns(text: string): string[] {
  const words: string[] = []; let first = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (isWord(w)) { words.push(first + w); first = ''; }
    else if (words.length) words[words.length - 1] += ` ${w}`;
    else first += `${w} `;
  }
  return words;
}

/** 'Excel-Listen.' and 'excel-listen' are the same word. */
export const plainWord = (w: string): string => w.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '').replace(/^-+|-+$/g, '');

let signs: Intl.Segmenter | undefined;
/** The signs that people see. An emoji is one, although it can be many characters, and so is a letter with its accent. */
export const signsOf = (text: string): string[] => Array.from((signs ??= new Intl.Segmenter('en')).segment(text), x => x.segment);

export interface CueTarget { line: string; word?: string; nth: number }

/** 'l4' = the line, 'l4:sieben' = that word, 'l4:das#2' = the second time it is said. */
export function parseCue(target: string): CueTarget | null {
  const m = /^([a-z]\w*)(?::(.+?))?(?:#(\d+))?$/i.exec(target.trim());
  return m ? { line: m[1]!, word: m[2], nth: m[3] ? +m[3] : 1 } : null;
}

/** Position of the word in the line, -1 if it is not said there. */
export function wordIndex(text: string, word: string, nth = 1): number {
  const want = plainWord(word);
  let seen = 0;
  return wordsOf(text).findIndex(w => plainWord(w) === want && ++seen === nth);
}

/** The colour of the letters of word `i` in a block of a photo, and that of the ground behind them. Nothing if the photo was taken before the studio measured it. */
export const colorsOf = ({ colors }: Words, i: number): [ink: string, ground: string] | undefined => colors?.[colors.length > 1 ? i : 0];

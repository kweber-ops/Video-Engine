// The ear: a speech recognizer on this computer that says how well every spoken word is understood. Nobody has to have it: without it everything works, only that nobody notices a word that the voice swallows.
// listen.py listens. This file starts it and says what its numbers mean.
import { join } from 'node:path';
import type { Film, Lang, LineTiming } from '../engine/types.ts';
import { wordsOf, wordsWithSigns } from '../engine/words.ts';
import { StudioError } from '../project/paths.ts';
import { lacking } from '../setup/setup.ts';
import { run, tool, voiceDir } from '../setup/tools.ts';
import type { Mix } from '../sound/mix.ts';
import { EAR, isHere } from './voices.ts';

/** One line for listen.py, which explains the fields. */
export interface Spoken { id: string; words: string[]; other?: string[]; sounds: string[]; part?: [number, number]; ask?: boolean }
/** Line -> for every sound of it how sure the ear is of each word, from 0 to 1. And for the last sound: number of a word that is hard to understand -> what the ear hears in its place. A line that is too long for it is missing in both. */
export interface Answer { sure: Record<string, number[][]>; instead: Record<string, Record<number, string>> }

/** closely: false = only the numbers, and only one look at each sound. Enough to compare recordings of the same line. */
export async function listen(lang: Lang, lines: Spoken[], { signal, closely = true }: { signal?: AbortSignal | undefined; closely?: boolean } = {}): Promise<Answer> {
  if ((await lacking(EAR)).length) throw new StudioError('old', 'Some of its files are missing or damaged.');         // with a damaged one it can still start, and then it finds every word unclear
  const ear = EAR.files.map(f => join(voiceDir(), f.name)), { out } = await run(tool('python'), ['-I', '-X', 'utf8', join(import.meta.dirname, 'listen.py')], { input: JSON.stringify({ ear, lang, closely, lines }), signal });
  return JSON.parse(out.toString()) as Answer;
}

/** More than this, and a word is understood. Whether the ear is sure by 0.7 or 0.9 says more about the ear than about the word. */
const CLEAR = .5;

/** A word that is hard to understand. nr: which one of its line it is, the first is 0. sure: how sure the ear is that it was said, 0 to 1. instead: what it hears in its place, '' for nothing. */
export interface Heard { nr: number; word: string; sure: number; instead: string }
const bare = (word: string): string => word.replace(/^[^\p{L}\p{N}]+|[\s.,:;!?…"“”„‘’«»()–—-]+$/gu, '');
const heardIn = (words: string[], { sure, instead }: Answer, id: string): Heard[] => Object.entries(instead[id] ?? {}).map(([nr, heard]) => ({ nr: +nr, word: bare(words[+nr]!), sure: sure[id]!.at(-1)![+nr]!, instead: heard }));
/** The same words as they are noted beside the recording, see LineTiming. So a later call still names them, also on a computer without an ear. */
export const asNote = (heard: Heard[]): NonNullable<LineTiming['unclear']> => heard.map(w => [w.nr, +w.sure.toFixed(2), w.instead]);
export const fromNote = (text: string, note: LineTiming['unclear'] = []): Heard[] => { const words = wordsWithSigns(text); return note.filter(([nr]) => words[nr]).map(([nr, sure, instead]) => ({ nr, word: bare(words[nr]!), sure, instead })); };
/** The words of a line that are hard to understand in its last sound, the worst first. `before`: those of an earlier listening. They count until they are clear: with the clearest recording 8 of 12 such words got over 0.5, and another recognizer understood 7 of these, but only one of the 4 that had just got better. */
export const unclearIn = (heard: Answer, id: string, text: string, before: Heard[] = []): Heard[] => {
  const now = heardIn(wordsWithSigns(text), heard, id), still = before.filter(w => !now.some(x => x.nr === w.nr)).map(w => ({ ...w, sure: heard.sure[id]!.at(-1)![w.nr]! })).filter(w => w.sure < CLEAR);
  return [...now, ...still].sort((a, b) => a.sure - b.sure);
};

/** Which of these sounds of a line is understood best: the number of the one whose worst word is the clearest, and if that is the same, of the one with the clearest words. The first one is the calm one.
 *  It stays unless another one is better by more than chance: from one listening to the next the number of the same recording changes by less than 0.15, 19 of 20 times for any word, but only 7 of 10 times for one at the edge. */
export function clearest(sounds: number[][]): number {
  const worst = sounds.map(x => Math.min(CLEAR, ...x)), all = sounds.map(x => x.reduce((n, y) => n + y, 0)), best = sounds.map((_, i) => i).sort((a, b) => worst[b]! - worst[a]! || all[b]! - all[a]!)[0]!;
  return worst[best]! >= worst[0]! + .15 ? best : 0;
}

// ---- what helps

const percent = (x: number): string => `${Math.round(x * 100)} %`;
/** '"Halle" is 1 % clear and sounds like "alle"' */
export const asHeard = ({ word, sure, instead }: Heard): string => `"${word}" is ${percent(sure)} clear and ${instead ? `sounds like "${instead}"` : 'as good as not there'}`;

/** The spelling for the voice with a comma before these words: after a short pause it speaks them anew. That made 3 of 4 words clear in the middle of a sentence. Null if there is no place for one: at the start of a line, or behind another sign. */
export function withCommas(say: string, words: Heard[]): string | null {
  const pieces = say.trim().split(/\s+/), starts = [...pieces.keys()].filter(i => wordsOf(pieces[i]!).length), before = words.map(w => starts[w.nr]! - 1).filter(i => /[\p{L}\p{N}]$/u.test(pieces[i] ?? ''));
  return before.length ? pieces.map((p, i) => (before.includes(i) ? `${p},` : p)).join(' ') : null;
}

/** For the words that a comma cannot help. Tried with 13 words that the two voices swallow: written as they sound or cut at the seam 8 of them got clear, spoken slower none. */
export const OTHERWISE = 'What helps if a comma does not, or if there is no place for one: write the word in "say" as it sounds ("Imehls" for "E-Mails") or cut it at the seam ("Praxis-Software"), or take other words in the text ("Mit Fundstelle" for "Fundstelle"). Speaking slower does not help. A name can stay if it should sound like what the ear has heard.';

// ---- the finished sound

/** A word that is understood in the voice alone, but not under music and effects. at: the second of the film in which it starts, alone: how sure the ear is without them. */
export interface Lost extends Heard { line: string; at: number; alone: number }
/** '"per" in l4 at 12.4 s, 99 % clear in the voice alone, 2 % in the mix, where it sounds like "Herr"' */
export const asLost = ({ word, line, at, alone, sure, instead }: Lost): string => `"${word}" in ${line} at ${at.toFixed(1)} s, ${percent(alone)} clear in the voice alone, ${percent(sure)} in the mix, where it ${instead ? `sounds like "${instead}"` : 'is as good as not there'}`;

/** Listens to the voice alone and to the finished sound, as mixFilm has made them, and names the words that get lost only there. Null if there is no ear on this computer, or none that works. */
export async function lostInMix(film: Film, mix: Pick<Mix, 'wav' | 'stems' | 'missing'>, signal?: AbortSignal): Promise<Lost[] | null> {
  if (!isHere(EAR)) return null;
  const lines = film.lines.filter(l => !l.guess && !mix.missing.includes(l.id)).sort((a, b) => a.at - b.at), end = (i: number): number => lines[i]!.at + lines[i]!.dur;
  const cut = (i: number): number => Math.max(i ? end(i - 1) : 0, lines[i]!.at - .3);                 // where one line ends for the ear and the next one starts. It hears the film as it is, with the music between the words
  try {
    const heard = await listen(film.lang, lines.map((l, i) => ({ id: l.id, words: l.words.map(w => w.text), part: [cut(i), Math.min(end(i) + 2, i + 1 < lines.length ? cut(i + 1) : film.duration)], sounds: [mix.stems.voice, mix.wav] })), { signal });
    return lines.flatMap(l => heardIn(l.words.map(w => w.text), heard, l.id).map(w => ({ ...w, line: l.id, at: l.words[w.nr]!.a, alone: heard.sure[l.id]![0]![w.nr]! }))).filter(w => w.alone > CLEAR);
  } catch (e) {
    if ((e as StudioError).code === 'stopped') throw e;
    return null;
  }
}

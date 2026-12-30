// The words of the voice, and what waits for them. Only rules: nothing here knows the page.
import type { Film, Lang, Line, Problem, Script, Timed, Timing } from '../engine/types.ts';
import { parseCue, plainWord, wordIndex, wordsOf } from '../engine/words.ts';
import type { Op } from '../project/store.ts';

export type Spoken = Film['lines'][number];
/** The seconds a line has left until the next one or the end of its scene, below zero if it is too long. An estimate is only good to a tenth of a second. */
export function leftOf(film: Film, l: Spoken): number {
  const end = film.lines.reduce((a, x) => (x.scene === l.scene && x.at > l.at ? Math.min(a, x.at) : a), film.scenes.find(s => s.id === l.scene)!.to), parts = l.guess ? 10 : 100;
  return Math.round((end - l.at - l.dur) * parts) / parts;
}
export const leftIn = (left: number, guess?: boolean): string => `${Math.abs(left).toFixed(guess ? 1 : 2)} s ${left < 0 ? 'too long' : 'free'}`;

/** What a line needs: a recording, a new one because it has changed, or nothing. */
export type Recorded = 'recorded' | 'old' | 'missing';
export const recorded = (l: Spoken, timing: Timing | null | undefined, problems: Problem[], lang: Lang): Recorded => (!timing?.lines[l.id] ? 'missing' : l.guess || ofVoice(problems, lang).some(p => p.code === 'line-changed' && p.where === l.id) ? 'old' : 'recorded');
/** What is wrong with the recording in one language. */
export const ofVoice = (problems: Problem[], lang: Lang): Problem[] => problems.filter(p => p.code.startsWith('line-') && (p.text.includes(`"${lang}"`) || p.text.includes(`(${lang})`)));

// ---- words that somebody writes anew

/** Which word of the new text each old word has become. Words that are the same find each other, also when one of them has moved. A word that is gone gives its place to the one that stands there now. */
export function follow(before: string[], after: string[]): number[] {
  const n = before.length, m = after.length, best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i]![j] = plainWord(before[i]!) === plainWord(after[j]!) ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const to = new Array<number>(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) if (plainWord(before[i]!) === plainWord(after[j]!)) to[i++] = j++; else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++; else j++;
  for (let i = 0; i < n; i++) if (to[i]! < 0) to[i] = after.findIndex((w, j) => plainWord(w) === plainWord(before[i]!) && !to.includes(j));
  for (let i = 0, from = -1, a = -1; i < n; i++) {                                  // from, a: the last pair before this word
    if (to[i]! >= 0) { from = i; a = to[i]!; continue; }
    const next = to.slice(i).find(x => x >= 0) ?? m, low = a + 1, high = next - 1; to[i] = low <= high ? Math.min(high, a + i - from) : Math.max(0, Math.min(m - 1, a < 0 ? next : a));
  }
  return to;
}
/** 'l4:das#2': how a cue names the word at this place. */
function targetOf(line: string, words: string[], i: number): string {
  const plain = plainWord(words[i]!), nth = words.slice(0, i + 1).filter(w => plainWord(w) === plain).length; return `${line}:${plain}${nth > 1 ? `#${nth}` : ''}`;
}

/** Another text for a line. Its spelling for the voice stays for all words that stay, and what waited for a word that is gone waits for the one that has taken its place. */
export function rewrite(script: Script, id: string, lang: Lang, text: string): Op[] {
  const line = script.lines.find(l => l.id === id)!, before = wordsOf(line.text[lang] ?? ''), after = wordsOf(text), to = follow(before, after), ops: Op[] = [{ do: 'set', at: `lines/${id}/text/${lang}`, to: text }];
  if (line.say?.[lang] !== undefined) {
    const said = wordsOf(line.say[lang]!), out = [...after]; to.forEach((j, i) => { if (said.length === before.length && after[j] !== undefined && plainWord(after[j]!) === plainWord(before[i]!)) out[j] = said[i]!; });
    ops.push(spell(line, lang, out.join(' '), text));
  }
  if (after.length) for (const c of script.cues) {
    const cue = parseCue(c.at[lang] ?? ''); if (cue?.line !== id || !cue.word) continue;
    const i = wordIndex(line.text[lang] ?? '', cue.word, cue.nth), now = i < 0 ? c.at[lang]! : targetOf(id, after, to[i]!); if (now !== c.at[lang]) ops.push({ do: 'set', at: `cues/${c.id}/at/${lang}`, to: now });
  }
  return ops;
}
/** How the voice should say it. The same as the text means no spelling at all. */
export const spell = (line: Line, lang: Lang, say: string, text = line.text[lang] ?? ''): Op => ({ do: 'set', at: `lines/${line.id}/say/${lang}`, to: !say.trim() || say.trim() === text.trim() ? null : say.trim() });

// ---- what something can wait for

export interface Anchor { value: string; name: string; cue?: string; target: string }
const bare = (word: string): string => word.replace(/[.,:;!?]+$/, '');
/** The word a cue stands for, without its signs, or ''. */
export function wordOf(script: Script, cue: string | undefined, lang: Lang): string {
  const at = parseCue(script.cues.find(c => c.id === cue)?.at[lang] ?? ''), text = script.lines.find(l => l.id === at?.line)?.text[lang]; if (!at || !text) return '';
  return bare(wordsOf(text)[at.word ? wordIndex(text, at.word, at.nth) : 0] ?? '');
}
/** The words a movement or a sound of this scene can wait for. A word without a cue gets one, but only in a film with one language: in a second language the person has to say which word it is.
 *  Two cues can stand for the same word, then the one that is in use (`mine`) counts. */
export function anchorsOf(script: Script, scene: string, lang: Lang, mine = ''): { line: string; list: Anchor[] }[] {
  const cueAt = (line: string, i: number, text: string) => { const all = script.cues.filter(c => { const t = parseCue(c.at[lang] ?? ''); return t?.line === line && (t.word ? wordIndex(text, t.word, t.nth) === i : i === 0); }); return all.find(c => c.id === mine) ?? all[0]; };
  return script.lines.filter(l => l.scene === scene).map(l => {
    const text = l.text[lang] ?? '', words = wordsOf(text);
    return {
      line: text, list: words.flatMap((w, i): Anchor[] => {
        const cue = cueAt(l.id, i, text), target = targetOf(l.id, words, i);
        return cue || script.languages.length === 1 ? [{ value: cue ? `cue ${cue.id}` : `new ${target}`, name: bare(w), ...(cue ? { cue: cue.id } : {}), target }] : [];
      }),
    };
  });
}

/** Hangs a movement or a sound ('moves/s01.mails') on something else. `t`: the second of its scene at which it starts now. It keeps it, unless it goes to another word. */
export function hang(at: string, x: Timed, value: string, t: number, script: Script, lang: Lang): Op[] {
  if (value === 'second') return [{ do: 'set', at: `${at}/cue`, to: null }, { do: 'set', at: `${at}/off`, to: null }, { do: 'set', at: `${at}/t`, to: +t.toFixed(2) }];
  const [kind, name = ''] = value.split(' '), fixed: Op[] = x.cue === undefined ? [{ do: 'set', at: `${at}/t`, to: null }, { do: 'set', at: `${at}/off`, to: 0 }] : [];
  if (kind === 'cue') return [{ do: 'set', at: `${at}/cue`, to: name }, ...fixed];
  const word = name.slice(name.indexOf(':') + 1).replace(/[^a-z0-9]/g, '') || 'word', taken = new Set(script.cues.map(c => c.id)); let id = word;
  for (let i = 2; taken.has(id); i++) id = `${word}${i}`;
  return [{ do: 'add', at: 'cues', item: { id, at: { [lang]: name } } }, { do: 'set', at: `${at}/cue`, to: id }, ...fixed];
}

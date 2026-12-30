// Check 6: the loudness, measured in the finished MP4, because that is what people hear.
import { basename } from 'node:path';
import { CLEAR, listen } from '../commands/wave.ts';
import type { Film, Format, Lang } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import { linePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { LOUD, measure } from '../sound/loud.ts';
import { mixFilm } from '../sound/mix.ts';
import { asHeard, fromNote } from '../voice/listen.ts';
import type { Finding, Result } from './finding.ts';
import { count, quote } from './pace.ts';

/** Whether the MP4 shows the film as it is now. Only then its sound says something: otherwise nothing is measured, and the check stays open. */
export type DraftState = 'none' | 'old' | 'other' | 'own';

const MUSIC = 0.6;                                                                  // the volume of the music in a new film

/** Spoken lines that the music covers, with the numbers of `npx studio sound`. The export has made this mix, so nothing is mixed twice. If the music is louder than every line, the voice is as good as off. */
async function covered(p: Project, film: Film): Promise<{ items: Finding[]; hints: Finding[] }> {
  const { lines } = listen(film, await mixFilm(p, film.lang, { partial: true })).levels, [worst, ...others] = lines.filter(l => l.over < CLEAR).sort((a, b) => a.over - b.over), lost = lines.every(l => l.over < 0); if (!worst) return { items: [], hints: [] };
  const { voice, music } = film.volume, line = film.lines.find(l => l.id === worst.id)!, [what, now, to] = voice < 1 ? ['voice', voice, 1] : ['music', music, music > MUSIC ? MUSIC : +(music * 0.7).toFixed(2)];
  const found: Finding = {
    key: 'covered', at: line.at, to: line.at + line.dur, text: lost ? `nobody can follow the voice, because the music is louder in every line, in ${quote(line.text)} (${line.id}) by ${-worst.over} dB. One understands it easily if it is at least ${CLEAR} dB louder than the music.` : `the music covers ${quote(line.text)} (${line.id}): the voice is ${worst.over < 0 ? `even ${-worst.over} dB quieter` : `only ${worst.over} dB louder`} there, from ${CLEAR} dB on one understands it easily.${others.length ? ` The same goes for ${others.map(l => l.id).join(', ')}.` : ''}`,
    fix: `Turn the ${what} ${what === 'voice' ? 'up' : 'down'} from ${now} to ${to}: npx studio op ${p.film} set volume/${what} ${to}. Then export the film again.`,
  };
  return { items: lost ? [found] : [], hints: lost ? [] : [found] };
}

/** What the ear has noted beside the recordings, see LineTiming. It is sometimes wrong, so this is never red. */
const swallowed = (p: Project, { lang, lines }: Film): Finding[] => lines.flatMap(l => {
  const rec = p.timing[lang]?.lines[l.id], heard = rec?.of === linePrint(p, l.id, lang) ? fromNote(l.text, rec.unclear) : []; if (!heard.length) return [];
  return [{ key: `unclear ${l.id}`, at: l.at, to: l.at + l.dur, text: `${heard.length > 1 ? 'some words are' : 'a word is'} hard to understand in ${quote(l.text)} (${l.id}): ${heard.map(asHeard).join(', ')}.`, fix: `npx studio voice ${p.film} says what helps. The ear can be wrong: if a person understands ${heard.length > 1 ? 'the words, leave them' : 'the word, leave it'}.` }];
});

export async function loud(p: Project, format: Format, lang: Lang, file = '', state: DraftState = file ? 'own' : 'none'): Promise<Result> {
  const x = await loudness(p, format, lang, file, state), hints = [...x.hints ?? [], ...swallowed(p, filmFor(p, lang))];
  return hints.length ? { ...x, hints } : x;
}

async function loudness(p: Project, format: Format, lang: Lang, file: string, state: DraftState): Promise<Result> {
  const again = `npx studio export ${p.film} --format ${format}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}`, film = filmFor(p, lang), spoken = film.lines.filter(l => !l.guess).length;
  if (spoken && !film.volume.voice) return { found: 'the voice is off', items: [{
    key: 'voice', text: `the voice is off: volume/voice is 0, but the film has ${count(spoken, 'recorded line')}.`,
    fix: `Turn it on: npx studio op ${p.film} set volume/voice 1. If this film is meant to have no voice, take its lines out of the script with op.`,
  }] };
  if (state !== 'own') {
    const [found, text] = {
      none: ['no draft yet', 'there is no draft yet whose sound could be measured.'],
      old: ['the draft is old', 'something has changed since the draft was exported, so its sound says nothing about this film.'],
      other: ['not the exported file', `the file ${basename(file)} is gone or was changed after the export, so its sound says nothing about this film.`],
    }[state] as [string, string];
    return { state: 'open', found, items: [{ key: 'draft', text, fix: `Export the film: ${again}` }] };
  }
  try {
    const { lufs, peak } = await measure(file), items: Result['items'] = [];
    if (Math.abs(lufs - LOUD.lufs) > LOUD.by + 1e-6) items.push({
      key: 'lufs', text: `the film is too ${lufs > LOUD.lufs ? 'loud' : 'quiet'}: ${lufs.toFixed(1)} LUFS, it has to be ${LOUD.lufs} (${LOUD.by} more or less).`,
      fix: lufs > LOUD.lufs ? `Export it again, that sets the loudness: ${again}` : `There is so little sound in it that the export cannot lift it far enough. Add music or effects, or raise volume/music or volume/effects with op, then export it again: ${again}`,
    });
    if (peak > LOUD.peak + 1e-6) items.push({ key: 'peak', text: `the loudest peak is at ${peak.toFixed(1)} dBTP, at most ${LOUD.peak} is allowed, or it crackles on some devices.`, fix: `Export it again, that holds the peaks back: ${again}` });
    const { items: lost, hints } = await covered(p, film).catch((e: unknown) => { if (e instanceof StudioError) return { items: [], hints: [] }; throw e; });          // if it cannot be mixed any more, the finished file still has its loudness
    return { found: `${lufs.toFixed(1)} LUFS, peak ${peak.toFixed(1)} dBTP`, items: [...items, ...lost], ...(hints.length ? { hints } : {}) };
  } catch (e) {
    if (!(e instanceof StudioError) || !['no-sound', 'no-file', 'bad-file'].includes(e.code)) throw e;
    return { found: 'cannot be measured', items: [{ key: 'file', text: e.message, fix: `Export the film again: ${again}` }] };
  }
}

// The voice of a film and its sound. An assistant cannot hear, so both answers put into numbers what a person would hear.
import { z } from 'zod';
import type { Edit } from '../engine/types.ts';
import { answer, langOf, many, quoted } from './answer.ts';
import { ahead, film, lang } from './fields.ts';
import type { Command, Picture } from './types.ts';

const quote = (t: string): string => `"${t.replace(/\s+/g, ' ')}"`;
const PAUSE = 0.3;                                                                  // seconds after a line. With less the next one begins as if it belonged to the same sentence

/** What helps if words are hard to understand. Lower music does not help against a voice that is turned down itself, for example by somebody who wanted to hear the music alone. */
function advice(film: string, { voice, music }: Edit['volume'], low: string): string {
  const up = `(volume/voice is ${voice}, usual is 1). Turn it ${voice ? 'up' : 'on'}: npx studio op ${film} set volume/voice 1`;
  if (!voice) return `Nobody can hear ${low}: the voice is turned off ${up}`;
  return `Hard to understand: ${low}. ${voice < 0.7 ? `The voice is turned down ${up}` : `Lower the music (npx studio op ${film} set volume/music ${+(music * 0.8).toFixed(2)}) or move the effects away from these words.`}`;
}

export const voice: Command<{ film: string; lang?: string; line?: string[]; again?: boolean; ahead?: boolean }> = {
  name: 'voice', title: 'Record the spoken lines with the voice on this computer', short: 'Record the voice',
  about: 'Records every line that is new or whose words have changed, and keeps the second of each word, so that cues and movements follow the voice. The answer says for each line how long it is, how much room is left until the next line or the end of the scene, and which sounds the voice reads, because you cannot hear it: compare them with the word and give a word that is read wrong another spelling in "say". With the ear of the studio (npx studio setup --ears) it also names words that are hard to understand, and keeps the clearest of six recordings of such a line. The person approves the plan first. Nothing of it leaves this computer.',
  input: z.strictObject({
    film, lang: lang('every language of the film'), line: z.array(z.string()).optional().describe('Only these lines, for example ["l1", "l3"]'),
    again: z.boolean().optional().describe('Record also what has not changed. That gives the same recording once more, so it helps only when a file is broken, or when a line with an unclear word was recorded before the ear was installed'), ahead,
  }),
  args: ['film'], writes: true, tool: true,
  async run({ film, lang, line, again, ahead }, ctx) {
    const [{ readProject }, { listed }, { need }, { asHeard, OTHERWISE, withCommas }, { recordVoice }, { respelled, VOICE_LIST, withNames }] = await Promise.all([import('../project/read.ts'), import('../project/approve.ts'), import('../project/order.ts'), import('../voice/listen.ts'), import('../voice/record.ts'), import('../voice/voices.ts')]);
    const p = readProject(ctx.root, film), langs = lang === undefined ? p.script.languages : [langOf(p, lang)], rows: string[] = [], data = [];
    await need(p, 'voice', { ahead: !!ahead });
    for (const l of langs) {
      const count = line?.length ?? p.script.lines.length;
      ctx.say(`The voice reads ${many(count, 'line')} of "${film}" (${l}).`);
      const r = await recordVoice(readProject(ctx.root, film), l, { line, again, who: ctx.who, signal: ctx.signal }), now = readProject(ctx.root, film), done = r.lines.filter(x => x.state !== 'kept');
      data.push({ lang: l, ...r });
      const unclear = r.lines.flatMap(x => x.unclear.map(w => `"${w.word}" in ${x.id}`));         // in the first line, because the studio page shows only that one
      rows.push(...(rows.length ? [''] : []), `Voice "${p.voice[l]}" (${l}): ${done.length} recorded, ${r.lines.length - done.length} kept${r.gone.length ? `, the recordings of ${r.gone.join(', ')} are gone, because the lines are not in the plan any more` : ''}${unclear.length ? `. Hard to understand: ${listed(unclear)}` : ''}`);
      for (const x of r.lines) {
        const own = now.script.lines.find(y => y.id === x.id), text = own?.text[l] ?? '', say = own?.say?.[l];
        rows.push(`${x.id} ${x.state}, ${x.dur.toFixed(2)} s, ${x.room < 0 ? `TOO LONG by ${(-x.room).toFixed(2)} s` : `${x.room < PAUSE ? 'only ' : ''}${x.room.toFixed(2)} s left${x.room < PAUSE ? `, and ${PAUSE} s are the shortest pause that one hears` : ''}`}: ${quote(text)}`);
        if (say) rows.push(`   spelled for the voice: ${quote(say)}`);
        if (x.read) rows.push(`   read as: ${x.read}`);
        if (x.unclear.length) rows.push(`   HARD TO UNDERSTAND: ${x.unclear.map(asHeard).join(', ')}.${x.takes ? ` This is the clearest of ${x.takes + 1} recordings.` : ''}`);
        else if (x.takes) rows.push(`   a word was hard to understand, so this is the clearest of ${x.takes + 1} recordings`);
      }
      // One command for a line: with one for each word only the last of them would stay.
      for (const { id, unclear } of r.lines) {
        const own = now.script.lines.find(y => y.id === id)!, list = r.hints.filter(h => h.line === id), all = (k: 'word' | 'say') => listed(list.map(h => `"${h[k]}"`)), said = respelled(withNames(VOICE_LIST[p.voice[l]!]!, p.brand), own.say?.[l] ?? own.text[l] ?? '');
        const paused = withCommas(said, unclear.filter(w => !list.some(h => w.word.includes(h.word)))), at = `lines/${id}/say/${l}`, to = paused ?? said, whole = quoted(to), set = whole ? `npx studio op ${film} set ${at} ${whole}` : `write this into ${at} with op: ${to}`;
        if (list.length) rows.push(`${all('word')} in ${id} ${list.length > 1 ? 'are' : 'is'} often heard wrong. With ${all('say')}${paused ? ', and a comma before the unclear word,' : ''} it sounds better: ${set}`);
        else if (paused) rows.push(`A comma before the unclear word in ${id} often helps, only for the voice: ${set}`);
      }
      if (r.lines.some(x => x.unclear.length)) rows.push(OTHERWISE);
      else if (r.ear === 'listened') rows.push('The ear of the studio understands every word.');
      if (r.ear === 'broken') rows.push('The ear of the studio does not work, so nobody has listened to these recordings: npx studio doctor');
      if (r.problems.length) rows.push('Does not fit yet:', ...r.problems.map(x => `- ${x.text}`));
    }
    return answer(ctx, film, [...rows, '', `Cues follow the new seconds. See them: npx studio show ${film}. Measure voice and music together: npx studio sound ${film}`], { data });
  },
};

export const sound: Command<{ film: string; lang?: string }> = {
  name: 'sound', title: 'Mix voice, music and effects, and measure what one would hear', short: 'Mix the sound',
  about: 'Mixes the film as it is now and measures it, because you cannot hear it: the loudness of the whole film, how loud each scene and each part is, and for every spoken line by how many dB the voice stands above music and effects. With a picture over the time: scenes, words, voice, music, effects. Use it after every change of music, effects, volume or voice. Lines that are not recorded yet are left out and named.',
  input: z.strictObject({ film, lang: lang() }),
  args: ['film'], writes: false, tool: true,
  async run({ film, lang }, ctx) {
    const [{ readProject }, { filmFor }, { mixFilm }, { asLost, lostInMix }, { EAR, isHere }, { CLEAR, levelRows, listen, soundPicture }] = await Promise.all([import('../project/read.ts'), import('../project/film.ts'), import('../sound/mix.ts'), import('../voice/listen.ts'), import('../voice/voices.ts'), import('./wave.ts')]);
    const p = readProject(ctx.root, film), language = langOf(p, lang), made = filmFor(p, language), mix = await mixFilm(p, language, { partial: true, say: ctx.say, signal: ctx.signal });
    const heard = listen(made, mix), { scenes, lines } = heard.levels, low = lines.filter(l => l.over < CLEAR || l.overEffects < CLEAR);
    const found = await lostInMix(made, mix, ctx.signal), covered = found ?? [], hard = [low.map(l => l.id).join(', '), ...covered.slice(0, 3).map(asLost), covered.length > 3 && `and ${many(covered.length - 3, 'more word')}`].filter(Boolean).join('; ');
    let pictures: Picture[] = [], lost = '';
    try { pictures = [await soundPicture(p, made, heard)]; } catch (e) { lost = `The picture of the sound could not be drawn: ${(e as Error).message.split('\n')[0]}`; }                                   // the numbers are worth more than the picture
    return answer(ctx, film, [
      `Sound of "${p.script.title}" (${language})`, ...levelRows(mix, heard.levels), '',
      mix.missing.length > 0 && `Not in it, because they are not recorded with their present words: ${mix.missing.join(', ')}. Record them: npx studio voice ${film}`,
      hard && advice(film, p.edit.volume, hard), !found && isHere(EAR) && 'The ear of the studio does not work, so nobody has listened to the mix: npx studio doctor', lost,
    ], { data: { lufs: mix.lufs, peak: mix.peak, missing: mix.missing, scenes, lines, covered }, pictures });
  },
};

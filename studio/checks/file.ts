// Check 6: the loudness, measured in the finished MP4, because that is what people hear.
import { basename } from 'node:path';
import type { Format, Lang } from '../engine/types.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { LOUD, measure } from '../sound/loud.ts';
import type { Result } from './finding.ts';

/** Whether the MP4 shows the film as it is now. Only then its sound says something: otherwise nothing is measured, and the check stays open. */
export type DraftState = 'none' | 'old' | 'other' | 'own';

export async function loud(p: Project, format: Format, lang: Lang, file = '', state: DraftState = file ? 'own' : 'none'): Promise<Result> {
  const again = `npx studio export ${p.film} --format ${format}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}`;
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
    return { found: `${lufs.toFixed(1)} LUFS, peak ${peak.toFixed(1)} dBTP`, items };
  } catch (e) {
    if (!(e instanceof StudioError) || !['no-sound', 'no-file', 'bad-file'].includes(e.code)) throw e;
    return { found: 'cannot be measured', items: [{ key: 'file', text: e.message, fix: `Export the film again: ${again}` }] };
  }
}

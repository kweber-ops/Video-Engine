// The ten checks of a film. As long as one of them is not green, nobody can approve the film.
import type { Seen } from '../engine/seen.ts';
import type { Format, Lang } from '../engine/types.ts';
import { replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { toText } from '../project/json.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import type { Draft } from '../render/export.ts';
import { facts } from './facts.ts';
import { loud, type DraftState } from './file.ts';
import { gather, join, type Item, type Result } from './finding.ts';
import { framed } from './frames.ts';
import { faults } from './hints.ts';
import { kit, safe } from './kit.ts';
import { hops, used } from './layout.ts';
import { beat, ending, life, pace, read, says, start } from './pace.ts';
import { order, still } from './picture.ts';
import { resting } from './words.ts';

export { gather, type Finding, type Item, type Result } from './finding.ts';

export interface Check {
  n: number; id: 'start' | 'beat' | 'pace' | 'read' | 'kit' | 'loud' | 'order' | 'safe' | 'still' | 'facts'; name: string;
  state: 'ok' | 'bad' | 'open'; found: string; items: Item[];                       // found: what was measured, in a few words
  hints?: Item[];                                                                   // not wrong, but somebody should look at it
}
const NAMES: Record<Check['id'], string> = {
  start: 'The first picture shows the product and says something', beat: 'Scenes change on the beat, and nothing jumps', pace: 'Something new comes every 1.2 seconds, and nothing stands still for long', read: 'There is time to read, on the last picture too',
  kit: 'Only colours, fonts and sizes of the brand kit', loud: 'The loudness is right', order: 'One second is always the same picture', safe: 'Every word can be seen, and the picture is used',
  still: 'The scenes look like their approved stills', facts: 'Every text names its fact',
};
const WIDTH = 540, MOMENTS = 48;

/** All ten checks for one format in one language. With a draft they are kept beside it, and only then the film can be approved. */
export async function runChecks(p: Project, o: { format: Format; lang: Lang; draft?: Draft }): Promise<Check[]> {
  const { format, lang, draft } = o, film = filmFor(p, lang), view = { lang, format, width: WIDTH };
  const times = [...new Set([...Array.from({ length: Math.ceil(film.duration * 10 - 0.001) }, (_, i) => i / 10), film.productBy])].filter(t => t < film.duration).sort((a, b) => a - b);
  const [seen, cuts, inFilm] = await withStage(p, view, async ([s]) => {
    const list: Seen[] = [], cuts: [Seen, Seen][] = []; for (const t of times) list.push(await s!.see(t));
    for (const { from } of film.scenes.slice(1)) cuts.push([await s!.see(from - 0.001), await s!.see(from)]);          // the last picture before a change, and the first one after it
    return [resting(list, format), cuts, await s!.order(MOMENTS)] as const;
  });
  const onPage = await withStage(p, { ...view, mode: 'page' }, ([s]) => s!.order(MOMENTS)), stills = await still(p, format, lang);
  // Somebody may have changed the film or the MP4 since the export, or during these checks. Then they say nothing about the draft and are not kept with it.
  const state: DraftState = !draft ? 'none' : draft.made !== await sourcePrint(p, lang, format) ? 'old' : await printFile(draft.file).catch(() => '') !== draft.print ? 'other' : 'own';

  const place = p.brief.places[format], frames = framed(film, seen, format), { items, hints } = faults(film, seen, format, place), has = (kind: string) => items.some(f => f.key.startsWith(`${kind} `)), wrong = [frames.length ? 'a frame over words or around words that nobody can read' : '', has('cut') ? 'lines cut off' : '', has('upon') ? 'a text on words of a photo' : '', has('tight') ? 'things that touch' : ''].filter(Boolean).join(', ');
  const results: Record<Check['id'], Result> = {
    start: join(start(film, seen, format), says(film, seen, place)), beat: join(beat(film), hops(film, seen, format, cuts)), pace: join(pace(film, seen), life(film, seen, format)), read: join(read(film, seen), ending(film, seen)), kit: kit(film, seen), loud: await loud(p, format, lang, draft?.file, state),
    order: order(film, inFilm, onPage), safe: join(safe(film, seen, format, place), { found: wrong, items: [...frames, ...items], hints }, used(film, seen, format, place)), still: stills, facts: facts(p, film, seen),
  };
  const checks = (Object.keys(NAMES) as Check['id'][]).map((id, i): Check => { const { state, found, items, hints = [] } = results[id]; return { n: i + 1, id, name: NAMES[id], state: state ?? (items.length ? 'bad' : 'ok'), found, items: gather(items), ...(hints.length ? { hints: gather(hints) } : {}) }; });
  if (draft && state === 'own') await replaceFiles([[draft.file.replace(/\.mp4$/, '.checks.json'), toText({ print: draft.print, checks })]]);
  return checks;
}

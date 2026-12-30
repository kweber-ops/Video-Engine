// The ten checks of a film. As long as one of them is not green, nobody can approve the film.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Seen } from '../engine/seen.ts';
import type { Film, Format, Lang } from '../engine/types.ts';
import { replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { toText } from '../project/json.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { withStage, type StageOptions } from '../render/browser.ts';
import type { Draft } from '../render/export.ts';
import { sender } from './craft.ts';
import { facts } from './facts.ts';
import { loud, type DraftState } from './file.ts';
import { gather, join, type Item, type Result } from './finding.ts';
import { framed } from './frames.ts';
import { faults } from './hints.ts';
import { kit, safe, unshown } from './kit.ts';
import { hops, used } from './layout.ts';
import { beat, blank, ending, life, pace, read, says, start, titled } from './pace.ts';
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
const WIDTH = 540, MOMENTS = 48, LOOKS = 7;                                         // so many times it looks into each scene for a text that is somewhere else

/** Texts that the film draws, and those that only its product page or its other format uses. The page has some words in a file of its own. */
async function usedTexts(p: Project, film: Film, seen: Seen[], view: StageOptions): Promise<Set<string>> {
  const there = new Set(seen.flatMap(s => s.texts.map(x => x.id))), missing = () => Object.entries(film.texts).filter(([id]) => !id.startsWith('brand.') && !there.has(id)), other = view.format === 'tall' ? 'wide' : 'tall';
  const file = resolve(p.dir, 'page.json'), page = missing().length && existsSync(file) ? readFileSync(file, 'utf8') : ''; for (const [id, x] of missing()) if (page.includes(JSON.stringify(x.text.replace(/\s+/g, ' ')).slice(1, -1))) there.add(id);
  for (const o of [{ ...view, mode: 'page' as const }, ...(p.brief.places[other] || !p.brief.places[view.format] ? [{ ...view, format: other as Format }] : [])]) if (missing().length) await withStage(p, o, async ([s]) => {
    for (const { from, to } of film.scenes) for (let i = 0.5; i < LOOKS; i++) for (const x of (await s!.see(from + (to - from) * i / LOOKS)).texts) there.add(x.id);
  });
  return there;
}

/** All ten checks for one format in one language. With a draft they are kept beside it, and only then the film can be approved. */
export async function runChecks(p: Project, o: { format: Format; lang: Lang; draft?: Draft }): Promise<Check[]> {
  const { format, lang, draft } = o, film = filmFor(p, lang), view = { lang, format, width: WIDTH };
  const times = [...new Set([...Array.from({ length: Math.ceil(film.duration * 10 - 0.001) }, (_, i) => i / 10), film.productBy])].filter(t => t < film.duration).sort((a, b) => a - b);
  const [drawn, cuts, inFilm] = await withStage(p, view, async ([s]) => {
    const list: Seen[] = [], cuts: [Seen, Seen][] = []; for (const t of times) list.push(await s!.see(t));
    for (const { from } of film.scenes.slice(1)) cuts.push([await s!.see(from - 0.001), await s!.see(from)]);          // the last picture before a change, and the first one after it
    return [resting(list, format), cuts, await s!.order(MOMENTS)] as const;
  });
  const onPage = await withStage(p, { ...view, mode: 'page' }, ([s]) => s!.order(MOMENTS)), stills = await still(p, format, lang), seen = titled(film, drawn), lost = unshown(film, drawn, format, await usedTexts(p, film, drawn, view));
  // Somebody may have changed the film or the MP4 since the export, or during these checks. Then they say nothing about the draft and are not kept with it.
  const state: DraftState = !draft ? 'none' : draft.made !== await sourcePrint(p, lang, format) ? 'old' : await printFile(draft.file).catch(() => '') !== draft.print ? 'other' : 'own';

  const place = p.brief.places[format], frames = framed(film, seen, format), { items, hints } = faults(film, seen, format, place), has = (kind: string) => items.some(f => f.key.startsWith(`${kind} `)), marked = frames.filter(f => f.key.startsWith('marked ')), wrong = [frames.length > marked.length ? 'a frame over words or around words that nobody can read' : '', marked.length ? 'marked words that fade out' : '', has('cut') ? 'lines cut off' : '', has('upon') ? 'a text on words of a photo' : '', has('tight') ? 'things that touch' : '', has('part') ? 'a button or field cut off' : '', has('fine') ? 'marked words that are too small' : ''].filter(Boolean).join(', '), from = sender(film, seen, p.brief.product);
  const results: Record<Check['id'], Result> = {
    start: join(start(film, seen, format), says(film, seen, place), { found: '', items: [], hints: from.first }), beat: join(beat(film), hops(film, seen, format, cuts)), pace: join(pace(film, seen), blank(film, seen, format), life(film, seen, format)), read: join(read(film, seen), ending(film, seen)), kit: kit(film, seen), loud: await loud(p, format, lang, draft?.file, state),
    order: order(film, inFilm, onPage), safe: join(safe(film, seen, format, place), { found: wrong, items: [...frames, ...items], hints: [...hints, ...lost, ...from.last] }, used(film, seen, format, place)), still: stills, facts: facts(p, film, seen),
  };
  const checks = (Object.keys(NAMES) as Check['id'][]).map((id, i): Check => { const { state, found, items, hints = [] } = results[id]; return { n: i + 1, id, name: NAMES[id], state: state ?? (items.length ? 'bad' : 'ok'), found, items: gather(items), ...(hints.length ? { hints: gather(hints) } : {}) }; });
  if (draft && state === 'own') await replaceFiles([[draft.file.replace(/\.mp4$/, '.checks.json'), toText({ print: draft.print, checks })]]);
  return checks;
}

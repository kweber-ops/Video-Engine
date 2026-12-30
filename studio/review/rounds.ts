// How often somebody with fresh eyes has looked at a film since the person last decided something about it, and what comes next.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Format, Lang } from '../engine/types.ts';
import { draftReady, type Item } from '../project/approve.ts';
import { readEvents, type StudioEvent } from '../project/events.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';

export interface Fault { at: number; where: string; problem: string; sure: 'sure' | 'likely' | 'unsure'; weight: 'must' | 'should' | 'could'; fix: string }          // at: second of the film, 0 also for the whole film
export type Which = { format: Format; lang: Lang };

export const ROUNDS = 2, nameOf = ({ format, lang }: Which): string => `${lang}.${format}`;
/** What a film should not go to the person with. */
export const heavy = (faults: Fault[]): Fault[] => faults.filter(f => f.weight === 'must' || f.sure === 'sure');
export const reviewCommand = (p: Project, { format, lang }: Which, command = 'review'): string => `npx studio ${command} ${p.film} --format ${format}${lang === p.script.lang ? '' : ` --lang ${lang}`}`;

/** What reviewers have said about this film since the person last decided something about it: approved it, took an approval back, or wrote a note. Approving the plan or a still changes nothing in a film that was made ahead. */
export function answers(p: Project, o: Which): StudioEvent[] {
  const all = readEvents(p.root, p.film), decided = all.findLastIndex(e => e.who === 'you' && /^(approve film|revoke|note)\b/.test(e.do));
  return all.slice(decided + 1).filter(e => e.do === `review answer ${nameOf(o)}`);
}

/** The round that is open now. More than two only change taste, so then a person decides. */
export function roundOf(p: Project, format: Format, lang: Lang): 1 | 2 {
  const round = answers(p, { format, lang }).length + 1;
  if (round > ROUNDS) throw new StudioError('enough', `"${p.script.title}" (${format}, ${lang}) has had its two rounds with a reviewer. A third one would only change taste, so now the person decides.`, `Tell the person what is repaired and what is still open. When they have written a note or approved something in the studio (npx studio open ${p.film}), two new rounds are possible`);
  return round as 1 | 2;
}

/** What an assistant still does before the person watches the finished drafts, or null. Every format is looked at, because what fits in one can lie on top of each other in the next. */
export async function eyesFirst(p: Project, rows: Item[], ahead = false): Promise<string | null> {
  for (const { item } of rows.filter(x => x.what === 'film' && x.state !== 'ok')) {
    const [lang, format] = item.split('.') as [Lang, Format], first = await draftReady(p, item, ahead).then(() => lookFirst(p, { format, lang }), () => null);
    if (first) return first;
  }
  return null;
}

function lookFirst(p: Project, o: Which): string | null {
  const { format, lang } = o, said = answers(p, o), last = said.at(-1);
  if (!last) return `Before the person watches the film (${format}, ${lang}), somebody with fresh eyes looks at it: ${reviewCommand(p, o)}`;
  if (said.length >= ROUNDS || !heavy((last.to as { faults: Fault[] }).faults).length) return null;
  const { at } = JSON.parse(readFileSync(join(p.dir, 'out', `${p.film}-${format}-${lang}-draft.json`), 'utf8')) as { at: string };
  return at > last.at ? `The second and last round with fresh eyes on the film (${format}, ${lang}): ${reviewCommand(p, o)}`
    : `Repair what the reviewer called "must" or "sure" in the film (${format}, ${lang}), then ${reviewCommand(p, o, 'export')}. Where you see it differently, leave it and tell the person why.`;
}

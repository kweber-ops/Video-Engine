// How often somebody with fresh eyes has looked at a film since the person last decided something about it, and what comes next.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Format, Lang } from '../engine/types.ts';
import { draftReady, type Item } from '../project/approve.ts';
import { readEvents, type StudioEvent } from '../project/events.ts';
import { StudioError } from '../project/paths.ts';
import { sourcePrint } from '../project/print.ts';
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

/** The round that is open now, or null after the last one. More than two only change taste, so then a person decides. */
export const openRound = (p: Project, o: Which): 1 | 2 | null => { const n = answers(p, o).length + 1; return n > ROUNDS ? null : n as 1 | 2; };
/** Exactly what answers() looks for. */
export const NEW_ROUNDS = 'Two new rounds open when the person writes a note, approves a film or takes an approval back';
export function roundOf(p: Project, format: Format, lang: Lang): 1 | 2 {
  const round = openRound(p, { format, lang });
  if (!round) throw new StudioError('enough', `"${p.script.title}" (${format}, ${lang}) has had its two rounds with a reviewer. A third one would only change taste, so now the person decides.`, `Tell the person what is repaired and what is still open. ${NEW_ROUNDS}, in the studio (npx studio open ${p.film})`);
  return round;
}

/** The person has to hear when both rounds are over and the film is another one by now: nobody looks at it again by itself. */
export async function roundsOver(p: Project, rows: Item[]): Promise<string | null> {
  const over: string[] = [];
  for (const { item } of rows.filter(x => x.what === 'film')) {
    const [lang, format] = item.split('.') as [Lang, Format], last = answers(p, { format, lang })[ROUNDS - 1]; if (!last) continue;
    const { made } = last.to as { made?: string }, changed = made ? made !== await sourcePrint(p, lang, format) : readEvents(p.root, p.film).some(e => e.n > last.n && /^(set|add|remove|file) /.test(e.do));      // older logs do not say what was looked at
    if (changed) over.push(`${format}, ${lang}`);
  }
  return over.length ? `Both rounds with fresh eyes are used up (${over.join(' and ')}), and the film has changed since. Say so to the person. ${NEW_ROUNDS}.` : null;
}

/** What an assistant still does before the person watches the finished drafts, or null. Every format is looked at, because what fits in one can lie on top of each other in the next. */
export async function eyesFirst(p: Project, rows: Item[], ahead = false): Promise<string | null> {
  for (const { item } of rows.filter(x => x.what === 'film' && x.state !== 'ok')) {
    const [lang, format] = item.split('.') as [Lang, Format], first = await draftReady(p, item, ahead).then(() => lookFirst(p, { format, lang }), () => null);
    if (first) return first;
  }
  return null;
}

/** How the sentence begins while the pictures lie there and nobody has said what they show. */
export const WAITING = 'Only the answer of the reviewer is missing';

async function lookFirst(p: Project, o: Which): Promise<string | null> {
  const { format, lang } = o, said = answers(p, o), last = said.at(-1), here = `(${format}, ${lang})`, folder = await readyFor(p, o, said.length + 1);
  const ask = folder && `${WAITING} ${here}: start the agent "reviewer" with "Read ${folder}/task.md and do what it says." and nothing else, and give its answer back word for word (${reviewCommand(p, o)} --answer).`;
  if (!last) return ask ?? `Before the person watches the film ${here}, somebody with fresh eyes looks at it: ${reviewCommand(p, o)}`;
  if (said.length >= ROUNDS || !heavy((last.to as { faults: Fault[] }).faults).length) return null;
  const { at } = JSON.parse(readFileSync(join(p.dir, 'out', `${p.film}-${format}-${lang}-draft.json`), 'utf8')) as { at: string };
  return at > last.at ? ask ?? `The second and last round with fresh eyes on the film ${here}: ${reviewCommand(p, o)}`
    : `Repair what the reviewer called "must" or "sure" in the film ${here}, then ${reviewCommand(p, o, 'export')}. Where you see it differently, leave it and tell the person why.`;
}

export const folderOf = (p: Project, { format, lang }: Which, round: number): string => join(p.dir, 'out', 'review', `${format}-${lang}-${round}`);
/** The folder of this round, if it is there and shows the film as it is now. */
async function readyFor(p: Project, o: Which, round: number): Promise<string | null> {
  const dir = folderOf(p, o, round), made = readEvents(p.root, p.film).findLast(e => e.do === `review ${nameOf(o)}`)?.to as { round: number; made: string } | undefined;
  return made?.round === round && existsSync(join(dir, 'task.md')) && made.made === await sourcePrint(p, o.lang, o.format) ? dir.replaceAll('\\', '/') : null;
}

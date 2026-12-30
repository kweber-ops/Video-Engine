// The ten checks of the film as it is now: runs them and keeps what they say, or finds what they have said about exactly this state.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runChecks, type Check } from '../checks/run.ts';
import type { Format, Lang } from '../engine/types.ts';
import { replaceFiles } from '../project/events.ts';
import { readJson, toText } from '../project/json.ts';
import { sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { drafts, type Draft } from '../render/export.ts';
import type { Which } from '../review/rounds.ts';
import { keptFile } from './ahead.ts';
import { hintRows, many } from './answer.ts';

export interface Checked { format: Format; lang: Lang; checks: Check[]; file: string; draft?: Draft }      // draft: only if it shows the film as it is now

/** `made` is the fingerprint of the film right now. */
async function place(p: Project, { format, lang }: Which) {
  const made = await sourcePrint(p, lang, format), last = drafts(p).find(d => d.format === format && d.lang === lang), draft = last?.made === made ? last : undefined;
  return { made, last, draft, own: keptFile(p, { format, lang }), beside: draft?.file.replace(/\.mp4$/, '.checks.json') };
}

/** Runs all ten. What they say about a draft is kept beside it by runChecks, and only that lets the film be approved. Without a draft it is kept for the studio page. */
export async function check(p: Project, o: Which): Promise<Checked> {
  const { made, last, draft, own, beside } = await place(p, o), checks = await runChecks(p, { ...o, ...(last ? { draft: last } : {}) });
  if (!draft) { mkdirSync(join(p.dir, 'out'), { recursive: true }); await replaceFiles([[own, toText({ made, at: new Date().toISOString(), checks })]]); }
  return { ...o, checks, file: beside ?? own, ...(draft ? { draft } : {}) };
}

/** The same without the work, if nothing has changed since. */
export async function kept(p: Project, o: Which): Promise<Checked | null> {
  const { made, draft, own, beside } = await place(p, o);
  if (draft && beside && existsSync(beside)) { const c = readJson<{ print: string; checks: Check[] }>(beside); if (c.print === draft.print) return { ...o, checks: c.checks, file: beside, draft }; }
  if (!draft && existsSync(own)) { const c = readJson<{ made: string; checks: Check[] }>(own); if (c.made === made) return { ...o, checks: c.checks, file: own }; }
  return null;
}

/** "8 green, 1 red (pace), 1 open (still)" */
export function summary(checks: Check[]): string {
  const of = (state: Check['state']) => checks.filter(c => c.state === state), named = (state: Check['state'], word: string): string => (of(state).length ? `, ${of(state).length} ${word} (${of(state).map(c => c.id).join(', ')})` : '');
  return of('ok').length === checks.length ? `all ${checks.length} green` : `${of('ok').length} green${named('bad', 'red')}${named('open', 'open')}`;
}

const WORD = { ok: 'ok  ', bad: 'RED ', open: 'open' } as const, MOST = 5;

/** One line for each check, and below it what is wrong and what helps. An open one says it once, because it takes one step. */
export const checkRows = ({ checks }: Pick<Checked, 'checks'>): string[] => checks.flatMap(c => {
  const rest = /^and (\d+) more$/.exec(c.items.at(-1)?.text ?? '')?.[1], all = rest ? c.items.slice(0, -1) : c.items, show = all.slice(0, c.state === 'open' ? 1 : MOST), more = all.length - show.length + Number(rest ?? 0);       // a check stops counting at some point as well
  return [`${String(c.n).padStart(2)} ${WORD[c.state]} ${c.name}: ${c.found}`, ...show.flatMap(x => [`        ${x.text}`, `        Fix: ${x.fix}`]), ...(more > 0 ? [`        and ${many(more, 'more place')}`] : []), ...hintRows(c.hints).map(l => `        ${l}`)];
});

// What an assistant can make although the person has not decided yet. It counts only when the person has asked for it: the order of the work is the one of nextStep.
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Check } from '../checks/run.ts';
import type { Format, Lang } from '../engine/types.ts';
import { draftReady, langsOf, listed, missing, nameOf, pageReady, type Item } from '../project/approve.ts';
import { readJson } from '../project/json.ts';
import { isExample, voiceFaults } from '../project/order.ts';
import { StudioError } from '../project/paths.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { eyesFirst, WAITING, type Which } from '../review/rounds.ts';
import { many } from './answer.ts';

/** What a new export cannot repair. Only the loudness is a matter of the one MP4 in which it was measured, and without a draft check 6 is red because the voice is off. */
export const redBefore = ({ checks, draft }: { checks: Check[]; draft?: unknown }): Check[] => checks.filter(c => c.state === 'bad' && !(draft && c.id === 'loud'));
/** Where the checks of a film stand that no draft shows yet. */
export const keptFile = (p: Project, { format, lang }: Which): string => join(p.dir, 'out', `${p.film}-${format}-${lang}.checks.json`);
/** What they have found red in exactly this state, or null if nobody has asked them. This is read for the line "Next:" of every answer, so it does not load the checks themselves. */
async function redNow(p: Project, o: Which): Promise<string[] | null> {
  try { const { made, checks } = readJson<{ made: string; checks: Check[] }>(keptFile(p, o)); return made === await sourcePrint(p, o.lang, o.format) ? redBefore({ checks }).map(c => c.id) : null; } catch { return null; }
}
const repair = (red: string[], look: string, make: string): string => `Nothing is exported while a check is red, here ${listed(red)}. ${look} says where and what helps, then ${make}`;

/** An assistant cannot hear, and what the checks say about the sound comes only with the draft. So it measures the sound once before the first one. That leaves a picture. Null if somebody has done it. */
const soundFirst = (p: Project, lang: Lang): string | null => (['png', 'jpg'].some(end => existsSync(join(p.dir, 'out', 'look', `sound-${lang}.${end}`))) ? null
  : `npx studio sound ${p.film}${lang === p.script.lang ? '' : ` --lang ${lang}`} measures what you cannot hear, then`);

/** An export draws for minutes, the checks need seconds. So an assistant asks them first. */
export async function checkFirst(p: Project, step: string): Promise<string> {
  const [make, format, lang] = /npx studio export \S+ --format (tall|wide) --lang (\S+)$/.exec(step) ?? []; if (!make) return step;
  const red = await redNow(p, { format: format as Format, lang: lang! }), look = make.replace(' export ', ' check '), sound = soundFirst(p, lang!);
  return red?.length ? repair(red, look, make) : step.replace(make, [sound, !red && `${look}, and when nothing is red`, make].filter(Boolean).join(' '));
}

/** The next thing to make while the person is away, or what waits for them when nothing is left to make. Null if the line about the next step says everything already. */
export async function aheadStep(p: Project, rows: Item[]): Promise<string | null> {
  const { film } = p, open = rows.filter(x => x.state !== 'ok'), films = open.filter(x => x.what === 'film'); if (isExample(p)) return null;
  for (const lang of langsOf(p)) {
    const found = voiceFaults(p, lang); if (!found.length) continue;
    return found.some(x => x.code === 'line-missing' || x.code === 'line-changed') ? `npx studio voice ${film}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''} --ahead` : found[0]!.text;
  }
  if (open.some(x => x.what === 'still' && !x.seen)) return `npx studio stills ${film} --ahead`;
  for (const { item } of films) {
    const lang = item.split('.')[0]!, wrong = await stops(() => draftReady(p, item, true)); if (!wrong) continue;
    if (wrong.code === 'check-failed' || wrong.code === 'not-checked') return `${wrong.message} ${wrong.fix}`;
    const o = lang === p.script.lang ? '' : ` --lang ${lang}`, make = `npx studio export ${film}${o} --ahead`, red: string[] = [];
    for (const x of films) { const [of, format] = x.item.split('.') as [Lang, Format], ids = of === lang ? await redNow(p, { format, lang }) : null; if (ids?.length) red.push(`${listed(ids)} (${format})`); }
    return red.length ? repair(red, `npx studio check ${film}${o}`, make) : [soundFirst(p, lang), make].filter(Boolean).join(' ');
  }
  const eyes = await eyesFirst(p, rows, true), waiting = !!eyes?.startsWith(WAITING); if (eyes && !waiting) return eyes;
  const rest = await pageAhead(p, rows); return waiting && rest ? `${eyes} If nobody can look at it now, go on: ${rest}` : eyes ?? rest;
}

/** What can be made when every draft is there: the product page, and after that nothing. */
async function pageAhead(p: Project, rows: Item[]): Promise<string | null> {
  const { film } = p, open = rows.filter(x => x.state !== 'ok'), films = open.filter(x => x.what === 'film');
  const page = open.find(x => x.what === 'page' && existsSync(join(p.dir, 'page.json')));
  if (page) {
    const wrong = page.seen ? await stops(() => pageReady(p, rows, true)) : null, build = `npx studio site ${film} build --ahead`; if (!page.seen || wrong?.code === 'page-old') return build;
    const shown = wrong?.code === 'invalid' ? null : await filmOnPage(p, rows); if (shown) return `${shown} ${build}`;
    if (wrong?.code === 'check-failed') return `${wrong.message} When that is done: ${build}, and after that ${wrong.fix}`;
    if (wrong) return `${shown === '' && wrong.code === 'not-checked' && existsSync(join(p.dir, 'out', 'page.checks.json')) ? 'The product page shows the film as it is now, only its checks have to run again.' : wrong.message} ${wrong.fix ?? ''}`.trim();
  }
  const stills = open.filter(x => x.what === 'still').length, waits = [...(missing(p, rows, ['plan', 'fact'], { page: true }).length ? ['the plan with its facts'] : []), ...(stills ? [many(stills, 'still')] : []), ...films.map(x => nameOf(p, 'film', x.item)), ...(page ? ['the product page'] : [])];
  return waits.length < 2 ? null : `everything that can be made before that is there. They still have to decide about ${listed(waits)}.`;
}

/** What is wrong with the film on the built page, '' if it is the one of today, null if the page has no place for it. Its stamp cannot tell: it says from what the film is made now,
 *  and until the next export there is only the MP4 from before, or none. Approved films come out of renders/, the others are the newest drafts. */
async function filmOnPage(p: Project, rows: Item[]): Promise<string | null> {
  const { lang, sections } = readJson<{ lang: string; sections: { kind: string }[] }>(join(p.dir, 'page.json')), dist = join(p.dir, 'site', 'dist'), own = new RegExp(`^${p.film}-(tall|wide)-.*\\.mp4$`); if (!sections.some(s => s.kind === 'film')) return null;
  const there = await Promise.all((readdirSync(dist, { recursive: true }) as string[]).filter(f => own.test(basename(f))).map(f => printFile(join(dist, f))));
  const now = await Promise.all(rows.filter(x => x.what === 'film' && x.item.startsWith(`${lang}.`)).map(x => { const name = `${p.film}-${x.item.split('.')[1]}-${lang}`; return x.state === 'ok' ? printFile(join(p.root, 'renders', `${name}.mp4`)) : readJson<{ print: string }>(join(p.dir, 'out', `${name}-draft.json`)).print; }));
  return !there.length ? 'The product page was built without the film.' : now.every(x => there.includes(x)) ? '' : 'The product page still shows the film from before.';
}

const stops = async (ready: () => Promise<unknown>): Promise<StudioError | null> => { try { await ready(); return null; } catch (e) { if (e instanceof StudioError) return e; throw e; } };

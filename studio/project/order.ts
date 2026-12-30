// The order in which a film is made: plan with its facts, voice, stills, film, page. Nobody skips a step without saying so.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Format, Lang, Script } from '../engine/types.ts';
import { draftReady, goneFacts, langsOf, listed, missing, nameOf, pageReady, states, type Item } from './approve.ts';
import { readJson } from './json.ts';
import { StudioError, STUDIO_DIR } from './paths.ts';
import { problems } from './problems.ts';
import type { Project } from './read.ts';

export type Step = 'plan' | 'voice' | 'stills' | 'film' | 'page' | 'done';

/** What is wrong with the recording in one language: not there, too old, or it does not fit into its scenes. */
export const voiceFaults = (p: Project, lang: Lang) => problems(p, { lang, voice: true }).filter(x => ['line-missing', 'line-changed', 'line-too-long', 'line-overlap'].includes(x.code));

const BEFORE = { voice: 'the voice is recorded', stills: 'the stills are taken', export: 'the film is exported', site: 'the page is built' };

/** What has to be there before a step, in words. Stops with 'not-approved' if something is missing, unless somebody works ahead on purpose. */
export async function need(p: Project, before: keyof typeof BEFORE, o: { ahead: boolean; format?: Format; lang?: Lang }): Promise<{ missing: string[] }> {
  const rows = await states(p), lang = o.lang ?? p.script.lang, late = before === 'export' || before === 'site';
  const list = [
    ...missing(p, rows, ['plan', 'fact'], { page: before === 'site' }), ...(before !== 'voice' && voiceFaults(p, lang).length ? [`the voice (${lang})`] : []),
    ...(late ? missing(p, rows, ['still'], o) : []), ...(before === 'site' ? missing(p, rows, ['film'], o) : []),
  ];
  if (list.length && !o.ahead) throw new StudioError('not-approved', `Before ${BEFORE[before]}, this is still missing: ${listed(list)}.`, (await nextStep(p, rows)).text);
  return { missing: list };
}

/** The line in a new brief.md that asks for it to be filled in. While it stands there, the texts of the film are only examples, and whoever approves them has approved nothing. */
const EXAMPLE = '(Fill this in with the person';
let example: Set<string> | undefined;                                                // everything that the small film says with which a new one begins. Its note may stay: it says the same in every film
/** The words of that small film that still stand in the plan. */
export function exampleWords(p: Project): string[] {
  if (!example) { const { lines, texts } = readJson<Script>(join(STUDIO_DIR, 'starter', 'script.json')); example = new Set([...lines, ...texts.filter(x => x.role !== 'note')].flatMap(x => Object.values(x.text))); }
  return [...p.script.lines, ...p.script.texts].flatMap(x => Object.values(x.text).filter(t => example!.has(t)).slice(0, 1));
}
/** Nobody has said yet what this film is for, or what it says. */
export const isExample = (p: Project): boolean => (!p.script.lines.length && !p.script.texts.length) || p.brief.body.includes(EXAMPLE) || exampleWords(p).length > 0;

/** who: the assistant has to do something first, or the person can go on right now. While the film is still an example that is the assistant as well, because there is nothing to approve. watch: there is a finished film to watch. */
export interface Next { step: Step; who: 'person' | 'assistant'; text: string; watch?: true }

/** The next open step. The text says what the person does and what the assistant does. Whoever has the result of states() already can hand it over. */
export async function nextStep(p: Project, rows?: Item[]): Promise<Next> {
  rows ??= await states(p);
  const run = (command: string) => `npx studio ${command} ${p.film}`, you = (step: Step, text: string): Next => ({ step, who: 'person', text }), wait = (step: Step, text: string): Next => ({ step, who: 'assistant', text: `You have nothing to do right now${text}` });
  const before = async (step: Step, ready: () => unknown): Promise<Next | null> => {                   // what the assistant has to do before the person can look at it
    try { await ready(); return null; } catch (e) {
      if (!(e instanceof StudioError)) throw e;
      return wait(step, `, this is for the assistant: ${e.message}${e.fix ? ` Next: ${e.fix}` : ''}`);
    }
  };
  const plan = missing(p, rows, ['plan']), gone = goneFacts(p, true), facts = missing(p, rows, ['fact'], { page: true }).filter(x => !gone.includes(x)), record = langsOf(p).some(l => voiceFaults(p, l).length) ? `then the assistant records the voice (${run('voice')}).` : 'then the assistant goes on.';
  if (plan.length && isExample(p)) {
    if (p.brief.body.includes(EXAMPLE)) return { step: 'plan', who: 'assistant', text: 'Tell the assistant what the film is for, who sees it and where, then it writes the scenes, the lines and the facts, and you approve them with your PIN.' };
    const old = exampleWords(p), more = old.length > 1; return wait('plan', `: the assistant writes the plan with its scenes, lines and facts.${old.length ? ` "${old[0]!.replace(/\s+/g, ' ')}"${more ? ` and ${old.length - 1} more` : ''} from the example still stand${more ? '' : 's'} in it.` : ''} After that you approve it with your PIN.`);
  }
  const claim = problems(p).find(x => x.code === 'fact-unknown'); if (claim) return wait('plan', `, this is for the assistant: ${claim.text}`);
  if (plan.length) {
    const old = rows.find(x => x.what === 'plan' && x.state === 'stale');
    return you('plan', old ? `${old.why.replace(/\.$/, '')}: read it again and approve it with your PIN, then the assistant goes on.` : `Read the plan and its facts in the studio and approve them with your PIN, ${record}`);
  }
  if (facts.length) return you('plan', `Read ${listed(facts)} in the studio and approve the plan with its facts again with your PIN, then the assistant goes on.`);

  for (const lang of langsOf(p)) {
    const found = voiceFaults(p, lang), record = found.some(x => x.code === 'line-missing' || x.code === 'line-changed');
    if (found.length) return wait('voice', record ? `: the assistant records the voice (${lang}) with ${run('voice')}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}, and after that you can listen to it in the studio.` : `: the assistant makes the spoken lines fit. ${found[0]!.text}`);
  }

  const stills = rows.filter(x => x.what === 'still' && x.state !== 'ok');
  if (stills.some(x => !x.seen)) return wait('stills', `: the assistant takes the stills with ${run('stills')}, and after that you approve them.`);
  if (stills.length) return you('stills', `Look at ${stills.length > 3 ? `the ${stills.length} open stills` : listed(stills.map(x => nameOf(p, 'still', x.item)))} in the studio and approve ${stills.length > 1 ? 'them' : 'it'} with your PIN, then the assistant sets the movements and exports a draft (${run('export')}).`);

  const film = rows.find(x => x.what === 'film' && x.state !== 'ok');
  if (film) return await before('film', () => draftReady(p, film.item)) ?? { ...you('film', `Watch and listen to ${nameOf(p, 'film', film.item)} in the studio and approve it with your PIN, then the studio puts exactly this file into renders/.`), watch: true };

  const page = rows.find(x => x.what === 'page');
  if (page && !page.seen) return you('page', `If this film gets a product page, the assistant builds it now (${run('site')} ${existsSync(join(p.dir, 'page.json')) ? 'build' : 'new'}) and you approve it. If not, the work is done.`);
  if (page?.state !== 'ok') return await before('page', () => pageReady(p, rows)) ?? you('page', 'Look at the product page on your computer and on your phone and approve it with your PIN, then the assistant can help you to put it online.');
  return you('done', `Everything is approved: the films are in renders/, the product page is in projects/${p.film}/site/dist/.`);
}

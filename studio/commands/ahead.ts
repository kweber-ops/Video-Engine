// What an assistant can make although the person has not decided yet. It counts only when the person has asked for it: the order of the work is the one of nextStep.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { draftReady, langsOf, listed, missing, nameOf, pageReady, type Item } from '../project/approve.ts';
import { isExample, voiceFaults } from '../project/order.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { eyesFirst } from '../review/rounds.ts';
import { many } from './answer.ts';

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
    return wrong.code === 'check-failed' || wrong.code === 'not-checked' ? `${wrong.message} ${wrong.fix}` : `npx studio export ${film}${lang === p.script.lang ? '' : ` --lang ${lang}`} --ahead`;
  }
  const eyes = await eyesFirst(p, rows, true); if (eyes) return eyes;
  const page = open.find(x => x.what === 'page' && existsSync(join(p.dir, 'page.json')));
  if (page) {
    const wrong = page.seen ? await stops(() => pageReady(p, rows, true)) : null;
    if (!page.seen || wrong?.code === 'page-old') return `npx studio site ${film} build --ahead`;
    if (wrong) return `${wrong.message} ${wrong.fix ?? ''}`.trim();
  }
  const stills = open.filter(x => x.what === 'still').length, waits = [...(missing(p, rows, ['plan', 'fact'], { page: true }).length ? ['the plan with its facts'] : []), ...(stills ? [many(stills, 'still')] : []), ...films.map(x => nameOf(p, 'film', x.item)), ...(page ? ['the product page'] : [])];
  return waits.length < 2 ? null : `everything that can be made before that is there. They still have to decide about ${listed(waits)}.`;
}

const stops = async (ready: () => Promise<unknown>): Promise<StudioError | null> => { try { await ready(); return null; } catch (e) { if (e instanceof StudioError) return e; throw e; } };

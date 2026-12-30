// How an answer about a film ends: with its pictures and their files, and with the next step.
import type { Item as Hint } from '../checks/finding.ts';
import type { Lang } from '../engine/types.ts';
import type { Item } from '../project/approve.ts';
import type { Who } from '../project/events.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import type { Ctx, Picture, Result } from './types.ts';

/** The step that is open for this film right now. The sentence of nextStep speaks to the person. Two things come before it that only an assistant has to know: the brief, and a second pair of eyes. */
export async function nextLine(ctx: Ctx, p: Project, rows?: Item[]): Promise<string> {
  const [{ nextStep }, { states }] = await Promise.all([import('../project/order.ts'), import('../project/approve.ts')]); rows ??= await states(p);
  const { text, watch, step } = await nextStep(p, rows), eyes = watch && ctx.who !== 'you' ? await (await import('../review/rounds.ts')).eyesFirst(p, rows) : null;
  if (eyes) return `Next: ${eyes}`;
  const next = nextText(ctx.who, p.film, briefFirst(p.film, text) ?? text), ahead = ctx.who === 'you' || step === 'done' || WAIT.test(text) ? null : await (await import('./ahead.ts')).aheadStep(p, rows);
  return ahead ? `${next}\nIf the person has asked you to go on without them: ${ahead}` : next;
}

/** What the person hears while the assistant has to do something. */
export const WAIT = /^You have nothing to do right now(?:, this is for the assistant)?:\s*/;

export function nextText(who: Who, film: string, sentence: string): string {
  const text = who === 'you' ? sentence : sentence.replace(WAIT, '').replace(' Next: ', ' ');
  const forPerson = who !== 'you' && /\byour?\b|the assistant/i.test(text), opens = / in the studio\b/.test(text) ? ` The studio opens with: npx studio open ${film}` : '';
  return `Next: ${text}${forPerson ? ` ("You" is the person here, "the assistant" is you.${opens})` : ''}`;
}

/** What the person hears while the plan of a new film is still the example, or empty. */
const ASK = /^Tell the assistant what the film is for/;
/** The same for whoever does it. */
export const briefFirst = (film: string, sentence: string): string | null => (!ASK.test(sentence) ? null
  : `Fill in projects/${film}/brief.md: what the film is for, who sees it, and where. An assistant asks the person and does not guess. Then write every claim with its source into facts.md, and the real plan with op: scenes, lines, texts and movements (npx studio help op shows how). What is still an example goes away. After that the person approves the plan with the PIN.`);

export async function answer(ctx: Ctx, film: string, text: string | (string | false | undefined)[], o: { ok?: boolean; data?: unknown; pictures?: Picture[] } = {}): Promise<Result> {
  const { readProject } = await import('../project/read.ts'), said = (Array.isArray(text) ? text.filter(x => x !== false && x !== undefined).join('\n') : text).trimEnd(), shown = o.pictures ?? [];
  const files = shown.length ? `\n\n${shown.length > 1 ? `${shown.length} pictures` : 'Picture'}:\n${shown.map((x, i) => `${i + 1}. ${x.caption}\n   ${x.path}`).join('\n')}` : '';
  // The command has worked. If somebody else is changing the film at this moment, that is no reason to lose the answer.
  const next = await Promise.resolve().then(() => nextLine(ctx, readProject(ctx.root, film))).catch(() => `Next: npx studio show ${film}`);
  return { ok: o.ok ?? true, text: `${said}${files}\n\n${next}`, ...(o.data === undefined ? {} : { data: o.data }), ...(shown.length ? { pictures: shown } : {}) };
}

/** The language somebody has asked for, or the main one. */
export function langOf(p: Project, lang: Lang = p.script.lang): Lang {
  if (lang === p.script.lang || p.script.languages.includes(lang)) return lang;
  throw new StudioError('no-lang', `The film "${p.film}" has no language "${lang}". It has ${p.script.languages.join(', ')}.`);
}

/** A text in double quotes for a command that somebody copies into a terminal. Null if a shell would do something else with it. */
export const quoted = (text: string): string | null => (/["\\$`\r\n]|!\S|%.*%/.test(text) ? null : `"${text}"`);

export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

/** What makes check 8 red, and what nobody has to change, but somebody has to look at. The same in two pictures is said once. */
export function hintRows(hints: Hint[] = [], most = 5, red = false): string[] {
  const once = [...new Map(hints.map(x => [x.text.replace(/^[\d. to]+ s: /, ''), x])).values()];
  return [...once.slice(0, most).flatMap(x => [`${red ? 'Red in check 8' : 'Not red, but look'}: ${x.text}`, `${red ? 'Fix' : 'Perhaps'}: ${x.fix}`]), ...(once.length > most ? [`and ${many(once.length - most, 'more place')} to look at`] : [])];
}

/** What somebody who works ahead leaves out: "the plan with its facts and 5 stills". How many facts would only make people count: the film uses fewer than there are. */
export function without(names: string[]): string {
  const list = [...new Set(names)].flatMap((x, _, l) => (l.includes('the plan') && x.startsWith('the fact ') ? [] : x === 'the plan' && l.some(y => y.startsWith('the fact ')) ? ['the plan with its facts'] : [x])), all = [...list.filter(x => !/^the (fact|still) /.test(x)), ...['fact', 'still'].flatMap(kind => { const some = list.filter(x => x.startsWith(`the ${kind} `)); return some.length > 1 ? [many(some.length, kind)] : some; })];
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

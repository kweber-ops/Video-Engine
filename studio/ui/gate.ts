// What a person can approve, and when. Only rules, so that the tabs, the header and the forms all say the same.
import type { Format, Lang } from '../engine/types.ts';
import type { Refusal, StudioState } from '../server/contract.ts';
import { ofVoice } from './lines.ts';
import { quoted } from './ops.ts';

export type Item = StudioState['approvals'][number];
export type Check = StudioState['checks'][string]['checks'][number];
export const FORMAT: Record<Format, string> = { tall: 'Tall', wide: 'Wide' };
const LANGUAGES = new Intl.DisplayNames(['en'], { type: 'language' });
export const languageName = (lang: Lang): string => LANGUAGES.of(lang) ?? lang;
export const many = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What a person can approve right now, and exactly what goes out in one call: only the things of the present step, and nothing while the assistant has to do something first. The facts are never sent, they go with the plan.
 *  Of the films the first one is ready when nobody has to wait, the others show it in their checks. */
export function toApprove(s: StudioState): Item[] {
  if (s.next.who === 'assistant') return [];
  const open = s.approvals.filter(x => x.state !== 'ok' && x.seen);
  if (s.next.step === 'plan') return open.some(x => x.what === 'plan' || x.what === 'fact') ? s.approvals.filter(x => x.what === 'plan') : [];
  if (s.next.step === 'stills') return open.filter(x => x.what === 'still');
  if (s.next.step === 'film') return open.filter(x => x.what === 'film').filter((x, i) => !i || !tooEarly(s, x));
  return s.next.step === 'page' ? open.filter(x => x.what === 'page') : [];
}

const ORDER = ['plan', 'voice', 'stills', 'film', 'page', 'done'], STEP = { plan: 'plan', fact: 'plan', still: 'stills', film: 'film', page: 'page' };
/** Whether the work has come to this step already. */
export const comes = (s: StudioState, what: Item['what']): boolean => ORDER.indexOf(s.next.step) >= ORDER.indexOf(STEP[what]);

/** What the studio does with this film or the 'page' right now, or ''. A job without a format is about both. Its end is told a moment before its result is in the state, so it counts until then. */
export function underWay(s: StudioState, item: string): string {
  const site = item === 'page' && s.jobs.find(j => j.do === 'site' && j.state === 'running'); if (site) return `It is being ${site.input.do === 'check' ? 'checked' : 'built'} right now.`;
  const [lang, format] = item.split('.'), job = s.jobs.findLast(j => (j.do === 'check' || j.do === 'export') && (j.input.format ?? format) === format && (j.input.lang ?? s.script.lang) === lang); if (!job) return '';
  const result = (job.do === 'check' ? s.checks[item]?.at : s.drafts[item]?.draft.at) ?? '', ended = job.state === 'done' || job.error?.code === 'check-failed';
  return job.state === 'running' || (ended && result < job.at) ? `It is being ${job.do === 'check' ? 'checked' : 'exported'} right now.` : '';
}

/** Why a film or a page cannot be approved yet although it is there, or ''. */
export function tooEarly(s: StudioState, { what, item }: Item): string {
  if (what === 'page') return underWay(s, item) || (s.next.step === 'page' && s.next.who === 'assistant' ? s.next.text.replace(/^You have nothing to do right now, this is for the assistant: | Next: npx studio .*$/g, '') : '');
  const d = what === 'film' ? s.drafts[item] : undefined, c = s.checks[item], now = d && underWay(s, item); if (!d) return '';
  if (d.old) return now || 'The film has changed since this draft was exported.';
  if (!c?.ofDraft || c.old) return now || 'This draft has not been checked yet.';
  const others = !item.startsWith(`${s.script.lang}.`);                              // the stills are in the main language, so that check stays open in the others
  return c.checks.every(k => k.state === 'ok' || (others && k.id === 'still' && k.state === 'open')) ? '' : now || `Its checks are not green yet: ${verdict(c.checks)}.`;
}

/** What is still missing before a film is exported, in the order of the work, and the panel where it is done. Without a format it is about all of them. */
export function lacks(s: StudioState, lang: Lang, format?: Format): { name: string; tab: 'approve' | 'voice' }[] {
  const open = s.approvals.filter(x => x.state !== 'ok'), used = new Set([...s.script.lines, ...s.script.texts].map(x => x.fact)), facts = open.filter(x => x.what === 'fact' && used.has(x.item)).length, stills = open.filter(x => x.what === 'still' && (!format || x.item.endsWith(`.${format}`))).length;
  return [
    ...(open.some(x => x.what === 'plan') ? [{ name: 'your yes to the plan', tab: 'approve' as const }] : facts ? [{ name: `your yes to ${many(facts, 'fact')}`, tab: 'approve' as const }] : []),
    ...(ofVoice(s.problems, lang).length ? [{ name: 'a voice that fits', tab: 'voice' as const }] : []), ...(stills ? [{ name: `your yes to ${many(stills, 'still')}`, tab: 'approve' as const }] : []),
  ];
}
/** The file of an approved film. */
export const released = (film: string, item: string): string => { const [lang, format] = item.split('.'); return `renders/${film}-${format}-${lang}.mp4`; };

const BY_STUDIO = /^(script|edit|approved|studio\.keys|words|timing\..*)\.json$/;
/** The server also hands over the words of its JSON reader. A person only needs to know which file, and where in it. */
export function plainly({ code, text }: Refusal, file = text.split(' ')[0]!): string {
  const at = /line \d+, column \d+/.exec(text), rest = /The studio (shows|goes on)[^.]*\.$/.exec(text); if (code !== 'bad-json') return text;
  return `There is a mistake in ${file}${at ? `, ${at[0]}` : ''}.${rest ? ` ${rest[0]}` : ''}`;
}
/** A file that cannot be used right now, and what helps. */
export function brokenFile(s: StudioState): Refusal | null {
  const p: (Refusal & { where: string }) | undefined = s.problems.find(x => x.code === 'bad-json' || x.code === 'bad-file'); if (!p) return null;
  const name = p.where.replace(/^.*\//, '');
  return { code: p.code, text: plainly(p, p.where), fix: p.fix ?? (BY_STUDIO.test(name) ? `Get the last good version of ${name} back from git.` : `Repair ${name}, or get its last good version back from git.`) };
}

/** In the words of the command, so that the person and the assistant say the same. */
export function verdict(checks: Check[]): string {
  const named = (state: Check['state'], word: string): string[] => { const n = checks.filter(c => c.state === state).length; return n ? [`${n} ${word}`] : []; };
  return checks.every(c => c.state === 'ok') ? `all ${checks.length} green` : [...named('ok', 'green'), ...named('bad', 'red'), ...named('open', 'open')].join(', ');
}

/** "the plan and 6 facts", "10 stills", "the film, tall and wide": what a button approves. */
export function nameOfAll(s: StudioState, items: Item[]): string {
  const [one] = items, parts = items.map(x => x.item.split('.')); if (!one) return '';
  if (one.what === 'plan') return s.facts.length ? `the plan and ${many(s.facts.length, 'fact')}` : 'the plan';
  if (one.what === 'page') return 'the product page';
  if (one.what === 'still') return items.length > 1 ? `${items.length} stills` : `the still of ${quoted(s.script.scenes.find(x => x.id === parts[0]![0])?.name ?? one.item)}, ${parts[0]![1]}`;
  if (new Set(parts.map(p => p[0])).size > 1) return `${items.length} films`;
  return `the ${s.script.languages.length > 1 ? `${languageName(parts[0]![0]!)} ` : ''}film, ${parts.map(p => p[1]).join(' and ')}`;
}

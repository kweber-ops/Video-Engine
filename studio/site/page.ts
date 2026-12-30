// page.json: what stands on the product page of a film. It holds texts with their facts and says which scenes are shown and where, never colours or code.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Box } from '../engine/kit.ts';
import type { Format, Lang, Problem } from '../engine/types.ts';
import { brandFile, sampleHost, sampleIn } from '../project/brand.ts';
import { readJson } from '../project/json.ts';
import { StudioError, toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { partFile, partIssues } from './part.ts';
import { AS_HTML } from './reach.ts';

export interface Words { text: string; fact: string }
export interface Action { label: Words; to: string }                                        // '#fragen' or a full address
export interface Placing { zoom?: number; at?: [number, number]; to?: [number, number] }    // as in View
/** A piece of a scene, drawn large. show: what has to be whole in it, by its name in the scene (a movement, a picture or a text), or its place in the picture of the film, [left, top, right, bottom]. Without it, it is the largest thing there. at: seconds after the scene begins, without it the second of its still. format: the film it comes from in every window. Without it a wide window shows the wide film and a phone the tall one. */
export interface Piece { scene: string; at?: number; format?: Format; show?: string | string[] | Partial<Record<Format, Box>>; describe: string }
export interface Half { title: Words; text?: Words; picture: Piece }
export interface Beat { at: number; stop?: number; title: Words; text?: Words; alone?: boolean }
type Places = Partial<Record<Format, Placing>>;
/** note: a small line such as "Demo mit Beispieldaten", at the edge of the film or at the end of a section. noteAt: where it stands beside the film, below the words or at the lower edge of the window. Without it, at the lower edge, and on a phone right above the film.
    air: the distance to the sections above and below. */
export type Section = { id: string; dark?: boolean } & (
  | { kind: 'hero'; name?: Words; title: Words; text?: Words; note?: Words; noteAt?: 'words' | 'edge'; actions?: Action[]; scene?: string; place?: Places }          // the scene plays once by itself, then stands still. name: the product and its maker, above the headline
  | { kind: 'scenes'; scenes: string[]; screens?: number; describe: string; note?: Words; noteAt?: 'words' | 'edge'; place?: Places; beats: Beat[] }   // pinned, moves with the scroll position. at: 0 to 1. stop: where a link to this beat leads. alone: the film waits at its first picture until the next beat, and the words have the stage for themselves
  | { air?: 'little' | 'much' } & (
    | { kind: 'closeup'; title: Words; text?: Words; note?: Words; actions?: Action[]; picture: Piece; side?: 'left' | 'right' }   // a few words, and beside them a piece of a scene as large as the window. side: where the picture stands
    | { kind: 'sentence'; title: Words; text?: Words }                                      // one sentence as large as the headline, and what follows from it
    | { kind: 'compare'; title?: Words; note?: Words; before: Half; after: Half }                         // two pieces of the film side by side: how it is today, without colour, and how it is with the product
    | { kind: 'questions'; title: Words; note?: Words; items: { q: Words; a: Words; source?: Words }[] }
    | { kind: 'text'; title: Words; paragraphs: Words[] }
    | { kind: 'film'; title: Words; text?: Words; note?: Words | false; picture?: { scene: string; at?: number }; describe: string }   // the finished film with sound and subtitles, loaded only on a click. note: the small line below it, false for none
    | { kind: 'call'; title: Words; text?: Words; note?: Words; picture?: Piece; actions: Action[] }
    | { kind: 'part'; part: string; props: Record<string, unknown> }));                     // parts/<part>.tsx; every Words inside props arrives as plain text, 'asset:mails' as a picture
export interface Page { version: 1; lang: Lang; title: Words; description: Words; url?: string; nav?: { label: string; to: string }[]; legal: { label: string; to: string }[]; sections: Section[] }

export const pageFile = (p: Project): string => join(p.dir, 'page.json');

/** The parts a page shows, each one once. */
export const partsOf = (page: Page): string[] => [...new Set(page.sections.flatMap(s => (s.kind === 'part' ? [s.part] : [])))];

export function readPage(p: Project): Page {
  if (!existsSync(pageFile(p))) throw new StudioError('no-page', `The film "${p.film}" has no product page yet: projects/${p.film}/page.json is missing.`, `npx studio site ${p.film} new`);
  return readJson<Page>(pageFile(p));
}

// ---- the shape

const words = z.strictObject({ text: z.string().min(1), fact: z.string().optional() }), pair = z.tuple([z.number(), z.number()]), link = z.strictObject({ label: z.string().min(1), to: z.string().min(1) }), box = z.tuple([z.number(), z.number(), z.number(), z.number()]).optional();
const actions = z.array(z.strictObject({ label: words, to: z.string().min(1) })), placing = z.strictObject({ zoom: z.number().positive().optional(), at: pair.optional(), to: pair.optional() }), place = z.strictObject({ tall: placing.optional(), wide: placing.optional() }).optional();
const base = { id: z.string().regex(/^[a-z][a-z0-9-]*$/), dark: z.boolean().optional() }, note = words.optional(), noteAt = z.enum(['words', 'edge']).optional(), aired = { ...base, air: z.enum(['little', 'much']).optional() };
const moment = { scene: z.string(), at: z.number().min(0).optional() }, piece = z.strictObject({ ...moment, format: z.enum(['wide', 'tall']).optional(), show: z.union([z.string(), z.array(z.string()).min(1), z.strictObject({ tall: box, wide: box })]).optional(), describe: z.string().min(1) }), half = z.strictObject({ title: words, text: words.optional(), picture: piece });
const KINDS = {
  hero: z.strictObject({ ...base, kind: z.literal('hero'), name: words.optional(), title: words, text: words.optional(), note, noteAt, actions: actions.optional(), scene: z.string().optional(), place }),
  scenes: z.strictObject({ ...base, kind: z.literal('scenes'), note, noteAt, scenes: z.array(z.string()).min(1), screens: z.number().min(1.5).max(8).optional(), describe: z.string().min(1), place, beats: z.array(z.strictObject({ at: z.number(), stop: z.number().optional(), title: words, text: words.optional(), alone: z.boolean().optional() })).min(1) }),
  closeup: z.strictObject({ ...aired, kind: z.literal('closeup'), title: words, text: words.optional(), note, actions: actions.optional(), picture: piece, side: z.enum(['left', 'right']).optional() }),
  sentence: z.strictObject({ ...aired, kind: z.literal('sentence'), title: words, text: words.optional() }),
  compare: z.strictObject({ ...aired, kind: z.literal('compare'), title: words.optional(), note, before: half, after: half }),
  questions: z.strictObject({ ...aired, kind: z.literal('questions'), title: words, note, items: z.array(z.strictObject({ q: words, a: words, source: words.optional() })).min(1) }),
  text: z.strictObject({ ...aired, kind: z.literal('text'), title: words, paragraphs: z.array(words).min(1) }),
  film: z.strictObject({ ...aired, kind: z.literal('film'), title: words, text: words.optional(), note: z.union([words, z.literal(false)]).optional(), picture: z.strictObject(moment).optional(), describe: z.string().min(1) }),
  call: z.strictObject({ ...aired, kind: z.literal('call'), title: words, text: words.optional(), note, picture: piece.optional(), actions: actions.min(1) }),
  part: z.strictObject({ ...aired, kind: z.literal('part'), part: z.string().regex(/^[a-z][a-z0-9-]*$/), props: z.record(z.string(), z.unknown()) }),
};
const PAGE = z.strictObject({ version: z.literal(1), lang: z.string().min(2), title: words, description: words, url: z.string().regex(/^https:\/\//).optional(), nav: z.array(link).optional(), legal: z.array(link), sections: z.array(z.unknown()).min(1) });

/** What is wrong with one value, for somebody who has never seen a schema. */
function shape(issue: z.core.$ZodIssue, data: unknown, rule: z.ZodObject): string {
  const at = issue.path.map(x => (typeof x === 'number' ? `number ${x + 1}` : `"${String(x)}"`)).join(', '), v = issue.path.reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown> | undefined)?.[k], data);
  if (issue.code === 'unrecognized_keys') return `${at ? `${at} has` : 'There is'} "${issue.keys.join('", "')}", which means nothing here.${at ? '' : ` Possible are ${Object.keys(rule.shape).join(', ')}.`}`;
  if (v === undefined) return `${at} is missing.`;
  if (issue.code === 'invalid_union') return `${at} is ${JSON.stringify(v).slice(0, 60)}. It takes ${issue.path.at(-1) === 'note' ? '{ "text": "…", "fact": "F1" }, or false for no line at all' : 'a name from the scene, a list of names, or { "wide": [left, top, right, bottom], "tall": […] } in pixels of the film'}.`;
  if (issue.path.at(-1) === 'id' || issue.path.at(-1) === 'part') return `${at} is "${String(v)}". It takes small letters, numbers and "-", and begins with a letter.`;
  if (issue.code === 'invalid_type') return `${at} has to be ${/^[aeiou]/.test(issue.expected) ? 'an' : 'a'} ${issue.expected}${issue.expected === 'object' && typeof v === 'string' ? `, for example { "text": ${JSON.stringify(v)}, "fact": "F1" }` : ''}.`;
  return `${at} is ${JSON.stringify(v)?.slice(0, 60)}. ${issue.message}.`;
}

// ---- the texts

const isWords = (v: unknown): v is Words => typeof v === 'object' && !!v && typeof (v as Words).text === 'string' && Object.keys(v).every(k => k === 'text' || k === 'fact');
/** Every text with its fact and the section it stands in. */
export function textsOf(page: Page): (Words & { section?: string })[] {
  const out: (Words & { section?: string })[] = [], walk = (v: unknown, section?: string): void => {
    if (isWords(v)) out.push({ ...v, ...(section ? { section } : {}) });
    else if (typeof v === 'object' && v) for (const x of Object.values(v)) walk(x, section);
  };
  walk([page.title, page.description]); for (const s of page.sections) walk(s, s.id);
  return out;
}
/** Texts in the props of a part that name no fact, because they are not written as { text, fact }. Small words such as "left" are settings. */
function loose(v: unknown): string[] {
  if (typeof v === 'string') return /^(asset:|#|https?:|mailto:|tel:)/.test(v) || !/\s|^\p{Lu}/u.test(v) ? [] : [v];
  return typeof v === 'object' && v && !isWords(v) ? Object.values(v).flatMap(loose) : [];
}
const namesIn = (v: unknown): string[] => (typeof v === 'object' && v ? Object.entries(v).flatMap(([k, x]) => [k, ...namesIn(x)]) : []);
const assetsIn = (v: unknown): string[] => (typeof v === 'string' ? (v.startsWith('asset:') ? [v.slice(6)] : []) : typeof v === 'object' && v ? Object.values(v).flatMap(assetsIn) : []);
/** The addresses that can be jumped to: every section, and every beat of a pinned one as "antwort-2". */
export const anchorsOf = (page: Page): string[] => page.sections.flatMap(s => [s.id, ...(s.kind === 'scenes' ? s.beats.slice(1).map((_, i) => `${s.id}-${i + 2}`) : [])]);
/** The one step that the page asks for: its first button that leads out of it. */
export const stepOf = (page: Page): Action | undefined => page.sections.flatMap(s => ('actions' in s ? s.actions ?? [] : [])).find(a => !a.to.startsWith('#'));
/** The pieces of scenes that a section shows large. */
export const piecesOf = (s: Section): Piece[] => (s.kind === 'closeup' ? [s.picture] : s.kind === 'compare' ? [s.before.picture, s.after.picture] : s.kind === 'call' && s.picture ? [s.picture] : []);
export const lengthOf = (p: Project, ids: string[]): number => p.script.scenes.filter(s => ids.includes(s.id)).reduce((n, s) => n + s.to - s.from, 0);

// ---- the rules

export function pageProblems(p: Project, page: Page): Problem[] {
  const out: Problem[] = [], add = (code: string, where: string, text: string, level: Problem['level'] = 'stop'): void => { out.push({ code, text, where: where ? `page.json, ${where}` : 'page.json', level }); };
  const root = PAGE.safeParse(page), of = (s: { id?: unknown }, i: number): string => (typeof s?.id === 'string' ? `section "${s.id}"` : `section number ${i + 1}`);
  if (!root.success) { for (const x of root.error.issues.slice(0, 5)) add('bad-page', '', shape(x, page, PAGE)); return out; }
  page.sections.forEach((s, i) => {
    const rule = KINDS[s?.kind as keyof typeof KINDS] as z.ZodObject | undefined;
    if (!rule) { add('bad-page', of(s, i), `The kind "${String(s?.kind)}" does not exist. Possible are ${Object.keys(KINDS).join(', ')}.`); return; }
    const r = rule.safeParse(s); if (!r.success) for (const x of r.error.issues.slice(0, 3)) add('bad-page', of(s, i), shape(x, s, rule));
  });
  if (out.length) return out;                                                     // everything below relies on the shape

  // ---- every text says where it comes from
  const kit = { ...p.brand.texts, ...p.brand.textsIn[page.lang] };
  for (const { text, fact, section } of textsOf(page)) {
    const where = section ? `section "${section}"` : 'title and description', brand = fact?.startsWith('brand.') ? kit[fact.slice(6) as keyof typeof kit] : undefined;
    if (brand && !text.replace(/\s+/g, ' ').includes(brand)) add('fact-unknown', where, `"${text}" names the text "${fact}" of the brand kit, but that says "${brand}". Take exactly this text, or name another fact.`);
    else if (!brand && fact !== 'none' && !p.facts.some(f => f.id === fact)) add('fact-unknown', where, `"${text}" names ${fact ? `the fact ${fact}, which is not in facts.md. Add it there with its source` : 'no fact. Name the one it comes from'}, or write "none" if the text claims nothing.`);
  }
  const old = sampleIn(p.root, p.brand, page.lang), left = [...new Set(textsOf(page).flatMap(({ fact }) => (fact?.startsWith('brand.') ? [fact.slice(6)] : [])))].filter(x => old.has(x)), texts = { ...p.brand.texts, ...p.brand.textsIn[page.lang] };
  if (left.length) add('brand-sample', '', `The page still shows the sample brand: ${left.map(x => `"${texts[x as 'cta']}"`).join(', ')}. Write your own into ${toUrlPath(p.root, brandFile(p.root, p.brand.id))} (${left.map(x => old.get(x)).join(', ')}) and into the page.`, 'warn');

  // ---- sections
  const ids = page.sections.map(s => s.id), scenes = p.script.scenes.map(s => s.id), anchors = new Set(anchorsOf(page));
  ids.forEach((id, i) => { if (ids.indexOf(id) < i) add('id-twice', `section "${id}"`, `Two sections are called "${id}". Every section needs its own id, because links jump to it.`); });
  for (const s of page.sections) if (s.kind === 'scenes') s.beats.forEach((_, i) => { const id = `${s.id}-${i + 1}`; if (i && ids.includes(id)) add('id-twice', `section "${id}"`, `The section is called "${id}", and so is beat ${i + 1} of "${s.id}". Give the section another id, because links jump to both.`); });
  if (page.sections.findIndex(s => s.kind === 'hero') !== 0) add('no-hero', '', 'The page has to begin with a section of the kind "hero": it holds the headline of the page.');
  if (page.sections.filter(s => s.kind === 'hero').length > 1) add('no-hero', '', 'There are two sections of the kind "hero". A page has one headline.');
  if (page.sections.filter(s => s.kind === 'film').length > 1) add('two-films', '', 'There are two sections of the kind "film". One film belongs to one page.');
  for (const s of page.sections) {
    const where = `section "${s.id}"`, wanted = s.kind === 'hero' ? (s.scene ? [s.scene] : []) : s.kind === 'scenes' ? s.scenes : [], still = [...piecesOf(s), ...(s.kind === 'film' && s.picture ? [s.picture] : [])];
    for (const id of [...wanted, ...still.map(x => x.scene)]) if (!scenes.includes(id)) add('scene-unknown', where, `There is no scene "${id}". The film has ${scenes.join(', ')}.`);
    for (const { scene, at } of still) if (at !== undefined && scenes.includes(scene) && at >= lengthOf(p, [scene])) add('scene-time', where, `The picture stands at second ${at} of scene ${scene}, but that is only ${+lengthOf(p, [scene]).toFixed(2)} s long. "at" counts from the beginning of the scene.`);
    for (const { format } of piecesOf(s)) if (format && Object.keys(p.brief.places).length && !p.brief.places[format]) add('format-missing', where, `There is no ${format} film: brief.md names a place for the ${format === 'tall' ? 'wide' : 'tall'} one only. Leave "format" out, then the piece comes from that one.`);
    if (wanted.some((id, i) => i > 0 && scenes.indexOf(id) <= scenes.indexOf(wanted[i - 1]!))) add('scene-order', where, `The scenes stand as ${wanted.join(', ')}, but the film shows them as ${scenes.filter(x => wanted.includes(x)).join(', ')}. Use the order of the film.`);
    if (s.kind === 'scenes') s.beats.forEach((b, i) => {
      if (b.at < 0 || b.at >= 1) add('beat-time', where, `Beat ${i + 1} "${b.title.text}" stands at ${b.at}. "at" is a share of the section between 0 and 1: 0 is its beginning, 0.5 the middle.`);
      else if (i && b.at <= s.beats[i - 1]!.at) add('beat-time', where, `Beat ${i + 1} "${b.title.text}" stands at ${b.at}, not after the one before it (${s.beats[i - 1]!.at}).`);
      const next = s.beats[i + 1]?.at ?? 1; if (b.stop !== undefined && (b.stop < b.at || b.stop >= next)) add('beat-stop', where, `Beat ${i + 1} "${b.title.text}" has its "stop" at ${b.stop}. That is where a link to it leads, so it lies inside of the beat: from ${b.at} on and before ${next}.`);
      if (b.alone && (i || b.at || !s.beats[1])) add('beat-alone', where, `Beat ${i + 1} "${b.title.text}" cannot be "alone". Only the first beat can, at 0 and with another one after it: until then the film waits at its first picture.`);
      const said = b.text?.text ?? '', sentences = said.split(/[.!?](?:\s|$)/).filter(x => x.trim()).length;
      if (sentences > 2 || said.length > 170) add('text-long', where, `The text of beat ${i + 1} has ${sentences} sentences and ${said.length} letters. The picture moves while it is read: at most two sentences and 170 letters.`, 'warn');
    });
    if (s.kind !== 'part') continue;
    for (const t of loose(s.props)) add('fact-unknown', where, `"${t}" stands in the props as a plain text. Write { "text": …, "fact": … }, so that everybody sees where it comes from.`);
    // A part may hand on whatever it gets, and what has a colon in its name is an order to the page builder.
    for (const k of [...namesIn(s.props).filter(x => AS_HTML.test(x)), ...Object.keys(s.props).filter(x => x.includes(':'))]) add('part-reach', where, `"${k}" in the props is no name for a text: it can turn what stands there into a piece of the page or into a program. Take a plain one, such as "text", and show it in the part between two tags.`);
    for (const id of assetsIn(s.props)) {
      const a = p.assets.find(x => x.id === id); if (!a) { add('asset-unknown', where, `There is no picture "${id}". The film has ${p.assets.map(x => x.id).join(', ')}.`); continue; }
      const named = [a.fact ?? []].flat(), strange = named.filter(f => f !== 'none' && !p.facts.some(x => x.id === f));      // the words in a photo say something as well
      if (a.words?.length && (!named.length || strange.length)) add('fact-unknown', where, `The photo "${id}" shows words and names ${strange.length ? `the fact ${strange.join(', ')}, which is not in facts.md` : 'no fact'}. Write "fact" beside it in assets/shots.json, then: npx studio shoot ${p.film} ${id}`);
    }
    if (!existsSync(partFile(p, s.part))) { add('part-missing', where, `The file site/parts/${s.part}.tsx is missing. Parts come in with: npx studio part ${p.film} <address> --code <file>`); continue; }
    if (!page.sections.slice(0, page.sections.indexOf(s)).some(x => x.kind === 'part' && x.part === s.part)) for (const x of partIssues(partFile(p, s.part))) if (x.stop) out.push({ code: x.code, where: `site/parts/${x.file}${x.line ? `:${x.line}` : ''}`, text: `${x.text} ${x.fix}`, level: 'stop' });
  }

  // ---- links
  const links: [string, string, string][] = [...(page.nav ?? []), ...page.legal].map(x => [x.label, x.to, '']), steps = new Map<string, string>();
  for (const s of page.sections) if ('actions' in s) for (const a of s.actions ?? []) { links.push([a.label.text, a.to, `section "${s.id}"`]); if (!a.to.startsWith('#')) steps.set(a.label.text, a.to); }
  for (const [label, to, where] of links) {
    if (to.startsWith('#') ? !anchors.has(to.slice(1)) : !/^(https:\/\/[^\s/]+\.[^\s/]+|mailto:[^\s@]+@|tel:\+?\d)/.test(to)) add('link-dead', where, `"${label}" leads to "${to}". ${to.startsWith('#') ? `There is no such section. Possible are ${[...anchors].map(x => `#${x}`).join(', ')}.` : 'An address begins with https://, mailto: or tel:, a section of this page with "#".'}`);
  }
  const host = sampleHost(p.root, p.brand);
  for (const [label, to, where] of links) if (host && to.includes(`//${host}`)) add('link-sample', where, `"${label}" leads to ${to}, an address of the sample brand.`, 'warn');
  if (steps.size > 1) add('two-steps', '', `The page asks for ${steps.size} different steps: ${[...steps.keys()].map(x => `"${x}"`).join(', ')}. One step, named the same everywhere, is easier to take.`, 'warn');
  const open = page.lang === 'de' ? [['Impressum', /impressum/i], ['Datenschutz', /datenschutz/i]] as const : [['the legal notice', /imprint|legal/i], ['privacy', /privacy/i]] as const, no = open.filter(([, r]) => !page.legal.some(x => r.test(x.label))).map(([n]) => n);
  if (no.length) add('legal-missing', '"legal"', `The page has no link to ${no.join(' and ')}. A company's page needs both before it goes online. Ask the person for the addresses, do not guess them.`, 'warn');
  return out;
}

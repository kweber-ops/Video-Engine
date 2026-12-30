// The inputs of the commands: what the help and the command line have to know about a field, and what it says when an input does not fit.
import { z } from 'zod';
import { parseJson } from '../project/json.ts';
import { listFilms, StudioError } from '../project/paths.ts';
import type { Command } from './types.ts';

// ---- fields that several commands have

export const film = z.string().describe('Name of the film: its folder in projects/, for example "wissensdatenbank"');
export const format = (left: string) => z.enum(['tall', 'wide']).optional().describe(`"tall" is 1080 x 1920 for phones, "wide" is 1920 x 1080 for screens. Left out: ${left}`);
export const lang = (left = 'the main language of the film') => z.string().optional().describe(`Short name of a language of the film, for example "de". Left out: ${left}`);
export const ahead = z.boolean().optional().describe('Go on although an approval or the voice is still missing, for example because the person is away and wants to see something first. The film cannot be approved before the missing steps are done');

// ---- what a field is

type Kind = 'flag' | 'number' | 'numbers' | 'text' | 'texts' | 'json';
export interface Field { name: string; kind: Kind; about: string; needed: boolean; possible: string[] }
interface Shape { type?: string; description?: string; enum?: string[]; items?: Shape }

/** Options that only the command line has. An assistant hands its changes over as a list. */
export const TYPED: Record<string, Field[]> = {
  op: [
    { name: 'file', kind: 'text', needed: false, possible: [], about: 'Take the changes from this file, or with "-" from a pipe. It holds the list itself or { "why": "…", "ops": [ … ] }. A single value can stand in a file as well: "@text.json" in the place of the value, with the double quotes. Only files inside of this repository are read. projects/<film>/out/ is a good place for one, git leaves it alone' },
    { name: 'before', kind: 'text', needed: false, possible: [], about: 'With add: id of the entry before which the new one goes. Left out: at the end' },
  ],
};

const known = new Map<Command, Field[]>();
export function fieldsOf(c: Command): Field[] {
  if (!known.has(c)) {
    const s = z.toJSONSchema(c.input) as { properties?: Record<string, Shape>; required?: string[] };
    const kind = ({ type, items }: Shape): Kind => (type === 'boolean' ? 'flag' : type === 'number' || type === 'integer' ? 'number' : type === 'string' ? 'text' : items?.type === 'number' ? 'numbers' : items?.type === 'string' ? 'texts' : 'json');
    known.set(c, Object.entries(s.properties ?? {}).map(([name, f]) => ({ name, kind: kind(f), about: f.description ?? '', needed: !!s.required?.includes(name), possible: f.enum ?? f.items?.enum ?? [] })));
  }
  return known.get(c)!;
}

/** A value in the form that the field needs, if it can be understood: people type words, and an assistant sometimes sends a list as text.
 *  Everything else stays as it is, then `checked` says what is wrong with it. */
export function valueOf(f: Field, v: unknown): unknown {
  const number = (x: unknown): unknown => (typeof x === 'string' && x.trim() && Number.isFinite(+x) ? +x : x);
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x.flatMap(list) : typeof x === 'string' ? x.split(/[\s,;"'[\]]+/).filter(Boolean) : [x]);
  if (f.kind === 'json') { const x = typeof v === 'string' && /^\s*[[{]/.test(v) ? parseJson(v, f.name) : v; return typeof x === 'object' && x !== null && !Array.isArray(x) ? [x] : x; }      // one change without the list around it
  return f.kind === 'numbers' ? list(v).map(number) : f.kind === 'texts' ? list(v) : f.kind === 'number' ? number(v) : f.kind === 'flag' && (v === 'true' || v === 'false') ? v === 'true' : v;
}

// ---- when something does not fit

/** The most similar name, or null if none is close. Two swapped letters count as one mistake. */
export function nearest(word: string, names: string[]): string | null {
  const w = word.toLowerCase(), distance = (b: string): number => {
    const rows = Array.from({ length: w.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i || j));
    for (let i = 1; i <= w.length; i++) for (let j = 1; j <= b.length; j++) {
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + (w[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && w[i - 1] === b[j - 2] && w[i - 2] === b[j - 1]) rows[i]![j] = Math.min(rows[i]![j]!, rows[i - 2]![j - 2]! + 1);
    }
    return rows[w.length]![b.length]!;
  };
  if (w.length > 2) { const begins = names.find(n => n.toLowerCase().startsWith(w)); if (begins) return begins; }
  const [best] = names.map(n => ({ n, d: distance(n.toLowerCase()) })).sort((a, b) => a.d - b.d);
  return best && best.d <= Math.max(1, Math.floor(Math.min(w.length, best.n.length) / 3)) ? best.n : null;
}
/** ' Did you mean "look"?', or nothing. */
export const meant = (word: string, names: string[], as = (n: string): string => `"${n}"`): string => { const n = nearest(word, names); return n ? ` Did you mean ${as(n)}?` : ''; };
export const choice = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`);

/** All films, for a message. */
export function filmsText(root: string): string {
  const all = listFilms(root);
  return all.length ? `There ${all.length > 1 ? 'are' : 'is'} ${all.map(f => `${f.id} "${f.title}"`).join(', ')}.` : 'There is no film yet.';
}
export const newFilmText = 'npx studio new my-film --title "My film"';

/** 'projects/mini/' -> 'mini': a terminal completes the name of a folder like that. Everything else stays as it is. */
export const filmName = (name: string): string => /^(?:\.[\\/])?(?:projects[\\/])?([^\\/]+)[\\/]?$/.exec(name)?.[1] ?? name;

/** The input as the command needs it, or an error that names the field, what it takes and the nearest name. */
export function checked(c: Command, input: unknown, root: string): Record<string, unknown> {
  const fields = fieldsOf(c), given: Record<string, unknown> = {}, help = `npx studio help ${c.name}`;
  if (typeof (input ?? {}) !== 'object' || Array.isArray(input)) throw new StudioError('invalid', `The input of "${c.name}" has to be an object with ${fields.map(f => f.name).join(', ')}.`, help);
  for (const [k, v] of Object.entries(input ?? {})) {
    const f = fields.find(x => x.name === k);
    if (!f) throw new StudioError('invalid', `"${k}" is no input of "${c.name}".${meant(k, fields.map(x => x.name)) || (fields.length ? ` Possible are ${fields.map(x => x.name).join(', ')}.` : ' It takes none.')}`, help);
    if (v === undefined || v === null || (!f.needed && (v === '' || (Array.isArray(v) && !v.length)))) continue;                      // some assistants fill in every field
    try { given[k] = k === 'film' && typeof v === 'string' ? filmName(v) : valueOf(f, v); } catch (e) { throw e instanceof StudioError ? new StudioError('invalid', e.message, help) : e; }
  }
  const r = c.input.safeParse(given);
  if (r.success) return r.data;
  const { issues } = r.error, issue = issues.find(x => x.code === 'unrecognized_keys') ?? issues[0], f = fields.find(x => x.name === issue!.path[0])!;       // a wrong name explains why the right one is missing
  if (f.name === 'film' && given.film === undefined && c.name === 'new') throw new StudioError('no-name', 'What should the new film be called? Give it a short name of small letters, digits and hyphens.', newFilmText);
  if (f.name === 'film' && given.film === undefined) { const all = listFilms(root); throw new StudioError('no-name', `Which film? ${filmsText(root)}`, all.length ? `npx studio ${c.name} ${all[0]!.id}` : newFilmText); }
  throw new StudioError('invalid', sentence(issue!, f, given), help);
}

/** What a whole list of changes looks like, and what stands in each part of a change. */
const CHANGE = '{"do":"set","at":"volume/music","to":0.5}', PARTS: Record<string, string> = { do: 'set, add or remove', at: 'the path to what changes, for example "volume/music"', to: 'the new value', item: 'the whole new entry with its "id"', id: 'the name of the new entry', before: 'the id of the entry before which the new one goes' };
export const CHANGES = `[${CHANGE}]`;

/** What is wrong with one value. The path goes on into the changes of `op`. */
function sentence(issue: z.core.$ZodIssue, f: Field, given: Record<string, unknown>): string {
  let v: unknown = given;
  for (const p of issue.path) v = (v as Record<PropertyKey, unknown> | undefined)?.[p];
  const deep = f.kind === 'json' && issue.path.length > 1, nr = Number(issue.path[1]) + 1, part = String(issue.path.at(-1)), name = deep ? `"${part}" in change ${nr}` : `"${f.name}"`;
  const whole = JSON.stringify(v) ?? 'nothing', shown = whole.length > 60 ? `${whole.slice(0, 59)}…` : whole, not = `, not ${shown}.`;
  const possible = issue.code === 'invalid_value' ? issue.values.map(String) : issue.code === 'invalid_union' && Array.isArray((issue as { options?: unknown }).options) ? (issue as unknown as { options: string[] }).options : null;
  if (issue.code === 'unrecognized_keys') return `Change ${nr} has "${issue.keys[0]}", which means nothing here. A change has "do" and "at", with "to" for set and "item" for add.`;
  if (deep && issue.path.length === 2) return `Change ${nr} is ${shown}. A change looks like ${CHANGE}.`;
  if (v === undefined) return deep ? `${name} is missing: ${PARTS[part]}.` : `"${f.name}" is missing${f.kind === 'json' ? `. It is the list of changes, for example ${CHANGES}.` : `: ${f.about}`}`;
  if (possible) return `${name} is ${choice(possible)}${not}${typeof v === 'string' ? meant(v, possible) : ''}`;
  if (issue.code === 'too_small' || issue.code === 'too_big') {
    const most = issue.code === 'too_big', n = Number(most ? issue.maximum : issue.minimum);
    if (issue.origin === 'string') return `${name} can have at most ${n} letters, not ${String(v).length}.`;
    return issue.origin === 'array' ? `${name} needs ${issue.exact ? 'exactly' : most ? 'at most' : 'at least'} ${n} ${f.kind === 'numbers' ? 'numbers' : n === 1 ? 'entry' : 'entries'}${not}` : `${name} has to be ${n} or ${most ? 'less' : 'more'}${not}`;
  }
  const kinds: Record<Kind, string> = { flag: 'true or false', number: 'a number', numbers: 'a list of numbers', text: 'a text', texts: 'a list of names', json: 'a list of changes' };
  return deep ? `${name} is ${PARTS[part]}${not}` : `${name} is ${kinds[f.kind]}${not}`;
}

// The one writer of script.json and edit.json. The studio page, the command line and the tools of the assistants all come through here.
import { join } from 'node:path';
import { COLOR_ROLES, type Cue, type Edit, type Effect, type Hold, type Line, type LineStart, type Move, type MusicSection, type Place, type Problem, type SceneEntry, type Script, type Text } from '../engine/types.ts';
import { locked, readEvents, replaceFiles, writeEvents, type Role, type StudioEvent, type Who } from './events.ts';
import { toText } from './json.ts';
import { filmDir, StudioError } from './paths.ts';
import { print } from './print.ts';
import { problems } from './problems.ts';
import { readProject } from './read.ts';

/** One change. `at` is a path like 'moves/s01.screen/tall/x', things in a list are found by their id. Setting an optional field to null removes it. */
export type Op =
  | { do: 'set'; at: string; to: unknown }
  | { do: 'add'; at: string; item: { id: string } | Record<string, unknown>; before?: string }
  | { do: 'remove'; at: string };
/** Fingerprints of the files the change was made on. Only the files that these changes touch are compared. */
export interface Base { script?: string; edit?: string }
export interface Applied { prints: { script: string; edit: string }; events: StudioEvent[]; problems: Problem[] }

type Thing = Record<string, unknown>;
const isThing = (v: unknown): v is Thing => typeof v === 'object' && v !== null && !Array.isArray(v);
/** An optional field without anything in it, like a pronunciation in no language, is the same as none. */
const isEmpty = (v: unknown): boolean => isThing(v) && !Object.keys(v).length;

// ---- what may stand in the two files

type Shape = 'number' | 'text' | 'id' | 'lang' | { list: Shape } | { langs: Shape } | { items: Fields } | { fields: Fields; usual?: Thing };
type Fields = Record<string, Shape | { maybe: Shape }>;
/** Every field of T. A field that is new in types.ts has to be named here as well, or this does not compile. */
const all = <T>(f: { [K in keyof T]-?: undefined extends T[K] ? { maybe: Shape } : Shape }): Fields => f;
const maybe = (shape: Shape) => ({ maybe: shape });

const PLACE: Shape = { fields: all<Place>({ x: 'number', y: 'number', s: 'number', r: 'number', o: 'number' }), usual: { s: 1, r: 0, o: 1 } };
const TIMED = { cue: maybe('text'), off: maybe('number'), t: maybe('number') };
const SCRIPT = all<Omit<Script, 'version'>>({
  title: 'text', lang: 'lang', languages: { list: 'lang' }, bpm: 'number', duration: 'number', productBy: 'number',
  scenes: { items: all<SceneEntry>({ id: 'id', name: 'text', from: 'number', to: 'number', still: 'number' }) },
  lines: { items: all<Line>({ id: 'id', scene: 'text', fact: 'text', text: { langs: 'text' }, say: maybe({ langs: 'text' }), speed: maybe({ langs: 'number' }) }) },
  texts: { items: all<Text>({ id: 'id', role: 'text', fact: 'text', text: { langs: 'text' } }) },
  cues: { items: all<Cue>({ id: 'id', at: { langs: 'text' } }) },
});
const EDIT = all<Omit<Edit, 'version'>>({
  colors: { fields: Object.fromEntries(COLOR_ROLES.map(c => [c, 'text' as const])) },
  volume: { fields: all<Edit['volume']>({ voice: 'number', music: 'number', effects: 'number' }) },
  moves: { items: all<Move>({ id: 'id', name: 'text', ...TIMED, preset: 'text', until: maybe('number'), tall: PLACE, wide: PLACE }) },
  starts: { items: all<LineStart>({ id: 'id', t: 'number' }) },
  effects: { items: all<Effect>({ id: 'id', kind: 'text', ...TIMED, gain: maybe('number'), pan: maybe('number'), note: maybe('number'), every: maybe('number'), count: maybe('number') }) },
  music: { fields: all<Edit['music']>({ chords: { list: { list: 'number' } }, sections: { items: all<MusicSection>({ id: 'id', layers: { list: 'text' }, cut: 'number' }) } }) },
  holds: { items: all<Hold>({ id: 'id', from: 'number', to: 'number', why: 'text' }) },
});
const FILM: Fields = { ...SCRIPT, ...EDIT };

const itemsOf = (s: Shape): Fields | null => (typeof s === 'object' && 'items' in s ? s.items : null);
/** A text in several languages has one optional field for each language. */
const fieldsOf = (s: Shape, langs: string[]): Fields | null => (typeof s === 'string' ? null : 'fields' in s ? s.fields : 'langs' in s ? Object.fromEntries(langs.map(l => [l, maybe(s.langs)])) : null);

const wrong = (at: string, text: string) => new StudioError('invalid', `${at}: ${text}`);
const brief = (v: unknown): string => { const t = typeof v === 'number' ? String(v) : JSON.stringify(v) ?? 'nothing'; return t.length > 60 ? `${t.slice(0, 59)}…` : t; };
/** Two fields of a line that many look for inside of its text. */
const beside = (at: string, name: unknown): string => ((name === 'say' || name === 'speed') && /^lines(\/[^/]+)?\/text(\/|$)/.test(at) ? ` "${name}" stands beside "text", not in it: lines/<id>/${name}/<language>, in a whole line "text": { "de": "…" }, "${name}": { "de": ${name === 'say' ? '"…"' : '0.9'} }.` : '');
const unknown = (at: string, name: unknown, possible: string[]) => wrong(at, `there is no ${brief(name)} here. ${possible.length ? `Possible are ${possible.join(', ')}.` : 'The list is empty.'}${beside(at, name)}`);
/** The names in a list. If the wrong name belongs to a scene, only those of this scene. */
const idsOf = (list: { id: string }[], name = ''): string[] => { const ids = list.map(x => x.id), near = ids.filter(id => id.split('.')[0] === name.split('.')[0]); return near.length ? near : ids; };

/** A checked copy of a value, with its fields in the usual order. A new entry gets the usual values where it says nothing. In one that is there already nothing changes unnoticed. */
function take(v: unknown, s: Shape, at: string, langs: string[], fresh = false): unknown {
  if (s === 'number') { if (typeof v === 'number' && Number.isFinite(v)) return v; throw wrong(at, `${brief(v)} is no number.`); }
  if (s === 'text') { if (typeof v === 'string') return v; throw wrong(at, `${brief(v)} is no text.`); }
  if (s === 'id') { if (typeof v === 'string' && /^[a-z][\w.-]*$/i.test(v)) return v; throw wrong(at, `${brief(v)} is no id. Use letters, digits, dots and hyphens, for example "s01.screen".`); }
  if (s === 'lang') { if (typeof v === 'string' && /^[a-z]{2,3}(-[a-z\d]{2,8})?$/i.test(v)) return v; throw wrong(at, `${brief(v)} is no language. Use the short form, for example "de".`); }
  if ('list' in s) { if (Array.isArray(v)) return v.map((x, i) => take(x, s.list, `${at}/${i + 1}`, langs, fresh)); throw wrong(at, `${brief(v)} is no list.`); }
  const fields = fieldsOf(s, langs)!, names = Object.keys(fields);
  if (!isThing(v)) throw wrong(at, `${brief(v)} does not fit here. This needs ${names.join(', ')}.`);
  if (fresh && 'usual' in s) v = { ...s.usual, ...v };
  const strange = Object.keys(v as Thing).find(k => !names.includes(k));
  if (strange !== undefined) throw unknown(at, strange, names);
  const out: Thing = {}, given = v as Thing;
  for (const k of names) {
    const f = fields[k]!, optional = typeof f === 'object' && 'maybe' in f;
    if (given[k] !== undefined && !(optional && given[k] === null)) out[k] = take(given[k], optional ? f.maybe : f, `${at}/${k}`, langs, fresh);
    else if (!optional) throw wrong(at, `"${k}" is missing.`);
    if (optional && isEmpty(out[k])) delete out[k];
  }
  return out;
}

// ---- finding the place

/** `holder[key]` is what a path points to. `entry`: the thing in a list that it belongs to, and the rest of the path from there. */
interface Spot { shape: Shape; optional: boolean; holder: Thing; key: string; order: string[]; up?: Spot; entry?: { list: string; item: { id: string } & Thing; rest: string[] } }

/** Gives back null if the path leads into an optional field that is not there. `make` creates it. */
function find(file: Thing, at: string, langs: string[], make: boolean): Spot | null {
  const parts = at.split('/');
  let spot: Spot = { shape: { fields: FILM }, optional: false, holder: { file }, key: 'file', order: [] };
  for (const [i, part] of parts.entries()) {
    const { shape, entry } = spot, items = itemsOf(shape);
    if (spot.holder[spot.key] === undefined) { if (!make) return null; put(spot, {}); }
    const here = spot.holder[spot.key] as Thing;
    if (items) {
      const list = here as unknown as ({ id: string } & Thing)[], n = list.findIndex(x => x.id === part);
      if (n < 0) throw unknown(at, part, idsOf(list, part));
      spot = { shape: { fields: items }, optional: false, holder: here, key: String(n), order: [], up: spot, entry: { list: parts[i - 1]!, item: list[n]!, rest: parts.slice(i + 1) } };
      continue;
    }
    const fields = fieldsOf(shape, [...langs, ...Object.keys(here)]);
    if (!fields) throw wrong(at, `the path is too long. ${parts.slice(0, i).join('/')} is changed as a whole.${beside(at, part)}`);
    if (!Object.hasOwn(fields, part)) throw unknown(at, part, Object.keys(fieldsOf(shape, langs)!));
    const f = fields[part]!, optional = typeof f === 'object' && 'maybe' in f;
    spot = { shape: optional ? f.maybe : f, optional, holder: here, key: part, order: Object.keys(fields), up: spot, ...(entry ? { entry } : {}) };
  }
  return spot;
}

/** A new field goes to its usual place, so that the file looks the same no matter in which order things were added. */
function put({ holder, key, order }: Spot, value: unknown): void {
  const later = Object.hasOwn(holder, key) ? [] : Object.entries(holder).filter(([k]) => order.indexOf(k) > order.indexOf(key));
  for (const [k] of later) delete holder[k];
  holder[key] = value;
  for (const [k, v] of later) holder[k] = v;
}

// ---- one change

/** What happened. `item` is the thing in a list as it was before, or the new one. `because` goes before the reason of the whole call. */
interface Done { do: Op['do']; at: string; list?: string; item?: Thing; rest: string[]; whole?: true; from?: unknown; to?: unknown; because?: string }

/** Changes `file` and says what happened, or null if it was like that already. */
function change(file: Thing, op: Op, langs: string[]): Done | null {
  const { at } = op, spot = find(file, at, langs, op.do === 'set' && op.to !== null);
  if (!spot) return null;
  const { shape, holder, key, entry } = spot, items = itemsOf(shape), inList = Array.isArray(holder);
  if (op.do === 'add') {
    if (!items) throw wrong(at, `"add" needs one of the lists ${Object.keys(FILM).filter(k => itemsOf(FILM[k] as Shape)).join(', ')} and music/sections.`);
    const list = holder[key] as { id: string }[], item = take(op.item, { fields: items }, at, langs, true) as { id: string }, i = op.before == null ? list.length : list.findIndex(x => x.id === op.before);
    if (list.some(x => x.id === item.id)) throw wrong(at, `there is already a "${item.id}".`);
    if (i < 0) throw unknown(at, op.before, idsOf(list, String(op.before)));
    list.splice(i, 0, item);
    const copy = structuredClone(item);                                             // the next change of the same call may change the new entry
    return { do: 'add', at: `${at}/${item.id}`, list: at.split('/').at(-1)!, item: copy, rest: [], whole: true, to: copy };
  }
  const example = items && idsOf(holder[key] as { id: string }[])[0];
  if (items) throw wrong(at, `this is a list. Change one entry${example ? `, for example ${at}/${example},` : ''} or use "add" and "remove".`);
  const from = structuredClone(holder[key]), done: Done = { do: op.do, at, rest: entry?.rest ?? at.split('/').slice(1), ...(entry ? { list: entry.list, item: structuredClone(entry.item) } : {}) };
  if (op.do === 'remove' || op.to === null) {
    if (inList && op.do === 'remove') { holder.splice(+key, 1); return { ...done, whole: true, from }; }
    if (!spot.optional) throw wrong(at, inList ? 'use "remove" to take this out of its list.' : 'this cannot be removed, the film needs it.');
    if (from === undefined) return null;
    delete holder[key];
    if (spot.up?.optional && !Object.keys(holder).length) delete spot.up.holder[spot.up.key];     // the last language takes the empty field with it
    return { ...done, from };
  }
  if (op.to === undefined) throw wrong(at, 'the new value is missing. It stands in "to".');
  const parts = fieldsOf(shape, langs) ?? {}, inner = Object.keys(parts).filter(k => itemsOf(parts[k] as Shape));
  if (inner.length) throw wrong(at, `change its parts one by one: ${Object.keys(parts).map(k => `${at}/${k}`).join(', ')}.`);
  const to = take(op.to, shape, at, langs);
  if (spot.optional && isEmpty(to)) return change(file, { do: 'set', at, to: null }, langs);
  if (entry && (inList ? (to as { id: string }).id : key === 'id' ? to : entry.item.id) !== entry.item.id) throw wrong(at, 'an id does not change, because scenes and other entries use it. Remove this entry and add a new one.');
  if (print(from) === print(to)) return null;
  put(spot, to);
  return { ...done, ...(from === undefined ? {} : { from }), to };
}

// ---- the same for people

const ROLES: Record<keyof Omit<Script & Edit, 'version'>, Role> = {
  title: 'scenes', lang: 'scenes', languages: 'scenes', bpm: 'rhythm', duration: 'scenes', productBy: 'scenes', scenes: 'scenes', lines: 'voice', texts: 'type', cues: 'voice',
  colors: 'color', volume: 'sound', moves: 'motion', starts: 'voice', effects: 'sound', music: 'sound', holds: 'rhythm',
};
const TEXTS: Record<string, string> = { headline: 'Headline', label: 'Label', ui: 'Text on the screen', cta: 'Button', note: 'Note' };
/** Names and units of the fields. `quoted`: the value is a text that people have written. */
const WORDS: Record<string, { name: string; unit?: string; quoted?: true }> = {
  title: { name: 'Title', quoted: true }, lang: { name: 'Main language' }, languages: { name: 'Languages' }, bpm: { name: 'Beat' }, duration: { name: 'Length', unit: ' s' }, productBy: { name: 'Product visible by', unit: ' s' },
  name: { name: 'name', quoted: true }, why: { name: 'reason', quoted: true }, text: { name: '', quoted: true }, say: { name: 'pronunciation', quoted: true }, at: { name: '' }, layers: { name: 'instruments' }, cut: { name: 'filter', unit: ' Hz' },
  s: { name: 'size' }, r: { name: 'angle', unit: '°' }, o: { name: 'opacity' }, off: { name: 'offset', unit: ' s' }, t: { name: 'start', unit: ' s' }, until: { name: 'end', unit: ' s' }, from: { name: 'start', unit: ' s' }, to: { name: 'end', unit: ' s' }, still: { name: 'still', unit: ' s' },
  kind: { name: 'sound' }, gain: { name: 'loudness' }, pan: { name: 'side' }, note: { name: 'pitch' }, every: { name: 'pause', unit: ' s' }, count: { name: 'number' },
};

const quote = (t: string): string => { const line = t.trim().replace(/\s*\n\s*/g, ' / '); return `"${line.length > 60 ? `${line.slice(0, 59)}…` : line}"`; };
const show = (v: unknown, w: { unit?: string; quoted?: true } = {}): string => (typeof v === 'number' ? `${+v.toFixed(3)}${w.unit ?? ''}` : Array.isArray(v) ? v.join(' + ') || 'none' : w.quoted ? quote(String(v)) : String(v));
const shift = (a: unknown, b: unknown, w?: { unit?: string; quoted?: true }): string => (a === undefined ? `set to ${show(b, w)}` : b === undefined ? `${show(a, w)} removed` : `${show(a, w)} to ${show(b, w)}`);

/** The single values that are different, each with the path to it. */
function leaves(a: unknown, b: unknown, path: string[]): [path: string[], from: unknown, to: unknown][] {
  if (isThing(a ?? b) && isThing(b ?? a)) { const x = (a ?? {}) as Thing, y = (b ?? {}) as Thing; return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap(k => leaves(x[k], y[k], [...path, k])); }
  return print(a) === print(b) ? [] : [[path, a, b]];
}

/** One sentence for the log: the name of the thing, what changed, and from which value to which. */
function sentence(d: Done, script: Script, old: Script): string {
  const first = d.at.split('/')[0]!, x = (d.item ?? {}) as Partial<SceneEntry & Line & Text & Move> & Partial<Record<'kind' | 't' | 'from' | 'to', never>>;
  const main = (t?: Record<string, string>) => quote(t?.[script.lang] ?? ''), changed = leaves(d.from, d.to, d.rest);
  const scene = (id = '') => quote([...old.scenes, ...script.scenes].find(s => s.id === id.split('.')[0])?.name ?? id), spoken = (id?: string) => main([...old.lines, ...script.lines].find(l => l.id === id)?.text);
  if (!d.item) {
    if (first === 'colors') return changed.map(([[c], a, b]) => `Colour ${c}: ${shift(a, b)}`).join(', ');
    if (first === 'volume') return changed.map(([[v], a, b]) => `${v![0]!.toUpperCase()}${v!.slice(1)}: volume ${shift(a, b)}`).join(', ');
    return first === 'music' ? 'Music: chords changed' : `${WORDS[first]!.name}: ${shift(d.from, d.to, WORDS[first])}`;
  }
  const own = changed.length === 1 && changed[0]![0][0] === 'text';                                                             // "Headline: old to new", without the old one twice
  const name = {
    scenes: `Scene ${quote(x.name ?? '')}`, lines: own ? 'Line' : `Line ${main(x.text)}`, starts: `Start of ${spoken(x.id)}`, texts: own ? TEXTS[x.role!] ?? 'Text' : `${TEXTS[x.role!] ?? 'Text'} ${main(x.text)}`, cues: `Cue ${x.id}`,
    moves: (x.name ?? '').replace(/[.,:;\s]+$/, '') || x.id, effects: `Sound ${x.kind} in ${scene(x.id)}`, sections: `Music in ${scene(x.id)}`, holds: `Reading time in ${scene(x.id)}`,
  }[d.list!];
  if (d.whole) return `${name}: ${d.do === 'remove' ? 'removed' : `added${x.t !== undefined ? ` at ${show(x.t, WORDS.t)}` : x.cue !== undefined ? ` on the cue ${x.cue}` : x.to !== undefined ? `, ${show(x.from, WORDS.from)} to ${show(x.to, WORDS.to)}` : ''}`}`;
  const said = changed.map(([path, a, b]) => {
    const placed = path[0] === 'tall' || path[0] === 'wide', key = path[placed ? 1 : 0]!, w = d.list === 'starts' ? { name: '', unit: ' s' } : WORDS[key] ?? { name: key };
    return { text: `${w.name} ${shift(a, b, w)}`.trim(), tail: placed ? path[0]! : path.length > 1 && script.languages.length > 1 ? path.at(-1)! : '' };
  });
  const alike = new Set(said.map(s => s.tail)).size === 1, tail = (t: string) => (t ? ` (${t})` : '');
  return `${name}: ${said.map(s => s.text + (alike ? '' : tail(s.tail))).join(', ')}${alike ? tail(said[0]!.tail) : ''}`;
}

/** Moves of a text count as type, all others as motion. */
const roleOf = (d: Done, texts: Text[]): Role => {
  const [first, id = ''] = d.at.split('/') as [keyof typeof ROLES, string?];
  return first === 'moves' && texts.some(t => t.id === id.slice(id.indexOf('.') + 1)) ? 'type' : ROLES[first];
};

// ---- all changes of one call

/** Problems that are new. One that was there before does not block, even if its numbers are others now. */
function added(before: Problem[], after: Problem[]): Problem[] {
  const old = before.filter(x => x.level === 'stop');
  const isNew = (same: (a: Problem, b: Problem) => boolean) => (x: Problem) => { const i = old.findIndex(o => same(o, x)); if (i >= 0) old.splice(i, 1); return i < 0; };
  return after.filter(x => x.level === 'stop').filter(isNew((a, b) => a.code === b.code && a.text === b.text)).filter(isNew((a, b) => a.code === b.code && a.where === b.where));
}

/** Applies all changes or none. Only the result of all of them together has to keep the rules, not every single step. */
export async function applyOps(root: string, film: string, ops: Op[], o: { who: Who; base?: Base; why?: string }): Promise<Applied> {
  const dir = filmDir(root, film), fileOf = (at: unknown): 'script' | 'edit' => (Object.hasOwn(SCRIPT, String(at).split('/')[0]!) ? 'script' : 'edit');
  if (!Array.isArray(ops)) throw new StudioError('invalid', 'Changes have to come as a list, for example [{ "do": "set", "at": "moves/s01.screen/tall/x", "to": 320 }].');
  return locked(dir, async () => {
    const p = readProject(root, film), next = structuredClone({ script: p.script, edit: p.edit });
    for (const f of new Set(ops.map(op => fileOf(op?.at)))) if (o.base?.[f] && o.base[f] !== print(p[f])) {
      const last = readEvents(root, film).findLast(e => { const [kind = '', at] = String(e.do).split(' '); return ['set', 'add', 'remove'].includes(kind) && fileOf(at) === f; })?.text;
      throw new StudioError('changed', `${f}.json has changed in the meantime${last ? ` (${last})` : ''}. Nothing was written.`, 'Look at the new state, then make your change again.');
    }

    const langs = [...new Set([...p.script.languages, ...ops.flatMap(op => (op?.do === 'set' && op.at === 'languages' && Array.isArray(op.to) ? op.to as string[] : []))])];
    const done = ops.flatMap((op, i) => {
      try {
        if (!['set', 'add', 'remove'].includes(op?.do)) throw new StudioError('invalid', `${brief(op?.do)} is no change. Possible are set, add and remove.`);
        if (typeof op.at !== 'string' || !op.at) throw new StudioError('invalid', 'A change needs "at", the path to what it changes, for example moves/s01.screen/tall/x.');
        return change(next[fileOf(op.at)] as unknown as Thing, op, langs) ?? [];
      } catch (e) {
        if (!(e instanceof StudioError) || ops.length < 2) throw e;
        throw new StudioError(e.code, `Change ${i + 1} of ${ops.length}, ${e.message} Nothing was written.`);
      }
    });
    // The voice would still say the old words, and nobody would notice: a pronunciation counts for the recording, not the text. Whoever names it in the same call has decided it, alone or with its whole line.
    const names = (op: Op, id: string, lang: string): boolean => op.at === `lines/${id}/say/${lang}` || op.at === `lines/${id}/say` || (op.do === 'set' && op.at === `lines/${id}`) || (op.do === 'add' && op.at === 'lines' && op.item.id === id);
    for (const l of next.script.lines) for (const lang of Object.keys(l.say ?? {})) {
      const was = p.script.lines.find(x => x.id === l.id), at = `lines/${l.id}/say/${lang}`;
      if (!was || was.text[lang] === l.text[lang] || was.say?.[lang] !== l.say![lang] || ops.some(op => names(op, l.id, lang))) continue;
      done.push({ ...change(next.script as unknown as Thing, { do: 'set', at, to: null }, langs)!, because: 'it belonged to the old words' });
    }

    const after = problems({ ...p, ...next }), found = added(problems(p), after), more = found.length - 5;
    if (found.length) throw new StudioError('invalid', `Nothing was written, because the film would then have ${found.length > 1 ? `${found.length} mistakes` : 'a mistake'}. ${found.slice(0, 5).map(x => x.text).join(' ')}${more > 0 ? ` And ${more} more.` : ''}`);

    const files = (['script', 'edit'] as const).filter(f => print(next[f]) !== print(p[f])).map((f): [string, string] => [join(dir, `${f}.json`), toText(next[f])]);
    const why = o.why?.trim().replace(/\s+/g, ' ');
    const events = done.map(({ because = why, ...d }) => ({ who: o.who, role: roleOf(d, next.script.texts), do: `${d.do} ${d.at}`, text: sentence(d, next.script, p.script) + (because ? ` – ${because}` : ''), from: d.from, to: d.to }));
    return { prints: { script: print(next.script), edit: print(next.edit) }, events: await replaceFiles(files, () => writeEvents(dir, events)), problems: after };
  });
}

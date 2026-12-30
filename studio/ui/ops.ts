// Changes as the page handles them: it puts them on its own copy of the two files, turns them round for undo, and names them for people.
import { PRESETS, type Preset } from '../engine/presets.ts';
import type { Edit, Lang, Move, Script } from '../engine/types.ts';
import type { Op } from '../project/store.ts';

export interface Doc { script: Script; edit: Edit }
type Thing = Record<string, unknown>;
type Entry = { id: string };

const SCRIPT = new Set(['title', 'lang', 'languages', 'bpm', 'duration', 'productBy', 'scenes', 'lines', 'texts', 'cues']);
const pathOf = (at: string): string[] => { const p = at.split('/'); return [SCRIPT.has(p[0]!) ? 'script' : 'edit', ...p]; };
const within = (x: unknown, key: string): unknown => (Array.isArray(x) ? (x as Entry[]).find(e => e.id === key) : (x as Thing | undefined)?.[key]);

/** What stands at a path like 'moves/s01.mails/tall/x', undefined if there is nothing. */
export const valueAt = (doc: Doc, at: string): unknown => pathOf(at).reduce<unknown>(within, doc);
export const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** For `memo`: the same if each part is the same, also if it was made anew. */
export const alike = <T extends object>(a: T, b: T): boolean => (Object.keys(b) as (keyof T)[]).every(k => same(a[k], b[k]));
/** How a movement arrives. The file can name a way that this page does not know, for example a newer one after an update of the studio. It is shown under its own name like "rise", and the rules say what is wrong. */
export const presetOf = (name: string): Preset => (Object.hasOwn(PRESETS, name) ? PRESETS[name as keyof typeof PRESETS] : { ...PRESETS.rise, label: name });
/** A movement with a fixed second starts before its scene is over, and before it ends itself. */
export const lastStart = (m: Pick<Move, 'until'>, scene: { from: number; to: number }): number => +(Math.min(scene.to - scene.from, m.until ?? Infinity) - 0.05).toFixed(2);

/** A copy with one place changed. Everything else stays the same object, so React sees what is new. */
function put(x: unknown, [key, ...rest]: string[], f: (old: unknown) => unknown): unknown {
  if (key === undefined) return f(x);
  if (Array.isArray(x)) return (x as Entry[]).flatMap(e => { if (e.id !== key) return [e]; const n = put(e, rest, f); return n === undefined ? [] : [n]; });
  const copy = { ...(x as Thing) }, v = put(copy[key], rest, f);
  if (v === undefined) delete copy[key]; else copy[key] = v;
  return copy;
}

export const withOps = (doc: Doc, ops: Op[]): Doc => ops.reduce((d, op) => put(d, pathOf(op.at), old => {
  if (op.do === 'set') return op.to ?? undefined;
  if (op.do === 'remove') return undefined;
  const list = old as Entry[]; if (list.some(e => e.id === (op.item as Entry).id)) return list;                                  // the state from the server has it already, its answer to this change comes a moment later
  const i = op.before === undefined ? list.length : list.findIndex(e => e.id === op.before);
  return [...list.slice(0, i), op.item, ...list.slice(i)];
}) as Doc, doc);

/** The changes that undo these ones. `doc` is the state before. */
export function turned(doc: Doc, ops: Op[]): Op[] {
  const out: Op[] = [];
  for (const op of ops) {
    const old = valueAt(doc, op.at), cut = op.at.lastIndexOf('/');
    if (op.do === 'set') out.unshift({ do: 'set', at: op.at, to: old ?? null });
    else if (op.do === 'add') out.unshift({ do: 'remove', at: `${op.at}/${(op.item as Entry).id}` });
    else {
      const list = valueAt(doc, op.at.slice(0, cut)) as Entry[], next = list[list.findIndex(e => e.id === op.at.slice(cut + 1)) + 1];
      out.unshift({ do: 'add', at: op.at.slice(0, cut), item: old as Entry, ...(next ? { before: next.id } : {}) });
    }
    doc = withOps(doc, [op]);
  }
  return out;
}

const FIELDS: Record<string, string> = {
  x: 'X', y: 'Y', s: 'the size', r: 'the angle', o: 'the opacity', off: 'the start', t: 'the start', cue: 'the word', preset: 'the way it arrives', gain: 'the loudness', text: 'the text', name: 'the name',
  fact: 'the fact', say: 'the pronunciation', speed: 'the speed', layers: 'the instruments', cut: 'the filter', pan: 'the side', note: 'the pitch', kind: 'the sound', every: 'the pause', count: 'the number',
};
export const quoted = (s: string): string => `“${s.replace(/\s*\n\s*/g, ' ')}”`;

const GROUPS: Record<string, string> = { plan: 'the plan', stills: 'the stills', film: 'the film', page: 'the product page' };
/** A note begins with what it is about: 'plan: …', 's03 at 9.30: …', 'de.tall at 3.20: …'. A person reads the name of it. */
export function noteOf(note: string, scenes: { id: string; name: string }[]): { about: string; text: string } {
  const [start = '', id = '', format, at] = /^(\w+)(?:\.(tall|wide))?(?: at (\d+(?:\.\d+)?))?: /.exec(note) ?? [], scene = scenes.find(s => s.id === id), name = scene ? `${quoted(scene.name)}${format ? `, ${format}` : ''}` : format ? `the ${format} film` : GROUPS[id];
  return name ? { about: `${name}${at ? ` at ${Number(at).toFixed(2)} s` : ''}`, text: note.slice(start.length) } : { about: '', text: note };
}

/** 'moves/s01.mails/tall/x' is X of “Karte E-Mails”. */
export function nameOf(doc: Doc, at: string, lang: Lang): string {
  const [list, id = '', ...rest] = at.split('/'), field = FIELDS[rest.at(-1) ?? ''] ?? FIELDS[rest[0] ?? ''] ?? 'a value';
  if (list === 'colors') return `the colour ${id}`;
  if (list === 'volume') return `the volume of the ${id}`;
  if (list === 'music') return `${field} in ${quoted(doc.script.scenes.find(s => s.id === rest[0])?.name ?? '')}`;
  if (list === 'starts') return `the start of ${quoted(doc.script.lines.find(l => l.id === id)?.text[lang] ?? id)}`;
  const thing = valueAt(doc, `${list}/${id}`) as { name?: string; text?: Record<Lang, string>; kind?: string } | undefined;
  return `${field} of ${quoted(thing?.name ?? thing?.text?.[lang] ?? thing?.kind ?? id)}`;
}

const BRANDS: Record<string, string> = { tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' };
/** 'youtube-short' is "YouTube short". */
export const placeName = (id: string): string => { const s = id.split('-').map(w => BRANDS[w] ?? w).join(' '); return s[0]!.toUpperCase() + s.slice(1); };

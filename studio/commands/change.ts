// What op does: a whole list becomes single changes, the store checks and writes them, and the answer says what follows from them.
import { existsSync } from 'node:fs';
import type { Format, Lang, Move, Problem } from '../engine/types.ts';
import { nameOf, states, type Item } from '../project/approve.ts';
import { filmFor } from '../project/film.ts';
import { patternWords, SAMPLE } from '../project/new.ts';
import { StudioError } from '../project/paths.ts';
import { print, sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { applyOps, type Applied, type Op } from '../project/store.ts';
import { answer, many } from './answer.ts';
import { meant } from './fields.ts';
import { textsIn } from './show.ts';
import { tidy } from './typed.ts';
import type { Ctx, Result } from './types.ts';

const TRIES = 5, MOST = 14;

export async function change(film: string, wanted: Op[], why: string | undefined, ctx: Ctx): Promise<Result> {
  const reason = why?.trim().replace(/\s+/g, ' '), ops = wanted.map(tidy), before = await stateOf(readProject(ctx.root, film)); keepSamples(before.p, ops);
  const done = await write(film, ops, reason, ctx), after = await stateOf(readProject(ctx.root, film)), { languages } = after.p.script;
  // The log has the reason behind every line. Here one above all of them is enough. A line with a reason of its own keeps it.
  const { events } = done, once = reason && events.length > 1 ? ` – ${reason}` : '', list = events.slice(0, MOST).map(e => `- ${once && e.text.endsWith(once) ? e.text.slice(0, -once.length) : e.text}`), again = await toDo(before, after, done), old = new Set(before.problems.map(x => x.text)), hints = done.problems.filter(x => !old.has(x.text)).map(x => `- ${x.text}`);
  return answer(ctx, film, [
    events.length ? `${many(events.length, 'change')} in "${film}"${once}:` : 'Nothing has changed: the film has exactly these values already.', ...list, events.length > MOST && `- and ${events.length - MOST} more: npx studio show ${film} --part log`,
    done.left.length > 0 && `Left out: ${done.left.join(', ')}, because the film has only ${languages.join(' and ')}. If it should have more, name them all in the same call: {"do":"set","at":"languages","to":${JSON.stringify([...languages, ...done.left])}}`,
    ...(again.length ? ['', 'Because of that:', ...again.map(x => `- ${x}`)] : []), ...(hints.length ? ['', 'Still to do in the plan:', ...hints] : []),
    ...(events.length ? [lookAt(after.p, before.p, done, again)].flatMap(x => (x ? ['', x] : [])) : []),
  ], { data: done });
}

/** The mark of a sample goes only together with its words. Otherwise "none" everywhere would be enough, and the question of another product stands in the finished film. Whoever writes the same words once more has decided about them. A note may stay as it is: "sample data" can be true. */
function keepSamples({ script }: Project, ops: Op[]): void {
  const facts = new Set(ops.filter(op => op.do === 'set' && op.to !== SAMPLE).map(op => op.at)); let words: Set<string> | undefined;
  for (const list of ['lines', 'texts'] as const) for (const x of script[list]) {
    const at = `${list}/${x.id}`; if (x.fact !== SAMPLE || !facts.has(`${at}/fact`) || ('role' in x && x.role === 'note')) continue;
    const old = Object.entries(x.text).find(([lang, text]) => (words ??= patternWords()).has(text) && ![list, at, `${at}/text`, `${at}/text/${lang}`].some(path => facts.has(path)));
    if (old) throw new StudioError('sample', `${at} still says ${JSON.stringify(old[1])}, the words of the sample. Another fact alone does not make them right. Nothing was written.`, `Write your words in the same call: {"do":"set","at":"${at}/text/${old[0]}","to":"…"}. If this film needs exactly these, write them there once more`);
  }
}

// ---- writing

async function write(film: string, ops: Op[], why: string | undefined, ctx: Ctx): Promise<Applied & { left: Lang[] }> {
  for (let i = 1; ; i++) {
    const p = readProject(ctx.root, film), { fit, left } = fitting(p, ops), single = fit.flatMap((op, n) => (op ? expand(p, op, ops.slice(0, n)).map(x => ({ op: x, n })) : [])), whole = single.length !== ops.length || single.some(({ op, n }) => op !== ops[n]);
    try {
      return { ...await applyOps(ctx.root, film, single.map(x => x.op), { who: ctx.who, why, ...(whole ? { base: { script: print(p.script), edit: print(p.edit) } } : {}) }), left };
    } catch (e) {
      if (!(e instanceof StudioError)) throw e;
      if (e.code === 'changed' && whole && i < TRIES) continue;                     // somebody else was faster: compare the lists again with what is there now
      throw new StudioError(e.code, named(e.message, single, ops, p.script.lang), e.fix);
    }
  }
}

const SPOKEN = ['lines', 'texts', 'cues'], WORDS = ['text', 'say', 'speed', 'at'], isThing = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Every pattern and many a plan hold more languages than the film has. Nobody would see those words, so they go out before the store looks at the rest. `fit` has the changes in their old places, and null for one that is about nothing else. */
function fitting(p: Project, ops: Op[]): { fit: (Op | null)[]; left: Lang[] } {
  const has = [...p.script.languages, ...ops.flatMap(op => (op.do === 'set' && op.at === 'languages' && Array.isArray(op.to) ? op.to as Lang[] : []))], left: Lang[] = [];
  const strange = (name: string): boolean => /^[a-z]{2}(-[a-z\d]{2,8})?$/i.test(name) && !has.includes(name) && left.push(name) > 0;                                // "say" has three letters and is no language
  const words = (v: unknown): unknown => (isThing(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !strange(k))) : v), entry = (v: unknown): unknown => (isThing(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, WORDS.includes(k) ? words(x) : x])) : v);
  const fit = ops.map((op): Op | null => {
    const [list = '', id, field, lang] = op.at.split('/'), n = left.length; if (!SPOKEN.includes(list) || op.do === 'remove' || (op.do === 'set' && op.to === null)) return op;
    if (field && !WORDS.includes(field)) return op;
    const own: Op | null = op.do === 'add' ? { ...op, item: entry(op.item) as typeof op.item } : lang ? (strange(lang) ? null : op) : { ...op, to: field ? words(op.to) : id ? entry(op.to) : Array.isArray(op.to) ? op.to.map(entry) : op.to };
    return left.length > n ? own : op;
  });
  return fit.some(Boolean) ? { fit, left: [...new Set(left)] } : { fit: ops, left: [] };
}

const LISTS = ['scenes', 'lines', 'texts', 'cues', 'moves', 'starts', 'effects', 'holds', 'music/sections'];
const listIn = (p: Project, at: string): { id: string }[] => (at === 'music/sections' ? p.edit.music.sections : ((p.script as unknown as Record<string, { id: string }[]>)[at] ?? (p.edit as unknown as Record<string, { id: string }[]>)[at])!);

/** The store changes one entry at a time, so that everybody can read in the log what happened to it. A whole list becomes the few changes that lead to it. */
function expand(p: Project, op: Op, earlier: Op[]): Op[] {
  // A movement and a sound begin at a word or at a second, never at both, so the new one takes the place of the old one.
  const [, list, id, field] = op.do === 'set' && op.to !== null && /^(moves|effects)\/([^/]+)\/(cue|t)$/.exec(op.at) || [];
  if (list) { const now = listIn(p, list).find(x => x.id === id) as Partial<Move> | undefined, old = (field === 't' ? ['cue', 'off'] as const : ['t'] as const).filter(k => now?.[k] !== undefined); return [op, ...old.map((k): Op => ({ do: 'set', at: `${list}/${id}/${k}`, to: null }))]; }
  if (op?.do === 'add') { const list = LISTS.find(x => op.at === `${x}/${op.item.id}`); return [list ? { ...op, at: list } : op]; }      // the id stands in the entry, but many write it into the path as well
  if (op?.do !== 'set' || !LISTS.includes(op.at) || !Array.isArray(op.to)) return [op];
  const { at } = op, to = op.to as { id: string }[], ids = to.map(x => x?.id), wrong = ids.findIndex(id => typeof id !== 'string' || !id), twice = ids.find((id, i) => ids.indexOf(id) < i);
  if (wrong >= 0) throw new StudioError('invalid', `${at}: entry ${wrong + 1} of the new list has no "id". Nothing was written.`);
  if (twice !== undefined) throw new StudioError('invalid', `${at}: the new list has "${twice}" twice. Every id may appear once. Nothing was written.`);
  // What the same call has already done to this list.
  let now = listIn(p, at).map(x => x.id);
  for (const x of earlier) {
    if (x.do === 'set' && x.at === at && Array.isArray(x.to)) now = (x.to as { id: string }[]).map(y => y.id);
    if (x.do === 'remove' && x.at.startsWith(`${at}/`)) now = now.filter(id => x.at !== `${at}/${id}`);
    if (x.do === 'add' && x.at === at) { const i = x.before === undefined ? -1 : now.indexOf(x.before); now.splice(i < 0 ? now.length : i, 0, String(x.item.id)); }
  }
  const stay = staying(ids.filter(id => now.includes(id)), now);
  return [
    ...now.filter(id => !stay.has(id)).map((id): Op => ({ do: 'remove', at: `${at}/${id}` })),
    ...to.map((item, i): Op => { const next = ids.slice(i).find(id => stay.has(id)); return stay.has(item.id) ? { do: 'set', at: `${at}/${item.id}`, to: item } : { do: 'add', at, item, ...(next === undefined ? {} : { before: next }) }; }),
  ];
}

/** The entries that can stay where they are: the longest row of them that has the right order already. */
function staying(wanted: string[], now: string[]): Set<string> {
  const at = wanted.map(id => now.indexOf(id)), length = at.map(() => 1), before = at.map(() => -1), stay = new Set<string>();
  at.forEach((v, i) => { for (let j = 0; j < i; j++) if (at[j]! < v && length[j]! >= length[i]!) { length[i] = length[j]! + 1; before[i] = j; } });
  for (let i = length.indexOf(Math.max(0, ...length)); i >= 0; i = before[i]!) stay.add(wanted[i]!);
  return stay;
}

/** The store counts the single changes and names only the list of a new entry. People know the changes they have sent, and the id. */
function named(message: string, single: { op: Op; n: number }[], ops: Op[], lang: Lang): string {
  const m = /^Change (\d+) of \d+, (.*)$/s.exec(message), i = m ? Number(m[1]) - 1 : 0, { op, n } = single[i] ?? { op: undefined, n: 0 };
  let text = m ? m[2]! : message;
  if (op?.do === 'add' && typeof op.item?.id === 'string' && text.startsWith(op.at) && !text.includes(`there is no ${JSON.stringify(op.before)}`)) text = `${op.at}/${op.item.id}${text.slice(op.at.length)}`;
  const [, strange, possible] = /there is no "([^"]+)" here\. Possible are (.+?)\.(?:\s|$)/.exec(text) ?? []; if (possible) text += meant(strange!, possible.split(', '));
  if (op && !op.at.includes('/') && op.at.includes('.')) text += ' A path is written with "/", for example moves/s01.screen/tall/x.';
  if (op?.do === 'set' && typeof op.to === 'string' && /\/(text|say|at)$/.test(op.at) && text.includes('does not fit here')) text += ` With its language it fits: ${op.at}/${lang}.`;
  return m && ops.length > 1 ? `Change ${n + 1} of ${ops.length}, ${text}` : text;
}

// ---- what follows from it

interface Seen { p: Project; rows: Item[]; problems: Problem[]; voice: Problem[]; drafts: { format: Format; lang: Lang; fits: boolean }[] }
async function stateOf(p: Project): Promise<Seen> {
  const all = problems(p, { voice: true }), voice = all.filter(x => x.code === 'line-missing' || x.code === 'line-changed' || x.code === 'line-too-long' || x.code === 'line-overlap'), files = existsSync(`${p.dir}/out`) ? (await import('../render/export.ts')).drafts(p) : [];
  const drafts: Seen['drafts'] = [];
  for (const { format, lang, made } of files) if (p.script.languages.includes(lang)) drafts.push({ format, lang, fits: made === await sourcePrint(p, lang, format) });
  return { p, rows: await states(p), problems: all.filter(x => !voice.includes(x)), voice, drafts };
}

/** The scenes whose picture may look different now, or 'all'. */
function touched(p: Project, old: Project, { events }: Applied): Set<string> | 'all' {
  const out = new Set<string>(), used = textsIn(p), lineScene = (id = '') => [...p.script.lines, ...old.script.lines].find(l => l.id === id)?.scene;
  for (const e of events) {
    const [list, id = '', field] = e.do.replace(/^\w+ /, '').split('/') as [string, string?, string?];
    if (list === 'colors') return 'all';
    if (list === 'moves') out.add(id.split('.')[0]!);
    if (list === 'texts') for (const s of used.get(id) ?? []) out.add(s);
    if (list === 'scenes' && field !== 'name') out.add(id);
    if (list === 'lines' || list === 'starts') { const s = lineScene(id); if (s) out.add(s); }
    if (list === 'cues') { const s = lineScene(Object.values(p.script.cues.find(c => c.id === id)?.at ?? {})[0]?.split(':')[0]); if (s) out.add(s); }
  }
  return out;
}

async function toDo(a: Seen, b: Seen, done: Applied): Promise<string[]> {
  const { p } = b, { film } = p, several = p.script.languages.length > 1, out: string[] = [], key = (x: Problem) => `${x.code} ${x.where} ${x.text}`, had = new Set(a.voice.map(key)), fresh = b.voice.filter(x => !had.has(key(x)));
  for (const lang of p.script.languages) {
    // One new line to record is the moment to name all of them.
    const ids = (code: string, from = b.voice) => [...new Set(from.filter(x => x.code === code && x.text.includes(`"${lang}"`)).map(x => x.where))], none = ids('line-missing'), old = ids('line-changed'), command = `npx studio voice ${film}${several ? ` --lang ${lang}` : ''}`;
    if (!ids('line-missing', fresh).length && !ids('line-changed', fresh).length) continue;
    const missing = none.length === p.script.lines.length ? 'No line is recorded yet' : none.length ? `${none.join(', ')} ${none.length > 1 ? 'are' : 'is'} not recorded yet` : '';
    out.push(`${missing}${missing && old.length ? ', and the' : old.length ? 'The' : ''}${old.length ? ` voice still says ${old.join(', ')} as before` : ''}${missing ? '' : ', record it again'}: ${command}`);
  }
  out.push(...fresh.filter(x => x.code === 'line-too-long' || x.code === 'line-overlap').map(x => x.text));

  const scenes = touched(p, a.p, done), drawn = p.script.scenes.map(s => s.id).filter(id => (scenes === 'all' || scenes.has(id)) && b.rows.some(r => r.what === 'still' && r.seen && r.item.startsWith(`${id}.`)));
  if (drawn.length) out.push(`The still${drawn.length > 1 ? 's' : ''} of ${drawn.join(', ')} ${drawn.length > 1 ? 'are' : 'is'} from before this change: npx studio stills ${film}${drawn.length === 1 ? ` --scene ${drawn[0]}` : ''}`);

  const lost = a.rows.filter(x => x.state === 'ok' && b.rows.some(y => y.what === x.what && y.item === x.item && y.state !== 'ok'));
  if (lost.length) out.push(`No longer approved, the person has to look at it again: ${lost.map(x => nameOf(p, x.what, x.item)).join(', ')}`);
  const late = b.drafts.filter(d => !d.fits && a.drafts.some(x => x.format === d.format && x.lang === d.lang && x.fits));
  const only = late.length === 1 ? ` --format ${late[0]!.format}` : '';
  if (late.length) out.push(`The draft (${late.map(d => `${d.format}, ${d.lang}`).join(' and ')}) shows the film from before. When you are done with all changes: npx studio check ${film}${only}, and when nothing is red npx studio export ${film}${only}`);
  return out;
}

/** The command that shows exactly this change. How a line is spoken can only be heard, so it is recorded, and `said` may name that already. */
function lookAt(p: Project, old: Project, done: Applied, said: string[]): string | null {
  const spoken = done.events.map(e => /^set lines\/([^/]+)\/(?:say|speed|text)\//.exec(e.do)?.[1]);
  if (spoken.every(Boolean)) return said.some(x => x.includes('npx studio voice')) ? null : `Record it with the new words: npx studio voice ${p.film} --line ${[...new Set(spoken)].join(',')}`;
  const paths = done.events.map(e => e.do.replace(/^\w+ /, '')), scenes = touched(p, old, done), there = (scenes === 'all' ? p.script.scenes.map(s => s.id) : [...scenes]).filter(id => p.scenes[id] && p.script.scenes.some(s => s.id === id)), look = `npx studio look ${p.film}`;
  const heard = paths.some(x => /^(effects|music|volume)\b/.test(x)), sound = `npx studio sound ${p.film}`, wide = paths.every(x => /\/wide(\/|$)/.test(x)) ? ' --format wide' : '';
  if (!there.length) return heard ? `What this does to the sound: ${sound}` : `See the whole plan: npx studio show ${p.film}`;
  const only = there.length === 1 ? there[0]! : null, ids = [...new Set(paths.filter(x => x.startsWith('moves/')).map(x => x.split('/')[1]!))];
  let where = only ? ` --scene ${only} --sheet` : '';
  if (only && ids.length === 1 && paths.every(x => x.startsWith('moves/'))) {
    const film = filmFor(p, p.script.lang), m = film.moves[ids[0]!], scene = film.scenes.find(s => s.id === only)!;
    if (m) where = ` --at ${+Math.min(Math.max(m.at, scene.from) + 0.5, m.end - 0.05, scene.to - 0.05).toFixed(2)}`;                                             // settled, and still there
  }
  return `Look at it: ${look}${where}${wide}${heard ? `. And what this does to the sound: ${sound}` : ''}`;
}

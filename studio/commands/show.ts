// What `show` says about one film. An assistant reads it first and most often: short, scene by scene, and every name in it is a path for op.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Film, Lang, Place, Problem, Timed } from '../engine/types.ts';
import type { StudioEvent } from '../project/events.ts';
import { listed, type Item } from '../project/approve.ts';
import { samplesIn } from '../project/new.ts';
import { filesOf } from '../project/print.ts';
import { readAssets, type Project } from '../project/read.ts';
import { free, PLACES } from '../checks/places.ts';
import { many } from './answer.ts';

export const PARTS = ['plan', 'moves', 'sound', 'texts', 'approvals', 'problems', 'notes', 'log'] as const;
export type Part = (typeof PARTS)[number];
/** Everything `show` knows about a film. `film` is missing while the plan has a mistake, then there are no seconds. `over`: nobody with fresh eyes looks at it again by itself. */
export interface View { p: Project; lang: Lang; film: Film | null; rows: Item[]; problems: Problem[]; notes: StudioEvent[]; log: StudioEvent[]; over: string | null }

const LONGEST = 24_000;                                                             // characters. Longer answers are cut by the assistants
const n = (v: number): string => String(+v.toFixed(3)), sec = (t: number): string => String(+t.toFixed(2));
const quote = (t = ''): string => `"${t.replace(/\n/g, '\\n')}"`;
const timed = (x: Timed): string => (x.cue === undefined ? `t ${n(x.t ?? 0)}` : `cue ${x.cue}${x.off ? ` off ${n(x.off)}` : ''}`);
/** Size 1, angle 0 and opacity 1 go without saying. */
const place = (v: Place, all = false): string => [`x ${n(v.x)} y ${n(v.y)}`, (all || v.s !== 1) && `s ${n(v.s)}`, (all || v.r !== 0) && `r ${n(v.r)}`, (all || v.o !== 1) && `o ${n(v.o)}`].filter(Boolean).join(' ');
const sceneOf = (id: string): string => id.split('.')[0]!;
const time = (at: string): string => { const d = new Date(at), two = (v: number) => String(v).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const perLang = <T>(p: Project, v: Record<Lang, T> | undefined, as: (x: T) => string): string => (v === undefined ? '' : p.script.languages.length > 1 ? p.script.languages.filter(l => v[l] !== undefined).map(l => `${l} ${as(v[l]!)}`).join(', ') : as(Object.values(v)[0]!));

/** Scenes, the page and the list of photos name a thing in quotes. */
const literal = (id: string): string => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), names = (code: string, id: string): boolean => new RegExp(`(['"\`])(asset:)?${literal(id)}\\1`).test(code);
/** Whether a scene draws this photo. Four parts of the kit take its name first. If a scene hands them a variable, the name stands in a list or a call of the scene itself. There the same word can still be a text, an icon or a cue, which other parts of the kit take first, or a mode, which is only compared. */
export function draws(scene: string, id: string): boolean {
  const code = scene.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), others = /\bk\.(?!(?:put|crop|rows|frame|pick)\()\w+\(\s*(['"`]).*?\1|[=!]==?\s*(['"`]).*?\2/g;
  return new RegExp(`\\b(?:put|crop|rows|frame)\\(\\s*(['"\`])${literal(id)}\\1`).test(code) || (/\b(?:put|crop|rows|frame)\(\s*[^'"`\s]/.test(code) && names(code.replace(others, ''), id));
}
/** Which scene draws which text. */
export function textsIn(p: Project): Map<string, string[]> {
  const read = (id: string) => readFileSync(p.scenes[id]!, 'utf8'), code = Object.keys(p.scenes).filter(id => id !== 'shared').map(id => ({ id, code: read(id) + (p.scenes.shared && /\bk\.shared\b/.test(read(id)) ? read('shared') : '') }));
  return new Map(p.script.texts.map(t => [t.id, code.filter(c => names(c.code, t.id)).map(c => c.id)]));
}

/** Pictures that still lie in assets/ although nothing needs them, first of all the placeholder of a new film. */
export function unusedPhotos(p: Project): string[] {
  const dir = join(p.dir, 'assets'), code = [...Object.values(p.scenes), join(p.dir, 'page.json'), join(dir, 'shots.json')].filter(f => existsSync(f)).map(f => readFileSync(f, 'utf8')).join('\n');
  const kept = new Set(readAssets(p.dir).filter(a => names(code, a.id)).flatMap(a => filesOf(a.file, a.frames)));
  const files = readdirSync(dir, { recursive: true }).map(f => String(f).replaceAll('\\', '/')).filter(f => /^(?!.*(^|\/)\.).*\.(png|jpe?g|webp|gif|avif|svg)$/i.test(f) && !kept.has(f)).sort(), one = files.length === 1;
  return files.length ? [`Not used any more: ${listed(files.length > 5 ? [...files.slice(0, 4), `${files.length - 4} more`] : files)}. ${one ? 'It is' : 'They are'} in no scene, not on the page and not in shots.json. To take ${one ? 'it' : 'one'} out, delete ${one ? 'the' : 'its'} file in projects/${p.film}/assets/ and its entry in assets.json there.`] : [];
}

function noteText({ p, notes }: View): string[] {
  if (!notes.length) return [];
  return [`${notes.length} OPEN NOTE${notes.length > 1 ? 'S' : ''} of the person. Do what ${notes.length > 1 ? 'they ask, then answer each one' : 'it asks, then answer it'}:`,
    ...notes.flatMap(e => [`Note ${e.n}, ${time(e.at)}: ${e.text}`, `  Answer it with: npx studio note ${p.film} ${e.n} "What you have changed"`])];
}

function head({ p, lang }: View): string[] {
  const areas = Object.entries(p.brief.places).filter(([, id]) => Object.hasOwn(PLACES, id)).map(([f, id]) => `${f} ${free(id, p.brand.rules.safe).map(([l, t, r, b]) => `x ${l} to ${r}, y ${t} to ${b}`).join(' or ')}`);
  const { script } = p, places = Object.entries(p.brief.places).map(([f, id]) => `${f} for ${id}`), others = script.languages.filter(l => l !== lang), first = p.edit.moves[0]?.id ?? 's01.screen', line = script.lines[0]?.id ?? 'l1', text = script.texts[0]?.id ?? 'title';
  return [
    `${script.title}: ${n(script.duration)} s, ${n(script.bpm)} bpm (a beat every ${n(60 / script.bpm)} s), product visible by ${n(script.productBy)} s, ${places.join(', ') || 'tall and wide'}, language ${lang}${others.length ? ` (${others.map(l => `--lang ${l}`).join(', ')} shows the other${others.length > 1 ? 's' : ''})` : ''}`,
    ...(areas.length ? [`Texts and everything important stay in the free part of the picture, the rest is covered there (check 8): ${areas.join(' | ')}`] : []),
    `Files in projects/${p.film}/. By hand: brief.md, facts.md, scenes/*.js, assets/shots.json, own pictures in assets/. Everything below only with op, and every name is a path for it: moves/${first}/tall/x, lines/${line}/text/${lang}, texts/${text}/text/${lang}, starts/${line}/t.`,
    'Seconds count from the start of the film. The values t, until, still, starts and holds count from the start of their scene, off from its cue, as in the file. Left out: s 1, r 0, o 1.',
  ];
}

/** One scene: what is said, written, moved and heard in it. */
function scenes(v: View, short: boolean): string[] {
  const { p, lang, film } = v, { script, edit } = p, used = textsIn(p), known = new Set(script.scenes.map(s => s.id));
  const line = (id: string): string => {
    const l = script.lines.find(x => x.id === id)!, f = film?.lines.find(x => x.id === id), start = edit.starts.find(x => x.id === id);
    const about = [l.fact, start ? `starts ${n(start.t)}` : 'no start yet', l.speed?.[lang] !== undefined && `speed ${n(l.speed[lang]!)}`, l.say?.[lang] && `say ${quote(l.say[lang])}`].filter(Boolean).join(', ');
    return `lines/${id} ${about}: ${f ? `${f.words.map(w => `${sec(w.a)} ${w.text}`).join(' ')} (${f.guess ? 'estimated, ' : ''}ends ${sec(f.at + f.dur)})` : quote(l.text[lang])}`;
  };
  const cue = (c: (typeof script.cues)[number]): string => `${c.id} ${c.at[lang] ?? 'nothing'}${film?.cues[c.id] === undefined ? '' : ` ${sec(film.cues[c.id]!)}`}`;
  const text = (t: (typeof script.texts)[number]): string => `${t.id} ${t.role} ${t.fact} ${quote(t.text[lang])}`;
  const move = (m: (typeof edit.moves)[number]): string => {
    const at = film?.moves[m.id]?.at;
    return short ? `${m.id}${at === undefined ? '' : ` ${sec(at)}`}` : `moves/${m.id} ${quote(m.name)}${at === undefined ? '' : ` at ${sec(at)}`}, ${timed(m)}, ${m.preset}${m.until === undefined ? '' : `, until ${n(m.until)}`} | tall ${place(m.tall)} | wide ${place(m.wide)}`;
  };
  const effect = (e: (typeof edit.effects)[number]): string => { const first = film?.effects.find(x => x.id.split('#')[0] === e.id); return `${e.id} ${e.kind} ${first ? sec(first.at) : timed(e)}${e.every ? ` (${e.count ?? 1} times)` : ''}`; };
  const list = (name: string, rows: string[]): string[] => (rows.length ? [`  ${name}: ${rows.join(' | ')}`] : []), lineOf = (c: { at: Record<Lang, string> }): string => (c.at[lang] ?? '').split(':')[0]!;

  const block = (id: string, title: string): string[] => {
    const lines = script.lines.filter(l => l.scene === id), moves = edit.moves.filter(m => sceneOf(m.id) === id).map(move), music = edit.music.sections.find(x => x.id === id), own = (x: { id: string }) => sceneOf(x.id) === id;
    return [title, ...lines.map(l => `  ${line(l.id)}`), ...list('cues', script.cues.filter(c => lines.some(l => l.id === lineOf(c))).map(cue)), ...list('texts', script.texts.filter(t => used.get(t.id)?.[0] === id).map(text)), ...(short ? list('moves', moves) : moves.map(m => `  ${m}`)),
      ...list('effects', edit.effects.filter(own).map(effect)), ...(music ? [`  music/sections: ${music.layers.join(' + ') || 'silence'}, cut ${n(music.cut)}`] : []), ...edit.holds.filter(own).map(h => `  holds/${h.id}: reading time ${n(h.from)} to ${n(h.to)}, ${quote(h.why)}`)];
  };
  const lost = script.texts.filter(t => !used.get(t.id)?.length), late = script.cues.filter(c => !script.lines.some(l => l.id === lineOf(c) && known.has(l.scene))), strange = [...edit.moves, ...edit.effects].filter(x => !known.has(sceneOf(x.id)));
  return [
    ...script.scenes.flatMap(s => block(s.id, `scenes/${s.id} ${quote(s.name)} ${n(s.from)} to ${n(s.to)}, still ${n(s.still)}${p.scenes[s.id] ? '' : ` (scenes/${s.id}.js is not written yet)`}`)),
    ...list('texts that no scene draws yet', lost.map(text)), ...list('cues without a line', late.map(cue)), ...list('without a scene', strange.map(x => x.id)),
  ];
}

const UNSPOKEN = { 'line-missing': 'recorded yet', 'line-changed': 'recorded with the present words' } as const;
export const isUnspoken = (x: Problem): boolean => x.code in UNSPOKEN;
/** Missing recordings are one line, because it takes one command. */
const unspokenText = (p: Project, problems: Problem[]): string[] => Object.entries(UNSPOKEN).flatMap(([code, what]) => {
  const ids = [...new Set(problems.filter(x => x.code === code).map(x => x.where))], [who, whose] = ids.length === p.script.lines.length ? ['No line is', 'the'] : [`${ids.join(', ')} ${ids.length > 1 ? 'are' : 'is'} not`, ids.length > 1 ? 'their' : 'its'];
  return ids.length ? [`${who} ${what}, so the seconds of ${whose} words are only estimated: npx studio voice ${p.film}`] : [];
});

/** A problem that does not stop anybody yet. A scene without its file is no fault, it is the next thing to write. */
const hintText = (x: Problem): string => (x.code === 'scene-no-file' ? `${x.text} It is written by hand, .claude/skills/make-film/scenes.md shows how.` : `(only a hint) ${x.text}`);

/** What is wrong: first what stops the film, then what is not recorded yet, then the hints. The words of a pattern are one line, because it takes one call. */
export function problemText({ p, problems }: Pick<View, 'p' | 'problems'>, all = false): string[] {
  const samples = samplesIn(p), rest = problems.filter(x => (all || !isUnspoken(x)) && !(x.code === 'fact-unknown' && samples.some(s => s.endsWith(`/${x.where}`)))), most = all ? Infinity : 8, list = [...(samples.length ? [`Still the words of the sample, so nobody can approve or export the film: ${samples.join(', ')}`] : []), ...rest.filter(x => x.level !== 'warn').map(x => x.text), ...(all ? [] : unspokenText(p, problems)), ...rest.filter(x => x.level === 'warn').map(hintText)];
  return [...list.slice(0, most), ...(list.length > most ? [`and ${list.length - most} more: npx studio show ${p.film} --part problems`] : [])];
}

const KINDS = { plan: ['the plan'], fact: ['fact', 'facts'], still: ['still', 'stills'], film: ['film', 'films'], page: ['the page'] } as const;
/** "ok: the plan, 6 facts | open: 10 stills, 2 films (tall de, wide de), the page" */
function approvalLine({ rows }: View): string {
  const group = (state: Item['state']): string => (Object.keys(KINDS) as Item['what'][]).flatMap(what => {
    const all = rows.filter(r => r.what === what), some = all.filter(r => r.state === state), [one, more] = KINDS[what];
    return !some.length ? [] : more === undefined ? [one] : [`${some.length === all.length ? (all.length > 1 ? `all ${all.length} ${more}` : `1 ${one}`) : `${some.length} of ${all.length} ${more}`}${some.length < 5 && what !== 'fact' ? ` (${some.map(r => r.item).join(', ')})` : ''}`];
  }).join(', ');
  return ([['ok', 'ok'], ['stale', 'changed since the approval'], ['open', 'open']] as const).flatMap(([state, name]) => (group(state) ? [`${name}: ${group(state)}`] : [])).join(' | ');
}

/** Nobody can see from a file who has changed it, so its line says only that it was outside of the studio. Older logs put the name of the person before it. */
const by = (e: StudioEvent): string => (e.who === 'unknown' || e.do.startsWith('file ') ? '' : `${e.who === 'you' ? 'the person' : e.who}: `);
/** An answer of a reviewer has one line for each fault. The short list shows only the first. */
const change = (e: StudioEvent, all = false): string => `${time(e.at)} ${by(e)}${all ? e.text.replace(/\n/g, '\n    ') : e.text.split('\n')[0]!}`;
const title = (name: string, rows: string[], none?: string): string[] => (rows.length || none ? ['', name, ...(rows.length ? rows : [none!])] : []);

export function filmText(v: View): string {
  const { p } = v, { edit } = p, notes = noteText(v), facts = p.facts.map(f => f.id);
  const rest = [
    `colors: ${Object.entries(edit.colors).map(([role, c]) => `${role} ${c}`).join(', ')}`,
    `volume: ${Object.entries(edit.volume).map(([k, x]) => `${k} ${n(x)}`).join(', ')} | facts in facts.md: ${facts.join(', ') || 'none yet'}`,
    ...title('PROBLEMS', problemText(v), 'none'), ...title('APPROVALS, only the person gives them', [approvalLine(v), v.over ?? ''].filter(Boolean)), ...title('LAST CHANGES', v.log.slice(-4).map(e => change(e))),
  ];
  const put = (short: boolean): string => [...notes, ...(notes.length ? [''] : []), ...head(v), '', ...scenes(v, short), ...rest].join('\n'), whole = put(false);
  return whole.length <= LONGEST ? whole : `${put(true)}\n\nThis film is long, so the movements stand here only with their second. All values: npx studio show ${p.film} --part moves`;
}

/** One part alone, with every value and every language. */
export function partText(v: View, part: Part): string {
  const { p, film } = v, { script, edit } = p, used = textsIn(p), at = (id: string): string => (film?.moves[id] ? ` at ${sec(film.moves[id]!.at)}` : ''), q = (x: string) => quote(x), rows = (list: string[], none: string) => (list.length ? list : [none]);
  const parts: Record<Part, () => string[]> = {
    plan: () => [
      ...head(v), '', ...script.scenes.map(s => `scenes/${s.id} ${quote(s.name)} ${n(s.from)} to ${n(s.to)}, still ${n(s.still)}`), '',
      ...script.lines.map(l => { const start = edit.starts.find(x => x.id === l.id); return `lines/${l.id} ${l.scene}, ${l.fact}, starts ${start ? n(start.t) : 'nowhere yet'}: ${perLang(p, l.text, q)}${l.say ? ` | say ${perLang(p, l.say, q)}` : ''}${l.speed ? ` | speed ${perLang(p, l.speed, n)}` : ''}`; }), '',
      ...script.cues.map(c => `cues/${c.id} ${perLang(p, c.at, String)}${film?.cues[c.id] === undefined ? '' : ` at ${sec(film.cues[c.id]!)}`}`), '',
      ...rows(p.facts.map(f => `${f.id}: ${f.text} | source: ${f.source}`), 'facts.md has no facts yet. One line for each: - F1: what is claimed | source: where it comes from'), ...(p.brief.body ? ['', 'brief.md', p.brief.body] : []),
    ],
    texts: () => rows(script.texts.map(t => `texts/${t.id} ${t.role}, ${t.fact}, ${used.get(t.id)!.join(' and ') || 'in no scene yet'}: ${perLang(p, t.text, q)}`), 'There are no texts yet. A text comes in with: npx studio op, see npx studio help op'),
    moves: () => rows(edit.moves.map(m => `moves/${m.id} ${quote(m.name)}${at(m.id)}, ${timed(m)}, ${m.preset}${m.until === undefined ? '' : `, until ${n(m.until)}`} | tall ${place(m.tall, true)} | wide ${place(m.wide, true)}`), 'There are no movements yet. A movement comes in with: npx studio op, see npx studio help op'),
    sound: () => [
      `volume: ${Object.entries(edit.volume).map(([k, x]) => `${k} ${n(x)}`).join(', ')}`, `music/chords: ${edit.music.chords.map(c => `[${c.join(', ')}]`).join(' ')}, as MIDI notes, one chord for each bar`, ...edit.music.sections.map(x => `music/sections/${x.id} ${x.layers.join(' + ') || 'silence'}, cut ${n(x.cut)} Hz`), '',
      ...rows(edit.effects.map(e => `effects/${e.id} ${e.kind}${film ? ` at ${film.effects.filter(x => x.id.split('#')[0] === e.id).slice(0, 3).map(x => sec(x.at)).join(', ')}${(e.count ?? 1) > 3 ? ' …' : ''}` : ''}, ${timed(e)}${(['gain', 'pan', 'note', 'every', 'count'] as const).filter(k => e[k] !== undefined).map(k => `, ${k} ${n(e[k]!)}`).join('')}`), 'There are no effects yet.'),
    ],
    approvals: () => ['Only the person gives them, in the studio and with the PIN.', ...v.rows.map(r => `${r.what === 'plan' || r.what === 'page' ? '' : `${r.what} `}${r.item}: ${r.state === 'stale' ? 'changed since' : r.state}${r.why ? `. ${r.why}` : ''}`), ...(v.over ? [v.over] : [])],
    problems: () => rows(problemText(v, true), 'There are no problems: the film keeps all rules that can be checked without drawing it. The ten checks: npx studio check'),
    notes: () => rows(noteText(v), 'There is no open note of the person. They write one in the studio, and then it stands here and on top of show.'),
    log: () => {
      const list: string[] = []; let size = 0;                                      // the answers of a reviewer are long, so the old end is left out before the assistant cuts off the new one
      for (const e of v.log.slice(-40).reverse()) { const row = `${e.n} ${change(e, true)}`; size += row.length; if (list.length && size > LONGEST) break; list.unshift(row); }
      return [`The last ${many(list.length, 'change')} of ${v.log.length}, the newest at the end`, ...list];
    },
  };
  return [`${script.title}, ${part}`, '', ...parts[part]()].join('\n').replace(/\n{3,}/g, '\n\n');
}

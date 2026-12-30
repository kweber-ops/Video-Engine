// Pictures of the film to look at: one second, a part of it at full size, or many seconds on one sheet.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseSync } from 'vite';
import { gather, type Item } from '../checks/finding.ts';
import { framed } from '../checks/frames.ts';
import { faults } from '../checks/hints.ts';
import { hops } from '../checks/layout.ts';
import { titled } from '../checks/pace.ts';
import { resting } from '../checks/words.ts';
import type { Seen } from '../engine/seen.ts';
import { FPS, SIZE, type Film, type Format, type Lang, type Mode } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import { print } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { withStage } from './browser.ts';
import { framesOf, type Draft } from './export.ts';
import { grid, layout, pack, type Area, type Grid, type Kind, type Sheet } from './sheet.ts';

export interface LookOptions {
  at?: (number | [number, number])[]; scene?: string;        // seconds from the start of the film, two of them are a span. A scene alone shows its still
  sheet?: boolean; cuts?: boolean;                           // many seconds on one sheet, as with every span, or the two pictures at every change of scene. Without any wish: a sheet of the whole film
  zoom?: Area;                                               // only this part, pixel by pixel. Measured in the full picture
  format: Format; lang: Lang; mode?: Mode;
  draft?: Draft;                                             // the pictures that stand in this MP4, instead of drawing them
}
type FilmScene = Film['scenes'][number];
interface Moment { t: number; scene: FilmScene; word: string; starts: string[] }
interface Job { series: string; name: string; caption: string; sheet: Sheet; pictures: Buffer[]; seen: Seen[]; list: Moment[] }   // one file. Files of one series replace each other

const num = (t: number): string => t.toFixed(2);
const NEAR = 0.005;                                          // so much is lost when a second is written with two digits. Whoever asks for the second under a picture has to get this picture

/** `red`: what can be seen there and makes a check red. `hints`: what is not wrong, but wants a second look. `left`: where the scenes in it draw a line that the page leaves out. */
export async function look(p: Project, o: LookOptions): Promise<{ path: string; caption: string; red?: (Item & { check: number })[]; hints?: Item[]; left?: string[] }[]> {
  const now = filmFor(p, o.lang), film = o.draft ? { ...now, duration: o.draft.seconds } : now, shown = secondsOf(film, o).map(t => momentAt(film, t)), part = o.zoom && partOf(o.zoom, o.format);       // the plan may be longer or shorter by now
  const kind = kindOf(o), g = kind && grid(kind, o.format, part && [part[2], part[3]]);

  const used = new Set(['shared', ...shown.map(m => m.scene.id)]), scenes = Object.fromEntries(Object.entries(p.scenes).filter(([id]) => used.has(id)));   // so that one broken scene does not hide the others
  const pictures: Buffer[] = [], seen: Seen[] = [], more: Seen[] = [];
  if (o.draft) pictures.push(...await framesOf(o.draft.file, shown.map(m => Math.round(m.t * FPS)), g && !part ? g.w : undefined));
  else await withStage({ ...p, scenes }, { lang: o.lang, format: o.format, mode: o.mode ?? 'film', ...(g && !part ? { width: g.w } : {}) }, async ([s]) => {
    for (const m of shown) { pictures.push(await s!.png(m.t)); seen.push(await s!.see(m.t)); }
    for (const t of between(film, o, shown)) more.push(await s!.see(t));
  });

  const form = [o.format, o.draft && 'draft', o.mode === 'page' && 'page', o.lang !== p.script.lang && o.lang].filter(Boolean).join('-'), cutout = part ? `-x${part[0]}y${part[1]}w${part[2]}h${part[3]}` : '';
  const caption = (scene: FilmScene | null, when: string, list: Moment[], ...more: (string | false)[]) => {
    const what = [p.film, scene && `${scene.id} "${scene.name}"`, o.format, o.mode === 'page' && 'as part of the page', o.lang, when, part && `only the part x ${part[0]}, y ${part[1]}, ${part[2]} x ${part[3]}`, o.draft && `out of ${basename(o.draft.file)}`];
    return [what.filter(Boolean).join(', '), ...more, ...(o.draft ? [] : notes(p, film, list))].filter(Boolean).join('; ');
  };

  const single = (m: Moment, i: number): Job => {
    const { w, h } = SIZE[o.format], from = part ?? [0, 0, w, h], at: Area = [0, 0, from[2], from[3]], name = `${m.scene.id}-${form}-${num(m.t)}s${cutout}`;
    return { series: name, name, caption: caption(m.scene, `${num(m.t)} s`, [m], m.word && `spoken: "${m.word}"`, startsOf(m)), sheet: { w: at[2], h: at[3], places: [{ at, from }], texts: [] }, pictures: [pictures[i]!], seen: [seen[i]!], list: [m] };
  };
  const sheet = (kind: Kind, g: Grid, i: number, all: number): Job => {
    const size = g.cols * g.rows, list = shown.slice(i * size, (i + 1) * size), scene = o.scene === undefined ? null : sceneOf(film, o.scene), chosen = kind === 'sheet' && o.at?.length ? shown.map(m => `${num(m.t)}s`) : [];
    const span = (chosen.length > 6 ? [chosen[0], chosen.at(-1), chosen.length, print(chosen).slice(0, 6)] : chosen).map(x => `-${x}`).join('');       // two choices of seconds never share a file
    const a = shown[0]!.t, b = shown.at(-1)!.t, between = Math.round((b - a) * FPS) + 1, stretch = o.at?.length === 1 && between > 1 && `${shown.length < between ? `${shown.length} of the` : 'all'} ${between} pictures from ${num(a)} to ${num(b)}`;
    const series = `${scene?.id ?? 'film'}-${form}-${kind}${span}${cutout}`, times = list.map(m => num(m.t)), when = kind === 'cuts' ? 'changes of scene: left the last picture before, right the first one after' : `${stretch || (chosen.length ? times.join(', ') : `${times[0]} to ${times.at(-1)}`)} s`;
    const text = caption(scene, when + (all > 1 ? ` (${i + 1} of ${all})` : ''), list), page = layout(kind, g, text, list.map(m => ({ head: `${m.scene.id} · ${num(m.t)} s`, word: m.word && `"${m.word}"`, starts: startsOf(m) })));
    return { series, name: series + (all > 1 ? `-${i + 1}` : ''), caption: text, sheet: part ? { ...page, places: page.places.map(x => ({ ...x, from: part })) } : page, pictures: pictures.slice(i * size, (i + 1) * size), seen: seen.slice(i * size, (i + 1) * size), list };
  };
  const all = g ? Math.ceil(shown.length / (g.cols * g.rows)) : 0, jobs = kind && g ? Array.from({ length: all }, (_, i) => sheet(kind, g, i, all)) : shown.map(single);
  const files = save(join(p.dir, 'out', 'look'), jobs, await pack(jobs, p.brand));
  return files.map((file, i) => {
    const { seen, list } = jobs[i]!, left = o.mode === 'page' ? [...new Set(['shared', ...list.map(m => m.scene.id)])].flatMap(id => { const at = p.scenes[id] ? pointers(p.scenes[id]) : []; return at.length ? [`scenes/${id}.js (line ${at.join(', ')})`] : []; }) : [], f = { ...file, ...(left.length ? { left } : {}) };
    if (o.draft) return f;
    if (o.cuts) { const pairs = seen.flatMap((b, i): [Seen, Seen][] => (i % 2 ? [[seen[i - 1]!, b]] : [])), jump = gather(hops(film, [...more, ...seen], o.format, pairs).items).map(x => ({ ...x, check: 2 })); return jump.length ? { ...f, red: jump } : f; }          // for every other rule there is too much moving
    const all = more.length ? titled(film, resting(more, o.format)) : seen, x = faults(film, all, o.format, p.brief.places[o.format]), red = gather([...framed(film, all, o.format), ...x.items], Infinity).map(x => ({ ...x, check: 8 })), hints = gather(x.hints, Infinity);
    return { ...f, ...(red.length ? { red } : {}), ...(hints.length ? { hints } : {}) };
  });
}

/** Writes the files and removes what an earlier run left of the same series: more sheets, or another file type. Nobody should look at those by mistake. */
function save(dir: string, jobs: Job[], files: { data: Buffer; ext: string }[]): { path: string; caption: string }[] {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (jobs.some(j => f.startsWith(j.series) && /^(-\d+)?\.(png|jpg)$/.test(f.slice(j.series.length)))) rmSync(join(dir, f), { force: true });
  return jobs.map((j, i) => { const path = join(dir, `${j.name}.${files[i]!.ext}`); writeFileSync(path, files[i]!.data); return { path, caption: j.caption }; });
}

/** Moments that no picture shows. For one scene these are all that the checks look at, so that both name the same. Beside a change of scene they tell how fast something was moving. */
function between(film: Film, o: LookOptions, shown: Moment[]): number[] {
  if (o.cuts) return shown.map((m, i) => m.t + (i % 2 ? 0.1 : -0.1));
  if (o.scene === undefined || !o.sheet || o.at?.length) return [];
  const { from, to } = sceneOf(film, o.scene), a = Math.ceil(from * 10 - 0.001); return Array.from({ length: Math.ceil(to * 10 - 0.001) - a }, (_, i) => (a + i) / 10);
}

/** The pictures in which a finger or a mouse presses something. It is there for 0.4 s, so pictures at regular seconds miss it. */
export const presses = (film: Film, most = 6): number[] => film.effects.filter(x => x.kind === 'clack').map(x => x.at + 0.15).filter(t => t < film.duration).slice(0, most);

const kindOf = (o: LookOptions): Kind | null => (o.cuts ? 'cuts' : o.sheet || o.at?.some(x => Array.isArray(x)) || (!o.at?.length && o.scene === undefined) ? 'sheet' : null);
const startsOf = (m: Moment): string => (m.starts.length ? `starts: ${m.starts.join(', ')}` : '');

/** The seconds that get shown. Each one is a picture of the finished film, so nobody judges a moment that no viewer sees. */
export function secondsOf(film: Film, o: LookOptions): number[] {
  const first = (t: number) => { let n = Math.max(0, Math.ceil(t * FPS) - 1); while (n / FPS < t) n++; return n; };          // the player shows a scene from the first picture at or after its start
  const scene = o.scene === undefined ? null : sceneOf(film, o.scene), index = scene ? film.scenes.indexOf(scene) : 0;
  const from = scene?.from ?? 0, to = scene ? film.scenes[index + 1]?.from ?? film.duration : film.duration, a = first(from), b = Math.max(a, first(to) - 1);
  const pictureAt = (t: number) => Math.min(b, Math.max(a, Math.floor((t + NEAR) * FPS))), g = grid('sheet', o.format), fit = g.cols * g.rows;
  const evenly = (x: number, y: number, n: number) => [...new Set(Array.from({ length: n }, (_, i) => Math.round(x + (y - x) * i / (n - 1))))];

  if (o.cuts) {
    const cuts = film.scenes.slice(1).filter((s, i) => !scene || s === scene || film.scenes[i] === scene);
    if (!cuts.length) throw new StudioError('no-cut', `The film "${film.id}" has only one scene, so there is no change of scene to look at.`);
    return cuts.flatMap(s => [(first(s.from) - 1) / FPS, first(s.from) / FPS]);
  }
  if (o.at?.length) {
    const wrong = o.at.flat().find(t => !(t >= from - NEAR && t <= to + NEAR)), spans = o.at.filter(x => Array.isArray(x)), back = spans.find(([x, y]) => x > y);
    if (wrong !== undefined) throw new StudioError('no-second', scene ? `Second ${wrong} is not in scene ${scene.id}. It runs from ${+num(from)} to ${+num(to)} s, counted from the start of the film.` : `There is no second ${wrong} in ${o.draft ? basename(o.draft.file) : `the film "${film.id}"`}. It runs from 0 to ${+num(to)} s.`, o.draft && `npx studio look ${film.id} --draft shows all of it`);
    if (back) throw new StudioError('no-second', `The span ${back.join('-')} runs backwards. Write the earlier second first, and a point and not a comma, for example 4.6-5.2.`);
    const room = Math.max(2, Math.floor((fit - o.at.length + spans.length) / spans.length));                      // a span takes what the other seconds leave free on the sheet
    return o.at.flatMap(x => (Array.isArray(x) ? evenly(pictureAt(x[0]), pictureAt(x[1]), room) : pictureAt(x))).map(n => n / FPS);
  }
  if (scene && !o.sheet) return [pictureAt(scene.still) / FPS];
  if (!scene) return [...Array.from({ length: Math.ceil(film.duration * 2) }, (_, i) => i / 2), ...presses(film)].sort((x, y) => x - y);
  const own = [...new Set(presses(film, Infinity).map(t => Math.round(t * FPS)).filter(n => n >= a && n <= b))].slice(0, 4); return [...new Set([...evenly(a, b, fit - own.length), ...own])].sort((x, y) => x - y).map(n => n / FPS);
}

/** What happens at a second: the scene, the word being spoken, and the names of the movements that start within 0.1 s. */
export function momentAt(film: Film, t: number): Moment {
  const scene = film.scenes.findLast(s => t >= s.from) ?? film.scenes[0]!;
  const word = film.lines.flatMap(l => l.words).findLast(w => t >= w.a - 0.02 && t < w.b + 0.02)?.text ?? '';          // without a pause between two words, the one that begins counts
  return { t, scene, word, starts: Object.values(film.moves).filter(m => m.id.startsWith(`${scene.id}.`) && Math.abs(m.at - t) <= 0.1 + 1e-6).map(m => m.name) };
}

export function sceneOf(film: Film, id: string): FilmScene {
  const s = film.scenes.find(x => x.id === id);
  if (!s) throw new StudioError('no-scene', `The film "${film.id}" has no scene "${id}". It has ${film.scenes.map(x => x.id).join(', ')}.`);
  return s;
}

/** The part of the picture that was asked for, as far as it lies inside. */
function partOf(zoom: Area, format: Format): Area {
  const { w, h } = SIZE[format], [x, y, x2, y2] = [zoom[0], zoom[1], zoom[0] + zoom[2], zoom[1] + zoom[3]].map((v, i) => Math.min(i % 2 ? h : w, Math.max(0, Math.round(v)))) as Area;
  if (!(x2 > x && y2 > y)) throw new StudioError('bad-part', `The part ${zoom.join(', ')} is not in the picture. It has ${w} x ${h} pixels, and a part is left, top, width and height, for example 100, 300, 800, 400.`);
  return [x, y, x2 - x, y2 - y];
}

/** The lines of code in which a scene draws with k.pointer outside of a card. Inside of one the words stay, and so does what points at them. */
function pointers(file: string): number[] {
  const code = readFileSync(file, 'utf8'), at: number[] = [];
  const walk = (x: unknown, card = false): void => {
    if (typeof x !== 'object' || !x) return;
    const { type, start, callee } = x as { type?: string; start: number; callee: { name?: string; property?: { name?: string } } }, name = type === 'CallExpression' ? callee.property?.name ?? callee.name : '';
    if (name === 'pointer' && !card) at.push(code.slice(0, start).split('\n').length);
    for (const y of Object.values(x)) walk(y, card || name === 'card');
  };
  walk(parseSync('scene.js', code, { sourceType: 'module' }).program); return at;
}

/** What somebody has to know who looks at these pictures. */
function notes(p: Project, film: Film, list: Moment[]): string[] {
  const ids = [...new Set(list.map(m => m.scene.id))], missing = ids.filter(id => !p.scenes[id]).map(id => `scenes/${id}.js`);
  return [
    missing.length ? `${missing.join(', ')} ${missing.length > 1 ? 'do' : 'does'} not exist yet, so only the ground is there` : '',
    film.lines.some(l => l.guess && ids.includes(l.scene)) ? 'the voice is not recorded yet, so the seconds of the words are estimated' : '',
  ];
}

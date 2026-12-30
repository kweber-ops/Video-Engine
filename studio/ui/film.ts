// The picture: one canvas that lives as long as the page, the player that draws into it, and what can be found in it.
import { createPlayer, type Player } from '../engine/player.ts';
import type { Box, Seen } from '../engine/seen.ts';
import { SIZE, type Film, type Format, type Problem, type Scene } from '../engine/types.ts';
import type { Role } from '../project/events.ts';
import { issueOf, loadScenes, type SceneIssue } from '../render/scenes.ts';
import { again, clock, onTick } from './clock.ts';
import { presetOf, same } from './ops.ts';
import { get, set, subscribe, type Issue, type Shown } from './store.ts';

export const canvas = document.createElement('canvas');
let player: Player | null = null, film: Film | null = null, format: Format = 'tall', scenes: Scene[] = [], pictures = '', missing = '';
let urls: Record<string, string> = {}, broken: Record<string, SceneIssue> = {}, problems: Problem[] = [], drawn = false;
/** What could be drawn last. If a scene breaks, this stays in the picture. */
let good: { film: Film; scenes: Scene[]; t: number } | null = null;

subscribe(() => {
  const s = get();
  if (!s.state || !s.film) { if (player) { player.destroy(); player = null; film = null; good = null; scenes = []; urls = {}; broken = {}; pictures = ''; missing = ''; unknown.clear(); read = {}; } return; }
  const fresh = Object.fromEntries(Object.entries(s.state.scenes).filter(([id, x]) => x.url && urls[id] !== x.url).map(([id, x]) => [id, x.url]));      // without an address the studio knows no version of it that works
  if (Object.keys(fresh).length) { urls = { ...urls, ...fresh }; void loadCode(fresh); }
  const told = s.state.problems !== problems; problems = s.state.problems;
  if (s.film === film && s.format === format) { if (told) again(); return; }
  const first = !player; film = s.film; format = s.format; player ??= createPlayer(canvas, film, scenes, { format, mode: 'film' });
  player.view({ format }); player.update(film); void loadPictures(film); if (!first) again();
});

/** Loads scenes that are new or have changed. A broken one does not push out the last good one. */
async function loadCode(list: Record<string, string>): Promise<void> {
  const { scenes: loaded, issues } = await loadScenes(list), current = (id: string) => urls[id] === list[id];
  scenes = [...scenes.filter(s => !loaded.some(x => x.id === s.id)), ...loaded.filter(s => current(s.id))];
  for (const id of Object.keys(list)) if (current(id)) delete broken[id];
  for (const i of issues) if (current(i.scene)) broken[i.scene] = i;
  if (film && player) { player.update(film, scenes); again(); learn(list.shared ? film.scenes.map(s => s.id) : Object.keys(list)); }
}

/** Fonts and pictures. What is already there is not loaded again. */
async function loadPictures(f: Film): Promise<void> {
  const list = JSON.stringify([f.id, f.brand.logo, f.brand.fonts, Object.values(f.assets).map(a => [a.id, a.url, a.frames])]); if (list === pictures) return;
  pictures = list; let failed = '';
  try { await player!.load(undefined, innerWidth < 700 ? { width: 1080, every: 2 } : {}); } catch (e) { failed = (e as Error).message; }
  if (list !== pictures) return;
  missing = failed; set({ ready: true }); again(); learn(f.scenes.map(s => s.id));
}

/** Draws one moment. If the scene has a mistake, the last good picture stays and the mistake is told. */
function draw(t: number): void {
  if (!player || !film || !canvas.width) return;
  const id = film.scenes.findLast(s => t >= s.from)?.id ?? ''; let issue: SceneIssue | undefined;
  try { player.seek(t); good = { film, scenes, t }; } catch (e) {
    issue = issueOf(e, id);
    if (good) try { player.update(good.film, good.scenes); player.seek(good.t); } catch { /* then the picture stays empty */ } finally { player.update(film, scenes); }
  }
  drawn = !issue;
  // What the check of the code has stopped is the newer mistake: the page never gets such a file, so what was drawn is the version before it. The server knows the line, a browser does not say it.
  const stopped = problems.find(p => p.level === 'stop' && [id, 'shared'].some(x => p.where.startsWith(`${x}.js:`))), empty = !good?.scenes.some(s => s.id === id);
  if (stopped) { const [scene = '', line] = stopped.where.split('.js:'); tell({ scene, file: `scenes/${scene}.js`, empty, newer: true, line: Number(line), text: stopped.text.replace(/^scenes\/\w+\.js, line \d+: /, '') }); return; }
  issue = broken[id] ?? broken.shared ?? issue;
  tell(issue ? { scene: issue.scene, text: issue.message, file: `scenes/${issue.scene}.js`, empty, ...(issue.line ? { line: issue.line } : {}), ...(issue.t === undefined ? {} : { t: issue.t }) } : missing ? { scene: '', text: missing } : null);
}
onTick(draw);

/** The same mistake in the next picture is not news. */
function tell(issue: Issue | null): void {
  const old = get().issue;
  if (issue?.scene !== old?.scene || issue?.text !== old?.text || issue?.line !== old?.line || issue?.empty !== old?.empty) set({ issue });
}

/** The canvas gets as many pixels as the screen shows, but never more than the film has. */
export function fit(width: number): void {
  const { w, h } = SIZE[format], px = Math.min(w, Math.max(2, Math.round(width * devicePixelRatio))), py = Math.round(px * h / w);
  if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; again(); }
}

// ---- what is in the picture

let seen: { key: unknown[]; is: Seen } | null = null;
/** Everything in the picture that is shown right now, or null if it cannot be drawn. */
export function look(): Seen | null {
  if (!player || !film || !get().ready || !drawn) return null;
  const key = [film, scenes, format, clock.t, canvas.width];
  if (!seen || seen.key.some((k, i) => k !== key[i])) try { seen = { key, is: player.see(clock.t) }; } catch { return null; }
  return seen!.is;
}

export interface Hit { move: string; box: Box; nth: number }
const found = (s: Seen): Hit[] => { const count: Record<string, number> = {}; return [...s.things, ...s.texts].flatMap(x => (x.move && x.o > 0.02 ? [{ move: x.move, box: x.box, nth: count[x.move] = (count[x.move] ?? -1) + 1 }] : [])); };

/** What lies at this place of the picture. The smallest thing wins, so that a text on a card can be reached; what was drawn later lies on top. */
export function hit(x: number, y: number): Hit | null {
  const size = ({ box: [l, t, r, b] }: Hit) => (r - l) * (b - t), s = look();
  const under = s ? found(s).filter(({ box: [l, t, r, b] }) => x >= l && x <= r && y >= t && y <= b) : [];
  return under.reduce<Hit | null>((a, h) => (!a || size(h) <= size(a) * 1.02 ? h : a), null);
}
/** The box of a movement: its card, or everything that belongs to it. A scene may draw a card a second time, under a lens: then the first one counts. */
export function boxOf(move: string): Box | null {
  const s = look(), card = s?.things.find(x => x.move === move && x.kind !== 'icon' && x.o > 0.02), all = card ? [card.box] : s ? found(s).filter(h => h.move === move).map(h => h.box) : [];
  return all.length ? all.reduce((a, b): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : null;
}

/** What each movement carries, and where each text can be read. Only the picture tells: so, while nothing is playing, the page looks at the still and at the end of a scene, and at every movement that has not been there, when it has arrived. */
let unknown = new Set<string>(), learning = 0, read: Shown = {};
function learn(scenesOf: string[]): void {
  if (!film || !get().ready) return;
  for (const id of scenesOf) { read[id] = {}; for (const x of [`${id} still`, `${id} end`, ...Object.keys(film.moves).filter(m => m.startsWith(`${id}.`))]) unknown.add(x); }
  clearTimeout(learning); learning = window.setTimeout(next, 200);
}
function next(): void {
  const [id] = unknown; if (!id || !player || !film) return;
  if (get().playing) { learning = window.setTimeout(next, 500); return; }
  unknown.delete(id); learning = window.setTimeout(next, 30);
  const [scene = '', name] = id.split(/[ .]/), s = film.scenes.find(x => x.id === scene), m = film.moves[id]; if (!s) return;
  const t = m ? Math.min(m.at + presetOf(m.preset).dur, m.end, s.to) - 0.05 : name === 'still' ? s.still : s.to - 0.1, found: Record<string, Role> = {};
  try {
    const seen = player.see(Math.max(s.from, t)), there = (x: { move?: string; o: number }) => { if (x.move && x.o > 0.5) unknown.delete(x.move); };
    for (const x of seen.texts) { if (x.move) found[x.move] = 'type'; there(x); if (x.role !== 'caption' && x.o > 0.5 && x.contrast > 0.02) read[scene]![x.id] ??= { t: +seen.t.toFixed(2), ...(x.move ? { move: x.move } : {}) }; }
    for (const x of seen.things) { if (x.move && found[x.move] !== 'shots') found[x.move] = x.kind === 'picture' ? 'shots' : 'motion'; there(x); }
  } catch { /* a scene with a mistake is learned when it is right again */ }
  draw(clock.t); const { kinds, shown } = get(), done = ![...unknown].some(x => x.startsWith(scene));
  if (Object.keys(found).some(k => found[k] !== kinds[k])) set({ kinds: { ...kinds, ...found } });
  if (done && !same(shown[scene], read[scene])) set({ shown: { ...get().shown, [scene]: read[scene]! } });
}

export interface Grip { move: string; box: Box; xy(dx: number, dy: number): [number, number] }
const NUDGE = 8;

/** Finds out how a thing in the picture hangs on X and Y. A card may lie in a group that is larger or turned, or a scene may mix two movements.
 *  Nobody can read that out of the code, so it is tried: X and Y a little further, and look where the thing has gone. The page never shows this. */
export function grip(h: Hit): Grip | null {
  const f = film, p = player, s = look(); if (!f || !p || !s) return null;
  const at = (id: string, dx: number, dy: number): Box | undefined => {
    const m = f.moves[id]!, place = m[format];
    p.update({ ...f, moves: { ...f.moves, [id]: { ...m, [format]: { ...place, x: place.x + dx, y: place.y + dy } } } });
    return found(p.see(clock.t)).find(x => x.move === h.move && x.nth === h.nth)?.box;
  };
  /** A box can be cut off at the edge of its card. Then only one of its sides moves, and that one is right. */
  const way = (b: Box | undefined, i: 0 | 1): number => { if (!b) return 0; const a = b[i] - h.box[i], c = b[i + 2]! - h.box[i + 2]!; return (Math.abs(a) > Math.abs(c) ? a : c) / NUDGE; };
  /** How far it goes for one step of X and of Y. */
  const pull = (id: string) => { const x = at(id, NUDGE, 0), y = at(id, 0, NUDGE), a = way(x, 0), b = way(x, 1), c = way(y, 0), d = way(y, 1); return { id, a, b, c, d, det: a * d - b * c }; };
  try {
    let best = pull(h.move);
    if (Math.abs(best.det) < 0.02) {                                                // the movement that has drawn it does not move it any more: then another one of this scene does
      const others = Object.values(f.moves).filter(m => m.id !== h.move && m.id.split('.')[0] === s.scene && m.at <= clock.t);
      best = others.map(m => pull(m.id)).reduce((x, y) => (Math.abs(y.det) > Math.abs(x.det) ? y : x), best);
    }
    const { id, a, b, c, d, det } = best;
    return Math.abs(det) < 0.02 ? null : { move: id, box: h.box, xy: (dx, dy) => [(d * dx - c * dy) / det, (a * dy - b * dx) / det] };
  } catch { return null; } finally { p.update(f); again(); }
}

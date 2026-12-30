// Checks 1 to 4, all about time: the first picture, the beat, the pace, and how long a text can be read.
import type { Box, Seen, SeenText, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import type { Finding, Result } from './finding.ts';
import { PLACES } from './places.ts';

// ---- how the checks talk, and what a person can see at all

const GLIDE = 240;                                                                  // pixels a second. What moves more slowly can be read meanwhile, like the news that run along the edge of a TV picture
const DIFFERS = 0.1;                                                                // share of the largest possible contrast. The palest text of the kit, thin and small, has 0.18
type Shown = { id: string; box: Box; o: number; card?: Box | null; contrast?: number };
/** What two boxes have in common. If that is nothing, left is not before right, or top not above bottom. */
export const common = (p: Box, q: Box): Box => [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])];
export const grown = ([l, t, r, b]: Box, by: number): Box => [l - by, t - by, r + by, b + by];
export const within = (x: Box, y: Box): boolean => x.every((v, i) => (i < 2 ? v > y[i]! - 0.01 : v < y[i]! + 0.01));
/** The part of a box that lies on a thing, empty in the same way if nothing of it does. The box around something turned is larger than the thing, so there its corners count: what lies beyond an edge of the box is cut off, one edge after the other. */
export function lies(box: Box, { box: all, corners }: SeenThing): Box {
  const on = common(box, all); if (!corners) return on;
  const left = on.reduce((list, v, i) => list.flatMap((p, n): typeof list => {
    const q = list.at(n - 1)!, [a, b] = [p, q].map(c => (c[i % 2]! - v) * (i < 2 ? 1 : -1)) as [number, number], k = b / (b - a);          // below zero: beyond the edge
    return [...((a < 0) !== (b < 0) ? [[q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k] as [number, number]] : []), ...(a < 0 ? [] : [p])];
  }), corners), [x, y] = [left.map(p => p[0]), left.map(p => p[1])];
  return left.length ? [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] : [0, 0, -1, -1];
}
/** At least 60 % opaque, not scrolled out of its card, and a text also not in the colour of what is behind it or under something else. */
export const clear = ({ o, box, card, contrast = 1 }: Shown): boolean => { const [l, t, r, b] = card ? common(box, card) : box; return o >= 0.6 && r > l && b > t && contrast >= DIFFERS; };
/** The largest step of an edge between two moments, in pixels. */
export const away = (p: Shown, q: Shown): number => Math.max(...p.box.map((v, i) => Math.abs(v - q.box[i]!)));
/** The part of a box that lies in the picture. */
export const inside = (box: Box, format: Format): Box => common(box, [0, 0, SIZE[format].w, SIZE[format].h]);
export const share = (box: Box, format: Format): number => { const [l, t, r, b] = inside(box, format); return Math.max(0, r - l) * Math.max(0, b - t) / (SIZE[format].w * SIZE[format].h); };          // of the picture
/** The same thing at another moment. Of what is there twice it is the one that stands nearest. */
export const again = <T extends Shown>(x: T, list: T[]): T | undefined => list.filter(y => y.id === x.id).sort((p, q) => away(p, x) - away(q, x))[0];
/** True if this lies over all of the box, so that nobody can see what was drawn there before. */
export const hides = (x: SeenThing, all: Box): boolean => x.o >= 0.9 && all.every((v, i) => (i < 2 ? x.box[i]! <= v + 0.5 : x.box[i]! >= v - 0.5))
  && (!x.corners || [0, 2].every(i => [1, 3].every(j => { const [l, , r] = lies([all[i]! - 0.5, all[j]! - 0.5, all[i]! + 0.5, all[j]! + 0.5], x); return l <= r; })));          // of something turned: over each of its corners

/** To one decimal, and never up: what is not enough must not look as if it were. */
const down = (x: number): number => Math.floor(x * 10 + 1e-6) / 10;
export const sec = (t: number): string => t.toFixed(Math.abs(t * 10 - Math.round(t * 10)) < 0.05 ? 1 : 2);
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** All words of a text in one line. While it is being typed, `x.text` is only its beginning. */
export const wordsIn = (film: Film, x: SeenText): string => flat(film.texts[x.id]?.text ?? x.text);
/** A text by its own words, because nobody knows its id. */
export const quote = (text: string): string => { const t = [...flat(text)]; return `"${t.length > 48 ? `${t.slice(0, 46).join('').replace(/\s+\S*$/, '')} …` : t.join('')}"`; };
/** Anything in the picture by the name that a person knows. */
export const called = (film: Film, x: SeenText | SeenThing): string => ('text' in x ? quote(wordsIn(film, x)) : x.id === 'brand.logo' ? 'the logo' : film.moves[x.move ?? ''] ? `"${film.moves[x.move!]!.name}"` : x.kind === 'card' ? 'a card' : `the photo "${x.id}"`);
export const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Where the one who repairs it has to change something: a place for op, or a file. */
export const source = (film: Film, scene: string, move?: string): string => (move && film.moves[move] ? `moves/${move} with op` : `scenes/${scene}.js`);
/** The same for the words of a text. Those of the brand kit stay as they are. */
export const wording = (film: Film, { id, role }: SeenText): string => (role === 'caption' ? `lines/${id.replace('caption ', '')} with op` : film.texts[id] && !id.startsWith('brand.') ? `texts/${id} with op` : 'brand/brand.json');

export interface Calm<T> { s: Seen; x: T; a: number; b: number }                    // a to b: how long it can be looked at around this moment
/** Everything in `list` that is clear and does not move faster than the eye can read. */
export function calm<T extends Shown>(film: Film, seen: Seen[], list: (s: Seen) => T[]): Calm<T>[] {
  return seen.flatMap((s, i) => {
    const scene = film.scenes.find(x => x.id === s.scene)!, before = seen[i - 1], after = seen[i + 1];
    return list(s).filter(clear).flatMap((x): Calm<T>[] => {
      const beside = (other: Seen | undefined) => {                                 // the same thing one moment earlier or later
        if (other?.scene !== s.scene) return null;
        const near = again(x, list(other));
        return { t: other.t, there: !!near && clear(near), fast: !!near && away(near, x) > GLIDE * Math.abs(other.t - s.t) + 0.5 };
      };
      const p = beside(before), q = beside(after);
      return p?.fast || q?.fast ? [] : [{ s, x, a: !p ? scene.from : p.there ? p.t : s.t, b: q ? q.t : scene.to }];
    });
  });
}

// ---- 1: the film begins with something to look at

const LARGE = 0.08, SPECK = 0.01, EMPTY = 0.5;                                      // shares of the picture, seconds

export function start(film: Film, seen: Seen[], format: Format): Result {
  const items: Finding[] = [], by = film.productBy, size = (x: { box: Box }) => share(x.box, format);
  const product = (s: Seen) => s.things.find((x, i) => x.product && clear(x) && size(x) >= SPECK && !s.things.slice(i + 1).some(y => y.kind === 'card' && hides(y, inside(x.box, format))));

  const largest = Math.max(0, ...seen.filter(s => s.t < 2.001).flatMap(s => s.things.filter(clear).map(size)));
  if (largest < LARGE) items.push({ key: 'picture', at: 0, to: Math.min(2, film.duration), text: `the largest picture, icon or card covers ${down(largest * 100)} % of the picture, at least 8 % are needed.`, fix: `Begin with a large picture or card of the product instead of text (scenes/${film.scenes[0]?.id}.js).` });

  const any = (s: Seen) => [...s.things, ...s.texts].find(x => clear(x) && size(x) > 0), begin = seen.find(any);
  if (begin && begin.t > EMPTY + 0.001) {
    const { move } = any(begin)!, name = film.moves[move ?? '']?.name;
    items.push({ key: 'empty', at: 0, to: begin.t, text: `there is no picture, card or text yet, at most ${EMPTY} s are allowed.`, fix: `Let ${name ? `"${name}"` : 'the first one'} start ${begin.t.toFixed(1)} s earlier (${source(film, begin.scene, move)}).` });
  }

  const now = seen.findLast(s => s.t < by + 0.001), first = seen.find(product), next = seen.find(s => s.t > by && product(s));
  if (!Object.values(film.assets).some(a => a.product)) {
    items.push({ key: 'product', text: 'no picture is marked as the product, so nobody knows whether it is there in time.', fix: 'Write "product": true into assets/assets.json, at every picture that shows the product.' });
  } else if (now && !product(now)) {
    const x = next && product(next)!, name = x && `"${film.moves[x.move ?? '']?.name ?? x.id}"`;
    items.push({
      key: 'product', at: by,
      text: `the product has to be visible by now, but ${name ? `${name} is there only from ${sec(next!.t)} s on` : first ? 'it is gone already' : 'it never is'}.`,
      fix: name ? `Let ${name} start ${(next!.t - by).toFixed(1)} s earlier (${source(film, next!.scene, x!.move)}), or plan the product later (productBy with op).` : `Show it at second ${sec(by)}, large and in front of everything else (scenes/${now.scene}.js).`,
    });
  }
  return { found: `${first ? `product from ${sec(first.t)} s on` : 'no product'}, largest picture ${down(largest * 100)} %`, items };
}

const FIRST = 0.2;                                                                  // seconds. A text that starts with the film is there after 0.1 s

/** In a feed people decide with the first picture whether they stay, and it is the preview picture too. So something has to stand there that they can read, and a note such as "demo data" is not what the film says. */
export function says(film: Film, seen: Seen[], place: string | undefined): Result {
  const least = film.brand.rules.minText, large = (s: Seen) => s.texts.filter(x => x.role !== 'note' && clear(x) && x.size >= least - 0.5).sort((p, q) => q.size - p.size), first = seen.find(s => large(s).length), x = first && large(first)[0]!;
  const why = 'People decide with it whether they stay, and it is the preview picture too', name = film.moves[x?.move ?? '']?.name, items: Finding[] = [];
  if (place !== undefined && Object.hasOwn(PLACES, place) && PLACES[place]!.feed) {
    if (first && x && first.t > FIRST + 0.001) items.push({ key: 'words', at: 0, to: first.t, text: `the first picture says nothing, ${quote(wordsIn(film, x))} can be read only from ${sec(first.t)} s on. ${why}.`, fix: `Let ${name ? `"${name}"` : 'it'} start ${(first.t - 0.1).toFixed(1)} s earlier (${source(film, first.scene, x.move)}).` });
    if (!first && seen.some(s => s.texts.length)) items.push({ key: 'words', at: 0, text: `the first picture says nothing, because the film has no text of at least ${least} px that can be read, and a note does not count. ${why}.`, fix: `Write into it what the film is about: k.type in scenes/${film.scenes[0]?.id}.js.` });
  }
  return { found: first ? `first words at ${sec(first.t)} s` : '', items };
}

// ---- 2: scenes change on the beat

export function beat(film: Film): Result {
  const one = 60 / film.bpm, cuts = film.scenes.slice(1);
  const items = cuts.flatMap((s, i): Finding[] => {
    const n = s.from / one;
    return Math.abs(n - Math.round(n)) <= 0.002 ? [] : [{
      key: s.id, at: s.from, text: `the change to ${quote(s.name)} is between two beats. They are at ${sec(Math.floor(n) * one)} s and ${sec(Math.ceil(n) * one)} s.`,
      fix: `Let ${film.scenes[i]!.id} end and ${s.id} start at ${sec(Math.round(n) * one)} s (scenes/${film.scenes[i]!.id}/to and scenes/${s.id}/from with op).`,
    }];
  });
  return { found: cuts.length ? `${cuts.length - items.length} of ${cuts.length} changes` : 'only one scene', items };
}

// ---- 3: something new comes in time

const WAIT = 1.2, LAST = 3, MARKED = 1 / 4;                                          // seconds, and the share of the film that may be marked as reading time
const NEAR = 0.25, SOME = 0.0005, MUCH = 0.001, CAMERA = 0.05;                       // seconds, and shares of the picture: added up around a start or an end, or in a tenth of a second

interface Event { a: number; b: number; cut?: string; move?: string }
/** The times in which something new happens. A movement counts from its start as long as it changes the picture a little, a `pr` window only where it
 *  starts and where it ends: a slow zoom in between is nothing new. The same goes for a frame or a line that draws itself. What nobody can see is no news, and neither is the end of a zoom that ends together
 *  with its scene. What a scene lets come or fly without the kit counts too, and a camera that changes half the picture in a second. */
function events(film: Film, seen: Seen[]): Event[] {
  const out: Event[] = film.scenes.map(s => ({ a: s.from, b: s.from, cut: s.name }));
  for (const { id: scene, from, to } of film.scenes) {
    const here = seen.filter(s => s.scene === scene), all = new Map(here.flatMap(s => s.news.map(n => [`${n.id} ${n.a} ${n.b}`, n])));
    const changed = (a: number, b: number) => here.reduce((n, s) => n + (s.t > a + 0.001 && s.t < b + 0.001 ? s.change : 0), 0);          // `change` looks back 0.1 s
    for (const line of new Set([...all.values()].flatMap(n => (n.id.startsWith('line ') ? [n.id] : [])))) here.forEach((s, i) => {
      const old = here[i - 1], going = (x: Seen) => x.news.some(n => n.id === line); if (!old || going(s) === going(old)) return;
      if ((going(s) ? changed(old.t, old.t + NEAR) : changed(s.t - NEAR, s.t + 0.1)) >= SOME) out.push({ a: old.t, b: s.t });
    });
    for (const { id, a, b, steady } of all.values()) {
      if (id.startsWith('line ')) continue;
      if (steady) { if (changed(a - NEAR, a + NEAR) > 0) out.push({ a, b }); continue; }
      const start = Math.max(from, a);
      if (changed(start, start + NEAR) >= SOME) out.push({ a: start, b: start, move: id });
      if (id !== 'pr') { for (const s of here) if (s.t > start + 0.001 && s.t < b + 0.101 && s.change >= MUCH) out.push({ a: s.t - 0.1, b: Math.min(s.t, b), move: id }); }
      else if (b < to - 0.05 && changed(b - NEAR, b + 0.1) >= SOME) out.push({ a: b, b });
    }
    here.forEach((s, i) => {
      const old = here[i - 1], some = (x: Shown) => clear({ ...x, o: x.o + 0.5 });          // from a tenth of its opacity on one sees it coming
      const stays = (x: Shown) => [...old!.things, ...old!.texts].some(y => y.id === x.id && some(y) && away(x, y) <= GLIDE / 10);
      if (old && (s.change >= CAMERA || (s.change >= SOME && [...s.things, ...s.texts].some(x => some(x) && !stays(x))))) out.push({ a: old.t, b: s.t });
    });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** What begins between two moments although nothing changes in the picture: it is covered, cut off, or in the colour of its ground. */
function unseen(film: Film, seen: Seen[], from: number, to: number): { at: number; name: string }[] {
  const all = new Map(seen.flatMap(s => s.news.filter(n => !n.steady && !n.id.endsWith(' end') && n.a > from + 0.05 && n.a < to - 0.05).map(n => [n.a, { at: n.a, name: film.moves[n.id] ? `"${film.moves[n.id]!.name}"` : 'a movement' }] as const)));
  return [...all.values()].filter(({ at }) => seen.reduce((n, s) => n + (s.t > at + 0.001 && s.t < at + NEAR + 0.001 ? s.change : 0), 0) < SOME).sort((x, y) => x.at - y.at).slice(0, 2);
}

export function pace(film: Film, seen: Seen[]): Result {
  const items: Finding[] = [], mark = 'or mark the time as reading time (holds with op)', rule = 'New is what comes, goes or travels (k.mo), is typed (k.typed) or drawn (k.outline, k.line), and the start and the end of a k.pr. A slow zoom is not.';
  const held = [...film.holds].sort((x, y) => x.from - y.from).map((h, i, all) => ({ from: Math.max(h.from, ...all.slice(0, i).map(x => x.to)), to: h.to }));          // two at the same moment count once
  const wait = (a: number, b: number) => b - a - held.reduce((n, h) => n + Math.max(0, Math.min(b, h.to) - Math.max(a, h.from)), 0);
  /** The second that is one longest wait after `t`, or before it. Marked reading times do not count. */
  const reach = (t: number, step: number) => { let m = t; while (wait(Math.min(t, m + step), Math.max(t, m + step)) < WAIT + 1e-6) m += step; return m; };
  let at = 0, longest = 0;
  for (const e of events(film, seen)) {
    const time = wait(at, e.a), move = film.moves[e.move ?? ''];
    if (time > WAIT + 0.05) {
      const soon = reach(at, 0.1), late = reach(e.a, -0.1), lost = unseen(film, seen, at, e.a), when = lost.map(x => `at ${sec(x.at)} s ${x.name}`).join(' and ');
      items.push({
        key: `${at}`, at, to: e.a, text: `nothing new for ${time.toFixed(1)} s${move ? ` until "${move.name}" starts` : e.cut ? ` until the change to ${quote(e.cut)}` : ''}, at most ${WAIT} s are allowed.${when ? ` A${when.slice(1)} begin${lost.length > 1 ? '' : 's'}, but nobody can see a change.` : ''}`,
        fix: `${when ? `Look there first: it is covered, cut off at the edge of its card, or has the colour of its ground (npx studio look ${film.id} --at ${sec(lost[0]!.at + 0.3)}). Otherwise: ` : ''}${move ? `Let "${move.name}" start ${(time - WAIT).toFixed(1)} s earlier (moves/${e.move} with op), ${mark}.` : `Let something new come ${late > soon + 0.05 ? `at ${sec(soon)} s and then at least every ${WAIT} s` : late > soon - 0.05 ? `at ${sec(soon)} s` : `between ${sec(late)} and ${sec(soon)} s`}, ${mark}.`}${items.length ? '' : ` ${rule}`}`,
      });
    }
    longest = Math.max(longest, time); at = Math.max(at, e.b);
  }
  const last = wait(at, film.duration);
  if (last > LAST + 0.05) items.push({ key: 'last', at, to: film.duration, text: `the last picture stands for ${last.toFixed(1)} s, at most ${LAST} s are allowed.`, fix: `Let the last movement come ${(last - LAST).toFixed(1)} s later, end the film ${(last - LAST).toFixed(1)} s earlier, ${mark}.` });
  const marked = held.reduce((n, h) => n + Math.max(0, h.to - h.from), 0), most = film.duration * MARKED;
  if (marked > most + 0.05) items.push({ key: 'holds', text: `${marked.toFixed(1)} s of the film are marked as reading time, at most ${down(most).toFixed(1)} s are allowed.`, fix: 'Take some of them away or make them shorter (holds with op), and let something new come instead.' });
  return { found: `longest wait ${longest.toFixed(1)} s, last picture ${last.toFixed(1)} s${marked ? `, ${marked.toFixed(1)} s marked as reading time` : ''}`, items };
}

const STILL = 1 / 3, STOP = 1.5, CREEP = 0.1;                                        // the share of the film and the seconds in one piece in which nothing may move at all, and the pixels in a tenth of a second from which on something moves

/** Where nothing moves at all, not even slowly, reading times included. People take that for a photo and go on. The last picture may stand, but it counts for the whole. */
export function life(film: Film, seen: Seen[], format: Format): Result {
  const list = (s: Seen) => [...s.things.filter((x, i) => share(x.box, format) >= SPECK && !s.things.slice(i + 1).some(y => y.kind === 'card' && hides(y, inside(x.box, format)))), ...s.texts.filter(x => share(x.box, format) > 0)].filter(clear) as (SeenText & SeenThing)[];
  const step = (p: Box, q: Box) => Math.max(...p.map((v, i) => Math.abs(v - q[i]!)));
  /** Something is typed or draws itself, and one sees it. */
  const drawn = (s: Seen) => s.news.some(n => n.steady) && seen.some(x => x.scene === s.scene && Math.abs(x.t - s.t) < NEAR && x.change > 0);
  const lives = (s: Seen, old: Seen) => s.change >= SOME || drawn(s) || list(s).some(x => {
    const y = again(x, list(old)); return !y || Math.abs(x.o - y.o) >= 0.01 || Math.max(away(x, y), x.whole && y.whole ? step(x.whole, y.whole) : 0) >= CREEP * (s.t - old.t) * 10 - 1e-6;
  });
  const stops: { a: number; b: number; s: Seen }[] = [];
  seen.forEach((s, i) => {
    const old = seen[i - 1], last = stops.at(-1), next = seen[i + 1]; if (old?.scene !== s.scene || lives(s, old)) return;
    const b = next?.scene === s.scene ? s.t : film.scenes.find(x => x.id === s.scene)!.to;                 // up to a change of scene the last picture stands
    if (last?.s.scene === s.scene && last.b > old.t - 0.001) last.b = b; else stops.push({ a: old.t, b, s });
  });
  const all = stops.reduce((n, x) => n + x.b - x.a, 0), long = [...stops].sort((p, q) => q.b - q.a - p.b + p.a), percent = Math.round(all / film.duration * 100), when = ({ a, b }: { a: number; b: number }) => `${sec(a)} to ${sec(b)} s`;
  const fix = (s: Seen) => {
    const x = list(s).sort((p, q) => share(q.box, format) - share(p.box, format)).find(x => !('text' in x)) ?? list(s)[0];
    return `Let ${x ? called(film, x) : 'the largest card'} come nearer very slowly: { ...m, s: m.s * k.lerp(1, 1.04, k.pr(t, k.from, k.to)) } (scenes/${s.scene}.js). If it stays in the next scene, let it begin there where it ends here.`;
  };
  const items = stops.filter(x => x.b - x.a > STOP + 0.05 && x.b < film.duration - 0.01).map(({ a, b, s }): Finding => ({ key: `still ${a}`, at: a, to: b, text: `nothing moves for ${(b - a).toFixed(1)} s, at most ${STOP} s are allowed. Reading times count too.`, fix: fix(s) }));
  if (all > film.duration * STILL + 0.05) items.push({ key: 'still', text: `nothing moves at all for ${all.toFixed(1)} s of ${film.duration.toFixed(1)} s (${percent} %), at most a third is allowed. Reading times count too. The longest pieces: ${long.slice(0, 3).map(when).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, fix: fix(long[0]!.s) });
  return { found: `${percent} % without any movement`, items };
}

// ---- 4: people have time to read

/** What people have to read. A label or a button in a picture may be short, small or gone at once. */
export const ROLES: SeenText['role'][] = ['headline', 'cta', 'note'];
/** 17 characters a second is the usual speed of subtitles, spaces count. One word of up to twelve is seen with one look. */
const needed = (text: string, n: number): number => Math.min(0.3 + n / 17, /\s/.test(text) || n > 12 ? Infinity : 0.6);

export function read(film: Film, seen: Seen[]): Result {
  // A text that is being typed grows, but one can read along. So only its beginning and its size tell whether it stands still.
  const list = (s: Seen) => s.texts.filter(x => ROLES.includes(x.role)).map(x => ({ ...x, box: [x.box[0], x.box[1], x.box[0] + 5 * x.size, x.box[1] + x.size] as Box }));
  const words = (x: SeenText) => wordsIn(film, x), all = new Map<string, { s: Seen; x: SeenText; a: number; b: number; best: number }>(), run = new Map<string, { a: number; b: number }>();
  for (const s of seen) for (const x of list(s)) if (!all.has(words(x))) all.set(words(x), { s, x, a: s.t, b: s.t, best: 0 });
  for (const c of calm(film, seen, list)) {
    const key = words(c.x), last = run.get(key), now = last && c.a <= last.b + 0.001 ? { a: last.a, b: Math.max(last.b, c.b) } : { a: c.a, b: c.b };
    run.set(key, now);
    if (now.b - now.a > all.get(key)!.best) all.set(key, { s: c.s, x: c.x, ...now, best: now.b - now.a });
  }
  const items = [...all].flatMap(([text, { s, x, a, b, best }]): Finding[] => {
    const n = [...text].length, need = needed(text, n), more = need - best, fits = Math.floor((best - 0.3) * 17), end = film.scenes.find(y => y.id === s.scene)!.to, where = source(film, s.scene, x.move);
    if (more <= 0.05) return [];
    if (!best) return [{ key: text, at: a, text: `${quote(text)} is never clear and still, its ${n} characters need ${need.toFixed(1)} s.`, fix: `Let it rest for ${need.toFixed(1)} s with full opacity (${where}).` }];
    return [{ key: text, at: a, to: b, text: `${quote(text)} can be read for ${down(best).toFixed(1)} s, its ${n} characters need ${need.toFixed(1)} s.`, fix: `Let it ${b > end - 0.05 ? `start ${more.toFixed(1)} s earlier` : `stay ${more.toFixed(1)} s longer`} (${where})${fits >= 12 && /\s/.test(text) ? `, or shorten it to ${fits} characters (${wording(film, x)})` : ''}.` }];
  });
  return { found: items.length ? `${items.length} of ${all.size} too short` : all.size ? `${count(all.size, 'text')}, ${all.size > 1 ? 'all ' : ''}long enough` : 'no headline', items };
}

const CLOSE = 2;                                                                    // seconds

/** The last picture says what people can do now. So the button and the address have to rest there, and not only just have arrived. */
export function ending(film: Film, seen: Seen[]): Result {
  const last = film.scenes.at(-1)!, url = flat(film.brand.texts.url ?? '').toLowerCase(), here = seen.filter(s => s.scene === last.id), words = (x: SeenText) => wordsIn(film, x);
  const list = (s: Seen) => s.texts.filter(x => x.role === 'cta' || (url !== '' && words(x).toLowerCase().includes(url)));
  const all = new Map(here.flatMap(s => list(s).map(x => [words(x), { s, x, a: s.t, b: s.t }] as const))), run = new Map<string, { s: Seen; x: SeenText; a: number; b: number }>();
  const moments = calm(film, here, list), rests = new Set(moments.filter(c => c.x.settled).map(c => words(c.x)));
  for (const { s, x, a, b } of moments) {
    const key = words(x), old = run.get(key), going = !!old && a <= old.b + 0.001; if (!going && !x.settled && rests.has(key)) continue;          // it is still arriving. Later a button may be pressed
    const now = going ? { ...old, b: Math.max(old.b, b) } : { s, x, a: s.t, b }, best = all.get(key)!;
    run.set(key, now); if (now.b - now.a > best.b - best.a) all.set(key, now);
  }
  const items = [...all].flatMap(([text, { s, x, a, b }]): Finding[] => {
    const more = CLOSE - (b - a), name = film.moves[x.move ?? '']?.name, where = source(film, s.scene, x.move); if (more <= 0.05) return [];
    if (b - a < 0.05) return [{ key: `end ${text}`, at: a, text: `${quote(text)} never rests in the last scene, at least ${CLOSE} s are needed.`, fix: `Let it rest for ${CLOSE} s with full opacity (${where}).` }];
    return [{ key: `end ${text}`, at: a, to: b, text: `${quote(text)} rests for only ${(b - a).toFixed(1)} s in the last scene, at least ${CLOSE} s are needed.`, fix: `Let ${name ? `"${name}"` : 'it'} ${b > last.to - 0.05 ? `start ${more.toFixed(1)} s earlier` : `stay ${more.toFixed(1)} s longer`} (${where}), or let the film end ${more.toFixed(1)} s later (scenes/${last.id}/to and duration with op).` }];
  });
  const what = [[...all.values()].some(v => v.x.role === 'cta') ? 'button' : '', [...all.keys()].some(k => url && k.toLowerCase().includes(url)) ? 'address' : ''].filter(Boolean);
  return { found: what.length ? `${what.join(' and ')} rest${what.length > 1 ? '' : 's'} for ${down(Math.min(...[...all.values()].map(v => v.b - v.a))).toFixed(1)} s at the end` : '', items };
}

// Checks 1 to 4, all about time: the first picture, the beat, the pace, and how long a text can be read.
import type { Box, News, Seen, SeenText, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import type { Finding, Result } from './finding.ts';
import { PLACES } from './places.ts';

// ---- how the checks talk, and what a person can see at all

const GLIDE = 240;                                                                  // pixels a second. What moves more slowly can be read meanwhile, like the news that run along the edge of a TV picture
const DIFFERS = 0.1;                                                                // share of the largest possible contrast. The palest text of the kit, thin and small, has 0.18
export const UNDER = 0.2;                                                           // so much of its letters may lie under something else
export const PALE = 3;                                                              // to 1, as WCAG counts contrast. That is enough for large letters, and the brand kit has no small ones
type Shown = { id: string; box: Box; o: number; card?: Box | null; contrast?: number; lost?: number };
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
/** At least 60 % opaque, not scrolled out of its card, and a text also not in the colour of what is behind it or under something else. Of a picture one sees enough as long as `part` is large enough. */
export const clear = (x: Shown): boolean => { const { o, box, card, contrast = 1, lost = 0 } = x, [l, t, r, b] = card ? common(box, card) : box; return o >= 0.6 && r > l && b > t && contrast >= DIFFERS && (lost <= UNDER || !('text' in x)); };
/** The same for the rules about what lies on what: there it does not matter that something covers a text. */
export const solid = (x: Shown): boolean => clear({ ...x, lost: 0 });
/** The largest step of an edge between two moments, in pixels. */
export const away = (p: Shown, q: Shown): number => Math.max(...p.box.map((v, i) => Math.abs(v - q.box[i]!)));
/** The part of a box that lies in the picture. */
export const inside = (box: Box, format: Format): Box => common(box, [0, 0, SIZE[format].w, SIZE[format].h]);
export const share = (box: Box, format: Format): number => { const [l, t, r, b] = inside(box, format); return Math.max(0, r - l) * Math.max(0, b - t) / (SIZE[format].w * SIZE[format].h); };          // of the picture
export const GROUND = 0.97;                                                         // a card over so much of the picture is only its colour
/** How much of the picture shows this thing: nothing if a later card hides it or if it is only a colour, and of the product what nothing else covers. */
export const part = (x: SeenThing, s: Seen, format: Format): number => {
  const all = share(x.flat ?? x.box, format), at = inside(x.box, format);
  return (x.kind === 'card' && all >= GROUND) || s.things.slice(s.things.indexOf(x) + 1).some(y => y.kind === 'card' && hides(y, at)) ? 0 : all * (1 - (x.lost ?? 0));
};
/** The same thing at another moment. Of what is there twice it is the one that stands nearest. */
export const again = <T extends Shown>(x: T, list: T[]): T | undefined => list.filter(y => y.id === x.id).sort((p, q) => away(p, x) - away(q, x))[0];
/** True if this lies over all of the box, so that nobody can see what was drawn there before. */
export const hides = (x: SeenThing, all: Box): boolean => x.o >= 0.9 && all.every((v, i) => (i < 2 ? x.box[i]! <= v + 0.5 : x.box[i]! >= v - 0.5))
  && (!x.corners || [0, 2].every(i => [1, 3].every(j => { const [l, , r] = lies([all[i]! - 0.5, all[j]! - 0.5, all[i]! + 0.5, all[j]! + 0.5], x); return l <= r; })));          // of something turned: over each of its corners

/** To one decimal, and never up: what is not enough must not look as if it were. */
export const down = (x: number): number => Math.floor(x * 10 + 1e-6) / 10;
export const sec = (t: number): string => t.toFixed(Math.abs(t * 10 - Math.round(t * 10)) < 0.05 ? 1 : 2);
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** All words of a text in one line. While it is being typed, `x.text` is only its beginning. */
export const wordsIn = (film: Film, x: SeenText): string => flat(film.texts[x.id]?.text ?? x.text);
/** A text by its own words, because nobody knows its id. */
export const quote = (text: string): string => { const t = [...flat(text)]; return `"${t.length > 48 ? `${t.slice(0, 46).join('').replace(/\s+\S*$/, '')} …` : t.join('')}"`; };
/** Anything in the picture by the name that a person knows. */
export const called = (film: Film, x: SeenText | SeenThing): string => ('text' in x ? quote(wordsIn(film, x)) : x.id === 'brand.logo' ? 'the logo' : film.moves[x.move ?? ''] ? `"${film.moves[x.move!]!.name}"` : x.kind === 'card' ? 'a card' : x.kind === 'icon' ? `the icon "${x.id.replace('icon ', '')}"` : `the photo "${x.id}"`);
export const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Where the one who repairs it has to change something: a place for op, or a file. */
export const source = (film: Film, scene: string, move?: string): string => (move && film.moves[move] ? `moves/${move} with op` : `scenes/${scene}.js`);
/** How something comes sooner. If its movement has begun already and the scene does not draw it yet, an earlier start changes nothing. */
const sooner = (film: Film, seen: Seen[], scene: string, move: string | undefined, by: number, name: string): string => {
  const m = film.moves[move ?? ''], first = m && seen.find(s => s.scene === scene && [...s.things, ...s.texts].some(x => x.move === move));
  return first && first.t > Math.max(m.at, film.scenes.find(x => x.id === scene)!.from) + 0.25 ? `Draw ${name} ${by.toFixed(1)} s earlier in scenes/${scene}.js: its movement has begun at ${sec(Math.max(0, m.at))} s, but the scene shows it only from ${sec(first.t)} s on` : `Let ${name} start ${by.toFixed(1)} s earlier (${source(film, scene, move)})`;
};
/** What helps a text that rests in the picture with full opacity although nobody can see it. More time does not. */
const hidden = (x: SeenText): string => (x.o < 0.6 || !x.settled || clear(x) ? '' : (x.lost ?? 0) > UNDER ? 'draw it after what lies on it, or keep the two apart' : x.contrast < DIFFERS ? 'give it another colour than what is behind it' : 'bring it into its card, whose edge cuts it off');
/** What lets a text rest long enough that never does. */
const rest = (film: Film, seen: Seen[], x: SeenText, scene: string, time: string): string => { const help = seen.flatMap(s => s.texts.filter(y => wordsIn(film, y) === wordsIn(film, x)).map(hidden)).find(Boolean); return help ? `Nobody can see it where it rests, so more time does not help: ${help} (scenes/${scene}.js).` : `Let it rest for ${time} s with full opacity (${source(film, scene, x.move)}).`; };
/** The same for the words of a text. Those of the brand kit stay as they are. */
export const wording = (film: Film, { id, role }: SeenText): string => (role === 'caption' ? `lines/${id.replace('caption ', '')} with op` : film.texts[id] && !id.startsWith('brand.') ? `texts/${id} with op` : 'brand/brand.json');

export interface Calm<T> { s: Seen; x: T; a: number; b: number }                    // a to b: how long it can be looked at around this moment
/** Everything in `list` that is clear and does not move faster than the eye can read. */
export function calm<T extends Shown>(film: Film, seen: Seen[], list: (s: Seen) => T[], sees = clear): Calm<T>[] {
  return seen.flatMap((s, i) => {
    const scene = film.scenes.find(x => x.id === s.scene)!, before = seen[i - 1], after = seen[i + 1];
    return list(s).filter(sees).flatMap((x): Calm<T>[] => {
      const beside = (other: Seen | undefined) => {                                 // the same thing one moment earlier or later
        if (other?.scene !== s.scene) return null;
        const near = again(x, list(other));
        return { t: other.t, there: !!near && sees(near), fast: !!near && away(near, x) > GLIDE * Math.abs(other.t - s.t) + 0.5 };
      };
      const p = beside(before), q = beside(after);
      return p?.fast || q?.fast ? [] : [{ s, x, a: !p ? scene.from : p.there ? p.t : s.t, b: q ? q.t : scene.to }];
    });
  });
}

// ---- 1: the film begins with something to look at

const LARGE = 0.08, SPECK = 0.01, EDGE = 0.03, DOT = 0.004, EMPTY = 0.5;            // shares of the picture, seconds. A square of 90 px, like the sign of a logo, is only a dot in it

/** True for what stands at the edge of a film and does not fill its picture: a note, and the small sign or a label that stands at the same place in another scene as well. */
function along(seen: Seen[], format: Format): (x: SeenText | SeenThing) => boolean {
  const small = (x: SeenText | SeenThing) => ('text' in x ? x.role === 'label' : x.id === 'brand.logo') && share(x.box, format) < EDGE, name = (x: SeenText | SeenThing) => ('text' in x ? x.text : x.id);
  const all = seen.flatMap(s => [...s.things, ...s.texts].filter(x => small(x) && clear(x)).map(x => ({ x, scene: s.scene })));
  return x => ('text' in x && x.role === 'note') || (small(x) && new Set(all.filter(y => name(y.x) === name(x) && away(y.x, x) < 8).map(y => y.scene)).size > 1);
}
/** What fills a picture at least a little: a text, or something larger than a dot. */
const fills = (s: Seen, format: Format, runs: (x: SeenText | SeenThing) => boolean): SeenText | SeenThing | undefined => [...s.things.filter(x => part(x, s, format) >= DOT), ...s.texts.filter(x => share(x.box, format) > 0)].find(x => clear(x) && !runs(x));
/** How `x`, which fills the picture at `s`, does so sooner. What is there already, but under something else, needs no earlier start. */
const reveal = (film: Film, seen: Seen[], s: Seen, x: SeenText | SeenThing, by: number, none: string, format: Format): string => {
  const name = film.moves[x.move ?? '']?.name, what = name ? `"${name}"` : none, before = seen[seen.indexOf(s) - 1];
  return before?.things.some(y => y.id === x.id && clear(y) && share(y.box, format) > 0 && !part(y, before, format)) ? `Let what lies on ${what} go ${by.toFixed(1)} s earlier (scenes/${before.scene}.js)` : sooner(film, seen, s.scene, x.move, by, what);
};
/** Names what stands in a picture that nothing fills, because a person sees more than an empty one. */
const only = (film: Film, seen: Seen[], format: Format): string => {
  const names = [...new Set(seen.flatMap(s => [...s.things.filter(x => x.kind !== 'card' && part(x, s, format) > 0), ...s.texts.filter(x => share(x.box, format) > 0)].filter(clear).map(x => called(film, x))))], all = [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ');
  return all && ` ${all[0]!.toUpperCase()}${all.slice(1)} alone ${names.length > 1 ? 'do' : 'does'} not fill a picture.`;
};

export function start(film: Film, seen: Seen[], format: Format): Result {
  const items: Finding[] = [], by = film.productBy, size = (x: { box: Box }) => share(x.box, format);
  const product = (s: Seen) => s.things.find(x => x.product && clear(x) && part(x, s, format) >= SPECK);

  const largest = Math.max(0, ...seen.filter(s => s.t < 2.001).flatMap(s => s.things.filter(clear).map(x => part(x, s, format))));
  if (largest < LARGE) items.push({ key: 'picture', at: 0, to: Math.min(2, film.duration), text: `the largest picture, icon or card covers ${down(largest * 100)} % of the picture, at least 8 % are needed.`, fix: `Begin with a large picture or card of the product instead of text (scenes/${film.scenes[0]?.id}.js).` });

  const runs = along(seen, format), any = (s: Seen) => fills(s, format, runs), begin = seen.find(any);
  if (begin && begin.t > EMPTY + 0.001) items.push({ key: 'empty', at: 0, to: begin.t, text: `there is no picture, card or text yet, at most ${EMPTY} s are allowed.${only(film, seen.filter(s => s.t < begin.t), format)}`, fix: `${reveal(film, seen, begin, any(begin)!, begin.t, 'the first one', format)}.` });

  const now = seen.findLast(s => s.t < by + 0.001), first = seen.find(product), next = seen.find(s => s.t > by && product(s));
  if (!Object.values(film.assets).some(a => a.product)) {
    items.push({ key: 'product', text: 'no picture is marked as the product, so nobody knows whether it is there in time.', fix: 'Write "product": true at every picture that shows the product: into assets/shots.json for a photo that `npx studio shoot` takes, and take it again, into assets/assets.json for a picture put in by hand.' });
  } else if (now && !product(now)) {
    const x = next && product(next)!, name = x && `"${film.moves[x.move ?? '']?.name ?? x.id}"`, under = now.things.find(y => y.product && clear(y) && size(y) >= SPECK);
    if (under) {                                                                     // it is there, but something else was drawn after it
      const over = now.things.slice(now.things.indexOf(under) + 1).find(y => y.kind === 'card' && hides(y, inside(under.box, format))), much = Math.floor((under.lost ?? 1) * 100);
      items.push({
        key: 'product', at: by, text: `the product has to be visible by now, but ${over ? called(film, over) : 'something'} lies on ${over || much > 99 ? 'all' : `${much} %`} of "${film.moves[under.move ?? '']?.name ?? under.id}"${next ? ` until ${sec(next.t)} s` : ''}.`,
        fix: `${next ? `Let it go ${(next.t - by).toFixed(1)} s earlier, or draw` : 'Draw'} the product after it${over ? '' : ': k.bg, k.fill, another picture and what a scene draws itself cover it'} (scenes/${now.scene}.js).`,
      });
    } else items.push({
      key: 'product', at: by,
      text: `the product has to be visible by now, but ${name ? `${name} is there only from ${sec(next!.t)} s on` : first ? 'it is gone already' : 'it never is'}.`,
      fix: name ? `${sooner(film, seen, next!.scene, x!.move, next!.t - by, name)}, or plan the product later (productBy with op).` : `Show it at second ${sec(by)}, large and in front of everything else (scenes/${now.scene}.js).`,
    });
  }
  return { found: `${first ? `product from ${sec(first.t)} s on` : 'no product'}, largest picture ${down(largest * 100)} %`, items };
}

const FIRST = 0.2;                                                                  // seconds. A text that starts with the film is there after 0.1 s

/** In a feed people decide with the first picture whether they stay, and it is the preview picture too. So something has to stand there that they can read, and a note such as "demo data" is not what the film says. */
export function says(film: Film, seen: Seen[], place: string | undefined): Result {
  const least = film.brand.rules.minText, there = (s: Seen) => s.texts.filter(x => x.role !== 'note' && clear(x) && x.size >= least - 0.5).sort((p, q) => q.size - p.size), large = (s: Seen) => there(s).filter(x => (x.ratio ?? 21) >= PALE), first = seen.find(s => large(s).length), x = first && large(first)[0]!;
  const why = 'People decide with it whether they stay, and it is the preview picture too', name = film.moves[x?.move ?? '']?.name, items: Finding[] = [], faint = seen[0] && there(seen[0])[0];
  const blind = seen.filter(s => s.scene === seen[0]!.scene && (!first || s.t < first.t)).flatMap(s => s.texts).find(y => y.role !== 'note' && y.size >= least - 0.5 && hidden(y)), help = blind ? hidden(blind) : '';
  if (place !== undefined && Object.hasOwn(PLACES, place) && PLACES[place]!.feed) {
    const until = first ? `, and people can read ${x === undefined || wordsIn(film, x) === (faint && wordsIn(film, faint)) ? 'it' : quote(wordsIn(film, x))} only from ${sec(first.t)} s on` : '';
    if (faint && first !== seen[0] && (!first || first.t > FIRST + 0.001)) items.push({ key: 'words', at: 0, ...(first ? { to: first.t } : {}), text: `the first picture has ${quote(wordsIn(film, faint))} only in pale letters, ${down(faint.ratio!).toFixed(1)} to 1 against their ground instead of at least ${PALE} to 1${until}. ${why}.`, fix: `Draw it in full colour from the first picture on (scenes/${seen[0]!.scene}.js). What gets darker letter by letter begins with letters that one can read already.` });
    else if (blind && (!first || first.t > FIRST + 0.001)) items.push({ key: 'words', at: 0, ...(first ? { to: first.t } : {}), text: `the first picture says nothing, ${quote(wordsIn(film, blind))} stands there, but nobody can see it. ${why}.`, fix: `${help[0]!.toUpperCase()}${help.slice(1)} (scenes/${seen[0]!.scene}.js).` });
    else if (first && x && first.t > FIRST + 0.001) items.push({ key: 'words', at: 0, to: first.t, text: `the first picture says nothing, ${quote(wordsIn(film, x))} can be read only from ${sec(first.t)} s on. ${why}.`, fix: `${sooner(film, seen, first.scene, x.move, first.t - 0.1, name ? `"${name}"` : 'it')}.` });
    if (!first && !faint && !blind && seen.some(s => s.texts.length)) items.push({ key: 'words', at: 0, text: `the first picture says nothing, because the film has no text of at least ${least} px that can be read, and a note does not count. ${why}.`, fix: `Write into it what the film is about: k.type in scenes/${film.scenes[0]?.id}.js.` });
  }
  return { found: first ? `first words at ${sec(first.t)} s` : '', items };
}

/** Stretches in the film in which nothing is there but what stands at its edge, or a dot: no picture, card, text or frame that one can see, and no change either, because what a scene draws past the kit is not noted. The beginning is a matter for `start`. */
export function blank(film: Film, seen: Seen[], format: Format): Result {
  const runs = along(seen, format), first = (s: Seen) => fills(s, format, runs), there = (s: Seen) => s.change >= MUCH || s.frames.some(f => f.o >= 0.6) || !!first(s);
  const items: Finding[] = [], begin = seen.findIndex(there); let from: number | undefined;
  for (const s of [...(begin < 0 ? [] : seen.slice(begin)), null]) {                 // null: the end of the film
    if (s && !there(s)) { from ??= s.t; continue; }
    const to = s?.t ?? film.duration, long = to - (from ?? to), by = Math.ceil((long - EMPTY) * 10 - 0.001) / 10, next = s && first(s);
    if (long > EMPTY + 0.001) items.push({
      key: `blank ${from}`, at: from!, to, text: `in ${film.scenes.filter(x => x.to > from! + 0.001 && x.from < to - 0.001).map(x => quote(x.name)).join(' and ')} the picture is empty for ${long.toFixed(1)} s, without any photo, card or text. At most ${EMPTY} s are allowed.${only(film, seen.filter(x => x.t > from! - 0.001 && x.t < to - 0.001), format)}`,
      fix: s ? `${next ? reveal(film, seen, s, next, by, 'what comes next', format) : sooner(film, seen, s.scene, undefined, by, 'what comes next')}. What a scene draws itself with k.ctx, k.fill or k.glow counts only while it changes the picture.`
        : `Let something stay in the picture up to the end (scenes/${film.scenes.at(-1)!.id}.js), or let the film end ${long.toFixed(1)} s earlier.`,
    });
    from = undefined;
  }
  return { found: '', items };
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
const TYPED = 5, LETTER = 0.003;                                                    // letters a second. A line that comes more slowly is a still picture, and one letter of it changes no more than this share of the picture
/** Texts that are typed so slowly that nobody takes it for a movement. */
const slow = (s: Seen): News[] => s.news.filter(n => n.steady && n.rate !== undefined && n.rate < TYPED - 1e-6);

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
    for (const { id, a, b, steady, rate } of all.values()) {
      if (id.startsWith('line ')) continue;
      if (steady) { if ((rate ?? TYPED) >= TYPED - 1e-6 && changed(a - NEAR, a + NEAR) > 0) out.push({ a, b }); continue; }
      const start = Math.max(from, a);
      if (changed(start, start + NEAR) >= SOME) out.push({ a: start, b: start, move: id });
      if (id !== 'pr') { for (const s of here) if (s.t > start + 0.001 && s.t < b + 0.101 && s.change >= MUCH) out.push({ a: s.t - 0.1, b: Math.min(s.t, b), move: id }); }
      else if (b < to - 0.05 && changed(b - NEAR, b + 0.1) >= SOME) out.push({ a: b, b });
    }
    here.forEach((s, i) => {
      const old = here[i - 1], letters = slow(s).map(n => n.id), some = (x: Shown) => clear({ ...x, o: x.o + 0.5 });          // from a tenth of its opacity on one sees it coming
      const stays = (x: Shown) => letters.includes(`typed ${x.id}`) || [...old!.things, ...old!.texts].some(y => y.id === x.id && some(y) && away(x, y) <= GLIDE / 10);
      if (old && (s.change >= CAMERA || (s.change >= SOME && [...s.things, ...s.texts].some(x => some(x) && !stays(x))))) out.push({ a: old.t, b: s.t });
    });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** What begins between two moments although nothing changes in the picture: it is covered, cut off, or in the colour of its ground. What begins before its scene does so on purpose. */
function unseen(film: Film, seen: Seen[], from: number, to: number): { at: number; name: string }[] {
  const all = new Map(seen.flatMap(s => s.news.filter(n => !n.steady && !n.id.endsWith(' end') && n.a > Math.max(from + 0.05, film.scenes.find(x => x.id === s.scene)!.from - 0.001) && n.a < to - 0.05).map(n => [n.a, { at: n.a, name: film.moves[n.id] ? `"${film.moves[n.id]!.name}"` : 'a movement' }] as const)));
  return [...all.values()].filter(({ at }) => seen.reduce((n, s) => n + (s.t > at + 0.001 && s.t < at + NEAR + 0.001 ? s.change : 0), 0) < SOME).sort((x, y) => x.at - y.at).slice(0, 2);
}

export function pace(film: Film, seen: Seen[]): Result {
  const items: Finding[] = [], mark = 'or mark the time as reading time (holds with op)', rule = `New is what comes, goes or travels (k.mo), is typed (k.typed, from ${TYPED} letters a second on) or drawn (k.outline, k.line), and the start and the end of a k.pr. A slow zoom is not.`;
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
        fix: `${when ? `Look there first: it is not drawn yet, covered, cut off at the edge of its card, or has the colour of its ground (npx studio look ${film.id} --at ${sec(lost[0]!.at + 0.3)}). Otherwise: ` : ''}${move ? `Let "${move.name}" start ${(time - WAIT).toFixed(1)} s earlier (moves/${e.move} with op), ${mark}.` : `Let something new come ${late > soon + 0.05 ? `at ${sec(soon)} s and then at least every ${WAIT} s` : late > soon - 0.05 ? `at ${sec(soon)} s` : `between ${sec(late)} and ${sec(soon)} s`}, ${mark}.`}${items.length ? '' : ` ${rule}`}`,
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

/** Where a place of a photo, `v` on the way across or down (`i`), was when the whole photo lay somewhere else. */
export const follow = (v: number, i: number, now: Box, then: Box): number => { const k = i % 2; return then[k]! + (v - now[k]!) / (now[k + 2]! - now[k]!) * (then[k + 2]! - then[k]!); };

const STILL = 1 / 3, STOP = 1.5, CREEP = 2;                                          // the share of the film and the seconds in one piece in which nothing may move, and the pixels a second from which on people see that something does. The slowest approach of the good films has 2.7, a zoom by 1 % in ten seconds has 1

/** Where nothing moves that one could see, reading times included. People take that for a photo and go on. The last picture may stand, but it counts for the whole. */
export function life(film: Film, seen: Seen[], format: Format): Result {
  const list = (s: Seen) => [...s.things.filter(x => part(x, s, format) >= SPECK), ...s.texts.filter(x => share(x.box, format) > 0)].filter(clear) as (SeenText & SeenThing)[];
  /** How far something has moved where one sees it: its edges in the picture, and of a photo the outermost places that are shown. */
  const moved = (x: SeenThing, y: SeenThing) => { const at = inside(x.box, format); return Math.max(...at.map((v, i) => Math.max(v === x.box[i] ? Math.abs(v - y.box[i]!) : 0, x.whole && y.whole ? Math.abs(v - follow(v, i, x.whole, y.whole)) : 0))); };
  /** Something is typed or draws itself, and one sees it. */
  const drawn = (s: Seen) => s.news.some(n => n.steady && !slow(s).includes(n)) && seen.some(x => x.scene === s.scene && Math.abs(x.t - s.t) < NEAR && x.change > 0);
  const steps = (s: Seen, old: Seen) => list(s).map(x => { const y = again(x, list(old)); return !y || Math.abs(x.o - y.o) >= 0.01 ? Infinity : moved(x, y) / (s.t - old.t); });
  const stops: { a: number; b: number; s: Seen; creeps: boolean; rate?: number }[] = [];
  seen.forEach((s, i) => {
    const old = seen[i - 1], last = stops.at(-1), next = seen[i + 1], [typed] = slow(s); if (old?.scene !== s.scene || s.change >= (typed ? LETTER : SOME) || drawn(s)) return;
    const fast = Math.max(0, ...steps(s, old)); if (fast >= CREEP - 1e-6) return;
    const b = next?.scene === s.scene ? s.t : film.scenes.find(x => x.id === s.scene)!.to, now = last?.s.scene === s.scene && last.b > old.t - 0.001 ? last : { a: old.t, b, s, creeps: false };                 // up to a change of scene the last picture stands
    Object.assign(now, { b, creeps: now.creeps || fast > 0.1, ...(typed ? { rate: typed.rate } : {}) }); if (now !== last) stops.push(now);
  });
  const all = stops.reduce((n, x) => n + x.b - x.a, 0), long = [...stops].sort((p, q) => q.b - q.a - p.b + p.a), percent = Math.round(all / film.duration * 100), when = ({ a, b }: { a: number; b: number }) => `${sec(a)} to ${sec(b)} s`;
  /** So much nearer that its edges move by three pixels a second. */
  const fix = (s: Seen) => {
    const x = list(s).sort((p, q) => share(q.box, format) - share(p.box, format)).find(x => !('text' in x)) ?? list(s)[0], { from, to } = film.scenes.find(y => y.id === s.scene)!, wide = x ? Math.max(x.box[2] - x.box[0], x.box[3] - x.box[1]) : Infinity;
    return `Let ${x ? called(film, x) : 'the largest card'} come nearer very slowly: { ...m, s: m.s * k.lerp(1, ${Math.max(1.04, Math.ceil(100 + 600 * (to - from) / wide) / 100).toFixed(2)}, k.pr(t, k.from, k.to)) } (scenes/${s.scene}.js). If it stays in the next scene, let it begin there where it ends here.`;
  };
  const why = (list: typeof stops) => { const { rate } = list.find(x => x.rate) ?? {}; return `${list.some(x => x.creeps) ? ` What moves there moves by less than ${CREEP} px a second, and nobody sees that.` : ''}${rate ? ` A line is typed there, but only ${down(rate)} letters a second, from ${TYPED} on it counts.` : ''}`; };
  const items = stops.filter(x => x.b - x.a > STOP + 0.05 && x.b < film.duration - 0.01).map((x): Finding => ({ key: `still ${x.a}`, at: x.a, to: x.b, text: `nothing moves for ${(x.b - x.a).toFixed(1)} s, at most ${STOP} s are allowed. Reading times count too.${why([x])}`, fix: fix(x.s) }));
  if (all > film.duration * STILL + 0.05) items.push({ key: 'still', text: `nothing moves at all for ${all.toFixed(1)} s of ${film.duration.toFixed(1)} s (${percent} %), at most a third is allowed. Reading times count too. The longest pieces: ${long.slice(0, 3).map(when).join(', ').replace(/, ([^,]*)$/, ' and $1')}.${items.length ? '' : why(stops)}`, fix: fix(long[0]!.s) });
  return { found: `${percent} % without any movement`, items };
}

// ---- 4: people have time to read

/** What people have to read. A label or a button in a picture may be short, small or gone at once. */
export const ROLES: SeenText['role'][] = ['headline', 'cta', 'note'];
/** Texts that have to be free and complete. The address is a label, but whoever cannot read it does not find the company. */
export const vital = ({ id, role }: Pick<SeenText, 'id' | 'role'>): boolean => ROLES.includes(role) || id === 'brand.url';

const TITLE = 0.7;                                                                  // of the size of the headlines. In good films a label beside them is at most three fifths as large
/** A label that is set like a headline is one for people, so the rules for headlines go for it as well. The same is true for the words of the program and for a label on a card if they are as large as the headlines of the film. */
export function titled(film: Film, seen: Seen[]): Seen[] {
  const sizes = new Map<string, { size: number; head: boolean }>();
  for (const s of seen) for (const x of s.texts) if (x.settled && clear(x) && x.role !== 'caption') sizes.set(x.id, { size: Math.max(x.size, sizes.get(x.id)?.size ?? 0), head: x.role === 'headline' });
  const all = [...sizes.values()], heads = all.some(x => x.head) ? all.filter(x => x.head) : all.filter(x => x.size >= film.brand.rules.minText * 1.5), middle = heads.map(x => x.size).sort((a, b) => a - b)[(heads.length - 1) >> 1] ?? Infinity;
  const large = (x: SeenText) => (x.role === 'label' || x.role === 'ui') && !x.id.startsWith('brand.') && (sizes.get(x.id)?.size ?? 0) >= middle * (x.role === 'label' && !x.card ? TITLE : 1) - 0.5;
  return seen.map(s => (s.texts.some(large) ? { ...s, texts: s.texts.map(x => (large(x) ? { ...x, role: 'headline' as const } : x)) } : s));
}
/** Says why a rule for headlines goes for a text that is called something else. Of two texts it names the one. */
export const although = (film: Film, ...texts: SeenText[]): string => {
  const own = (x: SeenText) => film.texts[x.id]?.role, x = texts.find(x => own(x) && own(x) !== x.role && !x.id.startsWith('brand.'));
  return x ? ` ${texts.length > 1 ? quote(wordsIn(film, x)) : 'It'} is ${own(x) === 'ui' ? 'a text of the program' : `a ${own(x)}`}, but so large that people take it for a headline, so it counts as one.` : '';
};
/** 17 characters a second is the usual speed of subtitles, spaces count. One word of up to twelve is seen with one look, and there only its letters and digits count. */
export const needed = (text: string): { n: number; need: number } => { const one = !/\s/.test(text), n = one ? text.match(/[\p{L}\p{N}]/gu)?.length ?? 0 : [...text].length; return { n, need: Math.min(0.3 + n / 17, one && n <= 12 ? 0.6 : Infinity) }; };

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
    const { n, need } = needed(text), more = need - best, fits = Math.floor((best - 0.3) * 17), { to: end, name } = film.scenes.find(y => y.id === s.scene)!, where = source(film, s.scene, x.move), late = b > end - 0.05;
    if (more <= 0.05) return [];
    if (!best) return [{ key: text, at: a, text: `${quote(text)} is never clear and still, its ${n} characters need ${need.toFixed(1)} s.${although(film, x)}`, fix: rest(film, seen, x, s.scene, need.toFixed(1)) }];
    const under = seen.some(v => v.scene === s.scene && Math.abs(v.t - b) < 0.001 && v.texts.some(y => words(y) === text && y.o >= 0.6 && (y.lost ?? 0) > UNDER));          // it stays, and something comes over it
    // Whatever stands there directly before would lie under it. Then the time comes from the scene beside it.
    const taken = late && seen.some(v => v.scene === s.scene && v.t < a - 0.01 && v.t > a - more - 0.3 && v.texts.some(y => ROLES.includes(y.role) && words(y) !== text && y.o > 0.2 && common(y.box, x.box).every((e, i, on) => (i < 2 ? e < on[i + 2]! : true)))), beat = 60 / film.bpm, step = +(Math.ceil(more / beat - 0.01) * beat).toFixed(2), next = film.scenes[film.scenes.findIndex(y => y.id === s.scene) + 1];
    const how = taken ? `Do not let it start earlier, because another text stands there until then. Let ${quote(name)} end ${step} s later${next ? ` and take that from the scene after it (scenes/${s.scene}/to and scenes/${next.id}/from with op)` : `, and the film as well (scenes/${s.scene}/to and duration with op)`}` : under ? `Let what lies on it come ${more.toFixed(1)} s later (scenes/${s.scene}.js)` : late ? sooner(film, seen, s.scene, x.move, more, 'it') : `Let it stay ${more.toFixed(1)} s longer (${where})`;
    return [{ key: text, at: a, to: b, text: `${quote(text)} can be read for ${down(best).toFixed(1)} s, its ${n} characters need ${need.toFixed(1)} s.${although(film, x)}`, fix: `${how}${fits >= 12 && /\s/.test(text) ? `, or shorten it to ${fits} characters (${wording(film, x)})` : ''}.` }];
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
    if (b - a < 0.05) return [{ key: `end ${text}`, at: a, text: `${quote(text)} never rests in the last scene, at least ${CLOSE} s are needed.`, fix: rest(film, seen, x, s.scene, `${CLOSE}`) }];
    return [{ key: `end ${text}`, at: a, to: b, text: `${quote(text)} rests for only ${(b - a).toFixed(1)} s in the last scene, at least ${CLOSE} s are needed.`, fix: `${b > last.to - 0.05 ? sooner(film, seen, s.scene, x.move, more, name ? `"${name}"` : 'it') : `Let ${name ? `"${name}"` : 'it'} stay ${more.toFixed(1)} s longer (${where})`}, or let the film end ${more.toFixed(1)} s later (scenes/${last.id}/to and duration with op).` }];
  });
  const what = [[...all.values()].some(v => v.x.role === 'cta') ? 'button' : '', [...all.keys()].some(k => url && k.toLowerCase().includes(url)) ? 'address' : ''].filter(Boolean);
  return { found: what.length ? `${what.join(' and ')} rest${what.length > 1 ? '' : 's'} for ${down(Math.min(...[...all.values()].map(v => v.b - v.a))).toFixed(1)} s at the end` : '', items };
}

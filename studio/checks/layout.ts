// Checks 2 and 8, all about places: what does not stay where it was when the scene changes, and how much of the picture is used.
import { PRESETS } from '../engine/presets.ts';
import type { Box, Seen, SeenText, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { again, away, called, clear, common, count, GROUND, inside, part, quote, share } from './pace.ts';
import { free, PLACES } from './places.ts';
import type { Finding, Result } from './finding.ts';

// ---- 2: what stays in the picture does not jump

const HOP = 3, CLEARLY = 0.1, ALIKE = 0.05, GROWN = 1.2;                            // pixels, shares of the larger side, and how many times as large something is at least that has clearly changed its size
type One = SeenText | SeenThing;

/** What stands on both sides of a change of scene a little beside its old place: it looks as if the film had stumbled. It has to stay exactly, or to change clearly.
 *  A photo is the same if it has the same name, a text also if it has the same words. A card goes by its place, because every scene has names of its own.
 *  `cuts`: the last picture before each change, and the first one after it. */
export function hops(film: Film, seen: Seen[], format: Format, cuts: [Seen, Seen][]): Result {
  const items = cuts.flatMap(([a, b]): Finding[] => {
    const from = film.scenes.find(x => x.id === b.scene)!, before = all(a, format), after = all(b, format), done: Box[] = [];
    /** How far it moves there in a tenth of a second. What flies may be a third of that further, as in the next picture of a film. */
    const speed = (x: One, s: Seen) => {
      const other = seen.filter(o => o.scene === s.scene && Math.abs(o.t - s.t) > 0.05).sort((p, q) => Math.abs(p.t - s.t) - Math.abs(q.t - s.t))[0], y = other && again(x, all(other, format)); return y ? away(x, y) / Math.abs(other!.t - s.t) / 10 : 0;
    };
    return before.sort((p, q) => size(q.box) - size(p.box)).flatMap((x): Finding[] => {
      const same = (y: One) => y.id === x.id || ('text' in x && 'text' in y && y.text === x.text), card = !('text' in x) && x.kind === 'card', now = after.filter(y => (card ? !('text' in y) && y.kind === 'card' : same(y)));
      const y = card || now.length === before.filter(same).length ? now.sort((p, q) => away(p, x) - away(q, x))[0] : undefined;
      if (!y || done.some(d => x.box.every((v, i) => (i < 2 ? v >= d[i]! - 0.5 : v <= d[i]! + 0.5)))) return [];
      const most = card && y.id !== x.id ? ALIKE : CLEARLY, slack = HOP + Math.max(speed(x, a), speed(y, b)) / 3, [p, q] = [(x as SeenThing).whole, (y as SeenThing).whole];
      const part = !!p && !!q && beside(p, q, most, slack), place = !(p && q && !part && far(p, q) > slack) && beside(x.box, y.box, most, slack); if (!part && !place) return [];
      done.push(x.box);
      const m = film.moves[y.move ?? ''], late = m ? m.at + PRESETS[m.preset].dur - from.from : 0, [l, t, r, u] = x.box, n = Math.round, file = `scenes/${b.scene}.js`, was = `scenes/${a.scene}.js`;
      return [{
        key: `hop ${b.scene} ${x.id}`, at: from.from, text: `at the change to ${quote(from.name)} ${called(film, y)} jumps: ${place ? how(x.box, y.box) : how(p!, q!)}.`,
        fix: m && m.at <= from.from && late > 0.01 ? `Let "${m.name}" start ${late.toFixed(1)} s earlier (moves/${y.move} with op), then it has arrived when the scene begins.`
          : `Let it begin in ${file} ${place ? `where ${was} ends: its middle at x ${n((l + r) / 2)}, y ${n((t + u) / 2)}, and ${n(r - l)} px wide` : `${how(q!, p!)}, then it stands where ${was} ends`}. Or let it change clearly, by a fifth of its size or more.`,
      }];
    });
  });
  return { found: items.length ? `${count(items.length, 'thing')} jump${items.length > 1 ? '' : 's'}` : '', items };
}
const size = ([l, t, r, b]: Box): number => (r - l) * (b - t);
const far = (p: Box, q: Box): number => Math.max(...p.map((v, i) => Math.abs(v - q[i]!)));
/** At least two edges are somewhere else, but not far: by less than `most` of the larger side. If it is only one, something got longer. The same thing at nearly the same place, but a little larger or smaller, is a stumble as well, up to a fifth of its size. */
function beside(p: Box, q: Box, most: number, slack: number): boolean {
  const [w, h, W, H] = [p[2] - p[0], p[3] - p[1], q[2] - q[0], q[3] - q[1]], side = Math.max(w, h), off = Math.max(Math.abs(p[0] + p[2] - q[0] - q[2]), Math.abs(p[1] + p[3] - q[1] - q[3])) / 2;
  if (p.filter((v, i) => Math.abs(v - q[i]!) > slack).length < 2) return false;
  return far(p, q) < side * most || (most === CLEARLY && Math.abs(W / w - H / h) < 0.01 && Math.max(W / w, w / W) < GROWN && off < side * most);
}
/** Everything that one can see and that has a place of its own. */
const all = (s: Seen, format: Format): One[] => [...s.things.filter(x => x.kind !== 'icon' && part(x, s, format) > 0), ...s.texts].filter(clear);
/** From one place to the other, in words. */
function how(p: Box, q: Box): string {
  const [w, h, W, H] = [p[2] - p[0], p[3] - p[1], q[2] - q[0], q[3] - q[1]], [dx, dy] = [(q[0] + q[2] - p[0] - p[2]) / 2, (q[1] + q[3] - p[1] - p[3]) / 2], px = (d: number, more: string, less: string) => (Math.abs(d) < 0.5 ? '' : `${Math.round(Math.abs(d))} px ${d > 0 ? more : less}`);
  const z = W / w - 1, grown = Math.abs(W / w - H / h) < 0.01 ? [Math.abs(z) < 0.002 ? '' : `${+Math.abs(z * 100).toFixed(1)} % ${z > 0 ? 'larger' : 'smaller'}`] : [px(W - w, 'wider', 'narrower'), px(H - h, 'higher', 'less high')];
  return [px(dx, 'to the right', 'to the left'), px(dy, 'down', 'up'), ...grown].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
}

// ---- 8: the picture is used

const FILLS: Record<Format, [width: number, height: number]> = { tall: [0.75, 0.55], wide: [0.65, 0.6] }, ASIDE = 45, OFTEN = 1 / 4;          // shares of the picture, pixels beside its middle, and the share of the time in which it may be more. Good tall films use 57 % of the height and more, those with an empty lower third at most 51 %
const ALONE = 1.5, HALF = 0.5;                                                      // a scene that is on for so many seconds has to fill so much of what the film has to fill. Good films have 0.8 and more in every scene
const THIN = 24, MIDDLE = 0.05, EMPTY = 0.4;                                        // a card of so few pixels is only a line. So far beside the middle of the height is still the middle. And so much of a card or a screen may be empty at one end: good screens of phones had 37 %, cards that were only stretched 42 % and more

/** From the first to the last pixel on which one sees something, on average over the film. The free part of a place is a limit for texts, not a frame for the picture: whoever puts everything into it leaves a third empty.
 *  Where something flies it says nothing, and a line that stands alone in the picture, or with the logo, is a statement and no empty picture. A photo may fill all of it. */
export function used(film: Film, seen: Seen[], format: Format, place: string | undefined): Result {
  const { w: W, h: H } = SIZE[format], [least, low] = FILLS[format], all = seen.flatMap(s => {
    /** A card and a photo of a screen end with the last thing on them, if there is much more of them than a margin. */
    const shown = (x: SeenThing): Box => { const [l, t, r, b] = inside(x.flat ?? x.box, format); if (x.flat) return [l, t, r, b]; const [up, down] = (x.kind === 'card' || film.assets[x.id]?.words?.length) && x.empty ? x.empty.map(n => (n > (b - t) * EMPTY ? n : 0)) : [0, 0]; return [l, t + up!, r, b - down!]; };
    const thick = ([l, t, r, b]: Box) => Math.min(r - l, b - t) >= THIN - 0.5, things = s.things.filter(x => x.kind !== 'icon' && clear(x) && !(x.kind === 'card' && share(x.box, format) >= GROUND) && thick(inside(x.flat ?? x.box, format)));
    const texts = s.texts.filter(clear), boxes = [...things.map(shown), ...texts.map(x => inside(x.card ? common(x.box, x.card) : x.box, format))].filter(([l, t, r, b]) => r > l && b > t);
    if (!things.some(x => x.id !== 'brand.logo') || !boxes.length) return [];
    const [l, t, r, b] = boxes.reduce((p, q): Box => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]), w = (r - l) / W, h = (b - t) / H, off = (l + r - W) / 2;
    // A product that stands free in the middle is as large as its shape lets it be. A card and a piece of a screen can have any shape.
    const main = things.reduce((p, q) => (size(q.box) > size(p.box) ? q : p)), free = main.kind === 'picture' && !film.assets[main.id]?.words?.length && Math.abs(off) <= ASIDE && Math.abs(t + b - H) / 2 <= H * MIDDLE;
    return free && (w >= least) !== (h >= low) ? [] : [{ scene: s.scene, product: things.some(x => x.product), rests: [...things, ...texts].every(x => x.settled), w, h, off }];
  });
  const rest = all.some(x => x.rests) ? all.filter(x => x.rests) : all, mean = (list: typeof all, k: 'w' | 'h') => list.reduce((n, x) => n + x[k], 0) / list.length, percent = (n: number) => Math.floor(n * 100 + 1e-6), items: Finding[] = []; if (!rest.length) return { found: '', items };
  const [w, h] = [mean(rest, 'w'), mean(rest, 'h')], known = place !== undefined && Object.hasOwn(PLACES, place), only = `only texts have to stay ${known ? format === 'tall' ? `above y ${free(place, film.brand.rules.safe)[0]![3]}` : `in the free part of ${place}` : 'in the free part'}`;
  const scenes = film.scenes.flatMap(({ id, name, from, to }) => { const here = rest.filter(x => x.scene === id); return here.length ? [{ id, name, from, to, w: mean(here, 'w'), h: mean(here, 'h'), product: here.some(x => x.product) }] : []; });
  if (w < least - 1e-6 || h < low - 1e-6) {
    const missing = [w < least - 1e-6 ? ['width', w, least] as const : null, h < low - 1e-6 ? ['height', h, low] as const : null].filter(x => x !== null);
    const [empty] = [...scenes].sort((p, q) => Number(q.product) - Number(p.product) || p.w * p.h - q.w * q.h);          // where the product stands there is something to make larger
    items.push({
      key: 'used', text: `what one sees takes only ${missing.map(([side, n]) => `${percent(n)} % of the ${side}`).join(' and ')} of the picture, at least ${missing.map(([, , n]) => `${percent(n)} %`).join(' and ')} are needed. Scene by scene: ${scenes.map(x => `${x.id} ${percent(x.w)} x ${percent(x.h)} %`).join(', ')}.`,
      fix: `Make photos and texts larger, not only the cards around them: an empty card fills nothing. ${format === 'tall' ? 'Give cards and photos x 540 and up to 950 px of width, and let the one with the product run on down to the lower edge' : 'Cards and photos may reach from x 120 to 1800 and run on over the edges'}: ${only}. Begin with scenes/${empty!.id}.js.`,
    });
  } else for (const x of scenes.filter(x => x.w * x.h < least * low * HALF - 1e-6 && x.to - x.from > ALONE - 0.01)) items.push({          // the average hides an empty scene in a full film
    key: `used ${x.id}`, at: x.from, to: x.to, text: `in ${quote(x.name)} what one sees takes only ${percent(x.w)} x ${percent(x.h)} % of the picture. The whole film needs ${percent(least)} x ${percent(low)} %, and a single scene at least half of that.`,
    fix: `Let photos, cards and texts in scenes/${x.id}.js take ${(Math.ceil(least * low * HALF / x.w / x.h * 10) / 10).toFixed(1)} times as much of the picture, larger or spread over more of it: ${only}.`,
  });
  const aside = rest.filter(x => Math.abs(x.off) > ASIDE + 0.5).sort((p, q) => p.off - q.off), off = aside[Math.floor(aside.length / 2)];
  if (format === 'tall' && off && aside.length > rest.length * OFTEN + 1e-6) items.push({
    key: 'middle', text: `the middle of what one sees is ${Math.round(Math.abs(off.off))} px ${off.off < 0 ? 'left' : 'right'} of the middle of the picture for ${Math.round(aside.length / rest.length * 100)} % of the time, at most ${ASIDE} px are allowed for more than a quarter of it.`,
    fix: `Give cards, photos and the last picture x 540 (in scenes/${off.scene}.js, or in the moves with op): ${only}${known ? `, and left of x ${free(place, film.brand.rules.safe)[0]![2]}` : ''}.`,
  });
  return { found: `picture used on ${percent(w)} x ${percent(h)} %`, items };
}

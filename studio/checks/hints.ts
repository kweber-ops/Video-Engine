// What stands in the way when people want to read: lines that an edge cuts off, texts that nearly touch something, words that are too small.
// Part of it is wrong for sure and makes check 8 red. The rest can be wanted, so it is a hint: not red, but somebody should look.
import type { Box, Seen, SeenText, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { careless } from './craft.ts';
import { lasting, type Finding } from './finding.ts';
import { AIR, hard, inked, level, same } from './kit.ts';
import { although, called, clear, common, GROUND, grown, hides, inside, lies, part, quote, share, solid, source, vital, within, wordsIn } from './pace.ts';
import { outside, PLACES } from './places.ts';
import { LEAST, naming, photos, wholeOf, type Line, type Shown } from './words.ts';

type Fault = Finding & { red?: boolean };
const SIDE = ['left', 'upper', 'right', 'lower'] as const;

/** With the place no advice sends a text out of its free part. */
export function faults(film: Film, seen: Seen[], format: Format, place?: string): { items: Finding[]; hints: Finding[] } {
  const all = [...lasting([...tight(film, seen), ...shut(film, seen, format), ...cuts(film, seen, format), ...upon(film, seen, format, place)], seen), ...unclear(film, seen, format), ...hollow(film, seen, format), ...pasted(film, seen, format), ...lasting(crossing(film, seen, format), seen, 0.15), ...careless(film, seen, format)] as Fault[], red = new Set(all.filter(f => f.red).map(f => f.key));
  return { items: all.filter(f => f.red), hints: all.filter(f => !red.has(f.key)) };
}

// ---- texts and what stands beside them

const TOUCH = 10, BEST = 40;                                                        // pixels between a text and what stands beside it: less is wrong, less than AIR is worth a look, and this looks good
/** Large letters need more air beside a card or a picture than small ones. */
const airOf = (x: SeenText, y: SeenText | SeenThing): number => ('text' in y || y.corners || x.role !== 'headline' ? AIR : Math.min(48, Math.max(AIR, x.size * 0.4)));

/** Cards, and the pictures that lie on none of them: nobody sees where a photo ends that has the colour of its card. */
const edged = (s: Seen): SeenThing[] => s.things.filter((x, i) => x.kind !== 'icon' && !s.things.slice(0, i).some(c => c.kind === 'card' && within(x.box, grown(c.box, 0.5))));
/** How far a text is from something turned, below zero if they run into each other: by so much its box may grow until it meets it. More than AIR and less than its own size say nothing. */
const until = (x: { box: Box; size: number }, y: SeenThing): number => { let by = AIR; for (; by > -x.size; by--) { const [l, t, r, b] = lies(grown(x.box, by), y); if (r <= l || b <= t) break; } return by; };

/** A letter lies on the logo, or right on an icon, whose lines keep away from the edge of its box. */
const crossed = (x: SeenText, y: SeenThing): boolean => {
  const icon = y.kind === 'icon', box = icon ? grown(y.box, (y.box[0] - y.box[2]) / 12) : hard(y), much = icon ? x.size / 4 : 0;
  return (icon || y.id === 'brand.logo') && inked(x).some(i => { const [l, t, r, b] = common(i, box); return r - l > much && b - t > much; });
};
/** What one can change to move these: their entries in moves, or else the scene. */
const both = (film: Film, scene: string, ...moves: (string | undefined)[]): string => { const list = [...new Set(moves.filter(m => film.moves[m ?? '']))]; return list.length ? `${list.map(m => `moves/${m}`).join(' or ')} with op` : `scenes/${scene}.js`; };

/** Texts that rest beside a card, a picture or another text with hardly any air. What lies on something, or runs far into it, is a matter for `safe`, but not the logo and an icon: no text looks good on them. On a card only the other texts count. */
function tight(film: Film, seen: Seen[]): Fault[] {
  return seen.flatMap(s => {
    const texts = s.texts.filter(x => x.settled && vital(x) && clear(x) && level(x)), things = [...edged(s), ...s.things.filter(x => x.kind === 'icon')].filter(x => x.settled && x.o >= 0.9);
    /** Two rows of one headline: as high as each other, and with the same edge or the same middle. */
    const rows = (p: SeenText, q: SeenText) => p.role === q.role && Math.abs(p.size - q.size) < p.size * 0.35 && [p.box[0] - q.box[0], p.box[2] - q.box[2], p.box[0] + p.box[2] - q.box[0] - q.box[2]].some(d => Math.abs(d) < p.size * 0.3);
    return texts.flatMap((x, n) => [...(x.card ? [] : things), ...texts.slice(n + 1).filter(y => same(x.card, y.card) && !rows(x, y))].flatMap((y): Fault[] => {
      const sure = 'text' in y || y.kind === 'card' || y.id === 'brand.logo' || !!film.assets[y.id]?.words, turned = !('text' in y) && !!y.corners, box = 'text' in y ? y.box : hard(y);          // of a picture that is no photo of a screen nobody knows whether its edges can be seen
      const [l, t, r, b] = x.box, [p, q, u, v] = box, gap = turned ? until(x, y as SeenThing) : Math.max(p - r, l - u, q - b, t - v), on = common(x.box, box), air = airOf(x, y), icon = !('text' in y) && y.kind === 'icon', sign = !('text' in y) && crossed(x, y);
      if (!sign && (icon || gap >= air - 0.5 || ((sure || turned) && gap < -x.size / 4) || (!turned && p <= l && q <= t && u >= r && v >= b))) return [];
      if (!sign && !turned && Math.min(on[2] - on[0], on[3] - on[1]) > -AIR && Math.max(on[2] - on[0], on[3] - on[1]) < x.size / 4) return [];                  // only the corners meet
      if (!('text' in y) && s.things.slice(s.things.indexOf(y) + 1).some(z => z.kind === 'card' && hides(z, common(box, [l - AIR, t - AIR, r + AIR, b + AIR])))) return [];       // its edge lies under something else
      const name = called(film, y), px = Math.round(gap);
      return [{
        key: `tight ${s.scene} ${x.id} ${y.id}`, at: s.t, size: -gap, red: sure && px < TOUCH, text: `${px > 0 ? `there are only ${px} px between ${quote(wordsIn(film, x))} and ${name}.` : !px ? `${quote(wordsIn(film, x))} and ${name} touch each other.` : `${quote(wordsIn(film, x))} and ${name} run into each other by ${-px} px.`}${although(film, x, ...('text' in y ? [y] : []))}`,
        fix: `Move one of them ${Math.round(Math.max(BEST, air)) - px} px away (${both(film, s.scene, x.move, y.move)})${icon ? `, or let the icon be only a ground: k.alpha(its colour, 0.15) (scenes/${s.scene}.js)` : ''}.`,
      }];
    }));
  });
}

/** The logo rests, and something that is drawn later lies on a part of it. What is gone completely was wiped away. */
function shut(film: Film, seen: Seen[], format: Format): Fault[] {
  return seen.flatMap(s => s.things.filter(x => x.id === 'brand.logo' && x.settled && clear(x)).flatMap(x => {
    const later = s.things.slice(s.things.indexOf(x) + 1).filter(y => y.o >= 0.9 && y.id !== x.id), [l, t, r, b] = x.box, size = b - t;
    return later.some(y => hides(y, x.box)) ? [] : edged(s).filter(y => y.settled && later.includes(y)).flatMap((y): Fault[] => {
      const [p, q, u, v] = hard(y), gap = Math.round(y.corners ? until({ box: x.box, size }, y) : Math.max(p - r, l - u, q - b, t - v)), on = y.corners ? lies(x.box, y) : common(x.box, hard(y));
      return gap > -size / 10 ? [] : [{
        key: `shut ${s.scene} ${y.id}`, at: s.t, size: -gap, red: y.kind === 'card' || !!film.assets[y.id]?.words, text: `${Math.round(100 * share(on, format) / share(x.box, format))} % of the logo cannot be seen, because ${called(film, y)} lies on it.`,
        fix: `Keep the two apart: move one of them ${BEST - gap} px away (${both(film, s.scene, x.move, y.move)}).`,
      }];
    });
  }));
}

const ROUGH = 0.15;                                                                 // so uneven is the ground of a text that lies on other words. An area that covers most of them makes it even
const plain = (x: string): string => x.replace(/\s+/g, ' ').trim();

/** Texts of the film that rest on words of a photo, whatever they are: then nobody can read the one or the other. */
function upon(film: Film, seen: Seen[], format: Format, place?: string): Fault[] {
  const fits = (x: Box) => (place !== undefined && Object.hasOwn(PLACES, place) ? !outside(place, x, film.brand.rules.safe).length : x[1] >= 0 && x[3] <= SIZE[format].h);
  return seen.flatMap(s => s.texts.filter(x => x.settled && clear(x) && (x.rough ?? 0) > ROUGH).flatMap((x): Fault[] => {
    const lines = photos(film, s, format).filter(rests).flatMap(p => p.lines.filter(l => l.size >= READ[format] && !plain(l.text).includes(plain(x.text))).map(l => ({ l, p }))), [l, t, r, b] = x.box;
    const hit = lines.filter(({ l, p }) => l.words.some(w => inked(x).some(i => { const on = common(i, common(w.ink, p.area)), much = Math.min(x.size, l.size) / 10; return on[2] - on[0] > much && on[3] - on[1] > much && !p.over.some(y => hides(y, on)); }))).sort((p, q) => q.l.size - p.l.size)[0]; if (!hit) return [];
    // Another place for it, higher or lower: not on words, not close to another text, and not on the edge of a card or a photo.
    const full = [...lines.map(q => grown(q.l.box, TOUCH)), ...s.texts.filter(y => y !== x && clear(y)).map(y => grown(y.box, AIR))], edges = edged(s).map(y => y.box), apart = (p: Box, q: Box) => { const on = common(p, q); return on[2] - on[0] < 0.01 || on[3] - on[1] < 0.01; };
    const free = (by: number) => { const to: Box = [l, t + by, r, b + by]; return fits(to) && full.every(y => apart(y, to)) && edges.every(y => apart(grown(y, AIR), to) || within(to, grown(y, -AIR))); };
    const by = [...full.flatMap(y => [y[1] - b, y[3] - t]), ...edges.flatMap(y => [y[1] - AIR - b, y[1] + AIR - t, y[3] - AIR - b, y[3] + AIR - t])].filter(free).sort((p, q) => Math.abs(p) - Math.abs(q))[0];
    return [{
      key: `upon ${s.scene} ${x.id}`, at: s.t, size: hit.l.size, red: true, text: `${quote(wordsIn(film, x))} lies on ${quote(hit.l.text)} in the photo "${hit.p.x.id}". Nobody can read them.`,
      fix: by ? `The nearest place without words is ${Math.round(Math.abs(by))} px ${by < 0 ? 'higher' : 'lower'}: move it there (${source(film, s.scene, x.move)}), or give it a card of its own.` : `There is no free place above or below it. Move the photo, or give the text a card of its own (scenes/${s.scene}.js).`,
    }];
  }));
}

/** Words that another text flies over while one could still read them. For each photo and each text below that is one thing, no matter how many lines and how many texts it is: the largest line stands for all. */
function crossing(film: Film, seen: Seen[], format: Format): Finding[] {
  return seen.flatMap(s => {
    const texts = s.texts.filter(solid), all: { id: string; name: string; text: string; size: number; ink: Box[]; over: SeenThing[]; x?: SeenText }[] = [
      ...photos(film, s, format).filter(p => p.x.o >= 0.6).flatMap(p => p.lines.filter(l => l.size >= READ[format]).map(l => ({ id: p.x.id, name: `${quote(l.text)} in the photo "${p.x.id}"`, text: l.text, size: l.size, ink: l.words.map(w => common(w.ink, p.area)), over: p.over }))),
      ...texts.map(x => ({ id: x.id, name: quote(wordsIn(film, x)), text: x.text, size: x.size, ink: inked(x), over: [], x })),
    ];
    return all.flatMap(({ id, name, text, size, ink, over, x: own }): Finding[] => {
      const x = texts.find((x, i) => {
        if (x.settled || x.id === own?.id || plain(text).includes(plain(x.text)) || (own && !own.settled && i < texts.indexOf(own))) return false;          // the same words are on their way to their own place
        const much = Math.min(x.size, size) / 4; return inked(x).some(p => ink.some(q => { const on = common(p, q); return on[2] - on[0] > much && on[3] - on[1] > much && !over.some(y => hides(y, on)); }));
      });
      return x ? [{ key: `cross ${s.scene} ${id}`, at: s.t, size, text: `${quote(wordsIn(film, x))} flies over ${name}. Then nobody can read them.`, fix: `Let what lies below fade out first, or let the text fly where nothing stands (scenes/${s.scene}.js).` }] : [];
    });
  });
}

// ---- photos. Only those that rest: whoever flies through one cannot read it anyway

const READ: Record<Format, number> = { tall: 20, wide: 17 };                        // from this height of the letters on people see that a line has been cut, although it takes a little more to read it well
const BAND = 0.25, FADES = 40;                                                      // above and below this share of its box a line has no letters. An edge that fades out over so many pixels cuts nothing
const SOFT = 1.3, SMALL = 0.08, APART = 4 / 3;                                      // from so much larger than it is on a photo looks blurred, a photo that covers less than this share of the picture is not there to be read, and so much two pieces may differ before people see it

const rests = (p: Shown): boolean => p.x.settled && p.x.o >= 0.6;                   // a paler one is only there as a ground
/** A row that was cut out on purpose: one line, and nothing of another one. It is there to be read, and a line may well be broken at its ends. */
const alone = (area: Box, l: Line, lines: Line[]): boolean => area[3] - area[1] <= (l.box[3] - l.box[1]) * 2 && lines.every(m => { const [p, q, r, u] = m.box; return m === l || p >= area[2] || r <= area[0] || q + (u - q) * BAND >= area[3] || u - (u - q) * BAND <= area[1]; });

const THROWN = 1;                                                                   // degrees: what is turned further looks like a sheet that somebody has thrown there, and may go beyond the picture
/** Lines that an edge cuts. At the left and the right words are missing then, so it is wrong. Above and below it may look like a page that goes on, and before and after may lie side by side: then the line goes on in the other photo. */
function cuts(film: Film, seen: Seen[], format: Format): Fault[] {
  return seen.flatMap((s, n) => photos(film, s, format).filter(p => rests(p) && !p.under && p.lies < THROWN).flatMap(({ x, a, at, area, lines }, _, all) => {
    const stands = seen[n - 1]?.things.some(y => y.id === x.id && y.box.every((v, i) => Math.abs(v - x.box[i]!) < 4)), carded = s.things.slice(0, at).some(y => y.kind === 'card' && [0, 2].some(e => Math.abs(y.box[e]! - area[e]!) < 1));
    const goes = (l: Line) => all.some(p => p.at < at && p.lines.some(m => m.text === l.text && m.box.every((v, i) => Math.abs(v - l.box[i]!) < 3)));
    // A map or a wall of papers under everything goes beyond the picture on purpose. What a frame or a mark points at has to be whole all the same.
    const { w, h } = SIZE[format], [L, T, R, B] = wholeOf(x)!, wall = share(x.box, format) >= GROUND && L < 0 && T < 0 && R > w && B > h && s.things.slice(0, at).every(y => y.kind === 'card' && share(y.box, format) >= GROUND) && [...s.things.slice(at + 1), ...s.texts].some(clear);
    const points = (l: Line, i: number) => l.words.find(w => (i < 2 ? w.box[i]! < area[i]! - 3 : w.box[i]! > area[i]! + 3) && [...s.frames.filter(f => f.o >= 0.6).map(f => f.box), ...(x.strong ?? [])].some(b => { const on = common(b, w.box); return on[2] > on[0] && on[3] > on[1]; }));
    const found = lines.filter(l => l.size >= READ[format] && !goes(l)).flatMap(l => {
      if (wall) return SIDE.flatMap((_, i) => { const w = points(l, i); return w ? [{ l, i, row: false, w }] : []; });
      const [p, q, r, u] = l.box, row = !carded && alone(area, l, lines), half = !row && Math.min(r, area[2]) - Math.max(p, area[0]) >= (r - p) / 2, top = q + (u - q) * BAND, low = u - (u - q) * BAND;
      /** Of a line that only begins here nobody expects the rest, but of a word they do. While a row is typed it grows, and may end anywhere. */
      const word = (e: number) => (half || (row && !stands) ? undefined : l.words.find(w => e - w.box[0] > 3 && w.box[2] - e > 3));
      return [(half || word(area[0])) && area[0] - p > 3, !row && area[1] > top + 2 && area[1] < low - 2, (half || word(area[2])) && r - area[2] > 3, !row && area[3] > top + 2 && area[3] < low - 2].flatMap((cut, i) => (cut && (x.soft?.[i] ?? 0) - Math.abs(area[i]! - x.box[i]!) < FADES ? [{ l, i, row, w: i % 2 ? undefined : word(area[i]!) }] : []));
    });
    return [...new Set(found.map(c => c.i))].map((i): Fault => {
      const { l, w, row } = found.filter(c => c.i === i).reduce((m, c) => (c.l.size > m.l.size ? c : m)), beside = i % 2 === 0, half = Math.ceil(l.words.length / 2), kept = l.words.filter(v => v.box[0] > area[0] - 3 && v.box[2] < area[2] + 3), file = `scenes/${s.scene}.js`;
      /** If the whole line went into this place, its letters would be too small to read. */
      const long = l.words.length > 1 && l.size * (area[2] - area[0]) / (l.box[2] - l.box[0]) < LEAST[format], rows = `k.rows('${x.id}', [${naming(a, l.words.slice(0, half))}, ${naming(a, l.words.slice(half))}], x, y, width, height)`;
      return {
        key: `cut ${s.scene} ${x.id} ${SIDE[i]}`, at: s.t, size: l.size, red: beside, text: `the ${SIDE[i]} ${row ? 'end of a row' : `edge of ${area[i] === x.box[i] ? 'its card' : 'the picture'}`} cuts ${w ? `through the word ${quote(w.text)}` : `${beside ? 'off' : 'through'} ${quote(l.text)}`} in the photo "${x.id}".`,
        fix: wall ? `Something points at this word, so it has to be whole: move the photo until it stands in the picture (${file}).` : w && row ? `Let k.rows draw this row, then it holds whole words only: k.rows('${x.id}', ${naming(a, kept.length ? kept : [w])}, x, y, width, height) (${file}).`
          : w ? `Let the edge lie before or after this word: take another part of the photo with crop, or move the photo (${file}). Or let the edge fade out: soft: 90 in k.put.`
          : !beside ? `Move the part of the photo by a few pixels, so that the edge lies between two lines, or let the edge fade out: soft: 90 in k.put (${file}).`
          : long ? `In one row it would be too small here: show only the words that matter with k.crop, or set the line in two: ${rows}. If nobody has to read it, let the edge fade out: soft: 90 in k.put (${file}).`
          : `Show the line as a whole: crop: k.crop('${x.id}', ${naming(a, l.words)}, width, height). If nobody has to read it, let the edge fade out: soft: 90 in k.put (${file}).`,
      };
    });
  }));
}

/** Words that nobody can read in their whole scene, and photos that are drawn too large. A stripe of a photo without a letter is only a colour, and that is never blurred. */
function unclear(film: Film, seen: Seen[], format: Format): Finding[] {
  const out: Finding[] = [], best = new Map<string, { id: string; at: number; to: number; size: number; large: boolean }>();
  for (const s of seen) for (const x of s.things) {
    const { id, box, blown = 0, settled, o } = x, a = film.assets[id], wide = Math.round(box[2] - box[0]), more = Math.ceil(blown * 10 - 0.001) / 10;
    if (a && blown >= SOFT && settled && o >= 0.6 && !/\.svg$/i.test(a.file) && (!x.whole || photos(film, s, format).some(p => p.x === x && (!a.words?.length || p.lines.some(({ box: [, q, , u] }) => q + (u - q) * BAND < p.area[3] && u - (u - q) * BAND > p.area[1]))))) out.push({
      key: `soft ${s.scene} ${id}`, at: s.t, size: blown, text: `the photo "${id}" is drawn ${blown.toFixed(1)} times as large as it is, ${wide} px wide where it has only ${Math.round(wide / blown)} px of its own. So it looks blurred.`,
      fix: `${a.words ? `Give it a "scale" that is ${more} times as large (assets/shots.json, at most 6), then: npx studio shoot ${film.id} ${id}` : `Put a larger file in its place, at least ${Math.ceil(a.w * blown)} px wide (assets/assets.json)`}. Or draw it smaller.`,
    });
  }
  for (const s of seen) for (const { x, area, lines } of photos(film, s, format).filter(rests)) {
    const whole = lines.filter(l => l.words.some(({ box: [p, q, r, u] }) => p > area[0] - 2 && r < area[2] + 2 && q + (u - q) * BAND > area[1] && u - (u - q) * BAND < area[3])); if (!whole.length) continue;
    const key = `${s.scene} ${x.id}`, size = Math.max(...whole.map(l => l.size)), old = best.get(key);
    best.set(key, { id: x.id, at: old?.at ?? s.t, to: s.t, size: Math.max(size, old?.size ?? 0), large: !!old?.large || whole.some(l => alone(area, l, lines)) || share(area, format) >= SMALL });
  }
  for (const [key, { id, at, to, size, large }] of best) if (large && size < LEAST[format]) out.push({
    key: `small ${key}`, at, to, text: `nobody can read the words in the photo "${id}": its largest letters are ${Math.floor(size)} px high, about ${LEAST[format]} px are needed.`,
    fix: `If this scene is about words in it, show them larger: crop: k.crop('${id}', 'the words that matter', width, height). If it is only there as a picture, leave it.`,
  });
  return out;
}

const HOLLOW = 0.85, WAITS = 1;                                                     // so much of its height, in good films at most 71 %. And seconds in which it may wait for what comes onto it
/** Large cards on which nothing stands, as if somebody had forgotten their photo. */
function hollow(film: Film, seen: Seen[], format: Format): Finding[] {
  return lasting(seen.flatMap(s => s.things.flatMap((x): Finding[] => {
    const [, t, , b] = inside(x.box, format), much = x.empty ? (x.empty[0] + x.empty[1]) / (b - t) : 0; if (x.kind !== 'card' || !x.settled || !clear(x) || part(x, s, format) < SMALL || much < HOLLOW) return [];
    return [{
      key: `hollow ${s.scene} ${x.move ?? x.id}`, at: s.t, size: much, text: `${called(film, x)} is empty, ${much > 0.99 ? 'nothing' : 'hardly anything'} stands on it.`,
      fix: `Put on it what it is there for, or take it away (scenes/${s.scene}.js). If its photo is there, the crop shows a part of it without anything: k.crop('the photo', 'the words that matter', width, height).`,
    }];
  })), seen, WAITS);
}

/** Pieces of one photo that stand on the same card at different sizes. Then the program looks as nobody has ever seen it. What k.rows sets has a size of its own: it is cut exactly as high as its words. */
function pasted(film: Film, seen: Seen[], format: Format): Finding[] {
  return seen.flatMap(s => {
    const list = photos(film, s, format).filter(p => rests(p) && !(p.lines.length && p.lines.every(l => p.area[3] - p.area[1] < l.box[3] - l.box[1] + 2))), card = (p: Shown) => s.things.slice(0, p.at).findLastIndex(y => y.kind === 'card' && p.x.box.every((v, i) => (i < 2 ? v >= y.box[i]! - 0.5 : v <= y.box[i]! + 0.5)));
    return list.flatMap((p, i) => list.slice(i + 1).flatMap((q): Finding[] => {
      const more = Math.max(p.z, q.z) / Math.min(p.z, q.z), on = common(p.x.box, q.x.box); if (q.x.id !== p.x.id || more < APART || card(p) < 0 || card(p) !== card(q) || (on[2] - on[0] > 1 && on[3] - on[1] > 1)) return [];
      return [{
        key: `pasted ${s.scene} ${p.x.id}`, at: s.t, size: more, text: `two pieces of the photo "${p.x.id}" stand on one card at different sizes, the letters of one are ${more.toFixed(2)} times as large as those of the other. That looks pasted together, not like the program.`,
        fix: `Show one piece that holds all of it: crop: k.crop('${p.x.id}', ['the first words', 'the last words'], width, height), or give both the same size (scenes/${s.scene}.js).`,
      }];
    }));
  });
}

// Checks 5 and 8: what the picture is made of, and whether people can see all of its texts.
import type { Box, Seen, SeenText, SeenThing } from '../engine/seen.ts';
import type { Film, Format } from '../engine/types.ts';
import { rgb } from '../engine/math.ts';
import { plainWord } from '../engine/words.ts';
import { although, away, called, calm, clear, common, count, down, GROUND, grown, hides, lies, needed, PALE, quote, ROLES, share, solid, source, UNDER, vital, within, wording, wordsIn, type Calm } from './pace.ts';
import { outside, PLACES, type Miss } from './places.ts';
import { contrast } from './words.ts';
import { lasting, type Finding, type Result } from './finding.ts';

/** Where things come to rest. What never does, for example in a slow zoom over the whole scene, counts as long as it only glides. */
function resting<T extends SeenText | SeenThing>(film: Film, seen: Seen[], list: (s: Seen) => T[], sees = clear): Calm<T>[] {
  const all = calm(film, seen, list, sees), key = (c: Calm<T>) => `${c.s.scene} ${c.x.id}`, still = new Set(all.filter(c => c.x.settled).map(key));
  return all.filter(c => c.x.settled || !still.has(key(c)));
}

/** The same card, or both on none. */
export const same = (p: Box | null, q: Box | null): boolean => p === q || !!p?.every((v, i) => q && Math.abs(v - q[i]!) < 0.5);

/** The colours of the kit with their names. A scene knows ten of them by their role. The others it can only write as they are. */
const tones = (film: Film): [name: string, colour: string][] => [...Object.entries(film.colors).map(([role, c]): [string, string] => [`k.color.${role}`, c]), ...Object.entries(film.brand.colors)];

// ---- 5: only what the brand kit has

export function kit(film: Film, seen: Seen[]): Result {
  const { colors, fonts, logo, rules } = film.brand, items: Finding[] = [], wrong = { colour: new Set<string>(), font: new Set<string>(), text: new Set<string>() };
  const known = new Set([...Object.values(colors), ...logo.wordColors, ...logo.wordColorsOnDark].map(c => c.toLowerCase())), families = [...new Set([fonts.display, fonts.body, fonts.logo].map(f => f.family))];
  const add = (kind: keyof typeof wrong, name: string, s: Seen, text: string, fix: string, size = 0) => { wrong[kind].add(name); items.push({ key: `${kind} ${name} ${s.scene} ${text.replace(/[\d.]+ px/, '')}`, at: s.t, size, text, fix }); };
  const nearest = (c: string) => {
    const apart = (x: string) => Math.hypot(...rgb(x).map((v, i) => v - rgb(c)[i]!)), [name, value] = tones(film).reduce((a, b) => (apart(b[1]) < apart(a[1]) ? b : a));
    return apart(value) < 100 ? `, the nearest is ${name} (${value})` : `, k.color.accent (${film.colors.accent}) for example`;
  };
  for (const s of seen) {
    const file = `scenes/${s.scene}.js`;
    for (const c of s.colors) if (!known.has(c)) add('colour', c, s, `the colour ${c} is not in the brand kit.`, `Use a colour of the kit in ${file}${/^#[0-9a-f]{6}$/.test(c) ? nearest(c) : ''}.`);
    for (const f of s.fonts) if (!families.includes(f)) add('font', f, s, `the font "${f}" is not in the brand kit.`, `Let k.type draw the text in ${file}, then it gets ${families.join(' or ')}.`);
    for (const t of s.raw) add('text', t, s, `${quote(t)} is painted past the kit with ctx.fillText, so no check can see whether it is readable.`, `Add it to texts with op and draw it with k.type in ${file}.`);
  }
  let smallest = Infinity, longest = 0;
  const rest = resting(film, seen, s => s.texts), two = uneven(film, rest);
  for (const { s, x } of rest) {
    const said = wordsIn(film, x);
    smallest = Math.min(smallest, x.size); longest = Math.max(longest, x.words);
    const least = x.role === 'note' ? rules.minNote : rules.minText;
    if (x.size < least - 0.5) add('text', said, s, `${quote(said)} is ${Math.floor(x.size)} px high, at least ${least} px are needed.`, `Draw it ${(Math.ceil(least / x.size * 100) / 100).toFixed(2)} times as large (${source(film, s.scene, x.move)}). If its width w made it so small, make w larger, shorten the text or break its line (${wording(film, x)}).`, least - x.size);
    if (x.words > rules.maxWords) add('text', said, s, `${quote(said)} has ${x.words} words in one line, at most ${rules.maxWords} are allowed.`, `Break the line or shorten the text (${wording(film, x)}).`);
  }
  const bad = Object.entries(wrong).filter(([, set]) => set.size).map(([kind, set]) => count(set.size, kind));
  const all = (list: string[][]) => new Set(list.flat()).size;
  if (two.length) return { found: [...(bad.length ? [`not from the kit: ${bad.join(', ')}`] : []), `${count(new Set(two.map(f => f.key)).size, 'headline')} in two sizes`].join(', '), items: [...items, ...two] };
  return { found: bad.length ? `not from the kit: ${bad.join(', ')}` : `${count(all(seen.map(s => s.colors)), 'colour')}, ${count(all(seen.map(s => s.fonts)), 'font')}${longest ? `, smallest text ${Math.round(smallest)} px, at most ${count(longest, 'word')} in a line` : ''}`, items };
}

const NEARLY = [0.8, 0.97] as const;                                                // so much smaller one of two lines looks like an accident: not the same any more, and not wanted either

/** Two lines of one headline that were fitted into their width one by one, each with a size of its own. */
function uneven(film: Film, texts: Calm<SeenText>[]): Finding[] {
  return texts.filter(c => ROLES.includes(c.x.role)).flatMap(({ s, x }) => texts.filter(c => c.s === s && c.x.role === x.role && c.x.id !== x.id && same(c.x.card, x.card)).flatMap(({ x: y }): Finding[] => {
    const size = Math.max(x.size, y.size), much = Math.min(x.size, y.size) / size, gap = y.box[1] - x.box[3], line = [x.box[0] - y.box[0], x.box[2] - y.box[2], (x.box[0] + x.box[2] - y.box[0] - y.box[2]) / 2].some(d => Math.abs(d) < size * 0.15);
    if (much < NEARLY[0] || much > NEARLY[1] || !line || gap < -size * 0.3 || gap > size * 0.9) return [];
    return [{
      key: `size ${s.scene} ${x.id} ${y.id}`, at: s.t, text: `${quote(x.text)} and ${quote(y.text)} are two lines of one headline, but ${Math.round(x.size)} and ${Math.round(y.size)} px high. That looks like an accident.${although(film, x, y)}`,
      fix: `Give both one size: with: '${y.id}' in k.type('${x.id}', …) and with: '${x.id}' in k.type('${y.id}', …), both with the same w (scenes/${s.scene}.js). Or make one at least 1.5 times as large as the other.`,
    }];
  }));
}

// ---- 8: every text is free and complete, and in a feed every spoken word can be read

const SIDES = 20, ABOVE = 12, ROUND = 0.35;                                         // pixels between a text and the edge of its card. At round ends it is a share of the height, because there the card gets narrower
const ARRIVE = 1.25;                                                                // seconds, a little more than the slowest way to come in takes
const EARLY = 0.5, LATE = 1;                                                        // seconds a word may stand on screen before and after it is spoken
const EDGE: Record<Miss['side'], [number, string, string]> = { left: [0, 'left', 'begins'], top: [1, 'upper', 'begins'], right: [2, 'right', 'ends'], bottom: [3, 'lower', 'ends'] };

export function safe(film: Film, seen: Seen[], format: Format, place: string | undefined): Result {
  const texts = resting(film, seen, s => s.texts, solid), logo = resting(film, seen, s => s.things.filter(x => x.id === 'brand.logo')), names = new Set([...texts.map(c => wordsIn(film, c.x)), ...logo.map(() => 'the logo')]);
  const known = place !== undefined && Object.hasOwn(PLACES, place) && PLACES[place]!.format === format, possible = Object.keys(PLACES).filter(x => PLACES[x]!.format === format).join(', ');

  const tight = texts.flatMap(({ s, x }): Finding[] => {
    if (!x.card) return [];
    const [l, t, r, b] = x.box, [L, T, R, B] = x.card, ends = R - L > 1.5 * (B - T) && s.things.some(y => y.round && same(y.box, x.card)), side = ends ? Math.max(SIDES, ROUND * (B - T)) : SIDES;
    const wide = Math.max(0, L + side - l) + Math.max(0, r - R + side), high = Math.max(0, T + ABOVE - t) + Math.max(0, b - B + ABOVE), file = `scenes/${s.scene}.js`;
    return ([[wide, 'wide', 'wider', `${ends ? 'at round ends ' : ''}${Math.round(side)} px have to stay free at each side`, `w: ${Math.floor((R - L - 2 * side) / 10) * 10} in ${file}`], [high, 'high', 'higher', `${ABOVE} px have to stay free above and below`, file]] as const).filter(([n]) => n > 0.5).map(([n, too, more, rule, where]) => (
      { key: `${x.id}|${too}`, at: s.t, size: n, text: `${quote(wordsIn(film, x))} is ${Math.round(n)} px too ${too} for its card, ${rule}.`, fix: `Make the card ${Math.round(n)} px ${more}, or the text smaller (${where}) or shorter (${wording(film, x)}).` }));
  });
  const at = (box: Box) => outside(place!, box, film.brand.rules.safe), placed = [...texts, ...logo];
  const hidden = !known ? [] : lastly(placed.flatMap(({ s, x }): Finding[] => {
    const miss = at(x.box), near = Math.max(x.box[2] - x.box[0], x.box[3] - x.box[1]) * 0.04, px = (side: Miss['side'], list = miss) => list.find(m => m.side === side)?.px ?? 0;
    if (!miss.length || placed.some(d => d.x.id === x.id && d.s.scene === s.scene && d.s.t > s.t && d.s.t < s.t + ARRIVE && away(d.x, x) < near && !at(d.x.box).length)) return [];          // it comes in a little larger and is free where it arrives
    const [l, t, r, b] = x.box, right = px('left') - px('right'), down = px('top') - px('bottom'), rest = at([l + right, t + down, r + right, b + down]), n = Math.round;
    const narrower = px('left', rest) + px('right', rest), lower = px('top', rest) + px('bottom', rest), go = [right && !narrower ? `${n(Math.abs(right))} px to the ${right > 0 ? 'right' : 'left'}` : '', down && !lower ? `${n(Math.abs(down))} px ${down > 0 ? 'down' : 'up'}` : ''].filter(Boolean).join(' and ');
    const less = [narrower ? `${n(narrower)} px narrower, then it fits between ${n(l + right + px('left', rest))} and ${n(r + right - px('right', rest))} px` : '', lower ? `${n(lower)} px less high, then it fits between ${n(t + down + px('top', rest))} and ${n(b + down - px('bottom', rest))} px` : ''].filter(Boolean).join(', and ');
    const edges = miss.map(m => { const [i, edge, word] = EDGE[m.side], v = x.box[i]!; return `its ${edge} edge is at ${Math.round(v)} px, the free part ${word} at ${Math.round(i < 2 ? v + m.px : v - m.px)} px`; });
    return [{
      key: `${x.id}|${s.scene}`, at: s.t, size: s.t, text: `${'text' in x ? quote(wordsIn(film, x)) : 'the logo'} is not free in ${place}: ${edges.join(', ')}.`,
      fix: `${less ? `Make it ${less}${go ? `, and move it ${go}` : ''}` : `Move it ${go}`} (${source(film, s.scene, x.move)}).`,
    }];
  }));
  const fits = (box: Box) => !known || !at(box).length, pairs = onEachOther(film, seen, texts, fits), half = halfOn(film, seen, texts, fits), unseen = never(film, seen, format), under = covered(film, seen, format, [...pairs, ...half.filter(f => !f.key.endsWith('|first'))]), low = pale(film, seen, texts), weak = low.filter(f => f.red), spoken = known && PLACES[place]!.feed ? unread(film, seen) : [];
  const words = film.lines.reduce((n, l) => n + l.words.length, 0), silent = spoken.reduce((n, f) => n + f.size!, 0), texted = (list: Finding[]) => count(new Set(list.map(f => f.key.split('|')[0])).size, 'text');

  const items = [...tight, ...hidden, ...pairs, ...half, ...under, ...weak, ...unseen, ...spoken], hints = low.filter(f => !f.red);
  if (!known) items.push(place === undefined
    ? { key: 'place', text: `the file brief.md names no place for the ${format} film, so nobody knows which part of the picture stays free.`, fix: `Write one into brief.md, "place-${format}: ${format === 'tall' ? 'instagram-reel' : 'website'}" for example. Possible are ${possible}.` }
    : { key: 'place', text: `"${place}" is no place for a ${format} film.`, fix: `Write another one into brief.md as "place-${format}". Possible are ${possible}.` });
  const bad = [tight.length ? `${texted(tight)} too large for the card` : '', hidden.length ? `${texted(hidden)} not free` : '', pairs.length ? `${count(new Set(pairs.map(f => f.key)).size, 'pair')} of texts on each other` : '', half.length ? `${texted(half)} half on a card` : '', under.length ? `${texted(under)} covered in part` : '', weak.length ? `${texted(weak)} hard to read` : '', unseen.length ? `${texted(unseen)} not visible` : '', silent ? `${silent} of ${count(words, 'spoken word')} not on screen` : ''].filter(Boolean);
  return {
    ...(place === undefined && !bad.length ? { state: 'open' } : {}), items, ...(hints.length ? { hints } : {}),
    found: bad.length ? bad.join(', ') : !known ? 'no place' : `${names.size ? `${count(names.size, 'text')} free in ${place}` : 'no text'}${PLACES[place]!.feed && words ? `, ${count(words, 'spoken word')} on screen` : ''}`,
  };
}

/** What goes from one wrong place to another stays at the last one. Two repairs for one thing would only confuse. */
function lastly(found: Finding[]): Finding[] {
  const kept = new Map<string, number>();
  return found.toReversed().filter(({ key, at = 0 }) => { const now = (kept.get(key) ?? at) - at < 0.15; if (now) kept.set(key, at); return now; });
}

/** Not turned: the box around a turned text is larger than the text, so it says too little. */
export const level = ({ text, box, size }: SeenText): boolean => box[3] - box[1] < (text.split('\n').length * 1.4 - 0.3) * size;

export const AIR = 24;                                                              // pixels between a text and what stands beside it. Less is worth a look, and less than half of it is wrong
/** The ways out of another box, with air between the two, that lead to a free place. The shortest is the first, and one that is more than twice as long as the nearest edge asks for would tear the picture apart. */
const ways = ([l, t, r, b]: Box, [p, q, u, v]: Box, free: (to: Box) => boolean = () => true): [px: number, where: string][] => ([[0, q - b - AIR, 'up'], [0, v - t + AIR, 'down'], [p - r - AIR, 0, 'to the left'], [u - l + AIR, 0, 'to the right']] as const)
  .map(([x, y, where]) => ({ px: Math.round(Math.abs(x + y)), where, to: [l + x, t + y, r + x, b + y] as Box })).sort((m, n) => m.px - n.px).filter(({ px, to }, _, [first]) => px <= 2 * first!.px && free(to)).map(({ px, where }) => [px, where]);
/** Whether a text would stand free there: in what the place leaves free, in its card, and not close to another text, the logo or the edge of a card. What it lies on as a whole is its ground. */
const stands = (film: Film, s: Seen, x: SeenText, fits: (box: Box) => boolean) => (to: Box): boolean => fits(to) && (!x.card || within(to, grown(x.card, -ABOVE)))
  && [...s.texts.filter(y => y !== x && same(y.card, x.card)), ...(x.card ? [] : s.things.filter(y => y.kind === 'card' || y.id === 'brand.logo' || film.assets[y.id]?.words))].filter(clear).every(y => {
    const near = grown(to, AIR / 2), [l, t, r, b] = 'text' in y ? common(near, y.box) : lies(near, y); return r <= l || b <= t || (!('text' in y) && hides(y, x.box) && hides(y, to));
  });

/** Two texts in the same place. On cards of their own, or with a card or picture that may lie between them, one can be hidden behind the other on purpose.
 *  A text that is there twice lies under a lens. */
function onEachOther(film: Film, seen: Seen[], texts: Calm<SeenText>[], fits: (box: Box) => boolean): Finding[] {
  return seen.flatMap(s => {
    const here = texts.filter(c => c.s === s && level(c.x) && s.texts.filter(y => y.id === c.x.id).length === 1).map(c => c.x);
    return here.flatMap((a, i) => here.slice(i + 1).flatMap((b): Finding[] => {
      const much = Math.min(a.size, b.size) / 4, spot = same(a.card, b.card) && inked(a).flatMap(p => inked(b).map(q => common(p, q))).find(([l, t, r, b]) => r - l > much && b - t > much);
      if (!spot || s.things.slice(s.things.findIndex(x => same(x.box, a.card)) + 1).some(x => x.kind !== 'icon' && hides(x, spot))) return [];
      const [l, t, r, d] = common(a.box, b.box).map(Math.round) as Box, w = r - l, h = d - t, both = a.move !== b.move && [a.move, b.move].every(m => film.moves[m ?? '']);
      const out = [[a, b], [b, a]].flatMap(([x, y]) => ways(x!.box, y!.box, stands(film, s, x!, fits)).slice(0, 1).map(([px, where]) => ({ px, text: `${quote(wordsIn(film, x!))} ${px} px ${where} (${source(film, s.scene, both ? x!.move : undefined)})` }))), least = Math.min(...out.map(o => o.px));
      return [{
        key: `${a.id}|${b.id}`, at: s.t, size: w * h, text: `${quote(wordsIn(film, a))} and ${quote(wordsIn(film, b))} lie on each other, on ${w} x ${h} px.`,
        fix: out.length ? `Move ${out.filter(o => o.px === least).map(o => o.text).join(', or ')}.` : `There is no room beside them. Make one of them smaller, or let the first one go before the other comes (scenes/${s.scene}.js).`,
      }];
    }));
  });
}
/** Where a text has letters for sure, no matter how it is aligned: every line as far as it reaches both from the left and from the right. */
export function inked({ text, box: [l, t, r, b], part = [l, r] }: SeenText): Box[] {
  const lines = text.split('\n').map(x => x.length), high = (b - t) / lines.length;
  return lines.map((n, i) => { const gap = (r - l) * (1 - n / Math.max(...lines)); return [Math.max(l + gap, part[0]), t + i * high, Math.min(r - gap, part[1]), t + (i + 1) * high]; });
}

/** The part of a photo that one really sees where its edges fade out. */
export const hard = ({ box, soft }: SeenThing): Box => (soft ? box.map((v, i) => v + soft[i]! / (i < 2 ? 2 : -2)) as Box : box);

const area = ([l, t, r, b]: Box): number => Math.max(0, r - l) * Math.max(0, b - t);

/** Free texts that lie half on a card or a photo of a screen: its edge runs through the words, or it covers them. Only what people have to read, because any other label may sit on an edge.
 *  A card that is there twice lies under a lens the second time, and one that is hardly larger than what it shares with the text marks a word. Of other pictures nobody knows whether their edges can be seen. */
function halfOn(film: Film, seen: Seen[], texts: Calm<SeenText>[], fits: (box: Box) => boolean): Finding[] {
  const list = (s: Seen) => s.things.filter((x, i, all) => (x.kind === 'card' || film.assets[x.id]?.words) && x.o >= 0.9 && all.findIndex(y => y.id === x.id) === i).map(x => ({ ...x, box: hard(x) }));
  // The first picture of a scene is seen as if it stood still, so there a card counts that only passes.
  const first = new Set(film.scenes.map(x => seen.find(s => s.scene === x.id))), calmly = resting(film, seen, list), cards = [...calmly, ...seen.filter(s => first.has(s)).flatMap(s => list(s).filter(x => clear(x) && !calmly.some(c => c.s === s && c.x.id === x.id)).map(x => ({ s, x, passes: true })))];
  return texts.filter(c => !c.x.card && vital(c.x)).flatMap(({ s, x }): Finding[] => {
    const [l, t, r, b] = x.box, hits = cards.filter(c => c.s === s).map(c => ({ card: c.x, on: lies(x.box, c.x), passes: 'passes' in c })).filter(({ card, on }) => {
      const much = x.size / 4; return on[2] - on[0] > much && on[3] - on[1] > much && !hides(card, grown(x.box, -much)) && area(on) < area(card.box) / 2 && !s.things.slice(s.things.findIndex(y => y.id === card.id) + 1).some(y => y.kind === 'card' && hides(y, on));
    }).sort((p, q) => area(q.on) - area(p.on));
    if (!hits[0]) return [];
    const { card, on, passes } = hits[0], edge = (i: number) => Math[i < 2 ? 'min' : 'max'](...hits.map(h => lies(i % 2 ? [l, -Infinity, r, Infinity] : [-Infinity, t, Infinity, b], h.card)[i]!)), n = Math.round, name = called(film, card), edges: Box = [edge(0), edge(1), edge(2), edge(3)];
    const [way] = ways(x.box, edges, stands(film, s, x, fits)), [other] = ways(edges, x.box);
    return [{
      key: `${x.id}|${passes ? 'first' : 'half'}`, at: s.t, size: area(on), text: `${quote(wordsIn(film, x))} lies half on ${name}, on ${n(on[2] - on[0])} x ${n(on[3] - on[1])} px: ${card.kind === 'card' ? 'the card' : 'the photo'} covers the words, or its edge runs through them.${although(film, x)}`,
      fix: passes ? `This is the first picture of the scene. Let ${name.replace(/^a /, 'the ')} begin beside the text (${source(film, s.scene, card.move)}), or let the text come once it has gone past (${source(film, s.scene, x.move)}).` : way ? `Move it ${way.join(' px ')} (${source(film, s.scene, x.move)}), or make it smaller.` : `The text has no free place beside it. Move ${name.replace(/^a /, 'the ')} ${other!.join(' px ')} (${source(film, s.scene, card.move)}), or make the text smaller.`,
    }];
  });
}

const HIDDEN = 0.98, STEP = 0.02, LETTER = 0.01;                                    // so much of a text has to lie under something until it is gone, at least so much more or less a tenth of a second later is a movement, and so much of it is a letter

/** Texts of which people see only a part, because something lies on the rest, also while they still come in. A text may come out from behind something, and something may wipe it away. Where another card or a photo cuts through a text on a card, like that of a button, one letter is too much. `said`: what other rules say about a text, that is enough for its scene. */
function covered(film: Film, seen: Seen[], format: Format, said: Finding[]): Finding[] {
  const cut = (x: SeenText, s: Seen) => { const own = s.things.findLastIndex(y => same(y.box, x.card)); return own >= 0 && s.things.slice(own + 1).some(y => { const [l, t, r, b] = common(y.box, x.box); return y.o >= 0.9 && Math.min(r - l, b - t) > x.size / 4; }); };
  const all = new Map<string, { s: Seen; x: SeenText; lost: number }[]>(), much = (x: SeenText) => x.lost ?? 0, known = new Set(said.flatMap(f => f.key.split('|').map(id => `${seen.find(s => s.t === f.at)!.scene} ${id}`)));
  for (const s of seen) for (const x of s.texts) if ((vital(x) || x.role === 'caption') && !known.has(`${s.scene} ${x.id}`) && solid({ ...x, contrast: 1 }) && share(x.box, format) > 0) {
    const key = `${s.scene} ${x.id}`, list = all.get(key) ?? [], last = list.at(-1), now = { s, x, lost: much(x) }; all.set(key, list);
    if (last?.s !== s) list.push(now); else if (now.lost < last.lost) list[list.length - 1] = now;          // there twice: the other one lies under a lens
  }
  const items = [...all].flatMap(([key, list]) => {
    const part = ({ s, x, lost }: (typeof list)[number]) => lost > (cut(x, s) ? LETTER : UNDER) && lost < HIDDEN, out: typeof list = [];
    for (let from = list.findIndex(part); from >= 0;) {
      let to = from; while (list[to + 1] && part(list[to + 1]!)) to++;
      const next = list.findIndex((v, i) => i > to && part(v)), free = (v?: { lost: number }) => !!v && v.lost <= UNDER; let a = from, b = to;
      if (!free(list[from - 1])) while (a < b && list[a + 1]!.lost < list[a]!.lost - STEP) a++;                // comes out
      if (!free(list[to + 1])) while (b > a && list[b - 1]!.lost < list[b]!.lost - STEP) b--;                  // is wiped away
      out.push(...list.slice(a, b + 1)); from = next;
    }
    return out.map(({ s, x, lost }): Finding => {
      const mine = x.card ?? x.box, off = (y: Box) => Math.abs(area(common(y, common(x.box, mine))) / area(common(x.box, mine)) - lost);
      const over = [...s.things.filter(y => !same(y.box, x.card) && share(y.box, format) < GROUND), ...s.texts.filter(y => y.id !== x.id)].filter(clear).filter(y => area(common(y.box, x.box)) > 0).sort((p, q) => off(p.box) - off(q.box))[0], near = over && off(over.box) < 0.25 ? over : undefined;
      return {
        key: `${x.id}|covered ${key}`, at: s.t, size: lost, text: `${Math.round(lost * 100)} % of ${quote(wordsIn(film, x))} cannot be seen, because ${near ? called(film, near) : 'something that is drawn later'} lies on it.${although(film, x)}`,
        fix: near && 'kind' in near && near.kind === 'picture' && !x.card ? `Keep the two apart: move one, or let the text come later (${source(film, s.scene, x.move)}). If it has to stand on the photo, draw it after it, with a card or a shade between them (scenes/${s.scene}.js).`
          : `Draw the text after it (scenes/${s.scene}.js), or keep the two apart: move one, or let the text come later (${source(film, s.scene, x.move)}).${near ? '' : ' k.bg, k.fill, k.glow and what a scene draws with k.ctx cover as well.'}`,
      };
    });
  });
  return lasting(items, seen);
}

/** The colour of a text and that of its ground, or the other way round. A picture only tells which colours it has, so these are the two that differ as much as the letters do. */
function twoOf({ colors }: Seen, { o, ratio = 1, contrast: far }: SeenText): [string, string] | undefined {
  const known = colors.filter(c => /^#[0-9a-f]{6}$/.test(c)), apart = (p: string, q: string) => rgb(p).reduce((n, v, i) => n + Math.abs(v - rgb(q)[i]!), 0) / 765 * o;
  return known.flatMap((p, i) => known.flatMap((q, j) => (i !== j && Math.abs(contrast([q, p], o) - ratio) < 0.05 ? [{ two: (i < j ? [p, q] : [q, p]) as [string, string], off: Math.abs(apart(p, q) - far) }] : []))).sort((a, b) => a.off - b.off)[0]?.two;
}

/** Resting texts whose colour is too close to that of their ground. A line may step back once people have had time to read it. If something comes under it, that is no step back. */
function pale(film: Film, seen: Seen[], texts: Calm<SeenText>[]): (Finding & { red: boolean })[] {
  const good = (x: SeenText) => clear(x) && (x.ratio ?? 21) >= PALE, under = (s: Seen, x: SeenText) => s.things.filter(y => y.kind !== 'icon' && y.o >= 0.3 && area(common(y.box, x.box)) > area(x.box) * UNDER).map(y => y.id);
  const read = (s: Seen, x: SeenText, on: string[]) => seen.filter(v => v.scene === s.scene && v.texts.some(y => y.id === x.id && good(y) && on.every(id => under(v, y).includes(id)))).length / 10 >= needed(wordsIn(film, x)).need;
  return lasting(texts.filter(({ s, x }) => clear(x) && !good(x) && !read(s, x, under(s, x))).map(({ s, x }): Finding & { red: boolean } => {
    const ratio = x.ratio!, two = twoOf(s, x), full = two ? contrast(two, 1) : 0, named = (c: string) => `${tones(film).find(([, v]) => v.toLowerCase() === c)?.[0] ?? 'the colour'} (${c})`, { ink, onNight, onAccent, accent, accent2 } = film.colors;
    const light: [string, string] = two?.some(c => [accent, accent2].some(v => v.toLowerCase() === c)) ? ['onAccent', onAccent] : ['onNight', onNight], [best, value] = ([['ink', ink], light] as [string, string][]).map(([name, c]): [string, number] => [name, Math.min(...(two ?? []).map(v => contrast([c, v], 1)))]).sort((p, q) => q[1] - p[1])[0]!;
    return {
      key: `${x.id}|pale`, at: s.t, size: -ratio, red: vital(x), text: `${quote(wordsIn(film, x))} is hard to read: ${two ? `${named(two[0])} and ${named(two[1])}${x.o < 0.99 ? `, with ${Math.round(x.o * 100)} % opacity,` : ''} differ only by` : 'it differs from what lies behind it only by'} ${down(ratio).toFixed(1)} to 1, at least ${PALE} to 1 are needed.${although(film, x)}`,
      fix: read(s, x, []) ? `Something has come under it. Keep the two apart: move one, or let the text go before that. Or put a card or a shade between them (scenes/${s.scene}.js).` : full >= PALE ? `Draw it with full opacity (o: 1), then it is ${down(full).toFixed(1)} to 1 (${source(film, s.scene, x.move)}).` : two && value >= PALE ? `Give the text k.color.${best}, which differs from both by at least ${down(value).toFixed(1)} to 1 (scenes/${s.scene}.js).`
        : `Take k.color.ink on a light ground, k.color.onNight on a dark one, or put a card under the text (scenes/${s.scene}.js).`,
    };
  }), seen) as (Finding & { red: boolean })[];
}

/** Texts that are drawn, but never seen in their scene. One that was seen before another card covered it is fine. */
function never(film: Film, seen: Seen[], format: Format): Finding[] {
  const all = new Map<string, { s: Seen; x: SeenText; to: number; ok: boolean }>();
  for (const s of seen) for (const x of s.texts) if (solid({ ...x, contrast: 1 }) && share(x.box, format) > 0) {
    const key = `${s.scene} ${x.id}`, old = all.get(key); all.set(key, { ...(old ?? { s, x }), to: s.t, ok: old?.ok || solid(x) });
  }
  return [...all.values()].filter(v => !v.ok).map(({ s, x, to }) => (
    { key: x.id, at: s.t, to, text: `${quote(wordsIn(film, x))} is there, but nobody can see it.`, fix: `Give it another colour than what is behind it, or draw it after what covers it (scenes/${s.scene}.js).` }));
}

/** Texts of the plan that nobody can read in the film for three pictures in a row, with the reason. `elsewhere`: those that the product page or the other format shows. Headlines, buttons and notes that are there have to be readable anyway. */
export function unshown(film: Film, seen: Seen[], format: Format, elsewhere: Set<string>): Finding[] {
  return Object.keys(film.texts).filter(id => !id.startsWith('brand.')).flatMap((id): Finding[] => {
    const there = seen.flatMap(s => s.texts.filter(x => x.id === id).slice(0, 1).map(x => ({ s, x }))), first = there[0], out = `take it out (texts/${id} with op)`;
    if (!first) return elsewhere.has(id) ? [] : [{ key: `unshown ${id}`, text: `no scene shows the text ${quote(film.texts[id]!.text)}, not even for 0.1 s.`, fix: `Draw it with k.type('${id}', …), or ${out}.` }];
    const reads = seen.map(s => s.texts.some(x => x.id === id && clear(x) && (x.ratio ?? 21) >= 1.5 && share(x.box, format) > 0)), most = (of: (x: SeenText) => number) => Math.max(...there.map(({ x }) => of(x)));
    if (ROLES.includes(first.x.role) || reads.some((ok, i) => ok && reads[i + 1] && reads[i + 2])) return [];
    const { need } = needed(wordsIn(film, first.x)), least = Math.min(...there.map(({ x }) => x.lost ?? 0)), file = `scenes/${first.s.scene}.js`, way = source(film, first.s.scene, first.x.move), paint = 'Give it another colour';
    const [, why, how, where] = ([
      [reads.some(Boolean), `it is there for ${(reads.filter(Boolean).length / 10).toFixed(1)} s only`, `Give it at least ${need.toFixed(1)} s`, way], [most(x => share(x.box, format)) === 0, 'it lies outside of the picture', 'Move it into the picture', way], [most(x => x.o) < 0.6, `at most ${Math.floor(most(x => x.o) * 100)} % of it are opaque`, 'Make it fully opaque', way],
      [least > UNDER, `something lies on ${Math.round(least * 100)} % of it`, 'Draw it after what lies on it', file], [there.every(({ x }) => x.card && !clear({ ...x, contrast: 1, lost: 0, o: 1 })), 'it has scrolled out of its card', 'Scroll the card to it, or make the card larger', file],
      [most(x => x.contrast) < 0.1, 'it has the colour of what is behind it', paint, file], [true, `it differs from what is behind it only by ${down(most(x => x.ratio ?? 1)).toFixed(1)} to 1`, paint, file],
    ] as [boolean, string, string, string][]).find(([is]) => is)!;
    return [{ key: `unshown ${id}`, at: first.s.t, to: there.at(-1)!.s.t, text: `${quote(wordsIn(film, first.x))} is in the film, but nobody can read it: ${why}.`, fix: `${how} (${where}), or ${out}.` }];
  });
}

/** Spoken words that cannot be read while they are heard. `size` is their number. Many people watch a feed without sound. */
function unread(film: Film, seen: Seen[]): Finding[] {
  const parts = (text: string) => text.replaceAll('&', film.lang === 'en' ? ' and ' : ' und ').split(/\s+/).flatMap(w => plainWord(w).split('-')).filter(Boolean);
  const screen = seen.map(s => ({ t: s.t, words: [...new Set([...s.texts.filter(clear).map(x => x.text), ...(s.things.some(x => x.id === 'brand.logo' && clear(x)) ? film.brand.logo.words : [])].flatMap(parts))] }));
  // "Vertrag" can be read in "Wartungsvertrag". Short words cannot, or "alle" would stand in "Halle".
  const has = (words: string[], part: string) => words.some(w => w === part || (part.length > 4 && (w.startsWith(part) || w.endsWith(part))));
  return film.lines.flatMap(l => {
    const out: Finding[] = []; let list: typeof l.words = [];
    const end = () => {
      const first = list[0], last = list.at(-1); if (!first || !last) return;
      const said = list.map(w => w.text).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.!?]+$/gu, ''), one = list.length === 1;
      out.push({ key: `word ${l.id} ${first.a}`, at: first.a, to: last.b, size: list.length, text: `the spoken word${one ? '' : 's'} "${said}" ${one ? 'is' : 'are'} not on screen${l.guess ? ' (the second is estimated, because the voice is not recorded yet)' : ''}.`, fix: `Show ${one ? 'it' : 'them'} in a headline while ${one ? 'it is' : 'they are'} spoken, or let k.caption show every word (scenes/${l.scene}.js).` });
      list = [];
    };
    for (const w of l.words) {
      const need = parts(w.text), moments = screen.filter(s => s.t > w.a - EARLY - 0.001 && s.t < w.b + LATE + 0.001);
      if (!need.length || moments.some(s => need.every(x => has(s.words, x)))) end(); else list.push(w);
    }
    end();
    return out;
  });
}

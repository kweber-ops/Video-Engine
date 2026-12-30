// Check 8: a frame points at words. So its line must not run through any, and those inside of it have to be readable.
import { calm } from '../engine/math.ts';
import type { Box, Seen, SeenFrame, SeenText, SeenThing } from '../engine/seen.ts';
import type { Asset, Film, Format } from '../engine/types.ts';
import { plainWord } from '../engine/words.ts';
import { lasting, type Finding } from './finding.ts';
import { inked, same } from './kit.ts';
import { clear, common, hides, inside, quote } from './pace.ts';
import { contrast, LEAST, naming, photos, type Line, type Shown, type Word } from './words.ts';

const IN = 4, OUT = 6;                                                              // pixels that stay free between the line of a frame and letters, inside and outside of it. On a phone six of them are two
const PALE = 4.5, LARGE = 66, FAINT = 3;                                            // so many to one ink and ground have to differ, and large letters less
const THERE = 2;                                                                    // a word of a photo that differs less from its ground is only pattern, and a line may run over it
const SLIP = 12, REACH = 3;                                                         // an edge that is so many pixels off is moved, one that is farther off was never measured. Nobody comes more than so many times nearer

const STRONG: [string, string] = ['#595959', '#ffffff'], BEST: [string, string] = ['#ffffff', '#000000'];          // as well as this can words be read that `photo.strong` has drawn: 7 to 1, and never better than this, whatever their colours are

interface Near { text: string; ink: Box; line: number; photo?: string }

/** How far the line of a frame is from some ink. Below zero it runs through. Nobody knows how round a frame is, so a square one counts as a circle too if that is farther away. */
function gapTo({ box: [L, T, R, B], line }: SeenFrame, [l, t, r, b]: Box): { px: number; within: boolean } {
  const x = (l + r) / 2, y = (t + b) / 2, within = x > L && x < R && y > T && y < B, dx = Math.max(L - r, l - R), dy = Math.max(T - b, t - B);
  const px = within ? Math.min(l - L, t - T, R - r, B - b) : dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
  if (Math.abs(R - L - B + T) > (R - L) * 0.1) return { px: px - line / 2, within };
  const u = (L + R) / 2, v = (T + B) / 2, radius = (R - L) / 2, inner = Math.hypot(x - u, y - v) < radius;
  const round = inner ? radius - Math.hypot(Math.max(u - l, r - u), Math.max(v - t, b - v)) : Math.hypot(Math.max(l - u, u - r, 0), Math.max(t - v, v - b, 0)) - radius;
  return round > px ? { px: round - line / 2, within: inner } : { px: px - line / 2, within };
}

/** The edge of a photo that fades out most of a word: how much of the word is left at its end there, how wide the edge is, and how far away from it the word stands. */
const fading = ({ soft = [0, 0, 0, 0], box }: SeenThing, ink: Box) => soft.map((wide, i) => { const room = Math.abs(ink[i]! - box[i]!); return { left: wide ? calm(room / wide) : 1, wide, room }; }).reduce((p, q) => (q.left < p.left ? q : p));

/** How much of a word is left to see under all that lies on it. */
const open = ([l, t, r, b]: Box, over: SeenThing[]): number => { const at = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap(u => [0.2, 0.5, 0.8].map((v): Box => { const x = l + (r - l) * u, y = t + (b - t) * v; return [x, y, x, y]; })); return at.filter(p => !over.some(y => hides(y, p))).length / at.length; };

const and = (names: string[]): string => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** What frees the line of a frame: other places for its edges if there is room for it between the words inside of it and all others, otherwise something else than a frame. */
function free({ box, line }: SeenFrame, inner: Near[], others: Near[], named: { photo: string; code: string } | null): string {
  if (!inner.length) return 'Move it, or make it larger or smaller';
  const own = [0, 1, 2, 3].map(i => (i < 2 ? Math.min : Math.max)(...inner.map(w => w.ink[i]!))), out = (i: number, v: number) => (i < 2 ? -v : v), gap = (w: Near, i: number) => out(i, w.ink[(i + 2) % 4]!) - out(i, own[i]!);
  const near = others.map(w => { const gaps = [0, 1, 2, 3].map(i => gap(w, i)), room = Math.max(...gaps); return { room, side: gaps.indexOf(room), photo: w.photo }; }).sort((a, b) => a.room - b.room), next = near[0], need = Math.ceil(line + IN + OUT);
  if (next && next.room < need) {
    const few = `Only ${Math.max(0, Math.floor(next.room))} px lie between these words and the next ones, a frame needs ${need}`, nearer = Math.ceil(need / next.room * 10) / 10; if (!named || !next.photo) return `${few}: move them apart`;
    return `${few}. Draw a line below them instead: const photo = k.put('${named.photo}', …), [x, y, w, h] = photo.box(${named.code}, 4); k.line([[x, y + h], [x + w, y + h]], p, 6, k.color.accent). Or ${next.room > 0 && nearer <= REACH ? `show them ${nearer.toFixed(1)} times as large: crop: k.crop('${named.photo}', ${named.code}, width, height)` : 'frame the whole line'}`;
  }
  // How far each edge has to go outwards, at least past the words inside and at most up to those outside.
  const [left, upper, right, lower] = box.map((v, i) => { const least = out(i, own[i]!) + line / 2 + IN, most = Math.min(Infinity, ...near.filter(w => w.side === i).map(w => out(i, own[i]!) + w.room - line / 2 - OUT)); return Math.round(Math.min(most, Math.max(least, out(i, v))) - out(i, v)); }) as Box;
  if (Math.max(...[left, upper, right, lower].map(Math.abs)) > SLIP) return named ? `Let it follow the words: k.outline(...photo.box(${named.code}, 14), 14, k.color.accent, 8, p)` : 'Move it, or make it larger or smaller';
  const says = (name: string, by: number, there: string, back: string) => (by ? [`its ${name} edge ${Math.abs(by)} px ${by > 0 ? there : back}`] : []), plus = (name: string, by: number) => (by ? `${name} ${by < 0 ? '-' : '+'} ${Math.abs(by)}` : name);
  return `Move ${and([...says('left', left, 'to the left', 'to the right'), ...says('upper', upper, 'up', 'down'), ...says('right', right, 'to the right', 'to the left'), ...says('lower', lower, 'down', 'up')])}: k.outline(${plus('x', -left)}, ${plus('y', -upper)}, ${plus('w', left + right)}, ${plus('h', upper + lower)}, …) with the x, y, w and h that it has now`;
}

/** What one can read in the picture without these words: in texts of the film, and in photos where a word is large, whole and dark enough. */
const elsewhere = (shown: Shown[], texts: SeenText[], own: Word[], format: Format): Set<string> => new Set([...texts.flatMap(x => x.text.split(/\s+/)), ...shown.flatMap(p => p.lines.filter(l => l.size >= LEAST[format]).flatMap(l => l.words).filter(w => {
  const ink = common(w.ink, p.area); return !own.some(o => o.box === w.box) && ink.every((v, i) => Math.abs(v - w.ink[i]!) < 2) && !p.over.some(y => hides(y, ink)) && contrast(w.colors ?? BEST, p.x.o * fading(p.x, ink).left) >= PALE;
}).map(w => w.text))].map(plainWord));

/** What keeps words of a photo out of its soft edge: more room around them, or a narrower edge. */
const clearOf = (id: string, code: string, { wide, room }: ReturnType<typeof fading>, scene: string): string => `Keep them out of the edge that fades: k.crop('${id}', ${code}, width, height, ${Math.ceil(wide * 0.08) * 10})${room >= 40 ? ', or soft: 40 in k.put' : ''} (scenes/${scene}.js).`;

/** Words that `strong` has marked, but that fade out at the edge of their photo. In a frame the frame says it. */
const marked = (film: Film, s: Seen, format: Format): Finding[] => photos(film, s, format).filter(p => p.x.settled && p.x.strong).flatMap(({ x, a, area, over, lines }) => {
  const words = lines.flatMap(l => l.words.map(w => ({ w, ink: common(w.ink, area), need: l.size >= LARGE ? FAINT : PALE }))).filter(({ ink }) => ink[2] > ink[0] && ink[3] > ink[1] && strong(s, ink) && !over.some(y => hides(y, ink)) && !s.frames.some(f => f.o >= 0.6 && gapTo(f, ink).within));
  const worst = words.map(v => ({ ...v, edge: fading(x, v.ink) })).filter(v => contrast(STRONG, x.o) >= v.need && contrast(STRONG, x.o * v.edge.left) < v.need).sort((p, q) => p.edge.left - q.edge.left)[0];
  return worst ? [{ key: `marked ${s.scene} ${x.id}`, at: s.t, size: -worst.edge.left, text: `${quote(words.map(v => v.w.text).join(' '))} is marked in the photo "${x.id}", but a part of these words fades out at its edge.`, fix: clearOf(x.id, naming(a, words.map(v => v.w)), worst.edge, s.scene) }] : [];
});

export function framed(film: Film, seen: Seen[], format: Format): Finding[] {
  return lasting(seen.flatMap(s => [...marked(film, s, format), ...s.frames.flatMap((f, n): Finding[] => {
    const half = f.line / 2, [L, T, R, B] = f.box, all = inside([L - half, T - half, R + half, B + half], format), later = s.things.slice(f.after).filter(y => y.kind !== 'icon'), shown = photos(film, s, format);
    const spot = (x: Seen['things'][number]) => shown.some(p => p.x === x && p.under?.whole && x.whole && Math.abs((p.under.whole[2] - p.under.whole[0]) / (x.whole[2] - x.whole[0]) - 1) < 0.1);          // a brighter piece of the same photo, not a lens
    const border = s.things.slice(0, f.after).some(x => x.kind !== 'icon' && x.box.every((v, i) => Math.abs(v - f.box[i]!) <= f.line + 4) && !spot(x));
    if (!f.settled || f.o < 0.6 || border || later.some(y => hides(y, all))) return [];

    const lines: (Omit<Line, 'words'> & { photo: string; o: number; a: Asset; over: SeenThing[]; words: (Word & { edge: ReturnType<typeof fading> })[] })[] = shown.filter(p => p.at < f.after).flatMap(p => p.lines.map(l => ({ ...l, photo: p.x.id, o: p.x.o, a: p.a, over: p.over, words: l.words.flatMap(w => { const ink = common(w.ink, p.area); return ink[2] > ink[0] && ink[3] > ink[1] && !p.over.some(y => hides(y, ink)) ? [{ ...w, ink, edge: fading(p.x, ink) }] : []; }) })));
    const texts = s.texts.filter(x => clear(x) && !(x.card && !same(x.card, f.card) && s.things.findLastIndex(y => y.kind === 'card' && same(y.box, x.card)) >= f.after));          // the card of a text may lie over the frame
    const words: Near[] = [...lines.flatMap((l, line) => l.words.map(w => ({ text: w.text, ink: w.ink, line, photo: l.photo }))), ...texts.flatMap((x, i) => inked(x).map((ink, j) => ({ text: x.text.split('\n')[j]!, ink, line: lines.length + i })))]
      .filter(w => { const on = f.card ? common(w.ink, f.card) : w.ink; return on[2] > on[0] && on[3] > on[1]; });

    /** What somebody can read there, or could without this frame. Cards may hide a word together, and a pale sheet far below is only ground. */
    const legible = ({ ink, line, photo }: Near): boolean => { const l = photo === undefined ? undefined : lines[line], w = l?.words.find(x => x.ink === ink); return !l || !w || ((strong(s, ink) || contrast(w.colors ?? BEST, l.o * w.edge.left) >= THERE) && open(ink, l.over) > 0.5); };
    const near = words.map(w => ({ ...w, ...gapTo(f, w.ink) })), inner = near.filter(w => w.within), bad = near.filter(w => w.px < (w.within ? IN : OUT) - 0.5 && legible(w)), file = `scenes/${s.scene}.js`, key = `${s.scene} ${n}`, out: Finding[] = [];
    // What it points at: the largest line inside of it. A text of the film is large enough and dark enough, check 5 sees to that.
    const main = lines.map((l, i) => ({ ...l, words: l.words.filter(w => inner.some(m => m.line === i && m.ink === w.ink)) })).filter(l => l.words.length), most = Math.max(0, ...main.map(l => l.size)), first = main.filter(l => l.size > most * 0.9), named = first[0] ? { photo: first[0].photo, o: first[0].o, words: first[0].words.map(w => w.text).join(' '), code: naming(first[0].a, first.filter(l => l.photo === first[0]!.photo).flatMap(l => l.words)) } : null;
    if (bad.length) {
      const list = (some: typeof bad) => [...new Set(some.map(w => w.line))].map(i => quote(some.filter(w => w.line === i).map(w => w.text).join(' '))), join = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : and(names));
      const meant = (w: typeof bad[number]) => w.within && (!named || !w.photo || w.photo === named.photo), own = 'the words inside of it', crossed = bad.filter(w => w.px < 0), close = bad.filter(w => w.px >= 0), through = [...list(crossed.filter(w => !meant(w))), ...(crossed.some(meant) ? [own] : [])], others = close.filter(w => !meant(w)), inside = close.filter(meant), far = bad.find(w => w.photo && !meant(w)), px = (some: typeof bad) => Math.floor(Math.min(...some.map(w => w.px)));
      out.push({
        key: `touch ${key}`, at: s.t, size: -Math.min(...bad.map(w => w.px)),
        text: `the frame${named ? ` around ${quote(named.words)}` : ''} ${[through.length ? `runs through ${join(through)}` : '', others.length ? `is only ${px(others)} px away from ${join(list(others))}` : '', inside.length ? `is only ${px(inside)} px away from ${own}` : ''].filter(Boolean).join(' and ')}${far ? ` in the photo "${far.photo}"` : ''}. ${OUT} px have to stay free outside of it and ${IN} px inside.`,
        fix: `${free(f, inner.filter(w => meant(w) && legible(w)), near.filter(w => !meant(w) && legible(w)), named)} (${file}).`,
      });
    }
    if (!named || inner.some(w => !w.photo)) return out;
    const own = first.flatMap(l => l.words), there = elsewhere(shown, texts, own, format); if (own.every(w => !plainWord(w.text) || there.has(plainWord(w.text)))) return out;          // so an overview may be small if the same place stands large beside it
    if (most < LEAST[format]) out.push({
      key: `letters ${key}`, at: s.t, size: -most, text: `the frame points at ${quote(named.words)}, but its letters are only ${Math.floor(most)} px high, at least ${LEAST[format]} px are needed.`,
      fix: `Show them ${(Math.ceil(LEAST[format] / most * 10) / 10).toFixed(1)} times as large: crop: k.crop('${named.photo}', ${named.code}, width, height), or set only these words with k.rows (${file}).`,
    });
    const need = most >= LARGE ? FAINT : PALE, full = named.o >= 0.9, parts = first.flatMap(l => l.words.map(w => { const pair = strong(s, w.ink) ? STRONG : w.colors ?? BEST, at = (o: number) => contrast(pair, l.o * o); return { reads: at(1), end: at(w.edge.left), edge: w.edge }; }));
    const reads = Math.max(...parts.map(w => w.reads)), worst = parts.filter(w => w.reads >= need).reduce((p, q) => (q.end < p.end ? q : p), { end: Infinity, edge: { left: 1, wide: 0, room: 0 } });
    if (worst.end < need) out.push({
      key: `fades ${key}`, at: s.t, size: -worst.end, text: `the frame points at ${quote(named.words)}, but a part of these words fades out at the edge of the photo.`,
      fix: clearOf(named.photo, named.code, worst.edge, s.scene),
    });
    if (reads < need) out.push({
      key: `pale ${key}`, at: s.t, size: -reads, text: `the frame points at ${quote(named.words)}, but these words are too pale: ${first.some(l => l.words.some(w => w.colors)) ? '' : 'at most '}${(Math.floor(reads * 10) / 10).toFixed(1)} to 1 against what is behind them, at least ${need} to 1 are needed.`,
      fix: full ? `Make them stronger: const photo = k.put('${named.photo}', …), then photo.strong(${named.code}) (${file}).`
        : `The photo is only ${Math.round(named.o * 100)} % opaque there: draw it with o: 1, or these words once more on top of it: k.put('${named.photo}', …) with k.crop('${named.photo}', ${named.code}, width, height) (${file}).`,
    });
    return out;
  })]), seen);
}

/** True if the scene has made these words readable itself. */
const strong = (s: Seen, ink: Box): boolean => s.things.some(x => x.strong?.some(b => { const [l, , r] = common(b, ink), y = (ink[1] + ink[3]) / 2; return r - l > (ink[2] - ink[0]) / 2 && y > b[1] && y < b[3]; }));

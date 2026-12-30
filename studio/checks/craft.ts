// What looks careless although every word can be read: a button that an edge cuts, the same sentence twice, rows that break anew while a text grows, letters that are hardly large enough, and a sender who comes last.
// Judges who did not know who had made which film, AI models and not people, have named each of these in several of them. A cut button is wrong for sure, the rest are hints.
import type { Box, Seen, SeenText } from '../engine/seen.ts';
import type { Edge, Film, Format } from '../engine/types.ts';
import { plainWord } from '../engine/words.ts';
import { lasting, type Finding } from './finding.ts';
import { same } from './kit.ts';
import { calm, clear, common, hides, quote, sec, source, wordsIn } from './pace.ts';
import { LEAST, naming, photos, type Shown, type Word } from './words.ts';

type Fault = Finding & { red?: boolean };
const rests = (p: Shown): boolean => p.x.settled && p.x.o >= 0.6 && !p.under;
const SIDE = ['left', 'upper', 'right', 'lower'] as const;

export function careless(film: Film, seen: Seen[], format: Format): Fault[] {
  return [...lasting([...parted(film, seen, format), ...small(film, seen, format)], seen), ...lasting(twice(film, seen, format), seen, 0.5), ...rebreaks(film, seen)];
}

// ---- parts of the product

const LOW: Record<Format, number> = { tall: 240, wide: 190 };                       // a button, a field or a row is not higher than this. What is higher is a page or a card, and may go on beyond the edge
const SEEN = 24, SOME = 0.1, MOST = 0.9, FADES = 40, NEAR = 6;                      // pixels from which on people notice a part, and the shares of it between which it looks cut. An edge that fades out over so many pixels cuts nothing, and so many pixels are no gap

/** Buttons, fields and icons that end at an edge while the photo rests. At the left and the right that is never a page that goes on. */
function parted(film: Film, seen: Seen[], format: Format): Fault[] {
  return seen.flatMap(s => { const all = photos(film, s, format).filter(p => rests(p) && p.x.whole); return all.flatMap(p => (p.a.boxes ?? []).flatMap(b => { const f = cutBy(p, b, all, s, format); return f ? [f] : []; })); });
}

function cutBy(p: Shown, b: Edge, all: Shown[], s: Seen, format: Format): Fault | null {
  const [l, t, w, h] = b;
  const { x, z, area, lines } = p, lies = ({ x: { whole: v }, z: n }: Shown): Box => [v![0] + l * n, v![1] + t * n, v![0] + (l + w) * n, v![1] + (t + h) * n], box = lies(p), on = common(box, area), share = (r: Box, i: 0 | 1) => (r[i + 2]! - r[i]!) / ((i ? h : w) * z);
  if (h * z > LOW[format] || Math.min(w, h) * z < SEEN || share(on, 0) <= SOME || share(on, 1) <= SOME) return null;
  const card = s.things.slice(0, p.at).findLast(y => y.kind === 'card' && hides(y, area));
  /** Another piece of the same photo lies close beside this edge, and the button goes on there: a field that was made shorter in its middle. */
  const goesOn = (i: number) => all.filter(q => q !== p && q.x.id === x.id && Math.abs(q.area[(i + 2) % 4]! - area[i]!) <= NEAR).map(q => common(lies(q), q.area)).find(r => r[2] > r[0] && r[3] > r[1] && Math.abs(r[(i + 2) % 4]! - area[i]!) <= NEAR && [1, 3].every(k => Math.abs(r[(i + k) % 4]! - on[(i + k) % 4]!) <= 3));
  /** The head of a page ends where the page ends: that is the page which goes on beyond the edge. */
  const belongs = (i: number) => p.a.boxes!.some(c => c !== b && c[3] * z > LOW[format] && c[0] <= l && c[1] <= t && c[0] + c[2] >= l + w && c[1] + c[3] >= t + h && Math.abs(c[i % 2]! - b[i % 2]! + (i < 2 ? 0 : c[i]! - b[i]!)) * z <= NEAR);
  /** Something lies over the end of the button, for example a second piece of the photo that shows how it really ends. */
  const covered = (i: number) => { const strip = [...on] as Box; strip[(i + 2) % 4] = on[i]! + (i < 2 ? NEAR : -NEAR); return p.over.some(y => hides(y, strip)); };
  /** True if one sees that the button ends here too soon. Not where the edge fades out, and not inside of a card, whose ground goes on around the piece. */
  const ends = (i: number) => (i < 2 ? box[i]! < area[i]! - 1 : box[i]! > area[i]! + 1) && (x.soft?.[i] ?? 0) - Math.abs(area[i]! - x.box[i]!) < FADES && !goesOn(i) && !belongs(i) && !covered(i) && !(card && Math.abs(area[i]! - x.box[i]!) < 1 && Math.abs(card.box[i]! - area[i]!) > NEAR);
  const across = share(on, 0) + [0, 2].reduce((n, i) => { const r = goesOn(i); return n + (r ? share(r, 0) : 0); }, 0), down = share(on, 1), beside = across < MOST && down > 0.5 ? [0, 2].find(ends) : undefined, words = lines.flatMap(v => v.words).filter(v => { const [m, n, r, u] = v.box; return (m + r) / 2 > box[0] && (m + r) / 2 < box[2] && (n + u) / 2 > box[1] && (n + u) / 2 < box[3]; });
  const i = beside ?? (across >= 0.5 && down < MOST && words.length ? [1, 3].find(k => ends(k) && Math.abs(area[k]! - x.box[k]!) < 1) : undefined); if (i === undefined) return null;      // above and below, a page may well go on beyond the picture, and a list beyond its card. Only a row that is cut looks careless
  const first = words.filter(v => v.of === words[0]!.of).slice(0, 4).map(v => v.text).join(' ');
  return {
    key: `part ${s.scene} ${x.id} ${Math.round(l)} ${Math.round(t)}`, at: s.t, size: -(beside === undefined ? down : across), red: beside !== undefined,
    text: `the ${SIDE[i]} edge of ${Math.abs(area[i]! - x.box[i]!) < 1 ? 'its card' : 'the picture'} cuts through ${words.length ? `the button, the field or the row with ${quote(words.map(v => v.text).join(' '))}` : 'a button, a field or an icon'} in the photo "${x.id}": only ${Math.round((beside === undefined ? down : across) * 100)} % of it can be seen.`,
    fix: `${first ? `Photograph only this part, then it is whole: "around": ${JSON.stringify([first])} in assets/shots.json, with "width" if it is too wide, and k.card(m, { w, photo: … }) draws it. Or move` : 'Move'} the photo until the edge lies beside it (scenes/${s.scene}.js).`,
  };
}

const FINE: Record<Format, number> = { tall: 36, wide: 30 };                        // from this height of the letters on people read words of the product with ease

/** Words that the film marks, with letters that one has to look for. */
function small(film: Film, seen: Seen[], format: Format): Fault[] {
  return seen.flatMap(s => photos(film, s, format).filter(rests).flatMap(({ x, a, area, lines }): Fault[] => {
    const on = lines.map(l => ({ ...l, words: l.words.filter(w => x.strong?.some(b => { const [p, q, r, u] = common(b, w.ink); return r - p > (w.ink[2] - w.ink[0]) / 2 && u > q; }) && common(w.ink, area)[2] > common(w.ink, area)[0]) })).filter(l => l.words.length), size = Math.max(0, ...on.map(l => l.size));
    if (!on.length || size >= FINE[format] - 0.5) return [];
    const words = on.flatMap(l => l.words), more = (Math.ceil(FINE[format] / size * 10) / 10).toFixed(1);
    return [{
      key: `fine ${s.scene} ${x.id}`, at: s.t, size: -size, red: size < LEAST[format] - 0.5, text: `the film points at ${quote(words.map(w => w.text).join(' '))} in the photo "${x.id}", but its letters are only ${Math.floor(size)} px high. From about ${FINE[format]} px on people read them with ease.`,
      fix: `Show them ${more} times as large: crop: k.crop('${x.id}', ${naming(a, words)}, width, height), or photograph that part of the page narrower ("around" with "width" in assets/shots.json).`,
    }];
  }));
}

// ---- texts

const SAME = 3, LONG = 12;                                                          // so many words one after the other, with so many letters, are the same sentence. Two words may well stand in two places
const plain = (x: string): string[] => x.split(/\s+/).map(plainWord).filter(Boolean);
const holds = (all: string[], some: string[]): boolean => some.length >= SAME && some.join('').length >= LONG && all.some((_, i) => some.every((w, j) => all[i + j] === w));

/** One is the other, or most of it. That a document has the name which the question says is no repetition. */
const nearly = (x: string[], y: string[]): boolean => { const [all, some] = x.length < y.length ? [y, x] : [x, y]; return holds(all, some) && some.join('').length > all.join('').length * 0.6; };

/** The same words twice in one picture. Then the picture says only half of what it could. */
function twice(film: Film, seen: Seen[], format: Format): Finding[] {
  return seen.flatMap(s => {
    const texts = s.texts.filter(x => x.settled && clear(x) && x.role !== 'caption').map(x => ({ x, words: plain(x.text) }));
    const blocks = photos(film, s, format).filter(rests).flatMap(p => [...new Set(p.lines.flatMap(l => l.words.map(w => w.of)))].map(of => ({ id: p.x.id, words: p.lines.filter(l => l.size >= LEAST[format]).flatMap(l => l.words).filter((w: Word) => w.of === of && !p.over.some(y => hides(y, w.ink))).map(w => plainWord(w.text)).filter(Boolean) })));
    return texts.flatMap(({ x, words }, n): Finding[] => {
      const other = texts.slice(n + 1).find(y => (y.x.id !== x.id || !same(y.x.card, x.card)) && nearly(words, y.words)), photo = blocks.find(b => holds(b.words, words)); if (!other && !photo) return [];
      return [{
        key: `twice ${s.scene} ${x.id}`, at: s.t, text: `${quote(wordsIn(film, x))} stands there twice${other ? '' : `, as a text of the film and in the photo "${photo!.id}"`}.`,
        fix: `Take one of them out${other ? '' : ', or show a part of the photo that says something new'}. A headline says what one gets, and not once more what one sees (scenes/${s.scene}.js).`,
      }];
    });
  });
}

/** A text whose rows break anew while its size changes: its words jump from one row to another. What is typed gets longer, and that is no jump. */
function rebreaks(film: Film, seen: Seen[]): Finding[] {
  const flat = (x: SeenText) => x.text.replace(/\s+/g, ' ');
  return seen.flatMap((s, i) => {
    const old = seen[i - 1]; if (old?.scene !== s.scene || s.t - old.t > 0.15) return [];
    return s.texts.filter(x => clear(x) && !old.texts.some(y => y.id === x.id && y.text === x.text) && old.texts.some(y => y.id === x.id && clear(y) && flat(y) === flat(x))).map((x): Finding => ({
      key: `rows ${s.scene} ${x.id}`, at: s.t, text: `${quote(wordsIn(film, x))} breaks its rows anew on its way, so its words jump.`,
      fix: `Give it from the beginning the rows that it has at the end: the same size and w in its style, and let only s in its pose change. Or let a second one stand at the end already, and fade the first one out (${source(film, s.scene, x.move)}).`,
    }));
  });
}

// ---- the sender

const SOON = 3, WIDE = 300;                                                         // seconds, and pixels: rules of thumb, no measurement with people

/** Whose film it is: people should see that in the first seconds, and at the end large enough to remember it. `product`: its name in brief.md. */
export function sender(film: Film, seen: Seen[], product = ''): { first: Finding[]; last: Finding[] } {
  const names = [product, film.brand.name, film.brand.logo.words.join(' '), film.brand.texts.url].map(x => plain(x).join(' ')).filter(x => x.length > 2), end = film.scenes.at(-1)!;
  const there = seen.find(s => s.things.some(x => x.id === 'brand.logo' && clear(x)) || s.texts.some(x => clear(x) && names.some(n => ` ${plain(x.text).join(' ')} `.includes(` ${n} `)))), logos = calm(film, seen.filter(s => s.scene === end.id), s => s.things.filter(x => x.id === 'brand.logo')), wide = Math.max(0, ...logos.map(({ x }) => x.box[2] - x.box[0]));
  return {
    first: there && there.t <= SOON ? [] : [{
      key: 'sender', at: 0, to: there?.t ?? film.duration, text: there ? `nobody sees whose film this is before ${sec(there.t)} s.` : 'nobody sees whose film this is.',
      fix: `Put the sign of the logo and the name of the product at the top from the first picture on: k.logo({ x, y }, 64, false, true), and the name beside it with k.type.`,
    }],
    last: !logos.length || wide >= WIDE - 0.5 ? [] : [{ key: 'small logo', at: logos.at(-1)!.s.t, text: `the logo is only ${Math.round(wide)} px wide in the last picture. It should be about ${WIDE} px or more, so that the name stays in mind.`, fix: `Draw it ${(Math.ceil(WIDE / wide * 10) / 10).toFixed(1)} times as large: the number after its place in k.logo is the height of its sign (scenes/${end.id}.js).` }],
  };
}

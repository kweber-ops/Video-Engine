// From page.json to what Astro needs: which scenes share a stage, where the film stands, a still for every moment, and for every file a name that changes with its content.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { light, ratio, rgb } from '../engine/math.ts';
import type { SeenText } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { states } from '../project/approve.ts';
import { brandFile } from '../project/brand.ts';
import { filmFor, urlOf } from '../project/film.ts';
import { readJson } from '../project/json.ts';
import { STUDIO_DIR, StudioError, toUrlPath } from '../project/paths.ts';
import { filesOf, sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { drafts, type Draft } from '../render/export.ts';
import { fileIn } from '../server/files.ts';
import type { Block, For, Frame, Large, Own, Paper, Picture, Says, SiteData, Step, Take, Video, Win } from './data.ts';
import type { Draw } from './draw.ts';
import { ABOUT, areaOf, AROUND, inside, largest, leftAt, middle, placeOf, restIn, secondIn, shareAt, solid, type Box, type Edge, type Thing } from './geometry.ts';
import { anchorsOf, lengthOf, partsOf, piecesOf, stepOf, textsOf, type Half, type Page, type Piece, type Section, type Words } from './page.ts';
import { addressIn, idleParts, rowsIn } from './part.ts';
import { cuesOf, vttOf } from './subtitles.ts';

type Hero = Section & { kind: 'hero' };
type Pinned = Section & { kind: 'scenes' };
const WINS: Win[] = ['wide', 'tall'], STILLS: Record<Format, number[]> = { wide: [1600, 2560], tall: [900, 1440] }, LARGE: Record<Win, number[]> = { wide: [900, 1600], tall: [780, 1170] };

// ---- files

/** Puts something into the page under a name that changes with its content, and gives back its address. The name of a film stays as it is: the approval of the page recognises the film by it. */
type Store = (name: string, ext: string, data: Buffer | string) => string;
export const storeIn = (dir: string): Store => (name, ext, data) => {
  const file = `${name.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}${ext}`;
  writeFileSync(join(dir, file), data); return `/media/${file}`;
};
/** A file of the brand kit, by the rule of the server that shows it to the film. A link can lead anywhere, and what it leads to would be in the page for everybody to read. */
function kitFile(p: Project, file: string): Buffer {
  const name = toUrlPath(p.root, file), [kit, ...parts] = name.split('/'), own = fileIn(join(p.root, kit!), parts);
  if (!own) throw new StudioError('bad-brand', `The brand kit "${p.brief.brand}" uses ${name}, a hidden file or a link that leads out of ${kit}/.`, 'Put a copy of the file there, under a name that does not begin with a dot.');
  return readFileSync(own);
}
const wordsFor = (lang: string): Says => (lang === 'de' ? {
  skip: 'Zum Inhalt', menu: 'Auf dieser Seite', open: 'Menü', play: 'Film ansehen', length: '% Sekunden, mit Ton', subtitles: 'Untertitel', licences: 'Lizenzen', back: 'Zurück zur Seite', packages: 'Programmteile',
  papers: 'Einige Teile dieser Seite haben andere entwickelt und freigegeben. Hier steht, wer das ist und unter welcher Lizenz.',
} : {
  skip: 'Skip to content', menu: 'On this page', open: 'Menu', play: 'Watch the film', length: '% seconds, with sound', subtitles: 'Subtitles', licences: 'Licences', back: 'Back to the page', packages: 'Packages',
  papers: 'Some parts of this page were made and released by others. This is who they are, and under which licence.',
});

// ---- the brand kit as CSS

interface RawKit { legalName?: string; logo: { appIcon?: string }; shape?: { cardRadiusPx?: number; pillRadiusPx?: number } }
export const isDark = (hex: string): boolean => light(rgb(hex)) < .3;
/** Of these colours the one that can be read best on `ground`. */
const readable = (ground: string, colors: string[]): string => [...colors].sort((a, b) => ratio(rgb(b), rgb(ground)) - ratio(rgb(a), rgb(ground)))[0]!;

async function styleOf(p: Project, raw: RawKit, d: Draw, store: Store, texts: string): Promise<{ css: string; preload: string[] }> {
  const { colors: c, roles: r, fonts, logo } = p.brand, of = (role: keyof typeof r): string => c[r[role]]!, mix = (a: string, share: number, b: string): string => `color-mix(in srgb, ${a} ${share}%, ${b})`, preload: string[] = [], faces: string[] = [];
  for (const [job, weight] of [['display', 600], ['body', 400], ['logo', 700]] as const) {
    const f = fonts[job], { size, ascent, descent } = await d.metrics(f.family, weight, texts), pc = (n: number): string => `${(n * 100).toFixed(2)}%`;
    f.files.forEach((x, i) => {
      const url = store(f.family, extname(x.url), kitFile(p, x.url)); if (!i && job !== 'logo') preload.push(url);
      faces.push(`@font-face{font-family:"${f.family}";src:url(${url}) format("${({ '.ttf': 'truetype', '.otf': 'opentype', '.woff': 'woff' } as Record<string, string>)[extname(url)] ?? 'woff2'}");font-weight:${x.weight};font-display:swap}`);
    });
    // Until the typeface is there, Arial stands in and takes the same room, so that nothing jumps.
    faces.push(`@font-face{font-family:"${f.family} Arial";src:local("Arial"),local("ArialMT"),local("Liberation Sans"),local("Arimo");size-adjust:${pc(size)};ascent-override:${pc(ascent)};descent-override:${pc(descent)};line-gap-override:0%}`);
  }
  const face = (f: { family: string }): string => `"${f.family}","${f.family} Arial",Arial,sans-serif`, ink = of('ink'), paper = of('paper'), night = of('night'), onNight = of('onNight'), blue = c['dark.primary'] ?? of('accent2');
  const day = { background: paper, foreground: ink, card: of('card'), 'card-foreground': ink, primary: of('accent'), 'primary-foreground': of('onAccent'), muted: c.surfaceMuted ?? mix(ink, 6, paper), 'muted-foreground': of('muted'), border: c.border ?? mix(ink, 14, paper), ring: of('accent'), 'word-1': logo.wordColors[0], 'word-2': logo.wordColors[1] };
  const dark = { background: night, foreground: onNight, card: of('nightCard'), 'card-foreground': onNight, primary: blue, 'primary-foreground': readable(blue, [of('onAccent'), night, onNight]), muted: c['dark.surfaceMuted'] ?? mix(onNight, 10, night), 'muted-foreground': c['dark.foregroundMuted'] ?? mix(onNight, 70, night), border: c['dark.border'] ?? mix(onNight, 18, night), ring: blue, 'word-1': logo.wordColorsOnDark[0], 'word-2': logo.wordColorsOnDark[1] };
  const vars = (o: Record<string, string>): string => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');
  // "</" would end the styles, and what stands behind it would be a piece of the page.
  return { preload, css: `${faces.join('')}:root{${vars({ ...day, night, radius: `${raw.shape?.cardRadiusPx ?? 12}px`, pill: `${raw.shape?.pillRadiusPx ?? 9999}px`, display: face(fonts.display), body: face(fonts.body), wordmark: face(fonts.logo), track: `${fonts.display.track}em` })}}.dark,.on-dark{${vars(dark)}}`.replaceAll('</', '<\\/') };
}

// ---- the film in the page

/** The film that a window shows. A film that was made for one format only shows it everywhere. */
export const formatIn = (p: Project, win: Win): Format => (p.brief.places[win] || !Object.keys(p.brief.places).length ? win : win === 'tall' ? 'wide' : 'tall');

interface Moment { left: number; things: Thing[] }
/** What stands where, four times a second, all through these scenes. */
async function moments(film: Film, d: Draw, format: Format, scenes: string[], all: number): Promise<Moment[]> {
  const out: Moment[] = [];
  for (let left = 0; left < all; left += .25) out.push({ left, things: solid(film, await d.see(format, secondIn(film, scenes, left))) });
  return out;
}

/** One moment as a picture, with a part of what lies around it, because windows are rarely as wide as the film. */
async function stillOf(p: Project, d: Draw, store: Store, format: Format, t: number, film = false): Promise<Picture> {
  const { w, h } = SIZE[format], [x, y] = AROUND[format], set: string[] = []; let src = '';
  for (const width of STILLS[format]) { src = store(`${p.film}-${format}-${film ? 'poster-' : ''}${t.toFixed(1)}`, '.webp', await d.still({ format, t, width, film })); set.push(`${src} ${width}w`); }
  return { src, set: set.join(', '), w: w + 2 * x, h: h + 2 * y };
}

/** The sides at which something of the film ends in a straight line, at any of these seconds, seen with as much of what lies around the picture as a still shows. A small picture is enough for that, and twice as fast. With `film`, the film itself lies in the middle. */
async function softOf(d: Draw, format: Format, seconds: number[], film = false): Promise<Edge[]> {
  const { w: W, h: H } = SIZE[format], [x, y] = AROUND[format], u = format === 'wide' ? .3 : .22, w = Math.round((W + 2 * x) * u), h = Math.round((H + 2 * y) * u), out = new Set<Edge>();
  for (const t of seconds) for (const side of await d.hard({ format, t, w, h, place: { zoom: u / Math.min(w / W, h / H) }, film })) out.add(side);
  return [...out];
}

async function takeOf(p: Project, film: Film, d: Draw, store: Store, hero: Hero | null, pinned: Pinned | null, notes: string[]): Promise<Take> {
  const scenes = [...(hero?.scene ? [hero.scene] : []), ...(pinned?.scenes ?? [])], hold = hero?.scene ? lengthOf(p, [hero.scene]) : 0, all = lengthOf(p, scenes), at = (left: number): number => secondIn(film, scenes, left);
  const frame = {} as For<Frame>, ground = {} as For<string>, seen = {} as For<Moment[]>, place = pinned?.place ?? hero?.place;
  for (const w of WINS) {
    const format = formatIn(p, w); seen[w] = await moments(film, d, format, scenes, all);
    const { h: H } = SIZE[format], opening = Math.min(H * 2, ...seen[w].filter(m => m.left < hold).flatMap(m => m.things.map(t => t.box[0])));
    frame[w] = { format, soft: [], place: placeOf(format, place?.[w]), room: Math.max(0, Math.min(H * .45, ...seen[w].flatMap(m => m.things.map(t => t.box[1])))), line: Math.round(Math.min(H * 2, ...seen[w].filter(m => m.left >= hold).flatMap(m => m.things.filter(t => t.box[0] < opening).map(t => t.box[1])))) };
    ground[w] = scenes.length ? await d.ground(format, at(hold || all / 2)) : p.brand.colors[p.brand.roles[hero?.dark ? 'night' : 'paper']]!;
  }
  // The film needs the room beside the words from the first thing on that reaches up to them. The words of a beat begin at 12 % of the window, and two lines each of headline and text take 230 of its 1080 lines.
  const two = 230 / 1080, below = ({ format, place: { zoom, at, to } }: Frame): number => at[1] + (.12 + two - to[1]) * SIZE[format].h / zoom;
  const free = (from: number, to: number, line: (f: Frame) => number): For<number> => { const of = (w: Win): number => Math.round(Math.min(SIZE[frame[w].format].w, ...seen[w].filter(m => m.left >= from && m.left < to).flatMap(m => m.things.filter(t => t.box[1] < line(frame[w])).map(t => t.box[0])))); return { wide: of('wide'), tall: of('tall') }; };
  const shown: number[] = [], still = async (left: number): Promise<For<Picture>> => { shown.push(left); return { wide: await stillOf(p, d, store, frame.wide.format, at(left)), tall: await stillOf(p, d, store, frame.tall.format, at(left)) }; };
  /** In a usual large window words need 300 pixels beside the film. If something stands so high that they get less, they are pushed into a narrow column, and nobody sees why. */
  const tight = (name: string, from: number, to: number): void => {
    const f = frame.wide, { zoom, at, to: [x, y] } = f.place, { w: W, h: H } = SIZE[f.format], pic = Math.min(1440 / 1920, 900 / 1080), u = Math.min(1440 / W, 900 / H) * zoom, room = (left: number): number => 1440 * x + (left - at[0]) * u - (1440 - 1920 * pic) / 2 - 120 * pic - 40;
    const high = seen.wide.filter(m => m.left >= from && m.left < to).flatMap(m => m.things.filter(t => t.box[1] < below(f) && room(t.box[0]) < 300)), top = high.sort((a, b) => a.box[1] - b.box[1])[0]; if (!top) return;
    notes.push(`"${pinned!.id}", ${name}: "${top.name}" reaches up beside the words, so in a window of 1440 x 900 they get a column of only ${Math.max(240, Math.round(room(Math.min(...high.map(t => t.box[0])))))} px. With "place": { "wide": { …, "to": [${x}, ${(Math.ceil((.12 + two - (top.box[1] - at[1]) * zoom / H) * 100) / 100).toFixed(2)}] } } instead of [${x}, ${y}] it begins below them.`);
  };
  // The page opens on the first moment of the hero at which most of it is there.
  const most = Math.max(0, ...seen.wide.filter(m => m.left < hold).map(m => m.things.length)), first = seen.wide.find(m => m.left < hold && m.things.length === most)?.left ?? 0;
  // A little more than measured, so that no word breaks over a fraction of a pixel.
  const widest = async (text: string): Promise<number> => +(await d.widest(text, p.brand.fonts.display) + .02).toFixed(2);
  const beats: Take['beats'] = [], alone = !!pinned?.beats[0]!.alone, go = { hold, all, wait: alone ? pinned.beats[1]!.at : 0, begin: 0 };
  // Many scenes begin where the last one has ended. That picture stands there as long as the stage needs to come into the window, so the film begins with the first one that leaves the words their room.
  if (pinned && !hero && !alone) {
    const end = leftAt(go, pinned.beats[1]?.at ?? 1), room = free(0, end, below), busy = async (left: number): Promise<boolean> => { for (const w of WINS) { const f = frame[w], line = below(f), up = line - two * SIZE[f.format].h / f.place.zoom; if (solid(film, await d.see(f.format, at(left)), true).some(({ box: [l, t, , b] }) => l < room[w] - 20 && t < line && b > up)) return true; } return false; };
    for (let left = 0; left < Math.min(1, end); left += .05) if (!await busy(left)) { go.begin = +left.toFixed(2); break; }
  }
  const screens = pinned?.screens ?? 1 + Math.min(4, Math.max(1.5, (all - hold) / 2)), late = hero && pinned ? pinned.beats[0]!.at : 0;
  if (late) notes.push(`"${pinned!.id}", beat 1 "${pinned!.beats[0]!.title.text}": after the headline has left, the film goes on for up to ${Math.round(late * (screens - 1) * 900)} px of scrolling without any words, in a window of 1440 x 900. They come at second ${+at(leftAt(go, late)).toFixed(1)} of the film. With "at": 0 they come as soon as the headline has left.`);
  for (const [i, b] of (pinned?.beats ?? []).entries()) {
    const next = pinned!.beats[i + 1]?.at ?? 1, from = leftAt(go, b.at), to = leftAt(go, next), lone = alone && !i;
    // One moment for both windows, because a link to this beat leads to it, too.
    const rest = lone ? from : b.stop !== undefined ? leftAt(go, b.stop) : await restIn(async x => { const [one, two] = [await d.see(frame.wide.format, at(x)), await d.see(frame.tall.format, at(x))]; return { things: [...one.things, ...two.things], texts: [...one.texts, ...two.texts] }; }, from, to);
    const over = lone ? { wide: await d.top(frame.wide.format, at(from)), tall: await d.top(frame.tall.format, at(from)) } : undefined, bare = over && WINS.every(w => over[w] > SIZE[frame[w].format].h);
    beats.push({ id: i ? `${pinned!.id}-${i + 1}` : pinned!.id, at: b.at, title: b.title.text, ...(b.text ? { text: b.text.text } : {}), stop: b.stop ?? (lone ? next / 2 : shareAt(go, rest)), still: await still(rest), free: free(from, to, below), widest: await widest(b.title.text), alone: lone, ...(over && !bare ? { over } : {}) });
    if (!lone) tight(`beat ${i + 1} "${b.title.text}"`, from, to);
  }
  const dark = hero?.dark ?? pinned?.dark ?? isDark(ground.wide), note = hero?.note ?? pinned?.note, noteAt = hero?.noteAt ?? pinned?.noteAt, claim = hero && { ...(hero.name ? { name: hero.name.text } : {}), title: hero.title.text, ...(hero.text ? { text: hero.text.text } : {}), actions: stepsOf(hero.actions), free: free(first, hold, () => Infinity), widest: await widest(hero.title.text), ...(hero.scene ? { first: await still(first), last: await still(hold - .05) } : {}) };
  for (const w of WINS) frame[w].soft = await softOf(d, frame[w].format, [...seen[w].map(m => m.left).filter(x => x % .5 === 0), ...shown].map(at));
  return {
    kind: 'take', ids: [hero, pinned].flatMap(s => (s ? [s.id] : [])), dark, ground, frame, beats, screens, ...(pinned ? { describe: pinned.describe } : {}), ...(note ? { note: note.text, ...(noteAt ? { noteAt } : {}) } : {}),
    ...(claim ? { claim } : {}),
    film: scenes.length ? { scenes, first, ...go } : null,
  };
}

/** A piece of a scene, square and drawn as large as it is shown. Each window cuts it to its own shape, so what has to be whole fills only the middle of it. */
async function pieceOf(p: Project, film: Film, d: Draw, store: Store, section: string, { scene, at, format: always, show, describe }: Piece): Promise<{ large: Large; ground: For<string> }> {
  const s = film.scenes.find(x => x.id === scene)!, t = at === undefined ? s.still : Math.min(s.from + at, s.to - 1e-3), picture = {} as For<Picture>, ground = {} as For<string>;
  for (const win of WINS) {
    const format = always ?? formatIn(p, win), { w: W, h: H } = SIZE[format], seen = await d.see(format, t), named = new Map<string, Box>(), name = (id: string | undefined, box: Box): void => { const b = inside(format, box); if (id && id !== 'card' && !named.has(id) && areaOf(b)) named.set(id, b); };
    for (const x of seen.things) if (x.kind !== 'icon') { name(x.move, x.box); name(x.id, x.box); }
    for (const x of seen.texts) name(x.id, x.box);
    const fail = (what: string): StudioError => new StudioError('show-unknown', `page.json, section "${section}", "show": ${what}`, named.size ? `At second ${+(t - s.from).toFixed(2)} of scene ${scene} the ${format} picture has ${[...named.keys()].slice(0, 16).map(x => `"${x}"`).join(', ')}` : `Nothing stands in the ${format} picture of scene ${scene} at second ${+(t - s.from).toFixed(2)}. Take another "at"`);
    const pick = (id: string): Box => { const b = named.get(id); if (!b) throw fail(`there is no "${id}" in the ${format} picture.`); return b; }, own = show && typeof show === 'object' && !Array.isArray(show) ? show[format] : undefined;
    if (show && typeof show === 'object' && !Array.isArray(show) && !own) throw fail(`the place in the ${format} picture is missing: "${format}": [left, top, right, bottom].`);
    const most = largest(format, seen), all = own ? [own] : show ? [show].flat().map(x => pick(x as string)) : most ? [most] : []; if (!all.length) throw fail('there is nothing large in the picture.');
    const [l, u, r, b] = all.reduce((x, y) => [Math.min(x[0], y[0]), Math.min(x[1], y[1]), Math.max(x[2], y[2]), Math.max(x[3], y[3])]), side = Math.max(360, Math.max(r - l, b - u) / ABOUT), set: string[] = []; let src = ''; ground[win] = await d.ground(format, t);
    for (const px of LARGE[win]) { src = store(`${p.film}-${format}-${section}`, '.webp', await d.piece({ format, t, w: px, h: px, place: { zoom: px / side / Math.min(px / W, px / H), at: show ? [(l + r) / 2, (u + b) / 2] : [middle(l, r, side, W), middle(u, b, side, H)], to: [.5, .5] } }, ground[win])); set.push(`${src} ${px}w`); }
    picture[win] = { src, set: set.join(', '), w: LARGE[win].at(-1)!, h: LARGE[win].at(-1)! };
  }
  return { large: { picture, describe }, ground };
}
const stepsOf = (list: { label: Words; to: string }[] = []): Step[] => list.map(a => ({ label: a.label.text, to: a.to }));

/** The film as the scenes in the page need it, with the addresses of the page. The spoken lines come along, because a scene can follow their words. What only sounds stays away. */
async function filmData(p: Project, film: Film, d: Draw, store: Store, media: string, scenes: string[]): Promise<Film> {
  const used = await d.needs(scenes), read = await d.needs(scenes, 'words'), assets: Film['assets'] = {}, url = urlOf(p);
  // Where a picture comes from is a note for us, it may name a folder or an address inside the company. The places of its words are only sent along if a scene looks for them.
  for (const a of p.assets.filter(x => used.includes(x.id)).map(({ fact, words, ...x }) => ({ ...x, source: '', ...(words && read.includes(x.id) ? { words } : {}) }))) {
    const files = filesOf(a.file, a.frames), data: Buffer[] = []; let ext = extname(a.file);
    for (const f of files) {
      const small = await d.picture(url('asset', f)); if (small) ext = '.webp';
      data.push(small ?? readFileSync(join(p.dir, 'assets', f)));
    }
    if (!a.frames) { assets[a.id] = { ...a, url: store(a.id, ext, data[0]!) }; continue; }
    // The pictures of a sequence share one name, and only their number differs.
    const name = `${a.id.toLowerCase()}-${createHash('sha256').update(Buffer.concat(data)).digest('hex').slice(0, 10)}`;
    data.forEach((b, i) => { writeFileSync(join(media, `${name}-${String(i).padStart(3, '0')}${ext}`), b); }); assets[a.id] = { ...a, url: `/media/${name}-%03d${ext}` };
  }
  const svg = (file: string): string => store(basename(file, extname(file)), extname(file), kitFile(p, file)), plain = ({ family, track }: { family: string; track: number }) => ({ family, track, files: [] }), { display, body, logo } = p.brand.fonts;
  return { ...film, assets, effects: [], holds: [], music: { chords: [], sections: [] }, brand: { ...film.brand, fonts: { display: plain(display), body: plain(body), logo: plain(logo) }, logo: { ...film.brand.logo, mark: svg(p.brand.logo.mark), markOnDark: svg(p.brand.logo.markOnDark) } } };
}

/** The second whose picture stands for the film. Without a wish it comes from the first scene that the page has not shown above. The last one is the sender and says nothing about the film.
 *  If all were there, it is the beginning of the film, as soon as its own words are complete. The hero stands at the end of that scene, so this is another picture, and the film goes on from it. */
export async function posterAt(page: Page, film: Film, d: Pick<Draw, 'see'>): Promise<number> {
  const i = page.sections.findIndex(s => s.kind === 'film'), own = (page.sections[i] as Section & { kind: 'film' }).picture, scene = film.scenes.find(s => s.id === own?.scene); if (scene) return own!.at === undefined ? scene.still : Math.min(scene.from + own!.at, scene.to - 1e-3);
  const shown = page.sections.slice(0, i).flatMap(s => (s.kind === 'hero' ? [s.scene] : s.kind === 'scenes' ? s.scenes : piecesOf(s).map(x => x.scene)));
  const fresh = film.scenes.slice(0, -1).find(s => !shown.includes(s.id)); if (fresh) return fresh.still;
  const { from, still } = film.scenes[0]!, said = async (t: number): Promise<Map<string, SeenText>> => new Map((await d.see('wide', t, true)).texts.filter(x => !x.card).map(x => [x.id, x])), all = [...await said(still)];
  for (let t = from + .5; t < still; t += .5) { const now = await said(t); if (all.every(([id, x]) => now.get(id)?.text === x.text && (now.get(id)!.ratio ?? 1) >= (x.ratio ?? 1) * .8)) return t; }
  return still;
}
/** The finished film for both windows: the approved one, or the last draft if somebody works ahead. old: the drafts from before the last change of the film. Null if there is none. */
async function videoOf(p: Project, page: Page, film: Film, d: Draw, store: Store, ahead: boolean): Promise<{ video: For<Video>; ground: For<string>; old: Draft[] } | null> {
  const rows = await states(p), made = new Map<Format, Video>(), old: Draft[] = [], t = await posterAt(page, film, d);
  for (const format of ['wide', 'tall'] as const) {
    const name = `${p.film}-${format}-${page.lang}`, good = join(p.root, 'renders', `${name}.mp4`), draft = ahead && drafts(p).find(x => x.format === format && x.lang === page.lang);
    const ok = rows.some(x => x.what === 'film' && x.item === `${page.lang}.${format}` && x.state === 'ok'), file = ok ? good : draft ? draft.file : null;
    if (!file || !existsSync(file)) continue;
    if (!ok && draft && draft.made !== await sourcePrint(p, page.lang, format)) old.push(draft);
    const { w, h } = SIZE[format], cues = cuesOf(film.lines, { letters: format === 'tall' ? 28 : 42 });
    made.set(format, { file: store(name, '.mp4', readFileSync(file)), w, h, poster: await stillOf(p, d, store, format, t, true), sign: await d.sign(format, t), soft: await softOf(d, format, [t], true), ...(cues.length ? { subtitles: store(name, '.vtt', vttOf(cues)) } : {}) });
  }
  const wide = made.get('wide') ?? made.get('tall'), tall = made.get('tall') ?? made.get('wide');
  return wide && tall ? { video: { wide, tall }, ground: { wide: await d.ground(wide.w > wide.h ? 'wide' : 'tall', t), tall: await d.ground(tall.w > tall.h ? 'wide' : 'tall', t) }, old } : null;
}

// ---- licences

/** THIRD_PARTY.md as the page shows it, in the language of the page: one entry for each "## " with its "- Name: value" rows. Which file it is here helps no reader, and neither does a part that the page does not show. */
function papersOf(p: Project, page: Page, store: Store, notes: string[]): Pick<SiteData, 'papers' | 'licences'> {
  const file = join(p.dir, 'THIRD_PARTY.md'), text = existsSync(file) ? readFileSync(file, 'utf8') : '', own = rowsIn(page.lang), label = (x: string): string => own[Math.max(rowsIn('en').indexOf(x), rowsIn('de').indexOf(x))] ?? x, idle = idleParts(p, partsOf(page));
  const papers: Paper[] = text.split(/^## /m).slice(1).filter(entry => !idle.includes(addressIn(entry) ?? '')).map(entry => ({
    title: entry.split(/\r?\n/)[0]!.trim(),
    rows: [...entry.matchAll(/^- ([^:\n]+): *(\S.*)$/gm)].flatMap(([, name, value]) => {
      const link = /^<(https:\/\/[^>]+)>$/.exec(value!.trim()) ?? /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(value!.trim()), says = label(name!);
      return says === own[0] ? [] : [{ label: says, ...(link ? { text: link[1]!, url: link[2] ?? link[1]! } : { text: value!.replace(/`/g, '').trim() }) }];
    }),
  }));
  for (const { family, files } of new Map(Object.values(p.brand.fonts).map(f => [f.family, f])).values()) {
    const dir = files[0] ? dirname(files[0].url) : '', own = dir && readdirSync(dir).find(f => /\.txt$/i.test(f) && f.toLowerCase().includes(family.toLowerCase().replace(/\s/g, '')));
    if (!own) { notes.push(`The page does not name the licence of the font "${family}". If it has a free one, for example the SIL Open Font License, put its text beside the font as OFL-${family.replace(/\s/g, '')}.txt.`); continue; }
    const words = kitFile(p, join(dir, own)).toString('utf8'), [holder] = /^Copyright.*$/m.exec(words) ?? [];
    papers.push({ title: family, rows: [...(holder ? [{ label: 'Copyright', text: holder.replace(/^Copyright\s*/, '').replace(/\s*\(https?:.*$/, '') }] : []), { label: label('Licence'), text: /SIL OPEN FONT LICENSE/i.test(words) ? 'SIL Open Font License' : own, url: store(own.replace(/\.txt$/i, ''), '.txt', words) }] });
  }
  const names = [...new Set(papers.flatMap(x => x.rows.map(r => r.text)).flatMap(t => /^(MIT-0|MIT|Apache-2\.0)$/.exec(t)?.[1] ?? []))];
  return { papers, licences: names.map(name => ({ name, text: readFileSync(join(STUDIO_DIR, 'site', 'licences', `${name}.txt`), 'utf8') })) };
}

// ---- all of it

export interface Prepared { data: SiteData; film: Film | null; scenes: string[]; parts: string[]; notes: string[] }

/** A number stays on the line of the word it belongs to: "Seite 4", "§ 7", "20 Sekunden", "Presse P200". Browsers would break there. */
const NUMBER = /(?<=§|(?<!\p{L})\p{Lu}\p{L}{1,9}) (?=\p{Lu}?\d)|(?<=\d) (?=\p{Lu}\p{Ll})/gu;

export async function prepare(p: Project, plan: Page, d: Draw, o: { media: string; ahead: boolean }): Promise<Prepared> {
  mkdirSync(o.media, { recursive: true });
  const page = JSON.parse(JSON.stringify(plan), (key, x: unknown) => (key === 'text' && typeof x === 'string' ? x.replace(NUMBER, '\u00a0') : x)) as Page;
  const store = storeIn(o.media), film = filmFor(p, page.lang), raw = readJson<RawKit>(brandFile(p.root, p.brief.brand)), says = wordsFor(page.lang), blocks: Block[] = [], notes: string[] = [], order = p.script.scenes.map(s => s.id), b = p.brand;
  const made = page.sections.some(s => s.kind === 'film') ? await videoOf(p, page, film, d, store, o.ahead) : null, left = made ? null : page.sections.find(s => s.kind === 'film');
  if (left) notes.push(`The section "${left.id}" is left out: there is no finished film in "${page.lang}" yet. It comes in with the next build after the film is approved, or now from the last draft: npx studio export ${p.film} --ahead, then build with --ahead.`);
  if (made?.old.length) { const is = Math.round(made.old[0]!.seconds), now = Math.round(film.duration); notes.push(`The film in the page is from before its last change (${made.old.map(x => x.format).join(', ')})${is === now ? '' : `: it takes ${is} seconds instead of ${now}`}. Export it again, then build the page again: npx studio export ${p.film} --ahead`); }
  const open = <T extends { to: string }>(list: T[] = []): T[] => list.filter(x => !left || x.to !== `#${left.id}`), pictures = new Map<string, { src: string; width: number; height: number }>();
  /** Props of a part: texts become plain, 'asset:mails' becomes a picture. */
  const plain = async (v: unknown): Promise<unknown> => {
    if (typeof v === 'string' && v.startsWith('asset:')) {
      const a = p.assets.find(x => x.id === v.slice(6))!, file = filesOf(a.file, a.frames)[0]!, small = pictures.has(a.id) ? null : await d.picture(urlOf(p)('asset', file));
      if (!pictures.has(a.id)) pictures.set(a.id, { src: store(a.id, small ? '.webp' : extname(file), small ?? readFileSync(join(p.dir, 'assets', file))), width: a.w, height: a.h });
      return pictures.get(a.id);
    }
    if (Array.isArray(v)) return Promise.all(v.map(plain));
    if (typeof v !== 'object' || !v) return v;
    if ('text' in v && 'fact' in v) return (v as Words).text;
    return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await plain(x)] as const)));
  };

  for (let i = 0; i < page.sections.length; i++) {
    const s = page.sections[i]!, next = page.sections[i + 1];
    if (s.kind === 'hero') {
      // If the next scenes simply go on where the hero ends, both share one stage and the page is one take. A cut in the film stays a cut in the page.
      const hero: Hero = { ...s, actions: open(s.actions) }; let on = !!s.scene && next?.kind === 'scenes' && order.indexOf(next.scenes[0]!) === order.indexOf(s.scene) + 1 && JSON.stringify(s.place ?? next.place) === JSON.stringify(next.place);
      if (on) {
        const end = film.scenes.find(x => x.id === s.scene)!.to, cut: Win[] = []; for (const w of WINS) if (!await d.same(formatIn(p, w), end - 1e-3, end)) cut.push(w);
        if (cut.length) { on = false; notes.push(`"${s.id}" and "${next!.id}" stand on two stages, because the ${cut.join(' and the ')} picture jumps where ${s.scene} ends. If the next scene began with the same picture, the page would be one take.`); }
      }
      blocks.push(await takeOf(p, film, d, store, hero, on ? next as Pinned : null, notes)); if (on) i++;
    } else if (s.kind === 'scenes') blocks.push(await takeOf(p, film, d, store, null, s, notes));
    else {
      const head = { id: s.id, dark: !!s.dark, ...(s.air ? { air: s.air } : {}), ...('note' in s && s.note ? { note: s.note.text } : {}) }, text = 'text' in s && s.text ? { text: s.text.text } : {}, steps = stepsOf(open('actions' in s ? s.actions : [])), wide = async (words: string): Promise<number> => +(await d.widest(words, b.fonts.display) + .02).toFixed(2);
      const [one, two] = await Promise.all(piecesOf(s).map(x => pieceOf(p, film, d, store, s.id, x))), on = (ground: For<string>): Own => ({ ground, dark: s.dark ?? isDark(ground.wide) }), half = ({ title, text }: Half, x: typeof one) => ({ title: title.text, ...(text ? { text: text.text } : {}), ...x!.large });
      if (s.kind === 'film') { if (made) blocks.push({ ...head, ...on(made.ground), kind: 'film', title: s.title.text, ...text, ...(s.note === undefined ? { note: says.length.replace('%', String(Math.round(film.duration))) } : {}), describe: s.describe, video: made.video }); }
      else if (s.kind === 'closeup') blocks.push({ ...head, ...on(one!.ground), kind: 'closeup', title: s.title.text, ...text, actions: steps, large: one!.large, left: s.side === 'left', widest: await wide(s.title.text) });
      else if (s.kind === 'compare') blocks.push({ ...head, ...on(one!.ground), kind: 'compare', ...(s.title ? { title: s.title.text } : {}), before: half(s.before, one), after: half(s.after, two) });
      else if (s.kind === 'sentence') blocks.push({ ...head, kind: 'sentence', title: s.title.text, ...text, widest: await wide(`${s.title.text} ${s.text?.text ?? ''}`) });
      else if (s.kind === 'text') blocks.push({ ...head, kind: 'text', title: s.title.text, paragraphs: s.paragraphs.map(x => x.text) });
      else if (s.kind === 'questions') blocks.push({ ...head, kind: 'questions', title: s.title.text, items: s.items.map(x => ({ q: x.q.text, a: x.a.text, ...(x.source ? { source: x.source.text } : {}) })) });
      else if (s.kind === 'call') blocks.push({ ...head, ...(one ? { ...on(one.ground), large: one.large } : {}), kind: 'call', title: s.title.text, ...text, actions: steps, widest: await wide(s.title.text) });
      else blocks.push({ ...head, kind: 'part', part: s.part, props: await plain(s.props) as Record<string, unknown> });
    }
  }
  // Where two sections meet that are both light or both dark, the one melts into the other. If both lie on a scene, the upper one has done so already, and the light of the lower one begins softly. The page ends with its foot, which is light.
  const flat = (dark: boolean): For<string> => { const c = b.colors[b.roles[dark ? 'night' : 'paper']]!; return { wide: c, tall: c }; }, groundOf = (x: Block | undefined): For<string> => (x && 'ground' in x && x.ground) || flat(!!x?.dark);
  for (const [i, x] of blocks.entries()) if ('ground' in x && x.ground) { const [up, down] = [blocks[i - 1], blocks[i + 1]]; if (up && up.dark === x.dark) x.above = 'ground' in up ? x.ground : groundOf(up); if (!!down?.dark === x.dark) x.below = groundOf(down); }
  // Such a line points at words of the film, and on the page there are none.
  const silent = ['shared', ...new Set(page.sections.flatMap(s => (s.kind === 'hero' ? [s.scene ?? ''] : s.kind === 'scenes' ? s.scenes : piecesOf(s).map(x => x.scene))))].filter(id => p.scenes[id] && /\bpointer\s*\(/.test(readFileSync(p.scenes[id], 'utf8').replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '')));
  if (silent.length) notes.push(`The lines that ${silent.join(', ')} ${silent.length > 1 ? 'draw' : 'draws'} with k.pointer are not on the page, because they point at words that stand there as normal text. A line that belongs to the picture itself stays if it is drawn with k.line.`);

  const scenes = [...new Set(blocks.flatMap(x => (x.kind === 'take' && x.film ? x.film.scenes : [])))], step = stepOf(page), { css, preload } = await styleOf(p, raw, d, store, textsOf(page).map(x => x.text).join(' '));
  const logo = (f: string): string => store(basename(f, extname(f)), extname(f), kitFile(p, f)), url = b.texts.url, home = url ? { label: `${b.name}, ${url}`, to: /^https:/.test(url) ? url : `https://${url}` } : { label: b.name, to: `#${page.sections[0]!.id}` };
  const image = page.url ? store('share', '.jpg', await d.shot({ format: 'wide', t: film.scenes[Math.floor(film.scenes.length / 2)]!.still, w: 1200, h: 675, film: true, type: 'jpeg' })) : undefined, names = new Set(anchorsOf(page));
  return {
    film: scenes.length ? await filmData(p, film, d, store, o.media, scenes) : null, scenes, notes, parts: partsOf(page),
    data: {
      lang: page.lang, title: page.title.text, description: page.description.text, ...(page.url ? { url: page.url } : {}), icon: logo(raw.logo.appIcon ? join(dirname(brandFile(p.root, p.brief.brand)), raw.logo.appIcon) : b.logo.mark), ...(image ? { image } : {}), css, preload,
      logo: { mark: logo(b.logo.mark), onDark: logo(b.logo.markOnDark), words: b.logo.words }, name: raw.legalName ?? b.name, home, ...(step ? { step: stepsOf([step])[0]! } : {}), nav: open(page.nav).filter(x => !x.to.startsWith('#') || names.has(x.to.slice(1))), legal: page.legal, blocks,
      says: { ...says, length: says.length.replace('%', String(Math.round(film.duration))) }, ...papersOf(p, page, store, notes),
    },
  };
}

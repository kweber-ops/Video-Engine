// From page.json to what Astro needs: which scenes share a stage, where the film stands, a still for every moment, and for every file a name that changes with its content.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { states } from '../project/approve.ts';
import { brandFile } from '../project/brand.ts';
import { filmFor, urlOf } from '../project/film.ts';
import { readJson } from '../project/json.ts';
import { STUDIO_DIR, StudioError, toUrlPath } from '../project/paths.ts';
import { filesOf } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { drafts } from '../render/export.ts';
import { fileIn } from '../server/files.ts';
import type { Block, For, Frame, Paper, Picture, Says, SiteData, Step, Take, Video, Win } from './data.ts';
import type { Draw } from './draw.ts';
import { AROUND, leftAt, placeOf, restIn, secondIn, shareAt, solid, type Thing } from './geometry.ts';
import { anchorsOf, lengthOf, partsOf, type Page, type Section, type Words } from './page.ts';
import { cuesOf, vttOf } from './subtitles.ts';

type Hero = Section & { kind: 'hero' };
type Pinned = Section & { kind: 'scenes' };
const WINS: Win[] = ['wide', 'tall'], STILLS: Record<Format, number[]> = { wide: [1600, 2560], tall: [900, 1440] };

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
  skip: 'Zum Inhalt', menu: 'Auf dieser Seite', play: 'Film ansehen', length: '% Sekunden, mit Ton', subtitles: 'Untertitel', licences: 'Lizenzen', back: 'Zurück zur Seite', packages: 'Programmteile',
  papers: 'Einige Teile dieser Seite haben andere entwickelt und freigegeben. Hier steht, wer das ist und unter welcher Lizenz.',
} : {
  skip: 'Skip to content', menu: 'On this page', play: 'Watch the film', length: '% seconds, with sound', subtitles: 'Subtitles', licences: 'Licences', back: 'Back to the page', packages: 'Packages',
  papers: 'Some parts of this page were made and released by others. This is who they are, and under which licence.',
});

// ---- the brand kit as CSS

interface RawKit { legalName?: string; logo: { appIcon?: string }; shape?: { cardRadiusPx?: number; pillRadiusPx?: number } }
const light = (hex: string): number => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r! + .7152 * g! + .0722 * b!; };
export const isDark = (hex: string): boolean => light(hex) < .25;
/** Of these colours the one that can be read best on `ground`. */
const readable = (ground: string, colors: string[]): string => { const apart = (c: string): number => (Math.max(light(c), light(ground)) + .05) / (Math.min(light(c), light(ground)) + .05); return [...colors].sort((a, b) => apart(b) - apart(a))[0]!; };

async function styleOf(p: Project, raw: RawKit, d: Draw, store: Store): Promise<{ css: string; preload: string[] }> {
  const { colors: c, roles: r, fonts, logo } = p.brand, of = (role: keyof typeof r): string => c[r[role]]!, mix = (a: string, share: number, b: string): string => `color-mix(in srgb, ${a} ${share}%, ${b})`, preload: string[] = [], faces: string[] = [];
  for (const [job, weight] of [['display', 600], ['body', 400], ['logo', 700]] as const) {
    const f = fonts[job], { size, ascent, descent } = await d.metrics(f.family, weight), pc = (n: number): string => `${(n * 100).toFixed(2)}%`;
    f.files.forEach((x, i) => {
      const url = store(f.family, extname(x.url), kitFile(p, x.url)); if (!i && job !== 'logo') preload.push(url);
      faces.push(`@font-face{font-family:"${f.family}";src:url(${url}) format("${({ '.ttf': 'truetype', '.otf': 'opentype', '.woff': 'woff' } as Record<string, string>)[extname(url)] ?? 'woff2'}");font-weight:${x.weight};font-display:swap}`);
    });
    // Until the typeface is there, Arial stands in and takes exactly the same room, so nothing jumps.
    faces.push(`@font-face{font-family:"${f.family} Arial";src:local("Arial"),local("ArialMT"),local("Liberation Sans"),local("Arimo");size-adjust:${pc(size)};ascent-override:${pc(ascent)};descent-override:${pc(descent)};line-gap-override:0%}`);
  }
  const face = (f: { family: string }): string => `"${f.family}","${f.family} Arial",Arial,sans-serif`, ink = of('ink'), paper = of('paper'), night = of('night'), onNight = of('onNight'), blue = c['dark.primary'] ?? of('accent2');
  const light_ = { background: paper, foreground: ink, card: of('card'), 'card-foreground': ink, primary: of('accent'), 'primary-foreground': of('onAccent'), muted: c.surfaceMuted ?? mix(ink, 6, paper), 'muted-foreground': of('muted'), border: c.border ?? mix(ink, 14, paper), ring: of('accent'), 'word-1': logo.wordColors[0], 'word-2': logo.wordColors[1] };
  const dark = { background: night, foreground: onNight, card: of('nightCard'), 'card-foreground': onNight, primary: blue, 'primary-foreground': readable(blue, [of('onAccent'), night, onNight]), muted: c['dark.surfaceMuted'] ?? mix(onNight, 10, night), 'muted-foreground': c['dark.foregroundMuted'] ?? mix(onNight, 70, night), border: c['dark.border'] ?? mix(onNight, 18, night), ring: blue, 'word-1': logo.wordColorsOnDark[0], 'word-2': logo.wordColorsOnDark[1] };
  const vars = (o: Record<string, string>): string => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');
  // "</" would end the styles, and what stands behind it would be a piece of the page.
  return { preload, css: `${faces.join('')}:root{${vars({ ...light_, night, radius: `${raw.shape?.cardRadiusPx ?? 12}px`, pill: `${raw.shape?.pillRadiusPx ?? 9999}px`, display: face(fonts.display), body: face(fonts.body), wordmark: face(fonts.logo), track: `${fonts.display.track}em` })}}.dark,.on-dark{${vars(dark)}}`.replaceAll('</', '<\\/') };
}

// ---- the film in the page

/** The film that a window shows. A film that was made for one format only shows it everywhere. */
const formatIn = (p: Project, win: Win): Format => (p.brief.places[win] || !Object.keys(p.brief.places).length ? win : win === 'tall' ? 'wide' : 'tall');

interface Moment { left: number; things: Thing[] }
/** What stands where, four times a second, all through these scenes. */
async function moments(film: Film, d: Draw, format: Format, scenes: string[], all: number): Promise<Moment[]> {
  const out: Moment[] = [];
  for (let left = 0; left < all; left += .25) out.push({ left, things: solid(film, await d.see(format, secondIn(film, scenes, left))) });
  return out;
}

async function takeOf(p: Project, film: Film, d: Draw, store: Store, hero: Hero | null, pinned: Pinned | null): Promise<Take> {
  const scenes = [...(hero?.scene ? [hero.scene] : []), ...(pinned?.scenes ?? [])], hold = hero?.scene ? lengthOf(p, [hero.scene]) : 0, all = lengthOf(p, scenes), at = (left: number): number => secondIn(film, scenes, left);
  const frame = {} as For<Frame>, ground = {} as For<string>, seen = {} as For<Moment[]>, place = pinned?.place ?? hero?.place;
  for (const w of WINS) {
    const format = formatIn(p, w); seen[w] = await moments(film, d, format, scenes, all);
    const { h: H } = SIZE[format], opening = Math.min(H * 2, ...seen[w].filter(m => m.left < hold).flatMap(m => m.things.map(t => t.box[0])));
    frame[w] = { format, place: placeOf(format, place?.[format]), room: Math.max(0, Math.min(H * .45, ...seen[w].flatMap(m => m.things.map(t => t.box[1])))), line: Math.round(Math.min(H * 2, ...seen[w].filter(m => m.left >= hold).flatMap(m => m.things.filter(t => t.box[0] < opening).map(t => t.box[1])))) };
    ground[w] = scenes.length ? await d.ground(format, at(hold || all / 2)) : p.brand.colors[p.brand.roles[hero?.dark ? 'night' : 'paper']]!;
  }
  // The film needs the room beside the words from the first thing on that reaches up to them. The words of a beat begin at 12 % of the window, and two lines each of headline and text take 230 pixels of the film.
  const below = ({ format, place: { zoom, at, to } }: Frame): number => at[1] + ((.12 - to[1]) * SIZE[format].h + 230) / zoom;
  const free = (from: number, to: number, line: (f: Frame) => number): For<number> => { const of = (w: Win): number => Math.round(Math.min(SIZE[frame[w].format].w, ...seen[w].filter(m => m.left >= from && m.left < to).flatMap(m => m.things.filter(t => t.box[1] < line(frame[w])).map(t => t.box[0])))); return { wide: of('wide'), tall: of('tall') }; };
  const still = async (left: number): Promise<For<Picture>> => {
    const one = async (w: Win): Promise<Picture> => {
      const { format } = frame[w], { w: W, h: H } = SIZE[format], [x, y] = AROUND[format], set: string[] = [], t = at(left); let src = '';
      for (const width of STILLS[format]) { src = store(`${p.film}-${format}-${t.toFixed(1)}`, '.webp', await d.still({ format, t, width })); set.push(`${src} ${width}w`); }
      return { src, set: set.join(', '), w: W + 2 * x, h: H + 2 * y };
    };
    return { wide: await one('wide'), tall: await one('tall') };
  };
  // The page opens on the first moment of the hero at which most of it is there.
  const most = Math.max(0, ...seen.wide.filter(m => m.left < hold).map(m => m.things.length)), first = seen.wide.find(m => m.left < hold && m.things.length === most)?.left ?? 0;
  // A little more than measured, so that no word breaks over a fraction of a pixel.
  const widest = async (text: string): Promise<number> => +(await d.widest(text, p.brand.fonts.display) + .02).toFixed(2);
  const beats: Take['beats'] = [], alone = !!pinned?.beats[0]!.alone, go = { hold, all, wait: alone ? pinned.beats[1]!.at : 0 };
  for (const [i, b] of (pinned?.beats ?? []).entries()) {
    const next = pinned!.beats[i + 1]?.at ?? 1, from = leftAt(go, b.at), to = leftAt(go, next), lone = alone && !i;
    // One moment for both windows, because a link to this beat leads to it, too.
    const rest = await restIn(async x => { const [one, two] = [await d.see(frame.wide.format, at(x)), await d.see(frame.tall.format, at(x))]; return { things: [...one.things, ...two.things], texts: [...one.texts, ...two.texts] }; }, from, to);
    beats.push({ id: i ? `${pinned!.id}-${i + 1}` : pinned!.id, at: b.at, title: b.title.text, ...(b.text ? { text: b.text.text } : {}), stop: lone ? next / 2 : shareAt(go, rest), still: await still(rest), free: free(from, to, below), widest: await widest(b.title.text), alone: lone });
  }
  const dark = hero?.dark ?? pinned?.dark ?? isDark(ground.wide), note = hero?.note ?? pinned?.note;
  return {
    kind: 'take', ids: [hero, pinned].flatMap(s => (s ? [s.id] : [])), dark, ground, frame, beats, screens: pinned?.screens ?? 1 + Math.min(4, Math.max(1.5, (all - hold) / 2)), ...(pinned ? { describe: pinned.describe } : {}), ...(note ? { note: note.text } : {}),
    ...(hero ? { claim: { title: hero.title.text, ...(hero.text ? { text: hero.text.text } : {}), actions: stepsOf(hero.actions), free: free(first, hold, () => Infinity), widest: await widest(hero.title.text), ...(hero.scene ? { first: await still(first), last: await still(hold - .05) } : {}) } } : {}),
    film: scenes.length ? { scenes, first, ...go } : null,
  };
}
const stepsOf = (list: { label: Words; to: string }[] = []): Step[] => list.map(a => ({ label: a.label.text, to: a.to }));

/** The film as the scenes in the page need it, with the addresses of the page. */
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
  return { ...film, assets, lines: [], effects: [], holds: [], music: { chords: [], sections: [] }, brand: { ...film.brand, fonts: { display: plain(display), body: plain(body), logo: plain(logo) }, logo: { ...film.brand.logo, mark: svg(p.brand.logo.mark), markOnDark: svg(p.brand.logo.markOnDark) } } };
}

/** The finished film for both windows: the approved one, or the last draft if somebody works ahead. Null if there is none. */
async function videoOf(p: Project, page: Page, film: Film, d: Draw, store: Store, ahead: boolean): Promise<For<Video> | null> {
  const rows = await states(p), made = new Map<Format, Video>(), middle = film.scenes[Math.floor(film.scenes.length / 2)]!;
  for (const format of ['wide', 'tall'] as const) {
    const name = `${p.film}-${format}-${page.lang}`, good = join(p.root, 'renders', `${name}.mp4`), draft = drafts(p).find(x => x.format === format && x.lang === page.lang)?.file;
    const file = rows.some(x => x.what === 'film' && x.item === `${page.lang}.${format}` && x.state === 'ok') ? good : ahead && draft ? draft : null;
    if (!file || !existsSync(file)) continue;
    const { w, h } = SIZE[format], cues = cuesOf(film.lines, { letters: format === 'tall' ? 28 : 42 }), poster = async (width: number): Promise<string> => store(`${name}-poster`, '.webp', await d.shot({ format, t: middle.still, w: width, h: Math.round(width * h / w), film: true, type: 'webp' }));
    const [small, large] = [await poster(w / 2), await poster(format === 'wide' ? 1600 : w)];
    made.set(format, { file: store(name, '.mp4', readFileSync(file)), w, h, poster: { src: large, set: `${small} ${w / 2}w, ${large} ${format === 'wide' ? 1600 : w}w`, w, h }, ...(cues.length ? { subtitles: store(name, '.vtt', vttOf(cues)) } : {}) });
  }
  const wide = made.get('wide') ?? made.get('tall'), tall = made.get('tall') ?? made.get('wide');
  return wide && tall ? { wide, tall } : null;
}

// ---- licences

const LABELS: Record<string, string> = { File: 'Datei', Source: 'Quelle', Author: 'Urheber', Licence: 'Lizenz', Changes: 'Änderungen' };
/** THIRD_PARTY.md as the page shows it: one entry for each "## " with its "- Name: value" rows. */
function papersOf(p: Project, page: Page, store: Store, notes: string[]): Pick<SiteData, 'papers' | 'licences'> {
  const file = join(p.dir, 'THIRD_PARTY.md'), text = existsSync(file) ? readFileSync(file, 'utf8') : '', label = (x: string): string => (page.lang === 'de' ? LABELS[x] ?? x : x);
  const papers: Paper[] = text.split(/^## /m).slice(1).map(entry => ({
    title: entry.split(/\r?\n/)[0]!.trim(),
    rows: [...entry.matchAll(/^- ([^:\n]+): *(\S.*)$/gm)].map(([, name, value]) => {
      const link = /^<(https:\/\/[^>]+)>$/.exec(value!.trim()) ?? /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(value!.trim());
      return { label: label(name!), ...(link ? { text: link[1]!, url: link[2] ?? link[1]! } : { text: value!.replace(/`/g, '').trim() }) };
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
  const video = page.sections.some(s => s.kind === 'film') ? await videoOf(p, page, film, d, store, o.ahead) : null, left = video ? null : page.sections.find(s => s.kind === 'film');
  if (left) notes.push(`The section "${left.id}" is left out: there is no finished film in "${page.lang}" yet. It comes in with the next build after the film is approved, or now from the last draft: npx studio export ${p.film} --ahead, then build with --ahead.`);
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
    const s = page.sections[i]!, head = { id: s.id, dark: !!s.dark }, next = page.sections[i + 1];
    if (s.kind === 'hero') {
      // If the next scenes simply go on where the hero ends, both share one stage and the page is one take. A cut in the film stays a cut in the page.
      const hero: Hero = { ...s, actions: open(s.actions) }; let on = !!s.scene && next?.kind === 'scenes' && order.indexOf(next.scenes[0]!) === order.indexOf(s.scene) + 1 && JSON.stringify(s.place ?? next.place) === JSON.stringify(next.place);
      if (on) {
        const end = film.scenes.find(x => x.id === s.scene)!.to, cut: Win[] = []; for (const w of WINS) if (!await d.same(formatIn(p, w), end - 1e-3, end)) cut.push(w);
        if (cut.length) { on = false; notes.push(`"${s.id}" and "${next!.id}" stand on two stages, because the ${cut.join(' and the ')} picture jumps where ${s.scene} ends. If the next scene began with the same picture, the page would be one take.`); }
      }
      blocks.push(await takeOf(p, film, d, store, hero, on ? next as Pinned : null)); if (on) i++;
    } else if (s.kind === 'scenes') blocks.push(await takeOf(p, film, d, store, null, s));
    else if (s.kind === 'film') { if (video) blocks.push({ ...head, kind: 'film', title: s.title.text, ...(s.text ? { text: s.text.text } : {}), describe: s.describe, video }); }
    else if (s.kind === 'text') blocks.push({ ...head, kind: 'text', title: s.title.text, paragraphs: s.paragraphs.map(x => x.text) });
    else if (s.kind === 'questions') blocks.push({ ...head, kind: 'questions', title: s.title.text, items: s.items.map(x => ({ q: x.q.text, a: x.a.text })) });
    else if (s.kind === 'call') blocks.push({ ...head, kind: 'call', title: s.title.text, ...(s.text ? { text: s.text.text } : {}), actions: stepsOf(open(s.actions)) });
    else blocks.push({ ...head, kind: 'part', part: s.part, props: await plain(s.props) as Record<string, unknown> });
  }

  const takes = blocks.flatMap(x => (x.kind === 'take' && x.film ? [x.film.scenes] : [])).flat(), scenes = [...new Set(takes)], made = scenes.length ? await filmData(p, film, d, store, o.media, scenes) : null, { css, preload } = await styleOf(p, raw, d, store);
  const logo = (f: string): string => store(basename(f, extname(f)), extname(f), kitFile(p, f)), url = b.texts.url, home = url ? { label: `${b.name}, ${url}`, to: /^https:/.test(url) ? url : `https://${url}` } : { label: b.name, to: `#${page.sections[0]!.id}` };
  const image = page.url ? store('share', '.jpg', await d.shot({ format: 'wide', t: film.scenes[Math.floor(film.scenes.length / 2)]!.still, w: 1200, h: 675, film: true, type: 'jpeg' })) : undefined, names = new Set(anchorsOf(page));
  return {
    film: made, scenes, notes, parts: partsOf(page),
    data: {
      lang: page.lang, title: page.title.text, description: page.description.text, ...(page.url ? { url: page.url } : {}), icon: logo(raw.logo.appIcon ? join(dirname(brandFile(p.root, p.brief.brand)), raw.logo.appIcon) : b.logo.mark), ...(image ? { image } : {}), css, preload,
      logo: { mark: logo(b.logo.mark), onDark: logo(b.logo.markOnDark), words: b.logo.words }, name: raw.legalName ?? b.name, home, nav: open(page.nav).filter(x => !x.to.startsWith('#') || names.has(x.to.slice(1))), legal: page.legal, blocks,
      says: { ...says, length: says.length.replace('%', String(Math.round(film.duration))) }, ...papersOf(p, page, store, notes),
    },
  };
}

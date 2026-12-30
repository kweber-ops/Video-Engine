// Reads a brand kit. brand/brand.json is the kit of the house, brands/<id>.json are kits of other brands with the same fields.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { COLOR_ROLES, FPS, type BrandKit, type ColorRole } from '../engine/types.ts';
import { wordsOf } from '../engine/words.ts';
import { readJson } from './json.ts';
import { inside, StudioError, toUrlPath } from './paths.ts';

interface FontEntry { family: string; file?: string; files?: { file: string; weight: string }[]; weight?: string; letterSpacingEm?: number }
interface KitFile {
  id: string; name: string; colors: Record<string, unknown>; roles?: Partial<Record<ColorRole, string>>;
  fonts: Record<'display' | 'body' | 'logo', FontEntry>;
  logo: { mark: string; markOnDark?: string; appIcon?: string; wordmark: { primary: string; secondary: string } };
  shape?: { cardRadiusPx?: number; pillRadiusPx?: number };
  copy: Record<string, string>; copyIn?: Record<string, Record<string, string>>; say?: Record<string, Record<string, string>>; motion: { maxTransitionFrames: number; easing: [number, number, number, number] };
  rules: { maxWordsPerLine: number; minFontPxAt1080p: number; safeAreaPx: { x: number; y: number } };
}

/** Which colour of the kit does which job. A kit can carry its own `roles`. */
const ROLES: Record<ColorRole, string> = {
  paper: 'background', card: 'surface', ink: 'foreground', muted: 'foregroundMuted', accent: 'primary', accent2: 'primaryBright',
  onAccent: 'onPrimary', night: 'dark.background', nightCard: 'dark.surface', onNight: 'dark.foreground',
};

/** The kit that every film uses whose brief names no brand. */
const HOUSE = ['brand', 'brand.json'] as const;
/** The name of this kit: the "id" in brand/brand.json. '' if the file is missing or broken, readBrand then says so. */
export function houseBrand(root: string): string {
  try { return String(readJson<{ id?: string }>(join(root, ...HOUSE)).id ?? ''); } catch { return ''; }
}

export function brandFile(root: string, id: string): string {
  const own = join(root, 'brands', `${id}.json`), house = houseBrand(root);
  return !existsSync(own) && (!id || !house || id === house) ? join(root, ...HOUSE) : own;
}

const PLACE = 'put the fonts and the logo there, or write ../brand/fonts/… to use those of the kit in brand/.';

/** Says what is wrong with a kit before anything is drawn with it. Its values go into the style of the page as they are, so each one has to be what it says: "12px" for a number would silently become 12pxpx. */
export function readBrand(root: string, id: string): BrandKit {
  const file = brandFile(root, id);
  if (!existsSync(file)) throw new StudioError('no-brand', `There is no brand kit${id ? ` "${id}"` : ''}. Expected ${file}.`, file.startsWith(join(root, 'brands')) ? `Copy brand/brand.json to brands/${id}.json and change the values. Paths in it count from brands/: ${PLACE}` : 'Get the folder brand/ back from git.');
  const k = readJson<KitFile>(file), dir = dirname(file), at = (f: string) => join(dir, f), low = (c: unknown) => String(c).toLowerCase();
  const need = (good: boolean, what: string, is: unknown, how: string): void => { if (!good) throw new StudioError('bad-brand', `${what} in the brand kit "${id}" is "${is}". ${how}`); };
  const number = (what: string, v: unknown, example: number) => need(v === undefined || typeof v === 'number', what, v, `Write a number without a unit, for example ${example}.`);

  const colors: Record<string, string> = {};
  for (const [name, v] of Object.entries(k.colors)) {
    if (!v || typeof v !== 'object') colors[name] = low(v);
    else for (const [sub, w] of Object.entries(v)) colors[`${name}.${sub}`] = low(w);
  }
  for (const [name, c] of Object.entries(colors)) need(/^#[0-9a-f]{6}$/.test(c), `The colour "${name}"`, c, 'Colours look like #1450e5.');
  number('"cardRadiusPx"', k.shape?.cardRadiusPx, 12); number('"pillRadiusPx"', k.shape?.pillRadiusPx, 12);

  const roles = { ...ROLES, ...k.roles };
  for (const r of COLOR_ROLES) if (!colors[roles[r]]) throw new StudioError('bad-brand', `The brand kit "${id}" has no colour "${roles[r]}" for the job "${r}". Add it, or name another colour under "roles".`);

  for (const [lang, list] of Object.entries(k.say ?? {})) for (const [name, say] of Object.entries(list)) {
    need(typeof say === 'string' && !!say.trim() && wordsOf(say).length === wordsOf(name).length, `The spelling of "${name}" for the voice (say, ${lang})`, say, 'It needs as many words as the name, because every word of the film gets its own second. Join them with hyphens.');
  }
  const names = [k.logo.mark, k.logo.markOnDark, k.logo.appIcon].filter(f => f !== undefined);
  const font = (name: keyof KitFile['fonts']) => {
    const f = k.fonts[name] ?? { family: '' }, files = f.files ?? [{ file: f.file ?? '', weight: f.weight ?? '400' }];
    need(/^[\p{L}\p{N} -]+$/u.test(f.family ?? ''), `The family of the font "${name}"`, f.family, 'Write only its name, with letters, digits, spaces and hyphens.');
    number(`"letterSpacingEm" of the font "${name}"`, f.letterSpacingEm, -0.025); names.push(...files.map(x => x.file));
    for (const x of files) {
      need(!!x.file, `The file of the font "${name}"`, x.file ?? '', 'Write its path, for example "fonts/Name.woff2".');
      need(/^\d+( \d+)?$/.test(x.weight), `The weight of the font "${name}"`, x.weight, 'Write it in digits, for example "700", or "300 700" for a file that holds everything in between.');
    }
    return { family: f.family, track: f.letterSpacingEm ?? 0, files: files.map(x => ({ url: at(x.file), weight: String(x.weight) })) };
  };
  const fonts = { display: font('display'), body: font('body'), logo: font('logo') };
  const files = [...new Set(names)], strange = files.filter(f => !['brand', 'brands'].some(d => inside(join(root, d), at(f)))), lost = files.filter(f => !existsSync(at(f)));
  if (strange.length) throw new StudioError('bad-brand', `The brand kit "${id}" names files that are neither in brand/ nor in brands/: ${strange.join(', ')}.`, 'Only what lies in these two folders gets into a film and onto a page. Copy it to brands/ and name it there.');
  if (lost.length) throw new StudioError('bad-brand', `The brand kit "${id}" names files that do not exist: ${lost.map(f => toUrlPath(root, at(f))).join(', ')}.`, `Paths count from the folder of the kit: ${PLACE}`);
  return {
    id: k.id, name: k.name, colors, roles, fonts,
    logo: {
      mark: at(k.logo.mark), markOnDark: at(k.logo.markOnDark ?? k.logo.mark), words: [k.logo.wordmark.primary, k.logo.wordmark.secondary],
      wordColors: [colors.primary ?? colors[roles.accent]!, colors.wordmarkGray ?? colors[roles.muted]!],
      wordColorsOnDark: [colors.onPrimary ?? colors[roles.onNight]!, colors['dark.wordmarkSecondary'] ?? colors[roles.onNight]!],
    },
    texts: { name: k.name, claim: k.copy.claim ?? '', tagline: k.copy.tagline ?? '', cta: k.copy.cta ?? '', ctaDetail: k.copy.ctaDetail ?? '', url: k.copy.url ?? '' },
    lang: (k.copy.language ?? 'de').slice(0, 2).toLowerCase(), textsIn: k.copyIn ?? {}, say: k.say ?? {},
    rules: { maxWords: k.rules.maxWordsPerLine, minText: k.rules.minFontPxAt1080p, maxTransition: k.motion.maxTransitionFrames / FPS, safe: k.rules.safeAreaPx },
    ease: k.motion.easing,
  };
}

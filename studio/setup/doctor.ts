// `npx studio doctor`: is everything on this computer that the studio needs? It really starts each program, because a file can be there and still not work.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Lang } from '../engine/types.ts';
import { brandFile, houseBrand, leftOver, readBrand } from '../project/brand.ts';
import { filmDir, listFilms, STUDIO_DIR, StudioError } from '../project/paths.ts';
import { parseBrief, readProject, VOICES, type Project } from '../project/read.ts';
import { listen } from '../voice/listen.ts';
import { EAR, isHere, setupFor, VOICE_LIST } from '../voice/voices.ts';
import { mb, pythonState, starts } from './setup.ts';
import { findTool, run, tool, voiceDir } from './tools.ts';

/** `fix`: the one command or step that helps, there whenever the state is not 'ok'. `needed`: without it the studio cannot make a film. */
export interface Part { id: string; name: string; state: 'ok' | 'missing' | 'old'; detail: string; fix?: string; needed: boolean }

/** Looks over the computer and the films in `projects/`. Never throws: what is wrong stands in the parts. */
export async function doctor(root: string): Promise<Part[]> {
  const films = readable(root), brands = kitsOf(root);
  return Promise.all([
    part('node', 'Node', () => `Node ${process.versions.node}`),                      // studio.mjs has asked whether it fits, before anything else ran
    part('packages', 'Packages from npm', packages, 'npm ci'),
    part('browser', 'Browser that draws the pictures', browser),
    part('ffmpeg', 'ffmpeg for film and sound', ffmpeg),
    part('python', 'Python for voice and sound', python),
    ...[...voicesOf(films)].map(([lang, names]) => part(`voice-${lang}`, `Voice for "${lang}"`, () => [...names].map(name => voice(lang, name)).join(', '), setupFor(lang))),
    part('ear', 'Ear that listens to the voice', ear, 'npx studio setup --ears', false),
    part('brand', 'Brand kit', () => [...new Set([...brands].map(id => readBrand(root, id).name))].join(', '), `Correct ${[...brands].map(id => brandFile(root, id)).join(' or ')}`),
    ...(leftOver(root).length ? [part('sample', 'Texts of the brand', () => { throw old(`Still those of the sample brand: ${leftOver(root).join(', ')}.`); }, 'Write your own into brand/brand.json. They stand on buttons, in links and on the page', false)] : []),
  ]);
}

/** One part. `look` tells what it found or throws what is wrong. An error with the code 'old' means that it is there, but does not fit. */
export async function part(id: string, name: string, look: () => string | Promise<string>, fix = 'npx studio setup', needed = true): Promise<Part> {
  try { return { id, name, state: 'ok', detail: await look(), needed }; } catch (e) {
    const { code, message, fix: own } = e as StudioError;
    return { id, name, state: code === 'old' ? 'old' : 'missing', detail: message.split('\n')[0]!, fix: own ?? fix, needed };
  }
}
const old = (text: string, fix?: string): StudioError => new StudioError('old', text, fix);

/** Are they there in the version that package.json names? After a `git pull` that is often not so. */
async function packages(): Promise<string> {
  const { dependencies } = JSON.parse(readFileSync(join(STUDIO_DIR, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
  const all = Object.entries(dependencies).map(([name, want]) => ({ name, want, here: installed(name) })), missing = all.filter(x => !x.here), other = all.filter(x => x.here && x.here !== x.want);
  if (missing.length) throw new StudioError('missing', `Not installed: ${missing.map(x => x.name).join(', ')}.`);
  if (other.length) throw old(`Installed in another version: ${other.map(x => `${x.name} ${x.here} instead of ${x.want}`).join(', ')}.`);
  await Promise.all(['playwright-core', 'react', 'vite'].map(name => import(name)));
  return `${all.length} packages`;
}
/** Looks where Node looks: in the node_modules of every folder upwards. */
function installed(name: string): string | null {
  for (let dir = STUDIO_DIR; ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
    if (dir === dirname(dir)) return null;
  }
}

async function browser(): Promise<string> {
  const { openBrowser } = await import('../render/browser.ts'), b = await openBrowser();
  try {
    const pixel = await (await b.newPage()).evaluate(() => {
      const x = document.createElement('canvas').getContext('2d')!; x.fillStyle = '#1450e5'; x.fillRect(0, 0, 1, 1);
      return x.getImageData(0, 0, 1, 1).data.join();
    });
    if (pixel !== '20,80,229,255') throw old(`The browser draws the colour 20,80,229 as ${pixel}.`);
    return `Chromium ${b.version()}`;
  } finally { await b.close(); }
}

async function ffmpeg(): Promise<string> {
  const path = tool('ffmpeg'), { version, from } = findTool('ffmpeg')!;
  const [encoders, filters] = await Promise.all(['-encoders', '-filters'].map(async list => (await run(path, ['-hide_banner', list])).out.toString()));
  const lacks = [...['libx264', 'aac', 'png'].filter(x => !knows(encoders!, x)), ...['ebur128', 'scale', 'format', 'noise', 'setparams', 'lutyuv', 'select'].filter(x => !knows(filters!, x))], nr = /^n?(\d+)\.(\d+)/.exec(version);
  const other = (why: string): StudioError => old(`${path} (version ${version}) ${why}.`, from === 'setting' ? 'Delete the setting STUDIO_FFMPEG, then: npx studio setup' : undefined);
  if (lacks.length) throw other(`lacks ${lacks.join(', ')}`);
  if (nr && +nr[1]! * 100 + +nr[2]! < 601) throw other('is too old, the studio needs at least 6.1');             // a build from the middle of the work on ffmpeg has no such number
  return `ffmpeg ${version}`;
}
const knows = (list: string, name: string): boolean => new RegExp(`^ *\\S+ +${name} `, 'm').test(list);

async function python(): Promise<string> {
  const path = tool('python'), { version, from } = findTool('python')!, state = from === 'studio' ? await pythonState() : 'ok';
  if (state === 'old') throw old('The Python packages belong to another version of the studio.');
  if (state !== 'ok') throw new StudioError('missing', 'The studio\'s Python does not start, or one of its packages is missing.');
  if (from === 'setting') await starts(path).catch((e: Error) => { throw new StudioError('missing', `${path} lacks packages: ${e.message.split('\n').at(-1)}`, 'Delete the setting STUDIO_PYTHON, then: npx studio setup'); });
  return `Python ${version} with voice engine and sound tools`;
}

/** The kit in brand/ and those that the films name, also of films that cannot be read because of it. */
const kitsOf = (root: string): Set<string> => new Set([houseBrand(root), ...listFilms(root).flatMap(({ id }) => { try { return [parseBrief(readFileSync(join(filmDir(root, id), 'brief.md'), 'utf8'), root).brand]; } catch { return []; } })]);
/** The films that can be read. The others are not a matter of the computer: `npx studio check` says what is wrong with them. */
const readable = (root: string): Project[] => listFilms(root).flatMap(({ id }) => { try { return [readProject(root, id)]; } catch { return []; } });
/** For every language of these films the voices they use, or the German one. A film without spoken lines needs none. */
function voicesOf(films: Project[]): Map<Lang, Set<string>> {
  const all = new Map<Lang, Set<string>>();
  for (const p of films) if (p.script.lines.length) for (const lang of p.script.languages) all.set(lang, (all.get(lang) ?? new Set()).add(p.voice[lang] ?? ''));
  return all.size ? all : new Map([['de', new Set([VOICES.de!])]]);
}
function voice(lang: Lang, name: string): string {
  const v = VOICE_LIST[name];
  if (!v) throw new StudioError('missing', `The studio has no voice "${name}" for "${lang}".`, `Change or delete the line voice-${lang} in the brief.md of the film`);
  if (!isHere(v)) throw new StudioError('missing', `${name} is not installed.`);
  return `${name} (${v.licence})`;
}
/** Nobody has to have it. So something is wrong only if it is there and does not work. */
async function ear(): Promise<string> {
  if (!EAR.files.some(f => existsSync(join(voiceDir(), f.name)))) return `optional, not installed. It names spoken words that are hard to understand, and keeps the clearest of several recordings of them: npx studio setup --ears (${mb(EAR.files)})`;
  await listen('de', []).catch((e: Error) => { throw old(`It does not start: ${e.message.split('\n').at(-1)} Until it is repaired the voice is recorded as without it.`); });
  return `${EAR.licence}, ${mb(EAR.files)}`;
}

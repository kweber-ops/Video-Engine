// Reads one film from disk. Nothing here writes, and nothing here judges: problems.ts does that.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Asset, BrandKit, Brief, Edit, Fact, Format, Lang, Script, Timing, Words, Edge } from '../engine/types.ts';
import { houseBrand, readBrand } from './brand.ts';
import { readJson } from './json.ts';
import { filmDir, StudioError } from './paths.ts';

export interface Project {
  root: string; film: string; dir: string;
  brief: Brief; facts: Fact[]; script: Script; edit: Edit;
  timing: Record<Lang, Timing | null>;
  assets: Asset[]; brand: BrandKit;
  scenes: Record<string, string>;                 // id -> file, only files that exist
  voice: Record<Lang, string>;                    // language -> name of the voice
}

/** The voice of a language, if the brief does not name another one. All of them run on this computer. */
export const VOICES: Record<Lang, string> = { de: 'de_DE-thorsten-medium', en: 'en_US-ljspeech-medium' };

export function readProject(root: string, film: string): Project {
  const dir = filmDir(root, film);
  if (!existsSync(join(dir, 'script.json'))) {
    throw new StudioError('no-film', `There is no film "${film}".`, `npx studio new ${film}`);
  }
  const brief = parseBrief(readText(join(dir, 'brief.md')), root);
  const script = readJson<Script>(join(dir, 'script.json')), edit = readJson<Edit>(join(dir, 'edit.json'));
  // A file from another version may lack a list. Then it is empty, and problems.ts says what the film misses.
  script.languages ??= [script.lang]; for (const k of ['scenes', 'lines', 'texts', 'cues'] as const) script[k] ??= [];
  for (const k of ['moves', 'starts', 'effects', 'holds'] as const) edit[k] ??= [];
  edit.colors ??= {} as Edit['colors']; edit.volume ??= {} as Edit['volume']; edit.music ??= {} as Edit['music']; edit.music.chords ??= []; edit.music.sections ??= [];
  const timing: Project['timing'] = {}, voice: Project['voice'] = {};
  for (const lang of script.languages) {
    const f = join(dir, `timing.${lang}.json`);
    timing[lang] = existsSync(f) ? readJson<Timing>(f) : null;
    voice[lang] = brief.voice[lang] ?? VOICES[lang] ?? '';
  }
  const scenes: Project['scenes'] = {}, sceneDir = join(dir, 'scenes');
  if (existsSync(sceneDir)) for (const f of readdirSync(sceneDir).sort()) if (/^(s\d\d|shared)\.js$/.test(f)) scenes[f.slice(0, -3)] = join(sceneDir, f);
  return {
    root, film, dir, brief, script, edit, timing, voice, scenes,
    facts: parseFacts(readText(join(dir, 'facts.md'))),
    assets: readAssets(dir),
    brand: readBrand(root, brief.brand),
  };
}

/** What stands in each photo, and where. The studio measures it when it takes the photo, so it has a file of its own beside the list that people write in. */
export interface PhotoWords { version: 1; photos: Record<string, Words[]>; boxes?: Record<string, Edge[]> }
export function readAssets(dir: string): Asset[] {
  const list = join(dir, 'assets', 'assets.json'), read = join(dir, 'assets', 'words.json');
  const assets = existsSync(list) ? readJson<{ assets: Asset[] }>(list).assets : [], { photos = {}, boxes = {} }: Partial<PhotoWords> = (existsSync(read) && readJson<PhotoWords>(read)) || {};
  return assets.map(a => ({ ...a, ...(Object.hasOwn(photos, a.id) ? { words: photos[a.id]! } : {}), ...(Object.hasOwn(boxes, a.id) ? { boxes: boxes[a.id]! } : {}) }));
}

const readText = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') : '');

/** brief.md: a block of `key: value` lines between two lines of ---, then free text. The length and the languages stand in script.json. Without a brand it is the one of the house. */
export function parseBrief(text: string, root: string): Brief {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text), keys: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const kv = /^([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(line);
    if (kv) keys[kv[1]!.toLowerCase()] = kv[2]!;
  }
  const places: Brief['places'] = {};
  for (const f of ['tall', 'wide'] as Format[]) if (keys[`place-${f}`]) places[f] = keys[`place-${f}`]!;
  const voice: Record<Lang, string> = {};
  for (const [k, v] of Object.entries(keys)) if (k.startsWith('voice-') && v) voice[k.slice(6)] = v;
  return {
    product: keys.product ?? '', brand: keys.brand || houseBrand(root), places, voice,
    body: (m?.[2] ?? text).trim(),
  };
}

/** facts.md: one line per claim, `- F1: what is claimed | source: where it comes from`. Everything else is a note. */
export function parseFacts(text: string): Fact[] {
  return text.split('\n').flatMap(line => {
    const m = /^\s*[-*]\s*\**(F\d+)\**\s*:\s*(.*?)\s*\|\s*(?:source|quelle)\s*:\s*(.*?)\s*$/i.exec(line);
    return m ? [{ id: m[1]!, text: m[2]!, source: m[3]! }] : [];
  });
}

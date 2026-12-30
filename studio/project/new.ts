// Makes a new film. The starter is a small film that already runs, 'empty' has one scene with nothing in it.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Edit, Format, Lang, PerLang, Script } from '../engine/types.ts';
import { PLACES } from '../checks/places.ts';
import { houseBrand, readBrand } from './brand.ts';
import { readJson, toText } from './json.ts';
import { filmDir, StudioError, STUDIO_DIR } from './paths.ts';
import { VOICES } from './read.ts';

export interface NewFilm { title?: string; from?: 'starter' | 'empty'; lang?: Lang[]; tall?: string; wide?: string; brand?: string }

const STARTER = join(STUDIO_DIR, 'starter');
const EMPTY = `// The first picture. Everything here may depend only on t (seconds) and k (the drawing kit).
export default {
  id: 's01',
  draw(t, k) {
    k.bg(k.color.paper);
  },
};
`;

/** Gives back the folder of the film. Nothing is written if something is wrong with the wishes. */
export function newFilm(root: string, film: string, o: NewFilm = {}): string {
  const dir = filmDir(root, film), brand = o.brand ?? houseBrand(root), title = (o.title ?? nameOf(film)).replace(/\s+/g, ' ').trim() || nameOf(film);
  if (existsSync(dir) && readdirSync(dir).length) throw new StudioError('film-exists', `There is already a film "${film}".`, `Choose another name, or open it with: npx studio show ${film}`);
  const kit = readBrand(root, brand);                          // says what is wrong with the brand kit before there is half a film
  const langs = [...new Set(o.lang?.length ? o.lang : [VOICES[kit.lang] ? kit.lang : 'de'])], strange = langs.find(l => !VOICES[l]);
  if (strange) throw new StudioError('no-voice', `There is no voice for the language "${strange}" yet. Possible are ${Object.keys(VOICES).join(', ')}.`);
  const places = { tall: place('tall', o.tall ?? 'instagram-reel'), wide: place('wide', o.wide ?? 'website') };

  const script = readJson<Script>(join(STARTER, 'script.json')), edit = readJson<Edit>(join(STARTER, 'edit.json'));
  const only = (texts: PerLang): PerLang => Object.fromEntries(langs.map(l => [l, texts[l]!]));
  Object.assign(script, { title, lang: langs[0], languages: langs });
  if (langs[0] !== 'de') for (const x of [...script.scenes, ...edit.moves]) x.name = inEnglish(x.name, script.texts);
  for (const x of [...script.lines, ...script.texts]) x.text = only(x.text);
  for (const c of script.cues) c.at = only(c.at);
  if (o.from === 'empty') {
    const first = { ...script.scenes[0]!, name: title };
    Object.assign(script, { duration: first.to, scenes: [first], lines: [], texts: [], cues: [] });
    Object.assign(edit, { moves: [], starts: [], effects: [], holds: [], music: { ...edit.music, sections: edit.music.sections.slice(0, 1) } });
  }
  const words: Record<string, string> = { title, brand, ...places };
  const fill = (file: string) => readFileSync(join(STARTER, file), 'utf8').replace(/\{\{(\w+)\}\}/g, (all, key: string) => words[key] ?? all);

  const write = (file: string, text: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  write('brief.md', fill('brief.md')); write('facts.md', fill('facts.md'));
  if (o.from === 'empty') { write('scenes/s01.js', EMPTY); write('assets/assets.json', toText({ version: 1, assets: [] })); write('assets/shots.json', toText({ version: 1, shots: [] })); }
  else for (const part of ['scenes', 'assets']) cpSync(join(STARTER, part), join(dir, part), { recursive: true, filter: () => true });       // the filter lets nothing out: without one Node 22 loses the files on Windows if there is an ü in the path
  write('edit.json', toText(edit)); write('script.json', toText(script));       // the plan last: a folder counts as a film as soon as it has one
  return dir;
}

/** What the person reads for a scene or a movement if the main language is not German. A movement of a text is called like the text. */
function inEnglish(name: string, texts: Script['texts']): string {
  const flat = (t = ''): string => t.replace(/\s+/g, ' '), text = texts.find(t => flat(t.text.de) === name)?.text.en; return text ? flat(text) : readJson<Record<string, string>>(join(STARTER, 'names.json'))[name] ?? name;
}
const nameOf = (film: string): string => { const words = film.replace(/-+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };

function place(format: Format, id: string): string {
  if (PLACES[id]?.format === format) return id;
  const possible = Object.entries(PLACES).filter(([, p]) => p.format === format).map(([k]) => k).join(', ');
  throw new StudioError('no-place', `"${id}" is no place for a ${format} film. Possible are ${possible}.`);
}

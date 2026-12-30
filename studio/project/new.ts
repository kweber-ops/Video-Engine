// Makes a new film. The starter is a small film that already runs, a sequence is a whole film made of patterns, 'empty' has one scene with nothing in it.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Box } from '../engine/seen.ts';
import type { Edit, Format, Lang, PerLang, Script } from '../engine/types.ts';
import { free, PLACES } from '../checks/places.ts';
import { houseBrand, readBrand } from './brand.ts';
import { readJson, toText } from './json.ts';
import { filmDir, StudioError, STUDIO_DIR } from './paths.ts';
import { VOICES, type Project } from './read.ts';

/** Whole films made of patterns. The patterns fit together as they are, because each scene begins with the picture in which the one before it ends, and all of them draw with shared.js. `fits` says when to take the film. A scene is its pattern, its name, its seconds and the second in it that shows it best. Where the small question does not stay above the third scene, the first one is half a second longer, so that there is time to read it. */
export const SEQUENCES = {
  question: { fits: 'somebody asks the product and gets an answer', scenes: [['ask', 'die Frage', 4, 2], ['answer', 'die Antwort', 2, 1.5], ['proof', 'die Fundstelle', 4, 3.5], ['end', 'der Absender', 5, 4]] },
  steps: { fits: 'something is done in a few steps', scenes: [['ask', 'die Frage', 4.5, 2], ['answer', 'die Antwort', 2, 1.5], ['steps', 'die Schritte', 4, 3], ['end', 'der Absender', 4.5, 4]] },
  compare: { fits: 'before and after', scenes: [['ask', 'die Frage', 4.5, 2], ['answer', 'die Antwort', 2, 1.5], ['compare', 'vorher und nachher', 4, 3], ['end', 'der Absender', 4.5, 4]] },
} satisfies Record<string, { fits: string; scenes: [pattern: string, name: string, seconds: number, still: number][] }>;
export type Sequence = keyof typeof SEQUENCES;

export interface NewFilm { title?: string; from?: 'starter' | 'empty' | Sequence; lang?: Lang[]; tall?: string; wide?: string; brand?: string }

const STARTER = join(STUDIO_DIR, 'starter'), PATTERNS = join(STUDIO_DIR, 'patterns');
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
  const only = <T>(texts: Record<Lang, T>): Record<Lang, T> => Object.fromEntries(langs.flatMap(l => (l in texts ? [[l, texts[l]!]] : []))), sequence = o.from !== 'starter' && o.from !== 'empty' && o.from;
  Object.assign(script, { title, lang: langs[0], languages: langs });
  if (o.from === 'empty' || sequence) {
    const first = { ...script.scenes[0]!, name: title };
    Object.assign(script, { duration: first.to, scenes: [first], lines: [], texts: [], cues: [] });
    Object.assign(edit, { moves: [], starts: [], effects: [], holds: [], music: { ...edit.music, sections: edit.music.sections.slice(0, 1) } });
  }
  const code: Record<string, string> = sequence ? joined(sequence, script, edit) : { s01: EMPTY };
  if (code.shared) code.shared = code.shared.replace(/^ {2}free: .*$/m, () => `  free: { tall: [${freeIn(places.tall, kit.rules.safe).join(', ')}], wide: [${freeIn(places.wide, kit.rules.safe).join(', ')}] },`);
  if (langs[0] !== 'de') for (const x of [...script.scenes, ...edit.moves]) x.name = inEnglish(x.name, script.texts);
  for (const x of [...script.lines, ...script.texts]) x.text = only(x.text);
  for (const l of script.lines) if (l.speed) l.speed = only(l.speed);
  for (const c of script.cues) c.at = only(c.at);
  const words: Record<string, string> = { title, brand, ...places };
  const fill = (file: string) => readFileSync(join(STARTER, file), 'utf8').replace(/\{\{(\w+)\}\}/g, (all, key: string) => words[key] ?? all);

  const write = (file: string, text: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  write('brief.md', fill('brief.md')); write('facts.md', fill('facts.md'));
  if (o.from === 'empty' || sequence) {
    for (const [id, text] of Object.entries(code)) write(`scenes/${id}.js`, text);
    write('assets/assets.json', toText({ version: 1, assets: [] })); write('assets/shots.json', toText(sequence ? sampleShots(code) : { version: 1, shots: [] }));
  } else for (const part of ['scenes', 'assets']) cpSync(join(STARTER, part), join(dir, part), { recursive: true, filter: () => true });       // the filter lets nothing out: without one Node 22 loses the files on Windows if there is an ü in the path
  write('edit.json', toText(edit)); write('script.json', toText(script));       // the plan last: a folder counts as a film as soon as it has one
  return dir;
}

// ---- a film made of patterns

/** The fact of every text and every photo that a pattern has brought. facts.md cannot have it, because its facts are called F1, F2 and so on. So nobody can approve or export the film before somebody has decided about each of them. */
export const SAMPLE = 'sample';
type Piece = { at: 'lines' | 'texts' | 'cues' | 'starts' | 'moves' | 'effects' | 'music/sections'; item: { id: string; fact?: string; text?: PerLang; say?: unknown } };

/** Puts the patterns into an empty film and gives back the code of their scenes. A pattern names its scene in both of its files, and here it gets the number that it has in this film. */
function joined(sequence: Sequence, script: Script, edit: Edit): Record<string, string> {
  const code: Record<string, string> = { shared: readFileSync(join(PATTERNS, 'shared.js'), 'utf8') }, sections = edit.music.sections; let from = 0; script.scenes = [];
  for (const [i, [pattern, name, seconds, still]] of SEQUENCES[sequence].scenes.entries()) {
    const read = (end: string): string => readFileSync(join(PATTERNS, `${pattern}.${end}`), 'utf8'), own = /\bid: '(s\d\d)'/.exec(read('js'))![1]!, id = `s0${i + 1}`, here = (text: string): string => text.replace(new RegExp(`\\b${own}\\b`, 'g'), id);
    code[id] = here(read('js')); script.scenes.push({ id, name, from, to: from += seconds, still });
    for (const { at, item: { say, ...item } } of JSON.parse(here(read('json'))) as Piece[]) {      // `say` belongs to words that go away
      const list = (at === 'music/sections' ? sections : at in script ? script[at as 'lines'] : edit[at as 'moves']) as { id: string }[], old = list.findIndex(x => x.id === item.id);
      list.splice(old < 0 ? list.length : old, old < 0 ? 0 : 1, 'fact' in item ? { ...item, fact: SAMPLE } : item);      // an empty film has the music of its first scene already
    }
  }
  script.duration = from; return code;
}

/** The photos of the sample program, which the patterns show until there are some of the product: those that a scene names, or SHOW at the top of shared.js. */
function sampleShots(code: Record<string, string>): object {
  const list = readJson<{ shots: { id: string }[] }>(join(PATTERNS, 'shots.json')), all = Object.entries(code).map(([id, text]) => (id === 'shared' ? text.slice(0, text.indexOf('\n};')) : text)).join();
  return { ...list, shots: list.shots.filter(s => all.includes(`'${s.id}'`)).map(s => ({ ...s, fact: SAMPLE })) };
}

/** What a place leaves free, as shared.js wants it: left, top, right and lower edge, and how far down the left side is free. A second free part that ends far higher than the first one is of no use for a whole film. */
function freeIn(id: string, brand: { x: number; y: number }): number[] {
  const [whole, ...also] = free(id, brand) as [Box, ...Box[]], [l, t, r, b] = also.find(x => x[0] <= whole[0] && x[2] > whole[2] && x[3] - x[1] > 0.8 * (whole[3] - whole[1])) ?? whole;
  return [l, t, r, b, whole[3]];
}

/** The lines and texts that still wait for words of their own: "lines/l1", "texts/question". */
export const samplesIn = (p: Project): string[] => (['lines', 'texts'] as const).flatMap(k => p.script[k].filter(x => x.fact === SAMPLE).map(x => `${k}/${x.id}`));
/** Every text that stands in a pattern. */
export const patternWords = (): Set<string> => new Set(readdirSync(PATTERNS).filter(f => f.endsWith('.json') && f !== 'shots.json').flatMap(f => readJson<Piece[]>(join(PATTERNS, f))).flatMap(({ item }) => Object.values(item.text ?? {})));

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

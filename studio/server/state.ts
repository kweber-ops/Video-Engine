// Everything the page shows of one film. It is asked after every change, so what takes long is kept until a file it depends on is another one.
import { existsSync, readdirSync, readFileSync, statSync, type Stats } from 'node:fs';
import { basename, join } from 'node:path';
import type { Check } from '../checks/run.ts';
import { FilmError } from '../engine/error.ts';
import { SIZE, type BrandKit, type Edit, type Format, type Lang, type Problem, type Script, type Timing } from '../engine/types.ts';
import { hasKey, langsOf, nameOf, states } from '../project/approve.ts';
import { brandFile, readBrand } from '../project/brand.ts';
import { readEvents } from '../project/events.ts';
import { filmFor, sceneUrls, urlOf } from '../project/film.ts';
import { readJson } from '../project/json.ts';
import { openNotes } from '../project/notes.ts';
import { nextStep } from '../project/order.ts';
import { filmDir, homeDir, listFilms, StudioError, toUrlPath } from '../project/paths.ts';
import { print, sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { parseBrief, parseFacts, readAssets, readProject, VOICES, type Project } from '../project/read.ts';
import { sceneIssues } from '../project/scene-code.ts';
import { drafts as draftsOf } from '../render/export.ts';
import type { Job, StudioState } from './contract.ts';

export interface StateOptions { home: string; phone: boolean; jobs: Job[]; boot: string; rev: number }

export async function stateOf(root: string, film: string, o: StateOptions): Promise<StudioState> { return (await readState(root, film, o)).state; }

// ---- which files there are

/** `files`: name -> stamp. Names inside of the film are relative to its folder, all others begin with "/". `dirs`: the folders they lie in. */
export interface Scan { files: Map<string, string>; dirs: string[] }
const OF_FILM = ['scenes', 'assets', 'voice', 'stills', 'site'], QUICK = 25;
let count = 0;

/** Another one as soon as the file is another one. The clock of a disk makes steps: somebody could write twice within one, so a very new file never counts as the same. */
export const stampOf = (s: Stats): string => `${s.size},${s.mtimeMs},${s.ctimeMs},${s.ino}${Math.abs(Date.now() - s.mtimeMs) < QUICK ? `,${++count}` : ''}`;

/** Looks at everything the state depends on, without reading any of it. */
export function scan(root: string, film: string, home: string): Scan {
  const files: Scan['files'] = new Map(), dirs: string[] = [], dir = filmDir(root, film);
  const one = (path: string, name: string): void => { try { files.set(name, stampOf(statSync(path))); } catch { /* not there, or just going away */ } };
  const walk = (path: string, name: string, deep: (name: string) => boolean, wanted = (_: string): boolean => true): void => {
    let list; try { list = readdirSync(path, { withFileTypes: true }); } catch { return; }
    dirs.push(path);
    for (const f of list) {
      if (f.name.startsWith('.') || f.name === 'node_modules') continue;                           // files that are just being written are hidden
      if (f.isDirectory()) { if (deep(f.name)) walk(join(path, f.name), `${name}${f.name}/`, () => true); } else if (wanted(f.name)) one(join(path, f.name), name + f.name);
    }
  };
  walk(dir, '', n => OF_FILM.includes(n)); walk(join(dir, 'out'), 'out/', () => false);               // deeper in out/ lie only things that can be made again
  walk(join(root, 'brand'), '/brand/', () => true); walk(join(root, 'brands'), '/brands/', () => true); walk(join(root, 'renders'), '/renders/', () => false, n => n.startsWith(`${film}-`));
  one(join(root, 'studio.keys.json'), '/studio.keys.json'); one(join(homeDir(home), 'key.json'), '/key');
  return { files, dirs };
}
/** The same text means the same state. */
export const keyOf = ({ files }: Scan, films: StudioState['films']): string => JSON.stringify([films, ...files]);

// ---- what is kept

/** `good`: the last project that could be used. `scenes`: the last version of each scene in which the check has found nothing, with its address. */
interface Memory { good?: Project; scenes: Record<string, { code: string; url: string }>; kept: Map<string, { key: string; value: unknown }> }
const memories = new Map<string, Memory>();
const memoryOf = (dir: string): Memory => { let m = memories.get(dir); if (!m) memories.set(dir, m = { scenes: {}, kept: new Map() }); return m; };

/** Makes something only if its key has changed. The key comes from the files before they are read: so a change in between is noticed the next time. */
async function once<T>(m: Memory, name: string, key: string, make: () => T | Promise<T>): Promise<T> {
  const old = m.kept.get(name); if (old?.key === key) return old.value as T;
  const value = await make(); m.kept.set(name, { key, value }); return value;
}

/** The code of a scene that the page may run: the last version without a mistake, whatever is in the file by now. A studio that has just started looks at the film first. */
export async function goodScene(root: string, film: string, id: string, home: string): Promise<string | undefined> {
  const dir = filmDir(root, film); if (!memories.get(dir)?.good) await readState(root, film, { home, phone: false, jobs: [], boot: '', rev: 0 });
  return memories.get(dir)?.scenes[id]?.code;
}

// ---- reading, also when something is broken

interface Broken { file: string; error: unknown; path: string }
interface Read { p: Project; found: Found; broken: Broken[] }
/** Everything that is worked out from the files. `made`: 'de.tall' -> what a film would be made of now, for those that there is a draft or a check of. */
interface Found { rules: Problem[]; rows: StudioState['approvals']; next: StudioState['next']; made: Record<string, string> }
type Made = (p: Project, lang: Lang, format: Format) => Promise<string>;
/** The lists that may be missing in a file, as in readProject(). */
const filled = <T extends object>(v: T, empty: Partial<Record<keyof T, unknown>>): T => ({ ...empty, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) }) as T;

/** Fails if one of the files has a form that the studio or its page cannot work with, for example a number where a list belongs. */
async function workOut(p: Project, made: Made = sourcePrint): Promise<Found> {
  const url = urlOf(p); for (const a of p.assets) url('asset', a.file);
  for (const lang of langsOf(p)) try { filmFor(p, lang); } catch (e) { if (!(e instanceof FilmError || e instanceof StudioError)) throw e; }          // a film with a mistake in it can be shown, and problems() names it
  const rules = problems(p, { voice: true }), rows = await states(p), next = await nextStep(p, rows), all: Found['made'] = {};
  for (const [lang, format, item] of itemsOf(p)) if (['-draft.json', '.checks.json'].some(x => existsSync(join(p.dir, baseOf(p, lang, format) + x)))) all[item] = await made(p, lang, format);
  return { rules, rows: rows.map(r => ({ ...r, name: nameOf(p, r.what, r.item) })), next, made: all };
}
const itemsOf = (p: Project): [Lang, Format, string][] => langsOf(p).flatMap(lang => (Object.keys(SIZE) as Format[]).map((format): [Lang, Format, string] => [lang, format, `${lang}.${format}`]));
const baseOf = (p: Project, lang: Lang, format: Format): string => `out/${p.film}-${format}-${lang}`;

/** The film as it is on disk. A file that cannot be used right now is replaced by its last good version, and all others are still the new ones. */
async function read(root: string, film: string, old: Project | undefined, made?: Made): Promise<Read> {
  try { const p = readProject(root, film); return { p, found: await workOut(p, made), broken: [] }; } catch (e) { if (e instanceof StudioError && (e.code === 'no-film' || e.code === 'bad-name')) throw e; }

  const dir = filmDir(root, film), broken: Broken[] = [], text = (name: string): string => { const f = join(dir, name); return existsSync(f) ? readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') : ''; };
  const json = <T>(path: string): T => { const v = readJson<T>(path); if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('This is no project file.'); return v; };
  const scenes = Object.fromEntries((existsSync(join(dir, 'scenes')) ? readdirSync(join(dir, 'scenes')).sort() : []).filter(f => /^(s\d\d|shared)\.js$/.test(f)).map(f => [f.slice(0, -3), join(dir, 'scenes', f)]));
  const before = old && { ...old, scenes };                                    // a scene that is gone by now can not be looked for
  /** Tries one file together with everything that has worked before: so nobody blames the wrong one. */
  const part = async <K extends keyof Project>(key: K, path: string, get: () => Project[K], instead = before?.[key]): Promise<Project[K]> => {
    try { const v = get(); if (before) await workOut({ ...before, [key]: v }); return v; } catch (error) {
      const b: Broken = { file: toUrlPath(path.startsWith(dir) ? dir : root, path), error, path }, { code, text } = reasonOf(b), name = toUrlPath(root, path);
      // Of the files that a film cannot do without only the kit is written by hand.
      const fix = key !== 'brand' ? `Get the last good version of ${name} back from git. Only the studio writes this file.` : (error as StudioError).fix ?? `Repair ${name}, or get its last good version back from git.`;
      if (instead === undefined) throw new StudioError(code, text, `${fix} The studio page then goes on by itself.`);
      broken.push(b); return instead;
    }
  };
  const brief = parseBrief(text('brief.md'), root), script = await part('script', join(dir, 'script.json'), () => { const s = filled(json<Script>(join(dir, 'script.json')), { scenes: [], lines: [], texts: [], cues: [] }); return { ...s, languages: s.languages ?? [s.lang] }; });
  const edit = await part('edit', join(dir, 'edit.json'), () => { const e = filled(json<Edit>(join(dir, 'edit.json')), { moves: [], starts: [], effects: [], holds: [], colors: {}, volume: {}, music: {} }); return { ...e, music: filled(e.music, { chords: [], sections: [] }) }; });
  const list = join(dir, 'assets', 'assets.json'), kit = brandFile(root, brief.brand); let timing: Project['timing'] = Object.fromEntries(script.languages.map(l => [l, old?.timing[l] ?? null]));
  for (const lang of script.languages) { const f = join(dir, `timing.${lang}.json`); timing = await part('timing', f, () => ({ ...timing, [lang]: existsSync(f) ? json<Timing>(f) : null }), timing); }
  const read = join(dir, 'assets', 'words.json'), broke = [list, read].find(f => { try { if (existsSync(f)) json(f); return false; } catch { return true; } });      // the photos and what stands in them are two files
  const assets = await part('assets', broke ?? list, () => readAssets(dir), old?.assets ?? []), brand = await part('brand', kit, () => readBrand(root, brief.brand));
  const p: Project = { root, film, dir, brief, script, edit, timing, assets, brand, scenes, facts: parseFacts(text('facts.md')), voice: Object.fromEntries(script.languages.map(l => [l, brief.voice[l] ?? VOICES[l] ?? ''])) };
  try { return { p, found: await workOut(p), broken }; } catch (error) {
    if (!before) throw new StudioError('bad-film', `The files of "${film}" do not make a film: ${(error as Error).message}`, `Get the last good version of projects/${film} back from git.`);
    return { p: before, found: await workOut(before), broken: broken.length ? broken : [{ file: 'script.json', error, path: join(dir, 'script.json') }] };
  }
}

/** The film as the page sees it, also while one of its files is broken. */
export async function projectOf(root: string, film: string): Promise<Project> {
  try { return readProject(root, film); } catch (e) { const { good } = memoryOf(filmDir(root, film)); if (!good || (e as StudioError).code === 'no-film') throw e; return good; }
}

/** So long a broken file counts as half written, and nobody is bothered with it. */
export const PATIENCE = 500;
const isNew = (path: string): boolean => { const s = statSync(path, { throwIfNoEntry: false }); return !!s && Math.abs(Date.now() - s.mtimeMs) < PATIENCE; };
function reasonOf({ file, error }: Broken): { code: string; text: string } {
  if (error instanceof StudioError) return { code: error.code, text: error.message.replace(/\.?$/, '.') };
  const held = /^E[A-Z]+$/.test((error as NodeJS.ErrnoException).code ?? '');
  return { code: 'bad-file', text: held ? `${file} cannot be read. Another program holds it open, or you are not allowed to read it.` : `${file} is valid, but something in it has a form that the studio cannot work with.` };
}
const problemOf = (b: Broken, had: boolean): Problem => {
  const { code, text } = reasonOf(b), fix = b.error instanceof StudioError ? b.error.fix : undefined;
  return { code, where: b.file, level: 'stop', text: `${text} ${had ? 'The studio shows the version from before' : 'The studio goes on without it'} until this is repaired.`, ...(fix ? { fix } : {}) };
};

// ---- the state

/** `key` belongs to exactly this state, see keyOf(). `soon`: a file may only be half written, so look again in a moment. */
export async function readState(root: string, film: string, o: StateOptions): Promise<{ state: StudioState; key: string; soon: boolean }> {
  const seen = scan(root, film, o.home), { files } = seen, films = listFilms(root), m = memoryOf(filmDir(root, film)), had = !!m.good;
  const stamps = (wanted: (name: string) => boolean): string => JSON.stringify([...files].filter(([name]) => wanted(name)));
  const source = stamps(n => !/^(events\.jsonl|approved\.json|page\.json|stills\/|site\/|out\/|\/renders\/|\/key$|\/studio\.keys\.json)/.test(n)), made: Made = (p, lang, format) => once(m, `made ${lang}.${format}`, source, () => sourcePrint(p, lang, format));
  const { p, found, broken } = await once(m, 'project', stamps(n => n !== 'events.jsonl'), () => read(root, film, m.good, made)); m.good = p;
  const sure = broken.filter(b => !isNew(b.path)), wrong: Problem[] = [...sure.map(b => problemOf(b, had)), ...found.rules]; let soon = sure.length < broken.length;

  const address = urlOf(p), version = (start: string): string => print([...files].filter(([name]) => name.startsWith(start)).map(([name, stamp]) => [name, ...stamp.split(',', 4)]));
  /** Makes it another address as soon as one of the files that begin like this is another one. Whoever has loaded it once may never ask for it again. */
  const to = (url: string, start: string): string => `${url}-${version(start)}`;

  const scenes: StudioState['scenes'] = {}, urls = sceneUrls(p);
  for (const [id, path] of Object.entries(p.scenes)) {
    const { code, issues } = await once(m, `scene ${id}`, files.get(`scenes/${id}.js`) ?? '', () => ({ code: readFileSync(path, 'utf8'), issues: sceneIssues({ ...p, scenes: { [id]: path } }) })), fresh = { code, url: to(urls[id]!, `scenes/${id}.js`) };
    const works = !issues.some(i => i.level === 'stop'); if (works) m.scenes[id] = fresh;
    scenes[id] = { ...(m.scenes[id] ?? { code: '', url: '' }), file: `projects/${film}/scenes/${id}.js` };          // the code runs in the page, so what the check stops never gets there
    if (!works && m.scenes[id] && isNew(path)) soon = true; else wrong.push(...issues);
  }
  const { events, notes } = await once(m, 'log', files.get('events.jsonl') ?? '', () => ({ events: readEvents(root, film, 300), notes: openNotes(root, film) }));

  const drafts: StudioState['drafts'] = {}, checks: StudioState['checks'] = {}, there = draftsOf(p);
  for (const [lang, format, item] of itemsOf(p)) {
    const base = baseOf(p, lang, format), d = there.find(x => x.lang === lang && x.format === format), now = found.made[item];
    if (d) { const video = `/api/draft?film=${film}&item=${item}&v=${d.print}`; drafts[item] = { draft: { ...d, file: toUrlPath(root, d.file) }, old: d.made !== now, video, sound: `${video}&sound=1` }; }
    const beside = d && await kept<{ print: string }>(`${base}-draft.checks.json`), own = await kept<{ made: string }>(`${base}.checks.json`);
    const both = [...(beside ? [{ at: beside.at, old: beside.print !== d.print || d.made !== now, ofDraft: true, checks: beside.checks }] : []), ...(own ? [{ at: own.at, old: own.made !== now, ofDraft: false, checks: own.checks }] : [])];
    if (both.length) checks[item] = both.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a));
  }
  /** The checks in one file, or null if there are none that can be read. */
  function kept<T>(name: string): Promise<(T & { at: string; checks: Check[] }) | null> {
    return once(m, name, files.get(name) ?? '', () => {
      const f = join(p.dir, name); if (!files.has(name)) return null;
      try { const c = readJson<T & { at?: string; checks: Check[] }>(f); return Array.isArray(c.checks) && c.checks.every(x => x?.id) ? { ...c, at: c.at ?? statSync(f).mtime.toISOString() } : null; } catch { return null; }
    });
  }

  const rel = (f: string): string => toUrlPath(root, f), { mark, markOnDark } = p.brand.logo, fonts = Object.entries(p.brand.fonts) as [keyof BrandKit['fonts'], BrandKit['fonts']['body']][];
  const stills = [...files.keys()].flatMap(name => { const [, item] = /^stills\/(s\d\d\.(?:tall|wide))\.png$/.exec(name) ?? []; return item ? [[item, `/files/${film}/${name}?v=${version(name)}`]] : []; });
  // A sequence has one address for all of its pictures, so it changes with each of them. The recordings are here for the same reason: the page asks for the sound again when one of them is another one.
  const spoken = Object.values(p.timing).flatMap(t => p.script.lines.flatMap(l => t?.lines[l.id]?.file ?? []));
  const state: StudioState = {
    boot: o.boot, rev: o.rev, film, films, folder: basename(root), brief: p.brief, facts: p.facts, script: p.script, edit: p.edit, timing: p.timing, assets: p.assets,
    brand: { ...p.brand, logo: { ...p.brand.logo, mark: rel(mark), markOnDark: rel(markOnDark) }, fonts: Object.fromEntries(fonts.map(([k, f]) => [k, { ...f, files: f.files.map(x => ({ ...x, url: rel(x.url) })) }])) as BrandKit['fonts'] }, kit: rel(brandFile(root, p.brief.brand)),
    urls: Object.fromEntries([...p.assets.map(a => [`asset ${a.file}`, to(address('asset', a.file), `assets/${a.file.split('%')[0]}`)]), ...[mark, markOnDark, ...fonts.flatMap(([, f]) => f.files.map(x => x.url))].map(f => [`brand ${rel(f)}`, to(address('brand', f), `/${rel(f)}`)]), ...spoken.map(f => [`voice ${f}`, `/files/${film}/${f}?v=${version(f)}`])]),
    scenes, prints: { script: print(p.script), edit: print(p.edit) }, problems: wrong, next: found.next, approvals: found.rows, stills: Object.fromEntries(stills), drafts, checks,
    page: files.has('site/dist/index.html') ? { url: `/page/${film}/?v=${version('site/dist/')}` } : null,
    events, notes, jobs: o.jobs, key: hasKey(o.home, root), phone: o.phone,
  };
  return { state, key: keyOf(seen, films), soon };
}

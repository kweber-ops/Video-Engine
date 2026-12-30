// Notices what other programs change: assistants, editors, git, a second studio. The page hears of it, and the log gets a line with the name of the file.
import { readFileSync, statSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { locked, writeEvents, type Role, type StudioEvent } from '../project/events.ts';
import { filmDir, listFilms, toUrlPath } from '../project/paths.ts';
import { print } from '../project/print.ts';
import { scan } from './state.ts';

/** PAUSE: many changes at once are looked at together, but nobody waits more than LONGEST. EVERY: some disks tell nothing, so a film that somebody looks at is checked anyway.
 *  GRACE: some commands write their files first and the log a moment later. MINUTE: a file that is saved again and again is one line. */
const PAUSE = 80, LONGEST = 400, EVERY = 1000, GRACE = 500, MINUTE = 60_000, FEW = 3;
/** What is written by hand, or must not be. Everything else comes from a command that says so itself. LATE: files that also a command writes. PLAN: the log names every single value that the studio changes in them. */
const NOTED = /^(scenes\/(s\d\d|shared)\.js|facts\.md|brief\.md|script\.json|edit\.json|page\.json|assets\/.+|site\/parts\/.+)$/, LATE = /^(assets|site|page\.json)/, PLAN = ['script.json', 'edit.json'];
const CHANGE = /^(?:set|add|remove) (.+)$/s, OF_SCRIPT = /^(title|lang|languages|bpm|duration|productBy|scenes|lines|texts|cues)(\/|$)/, NO_FILES = /^(set|add|remove|file|note|answer|approve|revoke|check|export|review|stills|record|unrecord)\b/;

type Files = Map<string, string>;
/** `files`: what each file was when the log knew about it. `read`: how many bytes the log had then, because the clock of another computer may have written the times in it. `told`: when a file got its last line. `late`: since when a change waits for its command. */
interface Known { files: Files; read: number; told: Map<string, number>; late: Map<string, number> }

/** `changed` is called after every change, `open` names the films that somebody has open right now. */
export function watchStudio(root: string, o: { home: string; changed(): void; open(): string[] }): { close(): Promise<void> } {
  const known = new Map<string, Known>(), dirs = new Map<string, string[]>(), watchers = new Map<string, FSWatcher>(), late = new Set<NodeJS.Timeout>(), whole = process.platform !== 'linux';
  let dirty = new Set<string>(), first = 0, timer: NodeJS.Timeout | undefined, work: Promise<unknown> = Promise.resolve(), closed = false;

  function touched(path: string): void {
    const [top, film, ...rest] = toUrlPath(root, path).split('/');
    if ([top, film, ...rest].some(n => n?.startsWith('.')) || (rest[0] === 'out' && rest.length > 2)) return;       // what is just being written is hidden, and deeper in out/ lie only things that can be made again
    if (top === 'projects' && film) dirty.add(film);
    soon();
  }
  function soon(): void {
    if (closed) return;
    first ||= Date.now(); clearTimeout(timer); timer = setTimeout(look, Math.max(0, Math.min(PAUSE, first + LONGEST - Date.now())));
  }

  /** Linux watches one folder at a time. A folder that was made again has the same name and another number. */
  function follow(): boolean {
    const wanted = [root, ...(whole ? ['projects', 'brand', 'brands', 'renders'].map(d => join(root, d)) : [join(root, 'projects'), ...[...dirs.values()].flat()])], now = new Set<string>(); let more = false;
    for (const dir of new Set(wanted)) {
      const s = statSync(dir, { throwIfNoEntry: false }), key = `${dir}\n${s?.ino}`; if (!s) continue;
      now.add(key); if (watchers.has(key)) continue;
      try { const w = watch(dir, { recursive: whole && dir !== root }, (_, name) => touched(name ? join(dir, name) : dir)).on('error', () => { w.close(); watchers.delete(key); }); watchers.set(key, w); more = true; } catch { /* the system gives no more of them. Then the look every second remains */ }
    }
    for (const [key, w] of watchers) if (!now.has(key)) { w.close(); watchers.delete(key); }
    return more;
  }

  /** Nothing a disk answers may end the studio. What cannot be read right now is found by one of the next looks. */
  function look(): void {
    const films = dirty; dirty = new Set(); first = 0; if (closed) return;
    try {
      const there = listFilms(root).map(f => f.id);
      for (const f of known.keys()) if (!there.includes(f)) { known.delete(f); dirs.delete(f); }
      for (const f of there) if (!known.has(f)) { meet(f); films.add(f); }
      o.changed();                                                                 // the picture first, then the log
      for (const f of films) if (known.has(f)) work = work.then(() => (closed ? undefined : note(f))).catch(() => { /* locked, or just going away */ });
      work = work.then(() => { if (!closed && follow()) { for (const f of films) dirty.add(f); soon(); } }).catch(() => {});       // before a new folder was watched, something can have happened in it
    } catch { for (const f of films) dirty.add(f); }
  }
  /** What a film looks like when it is seen for the first time is no change. */
  const meet = (film: string): void => { const read = sizeOf(filmDir(root, film)); known.set(film, { files: filesOf(film), read, told: new Map(), late: new Map() }); };

  /** A picture is only looked at from outside. A text is read, because saving it again is no change. The two files of the plan are kept whole, see leadsTo(). */
  function filesOf(film: string): Files {
    const { files, dirs: list } = scan(root, film, o.home), dir = filmDir(root, film), out: Files = new Map(); dirs.set(film, list);
    for (const [name, stamp] of files) if (NOTED.test(name)) out.set(name, PLAN.includes(name) ? textOf(join(dir, name)) : /\.(js|md|json|tsx?)$/.test(name) ? print(textOf(join(dir, name))) : stamp.split(',', 4).join());
    return out;
  }

  async function note(film: string): Promise<void> {
    const k = known.get(film), dir = filmDir(root, film); if (!k) return;
    if (sizeOf(dir) === k.read && !different(k.files, filesOf(film)).length) { k.late.clear(); return; }
    await locked(dir, async () => {                                                // nobody else writes now, so the files and the lines about them belong together
      const at = Date.now(), files = filesOf(film), lines = linesAfter(dir, k.read), news: [name: string, how: string][] = [], waits: Known['late'] = new Map();
      for (const name of new Set([...different(k.files, files), ...PLAN])) {
        const was = k.files.get(name), is = files.get(name), own = explained(name, was, is, lines), since = k.late.get(name) ?? at;
        if (!own && LATE.test(name) && at - since < GRACE) { waits.set(name, since); continue; }
        if (!own && at - (k.told.get(name) ?? 0) >= MINUTE) { news.push([name, is === undefined ? 'deleted' : was === undefined ? 'added' : 'changed']); k.told.set(name, at); }
        if (is === undefined) k.files.delete(name); else k.files.set(name, is);
      }
      if (news.length) await writeEvents(dir, linesFor(news));
      k.late = waits; k.read = sizeOf(dir);                                          // behind our own lines, because they say nothing about what comes next
    });
    if (k.late.size) { const t = setTimeout(() => { late.delete(t); dirty.add(film); soon(); }, GRACE); late.add(t); }
  }

  look(); follow();
  const every = setInterval(() => { const films = o.open(); for (const f of films) dirty.add(f); if (films.length) look(); }, EVERY);
  return {
    async close() { closed = true; clearInterval(every); clearTimeout(timer); for (const t of late) clearTimeout(t); for (const w of watchers.values()) w.close(); watchers.clear(); await work; },
  };
}

const textOf = (file: string): string => { try { return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch { return ''; } };
const different = (a: Files, b: Files): string[] => [...new Set([...a.keys(), ...b.keys()])].filter(name => a.get(name) !== b.get(name));

const logOf = (dir: string): string => join(dir, 'events.jsonl'), sizeOf = (dir: string): number => statSync(logOf(dir), { throwIfNoEntry: false })?.size ?? 0;
/** What has come to the log since it had so many bytes. If it is shorter now, it is another one, for example out of git. */
const linesAfter = (dir: string, bytes: number): StudioEvent[] => (sizeOf(dir) <= bytes ? [] : readFileSync(logOf(dir)).subarray(bytes).toString().split('\n').flatMap(l => { try { const e = JSON.parse(l) as StudioEvent | null; return typeof e?.do === 'string' ? [e] : []; } catch { return []; } }));

/** Do these lines of the log already say how the file became what it is? */
function explained(name: string, was = '', is = '', lines: StudioEvent[]): boolean {
  if (lines.some(({ do: what }) => what === `file ${name}` || (/^file .*\/$/s.test(what) && name.startsWith(what.slice(5))))) return true;           // a second studio was faster
  if (PLAN.includes(name)) return leadsTo(is, was, lines.filter(e => { const at = CHANGE.exec(e.do)?.[1]; return at !== undefined && name === (OF_SCRIPT.test(at) ? 'script.json' : 'edit.json'); }));
  return LATE.test(name) && lines.some(e => !NO_FILES.test(e.do));
}

/** Makes the same changes to the old text again. If something else comes out, another program has written this file as well, maybe in the same moment, and a change of the studio can be gone. */
function leadsTo(is: string, was: string, changes: StudioEvent[]): boolean {
  if (!changes.length) return is === was;
  try {
    const now = new Map(valuesOf(JSON.parse(was))), wanted = new Map(valuesOf(JSON.parse(is)));
    for (const { do: what, to } of changes) {
      const at = CHANGE.exec(what)![1]!; for (const key of now.keys()) if (`${key}/`.startsWith(`${at}/`)) now.delete(key);
      for (const [key, v] of valuesOf(to, at)) now.set(key, v);
    }
    return now.size === wanted.size && [...now].every(([key, v]) => wanted.get(key) === v);
  } catch { return false; }                                                        // the studio writes no broken file
}
/** Every value with its path, as the log writes it: things in a list by their id. What is empty counts as not there, and a plan without `languages` has the one it was written in. */
function valuesOf(v: unknown, at = ''): [path: string, value: string][] {
  const deeper = (list: [string, unknown][]) => list.flatMap(([k, x]) => valuesOf(x, at ? `${at}/${k}` : k));
  if (Array.isArray(v)) return v.every(x => typeof x?.id === 'string') ? deeper(v.map(x => [x.id, x])) : [[at, JSON.stringify(v)]];
  if (typeof v === 'object' && v) return deeper(Object.entries(!at && 'lang' in v ? { languages: [v.lang], ...v } : v));
  return v === undefined ? [] : [[at, JSON.stringify(v)]];
}

/** Nobody can see from a file who has changed it. So the line only says that it was not the studio. */
function linesFor(news: [name: string, how: string][]): Omit<StudioEvent, 'n' | 'at'>[] {
  const folderOf = (name: string): string => name.slice(0, name.lastIndexOf('/') + 1), line = (name: string, text: string) => ({ who: 'unknown' as const, role: roleOf(name), do: `file ${name}`, text: `${text} outside of the studio` });
  return [...Map.groupBy(news, ([name]) => folderOf(name))].flatMap(([folder, list]) =>
    (folder && list.length > FEW ? [line(folder, `${list.length} files in ${folder} were changed`)] : list.map(([name, how]) => line(name, `${name} was ${how}`))));
}
const roleOf = (name: string): Role => (/^(scenes|site|page)/.test(name) ? 'code' : name.startsWith('assets') ? 'shots' : name === 'edit.json' ? 'motion' : 'scenes');

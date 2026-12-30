// What the studio page can ask for and what it can do. An answer about a film is always the whole state, the same one that every open page gets.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { FilmError } from '../engine/error.ts';
import { approve, createKey, draftReady, langsOf, revoke, states } from '../project/approve.ts';
import { addNote } from '../project/notes.ts';
import { filmDir, listFilms, StudioError } from '../project/paths.ts';
import { printFile } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { applyOps } from '../project/store.ts';
import { drafts, soundOf, type Draft } from '../render/export.ts';
import { onPath } from '../setup/tools.ts';
import { mixFilm } from '../sound/mix.ts';
import type { Job, Live, MixInfo, Posts, Refusal, StudioState } from './contract.ts';
import { fileIn, send } from './files.ts';
import { mayWrite, newToken } from './guard.ts';
import { realRoot } from './hold.ts';
import { createJobs, type Run } from './jobs.ts';
import { keyOf, PATIENCE, projectOf, readState, scan, stampOf } from './state.ts';

export interface Api { answer(req: IncomingMessage, res: ServerResponse, path: string): Promise<void>; changed(): void; open(): string[]; close(): Promise<void> }

/** What the phone can do. Everything else is refused here and not only hidden in the page. */
const PHONE = ['/api/approve', '/api/revoke', '/api/note'];
/** The form of each request, `?` means that it can be left out. What is in it is checked where it is used. */
const FORM: { [K in keyof Posts]: Record<string, string> } = {
  '/api/op': { film: 'string', ops: 'list', base: 'object?', why: 'string?' }, '/api/note': { film: 'string', text: 'string', about: 'string?' }, '/api/job': { film: 'string', do: 'string', input: 'object?' }, '/api/stop': { job: 'number' },
  '/api/approve': { film: 'string', pin: 'string', items: 'list' }, '/api/revoke': { film: 'string', pin: 'string', what: 'string', item: 'string' }, '/api/key': { film: 'string', pin: 'string', name: 'string' }, '/api/open': { film: 'string', file: 'string', line: 'number?' },
};
/** Every refusal that is not in this list is 422: the request was understood, but the film does not allow it. */
const STATUS: Record<string, number> = {
  malformed: 400, foreign: 403, token: 403, phone: 403, 'wrong-pin': 403, 'no-address': 404, 'no-film': 404, 'bad-name': 404, 'no-file': 404, 'no-draft': 404, 'no-job': 404, method: 405, changed: 409, busy: 409, 'too-large': 413, wait: 429, 'studio-failed': 500,
};
/** LONG: a name, a place or a reason. It stands in the log and goes to every page with every state. A note has its own limit, see addNote(). */
const LIMIT = 2_000_000, LONG = 500, BEAT = 20_000, JOB_SHOWN = 60_500, STARTS = 3000;

/** What is known of a film and who has it open. `body`: the last state without its number, so that the same state never gets a second one. */
interface View { film: string; state?: StudioState; key: string; body: string; json: string; rev: number; pages: Set<Page>; now?: Promise<void>; next?: Promise<void> }
interface Page { res: ServerResponse; rev: number }

export function createApi(root: string, o: { home: string; phone: boolean; token: string; run?: Run }): Api {
  const { home, phone, token } = o, boot = newToken(8), views = new Map<string, View>(), timers = new Set<NodeJS.Timeout>(), work = new Set<Promise<unknown>>(), stop = new AbortController(), prints = new Map<string, { stamp: string; print: Promise<string> }>(), sounds = new Map<string, Promise<void>>();
  const jobs = createJobs(root, { ...(o.run ? { run: o.run } : {}), tell });
  let count = 0;

  // ---- the state, and everybody who looks at it

  async function make(v: View): Promise<void> {
    const rev = ++count; let { state, key } = v, soon = false;                         // the number is taken before anything is read, so a higher one always means a newer state
    if (!state || key !== keyOf(scan(root, v.film, home), listFilms(root))) ({ state, key, soon } = await readState(root, v.film, { home, phone, boot, rev: 0, jobs: [] }));
    const body = JSON.stringify({ ...state, jobs: jobs.list(v.film) } satisfies StudioState);
    v.state = state; v.key = soon ? '' : key;
    if (body !== v.body) { v.body = body; v.rev = rev; v.json = body.replace('"rev":0', `"rev":${rev}`); }
    for (const page of v.pages) show(v, page);
    if (soon) later(PATIENCE + 20, v.film);
  }
  /** Brings the state up to date. While one is being made, something may have changed after it was begun: so whoever asks then waits for the next one, all of them for the same. */
  function fresh(film: string): Promise<View> {
    const v = views.get(film) ?? { film, key: '', body: '', json: '', rev: 0, pages: new Set() }; views.set(film, v);
    const start = (): Promise<void> => (v.now = make(v).catch((e: unknown) => { if ((e as StudioError).code === 'no-film') gone(v); throw e; }).finally(() => { delete v.now; }));
    return (v.now ? v.next ??= v.now.catch(() => {}).then(() => { delete v.next; return v.now ?? start(); }) : start()).then(() => v);
  }
  /** The film is not there any more. Its pages ask again and hear it then. */
  function gone(v: View): void { delete v.state; v.body = ''; for (const p of v.pages) if (p.rev) p.res.end(); }
  const push = (film: string): void => { if (!stop.signal.aborted && views.get(film)?.pages.size) void fresh(film).catch(() => { /* the pages keep what they have, and the next change tries again */ }); };
  const later = (ms: number, film: string): void => { const t = setTimeout(() => { timers.delete(t); push(film); }, ms); timers.add(t); };

  const event = <K extends keyof Live>(name: K, json: string): string => `event: ${name}\ndata: ${json}\n\n`;
  /** Sends the newest state. A slow page leaves some out: it gets the one that is the newest when there is room again. */
  function show(v: View, page: Page): void {
    const { res } = page; if (page.rev >= v.rev || res.writableNeedDrain || res.destroyed) return;
    if (!res.headersSent) { res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.write('retry: 1000\n\n'); }
    page.rev = v.rev; res.write(event('state', v.json));
  }
  function tell(job: Job): void {
    for (const { res, rev } of views.get(job.film)?.pages ?? []) if (rev && !res.writableNeedDrain) res.write(event('job', JSON.stringify(job)));
    if (job.state !== 'running') { push(job.film); if (!stop.signal.aborted) later(JOB_SHOWN, job.film); }
  }
  const beat = setInterval(() => { for (const v of views.values()) for (const { res, rev } of v.pages) if (rev && !res.writableNeedDrain) res.write(':\n\n'); }, BEAT);      // a phone that has gone away is noticed only when something is sent

  // ---- reading

  const known = (film: string): void => { filmDir(root, film); if (!listFilms(root).some(f => f.id === film)) throw new StudioError('no-film', `There is no film "${film}".`, 'Choose another one from the list of films.'); };
  /** Work that has to end before the server does. */
  const track = <T>(p: Promise<T>): Promise<T> => { work.add(p); return p.finally(() => work.delete(p)); };
  const printOf = (file: string): Promise<string> => {
    const stamp = stampOf(statSync(file)), old = prints.get(file); if (old?.stamp === stamp) return old.print;
    const print = printFile(file); prints.set(file, { stamp, print }); print.catch(() => prints.delete(file)); return print;
  };

  type Query = (name: string) => string;
  const gets: Record<string, (q: Query, req: IncomingMessage, res: ServerResponse) => Promise<void> | void> = {
    '/api/here': (_, __, res) => { reply(res, 200, JSON.stringify({ root: realRoot(root) })); },
    '/api/state': async (q, _, res) => { known(q('film')); reply(res, 200, (await fresh(q('film'))).json); },
    async '/api/live'(q, _, res) {
      known(q('film')); const first = fresh(q('film')), v = views.get(q('film'))!, page: Page = { res, rev: 0 };
      v.pages.add(page); res.on('close', () => v.pages.delete(page)).on('drain', () => show(v, page));      // from here on it misses nothing, also while its first state is being made
      await first; show(v, page);
    },
    async '/api/mix'(q, _, res) {
      known(q('film')); const p = await projectOf(root, q('film')), lang = q('lang') || p.script.lang, left = new AbortController(); res.on('close', () => left.abort());
      if (!langsOf(p).includes(lang)) throw new StudioError('no-lang', `The film "${p.film}" has no language "${lang}".`, `It has ${langsOf(p).join(', ')}.`);
      const { print, lufs, peak, gain, peaks, voicePeaks, missing } = await track(mixFilm(p, lang, { partial: true, signal: AbortSignal.any([stop.signal, left.signal]) })), at = (part: string): string => `/api/sound?film=${p.film}&lang=${lang}&part=${part}&print=${print}`;
      reply(res, 200, JSON.stringify({ print, lufs, peak, gain, peaks, voicePeaks, missing, volume: p.edit.volume, wav: { mix: at('mix'), voice: at('voice'), music: at('music'), effects: at('effects') } } satisfies MixInfo));
    },
    '/api/sound'(q, req, res) {
      const file = /^[0-9a-f]{16}$/.test(q('print')) && /^(mix|voice|music|effects)$/.test(q('part')) && fileIn(filmDir(root, q('film')), ['out', 'cache', `mix-${q('print')}`, `${q('part')}.wav`]);
      if (!file) throw new StudioError('no-file', 'This sound is not there any more.', 'Load the page again, then it is made again.');
      send(req, res, file, { 'cache-control': 'private, max-age=31536000, immutable' });               // the address belongs to exactly this sound
    },
    async '/api/draft'(q, req, res) {
      known(q('film')); const p = await projectOf(root, q('film')), d = drafts(p).find(x => `${x.lang}.${x.format}` === q('item'));
      if (!d || d.print !== q('v') || await printOf(d.file) !== d.print) throw noDraft();
      send(req, res, q('sound') ? await track(soundFile(p.dir, d, () => drafts(p))) : d.file, { 'content-disposition': `inline; filename="${p.film}-${d.format}-${d.lang}-draft.${q('sound') ? 'wav' : 'mp4'}"` });
    },
  };
  const noDraft = (): StudioError => new StudioError('no-draft', 'This draft is not there any more. Another one has taken its place.', 'Load the page again.');

  /** The sound out of exactly this MP4, made once for each file. Whoever approves the film hears this one, because it is what will be published. */
  async function soundFile(dir: string, d: Draft, there: () => Draft[]): Promise<string> {
    const cache = join(dir, 'out', 'cache'), name = (x: Draft): string => `sound-${x.print}.wav`, to = join(cache, name(d));
    if (!sounds.has(to) && !existsSync(to)) sounds.set(to, (async () => {
      await soundOf(d.file, to);
      if (await printOf(d.file) !== d.print) { rmSync(to, { force: true }); throw noDraft(); }               // replaced in the middle of it
      const used = there().map(name); for (const f of readdirSync(cache)) if (/^sound-.*\.wav$/.test(f) && !used.includes(f)) try { rmSync(join(cache, f), { force: true }); } catch { /* somebody still listens to it */ }
    })().finally(() => sounds.delete(to)));
    await sounds.get(to); return to;
  }

  /** The checks of a film that was exported ahead wait for its stills. With the last one they go on by themselves: the next thing that the person wants to see is the film, and not one more button. */
  async function checkAgain(film: string): Promise<void> {
    const p = readProject(root, film); if ((await states(p)).some(x => x.what === 'still' && x.state !== 'ok')) return;
    for (const { lang, format } of drafts(p)) {
      if (await draftReady(p, `${lang}.${format}`).then(() => true, (e: StudioError) => e.code !== 'not-checked')) continue;
      try { jobs.start(film, 'check', lang === p.script.lang ? {} : { lang }); } catch { /* something else is running, and the next step says what is missing */ }
      return;
    }
  }

  // ---- changing

  /** Whoever gives nothing back is answered with the new state. */
  const posts: { [K in keyof Posts]: (b: Posts[K]['body']) => Promise<Posts[K]['answer'] | void> } = {
    '/api/op': async b => { await applyOps(root, b.film, b.ops, { who: 'you', base: b.base ?? {}, ...(b.why ? { why: b.why } : {}) }); },
    '/api/note': async b => { await addNote(root, b.film, b.text, b.about); },
    '/api/job': async b => { const job = jobs.start(b.film, b.do, b.input); push(b.film); return { job }; },
    '/api/stop': async b => ({ job: await jobs.stop(b.job) }),
    '/api/approve': async b => { await approve(readProject(root, b.film), b.items, b.pin, home); if (b.items.some(x => x.what === 'still')) await checkAgain(b.film).catch(() => { /* the approval counts all the same */ }); },
    '/api/revoke': async b => { await revoke(readProject(root, b.film), b.what, b.item, b.pin, home); },
    '/api/key': async b => { await createKey(home, root, b.pin, b.name); },
    '/api/open': b => openFile(root, b.film, b.file, b.line),
  };

  async function answer(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const query = new URLSearchParams(req.url!.split('?').slice(1).join('?')), q: Query = name => query.get(name) ?? ''; let film = q('film');
    try {
      const get = Object.hasOwn(gets, path) ? gets[path] : undefined, writes = Object.hasOwn(posts, path);
      if (!get && !writes) throw noAddress();
      if (writes ? req.method !== 'POST' : req.method !== 'GET' && req.method !== 'HEAD') throw new StudioError('method', `This address only takes ${writes ? 'POST' : 'GET'}.`);
      if (writes && !mayWrite(req, token)) throw new StudioError('token', 'This page belongs to another start of the studio.', 'Load the page again.');
      if (phone && (writes ? !PHONE.includes(path) : path === '/api/here')) throw new StudioError('phone', 'On the phone you can watch, write notes and approve, nothing else.', 'Do this at the computer.');
      if (get) { await get(q, req, res); return; }
      const body = formed(path as keyof Posts, await bodyOf(req)); if (typeof body.film === 'string') known(film = body.film);
      const out = await (posts[path as keyof Posts] as (b: unknown) => Promise<unknown>)(body);
      reply(res, 200, out ? JSON.stringify(out) : `{"state":${(await fresh(film)).json}}`);
    } catch (e) {
      if (res.headersSent || res.destroyed) { res.end(); return; }
      if (!(e instanceof StudioError || e instanceof FilmError)) { const { explain } = await import('../commands/errors.ts'); refuse(req, res, explain(e, { command: 'open', root, who: 'you', ...(film ? { film } : {}) }), { status: 500 }); return; }
      const { code, message: text } = e, fix = e instanceof StudioError ? e.fix : undefined, state = code === 'changed' ? await fresh(film).then(v => v.json, () => undefined) : undefined;
      refuse(req, res, { code, text, ...(fix ? { fix } : {}) }, { ...(state ? { state } : {}) });
    }
  }

  return {
    answer, changed: () => { for (const film of views.keys()) push(film); }, open: () => [...views.values()].filter(v => v.pages.size).map(v => v.film),
    async close() {
      stop.abort(); clearInterval(beat); for (const t of timers) clearTimeout(t);
      const all = [...views.values()]; for (const v of all) for (const { res } of v.pages) res.end();
      await Promise.allSettled([jobs.close(), ...work, ...all.flatMap(v => [v.now, v.next])]);
    },
  };
}

// ---- requests and answers

export const noAddress = (): StudioError => new StudioError('no-address', 'There is nothing at this address of the studio.', 'Open the studio at its first page: /');
const reply = (res: ServerResponse, status: number, json: string): void => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(json); };
export const plain = (text: string): string => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A program gets JSON. A person who has typed the address or scanned it gets a page that can be read. */
export function refuse(req: IncomingMessage, res: ServerResponse, { code, text, fix }: Refusal, o: { status?: number; state?: string } = {}): void {
  const status = o.status ?? STATUS[code] ?? 422;
  if (!/\btext\/html\b/.test(req.headers.accept ?? '')) { reply(res, status, `{"error":${JSON.stringify({ code, text, fix })}${o.state ? `,"state":${o.state}` : ''}}`); return; }
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
    .end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${plain(text)}</title><style>body{font:18px/1.5 system-ui,sans-serif;max-width:34em;margin:12vh auto;padding:0 1.5em;color-scheme:light dark}</style><h1>${plain(text)}</h1><p>${plain(fix ?? '')}</p></html>`);
}

const malformed = (what: string): StudioError => new StudioError('malformed', `The studio page has sent something that cannot be read: ${what}.`, 'Load the page again.');
async function bodyOf(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []; let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) { size += part.length; if (size > LIMIT) { req.resume(); throw new StudioError('too-large', 'This is too much at once.', 'Make the change in smaller steps.'); } parts.push(part); }
  try { return JSON.parse(Buffer.concat(parts).toString()); } catch { throw malformed('no valid JSON'); }
}
const isThing = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function formed(path: keyof Posts, body: unknown): Record<string, unknown> {
  if (!isThing(body)) throw malformed('no object');
  for (const [name, form] of Object.entries(FORM[path])) {
    const v = body[name], kind = form.replace('?', '');
    if (v === undefined && kind !== form) continue;
    if (kind === 'list' ? !Array.isArray(v) : kind === 'object' ? !isThing(v) : typeof v !== kind || Number.isNaN(v)) throw malformed(`"${name}" is no ${kind}`);
    if (kind === 'string' && name !== 'text' && (v as string).length > LONG) throw malformed(`"${name}" is too long`);
  }
  if (path === '/api/approve') for (const x of body.items as unknown[]) if (!isThing(x) || ['what', 'item', 'seen'].some(k => typeof x[k] !== 'string')) throw malformed('"items" needs what, item and seen');      // without `seen` nobody could say which version was looked at
  return body;
}

// ---- a file in the editor

/** Opens VS Code at this line, or gives back the link that does it. Only for files of this film. */
async function openFile(root: string, film: string, name: string, line?: number): Promise<Posts['/api/open']['answer']> {
  const parts = name.split('/'), file = fileIn(filmDir(root, film), parts[0] === 'projects' && parts[1] === film ? parts.slice(2) : parts);
  if (!file) throw new StudioError('no-file', `There is no file "${name}" in the film "${film}".`);
  if (line !== undefined && !(Number.isInteger(line) && line > 0)) throw malformed('"line" is no line');
  const at = line ? `:${line}` : '', link = `vscode://file/${file.replaceAll('\\', '/').replace(/^\//, '').split('/').map((p, i) => (i === 0 && /^[a-z]:$/i.test(p) ? p : encodeURIComponent(p))).join('/')}${at}`;
  // On Windows `code` is a script that only runs through a shell, and a shell would read signs in a file name as commands. The program itself lies one folder above it.
  const program = onPath(process.platform === 'win32' ? '../Code' : 'code'); if (!program) return { opened: false, link };
  const opened = await new Promise<boolean>(ok => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env, child = spawn(program, ['--goto', `${file}${at}`], { env, stdio: 'ignore', detached: true }), timer = setTimeout(() => ok(true), STARTS);      // the first window of VS Code stays open as this very program
    child.on('error', () => { clearTimeout(timer); ok(false); }).on('exit', code => { clearTimeout(timer); ok(code === 0); }).unref();
  });
  return { opened, link };
}

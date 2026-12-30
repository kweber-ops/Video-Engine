// What the page knows: the state from the server, own changes that are still on their way, and what the person has chosen.
import { useSyncExternalStore } from 'react';
import { resolveFilm } from '../engine/resolve.ts';
import type { Edit, Film, Format, Lang } from '../engine/types.ts';
import type { Role, StudioEvent } from '../project/events.ts';
import type { Op } from '../project/store.ts';
import type { Job, JobName, MixInfo, Posts, Refusal, Start, StudioState } from '../server/contract.ts';
import { keep, kept, type Spot } from './memory.ts';
import { nameOf, same, turned, valueAt, withOps, type Doc } from './ops.ts';

export type Tab = 'motion' | 'layers' | 'scene' | 'texts' | 'voice' | 'sound' | 'colours' | 'checks' | 'approve' | 'export' | 'agents' | 'log';
export interface Message { id: number; bad?: boolean; text: string; fix?: string; action?: { name: string; run(): void } }
/** Something in a scene that cannot be drawn. `empty`: nothing of this scene has been drawn since the page was opened, so there is no older picture of it. `newer`: the mistake stands in the file, not in the code that the page has. */
export interface Issue { scene: string; text: string; file?: string; empty?: boolean; newer?: boolean; line?: number; t?: number }
/** How loud it is, `rate` values for a second, from 0 to 1. */
export interface Wave { rate: number; all: number[]; voice: number[] }
/** Where each text can be read: scene -> text -> the second, and the movement that carries it. */
export type Shown = Record<string, Record<string, { t: number; move?: string }>>;
/** One own change and the way back. `was` is what stood there before each step, `then` the same for the way back: so nobody overwrites what somebody else has set. */
interface Step { ops: Op[]; was: unknown[]; back: Op[]; then: unknown[] }
/** A change on its way. */
interface Sent { step: Step; as: 'new' | 'undone' | 'done again' }

export interface Store extends Doc {
  state: StudioState | null; online: boolean; refusal: Refusal | null;          // refusal: why there is no state at all
  film: Film | null; trouble: string | null;                                    // trouble: the files do not make a film, `film` is the last good one
  timed: Film | null;                                                           // the same film for everybody who shows when things happen: while something is only moved in the picture, it stays the same object
  issue: Issue | null; ready: boolean; kinds: Record<string, Role>; shown: Shown;   // ready: fonts and pictures are there. kinds: what each movement carries
  scene: string; latest: string; playing: boolean;                              // latest: the movement of this scene that started last
  mix: MixInfo | null; silent: Refusal | null; wave: Wave | null; mixing: boolean;     // silent: why there is no sound. mixing: a new one is on its way
  next: number | null;                                                          // from this second the film plays as soon as the new sound is there
  selected: string | null; effect: string | null;                               // the movement or the sound that is chosen, never both
  format: Format; lang: Lang; free: boolean; tab: Tab; zoom: number; sound: boolean; replay: boolean; large: boolean;
  messages: Message[]; undo: Step[]; redo: Step[];
}

// ---- the store

const CHOICES = ['format', 'lang', 'free', 'tab', 'zoom', 'sound', 'replay'] as const;     // kept for the next visit
const listeners = new Set<() => void>();
const nothing = { script: { lines: [], scenes: [], texts: [], cues: [] }, edit: { moves: [], starts: [], effects: [] } } as unknown as Doc;
let now: Store = {
  ...nothing, state: null, online: true, refusal: null, film: null, timed: null, trouble: null, issue: null, ready: false, kinds: {}, shown: {}, scene: '', latest: '', playing: false, mix: null, silent: null, wave: null, mixing: false, next: null,
  selected: null, effect: null, format: 'tall', lang: 'de', free: false, tab: 'motion', zoom: 110, sound: true, replay: false, large: false, messages: [], undo: [], redo: [],
  ...kept<Partial<Store>>('local', 'view'),
};
export const get = (): Store => now;
export const subscribe = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useStore = <T>(pick: (s: Store) => T): T => useSyncExternalStore(subscribe, () => pick(now));

export function set(patch: Partial<Store>): void {
  const old = now; now = { ...now, ...patch };
  if (now.script !== old.script || now.edit !== old.edit || now.lang !== old.lang || now.state !== old.state) resolve(old);
  if (CHOICES.some(k => now[k] !== old[k])) keep('local', 'view', Object.fromEntries(CHOICES.map(k => [k, now[k]])));
  if (now.state && (now.undo !== old.undo || now.redo !== old.redo)) keepChanges();
  if (now.state && (now.kinds !== old.kinds || now.shown !== old.shown)) keep('local', `seen ${now.state.film}`, { kinds: now.kinds, shown: now.shown });
  for (const f of [...listeners]) f();
}

/** Works out the film of the shown state. If that fails, the last good one stays. */
function resolve(old: Store): void {
  const { state: s, script, edit, lang } = now, o = old.state;
  if (!s || (o && now.film && script === old.script && edit === old.edit && lang === old.lang && s.timing === o.timing && s.brand === o.brand && s.assets === o.assets && s.urls === o.urls)) return;
  try {
    now.film = resolveFilm({ film: s.film, script, edit, timing: s.timing[lang] ?? null, brand: s.brand, assets: s.assets, urlOf: (kind, file) => s.urls[`${kind} ${file}`] ?? '' }, lang); now.trouble = null;
  } catch (e) { now.trouble = (e as Error).message; }
  const { film } = now, key = film ? timesOf(film, edit) : ''; if (key !== times || !now.timed) { times = key; now.timed = film; }
}
let times = '';
const timesOf = (f: Film, edit: Edit): string => JSON.stringify([f.id, f.lang, f.duration, f.bpm, f.scenes, f.lines, f.effects, f.holds, f.brand.ease, edit.moves.map(({ id, name, preset, cue }) => [id, name, preset, cue, f.moves[id]?.at, f.moves[id]?.end])]);

// ---- the server

let start: Start, source: EventSource | null = null, watched = '', mine = 0, wait = 250, again = 0;      // mine: the last job that this page has started

/** A browser keeps only six connections to one address, and every open page needs one. So a page that nobody sees lets go of its own, unless it waits for its job: how that has ended is only told here. */
const rests = (): boolean => document.hidden && !now.state?.jobs.some(j => j.id === mine && j.state === 'running');

/** A link that names a film comes first, then the film that was open last, then the one the server suggests. */
export function connect(s: Start): void {
  start = s; first(new URLSearchParams(location.search).get('film') ?? kept<string>('local', 'film') ?? s.film);
  document.addEventListener('visibilitychange', () => { if (rests()) source?.close(); else if (!document.hidden && source?.readyState === EventSource.CLOSED) listen(watched); });
  addEventListener('pagehide', () => release());                                   // what the person has moved counts, even if the page goes away in this moment
}

/** Without any film the page waits for the first one. */
function first(film: string): void {
  if (film) { listen(film); return; }
  set({ refusal: { code: 'no-film', text: 'There is no film yet.', fix: 'Tell the assistant what your first film should show. This page opens it as soon as it is there.' } });
  again = window.setTimeout(() => { void readStart().then(() => first(start.film)); }, 3000);
}

/** Shows another film. What is still on its way gets a moment, and the rest waits in the memory of this film. */
export async function open(film: string): Promise<void> {
  release(); await Promise.race([queue, new Promise(r => setTimeout(r, 1500))]); sent.length = 0;
  set({ ...nothing, state: null, film: null, timed: null, trouble: null, issue: null, ready: false, kinds: {}, shown: {}, selected: null, effect: null, undo: [], redo: [], mix: null, silent: null, wave: null, mixing: false, next: null, refusal: null });
  if (new URLSearchParams(location.search).has('film')) history.replaceState(null, '', `?film=${encodeURIComponent(film)}`);
  listen(film);
}

function listen(film: string): void {
  source?.close(); clearTimeout(again); watched = film;
  const es = source = new EventSource(`/api/live?film=${encodeURIComponent(film)}`);
  es.addEventListener('state', e => { if (rests()) es.close(); wait = 250; take(JSON.parse((e as MessageEvent<string>).data) as StudioState); if (!now.online || now.refusal) set({ online: true, refusal: null }); });
  es.addEventListener('job', e => {
    const job = JSON.parse((e as MessageEvent<string>).data) as Job, s = now.state; if (!s) return;
    set({ state: { ...s, jobs: [...s.jobs.filter(j => j.id !== job.id), job] } }); ended(job); if (rests()) es.close();
  });
  es.onerror = () => {
    es.close(); if (source !== es) return;
    again = window.setTimeout(() => listen(film), wait); wait = Math.min(wait * 2, 3000);
    void fetch(`/api/state?film=${encodeURIComponent(film)}`).then(r => r.json()).then((a: { error?: Refusal }) => {
      if (source !== es || !a.error) return;                                          // it answers again: the next try brings the state
      const other = [start.film, ...(now.state?.films.map(f => f.id) ?? [])].find(f => f && f !== film);
      if (a.error.code === 'no-film' && other) void open(other); else set({ state: null, film: null, timed: null, refusal: a.error });
    }, () => { if (source === es) set({ online: false }); });
  };
}

/** Tells how a job has ended, and where its result can be seen. */
function ended(job: Job): void {
  const { state: is, line, error, input } = job, early = error?.code === 'red-already', red = early || error?.code === 'check-failed', { done, tab: place } = wordsOfJob(job), tab = red ? 'checks' : place, shows = { ...(input.format ? { format: input.format as Format } : {}), ...(input.lang ? { lang: input.lang as Lang } : {}) };
  const action = tab && (tab !== now.tab || (red && shows.format && shows.format !== now.format)) && !now.state!.phone ? { action: { name: red ? 'Look at the checks' : 'Look at it', run: () => set({ tab, ...shows }) } } : {};
  if (is === 'done') { if (now.state!.phone || (tab !== now.tab && !(job.do === 'check' && now.tab === 'approve'))) say({ text: `${done}.`, ...action }); }      // in the open panel everybody sees it
  else if (red) say({ text: early ? error!.text : `${done}: ${error!.text.replace(/^FAILED: /, '')}`.replace(': the draft is there,', ','), ...action });      // early: nothing was exported
  else if (is === 'failed') refused(error ?? { code: 'failed', text: line });
}

/** The state always comes whole. What has not changed stays the same object, so only the panels that show something new are drawn again. */
export function take(next: StudioState): void {
  const old = now.state, first = old?.film !== next.film;
  if (!first && old.boot === next.boot && next.rev <= old.rev) return;
  if (old && old.boot !== next.boot) void readStart();
  const state = first ? next : Object.fromEntries(Object.entries(next).map(([k, v]) => { const o = old[k as keyof StudioState]; return [k, same(o, v) ? o : v]; })) as unknown as StudioState;
  if (!first) { set({ state, ...ours(state), ...(state.problems === old.problems ? {} : { messages: now.messages.filter(m => m.text !== BROKEN) }) }); return; }
  const { places } = state.brief, lang = state.script.languages.includes(now.lang) ? now.lang : state.script.lang, before = kept<{ sent: Sent[]; undo: Step[]; redo: Step[] }>('session', `changes ${state.film}`);
  const selected = kept<Spot>('local', `film ${state.film}`)?.selected ?? null, seen = kept<Pick<Store, 'kinds' | 'shown'>>('local', `seen ${state.film}`) ?? { kinds: {}, shown: {} };
  keep('local', 'film', state.film); sent.push(...(before?.sent ?? []));
  set({
    state, ...ours(state), lang, ...seen, undo: before?.undo ?? [], redo: before?.redo ?? [], selected: state.edit.moves.some(m => m.id === selected) ? selected : null,
    ...(places[now.format] || !Object.keys(places).length ? {} : { format: Object.keys(places)[0] as Format }),
  });
  for (const c of [...sent]) inTurn(c);                                             // the page was loaded again before these were written
}

/** After a new start the server has another token. It stands in the page. */
async function readStart(): Promise<void> {
  const m = /window\.studio\s*=\s*(\{.*?\})/.exec(await fetch('/').then(r => r.text()).catch(() => '')); if (m) start = JSON.parse(m[1]!) as Start;
}

type Answer<K extends keyof Posts> = { ok: Posts[K]['answer'] } | { error: Refusal; state?: StudioState };
/** `patient`: if the server is away, wait until it comes back. Such a call also goes out when the page is just being closed. */
export async function post<K extends keyof Posts>(path: K, body: Posts[K]['body'], patient = false): Promise<Answer<K>> {
  for (let tried = false; ;) {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-studio-token': start.token }, body: JSON.stringify(body), keepalive: patient }).catch(() => null);
    const a = await r?.json().catch(() => null) as (Posts[K]['answer'] & { error?: Refusal; state?: StudioState }) | null | undefined;
    if (!a || (!r!.ok && !a.error?.code)) {                                         // nobody has answered, or only a program in between, for example a forwarded port
      if (!patient) return { error: { code: 'offline', text: 'The studio does not answer.', fix: 'Start it again in the terminal: npx studio open' } };
      set({ online: false }); await online(); continue;
    }
    if (!now.online) set({ online: true });
    if (a.error?.code === 'token' && !tried) { tried = true; await readStart(); continue; }      // the studio was started again. Nothing else is asked twice: every wrong PIN counts
    return a.error ? { error: a.error, state: a.state } : { ok: a };
  }
}
/** Waits until the studio is there again, but not much longer than a second: maybe only this one call got lost, and nobody would say so. */
const online = (): Promise<void> => new Promise(done => { const end = (): void => { off(); clearTimeout(late); done(); }, off = subscribe(() => { if (now.online) end(); }), late = window.setTimeout(end, Math.max(1000, wait)); });

/** `tab`: where the result can be seen. */
const JOBS: Record<JobName, { runs: string; done: string; tab?: Tab }> = {
  voice: { runs: 'Recording the voice', done: 'The voice is recorded', tab: 'voice' }, stills: { runs: 'Taking the stills', done: 'The stills are ready', tab: 'approve' }, shoot: { runs: 'Taking pictures', done: 'The pictures are ready' },
  check: { runs: 'Checking the film', done: 'The checks are ready', tab: 'checks' }, export: { runs: 'Exporting the film', done: 'The film is exported', tab: 'export' }, site: { runs: 'Building the page', done: 'The page is built', tab: 'approve' },
};
const OF_SITE: Record<string, { runs: string; done: string }> = { new: { runs: 'Making a first page', done: 'The first page is there' }, look: { runs: 'Taking pictures of the page', done: 'The pictures of the page are ready' }, check: { runs: 'Checking the page', done: 'The page is checked' } };
export const wordsOfJob = ({ do: what, input }: Pick<Job, 'do' | 'input'>): (typeof JOBS)[JobName] => ({ ...JOBS[what], ...(what === 'site' ? OF_SITE[String(input.do)] : {}) });
export async function startJob(job: JobName, input: Record<string, unknown> = {}): Promise<void> { const a = await post('/api/job', { film: now.state!.film, do: job, input }); if ('error' in a) refused(a.error); else mine = a.ok.job.id; }
export async function stopJob(id: number): Promise<void> { const a = await post('/api/stop', { job: id }); if ('error' in a) refused(a.error); }
export async function openFile(file: string, line?: number): Promise<void> {
  const a = await post('/api/open', { film: now.state!.film, file, ...(line ? { line } : {}) });
  if ('error' in a) refused(a.error); else if (!a.ok.opened) location.href = a.ok.link;
}

/** Opens a panel. On the phone they stand below each other, so the page goes there. */
export function openPanel(tab: Tab, more: Partial<Store> = {}): void { set({ ...more, tab }); const section = document.getElementById(tab); if (section) section.scrollIntoView(); else document.getElementById(`tab-${tab}`)?.focus(); }

// ---- messages

let count = 0;
export function say(m: Omit<Message, 'id'>): void {
  const id = ++count; set({ messages: [...now.messages.filter(x => x.text !== m.text).slice(-2), { ...m, id }] });
  void visible().then(() => window.setTimeout(() => hush(id), m.action || m.bad ? 30_000 : 6000));
}
/** A message waits until somebody looks at the page. */
const visible = (): Promise<void> => new Promise(done => { if (document.hidden) document.addEventListener('visibilitychange', () => done(), { once: true }); else done(); });
/** Something was refused. If a file is broken, the band under the header says it already, with what helps. This goes when the file has changed. */
const BROKEN = 'Nothing was written, because a file is broken. See above.';
export const refused = ({ code, text, fix }: Refusal): void => say({ bad: true, ...(code === 'bad-json' || code === 'bad-file' ? { text: BROKEN } : { text, fix }) });
export const hush = (id: number): void => { if (now.messages.some(m => m.id === id)) set({ messages: now.messages.filter(m => m.id !== id) }); };

// ---- own changes. While something is dragged, only the page's own copy changes. On release one call goes out.

let held: { ops: Op[]; from: Doc } | null = null, queue: Promise<unknown> = Promise.resolve();
const sent: Sent[] = [];

const ours = (s: Doc): Doc => withOps({ script: s.script, edit: s.edit }, [...sent.flatMap(c => c.step.ops), ...(held?.ops ?? [])]);
const refresh = (): void => { if (now.state) set(ours(now.state)); };
const keepChanges = (): void => { const { undo, redo } = now; keep('session', `changes ${now.state!.film}`, sent.length || undo.length || redo.length ? { sent, undo, redo } : null); };

/** Shows a change without sending it. Every call replaces the one before. */
export function hold(ops: Op[]): void { held = { ops, from: held?.from ?? { script: now.script, edit: now.edit } }; refresh(); }
/** How it was before somebody began to change what is held. */
export const before = (): Doc => held?.from ?? now;
export const isHeld = (): boolean => !!held;
/** Everything as it was before. Says whether something was held. */
export function letGo(): boolean { if (!held) return false; held = null; refresh(); return true; }

/** Sends what is held. */
export function release(): void {
  if (!held) return;
  const { ops, from } = held, stood = (doc: Doc, list: Op[]) => list.map((op, i) => valueAt(withOps(doc, list.slice(0, i)), op.at)), back = turned(from, ops);
  held = null;
  if (ops.every(op => op.do === 'set' && same(valueAt(from, op.at), op.to))) { refresh(); return; }
  send({ step: { ops, was: stood(from, ops), back, then: stood(withOps(from, ops), back) }, as: 'new' });
}
export function change(ops: Op[]): void { hold(ops); release(); }

const reversed = (s: Step): Step => ({ ops: s.back, was: s.then, back: s.ops, then: s.was });
export function undo(): void { release(); const s = now.undo.at(-1); if (s) { set({ undo: now.undo.slice(0, -1) }); send({ step: reversed(s), as: 'undone' }); } }
export function redo(): void { release(); const s = now.redo.at(-1); if (s) { set({ redo: now.redo.slice(0, -1) }); send({ step: s, as: 'done again' }); } }

/** One change after the other, so that each one knows the fingerprints that the one before has made. Whatever goes wrong with one of them, the next one goes out. */
function inTurn(c: Sent): void { queue = queue.then(() => deliver(c)).catch(console.error); }
function send(c: Sent): void { sent.push(c); keepChanges(); refresh(); inTurn(c); }
/** Takes it off the list. If it was written, undo or redo knows it from now on. */
function settle(c: Sent, written: boolean): void {
  const i = sent.indexOf(c), { undo, redo } = now; if (i >= 0) sent.splice(i, 1);
  if (written) set(c.as === 'undone' ? { redo: [...redo, reversed(c.step)] } : { undo: [...undo, c.step].slice(-100), ...(c.as === 'new' ? { redo: [] } : {}) });
  keepChanges(); refresh();
}

const isWritten = (s: Doc, op: Op): boolean => (op.do === 'set' ? same(valueAt(s, op.at), op.to) : op.do === 'add' ? same(valueAt(s, `${op.at}/${(op.item as { id: string }).id}`), op.item) : valueAt(s, op.at) === undefined);

async function deliver(c: Sent): Promise<void> {
  const { ops, was } = c.step;
  for (;;) {
    const s = now.state; if (!s || !sent.includes(c)) return;                       // another film is open by now
    if (ops.every(op => isWritten(s, op))) { settle(c, true); return; }             // it went through, but the answer got lost
    const lost = ops.findIndex((op, i) => !same(valueAt(withOps(s, ops.slice(0, i)), op.at), was[i]));
    if (lost >= 0) { settle(c, false); faster(c, ops[lost]!, s); return; }
    const a = await post('/api/op', { film: s.film, ops, base: s.prints, ...(c.as === 'new' ? {} : { why: c.as }) }, true);
    if ('ok' in a) { take(a.ok.state); settle(c, true); return; }
    if (a.error.code === 'changed' && a.state) { take(a.state); continue; }         // somebody else has written. If it was another value, both are kept
    settle(c, false); refused(a.error); return;
  }
}

export const WHO: Record<StudioEvent['who'], string> = { you: 'You', 'claude-code': 'Claude Code', copilot: 'Copilot', assistant: 'The assistant', unknown: 'Outside of the studio' };
/** The same value was changed by somebody else in the meantime. */
function faster({ step, as }: Sent, op: Op, s: StudioState): void {
  const event = s.events.findLast(e => e.do === `${op.do} ${op.at}`), who = event && event.who !== 'you' ? WHO[event.who] : 'Somebody else', value = valueAt(s, op.at), name = nameOf(s, op.at, now.lang);
  const is = typeof value === 'number' || typeof value === 'string' ? ` is now ${typeof value === 'number' ? +value.toFixed(3) : value}` : ' has changed';
  const wish = op.do === 'set' && typeof op.to !== 'object' ? `Set it to ${typeof op.to === 'number' ? +op.to.toFixed(3) : String(op.to)} again` : 'Make my change again';
  say({ text: `${who} was faster: ${name}${is}.${as === 'undone' ? ' Nothing was undone.' : ' Your change was not written.'}`, action: { name: as === 'undone' ? 'Undo it all the same' : wish, run: () => change(step.ops) } });
}

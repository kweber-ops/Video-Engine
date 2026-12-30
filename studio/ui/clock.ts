// Time and sound. What moves with the film hangs on onTick() and changes the page directly, because React would be too slow for 60 pictures a second.
import { FPS, type Film } from '../engine/types.ts';
import type { MixInfo, Refusal, StudioState } from '../server/contract.ts';
import { keep, kept, type Spot } from './memory.ts';
import { presetOf } from './ops.ts';
import { get, set, subscribe, take } from './store.ts';

type Tick = (t: number) => void;
const ticks = new Set<Tick>();
/** The second that is shown. Only this file changes it. */
export const clock = { t: 0 };

export function onTick(f: Tick): () => void { ticks.add(f); f(clock.t); return () => { ticks.delete(f); }; }

let order: { film: Film | null; starts: { id: string; scene: string; at: number }[] } = { film: null, starts: [] };
function move(t: number): void {
  clock.t = t;
  const { film, scene, latest, playing } = get();
  if (film !== order.film) order = { film, starts: Object.values(film?.moves ?? {}).map(m => ({ id: m.id, scene: m.id.split('.')[0]!, at: m.at })).sort((a, b) => a.at - b.at) };
  const id = (film?.scenes.findLast(s => t >= s.from) ?? film?.scenes[0])?.id ?? '', last = order.starts.findLast(m => m.scene === id && m.at <= t + 1e-3)?.id ?? order.starts.find(m => m.scene === id)?.id ?? '';
  if (id !== scene || last !== latest) set({ scene: id, latest: last });
  if (!playing || id !== scene) { clearTimeout(saving); saving = window.setTimeout(remember, 200); }
  for (const f of ticks) f(t);
}
/** Draws the same second again, after something in the film has changed. */
export const again = (): void => move(clock.t);

const end = (): number => Math.max(0, (get().film?.duration ?? 0) - 1 / FPS);
/** Goes to the nearest frame. */
export function seek(t: number): void {
  const to = Math.min(end(), Math.max(0, Math.round(t * FPS) / FPS));
  if (get().next !== null) set({ next: null });                                    // somebody has gone somewhere else
  if (get().playing) begin(to);
  move(to);
}
export const step = (frames: number): void => { pause(); seek(clock.t + frames / FPS); };
/** Shows a second that a list has named. On the phone the picture is far above the list, so the page goes there as well. */
export const visit = (t: number): void => { seek(t); document.querySelector('[data-layout="phone"] .stage')?.scrollIntoView(); };

/** Selects a movement. If its thing is not in the picture right now, goes to the moment when it has arrived. */
export function select(id: string): void {
  const { film } = get(), m = film?.moves[id], s = film?.scenes.find(x => x.id === id.split('.')[0]); if (!m || !s) return;
  set({ selected: id, effect: null });
  const end = Math.min(m.end, s.to) - 0.15;
  if (clock.t < m.at + 0.1 || clock.t < s.from || clock.t > end) seek(Math.max(s.from, Math.min(end, m.at + presetOf(m.preset).dur)));
}

/** The second at which a sound is heard for the first time. */
export const soundAt = (film: Film, id: string): number | undefined => film.effects.find(e => e.id === id || e.id === `${id}#1`)?.at;
/** Chooses a sound: its panel opens and the film goes there. */
export function openSound(id: string): void { const { film } = get(), t = film && soundAt(film, id); if (t === undefined || t === null) return; set({ effect: id, selected: null, tab: 'sound' }); seek(t); }
/** Plays from a moment before this second. If a new sound is being mixed, it waits for that. */
export function listenFrom(t: number): void { wake(); pause(); seek(t - 0.4); set({ sound: true }); if (get().mixing) set({ next: t }); else play(); }

// ---- the page may be loaded again at any moment: then it goes on at the same second, with the same thing selected

let saving = 0, shown = '', chosen: string | null = null;
function remember(): void { const { state, selected } = get(); clearTimeout(saving); if (state && shown === state.film) keep('local', `film ${state.film}`, { t: clock.t, selected } satisfies Spot); }
addEventListener('pagehide', remember);
subscribe(() => {
  const { film, state, selected } = get(), id = film && state ? state.film : '';
  if (id !== shown) { shown = id; chosen = selected; if (id) seek(kept<Spot>('local', `film ${id}`)?.t ?? 0); else pause(); } else if (selected !== chosen) { chosen = selected; remember(); }
});

// ---- playing

let frame = 0, from = 0, since = 0;                                                 // the second at which playing began, and when that was

export function play(): void {
  if (get().playing || !get().film) return;
  wake(); set({ playing: true, next: null }); begin(clock.t >= end() - 1e-3 ? 0 : clock.t); frame = requestAnimationFrame(loop);
}
export function pause(): void {
  if (!get().playing) return;
  cancelAnimationFrame(frame); hushAll(); set({ playing: false }); seek(clock.t);
}
export const toggle = (): void => { if (get().playing) pause(); else play(); };

function begin(t: number): void { from = t; since = performance.now(); sound(t); }

function loop(): void {
  const t = heard() ?? from + (performance.now() - since) / 1000;
  if (t >= end()) { move(end()); pause(); return; }
  move(Math.max(clock.t, t)); frame = requestAnimationFrame(loop);
}

// ---- sound: three parts that start together. Their volumes can be changed at once, the new mix comes later.

const PARTS = ['voice', 'music', 'effects'] as const;
type Part = (typeof PARTS)[number];
let ctx: AudioContext | null = null, all: GainNode | null = null, playing: { node: AudioBufferSourceNode; gain: GainNode; part: Part }[] = [], startedAt = 0, startedFrom = 0, lastBeat = 0, lastSeen = 0;
let sounds: { mix: MixInfo; parts: Record<Part, AudioBuffer> } | null = null;

/** How loud a part has to be played, so that it sounds as the file will after the next mix. */
const level = (part: Part): number => { const was = sounds!.mix.volume[part], is = get().edit.volume[part]; return was > 0 ? is / was : is > 0 ? 1 : 0; };

function hushAll(): void { for (const { node } of playing) { try { node.stop(); } catch { /* it has already ended */ } node.disconnect(); } playing = []; }

/** Safari lets a sound begin only inside of a click, and the mix may come much later. So whoever wants to listen wakes the speaker at once, even if there is nothing to hear yet. */
function wake(): AudioContext {
  if (!ctx) {
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } }; if (audioSession) audioSession.type = 'playback';      // an iPhone plays the film even if its silent switch is on
    ctx = new AudioContext({ latencyHint: 'interactive' }); all = ctx.createGain(); all.connect(ctx.destination);
  }
  void ctx.resume(); return ctx;
}

function sound(t: number): void {
  hushAll(); if (!sounds) return;
  const now = wake(); all!.gain.value = get().sound ? 1 : 0;
  startedAt = now.currentTime + 0.04; startedFrom = t;                              // a moment ahead, so that all three start on the same sample
  for (const part of PARTS) {
    const node = now.createBufferSource(), gain = now.createGain(); node.buffer = sounds.parts[part]; gain.gain.value = level(part);
    node.connect(gain).connect(all!); node.start(startedAt, t); playing.push({ node, gain, part });
  }
}

/** The second that comes out of the speaker right now, or null if nothing plays. A computer without a speaker has a clock that stands still. */
function heard(): number | null {
  if (!ctx || !playing.length || ctx.state !== 'running') return null;
  const wall = performance.now();
  if (ctx.currentTime !== lastBeat) { lastBeat = ctx.currentTime; lastSeen = wall; } else if (wall - lastSeen > 300) return null;
  return startedFrom + Math.max(0, ctx.currentTime - startedAt - (ctx.outputLatency || ctx.baseLatency || 0));
}

let volume = get().edit.volume, on = get().sound;
subscribe(() => {
  const s = get(); if (!ctx || (s.edit.volume === volume && s.sound === on)) return;
  volume = s.edit.volume; on = s.sound; all!.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02);
  for (const { gain, part } of playing) gain.gain.setTargetAtTime(level(part), ctx.currentTime, 0.02);
});

/** Asks for the sound of the film whenever something in it has changed. The server makes it if it is not there yet. */
let asked = '', timer = 0, seen: StudioState | null = null, spoken = '', asking = new AbortController();
subscribe(() => {
  const { state: s, lang } = get(); if (s === seen && lang === spoken) return;
  seen = s; spoken = lang; let key = ''; if (!s) sounds = null;
  if (s) { const { edit: e, script: c } = s, recordings = Object.entries(s.urls).filter(([k]) => k.startsWith('voice ')); key = JSON.stringify([s.film, s.boot, lang, s.timing[lang], recordings, e.starts, e.effects, e.volume, e.music, c.lines, c.cues, c.scenes.map(x => [x.from, x.to]), c.bpm, c.duration]); }
  if (key === asked) return;
  asked = key; clearTimeout(timer); asking.abort(); const { signal } = asking = new AbortController();      // nobody waits for the former mix any more, so the server stops it
  if (s) { timer = window.setTimeout(() => { void fetchMix(s.film, lang, signal); }, 200); if (!get().mixing) set({ mixing: true }); }
});

/** The waveform out of the sound itself, fine enough for the largest zoom. */
const RATE = 50;
function peaksOf(parts: AudioBuffer[]): number[] {
  const [one] = parts as [AudioBuffer], step = one.sampleRate / RATE, out = new Array<number>(Math.ceil(one.length / step)).fill(0);
  for (let c = 0; c < one.numberOfChannels; c++) {
    const lists = parts.map(b => b.getChannelData(c));
    for (let i = 0; i < one.length; i++) { let v = 0; for (const l of lists) v += l[i]!; const k = Math.floor(i / step), a = Math.abs(v); if (a > out[k]!) out[k] = a; }
  }
  return out;
}

async function fetchMix(film: string, lang: string, signal: AbortSignal, second = false): Promise<void> {
  try {
    const r = await fetch(`/api/mix?film=${encodeURIComponent(film)}&lang=${lang}`, { signal }), mix = await r.json() as MixInfo & { error?: Refusal; state?: StudioState };
    if (signal.aborted) return;
    if (mix.error?.code === 'changed') {                                            // a recording was replaced while the sound was being mixed
      if (mix.state) take(mix.state);                                               // with the new recording in it, the page has just asked again, see above
      if (signal.aborted) return;
      if (!second) await fetchMix(film, lang, signal, true); else { asked = ''; set({ mixing: false, next: null }); }      // once more. After that the next state asks again
      return;
    }
    if (mix.error) { asked = ''; sounds = null; hushAll(); set({ mix: null, wave: null, silent: mix.error, mixing: false, next: null }); return; }      // a new recording may help: ask again with the next state
    set({ mix, silent: null, wave: get().wave ?? { rate: 20, all: mix.peaks, voice: mix.voicePeaks } });
    const decoder = new OfflineAudioContext(2, 1, 48000), wav = async (part: Part) => decoder.decodeAudioData(await (await fetch(mix.wav[part], { signal })).arrayBuffer());
    const [voice, music, effects] = await Promise.all(PARTS.map(wav)) as [AudioBuffer, AudioBuffer, AudioBuffer];
    if (signal.aborted) return;
    sounds = { mix, parts: { voice, music, effects } }; set({ wave: { rate: RATE, all: peaksOf([voice, music, effects]), voice: peaksOf([voice]) } });
    const { next } = get(); set({ mixing: false });
    if (next !== null) listenFrom(next); else if (get().playing) begin(clock.t);    // goes on at the same second, now with the new sound
  } catch { if (!signal.aborted) { asked = ''; set({ mixing: false, next: null }); } }                                      // the server is away: ask again with the next state
}

// What the studio page and the server say to each other. Both sides take their types from here, nothing in this file runs.
import type { Check } from '../checks/run.ts';
import type { Asset, BrandKit, Brief, Edit, Fact, Lang, Problem, Script, Timing } from '../engine/types.ts';
import type { Item, What } from '../project/approve.ts';
import type { StudioEvent } from '../project/events.ts';
import type { Next } from '../project/order.ts';
import type { Base, Op } from '../project/store.ts';
import type { Draft } from '../render/export.ts';

/** Everything the page shows of one film. It always comes whole, so the page never has to put pieces together. */
export interface StudioState {
  boot: string; rev: number;                                                      // boot: this start of the server. rev only grows: an answer with a smaller one came late and does not count
  film: string; films: { id: string; title: string }[]; folder: string;           // folder: the name of the repository's folder, so that two open studios are not mixed up
  brief: Brief; facts: Fact[]; script: Script; edit: Edit; timing: Record<Lang, Timing | null>; assets: Asset[]; brand: BrandKit; kit: string;      // kit: 'brand/brand.json', the file that the brand comes from
  urls: Record<string, string>;                                                   // 'asset mails.png', 'brand brand/fonts/x.woff2' -> address: urlOf(kind, file) for resolveFilm. 'voice voice/de/l1.wav' -> one recorded line
  scenes: Record<string, { code: string; url: string; file: string }>;            // the last version without a mistake, both empty if there was none since the start of the studio. file: 'projects/<film>/scenes/s01.js'
  prints: Required<Base>;
  problems: Problem[];                                                            // the rules, and for every language what only a recording shows (codes 'line-…')
  next: Next;
  approvals: (Item & { name: string })[];                                         // name: 'the still of "Die Suche" (tall)'
  stills: Record<string, string>;                                                 // 's01.tall' -> address
  drafts: Record<string, { draft: Draft; old: boolean; video: string; sound: string }>;                       // 'de.tall'. old: something has changed since. sound: WAV out of exactly this MP4
  checks: Record<string, { at: string; old: boolean; ofDraft: boolean; checks: Check[] }>;                    // 'de.tall', the newest ones
  page: { url: string } | null;                                                   // the built product page
  events: StudioEvent[];                                                          // the last 300, oldest first
  notes: StudioEvent[];                                                           // what the person has written for the assistant and nobody has answered yet
  jobs: Job[];                                                                    // running ones, and what ended in the last minute
  key: boolean;                                                                   // this computer can approve
  phone: boolean;                                                                 // opened from another device: watch and approve, nothing else
}

/** Work that takes longer. The page starts the same commands that the assistants use, see studio/commands. The server starts one itself: `check`, when the last still is approved and a film that was exported ahead only waits for that. One recorded line is at `/files/<film>/<file>?v=<of>`, both from its timing. */
export type JobName = 'voice' | 'stills' | 'shoot' | 'check' | 'export' | 'site';
export interface Job { id: number; film: string; do: JobName; input: Record<string, unknown>; at: string; state: 'running' | 'done' | 'failed' | 'stopped'; line: string; error?: Refusal }

/** For a person: what is wrong, and what helps. */
export interface Refusal { code: string; text: string; fix?: string }

/** Body and answer of every POST. Each one carries the token of the page in the header `x-studio-token`. A refusal has a status from 400 on and the body `{ error: Refusal, state?: StudioState }`.
 *  409 with code 'changed': somebody else was faster, `state` is the new one and nothing was written. */
export interface Posts {
  '/api/op': { body: { film: string; ops: Op[]; base: Base; why?: string }; answer: { state: StudioState } };
  '/api/note': { body: { film: string; text: string; about?: string }; answer: { state: StudioState } };      // a wish or a "no" for the assistant, about: 's01', 's01.tall', 's02 at 3.2'
  '/api/job': { body: { film: string; do: JobName; input?: Record<string, unknown> }; answer: { job: Job } };
  '/api/stop': { body: { job: number }; answer: { job: Job } };
  '/api/approve': { body: { film: string; pin: string; items: { what: Exclude<What, 'fact'>; item: string; seen: string }[] }; answer: { state: StudioState } };
  '/api/revoke': { body: { film: string; pin: string; what: What; item: string }; answer: { state: StudioState } };
  '/api/key': { body: { film: string; pin: string; name: string }; answer: { state: StudioState } };
  '/api/open': { body: { film: string; file: string; line?: number }; answer: { opened: boolean; link: string } };            // link: 'vscode://file/…', if the program `code` is not there
}

/** GET /api/mix?film=&lang= makes the sound if it is not there yet. Lines without a valid recording are left out and named. */
export interface MixInfo {
  print: string; lufs: number; peak: number; gain: number; peaks: number[]; voicePeaks: number[]; missing: string[];
  volume: Edit['volume'];                                                         // the volumes that are in these files: a fader moves the stem by the difference until the new mix is there
  wav: Record<'mix' | 'voice' | 'music' | 'effects', string>;
}

/** GET /api/state?film= gives a StudioState. GET /api/live?film= sends server-sent events: `state` at the beginning and after every change, `job` while something runs. */
export interface Live { state: StudioState; job: Job }

/** What stands in the page when it opens: `window.studio`. */
export interface Start { token: string; film: string; phone: boolean }

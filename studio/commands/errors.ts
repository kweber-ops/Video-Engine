// Every error in words: what is wrong, where, and the one step that helps. No stack trace, and never an error without a way out.
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { FilmError } from '../engine/error.ts';
import type { Who } from '../project/events.ts';
import { SAMPLE } from '../project/new.ts';
import { inside, listFilms, StudioError, toUrlPath } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { briefFirst, quoted, samplesFirst, WAIT } from './answer.ts';
import { filmsText, nearest, newFilmText } from './fields.ts';

/** What somebody was doing when it went wrong. */
export interface Where { command: string; root: string; who: Who; film?: string }
interface Explained { code: string; text: string; fix: string }

export function explain(e: unknown, w: Where): Explained {
  const film = w.film ?? '<film>', show = `npx studio show ${film}`, own = e instanceof StudioError ? e.fix : undefined;
  const say = (text: string, fix: string, code = (e as { code?: unknown })?.code): Explained => ({ code: typeof code === 'string' ? code : 'error', text, fix });
  if (!(e instanceof StudioError || e instanceof FilmError)) return system(e as NodeJS.ErrnoException, w, say);
  const { code, message } = e;

  if (code === 'no-film' && w.film) return noFilm(w.film, w, say);
  if (code === 'bad-name' && w.film) return say(message, betterName(w.film, w));
  if (code === 'not-approved') return say(message, before(own ?? '', w, briefFirst(film, own ?? '') ?? samples(w)));
  if (code === 'fact-unknown' && new RegExp(`\\b${SAMPLE}\\b`).test(message)) { const left = samples(w); if (left) return say('The film still has words of the sample, so it cannot leave the studio.', left); }
  if (own) return say(message, own);

  const shoot = code === 'words-unknown' && /npx studio shoot \S+ \S+$/.exec(message)?.[0]; if (shoot) return say(message, shoot);          // the scene is right, only the photo has not been read yet
  const scene = /scenes\/(s\d\d|shared)\.js/.exec(message)?.[1];
  if (scene && /^(text|move|cue|icon|asset)-unknown$/.test(code)) return say(message, `Correct the name in projects/${film}/scenes/${scene}.js${code === 'asset-unknown' ? `, or add the picture to projects/${film}/assets/assets.json` : code === 'icon-unknown' ? '' : `, or add it with npx studio op (npx studio help op shows how)`}`);
  if (scene) return say(message, `Repair projects/${film}/scenes/${scene}.js, then look at it: npx studio look ${film}${scene === 'shared' ? '' : ` --scene ${scene}`}`);
  if (code === 'bad-json' || code === 'no-file') return say(message, file(/^(\S+\.jsonl?)\b/.exec(message)?.[1], film));
  if (code === 'invalid' && w.command === 'op') return say(message, `${show}${partOf(/^(?:Change \d+ of \d+, )?([a-zA-Z]+)(?=[/:])/.exec(message)?.[1])} shows all names and values, npx studio help op the form of a change`);
  if (e instanceof FilmError) return say(message, `${show} --part problems`);
  const help: Record<string, string> = {
    'no-lang': `npx studio ${w.command} ${film}, without --lang it ${w.command === 'voice' ? 'records every language' : 'is the main language'}`, 'no-note': `${show} --part notes`, 'empty-note': `npx studio note ${film} <number> "What you have changed"`, 'no-line': `${show} shows the lines`, 'no-second': `${show} shows the scenes with their seconds`, 'no-scene': `${show} shows the scenes`,
    'no-cut': `npx studio look ${film} shows the whole film`, 'bad-part': `npx studio look ${film} shows the whole picture`, 'stopped': `Start it again when you want it: npx studio ${w.command}${w.film ? ` ${film}` : ''}`,
    'program-failed': 'npx studio doctor', 'sound-failed': 'npx studio doctor', 'ffmpeg-failed': 'npx studio doctor', 'load': `Look whether the file is in projects/${film}/assets/ and can be opened`, 'busy': 'Wait a moment, then try it again',
  };
  return say(message, help[code] ?? `npx studio help ${w.command}`);
}

/** A command with a name that works: the film that is meant, or the same name in the right form. */
function betterName(name: string, w: Where): string {
  const all = listFilms(w.root).map(f => f.id), id = slug(name), title = /^[\p{L}\p{N}]/u.test(name) && quoted(name);
  if (w.command === 'new') return all.includes(id) ? `npx studio show ${id} shows the film that has this name already. For a new film take another name` : `npx studio new ${id}${title ? ` --title ${title}` : ''}`;
  const near = nearest(slug(basename(name.replaceAll('\\', '/'))), all);
  return near ? `npx studio ${w.command} ${near}` : 'npx studio show lists all films';
}

/** The words of a pattern come before every approval. */
const samples = ({ root, film }: Where): string | null => { try { return samplesFirst(readProject(root, film!)); } catch { return null; } };

/** Before a step something is still open. An assistant must not try to do what only the person can do. `brief`: the plan is still the example. */
function before(sentence: string, w: Where, brief: string | null): string {
  const mine = brief ?? (WAIT.test(sentence) ? sentence.replace(WAIT, '') : null), ahead = `the same command with --ahead goes on without it${w.who === 'you' ? '' : ' (as a tool: "ahead": true)'}. What is made like that cannot be approved before the rest is done.`;
  if (w.who === 'you') return `${brief ?? sentence} To see something before that, ${ahead}`;
  return mine ? `Do this first: ${mine} To see something before that, ${ahead}` : `Only the person can do this, so tell them: "${sentence}" The studio opens with npx studio open ${w.film ?? '<film>'}. If they want to see something before that, ${ahead}`;
}

function noFilm(name: string, w: Where, say: (text: string, fix: string) => Explained): Explained {
  const dir = join(w.root, 'projects', name), all = listFilms(w.root).map(f => f.id);
  if (existsSync(dir) && readdirSync(dir).length) return say(`projects/${name} is there, but its script.json is missing, so it is no film.`, `Get projects/${name}/script.json back from git, or make a film with another name: npx studio new ${name}-2`);
  const near = nearest(name, all);
  return say(`There is no film "${name}".${near ? ` Did you mean "${near}"?` : ''} ${filmsText(w.root)}`, near ? `npx studio ${w.command} ${near}` : all.length ? `npx studio show lists all films, npx studio new ${name} makes this one` : newFilmText);
}

/** A broken or missing file. The studio writes some of them, and those are never repaired by hand. */
const file = (name: string | undefined, film: string): string =>
  !name ? `npx studio show ${film}` : /^(assets|shots|page)\.json$/.test(name) ? `Repair ${name} in projects/${film}/ at this place` : /^(script|edit|approved|studio\.keys|timing\..*)\.json$/.test(name) ? `Get the last good version of ${name} back from git. Only the studio writes this file` : `Repair ${name} at this place`;

const PART = new Map(Object.entries({ moves: 'moves', texts: 'texts', effects: 'sound', music: 'sound', volume: 'sound' }));
const partOf = (list = ''): string => (PART.has(list) ? ` --part ${PART.get(list)}` : '');

/** "Meine Müller Straße" -> meine-mueller-strasse */
const slug = (name: string): string => name.toLowerCase().replace(/[äöüß]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[c]!).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-film';

/** What the computer says, and mistakes of the studio itself. */
function system(e: NodeJS.ErrnoException, w: Where, say: (text: string, fix: string, code?: string) => Explained): Explained {
  const message = String(e?.message ?? e).split('\n')[0]!, path = e?.path && (inside(w.root, e.path) ? toUrlPath(w.root, e.path) : e.path), again = `npx studio ${w.command}${w.film ? ` ${w.film}` : ''}`;
  if (e?.code === 'EROFS') return say(`${path ?? 'A file'} cannot be written, because this disk can only be read.`, 'Copy the repository to a disk that can be written, then try it again');
  if (/^(EACCES|EPERM|EBUSY)$/.test(e?.code ?? '')) return say(`${path ?? 'A file'} cannot be written: another program has it open, or you are not allowed to change it.`, `Close the program that shows it, or give yourself the right to write there, then try it again: ${again}`);
  if (e?.code === 'ENOSPC') return say('The disk is full, so the file could not be written.', `Make some room, for example in projects/*/out/, then try it again: ${again}`);
  if (e?.code === 'ENOENT' && path) return say(`${path} is missing.`, file(basename(path), w.film ?? '<film>'));
  if (e?.code === 'ERR_MODULE_NOT_FOUND') return say(`A part of the studio is missing: ${message}`, 'npm ci');
  if (/browser has been closed|Target (page|closed|crashed)|Page crashed|browserType\.|Timeout \d+ms exceeded/.test(message)) return say(`The invisible browser that draws the pictures stopped working: ${message}`, `Try it again: ${again}. If it happens again: npx studio doctor`, 'browser-failed');
  return say(`This is a mistake in the studio itself, not in your film: ${message}`, 'Start the same command again with STUDIO_DEBUG=1 in the environment, then it shows the place in the code', 'studio-failed');
}

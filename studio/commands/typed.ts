// Changes and texts the way people and assistants write them: out of a file or a pipe, as one line, and with values that come as text.
import { existsSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { isatty } from 'node:tty';
import { parseJson } from '../project/json.ts';
import { inside, StudioError } from '../project/paths.ts';
import type { Op } from '../project/store.ts';
import { CHANGES, meant } from './fields.ts';

/** The file with this name inside of the repository, or null if there is none. What stands in it goes into the film and its log, and with them into git. So nothing is read from outside, and nothing hidden, because that is where keys lie.
 *  First only the path counts: on Windows one look at //server/… sends the login of the person there. Then once more the place that links lead to. */
export function ownFile(name: string, root: string): string | null {
  const ways = [process.cwd(), root].map(d => resolve(d, name)).filter(f => inside(root, f)), shown = (dir: string, f: string) => inside(dir, f) && !/(^|[\\/])\./.test(relative(dir, f));
  const file = ways.find(f => existsSync(f) && statSync(f).isFile()), away = !ways.length && (isAbsolute(name) || /(^|[\\/])\.\.([\\/]|$)/.test(name));
  if (away || (file && !(shown(root, file) && shown(realpathSync.native(root), realpathSync.native(file))))) throw new StudioError('not-ours', `"${name}" is not read: only files inside of this repository are, and none that begin with a dot, because the text goes into the film and its log.`, 'Put what the film needs into a file in projects/<film>/out/, which git leaves alone, and name that one');
  return file ?? null;
}

/** '@plan.json' or '-': what stands in the file or comes through the pipe. Null if it is a plain value, because many names begin with @ as well. `text`: the place holds a text, so "@muster.de" is one if there is no such file. */
export function fileText(value: string, root: string, text = false): string | null {
  if (value === '-') return decode(piped());
  const name = value.startsWith('@') ? value.slice(1) : '', file = name && ownFile(name, root);
  if (file) return decode(readFileSync(file));
  if (!text && /^\S+\.\w+$/.test(name)) throw noFile(name);
  return null;
}
// In double quotes, because PowerShell reads a word that begins with @ as something of its own.
const noFile = (name: string, example = `for example "@value.json", with the double quotes. If it is a text and no file, put it into quotes once more: '"@${name}"'`): StudioError => new StudioError('no-file', `There is no file "${name}".`, `Write its path from the folder of the repository, ${example}`);

/** Windows PowerShell writes text files in UTF-16, and some editors put a mark in front. */
const decode = (b: Buffer): string => (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')).replace(/^\uFEFF/, '');

function piped(): Buffer {
  if (isatty(0)) throw new StudioError('invalid', '"-" means that the text comes from another program, but nothing is sent here.', 'Write the text itself in double quotes, or give the name of a file: "@text.txt"');            // it would wait for ever
  const parts: Buffer[] = [], part = Buffer.alloc(65_536);
  for (;;) {
    let n = 0;
    try { n = readSync(0, part); } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (code === 'EAGAIN') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); continue; }      // the other program is still writing
      if (code !== 'EOF') throw e;                                                  // Windows says so when the pipe is empty
    }
    if (!n) return Buffer.concat(parts);
    parts.push(Buffer.from(part.subarray(0, n)));
  }
}

// ---- one change

/** Fields that hold a text, and lists of names. Everything else is a number, a list or an object. */
const TEXT = /^(title|lang)$|^colors\/[^/]+$|\/(name|cue|preset|kind|scene|fact|role|why)$|\/(text|say|at)\/[^/]+$/, NAMES = /^languages$|\/layers$/;

const clean = (path: string): string => path.replace(/^\/+|\/+$/g, '');

/** A path may begin or end with "/". And a value that came as text, typed or from an assistant that writes every value as text, becomes what its place holds. */
export function tidy(op: Op): Op {
  const at = clean(op.at);
  return op.do === 'set' ? { ...op, at, to: valueFor(at, op.to) } : { ...op, at };
}

function valueFor(at: string, to: unknown): unknown {
  if (typeof to !== 'string' || TEXT.test(at)) return to;
  const t = to.trim();
  if (NAMES.test(at)) return t.split(/[\s,+"'[\]]+/).filter(Boolean);
  if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return Number(t);
  if (/^[-+]?\d*,\d+$/.test(t)) throw new StudioError('invalid', `${at}: "${t}" needs a point instead of the comma.`, `Write ${t.replace(',', '.')}`);
  try { return JSON.parse(t); } catch { return to; }                                // the store says what does not fit, and often that is the path
}

// ---- npx studio op <film> set <path> <value>

const HELP = 'npx studio help op', VERBS = ['set', 'add', 'remove'];

export function opWords(words: string[], o: Record<string, unknown>, root: string): unknown {
  const [film, verb, at, ...rest] = o.film === undefined ? words : [o.film as string, ...words], why = o.why === undefined ? {} : { why: o.why };
  if (film === undefined) return {};
  const file = o.file === undefined ? undefined : String(o.file).replace(/^@/, ''), typed = (o.ops ?? (/^\s*[[{@]/.test(verb ?? '') ? verb : undefined)) as string | undefined;
  if (file !== undefined && verb !== undefined) throw new StudioError('invalid', `"${verb}" is too much: with --file all changes stand in the file.`, HELP);
  if (file !== undefined || typed !== undefined) {
    if (file !== undefined && file !== '-' && fileText(`@${file}`, root, true) === null) throw noFile(file, 'for example --file changes.json');
    const from = file === undefined ? typed! : file === '-' ? file : `@${file}`, all = json(from, 'The list of changes', root) as Op[] | Op | { ops: Op[]; why?: string } | null;
    if (Array.isArray(all)) return { film, ops: all, ...why };
    if (typeof all === 'object' && all && 'do' in all) return { film, ops: [all], ...why };
    if (typeof all === 'object' && all && 'ops' in all) return { film, ops: all.ops, ...(all.why === undefined ? {} : { why: all.why }), ...why };
    throw new StudioError('invalid', `${from.startsWith('@') ? `${from.slice(1)}: t` : 'T'}his is no list of changes. It looks like ${CHANGES}, or { "why": "…", "ops": ${CHANGES} }.`, HELP);
  }
  if (verb === undefined) throw new StudioError('invalid', `What should change in "${film}"? For example: npx studio op ${film} set volume/music 0.5`, HELP);
  if (!VERBS.includes(verb)) throw new StudioError('invalid', `"${verb}" is no change. It is set, add or remove, for example: npx studio op ${film} set volume/music 0.5.${meant(verb, VERBS)}`, HELP);
  if (at === undefined) throw new StudioError('invalid', `"${verb}" needs the path to what it changes, for example ${verb === 'add' ? 'texts' : `moves/s01.screen${verb === 'set' ? '/tall/x' : ''}`}.`, `npx studio show ${film}`);
  const value = rest.join(' '), done = (op: Op) => ({ film, ops: [op], ...why });
  if (verb === 'remove') { if (value) throw new StudioError('invalid', `"${value}" is too much: "remove" needs only the path.`, HELP); return done({ do: 'remove', at }); }
  if (!value) throw new StudioError('invalid', verb === 'add' ? `The new entry for ${at} is missing. It is written as JSON.` : `The new value for ${at} is missing.`, HELP);
  if (verb === 'add') return done({ do: 'add', at, item: json(value, `The value for ${at}`, root) as { id: string }, ...(o.before === undefined ? {} : { before: o.before as string }) });
  const path = clean(at), read = fileText(value, root, TEXT.test(path)), text = read?.trimEnd() ?? value;
  return done(tidy({ do: 'set', at: path, to: TEXT.test(path) ? plain(text, path) : /^\s*[[{]/.test(text) && !NAMES.test(path) ? parsed(text, read === null ? `The value for ${path}` : null, value) : text }));
}

/** A text as it was typed. A line break is typed as \n. */
const plain = (value: string, at: string): string | null => (value === 'null' && /\/cue$|\/say\//.test(at) ? null : quoted(value) ?? value.replace(/\\n/g, '\n'));

/** A text in quotes of its own, such as '"@muster.de"'. Null if it has none. */
export function quoted(value: string): string | null {
  if (/^"(?:[^"\\]|\\.)*"$/s.test(value)) try { return JSON.parse(value) as string; } catch { /* then the quotes belong to the text */ }
  return null;
}

/** A value in JSON, typed or out of a file. */
function json(value: string, what: string, root: string): unknown {
  const read = fileText(value, root);
  if (read === null && value.startsWith('@')) throw noFile(value.slice(1));
  return parsed(read ?? value, read === null ? what : null, value);
}

/** `typed` says what it is. If it is null, the text comes out of the file or the pipe `from`. */
function parsed(text: string, typed: string | null, from: string): unknown {
  try { return parseJson(text, from === '-' ? 'The text from the pipe' : from.replace(/^@/, '')); } catch (e) {
    if (!(e instanceof StudioError)) throw e;
    if (typed === null) throw new StudioError(e.code, e.message, `Repair it at this place. ${HELP} shows the form of a change`);
    throw new StudioError(e.code, `${typed} is not correct JSON: ${text.length > 200 ? `${text.slice(0, 200)}…` : text}`, 'Some shells take the double quotes out of JSON. Write it into a file and give "@value.json" instead of the value, or a whole list of changes with --file changes.json');
  }
}

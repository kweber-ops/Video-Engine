// How the project files look on disk: easy to read, and one change is one line in git.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { StudioError } from './paths.ts';

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One line, with spaces inside the brackets. */
function inline(v: unknown): string {
  if (Array.isArray(v)) return v.length ? `[${v.map(inline).join(', ')}]` : '[]';
  if (plain(v)) {
    const e = Object.entries(v).filter(([, x]) => x !== undefined);
    return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v);
}

function block(v: unknown, pad: string): string {
  const deeper = pad + '  ';
  if (Array.isArray(v) && v.some(plain)) return `[\n${v.map(x => deeper + inline(x)).join(',\n')}\n${pad}]`;
  if (plain(v)) {
    const e = Object.entries(v).filter(([, x]) => x !== undefined);
    if (!e.length) return '{}';
    const flat = e.every(([, x]) => !plain(x) && !(Array.isArray(x) && x.some(plain)));
    if (flat && pad) { const line = inline(v); if (line.length <= 140) return line; }
    return `{\n${e.map(([k, x]) => `${deeper}${JSON.stringify(k)}: ${block(x, deeper)}`).join(',\n')}\n${pad}}`;
  }
  return inline(v);
}

/** Two spaces, one list item per line, a line break at the end. */
export const toText = (value: unknown): string => block(value, '') + '\n';

/** Reads JSON and says where a mistake is, instead of "Unexpected token". */
export function readJson<T>(file: string): T {
  const name = basename(file); let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new StudioError('no-file', `${name} is missing (${file}).`);
    throw e;
  }
  try { return parseJson<T>(text, name); } catch (e) {
    throw new StudioError('bad-json', (e as Error).message, BY_STUDIO.test(name) ? `Get the last good version of ${name} back from git. Only the studio writes this file.` : `Repair ${name} at this place, or get its last good version back from git.`);
  }
}
const BY_STUDIO = /^(script|edit|approved|studio\.keys|words|timing\..*)\.json$/;

export function parseJson<T>(text: string, name: string): T {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) as T; } catch (e) {
    const message = (e as Error).message, at = placeOf(text, message);
    throw new StudioError('bad-json', `${name} is not valid JSON${at ? `, line ${at.line}, column ${at.column}` : ''}: ${message.replace(/ in JSON at position.*$/s, '')}`);
  }
}

function placeOf(text: string, message: string): { line: number; column: number } | null {
  const named = /line (\d+) column (\d+)/.exec(message);
  if (named) return { line: +named[1]!, column: +named[2]! };
  const pos = /position (\d+)/.exec(message);
  const i = pos ? +pos[1]! : /end of JSON/.test(message) ? text.length : -1;
  if (i < 0) return null;
  const before = text.slice(0, i).split('\n');
  return { line: before.length, column: before.at(-1)!.length + 1 };
}

// Where the files of a film are, and the one kind of error that people get to see.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** An error a person can do something about. `fix` is the one command or step that helps. */
export class StudioError extends Error {
  code: string;
  fix?: string;
  constructor(code: string, message: string, fix?: string) {
    super(message);
    this.name = 'StudioError';
    this.code = code;
    this.fix = fix;
  }
}

/** The folder of the tool itself. */
export const STUDIO_DIR = resolve(import.meta.dirname, '..');

/** The repository a command works on: the next folder upwards that has `projects/` or `brand/`. */
export function findRoot(from: string = process.cwd()): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, 'brand', 'brand.json')) || existsSync(join(dir, 'projects')) || existsSync(join(dir, 'brands'))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(from);
    dir = up;
  }
}

/** Keys, the voice and the Python packages of this computer. Never inside a repository. */
export const homeDir = (home: string = process.env.STUDIO_HOME ?? homedir()): string => join(home, '.video-studio');

const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;                                            // the name is also a folder and the first part of every file, and paths on Windows are short

export function filmDir(root: string, film: string): string {
  if (!NAME.test(film)) throw new StudioError('bad-name', `"${film}" is no name for a film. Use small letters, digits and hyphens, at most 60, for example "wissensdatenbank".`);
  return join(root, 'projects', film);
}

export function listFilms(root: string): { id: string; title: string }[] {
  const dir = join(root, 'projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && NAME.test(d.name) && existsSync(join(dir, d.name, 'script.json')))
    .map(d => {
      let title = d.name;
      try { title = JSON.parse(readFileSync(join(dir, d.name, 'script.json'), 'utf8')).title || d.name; } catch { /* a broken file still belongs in the list */ }
      return { id: d.name, title };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Path for an address or for a file in git: always with forward slashes. */
export const toUrlPath = (root: string, file: string): string => relative(root, file).split(sep).join('/');

/** True if `file` lies inside `dir`, also after `..` in the path. On Windows the way to another drive is a whole path of its own. */
export function inside(dir: string, file: string): boolean {
  const r = relative(resolve(dir), resolve(file));
  return r !== '' && !isAbsolute(r) && !r.startsWith('..') && !r.includes(`..${sep}`) && resolve(dir, r) === resolve(file);
}

// The film as the browser gets it: resolved, with the addresses of our own server.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveFilm, type FilmParts } from '../engine/resolve.ts';
import type { Film, Lang } from '../engine/types.ts';
import { StudioError, toUrlPath } from './paths.ts';
import { filesOf } from './print.ts';
import type { Project } from './read.ts';

const encode = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
/** Changes when the file changes, so that no browser shows an old picture. */
const version = (file: string): string => { try { const s = statSync(file); return `${Math.round(s.mtimeMs).toString(36)}${s.size.toString(36)}`; } catch { return '0'; } };

/** Address of a file of the film or the brand kit, as resolveFilm asks for it. */
export const urlOf = (p: Project): FilmParts['urlOf'] => (kind, file) => {
  if (kind === 'brand') return `/kit/${encode(toUrlPath(p.root, file))}?v=${version(file)}`;
  const a = p.assets.find(x => x.file === file), first = join(p.dir, 'assets', filesOf(file, a?.frames)[0]!);
  return `/files/${p.film}/assets/${encode(file).replace(/%25(0\d)d/g, '%$1d')}?v=${version(first)}`;
};

export function filmFor(p: Project, lang: Lang): Film {
  if (!p.script.languages.includes(lang)) throw new StudioError('no-lang', `The film "${p.film}" has no language "${lang}". It has ${p.script.languages.join(', ')}.`);
  return resolveFilm({ film: p.film, script: p.script, edit: p.edit, timing: p.timing[lang] ?? null, brand: p.brand, assets: p.assets, urlOf: urlOf(p) }, lang);
}

/** Scene id -> address of its file. */
export const sceneUrls = (p: Project): Record<string, string> =>
  Object.fromEntries(Object.entries(p.scenes).map(([id, file]) => [id, `/files/${p.film}/scenes/${id}.js?v=${version(file)}`]));

// Hands out files of the films and the brand kit. Only these two places, only for reading.
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { filmDir } from '../project/paths.ts';
import { guarded } from '../project/scene-code.ts';

export const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};
/** Some systems do not care about capitals, and Windows drops a dot at the end of a name and reads what stands behind a colon as a part of the file. */
const HIDDEN = /(^|[\\/])\.|approved\.json$|\.lock$/iu, OTHER_NAME = process.platform === 'win32' ? /[. ]$|:/ : /\0/;

/** Answers `/files/<film>/…` and `/kit/brand/…` or `/kit/brands/…`. Gives back false for every other address. */
export function sendFile(root: string, req: IncomingMessage, res: ServerResponse): boolean {
  const path = (req.url ?? '').split('?')[0]!, m = /^\/(files|kit)\/(.+)$/.exec(path);
  if (!m) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return true; }
  const file = locate(root, m[1]!, m[2]!);
  if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return true; }
  if (/[\\/]scenes[\\/](s\d\d|shared)\.js$/i.test(file)) { sendScene(res, readFileSync(file, 'utf8')); return true; }
  // An SVG can carry scripts. In a picture they do nothing, but opened on its own it would be a page of the studio.
  send(req, res, file, { 'content-security-policy': 'sandbox' });
  return true;
}

/** No browser gets a scene as it stands in the file, see `guarded`. */
export function sendScene(res: ServerResponse, code: string): void {
  res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }).end(guarded(code));
}

function locate(root: string, kind: string, rest: string): string | null {
  try {
    const parts = rest.split('/').map(decodeURIComponent);
    if (kind === 'files') return fileIn(filmDir(root, parts.shift()!), parts);
    const kit = parts.shift();
    return kit === 'brand' || kit === 'brands' ? fileIn(join(root, kit), parts) : null;
  } catch { return null; }
}

/** The file at this place inside of `dir`, or null if it is none, leads out of the folder or is not for others. */
export function fileIn(dir: string, parts: string[]): string | null {
  if (!parts.length || parts.some(p => !p || p === '.' || p === '..' || /[\\/\0]/.test(p) || OTHER_NAME.test(p)) || HIDDEN.test(parts.join('/'))) return null;
  try {
    const file = join(dir, ...parts), base = realpathSync.native(dir) + sep, real = realpathSync.native(file);                 // a link can lead anywhere, on Windows also to another drive
    return statSync(file).isFile() && real.startsWith(base) && !HIDDEN.test(real.slice(base.length)) ? file : null;
  } catch { return null; }
}

/** One file, whole or a part of it. Players ask for parts to jump to a second. */
export function send(req: IncomingMessage, res: ServerResponse, file: string, head: Record<string, string> = {}): void {
  const { size, mtimeMs, ino } = statSync(file), etag = `"${[size, Math.round(mtimeMs * 1000), ino].map(n => n.toString(36)).join('-')}"`;
  const base = { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', etag, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', ...head };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, base).end(); return; }
  const same = req.headers['if-range'] === undefined || req.headers['if-range'] === etag, range = same && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');       // half of an old file and half of a new one is no film
  let from = 0, to = size - 1, status = 200;
  if (range && (range[1] || range[2]) && size) {
    from = range[1] ? +range[1] : Math.max(0, size - +range[2]!); to = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1; status = 206;
    if (from > to || from >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
  }
  res.writeHead(status, { ...base, 'content-length': String(size ? to - from + 1 : 0), ...(status === 206 ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
  if (req.method === 'HEAD' || !size) { res.end(); return; }
  pipeline(createReadStream(file, { start: from, end: to }), res, () => { /* a player that jumps ends the answer in the middle: then the file is closed as well */ });
}

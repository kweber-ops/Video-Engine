// The studio as one web server: its page, the files of the films, everything that can be changed, and Vite behind it for the code of the page.
import { statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { filmDir, inside, listFilms, STUDIO_DIR } from '../project/paths.ts';
import { createApi, noAddress, plain, refuse } from './api.ts';
import type { Refusal, Start } from './contract.ts';
import { fileIn, send, sendScene } from './files.ts';
import { isOurName, isOurPage, isPhotographer, isSame, newToken, passFor, pathOf } from './guard.ts';
import { PHONE_PORT, PORT, portsFrom, takePort } from './hold.ts';
import type { Run } from './jobs.ts';
import { goodScene } from './state.ts';
import { startVite, type Handler } from './vite.ts';
import { watchStudio } from './watch.ts';

/** `url` has no slash at the end. */
export interface Studio { url: string; token: string; close(): Promise<void> }
/** `waits`: called with the address if a studio for this folder is already running. Then this one starts as soon as the other one has ended; without `waits` it is an error. `run` is only another one in tests. */
export interface StartOptions { port?: number; phone?: boolean; home?: string; run?: Run; waits?(url: string): void; signal?: AbortSignal }

const urlOf = (port: number): string => `http://127.0.0.1:${port}`;
/** In the page, before its own code: if a part of that does not come, the page would stay empty for good. */
const AGAIN = `addEventListener('error', e => { if (!(e.target instanceof HTMLScriptElement)) return; const r = document.getElementById('root'); r.style.cssText = 'padding:24px;font:16px/1.5 system-ui'; r.textContent = 'A part of the studio did not load. This page tries again by itself.'; setTimeout(() => location.reload(), 1500); }, true);`;

export async function startStudio(root: string, o: StartOptions = {}): Promise<Studio> {
  const home = o.home ?? process.env.STUDIO_HOME ?? homedir(), phone = !!o.phone, token = newToken(phone ? 12 : 29);           // the one for the phone may have to be typed
  const api = createApi(root, { home, phone, token, ...(o.run ? { run: o.run } : {}) }), { waits, signal } = o; let port = 0;

  const guard: Handler = async (req, res) => {
    const path = pathOf(req.url), no = (r: Refusal): true => { refuse(req, res, r); return true; };
    if (!path) return no(asRefusal(noAddress()));
    if (!isOurName(req, phone)) return no({ code: 'foreign', text: 'The studio does not answer under this name.', fix: 'Open it with the address that it has printed when it started.' });
    if (isPhotographer(req)) return no({ code: 'foreign', text: 'The studio itself is not photographed. What is clicked and typed here counts as done by the person.', fix: 'Photograph the page of the product instead.' });
    const page = /^\/page\/([^/]+)\/([^/]+)\//.exec(path), ofPage = !!page && isSame(page[2], passFor(token, `page ${page[1]}`));      // see sendPage
    if (!ofPage && !isOurPage(req, path)) return no({ code: 'foreign', text: 'Another web page has asked for this. The studio only answers its own page.', fix: 'Open the studio with the address that it has printed when it started.' });
    if (phone && !ofPage && !letIn(req, res, path)) return no({ code: 'phone', text: 'This address is not complete.', fix: 'Scan the picture again that the studio has drawn, or type the whole address with everything behind the question mark.' });
    if (path.startsWith('/api/')) { await api.answer(req, res, path); return true; }
    if (req.method !== 'GET' && req.method !== 'HEAD') return no({ code: 'method', text: 'This address can only be read.' });
    if (path === '/') { sendStart(req, res); return true; }
    if (page || path.startsWith('/page/')) { sendPage(req, res, path); return true; }
    if (path.startsWith('/files/') || path.startsWith('/kit/')) {
      const [, film, id] = /^\/files\/([^/]+)\/scenes\/(s\d\d|shared)\.js$/i.exec(decodeURIComponent(path)) ?? []; if (!film || !id) return false;            // there are more ways to write the same address
      const code = await goodScene(root, film, id.toLowerCase(), home).catch(() => undefined); if (code === undefined) return no(asRefusal(noAddress()));
      sendScene(res, code); return true;
    }
    return forVite(path) ? false : no(asRefusal(noAddress()));
  };

  /** A phone shows the token once, in the address that it was given. After that a cookie lets it in, and a cookie alone can only read. */
  function letIn(req: IncomingMessage, res: ServerResponse, path: string): boolean {
    const name = `studio-${port}`, pass = passFor(token, 'phone');
    if ((req.headers.cookie ?? '').split(';').some(c => { const [n, v] = c.trim().split('='); return n === name && isSame(v, pass); })) return true;
    if (path !== '/' || !isSame(new URLSearchParams(req.url!.split('?')[1]).get('k'), token)) return false;
    res.setHeader('set-cookie', `${name}=${pass}; Path=/; HttpOnly; SameSite=Strict`); return true;
  }

  /** The studio page. Written out here, because Vite would add its live-reload client to a file. */
  function sendStart(req: IncomingMessage, res: ServerResponse): void {
    const films = listFilms(root), wanted = new URLSearchParams(req.url!.split('?')[1]).get('film'), film = films.find(f => f.id === wanted) ?? lastChanged(root, films), nonce = newToken(24);
    const start = JSON.stringify({ token, film: film?.id ?? '', phone } satisfies Start).replaceAll('<', '\\u003c');
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
      // The two names at the end are VS Code, which shows the page in a tab.
      'content-security-policy': `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' vscode-webview: vscode-file:`,
    }).end(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${plain([film?.title, basename(root), 'studio'].filter(Boolean).join(', '))}</title>
<link rel="icon" href="data:,">
<style>html,body{margin:0;background:#0a1020;color:#e9eefb}</style>
<div id="root"></div>
<script nonce="${nonce}">${AGAIN} window.studio = ${start};${phone ? " { const u = new URL(location.href); u.searchParams.delete('k'); history.replaceState(null, '', u); }" : ''}</script>
<script type="module" src="/ui/main.tsx"></script>
</html>
`);
  }

  /** The built product page, shown in a frame. Its scripts come from anywhere, so the browser treats it as a page from nowhere: it cannot ask the studio for anything.
   *  Its own files then count as foreign, too, and come without a cookie. So a key in the address lets them in, and it opens nothing but this one folder. */
  function sendPage(req: IncomingMessage, res: ServerResponse, path: string): void {
    const [, film = '', key, ...rest] = path.slice(1).split('/').map(decodeURIComponent), right = `/page/${film}/${passFor(token, `page ${film}`)}/`, query = /\?.*$/.exec(req.url!)?.[0] ?? '', go = (to: string): void => { res.writeHead(302, { location: to + query, 'cache-control': 'no-store' }).end(); };
    let file: string | null = null; const dir = ((): string => { try { return join(filmDir(root, film), 'site', 'dist'); } catch { return ''; } })(), there = !!dir && !!fileIn(dir, ['index.html']);
    if (there && !rest.length && !key) { go(right); return; }
    if (there && path.startsWith(right)) {
      const parts = rest.at(-1) === '' ? [...rest.slice(0, -1), 'index.html'] : rest; file = fileIn(dir, parts);
      if (!file && fileIn(dir, [...parts, 'index.html'])) { go(`${path}/`); return; }
    }
    if (!file) { refuse(req, res, there ? asRefusal(noAddress()) : { code: 'no-address', text: 'The product page of this film is not built yet.', fix: 'Build it in the studio, under Product page.' }); return; }
    const type = PAGE_TYPES[extname(file).toLowerCase()];
    send(req, res, file, { ...(type ? { 'content-type': type } : {}), 'content-security-policy': 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'referrer-policy': 'no-referrer' });
  }

  const ports = portsFrom(phone ? PHONE_PORT : PORT, o.port), host = phone ? '0.0.0.0' : '127.0.0.1';
  const web = await startVite(root, { ui: true, first: [guard], listen: http => takePort(http, { ports, host, root, ...(waits ? { waits: p => waits(urlOf(p)) } : {}), ...(signal ? { signal } : {}) }) }).catch(async e => { await api.close(); throw e; });
  port = web.port; const watcher = watchStudio(root, { home, changed: api.changed, open: api.open });
  return { url: web.url, token, async close() { await Promise.all([api.close(), watcher.close(), web.close()]); } };
}

const asRefusal = ({ code, message: text, fix }: ReturnType<typeof noAddress>): Refusal => ({ code, text, ...(fix ? { fix } : {}) });

/** Vite would hand out every file of the tool, and with "?raw" also as text. The page needs only these. */
const forVite = (path: string): boolean =>
  /^\/(ui|render|engine|node_modules)\/.|^\/checks\/places(\.ts)?$|^\/places\.json$|^\/@vite\/client$|^\/@id\/__x00__[\w:@.-]+$/.test(path) || (path.startsWith('/@fs/') && PACKAGES.some(dir => inside(dir, fromVite(path))));
const PACKAGES = [join(STUDIO_DIR, 'node_modules'), resolve(STUDIO_DIR, '..', 'node_modules')];
/** /@fs/C:/x on Windows, /@fs/home/x everywhere else. */
const fromVite = (path: string): string => { const p = decodeURIComponent(path.slice('/@fs/'.length)); return process.platform === 'win32' ? p : `/${p}`; };

const PAGE_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json', '.map': 'application/json; charset=utf-8',
};

function lastChanged(root: string, films: ReturnType<typeof listFilms>): { id: string; title: string } | undefined {
  const at = (id: string): number => Math.max(...['script.json', 'edit.json', 'events.jsonl'].map(f => statSync(join(root, 'projects', id, f), { throwIfNoEntry: false })?.mtimeMs ?? 0));
  return films.map(f => [at(f.id), f] as const).sort((a, b) => b[0] - a[0])[0]?.[1];
}

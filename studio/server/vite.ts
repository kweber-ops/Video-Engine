// One web server for the studio page and for the invisible browser that takes the pictures.
import { createServer as createHttp, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { STUDIO_DIR, StudioError } from '../project/paths.ts';
import { sendFile } from './files.ts';
import { isOurName } from './guard.ts';

/** Answers a request, or gives back false so that the next one is asked. */
export type Handler = (req: IncomingMessage, res: ServerResponse) => boolean | Promise<boolean>;
export interface Web { url: string; port: number; http: Server; vite: ViteDevServer; close(): Promise<void> }

/** `port: 0` takes any free port. `ui: true` also prepares React for the studio page. `listen` looks for a port itself: everything is ready by then. */
export async function startVite(root: string, o: { port?: number; host?: string; ui?: boolean; first?: Handler[]; listen?(http: Server): Promise<void> } = {}): Promise<Web> {
  // Vite cuts an address at these two signs. Without this line every picture would only fail after a time limit.
  if (/[#?]/.test(STUDIO_DIR)) throw new StudioError('folder-name', `The studio cannot work in a folder with "#" or "?" in its name: ${STUDIO_DIR}`, 'Rename the folder.');
  // Vite empties its cache when it finds the files of another mode there, and a studio that is running would lose the code of its page. So each mode has a folder of its own.
  const vite = await createServer({
    configFile: false, envDir: false, root: STUDIO_DIR, cacheDir: join(STUDIO_DIR, 'node_modules', '.vite', process.env.NODE_ENV || 'development'), logLevel: 'error', clearScreen: false, appType: 'custom',
    publicDir: false, oxc: { jsx: { runtime: 'automatic', development: false } },                   // said here, because with NODE_ENV=production React has no other one
    server: { middlewareMode: true, hmr: false, ws: false, watch: null, ...(o.ui ? { cors: false } : {}), fs: { strict: true, allow: [STUDIO_DIR, resolve(STUDIO_DIR, '..', 'node_modules')] } },
    optimizeDeps: o.ui ? { include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'], noDiscovery: true } : { noDiscovery: true, include: [] },
  });
  const http = createHttp((req, res) => {
    void (async () => {
      if (!o.ui && !isOurName(req, false)) { res.writeHead(403, { 'content-type': 'text/plain' }).end('Not allowed'); return; }          // the studio page has its own guard, because a phone may use the number of this computer there
      for (const h of o.first ?? []) if (await h(req, res)) return;
      if (sendFile(root, req, res)) return;
      const path = (req.url ?? '/').split('?')[0]!, page = PAGES[path];
      if (path === '/@vite/client') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }).end(CLIENT); return; }
      if (page) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': OWN_FILES }).end(page); return; }
      vite.middlewares(req, res, () => { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); });
    })().catch(e => { if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end(String((e as Error).message)); });
  });
  const listen = o.listen ?? (() => new Promise<void>((ok, bad) => { http.once('error', bad); http.listen(o.port ?? 0, o.host ?? '127.0.0.1', () => { http.off('error', bad); ok(); }); }));
  try { await listen(http); } catch (e) { await vite.close(); throw e; }
  const { port } = http.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, port, http, vite, async close() { http.closeAllConnections(); await Promise.all([new Promise(r => http.close(r)), vite.close()]); } };
}

/** The pages of the invisible browser ask no other server and build no code out of a text, no matter what a scene tries. */
export const OWN_FILES = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:";
/** The page the invisible browser opens. Written out here, because Vite would add its live-reload client to a file. */
const PAGES: Record<string, string | undefined> = {
  '/render/stage.html': '<!doctype html><html lang="en"><meta charset="utf-8"><title>Stage</title><style>html,body{margin:0;background:#000}canvas{display:block}</style><canvas></canvas><script type="module" src="/render/stage.ts"></script></html>',
};

/** Stands in for Vite's live-reload client. It opens no connection; it only puts styles into the page. */
const CLIENT = `
const styles = new Map();
export const injectQuery = url => url;
export const updateStyle = (id, css) => { let s = styles.get(id); if (!s) { s = document.createElement('style'); styles.set(id, s); document.head.append(s); } s.textContent = css; };
export const removeStyle = id => { styles.get(id)?.remove(); styles.delete(id); };
export const createHotContext = () => ({ data: {}, accept() {}, acceptExports() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {} });
`;

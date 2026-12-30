// One studio per folder. A second start does not end: it waits and takes over when the first one stops.
// VS Code needs this: right after somebody trusts a folder, it ends the terminal of the task and starts it again, and the new program can still meet the old one.
import { realpathSync } from 'node:fs';
import { get, type Server } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { StudioError } from '../project/paths.ts';

/** The folder under its real name, so that a link or another spelling is still the same one. */
export const realRoot = (root: string): string => realpathSync.native(root);

export const PORT = 4400, PHONE_PORT = 4410;
/** The ports that a studio tries one after the other. `only` is the one that somebody has named. */
export const portsFrom = (first: number, only?: number): number[] => (only !== undefined ? [only] : Array.from({ length: 10 }, (_, i) => first + i));

/** The port of the studio of this folder, if one is running. */
export async function studioAt(root: string, only?: number): Promise<number | undefined> {
  const mine = realRoot(root), ports = portsFrom(PORT, only), found = await Promise.all(ports.map(whoIsThere));
  return ports.find((_, i) => found[i] === mine);
}

export interface Hold { ports: number[]; host: string; root: string; waits?(port: number): void; signal?: AbortSignal }

/** Listens on the first of these ports that is free. If a studio of the same folder has one of them, `waits` is called once, and this one goes on as soon as the other one has ended. */
export async function takePort(http: Server, o: Hold): Promise<void> {
  const root = realRoot(o.root), silent = new Map<number, number>(), found = await Promise.all(o.ports.map(whoIsThere)); let told = false;
  // The studio of this folder need not have the first port: another program can have been there when it was started, and be gone by now.
  const ports = [...o.ports.filter((_, i) => found[i] === root), ...o.ports.filter((_, i) => found[i] !== root)];
  for (let i = 0; i < ports.length;) {
    const port = ports[i]!, there = await whoIsThere(port);
    if (o.signal?.aborted) throw new StudioError('stopped', 'Stopped.');
    if (there === undefined && await listens(http, port, o.host)) return;
    if (there === root) {
      if (!o.waits) throw new StudioError('running', `The studio for this folder is already running: http://localhost:${port}/`);
      if (!told) { told = true; o.waits(port); }
      silent.clear();
    } else {
      // A studio that is just starting or ending may not answer yet, so a silent program is asked more than once.
      const asked = (silent.get(port) ?? 0) + 1; silent.set(port, asked);
      if (typeof there === 'string' || asked >= 4) { i++; continue; }
    }
    await sleep(200, undefined, { signal: o.signal }).catch(() => {});
  }
  const [first] = o.ports, one = o.ports.length === 1;
  throw new StudioError('port-taken', one ? `Port ${first} is used by another program.` : `The ports ${first} to ${o.ports.at(-1)} are all used by other programs.`, one ? `Choose another one: --port ${first! + 1}` : 'Close one of these programs, or choose a port with --port');
}

const listens = (http: Server, port: number, host: string): Promise<boolean> => new Promise((ok, bad) => {
  const no = (e: NodeJS.ErrnoException): void => { http.off('listening', yes); if (e.code === 'EADDRINUSE' || e.code === 'EACCES') ok(false); else bad(e); }, yes = (): void => { http.off('error', no); ok(true); };
  http.once('error', no).once('listening', yes).listen(port, host);
});

/** The folder of the studio on this port, '' if another program answers, null if one is there and says nothing, undefined if there is nobody.
 *  This is asked before the port is taken: Windows and macOS give out 127.0.0.1 although another program has the port on all addresses. And `localhost` is also ::1, where a browser asks first. Whoever is there would be shown in our place. */
async function whoIsThere(port: number): Promise<string | null | undefined> {
  if (!port) return undefined;                                                       // any free port, and nobody can be asked there
  const [here, second] = await Promise.all([ask(port, '127.0.0.1'), ask(port, '::1')]);
  return here === undefined && second !== undefined ? '' : here;
}
const ask = (port: number, host: string): Promise<string | null | undefined> => new Promise(ok => {
  let nobody: null | undefined;
  const r = get({ host, port, path: '/api/here', headers: { host: `localhost:${port}` }, timeout: 1000, agent: false }, res => {
    let text = ''; res.setEncoding('utf8').on('error', () => ok(null)).on('data', (s: string) => { text += s; if (text.length > 10_000) { r.destroy(); ok(''); } });
    res.on('end', () => { try { const { root } = JSON.parse(text) as { root?: unknown }; ok(typeof root === 'string' ? root : ''); } catch { ok(''); } });
  }).on('socket', s => { s.once('connect', () => { nobody = null; }); }).on('error', () => ok(nobody)).on('timeout', () => { r.destroy(); ok(nobody); });
});

// What `studio open` and `studio phone` do: start the studio, say where it is, stay until somebody ends it.
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { whoFromEnv } from '../commands/who.ts';
import { listFilms, StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { startStudio, type Studio } from './app.ts';
import { qrText } from './qr.ts';

/** A task of VS Code reads `studio: starting`, `studio: ready <address>` and `studio error: <text>`, so each of them is one line with exactly these words. Ends when `signal` says so or somebody presses Ctrl+C. `platform` is only another one in tests. */
export async function openStudio(root: string, o: { film?: string; port?: number; phone?: boolean; say(line: string): void; signal?: AbortSignal; platform?: NodeJS.Platform }): Promise<void> {
  const { platform = process.platform } = o, stop = new AbortController(), signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal, phone = !!o.phone; let studio: Studio | undefined;
  // Whoever ends the program does not want to wait. What hangs is left behind after this time.
  const end = (): void => { stop.abort(); setTimeout(() => process.exit(0), 900).unref(); }, SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  for (const s of SIGNALS) process.on(s, end);
  try {
    o.say('studio: starting');
    if (o.film !== undefined && !listFilms(root).some(f => f.id === o.film)) readProject(root, o.film);        // this fails and says why. A film with a broken file can be opened, and the page names the file
    const query = o.film ? `film=${o.film}` : '', here = (url: string): string => `http://localhost:${new URL(url).port}/${query && `?${query}`}`, ready = (url: string): void => o.say(`studio: ready ${url}`);
    const hosts = phone ? phoneAddresses(networkInterfaces()) : []; if (phone && !hosts.length) throw new StudioError('no-network', 'This computer is in no network, so no phone can reach it.', 'Connect it to the same Wi-Fi as the phone, then start again.');
    // Also while it waits for another one: whoever types the command wants to see the page, no matter who has started the studio.
    let told = ''; const show = (url: string): void => { told = here(url); ready(told); if (wantsBrowser(process.env, !!process.stdin.isTTY && !!process.stderr.isTTY, platform)) showBrowser(told); };
    // The question comes up at the moment of the start. Whoever says no there is never asked again.
    if (phone && platform === 'win32') o.say('Windows may ask now whether "Node.js JavaScript Runtime" may use the network. Allow it for private networks, otherwise no phone can reach the studio.');
    studio = await startStudio(root, { phone, signal, ...(o.port !== undefined ? { port: o.port } : {}), ...(phone ? {} : { waits: show }) });
    if (phone) sayPhone(o.say, hosts.map(h => `http://${h}:${new URL(studio!.url).port}/?k=${studio!.token}${query && `&${query}`}`), ready);
    else if (here(studio.url) !== told) show(studio.url);                             // after waiting, another program can have been faster at the old port
    if (!signal.aborted) await new Promise(done => signal.addEventListener('abort', done, { once: true }));
  } catch (e) {
    if (signal.aborted) return;
    const { message, fix } = e as StudioError; o.say(`studio error: ${[message, fix].filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' ')}`); throw e;
  } finally { await studio?.close(); for (const s of SIGNALS) process.off(s, end); }
}

function sayPhone(say: (line: string) => void, [first, ...others]: string[], ready: (url: string) => void): void {
  ready(first!); if (process.stderr.isTTY) say(`\n${qrText(first!)}\n`);
  say('Open this address on a phone in the same Wi-Fi. There you can watch, write notes and approve, nothing else.');
  say(`If it does not open, ${others.length ? `try ${others.join(' or ')}. A` : 'a'} firewall on this computer can be in the way.`);
  say('The way to the phone is not encrypted: somebody in the same network could read along, also the PIN. So approve on the phone only in a network that you trust.');
}

type Nets = ReturnType<typeof networkInterfaces>;
/** Networks that only exist inside of this computer or lead away from the room: Docker, virtual machines, WSL, VPN. */
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vmenet|vbox|bridge|utun|tun|tap|wg|ppp|tailscale|zt|ham|awdl|llw)|vEthernet|VirtualBox|VMware|WSL|Hyper-V|VPN|TAP-|WireGuard|Tailscale|ZeroTier/i;
const HOME = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];

/** The addresses under which a phone can reach this computer, the most likely one first. Virtual ones only if there is nothing else. */
export function phoneAddresses(nets: Nets): string[] {
  const all = Object.entries(nets).flatMap(([name, list]) => (list ?? []).filter(x => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.')).map(x => ({ address: x.address, virtual: VIRTUAL.test(name) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(x.address) })));
  const real = all.filter(x => !x.virtual), rank = (a: string): number => { const i = HOME.findIndex(h => h.test(a)); return i < 0 ? HOME.length : i; };
  return (real.length ? real : all).map(x => x.address).sort((a, b) => rank(a) - rank(b));
}

/** Only for a person who has typed the command in a normal terminal. VS Code shows the page itself, an assistant only passes the address on, and without a screen there is nothing to open. */
export const wantsBrowser = (env: NodeJS.ProcessEnv, terminal: boolean, platform: NodeJS.Platform): boolean =>
  terminal && env.TERM_PROGRAM !== 'vscode' && whoFromEnv(env) === 'you' && !env.CI && !env.SSH_CONNECTION && (platform !== 'linux' || !!(env.DISPLAY || env.WAYLAND_DISPLAY));

/** Without `windowsHide`: these programs have no window of their own, and with it Windows could hide the browser. */
function showBrowser(url: string): void {
  const [program, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  spawn(program!, args, { stdio: 'ignore', detached: true, env: process.env }).on('error', () => { /* the address stands in the terminal */ }).unref();
}

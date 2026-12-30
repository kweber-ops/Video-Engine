// The server of the studio page: who gets an answer, what the page learns and when, and that nothing stays when it ends.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import { createConnection, type AddressInfo, type ListenOptions } from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Result } from '../commands/types.ts';
import type { Asset, Edit, Script } from '../engine/types.ts';
import { states } from '../project/approve.ts';
import { addEvent, readEvents } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import { print, printFile, sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { guarded } from '../project/scene-code.ts';
import { applyOps } from '../project/store.ts';
import { openBrowser } from '../render/browser.ts';
import { startStudio, type Studio } from '../server/app.ts';
import type { Job, Live, MixInfo, Posts, Refusal, StudioState } from '../server/contract.ts';
import { PHOTOGRAPHER } from '../server/guard.ts';
import { realRoot, studioAt, takePort } from '../server/hold.ts';
import type { Run } from '../server/jobs.ts';
import { openStudio, phoneAddresses, wantsBrowser } from '../server/open.ts';
import { qr } from '../server/qr.ts';
import { stateOf } from '../server/state.ts';
import { startVite } from '../server/vite.ts';
import { watchStudio } from '../server/watch.ts';
import { tool } from '../setup/tools.ts';
import { change, makeRoot, readFile, screen, type TestRoot } from './helpers.ts';

const PIN = '246810', WRONG = '135791', WIN = process.platform === 'win32';

// ---- asking

interface Answer { status: number; head: IncomingHttpHeaders; body: Buffer; json<T = { error: Refusal; state?: StudioState }>(): T }
/** A plain request. fetch() would tidy up the address and refuse the headers that matter here. */
const ask = (url: string, path: string, o: { method?: string; head?: Record<string, string>; body?: unknown } = {}): Promise<Answer> => new Promise((ok, bad) => {
  const { hostname, port } = new URL(url), body = o.body === undefined ? undefined : Buffer.from(typeof o.body === 'string' ? o.body : JSON.stringify(o.body));
  request({ host: hostname, port, path, agent: false, method: o.method ?? (body ? 'POST' : 'GET'), headers: { ...(body ? { 'content-type': 'application/json', 'content-length': body.length } : {}), ...o.head } }, res => {
    const parts: Buffer[] = [];
    res.on('data', (b: Buffer) => parts.push(b)).on('error', bad).on('end', () => { const all = Buffer.concat(parts); ok({ status: res.statusCode!, head: res.headers, body: all, json: () => JSON.parse(all.toString()) }); });
  }).on('error', bad).end(body);
});
/** Exactly these signs, also those that no client would send. */
const raw = (url: string, text: string): Promise<string> => new Promise((ok, bad) => { let all = ''; const c = createConnection({ port: +new URL(url).port, host: '127.0.0.1' }, () => { c.write(text); }); c.setEncoding('utf8').on('data', d => { all += d; }).on('end', () => { c.destroy(); ok(all); }).on('error', bad); });
/** As the page does it: with the token and from the right address. */
const post = <K extends keyof Posts>(s: Studio, path: K, body: Posts[K]['body'], head: Record<string, string> = {}): Promise<Answer> => ask(s.url, path, { body, head: { 'x-studio-token': s.token, origin: s.url, ...head } });
const done = async <K extends keyof Posts>(s: Studio, path: K, body: Posts[K]['body']): Promise<Posts[K]['answer']> => { const a = await post(s, path, body); assert.equal(a.status, 200, a.body.toString().slice(0, 500)); return a.json(); };
const stateNow = async (s: Studio, film = 'mini'): Promise<StudioState> => { const a = await ask(s.url, `/api/state?film=${film}`); assert.equal(a.status, 200, a.body.toString().slice(0, 500)); return a.json<StudioState>(); };

/** Waits as long as a busy computer needs, and says what did not happen. */
async function until<T>(find: () => T, what: string, ms = 30_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await sleep(15)) { const x = find(); if (x) return x; if (Date.now() > end) assert.fail(`${what}: did not happen within ${ms / 1000} s`); }
}

/** An open page: everything it has got so far. */
async function open(s: Pick<Studio, 'url'>, film = 'mini', head: Record<string, string> = {}) {
  const got = { states: [] as StudioState[], jobs: [] as Job[], open: true, close: () => { req.destroy(); } }, { hostname, port } = new URL(s.url); let rest = '';
  const req = request({ host: hostname, port, path: `/api/live?film=${film}`, headers: head, agent: false });
  const res = await new Promise<IncomingMessage>((ok, bad) => { req.on('response', ok).on('error', bad).end(); });
  assert.equal(res.statusCode, 200); assert.match(res.headers['content-type']!, /^text\/event-stream/);
  res.setEncoding('utf8').on('error', () => {}).on('close', () => { got.open = false; }).on('data', (part: string) => {
    const list = (rest + part).split('\n\n'); rest = list.pop()!;
    for (const text of list) {
      const field = (name: string) => text.split('\n').find(l => l.startsWith(`${name}: `))?.slice(name.length + 2), name = field('event') as keyof Live | undefined;
      if (name === 'state') got.states.push(JSON.parse(field('data')!) as StudioState); else if (name === 'job') got.jobs.push(JSON.parse(field('data')!) as Job);
    }
  });
  req.on('error', () => {});
  await until(() => got.states[0], 'the first state');
  return got;
}
const last = (page: { states: StudioState[] }): StudioState => page.states.at(-1)!;

const refused = (port: number, host = '127.0.0.1'): Promise<boolean> => new Promise(ok => { const c = createConnection({ port, host }, () => { c.destroy(); ok(false); }); c.setTimeout(3000, () => { c.destroy(); ok(true); }); c.on('error', () => ok(true)); });
const freePort = async (): Promise<number> => { const s = createServer().listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r)); const { port } = s.address() as AddressInfo; await new Promise(r => s.close(r)); return port; };
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

// ---- the film

const file = (t: TestRoot, ...names: string[]): string => join(t.dir, ...names);
const put = (t: TestRoot, name: string, content: string | Buffer): void => { mkdirSync(join(file(t, name), '..'), { recursive: true }); writeFileSync(file(t, name), content); };
const music = (to: number) => ({ do: 'set' as const, at: 'volume/music', to });
const lines = (t: TestRoot, name = ''): string[] => readEvents(t.root, 'mini').filter(e => e.do.startsWith('file ') && e.do.includes(name)).map(e => e.text);

/** A draft as the export leaves it, but with any content. */
async function draft(t: TestRoot, mp4: Buffer | string, item = 'de.tall'): Promise<{ print: string; mp4: string }> {
  const [lang, format] = item.split('.') as [string, 'tall' | 'wide'], base = file(t, 'out', `mini-${format}-${lang}-draft`);
  mkdirSync(file(t, 'out'), { recursive: true }); if (typeof mp4 === 'string') cpSync(mp4, `${base}.mp4`); else writeFileSync(`${base}.mp4`, mp4);
  const of = await printFile(`${base}.mp4`), made = await sourcePrint(readProject(t.root, 'mini'), lang, format);
  writeFileSync(`${base}.json`, JSON.stringify({ file: `out/mini-${format}-${lang}-draft.mp4`, print: of, made, format, lang, frames: 180, seconds: 6, lufs: -14, peak: -1.5, ahead: [], at: new Date().toISOString() }));
  return { print: of, mp4: `${base}.mp4` };
}
const greens = [{ n: 1, id: 'start', name: 'Start', state: 'ok', found: 'fine', items: [] }];

/** Stands in for the commands. It starts a real program and works until the test ends it or somebody stops it. */
interface Call { name: string; input: unknown; who: string; pid: number; say(line: string): void; end(r?: Partial<Result>): void }
const calls: Call[] = [];
const slow: Run = (name, input, ctx) => new Promise(ok => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }), end = (r: Partial<Result> = {}): void => { child.once('close', () => ok({ ok: true, text: 'Finished.\n\nNext: go on', ...r })); child.kill('SIGKILL'); };
  ctx.signal?.addEventListener('abort', () => end({ ok: false, text: 'Stopped.\nFix: Start it again', data: { code: 'stopped', text: 'Stopped.', fix: 'Start it again' } }));
  calls.push({ name, input, who: ctx.who, pid: child.pid!, say: ctx.say, end });
});

// ---- one studio for most tests

describe('server', () => {
  let t: TestRoot, s: Studio;
  before(async () => { t = await makeRoot(); s = await startStudio(t.root, { home: t.home, port: 0, run: slow }); });
  after(async () => { await s?.close(); await t.done(); });

  it('the page tells its script what it needs, and no text breaks out of it', async () => {
    const a = await ask(s.url, '/?film=mini'), html = a.body.toString(), start = /window\.studio\s*=\s*(\{.*?\})/.exec(html);
    assert.equal(a.status, 200); assert.match(a.head['content-type']!, /^text\/html/); assert.match(html, /<div id="root"><\/div>/); assert.ok(html.includes(`<title>Mini, ${basename(t.root)}, studio</title>`), 'two studios can be told apart'); assert.match(html, /<script type="module" src="\/ui\/main\.tsx"><\/script>/); assert.match(html, /<link rel="icon" href="data:/);
    assert.deepEqual(JSON.parse(start![1]!), { token: s.token, film: 'mini', phone: false }); assert.equal(a.head['cache-control'], 'no-store');
    const plan = readFile(file(t, 'script.json'));
    change<Script>(file(t, 'script.json'), x => { x.title = '</title><script>alert(1)</script>"&'; });
    try {
      const wild = (await ask(s.url, '/')).body.toString();
      assert.equal(wild.match(/<script/g)?.length, 2); assert.match(wild, /<title>&lt;\/title&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;(&quot;|")&amp;/); assert.match(wild, /"film":"mini"/, 'without a name it is the film that was changed last');
    } finally { writeFileSync(file(t, 'script.json'), plan); }
    for (const film of ['nobody', '..%2f..', '%3C/script%3E']) assert.match((await ask(s.url, `/?film=${film}`)).body.toString(), /"film":"mini"/, film);
  });

  it('the page loads itself again if a part of it did not come', async () => {
    const browser = await openBrowser();
    try {
      const page = await browser.newPage(); let asked = 0; await page.route('**/ui/main.tsx', r => (asked++ ? r.continue() : r.fulfill({ status: 504, body: '' })));   // what the server answers while it prepares a package again
      await page.goto(s.url); await page.getByText('tries again by itself').waitFor(); await page.waitForSelector('main.app'); assert.equal(asked, 2);
    } finally { await browser.close(); }
  });

  it('foreign pages cannot write', async () => {
    const { host } = new URL(s.url), mine = { 'x-studio-token': s.token, origin: s.url }, body = { film: 'mini', ops: [music(0.11)], base: {} }, old = readFile(file(t, 'edit.json')), log = readFile(file(t, 'events.jsonl'));
    for (const [what, head] of Object.entries<Record<string, string>>({
      'no token': { origin: s.url }, 'a wrong token': { ...mine, 'x-studio-token': s.token.replace(/.$/, x => (x === 'a' ? 'b' : 'a')) }, 'a short token': { ...mine, 'x-studio-token': 'a' },
      'another page': { ...mine, origin: 'https://example.org' }, 'another program on this computer': { ...mine, origin: 'http://127.0.0.1:3000' }, 'a page without an address': { ...mine, origin: 'null' },
      'another name for this computer': { ...mine, host: `example.org:${s.url.split(':')[2]}`, origin: `http://example.org:${s.url.split(':')[2]}` },
      'a request that comes from elsewhere': { ...mine, 'sec-fetch-site': 'cross-site' }, 'a neighbour': { ...mine, 'sec-fetch-site': 'same-site' },
    })) assert.equal((await ask(s.url, '/api/op', { body, head })).status, 403, what);
    for (const no of ['1.1\r\nHost: ', '1.0']) assert.match(await raw(s.url, `POST /api/op HTTP/${no}\r\nx-studio-token: ${s.token}\r\ncontent-length: ${JSON.stringify(body).length}\r\nconnection: close\r\n\r\n${JSON.stringify(body)}`), /^HTTP\/1\.1 403 /, 'a request without a name');
    assert.equal(readFile(file(t, 'edit.json')), old); assert.equal(readFile(file(t, 'events.jsonl')), log);
    // Reading: nothing for a foreign page either, not even a picture or a sign that this server is here. A link to the studio works.
    for (const path of ['/api/here', '/api/state?film=mini', '/files/mini/assets/screen.png', '/engine/player.ts']) {
      assert.equal((await ask(s.url, path)).status, 200, path); assert.equal((await ask(s.url, path, { head: { 'sec-fetch-site': 'same-origin' } })).status, 200, path);
      const foreign = await ask(s.url, path, { head: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } }); assert.equal(foreign.status, 403, path); assert.equal(foreign.head['access-control-allow-origin'], undefined);
      assert.equal((await ask(s.url, path, { head: { host: 'rebound.example.org' } })).status, 403, path);
    }
    assert.equal((await ask(s.url, '/', { head: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 200); assert.equal((await ask(s.url, '/', { head: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' } })).status, 403);
    assert.equal((await ask(s.url, '/', { head: { host: host.replace('127.0.0.1', 'localhost') } })).status, 200);
    const page = (await ask(s.url, '/')).head['content-security-policy'] as string;
    assert.match(page, /default-src 'self'/); assert.match(page, /frame-ancestors [^;]*vscode-webview:/, 'a tab of VS Code may show it, another web page may not');
  });

  it('the browser that takes the photos does not get in, also not where a page has sent it', async () => {
    for (const path of ['/', '/api/state?film=mini', '/page/mini/']) { const no = await ask(s.url, path, { head: { 'user-agent': `Mozilla/5.0 HeadlessChrome/150 ${PHOTOGRAPHER}` } }); assert.equal(no.status, 403, path); assert.match(no.json().error.text, /not photographed/); }
    assert.equal((await ask(s.url, '/', { head: { 'user-agent': 'Mozilla/5.0 HeadlessChrome/150' } })).status, 200);
  });

  it('the server for the invisible browser answers only under its own names', async () => {
    // Another web page can give this computer a name of its own and would then read the whole film.
    const plain = await startVite(t.root), own = await startVite(t.root, { first: [(req, res) => req.url === '/own' && !!res.end('own')] });
    try {
      for (const w of [plain, own]) for (const [name, status] of [['127.0.0.1', 200], ['localhost', 200], ['evil.example', 403], ['192.168.1.20', 403], ['localhost.evil.example', 403]] as const) for (const path of ['/render/stage.html', '/engine/player.ts', '/kit/brand/brand.json', '/files/mini/script.json', ...(w === own ? ['/own'] : [])]) {
        const a = await ask(w.url, path, { head: { host: `${name}:${w.port}` } }); assert.equal(a.status, status, `${name} ${path}`); if (status === 403) assert.equal(a.body.toString(), 'Not allowed');
      }
    } finally { await plain.close(); await own.close(); }
  });

  it('a request that is no request gets a plain answer', async () => {
    const mine = { 'x-studio-token': s.token, origin: s.url }, bad = async (path: string, body: unknown, status: number) => { const a = await ask(s.url, path, { body, head: mine }); assert.equal(a.status, status, `${path} ${JSON.stringify(body)?.slice(0, 80)}: ${a.body.toString().slice(0, 200)}`); const { code, text } = a.json().error; assert.ok(code && text.length > 10 && !/\n\s+at /.test(text), text); };
    for (const body of ['{', '[]', 'null', '"x"', '{}', '{"film":5}']) await bad('/api/op', body, 400);
    await bad('/api/op', { film: 'mini', ops: 'x' }, 400); await bad('/api/op', { film: '../x', ops: [] }, 404); await bad('/api/op', { film: 'nobody', ops: [music(1)], base: {} }, 404); await bad('/api/op', { film: 'mini', ops: [music(9)], base: {} }, 422); for (const x of [null, 5, {}, { do: 'set', at: '__proto__/x', to: 1 }]) await bad('/api/op', { film: 'mini', ops: [x], base: {} }, 422);
    await bad('/api/op', { film: 'mini', ops: [], why: 'x'.repeat(3_000_000) }, 413); await bad('/api/note', { film: 'mini', text: 5 }, 400); await bad('/api/note', { film: 'mini', text: 'x', about: 'x'.repeat(3000) }, 400); await bad('/api/op', { film: 'mini', ops: [music(0.31)], why: 'x'.repeat(3000) }, 400); await bad('/api/note', { film: 'mini', text: '  ' }, 422); await bad('/api/approve', { film: 'mini', pin: 1, items: [] }, 400); await bad('/api/approve', { film: 'mini', pin: PIN, items: [null] }, 400); await bad('/api/nothing', {}, 404);
    for (const path of ['/api/state?film=nobody', '/api/live?film=nobody', '/api/state', '/api/mix?film=mini&lang=xx', '/api/sound?film=mini&lang=de&part=..&print=x', '/api/draft?film=mini&item=de.tall&v=0123456789abcdef', '/page/mini/', '/page/nobody/', '/api/nothing']) { const a = await ask(s.url, path); assert.ok(a.status === 404 || a.status === 422, `${path}: ${a.status}`); assert.ok(a.json().error.text.length > 10, path); }
    for (const [method, path] of [['POST', '/'], ['PUT', '/api/op'], ['DELETE', '/files/mini/script.json'], ['GET', '/api/op'], ['POST', '/api/state?film=mini']]) assert.ok([404, 405].includes((await ask(s.url, path!, { method, head: mine })).status), `${method} ${path}`);
  });

  it('does not leave the folder', async m => {
    put(t, 'approved.json', '{ "version": 1, "approvals": [] }'); put(t, 'assets/größe & maß.png', screen(90, 60)); put(t, 'out/x.html', '<script>parent.x</script>'); writeFileSync(join(t.root, 'package.json'), '{}');
    const links = { away: join(t.root, 'brand'), next: join(t.root, 'projects', 'mini 2'), hidden: file(t, '.hidden') }; put(t, '../mini 2/brand.json', '{}'); put(t, '.hidden/brand.json', '{}');
    for (const [name, to] of Object.entries(links)) symlinkSync(to, file(t, 'assets', name), 'junction'); if (!WIN) symlinkSync(join(t.root, 'package.json'), file(t, 'assets', 'link.json')); else m.diagnostic('Windows lets everybody link a folder, but not a file, so a linked file was not tried.');
    try {
      for (const path of [
        '/files/mini/../../package.json', '/files/mini/%2e%2e/%2e%2e/package.json', '/files/mini/..%2f..%2fpackage.json', '/files/mini/..%5c..%5cpackage.json', '/files/mini/..\\..\\package.json', '/files/mini/assets/../../../package.json', '/files/%2e%2e/package.json', '/files//etc/passwd', '/files/mini//etc/passwd',
        '/files/mini/approved.json', '/files/mini/APPROVED.json', '/files/mini/%61pproved.json', '/files/mini/approved.json.', '/files/mini/approved.json%20', '/files/mini/approved.json::$DATA', '/files/mini/approved.json%00.png', '/files/mini/.lock', '/files/mini/assets', '/files/mini/', '/files/mini', '/files/', '/files/mini/%', '/files/mini/assets/link.json', ...Object.keys(links).map(name => `/files/mini/assets/${name}/brand.json`),
        '/kit/brand/../package.json', '/kit/package.json', '/kit/projects/mini/script.json', '/api/../files/mini/approved.json', '/@fs/etc/passwd', '/@fs//etc/passwd', `/@fs${resolve(import.meta.dirname, '../../package.json')}`, `/@fs${t.root}/package.json`, `/@fs${resolve(import.meta.dirname, '..')}/../package.json`, '/@fs/etc/passwd?raw', '/@fs/etc/passwd?import&raw',
        '/cli/main.ts', '/project/approve.ts', '/server/app.ts', '/server/guard.ts?raw', '/test/helpers.ts', '/package.json', '/tsconfig.json', '/node_modules', '/__open-in-editor?file=x', '/__inspect/', '/render', '/ui', '/index.html', '/favicon.ico', '/ui/../project/approve.ts', '/ui/%2e%2e/project/approve.ts', '//example.org/x', 'http://example.org/x',
      ]) { const a = await ask(s.url, encodeURI(path).replaceAll('%25', '%')); assert.ok([400, 403, 404].includes(a.status), `${path} gives ${a.status}`); assert.doesNotMatch(a.body.toString(), /approvals|root:|"version": 1/); }
      for (const [path, type] of [['/files/mini/assets/gr%C3%B6%C3%9Fe%20%26%20ma%C3%9F.png?v=1', 'image/png'], ['/files/mini/scenes/s01.js', 'text/javascript; charset=utf-8'], ['/files/mini/voice/de/l1.wav', 'audio/wav'], ['/kit/brand/brand.json', 'application/json; charset=utf-8'], ['/files/mini/out/x.html', 'application/octet-stream'], ['/engine/player.ts', 'text/javascript'], ['/checks/places.ts', 'text/javascript'], ['/places.json?import', 'text/javascript'], ['/@vite/client', 'text/javascript; charset=utf-8']]) {
        const a = await ask(s.url, path!); assert.equal(a.status, 200, path); assert.equal(a.head['content-type'], type, path);
      }
      const svg = join(t.root, 'brand', 'x.svg'); writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      assert.match(String((await ask(s.url, '/kit/brand/x.svg')).head['content-security-policy']), /sandbox/, 'opened alone, a picture with a script in it must not act as the studio');
    } finally { rmSync(file(t, 'approved.json')); rmSync(file(t, 'out', 'x.html')); for (const name in links) rmSync(file(t, 'assets', name)); for (const dir of [links.next, links.hidden]) rmSync(dir, { recursive: true }); if (!WIN) rmSync(file(t, 'assets', 'link.json')); }
  });

  it('gives the page everything of the film', async () => {
    const p = readProject(t.root, 'mini'), old = await draft(t, Buffer.from('a film'));
    writeFileSync(old.mp4.replace(/\.mp4$/, '.checks.json'), JSON.stringify({ print: old.print, checks: greens })); put(t, 'stills/s01.tall.png', screen(90, 160)); put(t, 'site/dist/index.html', '<h1>Seite</h1>');
    writeFileSync(file(t, 'out', 'mini-wide-de.checks.json'), JSON.stringify({ made: await sourcePrint(p, 'de', 'wide'), at: '2026-12-01T10:00:00.000Z', checks: greens }));
    const x = await stateNow(s);
    assert.deepEqual([x.film, x.films, x.phone, x.key, x.jobs, x.folder, x.kit], ['mini', [{ id: 'mini', title: 'Mini' }], false, false, [], basename(t.root), 'brand/brand.json']);
    assert.deepEqual([x.script, x.edit, x.facts, x.timing.de, x.assets], [p.script, p.edit, p.facts, p.timing.de, p.assets]); assert.deepEqual(x.prints, { script: print(p.script), edit: print(p.edit) });
    const wanted = [...new Set([...p.assets.map(a => `asset ${a.file}`), ...Object.values(p.timing).flatMap(y => Object.values(y!.lines).map(l => `voice ${l.file}`)), ...[p.brand.logo.mark, p.brand.logo.markOnDark, ...Object.values(p.brand.fonts).flatMap(f => f.files.map(y => y.url))].map(f => `brand ${f.slice(t.root.length + 1).replaceAll('\\', '/')}`)])].sort();
    assert.deepEqual(Object.keys(x.urls).sort(), wanted); assert.doesNotMatch(JSON.stringify(x), new RegExp(t.root.replace(/[\\ü]/g, '.')), 'no path of this computer');
    for (const url of [...Object.values(x.urls), ...Object.values(x.scenes).map(y => y.url), ...Object.values(x.stills)]) { const a = await ask(s.url, url); assert.deepEqual([a.status, a.head['cross-origin-resource-policy']], [200, 'same-origin'], url); }
    assert.equal(x.brand.fonts.display.files[0]!.url.split('/')[0], 'brand');
    assert.deepEqual([x.scenes.s01!.code, x.scenes.s01!.file], [readFile(file(t, 'scenes', 's01.js')), 'projects/mini/scenes/s01.js']);
    assert.deepEqual(Object.keys(x.stills), ['s01.tall']); assert.deepEqual(x.problems, []); assert.deepEqual([x.next.step, x.next.who], ['plan', 'person']);
    assert.deepEqual(x.approvals.map(({ name: _, ...a }) => a), await states(p)); assert.equal(x.approvals.find(a => a.item === 's01.tall')!.name, 'the still of "der Ort" (tall)');
    assert.deepEqual([x.drafts['de.tall']!.old, x.drafts['de.tall']!.draft.print, x.drafts['de.tall']!.draft.file], [false, old.print, 'projects/mini/out/mini-tall-de-draft.mp4']);
    assert.deepEqual(Object.entries(x.checks).map(([k, c]) => [k, c.old, c.ofDraft, c.checks.length]), [['de.tall', false, true, 1], ['de.wide', false, false, 1]]); assert.equal(x.checks['de.wide']!.at, '2026-12-01T10:00:00.000Z');
    assert.equal((await ask(s.url, x.drafts['de.tall']!.video)).body.toString(), 'a film'); assert.match(x.page!.url, /^\/page\/mini\/.*\?v=/);
    // Something changes: draft and checks are old now. The film that lies there is still the one that was exported.
    const { state } = await done(s, '/api/op', { film: 'mini', ops: [music(0.5)], base: x.prints });
    assert.deepEqual([state.drafts['de.tall']!.old, state.checks['de.tall']!.old, state.checks['de.wide']!.old], [true, true, true]); assert.equal((await ask(s.url, x.drafts['de.tall']!.video)).status, 200);
    writeFileSync(old.mp4, 'another film'); assert.equal((await ask(s.url, x.drafts['de.tall']!.video)).status, 404, 'nobody approves another film than the one they have seen');
    rmSync(file(t, 'out'), { recursive: true }); rmSync(file(t, 'site'), { recursive: true }); rmSync(file(t, 'stills'), { recursive: true });
    const without = await stateNow(s); assert.deepEqual([without.drafts, without.checks, without.stills, without.page], [{}, {}, {}, null]);
    // A film for somebody else has its own kit.
    const brief = readFile(file(t, 'brief.md')); mkdirSync(join(t.root, 'brands')); cpSync(join(t.root, 'brand', 'brand.json'), join(t.root, 'brands', 'kunde.json')); cpSync(join(t.root, 'brand', 'fonts'), join(t.root, 'brands', 'fonts'), { recursive: true }); cpSync(join(t.root, 'brand', 'logo'), join(t.root, 'brands', 'logo'), { recursive: true });
    try { put(t, 'brief.md', brief.replace('brand: muster', 'brand: kunde')); const other = await stateNow(s); assert.deepEqual([other.kit, other.problems.filter(y => y.code.startsWith('bad'))], ['brands/kunde.json', []]); } finally { put(t, 'brief.md', brief); rmSync(join(t.root, 'brands'), { recursive: true }); }
  });

  it('a file that has changed gets a new address, also one recording or one picture of many', async () => {
    const own = await makeRoot(), o = { home: own.home, phone: false, jobs: [], boot: 'x', rev: 1 }, brand = 'brand/brand.json';
    try {
      for (let i = 0; i < 3; i++) put(own, `assets/turn/00${i}.png`, screen(40 + i, 30)); put(own, 'stills/s01.tall.png', screen(90, 160)); put(own, 'site/dist/index.html', '<h1>Seite</h1>'); put(own, 'site/dist/x.js', '1');
      change<{ assets: Asset[] }>(file(own, 'assets/assets.json'), x => { x.assets.push({ id: 'turn', file: 'turn/%03d.png', frames: 3, w: 40, h: 30, source: 'test' }); });
      const all = async (): Promise<Record<string, string>> => { const x = await stateOf(own.root, 'mini', o); assert.deepEqual(x.problems, []); return { ...x.urls, ...Object.fromEntries(Object.entries(x.scenes).map(([id, y]) => [id, y.url])), ...x.stills, page: x.page!.url }; };
      let old = await all(); const logo = Object.keys(old).find(k => k.startsWith('brand ') && k.endsWith('.svg'))!; assert.ok(logo && readFile(join(own.root, brand)));
      for (const [name, key] of [['assets/screen.png', 'asset screen.png'], ['assets/turn/002.png', 'asset turn/%03d.png'], ['voice/de/l1.wav', 'voice voice/de/l1.wav'], ['scenes/s01.js', 's01'], ['stills/s01.tall.png', 's01.tall'], ['site/dist/x.js', 'page'], [`../../${logo.slice(6)}`, logo]] as const) {
        const f = file(own, name), { atime, mtime } = statSync(f), data = readFileSync(f); data[data.length - 1] = data.at(-1)! ^ 1; await sleep(30); writeFileSync(f, data); utimesSync(f, atime, mtime);      // as long and as old as before: some programs keep the time when they copy
        const now = await all(); assert.deepEqual(Object.keys(now).filter(k => now[k] !== old[k]), [key], name); old = now;
      }
    } finally { await own.done(); }
  });

  it('a second writer is told', async () => {
    const x = await stateNow(s), first = await done(s, '/api/op', { film: 'mini', ops: [music(0.41)], base: x.prints, why: 'leiser' });
    assert.equal(first.state.edit.volume.music, 0.41); assert.equal(first.state.events.at(-1)!.text, `Music: volume ${x.edit.volume.music} to 0.41 – leiser`); assert.equal(first.state.events.at(-1)!.who, 'you');
    const old = readFile(file(t, 'edit.json')), second = await post(s, '/api/op', { film: 'mini', ops: [music(0.9)], base: x.prints }), { error, state } = second.json();
    assert.equal(second.status, 409); assert.equal(error.code, 'changed'); assert.match(error.text, /volume/); assert.equal(state!.edit.volume.music, 0.41); assert.notEqual(state!.prints.edit, x.prints.edit); assert.equal(readFile(file(t, 'edit.json')), old);
    // The other file is not concerned.
    assert.equal((await post(s, '/api/op', { film: 'mini', ops: [{ do: 'set', at: 'texts/contracts/text/de', to: 'Verträge!' }], base: { script: x.prints.script, edit: 'old' } })).status, 200);
  });

  it('sees changes from outside', async m => {
    const page = await open(s), scene = file(t, 'scenes', 's01.js'), facts = file(t, 'facts.md'), took: number[] = [];
    for (const [name, edit, there] of [
      ['scenes/s01.js', () => appendFileSync(scene, '// neu\n'), x => x.scenes.s01!.code.endsWith('// neu\n')], ['facts.md', () => appendFileSync(facts, '- F3: Neu. | source: test\n'), x => x.facts.length === 3],
      ['script.json', () => change<Script>(file(t, 'script.json'), x => { x.title = 'Anders'; }), x => x.script.title === 'Anders'], ['assets/screen.png', () => writeFileSync(file(t, 'assets', 'screen.png'), screen(900, 580)), x => x.urls['asset screen.png'] !== url],
      ['brief.md', () => appendFileSync(file(t, 'brief.md'), '\nMehr.\n'), x => x.brief.body.endsWith('Mehr.')], ['edit.json', () => change<Edit>(file(t, 'edit.json'), x => { x.volume.voice = 0.7; }), x => x.edit.volume.voice === 0.7],
    ] as [string, () => void, (x: StudioState) => boolean][]) {
      const from = performance.now(); edit(); await until(() => page.states.some(there), `${name} in a state`); took.push(performance.now() - from);
      await until(() => lines(t, name).length, `${name} in the log`); const { who } = await until(() => last(page).events.findLast(e => e.do === `file ${name}`), `${name} in the log of the page`); assert.equal(who, 'unknown', 'nobody can see from a file who has changed it'); assert.equal(lines(t, name).length, 1); assert.match(lines(t, name)[0]!, new RegExp(name)); took.push(performance.now() - from);
    }
    m.diagnostic(`state and log line after ${took.map(x => Math.round(x)).join(', ')} ms`);
    // Many quick changes of one file are one line, also over a pause that is longer than the one of the watcher.
    for (let i = 0; i < 12; i++) { appendFileSync(scene, `// ${i}\n`); await sleep(i % 4 ? 5 : 150); }
    await until(() => last(page).scenes.s01!.code.endsWith('// 11\n'), 'the last change'); await sleep(400); assert.equal(lines(t, 's01.js').length, 1);
    page.close();
  });
  let url = ''; before(async () => { url = (await stateNow(s)).urls['asset screen.png']!; });

  it('own changes are not reported twice, no matter which program has made them', async () => {
    const page = await open(s), before = lines(t).length, n = readEvents(t.root, 'mini').length, calls = Array.from({ length: 12 }, (_, i) => [music(0.2 + i / 100)]);
    const child = promisify(execFile)(process.execPath, [join(import.meta.dirname, 'child-ops.ts'), JSON.stringify({ root: t.root, film: 'mini', calls })]);
    for (let i = 0; i < 12; i++) await done(s, '/api/op', { film: 'mini', ops: [{ do: 'set', at: 'texts/question/text/de', to: `Wo steht das ${i}?` }], base: {} });
    assert.match((await child).stdout, /"ok":true/); await applyOps(t.root, 'mini', [music(0.6)], { who: 'copilot' });
    // Commands that write files first and the log afterwards.
    writeFileSync(file(t, 'assets', 'screen.png'), screen(900, 600)); await sleep(150); await addEvent(t.root, 'mini', { who: 'copilot', role: 'shots', do: 'shoot', text: 'Photographed: screen' });
    await until(() => last(page).edit.volume.music === 0.6 && last(page).events.at(-1)!.do === 'shoot', 'the changes of the other programs'); await sleep(1200);
    const events = readEvents(t.root, 'mini'); assert.equal(lines(t).length, before); assert.equal(events.length, n + 26); assert.deepEqual(last(page).events.at(-1), events.at(-1)); assert.equal(last(page).script.texts.find(x => x.id === 'question')!.text.de, 'Wo steht das 11?');
    page.close();
  });

  it('a change from outside is told, also in the same moment as an own one', async () => {
    const own = await makeRoot(), edit = file(own, 'edit.json'), by = { who: 'you' as const }, one = ['edit.json was changed outside of the studio'];
    /** Everything in `act` happens before the watcher looks. It is a new one each time, because it does not name the same file twice in a minute. */
    const told = async (what: string, wanted: string[], act: (w: { said(): string[] }) => unknown): Promise<void> => {
      const n = lines(own).length, said = (): string[] => lines(own).slice(n), w = watchStudio(own.root, { home: own.home, changed() {}, open: () => ['mini'] });
      try { await act({ said }); if (wanted.length) await until(() => said().length >= wanted.length, what); await sleep(wanted.length ? 200 : 1300); assert.deepEqual(said(), wanted, what); } finally { await w.close(); }
    };
    try {
      await told('another value', one, async () => { await applyOps(own.root, 'mini', [music(0.41)], by); change<Edit>(edit, x => { x.volume.voice = 0.5; }); });
      await told('an editor writes back what it had read before', one, async () => { const old = readFile(edit); await applyOps(own.root, 'mini', [music(0.42)], by); writeFileSync(edit, old); });
      change<Partial<Script>>(file(own, 'script.json'), x => { delete x.languages; });                       // as in an older film. The first change of the studio enters it
      await told('every kind of own change', [], async () => {
        const pop = readProject(own.root, 'mini').edit.effects.find(x => x.id === 's01.pop')!;
        await applyOps(own.root, 'mini', [
          { do: 'set', at: 'texts/question/text/de', to: 'Wo?' }, { do: 'set', at: 'lines/l1/say', to: { de: 'Mini' } }, { do: 'set', at: 'lines/l1/say/de', to: null }, { do: 'set', at: 'music/chords', to: [[45, 57], [41, 53]] }, { do: 'set', at: 'music/sections/s01/layers', to: [] },
          { do: 'remove', at: 'effects/s01.pop' }, { do: 'add', at: 'effects', item: { ...pop, id: 's01.neu' } }, { do: 'set', at: 'effects/s01.neu/gain', to: 0.3 }, { do: 'add', at: 'holds', item: { id: 's01', from: 1, to: 1.5, why: 'Lesen' } }, ...Array.from({ length: 310 }, (_, i) => music(0.2 + i / 1000)),
        ], by);
      });
      appendFileSync(file(own, 'events.jsonl'), `${JSON.stringify({ n: 900, at: '2099-01-01T00:00:00.000Z', who: 'copilot', role: 'sound', do: 'set volume/music', text: 'Music: volume 0.5 to 0.3', from: 0.5, to: 0.3 })}\n`);
      await told('the log has a line of a computer whose clock is ahead', one, () => change<Edit>(edit, x => { x.volume.voice = 0.6; }));
      await told('a line about a folder says nothing about what comes later', ['4 files in assets/ were changed outside of the studio', 'assets/neu.png was added outside of the studio'], async ({ said }) => {
        for (let i = 0; i < 4; i++) put(own, `assets/${i}.png`, screen(90 + i, 60)); await until(() => said().length, 'the folder'); put(own, 'assets/neu.png', screen(80, 60));
      });
    } finally { await own.done(); }
  });

  it('half written files do not break it', async () => {
    const page = await open(s), name = file(t, 'edit.json'), good = readFile(name), { edit: was, facts, script: { title } } = last(page), next = good.replace(/"music": [\d.]+/, '"music": 0.33'), seen = page.states.length;
    assert.notEqual(next, good); writeFileSync(name, good.slice(0, 200)); const during = await stateNow(s); await sleep(300); writeFileSync(name, next);
    assert.deepEqual(during.edit, was); await until(() => last(page).edit.volume.music === 0.33, 'the new state'); assert.ok(page.states.slice(seen).every(x => [was.volume.music, 0.33].includes(x.edit.volume.music))); assert.deepEqual(last(page).problems.filter(x => x.code === 'bad-json'), []);
    // It stays broken: then the page says so. Everything else goes on.
    writeFileSync(name, good.slice(0, 200)); appendFileSync(file(t, 'facts.md'), '- F4: Noch einer. | source: test\n');
    const broken = await until(() => page.states.findLast(x => x.problems.some(y => y.code === 'bad-json')), 'the problem'), { where, text, level } = broken.problems.find(x => x.code === 'bad-json')!;
    assert.deepEqual([where, level], ['edit.json', 'stop']); assert.match(text, /edit\.json is not valid JSON, line \d+/); assert.match(broken.problems.find(x => x.code === 'bad-json')!.fix!, /git/); assert.equal(broken.edit.volume.music, 0.33); assert.equal(broken.facts.length, facts.length + 1);
    const no = await post(s, '/api/op', { film: 'mini', ops: [music(0.9)], base: {} }); assert.equal(no.status, 422); assert.match(no.json().error.text, /edit\.json/); assert.equal(readFile(name), good.slice(0, 200));
    // Valid JSON that is no film must not empty the page either.
    for (const nonsense of ['5', 'null', '{ "version": 1, "moves": 5 }', '{ "moves": [null], "volume": [] }']) { writeFileSync(name, nonsense); const x = await until(() => page.states.findLast(y => y.problems.some(z => z.where === 'edit.json') && y.rev > broken.rev), nonsense); assert.equal(x.edit.volume.music, 0.33, nonsense); }
    writeFileSync(name, next); await until(() => !last(page).problems.some(x => x.where === 'edit.json'), 'the repaired file'); assert.equal(last(page).edit.volume.music, 0.33); assert.ok(page.open);
    put(t, 'assets/words.json', '{ "version": 1, "photos": { "screen": [{ "text": "Vorgang", "at": [[10, 10, 80, 20]] }] } }\n'); await until(() => last(page).assets.some(a => a.words?.length), 'the words in the photo');
    for (const f of ['script.json', 'assets/assets.json', 'assets/words.json', 'timing.de.json']) { const text = readFile(file(t, f)); writeFileSync(file(t, f), '{'); await until(() => last(page).problems.some(x => x.where === f), f); assert.equal(last(page).script.title, title); assert.ok(last(page).timing.de && last(page).assets.length); writeFileSync(file(t, f), text); await until(() => !last(page).problems.some(x => x.where === f), `${f} repaired`); }
    page.close();
  });

  it('no damage to a file empties the page', async () => {
    const own = await makeRoot(), o = { home: own.home, phone: false, jobs: [], boot: 'x', rev: 1 };
    try {
      put(own, 'assets/words.json', '{ "version": 1, "photos": { "screen": [{ "text": "Vorgang", "at": [[10, 10, 80, 20]] }] } }'); await draft(own, Buffer.from('a film'), 'de.wide');       // with a draft, because then more is worked out from the files
      const names = ['script.json', 'edit.json', 'timing.de.json', 'assets/assets.json', '../../brand/brand.json', 'out/mini-wide-de-draft.json', 'assets/words.json'], good = names.map(n => readFile(file(own, n))), whole = readProject(own.root, 'mini'), first = await stateOf(own.root, 'mini', o); assert.deepEqual([first.problems, first.drafts['de.wide']!.old], [[], false]);
      put(own, names[2]!, '{ "version": 1, "lines": [null] }'); utimesSync(file(own, names[2]!), new Date(1e12), new Date(1e12)); const odd = await stateOf(own.root, 'mini', o); assert.deepEqual([odd.timing, odd.problems.map(x => x.where)], [first.timing, ['timing.de.json']], 'only the print of the film fails with this one'); put(own, names[2]!, good[2]!);
      type Path = string[]; const places = (v: unknown, at: Path = []): Path[] => [at, ...(v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => places(x, [...at, k])) : [])]; let seed = 7; const pick = <T>(list: T[]): T => list[(seed = (seed * 48271) % 2147483647) % list.length]!;
      for (let i = 0; i < 240; i++) {
        const n = i % names.length, all = JSON.parse(good[n]!) as unknown, at = pick(places(all)), to = pick([undefined, null, 5, 'x', [], [null], {}, true]); let part = { all } as Record<string, any>; for (const k of ['all', ...at].slice(0, -1)) part = part[k]; const key = ['all', ...at].at(-1)!; if (to === undefined && at.length) delete part[key]; else part[key] = to ?? null;
        const what = `${names[n]} ${at.join('/')} = ${JSON.stringify(to)}`; put(own, names[n]!, JSON.stringify(at.length ? all : to ?? null)); utimesSync(file(own, names[n]!), new Date(1e12 + i), new Date(1e12 + i));
        const x = await stateOf(own.root, 'mini', o).catch(e => assert.fail(`${what}: ${(e as Error).stack}`)); assert.ok(Array.isArray(x.edit.moves) && Array.isArray(x.script.scenes) && x.brand.logo.mark, what);
        for (const step of [() => JSON.stringify(x), () => filmFor({ ...whole, script: x.script, edit: x.edit, timing: x.timing, assets: x.assets }, x.script.lang)]) try { step(); } catch (e) { assert.match((e as Error).name, /^(FilmError|StudioError)$/, `${what}: the page would fail with ${(e as Error).stack}`); }
        put(own, names[n]!, good[n]!);
      }
      await sleep(30); const last = await stateOf(own.root, 'mini', o); assert.deepEqual([last.problems, last.edit, last.script, last.brand], [[], first.edit, first.script, first.brand]);
    } finally { await own.done(); }
  });

  it('without a version from before it says which file to repair', async () => {
    const own = await makeRoot(), o = { home: own.home, phone: false, jobs: [], boot: 'x', rev: 1 }, good = readFile(file(own, 'edit.json')), kit = join(own.root, 'brand', 'brand.json'), colours = readFile(kit), says = (fix: string) => (e: StudioError) => { assert.equal(e.fix, `${fix} The studio page then goes on by itself.`); return true; };
    try {
      put(own, 'edit.json', good.slice(0, 120)); await assert.rejects(stateOf(own.root, 'mini', o), (e: StudioError) => { assert.equal(e.code, 'bad-json'); assert.match(e.message, /^edit\.json is not valid JSON, line \d+/); return says('Get the last good version of projects/mini/edit.json back from git. Only the studio writes this file.')(e); });
      put(own, 'edit.json', '5'); await assert.rejects(stateOf(own.root, 'mini', o), { code: 'bad-file', message: 'edit.json is valid, but something in it has a form that the studio cannot work with.' });
      rmSync(file(own, 'edit.json')); await assert.rejects(stateOf(own.root, 'mini', o), says('Get the last good version of projects/mini/edit.json back from git. Only the studio writes this file.')); put(own, 'edit.json', good);
      // The kit is written by hand, so somebody can repair it.
      writeFileSync(kit, colours.slice(0, 200)); await assert.rejects(stateOf(own.root, 'mini', o), says('Repair brand.json at this place, or get its last good version back from git.')); writeFileSync(kit, colours.replace('#1450E5', 'blue')); await assert.rejects(stateOf(own.root, 'mini', o), says('Repair brand/brand.json, or get its last good version back from git.')); writeFileSync(kit, colours);
      put(own, 'timing.de.json', '{'); const x = await stateOf(own.root, 'mini', o); assert.deepEqual([x.timing.de, x.edit], [null, JSON.parse(good)]);       // a film can also be shown without its voice
    } finally { await own.done(); }
  });

  it('names only the file that is broken, also if something else has changed at the same time', async () => {
    const own = await makeRoot(), o = { home: own.home, phone: false, jobs: [], boot: 'x', rev: 1 }, old = new Date(Date.now() - 5000), write = (name: string, text: string): void => { put(own, name, text); utimesSync(file(own, name), old, old); }, blamed = async (): Promise<string[]> => (await stateOf(own.root, 'mini', o)).problems.filter(x => x.code.startsWith('bad')).map(x => x.where);
    try {
      const script = JSON.parse(readFile(file(own, 'script.json'))) as { languages?: string[]; lines: { text: Record<string, string> }[]; texts: { text: Record<string, string> }[] }, timing = readFile(file(own, 'timing.de.json')), edit = readFile(file(own, 'edit.json')), scene = readFile(file(own, 'scenes/s02.js'));
      script.languages = ['de', 'en']; for (const x of [...script.lines, ...script.texts]) x.text.en = x.text.de!; const good = JSON.stringify(script); write('script.json', good); write('timing.en.json', timing); await draft(own, Buffer.from('a film'), 'en.tall'); assert.deepEqual(await blamed(), []);
      write('edit.json', '{ "version": 1, "moves": 5 }'); assert.deepEqual(await blamed(), ['edit.json']); write('edit.json', edit);
      write('timing.en.json', '{ "version": 1, "lines": [null] }'); const x = await stateOf(own.root, 'mini', o); assert.deepEqual([await blamed(), Object.keys(x.timing), x.timing.en], [['timing.en.json'], ['de', 'en'], JSON.parse(timing)]); write('timing.en.json', timing);
      write('script.json', '{ "version": 1, "scenes": 7 }'); rmSync(file(own, 'scenes/s02.js')); const y = await stateOf(own.root, 'mini', o); assert.deepEqual([await blamed(), Object.keys(y.scenes), y.script.scenes.length], [['script.json'], ['s01'], 2]);
      write('script.json', good); write('scenes/s02.js', scene); assert.deepEqual(await blamed(), []);
    } finally { await own.done(); }
  });

  it('a scene with a mistake keeps the last good one', async () => {
    const page = await open(s), name = file(t, 'scenes', 's02.js'), good = readFile(name), { url } = last(page).scenes.s02!;
    writeFileSync(name, `${good}\nexport const x = ;\n`);
    const x = await until(() => page.states.findLast(y => y.problems.some(z => z.where.startsWith('s02.js:'))), 'the mistake'), found = x.problems.find(y => y.where.startsWith('s02.js:'))!;
    assert.equal(x.scenes.s02!.code, good); assert.equal(x.scenes.s02!.url, url); assert.match(found.text, /scenes\/s02\.js, line \d+/); assert.match(found.where, new RegExp(`:${good.split('\n').length + 1}$`));
    const code = await ask(s.url, url); assert.equal(code.status, 200); assert.equal(code.body.toString(), good, 'a page that is loaded again gets the good one, too'); assert.match(code.head['content-type']!, /javascript/); assert.equal(code.head['cross-origin-resource-policy'], 'same-origin', 'not every browser says which page has asked');
    writeFileSync(name, good.replace('draw(t, k) {', 'draw(t, k) {\n    Math.random();')); const y = await until(() => page.states.findLast(z => z.problems.some(q => q.code === 'scene-impure')), 'a scene that breaks a rule'); assert.deepEqual([y.scenes.s02!.code, y.scenes.s02!.url], [good, url], 'what the check stops is not shown');
    for (const at of [url, url.split('?')[0]!, `${url}0`]) assert.equal((await ask(s.url, at)).body.toString(), good, `${at}: no address leads to it, also not one from the time before`);
    writeFileSync(name, good); await until(() => !last(page).problems.length, 'the repaired scene'); page.close();
  });

  it('a scene that was never right is not handed out at all', async () => {
    const own = await makeRoot(), name = file(own, 'scenes', 's01.js'), good = readFile(name), at = '/files/mini/scenes/s01.js?v=1'; writeFileSync(name, `const spy = () => window.document;\n${good}`);
    const s = await startStudio(own.root, { home: own.home, port: 0, run: slow });
    try {
      // A page from before may ask a studio that has just started and has not looked at the film yet.
      const other = await ask(s.url, '/files/mini/scenes/s02.js?v=1'); assert.deepEqual([other.status, other.body.toString()], [200, readFile(file(own, 'scenes', 's02.js'))]);
      const x = await stateNow(s), a = await ask(s.url, at); assert.deepEqual(x.scenes.s01, { code: '', url: '', file: 'projects/mini/scenes/s01.js' }); assert.deepEqual(x.problems.map(p => [p.code, p.where, p.level]), [['scene-impure', 's01.js:1', 'stop']]);
      assert.equal(a.status, 404); assert.doesNotMatch(a.body.toString(), /window/);
      for (const other of ['/files/mini/scenes/s0%31.js', '/files/mini/%73cenes/s01.js', '/files/%6dini/scenes/s01.js?v=1', '/files/mini/scenes/S01.js', '/files/mini/Scenes/s01.JS']) assert.equal((await ask(s.url, other)).status, 404, `${other} is another way to write it`);
      writeFileSync(name, good); const y = await stateNow(s); assert.deepEqual([y.scenes.s01!.code, y.problems, (await ask(s.url, y.scenes.s01!.url)).body.toString()], [good, [], good]);
    } finally { await s.close(); await own.done(); }
  });

  // Nobody can read a name in the code that is only put together while the scene runs. So every browser gets a scene that looks at it in that moment.
  it('a scene leaves the server only with a look at the names that it puts together', async () => {
    const own = await makeRoot(), name = file(own, 'scenes', 's01.js'), code = readFile(name).replace('draw(t, k) {', "draw(t, k) {\n    const c = 'can' + 'vas'; k.ctx[c];"); writeFileSync(name, code); assert.match(code, /k\.ctx\[c\]/); assert.notEqual(guarded(code), code);
    const s = await startStudio(own.root, { home: own.home, port: 0, run: slow }), invisible = await startVite(own.root);
    try {
      const x = await stateNow(s); assert.deepEqual([x.problems, x.scenes.s01!.code], [[], code], 'the person reads what the assistant has written');
      for (const [web, at] of [[s, x.scenes.s01!.url], [invisible, '/files/mini/scenes/s01.js?v=1']] as const) { const a = await ask(web.url, at); assert.deepEqual([a.status, a.head['content-type'], a.body.toString()], [200, 'text/javascript; charset=utf-8', guarded(code)], web.url); }
      assert.match(String((await ask(invisible.url, '/render/stage.html')).head['content-security-policy']), /^default-src 'self'/, 'and the invisible browser asks no other server');
    } finally { await s.close(); await invisible.close(); await own.done(); }
  });

  it('the server guards what the scenes share like a scene', async () => {
    const own = await makeRoot(), name = file(own, 'scenes', 'shared.js'), at = '/files/mini/scenes/shared.js?v=1', good = "export default { id: 'shared', draw(t, k) { const c = 'can' + 'vas'; return { own: x => x[c] }; } };\n"; writeFileSync(name, good); assert.notEqual(guarded(good), good);
    const s = await startStudio(own.root, { home: own.home, port: 0, run: slow }), invisible = await startVite(own.root);
    try {
      const x = await stateNow(s); assert.deepEqual([x.problems, x.scenes.shared!.code], [[], good]); for (const web of [s, invisible]) assert.equal((await ask(web.url, at)).body.toString(), guarded(good), web.url);
      writeFileSync(name, good.replace('return', 'window.x; return')); const page = await open(s); await until(() => last(page).problems.some(p => p.code === 'scene-impure' && p.where === 'shared.js:1' && p.level === 'stop'), 'the mistake'); page.close(); assert.equal((await ask(s.url, at)).body.toString(), guarded(good), 'the last version that was right');
    } finally { await s.close(); await invisible.close(); await own.done(); }
  });

  it('a late answer does not count', async () => {
    const page = await open(s), answers: StudioState[] = [];
    await Promise.all([
      ...Array.from({ length: 10 }, async (_, i) => { await sleep(i * 23); answers.push(await stateNow(s)); }),
      (async () => { for (let i = 1; i <= 8; i++) answers.push((await done(s, '/api/op', { film: 'mini', ops: [music(i / 100)], base: {} })).state); })(),
    ]);
    const end = answers.reduce((a, b) => (a.rev > b.rev ? a : b)); await until(() => last(page).edit.volume.music === 0.08, 'the last change');
    const all = [...answers, ...page.states].filter(x => x.edit.volume.music < 0.1).sort((a, b) => a.rev - b.rev), values = all.map(x => x.edit.volume.music);
    assert.deepEqual(values, [...values].sort((a, b) => a - b), 'whoever has the higher number has the newer state'); assert.equal(end.boot, last(page).boot); assert.deepEqual(page.states.map(x => x.rev), [...new Set(page.states.map(x => x.rev))].sort((a, b) => a - b));
    for (const x of all) assert.deepEqual(all.find(y => y.rev === x.rev)!.edit, x.edit, 'one number belongs to one state');
    // Ten changes in the same moment. A state that was begun before a change is no answer to it. The large picture makes sure that the first state takes longer than the next change.
    put(t, 'stills/s01.tall.png', Buffer.alloc(3e7)); await Promise.all(end.edit.moves.flatMap(({ id, ...at }) => (['tall', 'wide'] as const).map(async f => {
      const to = at[f].x + 7, { state } = await done(s, '/api/op', { film: 'mini', ops: [{ do: 'set', at: `moves/${id}/${f}/x`, to }], base: {} }); assert.equal(state.edit.moves.find(x => x.id === id)![f].x, to, `the answer about ${id} ${f} shows what was changed`);
    })));
    rmSync(file(t, 'stills'), { recursive: true }); page.close();
  });

  it('ranges', async () => {
    const mp4 = file(t, 'film.mp4'); await promisify(execFile)(tool('ffmpeg'), ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-pix_fmt', 'yuv420p', '-shortest', mp4]);
    await draft(t, mp4); rmSync(mp4); const { video, sound } = (await stateNow(s)).drafts['de.tall']!, mix = await ask(s.url, '/api/mix?film=mini&lang=de'), info = mix.json<MixInfo>();
    assert.equal(mix.status, 200, mix.body.toString().slice(0, 300)); assert.ok(Math.abs(info.lufs + 14) < 1 && info.peaks.length > 100 && info.missing.length === 0); assert.deepEqual(info.volume, (await stateNow(s)).edit.volume); assert.deepEqual(Object.keys(info.wav).sort(), ['effects', 'mix', 'music', 'voice']);
    for (const [url, type, head] of [[video, 'video/mp4', 'ftyp'], [sound, 'audio/wav', 'RIFF'], [info.wav.mix, 'audio/wav', 'RIFF'], [info.wav.voice, 'audio/wav', 'RIFF']] as const) {
      const whole = await ask(s.url, url); assert.equal(whole.status, 200, url); assert.equal(whole.head['content-type'], type); assert.equal(whole.head['accept-ranges'], 'bytes'); assert.match(whole.body.toString('latin1', 0, 12), new RegExp(head)); assert.equal(whole.body.length, +whole.head['content-length']!);
      const part = await ask(s.url, url, { head: { range: 'bytes=100-199' } }); assert.equal(part.status, 206); assert.equal(part.head['content-range'], `bytes 100-199/${whole.body.length}`); assert.deepEqual(part.body, whole.body.subarray(100, 200));
      const end = await ask(s.url, url, { head: { range: 'bytes=-50' } }); assert.deepEqual(end.body, whole.body.subarray(-50)); assert.equal((await ask(s.url, url, { head: { range: `bytes=${whole.body.length}-` } })).status, 416);
      const again = await ask(s.url, url, { head: { 'if-none-match': whole.head.etag! } }); assert.equal(again.status, 304); assert.equal(again.body.length, 0);
      assert.equal((await ask(s.url, url, { head: { range: 'bytes=100-199', 'if-range': '"another file"' } })).status, 200, 'half of one file and half of another one is no film');
      const only = await ask(s.url, url, { method: 'HEAD' }); assert.equal(only.head['content-length'], String(whole.body.length)); assert.equal(only.body.length, 0);
    }
    const kept = () => readdirSync(file(t, 'out', 'cache')).filter(f => f.startsWith('sound-')); assert.equal(kept().length, 1); await Promise.all([ask(s.url, sound), ask(s.url, sound)]); assert.equal(kept().length, 1);
  });

  it('one job at a time', async () => {
    cpSync(t.dir, join(t.root, 'projects', 'zwei'), { recursive: true }); calls.length = 0;
    const page = await open(s), { job } = await done(s, '/api/job', { film: 'mini', do: 'export', input: { format: 'tall' } });
    assert.deepEqual([job.film, job.do, job.input, job.state], ['mini', 'export', { format: 'tall' }, 'running']); await until(() => calls[0], 'the command'); assert.deepEqual([calls[0]!.name, calls[0]!.input, calls[0]!.who], ['export', { film: 'mini', format: 'tall' }, 'you']);
    for (const line of ['0 of 180 pictures', '90 of 180 pictures']) { calls[0]!.say(line); await until(() => page.jobs.some(j => j.line === line && j.state === 'running'), line); }
    for (const other of ['export', 'voice', 'stills', 'check'] as const) { const no = await post(s, '/api/job', { film: 'mini', do: other }), { error } = no.json(); assert.equal(no.status, 409, other); assert.equal(error.code, 'busy'); assert.match(error.text, /export/); assert.match(error.text, /90 of 180/); assert.ok(error.fix); }
    const site = (await done(s, '/api/job', { film: 'mini', do: 'site' })).job, two = (await done(s, '/api/job', { film: 'zwei', do: 'export' })).job; assert.equal(new Set([job.id, site.id, two.id]).size, 3); assert.equal((await post(s, '/api/job', { film: 'mini', do: 'site' })).status, 409);
    for (const name of ['op', 'approve', '__proto__', 'open']) assert.equal((await post(s, '/api/job', { film: 'mini', do: name as 'export' })).status, 400, name); assert.equal((await post(s, '/api/job', { film: 'nobody', do: 'export' })).status, 404);
    await until(() => calls.length === 3, 'all three'); assert.deepEqual((await stateNow(s)).jobs.map(j => [j.do, j.state]), [['export', 'running'], ['site', 'running']]);

    const pid = calls[0]!.pid; assert.ok(alive(pid)); const stopped = (await done(s, '/api/stop', { job: job.id })).job; assert.equal(stopped.state, 'stopped'); assert.equal(alive(pid), false); assert.equal((await done(s, '/api/stop', { job: job.id })).job.state, 'stopped'); assert.equal((await post(s, '/api/stop', { job: 999 })).status, 404);
    await until(() => page.jobs.some(j => j.id === job.id && j.state === 'stopped'), 'the page knows it');
    calls.find(c => c.name === 'site')!.end({ ok: false, text: 'The page has no content.\nFix: npx studio site mini --new' }); await until(() => last(page).jobs.some(j => j.do === 'site' && j.state === 'failed'), 'the failed job'); assert.deepEqual(last(page).jobs.find(j => j.do === 'site')!.error, { code: 'failed', text: 'The page has no content.', fix: 'npx studio site mini --new' });
    calls.find(c => c.name === 'export' && (c.input as { film: string }).film === 'zwei')!.end(); const other = await open(s, 'zwei'); await until(() => last(other).jobs[0]?.state === 'done', 'the job of the other film'); assert.equal(last(other).jobs[0]!.line, 'Finished.');
    assert.equal((await done(s, '/api/job', { film: 'mini', do: 'voice', input: { film: 'zwei' } })).job.state, 'running'); await until(() => calls[3], 'the voice'); assert.deepEqual(calls[3]!.input, { film: 'mini' }, 'the film of the job counts'); calls[3]!.end(); await until(() => last(page).jobs.some(j => j.do === 'voice' && j.state === 'done'), 'the voice is done');
    page.close(); other.close(); rmSync(join(t.root, 'projects', 'zwei'), { recursive: true });
  });

  it('a film can come and go', async () => {
    const page = await open(s); cpSync(t.dir, join(t.root, 'projects', 'neu'), { recursive: true }); change<Script>(join(t.root, 'projects', 'neu', 'script.json'), x => { x.title = 'Neu'; });
    await until(() => last(page).films.some(f => f.id === 'neu' && f.title === 'Neu'), 'the new film in the list'); const other = await open(s, 'neu'), n = readEvents(t.root, 'neu').length; assert.equal(last(other).film, 'neu');
    appendFileSync(join(t.root, 'projects', 'neu', 'facts.md'), '- F9: Neu. | source: test\n'); await until(() => readEvents(t.root, 'neu').length === n + 1, 'a line in its log');
    rmSync(join(t.root, 'projects', 'neu'), { recursive: true, maxRetries: 5 }); await until(() => last(page).films.length === 1, 'it is gone from the list'); await until(() => !other.open, 'its page is told'); assert.equal((await ask(s.url, '/api/state?film=neu')).status, 404); page.close();
  });

  it('a note reaches the log and every page', async () => {
    const page = await open(s), { state } = await done(s, '/api/note', { film: 'mini', text: 'Die Karte ist zu klein.', about: 's01.tall' }); assert.equal(state.notes.at(-1)!.text, 's01.tall: Die Karte ist zu klein.'); assert.equal(state.notes.at(-1)!.who, 'you'); await until(() => last(page).notes.length === state.notes.length, 'the note on the page'); page.close();
  });

  it('approving needs the PIN', async () => {
    for (const x of ['s01.tall', 's01.wide', 's02.tall', 's02.wide']) put(t, `stills/${x}.png`, screen(90, 160));
    const one = await open(s), two = await open(s), seen = (what: string, item: string, x = last(one)) => x.approvals.find(a => a.what === what && a.item === item)!.seen;
    const none = await post(s, '/api/approve', { film: 'mini', pin: PIN, items: [{ what: 'plan', item: 'plan', seen: seen('plan', 'plan') }] }); assert.equal(none.status, 422); assert.equal(none.json().error.code, 'no-key');
    assert.equal((await post(s, '/api/key', { film: 'mini', pin: '12', name: 'Test' })).status, 422); assert.equal((await done(s, '/api/key', { film: 'mini', pin: PIN, name: 'Test' })).state.key, true);
    const plan = { film: 'mini', items: [{ what: 'plan' as const, item: 'plan', seen: seen('plan', 'plan') }] };
    const wrong = await post(s, '/api/approve', { ...plan, pin: WRONG }); assert.equal(wrong.status, 403); assert.equal(wrong.json().error.code, 'wrong-pin'); assert.equal(existsSync(file(t, 'approved.json')), false);
    assert.equal((await post(s, '/api/approve', { ...plan, pin: PIN }, { 'x-studio-token': 'x' })).status, 403); assert.equal(existsSync(file(t, 'approved.json')), false);
    const { state } = await done(s, '/api/approve', { ...plan, pin: PIN }); assert.equal(state.approvals.find(a => a.what === 'plan')!.state, 'ok');
    for (const page of [one, two]) await until(() => last(page).approvals.find(a => a.what === 'plan')!.state === 'ok', 'both pages know it');
    const stills = ['s01.tall', 's01.wide', 's02.tall', 's02.wide'].map(item => ({ what: 'still' as const, item, seen: seen('still', item, state) })); assert.ok(stills.every(x => x.seen));
    const both = await done(s, '/api/approve', { film: 'mini', pin: PIN, items: stills }); assert.deepEqual(both.state.approvals.filter(a => a.what === 'still').map(a => a.state), ['ok', 'ok', 'ok', 'ok']);
    put(t, 'stills/s01.tall.png', screen(90, 170)); const late = await post(s, '/api/approve', { film: 'mini', pin: PIN, items: [stills[0]!] }); assert.equal(late.status, 409); assert.equal(late.json().error.code, 'changed'); assert.ok(late.json().state, 'with the state that the person has to look at now');
    const back = await done(s, '/api/revoke', { film: 'mini', pin: PIN, what: 'plan', item: 'plan' }); assert.equal(back.state.approvals.find(a => a.what === 'plan')!.state, 'open'); assert.equal((await post(s, '/api/revoke', { film: 'mini', pin: PIN, what: 'plan', item: 'plan' })).status, 422);
    for (let i = 0; i < 5; i++) assert.equal((await post(s, '/api/approve', { ...plan, pin: WRONG })).status, 403); assert.equal((await post(s, '/api/approve', { ...plan, pin: PIN })).status, 429); assert.ok(!readFile(file(t, 'events.jsonl')).includes(PIN)); one.close(); two.close();
  });

  it('with the last still the checks of a finished draft go on by themselves', async () => {
    const own = await makeRoot(), z = await startStudio(own.root, { home: own.home, port: 0, run: slow }), n = calls.length, all = ['s01.tall', 's01.wide', 's02.tall', 's02.wide'];
    try {
      for (const x of all) put(own, `stills/${x}.png`, screen(90, 160)); const { print: of } = await draft(own, Buffer.from('a film'));
      const checks = (still: string) => put(own, 'out/mini-tall-de-draft.checks.json', JSON.stringify({ print: of, checks: ['start', 'beat', 'pace', 'read', 'kit', 'loud', 'order', 'safe', 'still', 'facts'].map((id, i) => ({ n: i + 1, id, name: id, state: id === 'still' ? still : 'ok', found: 'fine', items: [] })) }));
      checks('open'); await done(z, '/api/key', { film: 'mini', pin: PIN, name: 'Test' });
      const yes = async (what: 'plan' | 'still', items: string[]) => { const { approvals } = await stateNow(z); return (await done(z, '/api/approve', { film: 'mini', pin: PIN, items: items.map(item => ({ what, item, seen: approvals.find(a => a.what === what && a.item === item)!.seen })) })).state; };
      await yes('plan', ['plan']); assert.deepEqual((await yes('still', all.slice(0, 3))).jobs, [], 'one still is missing'); assert.equal(calls.length, n);
      const now = await yes('still', all.slice(3)); assert.deepEqual(now.jobs.map(j => [j.do, j.state, j.input]), [['check', 'running', {}]]); await until(() => calls[n], 'the check'); assert.deepEqual([calls[n]!.name, calls[n]!.input, calls[n]!.who], ['check', { film: 'mini' }, 'you']);
      checks('ok'); calls[n]!.end(); await until(() => calls.length === n + 1, 'nothing else'); assert.match((await stateNow(z)).next.text, /^Watch and listen to/);
      // Approved again, everything green: nothing starts. Something else is running: the approval counts all the same.
      put(own, 'stills/s01.tall.png', screen(90, 170)); await yes('still', ['s01.tall']); assert.equal(calls.length, n + 1);
      checks('open'); put(own, 'stills/s01.tall.png', screen(90, 180)); await done(z, '/api/job', { film: 'mini', do: 'voice' }); const busy = await yes('still', ['s01.tall']); assert.ok(busy.approvals.every(a => a.what !== 'still' || a.state === 'ok')); assert.deepEqual(busy.jobs.filter(j => j.state === 'running').map(j => j.do), ['voice']);
    } finally { await z.close(); await own.done(); }
  });

  it('opens a file of the film at its line, and only that', async m => {
    const box = join(t.home, 'mit Leerzeichen'), told = join(box, 'args.txt'), path = process.env.PATH; mkdirSync(box, { recursive: true }); const go = (name: string, line?: number) => post(s, '/api/open', { film: 'mini', file: name, ...(line ? { line } : {}) });
    try {
      process.env.PATH = box; const link = (await go('scenes/s01.js', 12)).json<Posts['/api/open']['answer']>(); assert.equal(link.opened, false); assert.match(link.link, /^vscode:\/\/file\/.*Eva%20M%C3%BCller\/Meine%20Filme%20\d+\/projects\/mini\/scenes\/s01\.js:12$/);
      for (const bad of ['../../package.json', join(t.root, 'package.json'), '/etc/passwd', 'scenes/nobody.js', '', '--help', 'scenes', 'projects/mini/../../package.json']) assert.equal((await go(bad)).status, 404, bad); assert.equal((await go('scenes/s01.js', '1; x' as unknown as number)).status, 400);
      if (WIN) { m.diagnostic('On Windows a script cannot stand in for the program `code`, so only the refusals and the link were tried, not the opening itself.'); return; }
      writeFileSync(join(box, 'code'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${told}"\n`); chmodSync(join(box, 'code'), 0o755); process.env.PATH = [box, path].join(delimiter);
      for (const name of ['scenes/s01.js', 'projects/mini/scenes/s01.js']) { assert.equal((await go(name, 7)).json<Posts['/api/open']['answer']>().opened, true); assert.equal(readFile(told), `--goto\n${file(t, 'scenes', 's01.js')}:7\n`); rmSync(told); }
      writeFileSync(join(box, 'code'), '#!/bin/sh\nexit 1\n'); assert.equal((await go('facts.md')).json<Posts['/api/open']['answer']>().opened, false);
    } finally { process.env.PATH = path; }
  });

  it('the product page cannot reach the studio', async m => {
    mkdirSync(file(t, 'site', 'dist', 'sub'), { recursive: true }); cpSync(join(t.root, 'brand', readdirSync(join(t.root, 'brand', 'fonts')).length ? 'fonts' : ''), file(t, 'site', 'dist', 'fonts'), { recursive: true }); const font = readdirSync(file(t, 'site', 'dist', 'fonts')).find(f => f.endsWith('.woff2'))!;
    put(t, 'site/dist/pic.png', screen(90, 60)); put(t, 'site/dist/style.css', `@font-face { font-family: Own; src: url(fonts/${font}); } h1 { font-family: Own; color: rgb(1, 2, 3); }`); put(t, 'site/dist/part.js', 'export const two = 2;'); put(t, 'site/dist/sub/index.html', '<!doctype html><p id="sub">Unterseite</p>');
    put(t, 'site/dist/index.html', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" crossorigin href="./style.css"><h1>Seite</h1><img src="./pic.png"><canvas width="90" height="60"></canvas><script type="module" crossorigin src="./main.js"></script>');
    put(t, 'site/dist/main.js', `import { two } from './part.js';
const out = { two }, tryIt = async (name, f) => { try { out[name] = await f(); } catch (e) { out[name] = 'no: ' + e.name; } };
await tryIt('font', async () => { await document.fonts.load('20px Own'); return document.fonts.check('20px Own') && [...document.fonts].every(f => f.status === 'loaded'); });
await tryIt('picture', async () => { const i = new Image(); i.src = new URL('pic.png', import.meta.url).href; await i.decode(); const c = document.querySelector('canvas').getContext('2d'); c.drawImage(i, 0, 0); return i.width; });
await tryIt('style', () => getComputedStyle(document.querySelector('h1')).color);
for (const path of ['/api/here', '/api/state?film=mini', '/', '/files/mini/script.json']) await tryIt(path, async () => (await fetch(path)).status);
await tryIt('write', async () => (await fetch('/api/note', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"film":"mini","text":"von der Seite"}' })).status);
await tryIt('parent', () => parent.studio.token); await tryIt('cookie', () => document.cookie); await tryIt('top', () => { top.location.href = 'about:blank'; return 'left'; });
document.body.dataset.out = JSON.stringify(out);`);
    const { page: site, notes } = await stateNow(s), browser = await openBrowser();
    try {
      const page = await browser.newPage(), said: string[] = []; page.on('console', c => said.push(c.text())); await page.goto(s.url);
      await page.evaluate(src => { const f = document.createElement('iframe'); f.src = src; document.body.append(f); }, site!.url); const frame = await until(() => page.frames().find(f => f.url().includes('/page/mini/')), 'the frame');
      const out = JSON.parse(await (await frame.waitForSelector('body[data-out]')).getAttribute('data-out') ?? '{}') as Record<string, unknown>; m.diagnostic(JSON.stringify(out));
      assert.deepEqual([out.two, out.font, out.picture, out.style], [2, true, 90, 'rgb(1, 2, 3)'], said.join('\n')); for (const x of ['/api/here', '/api/state?film=mini', '/', '/files/mini/script.json', 'write', 'parent', 'cookie', 'top']) assert.match(String(out[x]), /^no: /, x);
      assert.equal(new URL(page.url()).pathname, '/'); assert.equal((await stateNow(s)).notes.length, notes.length); await frame.goto(new URL('sub/', frame.url().split('?')[0]).href); assert.equal(await frame.textContent('#sub'), 'Unterseite');
    } finally { await browser.close(); }
    const base = (await ask(s.url, '/page/mini/')).head.location!; assert.ok(base); assert.equal((await ask(s.url, base)).status, 200); assert.equal((await ask(s.url, `${base}pic.png`, { head: { 'sec-fetch-site': 'cross-site', origin: 'null' } })).head['access-control-allow-origin'], '*');
    for (const path of [`${base}../../../files/mini/script.json`, `${base}..%2f..%2fpage.json`, `${base}../index.html`, `${base}sub`, base.replace(/.\/$/, '_/')]) assert.notEqual((await ask(s.url, path, { head: { 'sec-fetch-site': 'cross-site' } })).status, 200, path);
  });
});

// ---- the phone

describe('server for a phone', () => {
  let t: TestRoot, s: Studio;
  before(async () => { t = await makeRoot(); s = await startStudio(t.root, { home: t.home, port: 0, phone: true, run: slow }); });
  after(async () => { await s?.close(); await t.done(); });

  it('listens on this computer only', async m => {
    const outside = Object.values(networkInterfaces()).flat().find(x => x && !x.internal && x.family === 'IPv4')?.address ?? (process.platform === 'linux' ? '127.0.0.2' : '');
    const here = await startStudio(t.root, { home: t.home, port: 0, run: slow }), port = (x: Studio): number => +new URL(x.url).port;
    try { if (outside) { assert.equal(await refused(port(here), outside), true); assert.equal(await refused(port(s), outside), false); } else m.diagnostic('this computer has no network, so only its own address was tried'); assert.equal(await refused(port(here)), false); } finally { await here.close(); }

    // There nothing can be read without the token, and only three things can be done with it.
    const page = await stateNow({ ...s, url: s.url }).then(() => 'open', () => 'closed'); assert.equal(page, 'closed');
    for (const path of ['/', '/?k=wrong', '/api/here', '/api/state?film=mini', '/api/live?film=mini', '/files/mini/assets/screen.png', '/kit/brand/brand.json', '/engine/player.ts', '/ui/main.tsx', '/page/mini/', '/@vite/client', '/render/stage.html']) { const a = await ask(s.url, path); assert.equal(a.status, 403, path); assert.doesNotMatch(a.body.toString(), new RegExp(s.token)); }
    const first = await ask(s.url, `/?k=${s.token}`), cookie = first.head['set-cookie']![0]!; assert.equal(first.status, 200); assert.match(first.body.toString(), /"phone":true/); assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Strict/i); assert.ok(!cookie.includes(s.token), 'the cookie alone must not be able to write');
    const head = { cookie: cookie.split(';')[0]! }; for (const path of ['/', '/api/state?film=mini', '/files/mini/assets/screen.png', '/engine/player.ts']) assert.equal((await ask(s.url, path, { head })).status, 200, path); assert.equal((await ask(s.url, '/api/here', { head })).status, 403);
    assert.equal((await ask(s.url, '/api/state?film=mini', { head })).json<StudioState>().phone, true); assert.equal((await ask(s.url, '/', { head: { ...head, host: '192.168.1.20:4410' } })).status, 200); assert.equal((await ask(s.url, '/', { head: { ...head, host: 'rebound.example.org:4410' } })).status, 403);
    const old = [readFile(file(t, 'edit.json')), readFile(file(t, 'events.jsonl'))], write = { 'x-studio-token': s.token, origin: s.url, ...head };
    for (const [path, body] of Object.entries({ '/api/op': { film: 'mini', ops: [music(0.1)], base: {} }, '/api/job': { film: 'mini', do: 'export' }, '/api/stop': { job: 1 }, '/api/key': { film: 'mini', pin: PIN, name: 'x' }, '/api/open': { film: 'mini', file: 'facts.md' } })) { const a = await ask(s.url, path, { body, head: write }); assert.equal(a.status, 403, path); assert.equal(a.json().error.code, 'phone', path); }
    assert.deepEqual([readFile(file(t, 'edit.json')), readFile(file(t, 'events.jsonl'))], old); assert.equal(calls.some(c => alive(c.pid)), false);
    assert.equal((await ask(s.url, '/api/note', { body: { film: 'mini', text: 'Vom Telefon.' }, head })).status, 403, 'the cookie is not enough'); assert.equal((await ask(s.url, '/api/note', { body: { film: 'mini', text: 'Vom Telefon.' }, head: write })).status, 200); assert.equal((await ask(s.url, '/api/approve', { body: { film: 'mini', pin: PIN, items: [{ what: 'plan', item: 'plan', seen: 'x' }] }, head: write })).json().error.code, 'no-key');
    const live = await open(s, 'mini', head); assert.equal(last(live).phone, true); live.close();
  });

  it('two studios for the same film write one line about a change', async () => {
    const two = await startStudio(t.root, { home: t.home, port: 0, run: slow }), before = lines(t).length;
    try { appendFileSync(file(t, 'facts.md'), '- F8: Neu. | source: test\n'); await until(() => lines(t).length > before, 'the line'); await sleep(900); assert.deepEqual(lines(t).slice(before), ['facts.md was changed outside of the studio']); } finally { await two.close(); }
  });

  it('finds the address a phone can reach', () => {
    const v4 = (address: string, internal = false) => [{ address, internal, family: 'IPv4', netmask: '', mac: '', cidr: null }] as NonNullable<ReturnType<typeof networkInterfaces>[string]>;
    assert.deepEqual(phoneAddresses({ lo: v4('127.0.0.1', true), docker0: v4('172.17.0.1'), 'br-12ab': v4('172.18.0.1'), 'vEthernet (WSL)': v4('172.29.96.1'), tailscale0: v4('100.101.1.2'), utun3: v4('10.8.0.2'), eth0: v4('10.0.0.5'), WLAN: v4('192.168.178.20') }), ['192.168.178.20', '10.0.0.5']);
    assert.deepEqual(phoneAddresses({ en0: [...v4('169.254.3.4'), { address: 'fe80::1', internal: false, family: 'IPv6', netmask: '', mac: '', cidr: null, scopeid: 1 }], docker0: v4('172.17.0.1') }), ['172.17.0.1'], 'better a strange one than none'); assert.deepEqual(phoneAddresses({ docker0: v4('172.17.0.1'), eth0: v4('192.0.2.7'), eth1: v4('10.1.2.3') }), ['10.1.2.3', '192.0.2.7'], 'some networks give out public addresses'); assert.deepEqual(phoneAddresses({ lo: v4('127.0.0.1', true) }), []);
  });

  it('the picture for the camera has every point in its place', () => {
    // When this was written, 108 texts of all five sizes gave the same points as the encoder of the package qrcode-terminal. This is the print of one of them.
    const rows = qr('http://192.168.178.123:4410/?k=abcdefghjkmn'), n = rows.length, eye = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
    assert.equal(n, 29); assert.ok(rows.every(r => r.length === n)); assert.equal(print(rows.map(r => r.map(Number).join(''))), '72be4c2621b74f80'); const part = (x: number, y: number) => eye.map((_, i) => rows[y + i]!.slice(x, x + 7).map(Number).join('')); for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) assert.deepEqual(part(x!, y!), eye);
    assert.throws(() => qr('x'.repeat(107)), /too long/);
  });
});

// ---- starting and ending

describe('starting the studio', () => {
  let t: TestRoot; before(async () => { t = await makeRoot(); process.env.CI = 'true'; }); after(() => t.done());                    // CI: whoever runs this file in a terminal wants no browser
  // What a failed test leaves open would keep the whole run from ending.
  const left: (() => Promise<unknown>)[] = []; afterEach(async () => { for (const end of left.splice(0)) await end(); });
  const start = (port?: number, root = t.root) => {
    const said: string[] = [], stop = new AbortController(), ended = openStudio(root, { ...(port === undefined ? {} : { port }), say: l => { said.push(l); }, signal: stop.signal }).then(() => 'ended', (e: Error) => e.message); left.push(() => { stop.abort(); return ended; });
    return { said, ended, stop: () => stop.abort(), ready: () => until(() => said.find(l => /^studio(: ready| error:)/.test(l)), 'an answer') };
  };
  const end = (s: Server) => new Promise(r => { s.closeAllConnections(); s.close(r); }), server = (answer?: RequestListener): Server => { const s = createServer(answer); left.push(() => end(s)); return s; };
  const boot = async (port: number): Promise<string> => { try { return (await ask(`http://127.0.0.1:${port}`, '/api/state?film=mini')).json<StudioState>().boot; } catch { return ''; } };

  it('one studio per folder', async m => {
    const port = await freePort(), one = start(port); assert.equal(await one.ready(), `studio: ready http://localhost:${port}/`); assert.deepEqual(one.said.slice(0, 2), ['studio: starting', `studio: ready http://localhost:${port}/`]);
    const two = start(port); assert.equal(await two.ready(), `studio: ready http://localhost:${port}/`); const first = await boot(port); await sleep(700); assert.equal(await boot(port), first, 'the second one waits');
    const from = performance.now(); one.stop(); let now = ''; while (!now || now === first) { now = await boot(port); assert.ok(performance.now() - from < 15_000); await sleep(10); } m.diagnostic(`taken over after ${Math.round(performance.now() - from)} ms`);
    assert.equal(await one.ended, 'ended'); assert.deepEqual(two.said.filter(l => l.startsWith('studio')), ['studio: starting', `studio: ready http://localhost:${port}/`]);
    const other = await makeRoot(), three = start(port, other.root); assert.match(await three.ready(), new RegExp(`^studio error: .*${port}`)); assert.match(await three.ended, new RegExp(String(port))); two.stop(); assert.equal(await two.ended, 'ended'); await other.done(); assert.equal(await refused(port), true);
    // A second start can also be ended while it waits.
    const a = start(port); await a.ready(); const b = start(port); await b.ready(); b.stop(); assert.equal(await b.ended, 'ended'); a.stop(); assert.equal(await a.ended, 'ended');
  });

  it('is found by somebody who only asks where it is', async () => {
    const port = await freePort(), other = await makeRoot(), one = start(port); assert.equal(await studioAt(t.root, port), undefined); await one.ready();
    assert.deepEqual([await studioAt(t.root, port), await studioAt(other.root, port)], [port, undefined], 'only the studio of this folder'); one.stop(); await one.ended; assert.equal(await studioAt(t.root, port), undefined); await other.done();
  });

  it('a foreign program on the port: the next free one, or an error if the port was named', async () => {
    const first = await freePort(), foreign = server((_, r) => { r.end('hello'); }).listen(first, '127.0.0.1'); await new Promise(r => foreign.once('listening', r)); const list = Array.from({ length: 10 }, (_, i) => first + i), http = server(), o = { host: '127.0.0.1', root: t.root };
    await takePort(http, { ...o, ports: list }); const { port } = http.address() as AddressInfo; assert.ok(port > first && port < first + 10); await end(http);
    await assert.rejects(takePort(server(), { ...o, ports: [first] }), (e: Error & { fix?: string; code?: string }) => { assert.match(e.message, new RegExp(`${first}.*another program`)); assert.ok(e.fix); return true; }); await end(foreign);
    // The studio of this folder may have had to take another port. It is found there as well, although the first one is free by now.
    const second = await startStudio(t.root, { home: t.home, port: await freePort() }), there = +new URL(second.url).port, next = server(), said: number[] = [], waiting = takePort(next, { ...o, ports: [first, there], waits: p => { said.push(p); } });
    try { await until(() => said.length, 'the other studio', 8000); assert.deepEqual([said, next.listening], [[there], false]); } finally { await second.close(); await waiting; said.push((next.address() as AddressInfo).port); await end(next); } assert.deepEqual(said, [there, there]);
    // One that is just starting or ending may not answer yet. It is asked again before it counts as another program.
    let times = 0; const busy = server((_, r) => { if (++times < 4) r.destroy(); else r.end(JSON.stringify({ root: realRoot(t.root) })); }).listen(first, '127.0.0.1'); await new Promise(r => busy.once('listening', r)); said.length = 0;
    const after = takePort(next, { ...o, ports: [first], waits: p => { said.push(p); } }), ends = new Promise(r => { void until(() => said.length, 'the busy studio', 8000).catch(() => {}).then(() => end(busy)).then(r); }); try { await after; } finally { await ends; await end(next); } assert.deepEqual(said, [first]);
    // A program that takes the connection and never answers is a foreign one, too.
    const silent = server(() => {}).listen(first, '127.0.0.1'); await new Promise(r => silent.once('listening', r)); await assert.rejects(takePort(server(), { ...o, ports: [first] }), /another program/);
  });

  it('does not take a port where a browser would meet another program', async test => {
    // Windows and macOS give out 127.0.0.1 although another program has this port on all addresses. Linux only does that if both agree to it.
    const both = process.platform === 'linux' ? { reusePort: true } : {}, all = process.platform === 'linux' ? '127.0.0.1' : '0.0.0.0';
    const foreign = (at: ListenOptions) => new Promise<Server>((ok, bad) => { const s = server((_, r) => { r.end('hello'); }).once('error', bad).listen(at, () => ok(s)); });
    const goesOn = async (first: number): Promise<boolean> => { const http = server(), listen = http.listen.bind(http); http.listen = ((port: number, host: string) => listen({ port, host, ...both })) as typeof http.listen; await takePort(http, { host: '127.0.0.1', root: t.root, ports: [first, first + 1, first + 2, first + 3] }); const { port } = http.address() as AddressInfo; await end(http); return port !== first; };
    const one = await freePort(), wide = await foreign({ port: one, host: all, ...both }); assert.equal(await goesOn(one), true, 'another program has this port on all addresses'); await end(wide); assert.equal(await goesOn(one), false, 'and now it is free');
    // 0 is any free port. Whoever asks at 0 with Node ends up at 80, where many computers have a web server.
    await foreign({ port: 80, host: '127.0.0.1' }).catch(() => {}); await takePort(server(), { host: '127.0.0.1', root: t.root, ports: [0] });
    // `localhost` is also ::1, and a browser asks there first.
    const two = await freePort(), second = await foreign({ port: two, host: '::1' }).catch(() => null); if (!second) { test.diagnostic('This computer has no ::1, so the second address of localhost was not tried.'); return; }
    assert.equal(await goesOn(two), true, 'another program has the second address of localhost');
  });

  it('opens a browser only for a person who can see it', () => {
    const on = { DISPLAY: ':0' }, yes = (env: NodeJS.ProcessEnv, tty = true, platform: NodeJS.Platform = 'linux') => wantsBrowser(env, tty, platform);
    assert.equal(yes(on), true); assert.equal(yes({ WAYLAND_DISPLAY: 'wayland-0' }), true); assert.equal(yes({}, true, 'win32'), true); assert.equal(yes({}, true, 'darwin'), true);
    for (const [env, tty] of [[{}, true], [on, false], [{ ...on, TERM_PROGRAM: 'vscode' }, true], [{ ...on, AI_AGENT: 'x' }, true], [{ ...on, CI: 'true' }, true], [{ ...on, SSH_CONNECTION: 'x' }, true]] as const) assert.equal(yes(env, tty), false, JSON.stringify(env));
  });

  it('names the firewall to everybody with a phone, and on Windows before it asks', async m => {
    if (!phoneAddresses(networkInterfaces()).length) { m.skip('this computer is in no network'); return; }
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const said: string[] = [], stop = new AbortController(), ended = openStudio(t.root, { phone: true, port: await freePort(), platform, say: l => { said.push(l); }, signal: stop.signal }); left.push(() => { stop.abort(); return ended; });
      await until(() => said.some(l => l.includes('not encrypted')), 'the last line'); stop.abort(); await ended; const at = (what: RegExp): number => said.findIndex(l => what.test(l)), ready = at(/^studio: ready http:\/\/[\d.]+:\d+\/\?k=/);
      assert.equal(at(/^Windows may ask now whether "Node\.js JavaScript Runtime" may use the network\..*private networks/), platform === 'win32' ? 1 : -1, `${platform}: ${said.join('\n')}`); assert.ok(ready === (platform === 'win32' ? 2 : 1), 'the question appears when the studio starts, so the sentence comes before');
      assert.match(said[at(/^If it does not open/)]!, /firewall on this computer can be in the way/, 'also with only one address'); assert.ok(at(/^If it does not open/) > ready);
    }
  });

  it('says the new address if another program was faster at the old one', async () => {
    // Stands in for a studio of this folder, and then for the program that has taken its port at once.
    let port = 4409, answer = JSON.stringify({ root: realRoot(t.root) }); const old = server((_, r) => { r.end(answer); }), taken = () => new Promise<boolean>(ok => { old.once('error', () => ok(false)).listen(port, '127.0.0.1', () => ok(true)); }); while (!(await taken())) port--;
    const next = start(); assert.equal(await next.ready(), `studio: ready http://localhost:${port}/`); answer = 'hello'; const now = await until(() => next.said.filter(l => l.startsWith('studio: ready'))[1], 'the new address'), { port: other } = new URL(now.split(' ').at(-1)!); assert.notEqual(+other, port); assert.ok(await boot(+other), now);
  });

  it('shows the page to a person, also if the studio already runs', { skip: WIN && 'rundll32 is a part of Windows, nothing can stand in for it' }, async () => {
    const box = join(t.home, 'Browser'), shown = join(box, 'shown.txt'), { env, stdin, stderr } = process, terminal = [stdin.isTTY, stderr.isTTY], port = await freePort(), list = (): string[] => (existsSync(shown) ? readFile(shown).trim().split('\n') : []);
    mkdirSync(box); for (const name of ['open', 'xdg-open']) { writeFileSync(join(box, name), `#!/bin/sh\necho "$1" >> "${shown}"\n`); chmodSync(join(box, name), 0o755); }
    try {
      process.env = { PATH: [box, env.PATH].join(delimiter), DISPLAY: ':0', STUDIO_HOME: t.home }; stdin.isTTY = stderr.isTTY = true;
      const one = start(port); await one.ready(); await until(() => list().length === 1, 'the browser', 5000); const first = await boot(port), two = start(port); await two.ready(); await until(() => list().length === 2, 'the browser after the second start', 5000);
      // Going on is no reason to show it again. And VS Code shows it itself.
      one.stop(); for (const last = Date.now() + 15_000; [first, ''].includes(await boot(port)); await sleep(10)) assert.ok(Date.now() < last, 'the second one goes on');
      process.env.TERM_PROGRAM = 'vscode'; await start(port).ready(); await sleep(300); assert.deepEqual(list(), Array(2).fill(`http://localhost:${port}/`));
    } finally { process.env = env; [stdin.isTTY, stderr.isTTY] = terminal as [boolean, boolean]; }
  });

  it('says what is wrong when it cannot start', async () => {
    const empty = await makeRoot('empty'), s = await startStudio(empty.root, { home: empty.home, port: 0 }); try { const a = await ask(s.url, '/'); assert.equal(a.status, 200); assert.match(a.body.toString(), /"film":""/, 'a folder without a film has a page, too'); } finally { await s.close(); await empty.done(); }
    const said: string[] = []; await assert.rejects(openStudio(t.root, { port: 4400, film: 'nobody', say: l => { said.push(l); } }), /nobody/); assert.match(said.at(-1)!, /^studio error: .*nobody/); assert.equal(said.length, 2);
    const own = await makeRoot(), stop = new AbortController(); put(own, 'edit.json', '{'); said.length = 0;
    const ended = openStudio(own.root, { port: await freePort(), film: 'mini', say: l => { said.push(l); }, signal: stop.signal }).catch(() => {}); await until(() => said.length > 1, 'an answer'); stop.abort(); await ended; await own.done(); assert.match(said[1]!, /^studio: ready .*\?film=mini$/, 'the page tells what is broken, and goes on as soon as it is repaired');
  });

  it('closes completely', async () => {
    const app = pathToFileURL(join(import.meta.dirname, '../server/app.ts')).href, code = `
      const { startStudio } = await import(${JSON.stringify(app)}), { spawn } = await import('node:child_process'), { appendFileSync } = await import('node:fs'), { get } = await import('node:http');
      let child; const run = (n, i, c) => new Promise(ok => { child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); c.signal.addEventListener('abort', () => child.kill('SIGKILL')); child.on('close', () => ok({ ok: false, text: 'Stopped.' })); });
      const s = await startStudio(${JSON.stringify(t.root)}, { home: ${JSON.stringify(t.home)}, port: 0, run });
      await new Promise(ok => get(s.url + '/api/live?film=mini', r => r.once('data', ok).on('error', () => {})).on('error', () => {})); get(s.url + '/api/mix?film=mini&lang=de').on('error', () => {});
      const job = await fetch(s.url + '/api/job', { method: 'POST', headers: { 'x-studio-token': s.token, origin: s.url }, body: '{"film":"mini","do":"export"}' }); while (!child) await new Promise(r => setTimeout(r, 10));
      appendFileSync(${JSON.stringify(file(t, 'facts.md'))}, '\\n'); const from = performance.now(); await s.close(); const ms = Math.round(performance.now() - from); let gone = false; try { process.kill(child.pid, 0); } catch { gone = true; }
      console.log(JSON.stringify({ status: job.status, port: +new URL(s.url).port, ms, gone, left: process.getActiveResourcesInfo().filter(x => /FSEvent|TCP|Process/.test(x)) }));`;
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { timeout: 90_000 }), said = JSON.parse(stdout.trim().split('\n').at(-1)!) as { status: number; port: number; ms: number; gone: boolean; left: string[] };
    assert.deepEqual([said.status, said.gone, said.left], [200, true, []], stdout); assert.equal(await refused(said.port), true);       // and the program has ended by itself, otherwise execFile would have stopped it
  });

  it('is quick enough to be asked after every change', async m => {
    const o = { home: t.home, phone: false, jobs: [], boot: 'x', rev: 1 }, took: number[] = []; for (let i = 0; i < 8; i++) { const to = (10 + i) / 100; await applyOps(t.root, 'mini', [music(to)], { who: 'you' }); const from = performance.now(), x = await stateOf(t.root, 'mini', o); took.push(performance.now() - from); assert.equal(x.edit.volume.music, to); }
    m.diagnostic(`a state takes ${took.map(x => Math.round(x)).join(', ')} ms`); assert.ok(took.sort((a, b) => a - b)[2]! < 1000);
  });
});

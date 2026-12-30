// Photographs the real product. assets/shots.json says which page, how large, what to click, and which part of it.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Browser, BrowserContext, ElementHandle, Frame, Locator, Page, Request } from 'playwright-core';
import { build } from 'vite';
import type { Asset, Edge, Lang, Words } from '../engine/types.ts';
import { locked, replaceFiles } from '../project/events.ts';
import { readJson, toText } from '../project/json.ts';
import { inside, StudioError, toUrlPath } from '../project/paths.ts';
import type { PhotoWords, Project } from '../project/read.ts';
import { send, TYPES } from '../server/files.ts';
import { isOurName, PHOTOGRAPHER } from '../server/guard.ts';
import { openBrowser } from './browser.ts';
import { crop, outdated, type Area } from './sheet.ts';

export type Step = { click: string } | { type: string; into: string } | { press: string } | { wait: number | string };   // wait: seconds, or until something is there
export interface Shot {
  id: string; url: string; size: [number, number]; scale: number; select?: string; clip?: [number, number, number, number];         // clip: left, top, width, height in the window
  around?: string | string[]; width?: number;       // around: words that can be read on the page, the photo shows the smallest box that holds all of them. width: that box is made so wide first, as in a narrower window
  steps?: Step[]; hide?: string[]; product?: boolean; fact?: string | string[];      // hide: what does not appear in the photo. fact: where its words come from
}
export interface ShotList { version: 1; build?: { entry: string; out: string }; shots: Shot[] }                          // build: puts a program into one file before its page is opened
type Target = { href: string } | { dir: string; page: string };                       // on the web, or a file of this repository

/** Milliseconds: for loading a page, until something has to be there or has to rest, and until a page counts as stuck. The last one is longer than any step can take. */
export const WAIT = { page: 30_000, rest: 5000, stuck: 45_000 };
const MOST = 64_000_000;                                                             // pixels of a photo. With some hundred million the browser hands out an empty picture and says nothing
const PARTS = ['document', 'script', 'stylesheet', 'font', 'image'];                 // what a page is made of, and what it is not complete without

/** `cut`: the page is wider than its window, so the photo leaves out what stands on the right. `warn`: a sentence that whoever asked for the photo has to read. */
export interface Taken extends Asset { cut?: { page: number; window: number }; warn?: string }

/** Takes all photos of the list, or only these, and enters them in assets.json, and what can be read in them in words.json. If one fails, nothing is changed. */
export async function shoot(p: Project, ids: string[] = [], wait = WAIT): Promise<Taken[]> {
  const list = readList(p), unknown = ids.find(id => !list.shots.some(s => s.id === id));
  if (unknown !== undefined) throw new StudioError('no-shot', `assets/shots.json has no shot "${unknown}". It has ${list.shots.map(s => s.id).join(', ')}.`);
  const shots = list.shots.filter(s => !ids.length || ids.includes(s.id)).map(s => ({ ...s, target: targetOf(p.root, s) }));
  if (list.build) await bundle(p.root, list.build);

  const taken: Photo[] = [], open: { dir?: Opened; href?: Opened } = {};
  try {
    for (const { target, ...shot } of shots) {
      const { browser, name, warn } = open['href' in target ? 'href' : 'dir'] ??= await browserFor(target);
      taken.push({ ...await photograph(browser, name, p.root, shot, target, p.script.lang, wait), warn });
    }
  } finally { for (const { browser } of Object.values(open)) await browser.close(); }
  const pictures = (await crop(taken)).map((png, i) => ({ file: join(p.dir, 'assets', `${shots[i]!.id}.png`), png })), changed = await outdated(pictures);

  return locked(p.dir, async () => {                                                  // assets.json is read only now, because others may have entered photos in the meantime
    const file = join(p.dir, 'assets', 'assets.json'), all = existsSync(file) ? readJson<{ version: 1; assets: Asset[] }>(file) : { version: 1 as const, assets: [] }, today = new Date().toLocaleDateString('sv');
    const made = shots.map((shot, i): Asset => {
      const old = { ...all.assets.find(a => a.id === shot.id) }, { part, round } = taken[i]!; for (const k of ['frames', 'words', 'round', 'product', 'fact'] as const) delete old[k];       // shots.json says what the photo is. What somebody has added in a field of their own stays
      return { ...old, id: shot.id, file: `${shot.id}.png`, w: part[2], h: part[3], ...(round ? { round } : {}), source: `${shot.url}, ${today}`, ...(shot.product === undefined ? {} : { product: shot.product }), ...(shot.fact === undefined ? {} : { fact: shot.fact }) };
    });
    const assets = [...all.assets.map(a => made.find(m => m.id === a.id) ?? a), ...made.filter(m => !all.assets.some(a => a.id === m.id))];
    const read = join(p.dir, 'assets', 'words.json'), old = existsSync(read) ? readJson<PhotoWords>(read) : null;
    const each = <T>(before: Record<string, T> | undefined, now: (t: Photo) => T): Record<string, T> => Object.fromEntries(assets.flatMap(({ id }) => { const i = shots.findIndex(s => s.id === id), v = i < 0 ? before?.[id] : now(taken[i]!); return v ? [[id, v]] : []; }));
    const photos = each(old?.photos, t => t.words), boxes = each(old?.boxes, t => t.boxes);
    await replaceFiles([...pictures.filter((_, i) => changed[i]).map((x): [string, Buffer] => [x.file, x.png]), [read, toText({ version: 1, photos, boxes } satisfies PhotoWords)], [file, toText({ ...all, assets })]]);
    return made.map((a, i): Taken => { const { words, boxes, wide, warn } = taken[i]!, window = shots[i]!.size[0]; return { ...a, words, boxes, ...(wide > window ? { cut: { page: wide, window } } : {}), ...(warn ? { warn } : {}) }; });
  });
}

// ---- shots.json

const GUIDE = 'Every field is explained in .claude/skills/make-film/photos.md.', EXAMPLE = '{ "id": "start", "url": "https://example.org/", "size": [1440, 900], "scale": 2 }';
const FIELDS: (keyof Shot)[] = ['id', 'url', 'size', 'scale', 'select', 'around', 'width', 'clip', 'steps', 'hide', 'product', 'fact'];
const STEPS: Record<string, string[]> = { click: ['string'], type: ['string', 'into'], press: ['string'], wait: ['string', 'number'] };

function readList(p: Project): ShotList {
  const file = join(p.dir, 'assets', 'shots.json');
  if (!existsSync(file)) throw new StudioError('no-shots', `The film "${p.film}" has no assets/shots.json. That file says which screens are photographed.`, `Create projects/${p.film}/assets/shots.json with { "version": 1, "shots": [${EXAMPLE}] }. ${GUIDE}`);
  const list = readJson<ShotList>(file), bad = (text: string) => new StudioError('bad-shots', `assets/shots.json: ${text}`, `Correct projects/${p.film}/assets/shots.json. ${GUIDE}`), extra = Object.keys(list ?? {}).find(k => !['version', 'build', 'shots'].includes(k));
  if (!Array.isArray(list?.shots)) throw bad(`there is no list "shots". An entry looks like ${EXAMPLE}.`);
  if (extra) throw bad(`"${extra}" is unknown. Beside "shots" there can be "version" and "build".`);
  if (!list.shots.length) throw bad(`the list "shots" is empty. An entry looks like ${EXAMPLE}.`);
  for (const [i, s] of list.shots.entries()) {
    const wrong = mistakeIn(s); if (wrong) throw bad(`shot ${s?.id ? `"${s.id}"` : i + 1}: ${wrong}`);
    if (list.shots.findIndex(x => x.id === s.id) !== i) throw bad(`the name "${s.id}" is there twice.`);
  }
  if (list.build) {
    const { entry, out } = list.build, ok = (f: unknown): f is string => typeof f === 'string' && !isAbsolute(f) && inside(p.root, resolve(p.root, f));
    if (!ok(entry) || !existsSync(resolve(p.root, entry))) throw bad(`"build" needs an "entry" that exists in this repository, not ${JSON.stringify(entry)}.`);
    if (!ok(out) || extname(out) !== '.js' || resolve(p.root, out) === resolve(p.root, entry) || !allowed(p.root, out)) throw bad(`"build" needs an "out" that ends in .js and lies in this repository, but not in studio or node_modules, for example "demo-app/dist/app.js", not ${JSON.stringify(out)}.`);
    if (!replaceable(p.root, out)) throw bad(`"build" would replace ${out}, and that file does not say that the studio has made it. Delete it yourself if nobody needs it, or choose another name for "out".`);
  }
  return list;
}

const MARK = '// Made by the video studio';

/** Whether this name is free or belongs to a built file: one in a folder called dist, or one with the mark of the studio in its first line, or in the second one if the program begins with #!. */
const replaceable = (root: string, out: string): boolean => {
  const file = resolve(root, out); if (!existsSync(file)) return true;
  return statSync(file).isFile() && (dirname(out).split(/[\\/]/).includes('dist') || readFileSync(file, 'utf8').split('\n', 2).some(line => line.startsWith(MARK)));
};

/** Whether a program may be built in this place. What counts is where it really lands, also through links. */
function allowed(root: string, out: string): boolean {
  const file = resolve(root, out), home = realpathSync(root); let there = file; while (!existsSync(there)) there = dirname(there);
  const real = join(realpathSync(there), relative(there, file)), folders = relative(home, dirname(real)).toLowerCase().split(sep);        // Windows and Mac do not tell Studio from studio
  return inside(home, real) && !folders.includes('node_modules') && folders[0] !== 'studio';
}

/** What is wrong with an entry, or null. */
function mistakeIn(s: Shot): string | null {
  if (typeof s !== 'object' || !s) return `an entry looks like ${EXAMPLE}.`;
  const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(Number.isFinite), extra = Object.keys(s).find(k => !(FIELDS as string[]).includes(k));
  if (extra) return `"${extra}" is unknown. An entry can have ${FIELDS.join(', ')}.`;
  if (typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(s.id)) return `it needs an "id" of letters, digits and hyphens${s.id ? `, not ${JSON.stringify(s.id)}` : ''}.`;
  if (typeof s.url !== 'string' || !s.url) return '"url" is missing: a full address, or a file or folder of this repository.';
  if (!numbers(s.size, 2) || !s.size.every(v => Number.isInteger(v) && v >= 1 && v <= 4000)) return '"size" is width and height of the window in whole pixels, at most 4000, for example [1440, 900].';
  if (!(Number.isInteger(s.scale) && s.scale >= 1 && s.scale <= 6)) return '"scale" is a whole number from 1 to 6. With 2, the picture gets two pixels for each pixel of the page.';
  if (s.product !== undefined && typeof s.product !== 'boolean') return '"product" is true or false.';
  const names = (v: unknown): boolean => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && x);
  if (s.fact !== undefined && !(typeof s.fact === 'string' && s.fact) && !names(s.fact)) return '"fact" says where the words in the photo come from: "F1", several as a list, or "none" if they claim nothing.';
  if (s.hide !== undefined && !names(s.hide)) return '"hide" is a list of selectors, for example [".badge"]. What they find does not appear in the photo.';
  if (s.select !== undefined && (typeof s.select !== 'string' || !s.select)) return '"select" is the selector of an element, for example ".price".';
  if (s.around !== undefined && !(typeof s.around === 'string' && s.around) && !names(s.around)) return '"around" is a list of words that can be read on the page, for example ["Search", "Go"]. The photo shows the smallest box that holds all of them.';
  if (s.around !== undefined && (s.select !== undefined || s.clip)) return '"around" cannot be used together with "select" or "clip".';
  if (s.width !== undefined && !(Number.isInteger(s.width) && s.width >= 40 && s.width <= 4000)) return '"width" is a whole number of pixels from 40 to 4000.';
  if (s.width !== undefined && s.around === undefined && s.select === undefined) return '"width" belongs to the element that "around" or "select" finds. For a narrower window change "size".';
  if (s.select !== undefined && s.clip) return '"select" and "clip" cannot be used together.';
  if (s.clip !== undefined && !(numbers(s.clip, 4) && s.clip.every(Number.isInteger) && s.clip[0] >= 0 && s.clip[1] >= 0 && s.clip[2] >= 1 && s.clip[3] >= 1 && s.clip[0] + s.clip[2] <= s.size[0] && s.clip[1] + s.clip[3] <= s.size[1])) return `"clip" is left, top, width and height in whole pixels, inside the window of ${s.size.join(' x ')}.`;
  if (s.steps !== undefined && !Array.isArray(s.steps)) return '"steps" is a list, for example [{ "click": "text=Next" }, { "wait": 1 }].';
  for (const [i, step] of (s.steps ?? []).entries()) {
    const [first, ...more] = Object.keys(step ?? {}), kinds = STEPS[first ?? ''], second = kinds?.includes('into') ? ['into'] : [], v = step as Record<string, unknown>;
    if (!kinds || !kinds.includes(typeof v[first!]) || more.join() !== second.join() || (second.length && typeof v.into !== 'string')) return `step ${i + 1} is ${JSON.stringify(step)}. A step is { "click": "…" }, { "type": "text", "into": "…" }, { "press": "Enter" } or { "wait": … }.`;
    if (typeof v.wait === 'number' && !(v.wait >= 0 && v.wait <= 30)) return `step ${i + 1}: "wait" counts in seconds, 30 at most. It can also be a selector: then it waits until that is there.`;
  }
  return null;
}

// ---- where the page comes from

function targetOf(root: string, s: Shot): Target {
  const no = (text: string) => new StudioError('shot-url', `Shot "${s.id}": ${text}`);
  if (/^https?:/i.test(s.url)) {
    if (!URL.canParse(s.url)) throw no(`${s.url} is no address.`);
    const u = new URL(s.url);
    if (u.username || u.password) throw new StudioError('shot-secret', `Shot "${s.id}": the address contains a user name or password. shots.json is kept in git, so it must not hold any.`);
    return { href: u.href };
  }
  const [, path = '', rest = ''] = /^([^?#]*)(.*)$/s.exec(s.url)!, given = resolve(root, path), folder = existsSync(given) && statSync(given).isDirectory(), page = folder ? join(given, 'index.html') : given;
  if (isAbsolute(path) || /^[a-z][a-z\d+.-]*:/i.test(path) || !inside(root, page)) throw no(`"${s.url}" is neither an address with https:// nor a file in this repository.`);
  if (!existsSync(page) || !inside(realpathSync(root), realpathSync(page))) throw no(`the file ${toUrlPath(root, page)} does not exist in this repository.`);
  return { dir: dirname(page), page: `/${folder ? '' : encodeURIComponent(basename(page))}${rest}` };
}

/** Puts the program of the page into one file. */
async function bundle(root: string, b: { entry: string; out: string }): Promise<void> {
  const out = resolve(root, b.out), env = process.env.NODE_ENV;
  try {
    await build({
      configFile: false, envFile: false, root, publicDir: false, logLevel: 'silent', mode: 'production',
      define: { 'process.env.NODE_ENV': '"production"' }, oxc: { jsx: { runtime: 'automatic', development: false } },   // said here, because the server of the studio sets NODE_ENV to development
      build: { outDir: dirname(out), emptyOutDir: false, minify: false, modulePreload: false, rolldownOptions: { input: resolve(root, b.entry), output: { format: 'es', codeSplitting: false, entryFileNames: basename(out), banner: `${MARK} for its photos, and replaced each time. Do not edit it.` } } },
    });
  } catch (e) {
    const first = (e as { errors?: { message: string; loc?: { file?: string; line: number } }[] }).errors?.[0], at = first?.loc?.file;
    throw new StudioError('shot-build', `${b.entry} cannot be built. ${at ? `${inside(root, at) ? toUrlPath(root, at) : at}, line ${first.loc!.line}: ` : ''}${plain(first ?? e)}`);
  } finally { if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env; }
}

const PAGE_TYPES: Record<string, string> = { ...TYPES, '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.ico': 'image/x-icon' };

/** Hands out one folder, and the brand kit under /brand/. Only to this computer, and only while a photo is taken. */
export async function serveFolder(root: string, dir: string): Promise<{ url: string; close(): Promise<void> }> {
  const find = (address: string): string | null => {
    try {
      const parts = address.split('?')[0]!.split('/').slice(1).map(decodeURIComponent);
      if (!parts.at(-1)) parts[parts.length - 1] = 'index.html';
      if (parts.some(x => !x || x.startsWith('.') || /[\\/\0]/.test(x))) return null;
      const places: [string, string[]][] = [[dir, parts], ...(parts[0] === 'brand' ? [[join(root, 'brand'), parts.slice(1)] as [string, string[]]] : [])];
      for (const [base, names] of places) { const file = join(base, ...names); if (existsSync(file) && statSync(file).isFile() && inside(realpathSync(base), realpathSync(file))) return file; }
    } catch { /* no proper address */ }
    return null;
  };
  const http = createServer((req, res) => {
    if (!isOurName(req, false)) { res.writeHead(403, { 'content-type': 'text/plain' }).end('Not allowed'); return; }
    const file = find(req.url ?? '/');
    if (file) send(req, res, file, { 'content-type': PAGE_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' }); else res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  });
  await new Promise<void>((ok, bad) => { http.once('error', bad); http.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, async close() { http.closeAllConnections(); await new Promise(r => http.close(r)); } };
}

// ---- the photo

const readable = (address: string): string => { try { return decodeURIComponent(address); } catch { return address; } };

interface Photo { png: Buffer; part: Area; words: Words[]; boxes: Edge[]; wide: number; round: number; warn?: string | undefined }         // part: what belongs to the picture. wide: the page, if the photo should show all of it
interface Opened { browser: Browser; name: string; warn?: string }

const NET: [RegExp, string][] = [[/ERR_CONNECTION_REFUSED/, 'nothing answers there.'], [/ERR_NAME_NOT_RESOLVED/, 'there is no such address.'], [/ERR_CERT_/, 'the browser does not trust its certificate.']];

/** The first line of an error of the browser or of Vite as a sentence, without colours and without the names of their own parts. */
function plain(e: unknown): string {
  const text = (e as Error).message.replace(/\x1b\[[\d;]*m/g, '').trim(), why = /- (<.+>)(?: subtree)? intercepts pointer events|- (element is (?:not |outside ).+)/.exec(text), late = /Timeout ([\d.]+)ms exceeded/.exec(text), net = NET.find(([code]) => code.test(text));
  if (net) return net[1];
  if (late && !why) return `nothing happened for ${Math.round(+late[1]! / 1000)} seconds.`;
  return why ? (why[1] ? `${why[1]} lies on top of it.` : `the ${why[2]!.replace('not stable', 'still moving')}.`) : text.split('\n')[0]!.replace(/^(\[[\w:-]+\]:? |[\w.]+: (Error: )?)/, '').replace(/[.:\s]*$/, '.');   // the browser only says "timeout" there, and the reason stands in its log
}

/** The browser for a page, and how it introduces itself there. Programs from the web run in its sandbox, where the system allows one: root and some kinds of Linux do not. */
async function browserFor(target: Target): Promise<Opened> {
  const web = 'href' in target; let warn: string | undefined;
  const browser = await openBrowser(web).catch(e => {
    if (!web || e instanceof StudioError) throw e;
    warn = 'This system does not allow the sandbox of the browser, so pages from the web were opened without it: photograph only addresses that you trust.'; return openBrowser();
  });
  const page = await browser.newPage(), name = await page.evaluate(() => navigator.userAgent); await page.context().close();
  return { browser, name: `${name} ${PHOTOGRAPHER}`, ...(warn ? { warn } : {}) };
}

/** Opens the page in a fresh window without any login, works through the steps and takes the picture once nothing moves any more. */
async function photograph(browser: Browser, userAgent: string, root: string, s: Shot, target: Target, lang: Lang, wait: typeof WAIT): Promise<Photo> {
  const fail = (code: string, text: string, fix?: string) => new StudioError(code, `Shot "${s.id}": ${text}`, fix);
  const web = 'dir' in target ? await serveFolder(root, target.dir) : null, href = 'dir' in target ? web!.url + target.page : target.href;
  let context: BrowserContext | null = null, after = '', stuck = false;
  const watch = setTimeout(() => { stuck = true; context?.close().catch(() => {}); }, wait.stuck);       // some questions to a page have no time limit of their own, and a page in an endless loop never answers them
  try {
    context = await browser.newContext({ viewport: { width: s.size[0], height: s.size[1] }, deviceScaleFactor: s.scale, reducedMotion: 'reduce', locale: lang, userAgent });
    const page = await context.newPage(), loading = new Set<Request>(), missing: string[] = [], errors: string[] = [];
    page.on('pageerror', e => { errors.push(plain(e)); });
    page.on('request', r => { loading.add(r); }); page.on('requestfinished', r => { loading.delete(r); }); page.on('requestfailed', r => { loading.delete(r); });
    page.on('response', r => { if (web && 'dir' in target && r.status() >= 400 && r.url().startsWith(web.url) && PARTS.includes(r.request().resourceType())) missing.push(toUrlPath(root, join(target.dir, readable(new URL(r.url()).pathname)))); });
    const shows = async () => `The page shows ${JSON.stringify(await page.title() || (await page.innerText('body', { timeout: 1000 }).catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 60))}${errors.length ? ` and reports: ${errors[0]}` : '.'}`;
    const complete = () => { if (missing[0]) throw fail('shot-file', `the page needs ${missing[0]}, but that file does not exist.`, /\.m?js$/.test(missing[0]) ? 'If the program has to be built first, add "build": { "entry": "…", "out": "…" } to shots.json.' : undefined); };

    const answer = await page.goto(href, { waitUntil: 'load', timeout: wait.page }).catch(e => {
      const late = [...loading].find(r => PARTS.includes(r.resourceType()) && !(r.isNavigationRequest() && r.frame() === page.mainFrame()));
      throw late ? fail('shot-page', `${s.url} is not complete, because ${late.url()} does not arrive.`, 'Open the page in your own browser and see whether it loads to the end.') : fail('shot-page', `${s.url} cannot be opened: ${plain(e)}`, 'Check the address, and whether the program is running.');
    });
    if (answer && answer.status() >= 400) throw fail('shot-page', `${s.url} answers with ${answer.status()}. ${await shows()}`);
    await page.waitForLoadState('networkidle', { timeout: wait.rest }).catch(() => {});        // a page that keeps talking to its server gets a few seconds
    complete();

    const find = async (selector: string): Promise<Locator> => {
      const seen = (where: Page | Frame) => where.locator(selector).filter({ visible: true }).first(), el = seen(page);
      try { await el.waitFor({ timeout: wait.rest }); return el; } catch (e) {
        complete();
        for (const inner of page.frames().slice(1)) if (await seen(inner).isVisible().catch(() => false)) return seen(inner);        // in a page that is embedded in this one
        const there = await page.locator(selector).count().catch(() => -1);
        throw fail('shot-selector', there < 0 ? `"${selector}" is no selector the browser understands: ${plain(e)}` : `"${selector}" ${there ? 'is on the page, but not visible' : 'is not on the page'}. ${await shows()}`);
      }
    };
    /** The smallest box that one can see and that holds all these words. */
    const holding = async (words: string[]): Promise<Locator> => {
      for (const end = Date.now() + wait.rest; ;) {
        const lost = await page.evaluate(mark, words); if (lost === null) return page.locator('[data-studio-photo]').first();
        if (Date.now() > end) throw fail('shot-selector', `the page has no "${lost}" that one can see${words.length > 1 ? ', or not together with the other words' : ''}. ${await shows()}`);
        await page.waitForTimeout(200);
      }
    };
    const calm = async (el: Locator) => { await el.evaluate(settle, null, { timeout: wait.rest }); return el; };       // before a click or a photo of one element the browser waits until that rests
    for (const [i, step] of (s.steps ?? []).entries()) {
      watch.refresh(); after = ` after step ${i + 1}, ${JSON.stringify(step)}`;
      try {
        if ('click' in step) await (await calm(await find(step.click))).click({ timeout: wait.rest });
        else if ('press' in step) await page.keyboard.press(step.press);
        else if ('type' in step) {
          const field = await find(step.into);
          if (/^password$/i.test(await field.getAttribute('type') ?? '')) throw fail('shot-secret', `step ${i + 1} types into a password field. Photograph a page that needs no login, because shots.json is kept in git.`);
          await field.fill('', { timeout: wait.rest }); await field.pressSequentially(step.type);
        } else if (typeof step.wait === 'number') await page.waitForTimeout(step.wait * 1000); else await find(step.wait);
      } catch (e) { throw e instanceof StudioError ? e : fail('shot-step', `step ${i + 1}, ${JSON.stringify(step)}, does not work: ${plain(e)} ${await shows()}`); }
    }

    const el = s.select !== undefined ? await find(s.select) : s.around !== undefined ? await holding([s.around].flat()) : null, [x, y, width, height] = s.clip ?? [0, 0, ...s.size];
    if (el && s.width !== undefined) {
      const bad = await (await calm(el)).evaluate(narrow, s.width);
      if (bad) throw fail('shot-narrow', bad);
      await page.waitForTimeout(100);
    }
    watch.refresh(); await el?.evaluate(walk).catch(() => {});
    for (const h of s.hide ?? []) await find(h);                                                // a name with a typing mistake must not leave in the picture what nobody may see
    const take = async (): Promise<Pick<Photo, 'png' | 'part'>> => {
      const how = { animations: 'disabled', caret: 'hide', style: 'noscript { display: none !important }' } as const;
      for (const h of s.hide ?? []) for (const f of page.frames()) await f.locator(h).evaluateAll(blank).catch(e => { if (f === page.mainFrame()) throw e; });   // before every picture, because more of them can arrive late
      const part: Area | null = el ? await partOf(await calm(el), s.scale, wait.rest) : [0, 0, width * s.scale, height * s.scale];
      if (!part) throw s.around !== undefined ? fail('shot-selector', `the smallest box around ${[s.around].flat().map(w => `"${w}"`).join(' and ')} has no size of its own on the page. Take fewer words, or "clip" with left, top, width and height.`) : fail('shot-selector', `"${s.select}" has no size of its own on the page. Choose the element around it, or one inside it.`);
      if (part[2] * part[3] > MOST) throw fail('shot-size', `the photo would have ${part[2]} x ${part[3]} pixels. More than ${MOST / 1e6} million are too many.`, 'Make "scale" smaller, or "size".');
      return { png: await (el ? el.screenshot(how) : page.screenshot({ ...how, clip: { x, y, width, height } })), part };
    };
    const quick = () => { watch.refresh(); return take().catch(e => { if (e instanceof StudioError) throw e; return null; }); };             // null: it moves too fast for a picture
    const end = Date.now() + wait.rest; let photo = await quick(), rest = false;
    while (!rest && Date.now() < end) {                                                       // at rest: everything has arrived, and two pictures in a row are equal
      await page.waitForTimeout(250);
      const quiet = !loading.size, next = await quick(); rest = quiet && !!photo && !!next && next.png.equals(photo.png);
      photo = next;
    }
    if (!rest) {                                                                              // a page that never rests has its programs stopped, so that it holds still. What it keeps for browsers without programs (noscript) stays hidden
      watch.refresh(); await (await context.newCDPSession(page)).send('Emulation.setScriptExecutionDisabled', { value: true }); photo = await take();
    }
    complete(); watch.refresh();
    const round = el ? await el.evaluate(n => { const c = getComputedStyle(n), all = [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomRightRadius, c.borderBottomLeftRadius].map(v => (/^[\d.]+px$/.test(v) ? parseFloat(v) : 0)); return Math.min(...all, n.getBoundingClientRect().height / 2); }).catch(() => 0) : 0;
    const wide = el || s.clip ? 0 : await page.evaluate(() => document.documentElement.scrollWidth).catch(() => 0);
    return { ...photo!, words: await colored(browser, photo!, await wordsIn(page, el, [x, y, width, height], s.scale, photo!.part)), boxes: await boxesIn(page, el, [x, y, width, height], s.scale, photo!.part), wide, round: Math.round(round * s.scale) };
  } catch (e) {
    if (stuck) throw fail('shot-page', `the page does not answer any more${after}. Probably a program on it never comes to an end.`, 'Open the page in your own browser and see whether it hangs there too.');
    throw e instanceof StudioError ? e : fail('shot-page', `the picture cannot be taken: ${plain(e)}`, 'Open the page in your own browser and see whether it loads to the end.');
  } finally { clearTimeout(watch); await web?.close(); await context?.close(); }
}

/** Runs in the page: marks the smallest box that one can see and that holds all these words. Gives back null, or the words that are missing. */
function mark(words: string[]): string | null {
  const plain = (t: string) => t.replace(/\s+/g, ' ').trim(), fields = (e: Element) => [...(e.matches('input, textarea') ? [e] : []), ...e.querySelectorAll('input, textarea')] as HTMLInputElement[];
  const holds = (e: Element, w: string) => plain((e as HTMLElement).innerText ?? '').includes(plain(w)) || fields(e).some(f => plain(f.value || f.placeholder).includes(plain(w)));
  const lost = words.find(w => !holds(document.body, w)); if (lost !== undefined) return lost;
  let at: Element = document.body;
  for (let next: Element | undefined = at; next; at = next ?? at) {
    const area = (e: Element) => { const b = e.getBoundingClientRect(); return b.width * b.height; };
    next = [...at.children].filter(e => area(e) > 0 && words.every(w => holds(e, w))).sort((a, b) => area(a) - area(b))[0]; if (next) at = next;
  }
  const clear = (c: string) => /^rgba\(.*, 0\)$/.test(c), ground = (e: Element | null): string => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!clear(c)) return c; } return 'rgb(255, 255, 255)'; };
  const seen = (e: Element) => { const c = getComputedStyle(e), lines = ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(c.getPropertyValue(`border-${k.toLowerCase()}-width`)) > 0 && !clear(c.getPropertyValue(`border-${k.toLowerCase()}-color`))).length; return c.display !== 'inline' && (lines > 2 || c.boxShadow !== 'none' || (!clear(c.backgroundColor) && c.backgroundColor !== ground(e.parentElement))); };
  let box: Element | null = at; while (box && box !== document.body && !seen(box)) box = box.parentElement;
  for (const e of document.querySelectorAll('[data-studio-photo]')) e.removeAttribute('data-studio-photo');
  (box && box !== document.body ? box : at).setAttribute('data-studio-photo', ''); return null;
}

/** Runs in the page: gives an element another width, as if its window were narrower. Gives back null, or what does not fit then and from which width on it does. */
function narrow(n: Element, width: number): string | null {
  const e = n as HTMLElement, put = (k: string, v: string) => e.style.setProperty(k, v, 'important'), name = (t: string) => { const p = t.replace(/\s+/g, ' ').trim(); return p.length > 50 ? `${p.slice(0, 49)}…` : p; };
  /** What an edge cuts at the left or the right: letters, buttons, fields, pictures. */
  const cut = (): Map<Element, string> => {
    const b = e.getBoundingClientRect(), out = new Map<Element, string>();
    for (const x of [e, ...e.querySelectorAll('*')]) {
      const f = x as HTMLInputElement, r = x.getBoundingClientRect(), says = x.matches('input, textarea') ? f.value || f.placeholder : [...x.childNodes].some(c => c.nodeType === 3 && c.nodeValue!.trim()) ? (x as HTMLElement).innerText ?? '' : x.matches('svg, img, button') ? x.getAttribute('aria-label') ?? x.tagName.toLowerCase() : '';
      if (!says || r.width < 1 || r.height < 1) continue;
      if (r.right > b.right + 1 || r.left < b.left - 1 || (x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0 && getComputedStyle(x).display !== 'inline')) out.set(x, name(says));
    }
    return out;
  };
  const own = Math.round(e.getBoundingClientRect().width), before = cut(), set = (w: number) => { put('width', `${w}px`); return [...cut()].find(([x]) => !before.has(x))?.[1]; };
  for (const [k, v] of [['box-sizing', 'border-box'], ['min-width', '0'], ['max-width', 'none'], ['flex', 'none']] as const) put(k, v);
  const lost = set(width); if (lost === undefined) return null;
  let w = width; while (w < own && set(w += 5) !== undefined);
  return `at a width of ${width} "${lost}" does not fit any more.${w < own ? ` From ${w} on everything fits.` : ` It needs its own width of ${own}.`}`;
}

/** Runs in the page and ends what CSS moves around an element: endless movements go back to their start, all others to their end. The browser does the same for a photo of the whole page. */
function settle(n: Element): void {
  for (let root: Node | undefined = n.getRootNode(); root; root = (root as ShadowRoot).host?.getRootNode()) for (const a of (root as Document).getAnimations()) {
    try { if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish(); else a.cancel(); } catch { /* it cannot be moved, so it rests */ }
  }
}

/** Runs in the page and scrolls once along an element that is longer than the window. Many pages load pictures and fade things in only where somebody looks. */
async function walk(n: Element): Promise<void> {
  const { top, height } = n.getBoundingClientRect(), from = window.scrollY, to = (y: number) => { window.scrollTo({ top: y, behavior: 'instant' }); return new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); };
  if (height > window.innerHeight) { for (let y = 0; y < height; y += window.innerHeight / 2) await to(from + top + y); await to(from); }
}

/** What an element fills in its photo, or null if it has no size. The photo reaches out to whole pixels of the page, but the browser paints the element on the nearest ones, so that a strip of the ground can stand beside it. */
async function partOf(el: Locator, scale: number, timeout: number): Promise<Area | null> {
  await el.scrollIntoViewIfNeeded({ timeout });
  const [left, top, right, bottom] = await el.evaluate(n => { const b = n.getBoundingClientRect(), x = window.scrollX, y = window.scrollY; return [b.left + x, b.top + y, b.right + x, b.bottom + y] as const; }, null, { timeout });
  const x = Math.round(left), y = Math.round(top), w = Math.round(right) - x, h = Math.round(bottom) - y, out = (v: number) => Math.floor(v + 1e-3);
  return w && h ? [(x - out(left)) * scale, (y - out(top)) * scale, w * scale, h * scale] : null;
}

/** Runs in the page. Transparent, and not only invisible, because then nothing inside can show itself again. */
function blank(list: Element[]): void { for (const n of list) for (const [k, v] of [['transition', 'none'], ['opacity', '0']] as const) (n as HTMLElement).style.setProperty(k, v, 'important'); }

type Place = [left: number, top: number, right: number, bottom: number];

/** What can be read in the photo and where it stands there, in its own pixels. Also in the pages that are embedded in this one. */
async function wordsIn(page: Page, el: Locator | null, [x, y, w, h]: Area, scale: number, [, , wide, high]: Area): Promise<Block[]> {
  const own = el ? await el.boundingBox() : null, area: Place = own ? [own.x, own.y, own.x + own.width, own.y + own.height] : [x, y, x + w, y + h], done = new Set<Frame>([page.mainFrame()]);
  const out = el ? await el.evaluate(read, null) : await page.evaluate(read as (n: Place) => Found[], area);
  for (let f = el && await (await el.elementHandle())!.ownerFrame(); f; f = f.parentFrame()) done.add(f);            // these are read already, or lie around the photo
  for (const f of page.frames()) if (!done.has(f)) try {
    const frame = await f.frameElement(), b = await frame.isVisible() ? await frame.boundingBox() : null; if (!b) continue;
    const [dx, dy] = await (frame as ElementHandle<HTMLElement>).evaluate(n => { const s = getComputedStyle(n); return [n.clientLeft + parseFloat(s.paddingLeft), n.clientTop + parseFloat(s.paddingTop)] as const; }), left = b.x + dx, top = b.y + dy;
    out.push(...await f.evaluate(read as (n: Place) => Found[], [area[0] - left, area[1] - top, area[2] - left, area[3] - top] satisfies Place));
  } catch { /* it has gone in the meantime */ }
  const [ox, oy] = [area[0] - Math.round(area[0]), area[1] - Math.round(area[1])], to = (v: number, most: number) => Math.min(most, Math.max(0, Math.round(v * scale)));        // the photo begins at a whole pixel of the page
  return out.filter(f => /[\p{L}\p{N}]/u.test(f.text)).map(f => ({ ...f, at: f.at.map(([l, t, r, b]): Area => { const x0 = to(l + ox, wide), y0 = to(t + oy, high); return [x0, y0, to(r + ox, wide) - x0, to(b + oy, high) - y0]; }) }));
}

/** The outlines of the buttons, fields, cards and pictures in the photo, in its own pixels, each with the radius of its corners. */
async function boxesIn(page: Page, el: Locator | null, [x, y, w, h]: Area, scale: number, [, , wide, high]: Area): Promise<Edge[]> {
  const b = el ? await el.boundingBox() : null, area: Place = b ? [b.x, b.y, b.x + b.width, b.y + b.height] : [x, y, x + w, y + h], list = el ? await el.evaluate(outlines, null) : await page.evaluate(outlines as (n: Place) => Outline[], area);
  const on = (v: number, i: 0 | 1) => (Math.round(v + area[i]) - Math.round(area[i])) * scale;      // the browser paints every edge on the nearest whole pixel of the page
  return list.map(([l, t, r, u, round]): Edge => [on(l, 0), on(t, 1), on(r, 0) - on(l, 0), on(u, 1) - on(t, 1), Math.round(round * scale)]).filter(([l, t, bw, bh]) => l < wide && t < high && l + bw > 0 && t + bh > 0);
}

type Outline = [...Place, round: number];
/** Runs in the page: where everything stands that one sees as a thing of its own, counted from the upper left corner of the element or of the part of the window. */
function outlines(n: Element | Place): Outline[] {
  const whole = Array.isArray(n) ? document.documentElement : n, own = whole.getBoundingClientRect(), [x, y] = Array.isArray(n) ? n : [own.left, own.top];
  const clear = (c: string) => /^rgba\(.*, 0\)$/.test(c), ground = (e: Element | null): string => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!clear(c)) return c; } return 'rgb(255, 255, 255)'; };
  const seen = (e: Element) => { const c = getComputedStyle(e), lines = ['top', 'right', 'bottom', 'left'].filter(k => parseFloat(c.getPropertyValue(`border-${k}-width`)) > 0 && !clear(c.getPropertyValue(`border-${k}-color`))).length; return c.display !== 'inline' && (lines > 2 || c.boxShadow !== 'none' || (!clear(c.backgroundColor) && c.backgroundColor !== ground(e.parentElement))); };
  return [...(Array.isArray(n) ? [] : [whole]), ...whole.querySelectorAll('*')].filter(e => !e.parentElement?.closest('svg') && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && (e.matches('svg, img, canvas, video') || seen(e))).map((e): Outline => {
    const b = e.getBoundingClientRect(), r = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0; return [b.left - x, b.top - y, b.right - x, b.bottom - y, Math.min(r, b.width / 2, b.height / 2)];
  }).filter(([l, t, r, b]) => r - l >= 6 && b - t >= 6).slice(0, 300);
}

type Block = Words & { of: number[] };
/** Runs in an empty page and looks at the photo itself. The ground of a word is the colour that fills most of its place. Its letters have the colour that most of the pixels have which are about as far from the ground as pixels get there: that is the core of the strokes, and not their pale edge.
 *  Over a picture it can be the letters that fill most of it. But they hardly touch the left and the right side of their place. So a colour that does not stand there is not the ground, and what stands there on average is. */
async function measure({ png, at }: { png: string; at: Area[] }): Promise<Ink[]> {
  const photo = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const most = (m: Iterable<[number, number]>) => [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0], add = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);
  return at.map(([x, y, w, h]) => {
    c.canvas.width = w; c.canvas.height = h; c.drawImage(photo, -x, -y);
    const d = c.getImageData(0, 0, w, h).data, all = new Map<number, number>(), middle = new Map<number, number>(), rough = new Map<number, number>(), sides: number[] = [];
    for (let i = 0; i < w * h; i++) { const v = d[i * 4]! << 16 | d[i * 4 + 1]! << 8 | d[i * 4 + 2]!, row = Math.floor(i / w) / h; add(all, v); add(rough, v & 0xf8f8f8); if (row >= 0.18 && row < 0.82) add(middle, v); if (!(i % w) || i % w === w - 1) sides.push(v); }        // above and below the letters there can be lines, and other rows of words
    const full = most(rough), like = (v: number) => (v & 0xf8f8f8) === full, mean = (bit: number) => Math.round(sides.reduce((n, v) => n + (v >> bit & 255), 0) / sides.length) << bit;
    const ground = sides.filter(like).length < sides.length / 5 ? mean(16) | mean(8) | mean(0) : most([...all].filter(([v]) => like(v))), far = (v: number) => Math.hypot((v >> 16) - (ground >> 16), (v >> 8 & 255) - (ground >> 8 & 255), (v & 255) - (ground & 255));
    const ink = [middle, all].map(m => {
      const list = [...m].sort((a, b) => far(b[0]) - far(a[0])); let n = 0; const edge = far(list.find(([, k]) => (n += k) >= w * h / 1000)?.[0] ?? ground);
      return edge < 6 ? ground : most(list.filter(([v]) => far(v) >= edge * 0.9));
    }).find(v => v !== ground) ?? ground, hex = (v: number) => `#${v.toString(16).padStart(6, '0')}`;
    return { ink: hex(ink), ground: hex(ground), far: far(ink) };
  });
}
interface Ink { ink: string; ground: string; far: number }

/** Adds the colours of the words. What was written in one go has one colour, so a dot or a thin letter that never shows it fully takes that of the words beside it. */
async function colored(browser: Browser, { png, part: [left, top] }: Pick<Photo, 'png' | 'part'>, blocks: Block[]): Promise<Words[]> {
  if (!blocks.length) return [];
  const page = await browser.newPage();
  try {
    const inks = (await page.evaluate(measure, { png: png.toString('base64'), at: blocks.flatMap(b => b.at.map(([x, y, w, h]): Area => [x + left, y + top, Math.max(1, w), Math.max(1, h)])) })).values();
    return blocks.map(({ text, at, of }) => {
      const words = at.map((_, i) => { const ink = inks.next().value!; return { ...ink, one: `${of[i]} ${ink.ground}` }; }), times = new Map<string, number>(), best = new Map<string, Ink>();
      for (const w of words) times.set(w.one + w.ink, (times.get(w.one + w.ink) ?? 0) + 1);
      for (const w of words) { const b = best.get(w.one), more = b ? times.get(w.one + w.ink)! - times.get(w.one + b.ink)! : 1; if (more > 0 || !more && w.far > b!.far) best.set(w.one, w); }
      const colors = words.map((w): [string, string] => [best.get(w.one)!.ink, w.ground]);
      return { text, at, colors: colors.some(c => `${c}` !== `${colors[0]}`) ? colors : colors.slice(0, 1) };
    });
  } finally { await page.context().close(); }
}

interface Found { text: string; at: Place[]; of: number[] }                          // of: which piece of text each word comes from
/** Runs in the page: the words in one element or in one part of the window, block by block, each with its place, counted from the upper left corner of that. Only what the browser really shows there. */
function read(n: Element | Place): Found[] {
  const whole = Array.isArray(n) ? document.documentElement : n, box = (e: Element): Place => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
  const cut = (a: Place, b: Place): Place => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])], around = (a: Place, b: Place): Place => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], has = ([l, t, r, b]: Place) => r - l > 1 && b - t > 1;
  const all: Place = Array.isArray(n) ? n : box(n), out = new Map<Element, { words: { text: string; at: Place; of: number }[]; open: boolean }>(); let pieces = 0;         // open: the text before ended without a space, so that the next letters belong to its last word
  const end = (e: Element) => { const b = out.get(e); if (b) b.open = false; };
  /** `where`: turns the place that the browser names into the one where it is painted. */
  const add = (e: Element, x: Text, area: Place, where = (b: Place): Place => b) => {
    const range = document.createRange(), of = ++pieces; let b = out.get(e); if (!b) out.set(e, b = { words: [], open: false });
    for (const m of x.data.matchAll(/\S+/g)) {
      range.setStart(x, m.index); range.setEnd(x, m.index + m[0].length);
      const seen = [...range.getClientRects()].map(r => cut(where([r.left, r.top, r.right, r.bottom]), area)).filter(has), last = b.words.at(-1), on = b.open && !m.index, text = m[0].replace(/[\u00ad\u200b\u2060]/g, '');
      if (seen.length && text) { const at = seen.reduce(around); if (on && last) { last.text += text; last.at = around(last.at, at); last.of = -of; } else b.words.push({ text, at, of }); }
      b.open = seen.length > 0 && m.index + m[0].length === x.length;
    }
    if (/\s$/.test(x.data)) b.open = false;
  };
  /** The browser does not say where the letters in a field stand. So they are set once more in the same type and width, measured, and taken away again. */
  const field = (x: HTMLElement, text: string, area: Place) => {
    const twin = document.createElement('div'), s = getComputedStyle(x), many = x instanceof HTMLTextAreaElement, b = x.getBoundingClientRect(), z = b.width / x.offsetWidth || 1, put = (k: string, v: string) => twin.style.setProperty(k, v, 'important');
    for (const k of s) if (/^(font|letter|word|text|line-height|direction|tab|padding|border)/.test(k)) put(k, s.getPropertyValue(k));
    for (const [k, v] of Object.entries({ position: 'fixed', left: '0', top: '0', margin: '0', width: `${x.offsetWidth}px`, height: `${x.offsetHeight}px`, 'box-sizing': 'border-box', overflow: 'hidden', visibility: 'hidden', 'white-space': many ? 'pre-wrap' : 'pre', 'overflow-wrap': 'break-word' })) put(k, v);
    twin.textContent = text; document.documentElement.append(twin); const o = twin.getBoundingClientRect();
    add(x, twin.firstChild as Text, area, ([l, t, r, u]) => { const high = (u - t) * z, top = many ? b.top + (t - o.top - x.scrollTop) * z : b.top + (b.height - high) / 2; return [b.left + (l - o.left - x.scrollLeft) * z, top, b.left + (r - o.left - x.scrollLeft) * z, top + high]; });
    twin.remove();
  };
  /** `block`: the element that a line of text belongs to. `area`: what the elements around it leave free, `held`: the same for something that is placed on its own and only held by the nearest element that is placed as well. */
  const go = (x: Node, block: Element, area: Place, held: Place): void => {
    if (x instanceof Text) { add(block, x, area); return; }
    if (!(x instanceof Element) || x.tagName === 'NOSCRIPT') return;
    if (x.tagName === 'BR') { end(block); return; }
    const style = getComputedStyle(x), flows = style.display === 'contents', own = flows || style.display === 'inline' ? block : x;
    if (style.display === 'none' || !flows && !x.checkVisibility({ opacityProperty: true })) return;
    if (own === x) end(block);
    const seen = style.visibility === 'visible', free = style.position === 'absolute' ? held : style.position === 'fixed' ? all : area, inner = !flows && style.display !== 'inline' && style.overflow !== 'visible' ? cut(free, box(x)) : free;
    const says = x instanceof HTMLSelectElement ? [...x.selectedOptions].map(o => o.text).join(', ') : x instanceof HTMLTextAreaElement || x instanceof HTMLInputElement ? (/^(password|hidden|checkbox|radio|range|color|file|image)$/.test(x.type) ? '' : x.value || x.placeholder) : null;
    if (says !== null) { if (seen && says && has(cut(box(x), free))) field(x as HTMLElement, says, cut(box(x), free)); return; }
    const kids = x instanceof HTMLSlotElement && x.assignedNodes().length ? x.assignedNodes() : (x.shadowRoot ?? x).childNodes;
    for (const k of kids) if (seen || k instanceof Element) go(k, own, inner, style.position === 'static' && style.transform === 'none' ? held : inner);
  };
  go(whole, whole, all, all);
  return [...out.values()].filter(b => b.words.length).map(b => ({ text: b.words.map(w => w.text).join(' '), at: b.words.map(({ at: [l, t, r, u] }): Place => [l - all[0], t - all[1], r - all[0], u - all[1]]), of: b.words.map(w => w.of) }));
}

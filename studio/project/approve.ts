// Approvals. Only a person can give one: the PIN opens a key that lies on this computer alone, and the key signs exactly what the person has looked at.
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, scrypt, sign, verify, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, type Dirent } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { SIZE, type Format, type Lang, type Problem } from '../engine/types.ts';
import { locked, patiently, readEvents, replaceFiles, writeEvents, type StudioEvent } from './events.ts';
import { readJson, toText } from './json.ts';
import { SAMPLE } from './new.ts';
import { homeDir, StudioError, toUrlPath } from './paths.ts';
import { factPrint, filesOf, planPrint, print, printFile, sourcePrint, spokenTimes } from './print.ts';
import { problems } from './problems.ts';
import type { Project } from './read.ts';

export type What = 'plan' | 'fact' | 'still' | 'film' | 'page';
/** item: 'plan', 'F1', 's01.tall', 'de.tall', 'page'. made: what a film or a page is made from. parts: only says later what has changed, so it is not signed. */
export interface Approval { what: What; item: string; print: string; made?: string; at: string; key: string; sig: string; parts?: Record<string, string> }
export type State = 'open' | 'ok' | 'stale';
/** `seen` stands for what there is to approve right now, '' if there is nothing yet. Give it back to approve(), so that nobody approves something else than what they looked at. */
export interface Item { what: What; item: string; state: State; why: string; seen: string }

const APPROVED = 'approved.json', KEYS = 'studio.keys.json', OUR_KEY = 'the key of this computer';

// ---- the key

interface LockedKey { id: string; salt: string; iv: string; tag: string; data: string }
interface PublicKey { id: string; name: string; public: string }
const TRIES = 5, PAUSE = 60_000;

const keyFile = (home: string): string => join(homeDir(home), 'key.json');
const clean = (pin: string): string => pin.trim().normalize('NFC');
const base64 = (b: Buffer): string => b.toString('base64'), bytes = (s: string): Buffer => Buffer.from(s, 'base64');
const halfOf = (key: KeyObject): string => base64(createPublicKey(key).export({ format: 'der', type: 'spki' }));
/** Slow on purpose, about half a second: whoever has the file cannot try many PINs. */
const stretch = (pin: string, salt: Buffer) => new Promise<Buffer>((done, no) => scrypt(clean(pin), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }, (e, key) => (e ? no(e) : done(key))));

function readList<T>(dir: string, name: string, key: string): T[] {
  const file = join(dir, name);
  if (!existsSync(file)) return [];
  const list = readJson<Record<string, unknown> | null>(file)?.[key];
  if (!Array.isArray(list)) throw new StudioError('bad-json', `${name} has no list of ${key}.`, `Get the last good version of ${name} back from git.`);
  return list.filter(x => typeof x === 'object' && x !== null) as T[];
}
const readKeys = (root: string): PublicKey[] => readList<PublicKey>(root, KEYS, 'keys');
/** An id is made from its public half. If the two do not belong together, the entry was changed by hand and stands for nobody. */
const keyOf = (keys: PublicKey[], id: string): PublicKey | undefined => keys.find(k => k.id === id && print(k.public) === id);

const startAgain = (home: string): string => `Delete ${keyFile(home)} and choose a new PIN in the studio. What you have approved stays approved.`;
function readKey(home: string): LockedKey {
  const broken = (why: string) => new StudioError('bad-json', `The file with the key of this computer is broken. ${why}`, startAgain(home));
  const size = (v: unknown): number => (typeof v === 'string' ? bytes(v).length : 0);
  let k: LockedKey | null;
  try { k = readJson<LockedKey | null>(keyFile(home)); } catch (e) { throw e instanceof StudioError && e.code === 'bad-json' ? broken(e.message) : e; }
  if (!k || typeof k.id !== 'string' || !size(k.data) || size(k.salt) !== 16 || size(k.iv) !== 12 || size(k.tag) !== 16) throw broken('A part of it is missing or was changed.');         // Node would take the first bytes of a tag for the whole one
  return k;
}

function needKey(home: string, root: string): void {
  if (!existsSync(keyFile(home))) throw new StudioError('no-key', 'This computer has no key yet, so nothing can be approved here.', 'Open the studio and choose a name and a PIN for this computer.');
  const { id } = readKey(home);
  if (!keyOf(readKeys(root), id)) throw new StudioError('no-key', 'This repository does not know the key of this computer yet.', 'Open the studio and enter a name for this computer and your PIN once.');
}
/** True if this computer has a key and this repository knows it. */
export function hasKey(home: string, root: string): boolean { try { needKey(home, root); return true; } catch { return false; } }

/** Makes the key of this computer and writes its public half into the repository. In a second repository the same key is used, with the same PIN. */
export async function createKey(home: string, root: string, pin: string, name: string): Promise<{ key: string }> {
  const dir = homeDir(home), file = keyFile(home);
  if (!name.trim()) throw new StudioError('no-name', 'The key needs a name, for example "Büro-PC". It says later where something was approved.');
  if (!existsSync(file) && !/^[\p{L}\p{N}]{6,}$/u.test(clean(pin))) throw new StudioError('weak-pin', 'The PIN needs at least 6 digits or letters, without spaces and other signs.');
  readKeys(root);                                                                   // a broken list is reported before there is a key
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const made = await locked(dir, async () => {
    if (existsSync(file)) return null;
    const { privateKey } = generateKeyPairSync('ed25519'), half = halfOf(privateKey), id = print(half), salt = randomBytes(16), iv = randomBytes(12);
    const box = createCipheriv('aes-256-gcm', await stretch(pin, salt), iv), data = Buffer.concat([box.update(privateKey.export({ format: 'der', type: 'pkcs8' })), box.final()]);
    await replaceFiles([[file, toText({ id, salt: base64(salt), iv: base64(iv), tag: base64(box.getAuthTag()), data: base64(data) })]], undefined, 0o600);
    return { id, half };
  }, OUR_KEY);
  const { id, half } = made ?? await unlock(home, pin).catch(e => {
    throw e instanceof StudioError && e.code === 'wrong-pin' ? new StudioError(e.code, `This computer already has a key. ${e.message}`, 'Enter the PIN that you have chosen for this computer.') : e;
  });
  await locked(dir, async () => {
    const list = readKeys(root), others = list.filter(k => k.id !== id), same = (x: string) => String(x).trim().normalize('NFC').toLowerCase(); let own = name.trim();
    // After a forgotten PIN there is a second key, and most people give the same name again. The number tells the two apart.
    for (let n = 2; others.some(k => same(k.name) === same(own)); n++) own = `${name.trim()} ${n}`;
    if (!keyOf(list, id)) await replaceFiles([[join(root, KEYS), toText({ keys: [...others, { id, name: own, public: half }] })]]);
  }, OUR_KEY);
  return { key: id };
}

/** Opens the key. A try is written down before it is checked: so neither a restart nor many tries at once get around the limit. */
function unlock(home: string, pin: string): Promise<{ id: string; half: string; key: KeyObject }> {
  const dir = homeDir(home), file = join(dir, 'tries.json');
  return locked(dir, async () => {
    const k = readKey(home); let last = { wrong: 0, at: '' };
    try { last = { ...last, ...readJson<typeof last | null>(file) }; } catch { /* no wrong try so far */ }
    const rest = PAUSE - Math.abs(Date.now() - Date.parse(last.at)), full = last.wrong >= TRIES;
    if (full && rest > 0) {
      throw new StudioError('wait', `The PIN was wrong ${TRIES} times. Wait ${Math.ceil(rest / 1000)} seconds, then try again.`, `Have you forgotten it? ${startAgain(home)}`);
    }
    const wrong = full ? 1 : last.wrong + 1;
    await replaceFiles([[file, toText({ wrong, at: new Date().toISOString() })]], undefined, 0o600);
    const box = createDecipheriv('aes-256-gcm', await stretch(pin, bytes(k.salt)), bytes(k.iv)).setAuthTag(bytes(k.tag));
    let data: Buffer;
    try { data = Buffer.concat([box.update(bytes(k.data)), box.final()]); } catch {
      throw new StudioError('wrong-pin', `The PIN is wrong.${wrong === TRIES ? ` That was the ${TRIES}th time, so you have to wait ${PAUSE / 1000} seconds now.` : ''}`);
    }
    await patiently(() => rmSync(file, { force: true })).catch(() => {});             // the PIN was right, so nothing about the counter may stop it now
    const key = createPrivateKey({ key: data, format: 'der', type: 'pkcs8' }), half = halfOf(key);
    return { id: print(half), half, key };
  }, OUR_KEY);
}

// ---- what can be approved

const formatsOf = (p: Project): Format[] => { const all = Object.keys(SIZE) as Format[], named = all.filter(f => p.brief.places[f]); return named.length ? named : all; };
/** The main language first: its stills and its film come before the others. */
export const langsOf = (p: Project): Lang[] => [...new Set([p.script.lang, ...p.script.languages])];
const itemsOf = (p: Project): Record<What, string[]> => ({
  plan: ['plan'], fact: [...new Set(p.facts.map(f => f.id))], still: p.script.scenes.flatMap(s => formatsOf(p).map(f => `${s.id}.${f}`)), film: langsOf(p).flatMap(l => formatsOf(p).map(f => `${l}.${f}`)), page: ['page'],
});
/** 's01.tall' -> s01 and tall, 'de.tall' -> de and tall. */
const splitItem = (item: string): [string, Format] => { const i = item.lastIndexOf('.'); return [item.slice(0, i), item.slice(i + 1) as Format]; };

export function nameOf(p: Project, what: What, item: string): string {
  const [first, format] = splitItem(item);
  if (what === 'still' && first) return `the still of "${p.script.scenes.find(s => s.id === first)?.name ?? first}" (${format})`;
  if (what === 'film' && first) return `the film (${format}, ${first})`;
  return what === 'plan' ? 'the plan' : what === 'page' ? 'the product page' : `the ${what} ${item}`;
}
const upper = (t: string): string => t[0]!.toUpperCase() + t.slice(1);
export const listed = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const stillFile = (p: Project, item: string): string => join(p.dir, 'stills', `${item}.png`);
const filmName = (p: Project, item: string): string => { const [lang, format] = splitItem(item); return `${p.film}-${format}-${lang}`; };
const finalFile = (p: Project, item: string): string => join(p.root, 'renders', `${filmName(p, item)}.mp4`);
const pageFile = (p: Project): string => join(p.dir, 'page.json'), distDir = (p: Project): string => join(p.dir, 'site', 'dist');
const draftFile = (p: Project, item: string): string => join(p.dir, 'out', `${filmName(p, item)}-draft`);          // plus .mp4, .json or .checks.json
const command = (p: Project, name: 'export' | 'check', item: string): string => { const [lang, format] = splitItem(item); return `npx studio ${name} ${p.film} --format ${format}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}`; };

// ---- fingerprints

/** Films are large, and the studio asks for the state after every change. So a file is read again only if it is another one now. */
const known = new Map<string, { stamp: string; print: string }>();
async function printOf(file: string): Promise<string> {
  const s = statSync(file, { throwIfNoEntry: false });
  if (!s?.isFile()) return '';
  const stamp = [s.size, s.mtimeMs, s.ctimeMs, s.ino].join(), old = known.get(file);
  if (old?.stamp === stamp) return old.print;
  const now = await printFile(file).catch(ifGone(''));
  if (now) known.set(file, { stamp, print: now });
  return now;
}
/** Another program can take a file away between two looks at it, for example while it builds the page again. */
const ifGone = <T>(instead: T) => (e: unknown): T => { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return instead; };

/** One after the other: a page or a turning product has hundreds of files, and not every system opens that many at once. */
async function printsOf(files: string[]): Promise<string[]> { const out: string[] = []; for (const f of files) out.push(await printOf(f)); return out; }

/** One part of a plan or a film for each way in which people talk about it. */
const planParts = ({ script: s }: Project): Record<string, unknown> => ({
  scenes: s.scenes.map(x => x.id), 'scene times': s.scenes.map(x => [x.from, x.to]), beat: s.bpm, length: s.duration, 'second by which the product must be visible': s.productBy,
});
async function filmParts(p: Project, lang: Lang, format: Format): Promise<Record<string, unknown>> {
  const { script: s, edit: e, brand: b } = p;
  return {
    ...planParts(p), title: s.title, 'main language': s.lang, 'scene names': s.scenes.map(x => x.name), 'seconds of the stills': s.scenes.map(x => x.still),
    'spoken lines': s.lines.map(l => [l.id, l.scene, l.fact, l.text[lang], l.say?.[lang], l.speed?.[lang]]), texts: s.texts.map(t => [t.id, t.role, t.fact, t.text[lang]]), cues: s.cues.map(c => [c.id, c.at[lang]]),
    movements: e.moves.map(({ tall, wide, ...m }) => [m, format === 'tall' ? tall : wide]), 'line starts': e.starts, sounds: e.effects, music: e.music, volumes: e.volume, colours: e.colors, 'reading times': e.holds,
    'voice recording': [spokenTimes(p.timing[lang]), await printsOf(Object.values(p.timing[lang]?.lines ?? {}).map(l => join(p.dir, l.file)))], 'scene code': await printsOf(Object.values(p.scenes)),
    pictures: await printsOf(p.assets.flatMap(a => filesOf(a.file, a.frames)).map(f => join(p.dir, 'assets', f))),
    'brand kit': [{ ...b, logo: b.logo.words, fonts: Object.values(b.fonts).map(f => [f.family, f.track]) }, await printsOf([b.logo.mark, b.logo.markOnDark, ...Object.values(b.fonts).flatMap(f => f.files.map(x => x.url))])],
  };
}
const short = (parts: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, print(v ?? null).slice(0, 6)]));
/** "The beat and the texts have changed since you approved the film (tall, de)." */
function changed(a: Approval, now: Record<string, unknown>, name: string): string {
  const parts = Object.entries(short(now)).filter(([k, v]) => a.parts?.[k] !== undefined && a.parts[k] !== v).map(([k]) => `the ${k}`);
  return parts.length ? `${upper(listed(parts))} ${parts.length > 1 || parts[0]!.endsWith('s') ? 'have' : 'has'} changed since you approved ${name}.` : `${upper(name)} has changed since you approved it.`;
}

/** Numbers that several facts share: then nobody can say which of them a text means. */
const twice = (p: Project): string[] => p.facts.map(f => f.id).filter((id, i, all) => all.indexOf(id) !== i);
const twiceText = (id: string): string => `${id} stands more than once in facts.md. Give every fact its own number.`;

type Offer = Omit<Approval, 'at' | 'key' | 'sig'>;
/** What would be signed right now, or nothing if there is nothing to look at yet. */
async function offered(p: Project, what: What, item: string): Promise<Offer[]> {
  const one = (now: { print: string; made?: string }): Offer[] => (now.print ? [{ what, item, ...now }] : []);
  if (what === 'plan') return [...one({ print: planPrint(p) }), ...p.facts.map((f): Offer => ({ what: 'fact', item: f.id, print: factPrint(f) }))];
  if (what === 'fact') return twice(p).includes(item) ? [] : one({ print: factPrint(p.facts.find(f => f.id === item)!) });
  if (what === 'still') return one({ print: await printOf(stillFile(p, item)) });
  if (what === 'page') return one(await pagePrint(p));
  try { const { print: of, made } = readJson<{ print: string; made: string }>(`${draftFile(p, item)}.json`); return one({ print: of, made }); } catch { return []; }
}
const seenOf = (offer: Offer[]): string => (offer.length ? print(offer.map(o => [o.item, o.print, o.made])) : '');

/** The page: its content and every file that was built from it. */
export async function pagePrint(p: Project): Promise<{ print: string; made: string }> {
  const files = pageFiles(p);
  if (!files.length || !existsSync(pageFile(p))) return { print: '', made: '' };
  let made = 'broken'; try { made = print(readJson(pageFile(p))); } catch { /* approve() says so */ }
  return { print: print([made, files, await printsOf(files.map(f => join(distDir(p), f)))]), made };
}
/** The built files in a fixed order. Those that only the computer puts there do not count. */
function pageFiles(p: Project): string[] {
  const dist = distDir(p); let all: Dirent[]; try { all = readdirSync(dist, { recursive: true, withFileTypes: true }); } catch (e) { all = ifGone([])(e); }
  return all.filter(f => !f.isDirectory() && !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(f.name)).map(f => toUrlPath(dist, join(f.parentPath, f.name))).sort();
}

// ---- what is approved

const signed = (film: string, { what, item, print: of, made, at }: Omit<Approval, 'sig'>): Buffer => Buffer.from(print({ what, item, print: of, made, at, film }));

const day = (at: string): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** When this was taken back for the last time, or ''. */
const takenBack = (log: StudioEvent[], { what, item }: Pick<Approval, 'what' | 'item'>): string => log.reduce((last, e) => ((e.do === `revoke ${idOf(what, item)}` || (what === 'fact' && e.do === 'revoke plan')) && e.at > last ? e.at : last), '');

/** Everything in approved.json. `bad` says why an entry does not count. One that was taken back can return, with git or when two copies are put together. The log still knows it, because there git keeps the lines of both sides. */
function readBook(p: Project): { a: Approval; by: string; bad: string }[] {
  const keys = readKeys(p.root), log = readEvents(p.root, p.film);
  return readList<Approval>(p.dir, APPROVED, 'approvals').map(a => {
    const k = keyOf(keys, a.key), back = takenBack(log, a); let good = false;
    try { good = verify(null, signed(p.film, a), createPublicKey({ key: bytes(k!.public), format: 'der', type: 'spki' }), bytes(a.sig)); } catch { /* no key or no signature */ }
    return { a, by: k?.name ?? '', bad: good ? back >= a.at ? `it was taken back on ${day(back)}` : '' : k ? 'its signature does not fit. It was written or changed by hand' : `its key is not in ${KEYS}` };
  });
}

/** Everything that can be approved, in the order of the work. Never fails because of a broken file: then nothing counts, and `why` says so. */
export async function states(p: Project): Promise<Item[]> {
  let book: ReturnType<typeof readBook> = [], broken = '';
  try { book = readBook(p); } catch (e) { if (!(e instanceof StudioError)) throw e; broken = `${e.message} Until this is repaired, no approval counts.`; }
  const planned = book.some(e => !e.bad && e.a.what === 'plan'), nothing = { plan: '', fact: '', still: 'There is no picture yet.', film: 'There is no draft yet.', page: 'There is no page yet.' };
  const rows = await Promise.all(Object.entries(itemsOf(p)).flatMap(([kind, items]) => items.map(async (item): Promise<Item> => {
    const what = kind as What, now = await offered(p, what, item), mine = book.filter(e => e.a.what === what && e.a.item === item), good = mine.filter(e => !e.bad), row = { what, item, seen: seenOf(now) };
    let why = broken || (what === 'fact' && !now.length ? twiceText(item) : mine.length ? `${APPROVED} has an entry for this, but ${mine.at(-1)!.bad}. So it does not count.`
      : !now.length ? nothing[what] : what === 'fact' && planned ? 'This fact is new since you approved the plan.' : 'Not approved yet.');
    for (const { a, by } of good) {
      why = await against(p, a, now[0]);
      if (!why) return { ...row, state: 'ok', why: `Approved on ${day(a.at)} with the key "${by}".` };
    }
    return { ...row, state: good.length && what !== 'fact' ? 'stale' : 'open', why };
  })));
  const page = rows.find(x => x.what === 'page' && x.state === 'ok');
  const old = page && await wrongFilm(p, rows); if (old) Object.assign(page, { state: 'stale', why: `${old} Build it again: npx studio site ${p.film} build` });
  return rows;
}

/** What is wrong with the film on the product page, or ''. A page that was built ahead, or before the film was changed, shows another film than the one in renders/, or none at all. */
async function wrongFilm(p: Project, rows: Item[]): Promise<string> {
  const own = new RegExp(`^${p.film}-(tall|wide)-.*\\.mp4$`), shown = await printsOf(pageFiles(p).filter(f => own.test(basename(f))).map(f => join(distDir(p), f)));      // other clips belong to a part of the page
  const good = rows.filter(x => x.what === 'film' && x.state === 'ok').map(x => x.item);
  if (shown.length) { const those = await printsOf(good.map(x => finalFile(p, x))); return shown.some(x => !those.includes(x)) ? 'The product page shows a version of the film that is not approved.' : ''; }
  let page: { lang?: string; sections?: ({ kind?: string } | null)[] } | null = null; try { page = readJson(pageFile(p)); } catch { /* approve() says so */ }
  return page?.sections?.some?.(s => s?.kind === 'film') && good.some(x => splitItem(x)[0] === page.lang) ? 'The product page was built before its film was finished, so the film is missing there.' : '';
}

/** Why an approval does not count any more, or ''. */
async function against(p: Project, a: Approval, now: Offer | undefined): Promise<string> {
  const name = nameOf(p, a.what, a.item), since = `changed since you approved ${name}.`;
  if (a.what === 'plan') return a.print === now!.print ? '' : changed(a, planParts(p), name);
  if (a.what === 'fact') return !now ? twiceText(a.item) : a.print === now.print ? '' : 'This fact has changed since you approved it.';
  if (a.what === 'still') return a.print === now?.print ? '' : now ? `The picture has ${since}` : `The picture is gone. Take it again: npx studio stills ${p.film}`;
  if (a.what === 'page') return !now ? `The built page is gone. Build it again: npx studio site ${p.film} build` : a.made !== now.made ? `The content of the page has ${since}` : a.print !== now.print ? `The built page has ${since}` : '';
  const [lang, format] = splitItem(a.item), file = finalFile(p, a.item), there = await printOf(file);
  if (a.made !== await sourcePrint(p, lang, format)) return changed(a, await filmParts(p, lang, format), name);
  return there === a.print ? '' : `renders/${basename(file)} is ${there ? 'not the file you approved' : 'gone'}. Approve the film again, or get the file back from git.`;
}

/** The facts that a line, a text or the page names. A fact that nobody uses stops nothing. */
function factsOf(p: Project, page = false): Set<string> {
  const out = new Set([...p.script.lines, ...p.script.texts].map(x => x.fact)), walk = (v: unknown): void => { if (typeof v === 'object' && v) for (const [k, x] of Object.entries(v)) { if (k === 'fact' && typeof x === 'string') out.add(x); walk(x); } };
  if (page) try { walk(readJson(pageFile(p))); } catch { /* there is none yet, or it is broken: then nobody can build or approve it */ }
  return out;
}

/** Facts that a text names although they are not in facts.md, or not any more. Nobody can approve them. */
export const goneFacts = (p: Project, page = false): string[] => [...factsOf(p, page)].filter(f => f !== 'none' && !f.startsWith('brand.') && !p.facts.some(x => x.id === f)).map(f => (f === SAMPLE ? 'words of your own instead of the sample' : `the fact ${f} (not in facts.md)`));

/** What is not approved yet, in words. Films: only those in the main language. page: also the facts that only the page names. */
export function missing(p: Project, rows: Item[], kinds: What[], o: { format?: Format; page?: boolean } = {}): string[] {
  const facts = factsOf(p, o.page);
  return [...rows.filter(({ what, item, state }) => {
    const [first, format] = splitItem(item);
    return state !== 'ok' && kinds.includes(what) && (what !== 'fact' || facts.has(item)) && (what !== 'film' || first === p.script.lang) && ((what !== 'still' && what !== 'film') || !o.format || format === o.format);
  }).map(x => nameOf(p, x.what, x.item)), ...(kinds.includes('fact') ? goneFacts(p, o.page) : [])];
}

// ---- approving and taking back

const FILM_CHECKS = ['start', 'beat', 'pace', 'read', 'kit', 'loud', 'order', 'safe', 'still', 'facts'], PAGE_CHECKS = ['facts', 'links', 'calm', 'order', 'narrow', 'cover', 'access', 'weight'];
interface Checked { print: string; checks: { id: string; name: string; state: 'ok' | 'bad' | 'open'; found: string; items: { text: string }[] }[] }

/** Stops unless all these checks are green for exactly this version. Those in `open` need not be done, but must not be red either. */
function needGreen(thing: string, of: string, file: string, ids: string[], again: string, open: string[] = []): void {
  const done = existsSync(file) ? readJson<Checked | null>(file) : null;
  if (done?.print !== of) throw new StudioError('not-checked', done ? `The checks belong to another version of ${thing}.` : `${upper(thing)} has not been checked yet.`, again);
  const red = ids.map(id => ({ id, c: done.checks?.find(x => x.id === id) })).filter(({ id, c }) => c?.state !== 'ok' && (c?.state === 'bad' || !open.includes(id)));
  if (red[0]?.id === 'still' && !red[1] && red[0].c?.state === 'open') throw new StudioError('not-checked', `${upper(thing)} was checked before its stills were approved, so the checks have to run once more.`, again);
  const said = red.map(({ id, c }) => `"${c?.name ?? id}" (${c?.state === 'bad' ? c.found : 'not done yet'})${c?.items?.[0] ? `: ${c.items[0].text}` : '.'}`).join(' ');
  if (red.length) throw new StudioError('check-failed', `${upper(thing)} has ${red.length > 1 ? `${red.length} checks that are` : 'a check that is'} not green. ${said}`, again);
}
const needNone = (name: string, mistakes: string[]): void => { if (mistakes.length) throw new StudioError('invalid', `${upper(name)} cannot be approved yet. ${mistakes.slice(0, 3).join(' ')}`); };
/** Stops if there is a mistake in the plan or on the page. The checks have found none, but facts.md can change after they ran: then a text claims something that has no source any more. */
async function needRight(p: Project, name: string, lang: Lang, page = false): Promise<void> {
  const { pageProblems, readPage } = page ? await import('../site/page.ts') : {}, stops = (list: Problem[]) => list.filter(x => x.level === 'stop');
  needNone(name, [...stops(problems(p, { lang })).map(x => x.text), ...(pageProblems && readPage ? stops(pageProblems(p, readPage(p))).map(x => `${x.where}: ${x.text}`) : [])]);
}
/** Stops unless the built page can go out as it is. */
export async function pageReady(p: Project, rows: Item[], ahead = false): Promise<void> {
  const site = `npx studio site ${p.film}`;
  await needRight(p, 'the product page', p.script.lang, true);
  const old = (ahead ? '' : await wrongFilm(p, rows)) || await (await import('../site/build.ts')).changedSince(p); if (old) throw new StudioError('page-old', old, `${site} build`);
  needGreen('the product page', (await pagePrint(p)).print, join(p.dir, 'out', 'page.checks.json'), PAGE_CHECKS, `${site} check`);
}

/** The MP4 of the newest draft, if nothing speaks against approving it. Otherwise the error says what has to happen first. `ahead`: the stills need not be approved yet. */
export async function draftReady(p: Project, item: string, ahead = false): Promise<string> {
  const [lang, format] = splitItem(item), base = draftFile(p, item), file = `${base}.mp4`, again = command(p, 'export', item), check = command(p, 'check', item), name = nameOf(p, 'film', item);
  if (!existsSync(file) || !existsSync(`${base}.json`)) throw new StudioError('no-draft', `There is no draft of ${name} yet.`, again);
  const { print: of, made } = readJson<{ print: string; made: string }>(`${base}.json`);
  if (await printOf(file) !== of) throw otherFile(file, again);
  if (await sourcePrint(p, lang, format) !== made) throw new StudioError('draft-old', `Something in ${name} has changed since this draft was exported.`, again);
  await needRight(p, name, lang);
  needGreen(`the draft of ${name}`, of, `${base}.checks.json`, FILM_CHECKS, check, lang === p.script.lang && !ahead ? [] : ['still']);         // the stills are in the main language
  return file;
}
const otherFile = (file: string, again: string) => new StudioError('draft-changed', `${basename(file)} is not the file that was exported. It was changed afterwards.`, again);

/** One thing to approve. `seen` comes from states(): if there is something else by now, it is refused. The plan takes all facts with it. */
export interface Wish { what: Exclude<What, 'fact'>; item: string; seen?: string }
/** The same when only the PIN is missing: what gets signed, which files come with it, and the line for the log. */
interface Ready { now: Offer[]; files: [string, Buffer][]; do: string; text: string }

/** Approves what there is right now, all of it or nothing. The PIN is checked once, no matter for how many things: so one wrong PIN is one try. */
export async function approve(p: Project, wishes: Wish[], pin: string, home: string): Promise<Approval[]> {
  needKey(home, p.root); readBook(p);                                               // a broken file is reported before anything else happens
  const list: Ready[] = [];
  for (const w of wishes) list.push(await prepare(p, w));
  // Dated after the last time it was taken back, so that the clocks of two computers do not matter. In revoke() it is the same the other way round.
  const { id, key } = await unlock(home, pin), log = readEvents(p.root, p.film), back = Math.max(...list.flatMap(x => x.now).map(x => Date.parse(takenBack(log, x)) || 0)), at = new Date(Math.max(Date.now(), back + 1)).toISOString();
  const given = list.flatMap(x => x.now).map(({ parts, ...x }): Approval => { const a = { ...x, at, key: id }; return { ...a, sig: base64(sign(null, signed(p.film, a), key)), ...(parts ? { parts } : {}) }; });
  await save(p, a => !wishes.some(w => covers(w.what, w.item, a)), given, list.flatMap(x => x.files), list);
  return given;
}

async function prepare(p: Project, { what, item, seen }: Wish): Promise<Ready> {
  const possible = Object.entries(itemsOf(p)).find(([kind]) => kind !== 'fact' && kind === what)?.[1] ?? [], name = nameOf(p, what, item);
  if (!possible.includes(item)) {                                                   // `what` comes out of a request, so it can be anything
    throw new StudioError('invalid', (what as What) === 'fact' ? 'Facts are approved together with the plan, not one by one.' : `There is no ${what} "${item}" in "${p.film}".${possible.length ? ` Possible: ${possible.join(', ')}.` : ''}`);
  }
  const now = await offered(p, what, item), out: Ready = { now, files: [], do: `approve ${idOf(what, item)}`, text: `Approved: ${name}` };
  if (seen !== undefined && seen !== seenOf(now)) throw new StudioError('changed', `${upper(name)} has changed since you looked at it. Nothing was approved.`, 'Look at it again, then approve it.');
  const first = (open: string[]) => { if (open.length) throw new StudioError('not-approved', `It is too early for ${name}. First approve ${listed(open)}.`); };
  if (what === 'plan') {
    needNone(name, [...problems(p).filter(x => ['plan-value', 'scene-gap', 'scene-off-beat', 'fact-unknown'].includes(x.code) || (x.code === 'id-twice' && p.script.scenes.some(s => s.id === x.where))).map(x => x.text), ...twice(p).map(twiceText)]);
    const facts = p.facts.map(f => f.id); now[0]!.parts = short(planParts(p));
    if (facts.length) out.text += ` with the fact${facts.length > 1 ? 's' : ''} ${listed(facts)}`;
  } else if (what === 'still') {
    if (!now.length) throw new StudioError('no-still', `There is no picture for ${name} yet.`, `npx studio stills ${p.film}`);
  } else if (what === 'page') {
    if (!existsSync(pageFile(p))) throw new StudioError('no-page', 'The content of the product page, page.json, is missing.', `npx studio site ${p.film} new`);
    readJson(pageFile(p));                                                          // says where it is broken
    if (!now.length) throw new StudioError('no-page', 'The product page has not been built yet.', `npx studio site ${p.film} build`);
    const rows = await states(p);
    await needRight(p, name, p.script.lang, true); first(missing(p, rows, ['plan', 'fact', 'still', 'film'], { page: true })); await pageReady(p, rows);
  } else {
    const [lang, format] = splitItem(item), file = finalFile(p, item);
    await needRight(p, name, lang); first(missing(p, await states(p), ['plan', 'fact', 'still'], { format }));
    const draft = await draftReady(p, item), film = readFileSync(draft);
    if (createHash('sha256').update(film).digest('hex').slice(0, 16) !== now[0]!.print) throw otherFile(draft, command(p, 'export', item));      // the bytes that are copied are the ones that get signed, even if a new draft arrives right now
    now[0]!.parts = short(await filmParts(p, lang, format));
    out.files.push([file, film]); out.text += `, now in renders/${basename(file)}`;
  }
  return out;
}

/** Takes an approval back. The plan goes together with its facts. A film in renders/ stays where it is. */
export async function revoke(p: Project, what: What, item: string, pin: string, home: string): Promise<void> {
  const name = nameOf(p, what, item), given = readBook(p).filter(e => covers(what, item, e.a));
  if (!given.length) throw new StudioError('invalid', `There is no approval of ${name} that could be taken back.`);
  needKey(home, p.root); await unlock(home, pin);
  const at = given.reduce((last, { a, bad }) => (!bad && a.at > last ? a.at : last), new Date().toISOString());
  await save(p, a => !covers(what, item, a), [], [], [{ at, do: `revoke ${idOf(what, item)}`, text: `Approval taken back: ${name}${what === 'plan' ? ' with its facts' : ''}` }]);
}
/** For the log: 'plan', 'still s01.tall'. */
const idOf = (what: What, item: string): string => (what === item ? item : `${what} ${item}`);
const covers = (what: What, item: string, a: Approval): boolean => (a.what === what && a.item === item) || (what === 'plan' && a.what === 'fact');

/** approved.json, the films and the lines in the log: all of it or nothing. */
const save = (p: Project, keep: (a: Approval) => boolean, given: Approval[], files: [string, Buffer][], log: { do: string; text: string; at?: string }[]) => locked(p.dir, () => {
  const approvals = [...readList<Approval>(p.dir, APPROVED, 'approvals').filter(keep), ...given];
  for (const [file] of files) mkdirSync(dirname(file), { recursive: true });
  return replaceFiles([...files, [join(p.dir, APPROVED), toText({ version: 1, approvals })]], () => writeEvents(p.dir, log.map(x => ({ ...(x.at ? { at: x.at } : {}), who: 'you', role: 'review', do: x.do, text: x.text }))));
});

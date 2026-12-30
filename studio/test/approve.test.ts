// Approvals: only a person with the PIN gives them, and each one counts for exactly what this person has looked at.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createDecipheriv, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import fs, { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { nextLine } from '../commands/answer.ts';
import type { Format, Script } from '../engine/types.ts';
import { approve, createKey, hasKey, missing, pagePrint, revoke, states, type Approval, type Wish } from '../project/approve.ts';
import { addEvent, locked, readEvents } from '../project/events.ts';
import { need, nextStep, type Step } from '../project/order.ts';
import type { StudioError } from '../project/paths.ts';
import { print, printFile, sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { applyOps, type Op } from '../project/store.ts';
import { change, makeRoot, readFile, screen, writeVoice, type TestRoot } from './helpers.ts';

const PIN = '246810', WRONG = '135791', STILLS = ['s01.tall', 's01.wide', 's02.tall', 's02.wide'];
let r: TestRoot, first: TestRoot, keys = '', approved = '';

const file = (...names: string[]) => join(r.dir, ...names), keyFile = (home = r.home) => join(home, '.video-studio', 'key.json'), keyList = () => join(r.root, 'studio.keys.json');
const p = () => readProject(r.root, 'mini');
const yes = (what: Wish['what'], item: string = what, pin = PIN, seen?: string) => approve(p(), [{ what, item, seen }], pin, r.home);
const all = async () => Object.fromEntries((await states(p())).map(x => [x.item, x]));
const stateOf = async (...items: string[]) => { const s = await all(); return items.map(i => s[i]!.state); };
const whyOf = async (item: string) => (await all())[item]!.why;
const fails = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.stack); for (const x of parts) assert.match(`${e.message} ${e.fix ?? ''}`, x); return true; };
const go = (...ops: Op[]) => applyOps(r.root, 'mini', ops, { who: 'you' });
const still = (item: string, height = 160) => { mkdirSync(file('stills'), { recursive: true }); writeFileSync(file('stills', `${item}.png`), screen(90, height)); };
const entries = () => (JSON.parse(readFile(file('approved.json'))) as { approvals: Approval[] }).approvals;
const write = (list: unknown[]) => writeFileSync(file('approved.json'), JSON.stringify({ version: 1, approvals: list }));
/** The brief asks for the tall film only. */
const onlyTall = () => writeFileSync(file('brief.md'), readFile(file('brief.md')).replace('place-wide: website\n', ''));
/** The plan with its facts and all stills are approved, as in the first film. */
const ready = () => writeFileSync(file('approved.json'), approved);
/** Everything that comes before the page. */
const films = async () => { ready(); onlyTall(); for (const x of ['de.tall', 'en.tall']) { await draft(x); await yes('film', x); } };

const CHECKS = ['start', 'beat', 'pace', 'read', 'kit', 'loud', 'order', 'safe', 'still', 'facts'];
interface Check { n: number; id: string; name: string; state: 'ok' | 'bad' | 'open'; found: string; items: { text: string; fix: string }[] }
/** What the export and the checks leave in out/. */
async function draft(item = 'de.tall', edit: (list: Check[]) => Check[] = x => x) {
  const [lang, format] = item.split('.') as [string, Format], name = file('out', `mini-${format}-${lang}-draft`), mp4 = `${name}.mp4`, bytes = randomBytes(5000);
  mkdirSync(file('out'), { recursive: true }); writeFileSync(mp4, bytes);
  const print = await printFile(mp4), made = await sourcePrint(p(), lang, format);
  writeFileSync(`${name}.json`, JSON.stringify({ file: mp4, print, made, format, lang, frames: 180, seconds: 6, lufs: -14, peak: -1.5, ahead: [], at: new Date().toISOString() }));
  const checked = (change: (list: Check[]) => Check[], of = print) => writeFileSync(`${name}.checks.json`, JSON.stringify({ print: of, checks: change(CHECKS.map((id, i) => ({ n: i + 1, id, name: `Check ${id}`, state: 'ok', found: 'fine', items: [] }))) }));
  checked(edit);
  return { mp4, json: `${name}.json`, checks: `${name}.checks.json`, bytes, print, checked };
}
/** What the checks of the page leave in out/. */
const PAGE_CHECKS = ['facts', 'links', 'calm', 'order', 'narrow', 'cover', 'access', 'weight'], pageChecks = () => file('out', 'page.checks.json');
async function checkPage(edit: (list: Omit<Check, 'n'>[]) => Omit<Check, 'n'>[] = x => x) {
  mkdirSync(file('out'), { recursive: true });
  writeFileSync(pageChecks(), JSON.stringify({ print: (await pagePrint(p())).print, checks: edit(PAGE_CHECKS.map(id => ({ id, name: `Check ${id}`, state: 'ok', found: 'fine', items: [] }))) }));
}
/** page.json as short as it can be, with more sections behind the headline. */
const content = (title = 'Alles an einem Ort.', more: object[] = [], fact = 'F1', lang = 'de') => writeFileSync(file('page.json'), JSON.stringify({ version: 1, lang, title: { text: title, fact: 'none' }, description: { text: title, fact: 'none' }, legal: [], sections: [{ id: 'start', kind: 'hero', title: { text: title, fact } }, ...more] }));
/** What a build leaves in out/: what the page was made from. */
async function built() {
  const of = JSON.parse(readFile(file('page.json'))) as { lang: string }, now = p(); mkdirSync(file('out'), { recursive: true });
  writeFileSync(file('out', 'page.build.json'), JSON.stringify({ made: print(of), film: print([await sourcePrint(now, of.lang, 'tall'), await sourcePrint(now, of.lang, 'wide')]), parts: print([]) }));
}
/** A page that is built and checked. */
async function page(title = 'Alles an einem Ort.') {
  mkdirSync(file('site', 'dist', 'assets'), { recursive: true }); content(title);
  writeFileSync(file('site', 'dist', 'index.html'), `<h1>${title}</h1>`); writeFileSync(file('site', 'dist', 'assets', 'film.js'), 'export {};');
  await built(); await checkPage();
}

// The key and the first approvals are made once, because every use of the PIN takes half a second on purpose.
before(async () => {
  r = first = await makeRoot();
  await createKey(r.home, r.root, PIN, ' Büro-PC '); keys = readFile(keyList());
  STILLS.forEach(s => still(s)); await yes('plan');
  for (const s of STILLS) await yes('still', s);
  approved = readFile(file('approved.json'));
});
beforeEach(async () => { r = await makeRoot(); cpSync(dirname(keyFile(first.home)), dirname(keyFile()), { recursive: true }); writeFileSync(keyList(), keys); STILLS.forEach(s => still(s)); });
afterEach(() => r.done());
after(() => first.done());

describe('approve: the key', () => {
  it('the key does not leave the home folder', async () => {
    await yes('plan');
    const k = JSON.parse(readFile(keyFile())) as Record<'salt' | 'iv' | 'tag' | 'data', string>, bytes = (name: keyof typeof k) => Buffer.from(k[name], 'base64');
    // Opened by hand: locked with AES-256-GCM, and the key for that comes out of the PIN with scrypt.
    const lock = createDecipheriv('aes-256-gcm', scryptSync(PIN, bytes('salt'), 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }), bytes('iv')).setAuthTag(bytes('tag'));
    const der = Buffer.concat([lock.update(bytes('data')), lock.final()]), seed = der.subarray(-32);
    const half = createPublicKey(createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).toString('base64');
    assert.deepEqual(JSON.parse(keys), { keys: [{ id: entries()[0]!.key, name: 'Büro-PC', public: half }] }, 'the public half and the name a person has given, nothing else');
    const forms = [seed, Buffer.from(seed.toString('hex')), Buffer.from(seed.toString('base64').slice(0, 42)), Buffer.from(der.toString('base64').slice(24, 62)), Buffer.from(k.data), Buffer.from(PIN)];
    const below = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name)), files = below(r.root);
    assert.ok(files.some(f => f.endsWith('approved.json')) && files.some(f => f.endsWith('events.jsonl')));
    for (const f of files) for (const x of forms) assert.ok(!readFileSync(f).includes(x), f);
    for (const f of below(r.home)) for (const x of forms.filter(x => x.toString() !== k.data)) assert.ok(!readFileSync(f).includes(x), `${f} shows it openly`);
    if (process.platform !== 'win32') assert.deepEqual([keyFile(first.home), dirname(keyFile(first.home))].map(f => statSync(f).mode & 0o777), [0o600, 0o700]);
  });

  it('needs a PIN of at least six digits or letters, and a name', async () => {
    rmSync(dirname(keyFile()), { recursive: true }); rmSync(keyList());
    for (const pin of ['', '12345', 'abc de', '12 34 5', '1234-6']) await assert.rejects(createKey(r.home, r.root, pin, 'Büro-PC'), fails('weak-pin', /at least 6/), pin);
    for (const name of ['', '  ']) await assert.rejects(createKey(r.home, r.root, PIN, name), fails('no-name', /Büro-PC/));
    assert.ok(!existsSync(dirname(keyFile())) && !existsSync(keyList())); assert.equal(hasKey(r.home, r.root), false);
  });

  it('a second repository gets the same key', async () => {
    const old = readFile(keyFile()); rmSync(keyList());
    assert.equal(hasKey(r.home, r.root), false);
    await assert.rejects(createKey(r.home, r.root, WRONG, 'Büro-PC'), fails('wrong-pin', /already has a key/)); assert.ok(!existsSync(keyList()));
    writeFileSync(keyList(), JSON.stringify({ keys: [{ id: 'aaaa', name: 'Laptop', public: 'x' }] }));
    const { key } = await createKey(r.home, r.root, PIN, 'Büro-PC'), list = JSON.parse(readFile(keyList())) as { keys: { id: string; name: string }[] };
    assert.deepEqual(list.keys.map(k => [k.id, k.name]), [['aaaa', 'Laptop'], [key, 'Büro-PC']]);
    assert.equal(readFile(keyFile()), old); assert.equal(hasKey(r.home, r.root), true);
    await createKey(r.home, r.root, PIN, 'Anders'); assert.deepEqual(JSON.parse(readFile(keyList())), list, 'it is in the list already');
  });

  it('a public half counts only under its own id', async () => {
    const [own] = (JSON.parse(keys) as { keys: { id: string; name: string; public: string }[] }).keys, foreign = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    ready(); const mixed = { ...own!, public: foreign };
    writeFileSync(keyList(), JSON.stringify({ keys: [mixed, own] })); assert.deepEqual(await stateOf('plan'), ['ok'], 'the right one stands there as well');
    writeFileSync(keyList(), JSON.stringify({ keys: [mixed] })); assert.deepEqual(await stateOf('plan'), ['open']);
    assert.equal(hasKey(r.home, r.root), false); await assert.rejects(yes('plan'), fails('no-key'), 'otherwise it would be approved and count for nothing');
    await createKey(r.home, r.root, PIN, 'Büro-PC'); assert.deepEqual(JSON.parse(readFile(keyList())), JSON.parse(keys)); assert.deepEqual(await stateOf('plan'), ['ok']);
  });

  // Whoever has forgotten the PIN makes a new key and gives the same name again. Without a number nobody could tell the two apart.
  it('a new key whose name is taken gets a number', async () => {
    const again = async (name: string) => { rmSync(dirname(keyFile()), { recursive: true }); await createKey(r.home, r.root, PIN, name); return (JSON.parse(readFile(keyList())) as { keys: { name: string }[] }).keys.at(-1)!.name; };
    assert.deepEqual([await again('Büro-PC'), await again(' büro-pc '), await again('Laptop')], ['Büro-PC 2', 'büro-pc 3', 'Laptop']);
    assert.equal(await again('Laptop'), 'Laptop 2'); await yes('plan'); assert.match(await whyOf('plan'), /with the key "Laptop 2"\.$/);
  });
});

describe('approve: the PIN', () => {
  it('a wrong PIN approves nothing, and a restart does not reset the tries', async () => {
    ready();
    const old = readFile(file('approved.json')), wrong = () => yes('still', 's01.tall', WRONG).then(() => 'ok', (e: StudioError) => e.code);
    assert.deepEqual([await wrong(), await wrong()], ['wrong-pin', 'wrong-pin']);
    const { stdout } = await promisify(execFile)(process.execPath, [join(import.meta.dirname, 'child-approve.ts'), JSON.stringify({ root: r.root, home: r.home, pin: WRONG, times: 4 })]);
    assert.deepEqual(JSON.parse(stdout), ['wrong-pin', 'wrong-pin', 'wrong-pin', 'wait']);
    await assert.rejects(yes('still', 's01.tall'), fails('wait', /Wait \d+ seconds/, /key\.json/), 'the right PIN has to wait as well');
    await assert.rejects(revoke(p(), 'plan', 'plan', PIN, r.home), fails('wait'));
    assert.equal(readFile(file('approved.json')), old); assert.deepEqual(readEvents(r.root, 'mini'), []);
    change<{ at: string }>(join(dirname(keyFile()), 'tries.json'), t => { t.at = new Date(Date.parse(t.at) - 60_000).toISOString(); });      // a minute later
    await yes('still', 's01.tall');
    assert.equal(await wrong(), 'wrong-pin', 'and the count starts again');
  });

  it('tries at the same time count one by one', async () => {
    writeFileSync(join(dirname(keyFile()), 'tries.json'), JSON.stringify({ wrong: 3, at: new Date().toISOString() }));
    const codes = await Promise.all(Array.from({ length: 4 }, () => yes('plan', 'plan', WRONG).then(() => 'ok', (e: StudioError) => e.code)));
    assert.deepEqual(codes, ['wrong-pin', 'wrong-pin', 'wait', 'wait']);
  });

  it('is needed once for several things, and then it is all of them or none', async () => {
    const stills = async () => (await states(p())).filter(x => x.what === 'still') as Wish[], none = () => assert.ok(!existsSync(file('approved.json')) && !readEvents(r.root, 'mini').length);
    const old = await stills(); still('s02.wide', 170);
    await assert.rejects(approve(p(), old, PIN, r.home), fails('changed', /^The still of "die Frage" \(wide\) has changed since you looked at it\. Nothing was approved\./)); none();
    const list = await stills();
    await assert.rejects(approve(p(), list, WRONG, r.home), fails('wrong-pin')); none();
    assert.equal((JSON.parse(readFile(join(dirname(keyFile()), 'tries.json'))) as { wrong: number }).wrong, 1, 'one wrong PIN is one try, no matter for how many things');
    await assert.rejects(approve(p(), [...list, { what: 'film', item: 'de.tall' }], PIN, r.home), fails('not-approved', /too early for the film/)); none();
    assert.deepEqual((await approve(p(), list, PIN, r.home)).map(a => a.item), STILLS); assert.deepEqual(await stateOf(...STILLS), Array(4).fill('ok'));
    assert.deepEqual(readEvents(r.root, 'mini').map(e => [e.n, e.do, e.text]), STILLS.map((x, i) => [i + 1, `approve still ${x}`, `Approved: the still of "${i < 2 ? 'der Ort' : 'die Frage'}" (${x.slice(4)})`]));
    await approve(p(), list, PIN, r.home); assert.deepEqual(entries().map(a => a.item), STILLS, 'each of them takes the place of its old approval');
  });

  it('forgives a space around the PIN, as phones like to add one', async () => { await yes('still', 's01.tall', ` ${PIN} `); });

  it('the right PIN counts, even if another program looks at the counter for a moment', async () => {
    const rm = fs.rmSync, tries = join(dirname(keyFile()), 'tries.json'); let held = 2;                              // a virus scanner on Windows
    fs.rmSync = (f, o) => { if (f === tries && held-- > 0) throw Object.assign(new Error('EBUSY: simulated, unlink'), { code: 'EBUSY' }); rm(f, o); }; syncBuiltinESMExports();
    try { await yes('still', 's01.tall'); } finally { fs.rmSync = rm; syncBuiltinESMExports(); }
    assert.deepEqual(await stateOf('s01.tall'), ['ok']); assert.ok(!existsSync(tries));
  });

  it('says what to do as long as there is no key', async () => {
    rmSync(keyList()); await assert.rejects(yes('plan'), fails('no-key', /does not know the key of this computer/, /studio/));
    rmSync(dirname(keyFile()), { recursive: true }); await assert.rejects(yes('plan'), fails('no-key', /has no key yet/, /studio/));
    assert.ok(!existsSync(file('approved.json')));
  });

  it('a broken file in the home folder locks nobody out', async () => {
    for (const bad of ['{', 'null']) { writeFileSync(join(dirname(keyFile()), 'tries.json'), bad); await yes('still', 's01.tall'); }
    const helps = (e: StudioError) => fails('bad-json', /key of this computer/, /[Dd]elete .*key\.json/, /stays approved/)(e), good = JSON.parse(readFile(keyFile())) as Record<string, string>;
    for (const bad of ['{', 'null', '{}', { ...good, data: undefined }, { ...good, salt: 5 }, { ...good, tag: good.tag!.slice(0, 6) }]) {               // GCM would also take the first four bytes of a tag for the whole one
      writeFileSync(keyFile(), typeof bad === 'string' ? bad : JSON.stringify(bad)); assert.equal(hasKey(r.home, r.root), false, JSON.stringify(bad));
      await assert.rejects(yes('still', 's02.tall'), helps); await assert.rejects(createKey(r.home, r.root, PIN, 'Büro-PC'), helps);
    }
    rmSync(keyFile()); await createKey(r.home, r.root, '1357911', 'Büro-PC'); await yes('still', 's02.tall', '1357911');
    assert.deepEqual(await stateOf('s01.tall', 's02.tall'), ['ok', 'ok'], 'the old approvals still count');
  });
});

describe('approve: what counts', () => {
  it('lists everything in the order of the work', async () => {
    const list = await states(p());
    assert.deepEqual(list.map(x => `${x.what} ${x.item}`), ['plan plan', 'fact F1', 'fact F2', ...STILLS.map(s => `still ${s}`), 'film de.tall', 'film de.wide', 'film en.tall', 'film en.wide', 'page page']);
    assert.ok(list.every(x => x.state === 'open' && x.why));
    onlyTall(); assert.deepEqual((await states(p())).map(x => x.item), ['plan', 'F1', 'F2', 's01.tall', 's02.tall', 'de.tall', 'en.tall', 'page'], 'only the formats of the brief');
    writeFileSync(file('brief.md'), readFile(file('brief.md')).replace('place-tall: instagram-reel\n', ''));
    assert.equal((await states(p())).length, 12, 'both, if the brief names none');
    await go({ do: 'set', at: 'languages', to: ['en', 'de'] }); assert.deepEqual((await states(p())).filter(x => x.what === 'film').map(x => x.item), ['de.tall', 'de.wide', 'en.tall', 'en.wide'], 'the main language first');
  });

  it('the plan is approved together with its facts', async () => {
    const given = await yes('plan');
    assert.deepEqual(given.map(a => `${a.what} ${a.item}`), ['plan plan', 'fact F1', 'fact F2']);
    assert.deepEqual(entries(), given);
    assert.deepEqual(await stateOf('plan', 'F1', 'F2', 's01.tall'), ['ok', 'ok', 'ok', 'open']);
    assert.match(await whyOf('plan'), /^Approved on \d+ \w+ \d{4} with the key "Büro-PC"\.$/);
    assert.deepEqual(readEvents(r.root, 'mini').map(e => [e.who, e.role, e.do, e.text]), [['you', 'review', 'approve plan', 'Approved: the plan with the facts F1 and F2']]);
    assert.deepEqual(readdirSync(r.dir).filter(f => f.startsWith('.')), []);
  });

  it('an entry written by hand does not count', async () => {
    ready();
    const real = entries(), [plan, f1, f2] = real as [Approval, Approval, Approval];
    const cases: [string, unknown[], string][] = [
      ['no signature', [{ ...plan, sig: undefined }], 'plan'], ['an invented one', [{ ...plan, sig: Buffer.alloc(64, 7).toString('base64') }], 'plan'], ['nonsense', [{ ...plan, sig: 5 }], 'plan'],
      ['the one of another fact', [plan, f1, { ...f2, sig: f1.sig }], 'F2'], ['another date', [{ ...f1, at: '2030-01-01T00:00:00.000Z' }], 'F1'], ['another item', [{ ...f1, item: 'F2' }], 'F2'],
      ['another kind', [{ ...f1, what: 'plan', item: 'plan' }], 'plan'],
    ];
    for (const [name, list, item] of cases) {
      write(list);
      assert.deepEqual(await stateOf(item), ['open'], name); assert.match(await whyOf(item), /written or changed by hand/, name);
    }
    await go({ do: 'set', at: 'scenes/s01/to', to: 2.5 }, { do: 'set', at: 'scenes/s02/from', to: 2.5 }, { do: 'set', at: 'scenes/s01/still', to: 2 });
    const now = (await all()).plan!.seen; write([{ ...plan, print: now }]);
    assert.deepEqual(await stateOf('plan'), ['open'], 'the fingerprint of the new plan with the old signature');
    write([null, 5, 'x', {}, [], ...real]); assert.deepEqual(await stateOf('plan', 'F1', 's01.tall'), ['stale', 'ok', 'ok'], 'nonsense beside real entries does no harm');
  });

  it('an entry signed with a foreign key does not count', async () => {
    const own = keys; rmSync(dirname(keyFile()), { recursive: true }); rmSync(keyList());
    await createKey(r.home, r.root, PIN, 'Fremd'); await yes('plan');
    assert.deepEqual(await stateOf('plan', 'F1'), ['ok', 'ok']);
    const foreign = JSON.parse(readFile(keyList())) as { keys: object[] };
    writeFileSync(keyList(), own);
    assert.deepEqual(await stateOf('plan', 'F1'), ['open', 'open']); assert.match(await whyOf('plan'), /studio\.keys\.json/);
    writeFileSync(keyList(), JSON.stringify({ keys: [...(JSON.parse(own) as { keys: object[] }).keys, ...foreign.keys] }));
    assert.deepEqual(await stateOf('plan', 'F1'), ['ok', 'ok'], 'two computers can approve, if both are in the list');
  });

  it('an approval counts for its film only', async () => {
    ready(); cpSync(r.dir, join(r.root, 'projects', 'zwilling'), { recursive: true });
    assert.ok((await states(readProject(r.root, 'zwilling'))).every(x => x.state === 'open'));
  });

  it('new times ask again, new words do not', async () => {
    ready(); assert.deepEqual(await stateOf('plan', 'F1', 'F2', ...STILLS), Array(7).fill('ok'));
    await go({ do: 'set', at: 'texts/ask/text/de', to: 'Einfach\nfragen.' }, { do: 'set', at: 'scenes/s01/name', to: 'Ort' }, { do: 'set', at: 'title', to: 'Neu' }, { do: 'set', at: 'scenes/s01/still', to: 2 });
    assert.deepEqual(await stateOf('plan'), ['ok']);
    const border = (t: number) => go({ do: 'set', at: 'scenes/s01/to', to: t }, { do: 'set', at: 'scenes/s02/from', to: t });
    await border(2.5);
    assert.deepEqual(await stateOf('plan', 'F1', 'F2'), ['stale', 'ok', 'ok']); assert.equal(await whyOf('plan'), 'The scene times have changed since you approved the plan.');
    await border(3); assert.deepEqual(await stateOf('plan'), ['ok'], 'the same times as before');
    await go({ do: 'set', at: 'bpm', to: 60 }, { do: 'set', at: 'productBy', to: 2 });
    assert.equal(await whyOf('plan'), 'The beat and the second by which the product must be visible have changed since you approved the plan.');
  });

  it('a new or changed fact is open, the others stay', async () => {
    ready(); const facts = readFile(file('facts.md'));
    writeFileSync(file('facts.md'), facts.replace('per Frage durchsuchbar', 'sofort durchsuchbar') + '- F3: Neu. | source: docs/facts.md\n');
    assert.deepEqual(await stateOf('plan', 'F1', 'F2', 'F3'), ['ok', 'ok', 'open', 'open']);
    assert.match(await whyOf('F2'), /changed since you approved it/); assert.match(await whyOf('F3'), /new/);
    await yes('plan'); assert.deepEqual(await stateOf('plan', 'F1', 'F2', 'F3'), ['ok', 'ok', 'ok', 'ok']);
    writeFileSync(file('facts.md'), facts); await yes('plan');
    assert.deepEqual(entries().filter(a => a.what === 'fact').map(a => a.item), ['F1', 'F2'], 'facts that are gone do not stay in the file');
    assert.deepEqual(await stateOf(...STILLS), Array(4).fill('ok'), 'and the stills keep their approvals');
  });

  it('a plan that breaks its own rules cannot be approved', async () => {
    change<Script>(file('script.json'), s => { s.scenes[1]!.id = 's01'; }); await assert.rejects(yes('plan'), fails('invalid', /"s01" twice/));
    change<Script>(file('script.json'), s => { s.scenes[1]!.id = 's02'; s.scenes[1]!.from = 3.5; });
    await assert.rejects(yes('plan'), fails('invalid', /s02 starts at 3\.5 s, but s01 ends at 3 s/));
    change<Script>(file('script.json'), s => { s.scenes = []; }); await assert.rejects(yes('plan'), fails('invalid', /no scenes/));
  });

  it('a number that two facts share is no approval for either of them', async () => {
    ready(); writeFileSync(file('facts.md'), readFile(file('facts.md')) + '- F1: Etwas ganz anderes. | source: docs/facts.md\n');
    assert.deepEqual(await stateOf('plan', 'F1', 'F2'), ['ok', 'open', 'ok']); assert.match(await whyOf('F1'), /F1 .*more than once in facts\.md/);
    await assert.rejects(yes('plan'), fails('invalid', /F1 .*more than once in facts\.md/)); assert.equal(readFile(file('approved.json')), approved);
  });

  it('knows only items of this film', async () => {
    for (const [what, item, possible] of [['still', 's09.tall', /s01\.tall, s01\.wide/], ['still', 's01', /s01\.tall/], ['film', 'fr.tall', /de\.tall, de\.wide/], ['page', 'x', /page/], ['plan', 'F1', /plan/]] as const) {
      await assert.rejects(yes(what, item), fails('invalid', possible), item);
    }
    // The server hands over what a request says, and that can be anything.
    ready(); await draft(); await assert.rejects(yes('fact' as 'plan', 'F1'), fails('invalid', /together with the plan/));
    for (const what of ['x', '__proto__', 'constructor']) await assert.rejects(yes(what as 'plan', 'plan'), fails('invalid', /There is no/), what);
  });

  it('a broken file closes everything instead of stopping the studio', async () => {
    ready(); const good = readFile(file('approved.json'));
    for (const bad of ['{ "approvals": [\n<<<<<<< HEAD\n', '[]', '{ "approvals": 5 }']) {
      writeFileSync(file('approved.json'), bad);
      const list = await states(p()); assert.ok(list.every(x => x.state === 'open' && /approved\.json/.test(x.why)), bad);
      await assert.rejects(yes('plan'), /approved\.json/); await assert.rejects(revoke(p(), 'plan', 'plan', PIN, r.home), /approved\.json/);
      assert.equal(readFile(file('approved.json')), bad, 'left as it is, so that nothing gets lost');
    }
    writeFileSync(file('approved.json'), good); writeFileSync(keyList(), '{');
    assert.ok((await states(p())).every(x => x.state === 'open' && /studio\.keys\.json/.test(x.why)));
    await assert.rejects(yes('plan'), /studio\.keys\.json/); assert.equal(hasKey(r.home, r.root), false);
    writeFileSync(keyList(), JSON.stringify({ keys: [null, { id: entries()[0]!.key, name: 'x', public: 'not a key' }] }));
    assert.deepEqual(await stateOf('plan'), ['open']);
  });

  it('nobody approves something else than what they looked at', async () => {
    const seen = (await all()).plan!.seen;
    writeFileSync(file('facts.md'), readFile(file('facts.md')).replace('per Frage', 'sofort'));
    await assert.rejects(yes('plan', 'plan', PIN, seen), fails('changed', /look at it again/i));
    await go({ do: 'set', at: 'productBy', to: 2 }); await assert.rejects(yes('plan', 'plan', PIN, seen), fails('changed'));
    assert.ok(!existsSync(file('approved.json')));
    await yes('plan', 'plan', PIN, (await all()).plan!.seen); assert.deepEqual(await stateOf('plan', 'F2'), ['ok', 'ok']);
    const picture = (await all())['s01.tall']!.seen; still('s01.tall', 170); await assert.rejects(yes('still', 's01.tall', PIN, picture), fails('changed'));
  });

  it('approvals and changes at the same time do not lose each other', async () => {
    await Promise.all([yes('still', 's01.tall'), yes('still', 's02.tall'), go({ do: 'set', at: 'volume/music', to: 0.5 }), go({ do: 'set', at: 'volume/voice', to: 0.9 })]);
    assert.deepEqual(await stateOf('s01.tall', 's02.tall', 's01.wide'), ['ok', 'ok', 'open']);
    assert.deepEqual(readEvents(r.root, 'mini').map(e => e.n), [1, 2, 3, 4]);
  });

  it('waits for whoever is writing into the film', async () => {
    let early = true;
    await Promise.all([locked(r.dir, async () => { await sleep(1500); early = existsSync(file('approved.json')); }), yes('still', 's01.tall')]);
    assert.equal(early, false); assert.deepEqual(await stateOf('s01.tall'), ['ok']);
  });
});

describe('approve: a still', () => {
  it('counts as long as the picture stays the same', async () => {
    ready(); const old = readFileSync(file('stills', 's01.tall.png'));
    still('s01.tall', 170);
    assert.deepEqual(await stateOf(...STILLS), ['stale', 'ok', 'ok', 'ok']); assert.equal(await whyOf('s01.tall'), 'The picture has changed since you approved the still of "der Ort" (tall).');
    writeFileSync(file('stills', 's01.tall.png'), old); assert.deepEqual(await stateOf('s01.tall'), ['ok']);
    rmSync(file('stills', 's01.tall.png')); assert.deepEqual(await stateOf('s01.tall'), ['stale']); assert.match(await whyOf('s01.tall'), /gone.*npx studio stills mini/);
    await assert.rejects(yes('still', 's01.tall'), fails('no-still', /npx studio stills mini/));
    writeFileSync(file('stills', 's01.tall.png'), readFileSync(file('stills', 's02.wide.png'))); still('s01.tall', 170);
    await yes('still', 's01.tall'); assert.deepEqual(await stateOf('s01.tall'), ['ok']);
    assert.equal(entries().filter(a => a.item === 's01.tall').length, 1, 'the new approval takes the place of the old one');
    assert.equal(readEvents(r.root, 'mini').at(-1)!.text, 'Approved: the still of "der Ort" (tall)');
  });

  it('is not approved with the picture of another scene or format', async () => {
    ready(); const [, , , tall] = entries() as [Approval, Approval, Approval, Approval];                      // all four stand-ins are the same picture
    assert.equal(tall.item, 's01.tall'); write([{ ...tall, item: 's02.tall' }]);
    assert.deepEqual(await stateOf('s02.tall'), ['open']);
  });
});

describe('approve: a film', () => {
  it('needs the plan, its facts and its stills first', async () => {
    await draft();
    await assert.rejects(yes('film', 'de.tall'), fails('not-approved', /the plan, the fact F1, the fact F2, the still of "der Ort" \(tall\) and the still of "die Frage" \(tall\)/));
    write((JSON.parse(approved) as { approvals: Approval[] }).approvals.filter(a => a.item !== 'F2' && a.item !== 's02.tall'));
    await assert.rejects(yes('film', 'de.tall'), fails('not-approved', /First approve the fact F2 and the still of "die Frage" \(tall\)\./));
    ready(); writeFileSync(file('facts.md'), readFile(file('facts.md')) + '- F3: Nur eine Notiz. | source: docs/facts.md\n');
    assert.deepEqual(await stateOf('F3'), ['open']); await yes('film', 'de.tall');                                              // no text of this film uses F3
  });

  // The checks were green for exactly this film, but they do not run again when somebody takes the source of a claim away.
  it('is not approved while something in the plan stops it, for example a text whose fact is gone', async () => {
    ready(); await draft(); const facts = readFile(file('facts.md')), without = (id: string) => writeFileSync(file('facts.md'), facts.replace(new RegExp(`^- ${id}: .*\\n`, 'm'), ''));
    without('F1'); const next = await nextStep(p()), rows = await states(p());
    await assert.rejects(yes('film', 'de.tall'), fails('invalid', /^The film \(tall, de\) cannot be approved yet\. "l1" names the fact F1, which is not in facts\.md\. Add it there with its source, or write "none"/)); assert.ok(!existsSync(join(r.root, 'renders')));
    assert.deepEqual(missing(p(), rows, ['plan', 'fact']), ['the fact F1 (not in facts.md)']); assert.deepEqual(missing(p(), rows, ['plan']), []);
    assert.deepEqual([next.step, next.who], ['plan', 'assistant']); assert.match(next.text, /^You have nothing to do right now, this is for the assistant: "l1" names the fact F1, which is not in facts\.md\./);
    await assert.rejects(need(p(), 'export', { ahead: false }), fails('not-approved', /still missing: the fact F1 \(not in facts\.md\)\. .*names the fact F1/)); await assert.rejects(yes('plan'), fails('invalid', /The plan cannot be approved yet\. "l1" names the fact F1/));
    writeFileSync(file('facts.md'), facts + '- F2: Etwas ganz anderes. | source: docs/facts.md\n'); await assert.rejects(yes('film', 'de.tall'), fails('invalid', /facts\.md has the number F2 twice/));
    writeFileSync(file('facts.md'), facts); change<Script>(file('script.json'), s => { delete s.texts[0]!.text.en; }); assert.ok(await yes('film', 'de.tall'), 'a mistake in another language does not stop this film');
  });

  it('counts only as this file', async () => {
    ready();
    const refused = (code: string, ...parts: RegExp[]) => assert.rejects(yes('film', 'de.tall'), fails(code, ...parts));
    await refused('no-draft', /npx studio export mini/);
    const d = await draft(), one = Buffer.from(d.bytes); one[2500]! ^= 1; writeFileSync(d.mp4, one);
    await refused('draft-changed', /npx studio export mini/);
    writeFileSync(d.mp4, d.bytes); await go({ do: 'set', at: 'moves/s01.screen/tall/x', to: 500 });
    await refused('draft-old', /npx studio export mini/);
    await go({ do: 'set', at: 'moves/s01.screen/tall/x', to: 540 }); rmSync(d.checks); await refused('not-checked', /npx studio check mini/);
    d.checked(x => x, 'aaaaaaaaaaaaaaaa'); await refused('not-checked', /another version of the draft/, /npx studio check mini/);
    d.checked(x => x.map(c => (c.id === 'loud' ? { ...c, state: 'bad', found: '-12 LUFS', items: [{ text: 'The film is 2 dB too loud.', fix: 'Export it again.' }] } : c)));
    await refused('check-failed', /"Check loud"/, /-12 LUFS/, /2 dB too loud/);
    d.checked(x => x.filter(c => c.id !== 'beat')); await refused('check-failed', /"beat" \(not done yet\)/);
    d.checked(x => x.map(c => (c.id === 'still' ? { ...c, state: 'open', items: [{ text: 'Not approved yet.', fix: '' }] } : c))); await refused('not-checked', /was checked before its stills were approved, so the checks have to run once more/, /npx studio check mini/);
    d.checked(x => x.map(c => (c.id === 'order' ? { ...c, state: 'open' } : c))); await refused('check-failed', /"Check order" \(not done yet\)/);
    d.checked(() => []); await refused('check-failed', /"start"/, /"facts"/);
    writeFileSync(d.checks, '{'); await refused('bad-json', /checks\.json/);
    writeFileSync(d.json, '{'); await refused('bad-json', /draft\.json/);
    await draft(); await assert.rejects(yes('film', 'de.tall', WRONG), fails('wrong-pin'));
    assert.equal(readFile(file('approved.json')), approved); assert.ok(!existsSync(join(r.root, 'renders')));
  });

  it('is copied exactly', async () => {
    ready(); const d = await draft(), out = join(r.root, 'renders', 'mini-tall-de.mp4');
    const [a] = await yes('film', 'de.tall');
    assert.deepEqual(readFileSync(out), d.bytes); assert.deepEqual(readdirSync(dirname(out)), ['mini-tall-de.mp4']);
    assert.deepEqual([a!.what, a!.item, a!.print, a!.made], ['film', 'de.tall', d.print, await sourcePrint(p(), 'de', 'tall')]);
    assert.deepEqual(await stateOf('de.tall', 'de.wide', 'en.tall'), ['ok', 'open', 'open']);
    assert.equal(readEvents(r.root, 'mini').at(-1)!.text, 'Approved: the film (tall, de), now in renders/mini-tall-de.mp4');
    await draft(); assert.deepEqual(readFileSync(out), d.bytes); assert.deepEqual(await stateOf('de.tall'), ['ok'], 'a new draft changes nothing about the approved film');
    const next = await draft(); await yes('film', 'de.tall');
    assert.deepEqual(readFileSync(out), next.bytes, 'only a new approval does'); assert.equal(entries().filter(x => x.what === 'film').length, 1);
  });

  it('is neither approved nor copied if the log cannot be written', async () => {
    ready(); await draft(); const add = fs.appendFileSync; fs.appendFileSync = () => { throw Object.assign(new Error('ENOSPC: simulated, write'), { code: 'ENOSPC' }); }; syncBuiltinESMExports();
    try { await assert.rejects(yes('film', 'de.tall'), fails('disk-full')); } finally { fs.appendFileSync = add; syncBuiltinESMExports(); }
    assert.equal(readFile(file('approved.json')), approved); assert.deepEqual(readdirSync(join(r.root, 'renders')), []);
  });

  it('gets stale with a later change', async () => {
    ready(); await draft(); await yes('film', 'de.tall');
    const out = join(r.root, 'renders', 'mini-tall-de.mp4'), bytes = readFileSync(out), says = async (why: RegExp) => { assert.deepEqual(await stateOf('de.tall'), ['stale']); assert.match(await whyOf('de.tall'), why); };
    await go({ do: 'set', at: 'moves/s01.screen/tall/x', to: 500 });
    await says(/^The movements have changed since you approved the film \(tall, de\)\.$/); assert.deepEqual(readFileSync(out), bytes, 'the file stays');
    await go({ do: 'set', at: 'moves/s01.screen/tall/x', to: 540 }); assert.deepEqual(await stateOf('de.tall'), ['ok']);
    await go({ do: 'set', at: 'moves/s01.screen/wide/x', to: 900 }); assert.deepEqual(await stateOf('de.tall'), ['ok'], 'that is only seen in the wide film');
    await go({ do: 'set', at: 'texts/contracts/text/en', to: 'Papers' }); assert.deepEqual(await stateOf('de.tall'), ['ok'], 'that is only seen in the English film');
    const undo = [readFile(file('script.json')), readFile(file('edit.json'))], back = () => { writeFileSync(file('script.json'), undo[0]!); writeFileSync(file('edit.json'), undo[1]!); };
    for (const [op, why] of [
      [{ do: 'set', at: 'texts/contracts/text/de', to: 'Papiere' }, /^The texts have/], [{ do: 'set', at: 'volume/music', to: 0.1 }, /^The volumes have/], [{ do: 'set', at: 'colors/accent', to: 'primaryBright' }, /^The colours have/],
      [{ do: 'set', at: 'effects/s01.hit/gain', to: 0.1 }, /^The sounds have/], [{ do: 'set', at: 'music/sections/s01/cut', to: 900 }, /^The music has/], [{ do: 'set', at: 'starts/l1/t', to: 0.4 }, /^The line starts have/],
      [{ do: 'set', at: 'lines/l1/text/de', to: 'Alles hier an einem Ort.' }, /^The spoken lines have/], [{ do: 'set', at: 'cues/ask/at/de', to: 'l2' }, /^The cues have/], [{ do: 'add', at: 'holds', item: { id: 's01.read', from: 1, to: 2, why: 'x' } }, /^The reading times have/],
      [{ do: 'set', at: 'productBy', to: 2 }, /^The second by which the product must be visible has/], [{ do: 'set', at: 'title', to: 'x' }, /^The title has/],
    ] as [Op, RegExp][]) { await go(op); await says(why); back(); }
    appendFileSync(file('scenes', 's01.js'), '\n// new\n'); await says(/^The scene code has/); writeFileSync(file('scenes', 's01.js'), readFile(file('scenes', 's01.js')).slice(0, -8));
    writeFileSync(file('assets', 'screen.png'), screen(900, 561)); await says(/^The pictures have/); writeFileSync(file('assets', 'screen.png'), screen(900, 560));
    writeFileSync(file('voice', 'de', 'l1.wav'), 'x'); await says(/^The voice recording has/); writeVoice(r.root, 'de');
    change<{ colors: { primary: string } }>(join(r.root, 'brand', 'brand.json'), b => { b.colors.primary = '#123456'; }); await says(/^The brand kit has/); cpSync(join(first.root, 'brand'), join(r.root, 'brand'), { recursive: true });
    assert.deepEqual(await stateOf('de.tall'), ['ok']);
    write(entries().map(({ parts, ...a }) => a)); await go({ do: 'set', at: 'title', to: 'x' }); await says(/^The film \(tall, de\) has changed since you approved it\.$/); back();
    appendFileSync(out, 'x'); await says(/renders\/mini-tall-de\.mp4 is not the file you approved/);
    rmSync(out); await says(/renders\/mini-tall-de\.mp4 is gone/);
  });

  it('has no still of its own in the second language', async () => {
    ready(); const { checked } = await draft('en.tall', x => x.filter(c => c.id !== 'still'));
    await yes('film', 'en.tall'); assert.ok(existsSync(join(r.root, 'renders', 'mini-tall-en.mp4')));
    checked(x => x.map(c => (c.id === 'still' ? { ...c, state: 'open' } : c))); await yes('film', 'en.tall');
    checked(x => x.map(c => (c.id === 'still' ? { ...c, state: 'bad' } : c))); await assert.rejects(yes('film', 'en.tall'), fails('check-failed', /"Check still"/));
    checked(x => x.map(c => (c.id === 'order' ? { ...c, state: 'open' } : c))); await assert.rejects(yes('film', 'en.tall'), fails('check-failed', /"Check order"/));
  });

  it('is the one the person has listened to', async () => {
    const parts = ['.mp4', '.json', '.checks.json'].map(x => file('out', `mini-tall-de-draft${x}`)), take = () => parts.map(f => readFileSync(f)), put = (all: Buffer[]) => all.forEach((x, i) => writeFileSync(parts[i]!, x));
    ready(); await draft(); const { seen } = (await all())['de.tall']!, old = take();
    await draft(); await assert.rejects(yes('film', 'de.tall', PIN, seen), fails('changed'));
    const next = take(); put(old); const given = yes('film', 'de.tall', PIN, seen); put(next);                                         // the next draft arrives while the PIN is being checked
    await assert.rejects(given, fails('draft-changed')); assert.ok(!existsSync(join(r.root, 'renders')));
  });
});

describe('approve: the page', () => {
  it('needs a built page and the films of the main language', async () => {
    ready(); await assert.rejects(yes('page'), fails('no-page', /page\.json/, /npx studio site mini new/));
    writeFileSync(file('page.json'), '{}'); await assert.rejects(yes('page'), fails('no-page', /not been built/, /npx studio site mini build/));
    await page(); await assert.rejects(yes('page'), fails('not-approved', /First approve the film \(tall, de\) and the film \(wide, de\)\./));
    rmSync(file('page.json')); await assert.rejects(yes('page'), fails('no-page', /page\.json/, /npx studio site mini new/));
  });

  it('needs its own checks, all green and for exactly this build', async () => {
    ready(); onlyTall(); await draft(); await yes('film', 'de.tall'); await page(); const old = readFile(file('approved.json'));
    const refused = (code: string, ...parts: RegExp[]) => assert.rejects(yes('page'), fails(code, /npx studio site mini check/, ...parts)), one = (id: string, x: Partial<Check>) => checkPage(l => l.map(c => (c.id === id ? { ...c, ...x } : c)));
    rmSync(pageChecks()); await refused('not-checked', /^The product page has not been checked yet\./);
    await one('cover', { state: 'bad', found: '1 place', items: [{ text: 'The card hides the headline.', fix: 'Move it.' }] }); await refused('check-failed', /"Check cover" \(1 place\): The card hides the headline\./);
    await one('access', { state: 'open' }); await refused('check-failed', /"Check access" \(not done yet\)/);
    await checkPage(l => l.filter(c => c.id !== 'weight')); await refused('check-failed', /"weight" \(not done yet\)/);
    await checkPage(); writeFileSync(file('site', 'dist', 'index.html'), '<h1>Neu</h1>'); await refused('not-checked', /another version of the product page/);
    await checkPage(); assert.equal(readFile(file('approved.json')), old); await yes('page'); assert.deepEqual(await stateOf('page'), ['ok']);
  });

  it('says that it is old, and not that its checks are', async () => {
    await films(); await page(); const old = (why: RegExp) => assert.rejects(yes('page'), fails('page-old', why, /npx studio site mini build$/)), stamp = file('out', 'page.build.json');
    content('Neu'); await old(/^page\.json has changed since the page was built\./); assert.match((await nextStep(p())).text, /page\.json has changed since the page was built\. Next: npx studio site mini build$/);
    await built(); await checkPage(); const good = readFile(stamp); change<{ film: string }>(stamp, x => { x.film = 'another one'; }); await old(/^The film has changed since the page was built\./);
    rmSync(stamp); await old(/changed since the page was built/); writeFileSync(stamp, good); await yes('page');
  });

  it('is not approved with a mistake in it, for example a text whose fact is gone', async () => {
    await films(); writeFileSync(file('facts.md'), readFile(file('facts.md')) + '- F3: Nur auf der Seite. | source: docs/facts.md\n'); await yes('plan');
    await page(); content('Neu', [{ id: 'wer', kind: 'text', title: { text: 'Wer wir sind', fact: 'F3' }, paragraphs: [{ text: 'Neu', fact: 'none' }] }]); await built(); await checkPage(); assert.match((await nextStep(p())).text, /^Look at the product page/);
    writeFileSync(file('facts.md'), readFile(file('facts.md')).replace(/^- F3: .*\n/m, '')); const says = /page\.json, section "wer": "Wer wir sind" names the fact F3, which is not in facts\.md\. Add it there with its source/;
    await assert.rejects(yes('page'), fails('invalid', /^The product page cannot be approved yet\. /, says)); assert.deepEqual(missing(p(), await states(p()), ['fact'], { page: true }), ['the fact F3 (not in facts.md)']); assert.deepEqual(missing(p(), await states(p()), ['fact']), []);
    const { step, who, text } = await nextStep(p()); assert.deepEqual([step, who], ['page', 'assistant']); assert.match(text, says);
    writeFileSync(file('page.json'), '{ "sections": 5 }'); assert.match((await nextStep(p())).text, /You have nothing to do right now, this is for the assistant: .*page\.json/); writeFileSync(file('page.json'), '{'); assert.match((await nextStep(p())).text, /page\.json is not valid JSON/);
  });

  it('shows only films that are approved', async () => {
    ready(); onlyTall(); await draft(); await yes('film', 'de.tall'); await page();
    const onPage = file('site', 'dist', 'media', 'mini-tall-de-1a2b3c.mp4'); mkdirSync(dirname(onPage)); writeFileSync(onPage, 'an older draft, from a page that was built ahead'); await checkPage();
    await assert.rejects(yes('page'), fails('page-old', /shows a version of the film that is not approved/, /npx studio site mini build/));
    writeFileSync(onPage, readFileSync(join(r.root, 'renders', 'mini-tall-de.mp4'))); writeFileSync(file('site', 'dist', 'clip.1a2b3c.mp4'), 'a clip that a part of the page has brought along');
    await checkPage(); await yes('page'); assert.deepEqual(await stateOf('page'), ['ok']);
  });

  it('does not go out without the film that it promises', async () => {
    ready(); onlyTall(); await page(); const promise = async (lang: string) => { content('Neu', [{ id: 'film', kind: 'film', title: { text: 'Der Film', fact: 'none' }, describe: '…' }], 'F1', lang); await built(); await checkPage(); };
    await promise('de'); await draft(); await yes('film', 'de.tall');       // the page was built before there was any film
    await assert.rejects(yes('page'), fails('page-old', /built before its film was finished, so the film is missing/, /npx studio site mini build/));
    const onPage = file('site', 'dist', 'media', 'mini-tall-de-1a2b3c.mp4'); mkdirSync(dirname(onPage)); writeFileSync(onPage, readFileSync(join(r.root, 'renders', 'mini-tall-de.mp4')));
    await checkPage(); await yes('page'); assert.deepEqual(await stateOf('page'), ['ok']);
    rmSync(onPage); assert.deepEqual(await stateOf('page'), ['stale']); await promise('en'); await yes('page'); assert.deepEqual(await stateOf('page'), ['ok'], 'there is no English film yet, so building it again would change nothing');
  });

  it('can be read while another program builds it again', async () => {
    ready(); await page(); cpSync(file('site', 'dist'), file('site', 'new'), { recursive: true });
    const swap = `const { renameSync } = require('node:fs'), to = (a, b) => { for (;;) try { return renameSync(a, b); } catch { /* it is being read */ } };
      process.chdir(process.argv[1]); console.log('on'); for (const end = Date.now() + 1000; Date.now() < end;) { to('dist', 'old'); to('new', 'dist'); to('old', 'new'); }`;
    const c = execFile(process.execPath, ['-e', swap, file('site')]); await once(c.stdout!, 'data'); let n = 0;
    try { while (c.exitCode === null) { await states(p()); n++; await sleep(1); } } finally { c.kill(); }
    assert.equal(c.exitCode, 0); assert.ok(n > 9, `read only ${n} times`);
  });

  it('counts as it was built', async () => {
    ready(); onlyTall(); await draft(); await yes('film', 'de.tall');
    await page(); await yes('page'); assert.deepEqual(await stateOf('page'), ['ok']); assert.equal(readEvents(r.root, 'mini').at(-1)!.text, 'Approved: the product page');
    writeFileSync(file('site', 'dist', '.DS_Store'), 'x'); assert.deepEqual(await stateOf('page'), ['ok'], 'that is the computer, not the page');
    const dist = (...n: string[]) => file('site', 'dist', ...n), stale = async (why: RegExp) => { assert.deepEqual(await stateOf('page'), ['stale']); assert.match(await whyOf('page'), why); await page(); };
    writeFileSync(dist('assets', 'film.js'), 'export default 1;'); await stale(/^The built page has changed since you approved the product page\.$/);
    writeFileSync(dist('new.html'), 'x'); await stale(/built page/); rmSync(dist('new.html'));
    if (process.platform !== 'win32') { symlinkSync(file('scenes', 's01.js'), dist('new.js')); await stale(/built page/); rmSync(dist('new.js')); }           // a link is a file for whoever puts the page online
    renameSync(dist('assets', 'film.js'), dist('assets', 'film2.js')); await stale(/built page/); rmSync(dist('assets', 'film2.js'));
    writeFileSync(file('page.json'), '{}'); await stale(/^The content of the page has changed/);
    rmSync(file('site', 'dist'), { recursive: true }); await stale(/^The built page is gone\. Build it again: npx studio site mini build$/);
    assert.deepEqual(await stateOf('page'), ['ok']);
    writeFileSync(file('facts.md'), readFile(file('facts.md')) + '- F3: Neu. | source: x\n'); content('Neu', [], 'F3');
    await assert.rejects(yes('page'), fails('not-approved', /First approve the fact F3\./));
    writeFileSync(file('page.json'), '{'); await assert.rejects(yes('page'), fails('bad-json', /page\.json/));
  });
});

describe('approve: taking it back', () => {
  it('a person can take an approval back', async () => {
    ready(); await draft(); await yes('film', 'de.tall');
    const no = (what: Parameters<typeof revoke>[1], item: string = what, pin = PIN) => revoke(p(), what, item, pin, r.home);
    await assert.rejects(no('still', 's01.tall', WRONG), fails('wrong-pin')); assert.deepEqual(await stateOf('s01.tall'), ['ok']);
    await no('film', 'de.tall'); assert.deepEqual(await stateOf('de.tall', 's01.tall'), ['open', 'ok']); assert.ok(existsSync(join(r.root, 'renders', 'mini-tall-de.mp4')));
    await no('plan'); assert.deepEqual(await stateOf('plan', 'F1', 'F2', 's01.tall'), ['open', 'open', 'open', 'ok']);
    assert.deepEqual(readEvents(r.root, 'mini').slice(-2).map(e => [e.who, e.role, e.do, e.text]), [['you', 'review', 'revoke film de.tall', 'Approval taken back: the film (tall, de)'], ['you', 'review', 'revoke plan', 'Approval taken back: the plan with its facts']]);
    await assert.rejects(no('plan'), fails('invalid', /There is no approval of the plan/)); await assert.rejects(no('film', 'xx'), fails('invalid', /There is no approval/));
  });

  // git can bring an old approved.json back, or somebody settles a conflict between two computers the wrong way. The log knows it, and there both sides stay.
  it('an old approved.json does not bring it back', async () => {
    ready(); const old = entries(), no = (what: Parameters<typeof revoke>[1], item: string = what) => revoke(p(), what, item, PIN, r.home);
    await no('still', 's01.tall'); await no('plan'); write(old);
    assert.deepEqual(await stateOf('plan', 'F1', 'F2', 's01.tall', 's01.wide'), ['open', 'open', 'open', 'open', 'ok']); assert.match(await whyOf('plan'), /^approved\.json has an entry for this, but it was taken back on \d+ \w+ \d{4}\. So it does not count\.$/);
    await yes('plan'); await yes('still', 's01.tall'); assert.deepEqual(await stateOf('plan', 'F1', 'F2', 's01.tall'), ['ok', 'ok', 'ok', 'ok']);
    write([...entries(), ...old]); assert.deepEqual(await stateOf('plan', 'F1', 's01.tall'), ['ok', 'ok', 'ok'], 'the old one beside the new one');
  });

  it('the clocks of two computers do not matter, and neither do two things in the same moment', async t => {
    const noon = Date.parse('2027-01-05T12:00:00Z'), at = (hour: number) => t.mock.timers.setTime(noon + hour * 3_600_000), no = () => revoke(p(), 'plan', 'plan', PIN, r.home), state = async (list?: Approval[]) => { if (list) write(list); return (await stateOf('plan', 'F1')).join(); };
    t.mock.timers.enable({ apis: ['Date'], now: noon }); await yes('plan'); const first = entries(); assert.equal(await state(), 'ok,ok');
    await no(); assert.equal(await state(first), 'open,open', 'taken back in the same moment'); await yes('plan'); const second = entries(); assert.equal(await state(), 'ok,ok', 'and approved again in it');
    at(-2); await no(); assert.equal(await state(second), 'open,open', 'taken back on a computer whose clock is late'); await yes('plan'); assert.equal(await state(), 'ok,ok', 'and approved again there');
    at(5); await no(); at(1); await yes('plan'); assert.equal(await state(), 'ok,ok', 'approved again on a computer whose clock is later than the other one');
    assert.deepEqual(readEvents(r.root, 'mini').map(e => e.do), ['approve plan', 'revoke plan', 'approve plan', 'revoke plan', 'approve plan', 'revoke plan', 'approve plan']);
  });
});

describe('order', () => {
  it('working ahead', async () => {
    await assert.rejects(need(p(), 'stills', { ahead: false }), fails('not-approved', /the plan, the fact F1 and the fact F2/, /PIN/));
    assert.deepEqual(await need(p(), 'stills', { ahead: true }), { missing: ['the plan', 'the fact F1', 'the fact F2'] });
    ready(); assert.deepEqual(await need(p(), 'stills', { ahead: false }), { missing: [] });
  });

  it('knows what each step needs before it', async () => {
    const missing = async (before: Parameters<typeof need>[1], o: { format?: Format; lang?: string } = {}) => (await need(p(), before, { ahead: true, ...o })).missing;
    const plan = ['the plan', 'the fact F1', 'the fact F2'], tall = ['the still of "der Ort" (tall)', 'the still of "die Frage" (tall)'];
    assert.deepEqual(await missing('voice'), plan); assert.deepEqual(await missing('export', { format: 'tall' }), [...plan, ...tall]);
    assert.equal((await missing('export')).length, 7); assert.deepEqual(await missing('site', { format: 'tall' }), [...plan, ...tall, 'the film (tall, de)']);
    ready(); assert.deepEqual(await missing('export'), []); assert.deepEqual(await missing('site'), ['the film (tall, de)', 'the film (wide, de)']);
    rmSync(file('timing.en.json')); assert.deepEqual(await missing('voice'), []); assert.deepEqual(await missing('stills'), []);
    assert.deepEqual(await missing('export', { lang: 'en' }), ['the voice (en)']); assert.deepEqual(await missing('export', { lang: 'de' }), []);
    await go({ do: 'set', at: 'lines/l1/text/de', to: 'Alles hier an einem Ort.' }); assert.deepEqual(await missing('stills'), ['the voice (de)']);
    await assert.rejects(need(p(), 'export', { ahead: false }), fails('not-approved', /Before the film is exported.*the voice \(de\)/, /npx studio voice mini/));
  });

  it('a fact that only the page uses counts from the page on', async () => {
    ready(); onlyTall(); writeFileSync(file('facts.md'), readFile(file('facts.md')) + '- F3: Nur auf der Seite. | source: x\n');
    const site = async () => (await need(p(), 'site', { ahead: true })).missing, next = async () => (await nextStep(p())).text;
    assert.deepEqual(await site(), ['the film (tall, de)']); assert.doesNotMatch(await next(), /F3/);
    content('x', [], 'F3');
    assert.deepEqual(await site(), ['the fact F3', 'the film (tall, de)']); assert.deepEqual((await need(p(), 'export', { ahead: true })).missing, []);
    assert.match(await next(), /^Read the fact F3 in the studio and approve the plan with its facts again/);
    writeFileSync(file('page.json'), '{'); assert.deepEqual(await site(), ['the film (tall, de)'], 'whoever builds the page says that it is broken'); assert.match(await next(), /npx studio export mini/);
  });

  it('nobody is asked to approve the example a new film begins with', async () => {
    const brief = readFile(file('brief.md')); writeFileSync(file('brief.md'), `${brief}\n(Fill this in with the person who wants the film. Ask, do not guess. Then delete this line.)\n`);
    const { step, text } = await nextStep(p()); assert.equal(step, 'plan'); assert.match(text, /^Tell the assistant what the film is for/); assert.doesNotMatch(text, /Read the plan/);
    writeFileSync(file('brief.md'), brief); assert.match((await nextStep(p())).text, /^Read the plan/);
  });

  // The brief is filled in, and the example still speaks. Nobody approves that, and nobody is sent back to the brief.
  it('nor its words, when only the brief is written', async () => {
    const person = async () => (await nextStep(p())).text, words = (...list: string[]) => change<Script>(file('script.json'), s => { list.forEach((x, i) => { s.texts[i]!.text = { de: x, en: x }; }); });
    words('Ein Klick.'); assert.equal(await person(), 'You have nothing to do right now: the assistant writes the plan with its scenes, lines and facts. "Ein Klick." from the example still stands in it. After that you approve it with your PIN.');
    words('Ein Klick.', 'Erledigt.'); const line = await nextLine({ root: r.root, who: 'copilot', say() {} }, p()); assert.match(line, /^Next: Write the real plan with op: .* "Ein Klick\." and 1 more from the example still stand in it\. After that the person approves the plan with the PIN\.$/); assert.doesNotMatch(line, /brief\.md|go on without them/);
    await assert.rejects(need(p(), 'voice', { ahead: false }), (e: StudioError) => { assert.match(e.fix ?? '', /the assistant writes the plan/); return true; });
    // The note about the voice is the same in every film, so nobody has to find other words for it.
    words('Eigener Text.', 'Stimme mit KI erzeugt'); change<Script>(file('script.json'), s => { s.texts[1]!.role = 'note'; }); assert.match(await person(), /^Read the plan and its facts/);
  });

  // Whoever has asked an assistant to go on without them finds everything that can be made, and learns at the end what waits for them.
  it('an assistant that works ahead learns the next command as well', async () => {
    onlyTall(); const next = async (who: 'you' | 'copilot' = 'copilot') => (await nextLine({ root: r.root, who, say() {} }, p())).split('\n');
    const ahead = async (first = /^Next: Read the plan and its facts/) => { const [a, b = '', ...more] = await next(); assert.match(a!, first); assert.deepEqual(more, []); if (b) assert.ok(b.startsWith('If the person has asked you to go on without them: '), b); return b.replace(/^.*?: /, ''); };
    assert.equal((await next('you')).length, 1, 'the person is there and needs no such line');
    const timing = readFile(file('timing.en.json')); rmSync(file('timing.en.json')); assert.equal(await ahead(), 'npx studio voice mini --lang en --ahead'); writeFileSync(file('timing.en.json'), timing);
    rmSync(file('stills', 's02.tall.png')); assert.equal(await ahead(), 'npx studio stills mini --ahead'); still('s02.tall');
    // Nobody has heard the film yet, and an assistant cannot. So it measures the sound once, in each language.
    const heard = (lang: string) => { mkdirSync(file('out', 'look'), { recursive: true }); writeFileSync(file('out', 'look', `sound-${lang}.jpg`), 'x'); };
    assert.equal(await ahead(), 'npx studio sound mini measures what you cannot hear, then npx studio export mini --ahead'); heard('de');
    assert.equal(await ahead(), 'npx studio export mini --ahead'); const open = (l: Check[]) => l.map((c): Check => (c.id === 'still' ? { ...c, state: 'open', found: '0 of 2 approved' } : c));
    await draft('de.tall', l => open(l).map(c => (c.id === 'pace' ? { ...c, state: 'bad', found: 'longest wait 2.0 s', items: [{ text: 'nothing new for 2.0 s.', fix: 'Move it.' }] } : c)));
    assert.match(await ahead(), /^The draft of the film \(tall, de\) has a check that is not green\. "Check pace".*nothing new for 2\.0 s\. npx studio check mini --format tall --lang de$/);
    await draft('de.tall', open); assert.equal(await ahead(), 'npx studio sound mini --lang en measures what you cannot hear, then npx studio export mini --lang en --ahead'); heard('en'); assert.equal(await ahead(), 'npx studio export mini --lang en --ahead'); await draft('en.tall', open);
    const eyes = (item: string) => addEvent(r.root, 'mini', { who: 'copilot', role: 'review', do: `review answer ${item}`, to: { round: 1, verdict: '', faults: [] }, text: 'Reviewer' });
    assert.match(await ahead(), /fresh eyes.*npx studio review mini --format tall$/); await eyes('de.tall'); assert.match(await ahead(), /npx studio review mini --format tall --lang en$/); await eyes('en.tall');
    const all = (first: string) => `everything that can be made before that is there. They still have to decide about ${first}2 stills, the film (tall, de) and the film (tall, en).`; assert.equal(await ahead(), all('the plan with its facts, '));
    await yes('plan'); assert.equal(await ahead(/^Next: Look at the still of "der Ort" \(tall\)/), all('')); content('Neu'); assert.equal(await ahead(/^Next: Look at/), 'npx studio site mini build --ahead');
    await page(); content('Neu'); assert.equal(await ahead(/^Next: Look at/), 'npx studio site mini build --ahead', 'it is there, but old'); await built(); assert.match(await ahead(/^Next: Look at/), /^The checks belong to another version of the product page\. npx studio site mini check$/); rmSync(file('page.json')); rmSync(file('site'), { recursive: true });
    // Nothing to add: the line would only repeat the one before it, or the step is one for the assistant anyway.
    ready(); await draft('de.tall'); rmSync(file('timing.en.json')); assert.equal((await next()).length, 1);
    const brief = readFile(file('brief.md')); writeFileSync(file('approved.json'), '{"version":1,"approvals":[]}'); writeFileSync(file('brief.md'), `${brief}\n(Fill this in with the person who wants the film. Ask, do not guess. Then delete this line.)\n`); assert.equal((await next()).length, 1, 'an example is nothing to go on with');
  });

  // Whoever has made the film no longer sees its faults. Without this step in the order of the work one assistant would do it and the other would not.
  it('sends an assistant to the reviewer before the person watches the film', async () => {
    ready(); onlyTall(); await draft();
    const next = (who: 'you' | 'copilot' = 'copilot') => nextLine({ root: r.root, who, say() {} }, p()), later = (ms: number) => { const f = file('out', 'mini-tall-de-draft.json'); change<{ at: string }>(f, d => { d.at = new Date(Date.now() + ms).toISOString(); }); };
    const answer = (...faults: { weight: string; sure: string }[]) => addEvent(r.root, 'mini', { who: 'copilot', role: 'review', do: 'review answer de.tall', to: { round: 1, verdict: '', faults }, text: 'Reviewer' });
    assert.match(await next('you'), /^Next: Watch and listen to the film \(tall, de\)/); assert.match(await next(), /^Next: .*fresh eyes.*npx studio review mini --format tall/); assert.doesNotMatch(await next(), /Watch and listen/);
    await answer({ weight: 'could', sure: 'unsure' }, { weight: 'must', sure: 'likely' }); assert.match(await next(), /^Next: Repair .*"must" .*npx studio export mini --format tall/);
    later(60_000); assert.match(await next(), /^Next: .*second and last round.*npx studio review mini --format tall/);
    await answer({ weight: 'must', sure: 'sure' }); assert.match(await next(), /^Next: Watch and listen/, 'after two rounds the person decides');
    await addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'Bitte ruhiger.' }); assert.match(await next(), /npx studio review mini --format tall/);
    await answer({ weight: 'should', sure: 'likely' }); assert.match(await next(), /^Next: Watch and listen/, 'nothing that has to be repaired');
    // The other format is looked at before the person begins with the first one.
    cpSync(join(first.dir, 'brief.md'), file('brief.md')); ready(); await draft('de.tall'); await draft('de.wide'); assert.match(await next(), /^Next: .*npx studio review mini --format wide/);
  });

  // The pictures for the reviewer lie there. To make them again helps nobody.
  it('says that only the answer is missing as soon as the reviewer has something to look at', async () => {
    ready(); onlyTall(); await draft();
    const next = () => nextLine({ root: r.root, who: 'copilot', say() {} }, p()), folder = async (round: number) => {
      mkdirSync(file('out', 'review', `tall-de-${round}`), { recursive: true }); writeFileSync(file('out', 'review', `tall-de-${round}`, 'task.md'), 'x');
      await addEvent(r.root, 'mini', { who: 'copilot', role: 'review', do: 'review de.tall', to: { round, made: await sourcePrint(p(), 'de', 'tall') }, text: 'Pictures' });
    };
    assert.match(await next(), /^Next: Before the person watches the film/); await folder(1);
    const line = await next(); assert.match(line, /^Next: Only the answer of the reviewer is missing \(tall, de\): start the agent "reviewer" with "Read .*\/out\/review\/tall-de-1\/task\.md and do what it says\." and nothing else, .*npx studio review mini --format tall --answer\)\.$/m); assert.doesNotMatch(line, /\\/);
    // Somebody who works alone, with nobody there who could look at it, still gets to the page.
    await draft('en.tall'); await addEvent(r.root, 'mini', { who: 'copilot', role: 'review', do: 'review answer en.tall', to: { round: 1, verdict: '', faults: [] }, text: 'Reviewer' });
    writeFileSync(file('approved.json'), '{"version":1,"approvals":[]}'); content('Neu'); assert.match(await next(), /^If the person has asked you to go on without them: Only the answer of the reviewer is missing .* If nobody can look at it now, go on: npx studio site mini build --ahead$/m); rmSync(file('page.json')); ready();
    const say = file('scenes', 's01.js'), code = readFile(say); writeFileSync(say, `${code}\n// other\n`); await draft(); assert.match(await next(), /^Next: Before the person watches the film/, 'the pictures show another film by now'); writeFileSync(say, code); await draft();
    await addEvent(r.root, 'mini', { who: 'copilot', role: 'review', do: 'review answer de.tall', to: { round: 1, verdict: '', faults: [{ weight: 'must', sure: 'sure' }] }, text: 'Reviewer' }); assert.match(await next(), /^Next: Repair what the reviewer called/);
    change<{ at: string }>(file('out', 'mini-tall-de-draft.json'), d => { d.at = new Date(Date.now() + 60_000).toISOString(); }); assert.match(await next(), /^Next: The second and last round/); await folder(2); assert.match(await next(), /^Next: Only the answer of the reviewer is missing .*tall-de-2\/task\.md/);
  });

  it('leads from the plan to the page', async () => {
    const next = async (step: Step, ...parts: RegExp[]) => { const n = await nextStep(p()); assert.equal(n.step, step, n.text); assert.equal(n.who, /^(You have nothing|Tell the assistant)/.test(n.text) ? 'assistant' : 'person', n.text); for (const x of parts) assert.match(n.text, x); };
    const plan = readFile(file('script.json')); onlyTall();
    const empty = /^You have nothing to do right now: the assistant writes the plan with its scenes, lines and facts\. After that you approve it with your PIN\.$/;
    change<Script>(file('script.json'), s => { s.lines = []; s.texts = []; s.cues = []; }); await next('plan', empty);          // its brief says already what it is for
    change<Script>(file('script.json'), s => { s.scenes = []; }); await next('plan', empty);
    writeFileSync(file('script.json'), plan); await next('plan', /Read the plan/, /PIN, then the assistant goes on\.$/);                     // somebody has worked ahead: the voice is there
    const voice = readFile(file('timing.de.json')); rmSync(file('timing.de.json')); await next('plan', /Read the plan/, /PIN, then the assistant records the voice \(npx studio voice mini\)\.$/); writeFileSync(file('timing.de.json'), voice);
    ready(); writeFileSync(file('facts.md'), readFile(file('facts.md')).replace('per Frage', 'sofort')); await next('plan', /F2/, /PIN/);
    cpSync(join(first.dir, 'facts.md'), file('facts.md')); await go({ do: 'set', at: 'bpm', to: 60 }); await next('plan', /^The beat has changed since you approved the plan: read it again/, /PIN, then the assistant goes on/); await go({ do: 'set', at: 'bpm', to: 120 });
    rmSync(file('timing.en.json')); await next('voice', /npx studio voice mini --lang en/);
    writeVoice(r.root, 'en'); change<{ starts: { t: number }[] }>(file('edit.json'), e => { e.starts[0]!.t = 2; }); await next('voice', /too long for s01/);
    cpSync(join(first.dir, 'edit.json'), file('edit.json')); rmSync(file('stills'), { recursive: true }); await next('stills', /npx studio stills mini/);
    STILLS.forEach(s => still(s)); still('s02.tall', 170); await next('stills', /the still of "die Frage" \(tall\)/, /PIN/); still('s02.tall');
    await next('film', /npx studio export mini/);
    const d = await draft('de.tall'); d.checked(x => x.map(c => (c.id === 'pace' ? { ...c, state: 'bad' } : c))); await next('film', /"Check pace"/, /npx studio check mini/);
    d.checked(x => x); await next('film', /listen/, /the film \(tall, de\)/, /PIN/); await yes('film', 'de.tall');
    await next('film', /There is no draft of the film \(tall, en\)/, /npx studio export mini --format tall --lang en/); await draft('en.tall'); await yes('film', 'en.tall');
    await next('page', /npx studio site mini new\)/); writeFileSync(file('page.json'), '{}'); await next('page', /npx studio site mini build\)/);
    await page(); rmSync(pageChecks()); await next('page', /^You have nothing to do right now, this is for the assistant: The product page has not been checked yet\. Next: npx studio site mini check$/); await checkPage(); await next('page', /PIN/);
    const onPage = file('site', 'dist', 'mini-tall-de-1a2b3c.mp4'), other = [/^You have nothing to do right now, this is for the assistant: The product page shows a version of the film that is not approved\. Next: npx studio site mini build$/];
    writeFileSync(onPage, 'a draft'); await next('page', ...other); cpSync(join(r.root, 'renders', 'mini-tall-de.mp4'), onPage); await checkPage();
    await yes('page'); await next('done', /renders/);
    await draft('de.tall'); await yes('film', 'de.tall'); await next('page', ...other); assert.deepEqual(await stateOf('de.tall', 'page'), ['ok', 'stale']); assert.match(await whyOf('page'), /shows a version of the film that is not approved\. .*npx studio site mini build$/);
  });
});

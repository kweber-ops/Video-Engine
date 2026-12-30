// The studio page in a real browser: what a person drags ends up in the file, nobody overwrites anybody else, and the page finds its way back.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser, BrowserContextOptions, Locator, Page, Route } from 'playwright-core';
import type { Edit, PresetName, Script } from '../engine/types.ts';
import { createKey } from '../project/approve.ts';
import { readEvents } from '../project/events.ts';
import { toText } from '../project/json.ts';
import { sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { applyOps, type Op } from '../project/store.ts';
import { openBrowser } from '../render/browser.ts';
import { startStudio, type Studio } from '../server/app.ts';
import type { MixInfo, StudioState } from '../server/contract.ts';
import { lacks, toApprove, tooEarly, underWay } from '../ui/gate.ts';
import { anchorsOf, follow, hang, rewrite } from '../ui/lines.ts';
import { notesOf } from '../ui/music.ts';
import { noteOf } from '../ui/ops.ts';
import { change, makeRoot, readFile, tones, type TestRoot } from './helpers.ts';

const ACCENT = '#1450e5', NIGHT = '#0a1020', DESK: Size = [1440, 900], SIDE: Size = [900, 900], PHONE: Size = [390, 844], SLOW = 60_000, PIN = '246810';
type Size = [width: number, height: number];

/** Two cards in one colour each, so that a test can see where they stand. The dark one lies in a group that is smaller and turned. */
const scene = (more = ''): string => `export default {
  id: 's01',
  draw(t, k) {
    k.bg(k.color.paper);
    k.type('place', k.mo('s01.place', t), { size: 92, align: 'center', color: k.color.ink });
    k.card(k.mo('s01.contracts', t), { w: 400, h: 130, fill: k.color.accent, r: 0 }, () => {});
    k.group({ x: 200, y: 300, s: 0.6, r: 20 }, () => { k.card(k.mo('s01.screen', t), { w: 300, h: 300, fill: k.color.night, r: 0 }, () => {}); });${more}
  },
};
`;

let browser: Browser;
before(async () => { browser = await openBrowser(); });
after(() => browser.close());

/** Waits as long as a busy computer needs, and says what did not happen. */
async function until<T>(find: () => T | Promise<T>, what: string, ms = SLOW): Promise<NonNullable<Awaited<T>>> {
  for (const end = Date.now() + ms; ; await sleep(50)) { const x = await find(); if (x) return x as NonNullable<Awaited<T>>; if (Date.now() > end) assert.fail(`${what}: did not happen within ${ms / 1000} s`); }
}
const near = (is: number, should: number, by: number, what: string): void => assert.ok(Math.abs(is - should) <= by, `${what}: ${is} instead of ${should}`);

/** The middle of everything in the picture that has this colour, in pixels of the film. */
const middle = (page: Page, hex: string): Promise<{ x: number; y: number } | null> => page.evaluate(hex => {
  const c = document.querySelector('canvas'); if (!c?.width) return null;
  const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!; copy.drawImage(c, 0, 0);
  const { data } = copy.getImageData(0, 0, c.width, c.height), want = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), px = (c.width > c.height ? 1920 : 1080) / c.width; let n = 0, x = 0, y = 0;
  for (let i = 0; i < data.length; i += 4) if (want.every((v, k) => Math.abs(data[i + k]! - v) < 3)) { n++; x += i / 4 % c.width; y += Math.floor(i / 4 / c.width); }
  return n ? { x: (x / n + 0.5) * px, y: (y / n + 0.5) * px } : null;
}, hex);

/** One film, one server and one window for one test. */
class Visit {
  page!: Page; s!: Studio; r: TestRoot; bad: string[] = [];
  constructor(r: TestRoot) { this.r = r; }

  start = async (port = 0, phone = false): Promise<void> => { this.s = await startStudio(this.r.root, { port, home: this.r.home, phone }); };
  /** Opens the page and waits until the film stands in it, at the second at which both cards are there. */
  open = async ([width, height]: Size, path = '/', more: BrowserContextOptions = {}, before?: () => void): Promise<void> => {
    const page = this.page = await browser.newPage({ viewport: { width, height }, ...more }); page.setDefaultTimeout(SLOW); if (before) await page.addInitScript(before);
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') this.bad.push(m.text()); }); page.on('pageerror', e => { this.bad.push(e.stack ?? e.message); });
    await page.addInitScript(() => { localStorage.getItem('studio film mini') ?? localStorage.setItem('studio film mini', '{"t":2.5,"selected":null}'); });
    await page.goto(this.s.url + path); await page.waitForSelector('main.app'); await this.drawn();
  };
  drawn = () => until(() => middle(this.page, ACCENT), 'the picture of the film');

  edit = (): Edit => JSON.parse(readFile(join(this.r.dir, 'edit.json'))) as Edit;
  script = (): Script => JSON.parse(readFile(join(this.r.dir, 'script.json'))) as Script;
  state = async (): Promise<StudioState> => await (await fetch(`${this.s.url}/api/state?film=mini`)).json() as StudioState;
  place = (id: string) => this.edit().moves.find(m => m.id === id)!.tall;
  events = () => readEvents(this.r.root, 'mini');
  /** Somebody else writes. */
  assistant = (...ops: Op[]) => applyOps(this.r.root, 'mini', ops, { who: 'claude-code' });

  tab = (name: string) => this.page.getByRole('tab', { name: new RegExp(`^${name}`) }).click();
  /** The picture exactly as it is, to see whether anything in it has changed. */
  picture = (): Promise<string> => this.page.evaluate(() => document.querySelector('canvas')!.toDataURL());
  select = (name: string) => this.page.getByLabel('Layers').getByRole('button', { name: new RegExp(`^${name}`) }).click();
  exact = (name: string) => this.page.getByLabel(`${name}, exact`, { exact: true });
  /** Takes the button of a slider and pulls it. Nobody lets go of it yet. */
  pull = async (name: string, by: number): Promise<void> => {
    const el = this.page.getByLabel(name, { exact: true }), b = (await el.boundingBox())!, p = await el.evaluate((x: HTMLInputElement) => (x.valueAsNumber - Number(x.min)) / (Number(x.max) - Number(x.min))), x = b.x + 6 + p * (b.width - 12), y = b.y + b.height / 2;
    await this.page.mouse.move(x, y); await this.page.mouse.down(); await this.page.mouse.move(x + by, y, { steps: 8 });
  };
  drag = async (x: number, y: number, dx: number, dy: number, key?: string): Promise<void> => {
    const { mouse, keyboard } = this.page; await mouse.move(x, y); await mouse.down(); if (key) await keyboard.down(key);
    await mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await mouse.move(x + dx, y + dy, { steps: 4 }); if (key) await keyboard.up(key);
  };
}

/** A test on the page. Whatever the browser complains about makes it fail, too: "no errors" holds for all of them. */
const visit = (name: string, work: (v: Visit) => Promise<void>, expected?: RegExp) => it(name, async () => {
  const r = await makeRoot(), v = new Visit(r); writeFileSync(join(r.dir, 'scenes', 's01.js'), scene());
  try { await v.start(); await work(v); assert.deepEqual(v.bad.filter(x => !expected?.test(x)), [], 'the console stays empty'); } catch (e) { (e as Error).message += v.bad.map(x => `\nThe browser said: ${x}`).join(''); throw e; } finally { await v.page?.close(); await v.s?.close(); await r.done(); }
});

describe('the rules of the page', () => {
  const mini = JSON.parse(readFile(join(import.meta.dirname, 'fixtures', 'mini', 'script.json'))) as Script, german: Script = { ...mini, languages: ['de'] }, w = (s: string) => s.split(' ');

  it('a line that is written anew keeps what hangs on its words', () => {
    assert.deepEqual(follow(w('E-Mails. Verträge. Handbücher.'), w('E-Mails. Akten. Handbücher.')), [0, 1, 2], 'another word in the same place'); assert.deepEqual(follow(w('Per Frage durchsuchbar.'), w('Durchsuchbar per Frage.')), [1, 2, 0], 'a word that has moved');
    assert.deepEqual(follow(w('das ist das'), w('das ist nicht das')), [0, 1, 3], 'the second time stays the second time'); assert.deepEqual(follow(w('a b c d'), w('c d')), [0, 0, 0, 1], 'words that are gone');
    const text = (to: string) => ({ do: 'set', at: 'lines/l1/text/de', to });
    assert.deepEqual(rewrite(mini, 'l1', 'de', 'An einem Ort alles.'), [text('An einem Ort alles.')]); assert.deepEqual(rewrite(mini, 'l1', 'de', 'Vieles an einem Ort.'), [text('Vieles an einem Ort.'), { do: 'set', at: 'cues/place/at/de', to: 'l1:vieles' }]);
    // The spelling for the voice stays for each word that stays, and goes when it says nothing more than the text.
    const spelled: Script = { ...mini, lines: mini.lines.map(l => (l.id === 'l1' ? { ...l, say: { de: 'Alles an ainem Ort.' } } : l)) };
    assert.deepEqual(rewrite(spelled, 'l1', 'de', 'Alles an einem Platz.')[1], { do: 'set', at: 'lines/l1/say/de', to: 'Alles an ainem Platz.' }); assert.deepEqual(rewrite(spelled, 'l1', 'de', 'Alles hier.')[1], { do: 'set', at: 'lines/l1/say/de', to: null });
  });

  it('what a movement can wait for', () => {
    const names = (s: Script, mine?: string) => anchorsOf(s, 's01', 'de', mine)[0]!.list.map(a => `${a.name} ${a.value}`);
    assert.deepEqual(names(mini), ['Alles cue place'], 'in two languages only a word that has a cue: nobody but a person knows the word in the other one'); assert.deepEqual(names(german), ['Alles cue place', 'an new l1:an', 'einem new l1:einem', 'Ort new l1:ort']);
    assert.deepEqual(names({ ...german, cues: [...mini.cues, { id: 'all', at: { de: 'l1' } }] }, 'all')[0], 'Alles cue all', 'of two cues for the same word the one that is in use');
    const at = 'moves/s01.contracts', set = (field: string, to: unknown) => ({ do: 'set', at: `${at}/${field}`, to });
    assert.deepEqual(hang(at, { t: 1.5 }, 'new l1:ort', 1.5, german, 'de'), [{ do: 'add', at: 'cues', item: { id: 'ort', at: { de: 'l1:ort' } } }, set('cue', 'ort'), set('t', null), set('off', 0)]);
    assert.deepEqual(hang(at, { cue: 'place', off: -0.05 }, 'second', 0.25, mini, 'de'), [set('cue', null), set('off', null), set('t', 0.25)], 'it keeps its second');
  });

  it('the beats of an instrument', () => {
    const notes = (layer: Parameters<typeof notesOf>[0]) => notesOf(layer, { from: 3, to: 6 }, 120, 6).map(([at]) => at);
    assert.deepEqual(notes('kick'), [3, 3.5, 4, 4.5, 5], 'the last beat of the film is free'); assert.deepEqual(notes('half'), [3, 4, 5]); assert.deepEqual(notes('clap'), [3.5, 4.5]); assert.deepEqual(notes('hat'), [3.25, 3.75, 4.25, 4.75, 5.25]);
    assert.deepEqual(notesOf('pad', { from: 3, to: 6 }, 120, 6), [[3, 1], [4, 2]], 'a new chord with every bar');
  });

  it('what a note is about', () => {
    const { scenes } = mini; assert.deepEqual(noteOf('plan: Kürzer, bitte.', scenes), { about: 'the plan', text: 'Kürzer, bitte.' }); assert.deepEqual(noteOf('s02 at 3.2: Zu schnell.', scenes), { about: '“die Frage” at 3.20 s', text: 'Zu schnell.' });
    assert.equal(noteOf('Mehr Farbe: gelb.', scenes).text, 'Mehr Farbe: gelb.', 'a colon in the middle belongs to the note');
  });

  it('what goes out with one PIN, and what is still missing', () => {
    type Row = StudioState['approvals'][number]; const row = (what: Row['what'], item: string, state: Row['state'] = 'open'): Row => ({ what, item, state, why: '', name: item, seen: 'x' });
    type Next = StudioState['next']; const is = (step: Next['step'], who: Next['who'], approvals: Row[], more: object = {}) => ({ next: { step, who, text: 'Whatever it says.' }, approvals, script: mini, problems: [], drafts: {}, checks: {}, jobs: [], ...more }) as unknown as StudioState, items = (s: StudioState) => toApprove(s).map(x => x.item);
    const all = [row('plan', 'plan'), row('fact', 'F1'), row('fact', 'F2'), row('still', 's01.tall'), row('film', 'de.tall')], page = row('page', 'page');
    assert.deepEqual(items(is('plan', 'person', all)), ['plan'], 'the facts go with the plan'); assert.deepEqual(items(is('plan', 'person', [row('plan', 'plan', 'ok'), ...all.slice(1)])), ['plan'], 'also when only a fact has changed'); assert.deepEqual(items(is('stills', 'person', all)), ['s01.tall']);
    for (const step of ['plan', 'stills', 'film', 'page'] as const) assert.deepEqual(items(is(step, 'assistant', [...all, page])), [], `${step}: the assistant has to do something first`);
    assert.equal(tooEarly(is('page', 'assistant', [page]), page), 'Whatever it says.'); assert.equal(tooEarly(is('page', 'person', [page]), page), '');
    assert.deepEqual(lacks(is('plan', 'person', all), 'de').map(x => x.name), ['your yes to the plan', 'your yes to 1 still']); assert.deepEqual(lacks(is('plan', 'person', all), 'de', 'wide').map(x => x.name), ['your yes to the plan'], 'a tall still is not missing in the wide film');
    // A film whose checks run right now is not something to do. The end of a job is told a moment before its result is there.
    const job = (state: string, more: object = {}) => ({ jobs: [{ id: 1, film: 'mini', do: 'check', input: {}, at: '2026-01-01T10:00:00.000Z', state, line: '', ...more }] }), old = { checks: { 'de.tall': { at: '2026-01-01T09:00:00.000Z' } } }, fresh = { checks: { 'de.tall': { at: '2026-01-01T10:00:20.000Z' } } }, busy = 'It is being checked right now.', way = (more: object, item = 'de.tall') => underWay(is('film', 'person', all, more), item);
    assert.deepEqual([way({ ...job('running'), ...old }), way({ ...job('done'), ...old }), way({ ...job('done'), ...fresh }), way({ ...job('stopped'), ...old }), way({ ...job('failed'), ...old })], [busy, busy, '', '', '']); assert.equal(way({ ...job('running', { input: { format: 'wide' } }) }), ''); assert.equal(way(job('running'), 'en.tall'), '', 'without a language it is about the main one');
  });
});

describe('changing the film', () => {
  visit('a slider ends up in the file', async v => {
    await v.open(DESK); await v.select('Verträge'); const was = v.events().length, before = (await v.drawn()).x; near(before, 540, 2, 'the card at the beginning');
    await v.pull('X', 10);
    const held = Number(await v.exact('X').inputValue()); assert.ok(held > 600 && held < 800, `the number goes along: ${held}`);
    near((await v.drawn()).x, held, 2, 'the card while the slider is held'); assert.equal(v.place('s01.contracts').x, 540, 'nothing is written yet');
    await v.page.mouse.up(); await until(() => v.place('s01.contracts').x === held, 'the new value in edit.json');
    const [event, ...more] = v.events().slice(was); assert.deepEqual([event!.who, event!.do, event!.from, event!.to, more.length], ['you', 'set moves/s01.contracts/tall/x', 540, held, 0], 'one line in the log, however long somebody has pulled');
    await v.page.getByLabel('Log').getByText(`Verträge: x 540 to ${held} (tall)`).waitFor();
    // The exact number: a comma is as good as a point, and arrow keys go on from there.
    await v.exact('Y').fill('1200,4'); await v.exact('Y').press('Enter'); await until(() => v.place('s01.contracts').y === 1200.4, 'the typed number');
    await v.page.getByRole('button', { name: 'Undo' }).click(); await until(() => v.place('s01.contracts').y === 1130, 'the first step back');
    await v.page.getByRole('button', { name: 'Undo' }).click(); await until(() => v.place('s01.contracts').x === 540, 'the second step back');
    near((await v.drawn()).x, 540, 2, 'the card after undo'); assert.equal(await v.exact('X').inputValue(), '540');
    await v.page.getByRole('button', { name: 'Do it again' }).click(); await until(() => v.place('s01.contracts').x === held, 'the change once more');
    // What the rules do not allow cannot be set here either: a typed number stops at the end, and so do the arrow keys.
    await v.exact('Size').fill('99'); await v.exact('Size').press('Enter'); await until(() => v.place('s01.contracts').s === 20, 'the largest size');
    await v.exact('Start').fill('99'); await v.exact('Start').press('Enter'); await until(() => v.edit().moves.find(m => m.id === 's01.contracts')!.t === 2.95, 'the last moment of the scene, which is 3 s long');
    const lines = v.events().length; assert.equal(await v.exact('Opacity').inputValue(), '1.00'); await v.page.getByLabel('Opacity', { exact: true }).press('ArrowRight'); await sleep(700);
    assert.equal(v.events().length, lines); assert.equal(await v.page.locator('.message').count(), 0, 'nobody has to refuse anything');
  });

  visit('drag in the picture', async v => {
    await v.open(DESK); const box = (await v.page.locator('canvas').boundingBox())!, px = 1080 / box.width, on = (p: { x: number; y: number }): [number, number] => [box.x + p.x / px, box.y + p.y / px];
    // 60 to the right and 50 down on the screen, so the card stands exactly there. With Alt nothing pulls it to a line.
    const free = await v.drawn(); await v.drag(...on(free), 60, 50, 'Alt'); let is = await v.drawn(); near(is.x, free.x + 60 * px, 2, 'X in the picture'); near(is.y, free.y + 50 * px, 2, 'Y in the picture');
    assert.equal(v.place('s01.contracts').x, 540); await v.page.mouse.up(); await until(() => v.place('s01.contracts').x !== 540, 'the new place in the file'); near(v.place('s01.contracts').x, 540 + 60 * px, 1, 'x in the file'); near(v.place('s01.contracts').y, 1130 + 50 * px, 1, 'y in the file');
    // The other card lies in a group with 0.6 of the size, turned by 20 degrees. It follows the mouse in the same way, only its numbers are others.
    const inside = (await middle(v.page, NIGHT))!; await v.drag(...on(inside), 100, -40, 'Alt'); await v.page.mouse.up(); await until(() => v.place('s01.screen').x !== 540, 'the new place of the card in the group');
    is = (await middle(v.page, NIGHT))!; near(is.x, inside.x + 100 * px, 2.5, 'X of the card in the group'); near(is.y, inside.y - 40 * px, 2.5, 'Y of the card in the group');
    const a = 20 * Math.PI / 180, dx = 100 * px / 0.6, dy = -40 * px / 0.6; near(v.place('s01.screen').x, 540 + dx * Math.cos(a) + dy * Math.sin(a), 2, 'x inside of the group'); near(v.place('s01.screen').y, 790 - dx * Math.sin(a) + dy * Math.cos(a), 2, 'y inside of the group');
    // Without Alt it snaps to the middle and shows the line. Escape puts it back.
    const now = await v.drawn(); await v.drag(...on(now), (540 - now.x) / px + 4, 30); near((await v.drawn()).x, 540, 1, 'in the middle'); await v.page.locator('.guide-x').waitFor(); const written = v.events().length;
    await v.page.keyboard.press('Escape'); await v.page.mouse.up(); near((await v.drawn()).x, now.x, 1, 'back again'); await sleep(300); assert.equal(v.events().length, written);
  });

  visit('a moved line takes its movements along', async v => {
    await v.open(DESK); const box = async (what: string) => (await v.page.locator(what).boundingBox())!, zoom = Number(await v.page.locator('.tape').evaluate(el => getComputedStyle(el).getPropertyValue('--z'))), by = 0.3 * zoom, threads = () => v.page.locator('.thread').evaluateAll(all => all.map(x => x.getAttribute('d')!));
    const line = await box('[data-line=l1]'), hangs = await box('[data-move="s01.place"]'), fixed = await box('[data-move="s01.contracts"]'); assert.ok((await threads()).some(d => /^M0\.3 .*L0\.25 /.test(d)), 'the thread leans, because the movement starts 0.05 s before its word');
    await v.drag(line.x + 20, line.y + 10, by, 0);
    near((await box('[data-line=l1]')).x, line.x + by, 1.5, 'the line'); near((await box('[data-move="s01.place"]')).x, hangs.x + by, 1.5, 'the movement that hangs on it'); near((await box('[data-move="s01.contracts"]')).x, fixed.x, 0.5, 'a movement with a fixed second stays');
    assert.ok((await threads()).some(d => /^M0\.6 .*L0\.55 /.test(d)), `the thread goes along: ${(await threads()).join(' ')}`); assert.equal(v.edit().starts.find(x => x.id === 'l1')!.t, 0.3);
    await v.page.mouse.up(); await until(() => v.edit().starts.find(x => x.id === 'l1')!.t === 0.6, 'the new start in the file'); near((await box('[data-move="s01.place"]')).x, hangs.x + by, 1.5, 'it stays there');
    // A line does not leave its scene: 1.4 s long, so it can start at 1.6 at the latest.
    await v.drag(line.x + by + 20, line.y + 10, 3 * zoom, 0); await v.page.mouse.up(); await until(() => v.edit().starts.find(x => x.id === 'l1')!.t === 1.6, 'the end of the scene');
    // A new text that is spoken slowly and is not recorded yet: the timeline and the list of the voice say the same about its length.
    await v.assistant({ do: 'set', at: 'lines/l1/text/de', to: 'Alles an einem einzigen Ort.' }, { do: 'set', at: 'lines/l1/speed', to: { de: 0.7 } }); await v.page.getByRole('tab', { name: 'Voice' }).click();
    const said = await v.page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: 'einzigen' }).getByText(/ s too long$/).innerText(); assert.match(said, /^\d\.\d s/); await v.page.getByLabel(new RegExp(`^Line “Alles an einem einzigen Ort.” .*, has to be recorded, ${said}$`)).waitFor();
  });

  visit('a new headline changes the picture at once', async v => {
    await v.open(DESK); const { page } = v, { keyboard } = page, field = page.locator('#text-place'), text = () => v.script().texts.find(t => t.id === 'place')!.text.de, write = async (words: string) => { await field.click(); await keyboard.press('Control+A'); await keyboard.type(words); };
    await v.tab('Texts'); await field.click(); await sleep(300); const was = await v.picture(), lines = v.events().length;
    await write('Alles an einem Fleck.'); await until(async () => await v.picture() !== was, 'another picture while somebody types'); assert.equal(text(), 'Alles an einem Ort.', 'nothing is written yet');
    await keyboard.press('Escape'); await until(async () => await v.picture() === was, 'the picture from before'); assert.equal(await field.inputValue(), 'Alles an einem Ort.');
    await write('Alles an'); await keyboard.press('Shift+Enter'); await keyboard.type('einem Fleck.'); await keyboard.press('Enter'); await until(() => text() === 'Alles an\neinem Fleck.', 'the new headline in script.json'); await until(async () => await v.picture() !== was, 'the new picture');
    assert.equal(v.script().texts.find(t => t.id === 'place')!.text.en, 'All in one place.'); assert.equal(v.events().length, lines + 1, 'one line in the log');
    // Nobody can leave it empty, and one step back brings the old one.
    await write(' '); await keyboard.press('Backspace'); await keyboard.press('Enter'); await page.locator('.message').getByText('A text cannot be empty').waitFor(); assert.equal(await field.inputValue(), 'Alles an\neinem Fleck.'); await page.getByRole('button', { name: 'Undo' }).click(); await until(() => text() === 'Alles an einem Ort.', 'the old headline'); await until(async () => await v.picture() === was, 'and its picture');
  });

  visit('a line that is written anew has to be recorded again', async v => {
    await v.open(DESK); const { page } = v, { keyboard } = page, panel = page.getByRole('tabpanel'), row = panel.getByRole('listitem').filter({ has: page.locator('#line-l1') }); await v.tab('Voice'); await panel.getByText('2 lines, all recorded').waitFor();
    await page.locator('#line-l1').click(); await keyboard.press('Control+A'); await keyboard.type('Vieles an einem Ort.'); await page.getByLabel(/^Line “Vieles an einem Ort.”/).waitFor(); assert.equal(v.script().lines[0]!.text.de, 'Alles an einem Ort.', 'the score shows it already, the file does not');
    await keyboard.press('Enter'); await until(() => v.script().lines[0]!.text.de === 'Vieles an einem Ort.', 'the line in script.json'); assert.deepEqual(v.script().cues[0]!.at, { de: 'l1:vieles', en: 'l1:all' }, 'the movement waits for the new word');
    await panel.getByText('1 of 2 lines to record').waitFor(); await row.getByText('has to be recorded again').waitFor(); await panel.getByRole('button', { name: 'Record this line' }).waitFor();
    // How it is said has as many words as the line itself, because each of them has its second.
    const say = row.getByLabel('Say it like this'); await say.fill('Fieles'); await say.press('Enter'); await row.getByText('The line has 4 words, this has 1 word.').waitFor(); await say.fill('Fieles an einem Ort.'); await say.press('Enter'); await until(() => v.script().lines[0]!.say?.de === 'Fieles an einem Ort.', 'the spelling in script.json');
    await page.getByRole('button', { name: 'Undo' }).click(); await page.getByRole('button', { name: 'Undo' }).click(); await panel.getByText('2 lines, all recorded').waitFor(); assert.deepEqual([v.script().lines[0]!.say, v.script().cues[0]!.at.de], [undefined, 'l1:alles']);
  });

  visit('instruments and effects end up in the file', async v => {
    await v.open(DESK); const { page } = v, panel = page.getByRole('tabpanel'), hat = panel.getByRole('button', { name: 'Hat in “der Ort”', exact: true }), layers = () => v.edit().music.sections[0]!.layers, sound = () => v.edit().effects.find(e => e.id === 's01.sound'); await v.tab('Sound');
    assert.equal(await hat.getAttribute('aria-pressed'), 'false'); await hat.click(); await until(() => layers().includes('hat'), 'the hat in the file'); assert.deepEqual([...layers()].sort(), ['half', 'hat', 'pad']); assert.equal(await hat.getAttribute('aria-pressed'), 'true'); await hat.click(); await until(() => !layers().includes('hat'), 'and out of it');
    // A new sound comes at the second that is shown, in the order of the film. More than one needs a pause, and a word takes the place of the second.
    await panel.getByRole('button', { name: 'Add one at this second' }).click(); await until(sound, 'the new sound'); assert.deepEqual(sound(), { id: 's01.sound', kind: 'pop', t: 2.5 }); assert.deepEqual(v.edit().effects.map(e => e.id), ['s01.hit', 's01.pop', 's01.sound', 's02.typing', 's02.bell']);
    const effects = panel.locator('.effects'); await effects.getByLabel('Sound', { exact: true }).selectOption('bell'); await until(() => sound()!.kind === 'bell', 'another kind'); await v.exact('Times').fill('4'); await v.exact('Times').press('Enter'); await until(() => sound()!.count === 4 && sound()!.every === 0.125, 'four times');
    await v.exact('Loudness').fill('9'); await v.exact('Loudness').press('Enter'); await until(() => sound()!.gain === 4, 'as loud as the rules allow'); await effects.getByLabel('Waits for').selectOption({ label: '“Alles”' }); await until(() => sound()!.cue === 'place' && sound()!.t === undefined, 'a word in the place of the second');
    await effects.getByRole('button', { name: 'Remove this sound' }).click(); await until(() => !sound(), 'the sound is gone'); assert.equal(await page.locator('.message').count(), 0);
  });

  visit('only kit colours', async v => {
    await v.open(DESK); const { page } = v, panel = page.getByRole('region', { name: 'Colours' }), { colors } = (await v.state()).brand; await panel.getByRole('button', { name: /^Accent/ }).click();
    const all = page.getByRole('radiogroup', { name: 'Accent' }).getByRole('radio'); await all.first().waitFor(); assert.deepEqual(await all.locator('small').allInnerTexts(), Object.values(colors)); assert.equal(await page.locator('input[type=color]').count(), 0); assert.equal(await page.getByRole('radiogroup', { name: 'Accent' }).locator('input').count(), 0, 'nothing to type a colour into');
    const [name, hex] = Object.entries(colors).find(([k, v]) => k !== 'primary' && !Object.entries(colors).some(([o, c]) => o !== k && c === v))!; await all.filter({ hasText: hex }).click(); await until(() => v.edit().colors.accent === name, 'the role in edit.json'); await until(async () => !(await middle(page, ACCENT)) && await middle(page, hex), 'the card in the new colour');
  });

  visit('somebody else was faster', async v => {
    await v.open(DESK); await v.select('Verträge'); const set = (at: string, to: number): Op => ({ do: 'set', at: `moves/s01.contracts/tall/${at}`, to });
    // Another value: both are kept, and nobody has to hear about it.
    await v.pull('X', 30); const mine = Number(await v.exact('X').inputValue()); await v.assistant(set('y', 1000)); await v.page.mouse.up();
    await until(() => v.place('s01.contracts').x === mine, 'my value'); assert.equal(v.place('s01.contracts').y, 1000); await until(async () => await v.exact('Y').inputValue() === '1000', 'the value of the assistant on the page'); assert.equal(await v.page.locator('.message').count(), 0);
    // The same value: the page shows the new one, says who it was, and offers to set the own one again. While I hold it, mine is shown.
    await v.pull('X', 20); const again = Number(await v.exact('X').inputValue()); assert.notEqual(again, mine); await v.assistant(set('x', 444)); await v.page.getByLabel('Log').getByText(`x ${mine} to 444`).waitFor(); assert.equal(await v.exact('X').inputValue(), String(again)); await v.page.mouse.up();
    const message = v.page.locator('.message'); await message.getByText('Claude Code was faster: X of “Verträge” is now 444. Your change was not written.').waitFor(); assert.equal(await v.exact('X').inputValue(), '444'); assert.equal(v.place('s01.contracts').x, 444);
    await message.getByRole('button', { name: `Set it to ${again} again` }).click(); await until(() => v.place('s01.contracts').x === again, 'my value after all'); assert.equal(await message.count(), 0);
  }, /status of 409/);

  visit('the sound follows the newest change', async v => {
    await v.open(DESK); const { page } = v, asked: Route[] = [], music = (to: number) => v.assistant({ do: 'set', at: 'volume/music', to }), times = (n: number, what: string) => until(() => asked.length === n, what), state = async () => await (await fetch(`${v.s.url}/api/state?film=mini`)).json() as StudioState;
    const replaced = (r: Route, state: StudioState) => r.fulfill({ status: 409, json: { error: { code: 'changed', text: 'A recording was replaced, so this mix was not kept.', fix: 'Start the same command again.' }, state } });
    await page.route(/\/api\/mix/, r => { asked.push(r); }); await page.route('**/tone.wav', r => r.fulfill({ contentType: 'audio/wav', body: tones([[0.2, 0.8]], 1) })); await page.getByRole('tab', { name: 'Sound' }).click(); const panel = page.getByRole('tabpanel');
    // Nobody waits for the former mix any more, so its request is cancelled and the server can stop it.
    await music(0.3); await times(1, 'the first request'); await music(0.35); await times(2, 'the second one'); await until(() => asked[0]!.request().failure(), 'the first one is cancelled', 10_000); assert.equal(asked[1]!.request().failure(), null);
    // A recording was replaced in the meantime: the page asks once more by itself, and the person hears about it only in the new sound.
    await replaced(asked[1]!, await state()); await times(3, 'the same question once more'); await panel.getByText('is being mixed').waitFor(); assert.equal(await page.getByText('was not kept').count(), 0);
    const at = '/tone.wav'; await asked[2]!.fulfill({ json: { print: '0123456789abcdef', lufs: -14.2, peak: -2, gain: 0, peaks: [0.5], voicePeaks: [0.5], missing: [], volume: v.edit().volume, wav: { mix: at, voice: at, music: at, effects: at } } satisfies MixInfo }); await panel.getByText('-14.2 LUFS').waitFor();
    // Twice in a row: it does not go round in circles, the sound from before stays, and the next change asks again.
    await music(0.4); await times(4, 'the next change'); await replaced(asked[3]!, await state()); await times(5, 'once more'); await replaced(asked[4]!, await state()); await sleep(600); assert.equal(asked.length, 5); await panel.getByText('-14.2 LUFS').waitFor(); await music(0.45); await times(6, 'the change after that');
    // The new state has another recording in it: that alone makes the page ask, so it does not ask twice.
    const s = await state(), line = s.timing.de!.lines.l1!; await replaced(asked[5]!, { ...s, rev: s.rev + 1, timing: { de: { ...s.timing.de!, lines: { ...s.timing.de!.lines, l1: { ...line, dur: line.dur + 0.1 } } } } }); await times(7, 'the new recording'); await sleep(600); assert.equal(asked.length, 7);
    // The same line recorded again, just as long: nothing in the film is different but the sound of the file.
    await music(0.5); await times(8, 'the real state again'); const { file, dur } = line; writeFileSync(join(v.r.dir, file), tones([[0.1, dur - 0.2]], dur, 240)); await times(9, 'the same words with another sound');
  }, /status of 409/);

  visit('a mix that comes late is heard in Safari, too', async v => {
    // The rule of Safari: a sound starts only while a click or a key is being handled. And an iPhone with its silent switch on only plays what says that it is a film.
    await v.open(DESK, '/', {}, () => {
      const all: AudioContext[] = [], begun: string[] = [], { start } = AudioBufferSourceNode.prototype; Object.assign(window, { all, begun }); Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
      window.AudioContext = class extends AudioContext {
        constructor(o?: AudioContextOptions) { super(o); all.push(this); void super.suspend(); }
        override resume() { const e = window.event; return e?.isTrusted && /^(click|keydown|touchend)$/.test(e.type) ? super.resume() : new Promise<void>(() => {}); }
      };
      AudioBufferSourceNode.prototype.start = function (...at) { if (!(this.context instanceof OfflineAudioContext)) begun.push(this.context.state); start.apply(this, at); };
    });
    const { page } = v, at = '/tone.wav', play = page.getByRole('button', { name: 'Play', exact: true }), pause = page.getByRole('button', { name: 'Pause', exact: true }), is = () => page.evaluate(() => { const w = window as unknown as { all: AudioContext[]; begun: string[] }; return [w.all.map(c => c.state), w.begun.splice(0)]; });
    await page.route('**/tone.wav', r => r.fulfill({ contentType: 'audio/wav', body: tones([[0.2, 5.6]], 6) }));
    // Every question of the page waits until this test lets the answers go. The page drops the former question as soon as something changes, and only the page knows which one that is.
    let asked = 0, answer = Promise.resolve(0), go = (_: number): void => {}; const hold = () => { asked = 0; answer = new Promise(f => { go = f; }); };
    hold(); await page.route(/\/api\/mix/, async r => { asked++; const lufs = await answer; await r.fulfill({ json: { print: '0123456789abcdef', lufs, peak: -2, gain: 0, peaks: [0.5], voicePeaks: [0.5], missing: [], volume: v.edit().volume, wav: { mix: at, voice: at, music: at, effects: at } } satisfies MixInfo }).catch(() => {}); });
    await v.tab('Sound'); const panel = page.getByRole('tabpanel');
    const change = async (to: number) => { await v.assistant({ do: 'set', at: 'volume/music', to }); await until(async () => asked && Number(await v.exact('Music').inputValue()) === to, 'the question for the new sound'); };
    const mixed = async (lufs: number) => { go(lufs); await panel.getByText(`${lufs} LUFS`).waitFor(); };
    // Play is pressed while the sound is still being mixed. The film runs, and its sound joins in later.
    await change(0.3); await play.click(); await pause.waitFor(); await sleep(300); assert.deepEqual((await is())[1], [], 'nothing to hear yet'); await mixed(-14.2);
    const heard = async (what: string) => { const [all, begun] = await until(async () => { const x = await is(); return x[1]!.length ? x : null; }, what); assert.deepEqual([all, begun], [['running'], ['running', 'running', 'running']], what); }; await heard('the three parts of the sound'); await pause.click();
    // "Listen from here" waits for the new sound, and the page of a phone may be loaded again before that.
    hold(); await page.reload(); await page.waitForSelector('main.app'); await v.tab('Sound'); await change(0.4); await panel.getByRole('button', { name: '1.50 s pop' }).click(); await panel.getByRole('button', { name: 'Listen from here' }).click(); await sleep(300); assert.equal(await play.count(), 1, 'it waits'); await mixed(-14.4); await heard('the sound from there on');
    assert.equal(await page.evaluate(() => (navigator as Navigator & { audioSession?: { type: string } }).audioSession!.type), 'playback');
  });

  visit('the picture follows the sound', async v => {
    // A sound card that is 4 % slower than the clock of the computer: after two seconds a page that only counts by itself is 80 ms ahead.
    await v.open(DESK, '/', {}, () => {
      const slow = () => performance.now() / 1000 * 0.96, was = AudioBufferSourceNode.prototype.start; Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { get: slow }); Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'running' });
      AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) { const c = this.context as AudioContext; if (!(c instanceof OfflineAudioContext)) Object.assign(window, { heard: () => offset + Math.max(0, slow() - when - (c.outputLatency || c.baseLatency || 0)) }); was.call(this, 0, offset); };
    });
    const { page } = v, at = '/tone.wav'; await page.route('**/tone.wav', r => r.fulfill({ contentType: 'audio/wav', body: tones([[0.2, 5.6]], 6) })); await page.route(/\/api\/mix/, r => r.fulfill({ json: { print: '0123456789abcdef', lufs: -14.2, peak: -2, gain: 0, peaks: [0.5], voicePeaks: [0.5], missing: [], volume: v.edit().volume, wav: { mix: at, voice: at, music: at, effects: at } } satisfies MixInfo }));
    await v.assistant({ do: 'set', at: 'volume/music', to: 0.3 }); await v.tab('Sound'); await page.getByRole('tabpanel').getByText('-14.2 LUFS').waitFor(); await page.keyboard.press('Home'); await page.getByRole('button', { name: 'Play', exact: true }).click();
    const { off, pictures, last } = await page.evaluate(async path => {
      const { clock } = await import(path) as typeof import('../ui/clock.ts'), list: number[] = []; let t = clock.t;
      Object.defineProperty(clock, 't', { get: () => t, set: (v: number) => { t = v; list.push(Math.abs(v - (window as unknown as { heard(): number }).heard())); } }); await new Promise(r => setTimeout(r, 2000));
      return { off: Math.max(...list), pictures: list.length, last: t };
    }, '/ui/clock.ts');
    assert.ok(pictures > 10 && last > 1.5, `${pictures} pictures up to ${last} s`); assert.ok(off < 0.04, `the picture is ${(off * 1000).toFixed(0)} ms away from what is heard`);
  });
});

describe('what only a person may do', () => {
  /** What the page has sent, without what it reads. */
  const sent = (page: Page): string[] => { const list: string[] = []; page.on('request', x => { if (x.method() === 'POST') list.push(x.url().split('/api/')[1]!); }); return list; };
  const NEXT = '.next p', plan = 'the plan and 2 facts';

  visit('approve with a PIN', async v => {
    await v.open(SIDE); const { page } = v, posts = sent(page), panel = page.getByRole('region', { name: 'Approve' }), alert = panel.getByRole('alert'), pin = panel.getByLabel('PIN', { exact: true }), next = await page.locator(NEXT).innerText(), open = async () => (await v.state()).approvals.filter(x => x.what === 'plan' || x.what === 'fact').map(x => x.state);
    await page.getByRole('tab', { name: 'Approve 1' }).click(); await panel.getByText('It keeps every rule').waitFor();       // what is signed can be read
    // This computer has no key yet. The first time somebody chooses a PIN and types it once more.
    await panel.getByLabel(/^New PIN/).fill('123'); await panel.getByLabel(/^Name of this computer/).fill('Testrechner'); await panel.getByRole('button', { name: 'Use this PIN from now on' }).click(); await alert.waitFor(); assert.equal((await v.state()).key, false);
    await panel.getByLabel(/^New PIN/).fill(PIN); await page.keyboard.press('Enter'); await panel.getByText('Your PIN is set. Enter it once more to approve.').waitFor(); assert.deepEqual(posts.splice(0), ['key', 'key']);
    // A wrong one is asked once, because five of them mean a pause. Nothing is approved, and the field is empty and ready again.
    await pin.fill('999999'); await page.keyboard.press('Enter'); await alert.getByText('The PIN is wrong.').waitFor(); assert.deepEqual(posts.splice(0), ['approve']); assert.deepEqual(await open(), ['open', 'open', 'open']); assert.equal(await pin.inputValue(), ''); assert.ok(await pin.evaluate(e => e === document.activeElement));
    // Somebody changes the film while the PIN is typed: that is not what the person has looked at.
    await pin.pressSequentially('246'); await v.assistant({ do: 'set', at: 'texts/ask/text/de', to: 'Frag einfach.' }); await panel.getByText('Frag einfach.').first().waitFor(); await pin.pressSequentially('810'); await page.keyboard.press('Enter'); await alert.getByText('Something has changed while you were typing.').waitFor(); assert.deepEqual(posts.splice(0), []);
    await pin.fill(PIN); await panel.getByRole('button', { name: `Approve ${plan}` }).click(); await panel.getByRole('status').getByText(`Approved: ${plan}. Nothing else waits for you now.`).waitFor(); assert.deepEqual(posts.splice(0), ['approve']); assert.deepEqual(await open(), ['ok', 'ok', 'ok']); await until(async () => await page.locator(NEXT).innerText() !== next, 'the next step'); assert.equal(await page.getByRole('tab', { name: 'Approve' }).innerText(), 'Approve');
    // The PIN is nowhere any more.
    const left = await page.evaluate(async path => { const { get } = await import(path) as typeof import('../ui/store.ts'); return [document.documentElement.outerHTML, ...[...document.querySelectorAll('input')].map(e => e.value), JSON.stringify([localStorage, sessionStorage]), JSON.stringify(get())].join('\n'); }, '/ui/store.ts'); assert.ok(!left.includes(PIN));
    // What is done has folded up. There it can be taken back, with the PIN as well.
    await panel.getByText('Plan and facts').click(); await panel.getByRole('button', { name: 'Take it back' }).click(); await pin.fill(PIN); await panel.getByRole('button', { name: `Take back ${plan}` }).click(); await panel.getByRole('status').getByText(`Not approved any more: ${plan}.`).waitFor(); assert.deepEqual(posts, ['revoke']); assert.deepEqual(await open(), ['open', 'open', 'open']); await panel.getByRole('button', { name: `Approve ${plan}` }).waitFor();
  }, /status of (403|422)/);

  visit('the plan names the source of everything, and says what a yes covers', async v => {
    // A line that claims nothing, a text whose source is gone, and one text of the brand.
    change<Script>(join(v.r.dir, 'script.json'), s => { s.productBy = 1.5; s.lines[0]!.fact = 'none'; s.texts[0]!.fact = 'F9'; }); mkdirSync(join(v.r.root, 'brands')); for (const x of ['brand.json', 'fonts', 'logo']) cpSync(join(v.r.root, 'brand', x), join(v.r.root, 'brands', x === 'brand.json' ? 'kunde.json' : x), { recursive: true });
    writeFileSync(join(v.r.dir, 'brief.md'), readFile(join(v.r.dir, 'brief.md')).replace('brand: muster', 'brand: kunde')); writeFileSync(join(v.r.dir, 'scenes', 's01.js'), scene("\n    k.type('contracts', { x: 540, y: 300 }, { size: 40, color: k.color.ink }); k.type('brand.url', { x: 540, y: 1500 }, { size: 40, color: k.color.ink });"));
    await v.open(DESK); const { page } = v, panel = page.getByRole('region', { name: 'Approve' }), [one, two] = [0, 1].map(i => panel.locator('.plan ol > li').nth(i)) as [Locator, Locator], shown = (at: Locator) => at.locator('.on-screen > span').allInnerTexts(); await v.tab('Approve');
    await until(async () => (await shown(one)).length === 3, 'what stands in the picture'); assert.deepEqual(await shown(one), ['Alles an einem Ort.\u00a0source missing', 'Verträge\u00a0no claim', 'mustermarke.example\u00a0brand kit']); assert.deepEqual(await shown(two), ['Per Frage durchsuchbar.F2', 'Wo steht das?\u00a0no claim']);
    assert.equal(await one.locator('.said').innerText(), '“Alles an einem Ort.”\u00a0no claim'); assert.equal(await two.locator('.said').innerText(), '“Per Frage durchsuchbar.”F2'); assert.equal(await panel.getByText('source missing').getAttribute('title'), 'F9 is not in facts.md');
    assert.match(await panel.locator('.plan header p').innerText(), /^6 s, product by 1\.5 s, tall for /); const covers = panel.getByText('Your yes covers the times of the scenes, the beat, the length and the facts. Lines and texts may still change, you approve them with the film.'); assert.equal(await covers.count(), 0, 'the assistant has to find the source first');
    // As soon as the source is there, the plan can be approved, and what that means stands above the PIN.
    appendFileSync(join(v.r.dir, 'facts.md'), '- F9: Alles liegt an einem Ort. | source: test\n'); await covers.waitFor(); assert.deepEqual(await shown(one), ['Alles an einem Ort.F9', 'Verträge\u00a0no claim', 'mustermarke.example\u00a0brand kit']); await panel.getByText('Letters make it far stronger.').waitFor(); assert.ok((await panel.getByLabel(/^New PIN/).boundingBox())!.width > 100, 'the words beside it leave room for the PIN');
    await v.tab('Texts'); assert.match(await page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: 'from the brand' }).getAttribute('title') ?? '', / stands in brands\/kunde\.json$/);
  });

  visit('a no reaches the assistant', async v => {
    await createKey(v.r.home, v.r.root, PIN, 'Test'); await v.open(DESK); const { page } = v, posts = sent(page), panel = page.getByRole('region', { name: 'Approve' }), no = 'Szene 2 ist zu kurz.'; await v.tab('Approve');
    await panel.getByRole('button', { name: 'Not yet' }).click(); const field = panel.getByLabel('What has to change in the plan?'), send = panel.getByRole('button', { name: 'Tell the assistant' }); assert.ok(await send.isDisabled(), 'without a reason nobody can do anything with it');
    await field.fill(no); await page.keyboard.press('Escape'); await panel.getByRole('button', { name: 'Not yet' }).click(); assert.equal(await field.inputValue(), no, 'what was typed is still there'); await send.click();
    await panel.getByText(`You have written about the plan: “${no}”`).waitFor(); assert.deepEqual(posts, ['note']); await panel.getByRole('button', { name: `Approve ${plan}` }).waitFor(); await page.getByLabel('Log', { exact: true }).getByText(no).first().waitFor();
    // The assistant begins with it, whatever it wants to know about this film.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|COPILOT|AI_AGENT|STUDIO_DEBUG)/.test(k))), said = execFileSync(process.execPath, [join(import.meta.dirname, '..', 'cli', 'studio.mjs'), 'show', 'mini'], { cwd: v.r.root, env, encoding: 'utf8', timeout: SLOW }), lines = said.split('\n');
    assert.ok(lines.slice(0, 4).some(l => l.includes(no)), said.slice(0, 600));
  });

  visit('phone', async v => {
    await v.s.close(); await createKey(v.r.home, v.r.root, PIN, 'Test'); await v.start(0, true); await v.open(PHONE, `/?k=${v.s.token}`, { isMobile: true, hasTouch: true }); const { page } = v, posts = sent(page), panel = page.getByRole('region', { name: 'Approve' }), wide = () => page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(!page.url().includes(v.s.token), 'the key does not stay in the address'); assert.equal(await wide(), PHONE[0]); await panel.getByText(`${plan} wait for you`).waitFor();
    // Watching, approving and writing a note, nothing else: the only slider is the time.
    assert.deepEqual(await page.locator('input[type=range]').evaluateAll(all => all.filter(e => e.checkVisibility()).map(e => e.getAttribute('aria-label'))), ['Time']); assert.equal(await page.getByRole('tab').count(), 0); assert.equal(await page.getByRole('button', { name: /^(Export|Record|Take the stills|Run the checks|Check again)/ }).count(), 0);
    const small = () => page.locator('a[href], button, input, select, textarea, summary').evaluateAll(all => all.filter(e => e.checkVisibility()).map(e => ({ name: e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 40) || e.tagName, box: e.getBoundingClientRect() })).filter(({ box }) => box.width < 43.5 || box.height < 43.5).map(({ name, box }) => `${name}: ${box.width.toFixed(0)}x${box.height.toFixed(0)}`)); assert.deepEqual(await small(), []);
    const pin = panel.getByLabel('PIN', { exact: true }), yes = panel.getByRole('button', { name: `Approve ${plan}` }); assert.equal(await pin.getAttribute('inputmode'), 'numeric'); assert.equal(await pin.getAttribute('autocomplete'), 'off');
    await panel.getByRole('button', { name: 'Not yet' }).tap(); await panel.getByLabel('What has to change in the plan?').fill('Kürzer, bitte.'); assert.deepEqual(await small(), []); await panel.getByRole('button', { name: 'Tell the assistant' }).tap(); await panel.getByText('You have written about the plan').waitFor();
    await pin.fill('999999'); await yes.tap(); await panel.getByRole('alert').getByText('The PIN is wrong.').waitFor(); await pin.fill(PIN); await yes.tap(); await panel.getByRole('status').getByText(`Approved: ${plan}.`).waitFor(); assert.deepEqual(posts, ['note', 'approve', 'approve']); assert.ok(readProject(v.r.root, 'mini')); assert.equal(await wide(), PHONE[0]);
  }, /status of 403/);
});

describe('finding the way', () => {
  visit('works with the keyboard', async v => {
    await v.open(DESK); const { page } = v, { keyboard } = page, time = async () => parseFloat(await page.locator('.time b').innerText());
    await keyboard.press('Home'); assert.equal(await time(), 0); await keyboard.press('ArrowRight'); assert.equal(await time(), 0.03); await keyboard.press('Shift+ArrowRight'); assert.equal(await time(), 1.03); await keyboard.press('ArrowLeft'); assert.equal(await time(), 1);
    await keyboard.press('Space'); await until(async () => await time() > 1.4, 'the film runs'); await keyboard.press('Space'); const stopped = await time(); await sleep(300); assert.equal(await time(), stopped, 'and stops'); near(stopped * 30, Math.round(stopped * 30), 0.2, 'on a whole picture'); await keyboard.press('Home'); assert.equal(await time(), 0);
    // Sliders: one step, with shift ten. Several in a row are one change.
    await v.select('Verträge'); const was = v.events().length; await page.getByLabel('X', { exact: true }).focus(); for (const key of ['ArrowRight', 'ArrowRight', 'Shift+ArrowRight']) await keyboard.press(key);
    await until(() => v.place('s01.contracts').x === 552, 'the slider'); assert.equal(v.events().length, was + 1); await page.getByLabel('Line “Alles an einem Ort.”').focus(); await keyboard.press('Alt+Shift+ArrowRight'); await until(() => v.edit().starts[0]!.t === 0.4, 'the line');

    // Each row of the timeline is one stop for Tab, and the arrow keys go along in it.
    const row = page.getByRole('group', { name: 'Motion', exact: true }), stops = row.locator('button[tabindex="0"]'), id = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.id), { moves } = v.edit(); assert.equal(await row.getByRole('button').count(), moves.length); assert.equal(await stops.count(), 1);
    await stops.focus(); await keyboard.press('Home'); const first = await id(); await keyboard.press('ArrowRight'); const second = await id(); assert.notEqual(second, first); await keyboard.press('ArrowLeft'); assert.equal(await id(), first); await keyboard.press('End'); assert.ok(moves.some(m => m.id === first) && ![first, second].includes(await id())); assert.equal(await stops.count(), 1);
    await keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement!.closest('[role=group]')?.getAttribute('aria-label')), 'Effects', 'Tab leaves the row');

    // Every control can be reached with Tab, shows where it is and has a name.
    const all = await page.evaluate(() => {
      const list = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter(e => e.tabIndex >= 0 && !e.matches(':disabled') && e.checkVisibility() && !e.closest('[popover]:not(:popover-open)')); list.forEach((e, i) => { e.dataset.stop = String(i); });
      return list.map(e => e.getAttribute('aria-label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.textContent) || e.closest('label')?.textContent || e.textContent?.trim() || e.title || `without a name: ${e.outerHTML.slice(0, 120)}`);
    });
    const seen = new Map<string, string>();
    for (let i = 0; i < all.length + 3; i++) {                                      // once round, from wherever the focus is
      await keyboard.press('Tab'); const at = await page.evaluate(() => { const e = document.activeElement as HTMLElement, { outlineStyle, outlineWidth } = getComputedStyle(e); return e === document.body ? null : { stop: e.dataset.stop ?? e.outerHTML.slice(0, 80), line: outlineStyle === 'none' ? 0 : parseFloat(outlineWidth) }; });
      if (at) seen.set(at.stop, at.line >= 2 ? '' : 'nobody sees that it is chosen');
    }
    assert.ok(all.length > 30, `${all.length} controls`); assert.deepEqual(all.filter((name, i) => seen.get(String(i)) !== '' || name.startsWith('without')).map(name => `${name}: ${seen.get(String(all.indexOf(name))) ?? 'not reached'}`), []);
  });

  visit('the server comes back', async v => {
    await v.open(DESK); await v.select('Verträge'); const { port } = new URL(v.s.url); await v.s.close(); await v.page.getByText('Not connected').waitFor();
    // In the meantime the person goes on, and so does the assistant.
    await v.exact('X').fill('600'); await v.exact('X').press('Enter'); await v.assistant({ do: 'set', at: 'moves/s01.contracts/tall/s', to: 1.25 }); await sleep(500); assert.equal(v.place('s01.contracts').x, 540); near((await v.drawn()).x, 600, 2, 'the page shows it already');
    await v.start(Number(port)); await v.page.getByText('Not connected').waitFor({ state: 'detached' }); await until(async () => await v.exact('Size').inputValue() === '1.25', 'the new state'); await until(() => v.place('s01.contracts').x === 600, 'the change that has waited'); assert.equal(v.place('s01.contracts').s, 1.25);
    // The server has another token by now, and nobody notices.
    await v.exact('Y').fill('1100'); await v.exact('Y').press('Enter'); await until(() => v.place('s01.contracts').y === 1100, 'the next change'); assert.equal(await v.page.locator('.message').count(), 0);
  }, /ERR_(CONNECTION_REFUSED|CONNECTION_RESET|EMPTY_RESPONSE|INCOMPLETE_CHUNKED_ENCODING)|status of 40[39]/);

  visit('an answer that is not from the studio', async v => {
    await createKey(v.r.home, v.r.root, PIN, 'Test'); await v.open(DESK); const { page } = v, card = () => v.place('s01.contracts'), away = page.getByRole('heading', { name: 'Not connected' }), type = async (name: string, to: string) => { await v.exact(name).fill(to); await v.exact(name).press('Enter'); };
    // Between browser and studio stands a program that answers for it, for example a forwarded port while the studio starts again.
    const html = { status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }, answers = [html, { status: 502, json: { message: 'Bad gateway' } }]; let asked = 0; await page.route('**/api/op', r => { asked++; const a = answers.shift(); return a ? r.fulfill(a) : r.continue(); });
    await v.select('Verträge'); await type('X', '600'); await away.waitFor(); await type('Y', '1100'); await type('Size', '1.25'); assert.equal(card().x, 540, 'nothing is written yet'); near((await v.drawn()).x, 600, 2, 'the page keeps it');
    await until(() => card().x === 600 && card().y === 1100 && card().s === 1.25, 'all three changes in the file'); await away.waitFor({ state: 'detached' }); assert.equal(asked, 5, 'two that nobody has read, and one for each change'); assert.equal(await page.locator('.message').count(), 0);
    // Whatever goes wrong with one change, the next one goes out.
    answers.push({ status: 200, json: {} } as never); await type('X', '640'); await type('Y', '1000'); await until(() => card().y === 1000, 'the change after it');
    // A PIN is never asked twice, because every wrong one counts. The form says why nothing has happened, and it is ready again.
    let signed = 0; page.on('request', x => { if (x.url().endsWith('/api/approve')) signed++; }); await page.route('**/api/approve', r => r.fulfill(html), { times: 1 }); await v.tab('Approve'); const panel = page.getByRole('region', { name: 'Approve' }), pin = panel.getByLabel('PIN', { exact: true }), yes = panel.getByRole('button', { name: 'Approve the plan and 2 facts' });
    await pin.fill(PIN); await yes.click(); await panel.getByRole('alert').getByText('The studio does not answer.').waitFor(); assert.equal(signed, 1); assert.ok(await yes.isEnabled()); await pin.fill(PIN); await yes.click(); await panel.getByRole('status').getByText('Approved: the plan and 2 facts.').waitFor(); assert.equal(signed, 2);
  }, /status of 502|TypeError/);

  visit('the page may be loaded again at any moment', async v => {
    const second = join(v.r.root, 'projects', 'zwei'); cpSync(v.r.dir, second, { recursive: true }); change<Script>(join(second, 'script.json'), s => { s.title = 'Zweiter Film'; });
    await v.open(SIDE, '/?film=mini'); const { page } = v, film = page.getByLabel('Film', { exact: true }), time = page.locator('.time b');
    // Somebody may have two of these folders open, with the same film in both.
    const folder = basename(v.r.root); assert.equal(await page.title(), `Mini, ${folder}, studio`); assert.equal(await page.locator('.which p').innerText(), `2 scenes, 6 s, in ${folder}`);
    // The second film, one selected thing, one tab.
    await film.selectOption('zwei'); await until(async () => await page.title() === `Zweiter Film, ${folder}, studio`, 'the title of the other film'); await page.getByRole('tab', { name: 'Layers' }).click(); await page.getByRole('button', { name: /^Suchfeld/ }).click(); await until(async () => parseFloat(await time.innerText()) > 3.1, 'the second at which it has arrived'); const at = await time.innerText(); await sleep(400);
    await page.goto(`${v.s.url}/`); await page.waitForSelector('main.app'); assert.equal(await film.inputValue(), 'zwei'); assert.equal(await time.innerText(), at); assert.equal(await page.getByRole('button', { name: /^Suchfeld/ }).first().getAttribute('aria-pressed'), 'true'); assert.equal(await page.getByRole('tab', { selected: true }).innerText(), 'Layers\n2');
    // A link that names a film wins.
    await page.goto(`${v.s.url}/?film=mini`); await page.waitForSelector('main.app'); assert.equal(await film.inputValue(), 'mini'); await v.drawn();
    // In the middle of pulling a slider and of writing a note: what was pulled is written, what was typed is still there.
    await page.getByRole('button', { name: /^Verträge/ }).first().click(); await page.getByRole('tab', { name: 'Log' }).click(); await page.getByLabel(/^Note for the assistant/).fill('Die Karte ist zu'); await page.getByRole('tab', { name: 'Motion' }).click();
    await v.pull('X', 60); const held = Number(await v.exact('X').inputValue()); assert.notEqual(held, 540); await page.reload(); await page.waitForSelector('main.app'); await until(() => v.place('s01.contracts').x === held, 'the value in the file'); assert.equal(await v.exact('X').inputValue(), String(held));
    assert.equal(v.events().filter(e => e.do === 'set moves/s01.contracts/tall/x').length, 1, 'written once'); await page.getByRole('tab', { name: 'Log' }).click(); assert.equal(await page.getByLabel(/^Note for the assistant/).inputValue(), 'Die Karte ist zu');
  });

  visit('a mistake in a scene', async v => {
    await v.open(DESK); const file = join(v.r.dir, 'scenes', 's01.js'), alert = v.page.locator('.issue'), where = await v.drawn();
    const panel = v.page.getByRole('region', { name: 'Scene', exact: true }), marked = async () => panel.locator('[data-bad]').allInnerTexts(); await v.tab('Scene'); await panel.getByText(/^\d+ lines$/).waitFor();
    writeFileSync(file, scene('\n    k.typo(1);')); await alert.getByText('scenes/s01.js, line 8, at 2.50 s').waitFor(); await alert.getByText('k.typo is not a function').waitFor(); near((await v.drawn()).x, where.x, 0.5, 'the last good picture stays'); assert.match((await marked()).join(), /^8\s*k\.typo\(1\);$/);
    writeFileSync(file, scene('\n    k.card(;')); await alert.getByText('scenes/s01.js, line 8', { exact: true }).waitFor(); near((await v.drawn()).x, where.x, 0.5, 'and still stays');
    writeFileSync(file, scene('\n    k.bg(k.color.night); Math.random();')); await alert.getByText('"Math.random" gives another number each time. Use k.rnd(i).').waitFor(); assert.ok(await middle(v.page, ACCENT), 'what the check stops is not drawn, although it could be'); await alert.getByText('The picture shows the last state that worked.').waitFor();
    await panel.getByText('the last version that worked').waitFor(); assert.deepEqual(await marked(), [], 'the mistake is in the newer version, not in this one');
    writeFileSync(file, scene()); await alert.waitFor({ state: 'detached' }); await panel.getByText(/^\d+ lines$/).waitFor(); assert.ok(await v.drawn());
  });

  visit('what the scenes share', async v => {
    const file = (name: string) => join(v.r.dir, 'scenes', name), share = (color: string, more = '') => writeFileSync(file('shared.js'), `export default {\n  id: 'shared',\n  draw(t, k) {${more}\n    return { sheet(m) { k.card(m, { w: 400, h: 130, fill: k.color.${color}, r: 0 }, () => {}); } };\n  },\n};\n`);
    const by = "k.card(k.mo('s01.contracts', t), { w: 400, h: 130, fill: k.color.accent, r: 0 }, () => {});"; assert.ok(scene().includes(by)); writeFileSync(file('s01.js'), scene().replace(by, "k.shared.sheet(k.mo('s01.contracts', t));")); share('accent'); await v.open(DESK); const alert = v.page.locator('.issue');
    share('accent', '\n    k.typo(1);'); await alert.getByText('scenes/shared.js, line 4, at 2.50 s').waitFor(); await alert.getByText('k.typo is not a function').waitFor(); assert.ok(await v.drawn(), 'the last good picture stays');
    share('night', '\n    Math.random();'); await alert.getByText('"Math.random" gives another number each time. Use k.rnd(i).').waitFor(); await alert.getByText('scenes/shared.js, line 4', { exact: true }).waitFor();
    share('night'); await alert.waitFor({ state: 'detached' }); await until(async () => !await middle(v.page, ACCENT), 'the new colour of what they share');
  });

  visit('a scene that has never worked', async v => {
    const file = join(v.r.dir, 'scenes', 's01.js'); writeFileSync(file, `const spy = () => window.document;\n${scene()}`); const opens = v.open(DESK), page = await until(() => v.page, 'a window'), alert = page.locator('.issue'); opens.catch(() => { /* if something fails before, that is the error to show */ });
    await alert.getByText('scenes/s01.js, line 1', { exact: true }).waitFor(); const said = await alert.innerText(); assert.match(said, /"window" brings in the page\./); assert.match(said, /There is no older picture of this scene that could stand here\./); assert.doesNotMatch(said, /last state that worked/);
    await v.tab('Scene'); await page.getByRole('tabpanel').getByText('There is a mistake in s01.js, and the studio knows no older version of it. The picture says what is wrong.').waitFor(); await page.getByRole('tabpanel').getByRole('button', { name: 'Open in VS Code' }).waitFor();
    writeFileSync(file, scene('\n    k.typo(1);')); await alert.getByText('k.typo is not a function').waitFor(); await alert.getByText('There is no older picture of this scene').waitFor();
    writeFileSync(file, scene()); await opens; await alert.waitFor({ state: 'detached' }); await page.getByLabel('Code of s01.js').getByText('k.type').waitFor();
  });

  visit('what stands beside the name of a tab has its room', async v => {
    await v.open(SIDE); await v.assistant({ do: 'set', at: 'volume/music', to: 0.4 }); const tab = v.page.getByRole('tab', { name: /^Agents/ }); await tab.getByText('1 changed').waitFor();
    assert.ok(await tab.evaluate(b => { const name = document.createRange(), fact = b.querySelector('span')!; name.selectNode(b.firstChild!); fact.textContent = '12 changed'; return fact.getBoundingClientRect().left - name.getBoundingClientRect().right; }) >= 4);
  });

  visit('who has changed something', async v => {
    await v.open(DESK); const { page } = v, who = page.locator('.who'), log = page.getByLabel('Log', { exact: true }), agents = page.getByLabel('Agents', { exact: true }), says = async (what: string) => until(async () => await who.innerText() === what, what), code = agents.getByRole('listitem').filter({ hasText: /^code/ });
    // An editor saves a file. By whom nobody can say, so it is never the person who looks at the page.
    writeFileSync(join(v.r.dir, 'scenes', 's02.js'), `${readFile(join(v.r.dir, 'scenes', 's02.js'))}// one more line\n`); await log.getByRole('heading', { name: /^Outside of the studio/ }).waitFor(); await says('Changed outside of the studio');
    assert.match(await code.getAttribute('title') ?? '', /^code: the files of the scenes\. 1 change, the last one \d+ s ago, outside of the studio$/); await agents.getByText('1 changed').waitFor(); assert.match(await page.locator('.job, .who').innerText(), /studio$/);
    // Who is known is named.
    await v.assistant({ do: 'set', at: 'volume/music', to: 0.4 }); await says('Claude Code is working'); await agents.getByText('2 changed').waitFor(); await v.select('Verträge'); await v.pull('X', 30); await page.mouse.up(); await says('You and Claude Code are working'); assert.equal(await page.getByText(/\bbusy\b/).count(), 0);
  });

  visit('a preset that the page does not know', async v => {
    // The studio was updated while this page was open, or somebody has written the file by hand.
    await v.open(DESK); const { page } = v, chip = page.locator('.score').getByRole('button', { name: /^Verträge/ }).first(); await v.select('Verträge'); const curve = page.locator('.motion .curve'), arrives = async (name: string) => { change<Edit>(join(v.r.dir, 'edit.json'), e => { e.moves.find(m => m.id === 's01.contracts')!.preset = name as PresetName; }); await until(async () => (await curve.getAttribute('aria-label'))?.startsWith(name), `${name} on the page`); };
    await arrives('tumble'); const ways = page.getByRole('radiogroup', { name: 'How it arrives' }); assert.deepEqual([await ways.locator('[aria-checked="true"]').count(), await ways.locator('[tabindex="0"]').count()], [0, 1], 'none of them is chosen, and the keyboard still gets there'); assert.ok(await chip.isVisible());
    await page.reload(); await page.waitForSelector('main.app'); await v.select('Verträge'); for (const tab of ['Checks', 'Approve']) await v.tab(tab); assert.equal(await curve.getAttribute('aria-label'), 'tumble, 0.60 s');
    await arrives('constructor'); await arrives('pop'); await v.drawn();
  });

  visit('a broken file is said once', async v => {
    await v.open(DESK); const { page } = v, file = join(v.r.dir, 'edit.json'), good = readFile(file), said = page.getByText(/There is a mistake in edit\.json, line \d+/), was = await v.drawn(); writeFileSync(file, good.slice(0, good.length - 40)); await said.waitFor();
    assert.equal(await said.count(), 1); const band = await page.getByRole('alert').filter({ has: said }).innerText(); assert.match(band, /Get the last good version of edit\.json/); assert.doesNotMatch(band, /Unexpected|position \d+/, 'not the words of the parser'); near((await v.drawn()).x, was.x, 0.5, 'the last good film stays');
    // A change is refused without the same words a second time. When the file can be read again, the page goes on by itself.
    await v.select('Verträge'); await v.exact('X').fill('600'); await v.exact('X').press('Enter'); await page.locator('.message').getByText('Nothing was written, because a file is broken. See above.').waitFor(); assert.equal(await said.count(), 1); assert.equal(readFile(file), good.slice(0, good.length - 40));
    writeFileSync(file, good); await said.waitFor({ state: 'detached' }); assert.equal(await page.locator('.message').count(), 0); await v.exact('X').fill('610'); await v.exact('X').press('Enter'); await until(() => v.place('s01.contracts').x === 610, 'the next change');
  }, /status of 4\d\d/);

  visit('a film that cannot be read opens as soon as it is repaired', async v => {
    const file = join(v.r.dir, 'edit.json'), good = readFile(file); writeFileSync(file, good.slice(0, good.length - 40)); const opens = v.open(DESK), page = await until(() => v.page, 'a window'); opens.catch(() => { /* if something fails before, that is the error to show */ });
    await page.getByRole('heading', { name: /^There is a mistake in edit\.json, line \d+, column \d+\.$/ }).waitFor(); assert.match(await page.locator('main').innerText(), /last good version/); writeFileSync(file, good); await opens;
  }, /status of 4\d\d/);

  visit('files that do not fit together are said, also if the page has just been opened', async v => {
    const file = join(v.r.dir, 'edit.json'), good = readFile(file); change<Edit>(file, e => { e.moves[1]!.cue = 'nobody'; }); const opens = v.open(DESK), page = await until(() => v.page, 'a window'); opens.catch(() => { /* if something fails before, that is the error to show */ });
    await page.getByRole('heading', { name: 'The files do not fit together' }).waitFor(); await page.getByText('nobody').waitFor(); writeFileSync(file, good); await opens;
  }, /status of 422/);

  visit('what the checks have found leads to its place', async v => {
    const p = readProject(v.r.root, 'mini'), row = { found: 'checked', items: [] }, all = [['start', 'The start'], ['beat', 'The beat'], ['read', 'Reading'], ['safe', 'The free area'], ['still', 'Stills']] as const;
    mkdirSync(join(v.r.dir, 'out'), { recursive: true }); writeFileSync(join(v.r.dir, 'out', 'mini-tall-de.checks.json'), toText({ made: await sourcePrint(p, 'de', 'tall'), at: new Date().toISOString(), checks: all.map(([id, name], i) => ({ n: i + 1, id, name, ...row, state: id === 'safe' ? 'bad' : 'ok',
      ...(id === 'safe' ? { found: 'one thing outside', items: [{ at: 1.2, text: '1.2 s: “Verträge” is cut off on the right.', fix: 'Move it (moves/s01.contracts with op).' }] } : id === 'read' ? { hints: [{ at: 4, text: '4 s: the words in the photo are small.', fix: 'Show it larger (scenes/s02 with op).' }] } : {}) })) }));
    await v.open(DESK); const { page } = v, panel = page.getByRole('tabpanel'), time = page.locator('.time b'), names = () => panel.locator('.findings > li > p > b').allInnerTexts(); await page.getByRole('tab', { name: 'Checks 1' }).click(); await panel.getByText('4 green, 1 red').waitFor(); assert.deepEqual(await names(), ['The free area', 'Reading', 'The start', 'The beat', 'Stills'], 'what is red, then what wants a look, then the rest');
    await panel.getByRole('button', { name: '1.2 s' }).click(); assert.equal(await time.innerText(), '1.20 s'); await panel.getByText('Not wrong, but worth a look').waitFor(); assert.equal(await panel.locator('li[data-is=ok]').filter({ hasText: 'worth a look' }).count(), 1, 'a hint does not make a check red'); await panel.getByRole('button', { name: '4 s' }).click(); assert.equal(await time.innerText(), '4.00 s');
    assert.equal(await panel.getByText('with op').count(), 0, 'that is for the assistant'); await panel.getByRole('button', { name: /Verträge/ }).click(); await until(async () => await page.getByLabel('Motion', { exact: true }).getByText('Verträge').count(), 'the card is selected');
  });

  visit('a page that nobody sees lets go of its connection', async v => {
    // A browser keeps six connections to one address. Without this the seventh tab of the studio would stay empty.
    await v.open(DESK); const { page } = v, live = { open: 1, all: 1 }, look = (hidden: boolean) => page.evaluate(hidden => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); }, hidden), isLive = (x: { url(): string }) => x.url().includes('/api/live');
    page.on('request', x => { if (isLive(x)) { live.open++; live.all++; } }); page.on('requestfailed', x => { if (isLive(x)) live.open--; }); page.on('requestfinished', x => { if (isLive(x)) live.open--; }); await v.select('Verträge');
    await look(true); await until(() => live.open === 0, 'the connection is closed'); await v.assistant({ do: 'set', at: 'moves/s01.contracts/tall/x', to: 700 }); await sleep(700); assert.equal(await v.exact('X').inputValue(), '540'); assert.equal(await page.getByText('Not connected').count(), 0, 'nobody is told about it');
    await look(false); await until(async () => await v.exact('X').inputValue() === '700', 'the newest state'); assert.deepEqual(live, { open: 1, all: 2 }); near((await v.drawn()).x, 700, 2, 'also in the picture');
  });

  visit('fits into every window', async v => {
    await v.open(DESK); const { page } = v;
    for (const [width, height] of [DESK, [1280, 720], SIDE, [700, 900], PHONE] satisfies Size[]) for (const format of ['Tall', 'Wide']) {
      await page.setViewportSize({ width, height }); await page.getByRole('radio', { name: format }).click(); await until(async () => await page.locator('canvas').evaluate((c, wide) => (c as HTMLCanvasElement).width > (c as HTMLCanvasElement).height === wide, format === 'Wide'), `the ${format} film`);
      const is = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, high: document.documentElement.scrollHeight, score: document.querySelector('.score')?.clientHeight ?? 0, canvas: document.querySelector('canvas')!.getBoundingClientRect().toJSON() as DOMRect })), name = `${width}x${height}, ${format}`;
      assert.ok(is.wide <= width, `${name}: ${is.wide} pixels wide`); if (width >= 700) assert.ok(is.high <= height && is.score <= height / 3 && is.score > 200, `${name}: ${is.high} pixels high, the score ${is.score}`);
      assert.ok(is.canvas.width > 120 && is.canvas.left >= 0 && is.canvas.right <= width, `${name}: the picture ${JSON.stringify(is.canvas)}`); near(is.canvas.width / is.canvas.height, format === 'Tall' ? 9 / 16 : 16 / 9, 0.01, `${name}: the shape of the picture`);
    }
    // Beside the code and with the wide film a panel has only 250 to 320 pixels. Nothing in it may be cut off.
    await page.setViewportSize({ width: 900, height: 900 }); await page.getByRole('radio', { name: 'Wide' }).click();
    for (const width of [900, 760]) for (const tab of ['Motion', 'Texts', 'Voice', 'Sound', 'Colours', 'Checks', 'Approve', 'Export', 'Agents', 'Log']) {
      await page.setViewportSize({ width, height: 900 }); await v.tab(tab); if (tab === 'Voice') await page.getByLabel(/^Line at /).first().focus(); if (tab === 'Sound' && !await page.locator('.effects .how').count()) await page.locator('.effects .row').first().click();
      assert.deepEqual(await page.evaluate(() => { const panel = document.querySelector('.sheet')!, { right } = panel.getBoundingClientRect(); return [...panel.querySelectorAll('*')].filter(e => e.checkVisibility() && e.getBoundingClientRect().right > right + 1).map(e => `${e.tagName} ${e.textContent?.slice(0, 40)}`); }), [], `${width}, ${tab}: wider than its panel`);
    }
  });
});

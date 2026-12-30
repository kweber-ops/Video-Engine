// The one writer: every change of script.json, edit.json and events.jsonl goes through it, from several processes at once.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs, { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Edit, Move, Script } from '../engine/types.ts';
import { addEvent, locked, patiently, readEvents, replaceFiles, type Role } from '../project/events.ts';
import type { StudioError } from '../project/paths.ts';
import { print } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject } from '../project/read.ts';
import { applyOps, type Op } from '../project/store.ts';
import type { Fault } from './child-ops.ts';
import { change, makeRoot, readFile, type TestRoot } from './helpers.ts';

let r: TestRoot;
beforeEach(async () => { r = await makeRoot(); });
afterEach(() => r.done());

const S = 'script.json', E = 'edit.json';
const path = (f: string) => join(r.dir, f), text = (f: string) => readFile(path(f));
const script = () => JSON.parse(text(S)) as Script, edit = () => JSON.parse(text(E)) as Edit;
const move = (id: string) => edit().moves.find(m => m.id === id)!;
const set = (at: string, to: unknown): Op => ({ do: 'set', at, to });
const go = (ops: Op[], o: Partial<Parameters<typeof applyOps>[3]> = {}) => applyOps(r.root, 'mini', ops, { who: 'you', ...o });
const fails = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.stack); for (const p of parts) assert.match(e.message, p); return true; };
const leftovers = () => readdirSync(r.dir).filter(f => f.startsWith('.'));

interface Said { code?: string; message?: string; fix?: string; ok?: true; signal: string | null }
/** Runs child-ops.ts in a process of its own. */
const child = (calls: Op[][], fault?: Fault) => new Promise<Said>(done => {
  execFile(process.execPath, [join(import.meta.dirname, 'child-ops.ts'), JSON.stringify({ root: r.root, film: 'mini', calls, fault })], (e, out) => done({ ...(out ? JSON.parse(out) as object : {}), signal: (e as { signal?: string } | null)?.signal ?? null }));
});
const deadPid = () => spawnSync(process.execPath, ['-e', '0']).pid;
const lockOf = (pid: number, age: number) => writeFileSync(path('.lock'), JSON.stringify({ pid, at: new Date(Date.now() - age).toISOString() }));

describe('store: one change', () => {
  it('sets a number and writes one event', async () => {
    const { prints, events, problems: found } = await go([set('moves/s01.screen/tall/x', 320)]);
    assert.equal(move('s01.screen').tall.x, 320);
    assert.equal(readFile(path('events.jsonl')).split('\n').length, 2, 'one line and the line break behind it');
    const [e] = readEvents(r.root, 'mini');
    assert.deepEqual(events, [e]);
    assert.deepEqual({ ...e, at: '' }, { n: 1, at: '', who: 'you', role: 'motion', do: 'set moves/s01.screen/tall/x', text: 'Bildschirm: x 540 to 320 (tall)', from: 540, to: 320 });
    assert.ok(Math.abs(Date.parse(e!.at) - Date.now()) < 5000);
    assert.deepEqual(prints, { script: print(script()), edit: print(edit()) });
    assert.deepEqual(found, []); assert.deepEqual(leftovers(), []);
  });

  it('a change is one line in git', async () => {
    const before = text(E).split('\n'), plan = text(S);
    await go([set('moves/s01.screen/tall/x', 320)]);
    assert.equal(text(E).split('\n').filter((l, i) => l !== before[i]).length, 1);
    assert.equal(text(S), plan);
  });

  it('the reason stands behind the text', async () => {
    const { events } = await go([set('volume/music', 0.5), set('volume/voice', 0.9)], { who: 'claude-code', why: ' the voice was\n hard to hear ' });
    assert.deepEqual(events.map(e => [e.who, e.text]), [['claude-code', 'Music: volume 0.6 to 0.5 – the voice was hard to hear'], ['claude-code', 'Voice: volume 1 to 0.9 – the voice was hard to hear']]);
  });

  it('no change, no event', async () => {
    const old = new Date(Date.now() - 60_000); utimesSync(path(E), old, old);
    const { events } = await go([set('moves/s01.screen/tall/x', 540)]);
    assert.deepEqual(events, []); assert.ok(!existsSync(path('events.jsonl'))); assert.ok(Math.abs(statSync(path(E)).mtimeMs - old.getTime()) < 1000);
    assert.deepEqual((await go([])).events, []);
  });

  it('add and remove by id', async () => {
    const before = text(E);
    await go([{ do: 'add', at: 'effects', item: { kind: 'whoosh', gain: 0.4, id: 's01.whoosh', t: 1 }, before: 's01.pop' }]);
    assert.deepEqual(edit().effects.map(e => e.id), ['s01.hit', 's01.whoosh', 's01.pop', 's02.typing', 's02.bell']);
    assert.ok(text(E).includes('{ "id": "s01.whoosh", "kind": "whoosh", "t": 1, "gain": 0.4 }'), 'the fields stand in the usual order');
    await go([{ do: 'remove', at: 'effects/s01.whoosh' }]);
    assert.equal(text(E), before);
    assert.deepEqual(readEvents(r.root, 'mini').map(e => [e.n, e.role, e.do, e.text]), [
      [1, 'sound', 'add effects/s01.whoosh', 'Sound whoosh in "der Ort": added at 1 s'], [2, 'sound', 'remove effects/s01.whoosh', 'Sound whoosh in "der Ort": removed'],
    ]);
    assert.deepEqual(readEvents(r.root, 'mini')[1]!.from, { id: 's01.whoosh', kind: 'whoosh', t: 1, gain: 0.4 });
  });

  const table: [at: string, to: unknown, role: Role, text: string][] = [
    ['moves/s01.place/wide/s', 1.2, 'type', 'Alles an einem Ort: size 1 to 1.2 (wide)'],
    ['moves/s01.screen/tall/r', -4.5, 'motion', 'Bildschirm: angle 0° to -4.5° (tall)'],
    ['moves/s01.screen/tall/x', 540.123456, 'motion', 'Bildschirm: x 540 to 540.123 (tall)'],
    ['moves/s01.screen/t', 0.2, 'motion', 'Bildschirm: start 0.05 s to 0.2 s'],
    ['moves/s01.screen/until', 2, 'motion', 'Bildschirm: end set to 2 s'],
    ['moves/s01.screen/preset', 'pop', 'motion', 'Bildschirm: preset spring to pop'],
    ['moves/s01.screen/name', 'Monitor', 'motion', 'Bildschirm: name "Bildschirm" to "Monitor"'],
    ['moves/s01.screen/tall', { x: 500, y: 800, s: 1, r: 0, o: 1 }, 'motion', 'Bildschirm: x 540 to 500, y 790 to 800 (tall)'],
    ['starts/l2/t', 0.5, 'voice', 'Start of "Per Frage durchsuchbar.": 0.3 s to 0.5 s'],
    ['lines/l1/text/de', 'Alles hier an einem Ort.', 'voice', 'Line: "Alles an einem Ort." to "Alles hier an einem Ort." (de)'],
    ['lines/l1/say/de', 'Alles an einem Ohrt.', 'voice', 'Line "Alles an einem Ort.": pronunciation set to "Alles an einem Ohrt." (de)'],
    ['lines/l1/speed/en', 0.9, 'voice', 'Line "Alles an einem Ort.": speed set to 0.9 (en)'],
    ['texts/ask/text/de', 'Einfach\nfragen.', 'type', 'Headline: "Per Frage / durchsuchbar." to "Einfach / fragen." (de)'],
    ['texts/ask/fact', 'F1', 'type', 'Headline "Per Frage / durchsuchbar.": fact F2 to F1'],
    ['cues/ask/at/de', 'l2', 'voice', 'Cue ask: l2:frage to l2 (de)'],
    ['scenes/s01/name', 'das Haus', 'scenes', 'Scene "der Ort": name "der Ort" to "das Haus"'],
    ['productBy', 2, 'scenes', 'Product visible by: 1 s to 2 s'],
    ['title', 'Maxi', 'scenes', 'Title: "Mini" to "Maxi"'],
    ['bpm', 60, 'rhythm', 'Beat: 120 to 60'],
    ['colors/accent', 'primaryBright', 'color', 'Colour accent: primary to primaryBright'],
    ['volume/effects', 0, 'sound', 'Effects: volume 0.75 to 0'],
    ['effects/s01.hit/gain', 0.4, 'sound', 'Sound hit in "der Ort": loudness 0.6 to 0.4'],
    ['music/sections/s01/cut', 900, 'sound', 'Music in "der Ort": filter 700 Hz to 900 Hz'],
    ['music/sections/s01/layers', ['half', 'pad', 'hat'], 'sound', 'Music in "der Ort": instruments half + pad to half + pad + hat'],
    ['music/chords', [[50, 57, 62]], 'sound', 'Music: chords changed'],
  ];
  for (const [at, to, role, said] of table) it(`says it for people: ${said}`, async () => {
    const { events } = await go([set(at, to)]);
    assert.deepEqual(events.map(e => [e.role, e.text, e.to]), [[role, said, to]]);
    const p = readProject(r.root, 'mini'), [first] = at.split('/');
    let v: unknown = first! in p.script ? p.script : p.edit;
    for (const part of at.split('/')) v = Array.isArray(v) ? v.find(x => (x as { id: string }).id === part) : (v as Record<string, unknown>)[part];
    assert.deepEqual(v, to); assert.deepEqual(problems(p), []);
  });

  it('a new movement needs only its place, and one that is there changes nothing unnoticed', async () => {
    await go([{ do: 'add', at: 'moves', item: { id: 's02.new', name: 'Neu', cue: 'ask', preset: 'calm', tall: { x: 10, y: 20 }, wide: { x: 30, y: 40, s: 0.5 } } } as unknown as Op]);
    assert.deepEqual([move('s02.new').tall, move('s02.new').wide], [{ x: 10, y: 20, s: 1, r: 0, o: 1 }, { x: 30, y: 40, s: 0.5, r: 0, o: 1 }]);
    await assert.rejects(go([set('moves/s02.new/wide', { x: 1, y: 2 })]), fails('invalid', /wide: "s" is missing\./)); assert.equal(move('s02.new').wide.s, 0.5);
  });

  it('says it for people: reading times, new lines and long texts', async () => {
    const long = 'Wissen, das in vielen Ordnern liegt, findet am Ende doch niemand wieder, der es braucht.';
    const { events } = await go([
      { do: 'add', at: 'holds', item: { id: 's02.read', from: 0.5, to: 2, why: 'the question' } },
      { do: 'add', at: 'texts', item: { id: 'long', role: 'note', fact: 'none', text: { de: long, en: 'x' } } },
      { do: 'add', at: 'moves', item: { ...move('s01.place'), id: 's02.new', name: 'Neu', cue: 'ask' } },
      set('holds/s02.read/to', 2.5),
    ]);
    assert.deepEqual(events.map(e => [e.role, e.text]), [
      ['rhythm', 'Reading time in "die Frage": added, 0.5 s to 2 s'], ['type', `Note "${long.slice(0, 59)}…": added`], ['motion', 'Neu: added on the cue ask'], ['rhythm', 'Reading time in "die Frage": end 2 s to 2.5 s'],
    ]);
  });
});

describe('store: optional fields', () => {
  it('null removes them, and the way back gives the same bytes', async () => {
    const before = text(E);
    await go([set('moves/s01.place/cue', null), set('moves/s01.place/off', null), set('moves/s01.place/t', 0.4), set('moves/s01.place/until', 2.5)]);
    assert.ok(text(E).includes('{ "id": "s01.place", "name": "Alles an einem Ort.", "t": 0.4, "preset": "rise", "until": 2.5, "tall"'), text(E));
    assert.equal(readEvents(r.root, 'mini')[0]!.text, 'Alles an einem Ort: cue place removed'); assert.ok(!('to' in readEvents(r.root, 'mini')[0]!));
    await go([set('moves/s01.place/until', null), set('moves/s01.place/t', null), set('moves/s01.place/off', -0.05), set('moves/s01.place/cue', 'place')]);
    assert.equal(text(E), before);
  });

  it('remove does the same as null', async () => {
    await go([{ do: 'remove', at: 'effects/s01.hit/gain' }]);
    assert.deepEqual(edit().effects[0], { id: 's01.hit', kind: 'hit', t: 0 });
  });

  it('a pronunciation appears and disappears without a trace', async () => {
    const before = text(S);
    await go([set('lines/l1/say/de', 'Alles an einem Ohrt.'), set('lines/l1/say/en', 'All in one plays.')]);
    assert.deepEqual(script().lines[0]!.say, { de: 'Alles an einem Ohrt.', en: 'All in one plays.' });
    await go([set('lines/l1/say/de', null)]); assert.deepEqual(script().lines[0]!.say, { en: 'All in one plays.' });
    await go([set('lines/l1/say/en', null)]); assert.equal(text(S), before);
    assert.deepEqual((await go([set('lines/l1/say/en', null)])).events, [], 'nothing to remove, nothing to say');
  });

  it('new words do not keep the pronunciation of the old ones', async () => {
    await go([set('lines/l2/say/de', 'Per Frahge durchsuchbar.')]);
    const { events } = await go([set('lines/l2/text/de', 'Jede Frage beantwortet.')]);
    assert.ok(!('say' in script().lines[1]!));
    assert.deepEqual(events.map(e => [e.do, e.text]), [
      ['set lines/l2/text/de', 'Line: "Per Frage durchsuchbar." to "Jede Frage beantwortet." (de)'],
      ['set lines/l2/say/de', 'Line "Jede Frage beantwortet.": pronunciation "Per Frahge durchsuchbar." removed (de) – it belonged to the old words'],
    ]);
    await go([set('lines/l2/say/de', 'Jede Frahge beantwortet.'), set('lines/l2/text/de', 'Eine Frage genügt.')]);
    assert.equal(script().lines[1]!.say!.de, 'Jede Frahge beantwortet.', 'whoever changes both in one call has decided it');
    const line = script().lines[1]!, again = { ...line, text: { ...line.text, de: 'Eine Frage reicht.' } };
    await go([set('lines/l2', again)]); assert.deepEqual(script().lines[1]!.say, line.say, 'the same spelling, named again together with the whole line');
    await go([set('lines/l2', line)]);
    await go([set('lines/l2/text/en', 'Ask it.')]);
    assert.equal(script().lines[1]!.say!.de, 'Jede Frahge beantwortet.', 'another language is not touched');
  });

  it('a pronunciation in one language decides nothing for the other one', async () => {
    await go([set('lines/l1/say', { de: 'Alles an einem Ohrt.', en: 'All in wun place.' })]);
    await go([set('lines/l1/text/de', 'Alles hier sofort griffbereit.'), set('cues/place/at/de', 'l1:hier'), set('lines/l1/say/en', 'All in one plays.')]);
    assert.deepEqual(script().lines[0]!.say, { en: 'All in one plays.' }, 'otherwise the voice would go on with the old German sentence');
  });

  it('an empty pronunciation is none', async () => {
    const before = text(S), said = 'Line "Alles an einem Ort.": pronunciation "Alles an einem Ohrt." removed (de)';
    for (const to of [{}, { de: null }]) assert.deepEqual((await go([set('lines/l1/say', to), set('lines/l1/speed', to), set('lines/l1', { ...script().lines[0]!, say: to })])).events, []);
    assert.equal(text(S), before);
    for (const op of [set('lines/l1/say', {}), set('lines/l1', { ...script().lines[0]!, say: {} })]) {
      await go([set('lines/l1/say/de', 'Alles an einem Ohrt.')]);
      assert.deepEqual((await go([op])).events.map(e => e.text), [said]); assert.equal(text(S), before);
    }
  });
});

describe('store: what is refused', () => {
  const same = async (f: () => Promise<unknown>) => { const old = [text(S), text(E), text('events.jsonl')]; await f(); assert.deepEqual([text(S), text(E), text('events.jsonl')], old); assert.deepEqual(leftovers(), []); };

  it('all or nothing, and the message names the wrong change', () => same(async () => {
    await assert.rejects(go([set('moves/s01.screen/tall/x', 1), set('moves/s01.nope/tall/x', 2), set('title', 'x')]), fails('invalid', /change 2 of 3/i, /moves\/s01\.nope\/tall\/x/, /s01\.screen, s01\.place, s01\.contracts\./));
    await assert.rejects(go([set('title', 'x'), set('moves/s01.screen/tall/x', 'y')]), fails('invalid', /change 2 of 2/i));
  }));

  it('only known fields', () => same(async () => {
    await assert.rejects(go([set('moves/s01.screen/tall/z', 1)]), fails('invalid', /"z"/, /x, y, s, r, o/));
    await assert.rejects(go([set('moves/s01.screen/speed', 1)]), fails('invalid', /"speed"/, /name, cue, off, t, preset, until, tall, wide/));
    await assert.rejects(go([set('fps', 60)]), fails('invalid', /"fps"/, /title/, /moves/));
    await assert.rejects(go([set('version', 2)]), fails('invalid', /"version"/));
    await assert.rejects(go([set('texts/ask/text/ed', 'Frag')]), fails('invalid', /"ed"/, /de, en/));
    await assert.rejects(go([set('music/sections/s09/cut', 1)]), fails('invalid', /"s09"/, /s01, s02/));
    // A spelling belongs to the line. Many look for it inside of the text.
    const line = script().lines[0]!, inside = { ...line, text: { ...line.text, say: 'Alles an einem Ohrt.' } } as unknown as Script['lines'][number], place = /"say" stands beside "text", not in it: lines\/<id>\/say\/<language>/;
    for (const op of [set('lines/l1', inside), { do: 'add', at: 'lines', item: { ...inside, id: 'l9' } } as Op, set('lines/l1/text/say', 'x'), set('lines/l1/text/say/de', 'x'), set('lines/l1/text/de/say', 'x')]) await assert.rejects(go([op]), fails('invalid', place), JSON.stringify(op));
    await assert.rejects(go([set('lines/l1/text/de/speed', 0.9)]), fails('invalid', /"speed" stands beside "text"/));
    await assert.rejects(go([set('texts/ask/text/say', 'x')]), (e: Error) => !/stands beside/.test(e.message), 'only a spoken line has a spelling');
    for (const bad of ['__proto__', 'constructor', 'toString', 'colors/__proto__', 'moves/s01.screen/__proto__/x', 'moves/constructor/name', 'texts/ask/text/__proto__']) await assert.rejects(go([set(bad, 'x')]), fails('invalid'), bad);
    assert.equal(({} as { x?: unknown }).x, undefined);
  }));

  it('only values of the right kind', () => same(async () => {
    const wrong: [string, unknown, RegExp][] = [
      ['moves/s01.screen/tall/x', '320', /"320".*number/], ['moves/s01.screen/tall/x', NaN, /number/], ['moves/s01.screen/tall/x', Infinity, /number/], ['moves/s01.screen/tall/x', { a: 1 }, /number/], ['moves/s01.screen/tall/x', true, /number/],
      ['effects/s01.hit/gain', NaN, /number/], ['starts/l1/t', Infinity, /number/],                  // no other rule looks at these two, and in a file they would turn into null
      ['moves/s01.screen/tall/x', null, /cannot be removed/], ['moves/s01.screen/name', 7, /text/], ['title', ['a'], /text/], ['colors/accent', null, /cannot be removed/],
      ['moves/s01.screen/tall', { x: 1, y: 2, s: 1, r: 0 }, /tall.*"o"/], ['moves/s01.screen/tall', { x: 1, y: 2, s: 1, r: 0, o: 1, z: 3 }, /"z".*x, y, s, r, o/], ['moves/s01.screen/tall', { x: 1, y: 2, s: 1, r: 0, o: '1' }, /tall\/o.*number/],
      ['moves/s01.screen/tall', [1, 2], /x, y, s, r, o/], ['languages', 'de', /list/], ['languages', ['de', '../x'], /"\.\.\/x".*de/], ['lang', 'Deutsch', /"Deutsch".*de/], ['music/chords', [[50, 'c']], /number/], ['music/sections/s01/layers', ['pad', 3], /text/],
      ['moves/s01.screen/id', 's01.monitor', /does not change/], ['moves/s01.screen', { ...move('s01.screen'), id: 's01.monitor' }, /does not change/], ['moves/s01.screen', { id: 's01.screen' }, /"name"/], ['moves/s01.screen', null, /remove/], ['moves/s01.screen/tall/x', undefined, /value/],
    ];
    for (const [at, to, say] of wrong) await assert.rejects(go([set(at, to)]), fails('invalid', say), `${at} ${JSON.stringify(to)}`);
  }));

  it('only complete changes of the three kinds', () => same(async () => {
    const wrong: [unknown, RegExp][] = [
      [{ do: 'move', at: 'title', to: 'x' }, /"move".*set, add.*remove/], [{ do: 'set', to: 'x' }, /at/], [{ do: 'set', at: '', to: 'x' }, /at/], [null, /set, add.*remove/],
      [set('moves', []), /list.*moves\/s01\.screen.*add/], [set('music', { chords: [], sections: [] }), /music\/chords/], [set('moves/s01.screen/tall/x/y', 1), /too long/], [set('moves//tall', 1), /moves\/\/tall/],
      [{ do: 'add', at: 'title', item: { id: 'x' } }, /list/], [{ do: 'add', at: 'languages', item: { id: 'fr' } }, /list/], [{ do: 'add', at: 'effects' }, /id/], [{ do: 'add', at: 'effects', item: { kind: 'hit', t: 1 } }, /"id"/],
      [{ do: 'add', at: 'effects', item: { id: 's01.hit', kind: 'hit', t: 1 } }, /already/], [{ do: 'add', at: 'music/sections', item: { id: 's01', layers: [], cut: 1 } }, /already/], [{ do: 'add', at: 'effects', item: { id: 's01.x', kind: 'hit', t: 1 }, before: 's01.nope' }, /"s01\.nope"/],
      [{ do: 'add', at: 'effects', item: { id: 'a/b', kind: 'hit', t: 1 } }, /"a\/b".*s01\.screen/], [{ do: 'add', at: 'effects', item: { id: '', kind: 'hit', t: 1 } }, /no id/],
      [{ do: 'remove', at: 'effects/s01.nope' }, /"s01\.nope"/], [{ do: 'remove', at: 'effects' }, /one entry/], [{ do: 'remove', at: 'title' }, /cannot be removed/],
    ];
    for (const [op, say] of wrong) await assert.rejects(go([op as Op]), fails('invalid', say), JSON.stringify(op));
    await assert.rejects(go('nonsense' as unknown as Op[]), fails('invalid', /list/));
  }));

  it('refuses values that break a rule', () => same(async () => {
    await assert.rejects(go([set('cues/place/at/de', 'l1:wort')]), fails('invalid', /The cue "place" waits for "wort" in line l1/, /nothing was written/i));
    await assert.rejects(go([set('moves/s01.screen/preset', 'zoom')]), fails('invalid', /pop, rise, spring, calm/));
    await assert.rejects(go([{ do: 'add', at: 'lines', item: { id: 'l3', scene: 's02', fact: 'none', text: { de: 'Neu.', en: 'New.' } } }]), fails('invalid', /when line l3 starts/));
    await assert.rejects(go([{ do: 'remove', at: 'scenes/s02' }]), fails('invalid', /\d more/), 'a long list is cut');
  }));

  it('problems that were there before do not block', async () => {
    change<Script>(path(S), s => { s.cues[0]!.at.de = 'l1:wort'; s.scenes[1]!.from = 3.5; s.scenes[1]!.still = 1; });
    const { problems: left } = await go([set('moves/s01.screen/tall/x', 1), set('lines/l1/text/de', 'Alles an diesem Ort.')]);
    assert.deepEqual(left.map(x => x.code), ['scene-gap', 'cue-no-word']);
    await go([set('scenes/s01/to', 3.2)]);                                                       // still a gap, but no new one
    assert.equal(script().scenes[0]!.to, 3.2);
    change<Script>(path(S), s => { delete s.lines[0]!.text.en; });
    await assert.rejects(go([set('lines/l1/text/de', '')]), fails('invalid', /l1 has no text in "de"/), 'the same rule, broken a second time in the same line');
  });

  it('a film that does not exist', async () => {
    await assert.rejects(applyOps(r.root, 'nix', [set('title', 'x')], { who: 'you' }), (e: StudioError) => e.code === 'no-film' && /studio new nix/.test(e.fix!));
    await assert.rejects(addEvent(r.root, 'nix', { who: 'you', role: 'review', do: 'x', text: 'x' }), fails('no-film'));
    await assert.rejects(applyOps(r.root, '../mini', [], { who: 'you' }), fails('bad-name'));
    assert.deepEqual(readEvents(r.root, 'nix'), []); assert.deepEqual(readdirSync(join(r.root, 'projects')), ['mini']);
  });
});

describe('store: only the result of a call counts', () => {
  it('moves the border between two scenes', async () => {
    await assert.rejects(go([set('scenes/s01/to', 2.5)]), fails('invalid', /s02 starts at 3 s/));
    const { events } = await go([set('scenes/s01/to', 2.5), set('scenes/s01/still', 2), set('scenes/s02/from', 2.5)]);
    assert.deepEqual(events.map(e => [e.n, e.text]), [[1, 'Scene "der Ort": end 3 s to 2.5 s'], [2, 'Scene "der Ort": still 2.5 s to 2 s'], [3, 'Scene "die Frage": start 3 s to 2.5 s']]);
  });

  it('changes both files in one call', async () => {
    await go([
      { do: 'add', at: 'lines', item: { id: 'l3', scene: 's02', fact: 'none', text: { de: 'Fertig.', en: 'Done.' } } }, { do: 'add', at: 'starts', item: { id: 'l3', t: 2 } },
      { do: 'add', at: 'cues', item: { id: 'done', at: { de: 'l3', en: 'l3' } } }, set('moves/s02.field/cue', 'done'), set('moves/s02.field/t', null), set('languages', ['de', 'en', 'fr']), ...['l1', 'l2', 'l3'].map(l => set(`lines/${l}/text/fr`, 'Voilà.')),
      ...['place', 'ask', 'contracts', 'question'].map(t => set(`texts/${t}/text/fr`, 'Voilà.')), ...['place', 'ask', 'done'].map((c, i) => set(`cues/${c}/at/fr`, `l${i + 1}`)),
    ]);
    assert.equal(script().lines.length, 3); assert.equal(edit().starts.length, 3); assert.equal(move('s02.field').cue, 'done');
    assert.equal(readEvents(r.root, 'mini').at(-1)!.n, 16);
  });

  it('takes one away again if the other cannot be written', async () => {
    const old = [text(S), text(E)], said = await child([[set('title', 'x'), set('volume/music', 0.1)]], 'stuck');
    assert.equal(said.code, 'in-use'); assert.match(said.message!, /edit\.json/);
    assert.deepEqual([text(S), text(E)], old); assert.equal(text('events.jsonl'), ''); assert.deepEqual(leftovers(), []);
  });

  it('a full disk changes nothing and leaves nothing behind', async () => {
    await go([set('title', 'Neu')]);
    for (const fault of ['full lock', 'full file', 'full log'] as const) {
      const old = [text(S), text(E), text('events.jsonl')], said = await child([[set('title', 'x'), set('volume/music', 0.1)]], fault);
      assert.deepEqual([text(S), text(E), text('events.jsonl')], old, fault); assert.deepEqual(leftovers(), [], fault);
      assert.equal(said.code, 'disk-full', JSON.stringify(said)); assert.match(said.message!, /disk is full.*Nothing was changed/); assert.match(said.fix!, /room/);
    }
  });

  it('a disk that nobody can write says so', async () => {
    const said = await child([[set('title', 'x')]], 'read-only');
    assert.equal(said.code, 'in-use', JSON.stringify(said)); assert.match(said.message!, /"mini" cannot be written.*write-protected/);
  });

  it('takes both back if the log cannot be written', async () => {
    const old = [text(S), text(E)];
    mkdirSync(path('events.jsonl'));                                                             // a folder in its place: nobody can write a line into that
    await assert.rejects(go([set('title', 'x'), set('volume/music', 0.1)]));
    assert.deepEqual([text(S), text(E)], old); assert.deepEqual(leftovers(), []);
  });
});

describe('store: several writers', () => {
  it('two writers: the second one is refused and nothing is lost', async () => {
    const p = readProject(r.root, 'mini'), base = { script: print(p.script), edit: print(p.edit) };
    await go([set('moves/s01.screen/tall/x', 320)], { who: 'copilot', base });
    await assert.rejects(go([set('moves/s01.screen/tall/x', 700)], { base }), fails('changed', /edit\.json/, /Bildschirm: x 540 to 320/));
    assert.equal(move('s01.screen').tall.x, 320); assert.equal(readEvents(r.root, 'mini').length, 1);
    await assert.rejects(go([{ do: 'remove', at: 'moves/s01.gone' }], { base }), fails('changed'), 'the reason comes before its consequences');
    await go([set('title', 'Neu')], { base });                                                   // script.json is still the one this change was made on
    const { prints } = await go([set('volume/music', 0.3)], { base: { edit: print(edit()) } });
    await go([set('volume/music', 0.4)], { base: prints });
    assert.equal(edit().volume.music, 0.4);
  });

  it('the refusal names a change of this file, not whatever happened last', async () => {
    const p = readProject(r.root, 'mini'), base = { script: print(p.script), edit: print(p.edit) }, late = (say: RegExp) => assert.rejects(go([set('volume/music', 0.1)], { base }), fails('changed', say));
    await addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'Please make the end calmer.' }); change<Edit>(path(E), e => { e.volume.voice = 0.9; });
    appendFileSync(path('events.jsonl'), '{"n":7,"text":"a line that somebody has written by hand"}\n'); await late(/^edit\.json has changed in the meantime\. Nothing/);
    await go([set('moves/s01.screen/tall/x', 320)]); await go([set('title', 'Neu')]); await addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'And louder.' });
    await late(/^edit\.json has changed in the meantime \(Bildschirm: x 540 to 320 \(tall\)\)\. Nothing/);
  });

  it('20 changes at once', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => go([{ do: 'add', at: 'effects', item: { id: `s01.n${i}`, kind: 'tick', t: i / 10 } }])));
    assert.equal(edit().effects.length, 24); assert.equal(new Set(edit().effects.map(e => e.id)).size, 24);
    assert.deepEqual(readEvents(r.root, 'mini').map(e => e.n), Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('a slider that is dragged ends where it was let go', async () => {
    const values = Array.from({ length: 20 }, (_, i) => 500 + i * 10);
    await Promise.all(values.map(x => go([set('moves/s01.screen/tall/x', x)])));
    assert.deepEqual(readEvents(r.root, 'mini').map(e => e.to), values, 'in the order in which the changes came in'); assert.equal(move('s01.screen').tall.x, 690);
  });

  it('several programs at once, also while an old lock lies in the way', async () => {
    lockOf(deadPid(), 11_000);
    const said = await Promise.all(['a', 'b', 'c', 'd'].map(k => child(Array.from({ length: 8 }, (_, i) => [{ do: 'add', at: 'effects', item: { id: `s02.${k}${i}`, kind: 'tick', t: 1 } }]))));
    const own = await Promise.all([go([set('volume/music', 0.2)]), addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'seen' })]);
    assert.deepEqual(said.map(s => s.ok), [true, true, true, true]); assert.equal(own[1].text, 'seen');
    assert.equal(edit().effects.length, 4 + 32); assert.deepEqual(readEvents(r.root, 'mini').map(e => e.n), Array.from({ length: 34 }, (_, i) => i + 1));
    assert.deepEqual(leftovers(), []);
  });

  it('never half a file', async () => {
    const old = [text(S), text(E)], { signal } = await child([[set('title', 'x'), set('volume/music', 0.1)]], 'kill');
    assert.equal(signal, 'SIGKILL'); assert.deepEqual([text(S), text(E)], old); assert.equal(text('events.jsonl'), '');
    assert.ok(leftovers().length > 1, 'the lock and what was written so far are still there');
    change<{ at: string }>(path('.lock'), l => { l.at = new Date(Date.now() - 11_000).toISOString(); });
    await go([set('volume/music', 0.2)]);
    assert.equal(edit().volume.music, 0.2); assert.deepEqual(leftovers(), []);
  });

  it('never half a change: what a killed program had begun is finished with the next one', async () => {
    const now = () => [script().title, edit().volume.music], next = async (voice: number) => { lockOf(deadPid(), 11_000); await go([set('volume/voice', voice)]); assert.equal(edit().volume.voice, voice); assert.deepEqual(leftovers(), []); };
    const killed = async (title: string, music: number) => { assert.equal((await child([[set('title', title), set('volume/music', music)]], 'half')).signal, 'SIGKILL'); assert.equal(script().title, title); assert.notEqual(edit().volume.music, music, 'only the first of the two files is new'); };
    await killed('x', 0.1); await next(0.9); assert.deepEqual(now(), ['x', 0.1]);
    await killed('w', 0.3); rmSync(path('.lock')); await go([set('volume/voice', 0.5)]); assert.deepEqual(now(), ['w', 0.3], 'the same if somebody has deleted the lock, as the message about it says'); assert.deepEqual(leftovers(), []);
    await go([set('title', 'x'), set('volume/music', 0.1)]);

    // Somebody has repaired it in the meantime, for example with git, and git writes only what is different.
    const later = new Date(Date.now() + 5000), repair = (f: string, content: string) => { writeFileSync(path(f), content); utimesSync(path(f), later, later); };
    const good = [text(S), text(E)] as const;
    await killed('y', 0.2); repair(S, good[0]); await next(0.8); assert.deepEqual(now(), ['x', 0.1]);
    writeFileSync(path(S), good[0]); await killed('y', 0.2); repair(E, good[1]); await next(0.7); assert.deepEqual(now(), ['y', 0.1]);

    const gone = deadPid(); writeFileSync(path(`.script.json.${gone}-0123abcd.0.tmp`), good[0]); writeFileSync(path(`.edit.json.${gone}-0123abcd.1.tmp`), '{ "vers'); await next(0.6);
    assert.deepEqual(now(), ['y', 0.1], 'killed while it wrote the second one: nothing had begun yet');
  });

  it('leaves alone what somebody is writing right now without having asked for the lock', async () => {
    const real = fs.renameSync; let held = true; fs.renameSync = (a, b) => { if (held && String(b).endsWith('facts.md')) { held = false; throw Object.assign(new Error('held'), { code: 'EBUSY' }); } real(a, b); }; syncBuiltinESMExports();
    try { await Promise.all([replaceFiles([[path('page.json'), '{}'], [path('facts.md'), 'new']]), locked(r.dir, () => {})]); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
    assert.equal(text('facts.md'), 'new');
    const code = `import { replaceFiles } from ${JSON.stringify(new URL('../project/events.ts', import.meta.url).href)}; for (const end = Date.now() + 500; Date.now() < end;) await replaceFiles([[process.argv[1], '{}']]);`;
    const c = execFile(process.execPath, ['--input-type=module', '-e', code, path('page.json')]); let said = '', over = false; c.stderr!.on('data', x => { said += x; }); c.on('close', () => { over = true; });
    while (!over) { await locked(r.dir, () => {}); await sleep(1); }
    assert.deepEqual([said, c.exitCode, leftovers()], ['', 0, []]);
  });

  it('a program that is killed at any moment leaves whole files', async () => {
    for (let round = 0; round < 6; round++) {
      const calls = Array.from({ length: 400 }, (_, i) => [set('volume/music', i % 100 / 100)]), args = [join(import.meta.dirname, 'child-ops.ts'), JSON.stringify({ root: r.root, film: 'mini', calls })];
      await new Promise<void>(done => { const c = execFile(process.execPath, args, () => done()); const start = Date.now(), timer = setInterval(() => { if (text('events.jsonl').split('\n').length > 5 + round * 7 || Date.now() - start > 8000) { clearInterval(timer); c.kill('SIGKILL'); } }, 3 + round); });
      const p = readProject(r.root, 'mini'), events = readEvents(r.root, 'mini');
      assert.deepEqual(problems(p), []); assert.deepEqual(events.map(e => e.n), events.map((_, i) => i + 1));
      if (existsSync(path('.lock'))) lockOf(deadPid(), 11_000);
      await go([set('volume/voice', round / 10)]);
      assert.equal(edit().volume.voice, round / 10); assert.deepEqual(leftovers(), []);
      writeFileSync(path('events.jsonl'), '');
    }
  });
});

describe('store: the lock', () => {
  it('an old lock does not block', async () => {
    const quick = async () => { const t = Date.now(); await go([set('volume/music', Math.round(Math.random() * 1e6) / 1e6)]); assert.deepEqual(leftovers(), []); return Date.now() - t; };
    lockOf(deadPid(), 11_000); assert.ok(await quick() < 1000);
    lockOf(process.pid, 11_000); assert.ok(await quick() < 1000, 'the same number after a restart in a container');
    lockOf(process.ppid, 120_000); assert.ok(await quick() < 1000, 'the number belongs to somebody else by now');
    const empty = (name: string) => { const old = new Date(Date.now() - 11_000); writeFileSync(path(name), ''); utimesSync(path(name), old, old); };
    empty('.lock'); assert.ok(await quick() < 1000, 'killed before the number was in it');
    lockOf(deadPid(), 11_000); empty('.lock.takeover.tmp'); assert.ok(await quick() < 1000, 'killed while it took an old lock away');
    const later = new Date(Date.now() + 3_600_000); lockOf(deadPid(), 11_000); empty('.lock.takeover.tmp'); utimesSync(path('.lock.takeover.tmp'), later, later); assert.ok(await quick() < 1000, 'and then the clock was set back');
    lockOf(deadPid(), 9000); const waited = await quick(); assert.ok(waited > 700 && waited < 2500, `waits until it is 10 s old: ${waited}`);
  });

  it('many programs find an old lock at the same moment, again and again', async () => {
    const said = await Promise.all(Array.from({ length: 5 }, () => new Promise<{ turns: number; together: number; gaveUp: number }>((done, no) => {
      execFile(process.execPath, [join(import.meta.dirname, 'child-lock.ts'), r.dir, '2500'], (e, out) => (e ? no(e) : done(JSON.parse(out))));
    })));
    for (const x of said) assert.deepEqual([x.together, x.gaveUp], [0, 0], JSON.stringify(said));
    await go([set('volume/music', 0.2)]); assert.deepEqual(leftovers(), []);
  });

  it('gives up after three seconds and says why', async () => {
    lockOf(process.ppid, 0); const t = Date.now(), lock = text('.lock');
    await assert.rejects(go([set('title', 'x')]), (e: StudioError) => fails('busy', /mini/)(e) && /again/.test(e.fix!));
    const waited = Date.now() - t; assert.ok(waited >= 2900 && waited < 4500, `${waited}`);
    assert.equal(text('.lock'), lock, 'the lock of the other one stays'); assert.equal(script().title, 'Mini');
  });

  it('tries again while Windows holds a file', async () => {
    let n = 0; const busy = (code: string) => Object.assign(new Error(code), { code });
    assert.equal(await patiently(() => { if (++n < 4) throw busy(['EPERM', 'EACCES', 'EBUSY'][n - 1]!); return 'done'; }), 'done'); assert.equal(n, 4);
    n = 0; await assert.rejects(patiently(() => { n++; throw busy('ENOENT'); }), /ENOENT/); assert.equal(n, 1);
    const t = Date.now(); await assert.rejects(patiently(() => { throw busy('EBUSY'); }), /EBUSY/); assert.ok(Date.now() - t >= 900 && Date.now() - t < 2500);
  });
});

describe('store: the log', () => {
  const note = (n: string) => addEvent(r.root, 'mini', { who: 'assistant', role: 'code', do: 'file', text: n });

  it('numbers every event and hands out the last ones', async () => {
    const first = await note('scenes/s01.js changed "ä"\nand more');
    assert.equal(first.n, 1); assert.ok(Date.parse(first.at) > 0);
    await Promise.all([note('b'), note('c'), note('d')]);
    assert.deepEqual(readEvents(r.root, 'mini', 2).map(e => e.n), [3, 4]); assert.equal(readEvents(r.root, 'mini', 99).length, 4); assert.deepEqual(readEvents(r.root, 'mini', 0), []);
    assert.deepEqual(readEvents(r.root, 'mini')[0], first);
  });

  it('gives no number twice, also after git has put two logs together', async () => {
    const line = (n: number) => JSON.stringify({ n, at: '2026-01-01T00:00:00.000Z', who: 'you', role: 'review', do: 'note', text: `Note ${n}` });
    writeFileSync(path('events.jsonl'), `${[1, 2, 3, 4, 2, 3].map(line).join('\n')}\n`);
    assert.equal((await addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'new' })).n, 5);
    assert.deepEqual((await go([set('volume/music', 0.2), set('volume/voice', 0.9)])).events.map(e => e.n), [6, 7]);
  });

  it('survives half a line and other nonsense', async () => {
    await note('a'); appendFileSync(path('events.jsonl'), '\n<<<<<<< HEAD\n{"n":"x"}\n[1]\nnull\n{"n":2,"at":"2026-01-01T00:00:00.000Z","who":"you","role":"mot');
    assert.equal((await note('b')).n, 2);
    assert.deepEqual(readEvents(r.root, 'mini').map(e => e.text), ['a', 'b']); assert.deepEqual(readEvents(r.root, 'mini', 1).map(e => e.text), ['b']);
  });
});

it('store: reads a log that an editor on Windows has saved', async () => {
  const note = (text: string) => addEvent(r.root, 'mini', { who: 'you', role: 'review', do: 'note', text });
  await note('a'); await note('b'); writeFileSync(path('events.jsonl'), `\uFEFF${text('events.jsonl').replaceAll('\n', '\r\n')}`);
  assert.equal((await note('c')).n, 3); assert.deepEqual(readEvents(r.root, 'mini').map(e => e.text), ['a', 'b', 'c']);
});

it('store: an item of the engine types can be added as it is', async () => {
  const item: Move = { ...move('s01.screen'), id: 's02.copy' };
  await go([{ do: 'add', at: 'moves', item }]); item.tall.x = -1;
  assert.equal(move('s02.copy').tall.x, 540); assert.equal(readFileSync(path(E), 'utf8').match(/s02\.copy/g)!.length, 1);
});

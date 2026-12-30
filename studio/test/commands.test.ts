// One list of commands for the command line, the tools of the assistants and the studio page.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs, { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseArgs } from '../cli/args.ts';
import { nextText, without } from '../commands/answer.ts';
import { checkRows } from '../commands/checks.ts';
import { fieldsOf } from '../commands/fields.ts';
import { commandText, listText, startText } from '../commands/help.ts';
import { COMMANDS, refusal, runCommand } from '../commands/index.ts';
import { unusedPhotos } from '../commands/show.ts';
import type { Ctx, Result } from '../commands/types.ts';
import { whoFromClient, whoFromEnv } from '../commands/who.ts';
import type { Edit, Script } from '../engine/types.ts';
import { addEvent, readEvents, type StudioEvent } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { toText } from '../project/json.ts';
import { newFilm } from '../project/new.ts';
import { addNote, openNotes } from '../project/notes.ts';
import { nextStep } from '../project/order.ts';
import { sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { LIMIT } from '../render/sheet.ts';
import type { ShotList } from '../render/shoot.ts';
import { readAnswer } from '../review/pack.ts';
import { roundOf } from '../review/rounds.ts';
import { startStudio } from '../server/app.ts';
import { realRoot } from '../server/hold.ts';
import { findTool } from '../setup/tools.ts';
import { isHere, VOICE_LIST } from '../voice/voices.ts';
import { change, makeRoot, readFile, screen, writeVoice, type TestRoot } from './helpers.ts';

const STUDIO = resolve(import.meta.dirname, '..'), REPO = resolve(STUDIO, '..');
/** Without the marks an assistant leaves in the environment, because one of them may be running this test. */
const PERSON = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|COPILOT|AI_AGENT|STUDIO_DEBUG)/.test(k)));

interface Said { code: number; out: string; err: string }
/** The real command line, started in the folder of the repository. */
const cli = (root: string, args: string[], o: { env?: Record<string, string>; input?: string } = {}): Promise<Said> => new Promise((ok, bad) => {
  const child = spawn(process.execPath, [join(STUDIO, 'cli', 'studio.mjs'), ...args], { cwd: root, env: { ...PERSON, ...o.env } });
  let out = '', err = '';
  child.stdout.setEncoding('utf8').on('data', (s: string) => { out += s; }); child.stderr.setEncoding('utf8').on('data', (s: string) => { err += s; });
  child.on('error', bad); child.on('close', code => ok({ code: code ?? -1, out, err }));
  child.stdin.on('error', () => {}).end(o.input ?? '');
});
const ctx = (root: string, who: Ctx['who'] = 'claude-code', said: string[] = []): Ctx => ({ root, who, say: line => { said.push(line); } });
const command = (name: string) => COMMANDS.find(c => c.name === name)!;
const scriptOf = (t: TestRoot) => JSON.parse(readFile(join(t.dir, 'script.json'))) as Script;
const editOf = (t: TestRoot) => JSON.parse(readFile(join(t.dir, 'edit.json'))) as Edit;
const STACK = /^\s+at .+[:(]\d+/m;
/** Width and height of a PNG or a JPEG. */
function sizeOf(file: string): [number, number] {
  const b = readFileSync(file);
  if (b[0] === 137) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; ;) { const mark = b[i + 1]!; if (mark >= 0xc0 && mark <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
}

describe('commands: the list', () => {
  it('every command explains itself', () => {
    const names = COMMANDS.map(c => c.name);
    assert.equal(new Set(names).size, names.length);
    for (const name of ['show', 'new', 'op', 'note', 'voice', 'sound', 'look', 'stills', 'shoot', 'check', 'export', 'review', 'site', 'part', 'doctor', 'open', 'phone', 'setup', 'mcp', 'help']) assert.ok(names.includes(name), `${name} is missing`);
    for (const name of ['open', 'phone', 'setup', 'mcp', 'help']) assert.equal(command(name).tool, false, `${name} is only for the command line`);
    for (const c of COMMANDS) {
      assert.match(c.name, /^[a-z][a-z0-9_-]{0,56}$/);
      assert.ok(c.title && !c.title.endsWith('.'), `${c.name}: title`);
      assert.ok(c.about.length > 40 && c.about.length <= 1000, `${c.name}: "about" has ${c.about.length} characters`);
      const fields = fieldsOf(c);
      for (const f of fields) assert.ok(f.about.length > 10, `${c.name}/${f.name} has no description`);
      for (const a of c.args) assert.ok(fields.some(f => f.name === a), `${c.name}: ${a} is no input`);
    }
  });

  it('nobody can approve', () => {
    const word = /approv|revoke|release|sign(ed|ing)?$|unlock|^pin$|^key$/i;
    for (const c of COMMANDS) for (const name of [c.name, c.title, ...fieldsOf(c).map(f => f.name), ...fieldsOf(c).flatMap(f => f.possible)]) assert.doesNotMatch(name, c.name === 'show' && name === 'approvals' ? /^$/ : word, `${c.name}: ${name}`);
    const files = readdirSync(STUDIO, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !/^(test|node_modules)\b/.test(f));
    // Signing is for the server alone, because only there a person types the PIN.
    const signs = files.filter(f => {
      const code = readFileSync(join(STUDIO, f), 'utf8'), named = [...code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"][^'"]*\/approve\.ts['"]/g)].some(m => /\b(approve|revoke|createKey)\b/.test(m[1]!));
      return named || (/approve\.ts/.test(code) && !/^ui\b/.test(f) && /[{,]\s*(approve|revoke|createKey)\s*[,}:]|\b(approve|revoke|createKey)\s*\(/.test(code));
    });
    assert.deepEqual(signs.filter(f => !/^server[\\/]/.test(f) && f !== join('project', 'approve.ts')), []);
  });

  it('who made it comes from the environment or from the name of the client', () => {
    const table: [Record<string, string>, string][] = [
      [{}, 'you'], [{ CLAUDECODE: '1' }, 'you'], [{ CLAUDE_CODE_CHILD_SESSION: '1' }, 'claude-code'], [{ AI_AGENT: 'claude-code_2-1-0_agent' }, 'claude-code'],
      [{ COPILOT_CLI: '1' }, 'copilot'], [{ COPILOT_AGENT_SESSION_ID: 'x' }, 'copilot'], [{ AI_AGENT: 'github_copilot_vscode_agent' }, 'copilot'],
      [{ CLAUDE_CODE_CHILD_SESSION: '1', AI_AGENT: 'github_copilot_vscode_agent' }, 'copilot'], [{ AI_AGENT: 'something-else' }, 'assistant'],
    ];
    for (const [env, who] of table) assert.equal(whoFromEnv(env), who, JSON.stringify(env));
    for (const [name, who] of [['claude-code', 'claude-code'], ['copilot-cli', 'copilot'], ['vscode', 'copilot'], ['vscode-agent-host', 'copilot'], ['Visual Studio Code', 'copilot'], ['github-copilot', 'copilot'], ['inspector', 'assistant'], [undefined, 'assistant']] as const) assert.equal(whoFromClient(name), who, String(name));
  });
});

describe('commands: words become inputs', () => {
  let t: TestRoot;
  before(async () => {
    t = await makeRoot();
    writeFileSync(join(t.root, 'neu.json'), '\uFEFF[{ "id": "tür", "role": "label", "fact": "none", "text": { "de": "Größe", "en": "Size" } }]');
    writeFileSync(join(t.root, 'änderungen.json'), JSON.stringify({ why: 'weil es ruhiger wird', ops: [{ do: 'remove', at: 'effects/s01.pop' }] }));
    writeFileSync(join(t.root, 'eine.json'), '{ "do": "remove", "at": "effects/s01.pop" }'); writeFileSync(join(t.root, 'fremd.json'), '{ "moves": [] }'); writeFileSync(join(t.root, 'kaputt.json'), '{ "x": 1,\n  y: 2 }');
    writeFileSync(join(t.root, 'antwort.txt'), '1.5 | s01 | Der Rand ist abgeschnitten | sure | must | 40 px nach links\n');
  });
  after(() => t.done());
  const parsed = async (line: string[]) => parseArgs(command(line[0]!), line.slice(1), t.root);

  it('the same input no matter how it was typed', async () => {
    const table: [string[], unknown][] = [
      [['show'], {}], [['show', 'mini'], { film: 'mini' }], [['show', 'mini', 'moves'], { film: 'mini', part: 'moves' }], [['show', '--part', 'moves', 'mini'], { film: 'mini', part: 'moves' }],
      [['look', 'mini', '--at', '1.5,3'], { film: 'mini', at: [1.5, 3] }], [['look', 'mini', '--at', '1.5 3'], { film: 'mini', at: [1.5, 3] }], [['look', 'mini', '--at', '1.5', '3'], { film: 'mini', at: [1.5, 3] }],
      [['look', '--at', '1.5', '3', 'mini'], { film: 'mini', at: [1.5, 3] }], [['look', 'mini', '--at=1.5,3', '--sheet', '--format', 'wide'], { film: 'mini', at: [1.5, 3], sheet: true, format: 'wide' }],
      [['look', 'mini', '--zoom', '100,300,800,400'], { film: 'mini', zoom: [100, 300, 800, 400] }], [['look', 'mini', '--zoom', '100', '300', '800', '400'], { film: 'mini', zoom: [100, 300, 800, 400] }],
      [['new', 'neu', '--title', 'Grüße aus "Köln"', '--lang', 'de,en', '--from', 'empty'], { film: 'neu', title: 'Grüße aus "Köln"', lang: ['de', 'en'], from: 'empty' }],
      [['new', 'neu', '--lang', 'de', 'en', '--title', '2026'], { film: 'neu', title: '2026', lang: ['de', 'en'] }],
      [['voice', '--line', 'l1,l3', 'mini'], { film: 'mini', line: ['l1', 'l3'] }], [['voice', '--line', 'l1', 'l3', 'mini'], { film: 'mini', line: ['l1', 'l3'] }], [['voice', 'mini', '--line', 'l1', 'l3', '--again'], { film: 'mini', line: ['l1', 'l3'], again: true }],
      [['shoot', 'mini', 'mails', 'contracts'], { film: 'mini', ids: ['mails', 'contracts'] }], [['shoot', 'mini', 'mails,contracts'], { film: 'mini', ids: ['mails', 'contracts'] }],
      [['note', 'mini', '3', 'Der Preis kommt jetzt später.'], { film: 'mini', done: 3, text: 'Der Preis kommt jetzt später.' }], [['note', 'mini', '3', 'Der', 'Preis', 'kommt', 'später'], { film: 'mini', done: 3, text: 'Der Preis kommt später' }],
      [['site', 'mini'], { film: 'mini' }], [['site', 'mini', 'build', '--ahead'], { film: 'mini', do: 'build', ahead: true }], [['site', 'mini', 'look', '--at', 'kontakt,ablauf@0.5', '--size', 'phone'], { film: 'mini', do: 'look', at: ['kontakt', 'ablauf@0.5'], size: 'phone' }],
      [['site', 'mini', 'look', '--at', 'kontakt', 'ablauf@0.5'], { film: 'mini', do: 'look', at: ['kontakt', 'ablauf@0.5'] }], [['part', 'mini', 'https://21st.dev/@wer/components/was', '--code', 'teil.tsx'], { film: 'mini', address: 'https://21st.dev/@wer/components/was', code: 'teil.tsx' }],
      [['review', 'mini', '--format', 'tall', '--answer', '@antwort.txt'], { film: 'mini', format: 'tall', answer: '1.5 | s01 | Der Rand ist abgeschnitten | sure | must | 40 px nach links\n' }],
      // The help shows lists as the tools take them. Shells take the quotes out and split them.
      [['look', 'mini', '--at', '[1.5, 3]'], { film: 'mini', at: [1.5, 3] }], [['look', 'mini', '--at', '[1.5,', '3]'], { film: 'mini', at: [1.5, 3] }], [['voice', 'mini', '--line', '["l1", "l3"]'], { film: 'mini', line: ['l1', 'l3'] }], [['voice', 'mini', '--line', '[l1,', 'l3]'], { film: 'mini', line: ['l1', 'l3'] }], [['new', 'neu', '--lang', "['de',", "'en']"], { film: 'neu', lang: ['de', 'en'] }],
      // A text may begin with a hyphen, and one hyphen is enough for an option.
      [['note', 'mini', '3', '-fertig-'], { film: 'mini', done: 3, text: '-fertig-' }], [['new', 'neu', '--title', '-Neu-'], { film: 'neu', title: '-Neu-' }], [['new', 'neu', '--title', '--Neu--', '--from', 'empty'], { film: 'neu', title: '--Neu--', from: 'empty' }], [['look', 'mini', '-format', 'wide'], { film: 'mini', format: 'wide' }],
    ];
    for (const [line, input] of table) assert.deepEqual(await parsed(line), input, line.join(' '));
  });

  it('a change is one line, and its value is what the place needs', async () => {
    const op = (...words: string[]) => parsed(['op', 'mini', ...words]), set = (at: string, to: unknown) => ({ film: 'mini', ops: [{ do: 'set', at, to }] });
    const table: [string[], unknown][] = [
      [['set', 'moves/s01.screen/tall/x', '-12.5'], set('moves/s01.screen/tall/x', -12.5)], [['set', 'moves/s01.place/off', '-0.2'], set('moves/s01.place/off', -0.2)],
      [['set', 'moves/s01.screen/tall', '{"x":1,"y":2,"s":1,"r":0,"o":1}'], set('moves/s01.screen/tall', { x: 1, y: 2, s: 1, r: 0, o: 1 })],
      [['set', 'texts/place/text/de', 'Alles an einem Platz.'], set('texts/place/text/de', 'Alles an einem Platz.')], [['set', 'texts/place/text/de', 'Alles', 'an', 'einem', 'Platz.'], set('texts/place/text/de', 'Alles an einem Platz.')],
      [['set', 'texts/place/text/de', '2026'], set('texts/place/text/de', '2026')], [['set', 'texts/place/text/de', '- Größe -'], set('texts/place/text/de', '- Größe -')], [['set', 'texts/place/text/de', '"In Anführungszeichen"'], set('texts/place/text/de', 'In Anführungszeichen')],
      [['set', 'texts/place/text/de', 'Zwei\\nZeilen'], set('texts/place/text/de', 'Zwei\nZeilen')], [['set', 'moves/s01.screen/cue', 'place'], set('moves/s01.screen/cue', 'place')], [['set', 'lines/l1/say/de', 'Alles'], set('lines/l1/say/de', 'Alles')],
      [['set', 'moves/s01.screen/until', 'null'], set('moves/s01.screen/until', null)], [['set', 'colors/paper', 'primary'], set('colors/paper', 'primary')], [['set', 'volume/music', '0.4'], set('volume/music', 0.4)],
      [['set', 'texts', '@neu.json'], set('texts', [{ id: 'tür', role: 'label', fact: 'none', text: { de: 'Größe', en: 'Size' } }])],
      [['add', 'cues', '{"id":"x","at":{"de":"l1","en":"l1"}}', '--before', 'ask'], { film: 'mini', ops: [{ do: 'add', at: 'cues', item: { id: 'x', at: { de: 'l1', en: 'l1' } }, before: 'ask' }] }],
      [['remove', 'effects/s01.pop', '--why', 'zu viel auf einmal'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }], why: 'zu viel auf einmal' }],
      [['--file', 'änderungen.json'], { film: 'mini', why: 'weil es ruhiger wird', ops: [{ do: 'remove', at: 'effects/s01.pop' }] }],
      [['[{"do":"remove","at":"effects/s01.pop"}]', '--why', 'x'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }], why: 'x' }],
      // One change needs no list around it.
      [['{"do":"remove","at":"effects/s01.pop"}'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }] }], [['--file', 'eine.json'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }] }], [['@eine.json'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }] }],
      [['set', 'moves/s01.place/off', '-.1'], set('moves/s01.place/off', -0.1)], [['set', 'volume/music', '.5'], set('volume/music', 0.5)], [['set', '/volume/music/', '0.4'], set('volume/music', 0.4)],
      [['set', 'music/sections/s01/layers', 'pad,kick'], set('music/sections/s01/layers', ['pad', 'kick'])], [['set', 'music/sections/s01/layers', '["pad","kick"]'], set('music/sections/s01/layers', ['pad', 'kick'])], [['set', 'music/sections/s01/layers', '[pad,kick]'], set('music/sections/s01/layers', ['pad', 'kick'])], [['set', 'languages', 'de', 'en'], set('languages', ['de', 'en'])],
      [['set', 'texts/place/text/de', '-Neu-'], set('texts/place/text/de', '-Neu-')], [['set', 'texts/place/text/de', '--Neu--'], set('texts/place/text/de', '--Neu--')], [['remove', 'effects/s01.pop', '--why', '-ruhiger-'], { film: 'mini', ops: [{ do: 'remove', at: 'effects/s01.pop' }], why: '-ruhiger-' }],
      // A folder is no file, and many names begin with @.
      [['set', 'texts/place/text/de', '@projects'], set('texts/place/text/de', '@projects')], [['set', 'texts/place/text/de', '@'], set('texts/place/text/de', '@')], [['set', 'texts/place/text/de', '{"de":"x"}'], set('texts/place/text/de', '{"de":"x"}')],
    ];
    for (const [line, input] of table) assert.deepEqual(await op(...line), input, line.join(' '));
  });

  it('a mistake is named, and not the one after it', async () => {
    const wrong = async (words: string[], ...wanted: RegExp[]) => {
      let r: Result; try { r = await runCommand('op', await parsed(['op', 'mini', ...words]), ctx(t.root)); } catch (e) { r = refusal(e, { command: 'op', film: 'mini', root: t.root, who: 'claude-code' }); }
      assert.equal(r.ok, false, words.join(' ')); for (const w of [...wanted, /\nFix: \S/]) assert.match(r.text, w, words.join(' ')); assert.doesNotMatch(r.text, STACK); return r.text;
    };
    // A text at a wrong path is no broken JSON.
    for (const [words, wanted] of [
      [['set', 'texts/place/text', 'Unser Preis.'], /texts\/place\/text: .*With its language it fits: texts\/place\/text\/de/], [['set', 'texts.place.text.de', 'Unser Preis.'], /written with "\/", for example moves/], [['set', 'texts/plce/text/de', 'Unser Preis.'], /there is no "plce" here.* Did you mean "place"\?/], [['add', 'line', '{"id":"l9"}'], /there is no "line" here.* Did you mean "lines"\?/], [['set', 'moves/s01.scren/tall/x', '3'], /there is no "s01\.scren" here.* Did you mean "s01\.screen"\?/], [['[{do:set}]'], /^The list of changes is not correct JSON: \[\{do:set\}\]/], [['set', 'texts/plce/text', 'Unser Preis.'], /there is no "plce" here\.(?!.*language)/],
      [['set', 'moves/s01.screen/tall/x', 'links'], /"links" is no number/], [['set', 'volume/music', '0,5'], /"0,5" needs a point instead of the comma\.\nFix: Write 0\.5$/], [['set', 'moves/s01.screen/tall', '{x:1}'], /not correct JSON: \{x:1\}[^]*"@value\.json"/],
    ] as [string[], RegExp][]) { const text = await wrong(words, wanted); if (!/JSON/.test(wanted.source)) assert.doesNotMatch(text, /JSON/, words.join(' ')); }
    await wrong(['--file', 'projects'], /There is no file "projects"[^@]*$/); await wrong(['set', 'moves/s01.screen/tall', '@kaputt.json'], /kaputt\.json/); await wrong(['add', 'texts', '@kaputt.json'], /kaputt\.json/); await wrong(['--file', 'nix.json'], /There is no file "nix\.json"/); await wrong(['add', 'texts', '@nix'], /There is no file "nix"/);
    await wrong(['--file', 'fremd.json'], /fremd\.json: .*list of changes/); await wrong(['5'], /set, add or remove/);
  });

  it('only files inside of the repository are read, and no hidden ones', async () => {
    const secret = 'geheim-4711', out = join(dirname(t.root), 'privat.txt'), link = (to: string, name: string) => { try { symlinkSync(to, join(t.root, name)); return [name]; } catch { return []; /* Windows allows links only to administrators */ } };
    mkdirSync(join(t.root, '.studio')); for (const f of [out, join(t.root, '.env'), join(t.root, '.studio', 'privat.txt')]) writeFileSync(f, secret);
    const names = [out, '../privat.txt', 'projects/../../privat.txt', '.env', '.studio/privat.txt', 'projects/../.env', ...link(out, 'weg.txt'), ...link(join(t.root, '.env'), 'versteckt.txt')], before = readFile(join(t.dir, 'script.json')), log = readEvents(t.root, 'mini').length;
    if (process.platform !== 'win32') assert.equal(names.length, 8);
    const ways: ((name: string) => string[])[] = [n => ['op', 'mini', 'set', 'texts/place/text/de', `@${n}`], n => ['op', 'mini', '--file', n], n => ['op', 'mini', 'add', 'texts', `@${n}`], n => ['op', 'mini', `@${n}`], n => ['note', 'mini', '1', `@${n}`], n => ['review', 'mini', '--answer', `@${n}`]];
    for (const name of names) for (const way of ways) {
      const words = way(name); let said = ''; try { await parsed(words); } catch (e) { said = refusal(e, { command: words[0]!, film: 'mini', root: t.root, who: 'claude-code' }).text; }
      assert.match(said, /" is not read: .*inside of this repository.*\nFix: .*projects\/<film>\/out\/.*git/s, words.join(' ')); assert.ok(said.includes(`"${name}"`), said); assert.doesNotMatch(said, /geheim/);
    }
    const r = await cli(t.root, ['op', 'mini', 'set', 'texts/place/text/de', `@${out}`]); assert.equal(r.code, 1, r.out); assert.doesNotMatch(r.out + r.err, /geheim/);
    assert.equal(readFile(join(t.dir, 'script.json')), before); assert.equal(readEvents(t.root, 'mini').length, log);
    // The place that the answer names.
    mkdirSync(join(t.dir, 'out'), { recursive: true }); writeFileSync(join(t.dir, 'out', 'text.txt'), 'Aus einer Datei.\n');
    assert.deepEqual(await parsed(['op', 'mini', 'set', 'texts/place/text/de', '@projects/mini/out/text.txt']), { film: 'mini', ops: [{ do: 'set', at: 'texts/place/text/de', to: 'Aus einer Datei.' }] });
  });

  it('does not even look at a place outside: on Windows that would send the login to a foreign computer', async () => {
    const real = { existsSync: fs.existsSync, statSync: fs.statSync, lstatSync: fs.lstatSync, openSync: fs.openSync, readFileSync: fs.readFileSync, realpathSync: fs.realpathSync }, seen: string[] = [];
    for (const [name, f] of Object.entries(real)) Object.assign(fs, { [name]: Object.assign((file: string, ...o: unknown[]) => { seen.push(String(file)); return (f as (...x: unknown[]) => unknown)(file, ...o); }, f) }); syncBuiltinESMExports();
    try { for (const name of ['//server/share/a.txt', '\\\\server\\share\\a.txt', join(dirname(t.root), 'privat.txt')]) for (const way of [`@${name}`, '--file']) await assert.rejects(parsed(way === '--file' ? ['op', 'mini', way, name] : ['op', 'mini', 'add', 'texts', way])); } finally { Object.assign(fs, real); syncBuiltinESMExports(); }
    assert.deepEqual(seen.filter(f => !resolve(f).startsWith(t.root)), []);
  });

  it('a text that begins with @ stays a text', async () => {
    const text = async (...words: string[]) => (await parsed(words) as { text: string }).text, to = async (value: string) => (await parsed(['op', 'mini', 'set', 'texts/place/text/de', value]) as { ops: { to: string }[] }).ops[0]!.to;
    for (const value of ['@muster', '@muster.de', '@eva hat recht', '@']) assert.equal(await to(value), value);
    assert.equal(await text('note', 'mini', '3', '@eva hat recht'), '@eva hat recht');
    // Everywhere else such a name is one of a file, and the answer says how to write the text.
    for (const words of [['note', 'mini', '3', '@muster.de'], ['op', 'mini', 'set', 'volume/music', '@muster.de'], ['op', 'mini', 'add', 'texts', '@muster.de']]) await assert.rejects(parsed(words), (e: { message: string; fix: string }) => /^There is no file "muster\.de"\.$/.test(e.message) && e.fix.includes(`'"@muster.de"'`));
    assert.equal(await text('note', 'mini', '3', '"@muster.de"'), '@muster.de'); assert.equal(await to('"@muster.de"'), '@muster.de'); assert.equal(await to('"@neu.json"'), '@neu.json');
    await assert.rejects(parsed(['op', 'mini', '--file', 'nix.json']), (e: { fix: string }) => /for example --file changes\.json$/.test(e.fix));
  });

  it('changes can also come through a pipe', async () => {
    const r = await cli(t.root, ['op', 'mini', '--file', '-', '--why', 'ruhiger'], { input: '[{ "do": "set", "at": "moves/s01.screen/name", "to": "Fenster Übersicht" }]' });
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(editOf(t).moves.find(m => m.id === 's01.screen')!.name, 'Fenster Übersicht');
    assert.match(readEvents(t.root, 'mini').at(-1)!.text, /ruhiger/);
  });

  const terminal = process.platform === 'linux' && existsSync('/usr/bin/script');
  it('nobody waits for a pipe that is not there', { skip: !terminal && 'needs the program "script", which plays a terminal', timeout: 60_000 }, () => {
    const out = execFileSync('/usr/bin/script', ['-qec', `"${process.execPath}" "${join(STUDIO, 'cli', 'studio.mjs')}" op mini set texts/place/text/de -; echo "code $?"`, '/dev/null'], { cwd: t.root, env: PERSON, encoding: 'utf8', timeout: 50_000, stdio: ['pipe', 'pipe', 'ignore'], input: undefined });
    assert.match(out, /"-" means that the text comes from another program/); assert.match(out, /\nFix: /); assert.match(out, /code 1/);
  });

  it('a wrong option names the right one', async () => {
    const table: [string[], ...RegExp[]][] = [
      [['look', 'mini', '--formt', 'wide'], /Did you mean --format\?/, /npx studio help look/], [['look'], /Which film\?/, /mini "Mini"/, /npx studio look mini/],
      [['constructor', 'mini'], /^There is no command "constructor"\.\nFix: npx studio help$/m], [['lok', 'mini'], /Did you mean "look"\?/], [['render', 'mini'], /Did you mean "export"\?/], [['look', 'mini', 'wide'], /Did you mean --format wide\?/], [['look', 'mini', '--format', 'wid'], /tall or wide/, /Did you mean "wide"\?/],
      [['look', 'mini', '--format'], /--format needs a value/], [['look', 'mini', '--at', 'eins'], /"at" is a list of numbers, not "eins"/], [['look', 'mini', '--zoom', '1,2,3'], /"zoom" needs exactly 4/],
      [['op', 'mini', 'chnage', 'texts/place'], /set, add or remove/], [['op', 'mini'], /what should change/i, /npx studio help op/], [['op', 'mini', 'set', 'moves/s01.screen/t', '{x:1}'], /moves\/s01\.screen\/t/, /--file/],
      [['show', 'mini', '--who', 'you'], /There is no option --who/], [['note', 'mini', '--foo'], /There is no option --foo for "note"\. It has none\.\n/], [['doctor', '--foo'], /for "doctor"\. It has none\.\n/], [['open', '--foo'], /Possible are --port, --stay\.\n/],
      [['voice', 'mini', '--lang', 'fr'], /no language "fr"/, /without --lang it records every language/], [['sound', 'mini', '--lang', 'fr'], /no language "fr"/, /without --lang it is the main language/], [['note', 'mini', 'drei', 'x'], /"done" is a number, not "drei"/], [['shoot', 'mini', '--ids'], /--ids needs a value/], [['look', 'mini', '--format', '--sheet'], /--format needs a value/], [['look', 'mini', '-fromat', 'wide'], /one word too many\. Did you mean --format\?/], [['lok', 'mini'], /\nFix: npx studio help look$/], [['look', 'mini', '--cuts', '--at', '2'], /"cuts" and "at"/],
      [['new'], /What should the new film be called\?/, /\nFix: npx studio new my-film --title "My film"$/], [['site', 'mini', 'biuld'], /new, build, look or check/, /Did you mean "build"\?/], [['page', 'mini'], /Did you mean "site"\?/], [['component', 'mini'], /Did you mean "part"\?/],
    ];
    const none = await cli(t.root, ['approve', 'mini']);
    assert.equal(none.code, 1); assert.match(none.out, /Only a person can approve/); assert.doesNotMatch(none.out, /Did you mean/);
    for (const [line, ...wanted] of table) {
      let r: Result; try { r = await runCommand(line[0]!, await parsed0(line), ctx(t.root)); } catch (e) { r = refusal(e, { command: line[0]!, root: t.root, who: 'you' }); }
      assert.equal(r.ok, false, line.join(' '));
      for (const w of [...wanted, /\nFix: \S/]) assert.match(r.text, w, line.join(' '));
      assert.doesNotMatch(r.text, STACK);
    }
    const typed = await cli(t.root, ['look', 'mini', '--formt', 'wide']);
    assert.equal(typed.code, 1); assert.match(typed.out, /Did you mean --format\?/); assert.doesNotMatch(typed.out + typed.err, STACK);
  });
  const parsed0 = async (line: string[]) => { const c = command(line[0]!); return c ? parseArgs(c, line.slice(1), t.root) : {}; };

  it('values that come from an assistant in another form are understood as well', async () => {
    const r = await runCommand('op', { film: 'mini', ops: '[{"do":"set","at":"volume/music","to":0.31}]', why: 'als Text geschickt' }, ctx(t.root));
    assert.ok(r.ok, r.text); assert.equal(editOf(t).volume.music, 0.31);
    const one = await runCommand('op', { film: 'mini', ops: { do: 'set', at: 'volume/music', to: 0.32 } }, ctx(t.root)); assert.ok(one.ok, one.text); assert.equal(editOf(t).volume.music, 0.32);
    const note = { id: 'neu', role: 'label', fact: 'none', text: { de: 'Neu', en: 'New' } }, path = await runCommand('op', { film: 'mini', ops: [{ do: 'add', at: 'texts/neu', item: note, before: 'ask' }] }, ctx(t.root));
    assert.ok(path.ok, path.text); assert.ok(readEvents(t.root, 'mini').at(-1)!.do === 'add texts/neu');
    for (const [name, input, wanted] of [
      ['look', { formt: 'wide' }, /"formt" is no input of "look"\. Did you mean "format"\?[^]*Fix: npx studio help look/], ['op', { ops: '[{"do":"set","at":' }, /ops is not valid JSON[^]*Fix: npx studio help op/],
      ['op', { ops: [{ do: 'set', path: 'volume/music', value: 0.4 }] }, /Change 1 has "path", which means nothing here\. A change has "do" and "at"/], ['op', { ops: [{ do: 'set', at: 'moves.s01.screen.tall.x', to: 1 }] }, /written with "\/", for example moves\/s01\.screen\/tall\/x/],
      ['voice', { line: ['l9'], ahead: true }, /no line "l9"[^]*Fix: npx studio show mini shows the lines/], ['op', { ops: [{ do: 'add', at: 'texts', item: 'neu' }] }, /"item" in change 1 is the whole new entry with its "id", not "neu"/], ['op', { ops: [{ op: 'set', path: 'title', value: 'x' }] }, /^"do" in change 1 is missing: set, add or remove\.\n/], ['op', { ops: [{ do: 'set', at: 'title' }] }, /^"to" in change 1 is missing: the new value\.\n/],
      ['op', { ops: [{ do: 'set', at: 'volume/music', to: 0.3 }, null] }, /^Change 2 is null\. A change looks like \{"do":"set",.*\}\.\n/], ['op', { ops: ['set volume/music 0.4'] }, /^Change 1 is "set volume\/music 0\.4"\. A change looks like/], ['op', { ops: [{ do: 'set', at: 'constructor', to: 1 }] }, /there is no "constructor" here\.[^]*Fix: npx studio show mini shows all names/], ['op', {}, /^"ops" is missing\. .{1,200}\nFix: npx studio help op$/],
      ['op', { ops: [{ do: 'set', at: 'volume/music', to: '0,5' }] }, /needs a point instead of the comma/],
    ] as [string, object, RegExp][]) { const wrong = await runCommand(name, { film: 'mini', ...input }, ctx(t.root)); assert.equal(wrong.ok, false); assert.match(wrong.text, wanted); }
    // Some write every value as text, and some begin a path with "/".
    for (const [at, to, value] of [['/volume/music', '0.33', 0.33], ['volume/music/', '.34', 0.34]] as const) { const r = await runCommand('op', { film: 'mini', ops: [{ do: 'set', at, to }] }, ctx(t.root)); assert.ok(r.ok, r.text); assert.equal(editOf(t).volume.music, value); }
    const nothing = await runCommand('doctor', { x: 1 }, ctx(t.root)); assert.match(nothing.text, /^"x" is no input of "doctor"\. It takes none\.\n/);
  });

  it('a film may be named by its folder, and a suggested name is one that works', async () => {
    for (const film of ['projects/mini', './projects/mini/', 'projects\\mini']) { const r = await runCommand('show', { film }, ctx(t.root)); assert.ok(r.ok, r.text); assert.doesNotMatch(r.text, /npx studio \w+ \S*projects/); }
    const fix = async (name: string, film: string) => { const r = await runCommand(name, { film }, ctx(t.root)); assert.equal(r.ok, false, film); return (r.data as { fix: string }).fix; };
    assert.equal(await fix('look', join(t.root, 'projects', 'mini')), 'npx studio look mini'); assert.equal(await fix('look', 'Mini'), 'npx studio look mini');
    assert.equal(await fix('new', 'Meine Müller Straße'), 'npx studio new meine-mueller-strasse --title "Meine Müller Straße"'); assert.match(await fix('new', 'Mini'), /^npx studio show mini shows the film that has this name already/);
    // A shell would do something else with these.
    for (const name of ['$(whoami)', 'a"b', '`x`', '../x', '%PATH%']) assert.match(await fix('new', name), /^npx studio new [a-z0-9-]+$/, name);
    const long = await runCommand('new', { film: 'x'.repeat(300) }, ctx(t.root)); assert.equal(long.ok, false); assert.match(long.text, /^"film" can have at most 60 letters, not 300\.\nFix: /); assert.ok(!existsSync(join(t.root, 'projects', 'x'.repeat(60))));
  });
});

describe('commands: help', () => {
  let t: TestRoot;
  before(async () => { t = await makeRoot('empty'); });
  after(() => t.done());

  it('tells somebody who has never been here what to do', async () => {
    const start = await cli(t.root, []), list = await cli(t.root, ['help']), one = await cli(t.root, ['help', 'look']), same = await cli(t.root, ['look', '--help']);
    assert.equal(start.code, 0);
    for (const w of [/films/, /npx studio show/, /npx studio help/, /person approves/]) assert.match(start.out, w);
    assert.ok(start.out.split('\n').length < 40);
    for (const c of COMMANDS) assert.match(list.out, new RegExp(`^  ${c.name}\\b.*${c.title.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'm'));
    assert.equal(one.out, same.out);
    for (const f of fieldsOf(command('look'))) assert.match(one.out, new RegExp(f.name === 'film' ? '<film>' : `--${f.name}\\b`));
    assert.match((await cli(t.root, ['help', 'op'])).out, /--file/);
    assert.match((await cli(t.root, ['help', 'lok'])).out, /Did you mean "look"\?/);
  });

  it('every example can be typed as it stands there', () => {
    for (const [file, text] of [['text.json', '{ "id": "x" }'], ['plan.json', '[{ "do": "remove", "at": "effects/s01.pop" }]'], ['answer.txt', '1 | s01 | x | sure | must | y']] as const) writeFileSync(join(t.root, file), text);
    for (const c of COMMANDS) {
      const text = commandText(c.name), [form = '', ...rows] = text.split('\n');
      assert.match(form, new RegExp(`^npx studio ${c.name}( \\S|$)`), form); assert.ok(rows.every(x => x.length <= 120), `${c.name}: a line is too wide`);
      for (const [, line = ''] of (text.split('\nExamples\n')[1] ?? '').matchAll(/npx studio (.+)/g)) {
        const [name, ...words] = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]!), read = c.input.safeParse(parseArgs(c, words, t.root));
        assert.equal(name, c.name); assert.ok(read.success, `npx studio ${line}: ${read.error?.message}`);
      }
    }
  });

  it('what stands there works in every shell and says how seconds count', () => {
    // PowerShell reads a word that begins with @ as something of its own.
    for (const text of [startText(), listText(), ...COMMANDS.map(c => commandText(c.name))]) assert.doesNotMatch(text, /(^|[\s(])@\S+\.\w+/m);
    assert.match(commandText('op').replace(/\s+/g, ' '), /off counts from the cue/);
    // Whoever copies an example must not get half of one.
    for (const line of commandText('op').split('\n').map(x => x.trim()).filter(x => x.startsWith('{"do"'))) assert.doesNotThrow(() => JSON.parse(line), line);
    assert.equal(commandText('op').match(/^ +\{"do":.*\}$/gm)?.length, 3);
  });

  it('answers fast', async () => {
    let best = Infinity;
    for (let i = 0; i < 5 && best > 1000; i++) { const a = performance.now(); await cli(t.root, ['show']); best = Math.min(best, performance.now() - a); }
    assert.ok(best < 1000, `${best.toFixed(0)} ms`);
  });
});

describe('commands: errors are for people', () => {
  let t: TestRoot;
  before(async () => { t = await makeRoot(); });
  after(() => t.done());

  it('message, fix, exit code 1 and no stack', async () => {
    const empty = await makeRoot(), bare = await makeRoot('empty');
    try {
      writeFileSync(join(empty.dir, 'edit.json'), readFile(join(empty.dir, 'edit.json')).replace('"volume": {', '"volume": {{'));
      mkdirSync(join(t.root, 'projects', 'halb', 'scenes'), { recursive: true }); writeFileSync(join(t.root, 'projects', 'halb', 'brief.md'), '# x\n');
      rmSync(join(bare.root, 'projects'), { recursive: true, force: true });
      const table: [string, string[], RegExp[], Record<string, string>?][] = [
        [t.root, ['show', 'mni'], [/There is no film "mni"\. Did you mean "mini"\?/, /Fix: npx studio show mini/]],
        [t.root, ['show', 'Meine Filme'], [/no name for a film/, /Fix: /]],
        [t.root, ['show', 'halb'], [/projects\/halb.*script\.json is missing/s, /Fix: /]],
        [empty.root, ['show', 'mini'], [/edit\.json is not valid JSON, line \d+/, /Fix: /]],
        [t.root, ['op', 'mini', 'set', 'moves/s01.scren/tall/x', '5'], [/s01\.screen/, /Fix: npx studio show mini --part moves/]],
        [t.root, ['op', 'mini', 'set', 'scenes/s01/to', '2.9'], [/Nothing was written/, /Fix: /]],
        [t.root, ['sound', 'mini'], [/Python/, /Fix: npx studio setup/], { STUDIO_HOME: join(t.root, 'leer'), STUDIO_PYTHON: '' }],
        [t.root, ['look', 'mini', '--at', '99'], [/no second 99/, /Fix: /]],
        [t.root, ['voice', 'mini', '--lang', 'fr'], [/no language "fr"/, /Fix: /]],
        [bare.root, ['look', 'mini'], [/There is no film/, /Fix: npx studio new/]],
      ];
      for (const [root, args, wanted, env] of table) {
        const r = await cli(root, args, { env }), said = r.out + r.err;
        assert.equal(r.code, 1, `${args.join(' ')}: ${said}`);
        for (const w of wanted) assert.match(said, w, args.join(' '));
        assert.doesNotMatch(said, STACK, args.join(' '));
      }
      const all = await cli(bare.root, ['show']);
      assert.equal(all.code, 0); assert.match(all.out, /There is no film yet/); assert.match(all.out, /Next: npx studio new/);
      const debug = await cli(t.root, ['show', 'mni'], { env: { STUDIO_DEBUG: '1' } });
      assert.match(debug.out, STACK);
    } finally { await empty.done(); await bare.done(); }
  });

  // Node 23 and 24.0 to 24.13.0 cannot delete a folder on Windows if there is an ü in its path.
  it('a Node that does not fit is refused, and the answer names both that do', async () => {
    const as = (version: string) => cli(t.root, ['help', 'show'], { env: { NODE_OPTIONS: `--import=data:text/javascript,Object.defineProperty(process,'versions',{value:{...process.versions,node:'${version}'}})` } });
    await Promise.all(['22.23.4', '22.24.0', '24.13.1', '24.15.0', '26.0.0'].map(async v => { const r = await as(v); assert.deepEqual([r.code, r.err], [0, ''], v); assert.match(r.out, /npx studio show/, v); }));
    await Promise.all(['20.19.5', '22.9.1', '22.23.3', '23.11.1', '24.2.0', '24.13.0'].map(async v => assert.deepEqual(await as(v), { code: 1, out: '', err: `The studio needs Node 22 from 22.23.4 on, or Node 24.13.1 or newer. This is Node ${v}. Get one of the two from https://nodejs.org\n` }, v)));
    const says = (file: string, at: (x: { engines: { node: string }; packages: Record<string, { engines: { node: string } }> }) => { engines: { node: string } }) => assert.equal(at(JSON.parse(readFile(join(REPO, file)))).engines.node, '^22.23.4 || >=24.13.1', file);
    says('studio/package.json', x => x); says('package-lock.json', x => x.packages.studio!);
  });

  it('what the system says is translated', () => {
    const say = (code: string, path = '/x/projects/mini/out/look/a.png') => refusal(Object.assign(new Error(`${code}: nope, open '${path}'`), { code, path }), { command: 'look', film: 'mini', root: '/x', who: 'you' });
    for (const code of ['EROFS', 'EACCES', 'EPERM']) { assert.match(say(code).text, /projects\/mini\/out\/look\/a\.png cannot be written/); assert.match(say(code).text, /\nFix: /); }
    assert.match(say('ENOSPC').text, /The disk is full/);
    const gone = refusal(new Error('page.evaluate: Target crashed'), { command: 'export', film: 'mini', root: '/x', who: 'you' }); assert.match(gone.text, /invisible browser/); assert.doesNotMatch(gone.text, /mistake in the studio/);
    const bug = refusal(new TypeError('x is not a function'), { command: 'look', film: 'mini', root: '/x', who: 'you' });
    assert.match(bug.text, /mistake in the studio itself/); assert.match(bug.text, /STUDIO_DEBUG=1/); assert.doesNotMatch(bug.text, STACK);
  });

  it('what is missing before a step is asked of the person, not of the assistant', async () => {
    const mine = await runCommand('stills', { film: 'mini' }, ctx(t.root, 'copilot')), yours = await runCommand('stills', { film: 'mini' }, ctx(t.root, 'you'));
    for (const r of [mine, yours]) { assert.equal(r.ok, false); assert.match(r.text, /the plan/); assert.match(r.text, /the same command with --ahead goes on/, 'a written out command would lose --lang and --format'); assert.equal((r.data as { code: string }).code, 'not-approved'); }
    assert.match(mine.text, /Only the person can do this/); assert.doesNotMatch(yours.text, /Only the person/);
    // Ten stills by name would hide what else is missing.
    assert.equal(without(['the plan', 'the still of "a" (tall)', 'the still of "b" (tall)', 'the voice (de)']), 'the plan, the voice (de) and 2 stills'); assert.equal(without(['the still of "a" (tall)']), 'the still of "a" (tall)');
  });

  it('--json is for programs', async () => {
    const good = await cli(t.root, ['show', 'mini', '--json']), bad = await cli(t.root, ['show', 'mni', '--json']);
    const a = JSON.parse(good.out) as Result, b = JSON.parse(bad.out) as Result;
    assert.equal(a.ok, true); assert.match(a.text, /Mini/); assert.ok(a.data);
    assert.equal(b.ok, false); assert.equal(bad.code, 1); assert.deepEqual(Object.keys(b.data as object).sort(), ['code', 'fix', 'text']);
  });
});

/** A film "lang" that is as long as a real one, and not recorded yet: the two scenes of "mini" four times in a row, each time with their own names. */
function longFilm(root: string): string {
  const dir = join(root, 'projects', 'lang'), named = (text: string, i: number): string => text.replace(/(["'])(s0|l)(\d)/g, (_, q, x, d) => `${q}${x}${+d + 2 * i}`).replace(/(["'])(place|ask|contracts|question)(?=["'])/g, (x: string) => (i ? `${x}${i + 1}` : x));
  cpSync(join(root, 'projects', 'mini'), dir, { recursive: true, filter: f => !/[\\/](voice|timing\.\w+\.json)$/.test(f) });
  const four = <T>(list: T[], later: (x: T, by: number) => void = () => {}): T[] => [0, 1, 2, 3].flatMap(i => (JSON.parse(named(JSON.stringify(list), i)) as T[]).map(x => { later(x, 6 * i); return x; }));
  change<Script>(join(dir, 'script.json'), s => { Object.assign(s, { title: 'Lang', duration: 24, scenes: four(s.scenes, (x, by) => { x.from += by; x.to += by; }), lines: four(s.lines), texts: four(s.texts), cues: four(s.cues) }); });
  change<Edit>(join(dir, 'edit.json'), e => { Object.assign(e, { moves: four(e.moves), starts: four(e.starts), effects: four(e.effects) }); e.music.sections = four(e.music.sections); });
  for (const i of [1, 2, 3]) for (const d of [1, 2]) writeFileSync(join(dir, 'scenes', `s0${d + 2 * i}.js`), named(readFile(join(dir, 'scenes', `s0${d}.js`)), i));
  return dir;
}

describe('commands: show', () => {
  let t: TestRoot, long: string;
  before(async () => { t = await makeRoot(); long = longFilm(t.root); });
  after(() => t.done());

  it('a film as long as a real one fits on two screens and names everything as op needs it', async () => {
    const dir = long, { text } = await runCommand('show', { film: 'lang' }, ctx(t.root)), lines = text.trimEnd().split('\n');
    assert.ok(lines.length >= 40 && lines.length <= 95, `${lines.length} lines`); assert.match(text, /^PROBLEMS\nNo line is recorded yet[^\n]*\n\n/m, 'nothing else is wrong with it');
    assert.ok(text.length < 20_000, `${text.length} characters`);
    const script = JSON.parse(readFile(join(dir, 'script.json'))) as Script, edit = JSON.parse(readFile(join(dir, 'edit.json'))) as Edit;
    for (const x of [...script.scenes, ...script.lines, ...script.texts, ...script.cues, ...edit.moves, ...edit.effects]) assert.match(text, new RegExp(`(^|[^\\w.])${x.id.replace('.', '\\.')}($|[^\\w.])`, 'm'), `${x.id} is missing`);
    const film = filmFor(readProject(t.root, 'lang'), 'de'); assert.equal(film.scenes.length, 8);
    for (const w of film.lines.flatMap(l => l.words)) assert.ok(text.includes(`${+w.a.toFixed(2)} ${w.text}`), `${w.text} at ${w.a}`);
    for (const w of [/moves\/s01\.screen\/tall\/x/, /instagram-reel/, /F1/, /music/, /0\.6/, /background/]) assert.match(text, w);
    assert.match(text, /\(check 8\): tall x 65 to 853, y 269 to 1248 or x 65 to 1015, y 269 to 1152 \| wide x 120 to 1800, y 100 to 980$/m, 'nobody has to work out the free part of the picture');
    assert.match(lines.at(-2)!, /^Next: /); assert.match(lines.at(-1)!, /^If the person has asked you to go on without them: npx studio voice lang --lang de --ahead$/);
  });

  // Who takes "off" for a second of the scene moves a thing to the wrong place and does not see why.
  it('says from where each value counts, as the engine does it', async () => {
    const film = await makeRoot();
    try {
      change<Edit>(join(film.dir, 'edit.json'), e => { Object.assign(e.moves.find(m => m.id === 's02.ask')!, { off: 0.25, until: 2.5 }); });
      const made = filmFor(readProject(film.root, 'mini'), 'de'), ask = made.moves['s02.ask']!, text = (await runCommand('show', { film: 'mini' }, ctx(film.root))).text;
      assert.ok(Math.abs(ask.at - made.cues.ask! - 0.25) < 1e-9, 'off counts from the cue'); assert.ok(Math.abs(ask.end - 3 - 2.5) < 1e-9, 'until counts from the scene'); assert.equal(made.scenes[1]!.still, 3 + scriptOf(film).scenes[1]!.still, 'still counts from the scene');
      assert.ok(text.includes(`moves/s02.ask "${ask.name}" at ${+ask.at.toFixed(2)}, cue ask off 0.25, `), text);
      const [, scene = '', cue = ''] = /The values (.+) count from the start of their scene, (\w+) from its cue/.exec(text) ?? []; assert.equal(cue, 'off'); for (const name of ['t', 'until', 'still', 'starts', 'holds']) assert.match(scene, new RegExp(`\\b${name}\\b`));
    } finally { await film.done(); }
  });

  it('says which seconds are only estimated', async () => {
    const film = await makeRoot(), show = async () => (await runCommand('show', { film: 'mini' }, ctx(film.root))).text;
    try {
      assert.doesNotMatch(await show(), /estimated/);
      change<Script>(join(film.dir, 'script.json'), s => { s.lines[0]!.text.de = 'Alles an einem einzigen Ort.'; });
      const one = await show(); assert.match(one, /^ {2}lines\/l1 .*\(estimated, ends /m); assert.doesNotMatch(one, /^ {2}lines\/l2 .*estimated/m);
      assert.match(one, /l1 is not recorded with the present words, so the seconds of its words are only estimated: npx studio voice mini\n/);
      rmSync(join(film.dir, 'timing.de.json'));
      assert.match(await show(), /No line is recorded yet, so the seconds of the words are only estimated: npx studio voice mini\n/);
    } finally { await film.done(); }
  });

  it('notes of the person stand on top, word for word, until they are answered', async () => {
    const text = 'Der Preis soll "später" kommen,\nerst nach dem Kärtchen.', n = await addNote(t.root, 'mini', text, 's01 at 1.2');
    const first = (await runCommand('show', { film: 'mini' }, ctx(t.root))).text;
    assert.ok(first.split('\n').slice(0, 5).join('\n').includes(text.split('\n')[0]!)); assert.ok(first.includes(text.split('\n')[1]!));
    assert.match(first, new RegExp(`npx studio note mini ${n.n} `));
    const done = await runCommand('note', { film: 'mini', done: n.n, text: 'Er kommt jetzt bei 2,4 s.' }, ctx(t.root, 'copilot'));
    assert.ok(done.ok, done.text); assert.equal(openNotes(t.root, 'mini').length, 0);
    const e = readEvents(t.root, 'mini').at(-1)!; assert.equal(e.who, 'copilot'); assert.equal(e.text, 'Er kommt jetzt bei 2,4 s.');
    const twice = await runCommand('note', { film: 'mini', done: n.n, text: 'x' }, ctx(t.root));
    assert.equal(twice.ok, false); assert.match(twice.text, /no open note/); assert.match(twice.text, /\nFix: /);
    assert.doesNotMatch((await runCommand('show', { film: 'mini' }, ctx(t.root))).text, /OPEN NOTE/);
  });

  it('without a film it lists all of them, each with its next step, also a broken one', async () => {
    const bad = join(t.root, 'projects', 'kaputt'); mkdirSync(bad); writeFileSync(join(bad, 'script.json'), '{');
    const { ok, text } = await runCommand('show', {}, ctx(t.root));
    rmSync(bad, { recursive: true });
    assert.ok(ok);
    for (const w of [/mini.*"Mini"/, /lang.*"Lang"/, /kaputt[\s\S]*not valid JSON/]) assert.match(text, w);
    for (const film of ['mini', 'lang']) assert.ok(text.includes((await nextStep(readProject(t.root, film))).text));
  });

  it('every part can be shown alone and in full', async () => {
    const parts = fieldsOf(command('show')).find(f => f.name === 'part')!.possible;
    assert.deepEqual([...parts].sort(), ['approvals', 'log', 'moves', 'notes', 'plan', 'problems', 'sound', 'texts'].sort());
    for (const part of parts) { const r = await runCommand('show', { film: 'mini', part }, ctx(t.root)); assert.ok(r.ok, r.text); assert.ok(r.text.length > 40, part); }
    assert.match((await runCommand('show', { film: 'mini', part: 'texts' }, ctx(t.root))).text, /"All in one place\./);
    // A row of clicks is one entry with the seconds of its first ones.
    assert.match((await runCommand('show', { film: 'mini', part: 'sound' }, ctx(t.root))).text, /effects\/s02\.typing type at 3\.5, 3\.56, 3\.63 …, t 0\.5, /); assert.match((await runCommand('show', { film: 'mini' }, ctx(t.root))).text, /s02\.typing type 3\.5 \(\d+ times\)/);
  });

  it('a long log is cut at its old end, so that the answer still arrives', async () => {
    const film = await makeRoot();
    try {
      for (let i = 1; i <= 30; i++) await addEvent(film.root, 'mini', { who: 'claude-code', role: 'review', do: 'review', text: `Durchsicht ${i}\n${'Der Rand ist abgeschnitten. '.repeat(100)}` });
      const { text } = await runCommand('show', { film: 'mini', part: 'log' }, ctx(film.root));
      assert.ok(text.length < 25_000, `${text.length} characters`); assert.match(text, /Durchsicht 30\n/); assert.doesNotMatch(text, /Durchsicht 1\n/); assert.match(text, /The last \d changes of 30, the newest at the end/);
      await addEvent(film.root, 'mini', { who: 'claude-code', role: 'review', do: 'review', text: `Lang\n${'x'.repeat(30_000)}` });
      assert.match((await runCommand('show', { film: 'mini', part: 'log' }, ctx(film.root))).text, /The last 1 change of 31[^]*Lang/);
    } finally { await film.done(); }
  });

  // Nobody can see from a file who has changed it, so the answer does not say that it was the person.
  it('a change outside of the studio has nobody\'s name', async () => {
    const film = await makeRoot(), one = { role: 'motion' as const, do: 'file edit.json', text: 'edit.json was changed outside of the studio' };
    try {
      await addEvent(film.root, 'mini', { who: 'you', role: 'review', do: 'note', text: 'Ruhiger bitte.' }); await addEvent(film.root, 'mini', { who: 'unknown', ...one });
      await addEvent(film.root, 'mini', { who: 'you', ...one, do: 'file script.json', text: 'script.json was changed outside of the studio' });                      // written like that before the studio knew the difference
      for (const part of [{}, { part: 'log' }]) {
        const { text } = await runCommand('show', { film: 'mini', ...part }, ctx(film.root)); assert.match(text, /[\d-]+ [\d:]+ the person: Ruhiger bitte\.$/m);
        for (const name of ['edit', 'script']) assert.match(text, new RegExp(`[\\d-]+ [\\d:]+ ${name}\\.json was changed outside of the studio$`, 'm')); assert.doesNotMatch(text, /unknown/);
      }
    } finally { await film.done(); }
  });

  it('a mistake in the plan does not hide the film', async () => {
    const film = await makeRoot();
    try {
      change<Script>(join(film.dir, 'script.json'), s => { s.cues[0]!.at.de = 'l1:nirgends'; });
      const { ok, text } = await runCommand('show', { film: 'mini' }, ctx(film.root));
      assert.ok(ok); assert.match(text, /nirgends/); assert.match(text, /s01\.screen/); assert.match(text, /PROBLEMS/);
    } finally { await film.done(); }
  });
});

describe('commands: op', () => {
  let t: TestRoot;
  before(async () => { t = await makeRoot(); });
  after(() => t.done());
  const op = (ops: unknown, why?: string, who: Ctx['who'] = 'claude-code') => runCommand('op', { film: 'mini', ops, ...(why ? { why } : {}) }, ctx(t.root, who));

  it('a change has a name', async () => {
    for (const [env, who] of [[{}, 'you'], [{ CLAUDE_CODE_CHILD_SESSION: '1' }, 'claude-code'], [{ COPILOT_CLI: '1' }, 'copilot']] as [Record<string, string>, string][]) {
      const before = readEvents(t.root, 'mini').length, x = 300 + before;
      const r = await cli(t.root, ['op', 'mini', 'set', 'moves/s01.screen/tall/x', String(x), '--why', 'mehr Luft am Rand'], { env });
      assert.equal(r.code, 0, r.out);
      const events = readEvents(t.root, 'mini');
      assert.equal(events.length, before + 1); assert.equal(events.at(-1)!.who, who); assert.match(events.at(-1)!.text, /mehr Luft am Rand/);
      assert.equal(editOf(t).moves.find(m => m.id === 's01.screen')!.tall.x, x);
    }
  });

  it('says what has changed, what has to be done again and what is wrong now', async () => {
    const r = await op([{ do: 'set', at: 'lines/l1/text/de', to: 'Alles jetzt an einem Ort.' }, { do: 'set', at: 'texts/place/text/de', to: 'Alles jetzt an einem Ort.' }], 'klarer');
    assert.ok(r.ok, r.text);
    assert.match(r.text, /Line: "Alles an einem Ort\." to "Alles jetzt an einem Ort\."/); assert.match(r.text, /record it again: npx studio voice mini --lang de/); assert.match(r.text, /npx studio look mini/);
    const same = await op([{ do: 'set', at: 'volume/music', to: editOf(t).volume.music }]);
    assert.ok(same.ok); assert.match(same.text, /Nothing has changed/);
    const scene = await op([{ do: 'set', at: 'scenes/s01/still', to: 2 }]);
    assert.doesNotMatch(scene.text, /npx studio stills/, 'there are no stills yet');
    // How a line is spoken cannot be seen. The first change makes the recording old, the second finds it old already.
    for (const speed of [0.9, 0.95]) { const heard = await op([{ do: 'set', at: 'lines/l2/speed/de', to: speed }]); assert.ok(heard.ok, heard.text); const said = heard.text.split('\nNext: ')[0]!; assert.match(said, /npx studio voice mini/); assert.equal(said.match(/npx studio voice/g)!.length, 1, said); assert.doesNotMatch(said, /npx studio look/); }
    // Whoever changes one line learns about all that are missing, not only about the last one.
    const o = await makeRoot(), more = { id: 'l3', scene: 's02', fact: 'none', text: { de: 'Neu.', en: 'New.' } }, add = async () => { const x = await runCommand('op', { film: 'mini', ops: [{ do: 'add', at: 'lines', item: more }, { do: 'add', at: 'starts', item: { id: 'l3', t: 1.6 } }] }, ctx(o.root, 'copilot')); assert.ok(x.ok, x.text); return x.text; };
    await runCommand('op', { film: 'mini', ops: [{ do: 'set', at: 'lines/l1/text/de', to: 'Alles hier an einem Ort.' }] }, ctx(o.root, 'copilot'));
    assert.match(await add(), /l3 is not recorded yet, and the voice still says l1 as before: npx studio voice mini --lang de/); await runCommand('op', { film: 'mini', ops: [{ do: 'remove', at: 'starts/l3' }, { do: 'remove', at: 'lines/l3' }] }, ctx(o.root, 'copilot'));
    for (const l of ['de', 'en']) rmSync(join(o.dir, `timing.${l}.json`)); assert.match(await add(), /No line is recorded yet: npx studio voice mini --lang de/); await o.done();
  });

  // In the log every line needs it, because there each one is read alone.
  it('the reason for several changes stands once at the top, and a warning below them', async () => {
    const o = await makeRoot(), go = async (ops: object[], why?: string) => { const r = await runCommand('op', { film: 'mini', ops, why }, ctx(o.root)); assert.ok(r.ok, r.text); return r.text.split('\n'); };
    assert.deepEqual((await go([{ do: 'set', at: 'volume/music', to: 0.5 }, { do: 'set', at: 'volume/voice', to: 0.9 }], ' der Preis\n fehlte ')).slice(0, 4), ['2 changes in "mini" – der Preis fehlte:', '- Music: volume 0.6 to 0.5', '- Voice: volume 1 to 0.9', '']);
    assert.deepEqual(readEvents(o.root, 'mini').map(e => e.text), ['Music: volume 0.6 to 0.5 – der Preis fehlte', 'Voice: volume 1 to 0.9 – der Preis fehlte']);
    assert.deepEqual((await go([{ do: 'set', at: 'volume/music', to: 0.6 }], 'zu leise')).slice(0, 2), ['1 change in "mini":', '- Music: volume 0.5 to 0.6 – zu leise']);
    await go([{ do: 'set', at: 'lines/l1/say/de', to: 'Alles an einem Ohrt.' }]); const own = await go([{ do: 'set', at: 'lines/l1/text/de', to: 'Alles an einer Stelle.' }], 'klarer');
    assert.equal(own[0], '2 changes in "mini" – klarer:'); assert.match(own[1]!, /^- Line: .* to "Alles an einer Stelle\." \(de\)$/); assert.match(own[2]!, /– it belonged to the old words$/, 'this line has another reason');
    const late = (await go([{ do: 'set', at: 'productBy', to: 5.5 }])).join('\n'); assert.match(late, /\n- The product has to be visible only by second 5\.5\. /); assert.match((await runCommand('show', { film: 'mini' }, ctx(o.root))).text, /\nPROBLEMS\n(?:.*\n)*\(only a hint\) The product has to be visible only by second 5\.5\. /);
    await o.done();
  });

  it('a whole list at once is the same as many small changes', async () => {
    const before = scriptOf(t), n = readEvents(t.root, 'mini').length, price = { id: 'price', role: 'label', fact: 'none', text: { de: '49 Euro', en: '49 euros' } };
    const [first, ...rest] = before.texts, list = [{ ...first!, text: { de: 'Neu', en: 'New' } }, price, ...rest];
    const r = await op([{ do: 'set', at: 'texts', to: list }], 'der Preis fehlte');
    assert.ok(r.ok, r.text); assert.deepEqual(scriptOf(t).texts, list);
    const events = readEvents(t.root, 'mini').slice(n);
    assert.equal(events.length, 2, events.map(e => e.text).join('\n')); assert.ok(events.every(e => e.text.includes('der Preis fehlte')));
    const turned = [...list].reverse(), back = await op([{ do: 'set', at: 'texts', to: turned }]);
    assert.ok(back.ok, back.text); assert.deepEqual(scriptOf(t).texts, turned);
    const gone = await op([{ do: 'set', at: 'texts', to: turned.filter(x => x.id !== 'price') }]);
    assert.ok(gone.ok, gone.text); assert.ok(!scriptOf(t).texts.some(x => x.id === 'price'));
    const wrong = await op([{ do: 'set', at: 'texts', to: [...turned, { id: 'half', role: 'label', text: { de: 'x', en: 'x' } }] }]);
    assert.equal(wrong.ok, false); assert.match(wrong.text, /texts\/half: "fact" is missing/); assert.doesNotMatch(wrong.text, /Change \d+ of/);
    const twice = await op([{ do: 'set', at: 'cues', to: [...before.cues, before.cues[0]] }]);
    assert.equal(twice.ok, false); assert.match(twice.text, /twice/);
    const other = await op([{ do: 'set', at: 'volume/music', to: 0.5 }, { do: 'set', at: 'texts', to: [{ id: 'half' }] }]);
    assert.match(other.text, /Change 2 of 2, texts\/half: /); assert.notEqual(editOf(t).volume.music, 0.5);
  });

  // A whole list is compared with what is there. If that is old when it is written, somebody loses their work.
  it('a whole list and somebody else at the same moment', async () => {
    for (let i = 1; i <= 6; i++) {
      const effects = editOf(t).effects.map((e, k) => (k ? e : { ...e, gain: 0.5 + i / 100 })), n = readEvents(t.root, 'mini').length, extra = `s01.extra${i}`;
      const both = [() => op([{ do: 'set', at: 'effects', to: effects }]), () => op([{ do: 'add', at: 'effects', item: { id: extra, kind: 'tick', t: 1 } }, { do: 'set', at: 'moves/s01.place/tall/y', to: 300 + i }], undefined, 'copilot')];
      for (const r of await Promise.all((i % 2 ? both : both.reverse()).map(go => go()))) assert.ok(r.ok, r.text);
      assert.equal(editOf(t).moves.find(m => m.id === 's01.place')!.tall.y, 300 + i);
      // The new list was either there first, or it has taken the other sound away. Everything else would be a list that nobody wanted.
      const log = readEvents(t.root, 'mini').slice(n), later = log.findLastIndex(e => e.who === 'copilot') > log.findLastIndex(e => e.who === 'claude-code');
      assert.deepEqual(editOf(t).effects.filter(e => e.id !== extra), effects); assert.equal(editOf(t).effects.some(e => e.id === extra), later); assert.ok((await op([{ do: 'set', at: 'effects', to: effects }])).ok);
    }
  });

  // On the command line one call is one change, so nobody could do both halves of it.
  it('a movement goes from a second to a word and back in one step', async () => {
    const at = () => { const { cue, off, t: second } = editOf(t).moves.find(m => m.id === 's01.screen')!; return { cue, off, t: second }; }, was = at(); assert.equal(typeof was.t, 'number');
    const word = await op([{ do: 'set', at: 'moves/s01.screen/cue', to: 'place' }]); assert.ok(word.ok, word.text); assert.deepEqual(at(), { cue: 'place', off: undefined, t: undefined });
    const later = await op([{ do: 'set', at: 'moves/s01.screen/off', to: 0.1 }, { do: 'set', at: 'moves/s01.screen/cue', to: 'place' }]); assert.ok(later.ok, later.text); assert.equal(at().off, 0.1);
    const back = await cli(t.root, ['op', 'mini', 'set', 'moves/s01.screen/t', String(was.t)]); assert.equal(back.code, 0, back.out); assert.deepEqual(at(), was);
    const effect = editOf(t).effects.find(e => e.t !== undefined && e.id.startsWith('s02'))!, sound = await op([{ do: 'set', at: `effects/${effect.id}/cue`, to: 'ask' }]); assert.ok(sound.ok, sound.text); assert.equal(editOf(t).effects.find(e => e.id === effect.id)!.t, undefined);
    assert.ok((await op([{ do: 'set', at: `effects/${effect.id}`, to: effect }])).ok); assert.deepEqual(editOf(t).effects.find(e => e.id === effect.id), effect);
  });

  // The starter has example texts and an empty brief. A person who approves that has approved nothing.
  it('after new comes the brief, not the approval', async () => {
    const made = await runCommand('new', { film: 'frisch' }, ctx(t.root)), nextOf = (text: string) => text.split('\n').find(l => l.startsWith('Next: '))!, next = async (who: Ctx['who'] = 'claude-code') => nextOf((await runCommand('show', { film: 'frisch' }, ctx(t.root, who))).text), brief = join(t.root, 'projects', 'frisch', 'brief.md');
    assert.doesNotMatch(made.text, /go on without them/, 'nobody works ahead with the example'); for (const text of [nextOf(made.text), await next(), await next('you')]) { assert.match(text, /^Next: .*projects\/frisch\/brief\.md.*facts\.md.* op\b/); assert.doesNotMatch(text, /approve them/); }
    const early = await runCommand('voice', { film: 'frisch' }, ctx(t.root)); assert.equal(early.ok, false); assert.match(early.text, /\nFix: .*projects\/frisch\/brief\.md.*--ahead/); assert.doesNotMatch(early.text, /tell them: "Read the plan/);
    writeFileSync(brief, readFile(brief).replace(/^\(Fill this in.*\n/m, '')); assert.match(await next(), /^Next: Read the plan and its facts/);
  });

  it('a new film needs one call for its plan', async () => {
    const empty = await runCommand('new', { film: 'neu', title: 'Neuer Film', from: 'empty', lang: ['de'] }, ctx(t.root));
    assert.ok(empty.ok, empty.text); for (const w of [/projects\/neu/, /brief\.md/, /facts\.md/, /scenes/, /op/]) assert.match(empty.text, w);
    const r = await runCommand('op', { film: 'neu', why: 'erster Plan', ops: [
      { do: 'set', at: 'duration', to: 6 }, { do: 'set', at: 'scenes', to: [{ id: 's01', name: 'das Problem', from: 0, to: 3, still: 2 }, { id: 's02', name: 'die Lösung', from: 3, to: 6, still: 2 }] },
      { do: 'set', at: 'lines', to: [{ id: 'l1', scene: 's01', fact: 'none', text: { de: 'Wo steht das?' } }, { id: 'l2', scene: 's02', fact: 'none', text: { de: 'Hier.' } }] },
      { do: 'set', at: 'starts', to: [{ id: 'l1', t: 0.3 }, { id: 'l2', t: 0.4 }] }, { do: 'set', at: 'cues', to: [{ id: 'here', at: { de: 'l2:hier' } }] },
    ] }, ctx(t.root));
    assert.ok(r.ok, r.text); assert.match(r.text, /scenes\/s02\.js does not exist yet/);
    assert.equal((JSON.parse(readFile(join(t.root, 'projects', 'neu', 'script.json'))) as Script).lines.length, 2);
    const again = await runCommand('new', { film: 'neu' }, ctx(t.root));
    assert.equal(again.ok, false); assert.match(again.text, /\nFix: /);
    const name = await runCommand('new', { film: 'Meine Müller Straße' }, ctx(t.root));
    assert.equal(name.ok, false); assert.match(name.text, /npx studio new meine-mueller-strasse/);
  });

  it('two that read the same list do not lose each other\'s changes', async () => {
    const list = scriptOf(t).cues, more = (id: string) => op([{ do: 'set', at: 'cues', to: [...list, { id, at: { de: 'l1', en: 'l1' } }] }]);
    const [a, b] = await Promise.all([more('aa'), runCommand('op', { film: 'mini', ops: [{ do: 'set', at: 'texts/ask/text/de', to: 'Gleichzeitig.' }] }, ctx(t.root, 'copilot'))]);
    assert.ok(a.ok && b.ok, a.text + b.text); assert.ok(scriptOf(t).cues.some(c => c.id === 'aa')); assert.equal(scriptOf(t).texts.find(x => x.id === 'ask')!.text.de, 'Gleichzeitig.');
  });
});

describe('commands: pictures and sound', { timeout: 600_000 }, () => {
  let t: TestRoot;
  before(async () => {
    t = await makeRoot();
    mkdirSync(join(t.root, 'seite')); writeFileSync(join(t.root, 'seite', 'index.html'), '<!doctype html><title>Seite</title><body style="margin:0;background:#1450e5"><h1 id="kopf" style="margin:0;color:#fff">Übersicht</h1></body>');
    writeFileSync(join(t.dir, 'assets', 'shots.json'), toText({ version: 1, shots: [{ id: 'kopf', url: 'seite/index.html', size: [640, 400], scale: 2, select: '#kopf' }, { id: 'grund', url: 'seite/index.html', size: [640, 400], scale: 1, clip: [0, 200, 300, 100] }, { id: 'breit', url: 'seite/breit.html', size: [640, 400], scale: 1, fact: 'none' }] }));
    writeFileSync(join(t.root, 'seite', 'breit.html'), '<!doctype html><title>Breit</title><body style="margin:0"><h1 style="margin:0;width:900px">Übersicht</h1></body>');
  });
  after(() => t.done());
  const events = (): StudioEvent[] => readEvents(t.root, 'mini');
  const good = (pictures: Result['pictures']) => {
    assert.ok(pictures?.length);
    for (const p of pictures) { assert.ok(existsSync(p.path), p.path); assert.ok(statSync(p.path).size <= LIMIT.bytes, `${p.path} has ${statSync(p.path).size} bytes`); for (const v of sizeOf(p.path)) assert.ok(v <= LIMIT.edge, p.path); assert.ok(p.caption.length > 10); }
  };

  it('every answer ends with the next step', async () => {
    const next = async () => `Next: ${(await nextStep(readProject(t.root, 'mini'))).text}`;
    for (const [name, input] of [['show', {}], ['op', { ops: [{ do: 'set', at: 'volume/music', to: 0.44 }] }], ['look', { at: [1.5] }], ['sound', {}], ['stills', { ahead: true, format: 'tall' }], ['shoot', { ids: ['kopf'] }]] as [string, object][]) {
      const r = await runCommand(name, { film: 'mini', ...input }, ctx(t.root, 'you')), last = r.text.trimEnd().split('\n').at(-1)!;
      assert.ok(r.ok, `${name}: ${r.text}`); assert.equal(last, await next(), name);
      const other = r.text.trimEnd();
      assert.equal(other.match(/^Next: /gm)?.length, 1, name);
    }
    const [last, ahead] = (await runCommand('show', { film: 'mini' }, ctx(t.root, 'copilot'))).text.trimEnd().split('\n').slice(-2);
    assert.match(last!, /^Next: .*"you" is the person/i); assert.match(ahead!, /^If the person has asked you to go on without them: npx studio stills mini --ahead$/, 'the wide ones are missing');
  });

  // "You have nothing to do right now" is meant for the person. An assistant that reads it stops.
  it('the next step of an assistant does not begin with what the person has to do', async () => {
    const wait = 'You have nothing to do right now';
    for (const [text, wanted] of [
      [`${wait}: the assistant records the voice (de) with npx studio voice mini, and after that you can listen to it in the studio.`, 'Next: the assistant records the voice (de) with npx studio voice mini, and after that you can listen to it in the studio. ("You" is the person here, "the assistant" is you. The studio opens with: npx studio open mini)'],
      [`${wait}, this is for the assistant: There is no draft of the film (tall, de) yet. Next: npx studio export mini --format tall --lang de`, 'Next: There is no draft of the film (tall, de) yet. npx studio export mini --format tall --lang de'],
      ['Watch and listen to the film (tall, de) in the studio and approve it with your PIN, then the studio puts exactly this file into renders/.', 'Next: Watch and listen to the film (tall, de) in the studio and approve it with your PIN, then the studio puts exactly this file into renders/. ("You" is the person here, "the assistant" is you. The studio opens with: npx studio open mini)'],
    ] as const) { assert.equal(nextText('copilot', 'mini', text), wanted); assert.equal(nextText('you', 'mini', text), `Next: ${text}`); }
  });

  it('look gives a sheet of the film or single seconds, and says where the files are', async () => {
    const sheet = await runCommand('look', { film: 'mini' }, ctx(t.root)), one = await runCommand('look', { film: 'mini', at: [1.5], format: 'wide' }, ctx(t.root));
    good(sheet.pictures); good(one.pictures); assert.equal(one.pictures!.length, 1);
    for (const p of [...sheet.pictures!, ...one.pictures!]) assert.ok((sheet.text + one.text).includes(p.path), 'the full path stands in the text');
    assert.match(one.text, /s01 "der Ort"/); assert.match(sheet.text, /tall/);
    // What is not wrong but wants a second look stands beside the pictures, once for all sheets.
    const read = join(t.dir, 'assets', 'words.json'); writeFileSync(read, toText({ version: 1, photos: { screen: [{ text: 'Offene Vorgänge', at: [[240, 190, 90, 18], [340, 190, 90, 18]] }] } }));
    const small = await runCommand('look', { film: 'mini' }, ctx(t.root)); rmSync(read); assert.equal(small.text.match(/^Not red, but look: .*nobody can read the words in the photo "screen"/gm)?.length, 1, small.text); assert.match(small.text, /^Perhaps: .*k\.crop\('screen'/m); assert.doesNotMatch(sheet.text, /Not red/);
    // What makes check 8 red is not called a hint there.
    writeFileSync(read, toText({ version: 1, photos: { screen: [{ text: 'Vorgänge', at: [[840, 190, 90, 34]] }] } }));
    const cut = await runCommand('look', { film: 'mini', at: [1.5] }, ctx(t.root)); rmSync(read); assert.match(cut.text, /^Red in check 8: 1\.5 s: the right edge of its card cuts off "Vorgänge" in the photo "screen"\./m, cut.text); assert.match(cut.text, /^Fix: .*soft: 90/m); assert.doesNotMatch(cut.text, /Not red.*cuts off/);
    // The other format in the same language, not in the main one.
    const english = await runCommand('look', { film: 'mini', at: [1.5], lang: 'en', mode: 'page' }, ctx(t.root)); assert.match(english.text, /npx studio look mini --at 1\.5 --lang en --mode page --format wide\n/);
  });

  it('sound says in numbers what an assistant cannot hear', async () => {
    const r = await runCommand('sound', { film: 'mini' }, ctx(t.root));
    assert.ok(r.ok, r.text); good(r.pictures); assert.equal(r.pictures!.length, 1);
    for (const w of [/-1\d\.\d LUFS/, /-\d\.\d dBTP/, /^\s*s01\s/m, /^\s*s02\s/m, /^\s*l1\s.*[+-]\d+\.\d dB/m, /^\s*l2\s.*[+-]\d+\.\d dB/m]) assert.match(r.text, w);
    const d = r.data as { lufs: number; peak: number; lines: { id: string; over: number }[] };
    assert.ok(Math.abs(d.lufs + 14) < 1); assert.ok(d.lines.every(l => l.over > 6), JSON.stringify(d.lines));
    const missing = await runCommand('sound', { film: 'mini', lang: 'xx' }, ctx(t.root));
    assert.equal(missing.ok, false); assert.match(missing.text, /no language "xx"/);
  });

  // The starter brings a placeholder. It stayed in the folder of a finished film, and nobody knew whether it may go.
  it('pictures that nothing shows any more are named, with the way to take one out', async () => {
    const o = await makeRoot(), at = (...x: string[]) => join(o.root, 'projects', 'neu', ...x), left = (film = 'neu') => unusedPhotos(readProject(o.root, film)).join('\n');
    try {
      newFilm(o.root, 'neu'); assert.equal(left('mini') + left(), '', 'a scene shows the placeholder of a new film');
      for (const s of ['s01', 's02', 's03']) writeFileSync(at('scenes', `${s}.js`), `export default { id: '${s}', draw(t, k) { k.bg(k.color.paper); } };\n`);
      assert.match(left(), /^Not used any more: product\.png\. It is in no scene, not on the page and not in shots\.json\. To take it out, delete the file in projects\/neu\/assets\/ and its entry in assets\.json there\.$/);
      // What the page shows, or what shots.json takes again, belongs to the film.
      writeFileSync(at('page.json'), toText({ sections: [{ kind: 'part', props: { picture: 'asset:product' } }] })); assert.equal(left(), ''); rmSync(at('page.json'));
      change<ShotList>(at('assets', 'shots.json'), s => { s.shots.push({ id: 'product', url: 'demo/index.html', size: [640, 400], scale: 1 }); }); assert.equal(left(), ''); change<ShotList>(at('assets', 'shots.json'), s => { s.shots = []; });
      // Only the entry is gone, or there never was one. The files that a Mac puts beside others are none of ours.
      change<{ assets: object[] }>(at('assets', 'assets.json'), a => { a.assets = []; }); mkdirSync(at('assets', 'turn')); for (let i = 0; i < 9; i++) writeFileSync(at('assets', 'turn', `00${i}.webp`), ''); writeFileSync(at('assets', '._product.png'), '');
      assert.match(left(), /^Not used any more: product\.png, turn\/000\.webp, turn\/001\.webp, turn\/002\.webp and 6 more\. They are in no scene, .*To take one out, delete its file in /);
      rmSync(at('assets', 'product.png')); rmSync(at('assets', 'turn'), { recursive: true }); assert.equal(left(), '');
    } finally { await o.done(); }
  });

  // Somebody turns the voice off to hear the music and forgets it. Lower music does not help then.
  it('sound says what helps: a voice that is turned down is turned up, and only then the music is lowered', async () => {
    const o = await makeRoot(), volume = (voice: number, music: number) => { change<Edit>(join(o.dir, 'edit.json'), e => { Object.assign(e.volume, { voice, music }); }); return runCommand('sound', { film: 'mini' }, ctx(o.root)); };
    const off = await volume(0, 0.6), low = await volume(0.2, 0.6), loud = await volume(0.8, 1.5); await o.done(); assert.ok(off.ok && low.ok && loud.ok, off.text + low.text + loud.text);
    assert.match(off.text, /^Nobody can hear l1, l2: the voice is turned off \(volume\/voice is 0, usual is 1\)\. Turn it on: npx studio op mini set volume\/voice 1$/m);
    assert.match(low.text, /^Hard to understand: .*l2\. The voice is turned down \(volume\/voice is 0\.2, usual is 1\)\. Turn it up: npx studio op mini set volume\/voice 1$/m);
    assert.match(loud.text, /^Hard to understand: .*l2\. Lower the music \(npx studio op mini set volume\/music 1\.2\)/m); for (const x of [off, low]) assert.doesNotMatch(x.text, /Lower the music/); assert.doesNotMatch(loud.text, /volume\/voice/);
  });

  // It is meant to be taken over as it stands there, so it may not turn "Machen" into another word.
  it('voice replaces a word that is read wrong where it stands, and all of a line in one command', async () => {
    const o = await makeRoot(), lines = { l1: 'Machen Sie Ihren Mac schneller.', l2: 'Der Chatbot im Chat, der Bot im „Mac“ bis 18:30 Uhr oder ab 8:30 Uhr.' };
    change<Script>(join(o.dir, 'script.json'), s => { for (const l of s.lines) l.text.de = lines[l.id as 'l1']; s.cues = []; }); change<Edit>(join(o.dir, 'edit.json'), e => { for (const m of e.moves) if (m.cue) { delete m.cue; delete m.off; m.t = 0; } for (const x of e.effects) if (x.cue) { delete x.cue; delete x.off; x.t = 0; } });
    writeVoice(o.root, 'de'); const r = await runCommand('voice', { film: 'mini', lang: 'de', ahead: true }, ctx(o.root)); assert.ok(r.ok, r.text);
    const rows = r.text.split('\n').filter(x => x.includes('is often heard wrong') || x.includes('are often heard wrong')); assert.equal(rows.length, 2, r.text);
    assert.equal(rows[0], '"Mac" in l1 is often heard wrong. With "Mäck" it sounds better: npx studio op mini set lines/l1/say/de "Machen Sie Ihren Mäck schneller."');
    assert.equal(rows[1], '"Chatbot", "Chat", "Bot", "Mac", "18:30 Uhr" and "8:30 Uhr" in l2 are often heard wrong. With "Tschättbott", "Tschätt", "Bott", "Mäck", "18-Uhr 30" and "8-Uhr 30" it sounds better: npx studio op mini set lines/l2/say/de "Der Tschättbott im Tschätt, der Bott im „Mäck“ bis 18-Uhr 30 oder ab 8-Uhr 30."');
    for (const row of rows) { const [, at, to] = / set (\S+) "(.*)"$/.exec(row)!, x = await runCommand('op', { film: 'mini', ops: [{ do: 'set', at, to }] }, ctx(o.root)); assert.ok(x.ok, x.text); }
    writeVoice(o.root, 'de'); assert.doesNotMatch((await runCommand('voice', { film: 'mini', lang: 'de', ahead: true }, ctx(o.root))).text, /often heard wrong/, 'and then nothing is left'); await o.done();
  });

  it('stills are drawn for the person, photos are taken, and both leave one line in the log', async () => {
    let n = events().length;
    const first = await runCommand('stills', { film: 'mini', ahead: true }, ctx(t.root)); assert.ok(first.ok, first.text); good(first.pictures);
    assert.equal(events().length, n + 1); assert.equal(events().at(-1)!.role, 'shots'); assert.equal(events().at(-1)!.who, 'claude-code');
    for (const f of ['s01.tall', 's02.wide']) assert.ok(existsSync(join(t.dir, 'stills', `${f}.png`)));
    n = events().length;
    const file = join(t.dir, 'scenes', 's02.js'), code = readFile(file); rmSync(file);
    const again = await runCommand('stills', { film: 'mini', ahead: true, format: 'tall' }, ctx(t.root)); writeFileSync(file, code);
    assert.match(again.text, /^s01 tall unchanged/m); assert.match(again.text, /^s02 +not drawn, scenes\/s02\.js does not exist yet/m); assert.equal(events().length, n + 1);
    const moved = await runCommand('op', { film: 'mini', ops: [{ do: 'set', at: 'moves/s02.field/tall/y', to: 1000 }] }, ctx(t.root)); assert.match(moved.text, /npx studio stills mini --scene s02/); assert.doesNotMatch(moved.text, /--scene s01/);
    n = events().length;
    const photo = await runCommand('shoot', { film: 'mini', ids: ['kopf'] }, ctx(t.root)); assert.ok(photo.ok, photo.text); good(photo.pictures); assert.equal(events().length, n + 1);
    assert.match(photo.text, /^kopf: kopf\.png, 1280 x \d+, not used in a scene yet\. Its words: "Übersicht" \(no fact named\)$/m); assert.match(photo.text, /^Name the fact for kopf in assets\/shots\.json/m); assert.match(photo.text, /"hide"/);
    const none = await runCommand('shoot', { film: 'mini', ids: ['fuss'] }, ctx(t.root)); assert.equal(none.ok, false); assert.equal(events().length, n + 1, 'nothing happened, so there is nothing to log');
    // Without words there is nothing to prove, and a page that does not fit into its window is only seen by whoever compares. A photo that nothing shows any more would lie there for good.
    writeFileSync(join(t.dir, 'assets', 'alt.png'), screen(8, 8)); const others = await runCommand('shoot', { film: 'mini', ids: ['grund', 'breit'] }, ctx(t.root)); assert.ok(others.ok, others.text);
    assert.match(others.text, /^grund: grund\.png, 300 x 100, not used in a scene yet\.$/m); assert.doesNotMatch(others.text, /^Name the fact/m); assert.match(others.text, /^Not complete: "breit" shows only 640 of 900 pixels/m); assert.doesNotMatch(others.text, /Not complete: "grund"/); assert.match(others.text, /^Not used any more: alt\.png\. /m);
  });

  // Both were found by following the advice word for word: one sent the reader to a scene without a fault, the other to a place that the app covers.
  it('advice about the words of a photo leads to the photo, and look gives the same advice as check', async () => {
    const q = await makeRoot(), file = join(q.dir, 'scenes', 's01.js'), code = readFile(file), at = "k.put('screen', 0, -more, k.pick(840, 900));"; assert.ok(code.includes(at));
    writeFileSync(file, code.replace(at, `${at.slice(0, -1)}.box('Neue Anfrage');`));
    const unknown = await runCommand('look', { film: 'mini', at: [1], format: 'tall' }, ctx(q.root)); assert.equal(unknown.ok, false); assert.match(unknown.text, /^Fix: npx studio shoot mini screen$/m);
    // The headline lies on a line of the photo. The nearest free place is above it, but there the app covers the picture, so both send it further down.
    writeFileSync(file, code.replace("m = k.mo('s01.screen', t)", "m = { ...k.mo('s01.screen', t), y: 560 }").replace("...k.mo('s01.place', t), o: 1", "...k.mo('s01.place', t), y: 340, o: 1"));
    const row = (i: number) => ({ text: `Zeile ${i} aus der Liste`, at: [20, 130, 200, 300, 400].map(x => [x, 20 + i * 60, 90, 40]), colors: [['#101828', '#ffffff']] });
    writeFileSync(join(q.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [0, 1, 2].map(row) } }));
    const lower = async (command: string, input: object) => +(/lies on "Zeile 0 .*\n *Fix: The nearest place without words is (\d+) px lower: move it there/.exec((await runCommand(command, { film: 'mini', format: 'tall', ...input }, ctx(q.root))).text)?.[1] ?? NaN);
    const [checked, looked] = [await lower('check', {}), await lower('look', { at: [1] })]; assert.ok(Math.abs(checked - looked) <= 2, `check says ${checked} px, look ${looked}`);          // they measure at two sizes, so a pixel may be between them
    await q.done();
  });

  // What is clicked and typed in the studio counts as done by the person. A tool that photographs it could write notes in their name, and choose the PIN where nobody has one yet.
  it('nothing is photographed in the studio itself', async () => {
    const film = await makeRoot(), home = join(film.root, 'home'), page = createServer((req, res) => { if (req.url === '/weiter') res.writeHead(302, { location: away }).end(); else res.setHeader('content-type', 'text/html').end(`<!doctype html><title>Produkt</title><h1>Produkt</h1><a href="${away}">Zum Studio</a>`); }); mkdirSync(home); let away = '';
    await new Promise<void>(ok => { page.listen(0, '127.0.0.1', ok); });
    const studio = await startStudio(film.root, { home, port: 4870 }), port = new URL(studio.url).port, shot = async (url: string, steps: object[] = []) => { writeFileSync(join(film.dir, 'assets', 'shots.json'), toText({ version: 1, shots: [{ id: 'bild', url, size: [800, 600], scale: 1, steps }] })); return runCommand('shoot', { film: 'mini' }, ctx(film.root)); };
    try {
      for (const host of ['localhost', '127.0.0.1']) { const r = await shot(`http://${host}:${port}/?film=mini`, [{ type: 'Von wem?', into: 'textarea' }, { press: 'Enter' }]); assert.equal(r.ok, false, host); assert.match(r.text, /"bild" is the studio itself/); assert.match(r.text, /\nFix: /); }
      assert.equal(openNotes(film.root, 'mini').length, 0); assert.ok(!existsSync(join(film.dir, 'assets', 'bild.png')));
      // Neither may a page of somebody else lead there.
      const product = `http://localhost:${(page.address() as AddressInfo).port}`; away = `http://localhost:${port}/?film=mini`;
      const sent = await shot(`${product}/weiter`); assert.equal(sent.ok, false); assert.match(sent.text, /answers with 403.*not photographed/s);
      const led = await shot(`${product}/`, [{ click: 'a' }, { type: 'Von wem?', into: 'textarea' }, { press: 'Enter' }]); assert.equal(led.ok, false, led.text); assert.match(led.text, /not photographed/); assert.equal(openNotes(film.root, 'mini').length, 0);
      const other = await shot(`${product}/`); assert.ok(other.ok, other.text); if (process.getuid?.() === 0) assert.match(other.text, /^This system does not allow the sandbox of the browser/m);       // for root it never starts
    } finally { page.closeAllConnections(); page.close(); await studio.close(); await film.done(); }
  });

  it('the product page begins with a command of the same list, and leaves one line in the log as well', async () => {
    const n = events().length, early = await runCommand('site', { film: 'mini' }, ctx(t.root, 'copilot'));
    assert.equal(early.ok, false); assert.match(early.text, /\nFix: npx studio site mini new/); assert.equal(events().length, n);
    const made = await runCommand('site', { film: 'mini', do: 'new' }, ctx(t.root, 'copilot'));
    assert.ok(made.ok, made.text); assert.equal(events().length, n + 1); assert.equal(events().at(-1)!.who, 'copilot'); assert.match(made.text, /\n\nNext: \S/);
  });
});

describe('commands: checks, draft and review', { timeout: 900_000 }, () => {
  let t: TestRoot;
  before(async () => { t = await makeRoot(); });
  after(() => t.done());
  const events = (): StudioEvent[] => readEvents(t.root, 'mini'), run = (name: string, input: object, who: Ctx['who'] = 'claude-code') => runCommand(name, { film: 'mini', ...input }, ctx(t.root, who));
  const first = (r: Result): string => r.text.split('\n')[0]!, scene = () => join(t.dir, 'scenes', 's02.js');

  it('a red check says FAILED first, then second, reason and fix, and shows the place', async () => {
    const code = readFile(scene()), n = events().length;
    writeFileSync(scene(), code.replace(/draw\(t, k\)\s*\{/, '$& k.fill(40, 40, 120, 120, 0, "#ff00aa");'));
    try {
      const r = await run('check', { format: 'tall' }), d = r.data as { code: string; text: string; fix: string; checks: { format: string; checks: { id: string; state: string }[] }[] };
      assert.equal(r.ok, false); assert.match(first(r), /^FAILED: tall \d+ green, \d+ red \(.*kit.*\)/); assert.equal(d.code, 'check-failed'); assert.equal(d.text, first(r));
      assert.equal(d.checks[0]!.checks.length, 10); assert.equal(d.checks[0]!.checks.find(c => c.id === 'kit')!.state, 'bad');
      for (let i = 1; i <= 10; i++) assert.match(r.text, new RegExp(`^ ?${i} (ok|RED|open) `, 'm'));
      assert.match(r.text, /RED .*brand kit[\s\S]*?#ff00aa[\s\S]*?Fix: /i);
      assert.ok(r.pictures?.length === 1 && existsSync(r.pictures[0]!.path)); assert.match(r.pictures[0]!.caption, /Where the checks found something/);
      const kept = JSON.parse(readFile(join(t.dir, 'out', 'mini-tall-de.checks.json'))) as { made: string; at: string; checks: unknown[] };
      assert.equal(kept.made, await sourcePrint(readProject(t.root, 'mini'), 'de', 'tall')); assert.ok(Date.now() - Date.parse(kept.at) < 600_000); assert.equal(kept.checks.length, 10);
      assert.equal(events().length, n + 1); assert.match(events().at(-1)!.text, /^Checked \(de\): tall \d+ green/);
    } finally { writeFileSync(scene(), code); }
  });

  it('a plan with a mistake names the mistake, not the error it leads to, and also what is only not there yet', async () => {
    const plan = readFile(join(t.dir, 'script.json')), code = readFile(scene());
    change<Script>(join(t.dir, 'script.json'), s => { s.cues[0]!.at.de = 'l1:nirgends'; }); rmSync(scene());
    try {
      const r = await run('check', { format: 'tall' }); assert.equal(r.ok, false); assert.match(first(r), /^FAILED: 1 rule broken/); assert.match(r.text, /nirgends/); assert.match(r.text, /Next: /);
      for (const x of [r, await run('show', {})]) { assert.match(x.text, /scenes\/s02\.js does not exist yet\. .*scenes\.md shows how/); assert.doesNotMatch(x.text, /only a hint/); }
    } finally { writeFileSync(join(t.dir, 'script.json'), plan); writeFileSync(scene(), code); }
  });

  // One assistant cuts the text of an error after about 11,000 characters, and then the end with the next step is lost.
  it('counts what is left out', () => {
    const items = (n: number, last?: string) => [...Array.from({ length: n }, (_, i) => ({ text: `place ${i + 1}`, fix: 'move it' })), ...(last ? [{ text: last, fix: 'first these' }] : [])];
    const rows = (list: { text: string; fix: string }[]) => checkRows({ checks: [{ n: 4, id: 'read', name: 'Can be read', state: 'bad', found: 'x', items: list }] }).slice(1).map(x => x.trim());
    assert.deepEqual(rows(items(2)), ['place 1', 'Fix: move it', 'place 2', 'Fix: move it']); assert.equal(rows(items(6)).at(-1), 'and 1 more place');
    assert.equal(rows(items(12, 'and 7 more')).at(-1), 'and 14 more places'); assert.equal(rows(items(3, 'and 7 more')).at(-1), 'and 7 more places'); assert.equal(rows(items(3, 'and 7 more')).length, 7);
  });

  it('a plan with very many mistakes still fits into one answer', async () => {
    const film = await makeRoot();
    try {
      change<Script>(join(film.dir, 'script.json'), s => { for (let i = 0; i < 150; i++) s.cues.push({ id: `cue-${i}`, at: { de: `l${i}:nirgends`, en: `l${i}:nowhere` } }); });
      const r = await runCommand('check', { film: 'mini', format: 'tall' }, ctx(film.root)); assert.equal(r.ok, false); assert.ok(r.text.length < 8000, `${r.text.length} characters`);
      assert.match(r.text, /^FAILED: \d+ rules broken/); assert.match(r.text, /and \d+ more: npx studio show mini --part problems/); assert.match(r.text, /\nNext: /);
    } finally { await film.done(); }
  });

  it('export makes a draft, checks exactly this file and leaves one line in the log', async () => {
    const no = await run('export', { format: 'tall' }); assert.equal(no.ok, false); assert.match(no.text, /the plan/); assert.match(no.text, /Only the person can do this/);
    const made = await run('new', { film: 'kurz', from: 'empty' }); assert.ok(made.ok, made.text);                                                 // three seconds are long enough for this
    const log = (): StudioEvent[] => readEvents(t.root, 'kurz'), n = log().length, said: string[] = [], r = await runCommand('export', { film: 'kurz', format: 'tall', ahead: true }, ctx(t.root, 'copilot', said)), file = join(t.root, 'projects', 'kurz', 'out', 'kurz-tall-de-draft.mp4');
    assert.ok(existsSync(file), r.text); assert.ok(r.text.includes('projects/kurz/out/kurz-tall-de-draft.mp4')); assert.match(r.text, /^ ?6 ok .*-1[34]\.\d LUFS/m); assert.match(r.text, /Made ahead, without .*the plan.*npx studio check kurz/);
    assert.equal(r.ok, !/ RED /.test(r.text)); assert.match(first(r), r.ok ? /^The draft is there: tall/ : /^FAILED: the draft is there/);
    assert.equal((JSON.parse(readFile(file.replace('.mp4', '.checks.json'))) as { print: string }).print, (JSON.parse(readFile(file.replace('.mp4', '.json'))) as { print: string }).print);
    assert.equal(log().length, n + 1); assert.equal(log().at(-1)!.role, 'cuts'); assert.equal(log().at(-1)!.who, 'copilot'); assert.ok(said.some(x => /pictures/.test(x)));
    const later = await run('op', { film: 'kurz', ops: [{ do: 'set', at: 'volume/music', to: 0.33 }] }); assert.match(later.text, /The draft \(tall, de\) shows the film from before/);
  });

  it('the reviewer sees no code', async () => {
    const n = events().length, r = await run('review', { format: 'tall' }), { dir, round } = r.data as { dir: string; round: number };
    assert.ok(r.ok, r.text); assert.equal(round, 1); assert.equal(dir, join(t.dir, 'out', 'review', 'tall-de-1')); assert.ok(r.text.includes(join(dir, 'task.md'))); assert.equal(events().length, n + 1);
    // It also has to go on where no agent can be started, and where nobody is there.
    for (const w of [/If your program cannot start one, ask the person to open a new chat and to give it only that line\./, /If nobody is there, look at everything in the folder yourself, .*repair what you find\. .*tell the person that this look is still missing\./]) assert.match(r.text, w);
    const at = /--answer "@([^"]+)"/.exec(r.text)![1]!; assert.equal(at, 'projects/mini/out/answer.txt', 'a place that git leaves alone'); writeFileSync(join(t.root, at), 'Nichts gefunden.');
    assert.equal((parseArgs(command('review'), ['mini', '--format', 'tall', '--answer', `@${at}`], t.root) as { answer: string }).answer, 'Nichts gefunden.');
    const files = readdirSync(dir), pictures = files.filter(f => /\.(png|jpg)$/.test(f)), task = readFile(join(dir, 'task.md')), paper = readFile(join(dir, 'film.md'));
    assert.equal(files.length, pictures.length + 2); assert.ok(pictures.length >= 5 && pictures.length <= 14, `${pictures.length} pictures`);
    for (const kind of [/whole-film/, /changes/, /scene-s01/, /scene-s02/, /sound/]) assert.ok(pictures.some(f => kind.test(f)), String(kind));
    for (const f of pictures) { const file = join(dir, f); assert.ok(statSync(file).size <= LIMIT.bytes, f); for (const v of sizeOf(file)) assert.ok(v <= LIMIT.edge, f); assert.ok(task.includes(file), `task.md does not name ${f}`); }
    assert.ok(task.includes(join(dir, 'film.md')));
    for (const text of [task, paper, r.text]) assert.doesNotMatch(text, /\bs\d\d\.js|scenes[\\/]|script\.json|edit\.json/);
    for (const w of [/second \| place \| problem/, /sure, likely or unsure/, /must, should or could/, /round 1 of 2/, /the app covers its edges .*227 px at the right \(only below y 1152, above that 65 px\), 672 px at the bottom/]) assert.match(task, w);
    assert.doesNotMatch(paper, /Words in the photos/);
    assert.doesNotMatch(task + paper, /undefined|not recorded yet/);
    // 'place' appears with the word "alles" and stays until the change of scene.
    for (const w of [/## Brief/, /F1: /, /Alles an einem Ort\./, /^- \d+(\.\d+)? to 3 s, s01, headline: "Alles an einem Ort\." \(F1\)/m, /^- \d+(\.\d+)? to \d+(\.\d+)? s, s02: "Per Frage durchsuchbar\."/m, /10\. .*: (ok|bad|open)/, /LUFS/, /dB over the music/]) assert.match(paper, w);

    // What a check says to the one who repairs names files and commands. The reviewer reads what is wrong, and nothing of that.
    const file = join(t.dir, 'out', 'mini-tall-de.checks.json'), old = readFile(file);
    change<{ checks: { n: number; state: string; items: object[] }[] }>(file, s => { Object.assign(s.checks.find(c => c.n === 5)!, { state: 'bad', items: [{ key: 'x', text: 'The word "Alles" is too small. It stands in scenes/s01.js. Then run npx studio check mini.', fix: 'Write 40 into edit.json.' }] }); });
    const list = join(t.dir, 'assets', 'assets.json'), photos = readFile(list), words = join(t.dir, 'assets', 'words.json'); change<{ assets: { fact?: string }[] }>(list, a => { a.assets[0]!.fact = 'F1'; });
    writeFileSync(words, toText({ version: 1, photos: { screen: ['Angebot 42', 'Neu', 'Neu'].map((text, i) => ({ text, at: text.split(' ').map((_, j) => [240 + j * 60, 190 + i * 70, 50, 18]) })) } }));
    const made = await sourcePrint(readProject(t.root, 'mini'), 'de', 'tall'); change<{ made: string; checks: { n: number; hints?: object[] }[] }>(file, s => { s.made = made; s.checks.find(c => c.n === 4)!.hints = [{ text: 'Nobody can read the photo.', fix: 'k.crop' }]; });
    try {
      const again = await run('review', { format: 'tall' }), text = readFile(join((again.data as { dir: string }).dir, 'film.md')); assert.ok(again.ok, again.text); assert.equal((again.data as { round: number }).round, 1);
      assert.match(text, /^  - The word "Alles" is too small\.$/m); assert.doesNotMatch(text, /npx |\.js\b|\.json\b/);
      assert.match(text, /## Words in the photos[\s\S]*^- \d+(\.\d+)? to \d+(\.\d+)? s, s01, photo "screen": "Angebot 42", "Neu" \(F1\)$/m); assert.match(text, /^  - To look at: Nobody can read the photo\.$/m);
    } finally { writeFileSync(file, old); writeFileSync(list, photos); rmSync(words); }
  });

  it('what the reviewer says is kept, and after two rounds a person decides', async () => {
    const said = `| Sekunde | Stelle | Problem | Sicherheit | Gewicht | kleinste Änderung |
|---|---|---|---|---|---|
| 1,5 s | s01, **Überschrift** | Der letzte Buchstabe ist abgeschnitten. | sure | must | Kleiner setzen |
2. 0 | ganzer Film | Zu leise | unsicher | könnte | Musik lauter | oder schneller

Verdict: Ein Text ist nicht lesbar.`;
    const unread = await run('review', { format: 'wide', answer: 'Alles gut.' }); assert.equal(unread.ok, false); assert.match(unread.text, /pictures have not been made/);
    const r = await run('review', { format: 'tall', answer: said }), e = events().at(-1)!;
    assert.ok(r.ok, r.text); assert.match(r.text, /Round 1 of 2/); assert.match(r.text, /1\. must, sure, second 1\.5, s01, Überschrift: Der letzte Buchstabe/); assert.match(r.text, /npx studio review mini --format tall/);
    assert.equal(e.role, 'review'); assert.match(e.text, /Ein Text ist nicht lesbar\./); assert.match(e.text, /1\.5 s, s01, Überschrift: Der letzte Buchstabe ist abgeschnitten\. \(must, sure\)/);
    assert.deepEqual((e.to as { faults: unknown[] }).faults, [
      { at: 1.5, where: 's01, Überschrift', problem: 'Der letzte Buchstabe ist abgeschnitten.', sure: 'sure', weight: 'must', fix: 'Kleiner setzen' }, { at: 0, where: 'ganzer Film', problem: 'Zu leise', sure: 'unsure', weight: 'could', fix: 'Musik lauter | oder schneller' },
    ]);
    const short = (await run('show', {})).text, long = (await run('show', { part: 'log' })).text;
    assert.match(short, /: Reviewer, round 1 \(tall, de\): 2 faults\. Ein Text ist nicht lesbar\.\n/); assert.doesNotMatch(short, /abgeschnitten/); assert.match(long, /abgeschnitten/);
    const second = await run('review', { format: 'tall' }), { dir } = second.data as { dir: string };
    assert.match(second.text, /round 2 of 2/); assert.match(dir, /tall-de-2$/); assert.match(readFile(join(dir, 'film.md')), /Reported in round 1[\s\S]*abgeschnitten/); assert.match(readFile(join(dir, 'task.md')), /What was reported in round 1/);
    const last = await run('review', { format: 'tall', answer: 'Nichts spricht dagegen, diesen Film zu zeigen.' }); assert.ok(last.ok, last.text); assert.match(last.text, /no faults/); assert.match(last.text, /last round/);
    for (const input of [{}, { answer: 'Noch etwas.' }]) { const third = await run('review', { format: 'tall', ...input }); assert.equal(third.ok, false); assert.equal((third.data as { code: string }).code, 'enough'); assert.match(third.text, /person/); }
    await addNote(t.root, 'mini', 'Bitte noch ein Blick auf den Schluss.');
    assert.equal(roundOf(readProject(t.root, 'mini'), 'tall', 'de'), 1, 'the person has decided something, so it begins again');
  });

  it('an answer in another form is not swallowed', () => {
    const wrong = (text: string, ...parts: RegExp[]) => assert.throws(() => readAnswer(text), (e: Error & { fix?: string }) => { for (const x of parts) assert.match(`${e.message}\n${e.fix}`, x); return true; }, text);
    wrong('Fazit: gut\n3 | s01 | zu klein | vielleicht | must | größer', /Line 2/, /"vielleicht" where it needs sure, likely, unsure/); wrong('3 | s01 | zu klein | sure', /Line 1 .* 4 parts instead of 6/, /second \| place/); wrong('  \n', /empty/); wrong('answer.txt', /--answer "@answer\.txt"/);
    assert.deepEqual(readAnswer('## Verdict\nNothing keeps this film from being shown.').faults, []); assert.equal(readAnswer('1:05 | s09 | x | likely | should | y\nok').faults[0]!.at, 65);
  });
});

describe('commands: this computer', { timeout: 300_000 }, () => {
  let t: TestRoot;
  before(async () => { t = await makeRoot(); });
  after(() => t.done());

  it('doctor names every part and the one step that helps', async () => {
    const r = await runCommand('doctor', {}, ctx(t.root)), { parts } = r.data as { parts: { name: string; state: string; needed: boolean; fix?: string }[] };
    assert.equal(r.ok, parts.every(p => p.state === 'ok' || !p.needed)); assert.ok(parts.length >= 6);
    for (const p of parts) { assert.ok(r.text.includes(p.name)); if (p.state !== 'ok') assert.ok(r.text.includes(`Fix: ${p.fix}`)); }
    assert.match(r.text.split('\n').at(-1)!, /^Next: npx studio|^Next: npm ci/);
  });

  const python = findTool('python'), spoken = python && isHere(VOICE_LIST['de_DE-thorsten-medium']!) ? false : 'no voice on this computer';
  it('voice says how long a line is, how much room is left and what it reads', { skip: spoken }, async () => {
    const no = await runCommand('voice', { film: 'mini', lang: 'de' }, ctx(t.root)); assert.equal(no.ok, false); assert.match(no.text, /the plan/);
    change<Script>(join(t.dir, 'script.json'), s => { s.lines[0]!.text.de = 'KI an einem Ort.'; s.cues[0]!.at.de = 'l1:ort'; });
    const n = readEvents(t.root, 'mini').length, r = await runCommand('voice', { film: 'mini', lang: 'de', line: ['l1'], ahead: true }, ctx(t.root));
    assert.ok(r.ok, r.text); assert.match(r.text, /^l1 changed, \d\.\d\d s, \d\.\d\d s left: "KI an einem Ort\."/m); assert.match(r.text, /read as: KI \[/); assert.doesNotMatch(r.text, /^l2 /m); assert.match(r.text, /\nNext: /); assert.doesNotMatch(r.text, /spelled for the voice/);
    // The words above the sounds are those of the text, also where the voice reads another spelling. Without this line it looks as if that was not used.
    change<Script>(join(t.dir, 'script.json'), s => { s.lines[0]!.say = { de: 'Ka-I an einem Ort.' }; }); const spelled = await runCommand('voice', { film: 'mini', lang: 'de', line: ['l1'], ahead: true }, ctx(t.root));
    const both = /: "KI an einem Ort\."\n +spelled for the voice: "Ka-I an einem Ort\."\n +read as: KI \[/; assert.ok(spelled.ok, spelled.text); assert.match(spelled.text, both);
    const kept = await runCommand('voice', { film: 'mini', lang: 'de', line: ['l1'], ahead: true }, ctx(t.root)); assert.match(kept.text, /^l1 kept, /m); assert.match(kept.text, both, 'also when nothing is recorded anew: an assistant asks a second time to compare them');
    assert.ok(readEvents(t.root, 'mini').length > n);
  });

  it('open prints its address and ends when somebody stops it', async () => {
    const child = spawn(process.execPath, [join(STUDIO, 'cli', 'studio.mjs'), 'open', 'mini'], { cwd: t.root, env: PERSON }); let said = '';
    const ended = new Promise<number | null>(ok => { child.on('close', ok); });
    try {
      await new Promise<void>((ok, bad) => { for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (x: string) => { said += x; if (/studio: ready \S+\n/.test(said)) ok(); }); child.on('close', () => bad(new Error(said))); });
      const address = /studio: ready (\S+)/.exec(said)![1]!; assert.match(address, /^http:\/\/localhost:\d+\/\?film=mini$/);
      const page = await fetch(address); assert.equal(page.status, 200); await page.text();
      child.kill('SIGTERM'); assert.equal(await ended, 0, said);
    } finally { child.kill('SIGKILL'); await ended; }
    const wrong = await cli(t.root, ['open', 'mni']); assert.equal(wrong.code, 1); assert.match(wrong.out, /Did you mean "mini"\?/);
  });

  // A program that never ends would keep the chat waiting until the assistant gives up.
  it('an assistant gets the address, or is told how the studio is started, and never waits', async () => {
    const http = createServer((_, a) => { a.end(JSON.stringify({ root: realRoot(t.root) })); }); await new Promise<void>(ok => { http.listen(0, '127.0.0.1', ok); }); const { port } = http.address() as AddressInfo;
    try {
      for (const who of ['claude-code', 'copilot', 'assistant'] as const) { const r = await runCommand('open', { film: 'mini', port }, ctx(t.root, who)); assert.ok(r.ok, r.text); assert.match(r.text, new RegExp(`^The studio is running: http://localhost:${port}/\\?film=mini$`, 'm')); assert.match(r.text, /\nNext: .*person/); }
      assert.match((await runCommand('open', { port }, ctx(t.root))).text, new RegExp(`http://localhost:${port}/$`, 'm'));
    } finally { http.closeAllConnections(); await new Promise(r => http.close(r)); }
    const no = async (name: string, input: object): Promise<{ code: string; text: string; fix: string }> => { const r = await runCommand(name, input, ctx(t.root)); assert.equal(r.ok, false); return r.data as never; };
    const closed = await no('open', { film: 'mini', port }); assert.equal(closed.code, 'not-running'); assert.match(closed.text, /not running/); assert.match(closed.fix, /"studio: open".*background: npx studio open mini --stay$/);
    const phone = await no('phone', { film: 'mini' }); assert.equal(phone.code, 'not-running'); assert.match(phone.fix, /terminal of their own: npx studio phone mini\..*background: npx studio phone mini --stay$/);
    assert.match((await no('open', { film: 'mni', port })).text, /mni/);
  });

  it('with --stay it runs for an assistant, too, in the background', async () => {
    const child = spawn(process.execPath, [join(STUDIO, 'cli', 'studio.mjs'), 'open', '--stay'], { cwd: t.root, env: { ...PERSON, AI_AGENT: 'claude-code' } }); let said = ''; const ended = new Promise<number | null>(ok => { child.on('close', ok); });
    try { await new Promise<void>((ok, bad) => { for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (x: string) => { said += x; if (/studio: ready \S+\n/.test(said)) ok(); }); child.on('close', () => bad(new Error(said))); }); child.kill('SIGTERM'); assert.equal(await ended, 0, said); } finally { child.kill('SIGKILL'); await ended; }
  });
});

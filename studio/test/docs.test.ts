// CAPABILITIES, STATUS, CHANGELOG and README say what is true. Only where these documents exist: another repository can hold the same studio without them.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { COMMANDS } from '../commands/index.ts';
import { ICONS } from '../engine/icons.ts';
import { PRESETS } from '../engine/presets.ts';

const root = resolve(import.meta.dirname, '../..'), at = (f: string) => join(root, f), read = (f: string) => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n');
const DOCS = ['README.md', 'CAPABILITIES.md', 'STATUS.md', 'CHANGELOG.md'], skip = DOCS.some(f => f !== 'README.md' && existsSync(at(f))) ? false : 'this repository has no such documents';
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], TOOLS = COMMANDS.filter(c => c.tool).length;
/** A list that stands in the code and is not handed out: the text between two marks, and what is a name in it. */
const listIn = (file: string, from: string, to: string, name: RegExp): string[] => { const s = read(file), a = s.indexOf(from); assert.ok(a >= 0, `${file} has no "${from}" any more`); return [...s.slice(a + from.length, s.indexOf(to, a + from.length)).matchAll(name)].map(m => m[1]!); };
const FILM = (): string[] => listIn('studio/checks/run.ts', 'const NAMES: Record<Check[\'id\'], string> = {', '\n};', /(\w+): '/g), PAGE = (): string[] => [...read('studio/site/check.ts').matchAll(/^ {2}(\w+): \{ name: '/gm)].map(m => m[1]!);
/** Every number that a document gives for something, as a word or in digits. */
const says = (file: string, what: RegExp, n: number): void => { const all = [...read(file).matchAll(what)].map(m => m[1]!.toLowerCase()); assert.ok(all.length, `${file} does not say ${what} any more`); assert.deepEqual(all.map(x => (WORDS.includes(x) ? WORDS.indexOf(x) : Number(x))), all.map(() => n), `${file}: ${what}`); };
/** GitHub's name of a headline. */
const anchors = (text: string): Set<string> => new Set([...text.matchAll(/^#+ (.+)$/gm)].map(m => m[1]!.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-')));

describe('the documents of the repository', { skip }, () => {
  it('CAPABILITIES names what the code has, and nothing else', () => {
    const text = read('CAPABILITIES.md'), lines = text.split('\n');
    const same = (what: string, begin: string, names: string[]) => {
      const own = lines.filter(l => l.startsWith(begin)); assert.equal(own.length, 1, `CAPABILITIES.md: one line has to begin with "${begin}"`); assert.ok(names.length > 2, what);
      assert.deepEqual([...own[0]!.matchAll(/`([^`]+)`/g)].map(m => m[1]!).sort(), [...names].sort(), `CAPABILITIES.md and the code name different ${what}`);
    };
    same('movements', '- **Movements**', Object.keys(PRESETS)); same('places', '**Places it knows**', Object.keys(JSON.parse(read('studio/places.json')) as object));
    same('ready-made scenes', '- **Ready-made scenes**', readdirSync(at('studio/patterns')).filter(f => f.endsWith('.js') && f !== 'shared.js').map(f => f.slice(0, -3)));
    same('effects', '- Effects:', listIn('studio/project/problems.ts', 'const EFFECT_KINDS = [', ']', /'(\w+)'/g)); same('music', '- Music is built', listIn('studio/project/problems.ts', 'const LAYERS = [', ']', /'(\w+)'/g));
    same('sections of a page', '- Kinds of sections:', listIn('studio/site/page.ts', 'const KINDS = {', '\n};', /^ {2}(\w+):/gm));
    assert.deepEqual([...text.matchAll(/^\| (\d+) \| `(\w+)` \|/gm)].map(m => [Number(m[1]), m[2]]), FILM().map((id, i) => [i + 1, id]), 'the table of checks');
    const icons = /^- \*\*(\d+) icons\*\*[^:]*: ([a-z ]+)$/m.exec(text)!; assert.deepEqual([Number(icons[1]), icons[2]!.split(' ').sort()], [Object.keys(ICONS).length, Object.keys(ICONS).sort()]);
    const rows = [...text.matchAll(/^\| `(\w+)` \| .+ \| (yes)? ?\|$/gm)].map(m => [m[1], !!m[2]]); assert.deepEqual(rows, COMMANDS.map(c => [c.name, c.tool]), 'the table of commands');
  });

  it('the numbers are those of the code', () => {
    says('CAPABILITIES.md', /with (\w+) characters/g, Object.keys(PRESETS).length); says('CAPABILITIES.md', /(\w+) checks of a film/g, FILM().length); says('CAPABILITIES.md', /(\w+) checks of its own/g, PAGE().length);
    says('CAPABILITIES.md', /up to (\d+) minutes/g, Number(/const LONGEST = (\d+)/.exec(read('studio/project/problems.ts'))![1]) / 60);
    says('README.md', /(\d+) tools/g, TOOLS); says('README.md', /(\w+) checks measure/g, FILM().length); says('STATUS.md', /(\d+) tools/g, TOOLS); says('STATUS.md', /(\w+) checks for the film/g, FILM().length); says('STATUS.md', /, (\w+) for the page/g, PAGE().length); says('STATUS.md', /tests in (\d+) files/g, readdirSync(at('studio/test')).filter(f => f.endsWith('.test.ts')).length);
    const { engines, scripts } = JSON.parse(read('package.json')) as { engines: { node: string }; scripts: Record<string, string> }, node = /22 \(([\d.]+) or newer\) or ([\d.]+) and newer/.exec(read('README.md')); assert.ok(node, 'README.md: which Node');
    assert.equal(`^${node[1]} || >=${node[2]}`, engines.node, 'README.md: which Node');
    for (const f of [...DOCS, 'AGENTS.md', 'studio/README.md']) for (const [, name] of read(f).matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[name!], `${f} names "npm run ${name}", which does not exist`);
  });

  it('README names every command, and all links lead somewhere', () => {
    const text = read('README.md'); assert.deepEqual(COMMANDS.map(c => c.name).filter(n => n !== 'mcp' && !new RegExp(`npx studio ${n}\\b`).test(text)), []);
    for (const f of [...DOCS, 'AGENTS.md', 'SECURITY.md', 'studio/README.md', 'docs/facts.md']) for (const [, to] of read(f).matchAll(/\]\((?!https?:)([^)\s]+)/g)) {
      const [file, mark] = to!.split('#') as [string, string?], there = file ? join(dirname(f), file) : f; assert.ok(existsSync(at(there)), `${f} links to ${to}, which does not exist`);
      if (mark) assert.ok(anchors(read(there)).has(mark), `${f} links to ${to}, but there is no such headline`);
    }
    // Only what begins with a folder of this repository: "rhasspy/piper-voices" is a name on another server.
    for (const [, path] of read('NOTICE').matchAll(/(?<=^|\s)((?:[\w.-]+\/)+[\w.-]*)(?=[\s,)]|\.?$)/gm)) assert.ok(!existsSync(at(path!.split('/')[0]!)) || existsSync(at(path!.replace(/\.$/, ''))), `NOTICE names ${path}, which does not exist`);
  });

  it('all of them speak of the version that lies here, and nothing is still to be filled in', () => {
    const { version } = JSON.parse(read('studio/package.json')) as { version: string }, log = read('CHANGELOG.md'), all = [...log.matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm)];
    assert.equal(all[0]?.[1], version, 'CHANGELOG.md: the newest version'); assert.match(log, /^## \[Unreleased\]$/m); assert.equal(new Set(all.map(m => m[1])).size, all.length);
    for (const f of ['STATUS.md', 'CAPABILITIES.md']) assert.ok(read(f).includes(`ersion ${version}`), `${f} does not name version ${version}`);
    assert.equal((JSON.parse(read('package.json')) as { version: string }).version, version, 'package.json'); assert.equal((JSON.parse(read('package-lock.json')) as { version: string }).version, version, 'package-lock.json');
    for (const f of [...DOCS, 'studio/README.md']) assert.doesNotMatch(read(f), /^[A-Z]{3,}$|\b(?:TODO|TBD|FIXME|XXX)\b/m, `${f} has a place that nobody has filled in`);
  });
});

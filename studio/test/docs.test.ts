// CAPABILITIES, STATUS, CHANGELOG and README say what is true. Only where these documents exist: another repository can hold the same studio without them.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { COMMANDS } from '../commands/index.ts';
import { ICONS } from '../engine/icons.ts';
import { PRESETS } from '../engine/presets.ts';

const root = resolve(import.meta.dirname, '../..'), at = (f: string) => join(root, f), read = (f: string) => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n');
const DOCS = ['README.md', 'CAPABILITIES.md', 'STATUS.md', 'CHANGELOG.md'], skip = DOCS.every(f => existsSync(at(f))) ? false : 'this repository has no such documents';
/** A list that stands in the code and is not handed out: the text between two marks, and what is a name in it. */
const listIn = (file: string, from: string, to: string, name: RegExp): string[] => { const s = read(file), a = s.indexOf(from); assert.ok(a >= 0, `${file} has no "${from}" any more`); return [...s.slice(a + from.length, s.indexOf(to, a + from.length)).matchAll(name)].map(m => m[1]!); };

describe('the documents of the repository', { skip }, () => {
  it('CAPABILITIES names everything that the code has', () => {
    const text = read('CAPABILITIES.md'), named = new Set([...text.matchAll(/`([^`\n]+)`/g)].map(m => m[1]!)), lacks = (what: string, names: string[]) => { assert.ok(names.length > 2, what); assert.deepEqual(names.filter(n => !named.has(n)), [], `CAPABILITIES.md does not name these: ${what}`); };
    lacks('movements', Object.keys(PRESETS)); lacks('places', Object.keys(JSON.parse(read('studio/places.json')) as object));
    lacks('ready-made scenes', readdirSync(at('studio/patterns')).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)));
    lacks('effects', listIn('studio/project/problems.ts', 'const EFFECT_KINDS = [', ']', /'(\w+)'/g)); lacks('music', listIn('studio/project/problems.ts', 'const LAYERS = [', ']', /'(\w+)'/g));
    lacks('checks', listIn('studio/checks/run.ts', 'const NAMES: Record<Check[\'id\'], string> = {', '\n};', /(\w+): '/g)); lacks('sections of a page', listIn('studio/site/page.ts', 'const KINDS = {', '\n};', /^ {2}(\w+):/gm));
    const icons = /^- \*\*(\d+) icons\*\*[^:]*: ([a-z ]+)$/m.exec(text)!; assert.deepEqual([Number(icons[1]), icons[2]!.split(' ').sort()], [Object.keys(ICONS).length, Object.keys(ICONS).sort()]);
    const rows = [...text.matchAll(/^\| `(\w+)` \| .+ \| (yes)? ?\|$/gm)].map(m => [m[1], !!m[2]]); assert.deepEqual(rows, COMMANDS.map(c => [c.name, c.tool]), 'the table of commands');
  });

  it('README names every command, and all links lead somewhere', () => {
    const text = read('README.md'); assert.deepEqual(COMMANDS.map(c => c.name).filter(n => n !== 'mcp' && !text.includes(`npx studio ${n}`)), []);
    for (const f of DOCS) for (const [, to] of read(f).matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) assert.ok(existsSync(at(to!)), `${f} links to ${to}, which does not exist`);
  });

  it('all of them speak of the version that lies here', () => {
    const { version } = JSON.parse(read('studio/package.json')) as { version: string }, log = read('CHANGELOG.md'), all = [...log.matchAll(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/gm)].map(m => m[1]);
    assert.equal(all[0], version, 'CHANGELOG.md: the newest version'); assert.match(log, /^## \[Unreleased\]$/m); assert.equal(new Set(all).size, all.length);
    for (const f of ['STATUS.md', 'CAPABILITIES.md']) assert.ok(read(f).includes(`ersion ${version}`), `${f} does not name version ${version}`);
    assert.equal((JSON.parse(read('package.json')) as { version: string }).version, version, 'package.json');
  });
});

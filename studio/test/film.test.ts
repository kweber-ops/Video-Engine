// The first film is the proof that all parts fit together: real screens of a program, a real voice, both formats.
// It belongs to the owner, who may change or delete it. So nothing here depends on its length, and without it there is nothing to test.
import assert from 'node:assert/strict';
import { cpSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runChecks } from '../checks/run.ts';
import { FPS, type Format } from '../engine/types.ts';
import { problems } from '../project/problems.ts';
import { readProject } from '../project/read.ts';
import { exportFilm } from '../render/export.ts';
import { makeRoot, type TestRoot } from './helpers.ts';

const FILM = 'wissensdatenbank', from = resolve(import.meta.dirname, '../../projects', FILM), skip = !existsSync(join(from, 'script.json')) && `projects/${FILM} is not here any more`;
let r: TestRoot;
before(async () => {                                                               // a copy, because an export writes into the film
  if (skip) return;
  r = await makeRoot('empty'); cpSync(resolve(import.meta.dirname, '../../brands'), join(r.root, 'brands'), { recursive: true });      // the kit it was made for
  cpSync(from, join(r.root, 'projects', FILM), { recursive: true, filter: f => !/^(?:out|site)(?:$|[\\/])/.test(relative(from, f)) });
});
after(() => r?.done());

describe('the first film', { concurrency: 1, skip }, () => {
  it('has a plan, facts and a voice without a problem', () => {
    const p = readProject(r.root, FILM);
    assert.deepEqual(problems(p, { voice: true }), []);
    for (const l of p.script.lines) assert.ok(existsSync(join(p.dir, p.timing.de!.lines[l.id]!.file)), `${l.id} has no recording`);
  });

  for (const format of ['tall', 'wide'] as Format[]) {
    it(`is ready to approve (${format})`, async () => {
      const p = readProject(r.root, FILM), draft = await exportFilm(p, { format, lang: 'de', ahead: true, say: () => {} });
      const checks = await runChecks(p, { format, lang: 'de', draft }), red = checks.filter(c => c.state === 'bad' || (c.state === 'open' && c.id !== 'still'));   // stills are open until a person has approved them
      assert.deepEqual(red.map(c => [c.name, c.found, ...c.items.map(i => i.text)]), []);
      assert.equal(checks.length, 10); assert.equal(draft.frames, Math.round(p.script.duration * FPS));
    });
  }
});

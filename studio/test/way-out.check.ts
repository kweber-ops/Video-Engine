// The way out from section 5 of the design: HyperFrames draws the same film as our own engine.
// Not part of `npm run test:studio`, because the first run loads 78 MB. Start it with `npm run test:way-out`.
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Browser } from 'playwright-core';
import { STUDIO_DIR, type StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { openBrowser, withStage } from '../render/browser.ts';
import { apart, browserFile, HYPERFRAMES, hyperframesPictures, nodeFits } from '../render/hyperframes.ts';
import { serveFolder } from '../render/shoot.ts';
import { writeStatic } from '../render/static.ts';
import { makeRoot, type TestRoot } from './helpers.ts';

const work = join(STUDIO_DIR, '..', '.studio', 'hyperframes'), MOST = 0.1;            // mean difference of all colour values, 0 to 255

describe(`way out: HyperFrames ${HYPERFRAMES}`, { skip: nodeFits() ? false : `HyperFrames needs Node 22.19 or newer, this is ${process.versions.node}`, timeout: 600_000 }, () => {
  let browser: Browser, program: string, r: TestRoot;
  before(async () => { browser = await openBrowser(); program = await browserFile(browser); r = await makeRoot(); });
  after(async () => { await browser?.close(); await r?.done(); });
  const theirs = (folder: string, seconds: number[]) => hyperframesPictures(folder, seconds, { work, browser: program });

  /** Compares the same seconds. Our own pictures have to differ from each other, otherwise a frozen film would pass too. */
  const same = async (seconds: number[], own: Buffer[], other: Buffer[]) => {
    for (let i = 1; i < own.length; i++) assert.ok((await apart(browser, own[i - 1]!, own[i]!)).mean > 2 * MOST, `seconds ${seconds[i - 1]} and ${seconds[i]} look alike, choose others`);
    for (const [i, t] of seconds.entries()) { const d = await apart(browser, own[i]!, other[i]!); assert.ok(d.mean <= MOST, `second ${t}: mean difference ${d.mean.toFixed(3)}, largest ${d.most}`); }
  };

  it('draws the smallest page', async () => {
    const folder = join(STUDIO_DIR, 'test', 'fixtures', 'way-out'), seconds = [0.5, 1.5, 2.5], web = await serveFolder(r.root, folder), page = await browser.newPage({ viewport: { width: 1080, height: 1920 } }), own: Buffer[] = [];
    try {
      await page.goto(`${web.url}/index.html`);
      for (const t of seconds) { await page.evaluate(s => (window as unknown as { __hf: { seek(t: number): void } }).__hf.seek(s), t); own.push(await page.screenshot()); }
    } finally { await page.close(); await web.close(); }
    await same(seconds, own, await theirs(folder, seconds));
  });

  for (const format of ['tall', 'wide'] as const) {
    it(`draws the film as the studio does (${format})`, async () => {
      const p = readProject(r.root, 'mini'), folder = join(r.root, `static-${format}`), seconds = [0.5, 1.5, 2.9, 4.6];
      await writeStatic(p, { lang: 'de', format, to: folder });
      const own = await withStage(p, { lang: 'de', format }, async ([s]) => { const list: Buffer[] = []; for (const t of seconds) list.push(await s!.png(t)); return list; });
      await same(seconds, own, await theirs(folder, seconds));
    });
  }

  it('says which file is missing and what is wrong in a scene', async () => {
    const folder = join(r.root, 'static-broken'), files = join(folder, 'files', 'mini');
    const says = (part: RegExp) => (e: StudioError) => { assert.equal(e.code, 'hyperframes'); assert.match(e.message, part); return true; };
    await writeStatic(readProject(r.root, 'mini'), { lang: 'de', format: 'tall', to: folder });
    writeFileSync(join(files, 'scenes', 's01.js'), "export default { id: 's01', draw() { throw new Error('oh no'); } };\n");
    await assert.rejects(theirs(folder, [1]), says(/oh no/));
    rmSync(join(files, 'assets', 'screen.png'));
    await assert.rejects(theirs(folder, [1]), says(/screen\.png/));
  });
});

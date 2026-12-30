// The product page: built once for the small film and once for the first film, then opened in the invisible browser from a sub-folder, as on a real web host.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { SIZE, type Format } from '../engine/types.ts';
import { parseArgs } from '../cli/args.ts';
import { part, site } from '../commands/site.ts';
import { pagePrint, states } from '../project/approve.ts';
import { filmFor, urlOf } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import { printFile } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { openBrowser } from '../render/browser.ts';
import { startStudio } from '../server/app.ts';
import { run, tool } from '../setup/tools.ts';
import { buildPage, exportOf, newPage, type Built } from '../site/build.ts';
import { checkPage, type Fault, type PageCheck } from '../site/check.ts';
import { withDrawing } from '../site/draw.ts';
import { leftAt, restIn, secondIn } from '../site/geometry.ts';
import { licenceOf } from '../site/licence.ts';
import { lookPage } from '../site/look.ts';
import { lengthOf, pageProblems, readPage, textsOf, type Page, type Section } from '../site/page.ts';
import { addPart, partIssues } from '../site/part.ts';
import { prepare, storeIn } from '../site/prepare.ts';
import relativeUrls from '../site/astro/integrations/relative-urls.ts';
import { cuesOf, vttOf } from '../site/subtitles.ts';
import { withVisits, type Visit, type VisitOptions } from '../site/visit.ts';
import { change, makeRoot, readFile, readPng, type TestRoot } from './helpers.ts';

const REPO = resolve(import.meta.dirname, '../..'), DESKTOP = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 };
/** The film of the owner. The studio has to work without it. */
const FIRST = join(REPO, 'projects', 'wissensdatenbank'), gone = !existsSync(join(FIRST, 'page.json')) && 'projects/wissensdatenbank is not here any more';
const says = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.stack); for (const x of parts) assert.match(`${e.message}\n${e.fix ?? ''}`, x); return true; };
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
const plain = (html: string): string => flat(html.replace(/<(script|style)[^>]*>.*?<\/\1>/gs, ' ').replace(/<\/?span[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));

/** A part as it comes from 21st.dev: Tailwind classes, a picture sign, the helper that joins classes, and state. */
const TOGGLE = `import { useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props { id: string; title: string; button: string; items: string[]; picture: { src: string; width: number; height: number } }

export default function Toggle({ id, title, button, items, picture }: Props) {
  const [on, setOn] = useState(false);
  return (
    <section id={id} className="bg-card p-[13px] text-card-foreground">
      <h2>{title}</h2>
      <ul>{items.map(i => <li key={i}>{i}</li>)}</ul>
      <button type="button" aria-pressed={on} onClick={() => setOn(!on)} className={cn('h-10', 'flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-primary-foreground')}>
        <Plus className="size-4" aria-hidden /> {button}
      </button>
      <img src={picture.src} width={picture.width} height={picture.height} alt="" loading="lazy" />
    </section>
  );
}
`;

/** What an export leaves behind, small enough for a test: the player and the subtitles do not care what the film shows. */
async function fakeDrafts(r: TestRoot): Promise<void> {
  mkdirSync(join(r.dir, 'out'), { recursive: true });
  for (const format of ['tall', 'wide'] as const) {
    const base = join(r.dir, 'out', `mini-${format}-de-draft`), { w, h } = SIZE[format];
    await run(tool('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=blue:s=${w / 4}x${h / 4}:r=30:d=6`, '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', `${base}.mp4`]);
    writeFileSync(`${base}.json`, JSON.stringify({ file: `out/mini-${format}-de-draft.mp4`, print: await printFile(`${base}.mp4`), made: 'x', format, lang: 'de', frames: 180, seconds: 6, lufs: -14, peak: -2, ahead: [], at: '2026-01-01T00:00:00.000Z' }));
  }
}

let mini: TestRoot, page: Page, built: Built;
const film = () => readProject(mini.root, 'mini');
const visit = <T>(o: VisitOptions, use: (v: Visit) => Promise<T>): Promise<T> => withVisits(built.dir, async open => use(await open(o)));
const pixels = (v: Visit, id: string): Promise<string> => v.page.evaluate(x => (document.querySelector(`[data-take~="${x}"] canvas`) as HTMLCanvasElement).toDataURL('image/png'), id);
/** What stands in place of the film: how many canvases can be seen, and how many stills that are really there. */
const instead = (v: Visit): Promise<{ canvas: number; stills: number }> => v.page.evaluate(() => ({ canvas: [...document.querySelectorAll('canvas')].filter(c => c.checkVisibility({ visibilityProperty: true })).length, stills: [...document.querySelectorAll<HTMLImageElement>('.still img')].filter(i => i.checkVisibility() && i.naturalWidth > 0).length }));
/** One still for the hero and one for every beat. */
const wanted = () => ({ canvas: 0, stills: page.sections.reduce((n, s) => n + (s.kind === 'hero' && s.scene ? 1 : s.kind === 'scenes' ? s.beats.length : 0), 0) });

before(async () => {
  mini = await makeRoot(); await fakeDrafts(mini); await newPage(film());
  // The photo shows words. No scene looks for them, so the page does not have to carry their places.
  writeFileSync(join(mini.dir, 'assets', 'words.json'), '{ "version": 1, "photos": { "screen": [{ "text": "Zebrastreifen", "at": [[10, 10, 80, 20]] }] } }\n'); change<{ assets: { id: string; fact?: string }[] }>(join(mini.dir, 'assets', 'assets.json'), x => { x.assets.find(a => a.id === 'screen')!.fact = 'F1'; });
  mkdirSync(join(mini.dir, 'site', 'parts'), { recursive: true }); writeFileSync(join(mini.dir, 'site', 'parts', 'toggle.tsx'), TOGGLE);
  change<Page>(join(mini.dir, 'page.json'), x => {
    x.sections.splice(-1, 0, { id: 'teil', kind: 'part', part: 'toggle', props: { title: { text: 'Ein Teil mit einem Schalter', fact: 'none' }, button: { text: 'Umschalten', fact: 'none' }, items: [{ text: 'Verträge & Listen', fact: 'F1' }, { text: 'Per Frage', fact: 'F2' }], picture: 'asset:screen' } });
    x.legal = [{ label: 'Impressum', to: 'https://example.org/impressum' }, { label: 'Datenschutz', to: 'https://example.org/datenschutz' }];
  });
  page = readPage(film()); built = await buildPage(film(), { ahead: true, say: () => {} });
}, { timeout: 170_000 });
after(() => mini.done());

describe('the built page', () => {
  it('runs from any folder', () => withVisits(built.dir, async open => {
    for (const size of [DESKTOP, PHONE]) {
      const v = await open(size);
      await v.through(); await v.page.goto(`${v.url}lizenzen/`); await v.page.waitForLoadState('networkidle');
      assert.deepEqual([v.errors, v.refused], [[], []]); assert.ok(v.requests.length > 8, 'it has loaded something');
      assert.deepEqual(v.requests.filter(x => x.status >= 400 || !x.url.startsWith(v.url)), []); assert.match(v.url, /\/kunde\/seite\/$/);
    }
    for (const f of readdirSync(built.dir, { recursive: true, encoding: 'utf8' }).filter(x => /\.(html|js|css)$/.test(x))) assert.doesNotMatch(readFileSync(join(built.dir, f), 'utf8'), /(?:\s(?:href|src|poster|srcset)=["']|url\(["']?|["'`])\/(?:assets|media|lizenzen|_astro)\b/, `${f} has an address that begins with "/"`);
    const all = readdirSync(built.dir, { recursive: true, encoding: 'utf8' }); assert.ok(!all.some(x => /\.(map|png)$/.test(x)), 'only what a visitor needs');
    const from = film().assets.map(a => a.source); assert.ok(from.length > 0 && all.filter(x => /\.(html|js)$/.test(x)).every(x => !from.some(s => readFileSync(join(built.dir, x), 'utf8').includes(s))), 'where a picture comes from may name our own folders and addresses');
    assert.ok(film().assets.some(a => a.words?.length) && all.filter(x => /\.(html|js)$/.test(x)).every(x => !readFileSync(join(built.dir, x), 'utf8').includes('Zebrastreifen')), 'the places of words that no scene looks for only make the page heavier');
  }));

  it('text is there without JavaScript', async () => {
    const html = readFileSync(join(built.dir, 'index.html'), 'utf8'), body = plain(html), texts = textsOf(page).filter(x => x.section).map(x => flat(x.text));
    assert.ok(texts.length > 8); for (const t of texts) assert.ok(body.includes(t), `"${t}" is not in the page`); assert.ok(html.includes(`<title>${page.title.text}</title>`) && html.includes(`content="${page.description.text}"`));
    // The browser of a reader loads only from the page itself, and a part cannot make it send anything elsewhere, through a form, a <base> or a plug-in.
    const csp = /content="(default-src[^"]+)"/.exec(html)?.[1] ?? ''; assert.match(csp, /default-src 'self'/); for (const rule of ['base-uri', 'form-action', 'object-src']) assert.match(csp, new RegExp(`${rule} 'none'`), rule);
    for (const size of [DESKTOP, PHONE]) await visit({ ...size, script: false }, async v => {
      await v.through();
      const seen = await v.page.evaluate(() => ({ text: document.body.innerText, hidden: [...document.querySelectorAll('main :is(h1, h2, h3, p, li)')].filter(e => !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(e => e.textContent) }));
      for (const t of texts) assert.ok(flat(seen.text).includes(t), `"${t}" cannot be read`);
      assert.deepEqual(seen.hidden, []); assert.deepEqual(await instead(v), wanted());
    });
  });

  it('the film follows the page', async () => {
    const p = film(), pinned = page.sections.filter(s => s.kind === 'scenes'), made = filmFor(p, 'de');
    assert.ok(pinned.length);
    for (const size of [DESKTOP, PHONE]) await visit(size, async v => {
      const format: Format = size === PHONE ? 'tall' : 'wide', s = pinned[0]!; assert.ok(s.kind === 'scenes');
      await v.go(s.id, 0.2); await v.go(s.id, 0.37); const down = await pixels(v, s.id);
      await v.go(s.id, 0.8); assert.notEqual(await pixels(v, s.id), down); await v.go(s.id, 0.37); assert.equal(await pixels(v, s.id), down, 'from below the same picture as from above');
      const parts = made.scenes.filter(x => s.scenes.includes(x.id)), ends = [parts[0]!.from, parts.at(-1)!.to - 1e-3];
      await withDrawing(p, made, async d => {
        for (const [i, t] of ends.entries()) {
          await v.go(s.id, i); const shown = readPng(Buffer.from((await pixels(v, s.id)).split(',')[1]!, 'base64')), want = readPng(await d.png({ format, t, w: shown.w, h: shown.h, place: s.place?.[format] }));
          let apart = 0; for (let y = 4; y < shown.h; y += 9) for (let x = 4; x < shown.w; x += 9) if (shown.at(x, y).some((c, n) => Math.abs(c - want.at(x, y)[n]!) > 24)) apart++;
          assert.ok(apart < shown.w * shown.h / 81 * 0.004, `${format}, position ${i}: ${apart} places differ from second ${t}`);
        }
      });
    });
  });

  // Where a beat begins, its picture is still on its way. Whoever follows a link wants to see it finished, as the still shows it.
  it('a link leads to the finished picture of a beat', async () => {
    const s = page.sections.find(x => x.kind === 'scenes')!;
    for (const size of [DESKTOP, PHONE]) await visit(size, async v => {
      for (const [i, b] of s.beats.entries()) {
        await v.go(i ? `${s.id}-${i + 1}` : s.id);
        const now = await v.page.evaluate(id => {
          const take = document.querySelector<HTMLElement>(`[data-take~="${id}"]`)!, way = take.querySelector('.travel')!.getBoundingClientRect(), lead = parseFloat(getComputedStyle(take).getPropertyValue('--lead')) || 0;
          return { title: take.querySelector('.now h2')?.textContent, still: Number(/-(\d+-\d)-[0-9a-f]+\.webp$/.exec(take.querySelector('.now img')!.getAttribute('src')!)![1]!.replace('-', '.')), share: (take.querySelector<HTMLElement>('.stage')!.offsetHeight - way.top - lead) / (way.height - lead), film: JSON.parse(take.dataset.film!) as { scenes: string[]; hold: number; all: number; wait: number } };
        }, s.id), at = secondIn(filmFor(film(), 'de'), now.film.scenes, leftAt(now.film, now.share));
        assert.equal(now.title, b.title.text); assert.ok(Math.abs(at - now.still) < .11, `"${b.title.text}": the link leads to second ${at.toFixed(2)}, the still shows ${now.still}`);
      }
    });
  });

  it('reduced motion', () => visit({ ...DESKTOP, calm: true }, async v => {
    await v.through();
    assert.ok(!v.requests.some(x => /film|stage/.test(x.url) && x.type === 'script'), 'the engine is not even loaded');
    assert.deepEqual(await instead(v), wanted()); assert.equal(await v.page.evaluate(() => document.getAnimations().length), 0);
    await v.page.evaluate(() => scrollTo(0, 700)); const one = await v.page.screenshot(); await v.page.waitForTimeout(600); assert.ok(one.equals(await v.page.screenshot()), 'nothing moves by itself');
  }));

  it('on paper', () => visit(DESKTOP, async v => {
    await v.through(); await v.page.emulateMedia({ media: 'print' }); assert.deepEqual(await instead(v), wanted());
    const call = page.sections.at(-1) as Section & { kind: 'call' }, step = call.actions[0]!;
    const ink = await v.page.evaluate(id => { const a = document.querySelector(`#${id} .actions a`)!, s = getComputedStyle(a); return { seen: a.checkVisibility(), color: s.color, address: getComputedStyle(a, '::after').content }; }, call.id);
    assert.deepEqual(ink, { seen: true, color: 'rgb(16, 24, 40)', address: `": ${step.to}"` }, 'nobody can press a button on paper, so it says where it leads');
  }));

  it('a part with state works, with the colours and the classes of the page', () => visit(DESKTOP, async v => {
    await v.go('teil'); const button = v.page.getByRole('button', { name: 'Umschalten' });
    await v.page.waitForFunction(() => !document.querySelector('astro-island[ssr]')); await button.click(); assert.equal(await button.getAttribute('aria-pressed'), 'true');
    const look = await v.page.evaluate(() => { const s = getComputedStyle(document.querySelector('#teil')!), b = document.querySelector('#teil button')!; return [s.padding, s.backgroundColor, getComputedStyle(b).backgroundColor, b.getBoundingClientRect().height, (document.querySelector('#teil img') as HTMLImageElement).naturalWidth > 0]; });
    assert.deepEqual(look, ['13px', 'rgb(255, 255, 255)', 'rgb(20, 80, 229)', 48, true]);
  }));

  it('narrow', async () => {
    for (const width of [360, 320]) await visit({ width, height: 640 }, async v => {
      await v.through();
      const r = await v.page.evaluate(() => ({ wide: document.documentElement.scrollWidth, small: [...document.querySelectorAll('a, button, summary')].filter(e => e.checkVisibility()).map(e => ({ text: e.textContent!.trim(), h: Math.round(e.getBoundingClientRect().height), button: e.matches('button, .button') })).filter(x => x.h < (x.button ? 44 : 24)) }));
      assert.equal(r.wide, width); assert.deepEqual(r.small, []);
    });
  });

  // Another web page can give this computer a name of its own. Only the invisible browser asks here, and it uses the number.
  it('the small server for the invisible browser answers only under its own name', () => withVisits(built.dir, async open => {
    const { url } = await open(DESKTOP), port = new URL(url).port, ask = (host: string): Promise<number> => new Promise((ok, no) => { get(url, { headers: { host } }, r => { r.resume(); ok(r.statusCode!); }).on('error', no); });
    assert.deepEqual(await Promise.all([`127.0.0.1:${port}`, `localhost:${port}`, `boese.example:${port}`, `192.168.0.7:${port}`].map(ask)), [200, 200, 403, 403]);
  }));

  it('light start', async () => {
    for (const size of [DESKTOP, PHONE]) await visit({ ...size, late: 1500 }, async v => {
      const start = v.requests.filter(x => x.at <= v.loaded), sum = (type: string): number => start.filter(x => x.type === type).reduce((n, x) => n + x.bytes, 0);
      // This page has a part with state. The few lines that wake it up count extra, and React itself waits until the part is in sight.
      assert.ok(sum('script') + v.inline <= 12 * 1024 && !start.some(x => /client|toggle|stage/.test(x.url)), `${sum('script') + v.inline} bytes of JavaScript`); assert.ok(sum('image') <= 400 * 1024, `${sum('image')} bytes of pictures`); assert.ok(sum('image') > 0);
      await v.page.waitForTimeout(1800); await v.through();
      const m = await v.vitals(); assert.ok(m.shift < 0.1, `layout shift ${m.shift}`);
      // In a large window the film is the ground of the page and the headline the largest thing on it. On a phone both stand one below the other, so there the film is asked for before any script.
      if (size === DESKTOP) assert.match(m.largest, /^(H1|P)$/, 'the largest first element is text'); else assert.ok(start.findIndex(x => x.type === 'image') < start.findIndex(x => x.type === 'script'), 'the picture comes before the scripts');
    });
  });

  it('the film with sound', async () => {
    const cues = cuesOf(filmFor(film(), 'de').lines, { letters: 42 });
    assert.deepEqual(cues.map(c => c.text.replaceAll('\n', ' ')), ['Alles an einem Ort.', 'Per Frage durchsuchbar.']);
    for (const [i, l] of filmFor(film(), 'de').lines.entries()) { assert.ok(Math.abs(cues[i]!.from - l.words[0]!.a) < .01, 'begins with its first word'); assert.ok(cues[i]!.to >= l.words.at(-1)!.b, 'and stays until the last one'); }
    const long = cuesOf([{ id: 'l1', scene: 's01', at: 0, dur: 8, text: '', words: 'E-Mails, Verträge, Handbücher und Excel-Listen werden ein durchsuchbarer Ort, und jede Antwort nennt ihre Fundstelle.'.split(' ').map((text, i) => ({ text, a: i * .5, b: i * .5 + .4 })) }], { letters: 28 });
    assert.ok(long.length > 1); for (const [i, c] of long.entries()) { const rows = c.text.split('\n'); assert.ok(rows.length <= 2 && rows.every(x => x.length <= 28), c.text); assert.ok(c.to > c.from && (!i || c.from >= long[i - 1]!.to)); }

    // "00:60.000" is no time, and the browser leaves out a subtitle that has one.
    assert.match(vttOf([{ from: 59.9996, to: 119.9997, text: 'Eins' }, { from: 179.25, to: 179.9994, text: 'Zwei' }]), /\n01:00\.000 --> 02:00\.000\nEins\n\n02:59\.250 --> 02:59\.999\nZwei\n/);

    for (const [size, format] of [[DESKTOP, 'wide'], [PHONE, 'tall']] as const) await visit(size, async v => {
      const id = page.sections.find(s => s.kind === 'film')!.id; await v.go(id); await v.page.waitForTimeout(300);
      assert.ok(!v.requests.some(x => /\.(mp4|vtt)$/.test(x.url)), 'nothing before the click'); assert.equal(await v.page.locator('video').count(), 0);
      await v.page.locator(`#${id} .film .button`).click(); await v.page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > .2);
      const film = await v.page.evaluate(() => { const x = document.querySelector('video')!; return { controls: x.controls, muted: x.muted, src: x.currentSrc, w: x.videoWidth, cues: [...x.textTracks[0]!.cues ?? []].map(c => (c as VTTCue).text), mode: x.textTracks[0]!.mode, lang: x.textTracks[0]!.language }; });
      assert.deepEqual({ ...film, src: '' }, { controls: true, muted: false, src: '', w: SIZE[format].w / 4, cues: ['Alles an einem Ort.', 'Per Frage durchsuchbar.'], mode: 'showing', lang: 'de' }); assert.match(film.src, new RegExp(`mini-${format}-de-[0-9a-f]+\\.mp4$`));
      await v.page.setViewportSize({ width: size.width, height: 500 }); const box = await v.page.evaluate(() => { const x = document.querySelector('video')!; return { shape: x.clientWidth / x.clientHeight, high: x.clientHeight, poster: x.poster }; });
      assert.ok(Math.abs(box.shape - SIZE[format].w / SIZE[format].h) < .01 && box.high <= 440, `in a low window the player keeps the shape of the film: ${JSON.stringify(box)}`); assert.match(box.poster, /poster/, 'and the picture stays until the film is there');
    });
  });

  // The studio shows it as a page from nowhere, so that its scripts cannot reach the studio. Then its own files count as files of another host, and the browser asks more of them.
  it('works in the studio as well', async () => {
    const s = await startStudio(mini.root, { home: mini.home, port: 0 }), browser = await openBrowser();
    try {
      const tab = await browser.newPage({ viewport: DESKTOP }), said: string[] = []; tab.on('console', c => { if (c.type() === 'error') said.push(c.text()); }); tab.on('pageerror', e => said.push(e.message));
      await tab.goto(`${s.url}/page/mini/`); assert.equal(await tab.evaluate(() => self.origin), 'null'); await tab.waitForSelector('.stage.on');
      const button = tab.getByRole('button', { name: 'Umschalten' }); await button.scrollIntoViewIfNeeded(); await tab.waitForFunction(() => !document.querySelector('astro-island[ssr]')); await button.click(); assert.equal(await button.getAttribute('aria-pressed'), 'true');
      await tab.locator('.film .button').click(); await tab.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > .2);
      assert.deepEqual(await tab.evaluate(() => ({ cues: document.querySelector('video')!.textTracks[0]!.cues?.length, broken: [...document.fonts].filter(f => f.status === 'error').map(f => f.family) })), { cues: 2, broken: [] }, said.join('\n'));
      await tab.locator('footer a').last().click(); await tab.waitForURL(/lizenzen/); assert.deepEqual(said, []);
    } finally { await browser.close(); await s.close(); }
  });
});

describe('page.json', () => {
  // tsc does not read the .astro files. A mistake there would only show up in the page of a film that uses that section.
  it('the templates have no type errors', () => {
    const astro = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'bin', 'astro.mjs');
    const r = spawnSync(process.execPath, [astro, 'check', '--root', join(REPO, 'studio', 'site', 'astro')], { encoding: 'utf8', env: { ...process.env, STUDIO_PAGE: join(mini.dir, 'out', 'page'), ASTRO_TELEMETRY_DISABLED: '1' } });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  });

  const file = () => join(mini.dir, 'page.json'), found = (edit: (x: Page) => void) => { const x = structuredClone(page); edit(x); return pageProblems(film(), x); };

  it('every text has a fact', () => {
    assert.deepEqual(pageProblems(film(), page).filter(x => x.level === 'stop'), []);
    const [bad, ...more] = found(x => { (x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props.items = [{ text: 'Zehnmal schneller', fact: 'F9' }]; });
    assert.equal(bad!.code, 'fact-unknown'); assert.match(`${bad!.where} ${bad!.text}`, /teil.*Zehnmal schneller.*F9/s); assert.deepEqual(more.filter(x => x.level === 'stop'), []);
    assert.equal(found(x => { x.title = { text: 'Kostenloses Erstgespräch', fact: 'brand.cta' }; })[0], undefined, 'a text of the brand kit is its own proof');
    assert.match(found(x => { x.title = { text: 'Bestes System', fact: 'brand.cta' }; })[0]!.text, /Kostenloses Erstgespräch/, 'but only if it really says this');
    assert.equal(found(x => { x.title = { text: 'Ohne' } as Page['title']; })[0]!.code, 'fact-unknown');

    const parts = join(mini.dir, 'site', 'parts', 'toggle.tsx');
    try {
      writeFileSync(parts, TOGGLE.replace('{button}', 'Learn more').replace('alt=""', 'alt="A nice screen"'));
      const texts = pageProblems(film(), page).filter(x => x.code === 'part-text'); assert.equal(texts.length, 2);
      assert.match(`${texts[0]!.where} ${texts[0]!.text}`, /parts\/toggle\.tsx:14.*Learn more/s); assert.match(texts[1]!.text, /A nice screen/); assert.equal(texts[0]!.level, 'stop');
    } finally { writeFileSync(parts, TOGGLE); }
  });

  it('says what is wrong, where, and what helps', async () => {
    const one = (edit: (x: Page) => void, code: string, words: RegExp) => { const list = found(edit).filter(x => x.level === 'stop'), x = list.find(y => y.code === code); assert.ok(x, `${code} is missing in ${JSON.stringify(list)}`); assert.match(`${x.where} ${x.text}`, words); };
    const pinned = (x: Page) => x.sections.find(s => s.kind === 'scenes') as Section & { kind: 'scenes' };
    one(x => { pinned(x).beats.at(-1)!.alone = true; }, 'beat-alone', /first/); one(x => { pinned(x).scenes = ['s07']; }, 'scene-unknown', /s07.*s01, s02/s); one(x => { pinned(x).beats[0]!.at = 2; }, 'beat-time', /0 and 1/); one(x => { x.sections[1]!.id = x.sections[0]!.id; }, 'id-twice', new RegExp(page.sections[0]!.id));
    one(x => { x.nav = [{ label: 'Preise', to: '#preise' }]; }, 'link-dead', /#preise/); one(x => { (x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).part = 'fehlt'; }, 'part-missing', /fehlt\.tsx/); one(x => { (x.sections[0] as { kind: string }).kind = 'slider'; }, 'bad-page', /slider.*hero/s);
    one(x => { (x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props.picture = 'asset:nichts'; }, 'asset-unknown', /nichts.*screen/s);
    const list = join(mini.dir, 'assets', 'assets.json'), kept = readFile(list);
    for (const [fact, words] of [[undefined, /photo "screen" shows words and names no fact.*npx studio shoot mini screen/s], ['F9', /names the fact F9, which is not in facts\.md/]] as const) try { change<{ assets: { id: string; fact?: string }[] }>(list, x => { const a = x.assets.find(y => y.id === 'screen')!; if (fact) a.fact = fact; else delete a.fact; }); one(() => {}, 'fact-unknown', words); } finally { writeFileSync(list, kept); }
    assert.ok(pageProblems(film(), { ...page, legal: [] }).some(x => x.code === 'legal-missing' && x.level === 'warn'));
    const old = readFile(file());
    try {
      writeFileSync(file(), '{'); assert.throws(() => readPage(film()), says('bad-json', /page\.json/)); rmSync(file()); assert.throws(() => readPage(film()), says('no-page', /npx studio site mini new/));
      writeFileSync(file(), old.replace('"F1"', '"F9"')); await assert.rejects(buildPage(film(), { ahead: true, say: () => {} }), says('fact-unknown', /F9/));
    } finally { writeFileSync(file(), old); }
    await assert.rejects(newPage(film()), says('page-exists', /page\.json/)); await assert.rejects(buildPage(film(), { say: () => {} }), says('not-approved', /plan/));
  });

  it('names what is possible where something else stands', () => {
    const said = (edit: (x: Page) => void) => { const [x, ...more] = found(edit).filter(y => y.level === 'stop'); assert.equal(more.length, 0); assert.equal(x!.code, 'bad-page'); return `${x!.where} ${x!.text}`; };
    assert.match(said(x => { Object.assign(x.sections.at(-1)!, { theme: 'dark' }); }), /section "\w+" There is "theme", which means nothing here\. Possible are id, dark, kind, title, text, actions\.$/);
    assert.match(said(x => { Object.assign(x, { theme: 'dark' }); }), /There is "theme", which means nothing here\. Possible are version, lang, title, description, url, nav, legal, sections\.$/);
    assert.match(said(x => { Object.assign((x.sections.at(-1) as Section & { kind: 'call' }).actions[0]!, { link: '#' }); }), /"actions", number 1 has "link", which means nothing here\.$/);
  });

  // Many parts hand on what they get: <div {...rest} />. With such a name, a text of page.json would run as a program in the browser of every visitor.
  it('no text of page.json becomes a piece of the page', () => {
    const stops = (props: Record<string, unknown>) => found(x => { Object.assign((x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props, props); }).filter(x => x.level === 'stop').map(x => `${x.where} ${x.text}`), html = { text: '<img src=x onerror="alert(1)">', fact: 'none' };
    for (const [name, props] of [['dangerouslySetInnerHTML', { dangerouslySetInnerHTML: { __html: html } }], ['innerHTML', { innerHTML: html }], ['srcDoc', { items: [{ rest: { srcDoc: html } }] }], ['client:load', { 'client:load': true }], ['set:html', { 'set:html': html }]] as const) { const list = stops(props); assert.equal(list.length, 1, `${name}: ${list.join(' | ')}`); assert.match(list[0]!, new RegExp(`section "teil" "${name}" .*such as "`, 's')); }
    assert.deepEqual(stops({ 'aria-label': html, 'data-ort': 'links', html, items: [{ 'E-Mail: neu': html }] }), [], 'other names are free, and what stands in the text does not matter');
  });

  it('the first page of a new film is complete', async () => {
    const r = await makeRoot(), facts = join(r.dir, 'facts.md'); writeFileSync(facts, `${readFile(facts)}- F3: Der Bildschirm sagt "Keine Daten an Dritte". | source: docs/facts.md, "Wissen & Daten"\n`);
    // Only the second scene shows this note.
    change<{ texts: { id: string; role: string; fact: string; text: object }[] }>(join(r.dir, 'script.json'), x => { x.texts.push({ id: 'demo', role: 'note', fact: 'none', text: { de: 'Demo mit Beispieldaten', en: 'Demo with sample data' } }); });
    const second = join(r.dir, 'scenes', 's02.js'); writeFileSync(second, readFile(second).replace("    k.type('ask',", "    k.type('demo', { x: k.W / 2, y: k.H - 150 }, { size: 60, color: k.color.onNight });\n    k.type('ask',"));
    try {
      const p = readProject(r.root, 'mini'), at = await newPage(p), x = readPage(p); assert.equal(at, join(r.dir, 'page.json'));
      assert.deepEqual(x.sections.flatMap(s => (s.kind === 'hero' || s.kind === 'scenes' ? [[s.kind, s.note && typeof s.note === 'object' ? s.note.text : undefined]] : [])), [['hero', undefined], ['scenes', 'Demo mit Beispieldaten']], 'a note stands only beside a scene that shows it');
      assert.deepEqual(pageProblems(p, x).filter(y => y.level === 'stop'), []); assert.deepEqual(x.sections.map(s => s.kind).slice(0, 2), ['hero', 'scenes']); assert.equal(x.sections.at(-1)!.kind, 'call');
      assert.ok(!x.sections.some(s => s.kind === 'film'), 'no film was exported, so the page does not promise one'); assert.ok(textsOf(x).every(t => t.fact === 'none' || p.facts.some(f => f.id === t.fact) || t.fact.startsWith('brand.')));
      for (const s of x.sections) if (s.kind === 'scenes') assert.ok(s.place?.tall && s.place.wide && s.beats.length && s.describe);
      assert.ok(textsOf(x).some(t => t.fact === 'F3' && t.text === 'Der Bildschirm sagt „Keine Daten an Dritte“.'), 'a fact that no scene tells is there, with the quotation marks of its language');
    } finally { await r.done(); }
  });

  it('a page of another brand says what it still has from the sample brand', async () => {
    const r = await makeRoot(), own = join(r.root, 'brand', 'brand.json'); type Own = { id: string; name: string; copy: Record<string, string> };
    try {
      change<Own>(own, k => { Object.assign(k.copy, { tagline: 'Fragen statt suchen.', ctaUrl: 'mustermarke.example/kontakt' }); }); mkdirSync(join(r.root, 'brands'), { recursive: true }); writeFileSync(join(r.root, 'brands', 'muster.json'), readFile(own));
      change<Own>(own, k => { k.id = 'own'; k.name = 'Wir'; k.copy['url'] = 'wir.example'; }); writeFileSync(join(r.dir, 'brief.md'), readFile(join(r.dir, 'brief.md')).replace('brand: muster', 'brand: own'));
      const p = readProject(r.root, 'mini'); await newPage(p); const x = readPage(p), of = (page: Page) => pageProblems(p, page).filter(y => /-sample$/.test(y.code)).map(y => [y.code, y.level, y.text]);
      const to = x.sections.flatMap(s => ('actions' in s ? s.actions ?? [] : []).map(a => a.to)); assert.ok(to.length > 0 && to.every(a => a === 'https://wir.example'), to.join(', ')); assert.ok(!textsOf(x).some(t => /^brand\.(claim|tagline|ctaDetail)$/.test(t.fact)), 'what the sample brand says of itself is not taken'); assert.deepEqual(of(x), [['brand-sample', 'warn', `The page still shows the sample brand: "${p.brand.texts.cta}". Write your own into brand/brand.json (copy.cta) and into the page.`]]);
      const hero = x.sections[0] as Section & { kind: 'hero' }; hero.actions![0]!.to = 'https://mustermarke.example/kontakt'; assert.deepEqual(of(x).at(-1), ['link-sample', 'warn', `"${p.brand.texts.cta}" leads to https://mustermarke.example/kontakt, an address of the sample brand.`]);
    } finally { await r.done(); }
  });

  // The brand kit has its texts in each language, and the check of the page has to compare with the same one.
  it('the first page of an English film can be built as it is, and its addresses are English', async () => {
    const r = await makeRoot(), cta = 'Book a free call'; change<{ lang: string; languages: string[] }>(join(r.dir, 'script.json'), x => { x.lang = 'en'; x.languages = ['en', 'de']; }); change<{ copyIn: object }>(join(r.root, 'brand', 'brand.json'), b => { b.copyIn = { en: { cta } }; });
    try {
      const p = readProject(r.root, 'mini'); await newPage(p); const x = readPage(p), ids = x.sections.map(s => s.id); assert.deepEqual(pageProblems(p, x).filter(y => y.level === 'stop'), []);
      assert.ok(ids.includes('how-it-works') && ids.includes('contact') && !ids.some(id => /^(ablauf|satz|mehr|kontakt)$/.test(id)), ids.join(', ')); assert.ok(x.nav!.length > 0); for (const l of x.nav!) assert.ok(ids.includes(l.to.slice(1)), l.to);
      assert.ok(x.sections.some(s => 'actions' in s && s.actions?.some(a => a.label.text === cta)), 'the button is the English one of the brand kit');
    } finally { await r.done(); }
  });
});

describe('the checks', () => {
  const of = (list: PageCheck[], id: PageCheck['id']): PageCheck => list.find(x => x.id === id)!, html = () => join(built.dir, 'index.html');

  it('text and film do not cover each other', async () => {
    const s = page.sections.find(x => x.kind === 'scenes') as Section & { kind: 'scenes' }, good = readFileSync(html(), 'utf8');
    const clean = of(await checkPage(film(), { only: ['cover'] }), 'cover'), faults: Fault[] = []; assert.deepEqual(clean.items, []); assert.equal(clean.state, 'ok');
    try {
      writeFileSync(html(), good.replace('</head>', '<style>.beat .words { translate: 40cqw 34svh }</style></head>'));
      const c = of(await checkPage(film(), { only: ['cover'], fault: x => { faults.push(x); } }), 'cover'); assert.equal(c.state, 'bad'); assert.ok(faults.some(x => x.tall) && faults.some(x => !x.tall) && readPng(faults[0]!.png).w >= 390, 'and shows it, on the phone as well');
      const item = c.items.find(x => x.text.includes(s.beats.at(-1)!.title.text))!; assert.ok(item, JSON.stringify(c.items)); assert.match(`${item.where} ${item.text}`, new RegExp(s.id)); assert.match(item.text, /Suchfeld|Wo steht das|Feld/); assert.match(item.fix, /place|at/);
    } finally { writeFileSync(html(), good); }
  });

  it('a film that waits for the first words', () => {
    const go = { hold: 3, all: 6, wait: .25 };
    assert.deepEqual([0, .2, .25, .625, 1].map(x => leftAt(go, x)), [3, 3, 3, 4.5, 6]); assert.deepEqual([0, .5, 1].map(x => leftAt({ ...go, wait: 0 }, x)), [3, 4.5, 6]);
  });

  it('a still shows nothing that is only half there', async () => {
    const fades = (a: number, b: number) => async (left: number) => { const o = Math.max(0, Math.min(1, (left - a) / (b - a))); return { things: [{ o, settled: o === 0 || o === 1 }, { o: .5, settled: true }], texts: [] }; };
    const before = await restIn(fades(3.8, 4.3), 2, 4); assert.ok(before > 3.6 && before <= 3.8, `just before it comes: ${before}`);
    assert.equal(await restIn(fades(2, 2.5), 2, 4), 3.95, 'otherwise the end of the beat'); assert.equal(await restIn(fades(1, 9), 2, 4), 3.95, 'also if the film never rests');
  });

  // Every text of page.json stands in the page. But the page may still say something that is no longer in page.json.
  it('a text that was taken out after the page was built', async () => {
    const file = join(mini.dir, 'page.json'), old = readFileSync(file, 'utf8'), stamp = join(mini.dir, 'out', 'page.build.json'), made = readFile(stamp);
    const refused = () => assert.rejects(checkPage(film(), { only: ['facts'] }), says('page-old', /page\.json has changed since the page was built\./, /npx studio site mini build$/));
    try {
      change<Page>(file, x => { ((x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props as { items: unknown[] }).items.pop(); });
      assert.ok(readFileSync(html(), 'utf8').includes('<li>Per Frage</li>')); assert.ok(!readFile(file).includes('"Per Frage"')); await refused();
      assert.match((await site.run({ film: 'mini', do: 'look', at: ['teil'], size: 'phone' }, { root: mini.root, who: 'assistant', say: () => {} })).text, /page as it was before/, 'and whoever looks at it is told');
      writeFileSync(file, old); assert.equal(of(await checkPage(film(), { only: ['facts'] }), 'facts').state, 'ok');
      rmSync(stamp, { force: true }); await refused();
    } finally { writeFileSync(file, old); writeFileSync(stamp, made); }
  });

  // The checks compare the page with the film. If somebody records a line or moves a card after the page was built, they would compare it with another film.
  it('a film or a part that was changed after the page was built', async () => {
    for (const [file, what] of [[join(mini.dir, 'timing.de.json'), 'The film'], [join(mini.dir, 'scenes', 's01.js'), 'The film'], [join(mini.dir, 'site', 'parts', 'toggle.tsx'), 'A part of the page']] as const) {
      const old = readFileSync(file, 'utf8');
      try {
        writeFileSync(file, file.endsWith('.json') ? old.replace(/"dur": [\d.]+/, '"dur": 1.9') : `${old}\n// changed\n`);
        await assert.rejects(checkPage(film(), { only: ['facts'] }), says('page-old', new RegExp(`^${what} has changed since the page was built\\.\n`), /npx studio site mini build$/));
        assert.match((await site.run({ film: 'mini', do: 'look', at: ['teil'], size: 'phone' }, { root: mini.root, who: 'assistant', say: () => {} })).text, new RegExp(`page as it was before\\. ${what} has changed`));
      } finally { writeFileSync(file, old); }
    }
    assert.equal(of(await checkPage(film(), { only: ['facts'] }), 'facts').state, 'ok');
  });

  // By this name the approval finds the film in the page and sees whether it is the approved one.
  it('the film keeps its name, whatever it is called', async () => {
    const r = await makeRoot('empty'), store = storeIn(r.root);
    try { for (const name of ['mini', 'zwei--worte', 'ende-']) assert.match(store(`${name}-wide-de`, '.mp4', name), new RegExp(`^/media/${name}-wide-de-[0-9a-f]+\\.mp4$`)); } finally { await r.done(); }
  });

  it('find what is broken in a finished page', async () => {
    const good = readFileSync(html(), 'utf8'), ids = ['facts', 'links', 'narrow', 'access'] as const;
    assert.deepEqual((await checkPage(film(), { only: [...ids] })).flatMap(x => x.items), [], 'before, nothing was wrong');
    try {
      writeFileSync(html(), good.replace('<li>Verträge &amp; Listen</li>', '<li></li>').replace('</main>', '<p style="width:700px;color:#ddd">Zu breit und zu blass</p><h2 style="width:200px">Wartungsvertragsverwaltung</h2><a href="fehlt.html">Mehr</a><img src="media/fehlt.webp" width="10" height="10"></main>'));
      const list = await checkPage(film(), { only: [...ids] });
      assert.match(JSON.stringify(of(list, 'facts')), /teil.*Verträge & Listen.*parts\/toggle\.tsx/); assert.match(JSON.stringify(of(list, 'links')), /fehlt\.html/); assert.match(JSON.stringify(of(list, 'narrow')), /Zu breit/); assert.match(JSON.stringify(of(list, 'narrow')), /1920 x 1080 the word \\"Wartungsvertragsverwaltung\\" is \d+ px wide and has only 200 px/); assert.match(JSON.stringify(of(list, 'access')), /Zu breit.*1\.\d+:1|1\.\d+:1.*Zu breit/s); assert.match(JSON.stringify(of(list, 'access')), /fehlt\.webp/);
      assert.deepEqual(list.map(x => x.state), ['bad', 'bad', 'bad', 'bad']);
    } finally { writeFileSync(html(), good); }
  });

  it('find a page that jumps, never rests, or has its headlines in disorder', async () => {
    const good = readFileSync(html(), 'utf8'), run = () => checkPage(film(), { only: ['calm', 'order'] });
    assert.deepEqual((await run()).map(x => [x.state, x.items]), [['ok', []], ['ok', []]], 'before, nothing was wrong');
    try {
      writeFileSync(html(), good.replace('</head>', '<style>@keyframes platz { from { height: 0 } to { height: 500px } } @keyframes dreh { to { rotate: 1turn } } body::before { content: ""; display: block; animation: platz .3s .3s both }</style></head>')
        .replace('</main>', '<h1>Noch eine Hauptsache</h1><h4>Zu tief</h4><p style="animation: dreh 2s linear infinite">Dreht sich</p></main>'));
      const list = await run(), calm = JSON.stringify(of(list, 'calm')), order = JSON.stringify(of(list, 'order')); assert.deepEqual(list.map(x => x.state), ['bad', 'bad']);
      assert.match(calm, /1440 x 900 the page jumps while it loads: 0\.\d+, at most 0\.1 is good/); assert.match(calm, /390 x 844 the page jumps/); assert.match(calm, /\\"Dreht sich\\" moves all the time/);
      assert.match(order, /The page has 2 main headlines \(h1\)/); assert.match(order, /\\"Zu tief\\" is a headline of level 4 right after one of level 1/);
    } finally { writeFileSync(html(), good); }
  });

  // Whoever opens the page stays unknown to everybody else, and nothing on it hangs on a server that is slow or gone.
  it('loads nothing from other servers, also after a click, and the check names the address', async () => {
    const asked: string[] = [], other = createServer((req, res) => { asked.push(req.url!); res.writeHead(200, { 'content-type': 'image/gif', 'access-control-allow-origin': '*' }).end(Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64')); }); await new Promise<void>(ok => other.listen(0, '127.0.0.1', ok));
    const far = `http://127.0.0.1:${(other.address() as AddressInfo).port}`, good = readFileSync(html(), 'utf8'), kinds = ['bild.gif', 'stil.css', 'film.mp4', 'zaehler.js', 'grund.png'];
    try {
      writeFileSync(html(), good.replace('</main>', `<section id="fremd"><h2>Fremd</h2><img src="${far}/bild.gif" alt="" width="10" height="10" loading="lazy"><link rel="stylesheet" href="${far}/stil.css"><video src="${far}/film.mp4" width="10" height="10"></video><iframe src="${far}/karte.html" title="Karte" width="10" height="10"></iframe><script src="${far}/zaehler.js"></script><p style="background:url(${far}/grund.png)">Grund</p><button type="button" style="min-height:44px" onclick="fetch('${far}/klick')">Mehr</button></section></main>`));
      const [access, weight] = await checkPage(film(), { only: ['access', 'weight'] });
      assert.equal(weight!.state, 'bad'); assert.deepEqual(weight!.items.map(x => /load (\S+),/.exec(x.text)?.[1]).sort(), [far, ...kinds.map(x => `${far}/${x}`)].sort(), 'each address once, and of a frame the browser only names the server'); assert.deepEqual(access!.items, [], 'and not a second time as a broken picture of ours');
      for (const x of weight!.items) { assert.equal(x.where, 'section "fremd"'); assert.match(x.text, /nothing from other servers: .*fast.*who/); assert.match(x.fix, /assets\/.*"asset:<name>"/); }
      await visit(DESKTOP, async v => { await v.through(); await v.page.getByRole('button', { name: 'Mehr' }).click(); await v.page.waitForTimeout(300); assert.ok(v.refused.includes(`${far}/klick`), v.refused.join()); });
      assert.deepEqual(asked, [], 'nobody else was asked');
    } finally { writeFileSync(html(), good); other.closeAllConnections(); await new Promise(ok => other.close(ok)); }
    const clean = of(await checkPage(film(), { only: ['weight'] }), 'weight'); assert.deepEqual(clean.items, []); assert.match(clean.found, /nothing from other servers$/);
  });

  it('a film that stops leaves its still to the visitor, and the studio says why', async () => {
    const name = readdirSync(join(built.dir, 'assets')).find(f => /^stage\..*\.js$/.test(f))!, file = join(built.dir, 'assets', name), good = readFileSync(file);
    try {
      writeFileSync(file, 'export const open = async () => { throw Object.assign(new Error("tief is not defined"), { name: "FilmError" }); };');
      await assert.rejects(lookPage(film(), { at: [page.sections[0]!.id], size: 'desktop' }), says('film-stopped', /tief is not defined/));
      await visit(DESKTOP, async v => { while (!v.errors.length) await v.page.waitForTimeout(50); const { canvas, stills } = await instead(v); assert.equal(canvas, 0); assert.ok(stills > 0); });
    } finally { writeFileSync(file, good); }
  });

  it('pictures of every section, in both sizes', async () => {
    const all = await lookPage(film(), {}), s = page.sections.find(x => x.kind === 'scenes')!; assert.ok(all.length > page.sections.length);
    // The finished picture of a beat is the same everywhere: in its still, where a link leads, and here.
    const stops = [...readFile(join(built.dir, 'index.html')).matchAll(/--stop:([\d.]+)/g)].map(m => Math.round(+m[1]! * 100)); assert.equal(stops.length, s.beats.length);
    for (const [i, b] of s.beats.entries()) assert.equal(all.filter(x => x.caption.includes(`${s.id}, ${stops[i]} %, "${b.title.text}"`)).length, 2, `${b.title.text}: ${all.map(x => x.caption).join('; ')}`);
    assert.ok(all.every(x => existsSync(x.path) && readFileSync(x.path).length < 480_000));
    const [one, ...more] = await lookPage(film(), { size: 'phone', at: [`${page.sections[1]!.id}@0.5`] }); assert.equal(more.length, 0); assert.match(one!.caption, new RegExp(`${page.sections[1]!.id}.*50 %.*390`));
    // Two calls can only be compared if the second one does not take the place of the first.
    const names = async (...at: string[]) => (await site.run({ film: 'mini', do: 'look', size: 'phone', at: at.map(x => `${s.id}@${x}`) }, { root: mini.root, who: 'assistant', say: () => {} })).pictures!.map(x => basename(x.path).replace(/\.\w+$/, ''));
    assert.deepEqual([basename(one!.path).replace(/\.\w+$/, ''), ...await names('0.501', '0.504')], [`page-phone-${s.id}-0.5`, `page-phone-${s.id}-0.501`, `page-phone-${s.id}-0.504`]);
    const many = ['0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6'], first = await names(...many), second = await names(...many.map(x => (x === '0.3' ? '0.31' : x)));
    assert.equal(first.length, 2); for (const x of [...first, ...second]) assert.match(x, new RegExp(`^page-phone-${s.id}-0-${s.id}-0\\.6-7-[0-9a-f]{6}-[12]$`)); assert.equal(new Set([...first, ...second]).size, 4, 'another choice of places is another sheet'); assert.deepEqual(await names(...many), first, 'and the same choice takes the place of the old one');
    await assert.rejects(lookPage(film(), { at: ['preise'] }), says('no-section', /preise/, new RegExp(page.sections[0]!.id)));
  });
});

// A phone writes into every photo where and when it was taken, and by whom. In the studio nobody sees that, in the finished page everybody could read it.
describe('photos', () => {
  it('a sequence of pictures keeps the pattern of its names, and is found by its first picture', async () => {
    const r = await makeRoot('empty'), dist = join(r.root, 'dist'), code = join(dist, 'assets', 'film.js');
    const page = async (...pictures: string[]): Promise<string> => {
      for (const d of ['assets', 'media']) { rmSync(join(dist, d), { recursive: true, force: true }); mkdirSync(join(dist, d), { recursive: true }); }
      writeFileSync(join(dist, 'index.html'), '<script type="module" src="/assets/film.js"></script>'); writeFileSync(code, 'const film={url:"/media/turn-%03d.webp"};'); for (const x of pictures) writeFileSync(join(dist, 'media', x), '');
      await (relativeUrls().hooks['astro:build:done'] as unknown as (o: { dir: URL }) => Promise<void>)({ dir: pathToFileURL(`${dist}/`) }); return readFileSync(code, 'utf8');
    };
    try { assert.match(await page('turn-000.webp', 'turn-001.webp'), /new URL\("\.\.\/media\/turn-%03d\.webp",import\.meta\.url\)\.href/); await assert.rejects(page('turn-001.webp'), /turn-%03d\.webp, which does not exist/); } finally { await r.done(); }
  });

  const number = (n: number, bytes: 2 | 4, little = false): Buffer => { const b = Buffer.alloc(bytes); if (little) b.writeUIntLE(n, 0, bytes); else b.writeUIntBE(n, 0, bytes); return b; };
  const TIFF = Buffer.concat([Buffer.from('II*\0\x08\0\0\0\x02\0'), Buffer.from([0x0f, 1, 2, 0, 4, 0, 0, 0]), Buffer.from('Eva\0'), Buffer.from([0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0]), Buffer.alloc(4), Buffer.from('53.5503N 9.9920E')]);      // taken by Eva, lying on its side
  const XMP = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description exif:GPSLatitude="53.5503N"/></rdf:RDF></x:xmpmeta>';
  const jpeg = (b: Buffer, kind: number, note: string | Buffer): Buffer => { const n = Buffer.from(note as string); return Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, kind]), number(n.length + 2, 2), n, b.subarray(2)]); };
  const webp = (b: Buffer, name: string, note: string | Buffer): Buffer => { const n = Buffer.from(note as string), out = Buffer.concat([b, Buffer.from(name), number(n.length, 4, true), n, Buffer.alloc(n.length % 2)]); out.writeUInt32LE(out.length - 8, 4); return out; };
  const png = (b: Buffer, name: string, note: string | Buffer): Buffer => { const n = Buffer.concat([Buffer.from(name), Buffer.from(note as string)]); return Buffer.concat([b.subarray(0, 33), number(n.length - 4, 4), n, number(crc32(n), 4), b.subarray(33)]); };
  const avif = (b: Buffer, note: string | Buffer): Buffer => { const n = Buffer.from(note as string); return Buffer.concat([b, number(n.length + 8, 4), Buffer.from('free'), n]); };

  it('come into the page without the notes about place and camera, and upright', async () => {
    const dir = join(mini.dir, 'assets'), made: string[] = [], browser = await openBrowser(), tab = await browser.newPage(), exif = Buffer.concat([Buffer.from('Exif\0\0'), TIFF]);
    // Red at the left, blue at the right, and so small in quality that a new WebP is always larger. Then only the notes can be the reason for a new one.
    const draw = async (type: string, quality: number, grain = 0): Promise<Buffer> => Buffer.from(await tab.evaluate(async ([t, q, g]) => { const c = new OffscreenCanvas(300, 200), x = c.getContext('2d')!; for (let i = 0; i < 300; i += 4) for (let j = 0; j < 200; j += 4) { x.fillStyle = `rgb(${i < 150 ? 200 : 0} ${((i * 7 + j * 13) % 90) + Math.abs(Math.sin(i * 12.9 + j * 78.2) * 43758) % 1 * g} ${i < 150 ? 0 : 200})`; x.fillRect(i, j, 4, 4); } const b = new Uint8Array(await (await c.convertToBlob({ type: `image/${t}`, quality: q })).arrayBuffer()); return btoa(Array.from(b, y => String.fromCharCode(y)).join('')); }, [type, quality, grain] as const), 'base64');
    const seen = (b: Buffer) => tab.evaluate(async s => { const p = await createImageBitmap(await (await fetch(`data:image/webp;base64,${s}`)).blob()), c = new OffscreenCanvas(p.width, p.height).getContext('2d')!; c.drawImage(p, 0, 0); const at = (x: number, y: number) => { const [r, , l] = c.getImageData(x, y, 1, 1).data; return r! > l! ? 'red' : 'blue'; }; return { w: p.width, h: p.height, first: at(p.width / 2, 10), last: at(p.width / 2, p.height - 10) }; }, b.toString('base64'));
    try {
      const J = await draw('jpeg', .05), W = await draw('webp', .05), P = await draw('png', 1); writeFileSync(join(dir, 'zeichnung.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><title>Exif</title></svg>'); writeFileSync(join(dir, 'gross.png'), await draw('png', 1, 90)); await run(tool('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(dir, 'gross.png'), '-c:v', 'libaom-av1', '-crf', '60', '-frames:v', '1', join(dir, 'klein.avif')]); const A = readFileSync(join(dir, 'klein.avif'));
      const with_ = { 'exif.jpg': jpeg(J, 0xe1, exif), 'xmp.jpg': jpeg(J, 0xe1, `http://ns.adobe.com/xap/1.0/\0${XMP}`), 'c2pa.jpg': jpeg(J, 0xeb, 'JP\0\x01\0\0\0\x01\0\0\0\x2cjumb\0\0\0\x24jumdc2pa Hamburg'), 'iptc.jpg': jpeg(J, 0xed, 'Photoshop 3.0\x008BIM\x04\x04\0\0\0\0\0\x0c\x1c\x02\x5a\0\x07Hamburg'), 'exif.webp': webp(W, 'EXIF', TIFF), 'xmp.webp': webp(W, 'XMP ', XMP), 'exif.png': png(P, 'eXIf', TIFF), 'xmp.png': png(P, 'iTXt', `XML:com.adobe.xmp\0\0\0\0\0${XMP}`), 'gepackt.png': png(P, 'iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\x01\0\0Hamburg\0'), deflateSync(XMP)])), 'exif.avif': avif(A, exif), 'xmp.avif': avif(A, XMP) }, without = { 'klein.jpg': J, 'klein.webp': W, 'klein.avif': A };
      for (const [name, b] of Object.entries({ ...with_, ...without })) writeFileSync(join(dir, name), b); made.push(...Object.keys(with_), ...Object.keys(without), 'zeichnung.svg', 'gross.png');
      const p = film(); await withDrawing(p, filmFor(p, 'de'), async d => {
        const of = (name: string) => d.picture(urlOf(p)('asset', name));
        for (const [name, was] of Object.entries(with_)) {
          assert.match(was.toString('latin1'), /53\.5503N|Hamburg/); const now = await of(name); assert.ok(now, `${name} went into the page as it was`); assert.equal(now.toString('latin1', 0, 4) + now.toString('latin1', 8, 12), 'RIFFWEBP'); assert.doesNotMatch(now.toString('latin1'), /53\.5503N|Hamburg|Eva\0|xmpmeta|EXIF/, name);
        }
        for (const name of [...Object.keys(without), 'zeichnung.svg']) assert.equal(await of(name), null, `${name} stays as it is`);
        const smaller = await of('gross.png'); assert.ok(smaller && smaller.length < readFileSync(join(dir, 'gross.png')).length, 'a new one that is smaller is taken, as before');
        assert.deepEqual(await seen((await of('exif.jpg'))!), { w: 200, h: 300, first: 'red', last: 'blue' }, 'what was at the left is on top now'); assert.deepEqual((({ w, h }) => [w, h])(await seen((await of('xmp.jpg'))!)), [300, 200]);
      });
    } finally { await browser.close(); for (const f of made) rmSync(join(dir, f), { force: true }); }
  });
});

// A second page, in a folder as Windows names it after the second download, with a brand kit of its own and everything else that can carry something strange into a page.
describe('a page made of things from outside', () => {
  let r: TestRoot, made: Built, alone = false; const OTHERS = join(REPO, 'studio', 'site', 'astro', '.astro', '.prerender', 'programm.mjs'), RUN = '<img src=x onerror="document.documentElement.dataset.ran=1">', p = () => readProject(r.root, 'mini'), index = () => join(made.dir, 'index.html');
  const opened = <T>(use: (v: Visit) => Promise<T>): Promise<T> => withVisits(made.dir, async open => use(await open(DESKTOP)));
  before(async () => {
    const first = await makeRoot(), root = join(dirname(first.root), 'Filme (1) [neu]'); renameSync(first.root, root); r = { ...first, root, dir: join(root, 'projects', 'mini') };
    // The kit of a customer that borrows the typefaces and the logo of the first one.
    const up = (v: unknown): unknown => (typeof v === 'string' ? (/^(fonts|logo)\//.test(v) ? `../brand/${v}` : v) : Array.isArray(v) ? v.map(up) : typeof v === 'object' && v ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, up(x)])) : v), own = up(JSON.parse(readFile(join(root, 'brand', 'brand.json')))) as { id: string; fonts: { body: { family: string } }; shape?: object; logo: object };
    own.id = 'kunde'; own.fonts.body.family = 'Kunde Sans'; own.shape = { ...own.shape, cardRadiusPx: 7 }; const wide = '../brand/logo/wide.svg'; writeFileSync(join(root, 'brand', 'logo', 'wide.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 120"><rect width="600" height="120" fill="#1450e5"/></svg>'); own.logo = { ...own.logo, mark: wide, markOnDark: wide, wordmark: { primary: '', secondary: '' } }; mkdirSync(join(root, 'brands')); writeFileSync(join(root, 'brands', 'kunde.json'), JSON.stringify(own)); const brief = join(r.dir, 'brief.md'); writeFileSync(brief, readFile(brief).replace(/^brand: .*$/m, 'brand: kunde'));

    await newPage(p()); const parts = join(r.dir, 'site', 'parts'), title = { text: 'Umschalten', fact: 'none' }; mkdirSync(parts, { recursive: true });
    writeFileSync(join(parts, 'teil.tsx'), "import { Schalter } from './schalter';\nexport default function Teil({ id, title }: { id: string; title: string }) { return <section id={id}><h2>{title}</h2><Schalter label={title} /></section>; }\n");
    writeFileSync(join(parts, 'schalter.tsx'), "import { useState } from 'react';\nexport function Schalter({ label }: { label: string }) { const [on, setOn] = useState(false); return <button type=\"button\" className=\"min-h-11 p-[13px]\" aria-pressed={on} onClick={() => setOn(!on)}>{label}</button>; }\n");
    writeFileSync(join(parts, 'liegt-herum.tsx'), 'export default function Alt() { return <p className="bg-[url(../../../../../.gitignore)]" />; }\n');
    change<Page>(join(r.dir, 'page.json'), x => {
      const pinned = x.sections.find(s => s.kind === 'scenes')!; pinned.beats[0]!.alone = true; pinned.beats.push({ at: .5, title: { text: 'Danach', fact: 'none' }, text: { text: 'Kurz', fact: 'none' } });
      x.sections.splice(-1, 0, { id: 'worte', kind: 'text', title: { text: 'Worte', fact: 'none' }, paragraphs: [{ text: 'Absatz', fact: 'none' }] }, { id: 'fragen', kind: 'questions', title: { text: 'Fragen', fact: 'none' }, items: [{ q: { text: 'Was?', fact: 'none' }, a: { text: 'Das', fact: 'none' } }] }, { id: 'teil', kind: 'part', part: 'teil', props: { title } });
      x.url = 'https://www.example.org/film/'; x.legal = [{ label: `Impressum ${RUN}`, to: 'https://example.org/"><script>document.documentElement.dataset.ran=3</script>' }];
      const mark = (v: unknown): void => { if (typeof v !== 'object' || !v || v === title) return; if ('fact' in v && 'text' in v) v.text = `${String(v.text)} ${RUN}`; else Object.values(v).forEach(mark); }; mark(x);
    });
    mkdirSync(dirname(OTHERS), { recursive: true }); writeFileSync(OTHERS, ''); made = await buildPage(p(), { ahead: true, say: () => {} }); alone = existsSync(OTHERS);
  }, { timeout: 170_000 });
  after(async () => { rmSync(OTHERS, { force: true }); await r.done(); });

  // Astro puts half-finished programs below the folder where it starts. In one folder for all, two films would take them away from each other.
  it('two pages can be built at the same time', () => {
    assert.ok(alone, 'a build has cleared away what another one still needs'); assert.deepEqual(readdirSync(join(REPO, 'studio', 'site', 'astro', '.astro')).filter(x => x.startsWith(`build-${process.pid}-`)), [], 'and it leaves nothing behind');
  });

  it('texts and links stay texts and links, whatever stands in them', () => opened(async v => {
    await v.through(); assert.equal(await v.page.evaluate(() => document.documentElement.dataset.ran), undefined, 'nothing of it runs'); assert.deepEqual([v.errors, v.refused], [[], []]);
    const texts = textsOf(readPage(p())).filter(x => x.section && x.text.includes(RUN)), there = await v.page.evaluate(() => document.querySelector('main')!.textContent!.replace(/\s+/g, ' ')); assert.ok(texts.length > 10); for (const x of texts) assert.ok(there.includes(flat(x.text)), `"${x.text}" does not stand there as a text`);
    assert.deepEqual(await v.page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--radius'), [...document.fonts].filter(f => f.family.includes('Kunde Sans') && f.status === 'loaded').length > 0]), ['7px', true], 'and a kit that borrows the typefaces of another one works');
    await v.page.goto(`${v.url}lizenzen/`); assert.equal(await v.page.evaluate(() => document.documentElement.dataset.ran), undefined);
  }));

  it('a logo with the name in it keeps its shape and stands alone', () => opened(async v => {
    const all = await v.page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.logo img')].map(e => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), fit: getComputedStyle(e).objectFit, beside: e.parentElement!.textContent!.trim() }; }));
    assert.ok(all.length > 0); for (const x of all) assert.deepEqual(x, { w: 136, h: 40, fit: 'contain', beside: '' });
  }));

  // The rules of the brand kit refuse such a name. This is the second lock, for a value that nobody has thought of.
  it('nothing in a brand kit ends the styles of the page', async () => {
    const q = p(); q.brand.fonts.body.family = 'Kunde</style><script>1</script>'; const { css } = (await withDrawing(q, filmFor(q, 'de'), d => prepare(q, readPage(q), d, { media: join(r.dir, 'out', 'probe'), ahead: true }))).data;
    assert.ok(css.includes('"Kunde<\\/style><script>1<\\/script>"')); assert.doesNotMatch(css, /<\//);
  });

  it('a typeface is named by the kind of its file, so that every browser takes it', async () => {
    const q = p(), [one] = q.brand.fonts.body.files; for (const [end, kind] of [['otf', 'opentype'], ['ttf', 'truetype'], ['woff', 'woff'], ['woff2', 'woff2']] as const) {
      const file = join(r.root, 'brand', 'fonts', `Kunde.${end}`); cpSync(join(r.root, 'brand', 'fonts', 'Inter-Variable-latin.woff2'), file); q.brand.fonts.body.files = [{ ...one!, url: file }];
      const { css, preload } = (await withDrawing(q, filmFor(q, 'de'), d => prepare(q, readPage(q), d, { media: join(r.dir, 'out', 'probe'), ahead: true }))).data; assert.match(css, new RegExp(`font-family:"Kunde Sans";src:url\\([^)]*\\.${end}\\) format\\("${kind}"\\)`)); assert.ok(preload.some(x => x.endsWith(`.${end}`)), preload.join(', '));
      rmSync(file);
    }
  });

  // git keeps links. What such a link leads to would be copied into the page, for everybody to read.
  it('a link in a brand kit that leads out of it is no file of the kit', async t => {
    const kit = join(r.root, 'brands', 'kunde.json'), old = readFile(kit), secret = join(r.root, 'privat.txt'), icon = join(r.root, 'brands', 'zeichen.svg'), licence = join(r.root, 'brand', 'fonts', 'OFL-KundeSans.txt'); writeFileSync(secret, 'geheim');
    const fails = async (words: RegExp): Promise<void> => { const q = p(), media = join(r.dir, 'out', 'probe'); await assert.rejects(withDrawing(q, filmFor(q, 'de'), d => prepare(q, readPage(q), d, { media, ahead: true })), says('bad-brand', words)); for (const f of readdirSync(media)) assert.notEqual(readFile(join(media, f)), 'geheim', f); };
    try { symlinkSync(secret, icon); } catch { t.skip('this computer allows no links'); return; }
    try {
      change<{ logo: { appIcon: string } }>(kit, x => { x.logo.appIcon = 'zeichen.svg'; }); await fails(/^The brand kit "kunde" uses brands\/zeichen\.svg, .*a link that leads out of brands\/\.\n.*copy/);
      writeFileSync(kit, old); symlinkSync(secret, licence); await fails(/brand\/fonts\/OFL-KundeSans\.txt/);
    } finally { writeFileSync(kit, old); for (const f of [icon, licence, secret]) rmSync(f, { force: true }); }
  });

  it('a part works that has its state in a file beside it, and one that nobody shows leaves no trace', () => opened(async v => {
    await v.go('teil'); const button = v.page.getByRole('button', { name: 'Umschalten' }); await v.page.waitForFunction(() => !document.querySelector('astro-island[ssr]')); await button.click(); assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await button.evaluate(e => getComputedStyle(e).padding), '13px', 'its classes are there, in a folder with brackets in its name as well'); assert.doesNotMatch(readFile(index()), /gitignore/);
    const beside = join(r.dir, 'site', 'parts', 'schalter.tsx'), old = readFile(beside); try { writeFileSync(beside, `${old}// neu\n`); await assert.rejects(checkPage(p(), { only: ['facts'] }), says('page-old', /^A part of the page has changed/)); } finally { writeFileSync(beside, old); }
  }));

  // The builder writes forty lines about it, and most of them are about its own program.
  it('a part that fails while the page is built: the answer says why and where', async () => {
    const beside = join(r.dir, 'site', 'parts', 'schalter.tsx'), old = readFile(beside), fails = async (code: string, why: RegExp, fix: RegExp): Promise<void> => { writeFileSync(beside, code); await assert.rejects(buildPage(p(), { ahead: true, say: () => {} }), says('page-failed', why, fix)); };
    try {
      await fails(old.replace('>{label}<', '>{[label].map(x => (x as unknown as { rows: string[] }).rows.join())}<'), /^The page could not be put together: TypeError: Cannot read properties of undefined \(reading 'join'\)\n/, /projects\/mini\/site\/parts\/schalter\.tsx, or .*"props" in projects\/mini\/page\.json/);
      await fails(old.replace('function Schalter', 'function Knopf'), /^The page could not be put together: "Schalter" is not exported by "site\/parts\/schalter\.tsx"\.\n/, /projects\/mini\/site\/parts\/teil\.tsx, line 1$/);
    } finally { writeFileSync(beside, old); }
    assert.ok(existsSync(index()), 'the page from before is still there');
  });

  it('the picture for messages is a file of the page', () => {
    const [, path] = /property="og:image" content="https:\/\/www\.example\.org\/film\/([^"]+)"/.exec(readFile(index())) ?? []; assert.ok(path && existsSync(join(made.dir, path)), path);
  });

  // The first words have the stage for themselves, and the film waits. So what lies under them is there from the first picture of the scene on, and no other place and no other moment helps.
  it('words that stand alone on something: the check names the scene', async () => {
    const scene = join(r.dir, 'scenes', 's02.js'), old = readFile(scene);
    try {
      writeFileSync(scene, old.replace('k.pointer(', 'k.card({ x: k.W / 2, y: k.H / 2, s: 1, r: 0, o: 1, age: 9 }, { w: k.W * .9, h: k.H * .8, fill: k.color.card, r: 30 }, () => { k.typed(\'question\', 1, -290, 0, 680, { size: 60, color: k.color.ink }); });\n    k.pointer('));
      made = await buildPage(p(), { ahead: true, say: () => {} });
      const { items } = (await checkPage(p(), { only: ['cover'] }))[0]!, alone = items.filter(x => /beat 1 /.test(x.where ?? '')), next = items.filter(x => /beat 2 /.test(x.where ?? '')); assert.ok(alone.length && next.length, JSON.stringify(items));
      for (const x of alone) assert.match(x.fix, /waits at its first picture.*has to be empty.*scene s02.*scenes\/s02\.js let ".+" come in a little later if \(k\.mode === 'page'\)/s); for (const x of next) assert.doesNotMatch(x.fix, /k\.mode/);
    } finally { writeFileSync(scene, old); }
  });
});

describe('parts from 21st.dev', () => {
  it('only allowed licences', () => {
    const md = (...rows: string[]) => ['# Comparison Section', '', '> Before and after panels side by side.', '', '- Author: [Mohammad Shehadeh](https://21st.dev/@mohammadshehadeh)', ...rows, '- Tags: Landing Page', ''].join('\n');
    for (const [line, want] of [['mit', 'MIT'], ['MIT', 'MIT'], ['MIT-0', 'MIT-0'], ['Apache-2.0', 'Apache-2.0'], ['unknown', null], ['no-license', null], ['AGPL-3.0', null], ['MIT AND GPL-3.0', null], ['constructor', null], ['', null]] as const) assert.equal(licenceOf(md(`- License: ${line}`)), want, line);
    assert.equal(licenceOf(md('- License: MIT', '- License: unknown')), null); assert.equal(licenceOf(md().replace('side by side', 'side by side, MIT licensed')), null); assert.equal(licenceOf(''), null); assert.equal(licenceOf(md('- License: MIT').replaceAll('\n', '\r\n')), 'MIT');
  });

  it('a part gets its papers', async () => {
    const r = await makeRoot(), address = 'https://21st.dev/@mohammadshehadeh/components/comparison-03', code = join(r.root, 'Teil von 21st.tsx'), asked: string[] = [];
    const page = '# Comparison Section\n\n> Side by side.\n\n- Author: [Mohammad Shehadeh](https://21st.dev/@mohammadshehadeh)\n- License: MIT\n', read = async (url: string) => { asked.push(url); return page; };
    writeFileSync(code, `import { motion } from 'framer-motion';\nimport { Check } from 'lucide-react';\nimport { Button } from '@/components/ui/button';\n\nconst stats = ['99% faster', 'Trusted by 4,000 teams'];\nexport function Comparison() {\n  return <div className="text-emerald-500" style={{ color: '#ff0000' }}><h2>Why teams switch</h2><blockquote>“It changed everything”</blockquote>{stats.map(s => <motion.p key={s}>{s}</motion.p>)}<Button><Check />Learn more</Button></div>;\n}\n`);
    try {
      const p = () => readProject(r.root, 'mini'), one = await addPart(p(), { address, code, read });
      assert.deepEqual(asked, [`${address}.md`], 'exactly one page is read'); assert.equal(one.licence, 'MIT'); assert.equal(one.file, join(r.dir, 'site', 'parts', 'comparison-03.tsx'));
      const text = readFile(one.file), papers = () => readFile(join(r.dir, 'THIRD_PARTY.md')); for (const x of ['Mohammad Shehadeh', address, 'MIT']) assert.ok(text.slice(0, 400).includes(x)); assert.ok(text.endsWith(readFile(code)));
      const todo = one.todo.join('\n'); for (const x of [/framer-motion/, /@\/components\/ui\/button/, /text-emerald-500/, /#ff0000/, /Why teams switch/, /It changed everything/, /99% faster/, /Learn more/, /comparison-03\.tsx:\d+/]) assert.match(todo, x);
      const entry = papers(); assert.match(entry, /## Comparison Section\n/); assert.ok(entry.includes(address)); assert.equal((await addPart(p(), { address: `${address}/`, code: one.file, read })).file, one.file); assert.equal(papers(), entry, 'the second time changes the entry instead of adding one'); assert.equal(readFile(one.file), text, 'and the head stands there once');
      await assert.rejects(addPart(p(), { address, code, read: async () => null }), says('no-licence', /comparison-03/)); await assert.rejects(addPart(p(), { address, code, read: async () => page.replace('MIT', 'AGPL-3.0') }), says('no-licence', /AGPL-3\.0/));
      await assert.rejects(addPart(p(), { address: 'https://example.org/@a/components/b', code, read }), says('bad-address', /21st\.dev/)); await assert.rejects(addPart(p(), { address, code: join(r.root, 'nichts.tsx'), read }), says('no-file', /nichts\.tsx/));

      // The code goes into the film and on into the page, so it comes out of this repository and never out of a hidden file.
      const secret = join(dirname(r.root), 'privat.tsx'), parts = () => readdirSync(join(r.dir, 'site', 'parts')), before = parts(), link = (to: string, name: string) => { try { symlinkSync(to, join(r.root, name)); return [name]; } catch { return []; /* Windows allows links only to administrators */ } };
      mkdirSync(join(r.root, '.studio')); for (const f of [secret, join(r.root, '.env'), join(r.root, '.studio', 'teil.tsx')]) writeFileSync(f, 'const geheim = 4711;');
      for (const x of [secret, '../privat.tsx', '../gibt-es-nicht.tsx', '//server/share/teil.tsx', '.env', '.studio/teil.tsx', ...link(secret, 'weg.tsx'), ...link(join(r.root, '.env'), 'versteckt.tsx')]) await assert.rejects(addPart(p(), { address, code: x, name: 'neu', read }), says('not-ours', /inside of this repository/), x);
      assert.deepEqual(parts(), before, 'and nothing of it was taken in');
    } finally { await r.done(); }
  });

  const section = (code: string, top = ''): string => `${top}\nexport default function Part({ id, title }: { id: string; title: string }) {\n  ${code}\n  return <section id={id}><h2>{title}</h2></section>;\n}\n`;

  // While the page is built, a part runs as a program on this computer. What it reads there can end up in the page, for everybody to see.
  it('a part that reaches further than the page is stopped', () => {
    const file = join(mini.dir, 'site', 'parts', 'versuch.tsx'), found = (code: string) => partIssues(file, code);
    for (const [code, name] of [
      ['process.env.HOME;', 'process'], ['(globalThis as any).process!.env;', 'globalThis'], ['const { env } = process;', 'process'], ['const all = { process };', 'process'], ['const all = { ...globalThis };', 'globalThis'], ['const a = <globalThis.x />;', 'globalThis'], ['typeof process;', 'process'], ['const f = (a = process) => a;', 'process'], ['enum A { B = process.pid }', 'process'],
      ["require('fs');", 'require'], ['module.exports = 1;', 'module'], ['exports.x = 1;', 'exports'], ['global.x;', 'global'], ["eval('1');", 'eval'], ["new Function('x');", 'Function'], ["Buffer.from('x');", 'Buffer'],
      ["(() => 1).constructor('x')();", 'constructor'], ["title['constructor'];", 'constructor'], ['title[`constructor`];', 'constructor'], ['const { constructor: F } = title;', 'constructor'], ["window.x.getBuiltinModule('os');", 'getBuiltinModule'], ["window.x['getBuiltinModule'];", 'getBuiltinModule'],
      // A name worked out from plain pieces leads to the same places. And so does the long way round through the prototype of everything.
      ["title['constr' + 'uctor']('x')();", 'constructor'], ["const F = title[`constr` + `uctor`];", 'constructor'], ["const { ['con' + 'structor']: F } = title;", 'constructor'], ['Reflect.get(title, "constructor");', 'Reflect'], ['Reflect.ownKeys(title);', 'Reflect'], ['const { get } = Reflect; get(title, "x");', 'Reflect'],
      ['Object.getOwnPropertyDescriptor(title, "x");', 'getOwnPropertyDescriptor'], ['Object.getOwnPropertyDescriptors(title);', 'getOwnPropertyDescriptors'], ['Object.getPrototypeOf(title);', 'getPrototypeOf'], ['Object.setPrototypeOf(title, null);', 'setPrototypeOf'], ['Object.defineProperty(title, "x", {});', 'defineProperty'], ['Object.defineProperties(title, {});', 'defineProperties'], ['title.__proto__;', '__proto__'], ['title.__lookupGetter__("x");', '__lookupGetter__'], ['title["__define" + "Getter__"];', '__defineGetter__'],
      // Declared somewhere else, or only as a type, is not declared here.
      ['const f = (process: string) => process; process.env;', 'process'], ['{ const process = 1; } process.env;', 'process'], ['try { title.trim(); } catch (process) {} process.env;', 'process'], ['for (const process of title) process.trim(); process.env;', 'process'],
    ] as const) { const list = found(section(code)); assert.deepEqual(list.map(x => [x.code, x.line, x.stop]), [['part-reach', 3, true]], `${code} ${JSON.stringify(list)}`); assert.ok(list[0]!.text.startsWith(`"${name}" `), list[0]!.text); assert.match(`${list[0]!.text} ${list[0]!.fix}`, /computer/); }
    for (const top of ['declare const process: any;', 'declare function process(): any;', 'declare namespace process { const env: any }', 'namespace process { type A = 1 }', 'interface process { env: any }', 'type process = 1;', "import type { process } from './typen';", "import { type process } from 'react';"]) assert.ok(found(section('process.env;', top)).some(x => x.code === 'part-reach' && x.line === 3 && x.text.startsWith('"process" ')), top);
    for (const code of ["fetch('/x');", 'new XMLHttpRequest();', "new WebSocket('wss://example.org');", "new EventSource('/x');", "new Worker('/x.js');"]) { const [x, ...more] = found(section(code)); assert.equal(more.length, 0); assert.match(`${x?.text} ${x?.fix}`, /^"\w+" loads something.*fast.*who.*page\.json/s, code); }
    // The text of page.json would run as a piece of the page.
    for (const code of ['const a = <p dangerouslySetInnerHTML={{ __html: title }} />;', "const a = { dangerouslySetInnerHTML: { __html: title } };", 'document.body.innerHTML = title;', "document.body['outerHTML'] = title;", "document.body.insertAdjacentHTML('beforeend', title);", 'const a = <iframe srcDoc={title} />;', 'const a = <script>{title}</script>;']) { const [x, ...more] = found(section(code)); assert.equal(more.length, 0, code); assert.match(`${x?.text} ${x?.fix}`, /HTML|srcDoc|"script"/, code); assert.match(x!.fix, /<p>\{text\}<\/p>/); }

    // A class with an address: the page builder reads the file and writes it into the styles of the page.
    for (const at of ['url(../../../../../.env)', "url('/noise.png')", 'url(https://example.org/noise.svg)', "image-set('../../../../../.env'_1x)"]) { const [x, ...more] = found(section(`const a = <p className="bg-[${at}]" />;`)); assert.equal(more.length, 0, at); assert.equal(x?.code, 'part-reach', at); assert.match(`${x!.text} ${x!.fix}`, /^"(url|image-set)\([^"]*" .*page\.json.*"asset:<name>"/s); }
    // It reads classes from the raw text. So a note counts as well, and so does a sum that looks like one.
    for (const code of ['// bg-[url(../../../../../.env)]', "const bg = 1, url = (x: string) => 1; bg-[url('../../../../../.env')];", "const p = 1, url = (x: string) => 1; p-[1,url('../../../../../.env')];", "let bg = 1, x = 1; const url = (y: string) => 1; bg-(--x,url('../../../../../.env'));", "const bg = 1, red = 1, url = (x: string) => 1; bg-red/[url('../../../../../.env')];"]) assert.deepEqual(found(section(code)).map(x => x.code), ['part-reach'], code);

    // The plain reads of Object belong to many honest parts and stay allowed.
    for (const code of ['Object.keys(props);', 'Object.entries(props);', 'Object.values(props);', 'Object.assign({}, props);', 'Object.fromEntries([]);', 'Object.freeze(props);', 'const { keys, entries } = Object; keys(props);']) assert.deepEqual(partIssues(file, section(code, 'const props = { a: 1 };')).filter(x => x.code === 'part-reach'), [], code);

    const lazy = found(section("const Chart = React.lazy(() => import('recharts'));", "import * as React from 'react';")); assert.equal(lazy.length, 1, JSON.stringify(lazy)); assert.match(`${lazy[0]!.text} ${lazy[0]!.fix}`, /"recharts".*import\(\).*plain elements.*at the top/s);
    assert.match(found(section('const f = (x: string) => import(x);'))[0]!.text, /import\(\)/); assert.match(found(section("const all = import.meta.glob('../../*.txt', { query: '?raw', eager: true });"))[0]!.text, /"import\.meta".*files of this computer/);
    for (const top of ["export * from 'node:fs';", "export { readFileSync as Lesen } from 'node:fs';", "export * as fs from 'node:fs';"]) assert.match(found(section('', top)).map(x => x.text).join(), /"node:fs"/, top);
    assert.match(found(section('', "import fs = require('fs');"))[0]!.text, /^"require" /); assert.match(found(section('', 'import env = process.env;'))[0]!.text, /^"require" /);
  });

  it('honest parts pass', () => {
    const file = join(mini.dir, 'site', 'parts', 'versuch.tsx'), own = join(FIRST, 'site', 'parts');
    for (const f of gone ? [] : readdirSync(own)) assert.deepEqual(partIssues(join(own, f)), [], f); assert.deepEqual(partIssues(file, TOGGLE), []);
    for (const code of [
      `"use client";\nimport * as React from "react";\nimport { cn } from "@/lib/utils";\nexport function Box({ className, module, items }: { className?: string; module: string; items: { id: string }[] }) { const [open, setOpen] = React.useState(false), ref = React.useRef<HTMLDivElement>(null); React.useEffect(() => { const on = () => setOpen(window.innerWidth > 700); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []); return <div ref={ref} className={cn("p-4", className)} onClick={() => navigator.clipboard.writeText(module)}>{items.map(x => <span key={x.id} />)}</div>; }`,
      `import { cva, type VariantProps } from "class-variance-authority";\nimport * as React from "react";\nconst v = cva("rounded", { variants: { size: { sm: "h-8" } } });\nconst Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof v>>(({ size, ...props }, ref) => <button ref={ref} className={v({ size })} {...props} />);\nButton.displayName = "Button";\nexport { Button, v };`,
      section('let run: Function | null = null, wait: NodeJS.Timeout | undefined; const at = useRef<Worker | null>(null), load = title as unknown as typeof fetch; type Env = typeof process.env; interface Step { process: string; fetch(): void } const step = {} as Step; step.process;', "import { useRef } from 'react';"),
      section('const step = { process: 1, exports: 2, fetch: 3 }, { process: now, fetch: loaded = 4 } = step; step.exports + now + loaded; outer: for (const module of [step]) { if (module.fetch) continue outer; }'),
      section('const p = { src: title }; const a = <svg className="bg-[url(data:image/svg+xml,%3Csvg%3E)]"><path fill="url(#verlauf)" mask=\'url("#maske")\' /></svg>, b = <p style={{ backgroundImage: `url(${p.src})`, maskImage: `url("${p.src}")` }} />;'),
      section("const url = (to: string): string => `#${to}`, a = new URL('https://example.org/teilen'); a.searchParams.set('t', title); const b = <a href={url('kontakt')}>{title}</a>, c = [url('start'), url('film')], d = { url: () => title }.url();"),
      `import { Component } from 'react';\nexport default class Part extends Component<{ id: string; title: string }> {\n  static process = 1; state = { on: false };\n  constructor(props: { id: string; title: string }) { super(props); }\n  fetch() { return this.props.title; }\n  render() { return <section id={this.props.id}><h2>{this.fetch()}</h2><Worker /></section>; }\n}\nfunction Worker() { return <hr />; }`,
    ]) assert.deepEqual(partIssues(file, code), [], code);
  });

  it('a part reaches only the code beside it, and that is read as well', async () => {
    const r = await makeRoot(), dir = join(r.dir, 'site', 'parts'), file = join(dir, 'teil.tsx'), p = () => readProject(r.root, 'mini'), beside = (name: string, code: string) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), code); };
    try {
      writeFileSync(join(r.root, 'privat.json'), '{ "wert": "geheim" }'); writeFileSync(join(r.root, 'privat.ts'), 'export default 1;\n');
      beside('zeilen.ts', "import { wert } from './tief/wert';\nexport const zeilen = (n: number) => n + wert;\n"); beside('tief/wert.ts', "import { zeilen } from '../zeilen';\nexport const wert = 1, spaeter = () => zeilen(1);\n"); beside('daten.json', '{}'); beside('bild.png', 'x');
      const found = (top: string) => partIssues(file, section('', top)); assert.deepEqual(found("import { zeilen } from './zeilen';"), []); assert.deepEqual(found("import { zeilen } from './zeilen.ts';"), []);
      for (const s of ['../../../../privat.json', '../../../../privat', '../../script.json', './tief/../../../script.json', './daten.json', './daten', './bild.png']) { const [x, ...more] = found(`import x from '${s}';`); assert.equal(more.length, 0); assert.equal(x?.code, 'part-package', s); assert.ok(x!.text.includes(`"${s}"`)); assert.match(`${x!.text} ${x!.fix}`, /beside it.*page\.json.*asset:/s, s); }
      for (const s of ['./gibt-es-nicht', '@/../astro.config', '@/lib/nichts', 'lucide-react/../vite/index.js', 'node:fs', '/etc/passwd', 'file:///etc/passwd']) assert.match(found(`import x from '${s}';`)[0]?.text ?? '', /which the page does not have/, s);
      try { symlinkSync(join(r.root, 'privat.ts'), join(dir, 'weg.ts')); assert.match(found("import x from './weg';")[0]?.text ?? '', /beside it/); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e; /* Windows allows links only to administrators */ }
      // The page builder takes the first of these names that is there, so that one has to be read.
      beside('zwei.ts', 'export default 1;\n'); beside('zwei.js', '\nexport default process.env;\n'); assert.deepEqual(found("import x from './zwei';").map(x => [x.file, x.line, x.code]), [['zwei.js', 2, 'part-reach']]);

      beside('tief/wert.ts', "export const wert = 1;\nexport const wer = process.env.USER, satz = 'Zehnmal schneller als alle anderen';\n"); beside('teil.tsx', section('', "import { zeilen } from './zeilen';")); await newPage(p());
      change<Page>(join(r.dir, 'page.json'), x => { x.sections.splice(1, 0, { id: 'teil', kind: 'part', part: 'teil', props: { title: { text: 'Teil', fact: 'none' } } }); });
      assert.deepEqual(pageProblems(p(), readPage(p())).filter(x => x.level === 'stop').map(x => `${x.where} ${x.code}`), ['site/parts/tief/wert.ts:2 part-reach', 'site/parts/tief/wert.ts:2 part-text']);
      await assert.rejects(buildPage(p(), { ahead: true, say: () => {} }), says('part-reach', /site\/parts\/tief\/wert\.ts:2: "process"/));
    } finally { await r.done(); }
  });

  // The name is written into a file of the page builder. In quotes it could be anything.
  it('the name of a part is a name', () => {
    const p = film(); assert.equal(exportOf(p, 'teil', 'export function Vergleich() { return null; }'), '{ Vergleich as Part }'); assert.equal(exportOf(p, 'teil', 'export default function () { return null; }'), 'Part');
    assert.throws(() => exportOf(p, 'teil', "const A = () => null;\nexport { A as \"X } from 'node:fs'; //\" };"), says('part-broken', /no part/, /export default/));
  });
});

describe('the first film', { skip: gone }, () => {
  // The old headline over the picture of the next scene would be wrong, and the still would show just that.
  it('on an automatic page every scene comes with its own words', async () => {
    const r = await makeRoot('empty'), to = join(r.root, 'projects', 'wissensdatenbank'); cpSync(join(REPO, 'brands'), join(r.root, 'brands'), { recursive: true });
    try {
      cpSync(FIRST, to, { recursive: true, filter: f => !/[\\/](out|voice|stills|dist|page\.json)$/.test(f) });
      const p = readProject(r.root, 'wissensdatenbank'), film = filmFor(p, 'de'); await newPage(p); let beats = 0;
      for (const s of readPage(p).sections) if (s.kind === 'scenes') for (const [i, b] of s.beats.entries()) {
        const at = secondIn(film, s.scenes, b.at * lengthOf(p, s.scenes)), scene = film.scenes.find(x => x.id === s.scenes[i])!; beats++;
        assert.ok(Math.abs(at - scene.from) < .02, `"${b.title.text}" comes at second ${at.toFixed(2)}, its scene ${scene.id} at ${scene.from}`);
      }
      assert.ok(beats > 2, `${beats} beats`);
    } finally { await r.done(); }
  });

  it('the page of the first film passes its checks', async t => {
    const r = await makeRoot('empty'), to = join(r.root, 'projects', 'wissensdatenbank'); cpSync(join(REPO, 'brands'), join(r.root, 'brands'), { recursive: true });
    try {
      cpSync(FIRST, to, { recursive: true, filter: f => !/[\\/](out|voice|stills|dist)$/.test(f) });
      const p = readProject(r.root, 'wissensdatenbank'), file = join(to, 'page.json'), text = readFile(file);
      // Somebody changes a text while the page is being built. What counts is what the builder read at the beginning.
      await buildPage(p, { ahead: true, say: () => { change<Page>(file, x => { x.title.text = 'Während des Baus geändert'; }); } });
      await assert.rejects(checkPage(p), says('page-old')); writeFileSync(file, text);
      const list = await checkPage(p); t.diagnostic(list.map(c => `${c.id}: ${c.found}`).join(' | '));
      assert.deepEqual(list.map(c => c.id), ['facts', 'links', 'calm', 'order', 'narrow', 'cover', 'access', 'weight']);
      // Only the person knows the addresses of Impressum and Datenschutz. Until both stand in page.json, this one check stays open and nobody can approve the page.
      const left = readPage(p).legal.length ? [] : ['links open']; assert.deepEqual(list.filter(c => c.state !== 'ok').map(c => `${c.id} ${c.state}`), left, JSON.stringify(list.filter(c => c.state === 'bad'), null, 1));
      for (const c of list) if (c.state === 'open') assert.deepEqual(c.items.map(x => /Impressum and Datenschutz/.test(x.text)), [true]);
      assert.deepEqual(JSON.parse(readFile(join(to, 'out', 'page.checks.json'))), { print: (await pagePrint(p)).print, checks: list });
    } finally { await r.done(); }
  });
});

describe('the commands', () => {
  const ctx = () => ({ root: mini.root, who: 'assistant' as const, say: () => {} });
  it('say what was done and what comes next', async () => {
    const look = await site.run({ film: 'mini', do: 'look', at: [page.sections[0]!.id], size: 'desktop' }, ctx()); assert.equal(look.ok, true); assert.equal(look.pictures!.length, 1);
    assert.deepEqual(parseArgs(site, ['mini', 'look', '--at', 'start', 'ablauf@0.5', '--size', 'phone'], mini.root), { film: 'mini', do: 'look', at: ['start', 'ablauf@0.5'], size: 'phone' }); assert.deepEqual(parseArgs(site, ['mini', '--ahead'], mini.root), { film: 'mini', ahead: true });
    for (const c of [site, part]) { assert.ok(c.about.length <= 1000); assert.ok(Object.values(c.input.shape).every(f => (f as { description?: string }).description)); }
    const now = await pagePrint(film()), row = (await states(film())).find(x => x.what === 'page')!; assert.equal(now.print, built.print); assert.ok(row.seen, 'the studio sees the built page and can offer it for approval');
  });

  it('part: whoever takes one in hears that it is a program, whatever was found in it', async () => {
    const r = await makeRoot(), web = globalThis.fetch, code = join(r.dir, 'out', 'teil.tsx'), take = async (name: string, text: string) => { writeFileSync(code, text); return (await part.run({ film: 'mini', address: 'https://21st.dev/@eva/components/teil', code: 'projects/mini/out/teil.tsx', name }, { root: r.root, who: 'assistant', say: () => {} })).text; };
    globalThis.fetch = async () => new Response('# Teil\n\n- Author: [Eva](https://21st.dev/@eva)\n- License: MIT-0\n'); mkdirSync(dirname(code), { recursive: true });
    try {
      const good = 'export default function Teil({ id, title }: { id: string; title: string }) { return <section id={id}><h2>{title}</h2></section>; }\n', clean = await take('sauber', good), bad = await take('schlecht', `${good}export const ort = process.env.HOME;\n`);
      assert.match(clean, /Nothing in it has to be changed/); assert.match(bad, /1 thing to change by hand.*\n1\. schlecht\.tsx:4: "process" leads to this computer/s);
      for (const [name, text] of [['sauber', clean], ['schlecht', bad]] as const) assert.match(text, new RegExp(`Read projects/mini/site/parts/${name}\\.tsx .*before you build the page: .*runs as a program on this computer`));
      assert.doesNotMatch(clean + bad, /speaks against/);
    } finally { globalThis.fetch = web; await r.done(); }
  });
});

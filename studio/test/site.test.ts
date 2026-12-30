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
import { ratio, rgb } from '../engine/math.ts';
import type { Seen } from '../engine/seen.ts';
import { SIZE, type Format } from '../engine/types.ts';
import { parseArgs } from '../cli/args.ts';
import { part, site } from '../commands/site.ts';
import { pagePrint, states } from '../project/approve.ts';
import { filmFor, urlOf } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import type { For, Frame } from '../site/data.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { openBrowser } from '../render/browser.ts';
import type { Draft } from '../render/export.ts';
import { startStudio } from '../server/app.ts';
import { run, tool } from '../setup/tools.ts';
import { head } from '../site/astro/src/lib/utils.ts';
import { buildPage, exportOf, newPage, type Built } from '../site/build.ts';
import { stillNeeded } from '../site/first.ts';
import { checkPage, unproven, type Fault, type PageCheck } from '../site/check.ts';
import { withDrawing } from '../site/draw.ts';
import { leftAt, middle, onPage, placeOf, restIn, secondIn, solid } from '../site/geometry.ts';
import { licenceOf } from '../site/licence.ts';
import { lookPage, shootPage } from '../site/look.ts';
import { lengthOf, pageProblems, readPage, textsOf, type Page, type Piece, type Section } from '../site/page.ts';
import { addPart, partIssues } from '../site/part.ts';
import { posterAt, prepare, storeIn } from '../site/prepare.ts';
import relativeUrls from '../site/astro/integrations/relative-urls.ts';
import { cuesOf, vttOf } from '../site/subtitles.ts';
import { withVisits, type Visit, type VisitOptions } from '../site/visit.ts';
import { change, kitsInto, makeRoot, readFile, readPng, writeVoice, type TestRoot } from './helpers.ts';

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
  // On the page something runs out of the picture at its right side, and in the film it is not there.
  const scene = join(mini.dir, 'scenes', 's02.js'); writeFileSync(scene, readFile(scene).replace('k.card({ ...f,', "k.fill(0, 0, k.spoken('l2', t), 1, 0, k.color.accent);\n    if (k.mode === 'page' && k.format === 'wide') k.fill(k.W - 20, 260, 600, 560, 0, k.color.card);\n    k.card({ ...f,"));
  // The photo shows words. No scene looks for them, so the page does not have to carry their places.
  writeFileSync(join(mini.dir, 'assets', 'words.json'), '{ "version": 1, "photos": { "screen": [{ "text": "Zebrastreifen", "at": [[10, 10, 80, 20]] }] } }\n'); change<{ assets: { id: string; fact?: string }[] }>(join(mini.dir, 'assets', 'assets.json'), x => { x.assets.find(a => a.id === 'screen')!.fact = 'F1'; });
  mkdirSync(join(mini.dir, 'site', 'parts'), { recursive: true }); writeFileSync(join(mini.dir, 'site', 'parts', 'toggle.tsx'), TOGGLE);
  change<Page>(join(mini.dir, 'page.json'), x => {
    x.sections.splice(-1, 0, { id: 'teil', kind: 'part', part: 'toggle', props: { title: { text: 'Ein Teil mit einem Schalter', fact: 'none' }, button: { text: 'Umschalten', fact: 'none' }, items: [{ text: 'Verträge & Listen', fact: 'F1' }, { text: 'Per Frage', fact: 'F2' }], picture: 'asset:screen' } });
    x.legal = [{ label: 'Impressum', to: 'https://example.org/impressum' }, { label: 'Datenschutz', to: 'https://example.org/datenschutz' }];
    x.nav = [{ label: 'So funktioniert es', to: '#ablauf' }, { label: 'Kontakt', to: '#kontakt' }]; (x.sections[0] as Section & { kind: 'hero' }).name = { text: 'Wissensdatenbank von Muster Marke', fact: 'none' };
    (x.sections.find(s => s.kind === 'film') as Section & { kind: 'film' }).picture = { scene: 's02', at: 2.4 };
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
      // The canvas goes on below the strip that holds the button on a phone. The film is laid out for the part above it.
      const above = await v.page.evaluate(id => { const x = document.querySelector<HTMLElement>(`[data-take~="${id}"] .stage`)!; return x.querySelector<HTMLElement>('.frame')!.offsetHeight / x.offsetHeight; }, s.id), { zoom, at, to } = placeOf(format, s.place?.[format]), { w: W, h: H } = SIZE[format];
      await withDrawing(p, made, async d => {
        for (const [i, t] of ends.entries()) {
          await v.go(s.id, i); const shown = readPng(Buffer.from((await pixels(v, s.id)).split(',')[1]!, 'base64')), want = readPng(await d.png({ format, t, w: shown.w, h: shown.h, place: { at, zoom: zoom * Math.min(shown.w / W, shown.h * above / H) / Math.min(shown.w / W, shown.h / H), to: [to[0], to[1] * above] } }));
          let apart = 0; for (let y = 4; y < shown.h; y += 9) for (let x = 4; x < shown.w; x += 9) if (shown.at(x, y).some((c, n) => Math.abs(c - want.at(x, y)[n]!) > 24)) apart++;
          assert.ok(apart < shown.w * shown.h / 81 * 0.004, `${format}, position ${i}: ${apart} places differ from second ${t}`);
        }
      });
    });
  });

  // Where a beat begins, its picture is still on its way. Whoever follows a link wants to see it finished, as the still shows it.
  it('a scene that follows the voice finds the seconds of its words on the page, too', async () => {
    const s = page.sections.find(x => x.kind === 'scenes')!; assert.match(readFile(join(mini.dir, 'scenes', 's02.js')), /k\.spoken\('l2', t\)/); assert.ok(s.scenes.includes('s02'));
    await visit(DESKTOP, async v => { await v.go(s.id, .9); assert.deepEqual(v.errors, []); assert.equal((await instead(v)).canvas, 1); });
  });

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
    await v.page.waitForTimeout(400);                                             // as long as anybody looks at the top of a page. Then its pictures are ready
    await v.page.evaluate(() => scrollTo(0, 700)); const one = await v.page.screenshot(); await v.page.waitForTimeout(600); assert.ok(one.equals(await v.page.screenshot()), 'nothing moves by itself');
  }));

  it('on paper', () => visit(DESKTOP, async v => {
    await v.through(); await v.page.emulateMedia({ media: 'print' }); assert.deepEqual(await instead(v), wanted());
    const call = page.sections.at(-1) as Section & { kind: 'call' }, step = call.actions[0]!;
    const said = await v.page.evaluate(id => { const a = document.querySelector(`#${id} .actions a`)!; return { seen: a.checkVisibility(), address: getComputedStyle(a, '::after').content }; }, call.id);
    assert.deepEqual(said, { seen: true, address: `": ${step.to}"` }, 'nobody can press a button on paper, so it says where it leads');
    assert.ok(await v.page.evaluate(() => document.querySelector('.film')!.getBoundingClientRect().height) > 200, 'the picture of the film is there as well');
    // Paper is white, also where the page is dark. Here all of it is dark, and still every text can be read.
    const inks = await v.page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d')!, texts = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT), out: { text: string; rgb: number[] }[] = []; for (const s of document.querySelector('main')!.children) s.classList.add('dark');
      for (let n = texts.nextNode(); n; n = texts.nextNode()) if (n.textContent!.trim() && n.parentElement!.checkVisibility() && !n.parentElement!.closest('button')) { c.fillStyle = getComputedStyle(n.parentElement!).color; c.fillRect(0, 0, 1, 1); out.push({ text: n.textContent!.trim(), rgb: [...c.getImageData(0, 0, 1, 1).data].slice(0, 3) }); }
      return out;
    });
    assert.ok(inks.length > 8); assert.deepEqual(inks.filter(x => ratio(x.rgb, [255, 255, 255]) < 4.5).map(x => x.text), []);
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

  // Some readers have set their browser to letters of twice the size. On a phone they need the room that the film has, so there the words push it down.
  it('letters of twice the size lie on nothing and break nowhere', async () => {
    for (const size of [PHONE, { width: 360, height: 640 }, { width: 844, height: 390 }, DESKTOP]) await visit(size, async v => {
      const c = await v.page.context().newCDPSession(v.page); await c.send('Page.enable'); await c.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } }); await v.page.reload(); await v.page.waitForTimeout(400);
      const seen = await v.page.evaluate(up => {
        const lies: string[] = [], broken: string[] = [], live = document.documentElement.classList.contains('live'), lines = (e: Element): DOMRect[] => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; };
        for (const take of document.querySelectorAll<HTMLElement>('[data-film]')) {
          const { room } = (JSON.parse(take.dataset.film!) as { frame: For<Frame> }).frame[up ? 'tall' : 'wide'], [W, H, mx, my] = up ? [1080, 1920, 180, 480] : [1920, 1080, 320, 180];
          for (const f of take.querySelectorAll<HTMLElement>('.frame')) {
            const words = f.querySelector<HTMLElement>('.words') ?? take.querySelector<HTMLElement>('.claim')!, i = f.querySelector('.still img')!.getBoundingClientRect(), u = i.width / (W + 2 * mx), top = i.top + (my + room) * u, left = i.left + (mx + Number(words.style.getPropertyValue(`--${up ? 'tall' : 'wide'}-free`))) * u;
            if (i.width) for (const e of words.children) if (e.checkVisibility()) for (const b of lines(e)) if (b.bottom > top + 1 && b.right > left + 1 && b.top < top + (H - room) * u) lies.push(`${e.textContent} ${[b.right, b.bottom, left, top].map(Math.round)}`);
          }
        }
        for (const h of document.querySelectorAll('h1, h2, h3')) { const text = h.firstChild instanceof Text ? h.firstChild : null; if (text && h.checkVisibility()) for (const m of text.data.matchAll(/[\p{L}.,!?]+/gu)) { const r = document.createRange(); r.setStart(text, m.index); r.setEnd(text, m.index + m[0].length); if (m[0].length < 15 && r.getClientRects().length > 1) broken.push(m[0]); } }
        const lost = live ? [] : [...document.querySelectorAll('.anchor')].map((a, i) => Math.round(a.getBoundingClientRect().top - document.querySelectorAll('.beat')[i]!.getBoundingClientRect().top)).filter(Boolean);
        return { px: getComputedStyle(document.documentElement).fontSize, live, wide: document.documentElement.scrollWidth, lies: [...new Set(lies)], broken, lost };
      }, size.height > size.width);
      assert.deepEqual(seen, { px: '32px', live: size === DESKTOP, wide: size.width, lies: [], broken: [], lost: [] }, `${size.width} x ${size.height}`);
    });
  });

  // The film grows with its window. Beside it, words that stop growing look like small print.
  it('in a very large window the words grow with the film', async () => {
    const share = (width: number, height: number) => visit({ width, height }, v => v.page.evaluate(() => ['h1', '.lead', '.button', 'footer .note'].map(q => parseFloat(getComputedStyle(document.querySelector(q)!).fontSize) / innerWidth))), [full, large, flat] = [await share(1920, 1080), await share(2560, 1440), await share(2560, 1080)];
    for (const [i, x] of full.entries()) assert.ok(Math.abs(large[i]! / x - 1) < .02 && Math.abs(flat[i]! * 2560 / x / 1920 - 1) < .02, `${full} ${large} ${flat}`);
  });

  // The sign to play is as wide as the window. A line around it would stand outside of the window, and nobody would see it.
  it('whoever uses the keyboard always sees where they are', () => visit(DESKTOP, async v => {
    const seen: string[] = [], lost: string[] = [];
    for (let i = 0; i < 40; i++) {
      await v.page.keyboard.press('Tab'); await v.page.waitForTimeout(60);
      const at = await v.page.evaluate(() => {
        const e = document.activeElement!; if (e === document.body) return null; const name = `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent!.trim()}`;
        const ring = [e, ...e.querySelectorAll('*')].find(x => getComputedStyle(x).outlineStyle === 'solid'); if (!ring) return { name, ring: false };
        const s = getComputedStyle(ring), b = ring.getBoundingClientRect(), by = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth); let [l, t, r, u] = [0, 0, innerWidth, innerHeight];
        for (let x = ring.parentElement; x; x = x.parentElement) if (getComputedStyle(x).overflow !== 'visible' && x !== document.documentElement) { const c = x.getBoundingClientRect(); [l, t, r, u] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(r, c.right), Math.min(u, c.bottom)]; }
        return { name, ring: b.left - by >= l && b.top - by >= t && b.right + by <= r && b.bottom + by <= u };
      });
      if (!at) break; seen.push(at.name); if (!at.ring) lost.push(at.name);
    }
    assert.ok(seen.some(x => /Film ansehen/.test(x)) && seen.length > 8, seen.join('; ')); assert.deepEqual(lost, []);
  }));

  // Another web page can give this computer a name of its own. Only the invisible browser asks here, and it uses the number.
  it('the small server for the invisible browser answers only under its own name', () => withVisits(built.dir, async open => {
    const { url } = await open(DESKTOP), port = new URL(url).port, ask = (host: string): Promise<number> => new Promise((ok, no) => { get(url, { headers: { host } }, r => { r.resume(); ok(r.statusCode!); }).on('error', no); });
    assert.deepEqual(await Promise.all([`127.0.0.1:${port}`, `localhost:${port}`, `boese.example:${port}`, `192.168.0.7:${port}`].map(ask)), [200, 200, 403, 403]);
  }));

  // On a slow line the words stand there in Arial at first. If it runs wider, a text needs a line more until its typeface comes, and then everything below jumps.
  it('the typeface that stands in is as wide as the real one', () => visit(DESKTOP, async v => {
    const faces = await v.page.evaluate(async () => {
      const c = document.createElement('canvas').getContext('2d')!, all: Record<string, [number, number]> = {};
      for (const e of document.querySelectorAll('main :is(h1, h2, h3, p)')) {
        const { fontWeight, fontFamily } = getComputedStyle(e), [real, other] = fontFamily.split(', ').map(x => `${fontWeight} 100px ${x}`) as [string, string], sum = all[real] ??= [0, 0];
        for (const [i, font] of [other, real].entries()) { await document.fonts.load(font); c.font = font; sum[i]! += c.measureText(e.textContent!.trim()).width; }
      }
      return Object.entries(all).map(([face, [other, real]]) => ({ face, share: other / real }));
    });
    assert.ok(faces.length > 1); for (const { face, share } of faces) assert.ok(Math.abs(share - 1) < .01, `${face}: Arial takes ${(share * 100).toFixed(1)} % of its room`);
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
      // The picture of the film is one large sign to play: as wide as the window, and a click anywhere on it is enough.
      const sign = await v.page.evaluate(x => { const a = document.querySelector(`#${x} .film a`)!, b = a.getBoundingClientRect(), s = a.querySelector('svg')!.getBoundingClientRect(); return { label: a.getAttribute('aria-label'), wide: b.width / document.documentElement.clientWidth, size: s.width, inside: s.left > b.left && s.right < b.right && s.top > b.top && s.bottom < b.bottom }; }, id);
      assert.ok(sign.label === 'Film ansehen' && sign.wide > .99 && sign.size >= 80 && sign.inside, JSON.stringify(sign));
      let go = (): void => {}; const wait = new Promise<void>(ok => { go = ok; }); await v.page.route('**/*.mp4', async r => { await wait; await r.fallback(); });
      const count = (what: string): Promise<number> => v.page.locator(`#${id} ${what}`).count();
      await v.page.locator(`#${id} .film a`).click({ position: { x: 40, y: 300 } }); await v.page.waitForTimeout(200); assert.deepEqual([await count('video'), await count('picture')], [1, 1], 'on a slow line the picture stays until the film is there');
      go(); await v.page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > .2); assert.equal(await count('picture'), 0);
      const state = () => v.page.evaluate(x => { const s = document.getElementById(x)!, f = document.querySelector('video')!, t = f.textTracks[0]!, seen = (q: string): string | null => { const e = s.querySelector(q); return e?.checkVisibility() ? e.textContent : null; }; return { controls: f.controls, muted: f.muted, w: f.videoWidth, cues: [...t.cues ?? []].map(c => (c as VTTCue).text), mode: t.mode, lang: t.language, said: seen('.said'), pressed: s.querySelector('button.link')?.getAttribute('aria-pressed'), step: seen('.under .button'), note: seen('.under .note') }; }, id);
      // Subtitles are off as long as the film can be heard, and they never lie on its picture: there they would cover the words of the film.
      const start = { controls: true, muted: false, w: SIZE[format].w / 4, cues: ['Alles an einem Ort.', 'Per Frage durchsuchbar.'], mode: 'hidden', lang: 'de', said: null, pressed: 'false', step: null, note: '6 Sekunden, mit Ton' };
      assert.deepEqual(await state(), start); assert.match(await v.page.evaluate(() => document.querySelector('video')!.currentSrc), new RegExp(`mini-${format}-de-[0-9a-f]+\\.mp4$`));
      const at = (t: number): Promise<void> => v.page.evaluate(async x => { const f = document.querySelector('video')!; f.pause(); f.currentTime = x; await new Promise(ok => { f.onseeked = ok; }); await new Promise(ok => setTimeout(ok, 100)); }, t);
      await v.page.getByRole('button', { name: 'Untertitel' }).click(); await at((cues[1]!.from + cues[1]!.to) / 2); const on = await state(); assert.deepEqual({ ...on, said: flat(on.said!) }, { ...start, said: 'Per Frage durchsuchbar.', pressed: 'true' });
      const below = await v.page.evaluate(() => document.querySelector('.said')!.getBoundingClientRect().top - document.querySelector('video')!.getBoundingClientRect().bottom); assert.ok(below >= 0, 'the words stand below the film');
      await v.page.getByRole('button', { name: 'Untertitel' }).click(); assert.equal((await state()).said, null); await v.page.evaluate(() => { document.querySelector('video')!.muted = true; }); await v.page.waitForTimeout(100); assert.equal((await state()).pressed, 'true', 'whoever turns off the sound gets the words');
      // The button in the last picture of the film is only painted. When the film ends, the real one stands right below it.
      await v.page.evaluate(() => { const f = document.querySelector('video')!; f.currentTime = f.duration - .2; void f.play(); }); await v.page.waitForFunction(() => document.querySelector('video')!.ended); const end = await state(); assert.deepEqual([end.step, end.note], ['Kostenloses Erstgespräch', null]);
      const step = await v.page.evaluate(x => { const b = document.querySelector(`#${x} .under .button`)!, r = b.getBoundingClientRect(), f = document.querySelector('video')!.getBoundingClientRect(); return { to: b.getAttribute('href'), gap: r.top - f.bottom, inside: r.bottom <= innerHeight }; }, id); assert.equal(step.to, 'https://mustermarke.example/kontakt'); assert.ok(step.gap >= 0 && step.gap < 60, JSON.stringify(step));
      await v.page.setViewportSize({ width: size.width, height: 500 }); const box = await v.page.evaluate(() => { const x = document.querySelector('video')!; return { shape: x.clientWidth / x.clientHeight, high: x.clientHeight }; });
      assert.ok(Math.abs(box.shape - SIZE[format].w / SIZE[format].h) < .01 && box.high <= 440, `in a low window the player keeps the shape of the film: ${JSON.stringify(box)}`);
    });
  });

  it('the picture of the film: the second that was asked for, else one that the page has not shown above', async () => {
    // A film that writes its headline for a second, and has it in full strength a little later. A small text comes and goes, and one stands in a card.
    const see = async (_: Format, t: number): Promise<Seen> => ({ texts: [{ id: 'q', card: null, text: t < 1 ? 'Wo st' : 'Wo steht das?', ratio: t < 1.2 ? 1.6 : 16 }, ...(t < 2 ? [{ id: 'k', card: null, text: 'E-Mails', ratio: 2 }] : []), { id: 'ui', card: [0, 0, 9, 9], text: `${t}`, ratio: 9 }] }) as unknown as Seen;
    const made = filmFor(film(), 'de'), of = (sections: unknown[], d = { see }): Promise<number> => posterAt({ ...page, sections: sections as Section[] }, { ...made, scenes: [...made.scenes, { ...made.scenes[1]!, id: 's03', from: 6, to: 9, still: 8.5 }] }, d), hero = { id: 'a', kind: 'hero', scene: 's01' }, two = { id: 'b', kind: 'scenes', scenes: ['s02'] }, last = { id: 'c', kind: 'film' };
    assert.equal(await of([hero, two, { ...last, picture: { scene: 's02', at: 1 } }]), 4); assert.equal(await of([hero, two, { ...last, picture: { scene: 's02' } }]), made.scenes[1]!.still);
    assert.equal(await of([hero, last]), made.scenes[1]!.still, 's02 has not been shown yet');
    assert.equal(await of([hero, two, last]), 1.5, 'all were shown, and the last one is only the sender: the film from its beginning, as soon as its words are complete'); assert.equal(await of([hero, two, last], { see: async () => ({ texts: [] }) as unknown as Seen }), .5, 'a beginning without words');
    assert.match(readFile(join(built.dir, 'index.html')), /mini-wide-poster-5-4-[0-9a-f]+\.webp/);
  });

  // Beside the film stands what the page draws there. Where the two do not fit together there is only the ground, and the picture of the film fades into it.
  it('the picture of the film does not end in a line, however wide the window is', async () => {
    for (const width of [1920, 2400]) await visit({ width, height: 1080 }, async v => {
      await v.go('film'); const { top, bottom } = await v.page.evaluate(async () => { await document.querySelector<HTMLImageElement>('.film img')!.decode(); const { top, bottom } = document.querySelector('.film')!.getBoundingClientRect(); return { top, bottom }; }), png = readPng(await v.page.screenshot()), half = (bottom - top) * 8 / 9, rows = Array.from({ length: Math.min(1080, bottom) - 70 - Math.ceil(top + 70) }, (_, i) => Math.ceil(top + 70) + i);
      for (const [side, at] of [['left', width / 2 - half], ['right', width / 2 + half]] as const) {
        let run = 0, most = 0; for (const y of rows) { const a = png.at(Math.round(at - 3), y), b = png.at(Math.round(at + 3), y); run = a.some((n, i) => Math.abs(n - b[i]!) > 6) ? run + 1 : 0; most = Math.max(most, run); }
        assert.ok(rows.length > 300 && most < rows.length * .08, `${side}, in a window of ${width} px: ${most} of ${rows.length} rows end there`);
      }
    });
  });

  it('the small line below the film says how long it is, says something else, or is left out', async () => {
    const p = film(), s = page.sections.find(x => x.kind === 'film')! as Section & { kind: 'film' };
    await withDrawing(p, filmFor(p, 'de'), async d => {
      const line = async (o: Pick<typeof s, 'note'>): Promise<string | undefined> => (await prepare(p, { ...page, sections: [{ ...s, ...o }] }, d, { media: join(mini.dir, 'out', 'probe'), ahead: true })).data.blocks.map(x => ('note' in x ? x.note : undefined))[0];
      assert.deepEqual([await line({}), await line({ note: { text: 'Demo mit Beispieldaten', fact: 'none' } }), await line({ note: false })], ['6 Sekunden, mit Ton', 'Demo mit Beispieldaten', undefined]);
    });
  });

  // That line counts the scenes as they are now. A draft from before the last change is another film than the one it promises.
  it('says that the film in the page is older than its scenes', async () => {
    const p = film(), s = page.sections.find(x => x.kind === 'film')!, sheet = (format: Format): string => join(mini.dir, 'out', `mini-${format}-de-draft.json`), before = (['tall', 'wide'] as const).map(x => [sheet(x), readFile(sheet(x))] as const);
    try {
      const [tall, wide] = [await sourcePrint(p, 'de', 'tall'), await sourcePrint(p, 'de', 'wide')]; change<Draft>(sheet('tall'), x => { x.made = tall; }); change<Draft>(sheet('wide'), x => { x.seconds = 4.6; });
      await withDrawing(p, filmFor(p, 'de'), async d => {
        const notes = async (): Promise<string[]> => (await prepare(p, { ...page, sections: [s] }, d, { media: join(mini.dir, 'out', 'probe'), ahead: true })).notes.filter(x => /film in the page/.test(x)), one = (what: string): string => `The film in the page is from before its last change (${what}. Export it again, then build the page again: npx studio export mini --ahead`;
        assert.deepEqual(await notes(), [one('wide): it takes 5 seconds instead of 6')]); change<Draft>(sheet('wide'), x => { x.seconds = 6; }); assert.deepEqual(await notes(), [one('wide)')]); change<Draft>(sheet('wide'), x => { x.made = wide; }); assert.deepEqual(await notes(), []);
      });
    } finally { for (const [file, text] of before) writeFileSync(file, text); }
  });

  it('the sign to play covers no words of the film', async () => {
    const p = film(), made = filmFor(p, 'de');
    await withDrawing(p, made, async d => {
      for (const format of ['wide', 'tall'] as const) for (const t of [2.5, 5.5]) {
        const { w, h } = SIZE[format], [x, y] = await d.sign(format, t), r = format === 'tall' ? 111 : 77, words = (await d.see(format, t, true)).texts.filter(b => b.o > .5), near = words.filter(({ box: [l, u, a, b] }) => Math.hypot(Math.max(l - x * w, 0, x * w - a), Math.max(u - y * h, 0, y * h - b)) < r);
        assert.deepEqual(near.map(b => b.text), [], `${format}, second ${t}: the sign at ${x}, ${y}`); assert.ok(Math.abs(x - .5) <= .25 && Math.abs(y - .5) <= .25, 'near the middle');
      }
    });
    // In a small window the film is small, and so is the sign on it. Otherwise it covers more than the place that was found for it.
    for (const size of [{ width: 844, height: 390 }, { width: 360, height: 640 }, { width: 320, height: 640 }, PHONE, DESKTOP]) await visit(size, async v => {
      await v.go('film'); const a = await v.page.evaluate(() => ({ sign: document.querySelector('.film svg')!.getBoundingClientRect().width, film: document.querySelector('.film')!.getBoundingClientRect().height })), most = size.height > size.width ? 280 / 1920 : 200 / 1080;
      assert.ok(a.sign / a.film <= most && a.sign >= 44, `${size.width} x ${size.height}: ${JSON.stringify(a)}`);
    });
  });

  // On a phone the links in the head do not fit into one row. The menu is a part of HTML that opens by itself, so it works without scripts as well.
  it('on a phone the menu can be reached, and the step to take stays in reach without lying on anything', async () => {
    await visit(PHONE, async v => {
      const menu = v.page.locator('.top details'), links = v.page.locator('.top details a'); assert.ok(await menu.isVisible() && !await links.first().isVisible() && !await v.page.locator('.top nav > ul').isVisible());
      await menu.locator('summary').click(); assert.deepEqual(await links.allInnerTexts(), ['So funktioniert es', 'Kontakt']); await links.last().click(); await v.page.waitForTimeout(200);
      assert.ok(!await links.first().isVisible(), 'it closes when a link is taken'); assert.ok(Math.abs(await v.page.evaluate(() => document.getElementById('kontakt')!.getBoundingClientRect().top)) < 400);
      const bar = () => v.page.evaluate(() => { const b = document.querySelector('.bar')!, r = b.getBoundingClientRect(), on = b.checkVisibility({ visibilityProperty: true }), other = [...document.querySelectorAll('main .button')].some(x => { const y = x.getBoundingClientRect(); return y.bottom > 0 && y.top < innerHeight && x.checkVisibility(); }); return { on, other, low: Math.round(innerHeight - r.bottom), to: b.querySelector('a')!.getAttribute('href'), film: [...document.querySelectorAll('.now')].map(f => Math.round(r.top - f.getBoundingClientRect().bottom)).filter(x => x > -100 && x < 100), dark: getComputedStyle(b).backgroundColor }; });
      await v.to(0); let b = await bar(); assert.ok(!b.on && b.other, 'at the top the button of the headline is there'); assert.equal(b.to, 'https://mustermarke.example/kontakt');
      await v.go('ablauf', .5); b = await bar(); assert.ok(b.on && !b.other && b.low === 0, JSON.stringify(b)); assert.deepEqual(b.film, [0], 'the film ends where the strip begins'); assert.equal(b.dark, 'rgb(10, 16, 32)', 'on a dark section it is dark');
      await v.go('kontakt'); b = await bar(); assert.ok(!b.on && b.other, 'where the page asks for the step itself, once is enough');
    });
    await visit({ ...PHONE, script: false }, async v => { assert.ok(!await v.page.locator('.bar').isVisible()); await v.page.locator('.top summary').click(); assert.ok(await v.page.locator('.top details a').first().isVisible()); });
    await visit(DESKTOP, async v => { await v.go('ablauf', .5); assert.ok(!await v.page.locator('.bar').isVisible() && !await v.page.locator('.top details').isVisible()); await v.to(0); assert.ok(await v.page.locator('.top nav > ul').isVisible()); });
  });

  it('the product and its maker stand above the headline', () => visit(PHONE, async v => {
    const name = await v.page.evaluate(() => { const n = document.querySelector('.claim .name')!, h = document.querySelector('h1')!; return { text: n.textContent, above: h.getBoundingClientRect().top - n.getBoundingClientRect().bottom, small: parseFloat(getComputedStyle(n).fontSize) / parseFloat(getComputedStyle(h).fontSize) }; });
    assert.equal(name.text, 'Wissensdatenbank von Muster Marke'); assert.ok(name.above >= 0 && name.above < 40 && name.small < .6, JSON.stringify(name));
  }));

  // The studio shows it as a page from nowhere, so that its scripts cannot reach the studio. Then its own files count as files of another host, and the browser asks more of them.
  it('works in the studio as well', async () => {
    const s = await startStudio(mini.root, { home: mini.home, port: 0 }), browser = await openBrowser();
    try {
      const tab = await browser.newPage({ viewport: DESKTOP }), said: string[] = []; tab.on('console', c => { if (c.type() === 'error') said.push(c.text()); }); tab.on('pageerror', e => said.push(e.message));
      await tab.goto(`${s.url}/page/mini/`); assert.equal(await tab.evaluate(() => self.origin), 'null'); await tab.waitForSelector('.stage.on');
      const button = tab.getByRole('button', { name: 'Umschalten' }); await button.scrollIntoViewIfNeeded(); await tab.waitForFunction(() => !document.querySelector('astro-island[ssr]')); await button.click(); assert.equal(await button.getAttribute('aria-pressed'), 'true');
      await tab.locator('.film a').click(); await tab.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > .2);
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
    const kit = film(), both = { ...kit, brand: { ...kit.brand, textsIn: { en: { cta: 'A free first talk' } } } }; assert.equal(pageProblems(both, { ...page, lang: 'en', title: { text: 'A free first talk', fact: 'brand.cta' } })[0]!.where, 'page.json, section "start"', 'in the language of the page, if the brand kit has it');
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
    one(x => { pinned(x).beats.push({ at: .7, title: { text: 'Ein Wort', fact: 'none' } }); x.sections.at(-1)!.id = `${pinned(x).id}-2`; }, 'id-twice', /"ablauf-2".*beat 2 of "ablauf"/);
    one(x => { x.nav = [{ label: 'Preise', to: '#preise' }]; }, 'link-dead', /#preise/); one(x => { (x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).part = 'fehlt'; }, 'part-missing', /fehlt\.tsx/); one(x => { (x.sections[0] as { kind: string }).kind = 'slider'; }, 'bad-page', /slider.*hero/s);
    one(x => { (x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props.picture = 'asset:nichts'; }, 'asset-unknown', /nichts.*screen/s);
    const list = join(mini.dir, 'assets', 'assets.json'), kept = readFile(list);
    for (const [fact, words] of [[undefined, /photo "screen" shows words and names no fact.*npx studio shoot mini screen/s], ['F9', /names the fact F9, which is not in facts\.md/]] as const) try { change<{ assets: { id: string; fact?: string }[] }>(list, x => { const a = x.assets.find(y => y.id === 'screen')!; if (fact) a.fact = fact; else delete a.fact; }); one(() => {}, 'fact-unknown', words); } finally { writeFileSync(list, kept); }
    const kit = film(), { wide } = kit.brief.places; assert.match(pageProblems({ ...kit, brief: { ...kit.brief, places: { wide } } }, { ...page, sections: [page.sections[0]!, { id: 'nah', kind: 'closeup', title: { text: 'Ein Wort', fact: 'none' }, picture: { scene: 's02', format: 'tall', describe: 'x' } }] } as Page).find(x => x.code === 'format-missing')!.text, /There is no tall film.*Leave "format" out/);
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
    assert.match(said(x => { Object.assign(x.sections.at(-1)!, { theme: 'dark' }); }), /section "\w+" There is "theme", which means nothing here\. Possible are id, dark, air, kind, title, text, note, picture, actions\.$/);
    assert.match(said(x => { Object.assign(x, { theme: 'dark' }); }), /There is "theme", which means nothing here\. Possible are version, lang, title, description, url, nav, legal, sections\.$/);
    assert.match(said(x => { Object.assign((x.sections.at(-1) as Section & { kind: 'call' }).actions[0]!, { link: '#' }); }), /"actions", number 1 has "link", which means nothing here\.$/);
  });

  // Whoever writes page.json has only this guide. T, A and P stand in its examples for a text, a button and a piece of the film.
  it('the guide knows every section with every field, and its examples are right', () => {
    const guide = readFile(join(REPO, '.claude', 'skills', 'make-site', 'SKILL.md')), long = Object.fromEntries([...guide.matchAll(/`([TAP])` is [^`]*`(\{.*?\})`[.,]/g)].map(m => [m[1]!, m[2]!])), full = (x: string): string => x.replace(/(?<=[[ ])[TAP](?=[\],} ]|$)/g, k => full(long[k]!));
    const rows = [...guide.matchAll(/^\| `(\w+)` \|.*\| `(.*)` \|$/gm)].map(([, kind, x]) => ({ id: kind!, kind, ...JSON.parse(`{ ${full(x!).replaceAll('https://…', 'https://example.org/termin')} }`) as object }) as Section);
    assert.deepEqual(pageProblems(film(), { ...page, nav: [], sections: rows }), []);
    const possible = (first: object): string[] => /Possible are (.*)\.$/.exec(found(x => { x.sections[0] = first as Section; })[0]!.text)![1]!.split(', '), kinds = possible({ id: 'x', kind: 'x' });
    assert.deepEqual(kinds.filter(k => !rows.some(s => s.kind === k)), ['part'], 'the command "part" shows its section itself');
    for (const s of [...rows, { id: 'x', kind: 'part', part: 'x', props: {} }]) for (const name of [s.kind, ...possible({ ...s, wrong: 1 })]) assert.match(guide, new RegExp(`["\`]${name}["\`]`), `${s.kind}: "${name}" is missing in the guide`);
  });

  // Many parts hand on what they get: <div {...rest} />. With such a name, a text of page.json would run as a program in the browser of every visitor.
  it('no text of page.json becomes a piece of the page', () => {
    const stops = (props: Record<string, unknown>) => found(x => { Object.assign((x.sections.find(s => s.id === 'teil') as Section & { kind: 'part' }).props, props); }).filter(x => x.level === 'stop').map(x => `${x.where} ${x.text}`), html = { text: '<img src=x onerror="alert(1)">', fact: 'none' };
    for (const [name, props] of [['dangerouslySetInnerHTML', { dangerouslySetInnerHTML: { __html: html } }], ['innerHTML', { innerHTML: html }], ['srcDoc', { items: [{ rest: { srcDoc: html } }] }], ['client:load', { 'client:load': true }], ['set:html', { 'set:html': html }]] as const) { const list = stops(props); assert.equal(list.length, 1, `${name}: ${list.join(' | ')}`); assert.match(list[0]!, new RegExp(`section "teil" "${name}" .*such as "`, 's')); }
    assert.deepEqual(stops({ 'aria-label': html, 'data-ort': 'links', html, items: [{ 'E-Mail: neu': html }] }), [], 'other names are free, and what stands in the text does not matter');
  });

  it('the first page of a new film is complete', async () => {
    const r = await makeRoot(), facts = join(r.dir, 'facts.md'), more = ['Die gezeigten Daten sind erfunden.', 'Die Unterlagen bleiben in dem Haus, in dem sie heute schon liegen, und niemand außerhalb bekommt sie jemals zu sehen.', 'Der Bildschirm sagt "Keine Daten an Dritte".', 'Alles kommt aus einer Hand.']; writeFileSync(facts, `${readFile(facts)}${more.map((x, i) => `- F${i + 3}: ${x} | source: docs/facts.md, "Wissen & Daten"\n`).join('')}`);
    change<{ texts: { id: string; role: string; fact: string; text: object }[] }>(join(r.dir, 'script.json'), x => { x.texts.push({ id: 'demo', role: 'note', fact: 'F3', text: { de: 'Demo mit erfundenen Daten', en: 'Demo with invented data' } }); });
    const second = join(r.dir, 'scenes', 's02.js'); writeFileSync(second, readFile(second).replace("    k.type('ask',", "    k.type('demo', { x: k.W / 2, y: k.H - 150 }, { size: 60, color: k.color.onNight });\n    k.type('ask',"));
    try {
      const p = readProject(r.root, 'mini'), at = await newPage(p), x = readPage(p); assert.equal(at, join(r.dir, 'page.json'));
      assert.deepEqual(pageProblems(p, x).filter(y => y.level === 'stop'), []); assert.deepEqual(x.sections.map(s => s.kind), ['hero', 'scenes', 'sentence', 'text', 'call']);
      // After the film it does not go on with small letters only: the first short fact stands there as large as the headline, and the button beside a piece of the film.
      const [,, one, rest, end] = x.sections as [Section, Section, Section & { kind: 'sentence' }, Section & { kind: 'text' }, Section & { kind: 'call' }]; assert.equal(one.title.fact, 'F5'); assert.deepEqual(rest.paragraphs.map(y => y.fact), ['F4', 'F6'], 'what the small line beside the film says is not said again'); assert.equal(end.picture!.scene, 's02'); assert.ok(end.picture!.describe);
      const said = stillNeeded(p, x).join('\n'); assert.match(said, /"satz".*Der Bildschirm sagt/); assert.match(said, /"kind": "closeup".*"kind": "compare"/); assert.match(said, /"mehr".*"kind": "questions"/);
      assert.ok(!x.sections.some(s => s.kind === 'film'), 'no film was exported, so the page does not promise one'); assert.ok(textsOf(x).every(t => t.fact === 'none' || p.facts.some(f => f.id === t.fact) || t.fact.startsWith('brand.')));
      for (const s of x.sections) if (s.kind === 'scenes') assert.ok(s.place?.tall && s.place.wide && s.beats.length && s.describe && s.note && s.noteAt === 'words', 'on a phone the small line stands with the words, where nothing of the film can lie behind it');
      const hero = x.sections[0]!; assert.ok(hero.kind === 'hero' && hero.scene === 's01' && !hero.note && !hero.noteAt, 'the first scene does not show the note, so nothing beside it says that it does');
      assert.ok(textsOf(x).some(t => t.fact === 'F5' && t.text === 'Der Bildschirm sagt „Keine Daten an Dritte“.'), 'a fact that no scene tells is there, with the quotation marks of its language');
      assert.doesNotMatch(said, /brand kit/); assert.match(stillNeeded(p, { ...x, lang: 'en' }).join('\n'), /The brand kit says "Kostenloses Erstgespräch"[^\n]* only in "de"[^\n]*copyIn\/en/, 'a page in English would have a German button');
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

  // Most films end like this: a piece of the product once more, the button of the brand, and the voice says what to do. On the page nobody can press that button, and it is no headline.
  it('the sender of the film is neither a scene nor the headline of its first page', async () => {
    const r = await makeRoot(); try {
      writeFileSync(join(r.dir, 'facts.md'), `${readFile(join(r.dir, 'facts.md'))}- F3: Das Erstgespräch kostet nichts. | source: docs/facts.md, "Wissen & Daten"\n`);
      writeFileSync(join(r.dir, 'scenes', 's03.js'), `export default { id: 's03', draw(t, k) { k.bg(k.color.paper); k.card({ x: k.W / 2, y: k.H * 0.3 }, { w: 900, h: 400, fill: k.color.ink, r: 28 }); k.card({ x: k.W / 2, y: k.H * 0.7 }, { w: 900, h: 140, fill: k.color.accent, r: 70 }, () => { k.type('brand.cta', { x: 0, y: 0 }, { size: 60, color: k.color.onAccent }); }); } };\n`);
      change<{ duration: number; scenes: object[]; lines: object[] }>(join(r.dir, 'script.json'), x => { x.duration = 9; x.scenes.push({ id: 's03', name: 'der Absender', from: 6, to: 9, still: 2.5 }); x.lines.push({ id: 'l3', scene: 's03', fact: 'F3', text: { de: 'Kostenloses Erstgespräch.', en: 'A free first call.' } }); });
      change<{ starts: object[] }>(join(r.dir, 'edit.json'), x => { x.starts.push({ id: 'l3', t: .3 }); }); for (const lang of ['de', 'en']) writeVoice(r.root, lang);
      const p = readProject(r.root, 'mini'); await newPage(p); const { sections } = readPage(p), [hero] = sections as [Section & { kind: 'hero' }];
      assert.equal(hero.title.text, 'Per Frage durchsuchbar.', 'the last thing that is said about the product'); assert.equal(hero.scene, 's01'); assert.deepEqual(sections.flatMap(s => (s.kind === 'scenes' ? s.scenes : [])), ['s02']); assert.equal((sections.at(-1) as Section & { kind: 'call' }).picture!.scene, 's02');
    } finally { await r.done(); }
  });

  // Beside the words a window of the product gets so small that nobody can read what stands in it.
  it('on a first page the words stand above what is as wide as the film', async () => {
    const r = await makeRoot(), wide = async (from: number, to: number) => {
      writeFileSync(join(r.dir, 'scenes', 's02.js'), `export default { id: 's02', draw(t, k) { k.bg(k.color.paper); k.card({ x: k.W / 2, y: ${(from + to) / 2} }, { w: k.W * 0.87, h: ${to - from}, fill: k.color.ink, r: 28 }); } };\n`); rmSync(join(r.dir, 'page.json'), { force: true });
      const p = readProject(r.root, 'mini'); await newPage(p); return readPage(p).sections.flatMap(s => (s.kind === 'scenes' && s.scenes.includes('s02') ? [s.place!.wide!] : []))[0]!;
    };
    try {
      const above = { at: [960, 410], to: [.5, .42] }; assert.deepEqual(await wide(410, 1010), above); assert.deepEqual(await wide(410, 1170), above, 'what the film itself cuts off below, the window may cut off as well');
      assert.ok((await wide(340, 1040)).zoom! < .7, 'it stands whole in the film and is too high for that, so it stands beside the words');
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
      // The browser of a phone shows its own bars until somebody scrolls, and leaves the page a much lower window.
      writeFileSync(html(), good.replace('</head>', '<style>@media (orientation: portrait) and (max-height: 700px) { .beat .words { translate: 40cqw 34svh } }</style></head>'));
      const low = of(await checkPage(film(), { only: ['cover'] }), 'cover'); assert.ok(low.items.length && low.items.every(x => /In a window of 390 x 664/.test(x.text)), JSON.stringify(low));
      // The bars leave as soon as somebody scrolls down, and then more can be seen at the lower edge. "Verträge" ends 37 pixels below this window, and inside of the one without bars.
      const place = (to: number): string => good.replace(/(tall(?:"|&#34;|&quot;):\{(?:"|&#34;|&quot;)format(?:(?!place).)*place(?:"|&#34;|&quot;):)\{[^}]*\}((?:(?!data-take).)*Per Frage durchsuchbar)/s, (_, a: string, z: string) => `${a}${JSON.stringify({ zoom: 1, at: [540, 0], to: [.5, to] }).replaceAll('"', '&#34;')}${z}`), cut = async (to: number): Promise<string[]> => { writeFileSync(html(), place(to)); assert.notEqual(readFile(html()), good); return of(await checkPage(film(), { only: ['cover'] }), 'cover').items.map(x => x.text); };
      assert.deepEqual(await cut(.44), []); assert.ok((await cut(.52)).some(x => /^In a window of 390 x 664 the lower edge cuts off "Verträge", by 8\d px\.$/.test(x)));
    } finally { writeFileSync(html(), good); }
  });

  // A film that goes on where the hero ends has one stage for both: the headline leaves it, and the words of the first beat come.
  it('from the headline to the first words of the film there is always something to read', async () => {
    const r = await makeRoot(), p = () => readProject(r.root, 'mini'), card = (s: string): string => `k.bg(k.color.paper); k.card({ x: k.pick(540, 1300), y: k.pick(1300, 560), s: ${s} }, { w: 700, h: 400, fill: k.color.accent });`;
    try {
      for (const [id, s] of [['s01', '1'], ['s02', '1 + .2 * k.pr(t, k.from + .5, k.from + 1.5)']]) writeFileSync(join(r.dir, 'scenes', `${id}.js`), `export default { id: '${id}', draw(t, k) { ${card(s!)} } };\n`);
      await newPage(p()); change<Page>(join(r.dir, 'page.json'), x => { for (const s of x.sections) if ('place' in s) delete s.place; }); const { dir } = await buildPage(p(), { ahead: true, say: () => {} });
      await withVisits(dir, async open => {
        for (const size of [DESKTOP, { width: 1920, height: 1080 }, PHONE]) {
          const v = await open(size), silent: number[] = []; assert.ok(await v.page.evaluate(() => !!document.querySelector('.claim')!.closest('.take')!.querySelector('.beat')), 'the headline and the film share one stage');
          for (let y = size.height * .3; y < size.height * 1.5; y += 25) { await v.to(y); await v.page.waitForTimeout(200); if (!await v.page.evaluate(() => [...document.querySelectorAll('.claim > *, .now .words > *')].some(e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight && e.checkVisibility({ opacityProperty: true }); }))) silent.push(Math.round(y)); }
          assert.deepEqual(silent, [], `${size.width} x ${size.height}`);
        }
      });
    } finally { r.done(); }
  });

  // Many scenes begin where the last one has ended. On the page that first picture stands there as long as the stage needs to come into the window, and what has not moved away yet would lie on the words all the time.
  it('a stage comes in with the room of its words free, and without a line above it', async () => {
    const r = await makeRoot(), p = () => readProject(r.root, 'mini'), cover = async (): Promise<string[]> => of(await checkPage(p(), { only: ['cover'] }), 'cover').items.map(x => x.text);
    try {
      writeFileSync(join(r.dir, 'scenes', 's02.js'), `export default { id: 's02', draw(t, k) { const m = k.calm(k.pr(t, k.from, k.from + 0.4)); k.bg(k.color.paper); k.glow(k.W / 2, 0, 900, k.color.accent, 0.5); k.card({ x: k.W / 2, y: k.pick(k.lerp(600, 1300, m), k.lerp(480, 790, m)) }, { w: k.W * 0.87, h: k.pick(1000, 760), fill: k.color.ink, r: 28 }); } };\n`);
      await newPage(p()); const { dir } = await buildPage(p(), { ahead: true, say: () => {} }), file = join(dir, 'index.html'), good = readFile(file); assert.deepEqual(await cover(), []);
      // Both are light, and in the second one a strong light lies on the upper edge of the picture.
      await withVisits(dir, async open => {
        for (const size of [DESKTOP, PHONE]) {
          const v = await open(size), top = (): Promise<number> => v.page.evaluate(() => document.querySelectorAll('.take')[1]!.getBoundingClientRect().top); await v.to(await top() - 300); const y = await top(), png = readPng(await v.page.screenshot()), k = png.w / size.width;
          const step = Math.max(...[.3, .5, .7].map(x => Math.max(...png.at(Math.round(png.w * x), Math.round((y - 2) * k)).map((c, i) => Math.abs(c - png.at(Math.round(png.w * x), Math.round((y + 2) * k))[i]!))))); assert.ok(step < 6, `a line between two stages, ${step} of 255`);
        }
      });
      // The film goes on from there as soon as the reader has come that far, so every beat stays at its moment.
      assert.deepEqual([0, .1, .5, 1].map(x => leftAt({ hold: 0, all: 4, wait: 0, begin: .5 }, x)), [.5, .5, 2, 4]);
      writeFileSync(file, good.replaceAll(/(begin(?:"|&#34;|&quot;):)[\d.]+/g, '$10')); assert.notEqual(readFile(file), good); const found = await cover(); for (const size of ['1440 x 900', '390 x 844']) assert.ok(found.some(x => x.startsWith(`In a window of ${size}, at 0 %, "`)), JSON.stringify(found));
    } finally { await r.done(); }
  });

  // The words of page.json are all that an assistant can change here, so it has to know which of them are too long or too short.
  it('a page that jumps when its typefaces come says which text does it', async () => {
    const good = readFileSync(html(), 'utf8'), { text } = (page.sections[0] as Section & { kind: 'hero' }).title;
    try {
      writeFileSync(html(), good.replace(/size-adjust:[\d.]+%/g, 'size-adjust:200%')); const c = of(await checkPage(film(), { only: ['calm'] }), 'calm'), item = c.items.find(x => /390 x 844/.test(x.text))!; assert.ok(item, JSON.stringify(c));
      const [, first, now] = new RegExp(`the page jumps while it loads: 0\\.\\d+, at most 0\\.1 is good\\. Until the typeface is there, .*"${text}" takes (\\d) lines instead of (\\d)`).exec(item.text) ?? []; assert.ok(Number(first) > Number(now), item.text); assert.match(item.fix, /shorter or longer/);
    } finally { writeFileSync(html(), good); }
  });

  it('what nobody can see, or only just, covers nothing', () => {
    const there = (o: number, moving: boolean): number => solid(filmFor(film(), 'de'), { texts: [], things: [{ id: 'karte', kind: 'card', product: false, box: [0, 0, 900, 900], o, settled: true }] } as unknown as Seen, moving).length;
    assert.deepEqual([0, .1, .5, 1].map(o => there(o, true)), [0, 0, 1, 1]); assert.deepEqual([.5, 1].map(o => there(o, false)), [0, 1], 'nothing stands still there before it has come');
  });

  it('a film that waits for the first words', () => {
    const go = { hold: 3, all: 6, wait: .25 };
    assert.deepEqual([0, .2, .25, .625, 1].map(x => leftAt(go, x)), [3, 3, 3, 4.5, 6]); assert.deepEqual([0, .5, 1].map(x => leftAt({ ...go, wait: 0 }, x)), [3, 4.5, 6]);
  });

  // On a phone the picture of the film is narrower than a piece of it. Around its largest thing alone, half of the piece would be empty ground.
  it('a piece that is larger than the picture of the film shows it in its middle', () => {
    assert.equal(middle(65, 545, 1750, 1080), 540, 'the house at the left keeps its room, and the server beside it is there as well'); assert.equal(middle(0, 900, 1250, 1080), 450, 'what fills its room stays in the middle');
    assert.equal(middle(0, 700, 1250, 1080), 450, 'and so far it can be moved'); assert.equal(middle(340, 740, 555, 1080), 540); assert.equal(middle(0, 200, 360, 1080), 100, 'a small piece shows only what it is about');
  });

  // On the page the film is drawn beyond its picture. A ground that ends there has to fade out. A card or a line of text that has its own edge there is whole.
  it('what ends in a line at the edge of the picture, and what only stands there', async () => {
    const q = await makeRoot(), file = join(q.dir, 'scenes', 's02.js'), all = ['left', 'upper', 'right', 'lower'], cases: [scene: string, sides: string[]][] = [
      ["k.put('screen', k.W / 2, k.H / 2, k.W * 1.12)", all],                                 // a photo as ground. It ends outside of the picture
      ['k.fill(-20, -20, k.W + 40, k.H + 40, 0, k.color.card)', all],
      ['k.card({ x: k.W / 2, y: k.H / 2 }, { w: k.W, h: k.H, r: 0, fill: k.color.card })', all],
      ['k.fill(k.W * .6, k.H - 200, 400, 200, 0, k.color.card)', ['lower']],
      ['k.card({ x: k.W - 150, y: 500 }, { w: 300, h: 600, fill: k.color.card })', []],
      ['k.card({ x: k.W / 2, y: k.H + 230 }, { w: k.W * .9, h: 400, fill: k.color.card })', []],       // waits below the picture until it comes in
      ['k.bg(k.color.paper); k.card({ x: k.W / 2, y: k.H - 70 }, { w: k.W * .9, h: 200, fill: k.color.card })', []],         // its shadow lies on the paper below it
      ["k.card({ x: k.W / 2, y: k.H }, { w: k.W * .7, h: 400, fill: k.color.card }, () => { k.fill(-500, -90, 1000, 90, 0, k.color.ink); k.type('ask', { x: 0, y: 20 }, { size: 90, color: k.color.ink }); })", []],       // it goes on past the edge, and something in it ends there
      ["k.fill(k.W * .6, k.H - 200, 400, 200, 0, k.color.card); k.card({ x: k.W / 2, y: k.H / 2, o: 0 }, { w: k.W * 2, h: k.H * 2, fill: k.color.card })", ['lower']],      // nobody can see the card
    ];
    writeFileSync(file, `export default { id: 's02', draw(t, k) { k.bg(k.color.night); const n = Math.floor((t - k.from) / .3);\n${cases.map(([x], i) => `if (n === ${i}) { ${x}; }`).join('\n')} } };\n`);
    try {
      const p = readProject(q.root, 'mini'), film = filmFor(p, 'de'), { from, to } = film.scenes.find(s => s.id === 's02')!; assert.ok(cases.length * .3 <= to - from);
      await withDrawing(p, film, async d => { const found: unknown[] = []; for (let i = 0; i < cases.length; i++) found.push([cases[i]![0], await d.hard({ format: 'wide', t: from + i * .3 + .15, w: 1280, h: 720, place: { zoom: .75 } })]); assert.deepEqual(found, cases); });
    } finally { await q.done(); }
  });

  it('a still shows nothing that is only half there', async () => {
    const fades = (a: number, b: number) => async (left: number) => { const o = Math.max(0, Math.min(1, (left - a) / (b - a))); return { things: [{ o, settled: o === 0 || o === 1 }, { o: .5, settled: true }], texts: [] }; };
    const before = await restIn(fades(3.8, 4.3), 2, 4); assert.ok(before > 3.6 && before <= 3.8, `just before it comes: ${before}`);
    assert.equal(await restIn(fades(2, 2.5), 2, 4), 3.95, 'otherwise the end of the beat'); assert.equal(await restIn(fades(1, 9), 2, 4), 3.95, 'also if the film never rests');
  });

  it('a number is a claim on the page as well, in digits or in letters', () => {
    const says = (text: string, fact = 'none'): string[] => unproven({ ...page, title: { text, fact }, description: { text: 'Ein Film.', fact: 'none' }, sections: [] } as Page, 15).map(x => x.text);
    assert.deepEqual(says('In zwei Klicks fertig.'), ['"In zwei Klicks fertig." holds the number zwei, but says that it claims nothing.']); assert.equal(says('500 Kunden, doppelt so schnell').length, 2);
    for (const x of ['Der Film, 15 Sekunden', 'Wartungsvertrag Halle 3', '2. Fragen', 'Eine Frage']) assert.deepEqual(says(x), [], x);
    assert.deepEqual(says('In zwei Klicks fertig.', 'F1'), [], 'a fact proves it');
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
      writeFileSync(html(), good.replace('<li>Verträge &amp; Listen</li>', '<li></li>').replace('</main>', '<p style="width:700px;color:#ddd">Zu breit und zu blass</p><h2 style="width:200px">Wartungsvertragsverwaltung</h2><h3 style="width:200px">' + head('Durchsuchbares\u00a0KI-Archiv') + '</h3><a href="fehlt.html">Mehr</a><img src="media/fehlt.webp" width="10" height="10"><style>h1 { color: #ddd }</style></main>'));
      const list = await checkPage(film(), { only: [...ids] });
      assert.match(JSON.stringify(of(list, 'facts')), /teil.*Verträge & Listen.*parts\/toggle\.tsx/); assert.match(JSON.stringify(of(list, 'links')), /fehlt\.html/); assert.match(JSON.stringify(of(list, 'narrow')), /Zu breit/); assert.match(JSON.stringify(of(list, 'narrow')), /1920 x 1080 the word \\"Wartungsvertragsverwaltung\\" is \d+ px wide and has only 200 px/);
      const [word, pair] = ['Wartungsvertragsverwaltung', 'Durchsuchbares KI-Archiv'].map(x => of(list, 'narrow').items.find(i => i.text.includes(`"${x}"`))!); assert.equal(word!.fix, 'Take a shorter word', 'only the film has a "place"'); assert.match(pair!.text, /^In a window of 320 x 640 "Durchsuchbares KI-Archiv" is \d+ px wide and has only 200 px, so it is broken apart\.$/); assert.equal(pair!.fix, 'Write a normal space between these words instead of \\u00a0');
      const pale = /Zu breit.*?a contrast of ([\d.]+):1 \((#\w+) on (#\w+)\)/.exec(JSON.stringify(of(list, 'access')))!; assert.deepEqual([pale[1], pale[2]], [ratio(rgb('#dddddd'), rgb(pale[3]!)).toFixed(1), '#dddddd'], 'the same sum as in the film'); assert.match(JSON.stringify(of(list, 'access')), /fehlt\.webp/);
      const fix = (text: string): string => of(list, 'access').items.find(x => x.text.startsWith(`"${text}" has a contrast`))!.fix; assert.match(fix('Zu breit und zu blass'), /text-foreground/); assert.match(fix((page.sections[0] as Section & { kind: 'hero' }).title.text), /"place"/, 'words beside the film have no classes, but they can stand somewhere else');
      assert.deepEqual(list.map(x => x.state), ['bad', 'bad', 'bad', 'bad']);
    } finally { writeFileSync(html(), good); }
  });

  // Phones come first in one check and last in the other. Whoever repairs the page needs to see both.
  it('shows what it found in both kinds of window, however much that is', async () => {
    const good = readFileSync(html(), 'utf8'), faults: Fault[] = [];
    try { writeFileSync(html(), good.replace('</main>', `${[1, 2, 3, 4, 5].map(n => `<section id="breit${n}"><p style="width:2100px">Zu breit</p></section>`).join('')}</main>`)); await checkPage(film(), { only: ['narrow'], fault: x => { faults.push(x); } }); } finally { writeFileSync(html(), good); }
    const tall = faults.filter(x => x.tall).length; assert.deepEqual([tall, faults.length - tall], [4, 4]);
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

  it('whoever takes a picture of the page waits for the pictures in it, however late they come', () => withVisits(built.dir, async open => {
    const missing = (v: Visit, all: boolean): Promise<string[]> => v.page.evaluate(x => [...document.images].filter(i => { const r = i.getBoundingClientRect(); return i.checkVisibility() && r.width && (x || (r.bottom > 0 && r.top < innerHeight)) && !(i.complete && i.naturalWidth); }).map(i => i.currentSrc || i.src), all);
    const s = page.sections.findLast(x => x.kind === 'scenes')!, late = async (): Promise<Visit> => {
      const v = await open({ ...PHONE, calm: true }); await v.page.waitForLoadState('networkidle'); await v.page.route('**/media/**', async r => { await new Promise(ok => setTimeout(ok, 1500)); await r.continue().catch(() => { /* the visit is over */ }); });
      await v.page.evaluate(() => { document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<div style="height: 9000px"></div>'); for (const e of document.querySelectorAll('picture')) e.innerHTML = e.innerHTML.replaceAll('.webp', '.webp?late'); }); return v;          // a long page that asks for a picture only when somebody comes near it
    };
    const a = await late(); assert.ok((await missing(a, true)).length > 1); await a.through(); assert.deepEqual(await missing(a, true), [], 'the whole page'); const b = await late(); await b.go(s.id, .9); assert.deepEqual(await missing(b, false), [], 'one place');
  }));

  it('pictures of every section, in both sizes', async () => {
    const all = await lookPage(film(), {}), s = page.sections.find(x => x.kind === 'scenes')!; assert.ok(all.length > page.sections.length);
    // The finished picture of a beat is the same everywhere: in its still, where a link leads, and here.
    const stops = [...readFile(join(built.dir, 'index.html')).matchAll(/--stop:([\d.]+)/g)].map(m => Math.round(+m[1]! * 100)); assert.equal(stops.length, s.beats.length);
    for (const [i, b] of s.beats.entries()) assert.equal(all.filter(x => x.caption.includes(`${s.id}, ${stops[i]} %, "${b.title.text}"`)).length, 2, `${b.title.text}: ${all.map(x => x.caption).join('; ')}`);
    assert.ok(all.every(x => existsSync(x.path) && readFileSync(x.path).length < 480_000));
    // The last section is some pixels higher than the large window. Those are only its distance to the foot, and nobody needs a second picture for that.
    const over = await visit(DESKTOP, v => v.page.evaluate(() => document.querySelector('.call')!.getBoundingClientRect().height - innerHeight)); assert.ok(over > 0 && over < 48, `${over}`); assert.equal(all.filter(x => /, kontakt.*1440/.test(x.caption)).length, 1);
    const [one, ...more] = await lookPage(film(), { size: 'phone', at: [`${page.sections[1]!.id}@0.5`] }); assert.equal(more.length, 0); assert.match(one!.caption, new RegExp(`${page.sections[1]!.id}.*50 %.*390`));
    // Two calls can only be compared if the second one does not take the place of the first.
    const names = async (...at: string[]) => (await site.run({ film: 'mini', do: 'look', size: 'phone', at: at.map(x => `${s.id}@${x}`) }, { root: mini.root, who: 'assistant', say: () => {} })).pictures!.map(x => basename(x.path).replace(/\.\w+$/, ''));
    assert.deepEqual([basename(one!.path).replace(/\.\w+$/, ''), ...await names('0.501', '0.504')], [`page-phone-${s.id}-0.5`, `page-phone-${s.id}-0.501`, `page-phone-${s.id}-0.504`]);
    const many = ['0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6'], first = await names(...many), second = await names(...many.map(x => (x === '0.3' ? '0.31' : x)));
    assert.equal(first.length, 2); for (const x of [...first, ...second]) assert.match(x, new RegExp(`^page-phone-${s.id}-0-${s.id}-0\\.6-7-[0-9a-f]{6}-[12]$`)); assert.equal(new Set([...first, ...second]).size, 4, 'another choice of places is another sheet'); assert.deepEqual(await names(...many), first, 'and the same choice takes the place of the old one');
    await assert.rejects(lookPage(film(), { at: ['preise'] }), says('no-section', /preise/, new RegExp(page.sections[0]!.id)));
  });

  // In the calm version nothing is pinned and nothing is empty, so the whole page fits into one picture that shows its rhythm.
  it('a window of any size, and the whole page as somebody sees it who wants no movement', async () => {
    const look = (o: { size?: string; calm?: boolean; at?: string[] }) => site.run({ film: 'mini', do: 'look', ...o }, { root: mini.root, who: 'assistant', say: () => {} }), name = (x: { path: string }) => basename(x.path).replace(/\.\w+$/, ''), s = page.sections.find(x => x.kind === 'scenes')!, half = s.beats.findLast(b => b.at <= .5)!;
    const [small] = (await look({ size: '1024x768', at: [s.id] })).pictures!; assert.equal(name(small!), `page-1024x768-${s.id}`); assert.match(small!.caption, /\(window 1024 x 768\)$/); if (/png$/.test(small!.path)) assert.deepEqual((({ w, h }) => [w, h])(readPng(readFileSync(small!.path))), [1024, 768]);
    const { pictures, text } = await look({ calm: true }); assert.deepEqual(pictures!.map(name), ['page-calm-desktop-1', 'page-calm-phone-1']); assert.match(text, /The whole page/); for (const x of pictures!) for (const id of page.sections.filter(y => y.kind !== 'film').map(y => y.id)) assert.ok(x.caption.includes(id), `${id} is missing in ${x.caption}`);
    const strips = await shootPage(film(), { calm: true, size: 'phone' }), all = await withVisits(built.dir, async open => (await open({ ...PHONE, calm: true })).page.evaluate(() => document.documentElement.scrollHeight)); assert.ok(Math.abs(strips.reduce((n, x) => n + x.png.readUInt32BE(20) / 2, 0) - all) <= 1, 'nothing of the page is missing between two columns'); assert.ok(strips.every(x => x.png.readUInt32BE(16) === 780));
    const [beat] = (await look({ calm: true, size: 'phone', at: [`${s.id}@0.5`] })).pictures!; assert.equal(name(beat!), `page-calm-phone-${s.id}-0.5`); assert.ok(beat!.caption.includes(half.title.text));
    await withVisits(built.dir, async open => { const v = await open({ ...PHONE, calm: true }); await v.go(s.id, .5); assert.equal(await v.page.evaluate(() => document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find(e => e.matches('.beat'))!.querySelector('h2')!.textContent), half.title.text); });
    for (const size of ['5000x300', '1024x200', '1024', 'gross', '1024x']) await assert.rejects(look({ size, at: [s.id] }), says('bad-size', new RegExp(`"${size}".*320 to 2560.*300 to 1600.*1024x768`)));
  });
});

// What comes after the film uses what the film is made of: pieces of its scenes drawn large, and words as large as in the film.
describe('the sections beside the film', () => {
  const LONG = 'Ein Satz, der länger ist als alle anderen, weil er mehrere Dinge auf einmal erklärt und dabei Wörter wie Wartungsvertragsverwaltung und Handbuchverzeichnis braucht, damit man sieht, wie die Seite damit umgeht.';
  const w = (text: string) => ({ text, fact: 'none' }), piece = (scene: string, show?: Piece['show'], at?: number): Piece => ({ scene, describe: `Ein Stück aus ${scene}`, ...(show ? { show } : {}), ...(at === undefined ? {} : { at }) });
  const NEW: Section[] = [
    { id: 'satz', kind: 'sentence', title: w('Jede Antwort zeigt, wo sie steht.'), text: w('Dokument, Seite, Wortlaut.') },
    { id: 'satzlang', kind: 'sentence', dark: true, title: w(LONG) },
    { id: 'nah', kind: 'closeup', title: w('Verträge'), picture: piece('s01', 's01.contracts') },
    { id: 'viel', kind: 'closeup', side: 'left', title: w('Die Frage steht in einem ganzen Satz im KI-Suchfeld'), text: w(LONG), picture: piece('s02', ['s02.field', 'question'], 2.4), actions: [{ label: w('Mehr dazu'), to: '#satz' }] },
    { id: 'zwei', kind: 'compare', title: w('Was sich mit der KI-Suche ändert'), before: { title: w('Heute'), text: w('Sie suchen selbst.'), picture: { ...piece('s01', 'screen'), format: 'tall' } }, after: { title: w('Danach'), text: w(LONG), picture: piece('s02', { wide: [860, 340, 1740, 740], tall: [100, 700, 980, 1100] }, 2) } },
    { id: 'kurz', kind: 'questions', title: w('So fragen Sie die KI-Suche'), items: [{ q: w('Seit wann läuft der Vertrag?'), a: w('Seit dem letzten Jahr.'), source: w('Vertrag, Seite 4') }, { q: w('Geht das auch mit Excel-Listen im Netzwerk?'), a: w('Ja, auch mit alten.') }] },
    { id: 'lang', kind: 'questions', dark: true, air: 'much', title: w('Häufige Fragen'), items: [{ q: w('Wohin gehen unsere Unterlagen?'), a: w(LONG) }, { q: w('Wer richtet das ein?'), a: w('Wir.') }] },
    { id: 'wir', kind: 'text', air: 'little', title: w('Wer wir sind.'), paragraphs: [w('Eine Agentur aus der Region.')] },
    { id: 'inhalt', kind: 'text', title: w('Inhalt'), paragraphs: [w('Ein Absatz.')] },
    { id: 'schluss', kind: 'call', title: w('Was würden Sie die KI-Suche fragen?'), text: w('Per Video oder bei uns.'), picture: piece('s02'), actions: [{ label: { text: 'Kostenloses Erstgespräch', fact: 'brand.cta' }, to: 'https://example.org/termin' }] },
  ];
  let r: TestRoot, made: Built; const p = () => readProject(r.root, 'mini'), opened = <T>(o: VisitOptions, use: (v: Visit) => Promise<T>): Promise<T> => withVisits(made.dir, async open => use(await open(o)));
  before(async () => {
    r = await makeRoot(); await newPage(p()); const scene = join(r.dir, 'scenes', 's02.js');
    // On the page: a quiet outline, something that stands for half a second exactly at the lower edge of the picture, something that only passes the upper one, a card that ends by itself at the right one, and over everything a card that nobody can see.
    writeFileSync(scene, readFile(scene).replace('k.pick(1200, 760)', 'k.pick(900, 760)').replace('k.pointer(', `if (k.mode === 'page') {
      k.outline(k.pick(120, 200), k.pick(960, 560), k.pick(840, 1520), 220, 20, k.alpha(k.color.onNight, 0.16), 4);
      if (t > 4.7 && t < 5.3) k.fill(k.W * 0.7, k.H - 60, 200, 60, 0, k.color.card);
      if (t > 3.2 && t < 3.9) k.fill(k.W * 0.7, (t - 3.5) * 800, 300, 400, 0, k.color.card);
      if (t > 5.4 && k.format === 'wide') k.card({ x: k.W - 100, y: 760 }, { w: 200, h: 200, fill: k.color.card });
      k.group({ x: k.W / 2, y: k.H / 2, o: 0 }, () => { k.card({ x: 0, y: 0 }, { w: k.W, h: k.H, fill: k.color.card }); });
    }
    k.pointer(`));
    writeFileSync(join(r.dir, 'THIRD_PARTY.md'), '# Parts\n\n## Vergleich\n\n- File: `site/parts/vergleich.tsx`\n- Source: <https://21st.dev/@a/components/b>\n- Licence: MIT\n- Changes: Nur die Farben.\n\n## Baustein „raster“\n\n- Datei: `site/parts/raster.tsx`\n- Quelle: [Grid auf 21st.dev](https://21st.dev/@a/components/c)\n- Lizenz: MIT\n- Änderungen: \n');
    change<Page>(join(r.dir, 'page.json'), x => {
      x.sections = [...x.sections.filter(s => s.kind === 'hero' || s.kind === 'scenes'), ...structuredClone(NEW)]; const [hero, scenes] = x.sections as [Section & { kind: 'hero' }, Section & { kind: 'scenes' }];
      Object.assign(hero, { note: w('Demo mit Beispieldaten'), noteAt: 'words' }); Object.assign(scenes, { note: w('Demo mit Beispieldaten'), noteAt: 'edge', beats: [{ at: 0, alone: true, title: w('Und wo steht das?') }, { at: .3, stop: .6, title: w('Per Frage durchsuchbar.') }] });
    });
    made = await buildPage(p(), { ahead: true, say: () => {} });
  }, { timeout: 170_000 });
  after(() => r.done());

  it('a piece of a scene is drawn sharp, for both kinds of window, and what it is about is whole in every one', async () => {
    for (const size of [{ width: 1920, height: 1080 }, DESKTOP, { width: 1024, height: 768 }, { width: 844, height: 390 }, PHONE, { width: 360, height: 640 }]) await opened(size, async v => {
      await v.through(); const tall = size.height > size.width;
      for (const id of ['nah', 'viel', 'schluss']) {
        await v.go(id); await v.page.waitForTimeout(100);
        const a = await v.page.evaluate(async x => { const s = document.getElementById(x)!, i = s.querySelector<HTMLImageElement>('.piece img')!, file = await createImageBitmap(await (await fetch(i.currentSrc)).blob()), shown = i.getBoundingClientRect(), b = s.querySelector('.piece')!.getBoundingClientRect(), t = s.querySelector('.say')!.getBoundingClientRect(), d = document.documentElement.clientWidth; return { alt: i.alt, pixels: file.width / Math.max(shown.width, shown.height) / devicePixelRatio, left: b.left, right: d - b.right, w: b.width / d, h: b.height, apart: Math.max(t.left - b.right, b.left - t.right, b.top - t.bottom), src: i.currentSrc }; }, id), where = `${id}, ${size.width} x ${size.height}: ${JSON.stringify(a)}`;
        assert.match(a.alt, /^Ein Stück aus s0[12]$/); assert.ok(a.pixels > .8, `sharp enough: ${where}`); assert.match(a.src, tall ? /-tall-/ : /-wide-/);
        assert.ok(tall ? a.w > .99 : a.w > .47 && Math.min(a.left, a.right) < 1, `large, and up to the edge of the window: ${where}`); assert.ok(a.apart > -1, `the words stand beside it: ${where}`); if (!tall) assert.ok(id === 'viel' ? a.left < 1 : a.right < 1, `on its side: ${where}`);
      }
    });
    // The card "Verträge" is blue and stands on white. All of it has to be in the drawn piece, with room around it.
    const html = readFile(join(made.dir, 'index.html')), part = html.slice(html.indexOf('id="nah"')), src = /<img[^>]*src="([^"]+)"/.exec(part)![1]!, browser = await openBrowser();
    try {
      const tab = await browser.newPage(), seen = await tab.evaluate(async s => { const b = await createImageBitmap(await (await fetch(s)).blob()), c = new OffscreenCanvas(b.width, b.height).getContext('2d')!; c.drawImage(b, 0, 0); const d = c.getImageData(0, 0, b.width, b.height).data; let l = b.width, t = b.height, r = 0, u = 0; for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) { const i = (y * b.width + x) * 4; if (d[i]! < 60 && d[i + 2]! > 180) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); u = Math.max(u, y); } } return { w: b.width, h: b.height, box: [l, t, r, u].map(n => n / b.width) }; }, `data:image/webp;base64,${readFileSync(join(made.dir, src)).toString('base64')}`);
      assert.equal(seen.w, seen.h); const [l, t, rr, u] = seen.box as [number, number, number, number]; assert.ok(l > .1 && rr < .9 && rr - l > .6, `it fills the piece and is whole: ${JSON.stringify(seen)}`); assert.ok(Math.abs((t + u) / 2 - .5) < .03 && Math.abs((l + rr) / 2 - .5) < .03, 'and stands in its middle');
    } finally { await browser.close(); }
  });

  it('in a comparison today comes first and has no colour, and every picture keeps its words', async () => {
    for (const size of [DESKTOP, { width: 1024, height: 768 }, { width: 844, height: 390 }, PHONE, { width: 360, height: 640 }]) await opened(size, async v => {
      await v.go('zwei'); await v.page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('#zwei img')].every(i => i.currentSrc));
      const list = await v.page.evaluate(() => [...document.querySelectorAll('#zwei figure')].map(f => { const x = f.querySelector('.piece')!, p = x.getBoundingClientRect(), t = f.querySelector('figcaption')!.getBoundingClientRect(); return { src: x.querySelector('img')!.currentSrc, says: `${f.querySelector('h3')!.textContent}: ${x.querySelector('img')!.alt}`, look: getComputedStyle(x).filter, left: p.left, top: p.top, right: p.right, bottom: p.bottom, words: t.top, end: t.bottom }; })), [one, two] = [list[0]!, list[1]!], where = `${size.width} x ${size.height}: ${JSON.stringify(list)}`;
      assert.deepEqual(list.map(x => x.says), ['Heute: Ein Stück aus s01', 'Danach: Ein Stück aus s02']); assert.match(one.look, /^grayscale\(1\)/); assert.equal(two.look, 'none');
      assert.match(one.src, /-tall-/, 'a piece can come from the tall film in every window'); assert.match(two.src, size.width > size.height ? /-wide-/ : /-tall-/);
      for (const x of list) assert.ok(x.words >= x.bottom - 1, `the words stand below their picture: ${where}`);
      assert.ok(size.width > size.height ? Math.abs(one.top - two.top) < 1 && two.left >= one.right - 1 : two.top >= one.end - 1, `side by side, or one pair below the other: ${where}`);
    });
  });

  // A page often has both: what people ask the product, and what they ask before they buy it. They must not look like one table twice.
  it('long answers stand beside their headline, short ones below it in two columns', async () => {
    for (const size of [DESKTOP, { width: 1920, height: 1080 }, PHONE]) await opened(size, async v => {
      const [kurz, lang] = await v.page.evaluate(() => ['kurz', 'lang'].map(id => { const s = document.getElementById(id)!, box = (e: Element) => { const b = e.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) }; }; return { head: box(s.querySelector('h2')!), list: [...s.querySelectorAll('dt')].map(box) }; })), where = `${size.width}: ${JSON.stringify({ kurz, lang })}`, wide = size.width > size.height;
      assert.ok(kurz!.list.every(x => x.top > kurz!.head.bottom), `below: ${where}`); assert.equal(new Set(kurz!.list.map(x => x.left)).size, wide ? 2 : 1, where);
      assert.equal(new Set(lang!.list.map(x => x.left)).size, 1, `one below the other: ${where}`); assert.ok(lang!.list.every(x => (wide ? x.left > lang!.head.right : x.top > lang!.head.bottom)), where); if (wide) assert.ok(Math.abs(lang!.list[0]!.top - lang!.head.top) < 24, `they begin on one height: ${where}`);
    });
  });

  // The letters grow with the window. A column of a fixed width beside them held half as many words on a large screen as on a laptop.
  it('a line holds as many words in a large window as on a laptop', async () => {
    const lines = (size: typeof DESKTOP) => opened(size, v => v.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.lead, .words p:not(.note), .answers dd:not(.note)')].map(e => ({ text: e.textContent!.slice(0, 40), lines: Math.round(e.offsetHeight / parseFloat(getComputedStyle(e).lineHeight)) }))));
    const laptop = await lines(DESKTOP); assert.ok(laptop.filter(x => x.lines > 1).length > 3, JSON.stringify(laptop));
    for (const size of [{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) assert.deepEqual((await lines(size)).filter((x, i) => x.lines > laptop[i]!.lines), [], `${size.width}: ${JSON.stringify(laptop)}`);
  });

  // Where two sections melt into each other, the light of the other one lies on the ground. On a phone it is higher than the distance to the edge, and the words there stood in fog.
  it('the soft edge of a section lies behind its words', async () => {
    for (const size of [DESKTOP, { width: 844, height: 390 }, PHONE, { width: 320, height: 640 }]) await opened(size, async v => {
      await v.through(); await v.page.evaluate(async () => { await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); });
      const rows = await v.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.own:not(.take)')].flatMap(s => { const b = s.getBoundingClientRect(), high = (x: string): number => parseFloat(getComputedStyle(s, x).height); return [...s.querySelectorAll('h2, h3, p, a')].flatMap(e => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter(x => x.top < b.top + high('::before') || x.bottom > b.bottom - high('::after')).map(x => ({ text: e.textContent!, box: [x.left, x.top + scrollY, x.right, x.bottom + scrollY] })); }); }));
      const shot = async () => readPng(await v.page.screenshot({ fullPage: true })), one = await shot(); await v.page.addStyleTag({ content: '.own::before, .own::after { display: none !important; }' }); const two = await shot(), k = one.w / size.width; assert.ok(rows.length > 0);
      // How far the letters stand out from what lies around them, with the light and without.
      const out = (p: typeof one, [l, t, r, b]: number[]): number => { let most = 0; const g = p.at(Math.round(l! * k) + 1, Math.round(t! * k) + 1); for (let y = Math.round(t! * k); y < b! * k; y++) for (let x = Math.round(l! * k); x < r! * k; x++) most = Math.max(most, Math.abs(p.at(x, y)[1]! - g[1]!)); return most; };
      for (const { text, box } of rows) { const [a, b] = [out(one, box), out(two, box)]; assert.ok(a > b * .97, `${size.width} x ${size.height}: "${text.slice(0, 40)}" stands out by ${a} instead of ${b}`); }
    });
  });

  // Towards the words a piece melts into the ground. What it is about keeps its edge, also in a window in which it nearly fills its place.
  it('a piece never fades over what it is about, and no long text makes it so high that it is cut', async () => {
    for (const size of [{ width: 1920, height: 1080 }, DESKTOP, { width: 1024, height: 768 }, { width: 844, height: 390 }, PHONE]) await opened(size, async v => {
      await v.page.addStyleTag({ content: '.closeup { background: #fff !important; } .closeup::before, .closeup::after { display: none !important; } .closeup .piece img { filter: brightness(0); }' });
      for (const id of ['nah', 'viel', 'schluss']) {
        const box = await v.page.evaluate(async x => { const p = document.querySelector<HTMLElement>(`#${x} .piece`)!; if (x === 'viel') document.querySelector<HTMLElement>('#viel .say')!.style.minHeight = '90rem'; p.scrollIntoView({ block: 'center' }); await p.querySelector('img')!.decode(); const b = p.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }, id), png = readPng(await v.page.screenshot()), k = png.w / size.width, side = Math.max(box.w, box.h) * .72, [mx, my] = [box.x + box.w / 2, box.y + box.h / 2], [dx, dy] = [Math.min(box.w, side) / 2 - 3, Math.min(box.h, side) / 2 - 3];
        assert.ok(side < box.w + 1, `${id}, ${size.width} x ${size.height}: ${box.w} x ${box.h} cuts what it is about`);
        for (const [where, x, y] of [['left', mx - dx, my], ['right', mx + dx, my], ['upper', mx, my - dy], ['lower', mx, my + dy]] as const) if (x > 0 && y > 0 && x < size.width && y < size.height) { const at = png.at(Math.round(x * k), Math.round(y * k)); assert.ok(Math.max(...at) < 12, `${id}, ${size.width} x ${size.height}: at the ${where} edge of what it is about the picture is only there by ${Math.round(100 - Math.max(...at) / 2.55)} %`); }
      }
    });
  });

  it('on paper every piece is there as a whole', () => opened(DESKTOP, async v => {
    await v.through(); await v.page.setViewportSize({ width: 720, height: 1000 }); await v.page.emulateMedia({ media: 'print' });
    const list = await v.page.evaluate(() => [...document.querySelectorAll('.piece')].map(p => { const i = p.querySelector('img')!.getBoundingClientRect(), b = p.getBoundingClientRect(), s = p.closest('section')!, h = s.querySelector('h2')!.getBoundingClientRect(); return { id: s.id, shape: b.width / b.height, shown: Math.min(b.width / i.width, b.height / i.height), left: h.left - s.getBoundingClientRect().left }; }));
    assert.equal(list.length, 5); for (const x of list) assert.ok(Math.abs(x.shape - 1) < .3 && x.shown > .99, JSON.stringify(x)); assert.deepEqual([...new Set(list.map(x => Math.round(x.left)))], [0], 'and all headlines have one left line');
  }));

  // This piece shows a little more than the picture of the film, and at its second something stands exactly at the lower edge of it.
  it('a piece does not end in a line where the picture of the film ends', async () => {
    const html = readFile(join(made.dir, 'index.html')), src = [...html.slice(html.indexOf('id="zwei"')).matchAll(/<img[^>]*src="([^"]+)"/g)][1]![1]!, browser = await openBrowser();
    try {
      const tab = await browser.newPage(), { edge, above } = await tab.evaluate(async s => {
        const b = await createImageBitmap(await (await fetch(s)).blob()), c = new OffscreenCanvas(b.width, b.height).getContext('2d')!, side = 880 / .72, y = (n: number) => Math.round((n - 540 + side / 2) / side * b.height); c.drawImage(b, 0, 0);
        const most = (one: number, two: number) => { const [p, q] = [one, two].map(v => c.getImageData(0, v, b.width, 1).data) as [Uint8ClampedArray, Uint8ClampedArray]; return Math.max(...p.map((v, i) => Math.abs(v - q[i]!))); };
        return { edge: most(y(1080) - 3, y(1080) + 3), above: most(y(1020) - 3, y(1020) + 3) };
      }, `data:image/webp;base64,${readFileSync(join(made.dir, src)).toString('base64')}`);
      assert.ok(above > 20, `what stands there can be seen: ${above}`); assert.ok(edge < 10, `and it ends softly: ${edge}`);
    } finally { await browser.close(); }
  });

  // One small word alone on a line, and something that ends in a straight line where the picture of the film ends: neither is wrong, but somebody should look at it.
  it('they pass the checks in every window, and what is only not nice is a hint', async () => {
    const file = join(made.dir, 'index.html'), good = readFile(file), heads = ['Jede Antwort zeigt Ihnen, wo sie<br>steht.', 'Wo<br>steht das in unseren Unterlagen?', 'Alle Unterlagen in einer<br>Wissensdatenbank.', 'Der ganze<br>Film', 'Alles an einem Ort zu finden', 'Eigene Systeme. Durchsuchbares Wissen.', 'Systeme für durchsuchbares<br>Wissen.'], styles: Record<number, string> = { 5: 'width:9em', 6: 'font-size:1.25rem;width:max(11em,100vw - 40rem)' }, small = 'Ihr Wissen<br>antwortet.<br>Mit<br>Fundstelle.';
    const frame = await opened(DESKTOP, v => v.page.evaluate(() => (JSON.parse(document.querySelector<HTMLElement>('[data-take~="ablauf"]')!.dataset.film!) as { frame: For<Frame> }).frame)); assert.deepEqual([frame.wide.soft, frame.tall.soft], [['lower'], ['lower']], 'the page knows that the picture has to fade out at its lower edge, although no still shows why');
    try {
      writeFileSync(file, good.replace(/(&#34;soft&#34;|&quot;soft&quot;|"soft"):\[[^\]]*\]/g, '$1:[]').replace('</main>', `<section id="wort">${heads.map((x, i) => `<h2 style="${styles[i] ?? ''}">${x}</h2>`).join('')}<div class="say"><h2 style="width:6em">${small}</h2></div><h3 style="font-size:3rem;width:6em">${small.replace('Ihr', 'Unser')}</h3></section></main>`)); assert.notEqual(readFile(file).replace(/<section id="wort">.*?<\/section>/, ''), good);
      const { text, data } = await site.run({ film: 'mini', do: 'check' }, { root: r.root, who: 'assistant', say: () => {} }), { checks } = data as { checks: PageCheck[] }, hints = (id: PageCheck['id']) => checks.find(c => c.id === id)!.hints ?? [];
      assert.deepEqual(checks.filter(c => c.state === 'bad').flatMap(c => c.items), []); assert.match(text, /^Nothing is red/);
      const [ends, begins, holds, apart, ...more] = hints('narrow').filter(x => x.where === 'section "wort"'); assert.deepEqual(more, [], 'one hint for each headline, and none for a word that fills its line, or for two that have no room on one');
      assert.match(holds!.text, /^"Ihr Wissen antwortet\. Mit Fundstelle\." has "Mit" alone on its line, in windows of/, 'a headline beside the film gets a little smaller if that keeps the two together'); assert.match(holds!.fix, /"Mit\\u00a0Fundstelle\."/);
      assert.equal(ends!.text, '"Jede Antwort zeigt Ihnen, wo sie steht." ends with "steht." alone on its line, in windows of 320, 360, 390, 844, 1024, 1440 and 1920 px.'); assert.match(ends!.fix, /"sie\\u00a0steht\."/); assert.match(begins!.text, /begins with "Wo" alone on its line/); assert.match(begins!.fix, /"Wo\\u00a0steht"/);
      // In the smaller windows these two have no room on one line. Kept together they would be broken apart there, and the check red.
      assert.deepEqual([apart!.text, apart!.fix], ['"Systeme für durchsuchbares Wissen." ends with "Wissen." alone on its line, in windows of 1024, 1440 and 1920 px.', 'Say it in a shorter or a longer way']);
      assert.deepEqual(hints('cover').map(x => [x.where, x.text.replace(/ at \d+ %,/, '')]), ['1440 x 900', '390 x 844'].map(size => ['section "ablauf"', `In a window of ${size}, something in the film ends in a straight line at the lower edge of its picture, and the window shows more than the picture there.`]));
      assert.match(text, /Not red, but look: section "wort": "Jede Antwort .*\n +Perhaps: /); assert.match(text, /Not red, but look: section "ablauf": In a window of 1440 x 900/);
      // The note stands at the lower edge here, because the section asks for that. Something of the film can lie there.
      writeFileSync(file, good.replace('</head>', '<style>.beat > .note { translate: 50cqw -40svh }</style></head>')); const [lies] = (await checkPage(p(), { only: ['cover'] })).find(c => c.id === 'cover')!.items;
      assert.match(lies!.text, /"Demo mit Beispieldaten" lies on "/); assert.equal(lies!.fix, 'Write "noteAt": "words" into the section "ablauf". Then it stands with the words');
    } finally { writeFileSync(file, good); }
  });

  it('they stand there without scripts and without movement', async () => {
    for (const o of [{ script: false }, { calm: true }]) for (const size of [DESKTOP, { width: 360, height: 640 }]) await opened({ ...size, ...o }, async v => {
      // The note stands with the words or at the edge of the film, so it is there twice, and one of the two can be seen.
      await v.through(); const gone = await v.page.evaluate(() => { const all = [...document.querySelectorAll('main :is(h1, h2, h3, p, dt, dd, figcaption)')], seen = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); return all.filter(e => !all.some(x => x.textContent === e.textContent && seen(x))).map(e => e.textContent); }); assert.deepEqual(gone, []);
      assert.equal(await v.page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.piece img')].filter(i => i.checkVisibility() && i.naturalWidth > 0).length), 5);
    });
  });

  // Whoever gets the folder of a page opens the file in it. The browser refuses its scripts there, and a page that waits for them would show one picture and hardly a word.
  it('the file itself can be opened, too', async () => {
    const browser = await openBrowser();
    try {
      const tab = await browser.newPage({ viewport: DESKTOP }); await tab.goto(pathToFileURL(join(made.dir, 'index.html')).href);
      assert.deepEqual(await tab.evaluate(() => [...document.querySelectorAll('main :is(h1, h2, .lead)')].filter(e => !e.checkVisibility({ opacityProperty: true })).map(e => e.textContent)), []);
    } finally { await browser.close(); }
  });

  it('a section takes the ground of its scene, and text on it can be read', () => opened(DESKTOP, async v => {
    const look = await v.page.evaluate(() => Object.fromEntries(['nah', 'viel', 'lang', 'wir', 'schluss'].map(id => { const e = document.getElementById(id)!; return [id, [e.matches('.dark'), getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('h2')!).color]]; }))) as Record<string, [boolean, string, string]>;
    assert.deepEqual(Object.values(look).map(x => x[0]), [false, true, true, false, true], 'a dark scene makes a dark section'); assert.notEqual(look.viel![2], look.nah![2]);
  }));

  // Browsers break after every hyphen, and then the last headline of a page says "Eigene KI-" and "Systeme.".
  it('a short compound stays on one line of a headline', () => opened(DESKTOP, async v => {
    for (let width = 320; width < 1500; width += 40) {
      await v.page.setViewportSize({ width, height: 800 }); const apart = await v.page.evaluate(() => [...document.querySelectorAll('main :is(h1, h2, h3, dt)')].flatMap(h => {
        const walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), tops = new Set<number>(); for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of n.textContent!.matchAll(/(?:KI|Excel)-\p{L}+/gu)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); for (const b of r.getClientRects()) tops.add(Math.round(b.top)); }
        return tops.size > 1 ? [h.textContent] : [];
      })); assert.deepEqual(apart, [], `in a window of ${width} px`);
    }
    for (const file of readdirSync(join(import.meta.dirname, '../site/astro/src/sections'))) assert.doesNotMatch(readFile(join(import.meta.dirname, '../site/astro/src/sections', file)), /<(?:h[1-6]|dt|Title)(?:\s[^>]*[^/>])?>\{/, `${file} prints a headline without head()`);
  }));

  it('the distances are not all the same, and a section can ask for another one', () => opened(DESKTOP, async v => {
    const air = await v.page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('main > section[id]')].map(e => { const s = getComputedStyle(e); return [e.id, parseFloat(s.paddingTop)]; }))); assert.ok(air.lang! > air.kurz! * 1.5 && air.wir! < air.kurz! * .7 && air.satz! > air.kurz!, JSON.stringify(air));
  }));

  // A whole black window with one line looks broken. Quiet outlines may stand there, and the words keep out of their way.
  it('while the film waits, its first picture may show outlines: the words stay above them, in every window', async () => {
    for (const size of [{ width: 1920, height: 1080 }, DESKTOP, { width: 1024, height: 768 }, { width: 844, height: 390 }, PHONE, { width: 360, height: 640 }]) for (const calm of [false, true]) await opened({ ...size, calm }, async v => {
      await v.go('ablauf', calm ? undefined : .1); await v.page.waitForTimeout(250); const tall = size.height > size.width;
      const a = await v.page.evaluate(up => { const f = document.querySelector<HTMLElement>('.alone')!, s = f.getBoundingClientRect(), t = f.querySelector('h2')!.getBoundingClientRect(), g = JSON.parse(f.closest<HTMLElement>('.take')!.dataset.film!).frame[up ? 'tall' : 'wide'] as Frame; return { place: g.place, w: s.width, h: s.height, top: t.top - s.top, bottom: t.bottom - s.top }; }, tall);
      const line = onPage(tall ? 'tall' : 'wide', a.place, a.w, a.h)([0, tall ? 960 : 560, 0, 0])[1]; assert.ok(a.top > 0 && a.bottom <= line + 1, `${size.width} x ${size.height}: the words reach ${Math.round(a.bottom)}, the outline begins at ${Math.round(line)}`);
    });
  });

  // The live film draws its light up to the edges of the window. A still is a picture with four sides, and with a small zoom they lie inside of the window.
  it('a still that is smaller than its window ends softly on every side', async () => {
    for (const size of [DESKTOP, PHONE]) await opened({ ...size, calm: true }, async v => {
      await v.go('ablauf-2'); const [l, t, r, b] = await v.page.evaluate(() => { const take = document.querySelector<HTMLElement>('[data-take~="ablauf"]')!; for (const w of ['wide', 'tall']) take.style.setProperty(`--${w}-zoom`, '.5'); const x = take.querySelectorAll('.beat')[1]!.querySelector('.still img')!.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom]; }) as [number, number, number, number];
      const png = readPng(await v.page.screenshot()), k = png.w / size.width, px = (x: number, y: number) => png.at(Math.round(Math.min(png.w - 1, Math.max(0, x * k))), Math.round(Math.min(png.h - 1, Math.max(0, y * k)))), apart = (a: number[], c: number[]): boolean => a.some((n, i) => Math.abs(n - c[i]!) > 2);
      const ends = (at: number, upright: boolean, inwards: 1 | -1): boolean => { const from = Math.max(0, upright ? t : l), to = upright ? Math.min(size.height, b) : Math.min(size.width, r), point = (n: number, x: number) => (upright ? px(n, x) : px(x, n)); let run = 0, most = 0; for (let x = from; x < to; x++) { run = apart(point(at - 3 * inwards, x), point(at + 3 * inwards, x)) ? run + 1 : 0; most = Math.max(most, run); } return most > (to - from) * .08; };
      const sides = ([['left', l, true, 1], ['upper', t, false, 1], ['right', r, true, -1], ['lower', b, false, -1]] as const).filter(([, at, upright]) => at > 4 && at < (upright ? size.width : size.height) - 4); assert.ok(sides.length > 1, `its sides lie in the window: ${[l, t, r, b].map(Math.round)}`);
      assert.deepEqual(sides.filter(([, at, upright, inwards]) => ends(at, upright, inwards)).map(([side]) => side), [], `${size.width} x ${size.height}: no side ends in a line`);
    });
  });

  it('without movement a link to a beat leads to its picture, in every window', async () => {
    for (const size of [DESKTOP, PHONE]) await opened({ ...size, calm: true }, async v => {
      const off = await v.page.evaluate(() => ['ablauf', 'ablauf-2'].map((id, i) => Math.round(document.getElementById(id)!.getBoundingClientRect().top - document.querySelectorAll('[data-take~="ablauf"] .beat')[i]!.getBoundingClientRect().top))); assert.deepEqual(off, [0, 0], `${size.width}`);
    });
  });

  it('a beat says where a link to it leads', () => opened(DESKTOP, async v => {
    await v.go('ablauf-2'); const now = await v.page.evaluate(() => { const take = document.querySelector<HTMLElement>('[data-take~="ablauf"]')!, way = take.querySelector('.travel')!.getBoundingClientRect(), lead = parseFloat(getComputedStyle(take).getPropertyValue('--lead')) || 0; return { share: (take.querySelector<HTMLElement>('.stage')!.offsetHeight - way.top - lead) / (way.height - lead), still: take.querySelector('.now img')!.getAttribute('src')! }; });
    assert.ok(Math.abs(now.share - .6) < .01, `it leads to ${now.share.toFixed(2)}`); assert.match(now.still, /-wide-4-3-/, 'the still of this beat shows the same moment: the film waits until 0.3, then 3 s in 0.7');
    const q = p(), x = readPage(q), beats = (x.sections[1] as Section & { kind: 'scenes' }).beats; for (const stop of [.2, 1]) { beats[1]!.stop = stop; assert.match(pageProblems(q, x).find(y => y.code === 'beat-stop')!.text, /from 0\.3 on and before 1\./); }
  }));

  it('the note stands where the section wants it: with the words, at the lower edge, or on a phone above the film, and never on the words', async () => {
    const at = (v: Visit, id: string) => v.page.evaluate(x => {
      const take = document.querySelector<HTMLElement>(`[data-take~="${x}"]`)!, room = document.createElement('i'); room.style.cssText = 'position:absolute;height:var(--room)'; take.append(room); const film = room.getBoundingClientRect().height; room.remove();
      const n = [...take.querySelectorAll('.note')].filter(e => e.checkVisibility()), letters = document.createRange(); letters.selectNodeContents(n[0]!); const b = letters.getBoundingClientRect(), f = take.querySelector('.frame.now')!.getBoundingClientRect(), t = [...take.querySelectorAll('.claim .lead, .now .words > :not(.note)')].at(-1)!.getBoundingClientRect(); return { n: n.length, words: Math.round(b.top - t.bottom), edge: Math.round(f.bottom - b.bottom), film: Math.round(f.top + film - b.bottom) };
    }, id);
    for (const size of [PHONE, { width: 360, height: 640 }]) await opened(size, async v => {
      await v.go('start'); const a = await at(v, 'start'); assert.ok(a.n === 1 && a.words >= 0 && a.words < 30, JSON.stringify(a)); await v.go('ablauf-2'); const b = await at(v, 'ablauf'); assert.ok(b.n === 1 && b.edge > 0 && b.edge < 40, JSON.stringify(b));
      await v.page.evaluate(() => { document.querySelector('[data-take~="ablauf"]')!.classList.remove('note-edge'); }); const c = await at(v, 'ablauf'); assert.ok(c.n === 1 && c.words > 20 && Math.abs(c.film - 16) < 3, `without a wish right above the film: ${JSON.stringify(c)}`);
      await v.page.evaluate(() => { document.querySelector('[data-take~="ablauf"] .now h2')!.insertAdjacentHTML('afterend', '<p class="lead">Dokument, Seite und Wortlaut stehen bei jeder einzelnen Antwort. So prüfen Sie selbst nach, was im Vertrag steht, und müssen niemandem glauben. Das geht mit jedem Dokument in Ihrem Haus.</p>'); }); const d = await at(v, 'ablauf'); assert.ok(d.n === 1 && d.words > 6 && (size === PHONE || d.film < 10), `a long text pushes it down where it has to: ${JSON.stringify(d)}`);
    });
    await opened(DESKTOP, async v => {
      await v.go('start'); const a = await at(v, 'start'); assert.ok(a.n === 1 && a.words >= 0 && a.words < 30, JSON.stringify(a)); await v.go('ablauf-2');
      const turn = (x: string) => v.page.evaluate(y => { document.querySelector('[data-take~="ablauf"]')!.classList.toggle(y); }, x), b = await at(v, 'ablauf'); await turn('note-edge'); const c = await at(v, 'ablauf'); await turn('note-words'); const d = await at(v, 'ablauf');
      for (const x of [b, c]) assert.ok(x.n === 1 && x.edge > 0 && x.edge < 40, `at the lower edge, with the wish and without: ${JSON.stringify(x)}`); assert.ok(d.n === 1 && d.words >= 0 && d.words < 40, `with the words: ${JSON.stringify(d)}`);
    });
  });

  // The strip with the button takes a part of the window away, so the film stands a little higher. The words above it must not lose that room.
  // The words move up with the film, as long as there is room above them. What is left of the 68 pixels of the strip is a few of them.
  it('on a phone the strip with the button takes hardly any room from the words above the film', async () => {
    for (const size of [PHONE, { width: 390, height: 664 }, { width: 360, height: 640 }]) await opened(size, async v => {
      const [without, now] = await v.page.evaluate(() => [false, true].map(on => { document.documentElement.classList.toggle('acts', on); const take = document.querySelector<HTMLElement>('[data-take~="ablauf"]')!, f = take.querySelectorAll('.beat')[1]!, room = document.createElement('i'); room.style.cssText = 'position:absolute;height:var(--room)'; take.append(room); const film = room.getBoundingClientRect().height; room.remove(); return Math.round(film - (f.querySelector('.words')!.getBoundingClientRect().top - f.getBoundingClientRect().top)); })) as [number, number];
      assert.ok(now >= without - 68 / 6, `${size.width} x ${size.height}: ${now} px instead of ${without}`);
    });
  });

  it('the licences are written in the language of the page, and no file of ours is named there', () => {
    const text = plain(readFile(join(made.dir, 'lizenzen', 'index.html'))); assert.match(text, /Vergleich Quelle https:\/\/21st\.dev\/@a\/components\/b Lizenz MIT Änderungen Nur die Farben\. Baustein „raster“ Quelle Grid auf 21st\.dev Lizenz MIT/); assert.doesNotMatch(text, /Datei|File|\.tsx|Changes|Source/);
  });

  // Three things that nobody sees in page.json: a line that is gone, words that come late, and words that get hardly any room.
  it('the build says what a scene leaves out, how long the film goes on without words, and what stands in the way of them', async () => {
    const line = made.notes.filter(x => /k\.pointer/.test(x)); assert.equal(line.length, 1, made.notes.join('\n')); assert.match(line[0]!, /\bs02\b.*k\.line/); assert.doesNotMatch(line[0]!, /s01/); assert.ok(!made.notes.some(x => /without words|beside the words/.test(x)), made.notes.join('\n'));
    const q = p(), files = ['s01', 's02'].map(x => join(r.dir, 'scenes', `${x}.js`)), old = files.map(readFile);
    try {
      // Now the second scene begins with the picture with which the first one ends, so the headline and the film share one stage.
      for (const f of files) writeFileSync(f, readFile(f).replace('draw(t, k) {', 'draw(t, k) {\n    if (Math.abs(t - 3) < 0.05) { k.bg(k.color.paper); return; }'));
      await withDrawing(q, filmFor(q, 'de'), async d => {
        const notes = async (at: number, to: [number, number]): Promise<string[]> => { const x = readPage(q); x.sections.length = 2; const [hero, s] = x.sections as [Section & { kind: 'hero' }, Section & { kind: 'scenes' }]; delete hero.place; Object.assign(s, { screens: 3, place: { wide: { to } }, beats: [{ at, title: w('Und wo steht das?') }] }); return (await prepare(q, x, d, { media: join(r.dir, 'out', 'probe'), ahead: true })).notes.filter(n => !/k\.pointer/.test(n)); };
        const [late, narrow, ...more] = await notes(.1, [.3, .5]); assert.deepEqual(more, []);
        assert.match(late!, /"ablauf", beat 1 "Und wo steht das\?": .* up to 180 px .* 1440 x 900\..*second 3\.3 of the film.*"at": 0/);
        assert.match(narrow!, /"ablauf", beat 1 "Und wo steht das\?": ".+" reaches up beside the words, .*1440 x 900 .* only \d+ px/); const y = +/"to": \[0\.3, ([\d.]+)\]/.exec(narrow!)![1]!; assert.ok(y > .5, narrow);
        assert.deepEqual(await notes(0, [.3, y]), [], 'what it says is enough'); assert.equal((await notes(0, [.3, y - .02])).length, 1, 'and less is not');
      });
    } finally { files.forEach((f, i) => { writeFileSync(f, old[i]!); }); }
  });

  it('an unknown name in a piece: the answer names what is there', async () => {
    const fails = async (show: Piece['show'], code: string, words: RegExp) => { const q = p(), x = readPage(q); (x.sections.find(s => s.id === 'nah') as Section & { kind: 'closeup' }).picture.show = show!; await assert.rejects(withDrawing(q, filmFor(q, 'de'), d => prepare(q, x, d, { media: join(r.dir, 'out', 'probe'), ahead: true })), says(code, words)); };
    await fails('s01.vertrag', 'show-unknown', /section "nah".*"s01\.vertrag".*second 2\.5.*s01\.screen.*s01\.contracts/s); await fails(['s01.contracts', 'place'], 'show-unknown', /"place"/); await fails({ tall: [0, 0, 100, 100] }, 'show-unknown', /"wide"/);
  });
});

// A phone writes into every photo where and when it was taken, and by whom. In the studio nobody sees that, in the finished page everybody could read it.
// A film can be made for one format only. Its page is opened in every window all the same.
describe('a film for one kind of window', () => {
  const made = {} as Record<Format, { r: TestRoot; dir: string }>, p = (f: Format) => readProject(made[f].r.root, 'mini'), html = (f: Format): string => join(made[f].dir, 'index.html');
  before(async () => {
    for (const only of ['tall', 'wide'] as const) {
      const r = await makeRoot(), brief = join(r.dir, 'brief.md'), scene = join(r.dir, 'scenes', 's01.js'); made[only] = { r, dir: '' }; writeFileSync(brief, readFile(brief).replace(only === 'tall' ? /place-wide:.*\n/ : /place-tall:.*\n/, ''));
      // The tall one begins in the dark, so the head of its page stands on a dark ground.
      if (only === 'tall') writeFileSync(scene, readFile(scene).replace('k.bg(k.color.paper)', 'k.bg(k.color.night)').replace("'left'), color: k.color.ink", "'left'), color: k.color.onNight"));
      await newPage(p(only)); made[only].dir = (await buildPage(p(only), { ahead: true, say: () => {} })).dir;
    }
  }, { timeout: 170_000 });
  after(async () => { for (const x of Object.values(made)) await x.r.done(); });

  it('passes the checks in every window, and its menu can be read on a dark ground', async () => {
    for (const only of ['tall', 'wide'] as const) assert.deepEqual((await checkPage(p(only), { only: ['narrow', 'cover', 'access'] })).flatMap(x => x.items.map(i => `${only}, ${x.id}, ${i.where}: ${i.text}`)), []);
    await withVisits(made.tall.dir, async open => { const v = await open(DESKTOP), ink = await v.page.evaluate(() => getComputedStyle(document.querySelector('.top nav li a')!).color.match(/\d+/g)!.map(Number)); assert.ok(ratio(ink.slice(0, 3), [10, 16, 32]) > 7, `${ink}`); });
  });

  it('fills the room that the words leave: beside them in a wide window, below them on a phone', async () => {
    for (const only of ['tall', 'wide'] as const) {
      const film_ = filmFor(p(only), 'de'), x = readPage(p(only)), win: Format = only === 'tall' ? 'wide' : 'tall'; await withDrawing(p(only), film_, async d => {
        for (const s of x.sections) if (s.kind === 'hero' || s.kind === 'scenes') {
          const boxes = []; for (const id of s.kind === 'hero' ? [s.scene!] : s.scenes) boxes.push(...solid(film_, await d.see(only, film_.scenes.find(y => y.id === id)!.still)).map(y => y.box));
          for (const [w, h] of win === 'wide' ? [[1920, 1080], [1440, 900], [1024, 768]] : [[390, 844], [360, 640]]) {
            const list = boxes.map(onPage(only, placeOf(only, s.place![win]), w!, h!)), [l, t, r, b] = [Math.min(...list.map(y => y[0])) / w!, Math.min(...list.map(y => y[1])) / h!, Math.max(...list.map(y => y[2])) / w!, Math.max(...list.map(y => y[3])) / h!], where = `${only}, "${s.id}", ${w} x ${h}: ${[l, t, r, b].map(y => y!.toFixed(2))}`;
            if (win === 'wide') assert.ok(l! > .4 && r! > .85 && r! < 1 && b! - t! > .5, where); else assert.ok(r! - l! > .7 && l! >= 0 && r! <= 1 && t! > .3, where);
          }
        }
      });
    }
  });

  // page.json knows windows, and the film of this one is tall in both of them.
  it('what the check proposes is written where the page looks for it', async () => {
    const good = readFile(html('tall')), q = '(?:"|&#34;|&quot;)';
    try {
      const bad = good.replace(new RegExp(`(${q}wide${q}:\\{${q}format${q}:${q}tall${q}(?:(?!${q}to${q}).)*${q}to${q}:)\\[[^\\]]*\\]`, 'g'), '$1[1.1,0.5]'); assert.notEqual(bad, good); writeFileSync(html('tall'), bad);
      const { items } = (await checkPage(p('tall'), { only: ['cover'] }))[0]!; assert.ok(items.length && items.every(x => /1440|1024|1366|844/.test(x.text)), JSON.stringify(items)); for (const x of items) assert.match(x.fix, /"place", "wide", "to"/);
    } finally { writeFileSync(html('tall'), good); }
  });
});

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
    const head = (x: string) => `// ${x} by A, https://21st.dev/@a/components/${x.toLowerCase()}\n// Licence: MIT, see THIRD_PARTY.md.\n`; writeFileSync(join(r.dir, 'THIRD_PARTY.md'), `# Parts\n${['Schalter', 'Altteil'].map(x => `\n## ${x}\n\n- Quelle: <https://21st.dev/@a/components/${x.toLowerCase()}>\n- Lizenz: MIT\n`).join('')}`);
    writeFileSync(join(parts, 'teil.tsx'), "import { Schalter } from './schalter';\nexport default function Teil({ id, title }: { id: string; title: string }) { return <section id={id}><h2>{title}</h2><Schalter label={title} /></section>; }\n");
    writeFileSync(join(parts, 'schalter.tsx'), head('Schalter') + "import { useState } from 'react';\nexport function Schalter({ label }: { label: string }) { const [on, setOn] = useState(false); return <button type=\"button\" className=\"min-h-11 p-[13px]\" aria-pressed={on} onClick={() => setOn(!on)}>{label}</button>; }\n");
    writeFileSync(join(parts, 'liegt-herum.tsx'), head('Altteil') + 'export default function Alt() { return <p className="bg-[url(../../../../../.gitignore)]" />; }\n');
    change<Page>(join(r.dir, 'page.json'), x => {
      const pinned = x.sections.find(s => s.kind === 'scenes')!; pinned.beats[0]!.alone = true; pinned.beats.push({ at: .5, title: { text: 'Danach', fact: 'none' }, text: { text: 'Kurz', fact: 'none' } });
      x.sections.splice(-1, 0, { id: 'worte', kind: 'text', title: { text: 'Worte', fact: 'none' }, paragraphs: [{ text: 'Absatz', fact: 'none' }] }, { id: 'fragen', kind: 'questions', title: { text: 'Fragen', fact: 'none' }, items: [{ q: { text: 'Was?', fact: 'none' }, a: { text: 'Das', fact: 'none' } }] }, { id: 'teil', kind: 'part', part: 'teil', props: { title } });
      x.url = 'https://www.example.org/film/'; x.legal = [{ label: `Impressum ${RUN}`, to: 'https://example.org/"><script>document.documentElement.dataset.ran=3</script>' }];
      const mark = (v: unknown): void => { if (typeof v !== 'object' || !v || v === title) return; if ('fact' in v && 'text' in v) v.text = `${String(v.text)} ${RUN}`; else Object.values(v).forEach(mark); }; mark(x);
    });
    mkdirSync(dirname(OTHERS), { recursive: true }); writeFileSync(OTHERS, ''); made = await buildPage(p(), { ahead: true, say: () => {} }); alone = existsSync(OTHERS);
  }, { timeout: 170_000 });
  after(async () => { rmSync(OTHERS, { force: true }); await r.done(); });

  // The code of a part that the page has given up may lie there for a while, and its papers have to stay with it. Nobody reads about it on the page.
  it('the licences name what the page shows, also what a part takes in, and nothing else', () => {
    const text = plain(readFile(join(made.dir, 'lizenzen', 'index.html'))); assert.match(text, /Schalter Quelle https:\/\/21st\.dev\/@a\/components\/schalter Lizenz MIT/); assert.doesNotMatch(text, /Altteil/);
  });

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
      for (const x of alone) assert.match(x.fix, /waits at its first picture.*has to leave the words free: quiet outlines may stand below them.*scene s02.*scenes\/s02\.js let ".+" come in a little later if \(k\.mode === 'page'\)/s); for (const x of next) assert.doesNotMatch(x.fix, /k\.mode/);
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
      const entry = papers(); assert.match(entry, /## Baustein „comparison-03“\n\n- Datei: `site\/parts\/comparison-03\.tsx`\n- Quelle: \[Comparison Section auf 21st\.dev\]\(https:[^)]+\)\n- Urheber: \[Mohammad Shehadeh\]\([^)]+\)\n- Lizenz: MIT\n- Änderungen: \n/); assert.ok(entry.includes(address)); assert.equal((await addPart(p(), { address: `${address}/`, code: one.file, read })).file, one.file); assert.equal(papers(), entry, 'the second time changes the entry instead of adding one'); assert.equal(readFile(one.file), text, 'and the head stands there once');
      // An entry from before is in English, and somebody has given it a name and written down what was changed. Only the lines of the studio are new.
      writeFileSync(join(r.dir, 'THIRD_PARTY.md'), `# Parts\n\n## Gegenüberstellung\n\n- File: \`site/parts/alt.tsx\`\n- Source: <${address}>\n- Author: Eva\n- Licence: MIT\n- Copyright: © 2026 Eva\n- Changes: Nur die Farben.\n`); await addPart(p(), { address, code: one.file, read });
      assert.match(papers(), /^# Parts\n\n## Gegenüberstellung\n\n- Datei: .*\n- Quelle: .*\n- Urheber: .*\n- Lizenz: MIT\n- Copyright: © 2026 Eva\n- Changes: Nur die Farben\.\n$/);
      change<Page>(join(mini.dir, 'page.json'), x => x); writeFileSync(join(r.dir, 'page.json'), readFile(join(mini.dir, 'page.json')).replace('"lang": "de"', '"lang": "en"')); rmSync(join(r.dir, 'THIRD_PARTY.md')); await addPart(p(), { address, code: one.file, read }); assert.match(papers(), /## Part "comparison-03"\n\n- File: .*\n- Source: \[Comparison Section on 21st\.dev\]\(.*\n- Author: .*\n- Licence: MIT\n- Changes: \n/, 'the page decides about the language'); rmSync(join(r.dir, 'page.json'));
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
    const file = join(mini.dir, 'site', 'parts', 'versuch.tsx'); assert.deepEqual(partIssues(file, TOGGLE), []);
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
  it('on an automatic page every scene comes with its own words, and the page can be built as it is', async () => {
    const r = await makeRoot('empty'), to = join(r.root, 'projects', 'wissensdatenbank'); kitsInto(r.root);
    try {
      cpSync(FIRST, to, { recursive: true, filter: f => !/[\\/](out|voice|stills|dist|page\.json)$/.test(f) });
      const p = readProject(r.root, 'wissensdatenbank'), film = filmFor(p, 'de'); await newPage(p); let beats = 0; const { sections } = readPage(p), made = await withDrawing(p, film, d => prepare(p, readPage(p), d, { media: join(to, 'out', 'probe'), ahead: true })); assert.equal(made.data.blocks.filter(x => 'large' in x && x.large).length, 1);
      for (const s of sections) if (s.kind === 'scenes') for (const [i, b] of s.beats.entries()) {
        const at = secondIn(film, s.scenes, b.at * lengthOf(p, s.scenes)), scene = film.scenes.find(x => x.id === s.scenes[i])!; beats++;
        assert.ok(Math.abs(at - scene.from) < .02, `"${b.title.text}" comes at second ${at.toFixed(2)}, its scene ${scene.id} at ${scene.from}`);
      }
      assert.ok(beats > 2, `${beats} beats`);
      // In a low window the film is as high as the window, and the menu stands on its upper edge.
      const hero = sections[0] as Section & { kind: 'hero' }, s = film.scenes.find(x => x.id === hero.scene)!, high = await withDrawing(p, film, async d => { const all: number[] = []; for (let t = s.from + .5; t < s.to; t += .5) all.push(...solid(film, await d.see('wide', t)).map(x => onPage('wide', placeOf('wide', hero.place!.wide), 1366, 600)(x.box)[1])); return Math.min(...all); }); assert.ok(high > 42, `the film begins at ${high.toFixed()} px, the menu ends at 40`);
    } finally { await r.done(); }
  });

  it('the page of the first film passes its checks', async t => {
    const r = await makeRoot('empty'), to = join(r.root, 'projects', 'wissensdatenbank'); kitsInto(r.root);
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

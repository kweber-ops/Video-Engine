// The product page of a film: its first version, building it, looking at it, checking it, and parts from 21st.dev.
import { join } from 'node:path';
import { z } from 'zod';
import { toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import type { PageCheck } from '../site/check.ts';
import { answer, hintRows, many, without } from './answer.ts';
import { ahead, film } from './fields.ts';
import type { Command, Ctx, Picture, Result } from './types.ts';

type Do = 'new' | 'build' | 'look' | 'check';
interface Input { film: string; do?: Do; ahead?: boolean; at?: string[]; size?: string; calm?: boolean }
interface Shot { name: string; png: Buffer; size: string }

const DOES: Record<Do, (p: Project, o: Input, ctx: Ctx) => Promise<Result>> = {
  async new(p, _, ctx) {
    const [{ newPage, stillNeeded }, { readPage }, { addEvent }] = await Promise.all([import('../site/first.ts'), import('../site/page.ts'), import('../project/events.ts')]);
    ctx.say('Looking into the scenes, to find out where the page has room for words.');
    const file = await newPage(p), { sections } = readPage(p);
    await addEvent(ctx.root, p.film, { who: ctx.who, role: 'code', do: 'site new', text: `First version of the product page: ${sections.map(s => s.id).join(', ')}` });
    return answer(ctx, p.film, [
      `The first version of the page is written: ${toUrlPath(ctx.root, file)}, ${many(sections.length, 'section')}: ${sections.map(s => `${s.id} (${s.kind})`).join(', ')}.`, '',
      'It can be built as it is. What it needs to become good:', ...stillNeeded(p, readPage(p)).map(x => `- ${x}`), '',
      `Look at it before you change anything: npx studio site ${p.film} build --ahead, then npx studio site ${p.film} look`,
    ], { data: { file } });
  },

  async build(p, { ahead }, ctx) {
    const [{ buildPage }, { pageProblems, readPage }, { addEvent }] = await Promise.all([import('../site/build.ts'), import('../site/page.ts'), import('../project/events.ts')]);
    const made = await buildPage(p, { ahead: !!ahead, say: ctx.say, ...(ctx.signal ? { signal: ctx.signal } : {}) }), open = [...made.notes, ...pageProblems(p, readPage(p)).map(x => x.text)];
    await addEvent(ctx.root, p.film, { who: ctx.who, role: 'code', do: 'site build', text: `Product page built${made.ahead.length ? `, ahead without ${without(made.ahead)}` : ''}` });
    return answer(ctx, p.film, [
      `The page is built: ${toUrlPath(ctx.root, join(made.dir, 'index.html'))}, ${many(made.files, 'file')}, ${(made.bytes / 1e6).toFixed(1)} MB.`, ...(open.length ? ['', 'What you should know:', ...open.map(x => `- ${x}`)] : []), '',
      `Look at every section in both sizes: npx studio site ${p.film} look. Then measure it: npx studio site ${p.film} check`,
      made.ahead.length > 0 && `Made ahead, without ${without(made.ahead)}. The person can approve this page as soon as that is done. If the film or the page changes until then, build and check it again.`,
    ], { data: made });
  },

  async look(p, { at, size, calm }, ctx) {
    const [{ lookPage, namesOf, shootPage }, { changedSince }] = await Promise.all([import('../site/look.ts'), import('../site/build.ts')]), few = !!at?.length && at.length * (size ? 1 : 2) <= 6, whole = !!calm && !at?.length, old = await changedSince(p);
    ctx.say('Opening the page like a visitor.');
    const o = { ...(size ? { size } : {}), ...(at?.length ? { at } : {}), ...(calm ? { calm } : {}) }, shots = few ? [] : await shootPage(p, o);
    const pictures = few ? await lookPage(p, o) : await onSheets(p, calm ? 'page-calm' : 'page', `${p.film}, page${calm ? ' without movement' : ''}`, shots, at?.length ? namesOf(shots.filter(s => s.size === shots[0]!.size)) : '', whole ? shots.length : 4);
    return answer(ctx, p.film, [
      old && `This is the page as it was before. ${old} Build it again before you judge it: npx studio site ${p.film} build --ahead`,
      few ? `${many(pictures.length, 'picture')} of the page.` : whole ? 'The whole page from top to bottom, as somebody sees it who wants no movement. Each column goes on where the one before it ends.' : 'Every section, and in the pinned ones every beat shortly before the next one begins. A sheet reads from left to right.',
      !few && `One place in full size: npx studio site ${p.film} look --at <section>, or <section>@0.5 for the middle of it${size ? '' : `. Only one window: --size phone, or --size 1024x768`}${whole ? '' : `. The whole page in one picture: npx studio site ${p.film} look --calm`}`,
      whole ? 'Does each section look different from the one before it, and do the distances between them give the page a rhythm?' : 'Can every text be read, and does the picture show at this moment what the words beside it say?',
    ], { pictures });
  },

  async check(p, _, ctx) {
    const [{ checkPage }, { addEvent }] = await Promise.all([import('../site/check.ts'), import('../project/events.ts')]), faults: Shot[] = [];
    const checks = await checkPage(p, { say: ctx.say, fault: x => { faults.push({ ...x, size: x.tall ? 'phone' : 'desktop' }); } }), bad = checks.filter(c => c.state === 'bad'), said = summary(checks);
    await addEvent(ctx.root, p.film, { who: ctx.who, role: 'review', do: 'site check', text: `Product page checked: ${said}` });
    const first = bad.length ? `FAILED: ${said}.` : `Nothing is red: ${said}.`, fix = `npx studio site ${p.film} build --ahead, then npx studio site ${p.film} check`;
    const r = await answer(ctx, p.film, [first, ...rows(checks), '', bad.length > 0 && `Repair the page, not the check. Then: ${fix}`], { ok: !bad.length, data: { checks }, pictures: await onSheets(p, 'page-found', `${p.film}, page, where the checks found something`, faults) });
    return bad.length ? { ...r, data: { code: 'check-failed', text: first, fix, ...r.data as object } } : r;
  },
};

/** A large window and a phone never share a sheet: beside a wide picture a tall one gets too small to read. */
async function onSheets(p: Project, name: string, title: string, shots: Shot[], places = '', most = 4): Promise<Picture[]> {
  const { sheets } = await import('./sheets.ts'), out: Picture[] = [];
  for (const size of new Set(shots.map(s => s.size))) out.push(...await sheets(p, `${name}-${size}${places}`, `${title}, ${size === 'phone' ? 'phone' : size === 'desktop' ? 'large window' : `window ${size}`}`, shots.filter(s => s.size === size).map(s => ({ png: s.png, name: s.name })), most));
  return out;
}

const WORD = { ok: 'ok  ', bad: 'RED ', open: 'open' } as const, MOST = 5;
function summary(checks: PageCheck[]): string {
  const named = (state: PageCheck['state'], word: string): string => { const list = checks.filter(c => c.state === state); return list.length ? `, ${list.length} ${word} (${list.map(c => c.id).join(', ')})` : ''; }, green = checks.filter(c => c.state === 'ok').length;
  return green === checks.length ? `all ${green} green` : `${green} green${named('bad', 'red')}${named('open', 'open')}`;
}
const at = (x: PageCheck['items'][number]): string => `${x.where ? `${x.where}: ` : ''}${x.text}`;
const rows = (checks: PageCheck[]): string[] => checks.flatMap((c, i) => [
  `${i + 1} ${WORD[c.state]} ${c.name}: ${c.found}`, ...c.items.slice(0, MOST).flatMap(x => [`       ${at(x)}`, `       Fix: ${x.fix}`]), ...(c.items.length > MOST ? [`       and ${many(c.items.length - MOST, 'more place')}`] : []), ...hintRows(c.hints?.map(x => ({ text: at(x), fix: x.fix }))).map(x => `       ${x}`),
]);

export const site: Command<Input> = {
  name: 'site', title: 'Make the scrolling product page of a film, look at it and check it', short: 'Product page',
  about: 'The page shows the same scenes as the film, and there the scroll position moves them. "new" writes a first projects/<film>/page.json from the plan, the facts and the brand kit, and says what it needs to become good. "build" turns page.json into the finished page in projects/<film>/site/dist/, which runs from any web host and any folder. "look" gives back pictures of every section and every beat, in a large window and on a phone: do that after every change. With "calm" it gives the whole page in one picture. "check" measures facts, links, calm loading, order, narrow phones, texts that lie on the film, access and weight, and names for each red check the place and the smallest change. A page with a red check cannot be approved. Change page.json and site/parts/ by hand, build again, look again. Load the skill make-site first.',
  input: z.strictObject({
    film, do: z.enum(['new', 'build', 'look', 'check']).optional().describe('What to do. Left out: build'), ahead,
    at: z.array(z.string()).optional().describe('With "look", only these places: "kontakt" is a section, "ablauf@0.5" half way through it. A few of them come in full size. Left out: everything'),
    size: z.string().optional().describe('With "look", only this window: "desktop" is 1440 x 900, "phone" is 390 x 844, and any other one is written like "1024x768". Left out: the two with a name'),
    calm: z.boolean().optional().describe('With "look": the page as somebody sees it who wants no movement. Without "at" it comes from top to bottom in one picture for each window. That is the best picture of the whole page: it shows its rhythm, its distances, and whether two sections look alike'),
  }),
  args: ['film', 'do'], writes: true, tool: true,
  async run(o, ctx) { return DOES[o.do ?? 'build']((await import('../project/read.ts')).readProject(ctx.root, o.film), o, ctx); },
};

export const part: Command<{ film: string; address: string; code: string; name?: string }> = {
  name: 'part', title: 'Take a part from 21st.dev into the product page', short: 'Part from 21st.dev',
  about: 'Takes in one part that the person has chosen on 21st.dev. It reads the page of this one part there to find its licence and refuses everything but MIT, MIT-0 and Apache-2.0. Then it puts the code into projects/<film>/site/parts/ with author, address and licence on top, and enters it into THIRD_PARTY.md, which the page shows under "Lizenzen". The answer lists, with line numbers, what has to be changed by hand before the page can be built: texts and numbers that stand in the code, fixed colours, packages the page does not have, and what loads something or reaches for this computer. A part is a program and runs here when the page is built, so read all of its code before that. Save the code in a file in projects/<film>/out/ first. One part per call: the terms of 21st.dev forbid automatic collecting.',
  input: z.strictObject({
    film, address: z.string().describe('Address of the part, for example https://21st.dev/@author/components/name'), code: z.string().describe('File with the code of the part, as it was copied from its page. Only a file inside of this repository, for example projects/<film>/out/part.tsx'),
    name: z.string().optional().describe('Name of the part in this page, for example "vergleich". Left out: its name on 21st.dev'),
  }),
  args: ['film', 'address', 'code'], writes: true, tool: true,
  async run({ film, ...o }, ctx) {
    const [{ readProject }, { addPart }, { addEvent }] = await Promise.all([import('../project/read.ts'), import('../site/part.ts'), import('../project/events.ts')]), p = readProject(ctx.root, film);
    ctx.say('Reading the licence of this part.');
    const { file, licence, todo } = await addPart(p, o), name = file.replace(/^.*[\\/]|\.tsx$/g, '');
    await addEvent(ctx.root, film, { who: ctx.who, role: 'code', do: 'part', text: `Part "${name}" taken into the product page (${licence}, ${o.address})` });
    return answer(ctx, film, [
      `The part is there: ${toUrlPath(ctx.root, file)}, licence ${licence}. Its papers stand in projects/${film}/THIRD_PARTY.md.`, '',
      ...(todo.length ? [`${many(todo.length, 'thing')} to change by hand, the page is not built before:`, ...todo.map((x, i) => `${i + 1}. ${x}`)] : ['Nothing in it has to be changed.']), '',
      `Read projects/${film}/site/parts/${name}.tsx from the first line to the last before you build the page: that is when a part runs as a program on this computer. The studio only finds what stands there openly.`, '',
      `Then it needs a place in projects/${film}/page.json, with every text and its fact: { "id": "${name}", "kind": "part", "part": "${name}", "props": { "title": { "text": "…", "fact": "F1" } } }. The part gets "id" as well and puts it on its outer element, so that links find it.`,
    ], { data: { file, licence, todo } });
  },
};

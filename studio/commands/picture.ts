// The eye of the assistant: pictures of the film, the stills that a person approves, and photos of real screens.
import { existsSync, readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { basename, join } from 'node:path';
import { z } from 'zod';
import type { Asset, Format, Lang } from '../engine/types.ts';
import { plainWord } from '../engine/words.ts';
import { StudioError, toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import type { Draft } from '../render/export.ts';
import type { ShotList } from '../render/shoot.ts';
import { wordsOf } from '../checks/facts.ts';
import { answer, hintRows, langOf, many, without } from './answer.ts';
import { ahead, film, format, lang } from './fields.ts';
import { draws, unusedPhotos } from './show.ts';
import type { Command } from './types.ts';

/** The formats the brief names a place for. Without any it is both. */
export const formatsOf = (p: Project): Format[] => { const all: Format[] = ['tall', 'wide'], named = all.filter(f => p.brief.places[f]); return named.length ? named : all; };

/** "4.6-5.2" -> [4.6, 5.2], the first and the last second of a span. */
const spanOf = (x: string): [number, number] | null => { const m = /^(\d*\.?\d+)[-–](\d*\.?\d+)$/.exec(x); return m && [+m[1]!, +m[2]!]; };
/** A tool may send seconds and spans, the first half says so. The command line goes by the second half: to it this is a list of numbers, also when PowerShell makes two words of it. */
const seconds = z.array(z.union([z.number(), z.string().refine(spanOf)]).pipe(z.any().meta({ type: 'number' })));

/** The last MP4 that was exported in this format and language. `again`: the command for a new one, if the film is another one by now. */
async function lastDraft(p: Project, format: Format, lang: Lang): Promise<{ draft: Draft; again: string | null }> {
  const [{ drafts }, { printFile, sourcePrint }] = await Promise.all([import('../render/export.ts'), import('../project/print.ts')]), all = drafts(p), draft = all.find(d => d.format === format && d.lang === lang), again = `npx studio export ${p.film} --format ${format}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}`;
  if (!draft) throw new StudioError('no-draft', `There is no draft of "${p.film}" yet (${format}, ${lang}).${all.length ? ` There is one of ${all.map(d => `${d.format}, ${d.lang}`).join(' and one of ')}.` : ''}`, again);
  if (await printFile(draft.file) !== draft.print) throw new StudioError('draft-changed', `${basename(draft.file)} is not the file that was exported. It is damaged, or somebody has changed it.`, again);
  return { draft, again: await sourcePrint(p, lang, format) === draft.made ? null : again };
}

export const look: Command<{ film: string; at?: (number | string)[]; scene?: string; sheet?: boolean; cuts?: boolean; zoom?: number[]; draft?: boolean; format?: Format; lang?: string; mode?: 'film' | 'page' }> = {
  name: 'look', title: 'Look at the film: a sheet of the whole film, single seconds, a scene, the cuts', short: 'Look at the film',
  about: 'Draws the film as it is now and gives back pictures. Nothing else shows you the film: a browser tool sees an empty canvas. Without options you get sheets of the whole film, one picture every half second, each with its scene, its second, the word being spoken and the movements that start there. For details ask for single seconds in "at", for one scene with "scene" and "sheet", or for all changes of scene with "cuts". For a quick movement give "at" a span: "4.6-5.2" shows every picture in between. "draft" shows what really stands in the exported MP4. Look after every change, in both formats, and before you say that something is done: is a text cut off, too small, covered, or gone too fast? The files are kept in projects/<film>/out/look/.',
  input: z.strictObject({
    film, at: seconds.optional().describe('Seconds from the start of the film, for example [1.5, 3]: one large picture each. A span like "4.6-5.2" shows every picture in between on one sheet, or as many as fit, evenly chosen. With "sheet" all of them come together on one sheet'),
    scene: z.string().optional().describe('Only this scene, for example "s02". Alone it shows the still of the scene as one large picture'),
    sheet: z.boolean().optional().describe('Many moments on one sheet: together with "scene" ten to twelve moments of this scene'), cuts: z.boolean().optional().describe('The last picture before and the first one after every change of scene, side by side'),
    zoom: z.array(z.number()).length(4).optional().describe('Only a part of the picture, pixel by pixel: left, top, width, height in the full picture (1080 x 1920 or 1920 x 1080), for example [100, 300, 800, 400]'),
    draft: z.boolean().optional().describe('The same moments out of the last exported MP4 instead of drawn anew. Use it when somebody has seen something in the file, or to look at soft light and thin lines after the export, with "zoom" pixel by pixel. What has been changed since the export is not in it'),
    format: format('tall, or the only format the brief names'), lang: lang(), mode: z.enum(['film', 'page']).optional().describe('"page" shows the film as the scrolling page draws it. Left out: "film"'),
  }),
  args: ['film'], writes: false, tool: true,
  async run({ film, zoom, at, draft: finished, ...o }, ctx) {
    const typed = at?.length ? ` --at ${at.join(',')}` : '', file = finished ? ' --draft' : '';
    if (o.cuts && at?.length) throw new StudioError('invalid', '"cuts" and "at" do not go together: the one shows the changes of scene, the other the seconds that you name.', `npx studio look ${film} --cuts, or npx studio look ${film}${typed}`);
    if (finished && o.mode === 'page') throw new StudioError('invalid', '"draft" and "mode" do not go together: an MP4 is always the film, never the page.', `npx studio look ${film}${typed} --draft`);
    const [{ readProject }, render] = await Promise.all([import('../project/read.ts'), import('../render/look.ts')]), p = readProject(ctx.root, film), language = langOf(p, o.lang), format = o.format ?? formatsOf(p)[0]!, last = finished ? await lastDraft(p, format, language) : null;
    ctx.say(last ? `Taking pictures out of ${basename(last.draft.file)}.` : `Drawing "${film}" (${format}).`);
    const pictures = await render.look(p, { ...o, format, lang: language, ...(at ? { at: at.map(x => (typeof x === 'number' ? x : spanOf(x)!)) } : {}), ...(zoom ? { zoom: zoom as [number, number, number, number] } : {}), ...(last ? { draft: last.draft } : {}) }), other = formatsOf(p).find(f => f !== format), whole = !at?.length && !o.scene && !o.cuts, left = [...new Set(pictures.flatMap(x => x.left ?? []))], some = left.length > 1 || / \(line .*,/.test(left[0] ?? '');
    const again = `npx studio look ${film}${typed}${o.scene ? ` --scene ${o.scene}` : ''}${o.sheet ? ' --sheet' : ''}${o.cuts ? ' --cuts' : ''}${file}${o.lang ? ` --lang ${o.lang}` : ''}${o.mode ? ` --mode ${o.mode}` : ''}`;
    return answer(ctx, film, [
      whole ? 'Read each sheet from left to right, row by row. Under each picture stand the scene, the second and the word being spoken, below that the movements that start there.' : `${many(pictures.length, 'picture')} of "${film}", ${format}.`,
      last !== null && `Taken from ${toUrlPath(ctx.root, last.draft.file)}, exported on ${new Date(last.draft.at).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })}.`,
      !!last?.again && `The film has changed since then, so this file shows how it was. The scenes, words and movements named with the pictures belong to the film as it is now. When the film is ready, export it again: ${last.again}`,
      whole && `For details: npx studio look ${film}${file} --at <second>, or --scene ${p.script.scenes[0]?.id ?? 's01'} --sheet for one scene, or --cuts for the changes of scene.`,
      left.length > 0 && `On the page the ${some ? 'lines' : 'line'} of k.pointer in ${left.join(' and ')} ${some ? 'are' : 'is'} left out, because ${some ? 'they point' : 'it points'} at words that stand there as normal text. If ${some ? 'they have' : 'it has'} to stay, draw ${some ? 'them' : 'it'} with k.line.`,
      o.mode === 'page' && 'Bring the page into order before the last export: a change in a scene that is only for the page (k.mode === \'page\') makes a finished film old as well.',
      other && `This is ${format}. The same in ${other}: ${again} --format ${other}`, ...hintRows(pictures.flatMap(x => x.red ?? []), 5, true), ...hintRows(pictures.flatMap(x => x.hints ?? [])),
    ], { pictures });
  },
};

export const stills: Command<{ film: string; scene?: string; format?: Format; ahead?: boolean }> = {
  name: 'stills', title: 'Draw one still of every scene, for the person to look at', short: 'Draw the stills',
  about: 'Draws one still of every scene, at the second that "still" of the scene names, and keeps it in projects/<film>/stills/. The person approves the look of the film with these pictures before anything is moved in detail. A still that looks the same as before stays approved. The answer says which are new or different and shows them. Look at them yourself first and repair what is wrong, so that the person sees only good ones. They need an approved plan and the recorded voice.',
  input: z.strictObject({ film, scene: z.string().optional().describe('Only this scene, for example "s02". Left out: all scenes'), format: format('every format the brief names'), ahead }),
  args: ['film'], writes: true, tool: true,
  async run({ film, scene, format, ahead }, ctx) {
    const [{ readProject }, { need }, { addEvent }, { nameOf, states }, { drawStills, stillFile }, { sheets }] = await Promise.all([import('../project/read.ts'), import('../project/order.ts'), import('../project/events.ts'), import('../project/approve.ts'), import('../render/stills.ts'), import('./sheets.ts')]);
    const p = readProject(ctx.root, film), formats = format ? [format] : formatsOf(p), { missing } = await need(p, 'stills', { ahead: !!ahead }), old = new Set(p.script.scenes.flatMap(s => formats.map(f => stillFile(p, s.id, f))).filter(f => existsSync(f)));
    ctx.say(`Drawing the stills of ${scene ?? many(p.script.scenes.length, 'scene')} (${formats.join(' and ')}).`);
    const list = await drawStills(p, { scene, ...(formats.length === 1 ? { format: formats[0]! } : {}) }), named = (id: string) => p.script.scenes.find(s => s.id === id)!, state = (x: (typeof list)[number]) => (!x.changed ? 'unchanged' : old.has(x.file) ? 'different now' : 'new');
    const fresh = list.filter(x => x.changed), waiting = (await states(p)).filter(r => r.what === 'still' && r.seen && r.state !== 'ok'), show = fresh.length ? fresh : list;
    await addEvent(ctx.root, film, { who: ctx.who, role: 'shots', do: 'stills', text: `Stills of ${[...new Set(list.map(x => x.scene))].join(', ')} drawn (${formats.join(' and ')}): ${fresh.length ? `${fresh.length} new or different` : 'all unchanged'}` });
    const pictures = []; for (const f of formats) pictures.push(...await sheets(p, `stills-${f}`, `${film}, stills, ${f}`, show.filter(x => x.format === f).map(x => ({ png: readFileSync(x.file), name: `${x.scene} "${named(x.scene).name}"`, note: `second ${+(named(x.scene).from + named(x.scene).still).toFixed(2)} of the film, ${state(x)}` }))));
    return answer(ctx, film, [
      `${many(list.length, 'still')} of "${film}": ${fresh.length} new or different, ${list.length - fresh.length} unchanged.`, ...list.map(x => `${x.scene} ${x.format.padEnd(4)} ${state(x).padEnd(13)} ${toUrlPath(ctx.root, x.file)}`),
      ...p.script.scenes.filter(s => !p.scenes[s.id] && !scene).map(s => `${s.id}      not drawn, scenes/${s.id}.js does not exist yet`), '',
      waiting.length ? `Waiting for the approval of the person: ${waiting.length > 6 ? `${waiting.length} stills` : waiting.map(r => nameOf(p, 'still', r.item)).join(', ')}. They see them in the studio: npx studio open ${film}` : 'All stills are approved as they are.',
      missing.length > 0 && `Drawn ahead, without ${without(missing)}. If that still changes something, draw them again.`,
    ], { data: { stills: list.map(x => ({ scene: x.scene, format: x.format, file: x.file, state: state(x) })) }, pictures });
  },
};

/** What is clicked and typed on the page of the studio counts as done by the person, also a note or a PIN. So no tool opens it. */
async function isStudio(url: string): Promise<boolean> {
  const { protocol, hostname, origin } = URL.parse(url) ?? {};
  if (protocol !== 'http:' || !(hostname === 'localhost' || isIPv4(hostname!))) return false;                  // it answers under no other name
  try { const { root, code } = await (await fetch(`${origin}/api/here`, { signal: AbortSignal.timeout(2000) })).json() as { root?: unknown; code?: unknown }; return typeof root === 'string' || code === 'phone'; } catch { return false; }
}
async function noStudio(p: Project, ids: string[]): Promise<void> {
  let shots: ShotList['shots'] = [];
  try { ({ shots } = JSON.parse(readFileSync(join(p.dir, 'assets', 'shots.json'), 'utf8')) as ShotList); } catch { /* shoot says what is wrong with the file */ }
  for (const s of Array.isArray(shots) ? shots : []) if ((!ids.length || ids.includes(s?.id)) && await isStudio(String(s?.url))) throw new StudioError('shot-url', `The photo "${s.id}" is the studio itself. What is clicked and typed there counts as done by the person, so no tool opens it.`, `Photograph the product instead: correct "url" of "${s.id}" in projects/${p.film}/assets/shots.json`);
}

/** Words that stand in a photo more than once, because a scene that points at them has to say which one is meant. */
function twiceIn(a: Asset): string {
  const lists = (a.words ?? []).map(b => b.text.split(' ').map(plainWord).filter(Boolean)), count = (want: string[]): number => (want.length ? lists.reduce((n, l) => n + l.filter((_, i) => want.every((w, j) => l[i + j] === w)).length, 0) : 0);
  const said = new Set((a.words ?? []).flatMap(b => [b.text, ...b.text.split(' ').filter(w => /^\d+$/.test(plainWord(w))).map(plainWord)])), all = [...said].flatMap(t => { const n = count(t.split(' ').map(plainWord).filter(Boolean)); return n > 1 ? [`"${t}" ${n} times`] : []; });
  return all.length ? ` More than once: ${all.slice(0, 6).join(', ')}. The second one is called '…#2'.` : '';
}

export const shoot: Command<{ film: string; ids?: string[] }> = {
  name: 'shoot', title: 'Photograph real screens of the product for the film', short: 'Photograph the product',
  about: 'Opens the pages that projects/<film>/assets/shots.json names in an invisible browser, does the steps described there, photographs the window or a part of it in high resolution, and enters the pictures into assets/assets.json. Scenes use them by their id: k.put("mails", …). Write shots.json by hand: { "version": 1, "shots": [{ "id": "mails", "url": "demo/index.html", "size": [1280, 800], "scale": 2, "around": ["Search", "Go"], "width": 430, "steps": [{ "click": "#open" }, { "type": "Hallo", "into": "input" }, { "press": "Enter" }, { "wait": "#result" }], "hide": [".badge"], "product": true, "fact": "F1" }] }. around: the smallest box with these words, a whole button, field or card. width: it gets so wide first, as on a phone. Or "select": "#list", or "clip": [left, top, width, height]. fact: the source of the words in it (a list, or "none"). A program to bundle first needs "build": { "entry": "demo/main.tsx", "out": "demo/dist/app.js" } beside "shots". Only demo data, no real customers.',
  input: z.strictObject({ film, ids: z.array(z.string()).optional().describe('Only these pictures, for example ["mails"]. Left out: all in shots.json') }),
  args: ['film', 'ids'], writes: true, tool: true,
  async run({ film, ids }, ctx) {
    const [{ readProject }, { addEvent }, render, { filesOf }, { sheets }] = await Promise.all([import('../project/read.ts'), import('../project/events.ts'), import('../render/shoot.ts'), import('../project/print.ts'), import('./sheets.ts')]), p = readProject(ctx.root, film);
    await noStudio(p, ids ?? []);
    ctx.say(`Photographing ${ids?.join(', ') ?? 'every screen in shots.json'}.`);
    const made = await render.shoot(p, ids ?? []), used = (id: string): string[] => Object.entries(p.scenes).filter(([, f]) => draws(readFileSync(f, 'utf8'), id)).map(([s]) => s), silent = made.filter(a => a.words?.length && !a.fact).map(a => a.id);
    await addEvent(ctx.root, film, { who: ctx.who, role: 'shots', do: 'shoot', text: `Photographed: ${made.map(a => a.id).join(', ')}` });
    return answer(ctx, film, [
      `${many(made.length, 'picture')} in projects/${film}/assets/:`,
      ...made.map(a => `${a.id}: ${a.file}, ${a.w} x ${a.h}${a.product ? ', shows the product' : ''}, ${used(a.id).length ? `used in ${used(a.id).join(', ')}` : 'not used in a scene yet'}.${a.words?.length ? ` Its words: ${wordsOf(a, 12)} (${a.fact ? [a.fact].flat().join(', ') : 'no fact named'}).${twiceIn(a)}` : ''}`), '',
      'A scene shows one with k.put("id", x, y, width). Nothing in it may be cut off, empty or still loading: look at every picture.',
      ...made.filter(a => a.cut).map(a => `Not complete: "${a.id}" shows only ${a.cut!.window} of ${a.cut!.page} pixels, because the page is wider than its window. Make "size" at least ${a.cut!.page} wide, or photograph one part of the page with "select".`),
      ...new Set(made.flatMap(a => a.warn ?? [])), ...unusedPhotos(p),
      silent.length > 0 && `Name the fact for ${silent.join(', ')} in assets/shots.json, because the film says the words in a photo as well: "fact": "F1", several as a list, or "none" if they claim nothing. What no fact covers, and every real name, stays out of the photo with "hide": ["<selector>"] or a smaller "select". Without this check 10 stays red.`,
    ], { data: { assets: made }, pictures: await sheets(p, 'photos', `${film}, photos of the product`, made.filter(a => a.file.endsWith('.png')).map(a => ({ png: readFileSync(join(p.dir, 'assets', filesOf(a.file, a.frames)[0]!)), name: a.id, note: `${a.w} x ${a.h}` }))) });
  },
};

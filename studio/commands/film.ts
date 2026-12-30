// The plan and the decisions of a film: see where it stands, make a new one, change it, answer the person.
import { z } from 'zod';
import { PLACES } from '../checks/places.ts';
import { FilmError } from '../engine/error.ts';
import type { Format } from '../engine/types.ts';
import { StudioError } from '../project/paths.ts';
import type { Op } from '../project/store.ts';
import { answer, many, nextLine } from './answer.ts';
import { explain } from './errors.ts';
import { film, lang, newFilmText } from './fields.ts';
import { PARTS, type Part, type View } from './show.ts';
import { opWords } from './typed.ts';
import type { Command, Ctx, Result } from './types.ts';

export const show: Command<{ film?: string; part?: Part; lang?: string }> = {
  name: 'show', title: 'Where the films stand, and everything that can be changed in one', short: 'Show the film',
  about: 'Read this first, and again before you change something, because the person may be working on the same film. Without a film: all films with their next step. With a film: the open notes of the person, then scene by scene the spoken lines with the second of every word, the cues, texts, movements, sounds and music, then colours, problems, approvals, the last changes and the next step. Every name in it is a path that op understands. It changes nothing.',
  input: z.strictObject({
    film: film.optional(), lang: lang('the main language'),
    part: z.enum(PARTS).optional().describe('Only one part, but in full and in all languages: plan (scenes, lines, cues, facts, brief), texts, moves, sound, approvals, problems, notes, log (the last 40 changes)'),
  }),
  args: ['film', 'part'], writes: false, tool: true,
  async run({ film, part, lang }, ctx) {
    if (!film) return allFilms(ctx);
    const v = await view(ctx, film, lang, part === 'problems'), { filmText, partText } = await import('./show.ts');
    const text = part ? partText(v, part) : filmText(v), { p, notes, rows, problems } = v;
    return { ok: true, text: `${text}\n\n${await nextLine(ctx, p, rows)}`, data: { film, script: p.script, edit: p.edit, problems, approvals: rows, notes } };
  },
};

/** The state of a film. A mistake in the plan takes only the seconds away. */
async function view(ctx: Ctx, name: string, wanted?: string, code = false): Promise<View> {
  const [{ readProject }, { problems }, { states }, { filmFor }, { readEvents }, { openNotes }] = await Promise.all([import('../project/read.ts'), import('../project/problems.ts'), import('../project/approve.ts'), import('../project/film.ts'), import('../project/events.ts'), import('../project/notes.ts')]);
  const p = readProject(ctx.root, name), language = wanted ?? p.script.lang, found = problems(p, { voice: true });
  let film: View['film'] = null;
  try { film = filmFor(p, language); } catch (e) { if (!(e instanceof FilmError)) throw e; if (!found.length) found.push({ code: e.code, text: e.message, where: e.where, level: 'stop' }); }
  if (code) found.push(...(await import('../project/scene-code.ts')).sceneIssues(p));
  return { p, lang: language, film, rows: await states(p), problems: found, notes: openNotes(ctx.root, name), log: readEvents(ctx.root, name) };
}

async function allFilms(ctx: Ctx): Promise<Result> {
  const [{ listFilms }, { readProject }, { openNotes }] = await Promise.all([import('../project/paths.ts'), import('../project/read.ts'), import('../project/notes.ts')]), all = listFilms(ctx.root);
  if (!all.length) return { ok: true, text: `There is no film yet.\n\nNext: ${newFilmText}`, data: { films: [] } };
  const films = [];
  for (const { id, title } of all) {
    // One broken film must not hide the others.
    try {
      const p = readProject(ctx.root, id), notes = openNotes(ctx.root, id).length;
      films.push({ id, title, text: `${id} "${title}", ${+p.script.duration.toFixed(2)} s, ${many(p.script.scenes.length, 'scene')}, ${p.script.languages.join(' and ')}${notes ? `\n  ${many(notes, 'open note')} of the person` : ''}\n  ${await nextLine(ctx, p)}` });
    } catch (e) { const { text, fix } = explain(e, { command: 'show', film: id, root: ctx.root, who: ctx.who }); films.push({ id, title, text: `${id}\n  ${text}\n  Fix: ${fix}` }); }
  }
  return { ok: true, text: `${many(films.length, 'film')} in projects/\n\n${films.map(f => f.text).join('\n\n')}\n\nNext: npx studio show ${films[0]!.id} shows everything about one film.`, data: { films: films.map(({ id, title }) => ({ id, title })) } };
}

const placesFor = (format: Format): string => Object.keys(PLACES).filter(id => PLACES[id]!.format === format).join(', ');

export const newOne: Command<{ film: string; title?: string; from?: 'starter' | 'empty'; lang?: string[]; tall?: string; wide?: string; brand?: string }> = {
  name: 'new', title: 'Make a new film that already runs', short: 'New film',
  about: 'Makes the folder projects/<film>/ with everything a film needs. The starter has three scenes that run right away and show how texts, movements and the drawing kit are used: change them step by step. "empty" has one scene with nothing in it, for a plan of your own. Before you plan, ask the person what the film is for, who sees it and where, and write it into brief.md.',
  input: z.strictObject({
    film: z.string().max(60).describe('Short name for the film and its folder: small letters, digits and hyphens, for example "wissensdatenbank"'),
    title: z.string().optional().describe('Title that people see, for example "Wissensdatenbank"'),
    from: z.enum(['starter', 'empty']).optional().describe('"starter" (if left out) or "empty"'),
    lang: z.array(z.string()).optional().describe('Languages, the main one first: ["en"] or ["de", "en"]. Left out: the language of the brand kit. There is a voice for de and en'),
    tall: z.string().optional().describe(`Where the tall film is shown, which decides which edges stay free: ${placesFor('tall')}. Left out: instagram-reel`),
    wide: z.string().optional().describe(`Where the wide film is shown: ${placesFor('wide')}. Left out: website`),
    brand: z.string().optional().describe('Name of the brand kit. Left out: the kit in brand/'),
  }),
  args: ['film'], writes: true, tool: true,
  async run({ film, ...o }, ctx) {
    const [{ newFilm }, { readProject }] = await Promise.all([import('../project/new.ts'), import('../project/read.ts')]);
    newFilm(ctx.root, film, o);
    const p = readProject(ctx.root, film), { title, duration, scenes, languages } = p.script, dir = `projects/${film}/`;
    return answer(ctx, film, [
      `The film "${title}" is in ${dir}: ${duration} s, ${many(scenes.length, 'scene')}, ${languages.join(' and ')}, tall for ${p.brief.places.tall}, wide for ${p.brief.places.wide}. ${o.from === 'empty' ? 'Its only scene is empty.' : 'It runs already, with example texts.'}`, '',
      'Write these by hand',
      `  ${dir}brief.md       for whom the film is, what they should do afterwards, and where it is shown. For a film in only one format delete the line place-tall or place-wide of the other one`,
      `  ${dir}facts.md       every claim with its source, one line each: - F1: what is claimed | source: where it comes from`,
      `  ${dir}scenes/s01.js  what a scene draws. The drawing kit is described in .claude/skills/make-film/scenes.md, tried scenes lie in studio/patterns/`,
      `  ${dir}assets/        pictures, named in assets.json. shots.json says which screens npx studio shoot photographs`, '',
      'Change these only with op (npx studio help op)',
      '  the plan: scenes, lines, texts, cues. The decisions: movements, starts, effects, music, colours', '',
      `Look at it: npx studio look ${film}. See every name and value: npx studio show ${film}`,
    ], { data: { film, dir: p.dir } });
  },
};

const PATH = 'The path to what changes: <list>/<id>/<field>, for example "moves/s01.screen/tall/x" or "texts/cta/text/de"';
const CHANGE = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('set'), at: z.string().describe(`${PATH}. A list alone ("lines") changes all of it`), to: z.unknown().describe('The new value: a number, a text, a list or an object. null takes an optional field away') }),
  z.strictObject({ do: z.literal('add'), at: z.string().describe('The list that gets a new entry, for example "texts" or "music/sections"'), item: z.looseObject({ id: z.string() }).describe('The whole new entry with its id'), before: z.string().optional().describe('Id of the entry before which it goes. Left out: at the end') }),
  z.strictObject({ do: z.literal('remove'), at: z.string().describe('The entry that goes, for example "effects/s01.pop"') }),
]);

export const op: Command<{ film: string; ops: Op[]; why?: string }> = {
  name: 'op', title: 'Change the plan, the texts, the movements or the sound of a film', short: 'Change the film',
  about: 'The only way to change script.json (the plan: scenes, spoken lines, texts, cues) and edit.json (the decisions: movements, starts of the lines, effects, music, volume, colours, reading times). Never write these files by hand. Put everything that belongs together into one call: the rules are checked for all changes together, and either all of them count or none. Each change becomes one line in the log, so say in "why" what it is good for. The answer says what has changed, what now has to be done again (voice, stills, draft, approvals), and with which command you can look at it. Get the present names and values with show first.',
  input: z.strictObject({
    film,
    ops: z.array(CHANGE).min(1).describe(`The changes, in one of three forms:
{"do":"set","at":"moves/s01.screen/tall/x","to":320}
{"do":"add","at":"cues","item":{"id":"price","at":{"de":"l2:preis"}},"before":"ask"}
{"do":"remove","at":"effects/s01.pop"}
A whole list at once, good for a new film: {"do":"set","at":"lines","to":[{…},{…}]}. What is not in it goes away.
The lists and their fields (? = may be left out):
scenes id "s01", name, from, to (seconds of the film, on the beat), still (seconds after from)
lines id "l1", scene, fact, text {"de":"…"}, say? {"de":"…"} spelling for the voice with the same number of words, speed? {"de":0.9} (1 is normal, 0.5 to 2)
texts id, role headline|label|ui|cta|note, fact, text {"de":"…"} with \\n for a new line
cues id, at {"de":"l4"} start of line l4, "l4:sieben" that word in it, "l4:das#2" its second use
starts id "l1", t: when the line begins
moves id "s01.screen" (scene before the dot), name for the person, cue with off? or t, preset pop|rise|spring|calm, until?, tall and wide {"x","y","s"?,"r"?,"o"?}: middle in pixels, size (1), degrees (0), opacity (1)
effects id "s01.pop", kind hit|impact|whoosh|riser|pop|clack|shutter|type|tick|bell, cue with off? or t, gain? (1 is normal), pan? (-1 left to 1 right), note? (higher or lower by so many semitones), every? and count? (seconds between, how often)
music/sections id "s01", layers of tick|kick|half|clap|hat|hat16|bass|drive|arp|pad|bell, cut (Hz)
holds id "s03.read", from, to, why: time in which people read
Single values: title, lang, languages, bpm, duration, productBy, colors/<role>, volume/voice, volume/music, volume/effects, music/chords.
fact is an id from facts.md or "none". Only scenes have seconds of the whole film. Every t, also that of an effect, and until, still and holds count from the start of the scene, so they are small: 0.4, not 8.9. off counts from the cue (-0.1 is a little earlier).`),
    why: z.string().optional().describe('One short sentence for the log: what this is good for, in the language of the person'),
  }),
  args: ['film'], writes: true, tool: true, words: opWords,
  async run({ film, ops, why }, ctx) { return (await import('./change.ts')).change(film, ops, why, ctx); },
};

export const note: Command<{ film: string; done: number; text: string }> = {
  name: 'note', title: 'Answer a note of the person', short: 'Answer a note',
  about: 'The person writes notes in the studio: wishes, or why something is not approved yet. They stand on top of show, each with its number, until somebody answers. Do first what the note asks, look at the result, and then answer here in one or two sentences what is different now. If you cannot or should not do it, say why. The person reads the answer in the studio.',
  input: z.strictObject({
    film, done: z.int().min(1).describe('Number of the note, as show names it'),
    text: z.string().describe('What you have done about it, in the language of the person'),
  }),
  args: ['film', 'done', 'text'], writes: true, tool: true,
  async run({ film, done, text }, ctx) {
    const { answerNote, openNotes } = await import('../project/notes.ts');
    if (!text.trim()) throw new StudioError('empty-note', `Say in one sentence what was done about note ${done}.`);
    await answerNote(ctx.root, film, done, text, ctx.who);
    const open = openNotes(ctx.root, film);
    return answer(ctx, film, `Note ${done} is answered. ${open.length ? `Still open: ${open.map(e => `${e.n} (${e.text.split('\n')[0]!.slice(0, 60)})`).join(', ')}.` : 'No other note is open.'}`);
  },
};

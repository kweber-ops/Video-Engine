// What a reviewer with fresh eyes gets: the film as pictures and on paper, and what to do with it. Never how it was made: whoever knows the code sees what was meant, not what is there.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { wordsOf } from '../checks/facts.ts';
import { ALSO, PLACES } from '../checks/places.ts';
import type { Check } from '../checks/run.ts';
import { check, kept } from '../commands/checks.ts';
import { sheets } from '../commands/sheets.ts';
import type { Picture } from '../commands/types.ts';
import { levelRows, listen, soundPicture } from '../commands/wave.ts';
import type { Box } from '../engine/seen.ts';
import { SIZE, type Film } from '../engine/types.ts';
import { addEvent, readEvents, type StudioEvent, type Who } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import { sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import { look, presses } from '../render/look.ts';
import { mixFilm } from '../sound/mix.ts';
import { answers, folderOf, nameOf, openRound, roundOf, ROUNDS, type Fault, type Which } from './rounds.ts';

const MOST = 14, SHEETS = 4, CUTS = 5;                                            // pictures in one pack, and how many of them at most show the whole film and the changes of scene

const sec = (t: number): string => String(+t.toFixed(2));

// ---- the pack

/** Makes the folder for the round that is open. Until somebody has answered, it is the same round again. */
export async function reviewPack(p: Project, o: Which & { say?(line: string): void; signal?: AbortSignal }): Promise<{ dir: string; round: 1 | 2; made: string; pictures: number; checks: Check[] }> {
  const round = roundOf(p, o.format, o.lang), which: Which = { format: o.format, lang: o.lang }, film = filmFor(p, o.lang), dir = folderOf(p, which, round), missing = p.script.scenes.filter(s => !p.scenes[s.id]);
  if (missing.length) throw new StudioError('no-scene-file', `${missing.map(s => `scenes/${s.id}.js`).join(', ')} ${missing.length > 1 ? 'do' : 'does'} not exist yet, so there is no whole film to look at.`, 'Write the missing scenes first, .claude/skills/make-film/scenes.md shows how');
  const made = await sourcePrint(p, o.lang, o.format), step = async <T>(line: string, work: () => Promise<T>): Promise<T> => { o.signal?.throwIfAborted(); o.say?.(line); return work(); };

  const list = await step('Drawing the whole film, the changes of scene and every scene.', () => picturesOf(p, film, which)), seen = await step('Measuring how long every text can be read.', () => readable(p, film, which));
  const { checks } = await step('Looking at the ten checks.', async () => await kept(p, which) ?? check(p, which));
  const mix = await step('Mixing the sound.', () => mixFilm(p, o.lang, { partial: true, signal: o.signal })), heard = listen(film, mix);
  list.push({ name: 'sound', ...await step('Drawing the sound.', () => soundPicture(p, film, heard)) });

  for (let r = round as number; r <= ROUNDS; r++) rmSync(folderOf(p, which, r), { recursive: true, force: true, maxRetries: 5 });               // also what is left of an older second round
  mkdirSync(dir, { recursive: true });
  const files = list.map((x, i) => { const file = join(dir, `${String(i + 1).padStart(2, '0')}-${x.name}${extname(x.path)}`); copyFileSync(x.path, file); return { file, about: x.caption }; }), paper = join(dir, 'film.md'), before = answers(p, which).at(-1);
  writeFileSync(paper, onPaper(p, film, which, seen, checks, levelRows(mix, heard.levels), mix.missing, before));
  writeFileSync(join(dir, 'task.md'), task(p, film, which, round, files, paper, !!before));
  return { dir, round, made, pictures: files.length, checks };
}

/** The seconds on the sheets of the whole film, as many as they have room for: evenly, and one in every press. A finger is there for 0.4 s, so a picture every half second misses it. */
export function overview(film: Film, room: number): number[] {
  const pressed = presses(film), every = Math.max(0.5, Math.ceil(film.duration / (room - pressed.length) * 4) / 4);
  return [...Array.from({ length: Math.ceil(film.duration / every) }, (_, i) => i * every), ...pressed].sort((a, b) => a - b);
}

/** Sheets of the whole film, both sides of every change of scene, and every scene as large as there is room for. */
async function picturesOf(p: Project, film: Film, o: Which): Promise<(Picture & { name: string })[]> {
  const named = (name: string, list: Picture[]) => list.map((x, i) => ({ ...x, name: `${name}${list.length > 1 ? `-${i + 1}` : ''}` })), at = overview(film, SHEETS * (o.format === 'tall' ? 10 : 12));
  const whole = await look(p, { ...o, sheet: true, at }), cuts = film.scenes.length > 1 ? (await look(p, { ...o, cuts: true })).slice(0, CUTS) : [];
  const room = MOST - 1 - whole.length - cuts.length, per = Math.ceil(film.scenes.length / room);                    // 1 for the sound
  if (per === 1) return [...named('whole-film', whole), ...named('changes', cuts), ...(await look(p, { ...o, at: film.scenes.map(s => s.still) })).map((x, i) => ({ ...x, name: `scene-${film.scenes[i]!.id}` }))];
  const large = await withStage(p, o, async ([s]) => { const out: Buffer[] = []; for (const x of film.scenes) out.push(await s!.png(x.still)); return out; });
  return [...named('whole-film', whole), ...named('changes', cuts), ...named('scenes', await sheets(p, `review-${o.format}`, `${p.film}, the scenes, ${o.format}, ${o.lang}`, film.scenes.map((s, i) => ({ png: large[i]!, name: `${s.id} "${s.name}"`, note: `${sec(s.still)} s` })), per))];
}

interface Shown { id: string; scene: string; text: string; role: string; fact: string; spans: [number, number][] }
const STEP = 0.2, VISIBLE = 0.6;

/** When each text can be read, and when each picture is there. The words of the voice under the picture are left out, they stand with the lines. */
async function readable(p: Project, film: Film, o: Which): Promise<{ texts: Shown[]; photos: Pick<Shown, 'id' | 'scene' | 'spans'>[] }> {
  const { w, h } = SIZE[o.format], out = new Map<string, Shown>(), photos = new Map<string, Pick<Shown, 'id' | 'scene' | 'spans'>>(), times = Array.from({ length: Math.ceil(film.duration / STEP) }, (_, i) => +(i * STEP).toFixed(2));
  await withStage(p, { ...o, width: 270 }, async ([s]) => {
    for (const t of times) {
      const { texts, things } = await s!.see(t), scene = film.scenes.findLast(c => t >= c.from - 1e-6)!.id, there = (x: { o: number; box: Box }) => x.o >= VISIBLE && x.box[2] > 0 && x.box[3] > 0 && x.box[0] < w && x.box[1] < h;
      const note = <T extends { spans: [number, number][] }>(all: Map<string, T>, id: string, fresh: () => T) => { const y = all.get(id) ?? fresh(), last = y.spans.at(-1), to = Math.min(film.duration, t + STEP); if (!last || t > last[1] + 1e-6) y.spans.push([t, to]); else last[1] = to; all.set(id, y); };
      for (const x of texts) if (x.role !== 'caption' && there(x)) note(out, x.id, () => ({ id: x.id, scene, text: film.texts[x.id]?.text ?? x.text, role: x.role, fact: film.texts[x.id]?.fact ?? 'none', spans: [] }));
      for (const x of things) if (x.kind === 'picture' && there(x)) note(photos, x.id, () => ({ id: x.id, scene, spans: [] }));
    }
  });
  return { texts: [...out.values()], photos: [...photos.values()] };
}

// ---- on paper

const flat = (t: string): string => t.replace(/\s+/g, ' ').trim(), source = (fact: string): string => (fact === 'none' ? 'claims nothing' : /^brand\b/.test(fact) ? 'from the brand kit' : fact);
/** Sentences about commands and files help the one who repairs, not the one who looks. */
const plain = (t: string): string => t.split(/(?<=[.!?])\s+/).filter(x => !/npx |\.js\b|\.json\b|scenes\//.test(x)).join(' ');

function onPaper(p: Project, film: Film, { format }: Which, { texts, photos }: Awaited<ReturnType<typeof readable>>, checks: Check[], levels: string[], missing: string[], before?: StudioEvent): string {
  const { brief, facts, script } = p, span = (x: { spans: [number, number][] }) => x.spans.map(([a, b]) => `${sec(a)} to ${sec(b)} s`).join(' and '), seen = new Set(texts.map(t => t.id)), never = script.texts.filter(t => !seen.has(t.id)), of = (id: string): string => script.lines.find(l => l.id === id)?.fact ?? 'none';
  const said = (before?.to as { faults?: Fault[] } | undefined)?.faults, worded = photos.flatMap(x => { const a = p.assets.find(y => y.id === x.id); return a?.words?.length ? [{ x, a }] : []; });
  return `${[
    `# "${script.title}" on paper`, '', '## Brief', '', brief.product && `Product: ${brief.product}`, brief.places[format] && `Made for: ${brief.places[format]}`, '', brief.body || 'There is no brief.', '',
    '## Facts', '', 'Everything this film may claim. A text or a line that claims more is a fault.', '', ...(facts.length ? facts.map(f => `- ${f.id}: ${f.text} (source: ${f.source})`) : ['There are no facts, so the film may claim nothing.']), '',
    '## Scenes', '', ...film.scenes.map(s => `- ${s.id} "${s.name}": ${sec(s.from)} to ${sec(s.to)} s`), '',
    '## Spoken words', '', film.lines.some(l => l.guess) && 'Some lines are not recorded yet, so their seconds are estimated.\n', ...(film.lines.length ? film.lines.map(l => `- ${sec(l.at)} to ${sec(l.at + l.dur)} s, ${l.scene}: "${flat(l.text)}" (${source(of(l.id))})`) : ['Nobody speaks in this film.']), '',
    '## Texts in the picture', '', `When each text can be read, measured every ${STEP} s. A text that is typed letter by letter counts from its first letter.`, '',
    ...texts.map(t => `- ${span(t)}, ${t.scene}, ${t.role}: "${flat(t.text)}" (${source(t.fact)})`), ...never.map(t => `- never visible, although it is planned: "${flat(t.text[film.lang] ?? t.id)}"`), '',
    ...(worded.length ? ['## Words in the photos', '', 'What can be read in a photo of the product. The film says these words as well, so they need a fact too. A scene may show only a part of a photo.', '',
      ...worded.map(({ x, a }) => `- ${span(x)}, ${x.scene}, photo "${x.id}": ${wordsOf(a, 40)} (${a.fact ? [a.fact].flat().map(source).join(', ') : 'names no fact'})`), ''] : []),
    '## The ten checks', '', 'What a program has measured. "bad" is known already, "open" could not be measured yet.', '', ...checks.map(c => `- ${c.n}. ${c.name}: ${c.state}, ${plain(c.found)}${c.state === 'bad' ? c.items.map(x => `\n  - ${plain(x.text)}`).join('') : ''}${(c.hints ?? []).map(x => `\n  - To look at: ${plain(x.text)}`).join('')}`), '',
    '## The sound', '', missing.length > 0 && `Not recorded yet, so nobody speaks here: ${missing.join(', ')}.\n`, '```text', ...levels, '```',
    ...(said ? ['', '## Reported in round 1', '', 'Read this only after you have made your own list.', '', ...(said.length ? said.map(f => `- ${f.at || 'whole film'} | ${f.where} | ${f.problem} | ${f.sure} | ${f.weight} | ${f.fix}`) : ['Nothing.'])] : []),
  ].filter((x): x is string => typeof x === 'string').join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

/** What the app lays over the picture with its own buttons and texts. A small margin is only good manners. The column of buttons at the side often begins further down. */
const covered = (id = ''): string => {
  const { safe, format } = PLACES[id] ?? {}, above = ALSO[id]?.[0]; if (!safe) return '';
  return Object.entries(safe).filter(([, px]) => px > 150).map(([side, px]) => `${px} px at the ${side}${side === 'right' && above && above.right < px ? ` (only below y ${SIZE[format!].h - above.bottom}, above that ${above.right} px)` : ''}`).join(', ');
};

const task = (p: Project, film: Film, { format, lang }: Which, round: number, files: { file: string; about: string }[], paper: string, again: boolean): string => `# Look at this film with fresh eyes

"${film.title}" is a short product film: ${sec(film.duration)} seconds, ${format === 'tall' ? '1080 x 1920 for phones' : '1920 x 1080 for screens'}${p.brief.places[format] ? `, made for ${p.brief.places[format]}` : ''}, language ${lang}. Somebody else has made it. You get it as pictures, as a picture of its sound, and on paper. This is round ${round} of 2.

## 1. Look at every file

Open all of them, one by one, in this order.

${files.map(x => `- ${x.file}\n  ${x.about.replace(/; the voice is not recorded yet[^;]*/, '')}`).join('\n')}
- ${paper}
  Brief, facts, spoken words and texts with their seconds, the ten checks, the loudness

Before you report something:
- On the sheets every picture is small. Below it stand the scene, the second and the word being spoken, and the movements that start there. What is hard to read there can be fine in its real size: look at the large picture of the scene.
- A picture can catch a thing in the middle of its movement, half transparent or half outside. Look at the next picture as well.
- You cannot see movement and you cannot hear. Judge only what the pictures and the numbers show.${covered(p.brief.places[format]) && `\n- Where this film is shown, the app covers its edges with buttons and texts of its own: ${covered(p.brief.places[format])}. That no text of the film stands there is intended.`}${film.lines.some(l => l.guess) ? '\n- The voice is not recorded yet. The seconds of the words are estimated, and in the picture of the sound nobody speaks. That is known.' : ''}

## 2. What to look for

Look like somebody who meets this film for the first time, in passing, and does not know the product. Sizes, seconds and edges are measured already, their numbers stand in film.md. You are here for what no program can see.

1. Beginning: do the first two seconds show what this is about and whom it is for, and would a stranger stay?
2. Message: can a stranger say afterwards what the product does, for whom, and what to do next? Compare it with the brief. Is the film at its end still about the same thing as at its beginning?
3. Act: does one see how somebody does it, for example types, presses and gets something, or only the result? Does what is pressed answer at once?
4. Texts: in each scene, is the text that counts also the largest, and does it arrive on its own? Is a small note louder than the message? Does a sentence stand there twice? Is one misspelled, hard to read, or broken into lines in an ugly way? Does half a sentence stand alone and make no sense?
5. Picture: is something crowded, crooked, cut off by accident, or empty for no reason, also inside of a card? Is something pasted together from pieces of different size, or an icon cut? Do cards and texts share their edges, or are there three or more?
6. Movement, left and right of every change too: what goes on from one scene into the next, or does a scene begin as if it were another film? Does something jump, flash or vanish without a reason, cover letters on its way, or fly across other words? Does too much happen at once? Are two scenes so alike that the change looks like a mistake? Does the last picture come together at once, or in pieces with a hole?
7. Voice and picture: does the picture show what is being said at that moment, or does a headline stand there before its picture? Do the voice and a text contradict each other?
8. Sound: is there a hole, an effect on top of a word, a voice that does not stand clearly above the music, a beginning or an end that breaks off?
9. Truth: is every claim, spoken or written, covered by the facts, with the same numbers? Does a picture show more than the facts say? Are real names, addresses or other private data visible?
10. End: does it say the benefit in one sentence, then one offer and the address? Is something offered twice, or is it unclear what to do next?
${again ? '\nWhat was reported in round 1 stands at the end of film.md. Read it last. Name again what is still there, and leave out what is repaired.\n' : ''}
## 3. How to answer

One line for each fault, the worst first, at most 15 lines, in exactly this form:

second | place | problem | sure, likely or unsure | must, should or could | smallest fix

- second: for example 7.5. Write 0 if it is about the whole film.
- place: the scene and the thing in it.
- problem: what a viewer sees or does not understand, in one sentence.
- sure: you see it clearly in a picture or a number. likely: several signs speak for it. unsure: somebody should check it.
- must: it misleads, is broken, cannot be read, or claims something without a source. should: it disturbs an attentive viewer. could: it would be nicer.
- smallest fix: the smallest change that repairs it, not another idea for the film.

Example: 7.5 | s03, headline | The last word is cut off at the right edge. | sure | must | Break the line before it.

Then one sentence with your verdict: what keeps this film from being shown, or that nothing does. If you find nothing, write only this sentence. Do not praise.
Write place, problem, fix and verdict in the language of the film. The words sure, likely, unsure, must, should and could stay as they are.
`;

// ---- the answer

// Some translate these words into the language of the film.
const SURE = { sure: /^(sure|certain|sicher)/, likely: /^(likely|probabl|wahrscheinlich)/, unsure: /^(unsure|not sure|uncertain|unsicher|nicht sicher)/ } as const, WEIGHT = { must: /^(must|muss)/, should: /^(should|soll)/, could: /^(could|kann|könnt)/ } as const;
const RULE = /^[-:|\s]+$/, LONGEST = 600, FORM = 'second | place | problem | sure, likely or unsure | must, should or could | smallest fix';

/** Reads what the reviewer has written. Some write a table, a list or bold letters, all of that counts. */
export function readAnswer(text: string): { faults: Fault[]; verdict: string } {
  const faults: Fault[] = [], rest: string[] = [], bare = (t: string): string => t.replace(/\*\*|__|`/g, '').trim();
  text.split(/\r?\n/).forEach((raw, i, all) => {
    const line = bare(raw).replace(/^\|\s*|\s*\|$/g, '').replace(/^(?:[-*•]|\d+[.)])\s+(?=.*\|)/, ''), cells = line.split('|').map(x => x.trim()), wrong = (what: string): never => { throw new StudioError('bad-answer', `Line ${i + 1} of the answer ${what}: ${line.length > 160 ? `${line.slice(0, 159)}…` : line}`, `Every fault is one line in this form: ${FORM}. Let the reviewer write it like that, or correct only the form`); };
    if (!line || RULE.test(line) || /^second\s*\|/i.test(line) || (cells.length > 2 && RULE.test(bare(all[i + 1] ?? '')) && (all[i + 1] ?? '').includes('-'))) return;             // empty, or the head of a table
    if (cells.length < 3) { rest.push(line); return; }
    if (cells.length < 6) wrong(`has ${cells.length} parts instead of 6`);
    const [at, where, problem, sure, weight, ...fix] = cells as [string, string, string, string, string, ...string[]], pick = <K extends string>(of: Record<K, RegExp>, v: string): K => (Object.keys(of) as K[]).find(k => of[k].test(v.toLowerCase())) ?? wrong(`has "${v}" where it needs ${Object.keys(of).join(', ')}`);
    const m = /(?:(\d+):)?(\d+(?:[.,]\d+)?)/.exec(at);
    faults.push({ at: m ? +(Number(m[1] ?? 0) * 60 + Number(m[2]!.replace(',', '.'))).toFixed(2) : 0, where, problem, sure: pick(SURE, sure), weight: pick(WEIGHT, weight), fix: fix.join(' | ') });
  });
  const verdict = rest.map(x => x.replace(/^#+\s*/, '')).join(' ').replace(/^(verdict|fazit|urteil)\s*:?\s*/i, '');
  if (/^\S+\.(txt|md)$/i.test(verdict) && !faults.length) throw new StudioError('bad-answer', `"${verdict}" is the name of a file, not an answer.`, `On the command line write --answer "@${verdict}", in a tool the text itself`);
  if (!faults.length && !verdict) throw new StudioError('bad-answer', 'The answer is empty.', 'Give back word for word what the reviewer has written. If it has found nothing, that is a sentence as well');
  return { faults, verdict: verdict.length > LONGEST ? `${verdict.slice(0, LONGEST - 1).trimEnd()}…` : verdict };
}

/** Keeps the answer in the log, where the person reads it. That closes the round. After the last one it is kept as well and changes nothing, and then there is no round to give back.
 *  `made` is the film as it was drawn for the reviewer. */
export async function reviewAnswer(p: Project, { format, lang, verdict, faults, who }: Which & { verdict: string; faults: Fault[]; who: Who }): Promise<1 | 2 | null> {
  const which = { format, lang }, round = openRound(p, which), { made } = (readEvents(p.root, p.film).findLast(e => e.do === `review ${nameOf(which)}`)?.to ?? {}) as { made?: string };
  if (round && !existsSync(join(folderOf(p, which, round), 'task.md'))) throw new StudioError('no-pack', `Nobody can have looked at round ${round} yet, because its pictures have not been made.`, `npx studio review ${p.film} --format ${format}`);
  await addEvent(p.root, p.film, {
    who, role: 'review', do: `review answer ${nameOf(which)}`, to: { ...(round ? { round } : {}), verdict, faults, ...(made ? { made } : {}) },
    text: [`Reviewer, ${round ? `round ${round}` : 'after the last round'} (${format}, ${lang}): ${faults.length ? `${faults.length} fault${faults.length > 1 ? 's' : ''}` : 'no faults'}.${verdict ? ` ${verdict}` : ''}`, ...faults.map(f => `${f.at ? `${sec(f.at)} s, ` : ''}${f.where}: ${f.problem} (${f.weight}, ${f.sure})`)].join('\n'),
  });
  return round;
}

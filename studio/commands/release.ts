// From the film to a file that a person can approve: the ten checks, the draft, and somebody with fresh eyes.
import { statSync } from 'node:fs';
import { z } from 'zod';
import type { Format, Lang } from '../engine/types.ts';
import { toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import type { Draft } from '../render/export.ts';
import { heavy, NEW_ROUNDS, reviewCommand, type Which } from '../review/rounds.ts';
import { redBefore } from './ahead.ts';
import { answer, langOf, many, without } from './answer.ts';
import type { Checked } from './checks.ts';
import { explain } from './errors.ts';
import { ahead, film, format, lang } from './fields.ts';
import { formatsOf } from './picture.ts';
import { isUnspoken, problemText } from './show.ts';
import type { Command, Ctx, Picture, Result } from './types.ts';

const every = 'every format the brief names';

/** Red checks with their seconds as one sheet of pictures. The result counts also without them. */
async function faultsOf(p: Project, { format, lang, checks }: Checked): Promise<Picture[]> {
  const { look } = await import('../render/look.ts'), at = [...new Set(checks.filter(c => c.state === 'bad').flatMap(c => c.items.flatMap(x => (x.at === undefined ? [] : [+x.at.toFixed(2)]))))].sort((a, b) => a - b).slice(0, format === 'tall' ? 10 : 12);
  try { return at.length ? (await look(p, { at, sheet: true, format, lang })).map(x => ({ ...x, caption: `Where the checks found something: ${x.caption}` })) : []; } catch { return []; }
}

const title = (p: Project, format: Format, lang: Lang): string => `"${p.script.title}" (${format}, ${lang})`;
const red = (list: Checked[]): Checked[] => list.filter(x => x.checks.some(c => c.state === 'bad'));

export const check: Command<{ film: string; format?: Format; lang?: string }> = {
  name: 'check', title: 'Check the film against the rules and the ten checks', short: 'Check the film',
  about: 'Draws the whole film and checks it: the product is there from the beginning, scenes change on the beat, something new comes every 1.2 seconds and nothing stands still for long, headlines can be read in time, only colours, fonts and sizes of the brand kit, loudness, the same second always gives the same picture, every word can be seen, spoken ones too, and the picture is used, the scenes look like their approved stills, every text names its fact. Each red check says at which second, what is wrong and what helps. Repair the film, never the check. "open" means that something is still missing for it, for example the draft whose sound is measured. This takes up to a minute for each format.',
  input: z.strictObject({ film, format: format(every), lang: lang() }),
  args: ['film'], writes: true, tool: true,
  async run({ film, format, lang }, ctx) {
    const [{ readProject }, { problems }, { addEvent }, checks] = await Promise.all([import('../project/read.ts'), import('../project/problems.ts'), import('../project/events.ts'), import('./checks.ts')]);
    const p = readProject(ctx.root, film), language = langOf(p, lang), rules = problems(p, { lang: language, voice: true }), broken = rules.filter(x => x.level === 'stop' && !isUnspoken(x)), done: Checked[] = [], pictures: Picture[] = [];
    for (const f of format ? [format] : formatsOf(p)) {
      ctx.signal?.throwIfAborted(); ctx.say(`Checking ${title(p, f, language)}, this takes up to a minute.`);
      try { done.push(await checks.check(p, { format: f, lang: language })); } catch (e) { if (!broken.length) throw e; }                                        // a film with mistakes in its plan cannot always be drawn, and then the mistakes are the answer
      const last = done.at(-1); if (last?.format === f) pictures.push(...await faultsOf(p, last));
    }
    const said = [...(broken.length ? [`${many(broken.length, 'rule')} broken`] : []), ...done.map(x => `${x.format} ${checks.summary(x.checks)}`), ...(rules.some(isUnspoken) ? ['the voice is not complete'] : [])].join('; ');
    await addEvent(ctx.root, film, { who: ctx.who, role: 'review', do: 'check', text: `Checked (${language}): ${said}` });
    const bad = red(done), failed = bad.length || broken.length, first = failed ? `FAILED: ${said}.` : `Nothing is red: ${said}.`;
    return failure(!failed, first, `npx studio show ${film}`, await answer(ctx, film, [
      first, broken.length > 0 && !done.length && 'The ten checks can only run when these mistakes are repaired:', ...problemText({ p, problems: rules }).map(x => `- ${x}`), ...done.flatMap(x => ['', `${title(p, x.format, x.lang)}: ${checks.summary(x.checks)}${x.draft ? '. This is about the draft' : ''}`, ...checks.checkRows(x)]),
    ], { ok: !failed, pictures, data: { rules, checks: done.map(({ format, lang, checks }) => ({ format, lang, checks })) } }));
  },
};

/** Whoever shows a failure in one line finds it where every refusal has it. */
const failure = (ok: boolean, text: string, fix: string, r: Result): Result => (ok ? r : { ...r, data: { code: 'check-failed', text, fix, ...r.data as object } });

export const exportDraft: Command<{ film: string; format?: Format; lang?: string; ahead?: boolean }> = {
  name: 'export', title: 'Make the MP4 as a draft and run the ten checks on it', short: 'Export a draft',
  about: 'Draws every picture of the film, mixes the sound, sets the loudness and writes projects/<film>/out/<film>-<format>-<lang>-draft.mp4, then runs the ten checks on exactly this file. It needs the approved plan, the recorded voice and the approved stills. What is red already without an MP4 is said before anything is drawn, and then there is no draft: repair the film and export again. When all are green the person watches it in the studio and approves it, and only then it gets into renders/. Any later change makes the draft old. This takes a minute or two for each format.',
  input: z.strictObject({ film, format: format(every), lang: lang(), ahead }),
  args: ['film'], writes: true, tool: true,
  async run({ film, format, lang, ahead }, ctx) {
    const [{ readProject }, { addEvent }, { exportFilm, ready }, checks] = await Promise.all([import('../project/read.ts'), import('../project/events.ts'), import('../render/export.ts'), import('./checks.ts')]);
    const p = readProject(ctx.root, film), language = langOf(p, lang), list = format ? [format] : formatsOf(p), early: Checked[] = [], made: { draft: Draft; checked: Checked }[] = [], pictures: Picture[] = [];
    for (const f of list) {
      const which = { format: f, lang: language };
      try { await ready(p, { ...which, ahead }); } catch (e) { if (f === list[0]) throw e; break; }                                             // what the second format lacks is said when it is its turn, and the first one is there by then
      const known = await checks.kept(p, which); ctx.signal?.throwIfAborted();
      if (known && !redBefore(known).length) { early.push(known); continue; }                                                                   // an old "no" is asked again: a still may have been approved since
      ctx.say(`Checking ${title(p, f, language)} before anything is drawn, this takes up to a minute.`); early.push(await checks.check(p, which));
    }
    const wrong = early.filter(x => redBefore(x).length);
    if (wrong.length) {
      const said = early.map(x => `${x.format} ${checks.summary(x.checks)}`).join('; '), text = `This is red already, before anything is drawn: ${said}.`, fix = `npx studio check ${film}`;
      await addEvent(ctx.root, film, { who: ctx.who, role: 'review', do: 'check', text: `Checked before an export (${language}): ${said}. Nothing was exported` });
      for (const x of wrong) pictures.push(...await faultsOf(p, x));
      return answer(ctx, film, [`FAILED: ${text}`, `Nothing was exported. Repair this, then export again. The film as it is now: npx studio look ${film} --sheet`, ...wrong.flatMap(x => ['', `${title(p, x.format, x.lang)}:`, ...checks.checkRows({ checks: redBefore(x) })])],
        { ok: false, pictures, data: { code: 'red-already', text, fix, checks: early.map(({ format, lang, checks }) => ({ format, lang, checks })) } });
    }
    let stop: ReturnType<typeof explain> | null = null;
    for (const f of list) {
      try {
        const draft = await exportFilm(readProject(ctx.root, film), { format: f, lang: language, ahead, say: ctx.say, signal: ctx.signal }), now = readProject(ctx.root, film);
        ctx.say(`Checking the draft of ${title(now, f, language)}.`);
        const checked = await checks.check(now, { format: f, lang: language }); made.push({ draft, checked });
        ctx.signal?.throwIfAborted(); pictures.push(...await faultsOf(now, checked));
      } catch (e) {
        if (!made.length || ctx.signal?.aborted) throw e;                           // what is finished already must not get lost because the other format fails
        stop = explain(e, { command: 'export', film, root: ctx.root, who: ctx.who }); stop.text = `${title(p, f, language)}: ${stop.text}`; break;
      }
    }
    const said = made.map(({ draft: d, checked }) => `${d.format} ${checks.summary(checked.checks)}`).join('; '), bad = red(made.map(x => x.checked)), left = made.flatMap(x => x.draft.ahead);
    await addEvent(ctx.root, film, { who: ctx.who, role: 'cuts', do: 'export', text: `Draft exported (${language}): ${said}${left.length ? `, ahead without ${without(left)}` : ''}` });
    const first = stop ? `FAILED: ${stop.text}` : bad.length ? `FAILED: the draft is there, but it cannot be approved yet: ${said}.` : `The draft is there: ${said}.`;
    return failure(!stop && !bad.length, first, stop?.fix ?? `npx studio check ${film}`, await answer(ctx, film, [
      first, stop && `Fix: ${stop.fix}`,
      ...made.flatMap(({ draft: d, checked }) => ['', `${d.format}: ${toUrlPath(ctx.root, d.file)}, ${d.seconds} s, ${(statSync(d.file).size / 1e6).toFixed(1)} MB, ${d.lufs} LUFS, peak ${d.peak} dBTP`, ...(checked.draft ? [] : ['The film has changed while it was exported, so this draft shows it from before. Export it again.']), ...checks.checkRows(checked)]),
      ...(stop || bad.length ? [] : ['', `If there is a product page, or will be one: look at the scenes as it draws them before the person approves this film: npx studio look ${film} --mode page. A change in a scene that is only for the page makes the film old as well.`]),
      ...(left.length ? ['', `Made ahead, without ${without(left)}. The person can approve the film only after that. If nothing changes until then, this draft stays good, and only the checks have to run again: npx studio check ${film}`] : []),
    ].filter(x => x !== null), { ok: !stop && !bad.length, pictures, data: { drafts: made.map(x => ({ ...x.draft, checks: x.checked.checks })) } }));
  },
};

export const review: Command<{ film: string; format?: Format; lang?: string; answer?: string }> = {
  name: 'review', title: 'Let a second assistant look at the film with fresh eyes', short: 'A second pair of eyes',
  about: 'You know the film too well to see its faults. Without "answer" this makes a folder with everything a reviewer needs: pictures of the whole film, of every change of scene and of every scene, a picture of the sound, the numbers, the texts with their seconds, brief and facts, but nothing about how it was made. The answer says how to start the reviewer. Give back what the reviewer writes, word for word, in "answer": it is kept in the log for the person. Do it when the checks are green. After two rounds a person decides, and an answer that comes later is only kept.',
  input: z.strictObject({
    film, format: format('tall, or the only format the brief names'), lang: lang(),
    answer: z.string().optional().describe('The whole answer of the reviewer, word for word: one line for each fault (second | place | problem | sure, likely or unsure | must, should or could | smallest fix), then the verdict'),
  }),
  args: ['film'], writes: true, tool: true,
  async run({ film, answer: text, ...o }, ctx) {
    const [{ readProject }, pack] = await Promise.all([import('../project/read.ts'), import('../review/pack.ts')]), p = readProject(ctx.root, film), language = langOf(p, o.lang), format = o.format ?? formatsOf(p)[0]!;
    const which = { format, lang: language }, command = reviewCommand(p, which);
    return text === undefined ? start(ctx, p, which, command, pack) : keep(ctx, p, which, command, text, pack);
  },
};

type Pack = typeof import('../review/pack.ts');

async function start(ctx: Ctx, p: Project, which: Which, command: string, { reviewPack }: Pack): Promise<Result> {
  const { dir, round, made, pictures, checks } = await reviewPack(p, { ...which, say: ctx.say, signal: ctx.signal }), { addEvent } = await import('../project/events.ts'), bad = checks.filter(c => c.state === 'bad'), file = `projects/${p.film}/out/answer.txt`;
  await addEvent(ctx.root, p.film, { who: ctx.who, role: 'review', do: `review ${which.lang}.${which.format}`, to: { round, made }, text: `Pictures and numbers for the reviewer are ready (${which.format}, ${which.lang}, round ${round})` });
  return answer(ctx, p.film, [
    `The folder for the reviewer is ready: ${title(p, which.format, which.lang)}, round ${round} of 2, ${many(pictures, 'picture')} and the film on paper.`, dir, '',
    bad.length > 0 && `${many(bad.length, 'check')} ${bad.length > 1 ? 'are' : 'is'} still red (${bad.map(c => c.id).join(', ')}). Repair that first and make the folder again, otherwise the reviewer tells you what you know already.\n`,
    'Now somebody who has not seen the work looks at it, not you. Start the agent "reviewer" and give it exactly this and nothing else, no code and no opinion:',
    `  Read ${dir.replace(/[\\/]?$/, dir.includes('\\') ? '\\' : '/')}task.md and do what it says.`,
    'If your program cannot start one, ask the person to open a new chat and to give it only that line.', '',
    `Then give its answer back word for word: the tool review with "answer", or write it into ${file} and use ${command} --answer "@${file}"`, '',
    'If nobody is there, look at everything in the folder yourself, as if you had never seen the film, and repair what you find. Do not enter that as an answer: it is no second pair of eyes. Then tell the person that this look is still missing.',
  ], { data: { dir, round } });
}

async function keep(ctx: Ctx, p: Project, which: Which, command: string, text: string, { readAnswer, reviewAnswer }: Pack): Promise<Result> {
  const { faults, verdict } = readAnswer(text), round = await reviewAnswer(p, { ...which, verdict, faults, who: ctx.who }), must = heavy(faults);
  return answer(ctx, p.film, [
    `${round ? `Round ${round} of 2 is in the log` : 'This is in the log as well, although both rounds are over'} (${title(p, which.format, which.lang)}): ${faults.length ? `${many(faults.length, 'fault')}, ${must.length} of them "must" or "sure"` : 'no faults'}.${verdict ? ` Verdict: ${verdict}` : ''}`,
    ...faults.map((f, i) => `${i + 1}. ${f.weight}, ${f.sure}, ${f.at ? `second ${f.at}, ` : ''}${f.where}: ${f.problem} Fix: ${f.fix}`), '',
    faults.length > 0 && 'Repair what is "must" and what is "sure". Where you do not agree, do not leave it out: tell the person what the reviewer said and why you see it differently.',
    round === 1 ? (faults.length ? `Then export again and start the second and last round: npx studio export ${p.film} --format ${which.format}, after that ${command}` : 'A second round is not needed. The person decides now.') : `${round ? 'This was the last round.' : 'This opens no new round.'} Tell the person in a few sentences what is repaired and what is still open. They decide now. ${NEW_ROUNDS}.`,
  ], { data: { round, faults, verdict } });
}

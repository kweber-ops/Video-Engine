// The one list of commands. The command line, the tools of both assistants, `help` and the studio page all come from it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { StudioError } from '../project/paths.ts';
import { explain, type Where } from './errors.ts';
import { check, exportDraft, review } from './release.ts';
import { doctor, help, mcp, open, phone, setup } from './computer.ts';
import { checked, fieldsOf, filmName, nearest } from './fields.ts';
import { newOne, note, op, show } from './film.ts';
import { look, shoot, stills } from './picture.ts';
import { part, site } from './site.ts';
import type { Command, Ctx, Result } from './types.ts';
import { sound, voice } from './voice.ts';

/** In the order in which a film is made. */
export const COMMANDS: Command[] = [
  show, newOne, op, note, voice, sound, look, stills, shoot, check, exportDraft, review, site, part, doctor, open, phone, setup, mcp, help,
];

/** What people and other tools call the same thing. */
const ALSO = new Map(Object.entries({
  list: 'show', ls: 'show', status: 'show', info: 'show', log: 'show', create: 'new', init: 'new', add: 'op', edit: 'op', set: 'op', change: 'op', remove: 'op', answer: 'note', reply: 'note', record: 'voice', speak: 'voice', tts: 'voice', mix: 'sound', music: 'sound', audio: 'sound',
  preview: 'look', screenshot: 'look', snapshot: 'look', frame: 'look', see: 'look', still: 'stills', photo: 'shoot', photos: 'shoot', capture: 'shoot', test: 'check', verify: 'check', lint: 'check', render: 'export', draft: 'export', video: 'export', mp4: 'export', build: 'export',
  page: 'site', website: 'site', component: 'part', '21st': 'part', start: 'open', serve: 'open', studio: 'open', ui: 'open', install: 'setup',
}));
const APPROVING = /^(approve|approval|approvals|release|sign|publish|revoke|accept|confirm|unlock|pin)$/i;

export function unknownCommand(name: string): StudioError {
  if (APPROVING.test(name)) return new StudioError('unknown', 'Only a person can approve something, in the studio and with the PIN. There is no command for it, on purpose.', 'npx studio open, then the person sees there what waits for an approval');
  const other = ALSO.get(name.toLowerCase()) ?? nearest(name, COMMANDS.map(c => c.name));
  return new StudioError('unknown', `There is no command "${name}".${other ? ` Did you mean "${other}"?` : ''}`, `npx studio help${other ? ` ${other}` : ''}`);
}

/** Runs one command. It never throws and never prints: progress goes to ctx.say, and everything else stands in the answer. */
export async function runCommand(name: string, input: unknown, ctx: Ctx): Promise<Result> {
  const where: Where = { command: name, root: ctx.root, who: ctx.who };
  try {
    const c = COMMANDS.find(x => x.name === name);
    if (!c) throw unknownCommand(name);
    const film = (input as { film?: unknown } | null | undefined)?.film;
    if (typeof film === 'string') where.film = filmName(film);
    if (fieldsOf(c).some(f => f.name === 'film') && !['projects', 'brand', 'brands'].some(d => existsSync(join(ctx.root, d)))) throw new StudioError('no-studio', `${ctx.root} is no folder of the video studio: it has no projects and no brand kit.`, 'Go to the folder of the repository, the one with package.json and projects/, and start the command there');
    const given = checked(c, input, ctx.root);
    ctx.signal?.throwIfAborted();
    return await c.run(given, ctx);
  } catch (e) { return refusal(ctx.signal?.aborted ? new StudioError('stopped', 'Stopped.') : e, where); }
}

/** An error as an answer: what is wrong, then the one thing that helps. */
export function refusal(e: unknown, where: Where): Result {
  const { code, text, fix } = explain(e, where), stack = process.env.STUDIO_DEBUG ? `\n\n${(e as Error)?.stack ?? String(e)}` : '';
  return { ok: false, text: `${text}\nFix: ${fix}${stack}`, data: { code, text, fix } };
}

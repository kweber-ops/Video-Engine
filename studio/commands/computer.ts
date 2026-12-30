// The studio on this computer: what is installed, the page in the browser, the tools for the assistants, the help.
import { z } from 'zod';
import { many } from './answer.ts';
import { film } from './fields.ts';
import { listFilms, StudioError } from '../project/paths.ts';
import type { Command, Ctx, Result } from './types.ts';

export const doctor: Command = {
  name: 'doctor', title: 'See what is installed on this computer, and what is missing', short: 'What is installed',
  about: 'Starts every program that the studio needs, because a file can be there and still not work: Node, the packages, the browser that draws the pictures, ffmpeg, Python with the voice engine, the voices of the films, the brand kit. For everything that is missing it names the one command that helps. Use it when a command says that something is missing, and after a git pull. It changes nothing.',
  input: z.strictObject({}), args: [], writes: false, tool: true,
  async run(_, ctx) {
    const { doctor: look } = await import('../setup/doctor.ts');
    ctx.say('Starting every program once.');
    const parts = await look(ctx.root), lacking = parts.filter(x => x.state !== 'ok'), bad = lacking.filter(x => x.needed), fixes = [...new Set(lacking.map(x => x.fix ?? 'npx studio setup'))], first = bad.length ? `FAILED: ${many(bad.length, 'part')} of the studio ${bad.length > 1 ? 'are missing or do' : 'is missing or does'} not fit.` : 'Everything the studio needs is there.';
    const ask = ctx.who !== 'you' && fixes.some(x => x.includes('studio setup')) ? ' Ask the person first: it loads programs and voices from the internet onto this computer.' : '';
    return {
      ok: !bad.length, data: { ...(bad.length ? { code: 'missing', text: first, fix: fixes[0] } : {}), parts },
      text: [first, '', ...parts.flatMap(x => [`${(x.state === 'ok' ? 'ok' : x.state).padEnd(8)}${x.name}: ${x.detail}`, ...(x.state === 'ok' ? [] : [`        Fix: ${x.fix ?? 'npx studio setup'}`])]), '', `Next: ${fixes.length ? `${fixes.map(x => x.replace(/\.$/, '')).join(', then ')}.${ask}` : 'npx studio show'}`].join('\n'),
    };
  },
};

/** Everything about the address, waiting and the browser is in open.ts. This runs until somebody stops it. */
async function serve(ctx: Ctx, o: { film?: string; port?: number; phone?: boolean }): Promise<Result> {
  const { openStudio } = await import('../server/open.ts');
  await openStudio(ctx.root, { ...o, say: ctx.say, ...(ctx.signal ? { signal: ctx.signal } : {}) });
  return { ok: true, text: 'The studio is closed.' };
}
/** For an assistant nothing may run without an end: its chat would wait until it gives up. So it gets the address, or learns how the studio is started. */
async function where(ctx: Ctx, { film, port }: { film?: string; port?: number }): Promise<Result> {
  const { studioAt } = await import('../server/hold.ts');
  if (film && !listFilms(ctx.root).some(f => f.id === film)) (await import('../project/read.ts')).readProject(ctx.root, film);     // this fails and names the one that was meant
  const at = await studioAt(ctx.root, port), name = film ? ` ${film}` : '';
  if (!at) throw new StudioError('not-running', 'The studio is not running.', `In VS Code run the task "studio: open", or ask the person to do it: Terminal > Run Task > studio: open. Anywhere else start it in the background: npx studio open${name} --stay`);
  return { ok: true, text: `The studio is running: http://localhost:${at}/${film ? `?film=${film}` : ''}\n\nNext: Give the person this address. In VS Code the task "studio: open" shows it.` };
}
const stay = z.boolean().optional().describe('For an assistant: start it here and keep it running, in the background. For a person it always runs until they stop it');
const port = z.int().min(1).max(65535).optional().describe('Only this number for the address, for example 4500. Left out: the studio takes a free one by itself');

export const open: Command<{ film?: string; port?: number; stay?: boolean }> = {
  name: 'open', title: 'Open the studio in the browser, where the person watches, listens and decides',
  about: 'Starts the studio page on this computer only and prints its address. There the person watches and hears the film, moves things in the timeline, writes notes for the assistant and gives the approvals with the PIN. It runs until somebody stops it (Ctrl+C). An assistant gets an answer at once: the address if it is running, or how it is started. In VS Code the task "studio: open" starts and shows it.',
  input: z.strictObject({ film: film.optional(), port, stay }), args: ['film'], writes: false, tool: false,
  run: ({ stay: on, ...o }, ctx) => (on || ctx.who === 'you' ? serve(ctx, o) : where(ctx, o)),
};

export const phone: Command<{ film?: string; port?: number; stay?: boolean }> = {
  name: 'phone', title: 'Open the studio also for a phone in the same Wi-Fi',
  about: 'Like open, but a phone in the same network can reach it as well, with the address that is printed. The address holds a key, so it goes to the person and to nobody else. On the phone the person can watch, write notes and give approvals, nothing else. As long as it runs, this computer can be reached from the network, so an assistant starts it only when the person has asked for it.',
  input: z.strictObject({ film: film.optional(), port, stay }), args: ['film'], writes: false, tool: false,
  async run({ stay: on, ...o }, ctx) {
    const typed = `npx studio phone${o.film ? ` ${o.film}` : ''}`;
    if (!on && ctx.who !== 'you') throw new StudioError('not-running', 'This runs until somebody stops it, and its address holds a key.', `The person types it in a terminal of their own: ${typed}. If they want you to start it, do it in the background: ${typed} --stay`);
    return serve(ctx, { ...o, phone: true });
  },
};

export const setup: Command<{ lang?: string[]; ears?: boolean }> = {
  name: 'setup', title: 'Install what is missing: Python with the voice, ffmpeg, the browser',
  about: 'Loads what the studio needs and what is not there yet: Python packages with the voice engine, the German voice, ffmpeg and the browser that draws the pictures. Everything goes into the folder .video-studio in the home folder, only the browser has a folder of its own. Nothing changes in other programs, and what is there already stays. All of it comes from the internet, so an assistant asks the person before it starts this.',
  input: z.strictObject({ lang: z.array(z.string()).optional().describe('Voices of other languages as well, for example en. The German one always comes along'), ears: z.boolean().optional().describe('Also the ear of the studio (250 MB): it listens to the voice, names words that are hard to understand and keeps the clearest of several recordings. Nobody has to have it') }), args: [], writes: true, tool: false,
  async run({ lang, ears }, ctx) { await (await import('../setup/setup.ts')).setup({ say: ctx.say, signal: ctx.signal, ...(lang ? { langs: lang } : {}), ...(ears ? { ears } : {}) }); return { ok: true, text: 'Everything the studio needs is installed.\n\nNext: npx studio show' }; },
};

export const mcp: Command = {
  name: 'mcp', title: 'Start the tools for the assistants',
  about: 'Offers the commands of the studio as tools to an assistant. Nobody has to start this by hand: .mcp.json in the root folder tells both assistants how to start it, one for each chat. It speaks through its input and output, so in a terminal it only waits.',
  input: z.strictObject({}), args: [], writes: false, tool: false,
  async run() { return { ok: true, text: 'The tools are started with: npx studio mcp\nAn assistant does that by itself, see .mcp.json.' }; },            // main.ts starts the server itself, before anything else is loaded
};

export const help: Command<{ command?: string }> = {
  name: 'help', title: 'All commands, or every option of one command with examples',
  about: 'Without a name it lists all commands in the order of the work. With a name it shows what the command does, every option and examples.',
  input: z.strictObject({ command: z.string().optional().describe('Name of a command, for example "op"') }), args: ['command'], writes: false, tool: false,
  async run({ command }) { const { commandText, listText } = await import('./help.ts'); return { ok: true, text: command ? commandText(command) : listText() }; },
};

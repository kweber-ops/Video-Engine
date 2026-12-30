#!/usr/bin/env node
// The command line: npx studio <command>. Progress goes to stderr, the answer to stdout.
import { calm } from './calm.ts';

const [name = '', ...rest] = process.argv.slice(2);
const say = calm(line => { process.stderr.write(`${line}\n`); }, process.stderr.isTTY);

try {
  if (name === 'mcp' && !rest.some(w => /^(-h|--help)$/.test(w))) await import('../mcp/server.ts');        // first of all: there stdout belongs to the protocol
  else await main();
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw e;
  say(`A part of the studio is missing: ${(e as Error).message.split('\n')[0]}\nFix: npm ci`);                // after a git pull, for example. Without it nothing else can be loaded, not even the list of errors
  process.exitCode = 1;
}

async function main(): Promise<void> {
  const { COMMANDS, refusal, runCommand, unknownCommand } = await import('../commands/index.ts'), { whoFromEnv } = await import('../commands/who.ts'), { findRoot } = await import('../project/paths.ts');
  const end = rest.indexOf('--'), before = end < 0 ? rest : rest.slice(0, end), json = before.includes('--json'), words = rest.filter((w, i) => w !== '--json' || (end >= 0 && i > end));
  const root = findRoot(), who = whoFromEnv(process.env), stop = new AbortController();
  process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') process.exit(); throw e; });                     // "npx studio show | head" is no error
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { stop.abort(); setTimeout(() => { process.exit(130); }, 3000).unref(); });      // the work has a moment to clean up, a second time ends it at once

  let result;
  if (!name || /^(-h|--help)$/.test(name)) result = { ok: true, text: (await import('../commands/help.ts')).startText() };
  else if (before.some(w => w === '--help' || w === '-h')) result = await runCommand('help', { command: name }, { root, who, say });
  else try {
    const c = COMMANDS.find(x => x.name === name), { parseArgs } = await import('./args.ts');
    if (!c) throw unknownCommand(name);
    result = await runCommand(name, parseArgs(c, words, root), { root, who, say, signal: stop.signal });
  } catch (e) { result = refusal(e, { command: name, root, who, ...(typeof words[0] === 'string' && !words[0].startsWith('-') ? { film: words[0] } : {}) }); }

  if (!result.ok) process.exitCode = 1;
  process.stdout.write(`${json ? JSON.stringify(result) : result.text}\n`);
}

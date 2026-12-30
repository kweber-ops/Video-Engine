// What `npx studio`, `help` and `help <command>` say. It all comes from the list of commands, so that nothing can get old.
import { COMMANDS, unknownCommand } from './index.ts';
import { choice, fieldsOf, TYPED, type Field } from './fields.ts';
import type { Command } from './types.ts';

const WIDE = 110;
const wrap = (text: string, pad: number): string => {
  const rows: string[] = [''], gap = ' '.repeat(pad);
  for (const part of text.split('\n').map(x => x.split(' '))) { for (const w of part) { if (rows.at(-1)!.length + w.length + pad >= WIDE && rows.at(-1)) rows.push(''); rows[rows.length - 1] += (rows.at(-1) ? ' ' : '') + w; } rows.push(''); }
  return rows.slice(0, -1).join(`\n${gap}`);
};

export const startText = (): string => `The video studio makes short product films, tall (1080 x 1920) and wide (1920 x 1080), and the scrolling product page
that belongs to each film. Everything runs on this computer.

The way of a film
  new, op (the plan) > approval > voice, look, stills > approval > op (the movements), sound, export, review > approval
  and if it gets a product page: site > approval

Start here
  npx studio show              all films, each with its next step
  npx studio show <film>       where one film stands, with every name and value you need to change it
  npx studio new <film>        a new film that already runs
  npx studio open              the studio in the browser: watch, listen, change, approve
  npx studio help              all commands
  npx studio help <command>    every option of one command, with examples

An answer ends with "Next:", a refusal with "Fix:". That is the order of the work. Only a person approves, in the studio and with a PIN.
Assistants read AGENTS.md and .claude/skills/make-film/SKILL.md first.`;

export const listText = (): string => {
  const line = (c: Command): string => `  ${c.name.padEnd(8)}${c.title}`, tools = COMMANDS.filter(c => c.tool), rest = COMMANDS.filter(c => !c.tool);
  return `npx studio <command> <film> --option value\n\nCommands, in the order of the work. Assistants have the same ones as tools of the server "studio".\n${tools.map(line).join('\n')}\n\nOnly on the command line\n${rest.map(line).join('\n')}\n\nnpx studio help <command> shows every option. With --json the answer comes as { ok, text, data, pictures }.`;
};

const EXAMPLES: Record<string, string[]> = {
  show: ['show', 'show wissensdatenbank', 'show wissensdatenbank --part texts'],
  new: ['new wissensdatenbank --title "Wissensdatenbank" --from question', 'new preis --title "Was es kostet" --lang de,en --from empty'],
  op: [
    'op mini set moves/s01.screen/tall/x 320 --why "more room at the edge"', 'op mini set texts/place/text/de "Alles an einem Ort."', 'op mini set moves/s01.screen/until null',
    'op mini add texts "@text.json" --before cta', 'op mini remove effects/s01.pop', 'op mini --file projects/mini/out/plan.json --why "first plan"',
  ],
  note: ['note mini 3 "Der Preis kommt jetzt bei 12 s, nach dem Kärtchen."'], voice: ['voice mini', 'voice mini --line l1,l3 --again'], sound: ['sound mini'],
  look: ['look mini', 'look mini --at 1.5,3 --format wide', 'look mini --scene s02 --sheet', 'look mini --cuts', 'look mini --at 4.6-5.2', 'look mini --at 1.5 --zoom 100,300,800,400', 'look mini --at 1.5 --draft'],
  stills: ['stills mini', 'stills mini --scene s02'], shoot: ['shoot mini', 'shoot mini mails contracts'], check: ['check mini', 'check mini --format tall'], export: ['export mini', 'export mini --format tall --ahead'],
  review: ['review mini --format tall', 'review mini --format tall --answer "@answer.txt"'], site: ['site mini new', 'site mini build --ahead', 'site mini look --calm', 'site mini look --at kontakt --size phone', 'site mini look --size 1024x768', 'site mini check'],
  part: ['part mini https://21st.dev/@author/components/name --code part.tsx --name vergleich'], open: ['open', 'open mini', 'open mini --stay'],
};
const SIGN: Record<Field['kind'], string> = { flag: '', number: ' <number>', numbers: ' <number,number>', text: ' <text>', texts: ' <name,name>', json: ' <json>' };

export function commandText(name: string): string {
  const c = COMMANDS.find(x => x.name === name); if (!c) throw unknownCommand(name);
  const fields = fieldsOf(c), words = c.args.map(a => fields.find(f => f.name === a)!), named = [...fields.filter(f => !c.args.includes(f.name)), ...(TYPED[c.name] ?? [])];
  const form = c.name === 'op' ? '<film> set <path> <value> | add <path> <json> | remove <path>' : words.map(f => (f.needed ? `<${f.name}>` : `[${f.name}]`)).join(' ');
  const about = (f: Field): string => `${f.needed && f.kind !== 'json' ? 'Needed. ' : ''}${f.about}`, option = (f: Field): string => `--${f.name}${f.possible.length && f.possible.length < 4 ? ` ${f.possible.join('|')}` : SIGN[f.kind]}`;
  const rows = [...words.map((f): [string, string] => [`<${f.name}>`, `${about(f)}${f.possible.length ? `. One of ${choice(f.possible)}` : ''}`]), ...named.map((f): [string, string] => [f.kind === 'json' ? f.name : option(f), about(f)])];
  return [['npx studio', c.name, form, named.some(f => f.kind !== 'json') && '[--option value]'].filter(Boolean).join(' '), '', `${c.title}.`, wrap(c.about, 0), ...(rows.length ? ['', 'Options', ...rows.map(([head, text]) => (head.length < 24 ? `  ${head.padEnd(24)}${wrap(text, 26)}` : `  ${head}\n${' '.repeat(26)}${wrap(text, 26)}`))] : []),
    ...(EXAMPLES[c.name] ? ['', 'Examples', ...EXAMPLES[c.name]!.map(x => `  npx studio ${x}`)] : [])].join('\n');
}

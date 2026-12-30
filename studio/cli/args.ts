// Turns what somebody has typed into the input of a command. Shells differ: PowerShell splits "1.5,3" into two words, so both ways count.
import { choice, fieldsOf, meant, TYPED, valueOf, type Field } from '../commands/fields.ts';
import { fileText, quoted } from '../commands/typed.ts';
import type { Command } from '../commands/types.ts';
import { StudioError } from '../project/paths.ts';

const NUMBERS = /^[-+\d.,;[\]]*\d[-+\d.,;[\]]*$/;
/** '--format=wide', '--Format' and '-format' -> 'format' */
const nameOf = (w: string): string => /^--?([^=]*)/.exec(w)?.[1]!.toLowerCase() ?? '';

/** '--at 1.5,3' -> { at: [1.5, 3] }. What is wrong in it is said here, the values themselves are checked later, together with those of the tools. */
export function parseArgs(c: Command, argv: string[], root: string): unknown {
  const fields = fieldsOf(c), options = [...fields, ...(TYPED[c.name] ?? [])], given: Record<string, unknown> = {}, words: string[] = [], help = `npx studio help ${c.name}`;
  // "-0.2", "-Neu-" and "--Neu--" are values: only what looks like the name of an option is one.
  const isOption = (w: string | undefined): boolean => w !== undefined && (w === '--' || /^--[a-z][a-z-]*(=|$)/.test(w) || options.some(f => f.name === nameOf(w)));
  let last: { f: Field; list: string[] } | null = null;
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i]!;
    if (w === '--') { words.push(...argv.slice(i + 1)); break; }
    if (!isOption(w)) { words.push(w); continue; }
    const name = nameOf(w), attached = w.includes('=') ? w.slice(w.indexOf('=') + 1) : undefined, f = options.find(x => x.name === name);
    if (!f) {
      const others = options.filter(x => !c.args.includes(x.name)).map(x => `--${x.name}`);
      throw new StudioError('unknown', `There is no option --${name} for "${c.name}".${meant(name, options.map(x => x.name), n => `--${n}`) || (others.length ? ` Possible are ${others.join(', ')}.` : ' It has none.')}`, help);
    }
    const values = attached === undefined ? [] : [attached], more = (ok: (x: string) => boolean) => { while (argv[i + 1] !== undefined && !isOption(argv[i + 1]) && ok(argv[i + 1]!)) values.push(argv[++i]!); };
    if (f.kind === 'flag') { if (!values.length && /^(true|false)$/.test(argv[i + 1] ?? '')) values.push(argv[++i]!); given[f.name] = values[0] === undefined || valueOf(f, values[0]); continue; }
    if (!values.length) {
      if (f.kind === 'numbers') more(x => NUMBERS.test(x));
      if (f.kind === 'texts') { more(() => true); last = { f, list: values }; }
      if (!values.length && argv[i + 1] !== undefined && !isOption(argv[i + 1])) values.push(argv[++i]!);
    }
    if (!values.length) throw new StudioError('unknown', `--${f.name} needs a value${f.possible.length ? `: ${choice(f.possible)}` : ''}.`, help);
    given[f.name] = f.kind === 'numbers' || f.kind === 'texts' ? [...(given[f.name] as string[] ?? []), ...values] : text(f, values[0]!, root);
  }
  // "voice --line l1 l3 mini": nobody has named the film, so the last word of the list is the film
  if (last && !words.length && c.args[0] === 'film' && given.film === undefined && last.list.length > 1) { words.push(last.list.at(-1)!); given[last.f.name] = (given[last.f.name] as string[]).slice(0, -1); }
  if (c.words) return c.words(words, given, root);

  const open = c.args.filter(a => given[a] === undefined).map(a => fields.find(f => f.name === a)!);
  open.forEach((f, i) => {
    const rest = i === open.length - 1 && (f.kind === 'texts' || (f.kind === 'text' && !f.possible.length && f.name !== 'film' && open.length > 1)) ? words.splice(0) : words.splice(0, 1);
    if (rest.length) given[f.name] = f.kind === 'texts' ? rest : text(f, rest.join(' '), root);
  });
  if (words.length) {
    const w = words[0]!, choices = fields.find(f => f.possible.includes(w)), numbers = NUMBERS.test(w) && fields.find(f => f.kind === 'numbers');
    throw new StudioError('unknown', `"${w}" is one word too many.${choices ? ` Did you mean --${choices.name} ${w}?` : numbers ? ` Did you mean --${numbers.name} ${w}?` : meant(nameOf(w) || w, fields.map(f => f.name), n => `--${n}`) || ' Put a text with spaces in double quotes.'}`, help);
  }
  return Object.fromEntries(fields.filter(f => given[f.name] !== undefined).map(f => [f.name, valueOf(f, given[f.name])]));
}

/** Longer texts may lie in a file or come through a pipe. */
const text = (f: Field, value: string, root: string): string => (['answer', 'text'].includes(f.name) ? fileText(value, root) ?? quoted(value) ?? value : value);

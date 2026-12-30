// Parts from 21st.dev: takes one in together with its papers, and says what has to be changed before the page may use it.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseSync } from 'vite';
import { ownFile } from '../commands/typed.ts';
import { replaceFiles } from '../project/events.ts';
import { readJson } from '../project/json.ts';
import { inside, STUDIO_DIR, StudioError, toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { licenceLine, licenceOf } from './licence.ts';
import { reaches, type Node } from './reach.ts';

export const partFile = (p: Project, name: string): string => join(p.dir, 'site', 'parts', `${name}.tsx`);
/** How the rows of an entry in THIRD_PARTY.md are called, in the language of the page: the file, where it comes from, who made it, its licence, and what was changed. */
export const rowsIn = (lang: string): string[] => (lang === 'de' ? ['Datei', 'Quelle', 'Urheber', 'Lizenz', 'Änderungen'] : ['File', 'Source', 'Author', 'Licence', 'Changes']);

// ---- what does not belong into the page of a brand

/** file: as seen from site/parts/. stop: the page cannot be built like this. */
export interface PartIssue { code: 'part-broken' | 'part-text' | 'part-look' | 'part-package' | 'part-reach'; file: string; line: number; text: string; fix: string; stop: boolean }

const SPOKEN = /^(alt|title|placeholder|label|aria-(label|description|roledescription|valuetext))$/, SILENT = /^(className|class|style|id|key|d|viewBox|points|transform|sizes|srcSet|src|href|rel|target|type|role|name|variant|size|fill|stroke|side|align|layout|data-.*|stroke.*)$/;
const TELLS = /^(title|label|name|text|heading|headline|subtitle|description|quote|author|role|company|value|cta|eyebrow|badge|question|answer|caption)$/, JOINS = /^(cn|clsx|cva|cx|twMerge|twJoin)$/;
const letters = (s: string): boolean => /\p{L}{2}/u.test(s), short = (s: string): string => { const x = s.replace(/\s+/g, ' ').trim(); return x.length > 60 ? `${x.slice(0, 59)}…` : x; };
/** A sentence or a heading, not a list of classes, an address or a word that only the code uses. */
const speaks = (s: string): boolean => letters(s) && (/\s/.test(s.trim()) ? !s.trim().split(/\s+/).every(w => /^[!@a-z0-9:[\]/.%()&>_*#,+='-]+$/.test(w) && /[-:[]|^(flex|grid|block|hidden|relative|absolute|sticky|fixed|group|border|rounded|shadow|italic|underline|truncate|use|client)$/.test(w)) : false);
const LOOK = /(?<![\w-])(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|divide|decoration|accent|caret|placeholder)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|white|black)(?![\w-])|(?<![\w&(/]|href=["'{]{1,2})#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab)\(\s*[\d.][^)]*\)|\bfont-(?:serif|mono)\b/gi;
/** A file or an address in the styles, and before it what makes it a class: bg-[…. A piece of the drawing itself (#…), a drawing that stands there completely (data:) and one that comes in through the props (${…}) are fine. */
const ADDRESS = /([-/][[(]\S*?)?\b((?:url|image-set)\(\s*(?!['"]?(?:#|data:|\$\{))[^)\s]*\)?)/gi;

let packages: Set<string> | null = null;
/** The packages a part may use: the ones of the studio, and what they bring along for a page. */
const known = (name: string): boolean => (packages ??= new Set(Object.keys(readJson<{ dependencies: Record<string, string> }>(join(STUDIO_DIR, 'package.json')).dependencies).filter(x => /^(react|react-dom|lucide-react|clsx|tailwind-merge|class-variance-authority)$/.test(x)))).has(name);
const ASTRO_SRC = join(STUDIO_DIR, 'site', 'astro', 'src');
/** Where the page builder looks for a file whose name has no ending, in its order. */
const ENDS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'], WAYS = ['', ...ENDS, '/package.json', ...ENDS.map(x => `/index${x}`)];
/** The place that links lead to. */
const real = (file: string): string => (existsSync(file) ? realpathSync.native(file) : join(realpathSync.native(dirname(file)), basename(file)));

/** Reads the code of a part and of the files beside it that it takes in: texts that stand in it instead of page.json, colours that do not come from the brand kit, packages that are not there, and what reaches further than the page.
 *  home: the folder of the parts. read: the files that were read already. */
export function partIssues(file: string, code = readFileSync(file, 'utf8'), home = real(dirname(file)), read = new Set([real(file)])): PartIssue[] {
  const out: PartIssue[] = [], more: PartIssue[] = [], calls = new Set<number>(), me = real(file), lineOf = (at: number): number => code.slice(0, at).split('\n').length, add = (issue: PartIssue['code'], at: number, text: string, fix: string): void => { out.push({ code: issue, file: toUrlPath(home, me), line: lineOf(at), text, fix, stop: true }); };
  const { program, errors } = parseSync(basename(file), code);
  if (errors[0]) { add('part-broken', errors[0].labels[0]?.start ?? 0, `The code cannot be read: ${errors[0].message.replace(/\.$/, '')}.`, 'Repair this line.'); return out; }

  const text = (n: Node, s: string): void => {
    const invented = /\d/.test(s) ? ' It holds a number that nobody has proven.' : /[“”„"«»]/.test(s) ? ' It is a quote that nobody has said.' : '';
    add('part-text', n.start, `The text "${short(s)}" stands in the code.${invented}`, 'Take it out and let it come in through the props, so that it stands in page.json with its fact.');
  };
  const from = (n: Node, s: string): void => {
    const near = s.startsWith('.'), path = near ? resolve(dirname(me), s) : s.startsWith('@/') ? join(ASTRO_SRC, s.slice(2)) : null, name = s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]!;
    const to = path && WAYS.map(x => path + x).find(x => statSync(x, { throwIfNoEntry: false })?.isFile());
    if (path ? !to || (!near && !inside(ASTRO_SRC, to)) : !known(name) || s.includes('/..')) { add('part-package', n.start, `It needs "${s}", which the page does not have.`, 'Write this piece with plain elements and the classes of the page. New packages are not installed for a part.'); return; }
    if (!near || !to) return;
    // Everything a part takes in can end up in the page, for everybody to read.
    if (!inside(home, real(to)) || !/\.[cm]?[jt]sx?$/.test(to)) add('part-package', n.start, `It takes in "${s}". A part reaches only the code beside it, in site/parts/.`, 'What it shows comes in through its props, from page.json, a picture as "asset:<name>".');
    else if (!read.has(real(to))) { read.add(real(to)); more.push(...partIssues(to, undefined, home, read)); }
  };
  const walk = (v: unknown, key = ''): void => {
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
    if (typeof v !== 'object' || !v || typeof (v as Node).type !== 'string') return;
    const n = v as Node, inner = (...skip: string[]): void => { for (const [k, x] of Object.entries(n)) if (!skip.includes(k)) walk(x, key); };
    if (n.type === 'ImportDeclaration') { from(n, String((n.source as Node).value)); return; }
    if (n.type.startsWith('TS')) { if ('expression' in n) walk(n.expression, key); return; }
    if (n.type === 'JSXText') { const s = String(n.value); if (letters(s)) text({ ...n, start: n.start + s.search(/\S/) }, s); return; }
    if (n.type === 'JSXAttribute') {
      const name = String((n.name as Node).name), value = n.value as Node | null;
      if (SILENT.test(name)) { if (value?.type === 'JSXExpressionContainer') walk(value.expression, 'class'); return; }
      if (value?.type === 'Literal') { const s = String(value.value); if (letters(s) && (SPOKEN.test(name) || speaks(s))) text(value, s); return; }
      walk(value, SPOKEN.test(name) ? 'title' : key); return;
    }
    if (n.type === 'CallExpression' || n.type === 'NewExpression') { const f = n.callee as Node; calls.add(((f.property as Node | undefined) ?? f).start); walk(n.arguments, JOINS.test(String(f.name)) || /Error$/.test(String(f.name)) ? 'class' : key); if (f.type !== 'Identifier') walk(f, key); return; }
    if (n.type === 'ExpressionStatement' && n.directive) return;
    if (n.type === 'Property') { const k = n.key as Node; walk(n.value, key === 'class' ? key : String(k.name ?? k.value)); return; }
    if (n.type === 'Literal') { const s = n.value; if (typeof s === 'string' && key !== 'class' && !SILENT.test(key) && (speaks(s) || (TELLS.test(key) && /^\p{Lu}/u.test(s)))) text(n, s); return; }
    if (n.type === 'TemplateElement') { const s = String((n.value as { cooked?: string }).cooked ?? ''); if (key !== 'class' && speaks(s)) text(n, s); return; }
    if (n.type === 'JSXExpressionContainer' && (n.expression as Node).type === 'Literal') { const x = n.expression as Node; if (typeof x.value === 'string' && letters(x.value)) text(x, x.value); return; }
    inner('type', 'start', 'end', 'typeAnnotation', 'typeParameters', 'returnType', 'typeArguments');
  };
  for (const x of reaches(program as unknown as Node)) add('part-reach', x.at, x.text, x.fix);
  walk(program.body);
  // The page builder reads a file that is named like this, wherever it lies, and writes it into the styles of the page. It takes classes from the raw text, so a call such as url(x) or new URL(x) is only a call if it does not look like one.
  for (const m of code.matchAll(ADDRESS)) if (m[1] || !calls.has(m.index)) add('part-reach', m.index, `"${short(m[2]!).replaceAll('"', '\'')}" names a file or an address in the styles.`, 'Take it out. A picture comes in through the props, in page.json as "asset:<name>", and the part shows it with <img src={picture.src} />.');
  for (const m of code.matchAll(LOOK)) add('part-look', m.index, `"${m[0]}" is a fixed ${/^font-/.test(m[0]) ? 'typeface' : 'colour'}.`, /^font-/.test(m[0]) ? 'Take font-heading for headlines, or nothing: text has the typeface of the brand.' : 'Take one of the brand, for example text-primary, bg-card, text-muted-foreground or border-border.');
  return [...out.sort((a, b) => a.line - b.line), ...more];
}
/** The file of a part and the ones beside it that it takes in. */
export const filesOfPart = (file: string): string[] => { const all = new Set([file]); if (existsSync(file)) partIssues(file, undefined, undefined, all); return [...all]; };
/** Does it react to the reader? Then the page has to bring React along for it. */
export const needsReact = (file: string): boolean => filesOfPart(file).some(f => /\buse(State|Reducer|Effect|LayoutEffect|Ref|SyncExternalStore|Transition)\s*[(<]|\son[A-Z]\w+=\{/.test(readFileSync(f, 'utf8')));

// ---- taking one in

/** One page and nothing else: the terms of 21st.dev forbid automatic collecting. */
async function readOne(url: string): Promise<string | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch((e: Error) => { throw new StudioError('no-answer', `${url} gives no answer: ${(e.cause as Error | undefined)?.message ?? e.message}`, 'Look whether this computer is online, then try again.'); });
  if (r.status === 404) return null;
  if (!r.ok) throw new StudioError('no-answer', `${url} answers with ${r.status}. This says nothing about the licence.`, 'Try again later.');
  return r.text();
}

/** The address of a part from 21st.dev, in its code or in its papers. */
export const addressIn = (text: string): string | undefined => /https:\/\/21st\.dev\/@[\w.-]+\/components\/[\w-]+/.exec(text)?.[0];
/** The addresses of the parts whose code lies there although the page does not show them any more, and no part that it shows takes them in. */
export function idleParts(p: Project, shown: string[]): string[] {
  const home = join(p.dir, 'site', 'parts'), read = new Set<string>(), from = (files: string[]): string[] => files.flatMap(f => addressIn(readFileSync(f, 'utf8')) ?? []); if (!existsSync(home)) return [];
  for (const file of shown.map(x => real(partFile(p, x)))) { read.add(file); partIssues(file, undefined, real(home), read); }
  const used = from([...read]); return from(readdirSync(home).filter(f => f.endsWith('.tsx')).map(f => real(join(home, f))).filter(f => !read.has(f))).filter(x => !used.includes(x));
}

export async function addPart(p: Project, o: { address: string; code: string; name?: string; read?(url: string): Promise<string | null> }): Promise<{ file: string; licence: string; todo: string[] }> {
  const m = /^https:\/\/21st\.dev(\/@[\w.-]+\/components\/[\w-]+)\/?$/.exec(o.address.trim());
  if (!m) throw new StudioError('bad-address', `"${o.address}" is not the address of a part. It looks like https://21st.dev/@author/components/name.`);
  const from = ownFile(o.code, p.root); if (!from) throw new StudioError('no-file', `There is no file "${o.code}".`, `Copy the code of the part from its page into a file in projects/${p.film}/out/ and name that file with --code.`);
  const address = `https://21st.dev${m[1]}`, name = o.name ?? address.split('/').at(-1)!.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^(?=\d)/, 'part-');
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new StudioError('bad-name', `"${name}" cannot be the name of a part. Take small letters, numbers and "-".`);

  const md = await (o.read ?? readOne)(`${address}.md`), licence = licenceOf(md ?? '');
  if (!md || !licence) throw new StudioError('no-licence', `${address} cannot be used: ${!md ? 'there is no page about it' : licenceLine(md) ? `its licence is "${licenceLine(md)}"` : 'its page names no licence, or more than one'}. Allowed are MIT, MIT-0 and Apache-2.0.`, 'Choose another part.');
  const title = /^# (.+)$/m.exec(md)?.[1]!.trim() ?? name, who = /^- Author: \[([^\]]+)\]\((https:\/\/21st\.dev\/[^)\s]+)\)/m.exec(md), author = who?.[1] ?? m[1]!.split('/')[1]!.slice(1);
  const mark = '// Licence: ', head = `// ${title} by ${author}, ${address}\n${mark}${licence}, see THIRD_PARTY.md.\n`, body = (text: string): string => { const rows = text.split('\n'); return rows[1]?.startsWith(mark) ? rows.slice(2).join('\n') : text; };
  const code = body(readFileSync(from, 'utf8')), file = partFile(p, name), papers = join(p.dir, 'THIRD_PARTY.md');
  if (existsSync(file) && resolve(file) !== from && body(readFileSync(file, 'utf8')) !== code) throw new StudioError('part-exists', `site/parts/${name}.tsx is already there and is different. Nothing was changed.`, `Take another name with --name, or give the file itself: --code projects/${p.film}/site/parts/${name}.tsx`);

  // The page shows these rows as they stand here, so they are written in its language.
  const page = join(p.dir, 'page.json'), lang = existsSync(page) ? readJson<{ lang: string }>(page).lang : p.script.lang, german = lang === 'de', [own, source, maker, terms, changes] = rowsIn(lang);
  const old = existsSync(papers) ? readFileSync(papers, 'utf8').replace(/\r\n/g, '\n') : `# Parts from other people on the page "${p.script.title}"\n\nThe page "Lizenzen" shows this list. Describe under "${changes}" what you have changed, in the language of the page.\n`;
  // What somebody has written into the entry by hand stays: its title, the changes, the copyright line.
  const entries = old.split(/^(?=## )/m), mine = entries.findIndex(e => e.includes(`${address}>`) || e.includes(`${address})`)), kept = (entries[mine]?.match(/^- .*$/gm) ?? []).filter(x => !/^- (File|Datei|Source|Quelle|Author|Urheber|Licence|Lizenz):/.test(x)); if (!kept.some(x => /^- (Changes|Änderungen):/.test(x))) kept.push(`- ${changes}: `);
  const entry = `${entries[mine]?.split('\n')[0] ?? (german ? `## Baustein „${name}“` : `## Part "${name}"`)}\n\n- ${own}: \`site/parts/${name}.tsx\`\n- ${source}: [${title} ${german ? 'auf' : 'on'} 21st.dev](${address})\n- ${maker}: ${who ? `[${author}](${who[2]})` : author}\n- ${terms}: ${licence}\n${kept.join('\n')}\n`;
  if (mine < 0) entries.push(`${entries.at(-1)!.endsWith('\n\n') ? '' : '\n'}${entry}`); else entries[mine] = entry + (mine < entries.length - 1 ? '\n' : '');
  mkdirSync(dirname(file), { recursive: true });
  await replaceFiles([[file, head + code], [papers, entries.join('')]]);

  const issues = partIssues(file, head + code), todo = issues.map(x => `${x.file}:${x.line}: ${x.text} ${x.fix}`);
  if (licence !== 'MIT-0' && !kept.some(x => /^- Copyright:/.test(x))) todo.push(`THIRD_PARTY.md: ${licence} asks for the copyright line of its author. Copy it from the licence file of the library, as a row of this entry: - Copyright: © year name`);
  if (needsReact(file)) todo.push(`${name}.tsx reacts to the reader, so the page has to load React for it, about 60 KB. If <details> or CSS can do the same, take that.`);
  return { file, licence, todo };
}

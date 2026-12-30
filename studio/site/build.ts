// Builds the product page of a film into projects/<film>/site/dist: prepares pictures and texts, lets Astro put them together, and only then takes the place of the old page.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { parseSync } from 'vite';
import { pagePrint } from '../project/approve.ts';
import { locked, patiently, replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { readJson, toText } from '../project/json.ts';
import { need } from '../project/order.ts';
import { STUDIO_DIR, StudioError, toUrlPath } from '../project/paths.ts';
import { print, printFile, sourcePrint } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { run } from '../setup/tools.ts';
import { withDrawing } from './draw.ts';
import { pageProblems, partsOf, readPage, type Page } from './page.ts';
import { filesOfPart, needsReact, partFile } from './part.ts';
import { prepare } from './prepare.ts';

export { newPage } from './first.ts';
/** notes: what a person should know about this page, for example that the film is not in it yet. */
export interface Built { dir: string; print: string; files: number; bytes: number; ahead: string[]; at: string; notes: string[] }

const ASTRO = join(STUDIO_DIR, 'site', 'astro');
export const distDir = (p: Project): string => join(p.dir, 'site', 'dist');
const stampFile = (p: Project): string => join(p.dir, 'out', 'page.build.json');
/** Fingerprints of what a page is made from: page.json (the same as `made` of pagePrint()), the film in both formats, and the parts. */
interface Stamp { made: string; film: string; parts: string }
const stampOf = async (p: Project, page: Page): Promise<Stamp> => ({
  made: print(page), film: print([await sourcePrint(p, page.lang, 'tall'), await sourcePrint(p, page.lang, 'wide')]),
  parts: print(await Promise.all(partsOf(page).flatMap(x => filesOfPart(partFile(p, x)).map(async f => [x, await printFile(f).catch(() => 'missing')])))),
});
/** What has changed since the page was built, or ''. Without a stamp nobody knows what the page was made from, so it counts as old. */
export async function changedSince(p: Project): Promise<string> {
  let was: Partial<Stamp> = {}; try { was = readJson<Stamp>(stampFile(p)); } catch { /* there is none */ }
  const now = await stampOf(p, readPage(p)), what = was.made !== now.made ? 'page.json' : was.film !== now.film ? 'The film' : was.parts !== now.parts ? 'A part of the page' : '';
  return what && `${what} has changed since the page was built.`;
}
const runs = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

export async function buildPage(p: Project, o: { ahead?: boolean; say(line: string): void; signal?: AbortSignal }): Promise<Built> {
  const page = readPage(p), wrong = pageProblems(p, page).filter(x => x.level === 'stop'), halt = (): void => { if (o.signal?.aborted) throw new StudioError('stopped', 'Stopped.'); };
  if (wrong[0]) throw new StudioError(wrong[0].code, [...wrong.slice(0, 5).map(x => `${x.where}: ${x.text}`), ...(wrong.length > 5 ? [`and ${wrong.length - 5} more.`] : [])].join('\n'), `Correct this in projects/${p.film}/, then: npx studio site ${p.film} build${o.ahead ? ' --ahead' : ''}`);
  const { missing } = await need(p, 'site', { ahead: !!o.ahead, lang: page.lang }), stamp = await stampOf(p, page), work = join(p.dir, 'out', 'page'), mark = join(work, 'pid');
  // Two builds would write into the same folder. The mark of a program that was ended does not count.
  await locked(p.dir, () => {
    const pid = existsSync(mark) ? Number(readFileSync(mark, 'utf8')) : 0;
    if (pid && Date.now() - statSync(mark).mtimeMs < 600_000 && runs(pid)) throw new StudioError('busy', `The page of "${p.film}" is being built right now, by the program with the number ${pid}. A second build was not started.`, 'Wait until it is finished, then try it again.');
    rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true }); writeFileSync(mark, String(process.pid));
  });
  try {
    o.say('Drawing the pictures of the page.');
    const { data, film, scenes, parts, notes } = await withDrawing(p, filmFor(p, page.lang), d => prepare(p, page, d, { media: join(work, 'public', 'media'), ahead: !!o.ahead }));
    halt();
    writeFileSync(join(work, 'page.json'), JSON.stringify(data));
    const code = [...(p.scenes.shared ? ['shared'] : []), ...scenes];
    writeFileSync(join(work, 'film.js'), `${code.map(s => `import ${s} from ${path(p.scenes[s]!)};`).join('\n')}\nexport const film = ${JSON.stringify(film)};\nexport const scenes = [${code.join(', ')}];\n`);
    for (const x of parts) { const from = partFile(p, x), code = readFileSync(from, 'utf8'); writeFileSync(join(work, `${x}.astro`), `---\nimport ${exportOf(p, x, code)} from ${path(from)};\n---\n<Part {...Astro.props}${needsReact(from) ? ' client:visible' : ''} />\n`); }
    writeFileSync(join(work, 'parts.css'), parts.flatMap(x => filesOfPart(partFile(p, x))).map(f => `@source ${path(f)};\n`).join(''));      // the classes in them become the styles of the page, so only what was read before counts
    writeFileSync(join(work, 'parts.ts'), `${parts.map((x, i) => `import P${i} from './${x}.astro';`).join('\n')}\nexport const parts = { ${parts.map((x, i) => `'${x}': P${i}`).join(', ')} };\n`);

    o.say('Putting the page together.');
    const astro = createRequire(join(ASTRO, 'astro.config.ts')).resolve('astro/package.json'), said: string[] = [], shared = join(ASTRO, '.astro');
    // Astro puts half-finished programs below the folder where it starts. In one folder for all, two films would take them away from each other. It lies in here because the programs look for their packages from there.
    mkdirSync(shared, { recursive: true }); const desk = mkdtempSync(join(shared, `build-${process.pid}-`));
    await run(process.execPath, [join(dirname(astro), 'bin', 'astro.mjs'), 'build', '--root', ASTRO], { cwd: desk, signal: o.signal, line: l => { said.push(l); }, env: { STUDIO_PAGE: work, ASTRO_TELEMETRY_DISABLED: '1', NODE_ENV: 'production', NO_COLOR: '1', FORCE_COLOR: '0' } }).catch((e: StudioError) => { throw e.code === 'program-failed' ? broken(p, parts, said.length ? said : [e.message]) : e; }).finally(() => patiently(() => rmSync(desk, { recursive: true, force: true })).catch(() => { /* only programs that nobody needs any more */ }));
    halt();

    const dist = distDir(p), old = join(p.dir, 'site', 'dist.old');
    await locked(p.dir, async () => {
      mkdirSync(join(p.dir, 'site'), { recursive: true }); rmSync(old, { recursive: true, force: true }); rmSync(stampFile(p), { force: true });
      if (existsSync(dist)) await patiently(() => renameSync(dist, old));
      // On another disk, or while Windows still holds a file, a copy does it as well. Without a filter Node 22 loses umlauts in a path on Windows.
      try { await patiently(() => renameSync(join(work, 'dist'), dist)); } catch { cpSync(join(work, 'dist'), dist, { recursive: true, filter: () => true }); }
      await replaceFiles([[stampFile(p), toText(stamp)]]);
      await patiently(() => rmSync(old, { recursive: true, force: true })).catch(() => { /* a program still reads the old page: the next build takes it away */ });
    });
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(f => f.isFile());
    return { dir: dist, print: (await pagePrint(p)).print, files: files.length, bytes: files.reduce((n, f) => n + statSync(join(f.parentPath, f.name)).size, 0), ahead: missing, at: new Date().toISOString(), notes };
  } finally { await patiently(() => rmSync(work, { recursive: true, force: true })).catch(() => { /* the next build takes it away */ }); }
}

/** A path as code writes it, on every system. */
const path = (file: string): string => JSON.stringify(file.replaceAll('\\', '/'));

/** Parts from 21st.dev give themselves away as default or under a name with a capital letter. */
export function exportOf(p: Project, name: string, code: string): string {
  const names = parseSync(`${name}.tsx`, code).module.staticExports.flatMap(x => x.entries).filter(x => !x.isType).map(x => (x.exportName.kind === 'Default' ? 'default' : x.exportName.name ?? '')), parts = names.filter(x => /^[A-Z][\w$]*$/.test(x) && !/^[A-Z0-9_]+$/.test(x));      // in quotes a name could be anything, and it is written into a file that runs
  if (names.includes('default')) return 'Part';
  if (parts.length !== 1) throw new StudioError('part-broken', `site/parts/${name}.tsx gives away ${parts.length ? `${parts.length} parts: ${parts.join(', ')}` : 'no part'}. The page needs to know which one it shows.`, `Write "export default" in front of the one that is the section, in projects/${p.film}/site/parts/${name}.tsx`);
  return `{ ${parts[0]} as Part }`;
}

/** What Astro says when it fails: the reason stands on top, then it shows the place in the code or, if a part has stopped while it ran, the names of the functions it was in. */
function broken(p: Project, parts: string[], said: string[]): StudioError {
  const all = said.join('\n'), at = /site[\\/]parts[\\/]([^"\n:]+):(\d+)/.exec(all), files = parts.flatMap(x => filesOfPart(partFile(p, x))).map(f => ({ name: toUrlPath(join(p.dir, 'site', 'parts'), f), code: readFileSync(f, 'utf8') }));
  const why = (said.find(x => !/^\s*(at |\d\d:\d\d:\d\d )/.test(x)) ?? said[0]!).trim().replace(/^\[[A-Z_]+\] /, '').replace(/"[^"]*?(site[\\/]parts[\\/][^"]+)"/g, '"$1"');
  const name = at?.[1] ?? [...all.matchAll(/^\s*at (?:new )?(\w+) \(/gm)].flatMap(([, who]) => files.filter(f => new RegExp(`\\b(function|class|const) ${who}\\b`).test(f.code)))[0]?.name, dir = `projects/${p.film}/site/parts/`, page = `projects/${p.film}/page.json`;
  return new StudioError('page-failed', `The page could not be put together: ${why}`, name ? `Repair ${dir}${name}, ${at ? `line ${at[2]}` : `or give it what it needs in "props" in ${page}`}` : `Look at the parts in ${dir} and at ${page}`);
}

// Writes the fingerprints in requirements.txt anew, after somebody has changed a version there: node studio/setup/hashes.ts
// It asks pypi.org for the files of every package that one of the computers can need which the head of the list names. Everything else in the list stays as it is.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LIST = join(import.meta.dirname, 'requirements.txt'), SYSTEMS = /^any$|^win_amd64$|^macosx_|^manylinux.*_(x86_64|aarch64)$/;

/** Is this file for a Python for which the line asks for this version? The three parts at the end of its name say it. "abi3" fits every later Python as well. */
function fits(file: string, line: string): boolean {
  const [python, abi, system] = file.replace(/\.whl$/, '').split('-').slice(-3) as [string, string, string], limits = [...line.matchAll(/python_version (<|>=) "3\.(\d+)"/g)];
  const pythons = [10, 11, 12, 13, 14].filter(v => limits.every(([, sign, n]) => (sign === '<' ? v < +n! : v >= +n!)));
  return file.endsWith('.whl') && SYSTEMS.test(system) && pythons.some(v => abi === 'none' || (abi === 'abi3' ? +python.slice(3) <= v : abi === `cp3${v}`));
}

const out: string[] = [];
for (const line of readFileSync(LIST, 'utf8').split(/\r?\n/)) {
  if (line.startsWith(' ')) continue;                                             // an old fingerprint
  const [pin, name, version] = /^([\w-]+)==([\d.]+)[^\\]*(?<! )/.exec(line) ?? [];
  if (!pin) { out.push(line); continue; }
  const answer = await fetch(`https://pypi.org/pypi/${name}/${version}/json`);
  if (!answer.ok) throw new Error(`pypi.org has no ${name} ${version} (${answer.status}).`);
  const files = (await answer.json() as { urls: { filename: string; digests: { sha256: string } }[] }).urls.filter(f => fits(f.filename, pin)).sort((a, b) => (a.filename < b.filename ? -1 : 1));
  out.push([pin, ...files.map(f => `    --hash=sha256:${f.digests.sha256}`)].join(' \\\n'));
  console.log(`${pin}: ${files.length} files`);
}
writeFileSync(LIST, out.join('\n'));

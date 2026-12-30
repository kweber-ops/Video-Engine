// Changes a film from a process of its own, for store.test.ts. Input: one JSON text. Output: one JSON line.
// `fault` breaks one moment of the writing. 'kill' and 'half' end the process before the first or the second finished file takes the place of the old one,
// 'stuck' refuses edit.json as Windows does while another program reads it, 'full …' is a disk without room for the lock, a file or the log, 'read-only' one that nobody can write.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import type { StudioError } from '../project/paths.ts';
import type { Op } from '../project/store.ts';

export type Fault = 'kill' | 'half' | 'stuck' | 'full lock' | 'full file' | 'full log' | 'read-only';
const { root, film, calls, fault } = JSON.parse(process.argv[2]!) as { root: string; film: string; calls: Op[][]; fault?: Fault };
if (fault) {
  const { renameSync: rename, writeFileSync: write, appendFileSync: append, statSync } = fs, log = join(root, 'projects', film, 'events.jsonl');
  const fail = (code: string, syscall: string): never => { throw Object.assign(new Error(`${code}: simulated, ${syscall}`), { code, syscall }); };
  const size = () => statSync(log, { throwIfNoEntry: false })?.size ?? 0, before = size(), isLock = (file: unknown) => String(file).endsWith('.lock');
  let renames = 0;
  fs.renameSync = (from, to) => {
    if (++renames === { kill: 1, half: 2 }[fault as string]) process.kill(process.pid, 'SIGKILL');
    if (fault === 'stuck' && /edit\.json$/.test(String(to))) fail('EBUSY', 'rename');
    rename(from, to);
  };
  fs.writeFileSync = (file, data, o) => {
    if (fault === 'read-only' && isLock(file)) fail('EROFS', 'open');
    if (fault === 'full lock' && isLock(file)) { write(file, '', o); fail('ENOSPC', 'write'); }                 // the file is there, but nothing fits into it
    if (typeof file === 'number' && (fault === 'full file' || (fault === 'full log' && size() > before))) fail('ENOSPC', 'write');      // half a line in the log has taken the last room
    write(file, data, o);
  };
  fs.appendFileSync = (file, data, o) => { if (fault !== 'full log') return append(file, data, o); append(file, String(data).slice(0, -40)); fail('ENOSPC', 'write'); };
  syncBuiltinESMExports();
}
const { applyOps } = await import('../project/store.ts');
try {
  for (const ops of calls) await applyOps(root, film, ops, { who: 'assistant' });
  console.log(JSON.stringify({ ok: true }));
} catch (e) { console.log(JSON.stringify({ code: (e as StudioError).code, message: (e as Error).message, fix: (e as StudioError).fix })); }

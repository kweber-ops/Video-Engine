// Fights for the lock of a film, for store.test.ts. Often "crashes" while it has the lock, so that an old one lies in the way again and again.
// Output: how often it was its turn, how often somebody else was inside at the same time, and how often it gave up.
import { closeSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { locked } from '../project/events.ts';
import type { StudioError } from '../project/paths.ts';

const [dir, ms] = [process.argv[2]!, +process.argv[3]!], end = Date.now() + ms, inside = join(dir, 'inside'), out = { turns: 0, together: 0, gaveUp: 0 };
while (Date.now() < end) {
  await locked(dir, () => {
    try { closeSync(openSync(inside, 'wx')); } catch { out.together++; return; }
    out.turns++;
    for (const until = performance.now() + Math.random() * 0.5; performance.now() < until;);          // long enough for somebody else to be noticed
    unlinkSync(inside);
    if (Math.random() < 0.7) writeFileSync(join(dir, '.lock'), JSON.stringify({ pid: 0, at: new Date(Date.now() - 20_000).toISOString() }));
  }).catch((e: StudioError) => { if (e.code !== 'busy') throw e; out.gaveUp++; });
}
console.log(JSON.stringify(out));

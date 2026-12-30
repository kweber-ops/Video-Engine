// node fetch.mjs <address> <target> <bytes> <sha256>    Downloads one file and keeps it only if it is exactly the right one.
// A program of its own, because Node looks for the proxy and the certificates of a company network only when it starts (NODE_USE_ENV_PROXY, NODE_USE_SYSTEM_CA).
// Progress and errors go to stderr, one line each.
import { createHash } from 'node:crypto';
import { closeSync, ftruncateSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { patiently } from '../project/events.ts';

const [address, target, length, sum] = process.argv.slice(2), bytes = Number(length), name = basename(target), host = new URL(address).host;
const PAUSES = [1000, 4000], SILENCE = 30_000;                                    // ms between two tries, and how long a connection may be silent
const part = `${target}.${process.pid}.part`;                                     // with its own number, so that two set-ups do not write into the same file

/** Trying again does not help. */
class Final extends Error {}
/** fetch only says 'fetch failed'. The reason stands in the last of the errors that caused it. */
const first = e => (e.cause ? first(e.cause) : e);
const isCertificate = e => /CERT|SIGNED|VERIFY/.test(first(e).code ?? '');
const wrong = () => new Final('is damaged or was changed on the way. Nothing of it was kept.');
/** Something with the disk. */
const disk = work => { try { return work(); } catch (e) { throw new Final(`cannot be written: ${e.message}.`); } };

let file, have = 0, hash = createHash('sha256'), told = 0;
const clean = () => { for (const step of [() => closeSync(file), () => rmSync(part, { force: true })]) try { step(); } catch { /* closed already, or never opened */ } };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { clean(); process.exit(130); });
process.stderr.on('error', () => { clean(); process.exit(1); });                 // nobody listens any more: the set-up itself was ended

/** One try. It goes on where the last one stopped, if the server can do that. */
async function load() {
  const stop = new AbortController(); let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('no answer for 30 seconds')), SILENCE); };
  alive();
  try {
    const answer = await fetch(address, { signal: stop.signal, headers: have ? { range: `bytes=${have}-` } : {} });
    if (!answer.ok) throw new (answer.status >= 500 || answer.status === 429 || answer.status === 408 ? Error : Final)(`cannot be downloaded: ${host} answers with ${answer.status}.`);
    if (answer.status !== 206) { ftruncateSync(file); have = 0; hash = createHash('sha256'); }
    for await (const chunk of answer.body) {
      alive();
      if (have + chunk.length > bytes) throw wrong();
      disk(() => writeSync(file, chunk, 0, chunk.length, have));
      hash.update(chunk); have += chunk.length;
      const step = Math.floor(have / bytes * 10);
      if (bytes > 5e6 && step > told) { told = step; console.error(`${name}: ${Math.round(have / 1e6)} of ${Math.round(bytes / 1e6)} MB`); }
    }
    if (have < bytes) throw wrong();
  } finally { clearTimeout(timer); }
}

try {
  disk(() => { mkdirSync(dirname(target), { recursive: true }); file = openSync(part, 'w'); });
  for (let n = 0, best = 0; ; n++) {
    try { await load(); break; } catch (e) {
      if (have > best) { best = have; n = 0; }                                      // a bad line, but it gets further
      if (e instanceof Final || isCertificate(e) || n === PAUSES.length) throw e;
      await sleep(PAUSES[n]);
    }
  }
  if (hash.digest('hex') !== sum) throw wrong();
  disk(() => closeSync(file)); await patiently(() => renameSync(part, target)).catch(e => disk(() => { throw e; }));
} catch (e) {
  clean();
  const { message, code } = first(e);
  console.error(`${name} ${/^(is|cannot be) /.test(message) ? message : `cannot be downloaded: ${isCertificate(e) ? `this computer does not know the certificate of ${host}` : `no connection to ${host}`} (${message || code}).`}`);
  process.exitCode = 1;
}

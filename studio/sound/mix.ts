// The sound of a film: one WAV with everything, and three that give the same when they are played together.
// mix.py calculates it. This file decides what goes in, keeps the result and says in plain words what is wrong.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Lang } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import { toText } from '../project/json.ts';
import { StudioError } from '../project/paths.ts';
import { print, printFile } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import type { Project } from '../project/read.ts';
import { run, tool } from '../setup/tools.ts';

/** All WAVs have 48 kHz, two channels and 16 bits and are exactly as long as the film. The three stems already contain volumes and gain. */
export interface Mix {
  print: string; wav: string; stems: Record<'voice' | 'music' | 'effects', string>;
  lufs: number; peak: number; gain: number;       // loudness, true peak in dBTP, and by how many dB everything was lifted or lowered
  peaks: number[]; voicePeaks: number[];          // 20 a second, 0 to 1
  missing: string[];                              // lines that are not in it
}

const SCRIPT = join(import.meta.dirname, 'mix.py'), KEEP = 6;
const stopped = (): StudioError => new StudioError('stopped', 'Stopped.');

/** The mix of a film in one language. It is kept in out/cache/mix-<print>/ and made again only if something in it changed.
 *  `partial` leaves out lines without a valid recording, for the studio page. `say` gets a line only when something has to be made. */
export async function mixFilm(p: Project, lang: Lang, o: { partial?: boolean; say?(line: string): void; signal?: AbortSignal } = {}): Promise<Mix> {
  const film = filmFor(p, lang), bad = problems(p, { lang, voice: true }).filter(x => ['line-missing', 'line-changed', 'line-no-start'].includes(x.code)), missing = bad.map(x => x.where);
  if (bad[0] && !o.partial) throw new StudioError(bad[0].code, bad[0].text, bad[0].code === 'line-no-start' ? undefined : `npx studio voice ${p.film}${p.script.languages.length > 1 ? ` --lang ${lang}` : ''}`);
  const voice = film.lines.filter(l => !missing.includes(l.id)).map(l => ({ id: l.id, at: l.at, file: join(p.dir, p.timing[lang]!.lines[l.id]!.file) }));
  const { duration, bpm, music, effects, volume } = film, sound = { duration, bpm, scenes: film.scenes.map(({ id, from, to }) => ({ id, from, to })), music, effects, volume };
  const recorded = async (): Promise<string> => print(await Promise.all(voice.map(async l => [l.at, await printFile(l.file).catch(() => '')])));
  const before = await recorded(), id = print({ sound, missing, voice: before, script: await printFile(SCRIPT) });

  return kept(p, id) ?? together(join(p.dir, id), async signal => {
    o.say?.(`Mixing voice, music and effects of ${p.film} (${lang}), ${+duration.toFixed(2)} s.`);
    const cache = join(p.dir, 'out', 'cache'), dir = join(cache, `mix-${id}`), temp = join(cache, `.mix-${id}.${randomUUID().slice(0, 8)}.tmp`), wav = (name: string): string => `out/cache/mix-${id}/${name}.wav`;
    try {
      const { out } = await run(tool('python'), ['-I', '-X', 'utf8', SCRIPT], { input: JSON.stringify({ ...sound, voice, out: temp }), signal, env: { OPENBLAS_NUM_THREADS: '1' } }).catch((e: StudioError & { exit?: number | null }) => {
        if (e.exit === undefined) throw e;
        if (e.exit === null) throw new StudioError('sound-failed', 'The sound cannot be mixed: Python was killed in the middle. Computers do that when they have no memory left.', 'Close some programs, then start the same command again.');
        if (e.exit === 3) throw new StudioError('no-python', e.message, 'npx studio setup');
        if (e.exit !== 2) throw new StudioError('sound-failed', `The sound cannot be mixed: ${e.message.split('\n').at(-1)}`);
        const line = voice.find(l => e.message.includes(l.file));
        throw new StudioError('sound-failed', e.message, line ? `npx studio voice ${p.film} --lang ${lang} --line ${line.id} --again`
          : e.message.includes(temp) ? 'Make room on this disk, or allow the studio to write in this folder, then start the same command again.'
          : `npx studio show ${p.film} --part sound shows all values, npx studio help op the form of a change`);
      });
      const same = await recorded() === before;
      if (signal.aborted) throw stopped();
      if (!same) throw new StudioError('changed', 'A recording was replaced while the sound was being mixed, so this mix was not kept.', 'Start the same command again.');       // it would come back whenever the old recording does
      const measured = JSON.parse(out.toString()) as Pick<Mix, 'lufs' | 'peak' | 'gain' | 'peaks' | 'voicePeaks'>;
      writeFileSync(join(temp, 'mix.json'), toText({ print: id, wav: wav('mix'), stems: { voice: wav('voice'), music: wav('music'), effects: wav('effects') }, ...measured, missing } satisfies Mix));
      await place(temp, dir, () => !!kept(p, id));
    } finally { try { rmSync(temp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* it must not hide what went wrong, and tidy() takes it away later */ } }
    tidy(cache, `mix-${id}`);
    return kept(p, id)!;
  }, o.signal);
}

/** A mix from before, if it is complete. From now on it counts as used. */
function kept(p: Project, id: string): Mix | null {
  const file = join(p.dir, 'out', 'cache', `mix-${id}`, 'mix.json'), at = (f: string): string => join(p.dir, f);
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as Mix, mix: Mix = { ...m, wav: at(m.wav), stems: { voice: at(m.stems.voice), music: at(m.stems.music), effects: at(m.stems.effects) } };
    const sizes = [mix.wav, ...Object.values(mix.stems)].map(f => statSync(f).size);
    if (m.print !== id || sizes.some(n => n <= 44 || n !== sizes[0])) return null;
    utimesSync(file, new Date(), new Date());
    return mix;
  } catch { return null; }
}

const running = new Map<string, { mix: Promise<Mix>; stop: AbortController; waiting: number }>();
/** The page asks for all parts at the same time. The same work runs only once, and is stopped when nobody waits for it any more. */
function together(key: string, work: (signal: AbortSignal) => Promise<Mix>, signal?: AbortSignal): Promise<Mix> {
  if (signal?.aborted) return Promise.reject(stopped());
  let job = running.get(key);
  if (!job) {
    const stop = new AbortController(), forget = (): void => { if (running.get(key)?.stop === stop) running.delete(key); };
    running.set(key, job = { mix: work(stop.signal).finally(forget), stop, waiting: 0 });
  }
  const mine = job; mine.waiting++;
  return new Promise((ok, bad) => {
    const leave = (): void => { if (--mine.waiting) bad(stopped()); else { running.delete(key); mine.stop.abort(); } };
    signal?.addEventListener('abort', leave, { once: true });
    void mine.mix.then(ok, bad).finally(() => signal?.removeEventListener('abort', leave));
  });
}

/** Puts the finished folder in its place. If another program was faster with the same mix, that one stays. */
async function place(temp: string, dir: string, complete: () => boolean): Promise<void> {
  for (const end = Date.now() + 2000; ; await sleep(20)) {
    try { return renameSync(temp, dir); } catch (e) {
      if (complete()) return;
      if (Date.now() > end) throw e;
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });                 // something unfinished is in the way
    }
  }
}

/** Keeps the new mix and those that were used last, and takes away what a killed program has left. Nothing else in this folder belongs to us. */
function tidy(cache: string, made: string): void {
  const all = readdirSync(cache), time = (...f: string[]): number => statSync(join(cache, ...f), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const old = all.filter(f => /^\.(mix-[0-9a-f]{16}|old)\.[0-9a-f]{8}\.tmp$/.test(f) && time(f) < Date.now() - 3_600_000);
  for (const { f } of all.filter(f => f !== made && /^mix-[0-9a-f]{16}$/.test(f)).map(f => ({ f, used: time(f, 'mix.json') })).filter(m => m.used).sort((a, b) => b.used - a.used).slice(KEEP - 1)) try {
    const away = `.old.${randomUUID().slice(0, 8)}.tmp`; renameSync(join(cache, f), join(cache, away)); old.push(away);
  } catch { /* Windows refuses this while somebody reads one of the files. Then it stays until the next time. */ }
  for (const f of old) try { rmSync(join(cache, f), { recursive: true, force: true, maxRetries: 5 }); } catch { /* the same */ }
}

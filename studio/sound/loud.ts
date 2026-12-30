// How loud a finished file is and how high its peaks go, measured by ffmpeg after EBU R 128.
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { StudioError } from '../project/paths.ts';
import { run, tool } from '../setup/tools.ts';

/** What the platforms expect: the loudness, how far a film may be from it, and the highest peak. */
export const LOUD = { lufs: -14, by: 0.5, peak: -1 };

/** Loudness in LUFS and true peak in dBTP, for WAV and MP4. A silent file has -70 and -120, so that nobody has to calculate with infinity. */
export async function measure(file: string): Promise<{ lufs: number; peak: number }> {
  const name = basename(file);
  if (!existsSync(file)) throw new StudioError('no-file', `${name} is missing (${file}).`);
  const said = await run(tool('ffmpeg'), ['-hide_banner', '-nostats', '-i', resolve(file), '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'])
    .then(r => r.err, (e: StudioError & { exit?: number }) => { if (e.exit === undefined) throw e; return e.message; });
  if (/matches no streams|nothing was encoded/.test(said)) throw new StudioError('no-sound', `${name} has no sound.`);
  // From the summary at the end. The values ffmpeg can give for each tenth of a second leave out the last incomplete one.
  const last = (what: string): number => Number([...said.matchAll(new RegExp(`${what}:\\s+(-?[\\d.]+|-inf) `, 'g'))].at(-1)?.[1]?.replace('-inf', '-120'));
  const lufs = Math.max(-70, last('I')), peak = Math.max(-120, last('Peak'));
  if (Number.isNaN(lufs + peak)) throw new StudioError('bad-file', `${name} cannot be read as film or sound (${file}).`);
  return { lufs, peak };
}

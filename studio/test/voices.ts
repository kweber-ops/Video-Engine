// What the tests of the voice, of the ear and of the set-up share: another home with the same voices, and single recordings without a film.
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Lang } from '../engine/types.ts';
import { VOICES } from '../project/read.ts';
import { pythonDir, run, tool, voiceDir } from '../setup/tools.ts';
import { EAR, VOICE_LIST } from '../voice/voices.ts';

/** Not every Windows allows links to files. */
const link = (from: string, to: string): void => { if (existsSync(from)) try { symlinkSync(from, to, 'junction'); } catch { cpSync(from, to, { recursive: true }); } };

/** Puts the Python and the voices of this computer into another home, the ear only on request. */
export function furnish(home: string, ear = false): void {
  const python = pythonDir(), voices = voiceDir();
  mkdirSync(voiceDir(home), { recursive: true }); link(python, pythonDir(home));
  for (const f of [...Object.values(VOICE_LIST), ...(ear ? [EAR] : [])].flatMap(v => v.files)) link(join(voices, f.name), join(voiceDir(home), f.name));
}

export interface Sound { file: string; wav: Buffer; dur: number; words: [string, number, number][] }
/** What voice.py makes of these lines: the sound and the times of each. */
export async function speak(dir: string, lines: { id: string; text: string; speed?: number; take?: number }[], lang: Lang = 'de'): Promise<Record<string, Sound>> {
  const voice = VOICE_LIST[VOICES[lang]!]!, job = join(dir, 'lines.json'); mkdirSync(dir, { recursive: true });
  writeFileSync(job, JSON.stringify({ voice: join(voiceDir(), voice.files[0]!.name), helper: voice.helper, skip: voice.skip, out: dir, lines }));
  await run(tool('python'), ['-I', '-X', 'utf8', resolve(import.meta.dirname, '../voice/voice.py'), job]);
  const said = JSON.parse(readFileSync(join(dir, 'voice.json'), 'utf8')) as { lines: { id: string; dur: number; words: Sound['words'] }[] };
  return Object.fromEntries(said.lines.map(({ id, dur, words }) => { const file = join(dir, `${id}.wav`); return [id, { file, wav: readFileSync(file), dur, words }]; }));
}

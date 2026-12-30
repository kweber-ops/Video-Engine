// Fingerprints. They say whether something is still the thing that was approved, recorded or mixed.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Fact, Format, Lang, Timing } from '../engine/types.ts';
import { StudioError, toUrlPath } from './paths.ts';
import type { Project } from './read.ts';

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]))
  : v;

/** 16 hex characters. The order of keys and the formatting do not matter. */
export const print = (value: unknown): string => createHash('sha256').update(JSON.stringify(sorted(value)) ?? 'undefined').digest('hex').slice(0, 16);

/** Text files. Some editors on Windows end a line with \r\n, and with the next checkout git turns that into \n. This is no change, and it must not cost an approval. */
const TEXT = /\.(js|tsx|svg|json|md)$/i;

/** Fingerprint of a file, byte for byte. Only the line ends of a text file do not count. */
export async function printFile(file: string): Promise<string> {
  if (TEXT.test(file)) return printNow(file);
  const h = createHash('sha256');
  for await (const part of createReadStream(file)) h.update(part as Buffer);
  return h.digest('hex').slice(0, 16);
}

function printNow(file: string): string {
  const bytes = readFileSync(file);
  return createHash('sha256').update(TEXT.test(file) ? Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1') : bytes).digest('hex').slice(0, 16);
}

/** What was said, how fast and by which voice. If this changes, the recording is out of date. */
export function linePrint(p: Project, line: string, lang: Lang): string {
  const l = p.script.lines.find(x => x.id === line);
  if (!l) throw new StudioError('no-line', `There is no line "${line}" in script.json.`);
  return print({ say: (l.say?.[lang] ?? l.text[lang] ?? '').normalize('NFC'), speed: l.speed?.[lang] ?? 1, voice: p.voice[lang] ?? '' });
}

/** The plan is the list of scenes with their times, the beat and the length. Names, stills and texts may change later. */
export const planPrint = (p: Project): string =>
  print({ scenes: p.script.scenes.map(s => [s.id, s.from, s.to]), bpm: p.script.bpm, duration: p.script.duration, productBy: p.script.productBy });

export const factPrint = (f: Fact): string => print([f.id, f.text.normalize('NFC'), f.source.normalize('NFC')]);

/** The times of the spoken words. What the ear has noted beside them says how well they are understood and changes nothing in the film. */
export const spokenTimes = (t: Timing | null | undefined): unknown => t && { ...t, lines: Object.fromEntries(Object.entries(t.lines).map(([id, { take: _, unclear: __, ...l }]) => [id, l])) };

/** Everything one finished film is made from, and the place it is made for: that decides which part of the picture must stay free. */
export async function sourcePrint(p: Project, lang: Lang, format: Format): Promise<string> {
  const files: Record<string, string> = {};
  const add = (name: string, file: string) => { files[name] = existsSync(file) ? printNow(file) : 'missing'; };
  for (const [id, file] of Object.entries(p.scenes)) add(`scene ${id}`, file);
  for (const [id, l] of Object.entries(p.timing[lang]?.lines ?? {})) add(`voice ${id}`, join(p.dir, l.file));
  for (const a of p.assets) for (const f of filesOf(a.file, a.frames)) add(`asset ${f}`, join(p.dir, 'assets', f));
  for (const f of [p.brand.logo.mark, p.brand.logo.markOnDark, ...Object.values(p.brand.fonts).flatMap(x => x.files.map(y => y.url))]) add(`brand ${toUrlPath(p.root, f)}`, f);       // the whole way from the root: a kit may have two files with the same name, and no computer may put its own folder into it
  const { logo, fonts, ...kit } = p.brand;
  const words = { languages: undefined, lines: p.script.lines.map(l => ({ ...l, text: l.text[lang], say: l.say?.[lang], speed: l.speed?.[lang] })), texts: p.script.texts.map(t => ({ ...t, text: t.text[lang] })), cues: p.script.cues.map(c => ({ id: c.id, at: c.at[lang] })) };
  const edit = { ...p.edit, moves: p.edit.moves.map(({ tall, wide, ...m }) => ({ ...m, place: format === 'tall' ? tall : wide })) };
  return print({ lang, format, place: p.brief.places[format], photos: p.assets.some(a => a.words) ? Object.fromEntries(p.assets.map(a => [a.id, a.words])) : undefined, script: { ...p.script, ...words }, edit, timing: spokenTimes(p.timing[lang]), kit: { ...kit, words: logo.words, track: Object.values(fonts).map(f => [f.family, f.track]) }, files });
}

/** The files of a sequence: 'turn/%03d.webp' with 48 frames is turn/000.webp to turn/047.webp. */
export function filesOf(file: string, frames?: number): string[] {
  if (!frames) return [file];
  return Array.from({ length: frames }, (_, i) => file.replace(/%0(\d)d/, (_, n: string) => String(i).padStart(+n, '0')));
}

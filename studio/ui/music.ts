// What the instruments and the sounds do, in words, and on which beats an instrument is heard. The beats follow sound/mix.py, which makes the sound: here they are only drawn.
import type { EffectKind, MusicLayer } from '../engine/types.ts';

/** `at`: where in a beat. `every`: once in so many beats, beginning with number `first`. `long`: how many beats a note lasts. */
export const INSTRUMENTS: Record<MusicLayer, { name: string; plays: string; at: number[]; every?: number; first?: number; long?: number }> = {
  tick: { name: 'Tick', plays: 'a quiet tick on every beat', at: [0] }, kick: { name: 'Kick', plays: 'a bass drum on every beat', at: [0] }, half: { name: 'Half kick', plays: 'a bass drum on every second beat', at: [0], every: 2 },
  clap: { name: 'Clap', plays: 'hands on every second beat', at: [0], every: 2, first: 1 }, hat: { name: 'Hat', plays: 'a cymbal between the beats', at: [0.5] }, hat16: { name: 'Hat 16', plays: 'two more quiet cymbals in each beat', at: [0.25, 0.75] },
  bass: { name: 'Bass', plays: 'a low note on every beat', at: [0], long: 0.46 }, drive: { name: 'Bass drive', plays: 'the bass plays twice as often', at: [0.5], long: 0.46 }, arp: { name: 'Arp', plays: 'plucked notes, four in each beat', at: [0, 0.25, 0.5, 0.75] },
  pad: { name: 'Pad', plays: 'a long, soft chord, a new one with every bar', at: [0] }, bell: { name: 'Bell', plays: 'a bell note on every second beat', at: [0], every: 2 },
};
export const LAYERS = Object.keys(INSTRUMENTS) as MusicLayer[];

/** The notes of an instrument in one scene: when each one starts and how long it is, in seconds of the film. */
export function notesOf(layer: MusicLayer, { from, to }: { from: number; to: number }, bpm: number, duration: number): [at: number, long: number][] {
  const beat = 60 / bpm, begin = Math.ceil(from / beat - 1e-6), stop = Math.ceil(to / beat - 1e-6), { at, every = 1, first = 0, long = 0 } = INSTRUMENTS[layer], notes: [number, number][] = [];
  for (let i = begin; i < stop; i++) {
    if (layer === 'pad') { if (i % 4 === 0 || i === begin) notes.push([i, Math.min(i - i % 4 + 4, stop) - i]); }
    else if (i % every === first) for (const q of at) notes.push([i + q, long]);
  }
  return notes.filter(([i]) => i * beat < duration - beat - 1e-6).map(([i, n]) => [i * beat, n * beat]);     // the last beat belongs to what still rings
}

/** Why an instrument that is on changes nothing, or ''. */
export const unheard = (layer: MusicLayer, on: MusicLayer[]): string => (layer === 'half' && on.includes('kick') ? 'the kick plays on these beats already' : layer === 'drive' && !on.includes('bass') ? 'it needs the bass' : '');

export const EFFECTS: Record<EffectKind, string> = {
  hit: 'something lands', impact: 'a deep hit, for a cut', whoosh: 'air that rushes past', riser: 'rises and ends on its second', pop: 'something small appears', clack: 'a button is pressed', shutter: 'a camera', type: 'one letter on a keyboard', tick: 'a short tick', bell: 'a clear bell that rings on',
};
export const KINDS = Object.keys(EFFECTS) as EffectKind[];

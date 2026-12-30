// The ways a layer arrives. `f` gives the share of the way after `s` seconds, `from` is where it starts. All fade in over 0.1 s, only what falls is there from its first picture on, so a film can begin with it.
import { bezier, calm, clamp, spring } from './math.ts';
import type { BrandKit, PresetName } from './types.ts';

export interface Preset { label: string; dur: number; from: { y: number; s: number; r?: number }; falls?: true; f(s: number, ease: BrandKit['ease']): number }

export const PRESETS: Record<PresetName, Preset> = {
  pop: { label: 'pop.out', dur: 0.5, from: { y: 0, s: 0.6 }, f: s => spring(s, 3.2, 0.55) },
  rise: { label: 'rise.out', dur: 0.6, from: { y: 120, s: 1 }, f: (s, ease) => bezier(clamp(s / 0.6), ease) },
  spring: { label: 'spring.out', dur: 0.9, from: { y: 200, s: 0.92 }, f: s => spring(s, 1.9, 0.7) },
  calm: { label: 'calm.inOut', dur: 1.2, from: { y: 0, s: 1.06 }, f: s => calm(s / 1.2) },
  drop: { label: 'drop.in', dur: 0.2, from: { y: -60, s: 1.15, r: 5 }, falls: true, f: s => clamp(s / 0.2) ** 2 },          // faster and faster, and it lies where it lands
};

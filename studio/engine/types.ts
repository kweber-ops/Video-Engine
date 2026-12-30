// The formats and names of the studio. Every other file uses these.
// A second in edit.json counts from the start of the scene that is named before the dot in the id ('s03.answer' -> scene s03).
// Everything the engine gets (Film) counts from the start of the film.

export type Format = 'tall' | 'wide';
export type Mode = 'film' | 'page';
export type Lang = string;                                   // 'de', 'en'
export type PerLang<T = string> = Record<Lang, T>;
export const SIZE = { tall: { w: 1080, h: 1920 }, wide: { w: 1920, h: 1080 } } as const;
export const FPS = 30;

// ---- script.json, the plan
export interface Script {
  version: 1; title: string; lang: Lang; languages: Lang[]; bpm: number; duration: number;
  productBy: number;                                         // the second by which the product must be visible
  scenes: SceneEntry[]; lines: Line[]; texts: Text[]; cues: Cue[];
}
export interface SceneEntry { id: string; name: string; from: number; to: number; still: number }  // still: seconds after `from`
export interface Line { id: string; scene: string; fact: string; text: PerLang; say?: PerLang; speed?: PerLang<number> }
export type TextRole = 'headline' | 'label' | 'ui' | 'cta' | 'note';
export interface Text { id: string; role: TextRole; fact: string; text: PerLang }   // "\n" starts a new line
export interface Cue { id: string; at: PerLang }             // 'l4' = start of the line, 'l4:sieben' = that word, 'l4:das#2' = its second use

// ---- edit.json, the decisions
export type PresetName = 'pop' | 'rise' | 'spring' | 'calm';
export interface Place { x: number; y: number; s: number; r: number; o: number }
export interface Timed { cue?: string; off?: number; t?: number }                   // either cue (+ off) or t
export interface Move extends Timed { id: string; name: string; preset: PresetName; until?: number; tall: Place; wide: Place }
export interface LineStart { id: string; t: number }
export type EffectKind = 'hit' | 'impact' | 'whoosh' | 'riser' | 'pop' | 'clack' | 'shutter' | 'type' | 'tick' | 'bell';
export interface Effect extends Timed { id: string; kind: EffectKind; gain?: number; pan?: number; note?: number; every?: number; count?: number }
export type MusicLayer = 'tick' | 'kick' | 'half' | 'clap' | 'hat' | 'hat16' | 'bass' | 'drive' | 'arp' | 'pad' | 'bell';
export interface MusicSection { id: string; layers: MusicLayer[]; cut: number }     // id = scene id, cut = low-pass of the pad in Hz
export interface Hold { id: string; from: number; to: number; why: string }         // marked reading time, id 's03.read'
export const COLOR_ROLES = ['paper', 'card', 'ink', 'muted', 'accent', 'accent2', 'onAccent', 'night', 'nightCard', 'onNight'] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];
export interface Edit {
  version: 1; colors: Record<ColorRole, string>;             // role -> name of a colour in the brand kit, 'primary' or 'dark.background'
  volume: { voice: number; music: number; effects: number };
  moves: Move[]; starts: LineStart[]; effects: Effect[];
  music: { chords: number[][]; sections: MusicSection[] };   // chords as MIDI notes, one chord per bar
  holds: Hold[];
}

// ---- timing.<lang>.json, measured
export interface Timing { version: 1; lang: Lang; voice: string; lines: Record<string, LineTiming> }
export interface LineTiming { file: string; of: string; dur: number; words: [number, number][] }     // of = fingerprint of what was said

// ---- assets/assets.json
export interface Asset { id: string; file: string; frames?: number; w: number; h: number; source: string; product?: boolean; fact?: string | string[]; words?: Words[] }   // sequence: 'turn/%03d.webp' + frames. fact: where the words in a photo come from. words: read when the photo was taken, kept in words.json
/** A block of text in a photo. `at`: where each of its words stands, in pixels of the photo. `colors`: for each word the colour of its letters and that of the ground behind them, both '#rrggbb'. One pair alone counts for all words of the block, so read them with colorsOf(). Missing in photos that were taken before the studio measured it. */
export interface Words { text: string; at: Area[]; colors?: [ink: string, ground: string][] }

// ---- what the readers deliver
export interface Fact { id: string; text: string; source: string }
export interface Brief { brand: string; places: Partial<Record<Format, string>>; voice: Record<Lang, string>; product: string; body: string }
export interface BrandKit {
  id: string; name: string; colors: Record<string, string>;  // flat: 'primary', 'dark.background', values '#rrggbb'
  fonts: Record<'display' | 'body' | 'logo', { family: string; files: { url: string; weight: string }[]; track: number }>;
  logo: { mark: string; markOnDark: string; words: [string, string]; wordColors: [string, string]; wordColorsOnDark: [string, string] };
  texts: Record<'name' | 'claim' | 'tagline' | 'cta' | 'ctaDetail' | 'url', string>;
  lang: Lang; textsIn: Record<Lang, Partial<BrandKit['texts']>>;                                    // lang: the language of `texts`. textsIn: the same in other languages
  say: Record<Lang, Record<string, string>>;                                                        // names that the voice reads wrong, with the spelling that sounds right
  rules: { maxWords: number; minText: number; maxTransition: number; safe: { x: number; y: number } };
  ease: [number, number, number, number]; roles: Record<ColorRole, string>;
}
export interface Problem { code: string; text: string; where: string; level: 'stop' | 'warn'; fix?: string }     // fix: what helps, where the text alone does not say it

// ---- what the engine draws: one film in one language, all in film seconds
export interface Film {
  id: string; title: string; lang: Lang; duration: number; bpm: number; productBy: number;
  scenes: { id: string; name: string; from: number; to: number; still: number }[];                  // still: film second
  moves: Record<string, Move & { at: number; end: number }>;                                         // end lies after the film if the movement has no `until`
  lines: { id: string; scene: string; text: string; at: number; dur: number; words: { text: string; a: number; b: number }[]; guess?: true }[];   // guess: not recorded yet, the times are estimated
  texts: Record<string, { text: string; role: TextRole; fact: string }>;                             // with 'brand.cta', 'brand.url' and so on
  cues: Record<string, number>;
  effects: { id: string; kind: EffectKind; at: number; gain: number; pan: number; note: number }[];  // every single sound
  colors: Record<ColorRole, string>; volume: Edit['volume']; music: Edit['music']; holds: { id: string; from: number; to: number }[];
  brand: BrandKit; assets: Record<string, Asset & { url: string }>;
}
export interface Scene { id: string; draw(t: number, k: Kit): void }

// ---- the drawing kit, everything a scene may use
export interface Pose { x: number; y: number; s: number; r: number; o: number; age: number; id?: string }   // r in degrees, age: seconds since it started, id: which movement it came from
export interface TypeStyle { color: string; size?: number; w?: number; face?: 'display' | 'body'; weight?: number; align?: 'left' | 'center' | 'right'; track?: number; leading?: number; flat?: boolean; with?: string | string[] }   // w: the longest line fits into this width, with `size` as the upper limit. with: names of the texts that get the same size, because they belong to one headline and all have to fit into this width. Its own name may be among them, then all of them can share one style. align is 'center' if it is missing, for typed 'left'. flat: all in one row, for a text that breaks into lines only in the tall picture
export interface CardStyle { w: number; h: number; fill: string; r?: number; shadow?: boolean }
/** A photo that has just been drawn. `box`: left, top, width and height of these words, measured like the photo itself, with this much air around them, less where other words stand close. 'Öffnen#2' is the second time that it stands there. `strong`: draws these words once more, darker on a light ground and lighter on a dark one, until they have a contrast of 7:1. p fades that in. For what matters and stands there in pale grey. */
export interface Photo { box(words: string | string[], margin?: number): Area; strong(words: string | string[], p?: number): void }
/** Left, top, width, height. */
export type Area = [number, number, number, number];
export interface PutStyle { o?: number; r?: number; s?: number; crop?: Area; radius?: number; soft?: number; whole?: boolean }   // crop: left, top, width, height as shares of the picture. soft: over so many pixels it fades out where the crop cuts it off. An edge of the picture itself stays hard
export interface Kit {
  readonly format: Format; readonly mode: Mode; readonly lang: Lang;
  readonly W: number; readonly H: number; readonly from: number; readonly to: number;               // picture size, start and end of this scene
  readonly color: Record<ColorRole, string>; readonly ctx: CanvasRenderingContext2D;                // ctx: for shapes the kit does not have, never for text
  mo(id: string, t: number): Pose; pr(t: number, a: number, b: number): number; at(cue: string): number;
  calm(p: number): number; out(p: number): number; lerp(a: number, b: number, p: number): number; clamp(x: number, a?: number, b?: number): number;
  spring(s: number, hz?: number, z?: number): number; rnd(i: number): number; pick<T>(tall: T, wide: T): T; alpha(color: string, o: number): string;
  bg(color: string): void; glow(x: number, y: number, r: number, color: string, o: number): void;
  put(asset: string, x: number, y: number, w: number, style?: PutStyle): Photo;                      // centre x, y and width
  crop(asset: string, words: string | string[], w: number, h: number, margin?: number): Area;        // for `crop` in put: the part of a photo that holds these words and has the shape w x h. Without words as much of the photo as fits
  rows(asset: string, rows: string | string[], x: number, y: number, w: number, h: number, p?: number): void;   // exactly these words of a photo, in rows, as large as they fit into the area w x h around x, y. p types them
  zoom(from: Area, to: Area, p: number): Area;                                                       // on the way from one crop to another, equally fast all the way
  frame(asset: string, p: number, x: number, y: number, w: number, style?: PutStyle): void;          // p 0 to 1 through a sequence
  card(m: Pose, style: CardStyle, draw?: () => void): void;                                          // inside, 0, 0 is the middle of the card
  group(m: Pose, draw: () => void): void;                                                            // several things moved, turned or scaled as one, also for a camera
  icon(name: string, x: number, y: number, size: number, color: string): void;
  fill(x: number, y: number, w: number, h: number, r: number, color: string, o?: number): void;      // left, top, width, height, corner
  outline(x: number, y: number, w: number, h: number, r: number, color: string, lw: number, p?: number): void;   // same measures, lw = line width, p = how much of it is drawn, clockwise from the top left
  line(points: [number, number][], p: number, lw: number, color: string, o?: number): void;          // p = how much of it is drawn
  pointer(points: [number, number][], p: number, lw: number, color: string, o?: number): void;       // like line, left out on a page
  tap(x: number, y: number, p: number, color: string): void;                                         // a finger or mouse press
  type(text: string, m: Partial<Pose> & { x: number; y: number }, style: TypeStyle): void;           // name of a text, never the text itself
  typed(text: string, p: number, x: number, y: number, w: number, style: TypeStyle): void;           // p = share of the letters, wraps at w
  caption(t: number, x: number, y: number, style: TypeStyle): void;                                  // the words being spoken, three at a time
  logo(m: Pose, size: number, onDark?: boolean): void; bar(): void;
}

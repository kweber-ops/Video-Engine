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
export type PresetName = 'pop' | 'rise' | 'spring' | 'calm' | 'drop';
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
export interface LineTiming {
  file: string; of: string; dur: number; words: [number, number][];                       // of = fingerprint of what was said
  take?: number;                                                                         // which variation of the voice it is. Without it the calm one
  unclear?: [nr: number, sure: number, instead: string][];                               // words that are hard to understand in it: which one of the line, how sure the ear is of it, what it hears in its place. Not there if none is, or if nobody has listened
}

// ---- assets/assets.json
export interface Asset { id: string; file: string; frames?: number; w: number; h: number; round?: number; source: string; product?: boolean; fact?: string | string[]; words?: Words[]; boxes?: Edge[] }   // sequence: 'turn/%03d.webp' + frames. fact: where the words in a photo come from. words: read when the photo was taken, kept in words.json
/** The outline of a button, a field, a card or a picture in a photo: left, top, width, height and the radius of its corners, in pixels of the photo. */
export type Edge = [left: number, top: number, width: number, height: number, round: number];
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
  rules: { maxWords: number; minText: number; minNote: number; maxTransition: number; safe: { x: number; y: number } };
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
/** One of them may have the id 'shared': it runs before the others, and what it gives back is `k.shared` in them. */
export interface Scene { id: string; draw(t: number, k: Kit): unknown }

// ---- the drawing kit, everything a scene may use
export interface Pose { x: number; y: number; s: number; r: number; o: number; age: number; id?: string }   // r in degrees, age: seconds since it started, id: which movement it came from
export interface TypeStyle { color: string; size?: number; w?: number; h?: number; face?: 'display' | 'body'; weight?: number; align?: 'left' | 'center' | 'right'; track?: number; leading?: number; flat?: boolean; with?: string | string[]; from?: 'top'; marker?: [p: number, color?: string]; caret?: false }   // size: if it is missing a text is as large as it fits, and a note as small as the brand allows. from: y is the upper edge of its first capital letters, so that it grows downwards. w: the longest line fits into this width, with `size` as the upper limit. h, together with w: the text also breaks at its spaces, so that it gets as large as it can in an area of w x h. with: names of the texts that get the same size, because they belong to one headline and all have to fit into this width. Its own name may be among them, then all of them can share one style. marker: a marker has run over so much of it (0 to 1), in this colour or in a light tint of accent2, and the letters on it change to the colour that is easiest to read there. align is 'center' if it is missing, for typed 'left'. flat: all in one row, for a text that breaks into lines only in the tall picture. caret: false in typed leaves out the line where the next letter comes, for words that come with the voice and that nobody types into the product
export interface CardStyle { w: number; h?: number; fill?: string; r?: number; shadow?: boolean; photo?: string; from?: 'top' }   // photo: the card is this photo, whole, with its own height and its own corners. from: y is its upper edge, so that it grows downwards
/** A photo that has just been drawn. `box`: left, top, width and height of these words, measured like the photo itself, with this much air around them, less where other words stand close. 'Öffnen#2' is the second time that it stands there. `strong`: draws these words once more, darker on a light ground and lighter on a dark one, until they have a contrast of 7:1. p fades that in. For what matters and stands there in pale grey. */
export interface Photo {
  /** The place of the photo itself: left, top, width, height. */
  readonly at: Area;
  box(words: string | string[], margin?: number): Area; strong(words: string | string[], p?: number): void;
  /** A frame around these words that draws itself while p goes from 0 to 1. */
  frame(words: string | string[], p?: number, margin?: number): void;
  /** The button, the field or the card in which these words stand: left, top, width, height and the radius of its corners, measured like the photo itself. */
  around(words: string | string[]): Edge;
  /** A press on the button with these words: all of it gets darker, and a ring leaves its edge. */
  tap(words: string | string[], p: number): void;
  /** A marker runs over these words, row by row, while p goes from 0 to 1. If they are marked in the photo already, that marker is not there yet at 0, and has its own colour. Otherwise it is a light tint of accent2. */
  marker(words: string | string[], p?: number): void;
  /** Types these words. `empty` is a photo of the same thing before anybody has typed. */
  typed(words: string, p: number, empty: string): void;
}
/** Left, top, width, height. */
export type Area = [number, number, number, number];
export interface PutStyle { o?: number; r?: number; s?: number; crop?: Area; radius?: number; soft?: number; whole?: boolean }   // crop: left, top, width, height as shares of the picture. soft: over so many pixels it fades out where the crop cuts it off. An edge of the picture itself stays hard. whole: of a row of pictures always one, never two mixed, for a clock or anything else with writing on it
export interface Kit {
  readonly format: Format; readonly mode: Mode; readonly lang: Lang;
  readonly W: number; readonly H: number; readonly from: number; readonly to: number;               // picture size, start and end of this scene
  readonly color: Record<ColorRole, string>; readonly ctx: CanvasRenderingContext2D;                // ctx: for shapes the kit does not have, never for text
  shared: unknown;                                                                                   // what scenes/shared.js of this film gives back: the drawings that several scenes have in common. {} without that file
  mo(id: string, t: number): Pose; pr(t: number, a: number, b: number): number; at(cue: string): number;
  calm(p: number): number; out(p: number): number; lerp(a: number, b: number, p: number): number; clamp(x: number, a?: number, b?: number): number;
  spring(s: number, hz?: number, z?: number): number; rnd(i: number): number; pick<T>(tall: T, wide: T): T; alpha(color: string, o: number): string;
  bg(color: string): void;
  glow(x: number, y: number, r: number, color: string, o: number, shape?: [w: number, h: number, corner: number]): void;   // a round light. With a shape of this size, whose middle is x, y, the light around that: it reaches r px beyond the shape and only adds light, so it is for dark ground
  put(asset: string, x: number, y: number, w: number, style?: PutStyle): Photo;                      // centre x, y and width
  crop(asset: string, words: string | string[], w: number, h: number, margin?: number): Area;        // for `crop` in put: the part of a photo that holds these words and has the shape w x h. Without words as much of the photo as fits
  rows(asset: string, rows: string | string[], x: number, y: number, w: number, h: number, p?: number): Pick<Photo, 'box' | 'strong'>;  // exactly these words of a photo, in rows, as large as they fit into the area w x h around x, y. p types them
  high(asset: string, w: number): number;                                                            // how high a whole photo is at this width
  zoom(from: Area, to: Area, p: number): Area;                                                       // on the way from one crop to another, equally fast all the way
  frame(asset: string, p: number, x: number, y: number, w: number, style?: PutStyle): void;          // p 0 to 1 through a sequence
  card(m: Pose, style: CardStyle, draw?: (photo: Photo) => void): void;                                          // inside, 0, 0 is the middle of the card
  group(m: Pose, draw: () => void): void;                                                            // several things moved, turned or scaled as one, also for a camera
  icon(name: string, x: number, y: number, size: number, color: string): void;
  fill(x: number, y: number, w: number, h: number, r: number, color: string, o?: number): void;      // left, top, width, height, corner
  outline(x: number, y: number, w: number, h: number, r: number, color: string, lw: number, p?: number): void;   // same measures, lw = line width, p = how much of it is drawn, clockwise from the top left
  line(points: [number, number][], p: number, lw: number, color: string, o?: number): void;          // p = how much of it is drawn
  pointer(points: [number, number][], p: number, lw: number, color: string, o?: number): void;       // like line, left out on a page
  tap(x: number, y: number, p: number, color: string): void;                                         // a finger or mouse press
  size(text: string, style: TypeStyle): [width: number, height: number, size: number, last: number];  // how `type` draws this text: its width, its height from the top of its first capital letters to the line on which its last row stands, the size of its letters, and how wide its last row is. 'brand.logo' is the logo, and `size` how high its sign is
  type(text: string, m: Partial<Pose> & { x: number; y: number }, style: TypeStyle): void;           // name of a text, never the text itself
  typed(text: string, p: number, x: number, y: number, w: number, style: TypeStyle): void;           // p = share of the letters, wraps at w. With an h in its style the letters get as large as they can in w x h
  /** The colour with which these words are marked in a photo, for `marker` in the style of a text that says the same. A light tint of accent2 if they are not. */
  dye(asset: string, words: string | string[]): string;
  /** How much of a spoken line, or of these words in it, has been said at second t: 0 to 1. For letters and markers that keep up with the voice. */
  spoken(line: string, t: number, words?: string): number;
  caption(t: number, x: number, y: number, style: TypeStyle): void;                                  // the words being spoken, three at a time
  logo(m: Pose, size: number, onDark?: boolean, sign?: boolean): void; bar(): void;                  // size: how high its sign is. sign: only that, without the name beside it
}

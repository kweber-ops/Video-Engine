// What the builder hands over to Astro. Everything is ready here: texts in one language, addresses of files, numbers for the layout.
import type { Format, Lang } from '../engine/types.ts';
import type { Edge } from './geometry.ts';
import type { Placing } from './page.ts';

/** A tall window (phone) or a wide one. A film that exists in one format only shows it in both. */
export type Win = 'tall' | 'wide';
export type For<T> = Record<Win, T>;
export interface Picture { src: string; set: string; w: number; h: number }                     // set: 'a.webp 720w, b.webp 1440w'
/** Where the film stands in the window: `at` of the picture at the share `to` of it. room: nothing of the film stands above this line of the picture.
    line: from here down the pinned scenes need the place where the headline of the hero stands. soft: sides at which something would end in a straight line. There the picture fades into its ground. */
export interface Frame { format: Format; place: Required<Placing>; room: number; line: number; soft: Edge[] }
export interface Step { label: string; to: string }
export interface Beat { id: string; at: number; stop: number; title: string; text?: string; still: For<Picture>; free: For<number>; widest: number; alone: boolean; over?: For<number> }    // stop: how far through the stage its picture is finished, there a link leads to. free: from this column of the picture on, the film needs the room beside the words. widest: the longest word of the headline, in em. alone: the film waits, and the words have the stage. over: only down to this line of the picture, because something stands there
/** A section on the ground of its scene. below, above: the ground on which it ends and begins, if its neighbour is as light or as dark. There the one melts into the other, so that no line shows between them. */
export interface Own { dark: boolean; ground: For<string>; above?: For<string>; below?: For<string> }
/** What all other sections have in common. air: how far away the others stand. note: a small line at the end. */
interface Plain { id: string; dark: boolean; air?: 'little' | 'much'; note?: string }
export interface Large { picture: For<Picture>; describe: string }
export interface Side extends Large { title: string; text?: string }

/** One stage. The hero and the pinned scenes after it share one if the film simply goes on. */
export interface Take extends Own {
  kind: 'take'; ids: string[]; describe?: string; note?: string; noteAt?: 'words' | 'edge'; frame: For<Frame>; screens: number; beats: Beat[];
  claim?: { name?: string; title: string; text?: string; actions: Step[]; first?: For<Picture>; last?: For<Picture>; free: For<number>; widest: number };
  /** Seconds of these scenes put one after the other: the hero plays from `first` to `hold`, scrolling moves from `hold` to `all`. wait: over this share of the way the film does not move yet. begin: a stage without a hero comes into the window with this second. */
  film: { scenes: string[]; first: number; hold: number; all: number; wait: number; begin: number } | null;
}
/** sign: where the sign to play lies on the picture, as shares of it. soft: sides at which the film does not go on in what the page draws beside it. */
export interface Video { file: string; poster: Picture; sign: [number, number]; soft: Edge[]; w: number; h: number; subtitles?: string }
export type Block = Take
  | Plain & Own & { kind: 'closeup'; title: string; text?: string; actions: Step[]; large: Large; left: boolean; widest: number }
  | Plain & Own & { kind: 'compare'; title?: string; before: Side; after: Side }
  | Plain & { kind: 'sentence'; title: string; text?: string; widest: number }
  | Plain & Own & { kind: 'film'; title: string; text?: string; describe: string; video: For<Video> }
  | Plain & { kind: 'text'; title: string; paragraphs: string[] }
  | Plain & { kind: 'questions'; title: string; items: { q: string; a: string; source?: string }[] }
  | Plain & Partial<Own> & { kind: 'call'; title: string; text?: string; actions: Step[]; large?: Large; widest: number }
  | Plain & { kind: 'part'; part: string; props: Record<string, unknown> };

export interface Paper { title: string; rows: { label: string; text: string; url?: string }[] }
export interface SiteData {
  lang: Lang; title: string; description: string; url?: string; icon: string; image?: string;
  css: string; preload: string[];                                                             // css: the variables and typefaces of the brand kit
  logo: { mark: string; onDark: string; words: [string, string] }; name: string; home: Step; step?: Step;    // step: the one that the page asks for
  nav: Step[]; legal: Step[]; blocks: Block[]; says: Says;
  papers: Paper[]; licences: { name: string; text: string }[];
}

/** The few words that the page itself says. */
export type Says = Record<'skip' | 'menu' | 'open' | 'play' | 'length' | 'subtitles' | 'licences' | 'papers' | 'back' | 'packages', string>;

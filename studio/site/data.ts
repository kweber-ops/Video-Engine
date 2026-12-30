// What the builder hands over to Astro. Everything is ready here: texts in one language, addresses of files, numbers for the layout.
import type { Format, Lang } from '../engine/types.ts';
import type { Placing } from './page.ts';

/** A tall window (phone) or a wide one. A film that exists in one format only shows it in both. */
export type Win = 'tall' | 'wide';
export type For<T> = Record<Win, T>;
export interface Picture { src: string; set: string; w: number; h: number }                     // set: 'a.webp 720w, b.webp 1440w'
/** Where the film stands in the window: `at` of the picture at the share `to` of it. room: nothing of the film stands above this line of the picture.
    line: from here down the pinned scenes need the place where the headline of the hero stands. */
export interface Frame { format: Format; place: Required<Placing>; room: number; line: number }
export interface Step { label: string; to: string }
export interface Beat { id: string; at: number; stop: number; title: string; text?: string; still: For<Picture>; free: For<number>; widest: number; alone: boolean }    // stop: how far through the stage its picture is finished, there a link leads to. free: from this column of the picture on, the film needs the room beside the words. widest: the longest word of the headline, in em. alone: the film waits, and the words have the middle of the stage

/** One stage. The hero and the pinned scenes after it share one if the film simply goes on. */
export interface Take {
  kind: 'take'; ids: string[]; dark: boolean; ground: For<string>; describe?: string; note?: string; frame: For<Frame>; screens: number; beats: Beat[];
  claim?: { title: string; text?: string; actions: Step[]; first?: For<Picture>; last?: For<Picture>; free: For<number>; widest: number };
  /** Seconds of these scenes put one after the other: the hero plays from `first` to `hold`, scrolling moves from `hold` to `all`. wait: over this share of the way the film does not move yet. */
  film: { scenes: string[]; first: number; hold: number; all: number; wait: number } | null;
}
export interface Video { file: string; poster: Picture; w: number; h: number; subtitles?: string }
export type Block = Take
  | { kind: 'film'; id: string; dark: boolean; title: string; text?: string; describe: string; video: For<Video> }
  | { kind: 'text'; id: string; dark: boolean; title: string; paragraphs: string[] }
  | { kind: 'questions'; id: string; dark: boolean; title: string; items: { q: string; a: string }[] }
  | { kind: 'call'; id: string; dark: boolean; title: string; text?: string; actions: Step[] }
  | { kind: 'part'; id: string; dark: boolean; part: string; props: Record<string, unknown> };

export interface Paper { title: string; rows: { label: string; text: string; url?: string }[] }
export interface SiteData {
  lang: Lang; title: string; description: string; url?: string; icon: string; image?: string;
  css: string; preload: string[];                                                             // css: the variables and typefaces of the brand kit
  logo: { mark: string; onDark: string; words: [string, string] }; name: string; home: Step;
  nav: Step[]; legal: Step[]; blocks: Block[]; says: Says;
  papers: Paper[]; licences: { name: string; text: string }[];
}

/** The few words that the page itself says. */
export type Says = Record<'skip' | 'menu' | 'play' | 'length' | 'subtitles' | 'licences' | 'papers' | 'back' | 'packages', string>;

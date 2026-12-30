// Where a film is shown, and which part of the picture the app or the browser covers there.
import raw from '../places.json' with { type: 'json' };
import type { Box } from '../engine/seen.ts';
import { SIZE, type Format } from '../engine/types.ts';

export interface Margins { top: number; right: number; bottom: number; left: number }          // pixels at 1080 x 1920 or 1920 x 1080
export interface PlaceSpec {                                                                   // not `Place`: types.ts uses that name for a position
  format: Format; safe: Margins; feed: boolean; maxSeconds: number | null; source: string; sourceType: 'official' | 'secondary' | 'own';
}
export const PLACES = raw as Record<string, PlaceSpec>;

/** Other free rectangles. In Reels, Stories, TikTok and YouTube ads the covered part is not a frame: the column of buttons takes only
 *  the lower right corner. `safe` alone is right but strict; a box is fine if it lies completely in `safe` or in one of these. */
const META: Margins[] = [{ top: 269, right: 65, bottom: 768, left: 65 }];                      // above y 1152
const TIKTOK: Margins[] = [{ top: 240, right: 120, bottom: 1080, left: 120 }];                 // above y 840
export const ALSO: Record<string, Margins[]> = {
  'instagram-reel': META, 'instagram-reel-ad': META, 'instagram-story': META, 'facebook-reel': META,
  tiktok: TIKTOK, 'tiktok-ad': TIKTOK,
  'phone-feeds': [{ top: 288, right: 210, bottom: 1080, left: 120 }],                          // above y 840 only LinkedIn's right side counts
  'youtube-ad': [{ top: 133, right: 162, bottom: 387, left: 496 }, { top: 38, right: 476, bottom: 387, left: 496 }],
};

/** The free rectangles of a place: left, top, right, bottom. What matters has to lie completely in one of them. A wide film also keeps the rule of the brand kit. */
export function free(id: string, brand: { x: number; y: number }): Box[] {
  const place = PLACES[id];
  if (!place) throw new Error(`Unknown place "${id}". Known: ${Object.keys(PLACES).join(', ')}`);
  const { w, h } = SIZE[place.format], x = place.format === 'wide' ? brand.x : 0, y = place.format === 'wide' ? brand.y : 0;
  return [place.safe, ...(ALSO[id] ?? [])].map((s): Box => [Math.max(s.left, x), Math.max(s.top, y), w - Math.max(s.right, x), h - Math.max(s.bottom, y)]);
}

export interface Miss { side: keyof Margins; px: number }

/** Over which sides, and by how many pixels, a box leaves the free part. Empty: it fits. */
export function outside(id: string, [l, t, r, b]: Box, brand: { x: number; y: number }): Miss[] {
  const misses = free(id, brand).map(([left, top, right, bottom]) => ([
    { side: 'top', px: top - t }, { side: 'right', px: r - right }, { side: 'bottom', px: b - bottom }, { side: 'left', px: left - l },
  ] satisfies Miss[]).filter(m => m.px > 0.5));
  const sum = (m: Miss[]) => m.reduce((a, x) => a + x.px, 0);
  return misses.reduce((a, m) => (sum(m) < sum(a) ? m : a));                                   // the rectangle that needs the smallest change
}

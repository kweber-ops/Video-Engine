// The numbers behind every movement. All of them depend only on what you pass in.
export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

/** How far `t` is on the way from `a` to `b`, 0 to 1. */
export const pr = (t: number, a: number, b: number): number => (b > a ? clamp((t - a) / (b - a)) : t >= a ? 1 : 0);

/** Starts fast, arrives softly. */
export const out = (p: number): number => 1 - (1 - clamp(p)) ** 4;

/** Starts and arrives softly. */
export const calm = (p: number): number => { const q = clamp(p); return q * q * (3 - 2 * q); };

/** A spring that is let go at second 0 and comes to rest at 1. `hz`: swings a second, `z`: 1 = no swinging at all. */
export function spring(s: number, hz = 2.2, z = 0.7): number {
  if (s <= 0) return 0;
  const w = TAU * hz;
  if (z >= 1) return 1 - Math.exp(-w * s) * (1 + w * s);
  const d = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(d * s) + (z * w / d) * Math.sin(d * s));
}

/** '#rrggbb' as red, green and blue from 0 to 255. */
export const rgb = (c: string): number[] => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

/** The same with a fourth number, how opaque it is, for a colour as the canvas writes it down: '#rrggbb' or 'rgba(…)'. */
export const rgba = (c: string): number[] => (c[0] === '#' ? [...rgb(c), 1] : c.match(/[\d.]+/g)!.map(Number));

/** How bright a colour looks: 0.05 for black, 1.05 for white. */
export const light = (c: number[]): number => c.reduce((n, v, i) => n + [0.2126, 0.7152, 0.0722][i]! * ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0.05);

/** How well one colour can be read on another, as it is measured for web pages: 1 = not at all, 4.5 = also small text, 21 = black on white. */
export const ratio = (a: number[], b: number[]): number => { const p = light(a), q = light(b); return p > q ? p / q : q / p; };

/** Looks random, but is the same for the same `i` in every run: 0 to 1. */
export const rnd = (i: number): number => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** An easing curve as in CSS, cubic-bezier(x1, y1, x2, y2). */
export function bezier(p: number, [x1, y1, x2, y2]: readonly [number, number, number, number]): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const point = (u: number, a: number, b: number) => 3 * u * (1 - u) ** 2 * a + 3 * u * u * (1 - u) * b + u ** 3;
  let lo = 0, hi = 1, u = p;
  for (let i = 0; i < 40; i++) { const x = point(u, x1, x2); if (Math.abs(x - p) < 1e-6) break; if (x < p) lo = u; else hi = u; u = (lo + hi) / 2; }
  return point(u, y1, y2);
}

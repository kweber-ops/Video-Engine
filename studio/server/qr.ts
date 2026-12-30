// The address as a picture for the camera of a phone, a QR code. Only small ones with the lightest correction: that is enough for an address on a screen, and so it needs no package.
/** Bytes of content and of correction for 21, 25, 29, 33 and 37 points. */
const SIZES = [[19, 7], [34, 10], [55, 15], [80, 20], [108, 26]] as const;
type Points = (boolean | undefined)[][];
const MASKS: ((x: number, y: number) => number)[] = [(x, y) => (x + y) % 2, (_, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

/** The points, row by row. true is dark. */
export function qr(text: string): boolean[][] {
  const bytes = [...Buffer.from(text)], size = SIZES.findIndex(([room]) => bytes.length <= room - 2); if (size < 0) throw new Error(`This address is too long for a picture: ${text}`);
  const [room, more] = SIZES[size]!, n = 21 + 4 * size, bin = (v: number, length = 8): string => v.toString(2).padStart(length, '0');
  const content = `0100${bin(bytes.length)}${bytes.map(b => bin(b)).join('')}0000`.match(/.{8}/g)!.map(b => parseInt(b, 2)); for (let pad = 0xec; content.length < room; pad ^= 0xec ^ 0x11) content.push(pad);
  const bits = [...content, ...correction(content, more)].map(b => bin(b)).join('');

  // What is always the same: three eyes, a small one, two dotted lines. The places for the number of the mask are kept free.
  const base: Points = Array.from({ length: n }, () => Array<undefined>(n).fill(undefined)), put = (x: number, y: number, on: boolean): void => { if (base[y] && x >= 0 && x < n) base[y][x] = on; };
  const eye = (cx: number, cy: number, r: number, light: number[]): void => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) put(cx + x, cy + y, !light.includes(Math.max(Math.abs(x), Math.abs(y)))); };
  for (let i = 0; i < n; i++) { put(i, 6, i % 2 === 0); put(6, i, i % 2 === 0); }
  eye(3, 3, 4, [2, 4]); eye(n - 4, 3, 4, [2, 4]); eye(3, n - 4, 4, [2, 4]); if (size) eye(n - 7, n - 7, 2, [1]);
  number(put, n, 0);

  // The content goes up and down in columns of two, from the right. Then the mask that gives the calmest picture is taken.
  const free: [x: number, y: number][] = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) { if (right === 6) right--; for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (base[y]![x] === undefined) free.push([x, y]); } }
  const all = MASKS.map((mask, m) => { const p = base.map(row => [...row]); free.forEach(([x, y], i) => { p[y]![x] = (bits[i] === '1') !== (mask(x, y) === 0); }); number((x, y, on) => { p[y]![x] = on; }, n, m); return p as boolean[][]; });
  return all.map(p => [unrest(p), p] as const).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** Bytes from which a camera can work out what it could not read (Reed-Solomon). */
function correction(content: number[], more: number): number[] {
  const exp: number[] = [], log: number[] = []; for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x = (x << 1) ^ (x > 127 ? 0x11d : 0); }
  const times = (a: number, b: number): number => (a && b ? exp[(log[a]! + log[b]!) % 255]! : 0);
  let by = [1]; for (let i = 0; i < more; i++) by = [...by, 0].map((v, j) => v ^ times(by[j - 1] ?? 0, exp[i]!));
  const rest = [...content, ...Array<number>(more).fill(0)]; for (let i = 0; i < content.length; i++) { const f = rest[i]!; by.forEach((v, j) => { rest[i + j]! ^= times(v, f); }); }
  return rest.slice(content.length);
}

/** Which mask and which correction, written down twice. */
function number(put: (x: number, y: number, on: boolean) => void, n: number, mask: number): void {
  let rest = 8 | mask; for (let i = 0; i < 10; i++) rest = (rest << 1) ^ (rest >> 9 ? 0x537 : 0);
  const bits = (((8 | mask) << 10) | rest) ^ 0x5412, on = (i: number): boolean => ((bits >> i) & 1) === 1;
  for (let i = 0; i < 15; i++) { put(8, i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, on(i)); put(i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, 8, on(i)); }
  put(8, n - 8, true);
}

/** Long lines, squares of one colour and everything that looks like an eye make it hard for a camera. */
function unrest(p: boolean[][]): number {
  const n = p.length, rows = [...p, ...p.map((_, x) => p.map(row => row[x]!))].map(r => r.map(Number).join('')); let sum = 0;
  for (const r of rows) { for (const run of r.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2; sum += 40 * ((r.match(/(?=10111010000)/g)?.length ?? 0) + (r.match(/(?=00001011101)/g)?.length ?? 0)); }
  for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (p[y]![x] === p[y - 1]![x] && p[y]![x] === p[y]![x - 1] && p[y]![x] === p[y - 1]![x - 1]) sum += 3;
  return sum + 10 * Math.floor(Math.abs(p.flat().filter(Boolean).length / (n * n) - 0.5) * 20);
}

/** For a terminal: two rows of points in one line of text, always black on white, because many terminals are dark. */
export function qrText(text: string): string {
  const points = qr(text), n = points.length, dark = (x: number, y: number): boolean => !!points[y]?.[x], EDGE = 3;
  return Array.from({ length: Math.ceil((n + 2 * EDGE) / 2) }, (_, i) => `\x1b[38;5;16;48;5;231m${Array.from({ length: n + 2 * EDGE }, (_, j) => ' ▀▄█'[+dark(j - EDGE, 2 * i - EDGE) + 2 * +dark(j - EDGE, 2 * i + 1 - EDGE)]).join('')}\x1b[0m`).join('\n');
}

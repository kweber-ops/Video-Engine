// The studio wears the dark colours and the fonts of the brand kit of the open film.
import type { BrandKit } from '../engine/types.ts';

const OWN = { ground: '#0a1020', panel: '#152237', raised: '#1f2e47', line: '#273449', text: '#f8fafc', quiet: '#94a3b8', accent: '#5c8dff', paper: '#f5f7fa', ink: '#101828' };
type Colors = typeof OWN;

const light = (hex: string): number => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well two colours can be told apart, 1 to 21. Text needs 4.5. */
export const contrast = (a: string, b: string): number => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** The dark colours of the kit, or our own ones if they are missing or cannot be read. */
function colorsOf({ colors: c }: Pick<BrandKit, 'colors'>): Colors {
  const kit = {
    ground: c['dark.background'], panel: c['dark.surface'], raised: c['dark.surfaceMuted'], line: c['dark.border'], text: c['dark.foreground'], quiet: c['dark.foregroundMuted'], accent: c['dark.primary'], paper: c.background, ink: c.foreground,
  };
  if (Object.values(kit).some(x => !/^#[0-9a-f]{6}$/i.test(x ?? ''))) return OWN;
  const k = kit as Colors, readable = [k.ground, k.panel].every(on => [k.text, k.quiet, k.accent].every(x => contrast(x, on) >= 4.5)) && contrast(k.quiet, k.raised) >= 4.5 && contrast(k.ink, k.paper) >= 7;
  return readable ? k : OWN;
}

let worn = '';
/** Sets the colours and fonts of the page. `urls` has the addresses of the font files. */
export async function wear(kit: BrandKit, urls: Record<string, string>): Promise<void> {
  const key = JSON.stringify([kit.colors, kit.fonts, urls]); if (key === worn) return;
  worn = key;
  const colors = colorsOf(kit), style = document.documentElement.style, { display, body } = kit.fonts;
  for (const [name, c] of Object.entries(colors)) style.setProperty(`--${name}`, c);
  style.setProperty('--on-accent', contrast(colors.accent, '#ffffff') > contrast(colors.accent, colors.ground) ? '#ffffff' : colors.ground);
  style.setProperty('--display', `"${display.family}"`); style.setProperty('--body', `"${body.family}"`);
  await Promise.all([display, body].flatMap(f => f.files.map(async ({ url, weight }) => {
    const face = await new FontFace(f.family, `url("${urls[`brand ${url}`]}")`, { weight }).load().catch(() => null);
    if (face) document.fonts.add(face);
  })));
}

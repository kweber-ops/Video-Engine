// Turns the project files into one film in one language: every cue becomes a second, every role a colour.
import { FilmError } from './error.ts';
import { clamp } from './math.ts';
import { COLOR_ROLES, type Asset, type BrandKit, type ColorRole, type Edit, type Film, type Lang, type Script, type TextRole, type Timed, type Timing } from './types.ts';
import { parseCue, wordIndex, wordsOf, wordsWithSigns } from './words.ts';

export interface FilmParts {
  film: string; script: Script; edit: Edit; timing: Timing | null; brand: BrandKit; assets: Asset[];
  /** Address of a file. 'asset': name below assets/, 'brand': path as it stands in the brand kit. */
  urlOf(kind: 'asset' | 'brand', file: string): string;
}

const BRAND_ROLES: Record<keyof BrandKit['texts'], TextRole> = { name: 'label', claim: 'headline', tagline: 'label', cta: 'cta', ctaDetail: 'label', url: 'label' };

/** Seconds a voice needs: each word, each of its letters, the pause after . ! ? : and after a comma, and between words. Measured on 40 recorded German and 8 English lines, which need about as long as this in the middle. */
const PACE: Record<string, [word: number, letter: number, stop: number, comma: number, gap: number]> = { de: [0.05, 0.05, 0.3, 0.15, 0.03], en: [0.1, 0.05, 0.3, 0.15, 0.02] };

/** Seconds a voice needs for this text, as long as nobody has recorded it. */
export function guessWords(text: string, speed = 1, lang: Lang = 'de'): { dur: number; words: [number, number][] } {
  const [word, letter, stop, comma, gap] = PACE[lang] ?? PACE.en!;
  let t = 0;
  const words = wordsOf(text).map((w): [number, number] => {
    const a = t, b = a + (word + letter * w.length) / speed;
    t = b + (/[.!?:]$/.test(w) ? stop : /,$/.test(w) ? comma : gap) / speed;
    return [+a.toFixed(3), +b.toFixed(3)];
  });
  return { dur: +(words.at(-1)?.[1] ?? 0).toFixed(3), words };
}

export function resolveFilm(parts: FilmParts, lang: Lang): Film {
  const { script, edit, timing, brand } = parts;
  const sceneOf = (id: string) => {
    const s = script.scenes.find(x => x.id === id.split('.')[0]);
    if (!s) throw new FilmError('scene-unknown', `"${id}" belongs to a scene that is not in script.json.`, id);
    return s;
  };

  const lines: Film['lines'] = script.lines.map(l => {
    const scene = sceneOf(l.scene), at = scene.from + (edit.starts.find(x => x.id === l.id)?.t ?? 0), text = l.text[lang] ?? '';
    const names = wordsWithSigns(text), rec = timing?.lines[l.id], known = rec && rec.words.length === names.length ? rec : null, t = known ?? guessWords(text, l.speed?.[lang], lang);
    return {
      id: l.id, scene: l.scene, text, at, dur: t.dur, ...(known ? {} : { guess: true as const }),
      words: names.map((w, i) => ({ text: w, a: at + t.words[i]![0], b: at + t.words[i]![1] })),
    };
  });

  const cues: Film['cues'] = {};
  for (const c of script.cues) {
    const target = parseCue(c.at[lang] ?? ''), line = target && lines.find(l => l.id === target.line);
    const i = line && target.word ? wordIndex(line.text, target.word, target.nth) : 0;
    if (!line || i < 0) throw new FilmError('cue-no-word', `The cue "${c.id}" waits for "${c.at[lang] ?? ''}", which nobody says in "${lang}".`, c.id);
    cues[c.id] = target.word ? line.words[i]!.a : line.at;
  }

  /** The film second in which a movement or a sound starts. It never starts before its scene. */
  const startOf = (id: string, x: Timed): number => {
    const scene = sceneOf(id);
    if (x.cue === undefined) return scene.from + (x.t ?? 0);
    if (!(x.cue in cues)) throw new FilmError('cue-unknown', `"${id}" waits for the cue "${x.cue}", which is not in script.json.`, id);
    return clamp(cues[x.cue]! + (x.off ?? 0), scene.from, scene.to);
  };

  const texts: Film['texts'] = {};
  for (const [k, text] of Object.entries({ ...brand.texts, ...brand.textsIn[lang] })) if (text) texts[`brand.${k}`] = { text, role: BRAND_ROLES[k as keyof BrandKit['texts']], fact: 'brand' };
  for (const t of script.texts) texts[t.id] = { text: t.text[lang] ?? '', role: t.role, fact: t.fact };

  const url = (f: string) => parts.urlOf('brand', f), font = (f: BrandKit['fonts']['display']) => ({ ...f, files: f.files.map(x => ({ ...x, url: url(x.url) })) });
  return {
    id: parts.film, title: script.title, lang, duration: script.duration, bpm: script.bpm, productBy: script.productBy,
    scenes: script.scenes.map(s => ({ id: s.id, name: s.name, from: s.from, to: s.to, still: s.from + s.still })),
    moves: Object.fromEntries(edit.moves.map(m => [m.id, { ...m, at: startOf(m.id, m), end: m.until === undefined ? script.duration + 1 : sceneOf(m.id).from + m.until }])),
    lines, texts, cues,
    effects: edit.effects.flatMap(e => {
      const at = startOf(e.id, e), one = { kind: e.kind, gain: e.gain ?? 1, pan: e.pan ?? 0, note: e.note ?? 0 };
      return Array.from({ length: e.count ?? 1 }, (_, i) => ({ id: e.count ? `${e.id}#${i + 1}` : e.id, at: at + i * (e.every ?? 0), ...one }));
    }),
    colors: Object.fromEntries(COLOR_ROLES.map(r => {
      const c = brand.colors[edit.colors[r]];
      if (!c) throw new FilmError('color-unknown', `The colour "${r}" is set to "${edit.colors[r]}", which is not in the brand kit.`, r);
      return [r, c];
    })) as Record<ColorRole, string>,
    volume: edit.volume, music: edit.music,
    holds: edit.holds.map(h => { const s = sceneOf(h.id); return { id: h.id, from: s.from + h.from, to: s.from + h.to }; }),
    brand: { ...brand, fonts: { display: font(brand.fonts.display), body: font(brand.fonts.body), logo: font(brand.fonts.logo) }, logo: { ...brand.logo, mark: url(brand.logo.mark), markOnDark: url(brand.logo.markOnDark) } },
    assets: Object.fromEntries(parts.assets.map(a => [a.id, { ...a, url: parts.urlOf('asset', a.file) }])),
  };
}

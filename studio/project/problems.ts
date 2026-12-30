// The rules a film has to keep before anything is drawn. Each problem says what is wrong, where, and what helps.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACES } from '../checks/places.ts';
import { PRESETS } from '../engine/presets.ts';
import { COLOR_ROLES, type Lang, type Problem, type Timed } from '../engine/types.ts';
import { parseCue, wordIndex, wordsOf } from '../engine/words.ts';
import { SAMPLE } from './new.ts';
import { brandFile, sampleIn } from './brand.ts';
import { toUrlPath } from './paths.ts';
import type { Project } from './read.ts';
import { filesOf, linePrint } from './print.ts';

const PRESET_NAMES: string[] = Object.keys(PRESETS);
const EFFECT_KINDS = ['hit', 'impact', 'whoosh', 'riser', 'pop', 'clack', 'shutter', 'type', 'tick', 'bell'];
const LAYERS = ['tick', 'kick', 'half', 'clap', 'hat', 'hat16', 'bass', 'drive', 'arp', 'pad', 'bell'];
const TEXT_ROLES = ['headline', 'label', 'ui', 'cta', 'note'];
const LONGEST = 180, LATE = 5;                                                       // seconds

const s = (n: number): string => `${+n.toFixed(2)} s`;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function problems(p: Project, opts: { lang?: Lang; voice?: boolean } = {}): Problem[] {
  const out: Problem[] = [], { script, edit } = p;
  const add = (code: string, where: string, text: string, level: Problem['level'] = 'stop') => out.push({ code, where, text, level });
  const twice = (list: { id: string }[], name: string) => {
    const seen = new Set<string>();
    for (const { id } of list) { if (seen.has(id)) add('id-twice', id, `${name} has "${id}" twice. Every id may appear once.`); seen.add(id); }
  };
  /** A number that is there has to lie between two others. */
  const range = (where: string, name: string, v: unknown, low: number, high: number, whole = false): boolean => {
    if (v === undefined || (num(v) && v >= low && v <= high && (!whole || Number.isInteger(v)))) return true;
    add('edit-value', where, `"${where}": ${name} is ${String(v)}. It has to be ${whole ? 'a whole number ' : ''}between ${low} and ${high}.`);
    return false;
  };
  const langs = opts.lang ? [opts.lang] : script.languages, facts = new Set(['none', ...p.facts.map(f => f.id)]);
  const scene = (id: string) => script.scenes.find(x => x.id === id), beat = 60 / script.bpm;

  // ---- the plan
  if (!script.languages.includes(script.lang)) add('plan-value', 'lang', `The main language "${script.lang}" is not in the list of languages.`);
  const double = script.languages.find((x, i) => script.languages.indexOf(x) < i);
  if (double !== undefined) add('plan-value', 'languages', `The list of languages has "${double}" twice.`);
  if (!num(script.bpm) || script.bpm < 40 || script.bpm > 240) add('plan-value', 'bpm', `The beat is ${script.bpm}. It has to be between 40 and 240 a minute.`);
  if (!num(script.duration) || script.duration <= 0) add('plan-value', 'duration', 'The film has no length.');
  else if (script.duration > LONGEST) add('plan-value', 'duration', `The film is ${s(script.duration)} long. The studio makes films of at most ${LONGEST} s.`);
  else if (!num(script.productBy) || script.productBy < 0 || script.productBy >= script.duration) add('plan-value', 'productBy', `The product has to be visible by second ${String(script.productBy)}, but the film lasts from 0 to ${s(script.duration)}.`);
  else if (script.productBy > LATE) add('product-late', 'productBy', `The product has to be visible only by second ${+script.productBy.toFixed(2)}. Many people decide within the first seconds whether they go on watching: show it earlier and set productBy to that second, or say to the person who approves the plan why it comes so late.`, 'warn');
  if (!script.scenes.length) add('plan-value', 'scenes', 'The plan has no scenes.');
  twice(script.scenes, 'scenes'); twice(script.lines, 'lines'); twice(script.texts, 'texts'); twice(script.cues, 'cues');
  script.scenes.forEach((x, i) => {
    const before = script.scenes[i - 1], from = before ? before.to : 0;
    if (!/^s\d\d$/.test(x.id)) add('plan-value', x.id, `"${x.id}" is no name for a scene. Scenes are called s01, s02 and so on.`);
    if (x.to <= x.from) add('scene-gap', x.id, `${x.id} ends at ${s(x.to)}, before it starts.`);
    if (Math.abs(x.from - from) > 1e-6) add('scene-gap', x.id, `${x.id} starts at ${s(x.from)}, but ${before ? `${before.id} ends at ${s(from)}` : 'the film starts at 0 s'}.`);
    const n = x.from / beat;
    if (Math.abs(n - Math.round(n)) > .002) add('scene-off-beat', x.id, `The change to ${x.id} is at ${s(x.from)}, between two beats. The nearest beat is at ${s(Math.round(n) * beat)}.`);
    if (!num(x.still) || x.still < 0 || x.still >= x.to - x.from) add('plan-value', x.id, `The still of ${x.id} is taken ${s(x.still)} after its start, but the scene lasts ${s(x.to - x.from)}.`);
    if (!p.scenes[x.id]) add('scene-no-file', x.id, `scenes/${x.id}.js does not exist yet.`, 'warn');
  });
  const last = script.scenes.at(-1);
  if (last && Math.abs(last.to - script.duration) > 1e-6) add('scene-gap', last.id, `The last scene ends at ${s(last.to)}, the film at ${s(script.duration)}.`);
  for (const f of ['tall', 'wide'] as const) {
    const id = p.brief.places[f], place = id !== undefined && Object.hasOwn(PLACES, id) ? PLACES[id] : undefined;
    if (id !== undefined && place?.format !== f) add('place-unknown', `place-${f}`, `brief.md names "${id}", which is no place for a ${f} film. Possible are ${Object.keys(PLACES).filter(x => PLACES[x]!.format === f).join(', ')}.`);
    else if (place?.maxSeconds && script.duration > place.maxSeconds) add('place-length', `place-${f}`, `The film is ${s(script.duration)} long, but ${id} shows at most ${s(place.maxSeconds)}. Make it shorter, or choose another place in brief.md.`, 'warn');
  }

  // ---- what is said and written
  p.facts.forEach((f, i) => { if (p.facts.findIndex(x => x.id === f.id) < i) add('fact-twice', f.id, `facts.md has the number ${f.id} twice. Every fact needs its own number, otherwise nobody knows which one a text means.`); });
  const fact = (id: string, f: string) => { if (!facts.has(f)) add('fact-unknown', id, f === SAMPLE ? `"${id}" still has the words of the sample. Write your own with op, the text together with its fact in the same call.` : `"${id}" names the fact ${f || '(empty)'}, which is not in facts.md. Add it there with its source, or write "none" if the text claims nothing.`); };
  for (const l of script.lines) {
    if (!scene(l.scene)) add('scene-unknown', l.id, `The line ${l.id} belongs to ${l.scene}, which is not in the plan.`);
    fact(l.id, l.fact);
    for (const lang of langs) {
      const text = l.text[lang], say = l.say?.[lang];
      if (!text) { add('lang-missing', l.id, `The line ${l.id} has no text in "${lang}".`); continue; }
      const speed: unknown = l.speed?.[lang];
      if (speed !== undefined && !(num(speed) && speed >= .5 && speed <= 2)) add('plan-value', l.id, `The line ${l.id} has the speed ${String(speed)} in "${lang}". It has to be between 0.5 and 2, and 1 is normal.`);
      if (say !== undefined && wordsOf(say).length !== wordsOf(text).length) {
        add('say-words', l.id, `The line ${l.id} has ${wordsOf(text).length} words, but its spelling for the voice has ${wordsOf(say).length}. Both need the same number, because each word has its second.`);
      }
    }
  }
  for (const t of script.texts) {
    if (!TEXT_ROLES.includes(t.role)) add('plan-value', t.id, `The text "${t.id}" has the role "${t.role}". Possible are ${TEXT_ROLES.join(', ')}.`);
    if (t.id.startsWith('brand.')) add('plan-value', t.id, `"${t.id}": names that start with "brand." belong to the brand kit.`);
    fact(t.id, t.fact);
    for (const lang of langs) if (!t.text[lang]) add('lang-missing', t.id, `The text "${t.id}" is missing in "${lang}".`);
  }
  for (const c of script.cues) for (const lang of langs) {
    const target = c.at[lang], cue = target ? parseCue(target) : null, line = cue && script.lines.find(l => l.id === cue.line);
    if (!target) add('cue-no-word', c.id, `The cue "${c.id}" has no word in "${lang}".`);
    else if (!cue || !line) add('cue-no-word', c.id, `The cue "${c.id}" points to "${target}" in "${lang}", but there is no such line.`);
    else if (cue.word && line.text[lang] && wordIndex(line.text[lang], cue.word, cue.nth) < 0) {
      add('cue-no-word', c.id, `The cue "${c.id}" waits for "${cue.word}${cue.nth > 1 ? `#${cue.nth}` : ''}" in line ${line.id} (${lang}), but the line is "${line.text[lang]}".`);
    }
  }

  // ---- the decisions
  twice(edit.moves, 'moves'); twice(edit.effects, 'effects'); twice(edit.starts, 'starts'); twice(edit.holds, 'holds');
  const cues = new Set(script.cues.map(c => c.id));
  const start = (id: string, x: Timed, what: string) => {
    const sc = scene(id.split('.')[0]!), length = sc ? sc.to - sc.from : 0;
    if (!sc) add('scene-unknown', id, `The ${what} "${id}" belongs to ${id.split('.')[0]}, which is not in the plan.`);
    if ((x.cue === undefined) === (x.t === undefined)) add('move-start', id, `The ${what} "${id}" needs either a cue or a second "t", and not both.`);
    else if (x.cue !== undefined && !cues.has(x.cue)) add('cue-unknown', id, `The ${what} "${id}" waits for the cue "${x.cue}", which is not in script.json.`);
    else if (range(id, 't', x.t, -60, LONGEST) && range(id, 'off', x.off, -60, 60) && sc && x.t !== undefined && (what === 'effect' ? x.t > length : x.t >= length)) {
      add('after-scene', id, `The ${what} "${id}" starts ${s(x.t)} after the start of ${sc.id}, but the scene lasts only ${s(length)}.`, 'warn');
    }
    return sc;
  };
  for (const m of edit.moves) {
    start(m.id, m, 'movement');
    if (range(m.id, 'until', m.until, -60, LONGEST) && m.until !== undefined && m.t !== undefined && m.until <= m.t) add('edit-value', m.id, `The movement "${m.id}" ends at ${s(m.until)}, before it starts at ${s(m.t)}.`);
    if (!PRESET_NAMES.includes(m.preset)) add('edit-value', m.id, `"${m.id}" has the preset "${m.preset}". Possible are ${PRESET_NAMES.join(', ')}.`);
    for (const f of ['tall', 'wide'] as const) {
      const bad = (['x', 'y', 's', 'r', 'o'] as const).find(k => !num(m[f]?.[k]));
      if (bad) add('edit-value', m.id, `"${m.id}" has no number for ${f}/${bad}.`);
      else for (const [k, low, high] of [['x', -20000, 20000], ['y', -20000, 20000], ['s', 0, 20], ['r', -3600, 3600], ['o', 0, 1]] as const) range(m.id, `${f}/${k}`, m[f][k], low, high);
    }
  }
  for (const e of edit.effects) {
    const sc = start(e.id, e, 'effect');
    if (sc && num(e.t) && e.t >= -60 && sc.from + e.t < 0) add('edit-value', e.id, `The sound "${e.id}" starts ${s(-sc.from - e.t)} before the film.`);
    range(e.id, 'gain', e.gain, 0, 4); range(e.id, 'pan', e.pan, -1, 1); range(e.id, 'note', e.note, -24, 24); range(e.id, 'every', e.every, .01, 60);
    if (range(e.id, 'count', e.count, 1, 200, true) && (e.count ?? 1) > 1 && e.every === undefined) add('edit-value', e.id, `The sound "${e.id}" comes ${e.count} times, but "every" is missing: the seconds between two of them.`);
    if (!EFFECT_KINDS.includes(e.kind)) add('edit-value', e.id, `"${e.id}" has the sound "${e.kind}". Possible are ${EFFECT_KINDS.join(', ')}.`);
  }
  for (const l of script.lines) if (!edit.starts.some(x => x.id === l.id)) add('line-no-start', l.id, `edit.json does not say when line ${l.id} starts. Add it to "starts".`);
  for (const x of edit.starts) if (!script.lines.some(l => l.id === x.id)) add('line-unknown', x.id, `"starts" names the line ${x.id}, which is not in script.json.`);
  for (const x of edit.starts) {
    const sc = scene(script.lines.find(l => l.id === x.id)?.scene ?? '');
    if (!num(x.t)) add('edit-value', x.id, `The start of line ${x.id} is no number.`);
    else if (sc && x.t < 0) add('edit-value', x.id, `Line ${x.id} starts ${s(-x.t)} before its scene ${sc.id}.`);
    else if (sc && x.t >= sc.to - sc.from) add('edit-value', x.id, `Line ${x.id} starts ${s(x.t)} after the start of ${sc.id}, which lasts ${s(sc.to - sc.from)}.`);
  }
  for (const r of COLOR_ROLES) if (!p.brand.colors[edit.colors[r]]) {
    add('color-unknown', r, `The colour "${r}" is set to "${edit.colors[r]}", which is not in the brand kit. Possible are ${Object.keys(p.brand.colors).join(', ')}.`);
  }
  for (const k of ['voice', 'music', 'effects'] as const) if (!num(edit.volume[k]) || edit.volume[k] < 0 || edit.volume[k] > 1.5) add('edit-value', `volume/${k}`, `The volume of ${k} has to be between 0 and 1.5.`);
  if (!edit.music.chords.length) add('edit-value', 'music', 'The music has no chords.');
  if (edit.music.chords.some(c => !c.length)) add('edit-value', 'music', 'The music has a chord without notes.');
  const note = edit.music.chords.flat().find(n => !num(n) || n < 12 || n > 108);
  if (note !== undefined) add('edit-value', 'music', `A note in the chords is ${String(note)}. It has to be between 12 and 108.`);
  for (const m of edit.music.sections) {
    if (!scene(m.id)) add('scene-unknown', m.id, `The music has a part for ${m.id}, which is not in the plan.`);
    const bad = m.layers.find(x => !LAYERS.includes(x));
    if (bad) add('edit-value', m.id, `The music of ${m.id} has the layer "${bad}". Possible are ${LAYERS.join(', ')}.`);
    if (!num(m.cut) || m.cut < 20 || m.cut > 20000) add('edit-value', m.id, `The music of ${m.id}: cut is ${String(m.cut)}. It has to be between 20 and 20000.`);
  }
  // A scene without an entry is silent, and nobody who only sees the film notices it.
  if (edit.music.sections.some(m => m.layers.length)) for (const sc of script.scenes) if (!edit.music.sections.some(m => m.id === sc.id)) add('scene-quiet', sc.id, `The music stops in ${sc.id} "${sc.name}", because music/sections has no entry for it. Add one with op, without layers if it has to be silent there.`, 'warn');
  for (const h of edit.holds) {
    const sc = scene(h.id.split('.')[0]!), length = sc ? sc.to - sc.from : 0;
    if (!sc) add('scene-unknown', h.id, `The reading time "${h.id}" belongs to a scene that is not in the plan.`);
    else if (range(h.id, 'from', h.from, 0, LONGEST) && range(h.id, 'to', h.to, 0, LONGEST)) {
      if (h.to <= h.from) add('edit-value', h.id, `The reading time "${h.id}" ends at ${s(h.to)}, but it starts at ${s(h.from)}.`);
      else if (h.to > length + 1e-6) add('edit-value', h.id, `The reading time "${h.id}" ends ${s(h.to)} after the start of ${sc.id}, but the scene lasts only ${s(length)}.`);
    }
  }
  for (const a of p.assets) {
    const missing = filesOf(a.file, a.frames).filter(f => !existsSync(join(p.dir, 'assets', f)));
    if (missing.length) add('asset-missing', a.id, `The picture "${a.id}" is missing: assets/${missing[0]}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''}.`);
  }

  const shown = new Set(Object.values(p.scenes).flatMap(f => [...readFileSync(f, 'utf8').matchAll(/['"`]brand\.(claim|tagline|cta|ctaDetail|url)['"`]/g)].map(m => m[1]! as 'cta' | 'url')));
  for (const lang of langs) for (const name of shown) if (name !== 'url' && lang !== p.brand.lang && p.brand.texts[name] && !p.brand.textsIn[lang]?.[name]) {
    add('brand-language', name, `The brand kit has "${name}" only in "${p.brand.lang}", so the film in "${lang}" shows "${p.brand.texts[name]}". Add the text to the brand kit under copyIn/${lang}, or use a text of your own.`, 'warn');
  }
  const old = new Map(langs.flatMap(lang => [...sampleIn(p.root, p.brand, lang)].filter(([name]) => shown.has(name as 'cta')).map(([name, at]) => [at, { ...p.brand.texts, ...p.brand.textsIn[lang] }[name as 'cta']] as const)));
  if (old.size) add('brand-sample', 'brand.json', `The film still shows the sample brand: ${[...old.values()].map(x => `"${x}"`).join(', ')}. Write your own into ${toUrlPath(p.root, brandFile(p.root, p.brand.id))}: ${[...old.keys()].join(', ')}.`, 'warn');

  // ---- what only the recorded voice can show
  if (opts.voice) for (const lang of langs) {
    const again = `npx studio voice ${p.film}${script.languages.length > 1 ? ` --lang ${lang}` : ''}`;
    let before: { id: string; end: number } | null = null;
    const said = new Map<string, number>();                                          // cue -> the film second in which its word is spoken
    const spoken = script.lines.flatMap(l => { const st = edit.starts.find(x => x.id === l.id), sc = scene(l.scene); return st && sc ? [{ l, sc, at: sc.from + st.t }] : []; }).sort((a, b) => a.at - b.at);
    for (const { l, sc, at } of spoken) {
      const rec = p.timing[lang]?.lines[l.id];
      if (!rec || !existsSync(join(p.dir, rec.file))) { add('line-missing', l.id, `Line ${l.id} is not recorded in "${lang}" yet. Record it with: ${again}`); continue; }
      if (rec.of !== linePrint(p, l.id, lang)) { add('line-changed', l.id, `Line ${l.id} has changed since it was recorded in "${lang}", record it again: ${again}`); continue; }
      const end = at + rec.dur;
      if (end > sc.to + 1e-6) add('line-too-long', l.id, `Line ${l.id} is ${s(end - sc.to)} too long for ${sc.id} (${lang}). Make the text shorter or start it earlier. The third way costs more: a longer scene moves everything after it, so the stills are drawn again, and the person approves the plan and the stills that look different once more.`);
      if (before && at < before.end - 1e-6) add('line-overlap', l.id, `Line ${before.id} still speaks until ${s(before.end)} when line ${l.id} starts at ${s(at)} (${lang}).`);
      before = { id: l.id, end };
      for (const c of script.cues) {
        const cue = parseCue(c.at[lang] ?? ''), i = cue?.word ? wordIndex(l.text[lang] ?? '', cue.word, cue.nth) : 0;
        if (cue?.line === l.id && i >= 0) said.set(c.id, at + (cue.word ? rec.words[i]?.[0] ?? 0 : 0));
      }
    }
    for (const m of edit.moves) {
      const sc = scene(m.id.split('.')[0]!), word = said.get(m.cue ?? '');
      if (!sc || word === undefined || m.until === undefined) continue;
      const from = Math.min(sc.to, Math.max(sc.from, word + (m.off ?? 0))), to = sc.from + m.until;
      if (to < from + .1) add('move-over', m.id, `"${m.name}" waits for the cue "${m.cue}" and starts at ${s(from)} (${lang}), but it ends at ${s(to)}, so nobody sees it. Set moves/${m.id}/until to a later second than ${(from - sc.from).toFixed(2)}.`);
    }
  }
  return out;
}

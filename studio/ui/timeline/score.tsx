// A score of the spoken words. They stand on one light strip in their real seconds, and from each word a thread goes down to every movement and sound that waits for it.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import type { Effect, EffectKind, Film, PresetName } from '../../engine/types.ts';
import { parseCue, wordIndex } from '../../engine/words.ts';
import type { Role } from '../../project/events.ts';
import { onTick } from '../clock.ts';
import { alike, presetOf, quoted } from '../ops.ts';
import { leftIn, leftOf } from '../lines.ts';
import { Mark } from '../parts.tsx';
import { ROLES } from '../roles.ts';
import { get, set, useStore } from '../store.ts';
import { useDrag } from './drag.ts';
import { squeeze, squeezeAll } from './squeeze.ts';
import { makeView, type View } from './view.ts';

// Rows in pixels, from top to bottom: ruler, scenes, words, threads with the movements, effects, sound, the bar of the whole film. Whatever can be hit is 24 high, even if it looks smaller.
const RULER = 18, SCENES = 24, STRIP = 32, KNEE = 12, LANE = 24, EFFECTS = 24, WAVE = 30, WHOLE = 24;
const WORDS_AT = RULER + SCENES, LANES_AT = WORDS_AT + STRIP + KNEE;
/** How many lanes the movements get, and whether the sound is drawn below them. */
export interface Rows { lanes: number; wave: boolean }
export const highOf = ({ lanes, wave }: Rows): number => LANES_AT + lanes * LANE + EFFECTS + (wave ? WAVE : 0) + WHOLE;
const NEAR = 76;                                                                    // from this zoom on single words can be read

const at = (a: number, n?: number): CSSProperties => ({ '--a': +a.toFixed(4), ...(n === undefined ? {} : { '--n': +n.toFixed(4) }) });
const second = (t: number): string => `${t.toFixed(2)} s`;

// ---- where everything stands

interface Chip { id: string; name: string; preset: PresetName; lane: number; from: number; at: number; dur: number; room: number }
/** In each scene the lanes are used one after the other, like steps. That gives every name the most room. */
function chipsOf(film: Film, lanes: number, order: Map<string, number>): Chip[] {
  return film.scenes.flatMap(s => {
    const list = Object.values(film.moves).filter(m => m.id.startsWith(`${s.id}.`)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return list.map((m, i): Chip => {
      const from = Math.max(s.from, m.at), room = Math.max(0.05, (list[i + lanes]?.at ?? s.to) - from);
      return { id: m.id, name: m.name, preset: m.preset, lane: i % lanes, from, at: m.at, dur: Math.min(presetOf(m.preset).dur, room), room };
    });
  });
}

interface Tone { id: string; cue: string | undefined; name: string; at: number; end: number; left: number; right: number }
/** The effects in the order in which they are heard. Between two of them the room to click belongs to the nearer one. */
function tonesOf(film: Film, effects: Effect[]): Tone[] {
  const first = new Map(film.effects.map(e => [e.id, e.at]));
  const list = effects.flatMap(({ id, kind, cue, every = 0, count = 1 }) => { const t = first.get(id) ?? first.get(`${id}#1`); return t === undefined ? [] : [{ id, cue, at: t, end: t + every * (count - 1), name: `${kind}${count > 1 ? `, ${count} times` : ''}` }]; }).sort((a, b) => a.at - b.at);
  return list.map((e, i) => ({ ...e, left: i ? Math.min(e.at, (list[i - 1]!.end + e.at) / 2) : -1, right: i < list.length - 1 ? Math.max(e.end, (e.end + list[i + 1]!.at) / 2) : film.duration + 1 }));
}

/** The second at which the word of a cue is spoken. */
function wordOf(film: Film, target: string): number | null {
  const cue = parseCue(target), line = cue && film.lines.find(l => l.id === cue.line); if (!line) return null;
  return cue.word ? line.words[wordIndex(line.text, cue.word, cue.nth)]?.a ?? null : line.words[0]?.a ?? line.at;
}

/** The way a movement arrives, as a shape that is 1 wide and 1 high. */
const ways = new Map<string, { fill: string; line: string }>();
function wayOf(preset: PresetName, ease: Film['brand']['ease']): { fill: string; line: string } {
  const key = `${preset} ${ease.join()}`; let w = ways.get(key);
  if (!w) { const { f, dur } = presetOf(preset), line = Array.from({ length: 33 }, (_, i) => `${i / 32} ${(1 - f(dur * i / 32, ease) / 1.16).toFixed(3)}`).join('L'); ways.set(key, w = { line: `M${line}`, fill: `M${line}V1H0z` }); }
  return w;
}

/** Sounds as musicians write louder and quieter: a riser opens towards its second, a hit closes, a whoosh does both. In seconds and pixels. */
function hairpin(kind: EffectKind, t: number, gain: number, y: number): string {
  const h = 3 + 6 * Math.min(1, gain), fade = (a: number, b: number) => `M${a} ${y - h}Q${a + (b - a) * 0.2} ${y} ${b} ${y}M${a} ${y + h}Q${a + (b - a) * 0.2} ${y} ${b} ${y}`;
  if (kind === 'riser') return `M${t} ${y - h}L${t - 1.4} ${y}L${t} ${y + h}`;
  if (kind === 'whoosh') return `M${t - 0.25} ${y}L${t} ${y - h}L${t + 0.25} ${y}L${t} ${y + h}z`;
  if (kind === 'bell') return `${fade(t, t + 1.6)}M${t} ${y - h}V${y + h}`;
  if (kind === 'hit' || kind === 'impact') return `${fade(t, t + (kind === 'hit' ? 0.5 : 0.9))}M${t} ${y - h}V${y + h}`;
  const short = kind === 'type' || kind === 'tick' ? h * 0.6 : h;
  return `M${t} ${y - short}V${y + short}`;
}

// ---- the score. While something is pulled it is worked out again at every step, but only the pieces that have changed are drawn again

export function Score({ edit, lanes, wave, onFit }: Rows & { edit: boolean; onFit(whole: number): void }) {
  const film = useStore(s => s.timed)!, script = useStore(s => s.script), effects = useStore(s => s.edit.effects), { moves } = get().edit, lang = useStore(s => s.lang), selected = useStore(s => s.selected), sound = useStore(s => s.effect), scene = useStore(s => s.scene), kinds = useStore(s => s.kinds);
  const room = useRef<HTMLDivElement>(null), tape = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), frame = useRef<HTMLElement>(null), view = useRef<View | null>(null), holding = useRef(false);
  const D = film.duration, EFFECTS_AT = LANES_AT + lanes * LANE, WAVE_AT = EFFECTS_AT + EFFECTS, H = WAVE_AT + (wave ? WAVE : 0), cuts = film.scenes.slice(1).map(s => s.from).join(' ');

  // While something is pulled nothing changes its lane, otherwise the names would jump about.
  const order = useRef(new Map<string, number>());
  if (!holding.current) order.current = new Map(Object.values(film.moves).map(m => [m.id, m.at]));
  const chips = useMemo(() => chipsOf(film, lanes, order.current), [film, lanes]), tones = useMemo(() => tonesOf(film, effects), [film, effects]);
  const words = useMemo(() => new Map(script.cues.map(c => [c.id, wordOf(film, c.at[lang] ?? '')])), [film, script.cues, lang]);

  /** From the word straight down to the thing. If it starts earlier or later than the word, the thread leans. */
  const thread = (cue: string | undefined, to: number, bottom: number) => { const w = cue === undefined ? null : words.get(cue) ?? null; return w === null ? '' : `M${+w.toFixed(3)} ${WORDS_AT + STRIP}L${+to.toFixed(3)} ${LANES_AT}V${bottom}`; };
  /** The start of a thread, on the light strip under its word. */
  const stem = (cue: string | undefined) => { const w = cue === undefined ? null : words.get(cue) ?? null; return w === null ? '' : `M${+w.toFixed(3)} ${WORDS_AT + STRIP - 5}V${WORDS_AT + STRIP}`; };
  const cueOf = new Map(moves.map(m => [m.id, m.cue])), ofChip = (c: Chip) => thread(cueOf.get(c.id), c.from, LANES_AT + c.lane * LANE + 2), ofTone = (e: Tone) => thread(e.cue, e.at, EFFECTS_AT + 5);
  const chip = chips.find(c => c.id === selected), tone = tones.find(e => e.id === sound), pins = (mine: boolean) => film.effects.map(e => ((e.id.split('#')[0] === sound) === mine ? hairpin(e.kind, e.at, e.gain, EFFECTS_AT + EFFECTS / 2) : '')).join('');

  // Each row has one Tab stop: where the keyboard was last, otherwise something of the scene that is shown.
  const [stops, setStops] = useState<Record<string, string>>({}), stopOf = (row: string, list: { id: string }[], here: string | undefined) => (list.some(x => x.id === stops[row]) ? stops[row] : here ?? list[0]?.id);
  const stop = { scenes: stopOf('scenes', film.scenes, scene), voice: stopOf('voice', film.lines, film.lines.find(l => l.scene === scene)?.id), motion: stopOf('motion', chips, chip?.id ?? chips.find(c => c.id.startsWith(`${scene}.`))?.id), effects: stopOf('effects', tones, tones.find(e => e.id.startsWith(`${scene}.`))?.id) };

  useEffect(() => {
    const parts = { room: room.current!, tape: tape.current!, head: head.current!, frame: frame.current! }, v = view.current = makeView(parts, D, onFit, z => { parts.room.dataset.far = z < NEAR ? 'yes' : 'no'; squeezeAll(parts.tape, z); });
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) set({ zoom: Math.max(1, v.zoom * Math.exp(-e.deltaY / 200)) }); else v.shift((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / v.zoom);
    };
    const fonts = () => squeezeAll(parts.tape);
    parts.room.addEventListener('wheel', wheel, { passive: false }); document.fonts.addEventListener('loadingdone', fonts);
    return () => { v.close(); parts.room.removeEventListener('wheel', wheel); document.fonts.removeEventListener('loadingdone', fonts); };
  }, [D, onFit]);

  // The word that is spoken right now is dark. That happens many times a second, so it goes past React.
  useEffect(() => {
    let old: Element | null | undefined, was = '';
    return onTick(t => {
      const line = get().timed?.lines.find(l => t >= l.at && t < l.at + l.dur), i = line ? line.words.findIndex(w => t >= w.a && t < w.b) : -1, is = i < 0 ? '' : `${line!.id} ${i}`;
      if (is === was && (!old || old.isConnected)) return;
      old?.removeAttribute('data-now'); was = is; old = is ? tape.current!.querySelectorAll(`[data-line="${line!.id}"] .word`)[i] : null; old?.setAttribute('data-now', '');
    });
  }, []);

  const drag = useDrag(view, holding, edit, (row, id) => setStops(s => (s[row] === id ? s : { ...s, [row]: id })));
  return (
    <section className="score" aria-label="Timeline" aria-description={edit ? 'The arrow keys go through a row. With Alt they move a thing in time.' : undefined} style={{ '--d': D }}>
      <Names lanes={lanes} wave={wave} high={H} />
      <div className="film-room" ref={room} style={{ height: H }} {...drag}>
        <div className="tape" ref={tape}>
          <Ground duration={D} beat={60 / film.bpm} cuts={cuts} high={H} />
          <Lines duration={D} high={H} paths={[['thread faint', tones.map(e => (e === tone ? '' : ofTone(e))).join('')], ['thread', chips.map(c => (c === chip ? '' : ofChip(c))).join('')], ['thread chosen', (chip ? ofChip(chip) : '') + (tone ? ofTone(tone) : '')], ['hairpins', pins(false)], ['hairpins chosen', tone ? pins(true) : '']]} />
          <div role="group" aria-label="Scenes">{film.scenes.map((s, i) => <SceneBox key={s.id} id={s.id} nth={i + 1} name={s.name} from={s.from} to={s.to} now={s.id === scene} stop={s.id === stop.scenes} />)}</div>
          <div className="strip" role="group" aria-label="Voice" style={{ top: WORDS_AT, height: STRIP }}>
            {film.scenes.slice(1).map(s => <Cut key={s.id} at={s.from} />)}
            {film.lines.map(l => <LineBox key={l.id} line={l} left={leftOf(film, l)} stop={l.id === stop.voice} />)}
          </div>
          <Lines duration={D} high={H} paths={[['stems', [...new Set([...moves, ...effects].map(x => x.cue))].map(stem).join('')], ['stems chosen', stem(chip ? cueOf.get(chip.id) : tone?.cue)]]} />
          <div role="group" aria-label="Motion">{film.scenes.map(s => <Chips key={s.id} list={chips.filter(c => sceneOf(c) === s.id)} ease={film.brand.ease} kinds={kinds} chosen={within(s.id, chip?.id)} stop={within(s.id, stop.motion)} />)}</div>
          <div role="group" aria-label="Effects">{film.scenes.map(s => <Tones key={s.id} list={tones.filter(e => sceneOf(e) === s.id)} top={EFFECTS_AT} chosen={within(s.id, sound)} stop={within(s.id, stop.effects)} />)}</div>
          {wave && <Wave top={WAVE_AT} duration={D} />}
        </div>
        <div className="playhead" ref={head}><i /></div>
      </div>
      <Whole duration={D} cuts={cuts} lines={film.lines.map(l => `M${l.at.toFixed(2)} 4H${(l.at + l.dur).toFixed(2)}`).join('')} frame={frame} view={view} />
    </section>
  );
}

/** What stands at the left of each row. */
const Names = memo(function Names({ lanes, wave, high }: Rows & { high: number }) {
  const rows: [string, Role | null, number, number][] = [['Beat', 'rhythm', 0, RULER], ['Scenes', 'scenes', RULER, SCENES - 2], ['Voice', 'voice', WORDS_AT, STRIP], ['Motion', 'motion', LANES_AT, LANE], ['Effects', 'sound', LANES_AT + lanes * LANE, EFFECTS]];
  if (wave) rows.push(['Sound', null, LANES_AT + lanes * LANE + EFFECTS, WAVE]);
  return <div className="rows" aria-hidden="true" style={{ height: high }}>{rows.map(([name, role, top, height]) => <p key={name} style={{ top, height }}>{role && <Mark role={role} />}{name}</p>)}</div>;
});

/** Lines over the whole length of the film: across in seconds, down in pixels. */
const Lines = memo(({ duration, high, paths }: { duration: number; high: number; paths: [string, string][] }) => (
  <svg className="lines" viewBox={`0 0 ${duration} ${high}`} preserveAspectRatio="none" height={high} aria-hidden="true">{paths.map(([name, d]) => <path key={name} className={name} d={d} />)}</svg>
), alike);

/** What never moves: seconds, beats, bars and cuts. */
const Ground = memo(function Ground({ duration, beat, cuts, high }: { duration: number; beat: number; cuts: string; high: number }) {
  const beats = Array.from({ length: Math.floor(duration / beat) + 1 }, (_, i) => `M${i * beat} ${i % 4 ? RULER - 4 : RULER - 8}V${RULER - 1}`), seconds = Array.from({ length: Math.ceil(duration) }, (_, i) => i);
  return <><Lines duration={duration} high={high} paths={[['beats', beats.join('')], ['cuts', cuts && cuts.split(' ').map(t => `M${t} ${WORDS_AT}V${high}`).join('')]]} />{seconds.map(s => <span key={s} className="tick" data-odd={s % 2 || undefined} style={at(s)}>{s} s</span>)}</>;
});
const Cut = memo(({ at: t }: { at: number }) => <i className="cut" style={at(t)} />);

/** `stop`: here the Tab key comes into the row. */
const SceneBox = memo(({ id, nth, name, from, to, now, stop }: { id: string; nth: number; name: string; from: number; to: number; now: boolean; stop: boolean }) => (
  <button type="button" className="scene" data-row="scenes" data-id={id} data-jump={from} aria-current={now || undefined} tabIndex={stop ? 0 : -1} style={{ ...at(from, to - from), top: RULER, height: SCENES }} title={`${name}, ${second(from)} to ${second(to)}`}><b>{nth}</b>{name}</button>
));

const LineBox = memo(function LineBox({ line: l, left, stop }: { line: Film['lines'][number]; left: number; stop: boolean }) {
  const box = useRef<HTMLButtonElement>(null), rooms = l.words.map((w, i) => +((l.words[i + 1]?.a ?? w.b + 0.12) - w.a).toFixed(3)), more = `${l.guess ? ', has to be recorded' : ''}${left < 0 ? `, ${leftIn(left, l.guess)}` : ''}`;
  useLayoutEffect(() => squeeze(box.current!), [l.text, rooms.join()]);
  return (
    <button ref={box} type="button" className="line" data-row="voice" data-id={l.id} data-line={l.id} data-guess={l.guess || undefined} data-long={left < 0 || undefined} tabIndex={stop ? 0 : -1} style={at(l.at, l.dur)} title={`${quoted(l.text)}, ${second(l.at)} to ${second(l.at + l.dur)}${more}`} aria-label={`Line ${quoted(l.text)} starts at ${second(l.at)}${more}`}>
      <span className="whole">{l.text}</span>
      {l.words.map((w, i) => <span key={i} className="word" data-room={rooms[i]} style={at(w.a - l.at)}>{w.text}</span>)}
    </button>
  );
}, alike);

const sceneOf = (x: { id: string }): string => x.id.split('.')[0]!, within = (scene: string, id: string | null | undefined): string => (id?.startsWith(`${scene}.`) ? id : '');
/** Scene by scene, because a change in one of them does not touch the others. */
const Chips = memo(({ list, ease, kinds, chosen, stop }: { list: Chip[]; ease: Film['brand']['ease']; kinds: Record<string, Role>; chosen: string; stop: string }) => list.map(c => <ChipBox key={c.id} {...c} way={wayOf(c.preset, ease)} role={kinds[c.id] ?? 'motion'} chosen={c.id === chosen} stop={c.id === stop} />), alike);
const ChipBox = memo(({ id, name, preset, lane, from, at: t, dur, room, way, role, chosen, stop }: Chip & { way: { fill: string; line: string }; role: Role; chosen: boolean; stop: boolean }) => (
  <button type="button" className="chip" data-row="motion" data-id={id} data-move={id} aria-pressed={chosen} tabIndex={stop ? 0 : -1} style={{ ...at(from, dur), '--room': +room.toFixed(4), '--mark': ROLES[role].color, top: LANES_AT + lane * LANE }} title={`${name}: ${preset}, starts at ${second(t)}`}>
    <i><svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path className="body" d={way.fill} /><path className="way" d={way.line} /></svg><span>{name}</span></i>
  </button>
));

const Tones = memo(({ list, top, chosen, stop }: { list: Tone[]; top: number; chosen: string; stop: string }) => list.map(({ cue: _, ...e }) => <ToneBox key={e.id} {...e} top={top} chosen={e.id === chosen} stop={e.id === stop} />), alike);
/** The sign itself is one of the hairpins, this is the place to hit it. */
const ToneBox = memo(({ id, name, at: t, end, left, right, top, chosen, stop }: Omit<Tone, 'cue'> & { top: number; chosen: boolean; stop: boolean }) => (
  <button type="button" className="tone" data-row="effects" data-id={id} data-effect={id} aria-pressed={chosen} tabIndex={stop ? 0 : -1} style={{ ...at(t, end - t), '--l': +left.toFixed(4), '--r': +right.toFixed(4), top }} title={`${name}, at ${second(t)}`} aria-label={`${name}, at ${second(t)}`} />
));

/** The voice in the accent colour over everything else that can be heard. */
const Wave = memo(function Wave({ top, duration }: { top: number; duration: number }) {
  const wave = useStore(s => s.wave), silent = useStore(s => s.silent);
  const path = (list: ArrayLike<number>) => Array.from(list, (v, i) => { if (v < 0.004) return ''; const x = ((i + 0.5) / wave!.rate).toFixed(3), h = Math.max(0.4, v * (WAVE / 2 - 1)); return `M${x} ${(WAVE / 2 - h).toFixed(1)}V${(WAVE / 2 + h).toFixed(1)}`; }).join('');
  const all = useMemo(() => (wave ? path(wave.all) : ''), [wave]), voice = useMemo(() => (wave ? path(wave.voice) : ''), [wave]);
  if (silent) return null;
  return <svg className="wave" style={{ top, '--rate': wave?.rate ?? 1 }} viewBox={`0 0 ${duration} ${WAVE}`} preserveAspectRatio="none" height={WAVE} aria-hidden="true"><path className="all" d={all} /><path className="voice" d={voice} /></svg>;
});

/** The whole film as a small bar. The window in it shows the part above and can be pulled. */
const Whole = memo(function Whole({ duration, cuts, lines, frame, view }: { duration: number; cuts: string; lines: string; frame: RefObject<HTMLElement | null>; view: RefObject<View | null> }) {
  const grab = useRef(0), place = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return (e.clientX - r.left) / r.width * duration; };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId); const t = place(e), r = frame.current!.getBoundingClientRect(), half = r.width / e.currentTarget.clientWidth * duration / 2, inside = e.clientX >= r.left && e.clientX <= r.right;
    grab.current = inside ? (e.clientX - r.left) / e.currentTarget.clientWidth * duration : half; view.current!.start(t - grab.current);
  };
  return (
    <div className="overview" aria-hidden="true" style={{ height: WHOLE }} onPointerDown={down} onPointerMove={e => { if (e.buttons) view.current!.start(place(e) - grab.current); }}>
      <svg viewBox={`0 0 ${duration} 8`} preserveAspectRatio="none"><path className="spoken" d={lines} /><path className="cuts" d={cuts && cuts.split(' ').map(t => `M${t} 0V8`).join('')} /></svg>
      <b ref={frame} />
    </div>
  );
});

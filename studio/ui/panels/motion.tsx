// How the chosen thing arrives, where it stands and what starts it. Without a choice it shows what the film is doing right now.
import { memo, useEffect, useRef } from 'react';
import { PRESETS } from '../../engine/presets.ts';
import type { Film, Place, PresetName } from '../../engine/types.ts';
import { onTick } from '../clock.ts';
import { lastStart, presetOf } from '../ops.ts';
import { Choice, Empty, Head, Slider, type Scale } from '../parts.tsx';
import { change, get, hold, release, set, useStore } from '../store.ts';
import { Waits } from './waits.tsx';

const RANGE = 1.3;                                                                  // the curve shows a little more than the movement itself

/** The curve of the way, and on it the moment that the stage shows. */
const Curve = memo(function Curve({ preset, at, ease }: { preset: PresetName; at: number; ease: Film['brand']['ease'] }) {
  const box = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null), { f, dur, label } = presetOf(preset);
  const y = (s: number) => 88 - f(s, ease) * 64;                                    // in hundredths of the height
  const path = Array.from({ length: 65 }, (_, i) => `${(i / 64 * 100).toFixed(2)} ${y(dur * RANGE * i / 64).toFixed(2)}`).join('L');
  useEffect(() => {
    let w = 0, h = 0; const size = new ResizeObserver(() => { w = box.current!.clientWidth; h = box.current!.clientHeight; put(); }); let now = 0;
    const put = () => {
      const s = Math.min(dur * RANGE, Math.max(0, now - at)), el = line.current!; el.style.transform = `translateX(${s / (dur * RANGE) * w}px)`;
      (el.firstElementChild as HTMLElement).style.transform = `translateY(${y(s) / 100 * h}px)`; el.toggleAttribute('data-off', now < at);
    };
    size.observe(box.current!); const off = onTick(t => { now = t; put(); });
    return () => { size.disconnect(); off(); };
  }, [preset, at, ease]);
  return (
    <div className="curve" ref={box} role="img" aria-label={`${label}, ${dur.toFixed(2)} s`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path className="goal" d="M0 24H100" /><path className="end" d={`M${100 / RANGE} 0V100`} /><path className="way" d={`M${path}`} /></svg>
      <p>{label}<span>{dur.toFixed(2)} s</span></p><i ref={line}><b /></i>
    </div>
  );
});

const SCALES: Record<keyof Place, { name: string; scale(w: number, h: number): Scale }> = {
  x: { name: 'X', scale: w => ({ min: -w / 4, max: w * 1.25, low: -20000, high: 20000, step: 1, digits: 0 }) }, y: { name: 'Y', scale: (_, h) => ({ min: -h / 4, max: h * 1.25, low: -20000, high: 20000, step: 1, digits: 0 }) },
  s: { name: 'Size', scale: () => ({ min: 0.1, max: 3, low: 0, high: 20, step: 0.01, digits: 2 }) }, r: { name: 'Angle', scale: () => ({ min: -180, max: 180, low: -3600, high: 3600, step: 0.5, digits: 1, unit: '°' }) },
  o: { name: 'Opacity', scale: () => ({ min: 0, max: 1, step: 0.01, digits: 2 }) },
};

export function Motion() {
  const id = useStore(s => s.selected ?? s.latest), m = useStore(s => s.edit.moves.find(x => x.id === id)), begins = useStore(s => s.film!.moves[id]?.at), ease = useStore(s => s.film!.brand.ease), scenes = useStore(s => s.script.scenes), format = useStore(s => s.format);
  if (!m || begins === undefined) return <section className="panel motion"><Head title="Motion" /><Empty><p>Nothing moves in this scene yet. Movements come from the assistant: write what should happen as a note.</p></Empty></section>;
  const at = `moves/${id}`, place = m[format], { W, H } = format === 'tall' ? { W: 1080, H: 1920 } : { W: 1920, H: 1080 }, scene = scenes.find(s => s.id === id.split('.')[0])!;
  const touch = () => { if (get().selected !== id) set({ selected: id, effect: null }); };                                    // what is being changed is also chosen
  return (
    <section className="panel motion" aria-label="Motion">
      <Head title="Motion" fact={<><b title={m.name}>{m.name}</b><span>at {begins.toFixed(2)} s</span></>} />
      <Curve preset={m.preset} at={begins} ease={ease} />
      <Choice label="How it arrives" value={Object.hasOwn(PRESETS, m.preset) ? m.preset : null} options={(Object.keys(PRESETS) as PresetName[]).map(p => [p, p, `${PRESETS[p].label}, ${PRESETS[p].dur.toFixed(2)} s`])} onChange={p => { touch(); change([{ do: 'set', at: `${at}/preset`, to: p }]); }} />
      {(Object.keys(SCALES) as (keyof Place)[]).map(k => <Slider key={k} label={SCALES[k].name} value={place[k]} scale={SCALES[k].scale(W, H)} onHold={to => { touch(); hold([{ do: 'set', at: `${at}/${format}/${k}`, to }]); }} onDone={release} />)}
      <Waits at={at} x={m} begins={begins} last={lastStart(m, scene)} touch={touch} />
    </section>
  );
}

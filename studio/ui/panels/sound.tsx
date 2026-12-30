// What can be heard besides the words: how loud the three parts are, which instruments play in which scene, and every single effect. The new mix comes by itself.
import { Fragment, memo, useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import type { Effect, EffectKind, MusicLayer, MusicSection } from '../../engine/types.ts';
import { clock, listenFrom, onTick, openSound, pause, seek, soundAt } from '../clock.ts';
import { many } from '../gate.ts';
import { EFFECTS, INSTRUMENTS, KINDS, LAYERS, notesOf, unheard } from '../music.ts';
import { alike, quoted } from '../ops.ts';
import { Button, Empty, Head, Icon, Slider, type Scale } from '../parts.tsx';
import { change, get, hold, isHeld, release, set, useStore } from '../store.ts';
import { startOf } from './layers.tsx';
import { Waits } from './waits.tsx';

const VOLUME: Scale = { min: 0, max: 1.5, step: 0.01, digits: 2 };
export function Sound() {
  const volume = useStore(s => s.edit.volume), mix = useStore(s => s.mix), silent = useStore(s => s.silent), mixing = useStore(s => s.mixing), next = useStore(s => s.next);
  return (
    <section className="panel" aria-label="Sound">
      <Head title="Sound" fact={mixing ? `${mix ? 'The new sound' : 'The sound'} is being mixed${next === null ? '' : ', then you hear it'}` : mix ? `${mix.lufs.toFixed(1)} LUFS, peak ${mix.peak.toFixed(1)} dB` : 'Cannot be mixed'} />
      {silent && <p className="trouble">{silent.text}{silent.fix && <span>{silent.fix}</span>}</p>}
      {(['voice', 'music', 'effects'] as const).map(part => <Slider key={part} label={part[0]!.toUpperCase() + part.slice(1)} value={volume[part]} scale={VOLUME} onHold={v => hold([{ do: 'set', at: `volume/${part}`, to: v }])} onDone={release} />)}
      <Music />
      <Effects />
    </section>
  );
}

// ---- the music

/** Which instrument plays in which scene, as wide as the scene is long and with the beats on which it is heard. A click brings it in or takes it out. */
function Music() {
  const scenes = useStore(s => s.script.scenes), bpm = useStore(s => s.script.bpm), duration = useStore(s => s.script.duration), sections = useStore(s => s.edit.music.sections), here = useStore(s => s.scene);
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLElement>(null), [told, tell] = useState<MusicLayer | null>(null), [stop, setStop] = useState('0 0'), part = sections.find(s => s.id === here), now = scenes.findIndex(s => s.id === here);

  // The same playhead as in the score. It stands over the scene of its second, so the gaps between the scenes do not count.
  useEffect(() => {
    let spots: { left: number; width: number }[] = [], t = 0;
    const put = () => { const i = Math.max(0, scenes.findLastIndex(s => t >= s.from)), s = scenes[i], at = spots[i]; if (s && at && head.current) head.current.style.transform = `translateX(${at.left + (t - s.from) / (s.to - s.from) * at.width}px)`; };
    const size = new ResizeObserver(() => { spots = [...box.current!.querySelectorAll<HTMLElement>('[data-scene]:not([data-layer])')].map(el => ({ left: el.offsetLeft, width: el.offsetWidth })); put(); });
    size.observe(box.current!); const off = onTick(x => { t = x; put(); });
    return () => { size.disconnect(); off(); };
  }, [scenes]);

  const spot = (e: SyntheticEvent) => (e.target as HTMLElement).closest<HTMLElement>('[data-spot]');
  const walk = (e: KeyboardEvent) => {
    const el = spot(e), way = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (!el || !way || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); e.stopPropagation(); const [row, column] = el.dataset.spot!.split(' ').map(Number); box.current!.querySelector<HTMLElement>(`[data-spot="${row! + way[0]!} ${column! + way[1]!}"]`)?.focus();
  };
  const click = (e: SyntheticEvent) => { const { scene, layer } = spot(e)?.dataset ?? {}; if (scene && layer) toggle(scene, layer as MusicLayer, sections); else if (scene) seek(scenes.find(s => s.id === scene)!.from); };
  return (
    <section className="part" aria-label="Music">
      <header><h3>Music</h3><p>{told ? `${INSTRUMENTS[told].name}: ${INSTRUMENTS[told].plays}` : `${bpm} beats a minute`}</p></header>
      <div ref={box} className="arrangement" role="group" aria-label="Instruments" aria-description="The arrow keys go through scenes and instruments." style={{ gridTemplateColumns: `72px ${scenes.map(s => `minmax(24px, ${s.to - s.from}fr)`).join(' ')}` }}
        onClick={click} onKeyDown={walk} onFocus={e => { const el = spot(e); if (el) { setStop(el.dataset.spot!); tell((el.dataset.layer as MusicLayer | undefined) ?? null); } }} onBlur={() => tell(null)}
        onPointerOver={e => tell(((e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer as MusicLayer | undefined) ?? null)} onPointerLeave={() => tell(null)}>
        <span />
        {scenes.map((s, i) => <button key={s.id} type="button" className="when" data-spot={`0 ${i}`} data-scene={s.id} aria-current={i === now || undefined} tabIndex={stop === `0 ${i}` ? 0 : -1} title={`Go to ${quoted(s.name)}`}><b>{i + 1}</b>{s.name}</button>)}
        {LAYERS.map((layer, row) => (
          <Fragment key={layer}>
            <span data-layer={layer}>{INSTRUMENTS[layer].name}</span>
            {scenes.map((s, i) => { const layers = sections.find(x => x.id === s.id)?.layers ?? [], on = layers.includes(layer); return <Cell key={s.id} spot={`${row + 1} ${i}`} layer={layer} scene={s.id} name={s.name} from={s.from} to={s.to} bpm={bpm} duration={duration} on={on} idle={on ? unheard(layer, layers) : ''} here={i === now} stop={stop === `${row + 1} ${i}`} />; })}
          </Fragment>
        ))}
        <i ref={head} />
      </div>
      {part?.layers.includes('pad')
        ? <Slider label="Pad filter" title="Lower is darker and softer, higher is brighter" value={part.cut} scale={{ min: 100, max: 12000, low: 20, high: 20000, step: 1, digits: 0, unit: ' Hz', log: true }} onHold={to => hold([{ do: 'set', at: `music/sections/${here}/cut`, to }])} onDone={release} />
        : <p className="hint">The filter of the pad is here in scenes where the pad plays.</p>}
    </section>
  );
}

/** A scene without music gets its part with the first instrument. */
function toggle(scene: string, layer: MusicLayer, sections: MusicSection[]): void {
  const part = sections.find(s => s.id === scene), layers = LAYERS.filter(l => (part?.layers.includes(l) ?? false) !== (l === layer)), all = get().script.scenes.map(s => s.id), next = all.slice(all.indexOf(scene) + 1).find(id => sections.some(s => s.id === id));
  change([part ? { do: 'set', at: `music/sections/${scene}/layers`, to: layers } : { do: 'add', at: 'music/sections', item: { id: scene, layers, cut: 1000 }, ...(next ? { before: next } : {}) }]);
}

const Cell = memo(function Cell({ spot, layer, scene, name, from, to, bpm, duration, on, idle, here, stop }: { spot: string; layer: MusicLayer; scene: string; name: string; from: number; to: number; bpm: number; duration: number; on: boolean; idle: string; here: boolean; stop: boolean }) {
  const says = `${INSTRUMENTS[layer].name} in ${quoted(name)}`, notes = on ? notesOf(layer, { from, to }, bpm, duration) : [], path = (long: boolean) => notes.filter(([, n]) => n > 0 === long).map(([a, n]) => `M${+(a - from).toFixed(3)} ${long ? `5H${+(a - from + n).toFixed(3)}` : '0V10'}`).join('');
  return (
    <button type="button" data-spot={spot} data-scene={scene} data-layer={layer} data-here={here || undefined} data-idle={!!idle || undefined} aria-pressed={on} aria-label={says} tabIndex={stop ? 0 : -1} title={idle ? `Not heard here: ${idle}` : `${says}: ${on ? 'on' : 'off'}`}>
      <span>{on && <svg viewBox={`0 0 ${to - from} 10`} preserveAspectRatio="none" aria-hidden="true"><path d={path(false)} /><path className="long" d={path(true)} /></svg>}</span>
    </button>
  );
}, alike);

// ---- the effects

/** In the order in which they are heard. While one is pulled, its row stays where it is. */
function Effects() {
  const effects = useStore(s => s.edit.effects), film = useStore(s => s.timed)!, script = useStore(s => s.script), chosen = useStore(s => s.effect), here = useStore(s => s.scene), box = useRef<HTMLElement>(null), order = useRef<string[]>([]);
  const rows = new Map(effects.flatMap((e): [string, { e: Effect; at: number }][] => { const at = soundAt(film, e.id); return at === undefined ? [] : [[e.id, { e, at }]]; }));
  if (!isHeld()) order.current = [...rows.values()].sort((a, b) => a.at - b.at).map(r => r.e.id);
  useEffect(() => { if (chosen) box.current?.querySelector('[data-open]')?.scrollIntoView({ block: 'nearest' }); }, [chosen]);
  return (
    <section ref={box} className="part" aria-label="Effects">
      <header><h3>Effects</h3><p>{rows.size ? many(rows.size, 'sound') : 'none yet'}</p><Button onClick={add}>Add one at this second</Button></header>
      {rows.size === 0 && <Empty><p>Stop the film where a sound should be heard, then add it here.</p></Empty>}
      {script.scenes.map(s => {
        const list = order.current.flatMap(id => (id.split('.')[0] === s.id && rows.get(id)) || []); if (!list.length) return null;
        return (
          <section key={s.id} className="by-scene" aria-current={s.id === here || undefined}><h3><button type="button" className="go" onClick={() => seek(s.from)}>{s.name}<small>{s.from.toFixed(2)} s</small></button></h3>
            <ul className="table effects">
              {list.map(({ e, at }) => (
                <li key={e.id} data-open={e.id === chosen || undefined}>
                  <button type="button" className="row" aria-expanded={e.id === chosen} onClick={() => { if (e.id === chosen) set({ effect: null }); else openSound(e.id); }}>
                    <time>{at.toFixed(2)} s</time><span>{e.kind}{(e.count ?? 1) > 1 && <small>{e.count} times</small>}</span>{e.cue !== undefined && <small lang={film.lang}>{startOf({ ...e, at }, film, script)}</small>}<Icon name="down" />
                  </button>
                  {e.id === chosen && <Tune e={e} at={at} last={+(s.to - s.from).toFixed(2)} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

/** A new sound at the second that is shown, in the order of the film. */
function add(): void {
  pause(); const { edit, film, script } = get(), scene = script.scenes.findLast(s => clock.t >= s.from)!, taken = new Set(edit.effects.map(e => e.id)), later = edit.effects.find(e => (soundAt(film!, e.id) ?? 0) > clock.t); let id = `${scene.id}.sound`;
  for (let i = 2; taken.has(id); i++) id = `${scene.id}.sound${i}`;
  change([{ do: 'add', at: 'effects', item: { id, kind: 'pop', t: +(clock.t - scene.from).toFixed(2) }, ...(later ? { before: later.id } : {}) }]); set({ effect: id, selected: null });
}

const SIDE: Scale = { min: -1, max: 1, step: 0.01, digits: 2 }, LOUD: Scale = { min: 0, max: 2, low: 0, high: 4, step: 0.01, digits: 2 }, TIMES: Scale = { min: 1, max: 48, low: 1, high: 200, step: 1, digits: 0 }, PAUSE: Scale = { min: 0.03, max: 1, low: 0.01, high: 60, step: 0.01, digits: 3, unit: ' s' };
/** Everything that can be set for one sound. */
function Tune({ e, at, last }: { e: Effect; at: number; last: number }) {
  const path = `effects/${e.id}`, times = e.count ?? 1, half = e.note ?? 0, name = `kind-${e.id}`, put = (field: string) => (to: number) => hold([{ do: 'set', at: `${path}/${field}`, to }]);
  /** More than one needs the pause between them, and one needs neither of the two numbers. */
  const often = (v: number) => { const n = Math.round(v); hold(n > 1 ? [{ do: 'set', at: `${path}/count`, to: n }, ...(e.every === undefined ? [{ do: 'set' as const, at: `${path}/every`, to: 0.125 }] : [])] : [{ do: 'set', at: `${path}/count`, to: null }, { do: 'set', at: `${path}/every`, to: null }]); };
  const remove = (button: HTMLElement) => { const row = button.closest('li')!, near = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector<HTMLElement>('.row'); set({ effect: null }); change([{ do: 'remove', at: path }]); near?.focus(); };
  return (
    <div className="how">
      <div className="pick"><label htmlFor={name}>Sound</label><select id={name} value={e.kind} onChange={x => change([{ do: 'set', at: `${path}/kind`, to: x.target.value as EffectKind }])}>{KINDS.map(k => <option key={k} value={k}>{k}: {EFFECTS[k]}</option>)}</select></div>
      <Waits at={path} x={e} begins={at} last={last} />
      <Slider label="Loudness" value={e.gain ?? 1} scale={LOUD} onHold={put('gain')} onDone={release} />
      <Slider label="Side" title="-1 is left, 1 is right" value={e.pan ?? 0} scale={SIDE} onHold={put('pan')} onDone={release} />
      <Slider label="Pitch" title="Half tones lower (minus) or higher" value={half} scale={{ min: -24, max: 24, step: 1, digits: Number.isInteger(half) ? 0 : 2 }} onHold={put('note')} onDone={release} />
      <Slider label="Times" title="How often it is heard" value={times} scale={TIMES} onHold={often} onDone={release} />
      {times > 1 && <Slider label="Pause" title="Seconds from one to the next" value={e.every ?? 0} scale={PAUSE} onHold={put('every')} onDone={release} />}
      <div className="buttons"><Button onClick={() => listenFrom(at)}>Listen from here</Button><Button className="quiet" onClick={x => remove(x.currentTarget)}>Remove this sound</Button></div>
    </div>
  );
}

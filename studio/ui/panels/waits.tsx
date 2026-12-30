// What a movement or a sound waits for, a word or a fixed second, and how much earlier or later it comes.
import { useId } from 'react';
import type { Timed } from '../../engine/types.ts';
import { anchorsOf, hang, wordOf } from '../lines.ts';
import { quoted } from '../ops.ts';
import { Slider } from '../parts.tsx';
import { change, hold, release, useStore } from '../store.ts';

/** `at`: 'moves/s01.mails' or 'effects/s01.hit'. `begins`: when it starts in the film. `last`: the latest second of its scene. `touch` runs before each change. */
export function Waits({ at, x, begins, last, touch }: { at: string; x: Timed; begins: number; last: number; touch?(): void }) {
  const script = useStore(s => s.script), lang = useStore(s => s.lang), id = useId(), scene = script.scenes.find(s => s.id === at.split('/')[1]!.split('.')[0])!;
  const anchors = anchorsOf(script, scene.id, lang, x.cue), now = x.cue === undefined ? 'second' : `cue ${x.cue}`, known = anchors.some(a => a.list.some(w => w.value === now)), fixed = x.cue === undefined, field = fixed ? 't' : 'off';
  return (
    <>
      <Slider label={fixed ? 'Start' : 'Offset'} title={fixed ? 'Seconds after the cut' : 'Seconds earlier (minus) or later than the word'} value={x[field] ?? 0} onHold={to => { touch?.(); hold([{ do: 'set', at: `${at}/${field}`, to }]); }} onDone={release}
        scale={fixed ? { min: 0, max: +(scene.to - scene.from).toFixed(2), low: Math.max(-60, -scene.from), high: last, step: 0.01, digits: 2, unit: ' s' } : { min: -1, max: 1, low: -60, high: 60, step: 0.01, digits: 2, unit: ' s' }} />
      <div className="pick"><label htmlFor={id}>Waits for</label>
        <select id={id} value={now} onChange={e => { touch?.(); change(hang(at, x, e.target.value, begins - scene.from, script, lang)); }}>
          <option value="second">a fixed second</option>
          {!known && !fixed && <option value={now}>{quoted(wordOf(script, x.cue, lang) || x.cue!)}</option>}
          {anchors.map(a => a.list.length > 0 && <optgroup key={a.line} label={a.line}>{a.list.map(w => <option key={w.value} value={w.value}>{quoted(w.name)}</option>)}</optgroup>)}
        </select>
      </div>
    </>
  );
}

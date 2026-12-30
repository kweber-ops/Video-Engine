// One picture of every scene, tall beside wide. A click shows a scene as large as the window allows.
import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import type { Format } from '../../engine/types.ts';
import { FORMAT, type Item } from '../gate.ts';
import { quoted } from '../ops.ts';
import { Button, Icon, IconButton } from '../parts.tsx';
import { useStore } from '../store.ts';
import { Reason, Written } from './sign.tsx';

const FORMATS: Format[] = ['tall', 'wide'];
interface Shot { format: Format; url: string; item: Item | undefined }

export function Stills() {
  const { stills, approvals } = useStore(s => s.state!), scenes = useStore(s => s.timed!.scenes), [open, setOpen] = useState(-1), [first, setFirst] = useState<Format>('tall');
  const rows = scenes.map(s => ({ ...s, shots: FORMATS.flatMap((format): Shot[] => { const item = `${s.id}.${format}`, url = stills[item]; return url ? [{ format, url, item: approvals.find(a => a.what === 'still' && a.item === item) }] : []; }) })).filter(r => r.shots.length);
  return (
    <>
      <ul className="stills" data-some={approvals.some(a => a.what === 'still' && a.state === 'ok') && approvals.some(a => a.what === 'still' && a.state !== 'ok') || undefined}>
        {rows.map((r, i) => (
          <li key={r.id}>
            <h4>{r.name}<small>{r.still.toFixed(2)} s</small></h4>
            <div data-formats={r.shots.map(x => x.format).join(' ')}>
              {r.shots.map(x => <button key={x.format} type="button" data-is={x.item?.state} data-format={x.format} aria-label={`${r.name}, ${x.format}${x.item?.state === 'ok' ? ', approved' : ''}: show it large`} onClick={() => { setOpen(i); setFirst(x.format); }}><img src={x.url} alt="" loading="lazy" />{x.item?.state === 'ok' && <Icon name="done" />}</button>)}
            </div>
            {r.shots.map(x => x.item?.state === 'stale' && <p key={x.format} className="hint">{FORMAT[x.format]}: {x.item.why}</p>)}
          </li>
        ))}
      </ul>
      {open >= 0 && rows[open] && <Large name={rows[open].name} id={rows[open].id} t={rows[open].still} first={first} shots={rows[open].shots} nth={open} of={rows.length} go={way => setOpen((open + way + rows.length) % rows.length)} onClose={() => setOpen(-1)} />}
    </>
  );
}

/** `first`: the picture that was touched. On a phone they stand below each other, and this one is on top. */
function Large({ name, id, t, first, shots, nth, of, go, onClose }: { name: string; id: string; t: number; first: Format; shots: Shot[]; nth: number; of: number; go(way: number): void; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null), from = useRef<Touch | null>(null), [no, setNo] = useState(false);
  useEffect(() => { box.current!.showModal(); }, []);
  useEffect(() => { setNo(false); box.current!.scrollTop = 0; }, [id]);
  const keys = (e: KeyboardEvent) => { const way = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; e.stopPropagation(); if (way && !(e.target as HTMLElement).closest('textarea')) { e.preventDefault(); go(way); } };
  /** A finger that goes to the side turns the page. */
  const swiped = (e: TouchEvent) => { const a = from.current, b = e.changedTouches[0]!, dx = b.clientX - (a?.clientX ?? b.clientX); if (a && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(b.clientY - a.clientY)) go(dx < 0 ? 1 : -1); from.current = null; };
  return (
    <dialog ref={box} className="large" aria-label={`The still of ${quoted(name)}`} onClose={onClose} onKeyDown={keys} onClick={e => { if (e.target === box.current) box.current.close(); }}>
      <header><h2>{name}</h2><p>{t.toFixed(2)} s</p><p className="nth">{nth + 1} of {of}</p><Button onClick={() => go(-1)}>Previous</Button><Button onClick={() => go(1)}>Next</Button><IconButton icon="close" label="Close" onClick={() => box.current!.close()} /></header>
      <div className="both"><div data-formats={shots.map(x => x.format).join(' ')} onTouchStart={e => { from.current = e.touches.length === 1 ? e.nativeEvent.touches[0]! : null; }} onTouchEnd={swiped}>{shots.map(x => <img key={x.url} src={x.url} alt={`${name}, ${x.format}`} data-format={x.format} data-first={x.format === first || undefined} />)}</div></div>
      <footer><Written about={new RegExp(`^${id}(\\.\\w+)?: `)} />{no ? <Reason key={id} about={() => ({ id, name: quoted(name) })} onClose={() => setNo(false)} /> : <Button className="not-yet" onClick={() => setNo(true)}>Something is wrong here</Button>}</footer>
    </dialog>
  );
}

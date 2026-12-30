// What needs a decision of the person: read it, look at it, listen to it, then say yes with the PIN or no with a reason.
import { useEffect, useRef, useState } from 'react';
import type { Format } from '../../engine/types.ts';
import type { StudioState } from '../../server/contract.ts';
import { pause } from '../clock.ts';
import { comes, FORMAT, languageName, many, nameOfAll, released, toApprove, tooEarly, underWay, type Item } from '../gate.ts';
import { placeName } from '../ops.ts';
import { Head, Icon } from '../parts.tsx';
import { get, openPanel, subscribe, useStore } from '../store.ts';
import { about, further } from './export.tsx';
import { Plan } from './plan.tsx';
import { Sign, TakeBack, Written, type About } from './sign.tsx';
import { Start } from './start.tsx';
import { Stills } from './stills.tsx';

/** `about`: what a "no" belongs to. `notes`: which notes of the person are about it. `later`: when its turn comes. */
interface Part { id: Exclude<Item['what'], 'fact'>; name: string; about: ReturnType<About>; notes: RegExp; later: string }
const PARTS: Part[] = [
  { id: 'plan', name: 'Plan and facts', about: { id: 'plan', name: 'the plan' }, notes: /^plan: /, later: '' },
  { id: 'still', name: 'Stills', about: { id: 'stills', name: 'the stills' }, notes: /^(stills|s\d\d(\.\w+)?): /, later: 'One picture of every scene. They are taken when the plan is approved and the voice is recorded.' },
  { id: 'film', name: 'Film', about: { id: 'film', name: 'the film' }, notes: /^(film|\w+\.(tall|wide))( at [\d.]+)?: /, later: 'The film is exported when the stills are approved.' },
  { id: 'page', name: 'Product page', about: { id: 'page', name: 'the product page' }, notes: /^page: /, later: 'If this film gets a product page, it is built when the film is approved.' },
];

/** What the person has just approved or taken back. */
interface Done { name: string; back?: Part['id'] }

/** What is done folds up, what is next stands open and ends with the PIN, what comes later says when. */
export function Approve() {
  const state = useStore(s => s.state!), ready = toApprove(state), [done, setDone] = useState<Done | null>(null), told = useRef<HTMLParagraphElement>(null), name = nameOfAll(state, ready), all = state.approvals.every(x => x.state === 'ok');
  useEffect(() => { if (done) { told.current!.focus({ preventScroll: true }); told.current!.scrollIntoView({ block: 'nearest' }); } }, [done]);
  return (
    <section className="panel approve" aria-label="Approve" data-told={ready.length > 0 || !!done || undefined}>
      <Head title="Approve" fact={all ? 'everything is approved' : !ready.length ? 'nothing waits for you now' : `${name} ${ready.length > 1 || name.startsWith('the plan and') ? 'wait' : 'waits'} for you`} />
      {done && <p className="approved" data-back={done.back || undefined} role="status" ref={told} tabIndex={-1}><Icon name={done.back ? 'undo' : 'done'} /><span>{done.back ? 'Not approved any more' : 'Approved'}: {done.name}.{done.back ? done.back === 'film' && ' Its file stays in the folder renders until you approve another one.' : all ? ' That was everything.' : !ready.length && ' Nothing else waits for you now.'}</span></p>}
      {PARTS.map(p => state.approvals.some(x => x.what === p.id) && <Group key={p.id} {...p} state={state} ready={ready[0]?.what === p.id ? ready : []} onDone={setDone} />)}
    </section>
  );
}

function Group({ id, name, about, notes, later, state, ready, onDone }: Part & { state: StudioState; ready: Item[]; onDone(what: Done): void }) {
  const items = state.approvals.filter(x => x.what === id), at = useRef<About>(() => about), [look, setLook] = useState(false), there = items.some(x => x.seen), turn = comes(state, id), now = ready.length > 0, stale = items.find(x => x.state === 'stale');
  const site = state.jobs.findLast(j => j.do === 'site')?.error?.code === 'page-old' ? 'build' : /npx studio site \S+ (build|check)/.exec(state.next.text)?.[1];      // the check may find out that the page has to be built again
  const View = () => (id === 'plan' ? <Plan /> : id === 'still' ? <Stills /> : id === 'film' ? <Films items={items} watch={look ? items : ready} turn={turn} onPlay={f => { at.current = f; }} /> : <Page item={items[0]!} />);
  if (items.every(x => x.state === 'ok') && !now) {
    return (
      <details className="group" onToggle={e => setLook(e.currentTarget.open)}>
        <summary><Icon name="done" /><h3>{name}</h3><small>{items.length > 2 ? `all ${items.length} approved` : items.length === 2 ? 'both approved' : 'approved'}</small><Icon name="down" /></summary>
        {look && <><p className="hint">{[...new Set(items.map(x => x.why))].join(' ')}</p>{View()}<TakeBack items={items} done={name => onDone({ name, back: id })} /></>}
      </details>
    );
  }
  return (
    <section className="group">
      {id === 'plan' ? stale && <p className="trouble">{stale.why}</p> : <header className="head"><h3>{name}</h3><p>{now && ready.length > 1 && `${ready.length} wait for you`}</p>{turn && (id === 'still' ? <Start job="stills">{there ? 'Take them again' : 'Take the stills'}</Start> : id === 'page' && site && !underWay(state, id) && <Start job="site" input={{ do: site }}>{site === 'check' ? 'Run its checks' : there ? 'Build it again' : 'Build it'}</Start>)}</header>}
      {there || id === 'plan' ? View() : <p className="hint">{turn ? items[0]!.why : later}</p>}
      <Written about={notes} />
      {now && id === 'plan' && <p className="hint">Your yes covers the times of the scenes, the beat, the length and the facts. Lines and texts may still change, you approve them with the film.</p>}
      {now && <Sign items={ready} about={() => at.current()} done={name => onDone({ name })} />}
    </section>
  );
}

/** The finished files with their own sound. A film that cannot be approved yet says why, and what helps. `watch`: these are shown, so that an approved one does not stand before the one that waits. */
function Films({ items, watch, turn, onPlay }: { items: Item[]; watch: Item[]; turn: boolean; onPlay(f: About): void }) {
  const state = useStore(s => s.state!), { places } = state.brief, several = state.script.languages.length > 1;
  return (
    <ul className="films">
      {items.map(x => {
        const [lang = '', format = 'tall'] = x.item.split('.') as [string, Format], d = state.drafts[x.item], c = state.checks[x.item], good = x.state === 'ok', why = good ? '' : tooEarly(state, x) || (x.state === 'stale' || !d ? x.why : ''), title = `${FORMAT[format]}${several ? `, ${languageName(lang)}` : ''}`, hints = why || good || !c ? 0 : c.checks.reduce((n, k) => n + (k.hints?.length ?? 0), 0);
        return (
          <li key={x.item}>
            <header><h4>{title}<small>{[places[format] && placeName(places[format]), d && about(d)].filter(Boolean).join(', ')}</small></h4>{why && turn && further(state, x.item)}</header>
            {watch.some(w => w.item === x.item) && d && <Watch key={d.video} video={d.video} sound={d.sound} poster={state.stills[`${state.script.scenes[0]?.id}.${format}`]} format={format} name={title} onPlay={t => onPlay(() => ({ id: `${x.item} at ${t().toFixed(2)}`, name: `the film, ${format}, at ${t().toFixed(2)} s` }))} />}
            {(why || good) && <p className="hint">{why || <>This film lies in <code>{released(state.film, x.item)}</code></>}</p>}
            {hints > 0 && <p className="hint">Its checks are green. Worth a look before you say yes: <button type="button" className="go" onClick={() => openPanel('checks', { format, lang })}>{many(hints, 'thing')} in the checks</button></p>}
          </li>
        );
      })}
    </ul>
  );
}

const NO_AAC = document.createElement('video').canPlayType('audio/mp4; codecs="mp4a.40.2"') === '';
/** The MP4 itself. The browser inside of VS Code shows its pictures but cannot read its sound: then the same sound plays beside it as WAV. */
function Watch({ video, sound, poster, format, name, onPlay }: { video: string; sound: string; poster?: string; format: Format; name: string; onPlay(t: () => number): void }) {
  const film = useRef<HTMLVideoElement>(null), [broken, setBroken] = useState(false);
  useEffect(() => {
    const v = film.current; if (!v) return;
    const a = NO_AAC ? new Audio(sound) : null, meet = () => { if (a && Math.abs(a.currentTime - v.currentTime) > 0.06) a.currentTime = v.currentTime; };
    const on: Record<string, () => void> = {
      play: () => { pause(); onPlay(() => v.currentTime); }, playing: () => { meet(); void a?.play().catch(() => {}); }, pause: () => a?.pause(), waiting: () => a?.pause(), seeking: meet, timeupdate: () => { if (!v.paused) meet(); }, volumechange: () => { if (a) { a.volume = v.volume; a.muted = v.muted; } },
    };
    for (const [k, f] of Object.entries(on)) v.addEventListener(k, f);
    const off = subscribe(() => { if (get().playing && !v.paused) v.pause(); });    // only one of the two plays
    return () => { off(); a?.pause(); for (const [k, f] of Object.entries(on)) v.removeEventListener(k, f); };
  }, [video, sound, broken]);
  if (broken) return <p className="hint">This browser cannot play the file. <a href={video} target="_blank" rel="noreferrer">Open it alone</a>, or open the studio in another browser.</p>;
  return <video ref={film} src={video} poster={poster} data-format={format} aria-label={`The film, ${name}`} controls playsInline preload="metadata" onError={() => setBroken(true)} />;
}

function Page({ item }: { item: Item }) {
  const state = useStore(s => s.state!), why = tooEarly(state, item) || (item.state === 'stale' ? item.why : '');
  return <><p className="hint">{item.state === 'ok' ? <>This page lies in <code>projects/{state.film}/site/dist</code></> : why || 'Look at it as wide as your screen, and small like on a phone.'}</p>{state.page && <p className="page-link"><a className="button" href={state.page.url} target="_blank" rel="noreferrer">Open the product page</a></p>}</>;
}

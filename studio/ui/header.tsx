// On top: which film, how far it has come, who is at work, and what is next.
import { useLayoutEffect, useRef, useState } from 'react';
import type { Step } from '../project/order.ts';
import { brokenFile, toApprove } from './gate.ts';
import { atWork, saysWho } from './panels/agents.tsx';
import { Button, Icon, IconButton, Mark, useNow } from './parts.tsx';
import { recent, ROLE_NAMES } from './roles.ts';
import { open, openPanel, set, stopJob, useStore, wordsOfJob, type Tab } from './store.ts';

const STEPS: { id: Step; name: string; tab: Tab }[] = [
  { id: 'plan', name: 'Plan', tab: 'approve' }, { id: 'voice', name: 'Voice', tab: 'voice' }, { id: 'stills', name: 'Stills', tab: 'approve' }, { id: 'film', name: 'Film', tab: 'export' }, { id: 'page', name: 'Page', tab: 'approve' },
];

export function Header({ phone }: { phone: boolean }) {
  const state = useStore(s => s.state!), scenes = useStore(s => s.script.scenes.length), duration = useStore(s => s.script.duration), step = STEPS.findIndex(s => s.id === state.next.step), now = useNow(), busy = new Set(state.events.filter(e => recent(e, now)).map(e => e.role)), job = state.jobs.findLast(j => j.state === 'running'), runs = job && wordsOfJob(job).runs;
  const count = /(\d+) of (\d+)/.exec(job?.line ?? '');
  return (
    <header className="top" data-job={job ? '' : undefined}>
      <div className="which" title={state.folder && `In the folder ${state.folder}`}>
        <select aria-label="Film" value={state.film} onChange={e => void open(e.target.value)}>{state.films.map(f => <option key={f.id} value={f.id}>{f.title}</option>)}</select>
        <p>{scenes} scenes, {duration} s{state.folder && `, in ${state.folder}`}</p>
      </div>
      {!phone && (
        <ol className="steps" aria-label="The way of the film">
          {STEPS.map((s, i) => { const is = step < 0 || i < step ? 'done' : i === step ? 'next' : 'open'; return <li key={s.id} data-is={is}><button type="button" title={{ done: `${s.name} is done`, next: `${s.name} is next`, open: `${s.name} comes later` }[is]} aria-current={is === 'next' ? 'step' : undefined} onClick={() => set({ tab: s.tab })}>{is === 'done' ? <Icon name="done" /> : <i />}{s.name}</button></li>; })}
        </ol>
      )}
      <div className="crew">
        <p className="marks" role="img" aria-label={busy.size ? `Changed in the last two minutes: ${[...busy].join(', ')}` : 'Nothing has changed in the last two minutes'}>{ROLE_NAMES.map(r => <span key={r} title={busy.has(r) ? `${r}: changed in the last two minutes` : r}><Mark role={r} lit={busy.has(r)} /></span>)}</p>
        {job ? <p className="job" role="status">{(count || !job.line) && <b>{runs}</b>}{job.line}</p> : !phone && <p className="who" data-busy={atWork(state.events, now).length > 0 || undefined}>{saysWho(state.events, now)}</p>}
        {job && !phone && <IconButton icon="stop" label={`Stop: ${runs!.toLowerCase()}`} onClick={() => void stopJob(job.id)} />}
      </div>
      {!phone && <Button className="export" onClick={() => set({ tab: 'export' })}>Export</Button>}
      {job && <i className="progress" style={{ '--p': count ? Number(count[1]) / Number(count[2]) : undefined }} data-open={!count || undefined} />}
    </header>
  );
}

/** Where a person goes for the next step, and how the button says it. The film is watched where it is approved, if it is ready. */
const GO: Record<Step, { name: string; tab: Tab }> = {
  plan: { name: 'Read the plan', tab: 'approve' }, voice: { name: 'Look at the voice', tab: 'voice' }, stills: { name: 'Look at the stills', tab: 'approve' }, film: { name: 'Look at the draft', tab: 'export' }, page: { name: 'Look at the page', tab: 'approve' }, done: { name: 'Look at the export', tab: 'export' },
};
/** What is meant for the assistant stands quieter in it. If there is no room for all of it, a button shows the rest. */
function Sentence({ text }: { text: string }) {
  const box = useRef<HTMLParagraphElement>(null), [cut, setCut] = useState(false), [all, setAll] = useState(false), parts = text.split(/(\(npx [^)]*\)|(?:(?<=this is for the assistant: )|Next: npx ).*$)/s), idle = text.includes('this is for the assistant: ');
  useLayoutEffect(() => { const el = box.current!, look = new ResizeObserver(() => setCut(el.scrollHeight > el.clientHeight + 1)); look.observe(el); return () => look.disconnect(); }, []);
  return <><p ref={box} data-all={all || undefined} data-idle={idle || undefined}>{parts.map((p, i) => (i % 2 ? <span key={i}>{p}</span> : p))}</p>{(cut || all) && <button type="button" className="go" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Less' : 'More'}</button>}</>;
}

/** The most important sentence for somebody who comes back. If the studio itself is at work, nobody has to do what the assistant would do next. Only a plan is nothing that the studio could write. */
export function Next({ phone }: { phone?: boolean }) {
  const { step, who, text } = useStore(s => s.state!.next), online = useStore(s => s.online), trouble = useStore(s => s.trouble), state = useStore(s => s.state!), file = brokenFile(state), ready = useStore(s => toApprove(s.state!).length > 0), tab = useStore(s => s.tab), job = state.jobs.findLast(j => j.state === 'running'), runs = job && who === 'assistant' && step !== 'plan' && wordsOfJob(job).runs;
  const go = step === 'film' && ready ? { name: 'Watch the film', tab: 'approve' as Tab } : GO[step], there = phone ? go.tab === 'voice' : go.tab === tab;
  if (!online) return <section className="next" data-bad role="status"><h2>Not connected</h2><p>The studio does not answer. Your changes wait here, and this page connects again by itself. If it takes longer, start the studio again: npx studio open</p></section>;
  if (file) return <section className="next" data-bad role="alert"><h2>A file is broken</h2><p>{file.text} <span>{file.fix}</span></p></section>;
  if (trouble) return <section className="next" data-bad role="alert"><h2>The files do not fit together</h2><p>{trouble} <span>The picture shows the last state that worked.</span></p></section>;
  return <section className="next" aria-label="Next step"><h2>Next</h2><Sentence key={text} text={runs ? `You have nothing to do right now. The studio is ${runs[0]!.toLowerCase()}${runs.slice(1)}.` : text} />{!there && <Button main={ready} onClick={() => openPanel(go.tab)}>{go.name}</Button>}</section>;
}

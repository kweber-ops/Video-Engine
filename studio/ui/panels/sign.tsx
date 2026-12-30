// The PIN. It is read out of its field once, goes out with one call and is kept nowhere: not in the state of the page, not in the memory of the browser.
import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import type { Refusal, StudioState } from '../../server/contract.ts';
import { nameOfAll, toApprove, type Item } from '../gate.ts';
import { keep, kept } from '../memory.ts';
import { noteOf, quoted } from '../ops.ts';
import { Button, Help } from '../parts.tsx';
import { get, post, take, useStore } from '../store.ts';

/** A plain field whose signs are hidden. In a real password field the browser would offer to keep the PIN. */
const Secret = ({ shown, ...rest }: InputHTMLAttributes<HTMLInputElement> & { shown?: boolean; ref?: Ref<HTMLInputElement> }) => <input className="field pin" data-shown={shown || undefined} type="text" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" {...rest} />;
const empty = (el: HTMLInputElement): string => { const v = el.value; el.value = ''; return v; };
export const Why = ({ id, refusal }: { id?: string; refusal: Refusal | null }) => refusal && <p className="trouble" role="alert" id={id}>{refusal.text}<Help fix={refusal.fix} /></p>;

/** One field and one button that says what it does. `run` gives back why it did not work, or null. `onBegin`: the first sign is typed. */
function Pin({ name, run, onBegin, children }: { name: string; run(pin: string): Promise<Refusal | null>; onBegin?(): void; children?: ReactNode }) {
  const field = useRef<HTMLInputElement>(null), began = useRef(false), id = useId(), phone = useStore(s => s.state!.phone), [letters, setLetters] = useState(false), [busy, setBusy] = useState(false), [refusal, setRefusal] = useState<Refusal | null>(null);
  const go = async () => {
    const el = field.current!; if (busy) return;
    if (!el.value.trim()) { setRefusal({ code: 'empty', text: 'Enter your PIN first.' }); el.focus(); return; }
    began.current = false; setBusy(true); const no = await run(empty(el)); setBusy(false); setRefusal(no); if (no) field.current?.focus();
  };
  return (
    <form className="sign" noValidate onSubmit={e => { e.preventDefault(); void go(); }}>
      <div>
        <label htmlFor={id}>PIN</label>
        <Secret ref={field} id={id} inputMode={phone && !letters ? 'numeric' : 'text'} aria-invalid={!!refusal} aria-describedby={`${id}why`} onInput={e => { if (!began.current || e.currentTarget.value.length < 2) { began.current = true; onBegin?.(); } if (refusal && refusal.code !== 'wait') setRefusal(null); }} />
        {phone && <Button aria-pressed={letters} onClick={() => { setLetters(!letters); field.current!.focus(); }}>Letters</Button>}
        <Button main type="submit" disabled={busy}>{name}</Button>
      </div>
      <Why id={`${id}why`} refusal={refusal} />
      {children}
    </form>
  );
}

/** Before the first approval: a PIN and a name for this computer. After that the same field asks for the PIN again, so a slip of the finger is noticed at once. */
function FirstPin({ onDone, children }: { onDone(): void; children?: ReactNode }) {
  const film = useStore(s => s.state!.film), phone = useStore(s => s.state!.phone), pin = useRef<HTMLInputElement>(null), name = useRef<HTMLInputElement>(null), id = useId(), [shown, setShown] = useState(false), [busy, setBusy] = useState(false), [refusal, setRefusal] = useState<Refusal | null>(null);
  if (phone) return <div className="sign"><p>Before you can approve something here, choose a PIN once in the studio on your computer. After that the same PIN works on this phone.</p>{children}</div>;
  const go = async () => {
    if (busy) return;
    if (!name.current!.value.trim()) { setRefusal({ code: 'no-name', text: 'Give this computer a name, for example "Büro-PC".', fix: 'It says later where something was approved.' }); name.current!.focus(); return; }
    setBusy(true); const a = await post('/api/key', { film, pin: empty(pin.current!), name: name.current!.value }); setBusy(false);
    if ('error' in a) { setRefusal(a.error); pin.current?.focus(); } else { take(a.ok.state); onDone(); }
  };
  return (
    <form className="sign first" noValidate onSubmit={e => { e.preventDefault(); void go(); }}>
      <p>Choose a PIN. It protects a key that stays on this computer. The key signs what you approve, so everybody who has the repository can check who said yes.</p>
      <label htmlFor={id}>New PIN<small>At least 6 digits or letters. Letters make it far stronger.</small></label>
      <Secret ref={pin} id={id} shown={shown} aria-describedby={`${id}why`} aria-invalid={!!refusal && refusal.code !== 'no-name'} onInput={() => setRefusal(null)} /><Button aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide it' : 'Show it'}</Button>
      <label htmlFor={`${id}name`}>Name of this computer<small>Stands beside what you approve</small></label>
      <input ref={name} id={`${id}name`} className="field" type="text" autoComplete="off" maxLength={80} placeholder="Büro-PC" aria-invalid={refusal?.code === 'no-name'} onInput={() => setRefusal(null)} />
      <Why id={`${id}why`} refusal={refusal} />
      <div><Button main type="submit" disabled={busy}>Use this PIN from now on</Button>{children}</div>
    </form>
  );
}

/** What is signed, as it stands here. With the plan somebody reads the brief, the words and the facts as well: they are not sent, but they must not change unseen. */
const reads = (s: StudioState): string => { const items = toApprove(s); return JSON.stringify([items.map(x => [x.what, x.item, x.seen]), items[0]?.what === 'plan' && [s.brief.body, s.script, s.facts]]); };

/** Approves everything of the present step in one call. What counts is what the person has looked at: the versions that were there when they began to type. */
export function Sign({ items, about, done }: { items: Item[]; about: About; done(name: string): void }) {
  const key = useStore(s => s.state!.key), name = nameOfAll(get().state!, items), looked = useRef(''), [first, setFirst] = useState(false), [no, setNo] = useState(false);
  const run = async (pin: string): Promise<Refusal | null> => {
    const state = get().state!, seen = looked.current; looked.current = '';
    if (seen && seen !== reads(state)) return { code: 'changed', text: 'Something has changed while you were typing. Nothing was approved.', fix: 'Look at it again, then approve it.' };
    const a = await post('/api/approve', { film: state.film, pin, items: toApprove(state).map(({ what, item, seen }) => ({ what: what as Exclude<Item['what'], 'fact'>, item, seen })) });
    if ('ok' in a) { take(a.ok.state); done(name); return null; }
    if (a.state) take(a.state);
    return a.error;
  };
  if (no) return <Reason about={about} onClose={() => setNo(false)} />;
  const later = <Button className="not-yet" onClick={() => setNo(true)}>Not yet</Button>;
  if (!key) return <FirstPin onDone={() => setFirst(true)}>{later}</FirstPin>;
  return <>{first && <p className="hint" role="status">Your PIN is set. Enter it once more to approve.</p>}<Pin key={get().state!.film} name={`Approve ${name}`} run={run} onBegin={() => { looked.current = reads(get().state!); }}>{later}</Pin></>;
}

/** What a "no" belongs to: 'plan', 's01', 'de.tall at 3.20', and how it is said to the person. */
export type About = () => { id: string; name: string };
/** A "no" with its reason. It is the first thing that the assistant reads. */
export function Reason({ about, onClose }: { about: About; onClose(): void }) {
  const film = useStore(s => s.state!.film), [{ id, name }] = useState(about), key = `no ${film} ${id.split(' ')[0]}`, [text, setText] = useState(() => kept<string>('session', key) ?? ''), [busy, setBusy] = useState(false), [refusal, setRefusal] = useState<Refusal | null>(null), field = useId();
  const write = (v: string) => { setText(v); setRefusal(null); keep('session', key, v || null); };
  const send = async () => {
    if (busy) return;
    setBusy(true); const a = await post('/api/note', { film, text, about: id }); setBusy(false);
    if ('error' in a) { setRefusal(a.error); return; }
    write(''); take(a.ok.state); onClose();                                          // what was written stands above the form from now on
  };
  return (
    <form className="sign reason" onSubmit={e => { e.preventDefault(); void send(); }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <label htmlFor={field}>What has to change in {name}?</label>
      <textarea id={field} className="field" rows={3} autoFocus value={text} onChange={e => write(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
      <Why refusal={refusal} />
      <div><Button main type="submit" disabled={busy || !text.trim()}>Tell the assistant</Button><Button className="not-yet" onClick={onClose}>Back</Button></div>
    </form>
  );
}

/** What the person has written about something and nobody has answered yet. */
export function Written({ about }: { about: RegExp }) {
  const notes = useStore(s => s.state!.notes), scenes = useStore(s => s.script.scenes);
  return notes.filter(n => about.test(n.text)).map(n => { const note = noteOf(n.text, scenes); return <p key={`${n.n} ${n.at}`} className="hint" role="status">You have written about {note.about}: {quoted(note.text)} The assistant reads it first and has not answered yet.</p>; });
}

/** Takes back what was approved. The plan takes its facts with it, but a film in renders stays where it is. */
export function TakeBack({ items, done }: { items: Item[]; done(name: string): void }) {
  const [open, setOpen] = useState(false), [item, setItem] = useState(''), id = useId(), one = items.find(x => x.item === item) ?? items[0]!, name = nameOfAll(get().state!, [one]);
  const run = async (pin: string): Promise<Refusal | null> => {
    const a = await post('/api/revoke', { film: get().state!.film, pin, what: one.what, item: one.item }); if ('error' in a) { if (a.state) take(a.state); return a.error; }
    take(a.ok.state); done(name); return null;
  };
  if (!open) return <Button className="not-yet" onClick={() => setOpen(true)}>Take {items.length > 1 ? 'one' : 'it'} back</Button>;
  return (
    <>
      {items.length > 1 && <div className="pick"><label htmlFor={id}>Take back</label><select id={id} value={one.item} onChange={e => setItem(e.target.value)}>{items.map(x => <option key={x.item} value={x.item}>{nameOfAll(get().state!, [x])}</option>)}</select></div>}
      <Pin name={items.length > 1 ? 'Take it back' : `Take back ${name}`} run={run}><Button className="not-yet" onClick={() => setOpen(false)}>Keep it</Button></Pin>
    </>
  );
}

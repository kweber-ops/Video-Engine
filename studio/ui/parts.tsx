// The pieces all panels are made of.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, type RefObject, type TextareaHTMLAttributes } from 'react';
import type { Role } from '../project/events.ts';
import { ROLES } from './roles.ts';
import { hush, letGo, useStore } from './store.ts';

const FILLED = { play: 'M4.500 2.800v10.400L13 8z', pause: 'M4 3h3v10H4zM9 3h3v10H9z', stop: 'M4 4h8v8H4z' };
const DRAWN = {
  sound: 'M2.500 6.200v3.600h2.400L8 12.500v-9L4.900 6.200zM10.400 5.800a3.200 3.200 0 0 1 0 4.400M12.300 4a5.700 5.700 0 0 1 0 8', mute: 'M2.500 6.200v3.600h2.400L8 12.500v-9L4.900 6.200zM10.600 6.200l3.400 3.600M14 6.200l-3.400 3.600',
  undo: 'M3 6.500h6.500a3.500 3.500 0 0 1 0 7H6M6 3.500l-3 3 3 3', redo: 'M13 6.500H6.500a3.500 3.500 0 0 0 0 7H10M10 3.500l3 3-3 3',
  free: 'M2.500 5V2.500H5M11 2.500h2.500V5M13.500 11v2.500H11M5 13.500H2.500V11M5.500 5.500h5v5h-5z', full: 'M9.500 2.500h4v4M6.500 13.500h-4v-4M13.500 2.500 9 7M2.500 13.500 7 9', small: 'M13 7H9V3M3 9h4v4M9 7l4.500-4.500M7 9l-4.500 4.500',
  close: 'M4 4l8 8M12 4l-8 8', done: 'M3 8.500l3.200 3.200L13 5', down: 'M4 6l4 4 4-4', open: 'M6.500 3.500H3V13h9.500V9.500M9.500 3H13v3.500M13 3 7.500 8.500', warn: 'M8 3v6M8 12.300v.1', ring: 'M8 4.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
};
export type IconName = keyof typeof FILLED | keyof typeof DRAWN;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">{name in FILLED ? <path className="filled" d={FILLED[name as 'play']} /> : <path d={DRAWN[name as 'undo']} />}</svg>
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;
/** `main`: the one thing to do next. */
export const Button = ({ main, className = '', ...rest }: ButtonProps & { main?: boolean }) => <button type="button" className={`button ${main ? 'main' : ''} ${className}`} {...rest} />;
/** `on`: for a switch, says whether it is on. */
export const IconButton = ({ icon, label, on, className = '', ...rest }: ButtonProps & { icon: IconName; label: string; on?: boolean }) => (
  <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} aria-pressed={on} {...rest}><Icon name={icon} /></button>
);

/** The colour mark of a role. */
export const Mark = ({ role, lit = true }: { role: Role; lit?: boolean }) => <i className="mark" data-lit={lit || undefined} style={{ background: ROLES[role].color }} />;

/** A headline with one useful fact beside it. */
export const Head = ({ title, fact, children }: { title: string; fact?: ReactNode; children?: ReactNode }) => (
  <header className="head"><h2>{title}</h2>{fact !== undefined && <p>{fact}</p>}{children}</header>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

const WAY: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
/** Arrow keys go from one entry to the next, as in every list where only one can be chosen. */
function walk(e: KeyboardEvent<HTMLElement>, role: string): void {
  const way = WAY[e.key], all = [...e.currentTarget.querySelectorAll<HTMLElement>(`[role=${role}]`)], i = all.indexOf(document.activeElement as HTMLElement);
  if (!way || i < 0) return;
  e.preventDefault(); const next = all[(i + way + all.length) % all.length]!; next.focus(); next.click();
}

/** A few words, one of them is chosen. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: [T, string, string?][]; onChange(v: T): void }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label} onKeyDown={e => walk(e, 'radio')}>
      {options.map(([v, name, title], i) => <button key={v} type="button" role="radio" aria-checked={v === value} title={title} tabIndex={v === value || (value === null && !i) ? 0 : -1} onClick={() => onChange(v)}>{name}</button>)}
    </div>
  );
}

export interface TabEntry<T> { id: T; name: string; fact?: ReactNode; hot?: boolean }
export function Tabs<T extends string>({ label, value, entries, onChange, rail }: { label: string; value: T; entries: TabEntry<T>[]; onChange(v: T): void; rail?: boolean }) {
  return (
    <div className={rail ? 'rail' : 'tabs'} role="tablist" aria-label={label} aria-orientation={rail ? 'vertical' : 'horizontal'} onKeyDown={e => walk(e, 'tab')}>
      {entries.map(t => (
        <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={t.id === value} aria-controls="work" tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}>
          {t.name}{t.fact !== undefined && <> <span data-hot={t.hot || undefined}>{t.fact}</span></>}
        </button>
      ))}
    </div>
  );
}

// ---- numbers

/** The slider goes from `min` to `max`. A number can be typed from `low` to `high`: that is what the rules of the studio allow. `log`: every step is the same part of the value, as the ear hears it. */
export interface Scale { min: number; max: number; low?: number; high?: number; step: number; digits: number; unit?: string; log?: boolean }
const shownAs = (v: number, { digits, unit = '' }: Pick<Scale, 'digits' | 'unit'>): string => `${v.toFixed(digits)}${unit}`;
/** Reads what a person types: "2,92 s" is 2.92. */
const read = (text: string): number | null => { const m = /-?\d+(?:[.,]\d+)?|-?[.,]\d+/.exec(text.replace(/[−–]/g, '-')); return m ? Number(m[0].replace(',', '.')) : null; };

/** A slider and the exact number. `onHold` runs while it moves, `onDone` once at the end. Escape brings back what was there before. */
export function Slider({ label, title, value, scale, onHold, onDone }: { label: string; title?: string; value: number; scale: Scale; onHold(v: number): void; onDone(): void }) {
  const range = useRef<HTMLInputElement>(null), timer = useRef(0), latest = useRef({ value, onHold, onDone }), [typed, setTyped] = useState<string | null>(null), dropped = useRef(false), id = useId(), { min, max, low = min, high = max, log } = scale;
  const part = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)), whole = (p: number) => min * (max / min) ** p;     // from 0 to 1 and back
  latest.current = { value, onHold, onDone };
  // React's onChange is what a browser calls "input". The end of the movement is the browser's own "change".
  useEffect(() => { const el = range.current!, end = () => latest.current.onDone(); el.addEventListener('change', end); return () => el.removeEventListener('change', end); }, []);
  const hold = (v: number) => latest.current.onHold(+Math.min(high, Math.max(low, v)).toFixed(log ? 0 : 3));
  /** Arrow keys: one step, with shift ten. Several in a row are one change. */
  const nudge = (e: KeyboardEvent, keys: Record<string, number>) => {
    const way = keys[e.key]; if (!way) return;
    const by = way * (e.shiftKey ? 10 : 1), { value: v } = latest.current;
    e.preventDefault(); setTyped(null); hold(log ? whole(part(v) + by / 100) : v + by * scale.step);
    clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current.onDone(), 400);
  };
  const commit = () => { const v = typed === null ? null : read(typed); setTyped(null); if (v !== null) { hold(v); latest.current.onDone(); } };
  return (
    <div className="slider" title={title}>
      <label htmlFor={id}>{label}</label>
      <input ref={range} id={id} type="range" min={log ? 0 : min} max={log ? 1 : max} step={log ? 0.002 : scale.step} value={log ? part(value) : value} aria-valuetext={shownAs(value, scale)} style={{ '--p': Math.min(1, Math.max(0, part(value))) }}
        onPointerDown={() => { dropped.current = false; }} onChange={e => { if (!dropped.current) hold(log ? whole(e.target.valueAsNumber) : e.target.valueAsNumber); }}
        onKeyDown={e => { if (e.key === 'Escape' && letGo()) { dropped.current = true; e.stopPropagation(); } else nudge(e, { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }); }} />
      <input className="number" type="text" inputMode="decimal" autoComplete="off" aria-label={`${label}, exact`} title={`From ${shownAs(low, scale)} to ${shownAs(high, scale)}`} value={typed ?? shownAs(value, scale)}
        onFocus={e => e.target.select()} onChange={e => setTyped(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') setTyped(null); else nudge(e, { ArrowUp: 1, ArrowDown: -1 }); }} />
    </div>
  );
}

// ---- words

/** Words that are changed where they stand. `onHold` runs with every letter, `onDone` once at the end: with Enter, or when somebody goes on to something else. Escape brings the old words back. */
export function Write({ label, value, lines, onHold, onDone, onDrop, ...rest }: { label: string; value: string; lines?: boolean; onHold(v: string): void; onDone(v: string): void; onDrop(): void } & Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'lang' | 'title' | 'onFocus' | 'className' | 'aria-invalid' | 'aria-describedby'>) {
  const [own, setOwn] = useState<string | null>(null), out = useRef(false), end = (e: KeyboardEvent<HTMLTextAreaElement>, drop: boolean) => { e.preventDefault(); e.stopPropagation(); out.current = drop; e.currentTarget.blur(); };
  return (
    <textarea rows={1} spellCheck={false} maxLength={400} aria-label={label} {...rest} className={`write ${rest.className ?? ''}`} value={own ?? value}
      onChange={e => { const v = lines ? e.target.value : e.target.value.replace(/\s*\n\s*/g, ' '); setOwn(v); onHold(v); }}
      onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === 'Escape') end(e, true); else if (e.key === 'Enter' && !(lines && e.shiftKey)) end(e, false); }}
      onBlur={() => { const v = own, drop = out.current; out.current = false; setOwn(null); if (v !== null) { if (drop) onDrop(); else onDone(v.replace(/[ \t]+$/gm, '').trim()); } }} />
  );
}

/** What a headline says while somebody writes below it: which keys there are. */
export const Hint = ({ of, children }: { of: ReactNode; children: ReactNode }) => <><span className="idle">{of}</span><span className="writing">{children}</span></>;

// ---- things that open

/** A small window at its button. The browser closes it with Escape or a click beside it. */
export function Popup({ label, className = '', button, children }: { label: string; className?: string; button: ReactNode; children(close: () => void): ReactNode }) {
  const id = useId(), box = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const b = box.current!, r = opener.current!.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = b;
    b.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`; b.style.top = `${r.bottom + h + 12 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  }, [open]);
  return (
    <>
      <button ref={opener} type="button" className={className} popoverTarget={id} aria-label={label} title={label} aria-expanded={open}>{button}</button>
      <div ref={box} id={id} popover="auto" className="popup" role="dialog" aria-label={label} onToggle={e => setOpen(e.newState === 'open')}>{open && children(() => box.current?.hidePopover())}</div>
    </>
  );
}

/** What helps after a refusal. A command alone is meant for the assistant. */
export const Help = ({ fix }: { fix: string | undefined }) => fix && <span>{/^npx /.test(fix) ? `The assistant can go on with: ${fix}` : fix}</span>;

/** What has happened, at the lower edge. */
export function Messages() {
  const list = useStore(s => s.messages);
  return (
    <div className="messages" role="status" aria-live="polite">
      {list.map(m => (
        <div key={m.id} className="message" data-bad={m.bad || undefined}>
          <p>{m.text}<Help fix={m.fix} /></p>
          {m.action && <Button onClick={() => { hush(m.id); m.action!.run(); }}>{m.action.name}</Button>}
          <IconButton icon="close" label="Close this message" onClick={() => hush(m.id)} />
        </div>
      ))}
    </div>
  );
}

// ---- small helpers

/** In a list that goes scene by scene, the scene of the picture comes to the top. Nobody who writes in it is pulled away. `known`: changes when the list gets longer. */
export function useFollow(box: RefObject<HTMLElement | null>, scene: string, known = 0): void {
  useEffect(() => { const el = box.current; if (el && !el.contains(document.activeElement)) el.querySelector('.by-scene[aria-current]')?.scrollIntoView({ block: 'start' }); }, [scene, known]);
}

/** The time of day, new every ten seconds. For "3 min ago" and for who is at work. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now), events = useStore(s => s.state?.events);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, [events]);
  return now;
}
declare module 'react' { interface CSSProperties { [name: `--${string}`]: string | number | undefined } }

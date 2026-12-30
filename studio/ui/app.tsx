// How the page is put together, in three sizes: a large window, the tab beside the code, the phone.
import { memo, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { clock, pause, seek, step, toggle } from './clock.ts';
import { plainly, toApprove } from './gate.ts';
import { Header, Next } from './header.tsx';
import { recorded } from './lines.ts';
import { Agents } from './panels/agents.tsx';
import { Approve } from './panels/approve.tsx';
import { Checks } from './panels/checks.tsx';
import { Colours } from './panels/colours.tsx';
import { Drafts, Export } from './panels/export.tsx';
import { Layers } from './panels/layers.tsx';
import { Log } from './panels/log.tsx';
import { Motion } from './panels/motion.tsx';
import { Note } from './panels/note.tsx';
import { SceneCode } from './panels/scene.tsx';
import { Sound } from './panels/sound.tsx';
import { Texts } from './panels/texts.tsx';
import { Voice } from './panels/voice.tsx';
import { Messages, Tabs, useNow, type TabEntry } from './parts.tsx';
import { recent } from './roles.ts';
import { Stage } from './stage.tsx';
import { get, redo, set, undo, useStore, type Tab } from './store.ts';
import { highOf, Score, type Rows } from './timeline/score.tsx';
import { PlayButton, Time, TimeBar, Transport } from './transport.tsx';

type Size = 'desk' | 'side' | 'phone';
const onResize = (f: () => void) => { addEventListener('resize', f); return () => removeEventListener('resize', f); };
const useSize = (): Size => useSyncExternalStore(onResize, () => (innerWidth >= 1280 ? 'desk' : innerWidth >= 700 ? 'side' : 'phone'));
const useHeight = (): number => useSyncExternalStore(onResize, () => innerHeight);
/** The score is about 250 px high and never takes more than a third of the window. In a very low one it leaves out the picture of the sound. */
const rowsFor = (height: number): Rows => ({ lanes: height < 780 ? 3 : height < 1000 ? 4 : 5, wave: height >= 708 });

const LogAndNote = () => <><Log /><Note /></>;
/** `memo`: the tabs above change more often than the panel below. */
const PANELS: Record<Tab, { name: string; view: ComponentType }> = {
  motion: { name: 'Motion', view: memo(Motion) }, layers: { name: 'Layers', view: memo(Layers) }, scene: { name: 'Scene', view: memo(SceneCode) }, texts: { name: 'Texts', view: memo(Texts) }, voice: { name: 'Voice', view: memo(Voice) }, sound: { name: 'Sound', view: memo(Sound) },
  colours: { name: 'Colours', view: memo(Colours) }, checks: { name: 'Checks', view: memo(Checks) }, approve: { name: 'Approve', view: memo(Approve) }, export: { name: 'Export', view: memo(Export) }, agents: { name: 'Agents', view: memo(Agents) }, log: { name: 'Log', view: memo(LogAndNote) },
};
const ALL = Object.keys(PANELS) as Tab[], WORK: Tab[] = ['scene', 'texts', 'voice', 'sound', 'checks', 'approve'];

/** Behind the name of a panel stands the one number that says whether to look there. */
function useFacts(): Partial<Record<Tab, { fact: ReactNode; hot?: boolean }>> {
  const state = useStore(s => s.state!), format = useStore(s => s.format), lang = useStore(s => s.lang), layers = useStore(s => s.edit.moves.filter(m => m.id.startsWith(`${s.scene}.`)).length), texts = useStore(s => s.script.texts.length), lines = useStore(s => s.script.lines.length), record = useStore(s => s.timed!.lines.filter(l => recorded(l, s.state!.timing[s.lang], s.state!.problems, s.lang) !== 'recorded').length), now = useNow();
  const bad = (state.checks[`${lang}.${format}`]?.checks.filter(c => c.state === 'bad').length ?? 0) + state.problems.filter(p => p.level === 'stop' && !p.code.startsWith('line-')).length;
  const drafts = Object.keys(state.drafts).length, busy = new Set(state.events.filter(e => recent(e, now)).map(e => e.role)).size, is = (n: number, hot = false) => (n ? { fact: n, hot } : {});
  return {
    layers: is(layers), texts: is(texts), voice: record ? { fact: `${record} new`, hot: true } : is(lines), checks: is(bad, true), approve: is(toApprove(state).length, true), export: is(drafts),
    agents: busy ? { fact: `${busy} changed` } : {}, log: state.notes.length ? { fact: `${state.notes.length} open` } : {},
  } as Partial<Record<Tab, { fact: ReactNode; hot?: boolean }>>;
}

/** The export has no tab of its own beside the others: the button in the header opens it, and then it stands there until another one is chosen. `low`: the agents have no room in the narrow column, so they stand below the code. */
function Work({ tabs: all, rail, low }: { tabs: Tab[]; rail?: boolean; low?: boolean }) {
  const chosen = useStore(s => s.tab), tabs = chosen === 'export' && !all.includes(chosen) ? [...all, chosen] : all, tab = tabs.includes(chosen) ? chosen : tabs[0]!, facts = useFacts(), { view: View } = PANELS[tab];
  const entries = tabs.map((id): TabEntry<Tab> => ({ id, name: PANELS[id].name, ...(rail || id === 'checks' || id === 'approve' ? facts[id] : {}) }));
  return <div className="work" data-rail={rail || undefined}><Tabs label="Panels" value={tab} entries={entries} rail={rail} onChange={t => set({ tab: t })} /><div className="sheet" id="work" role="tabpanel" aria-labelledby={`tab-${tab}`}><View /></div>{low && tab === 'scene' && <Agents />}</div>;
}

/** Keys that work everywhere, as long as nobody is typing and the focused control does not need them itself. */
function useKeys(edit: boolean): void {
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.closest('input:not([type=range]), textarea, select'), key = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
      if (edit && command && !typing && (key === 'z' || key === 'y')) { e.preventDefault(); (key === 'y' || e.shiftKey ? redo : undo)(); return; }
      if (typing || command || e.altKey) return;
      if (e.key === ' ') { if (el.closest('button, a')?.matches(':focus-visible')) return; e.preventDefault(); toggle(); return; }
      if (el.closest('input, [role=radiogroup], [role=tablist], [popover]')) return;
      const way = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (way) { e.preventDefault(); if (e.shiftKey) { pause(); seek(clock.t + way); } else step(way); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); seek(e.key === 'Home' ? 0 : Infinity); }
      else if (e.key === 'Escape') set(get().large ? { large: false } : { selected: null, effect: null });
    };
    addEventListener('keydown', keys); return () => removeEventListener('keydown', keys);
  }, [edit]);
}

/** Asks the store as little as it can: whatever makes it draw itself again also draws everything in it. */
export function App() {
  const there = useStore(s => !!s.film), refusal = useStore(s => s.refusal), trouble = useStore(s => s.trouble), phone = useStore(s => s.state?.phone), format = useStore(s => s.format), large = useStore(s => s.large), real = useSize(), size = phone ? 'phone' : real, height = useHeight(), rows = rowsFor(height), low = height < 900, [whole, setWhole] = useState(44), edit = size !== 'phone';
  useKeys(edit);
  if (!there) return refusal ? <main className="closed"><h1>{plainly(refusal)}</h1>{refusal.fix && <p>{refusal.fix}</p>}</main> : trouble ? <main className="closed"><h1>The files do not fit together</h1><p>{trouble}</p></main> : <main className="closed" aria-busy="true" />;
  const layout = size === 'desk' && format === 'tall' ? 'tall' : size === 'desk' ? 'wide' : size, columns = layout === 'tall', under = layout === 'side' && format === 'wide';
  return (
    <main className="app" data-layout={layout} data-format={format} data-large={large || undefined} style={{ '--score': `${highOf(rows)}px` }}>
      <Header key="header" phone={!edit} />
      {edit && <Next key="next" />}
      {columns && <div key="left" className="left"><Layers /><Log /><Note /></div>}
      {columns && <Work key="work" tabs={WORK} low={low} />}
      {columns && <div key="narrow" className="narrow"><Motion /><Colours />{!low && <Agents />}</div>}
      <Stage key="stage" edit={edit} />
      {under && <div key="under" className="under"><Layers /></div>}
      {edit ? <>{!columns && <Work tabs={under ? ALL.filter(t => t !== 'layers') : ALL} rail />}<Transport whole={whole} /><Score edit {...rows} onFit={setWhole} /></> : <Phone />}
      <Messages />
    </main>
  );
}

const Phone = () => <><div className="phone-transport"><PlayButton /><Time /><TimeBar /></div><Next phone /><Note /><div id="approve"><Approve /></div><div id="checks"><Checks /></div><Log replay={false} /><div id="export"><Drafts /></div></>;

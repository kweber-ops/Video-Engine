// From what a check or a rule names to the place where a person can change it. The files say 'moves/s03.answer', a person reads the name of the thing.
import { clock, openSound, seek, select, soundAt } from './clock.ts';
import { quoted } from './ops.ts';
import { get, openFile, openPanel, type Tab } from './store.ts';

export interface Lead { name: string; go(): void }
/** Splits a sentence at everything that leads somewhere: every second part is a path. */
export const PATHS = /((?:moves|effects|texts|lines|starts|scenes|volume|music)\/[\w-]+(?:\.[\w-]+)*(?:\/\w+)*|\b(?:brief\.md|facts\.md|page\.json|assets\/\w+\.json))/;

const short = (s: string): string => { const t = s.replace(/\s*\n\s*/g, ' '); return quoted(t.length > 32 ? `${t.slice(0, 30).trimEnd()}…` : t); };
/** Opens a panel and goes into one of its fields. */
const field = (tab: Tab, id: string): void => { openPanel(tab); requestAnimationFrame(() => document.getElementById(id)?.focus()); };

export function leadOf(path: string): Lead | null {
  const { script, edit, lang, timed } = get(), [list, id = '', part = ''] = path.split('/'), scene = script.scenes.find(s => s.id === (list === 'music' ? part : id).split('.')[0]);
  if (!timed) return null;
  if (list === 'moves') { const m = edit.moves.find(x => x.id === id); return m ? { name: m.name, go: () => { select(id); if (!document.querySelector('.narrow')) openPanel('motion'); } } : null; }
  if (list === 'effects') { const e = edit.effects.find(x => x.id === id), at = soundAt(timed, id); return e && at !== undefined ? { name: `the ${e.kind} at ${at.toFixed(2)} s`, go: () => openSound(id) } : null; }
  if (list === 'texts') { const t = script.texts.find(x => x.id === id); return t ? { name: `the text ${short(t.text[lang] ?? id)}`, go: () => field('texts', `text-${id}`) } : null; }
  if (list === 'lines' || list === 'starts') { const l = script.lines.find(x => x.id === id); return l ? { name: `the line ${short(l.text[lang] ?? id)}`, go: () => field('voice', `line-${id}`) } : null; }
  if (list === 'volume') return { name: `the volume of the ${id}`, go: () => openPanel('sound') };
  if (list === 'music') return { name: scene ? `the music in ${quoted(scene.name)}` : 'the music', go: () => { if (scene) seek(scene.from); openPanel('sound'); } };
  if (list === 'scenes' && scene) {
    if (id.endsWith('.js')) return { name: id, go: () => { if (clock.t < scene.from || clock.t >= scene.to) seek(scene.from + scene.still); openPanel('scene'); } };
    return part === 'from' || part === 'to' ? { name: `the ${part === 'to' ? 'end' : 'start'} of ${quoted(scene.name)}`, go: () => seek(scene[part]) } : { name: quoted(scene.name), go: () => seek(scene.from) };
  }
  return list === 'scenes' ? null : { name: path, go: () => void openFile(path) };
}

/** A rule names only the id of the thing, or the file of a scene with its line. */
export function leadOfId(where: string): Lead | null {
  const { script, edit } = get(), id = where.split(':')[0]!, in_ = (list: { id: string }[]) => list.some(x => x.id === id);
  const list = in_(edit.moves) ? 'moves' : in_(edit.effects) ? 'effects' : in_(script.lines) ? 'lines' : in_(script.texts) ? 'texts' : /^s\d\d(\.js)?$/.test(id) ? 'scenes' : '';
  return list ? leadOf(`${list}/${id}`) : id.startsWith('volume/') ? leadOf(id) : null;
}

/** Puts words where they can be pasted. The browser inside of VS Code may not allow the new way, then the old one helps. */
export async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the old way */ }
  const el = document.createElement('textarea'), was = document.activeElement as HTMLElement | null; el.value = text; el.style.cssText = 'position:fixed;opacity:0'; document.body.append(el); el.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { el.remove(); was?.focus(); }
}

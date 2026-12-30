// What a check has found, and how a person gets to read it.
import type { Seen } from '../engine/seen.ts';
import { sec } from './pace.ts';

export interface Item { at?: number; text: string; fix: string }
/** One thing that is wrong, at one second or from `at` to `to`. With the same key at the next moment it is still the same thing, and the largest `size` is the worst. */
export interface Finding { key: string; at?: number; to?: number; size?: number; text: string; fix: string }
/** What a check says. Without a state it is green if it has found nothing. */
export interface Result { state?: 'ok' | 'bad' | 'open'; found: string; items: Finding[]; hints?: Finding[] }

/** One check that looks at several things. */
export function join(...all: Result[]): Result {
  const items = all.flatMap(r => r.items), hints = all.flatMap(r => r.hints ?? []), state = all.find(r => r.state && !all.some(x => x !== r && x.items.length))?.state;
  return { ...(state ? { state } : {}), found: all.map(r => r.found).filter(Boolean).join(', '), items, ...(hints.length ? { hints } : {}) };
}

const REST = 0.25;                                                                  // seconds from the first picture in which something rests to the last one. It is still before the first and after the last, so that is about half a second

/** Without what rests there for a moment only: it is still on its way, and nobody sees it as a mistake. Only pictures that lie close together can tell that. Whoever looks at single moments gets everything. */
export function lasting(found: Finding[], seen: Seen[], least = REST): Finding[] {
  const keys = seen.map(s => new Set(found.filter(f => f.at === s.t).map(f => f.key))), close = (i: number, j: number) => !!seen[j] && Math.abs(seen[j]!.t - seen[i]!.t) < 0.15;
  return found.filter(f => {
    let a = seen.findIndex(s => s.t === f.at), b = a; while (close(a, a - 1) && keys[a - 1]!.has(f.key)) a--; while (close(b, b + 1) && keys[b + 1]!.has(f.key)) b++;
    return !close(a, a - 1) || !close(b, b + 1) || seen[b]!.t - seen[a]!.t > least;
  });
}

const MOST = 12;

/** What a person reads: in the order of the film, and one entry for something that lasts. It lasts as long as it is there again within `gap` seconds. */
export function gather(found: Finding[], gap = 0.15): Item[] {
  const list: Finding[] = [], open = new Map<string, Finding>();
  for (const f of [...found].sort((a, b) => (a.at ?? -1) - (b.at ?? -1))) {
    const last = open.get(f.key), to = f.to ?? f.at;
    if (last?.to !== undefined && f.at! - last.to < gap) {
      if ((f.size ?? 0) > (last.size ?? 0)) Object.assign(last, { size: f.size, text: f.text, fix: f.fix });
      last.to = Math.max(last.to, to!); continue;
    }
    const x = { ...f, ...(to === undefined ? {} : { to }) }; open.set(f.key, x); list.push(x);
  }
  const items = list.map(({ at, to, text, fix }): Item => (at === undefined ? { text: text[0]!.toUpperCase() + text.slice(1), fix } : { at, text: `${sec(at)}${to! - at > 0.05 ? ` to ${sec(to!)}` : ''} s: ${text}`, fix }));
  return items.length > MOST ? [...items.slice(0, MOST), { text: `and ${items.length - MOST} more`, fix: 'Repair these first, then run the checks again.' }] : items;
}

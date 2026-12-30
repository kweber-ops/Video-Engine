// Check 10: every text says which fact it comes from, or that it claims nothing. That goes for the words in a photo as well.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Seen } from '../engine/seen.ts';
import type { Asset, Film, PerLang } from '../engine/types.ts';
import { plainWord, wordsOf as split } from '../engine/words.ts';
import { brandFile, sampleIn } from '../project/brand.ts';
import { readJson } from '../project/json.ts';
import { SAMPLE } from '../project/new.ts';
import { StudioError, toUrlPath } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { numbersIn } from './numbers.ts';
import { count, quote } from './pace.ts';
import type { Finding, Result } from './finding.ts';

/** `op`: where the fact is changed. `numbers`: those that need a fact. */
interface Claim { where: string; text: string; fact: unknown; at?: number; op?: string; numbers?: string[] }

export function facts(p: Project, film: Film, seen: Seen[]): Result {
  const page = join(p.dir, 'page.json'), broken: Finding[] = [], shown = new Map<string, number | undefined>();
  for (const s of seen) for (const x of s.things) if (x.kind === 'picture' && !shown.has(x.id)) shown.set(x.id, s.t);
  // What the product itself shows is an example, so the film may say it as well. In every language, because the photo has only one.
  const examples = new Set(p.assets.filter(a => a.product && shown.has(a.id)).flatMap(a => (a.words ?? []).flatMap(w => pairs(w.text))));
  const numbers = (text: PerLang) => { const said = Object.values(text).flatMap(pairs).filter(x => examples.has(x)).flatMap(x => x.split(' ')); return numbersIn(text[film.lang] ?? '').filter(n => !said.includes(plainWord(split(n)[0]!))); };
  const all: Claim[] = [
    ...p.script.lines.map(l => ({ where: 'the line', text: l.text[film.lang] ?? l.id, fact: l.fact, at: film.lines.find(x => x.id === l.id)?.at, op: `lines/${l.id}/fact`, numbers: numbers(l.text) })),
    ...p.script.texts.map(t => {
      const there = seen.filter(s => s.texts.some(x => x.id === t.id)), claims = t.role !== 'ui' || there.some(s => s.texts.some(x => x.id === t.id && x.role === 'headline'));          // a text of the program that is set as large as a headline
      return { where: 'the text', text: t.text[film.lang] ?? t.id, fact: t.fact, at: there[0]?.t, op: `texts/${t.id}/fact`, numbers: claims ? numbers(t.text) : [] };
    }),
  ];
  if (existsSync(page)) try { const json = readJson(page); all.push(...onPage(json)); for (const id of picturesIn(json)) if (!shown.has(id)) shown.set(id, undefined); } catch (e) {
    if (!(e instanceof StudioError)) throw e;
    broken.push({ key: 'page', text: `the file ${e.message}.`, fix: 'Repair it, until then nobody can say which facts the product page names.' });
  }
  const brand = Object.entries(p.brand.texts).filter(([, text]) => text).map(([name]) => `brand.${name}`), known = new Set<unknown>(['none', ...p.facts.map(f => f.id), ...brand]);
  const items = all.flatMap(({ where, text, fact, at, op, numbers = [] }, i): Finding[] => {
    const about = { key: `${i}`, ...(at === undefined ? {} : { at }) }, kit = /^brand\./.test(`${fact}`);
    if (fact === 'none' && numbers.length) return [{
      ...about, text: `${where} ${quote(text)} holds ${numbers.length > 1 ? 'the numbers' : 'the number'} ${numbers.map(n => `"${n}"`).join(', ').replace(/, ([^,]*)$/, ' and $1')}, but says that it claims nothing.`,
      fix: `Write into facts.md where it comes from, also if it is only an example, and name that fact (${op} with op). Or say it without a number.`,
    }];
    if (fact === SAMPLE && op) return [{ ...about, text: `${where} ${quote(text)} still has the words of the sample.`, fix: `Write your own with op, the text and the fact it comes from in the same call: ${op.replace(/fact$/, `text/${film.lang}`)} and ${op}.` }];
    return known.has(fact) ? [] : [{
      ...about, text: `${where} ${quote(text)} ${fact ? `names the fact ${fact}, which is not in ${kit ? 'the brand kit' : 'facts.md'}` : 'names no fact'}.`,
      fix: `${kit ? `Possible are ${brand.join(', ')}` : fact ? `Add ${fact} to facts.md with its source` : 'Name the fact it comes from'}, or write "none" if the text claims nothing.`,
    }];
  });
  const photos = p.assets.filter(a => (!a.words || a.words.length) && shown.has(a.id)), of = (a: Asset): string[] => [a.fact ?? []].flat();
  for (const a of photos) {
    const at = shown.get(a.id), strange = of(a).filter(f => !known.has(f)), about = { key: `photo ${a.id}`, ...(at === undefined ? {} : { at }) };
    if (!a.words && !of(a).length) items.push({
      ...about, text: `the picture "${a.id}" was put in by hand and names no fact, so nobody knows what it says.`,
      fix: `Look at it. Words and numbers in it are claims: write "fact": "F1" beside it in assets/assets.json (several as a list). A picture that says nothing gets "none".`,
    });
    else if (!of(a).length) items.push({
      ...about, text: `the photo "${a.id}" shows words and names no fact: ${wordsOf(a)}.`,
      fix: `The film says these words as well. Write "fact": "F1" beside this photo in assets/shots.json (several as a list, "none" if they claim nothing), then: npx studio shoot ${p.film} ${a.id}. What no fact covers does not belong into the picture: "hide": ["<selector>"] leaves it out, "select" photographs a smaller part.`,
    });
    else if (strange.includes(SAMPLE)) items.push({ ...about, text: `the photo "${a.id}" still shows the sample program.`, fix: `Change it in assets/shots.json so that it shows the same step of the real product, name there the fact its words come from, then: npx studio shoot ${p.film} ${a.id}` });
    else if (strange.length) items.push({ ...about, text: `the ${a.words ? 'photo' : 'picture'} "${a.id}" names the fact ${strange.join(', ')}, which is not in facts.md.`, fix: `Add ${strange.join(', ')} to facts.md with its source, or correct "fact" in ${a.words ? `assets/shots.json, then: npx studio shoot ${p.film} ${a.id}` : 'assets/assets.json.'}` });
  }
  // Whoever types this address finds nobody.
  const url = sampleIn(p.root, p.brand, film.lang).get('url'), there = url && seen.find(s => s.texts.some(x => x.id === 'brand.url')), old: Finding[] = there ? [{
    key: 'sample', at: there.t, text: `the address ${quote(film.brand.texts.url)} is the one of the sample brand.`, fix: `Write your own into ${toUrlPath(p.root, brandFile(p.root, p.brand.id))}: ${url}.`,
  }] : [];
  const none = all.filter(x => x.fact === 'none').length + photos.filter(a => of(a).join() === 'none').length, total = all.length + photos.length;
  return { found: broken.length ? 'page.json is broken' : items.length ? `${items.length} of ${total} without a fact` : old.length ? 'the address of the sample brand' : `${count(all.length, 'text')}${photos.length ? ` and ${count(photos.length, 'photo')}` : ''}${none ? `, ${none} of them claim nothing` : ''}`, items: [...broken, ...items, ...old] };
}

/** Each word with the one after it, if one of them has a digit: '3 monate'. */
const pairs = (text: string): string[] => split(text).map(plainWord).flatMap((w, i, all) => (i && /\d/.test(all[i - 1]! + w) ? [`${all[i - 1]} ${w}`] : []));

/** The first words that can be read in a photo, for one sentence. What stands there twice is said once. */
export function wordsOf(a: Asset, most = 4): string {
  const all = [...new Set((a.words ?? []).map(w => w.text))];
  return `${all.slice(0, most).map(quote).join(', ')}${all.length > most ? ` and ${all.length - most} more` : ''}`;
}

/** The pictures of the film that a part of the product page shows. */
const picturesIn = (v: unknown): string[] => (typeof v === 'string' ? (v.startsWith('asset:') ? [v.slice(6)] : []) : typeof v === 'object' && v ? Object.values(v).flatMap(picturesIn) : []);

/** The texts of the product page. They stand anywhere in page.json, also deep inside the parts, each beside its fact. */
function onPage(page: unknown): Claim[] {
  const out: Claim[] = [], walk = (v: unknown, where: string): void => {
    if (typeof v !== 'object' || !v) return;
    const x = v as Record<string, unknown>, words = [x.text, x.title, x.label].find(w => typeof w === 'string') as string | undefined;
    if (!Array.isArray(v) && (typeof x.text === 'string' || 'fact' in x)) out.push({ where, text: words ?? '', fact: x.fact });
    for (const y of Object.values(x)) walk(y, typeof x.id === 'string' && typeof x.kind === 'string' ? `page.json, section "${x.id}":` : where);
  };
  walk(page, 'page.json:');
  return out;
}

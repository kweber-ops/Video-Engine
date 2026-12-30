// The voices of the studio: where they come from, who may use them, and which words they read wrong. And the ear that listens to them.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { BrandKit, Lang } from '../engine/types.ts';
import { voiceDir } from '../setup/tools.ts';

/** What the set-up loads from the internet. */
export interface Download { name: string; licence: string; files: { name: string; url: string; bytes: number; sha256: string }[] }
export interface Voice extends Download {
  lang: Lang; source: string;
  helper: string;                                                                 // a word the reader never joins with its neighbours: voice.py measures the sounds of every other word next to it
  skip?: string;                                                                  // sounds the reader makes, but this voice never learned
  say: Record<string, string>;                                                    // words it reads wrong, with the spelling that sounds right, see hintsFor
}

const from = (path: string): string => `https://huggingface.co/rhasspy/piper-voices/resolve/b35e8d70c72a6e090b48d2886a80bce91d8a9593/${path}`;      // one fixed state of the collection
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Rows of a table that differ only in one word. */
const each = (words: string[], rows: (word: string) => [string, string][]): Record<string, string> => Object.fromEntries(words.flatMap(rows));
/** A "1" is read "eins". Before these nouns and their short forms it is "eine", and "einer" after a word like "in" or "nach". */
const one = (alone: string, after: string, nouns: Record<string, string[]>): Record<string, string> => Object.assign({}, ...Object.entries(nouns).map(([noun, short]) =>
  each([noun, ...short], x => [[`1 ${x}`, `${alone} ${noun}`], [`{P} 1 ${x}`, `{P} ${after} ${noun}`]])));
/** The same for the units of English. */
const unit = (one: string, many: string, short: string[]): Record<string, string> => each(short, x => [[`1 ${x}`, `1 ${one}`], [`{n} ${x}`, `{n} ${many}`]]);
/** Days as they are read after "am" or "bis". */
const DAYS = ('ersten zweiten dritten vierten fünften sechsten siebten achten neunten zehnten elften zwölften dreizehnten vierzehnten fünfzehnten sechzehnten siebzehnten achtzehnten neunzehnten zwanzigsten '
  + 'einundzwanzigsten zweiundzwanzigsten dreiundzwanzigsten vierundzwanzigsten fünfundzwanzigsten sechsundzwanzigsten siebenundzwanzigsten achtundzwanzigsten neunundzwanzigsten dreißigsten einunddreißigsten').split(' ');

export const VOICE_LIST: Record<string, Voice> = {
  'de_DE-thorsten-medium': {
    lang: 'de', name: 'de_DE-thorsten-medium', licence: 'CC0 1.0', source: 'https://github.com/thorstenMueller/Thorsten-Voice',
    files: [
      { name: 'de_DE-thorsten-medium.onnx', url: from('de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx'), bytes: 63_221_984, sha256: 'fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f' },
      { name: 'de_DE-thorsten-medium.onnx.json', url: from('de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx.json'), bytes: 6_455, sha256: 'e5bb7410dcbbcc0be6f4544f6bc66612b315ab5cb3099ec44bb46d860bc7cca9' },
    ],
    helper: 'eigentlich',
    say: {
      // letters. In a short line the reader takes them for a word, "KI" for the start of "Kiel"
      KI: 'Ka-Ih', KIs: 'Ka-Ihs', AI: 'Eh-Ei', API: 'A-Pe-Ih', APIs: 'A-Pe-Ihs', USB: 'U-Es-Be', ERP: 'E-Er-Pe', IT: 'Ei-Tie', SaaS: 'Säss',
      // English words
      Excel: 'Exel', Cloud: 'Klaud', Chat: 'Tschätt', Chats: 'Tschätts', Chatbot: 'Tschättbott', Chatbots: 'Tschättbotts', Budget: 'Büdschee', Budgets: 'Büdschees', Meeting: 'Mieting', Meetings: 'Mietings', Feedback: 'Fiedbäck',
      Server: 'Sörwer', Servern: 'Sörwern', Services: 'Sörwisses', Support: 'Sapport', Startup: 'Startapp', Startups: 'Startapps', 'Start-up': 'Start-app', 'Start-ups': 'Start-apps', 'Know-how': 'Noh-Hau', Backup: 'Bäck-app', Backups: 'Bäck-apps',
      Pipeline: 'Peipplein', Lead: 'Lied', Leads: 'Lieds', Sales: 'Sehls', Smartphone: 'Smahrtfohn', Smartphones: 'Smahrtfohns', live: 'laif', Live: 'Laif',
      Button: 'Battn', Buttons: 'Battns', Scan: 'Skänn', Scans: 'Skänns', Feature: 'Fietscher', Features: 'Fietschers', Bot: 'Bott', Bots: 'Botts', Keyword: 'Kih-Wört', Keywords: 'Kih-Wörts', Management: 'Männitschmänt', Coaching: 'Kohtsching',
      Deadline: 'Dedd-Lein', Timeline: 'Teim-Lein', Hotline: 'Hott-Lein', Roadmap: 'Rohd-Mäpp', 'E-Commerce': 'Ih-Kommörs', 'Drag & Drop': 'Dräg & Dropp',
      // "durch" without stress gets so short that one hears "der suchbar"
      ...each(['suchbar', 'suchbare', 'suchbarem', 'suchbaren', 'suchbarer', 'suchbares', 'sucht'], x => [[`durch${x}`, `durrch-${x}`]]),
      // names
      YouTube: 'Jutjub', GitHub: 'Gitt-Happ', LinkedIn: 'Linkt-Inn', WhatsApp: 'Wotts-Äpp', Facebook: 'Fäißbuck', Copilot: 'Koh-Peilott', SharePoint: 'Schärpeunt', PowerPoint: 'Pauerpeunt',
      Outlook: 'Autluck', OneDrive: 'Wann-Dreiw', iPhone: 'Ei-Fohn', iPhones: 'Ei-Fohns', iPad: 'Ei-Pädd', Mac: 'Mäck', Android: 'Ändreud',
      // abbreviations
      'z. B.': 'zum Beispiel', 'z.B.': 'zum-Beispiel', 'u. a.': 'unter anderem', 'u.a.': 'unter-anderem', 'd. h.': 'das heißt', 'd.h.': 'das-heißt', 'usw.': 'und-so-weiter', 'etc.': 'ett-zetera', 'vs.': 'gegen',
      'Dr.': 'Doktor', 'Prof.': 'Professor', 'ca.': 'zirka', 'bzw.': 'beziehungsweise', 'inkl.': 'inklusive', 'exkl.': 'exklusive', 'zzgl.': 'zuzüglich', 'ggf.': 'gegebenenfalls', 'evtl.': 'eventuell', 'max.': 'maximal', 'min. {n}': 'mindestens {n}', 'mind.': 'mindestens',
      'mtl.': 'monatlich', 'MwSt.': 'Mehrwertsteuer', 'Nr.': 'Nummer', 'Tel.': 'Telefon', 'Str.': 'Straße', 'Sek.': 'Sekunden', 'Std.': 'Stunden', 'Tsd.': 'Tausend', 'Mio.': 'Millionen', 'Mrd.': 'Milliarden',
      kg: 'Kilogramm', km: 'Kilometer', MB: 'Megabait', GB: 'Gigabait', TB: 'Terabait', 'm²': 'Quadratmeter',
      // numbers before a unit or another noun. "3." is read "drei", with a pause as after a full stop
      ...one('eine', 'einer', { Minute: ['Min.', 'min.', 'min'], Stunde: ['Std.', 'h'], Sekunde: ['Sek.', 's'], Woche: [], Frage: [], Antwort: [], Million: ['Mio.'], Milliarde: ['Mrd.'] }), ...one('ein', 'einem', { Jahr: [] }),
      ...each(['Klick', 'Tag', 'Monat', 'Euro'], x => [[`{P} 1 ${x}`, `{P} einem ${x}`], [`für 1 ${x}`, `für einen ${x}`]]),            // "1 Monat" alone can also mean "einen Monat", so it gets no spelling
      ...each(['Min.', 'min.', 'min'], x => [[`{n} ${x}`, '{n} Minuten']]), '{n} h': '{n} Stunden', '{n} s': '{n} Sekunden', '{n}x': '{n}-mal',
      '{A} {d}. {W}': '{A} {d} {W}', 'in der {d}. {W}': 'in der {d} {W}', ...each(['die', 'das', 'Der'], w => [[`${w} {d}. {W}`, `${w} {e} {W}`]]),
      // "49 €/Monat" is read "49 Monat"
      ...each(['€', 'Euro'], x => [[`1 ${x}/{W}`, 'ein Euro-pro-{W}'], [`${x}/{W}`, 'Euro-pro-{W}']]), '1€/{W}': 'ein-Euro-pro-{W}', '{n},00 €/{W}': '{n} Euro-pro-{W}', '{n},{nn} €/{W}': '{n}-Euro-{nn} pro-{W}', '{n},00€/{W}': '{n}-Euro-pro-{W}', '{n},{nn}€/{W}': '{n}-Euro-{nn}-pro-{W}', '{n}€/{W}': '{n}-Euro-pro-{W}',
      ...each(['h', 'Std.', 'Stunden'], x => [[`${x}/{W}`, 'Stunden-pro-{W}']]), '~{n}': 'rund-{n}',
      // prices, times and dates
      'für 1 €': 'für einen-Euro', '1 €': 'ein-Euro', '1€': 'ein-Euro', '1 Euro': 'ein Euro', '0,{nn} €': '{nn}-Cent', '0,{nn}€': '{nn}-Cent', '0,{nn} Euro': '{nn} Cent', '{n},00 €': '{n} €', '{n},– €': '{n} €', '{n},00€': '{n}€', '{n},00 Euro': '{n} Euro', '{n},{nn} Euro': '{n}-Euro {nn}', '{n},{nn} €': '{n}-Euro-{nn}', '{n},{nn}€': '{n}-Euro-{nn}',
      ...each([':', '.'], x => [[`{n}${x}00 Uhr`, '{n} Uhr'], [`{n}${x}{nn} Uhr`, '{n}-Uhr {nn}']]), '{n}:00': '{n}-Uhr', ...each(['–', '-'], x => [[`{n}${x}{n} Uhr`, '{n}-bis-{n} Uhr'], [`{n}${x}{n} Min.`, '{n}-bis-{n} Minuten']]), '{n}–{n}': '{n}-bis-{n}',
      'Mo.–Fr.': 'Montag-bis-Freitag', 'Mo–Fr': 'Montag-bis-Freitag', 'Mo-Fr': 'Montag-bis-Freitag', '1900': '19-hundert', '19{nn}': '19-hundert-{nn}',
      ...each(MONTHS, m => [[`{d}. bis {d}. ${m}`, `{d} bis {d} ${m}`], [`{d}. und {d}. ${m}`, `{d} und {d} ${m}`], [`{D} {d}. ${m}`, `{D} {d} ${m}`], [`der {d}. ${m}`, `der {e} ${m}`], [`{d}. ${m}`, `{e}r ${m}`]]),
      '{D} {d}.{d}.{y}': '{D} {d}-{d}-{y}', '{d}.{d}.{y}': '{e}r-{e}r-{y}', '{D} {d}.{d}.': '{D} {d}-{d}',
    },
  },
  'en_US-ljspeech-medium': {
    lang: 'en', name: 'en_US-ljspeech-medium', licence: 'public domain', source: 'https://keithito.com/LJ-Speech-Dataset/',
    files: [
      { name: 'en_US-ljspeech-medium.onnx', url: from('en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx'), bytes: 63_531_379, sha256: '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22' },
      { name: 'en_US-ljspeech-medium.onnx.json', url: from('en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json'), bytes: 4_972, sha256: '141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860' },
    ],
    helper: 'kitchen', skip: 'ʲ',                                                 // the soft "sk" of "see" after another word. Without this the voice makes a random noise there
    say: {
      // letters
      SaaS: 'Sass', IoT: 'I-O-T', CAD: 'Cad', CAM: 'Cam', ERP: 'E-R-P', FAQ: 'F-eigh-Q', VAT: 'V-eigh-T', SAP: 'S-eigh-P', AWS: 'A-W-S', UX: 'U-X', ROI: 'R-O-I', RAG: 'rag',
      // abbreviations
      'i.e.': 'that-is', 'vs.': 'versus', vs: 'versus', 'approx.': 'approximately', 'incl.': 'including', 'excl.': 'excluding', 'No. {n}': 'number {n}', hr: 'hour', hrs: 'hours', yr: 'year', yrs: 'years', 'max.': 'maximum',
      ...unit('minute', 'minutes', ['min.', 'min', 'mins']), ...unit('second', 'seconds', ['sec.', 'sec', 'secs', 's']), ...unit('hour', 'hours', ['h']), ...unit('foot', 'feet', ['ft']), ...unit('kilometre', 'kilometres', ['km']), 'km/h': 'kilometres-per-hour',
      ...each(['kg kilogram', 'MB megabyte', 'GB gigabyte', 'TB terabyte'], x => { const [short, name] = x.split(' ') as [string, string]; return [[`1 ${short}`, `1 ${name}`], [short, `${name}s`]]; }), ...each(['h', 'hr', 'hrs'], x => [[`${x}/{w}`, 'hours-per-{w}']]),
      'Jan.': 'January', 'Feb.': 'February', 'Aug.': 'August', 'Sept.': 'September', 'Oct.': 'October', 'Nov.': 'November', 'Dec.': 'December', 'Mon.–Fri.': 'Monday-to-Friday', 'Mon–Fri': 'Monday-to-Friday', 'Mon-Fri': 'Monday-to-Friday',
      // prices, times and numbers
      ...each(['$ dollar cents', '€ euro cents', '£ pound pence'], x => { const [sign, name, small] = x.split(' '); return [
        [`${sign}{n}K`, `{n}-thousand-${name}s`], [`${sign}{n}k`, `{n}-thousand-${name}s`], [`${sign}{n}M`, `{n}-million-${name}s`], [`${sign}{n}B`, `{n}-billion-${name}s`],
        ...[['', ''], ['/mo', '-per-month'], ['/yr', '-per-year'], ['/{w}', '-per-{w}']].flatMap(([per, more]): [string, string][] => [[`${sign}1${per}`, `1-${name}${more}`], [`${sign}0.{nn}${per}`, `{nn}-${small}${more}`], [`${sign}{n}.00${per}`, `{n}-${name}s${more}`], [`${sign}{n}.{nn}${per}`, `{n}-${name}s-{nn}${more}`], [`${sign}{n}${per}`, `{n}-${name}s${more}`]]),
      ]; }),
      '~{n}': 'about-{n}', '{n}K': '{n}-thousand', '{n}k': '{n}-thousand', '{n}M': '{n}-million', '24/7': 'twenty-four-seven', '1/2': 'half', '3/4': 'three-quarters', '{n}:00': '{n}-o\'clock', '{n}–{n}': '{n}-to-{n}', '#1': 'number-one', 'and/or': 'and-or', 'A/B': 'eigh-B',
      '19{tt}': 'nineteen-{tt}', ...each(['2twen', '3thir', '4for', '5fif', '6six', '7seven', '8eigh', '9nine'], x => [[`${x[0]}0s`, `${x.slice(1)}ties`], [`19${x[0]}0s`, `nineteen-${x.slice(1)}ties`]]), '2000s': 'two-thousands',
    },
  },
};

const heard = (path: string): string => `https://huggingface.co/onnx-community/whisper-small/resolve/36050c46d777d46dc4b5f43f6d90574fc38f8732/${path}`;     // one fixed state as well
/** Says how well a spoken word is understood, see listen.py. Nobody has to have it. */
export const EAR: Download = {
  name: 'ear that listens to the voice', licence: 'Apache 2.0',
  files: [                                                                        // in the order in which listen.py wants them
    { name: 'ear-encoder.onnx', url: heard('onnx/encoder_model_quantized.onnx'), bytes: 92_326_160, sha256: 'a43a83f3c5361cd591cfa7c36f14b43cf7cb22f47a415cc14a8d557be800fa92' },
    { name: 'ear-decoder.onnx', url: heard('onnx/decoder_model_quantized.onnx'), bytes: 155_989_346, sha256: '0486afa8eb464bf2210d07aca0cb3f5d91d3f2f01cbe47f9f1e6ff9122abaaf6' },
    { name: 'ear-vocab.json', url: heard('vocab.json'), bytes: 1_036_584, sha256: '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a' },
    { name: 'ear-merges.txt', url: heard('merges.txt'), bytes: 493_869, sha256: '2df2990a395e35e8dfbc7511e08c12d56018d8d04691e0133e5d63b21e154dc6' },
  ],
};

/** The voice, and how it has to read the names of this brand: `say` in the brand kit. */
export const withNames = (v: Voice, brand: Pick<BrandKit, 'say'>): Voice => ({ ...v, say: { ...v.say, ...brand.say[v.lang] } });
/** The command that puts the voice of a language on this computer. */
export const setupFor = (lang: Lang): string => `npx studio setup${lang === 'de' ? '' : ` --lang ${lang}`}`;
/** Are all files of a voice or of the ear here in full length? The setup also compares their fingerprints. */
export const isHere = (v: Download, home?: string): boolean => v.files.every(f => statSync(join(voiceDir(home), f.name), { throwIfNoEntry: false })?.size === f.bytes);

// ---- words that need another spelling

const KIND: Record<string, string> = { n: '\\d+(?:[.,]\\d+)*?', nn: '\\d\\d', tt: '[1-9]\\d', y: '20\\d\\d', d: '0?(?:[12]\\d|3[01]|[1-9])', w: '[a-z]+', W: '[A-ZÄÖÜ]\\S*[^\\s.]', P: 'ab|in|mit|nach|seit|von|vor', A: 'am|beim|dem|den|im|vom|zum|zur', D: 'ab|am|bis|dem|den|nach|seit|vom|vor|zum' };
const OPEN = /^[("'„“‚‘»«›‹[]+/, SIGNS = /[)"'“”‘’«»‹›\],;:!?…]+$/, STOP = /[)"'“”‘’«»‹›\],;:!?….]+$/, END = /[.:!?…][)"'“”‘’«»‹›\]]*$/;
interface Hint { word: string; say: string }
const wordsIn = (text: string): string[] => text.normalize('NFC').split(/\s+/).filter(Boolean);

/** The words of a text that this voice reads wrong, each with a spelling that sounds right and has the same number of words. */
export const hintsFor = (voice: Voice, text: string): Hint[] => [...new Map(wrongIn(voice, wordsIn(text)).map(h => [h.word, h.say]))].map(([word, say]) => ({ word, say }));

/** The text with all these spellings, each one where its word stands. "Mac" is also in "Machen", so it is not enough to look for the letters. */
export function respelled(voice: Voice, text: string): string {
  const words = wordsIn(text);
  for (const { at, size, word, say } of wrongIn(voice, words).reverse()) {
    const piece = words.slice(at, at + size).join(' '), from = OPEN.exec(piece)?.[0].length ?? 0;
    words.splice(at, size, `${piece.slice(0, from)}${say}${piece.slice(from + word.length)}`);
  }
  return words.join(' ');
}

/** at: the number of the first word, size: how many words it is. A single word is also found inside of a compound: "KI-Suche".
 *  In the table {n} is a number, {nn} one with two digits, {tt} the same from 10 on, {y} a year, {w} a word, {W} one with a capital letter,
 *  {d} a day that is read as "ersten", {e} the same day as "erste". {P}, {A} and {D} are the words before a "1", before "2. Quartal" and before a date, because the form depends on them. */
function wrongIn(voice: Voice, words: string[]): (Hint & { at: number; size: number })[] {
  const out: (Hint & { at: number; size: number })[] = [];
  const table = Object.entries(voice.say).map(([key, say]) => ({
    say, size: key.split(' ').length, test: new RegExp(`^${key.replace(/\{(\w+)\}|[.*+?^${}()|[\]\\/]/g, (sign, kind?: string) => (kind ? `(${KIND[kind]})` : `\\${sign}`))}$`),
  })).sort((a, b) => b.size - a.size);                                              // "8:30 Uhr" before "8:30"
  const write = (kind: string, x: string): string => (kind === 'd' ? DAYS[+x - 1]! : kind === 'e' ? DAYS[+x - 1]!.slice(0, -1) : x.replace(/^0(?=\d)/, ''));        // "08" is read "null acht"
  const look = (i: number): Hint & { size: number } | null => {
    const bare = (size: number, end: RegExp): string => words.slice(i, i + size).join(' ').replace(OPEN, '').replace(end, '');
    for (const start of i === 0 || END.test(words[i - 1]!) ? [false, true] : [false]) for (const { say, size, test } of table) {                      // at the start of a sentence "ca." is "Ca."
      if (i + size <= words.length) for (const word of [bare(size, SIGNS), bare(size, STOP)]) {                      // "z. B." needs its full stop, "KI." does not
        const found = test.exec(start ? word.charAt(0).toLowerCase() + word.slice(1) : word)?.slice(1);
        if (found) return { word, size, say: say.replace(/\{(\w+)\}/g, (_, kind: string) => write(kind, found.shift()!)) };
      }
    }
    const word = bare(1, STOP), parts = word.split(/[-\u2011]/), say = parts.map(x => (Object.hasOwn(voice.say, x) ? voice.say[x]! : x));
    return parts.length > 1 && say.some((x, k) => x !== parts[k]) ? { word, size: 1, say: say.join('-') } : null;
  };
  for (let at = 0; at < words.length;) {
    const hint = look(at);
    if (hint) out.push({ at, ...hint });
    at += hint?.size ?? 1;
  }
  return out;
}

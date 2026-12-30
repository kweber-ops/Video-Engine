// What is a number in a text, for the film and for its product page. Every number is a claim: "500 Kunden", "in zwei Klicks", "twice as fast".
const ONES = 'zwei|zwo|drei|vier|fünf|sechs|sieben|acht|neun', TENS = 'zwanzig|drei(?:ß|ss)ig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig', ENGLISH = 'one|two|three|four|five|six|seven|eight|nine';
const MANY = 'hundred|thousand|(?:million|billion|dozen)s?|millionen|milliarden?|dutzende?n?|prozent|percent|per cent';
/** Digits, but not those in B2B, MP4, 3D, 5G, 2FA, Microsoft 365, Industrie 4.0 and Version 2.0. */
const DIGITS = String.raw`(?!\d(?:D|G|K|FA|HANA)(?![\p{L}\p{N}]))(?<!\d[.,:/]|(?:Microsoft|Office|Dynamics|Windows|Industrie|Industry|Web|Version) )\d(?:[\d.,:/]*\d)?`;
/** Written numbers from two on, in German and in English. "Ein", "eine", "one" and "einmal" are none, and words with a hyphen are names: Zwei-Faktor-Anmeldung. */
const WORDS = String.raw`(?:(?:(?:ein|und)*(?:${ONES}|sechzehn|siebzehn|zehn|elf|zwölf|${TENS}|hundert|tausend))+(?:mal|fach\p{L}*)?|hunderte[nr]?|tausende[nr]?|(?:aber|zig)tausende?n?|millionenfach\p{L}*|(?:ein|${ONES})einhalb|anderthalb|jede[mnrs]? (?:zweite|dritte|vierte|fünfte|zehnte)[nrs]?|every (?:second(?! counts)|third|fourth|fifth|tenth)|(?:${ENGLISH.slice(4)}|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-(?:${ENGLISH}))?|hundreds|thousands)(?:fold)?|${MANY}|doppelt so|halb so (?!wild|schlimm)|halbe[nr]? zeit|hälfte|drittel|(?:drei)?viertel|ver(?:doppel|dreifach|vierfach)\p{L}*|halbier\p{L}*|nummer eins|number one|twice (?:as|the)|half (?:the|of|as|your)|in half|(?:double|triple)s? (?:the|your|our))(?![\p{L}\p{N}])(?!-\p{L})`;
const NUMBER = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${DIGITS}|${WORDS})(?:\s(?:${MANY})(?!\p{L}))*`, 'giu');
/** Before such a word a number counts something. After any other noun a small number is a part of the name: Halle 3, Schritt 2, Seite 4. */
const COUNTS = /^(?:Über|Unter|Nur|Seit|Nach|Vor|Mit|Für|Bis|Von|Schon|Rund|Fast|Etwa|Genau|Knapp|Platz|Nummer|Note|Rang|Top|Over|Under|Only|Just|Since|After|Before|With|For|From|About|Nearly|Almost|Than|All|Place|Number|Rank)$/;

/** A number right before a colon that counts what follows proves itself: "Sie suchen viermal: im Postfach, in Verträgen, in Handbüchern und in Excel." */
const counted = (n: string, after: string): boolean => {
  const list = /^(?:[- ]?(?:mal|times))?:([^.!?\n]+)/i.exec(after)?.[1]!.split(/,|\b(?:und|oder|and|or)\b/).filter(x => x.trim()).length ?? 0, word = n.toLowerCase().replace(/mal$/, '');
  return list > 1 && [Number(word), ONES.replace('zwo|', '').split('|').indexOf(word) + 2, ENGLISH.split('|').indexOf(word) + 1].includes(list);
};

/** A number that counts nothing: a place in a law, the time of day at which a story begins, or the year ahead. Opening hours and a time that something takes are claims. */
const named = (n: string, before: string, after: string): boolean => /(?:§|\b(?:Abs\.|Art\.|Absatz|Artikel|Article|Section))\s*$/i.test(before)
  || (/^(?:[01]?\d|2[0-3])(?::[0-5]\d)?$/.test(n) && /(?:^|[\n,.]|\b(?:um|gegen|at)|tag|day)\s*$/i.test(before) && (n.includes(':') ? !/^\s*(?:min|se[ck]|st|hour)/i.test(after) : /^\s*(?:Uhr|[ap]\.?m)\b/i.test(after)))
  || (/^20[2-9]\d$/.test(n) && /\b(?:für|for)\s$/i.test(before) && /^(?:\s\p{Ll}+)?\s*(?:$|[\n?!.,;:])/u.test(after));

export function numbersIn(text: string): string[] {
  if (/^\s*(?:(?:Schritt|Teil|Step|Part)\s)?\s*0?\d(?:[.)]|\s*(?:\/|von|of)\s*\d)?\s*$/i.test(text)) return [];          // the number of a step, also "2 von 3"
  return [...text.matchAll(NUMBER)].filter(({ 0: n, index }) => {
    const before = text.slice(0, index), after = text.slice(index + n.length), word = /(\p{L}+)\s$/u.exec(before)?.[1] ?? '';
    if (n === 'Acht') return !word;                                                  // nichts außer Acht lassen
    if (counted(n, after) || named(n, before, after)) return false;
    if (!/^\d\d?$/.test(n)) return true;
    return !(/(?:^|\n)\s*$/.test(before) && /^[.)]\s+(?!Platz|Preis|Rang)\p{L}/u.test(after)) && !(/^\p{Lu}\p{Ll}{2,}$/u.test(word) && !COUNTS.test(word) && /^\s*(?:$|[\n?!.,;:)])/.test(after));
  }).map(m => m[0].replace(/\s+/g, ' ').trim());
}

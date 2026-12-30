// What all scenes of this film have in common: the strip at the top, the question, the answer, the page that proves it, and the end.
// To make it your film change SHOW, the texts in script.json and the photos in assets/shots.json. Every size and every place follows from them, in both formats.

const SHOW = {
  // The photo of the button that is pressed. '' = the product has none: then the film draws one with the text "ask". With more than about 23 letters (13 on TikTok) its words get too small.
  button: 'button',
  // Icons for what the product looks through, two to five of them. The last one is where it finds the answer. [] = it does not look for anything.
  searched: ['mail', 'book', 'table', 'doc'],
  // The texts of the answer, row by row, one to three of them, the first one is the largest. Each comes with a movement of its name, s02.number. ['number'] = one row only: then 1.5 seconds are enough for scene s02.
  answer: ['number', 'rest'],
  // The photo of the page that proves the answer. '' = there is none: then leave out scene s03, and the end goes without it. One of the two photos has to be there: a film that never shows the product is red in check 1.
  page: 'page',
  // The first words of this page that should be seen, for example its heading. Without room for them it begins with the card in which the marked words stand. '' = from its beginning.
  from: 'Fundstellen',
  // The words on the page that say the same as the answer, exactly as they stand there. The marker runs over them.
  marked: 'mit einer Frist von drei Monaten zum Ende eines Kalenderquartals',
  // Which of these words say the same as the first row of the answer: behind them the marker goes on to the second row. '' = it runs over both rows at once.
  same: 'drei Monaten',
  // The words on the page that say where all this stands, each row on its own. They stay dark, and the last one is marked when the text "place" comes. [] = none.
  place: ['Wartungsvertrag_Halle3_2024.pdf', 'Seite 4'],
  // The answer and the page stand on the dark ground of the brand. false = on the light one.
  dark: true,
  // What the app or the website leaves free: left, top, right and lower edge, and how far down it is free on the left side. `studio new` has written it for the two places in brief.md.
  free: { tall: [65, 269, 1015, 1152, 1248], wide: [120, 100, 1800, 980, 980] },
};

const GAP = 24, ROUND = 32, PAD = 44;                                // between two cards, their corners, and from the edge of a card to its words
const DRIFT = 24;                                                    // so far a page still goes up while it stands there, very slowly, so that the picture is never quite still
const STILL = { x: 0, y: 0, s: 1, r: 0, o: 1, age: 9 };              // the pose of a part that has no movement of its own
const once = f => { let v; return () => (v ??= f()); };              // worked out when a scene asks for it. So a film may leave out scenes and their texts

export default {
  id: 'shared',
  draw(t, k) {
    if (!SHOW.marked.includes(SHOW.same)) throw new Error(`scenes/shared.js: "${SHOW.same}" (same) has to be a part of "${SHOW.marked}" (marked).`);
    const c = k.color, NIGHT = SHOW.dark ? c.night : c.paper;
    const [L, T, R, B, DEEP] = SHOW.free[k.format], W = R - L;
    const WIDE = k.pick(Math.max(W, k.W - 2 * L), W);                // how wide a card is: as far from the right edge as from the left one, also where an app has its buttons. The words in it stay in W

    const on = m => ({ ...m, o: 1 });                                // a part that is there already when its movement starts
    const start = m => t - m.age;                                    // the second at which a movement starts
    /** How large a button is while a finger presses it: 94 %, and then 100 % again. */
    const pressed = age => 1 - 0.06 * k.calm(k.clamp(age / 0.12)) * (1 - k.calm(k.clamp((age - 0.14) / 0.12)));
    /** An area is { x, y, w, h }: left, top, width, height. This one is on its way from a to b. */
    const between = (a, b, p) => ({ x: k.lerp(a.x, b.x, p), y: k.lerp(a.y, b.y, p), w: k.lerp(a.w, b.w, p), h: k.lerp(a.h, b.h, p) });
    /** A card over an area, shifted by its movement. Inside of it 0, 0 is its upper left corner. */
    const panel = (m, { x, y, w, h }, style, draw = () => {}) =>
      k.card({ ...m, x: m.x + x + w / 2, y: m.y + y, s: 1 }, { r: ROUND, ...style, w, h, from: 'top' }, () => k.group({ ...STILL, x: -w / 2, y: -h / 2 }, draw));

    // ---- the strip, and the blue that opens and closes

    const NAME = { size: 56, align: 'left' }, QUIET = { face: 'body', weight: 400 }, BESIDE = 82;      // so far from the left edge the name begins: the sign is 56 px wide
    const long = BESIDE + k.size('name', NAME)[0] + 28 + Math.max(k.size('note', QUIET)[0], k.size('voice', QUIET)[0]) > W;      // no room for a note beside this name: it stands below it
    const TOP = T + (long ? 168 : 96);                               // here everything below the strip begins

    /** Who speaks, in the first row of every scene: the sign of the logo and the name of the product. On the right a quiet note. */
    function strip(ground, note = 'note') {
      const light = ground === c.paper, ink = light ? c.ink : c.onNight, y = T + 28;
      k.logo({ ...STILL, x: L + 28, y }, 56, !light, true);
      k.type('name', { x: L + BESIDE, y }, { ...NAME, color: ink });
      k.type(note, long ? { x: L + BESIDE, y: y + 72 } : { x: R, y }, { ...QUIET, color: light ? c.muted : k.alpha(ink, 0.7), align: long ? 'left' : 'right' });
    }
    /** The blue between an area (p = 0) and the whole picture (p = 1). The strip is light inside of it. */
    function blue(p, area, note) {
      const far = k.mode === 'page' ? k.W : 0;                       // on a page the picture is a part of a larger one
      const { x, y, w, h } = between(area, { x: -far, y: -far, w: k.W + 2 * far, h: k.H + 2 * far }, p), r = ROUND * (1 - p);
      k.fill(x, y, w, h, r, c.accent);
      k.ctx.save(); k.ctx.beginPath(); k.ctx.roundRect(x, y, w, h, r); k.ctx.clip();
      strip(c.accent, note);
      k.ctx.restore();
    }

    // ---- the question

    const ASK = { face: 'body', weight: 600, leading: 1.22, from: 'top', color: c.ink };
    /** The question in one of its two fields: p of its letters, with this opacity. */
    const question = ({ style, top }, p, o, more) => k.group({ ...STILL, o }, () => k.typed('question', p, PAD, top, style.w, { ...style, ...more }));

    /** How wide the button is if it is 1 px high. A drawn one is as wide as its text and some air. */
    const shape = once(() => (SHOW.button ? 100 / k.high(SHOW.button, 100) : k.size('ask', { ...ASK, size: 37.5 })[0] / 100 + 1.4));
    /** The field with letters of this size. The button stands beside the last row, or below it if there is no room. */
    function fieldOf(letters) {
      const style = { ...ASK, w: W - 2 * PAD, h: 2000, size: letters }, [, high, size, last] = k.size('question', style), pad = Math.max(PAD, 0.34 * size);      // an Ä reaches above its row, and a g below it
      const h = Math.min(k.pick(166, 150), (SHOW.button ? k.pick(1, 0.5) : 1) * (W - 68) / shape()), w = h * shape();      // a photo is no wider than half of the field in the wide picture, but a drawn one needs room for letters of 56 px
      const beside = PAD + last + 40 + w + 34 < W;
      const y = pad + high + (beside ? Math.max(-0.365 * size - h / 2, 14 - 1.01 * size) : 0.4 * size);      // in the middle of the last row, but never on the one above it
      const tight = { x: L, y: TOP, w: WIDE, h: high + 2 * pad };       // the field when the button has left it
      return { style, top: pad, size, beside, tight, area: { ...tight, h: Math.max(tight.h, y + h + 28) }, button: { x: R - 34 - w, y: TOP + y, w, h } };
    }
    /** The field, large: the largest letters that leave room for the tiles below it. A little smaller if the button then stands beside the last row. */
    const big = once(() => {
      const room = k.pick(B - 40, DEEP - 226) - TOP, all = [fieldOf(k.pick(200, 220))];
      while (all.at(-1).size > 60) all.push(fieldOf(all.at(-1).size - 4));
      const fits = all.filter(f => f.area.h <= room), most = fits[0] ?? all.at(-1);
      return fits.find(f => f.beside && f.size > 0.85 * most.size) ?? most;
    });
    /** The field, small. So the question stays above the answer, and `below` it the answer begins. */
    const small = once(() => {
      const style = { ...ASK, w: W - 2 * PAD, h: 400, size: 56 }, h = k.size('question', style)[1] + 68;
      return { style, top: 34, area: { x: L, y: TOP, w: WIDE, h }, below: TOP + h + GAP };
    });

    /** What the product looks through: a row of tiles, one of them lit. The colours are those of a tile and its icon, and of the lit one and its icon. */
    function tiles({ x, y, w, h }, lit, [fill, ink, litFill, litInk]) {
      const n = SHOW.searched.length, wide = (w - GAP * (n - 1)) / n;
      SHOW.searched.forEach((name, i) => {
        const at = { ...STILL, x: x + i * (wide + GAP) + wide / 2, y: y + h / 2 };
        k.card(at, { w: wide, h, r: ROUND, fill: i === lit ? litFill : fill }, () => k.icon(name, 0, 0, Math.min(wide, h) * 0.46, i === lit ? litInk : ink));
      });
    }
    const LIGHT = [c.card, k.alpha(c.muted, 0.55), c.accent, c.onAccent], BLUE = [k.alpha(c.onAccent, 0.12), k.alpha(c.onAccent, 0.6), c.card, c.accent];
    const SHADE = SHOW.dark ? [c.nightCard, k.alpha(c.onNight, 0.4), c.card, c.accent] : LIGHT;
    const SHELF = SHOW.searched.length ? k.pick({ x: L, y: Math.min(DEEP, B + PAD) + GAP, w: WIDE, h: 250 }, null) : null;      // below the answer. In the wide picture there is no room for them

    /** What the scenes after the question stand on: the ground, the strip, the question in its small field, and the tile that had the answer. */
    function desk(field) {
      const { area } = small();
      k.bg(NIGHT); strip(NIGHT);
      if (SHELF) tiles(SHELF, SHOW.searched.length - 1, SHADE);
      panel(on(field), area, {}, () => {
        question(small(), 1, 1);
        if (!SHOW.dark) k.outline(2, 2, area.w - 4, area.h - 4, ROUND - 2, k.alpha(c.muted, 0.3), 4);      // white on the light ground needs an edge
      });
    }

    /**
     * Scene 1. The question is typed, and its letters turn blue while the voice reads them (line).
     * 1.8 seconds before the answer `button` starts: the button leaves the field and grows, half a second later a finger presses it, and its blue becomes the card of the answer.
     * In the last half second the product looks through its sources, one tile with each tick of the sound s01.search.
     */
    function ask({ field, button, line }) {
      const go = Math.min(start(button), k.to - 1.6), find = k.to - 0.5, phase = (from, to) => k.pr(t, go + from, go + to);      // in seconds after the button has started
      const room = k.calm(phase(-0.2, 0.16)), leaves = k.calm(phase(0, 0.36)), grows = k.calm(phase(0.16, 0.46)), press = t - go - 0.55, opens = phase(0.76, 0.95), closes = phase(1.02, 1.3), shuts = phase(0.76, 1.15);
      const said = k.spoken(line, t), covered = opens === 1;         // the blue has been over the whole picture: from here on it is the next one

      const { area, tight, button: place } = big(), top = TOP + tight.h + GAP;
      const full = W / shape(), h = Math.min(k.pick(full < 290 ? full : 250, Math.min(206, 0.6 * full)), DEEP + k.pick(60, 0) - top), w = h * shape();      // never wider than the field, and as wide as the field if it comes near to that
      const now = { ...between(place, { x: R - w + button.x, y: 0, w, h }, grows), y: k.lerp(place.y, top + button.y, leaves) };      // the button on its way out of the field: first straight down, then it grows, so that it never covers a word beside it
      const frame = between(between(area, tight, leaves), small().area, k.calm(k.pr(shuts, 0.25, 1)));      // the field closes when its words are gone

      k.bg(covered ? NIGHT : c.paper); strip(covered ? NIGHT : c.paper);
      const n = SHOW.searched.length, lit = t < find ? -1 : Math.min(n - 1, Math.floor(n * k.pr(t, find, find + 0.1 * n) + 0.01));
      const row = { x: L, y: GAP + k.pick(k.lerp(TOP + area.h, top + h, room), TOP + frame.h), w: WIDE - k.pick(0, (w + GAP) * room), h: k.pick(250, h) };      // the tiles make room before the button comes: it goes above them, in the wide picture beside them
      if (!covered) tiles(row, -1, LIGHT); else if (SHELF) tiles(SHELF, lit, SHADE);
      if (!covered && !SHOW.button && SHOW.page) peek(SHOW.searched.length ? row.y + row.h + GAP : row.y);
      if (closes === 1) panel(STILL, large().area, { fill: c.accent });
      else if (opens > 0) blue(covered ? 1 - k.out(closes) : k.calm(opens), covered ? large().area : now);
      if (closes > 0.5) k.group({ ...STILL, x: large().area.x, y: large().area.y, o: k.pr(closes, 0.5, 1) * (1 - k.pr(t, k.to - 0.1, k.to)) }, () => search(lit));

      panel(on(field), frame, {}, () => {
        const o = 1 - shuts / 0.25;
        if (o > 0 && said < 1) question(big(), k.lerp(0.6, 1, k.pr(t, k.from, Math.min(k.from + 1.1, go))), o);
        if (o > 0) question(big(), said, o, { color: c.accent, caret: false });
        if (shuts > 0.35) question(small(), 1, k.pr(shuts, 0.35, 0.65));      // it does not shrink: it stands in its last place and takes over
        if (!shuts) k.outline(4, 4, frame.w - 8, frame.h - 8, ROUND - 4, c.accent, 8);
      });
      if (!covered) k.group({ ...on(button), x: now.x + now.w / 2, y: now.y + now.h / 2, s: pressed(press) }, () => face(now.w, now.h, opens));
      k.tap(now.x + now.w * 0.66, now.y + now.h * 0.66, press / 0.45, c.onAccent);
    }
    /** From y on the head of the page, a little pale. Without it a product that has no button of its own would be missing in the first picture. It ends above the marked words: they are the answer. */
    function peek(y) {
      const { w } = paper(), { begins: [from], first } = page();
      k.group({ ...STILL, o: 0.65 }, () => sheet(STILL, { x: L, y, w, h: Math.min(k.H - y, Math.max(260, (first - from) * w)) }, { from }));
    }
    /** The button around 0, 0. While the blue opens (p) only its words are left, and fade out. */
    function face(w, h, p) {
      if (!SHOW.button) k.card(STILL, { w, h, r: h * 0.18, fill: c.accent }, () => k.type('ask', { x: 0, y: 0, o: 1 - p }, { ...ASK, from: undefined, color: c.onAccent, size: h * 0.375 }));
      else if (!p) k.put(SHOW.button, 0, 0, w);
      else k.put(SHOW.button, 0, 0, w * 0.8, { crop: [0.1, 0.15, 0.8, 0.7], o: 1 - p });
    }
    /** In the blue card while the product searches: the tiles, if there is no room for them below it, or else bars where the answer will stand. */
    function search(lit) {
      const high = large().area.h, h = Math.min(210, high - 2 * PAD);
      if (!SHELF && SHOW.searched.length) tiles({ x: 72, y: (high - h) / 2, w: W - 144, h }, lit, BLUE);
      else for (const { x, y, w, h, size, last } of large().rows) {
        const n = 1 + Math.round((h / size - 0.7) / 1.1), bar = 0.7 * size;      // so many rows has this text
        for (let i = 0; i < n; i++) k.fill(x, y + (n > 1 ? i * (h - bar) / (n - 1) : 0), i < n - 1 ? w : last, bar, 20, k.alpha(c.onAccent, 0.14 + 0.06 * Math.sin(9 * t)));
      }
    }

    // ---- the answer

    const SAID = { face: 'display', color: c.onAccent, align: 'left', from: 'top' };
    const SMALL = k.pick(W, 720) - 2 * PAD;                          // so wide is a row of the answer in scene 3, where its card is small
    const air = size => 0.22 * size + 28;                            // below a row with letters of this size: a g reaches down by a fifth of it, and still does not come near to what stands there
    /** A text in one row if its letters are larger than `least` then, otherwise in several: a number stays with its unit. */
    const rowed = (id, style, least) => { const flat = { ...style, flat: true }; return k.size(id, flat)[2] > least ? flat : style; };
    /** The size of another row of the answer: at least 56 px, and the same as that of the first one if it came near to it, because two rows of almost the same size look like an accident. */
    const other = (size, first) => (Math.max(56, size) > 0.8 * first ? first : Math.max(56, size));
    /** The card of the answer, large. Its first row gets as large as it can, the others up to 62 % of it. */
    const large = once(() => {
      const y = small().below, pad = k.pick(PAD, 72), area = { x: L, y, w: WIDE, h: Math.min(DEEP, B + pad) - y }, more = SHOW.answer.length - 1;
      const fill = (room, size = 999) => {                           // the rows in so much height, the first one with letters up to this size
        const low = more && Math.max(40, 0.26 * room / more), top = Math.max(40, (room - more * (low + 28)) / (1 + 0.32 * more));      // how high the letters of the other rows and of the first one may be, never lower than those of 56 px
        const rows = []; let high = 0;
        for (const id of SHOW.answer) {
          const first = rows[0], gap = first ? air(rows.at(-1).size) : 0, most = first ? { h: low, size: other(0.62 * first.size, first.size), with: SHOW.answer.slice(1) } : { h: top, size };
          const free = { ...SAID, w: W - 2 * pad, ...most }; let style = rowed(id, free, first ? 56 : 0.72 * k.size(id, free)[2]), at = k.size(id, style);
          for (let w = at[0]; 56 * at[0] > SMALL * at[2] && w > SMALL; w *= 0.9) at = k.size(id, style = { ...free, w });      // more rows, if one of them would not fit into the small card with letters of 56 px
          rows.push({ id, style, x: pad, y: high + gap, w: at[0], h: at[1], size: at[2], last: at[3] }); high += gap + at[1];
        }
        const least = Math.min(...rows.map(r => r.size));
        return least > 0.8 * rows[0].size && least < 0.97 * rows[0].size ? fill(room, least) : { rows, high };      // where there is little room all rows get one size
      };
      // They stand in the middle of the card, and all of them in the free part: also a g that reaches below its row, and also when they have come nearer.
      const most = Math.min(2 * (B - y) - area.h, area.h) - 2 * 28; let room = area.h - 2 * (more ? PAD : pad), all = fill(room);
      for (let i = 0; i < 12 && 1.03 * (all.high + 0.44 * all.rows.at(-1).size) > most; i++) all = fill(room *= 0.95);
      for (const r of all.rows) r.y += (area.h - all.high) / 2;
      return { area, rows: all.rows };
    });
    /** A row of the answer at a place in its card and in a size (to). p: so much of it the marker has passed. */
    const row = (m, r, to, p = 0) => k.type(r.id, { ...m, x: to.x + m.x, y: to.y + m.y, s: to.s * m.s }, { ...r.style, marker: [p, SHOW.page ? k.dye(SHOW.page, SHOW.marked) : undefined] });

    /** Where a row stands when the answer has come nearer by the share p of 3 %. It does so very slowly while it stands alone, so that the picture is never quite still. */
    const nearer = ({ x, y }, p) => { const { w, h } = large().area, s = 1 + 0.03 * p; return { x: w / 2 + (x - w / 2) * s, y: h / 2 + (y - h / 2) * s, s }; };

    /** Scene 2. The answer on the beat, in the card that was the button. `rows` gives the movement for each of its texts. One that is too long for a glance gets white while the voice reads it (line). */
    function answer({ field, card, line, rows }) {
      desk(field);
      const all = large().rows, long = all.map(r => k.size(r.id, { size: 100, flat: true })[0]), said = k.spoken(line, t) * long.reduce((a, b) => a + b);
      panel(on(card), large().area, { fill: c.accent }, () => all.forEach((r, i) => {
        const at = nearer(r, k.pr(t, k.from, k.to)), m = rows(r.id), read = k.clamp((said - long.slice(0, i).reduce((a, b) => a + b, 0)) / long[i]);      // so much of this text has been read
        if (long[i] < 1200 || read === 1) return row(m, r, at);      // up to about 22 letters one sees at a glance
        k.group({ ...m, x: at.x + m.x, y: at.y + m.y, s: at.s * m.s }, () => {
          k.type(r.id, { x: 0, y: 0 }, { ...r.style, color: k.alpha(c.onAccent, 0.6) });
          k.typed(r.id, read, 0, 0, r.style.w, { ...r.style, caret: false });
        });
      }));
    }

    // ---- the page that proves it

    const spot = SHOW.place.at(-1);
    const EDGE = 0.014;                                              // so far the lower edge of the bar with the place fades out, as a share of the width of the page, because nobody knows what it cuts
    /** The light sheet of scene 3: its left edge and its width, the margin of the page on it, and how wide the page is. */
    const paper = once(() => { const x = k.pick(0, L + 744), wide = k.pick(k.W, R - x), side = k.pick(L, 28); return { x, wide, side, w: wide - 2 * side }; });
    /** Where the important words stand on the page, all as shares of its width. From `first` to `ends`: the marked words, and the place if it stands closely below them. `far`: it stands farther below. `bars`: what may stay on top of the page to show the place, the best one first. */
    const page = once(() => {
      const photo = k.put(SHOW.page, 500, k.high(SHOW.page, 500), 1000, { o: 0 }), share = v => v / 1000;      // measured at a width of 1000, and not seen
      const card = photo.around(SHOW.marked), [, first, , tall] = photo.box(SHOW.marked), end = first + tall;
      const above = words => { const edge = photo.around(words)[1], y = photo.box(words)[1]; return Math.max(0, y - edge < 90 ? edge : y - 30); };      // the edge of their card, or a little air
      const all = { high: k.high(SHOW.page, 1), card: card.map(share), begins: [SHOW.from ? above(SHOW.from) : 0, card[1]].map(share), first: share(first), ends: share(end + 4), places: [], bars: [] };
      if (!spot) return all;
      const rows = SHOW.place.map(words => photo.box(words, 16)), [, y, , h] = rows.at(-1), close = y > end && y + h - first < 400;
      // the smallest box around the place, or all its rows with the button or label around the last words, or only the last row
      const [, up, , bar] = photo.around(SHOW.place), [, chip, , low] = photo.around(spot), from = Math.min(...rows.map(row => row[1])), to = Math.max(...rows.map(row => row[1] + row[3]), low < 120 ? chip + low + 4 : 0);
      return { ...all, ends: share(close ? y + h + 4 : end + 4), far: y > end && !close, places: rows.map(row => share(row[1])), spot: [y, y + h].map(share), bars: [[up, bar], [from, to - from], [y, h]].map(([top, high]) => [share(top), share(high) + EDGE]) };
    });
    /**
     * What is seen of the page: the row it begins with (from), always a whole one, and the bar with the place, which stays on top if the place could not be seen otherwise. The place should be seen in this room, the marked words in the room `deep`, both as shares of the width of the page.
     * It begins with its heading, or with the card of the marked words, or with a row of the place: with the first of them that leaves room for both. If none does, it begins with the marked words.
     */
    function view(room, deep = room) {
      const { begins, places, bars, first, ends, far, spot: at } = page();
      const best = bars.find(([, high]) => high < 0.27 && high + ends - first + 0.008 <= deep) ?? bars.at(-1), over = from => (at && (far || at[0] + 0.01 < from) ? best : undefined);
      const fits = from => { const high = over(from)?.[1] ?? 0; return ends - from + high <= deep && (high || !at ? 0 : at[1] - from) <= room; };
      const from = [...begins, ...places].find(y => y < first && fits(y)) ?? first - 0.008;
      return { from, bar: over(from) };
    }
    /** How far the place reaches down from the upper edge of the page, how high the page is to its end, and how much of it has to be seen so that the marked words are: all at the width w. */
    const downTo = ({ from, bar }, w) => (spot ? page().spot[1] - (bar ? bar[0] : from) : 0) * w;
    const highOf = ({ from, bar }, w) => (page().high - from + (bar?.[1] ?? 0)) * w;
    const need = ({ from, bar }, w) => (page().ends - from + (bar?.[1] ?? 0)) * w;

    /** A marker in the light blue of the brand. The one of the product says what is said, this one where it stands. */
    function mark([x, y, w, h], p) {
      k.ctx.save(); k.ctx.globalCompositeOperation = 'multiply';     // like a real one: the letters below it stay dark
      k.fill(x, y, w * p, h, 10, k.alpha(c.accent2, 0.45));
      k.ctx.restore();
    }
    /** The page in an area, so much of it as `view` says. p: so much of the marked words the marker has passed, where: the same for the place, pale: how far all other words step back. Without them it is only the page. */
    function sheet(m, { x, y, w, h: room }, seen, { p, where, pale = 0 } = {}) {
      const all = page().high * w, { from } = seen, bar = (seen.bar?.[1] ?? 0) * w, top = from * w - bar, h = Math.min(room, highOf(seen, w));
      const part = (left, up, wide, high, style) => k.put(SHOW.page, left + wide / 2, up + high / 2 - top, wide, { crop: [left / w, up / all, wide / w, high / all], ...style });
      const first = bar && !page().begins.includes(from) ? from * w : Math.max(0, from * w - 90);      // the soft edge of the photo lies above its first row, where nobody sees it. Below the bar it lies on a marked row, which is drawn once more
      const [l, u, wide, high, round] = page().card.map(v => v * w);
      panel(m, { x, y, w, h }, { fill: c.paper, r: 20 }, () => {
        k.fill(l + 3, u - top + 3, wide - 6, high - 6, round, c.card);      // a pale photo lets the ground through, and this card stays white
        const under = part(0, first, w, Math.min(all, top + h) - first, { o: 1 - 0.62 * pale, soft: 90 });
        if (p === undefined) return;
        under.marker(SHOW.marked, 0);
        const again = words => { const [, y0, , h0] = under.box(words, 16); return part(l + 5, y0 + top, wide - 10, h0, { soft: 4 }); };      // their rows once more, in full strength. With a hard edge a thin line of the product's own marker would show
        const passage = again(SHOW.marked), places = SHOW.place.filter((_, i) => page().places[i] >= from).map(again);
        if (bar) places.push(k.put(SHOW.page, w / 2, bar / 2, w, { crop: [0, seen.bar[0] * w / all, 1, bar / all], soft: EDGE * w }));
        passage.marker(SHOW.marked, p);
        if (places.length) { const last = places.at(-1); last.strong(spot); mark(last.box(spot, 8), where); }
      });
    }

    /** The answer in scene 3 with letters of this size in its first text, and the place beside that one or below all of them. `high` is how high they are, `h` how high their card has to be, and `fits` whether it is wide enough. */
    function smaller(size, beside) {
      const { rows } = large(), gap = air(size), place = { x: PAD }; let y = 0;
      const to = rows.map(r => { const at = { x: PAD, y, s: r === rows[0] ? size / r.size : other(r.size * size / rows[0].size, size) / r.size }; y += r.h * at.s + gap; return at; }), right = i => rows[i].w * to[i].s;
      let fits = rows.every((_, i) => right(i) <= SMALL + 1), last = rows.at(-1).size * to.at(-1).s; y -= gap;
      if (spot) {
        place.style = beside ? { ...SAID, size, flat: true } : rowed('place', { ...SAID, size, w: SMALL, h: 400 }, 56); const [w, h, letters] = k.size('place', place.style);
        if (beside) { place.x = PAD + SMALL - w; place.y = rows[0].h * to[0].s - h; fits &&= right(0) + 70 + w <= SMALL; } else { place.y = y + 1.3 * gap; y = place.y + h; last = letters; fits &&= letters > size - 1 || letters < 0.78 * size; }      // as large as the first row, or clearly smaller
      }
      return { fits, high: y, h: y + 2 * Math.max(PAD, 0.22 * last + 20), rows: to, place };
    }
    /** The answer in scene 3 as large as it can be in a card of this height. If even letters of 56 px have no room there, the card gets higher. */
    function folded(least) {
      const [first] = large().rows, all = [];
      for (let size = Math.max(56, first.size * Math.min(1, SMALL / first.w)); size >= 56; size = size > 56 ? Math.max(56, size - 4) : 0) all.push(smaller(size, true), smaller(size, false));
      const good = all.filter(a => a.fits), best = good.find(a => a.h <= least) ?? good.sort((a, b) => a.h - b.h)[0] ?? all.at(-1);
      const h = Math.max(least, best.h), down = (h - best.high) / 2; for (const at of [...best.rows, best.place]) at.y += down;      // in the middle of the card
      return { w: k.pick(WIDE, SMALL + 2 * PAD), h, rows: best.rows, place: best.place };
    }
    /**
     * How the answer and the page share the picture in scene 3: the page stands on a light sheet (ground) below the answer, or beside it in the wide picture. A long page runs on to the lower edge of the picture and fades out there.
     * A short one needs no sheet in the tall picture: it lies above the tiles, a card like the others. In the wide picture its sheet is as high as the answer, and it stands in the middle of it.
     */
    const split = once(() => {
      const { x, wide, side, w } = paper(), y = small().below, least = folded(200).h, seen = view((DEEP - y - 28 - DRIFT / 2 - k.pick(least + GAP, 0)) / w), high = highOf(seen, w);
      const over = SHELF ? SHELF.y - GAP - DRIFT - high - GAP - y : 0, lies = over >= least;      // so high is the answer if the whole page has to stand between it and the tiles
      const { rows, place, ...size } = folded(k.pick(lies ? over : DEEP - y - 28 - DRIFT - GAP - need(seen, w), B - y)), top = k.pick(y + size.h + GAP, y), rest = k.pick(0, Math.max(0, DEEP - top - 56 - high));
      const up = lies ? top : top + 28 + rest / 2;
      return { answer: { x: L, y, ...size }, rows, place, seen, ground: lies ? null : { x, y: top, w: wide, h: rest ? DEEP - top : k.H + 100 - top }, page: { x: x + side, y: up, w, h: k.H - up } };
    });

    /**
     * Scene 3. The answer makes room, the page comes up. The marker runs over the words that prove it, and in step over the answer, until `place` starts.
     * Then the place is marked and stands large beside the answer, and in the middle of the time that is left the rest of the page comes back. In the last fifth of a second the blue opens.
     */
    function proof({ field, card, page: up, marker, place }) {
      const at = split(), go = k.out(k.clamp(card.age / 0.4)), come = k.out(k.clamp((up.age - 0.18) / 0.5)), bye = k.pr(t, k.to - 0.2, k.to);      // the page comes when the answer has made room
      const found = place ? start(place) : k.to - 0.6, p = k.calm(k.clamp(marker.age / Math.max(0.9, found - start(marker) - 0.05))), where = k.pr(t, found, found + 0.3);
      const late = Math.min(found + 0.3, k.to - 0.5), third = (k.to - 0.2 - late) / 3;      // the place is marked, and a third of the time that is left
      const pale = k.calm(k.clamp((up.age - 0.5) / 0.4)) - k.calm(k.pr(t, late + third, late + third + Math.max(0.4, third)));      // how far all but the marked words step back
      const turn = SHOW.same ? (SHOW.marked.indexOf(SHOW.same) + SHOW.same.length) / SHOW.marked.length : 1;      // here the marker goes on to the next row of the answer
      desk(field);

      const low = (1 - come) * (k.H + 40 - (at.ground ?? at.page).y), down = (area, more = 0) => ({ ...area, y: area.y + low + more });
      if (at.ground) panel(up, down(at.ground), { fill: c.paper });
      sheet(up, down(at.page, DRIFT * (1 - k.pr(t, start(up) + 0.68, k.to))), at.seen, { p, where, pale });

      const area = between(large().area, at.answer, go), inside = () => {
        large().rows.forEach((r, i) => {
          const was = nearer(r, 1), to = at.rows[i], done = turn === 1 ? p : i ? (p - turn) / (1 - turn) : p / turn;
          row(STILL, r, { x: k.lerp(was.x, to.x, go), y: k.lerp(was.y, to.y, go), s: k.lerp(was.s, to.s, go) }, k.clamp(done));
        });
        if (spot && place?.age >= 0) k.type('place', { ...place, x: at.place.x + place.x, y: at.place.y + place.y, s: 0.94 + 0.06 * k.out(k.clamp(place.age / 0.4)) }, { ...at.place.style, marker: [where] });      // it grows in its own row, so that it never runs over another one
      };
      if (!bye) return panel(on(card), area, { fill: c.accent }, inside);
      blue(k.calm(bye), area); k.group({ ...STILL, x: area.x, y: area.y, o: 1 - bye / 0.5 }, inside);
    }

    // ---- the end

    /**
     * Scene 4. The blue closes into the button of the offer, and the sentence, the address with the logo and the page stand there already.
     * A finger presses the button when `tap` starts. The last movement is the marker: over the end of the sentence and over the place on the page.
     */
    function end({ words, button, sender, page: up, marker, tap }) {
      const own = k.mode === 'page', low = k.clamp((B - TOP) / 560);      // a product page says the sentence itself: there the button and the page are left. And a very low picture gets a smaller sender
      const G = 48 * low;                                              // between two groups: twice as much as inside of them
      const has = !!SHOW.page, tall = k.format === 'tall', url = { ...QUIET, weight: 500, color: c.ink, size: 56, align: 'left' }, address = k.size('brand.url', url)[0];
      // the logo: its sign is 104 px high, or a little higher if all of it is then narrower than 330 px and there is room, because people remember only a large one
      const ratio = k.size('brand.logo', { size: 100 })[0] / 100, least = 104 * low, best = low < 1 ? least : k.clamp(330 / ratio, 104, 130), row = sign => address + 40 + sign * ratio;      // row: how wide the address and the logo are beside each other
      const w = tall || !has ? W : Math.max(890, row(best) < 970 ? row(best) : address), [x, wide] = tall ? [L, WIDE] : [L + w + 44, W - w - 44];      // the column of the words, and where the page begins and how wide it is
      const two = row(least) > w + 1, SIGN = two ? best : Math.min(best, Math.max(least, (w - address - 40) / ratio)), logo = SIGN * ratio;      // without room beside the address the logo stands below it

      // the offer: the button, below it the address and the logo in one row, or in two if the address is long
      const one = { face: 'display', weight: 600, color: c.onAccent, align: 'left', w: w - 210, size: 66 }, cta = k.size('brand.cta', one)[2] < 56 ? { ...one, h: 120 } : one;
      const high = Math.max(124 * low, k.size('brand.cta', cta)[1] + 76 * low), offer = own ? high : high + GAP + (two ? 88 : 0) + SIGN;

      // the sentence: as large as there is room above the offer. In the tall picture the place on the page should be in the free part, too, but the sentence does not get small only because of that
      const say = size => ({ color: c.ink, align: 'left', from: 'top', w, h: 2000, size }), last = size => ({ ...say(size), h: undefined, flat: true }), under = size => 0.22 * size + G;      // the air below it: a g in its last row does not come near to the button
      const blockOf = size => k.size('end', say(size))[1] + 1.08 * size + under(size), END = two ? DEEP : B, space = END - TOP - 24 - offer;      // so far down the block may reach: the left part of the last row is free farther down
      const [room, deep] = [DEEP - DRIFT / 2, k.H - 90].map(y => y - TOP - (tall ? 12 + G + offer : 0)), usual = tall ? blockOf(100) : 0, seen = has && view((room - usual) / wide, (deep - usual) / wide);
      const better = has && tall ? Math.min(room - downTo(seen, wide), deep - need(seen, wide)) : space;
      const most = tall ? 150 : has ? 140 : 190; let size = Math.min(k.size('end', say(most))[2], k.size('proof', last(most))[2]);
      while (size > 57 && blockOf(size) > (size > 100 ? Math.min(space, better) : space)) size -= 2;

      const block = own ? 0 : blockOf(size), left = block + offer, y = TOP + (tall && has ? 12 : Math.max(0, END - TOP - left) / 2), foot = y + left;
      const area = { x: L, y: y + block, w: tall ? WIDE : w, h: high };
      const p = 1 - k.out(k.pr(t, start(button), start(button) + 0.4)), run = k.pr(t, start(marker), start(marker) + 0.7);
      const near = has ? 1 : k.lerp(0.97, 1, k.pr(t, k.from, k.to));  // the page moves very slowly. Without it the sentence comes nearer instead

      k.bg(c.paper); strip(c.paper, 'voice');
      k.type('end', { ...words, x: L + words.x, y: y + words.y, s: near }, say(size));
      k.type('proof', { ...words, x: L + words.x, y: y + (block - under(size) - k.size('proof', last(size))[1]) * near + words.y, s: near }, { ...last(size), marker: [run] });
      k.type('brand.url', { ...sender, x: L + sender.x, y: foot - (two ? SIGN + 60 : SIGN / 2) + sender.y, s: 1 }, url);
      k.logo({ ...sender, x: L + (two ? logo / 2 : w - logo / 2) + sender.x, y: foot - SIGN / 2 + sender.y, s: 1 }, SIGN);
      if (has) {
        const top = tall ? foot + G : Math.max(own ? TOP : y, y + (left - highOf(seen, wide)) / 2);
        const down = 70 * (1 - k.out(k.clamp(up.age / 0.6))) + DRIFT * (1 - k.pr(t, start(up), k.to));      // it comes up
        sheet(up, { x, y: top + down, w: wide, h: k.H - top }, seen, { p: 1, where: run });
      } else if (SHELF && !own) tiles(SHELF, SHOW.searched.length - 1, LIGHT);      // without a page what the product looks through fills the picture
      if (p > 0.005) blue(p, area, 'voice');
      if (p < 0.2) k.group({ ...on(button), x: L + area.w / 2 + button.x, y: area.y + high / 2 + button.y, s: pressed(tap.age) }, () => k.card(STILL, { w: area.w, h: high, fill: c.accent, r: 28 }, () => {
        k.type('brand.cta', { x: 54 - area.w / 2, y: 0, o: 1 - p / 0.2 }, cta); k.icon('arrow', w - 84 - area.w / 2, 0, 72, k.alpha(c.onAccent, 1 - p / 0.2));
      }));
      k.tap(L + w - 84, area.y + high / 2 + 10, tap.age / 0.5, c.onAccent);
    }

    // One part for each scene, and what a drawing of your own may need: the free part of the picture and the pieces that all parts are made of.
    return { ask, answer, proof, end, free: { L, R, TOP, B, DEEP, WIDE }, strip, blue, panel, tiles, desk, sheet, mark };
  },
};

// What several scenes have in common. One thing goes through the whole film: the four sources. Here stands how each of them looks as a card, as a row, as the open contract and as a lit tile, and the one card that holds the question first and then its answer.

// The four sources in the order in which the voice names them: their photo, the words in it, their sign, and their row in the list. The contracts are its first row, because the answer comes from there.
const SOURCES = [
  { photo: 'mails', name: 'E-Mails', number: '12.480', sign: 'mail', row: 1 },
  { photo: 'contracts', name: 'Verträge', number: '316', sign: 'doc', row: 0 },
  { photo: 'manuals', name: 'Handbücher', number: '87', sign: 'book', row: 2 },
  { photo: 'tables', name: 'Excel-Listen', number: '142', sign: 'table', row: 3 },
];
const FOUND = 1;                                                                                  // the contracts have the answer
const PHOTO = { high: 848, sign: [92, 92, 184, 184], name: 64, number: 138 };                     // of these four photos: how high they are, where the sign stands, and how large name and number are written

// The page of the contract, broken into short rows, so that its words get as large as those of the answer. Every row: how many rows it lies below the first one, and which words of the photo stand in it. The two marked rows have a little more air, because a line goes around them.
const PAGE = [2116, 3196], CLAUSE = [
  [0, '(2) Der Vertrag kann'], [1, 'von beiden Parteien'], [2.16, 'mit einer Frist von drei', 'Monaten#2'], [3.16, 'zum Ende eines Kalenderquartals'], [4.4, 'schriftlich gekündigt', 'werden'],
  [5.8, '(3) Das Recht zur'], [6.8, 'außerordentlichen Kündigung'], [7.8, 'aus wichtigem', 'Grund bleibt'], [8.8, 'unberührt'],
  [10.5, '§ 8 Vergütung'], [11.8, 'Die Vergütung richtet sich nach'], [12.8, 'der Preisliste in Anlage 2 und'], [13.8, 'wird quartalsweise im Voraus'],
];
const MARKED = [2, 3], WIDEST = 885, HIGH = 84, AIR = 11, SPACE = 16.5;                           // which rows are marked, how wide the longer one is, how high the marker is, how far it goes over the words, and the space between two words, all in pixels of the photo

// The papers under the cards, the lowest one first: which part of a photo, in its own pixels, how much larger it is drawn, the size of the sheet, and to which source it belongs.
const PAPERS = [
  { photo: 'list', of: [1600, 996], part: [40, 604, 1460, 392], z: 0.62, w: 960, h: 520, home: 3 },
  { photo: 'page', of: PAGE, part: [120, 190, 1960, 1010], z: 0.58, w: 1130, h: 900, home: 1 },
  { photo: 'mail', of: [1440, 248], part: [18, 14, 1400, 226], z: 0.62, w: 900, h: 700, home: 0 },
  { photo: 'page', of: PAGE, part: [120, 1827, 1960, 700], z: 0.58, w: 1130, h: 900, home: 1 },
  { photo: 'list', of: [1600, 996], part: [40, 408, 1460, 588], z: 0.66, w: 1040, h: 640, home: 2 },
];

export default {
  id: 'shared',
  draw(t, k) {
    const c = k.ctx, { color } = k, tall = k.format === 'tall', page = k.mode === 'page';
    const since = id => k.mo(id, t).age, rest = id => ({ ...k.mo(id, 1e6), o: 1 });               // since: how many seconds ago a movement has begun, below 0 before it. rest: where it ends
    const mix = (a, b, p) => a.map((v, i) => k.lerp(v, b[i], p)), around = ({ x, y }, w, h) => [x - w / 2, y - h / 2, w, h];          // a box is always left, top, width and height
    const part = (p, a, b) => k.clamp((p - a) / (b - a));                                         // the piece from a to b of something that goes from 0 to 1

    /** A card that is given by its box. What is drawn on it counts in pixels of the picture, and nothing of it goes beyond the card. */
    const sheet = ([x, y, w, h], { r = 44, fill = color.card, shadow = false, turn = 0, id } = {}, draw) => {
      const mid = { x: x + w / 2, y: y + h / 2 };
      k.card({ ...mid, s: 1, r: turn, o: 1, age: 9, id }, { w, h, r, fill, shadow }, draw && (() => k.group({ x: -mid.x, y: -mid.y }, draw)));
    };

    /** A colour that runs over what is there. What `draw` paints on it is seen only where the colour is already, so words change theirs exactly at its edge. It is no card: nothing has to fit into it, and the words still belong to what lies below it. */
    const flood = ([x, y, w, h], r, fill, draw) => { c.save(); c.beginPath(); c.roundRect(x, y, w, h, r); c.clip(); k.fill(x, y, w, h, 0, fill); draw?.(); c.restore(); };
    const ALL = [-90, -90, k.W + 180, k.H + 180];                                                 // where a new ground ends: so far outside that its round corners have left the picture

    /** The light ground of all scenes but one. Its light moves slowly, so the picture never stands quite still. On a page it ends before the edges of the picture, because the page goes on there. */
    const ground = () => {
      const [x, y] = k.pick([540, 1000], [1400, 560]), [far, high] = page ? [0, 0] : k.pick([190, 240], [260, 120]);
      k.bg(color.paper); k.glow(x + far * Math.sin(t * 0.8), y + high * Math.cos(t * 0.6), page ? k.pick(900, 700) : 1100, color.accent2, 0.24);
    };

    /** The first row of every scene: whose film it is, the product, and quietly behind its name that this is a demo. The sign (`sign`: how large) belongs to the light scenes in which one asks: all in white its "1" could not be read, and in the last scene the whole logo stands there. */
    const head = ({ dark = false, sign = dark ? 0 : 76, note = dark ? 0 : 1 } = {}) => {
      const m = rest('s01.head'), name = { size: 64, weight: 600, align: 'left', color: dark ? color.onNight : color.ink }, x = m.x + sign * 90 / 76;
      if (sign > 12) k.logo({ x: m.x + sign / 2, y: m.y }, sign, dark, true);
      k.type('product', { x, y: m.y }, name);
      if (note > 0) k.type('demo', { x: x + k.size('product', name)[0] + 24, y: m.y + 2, o: note }, { face: 'body', weight: 400, align: 'left', color: color.muted });          // a note without a size is as small as the brand allows
    };

    /** The papers. `place` says for each of them where it lies now. The two lowest ones lose their words when the cards spread over them: only ends of them would look out of the gaps, and the ring of the lens would cut them. */
    const papers = place => PAPERS.forEach(({ photo, of: [W, H], part: [x, y, pw, ph], z, w, h, home }, i) => {
      const o = i > 1 ? 1 : 1 - k.clamp(since('s01.far1') / 0.2);
      k.card(place(rest(`s01.paper${i + 1}`), home, i), { w, h, r: 16, shadow: true }, () => {
        if (o > 0) k.put(photo, -w / 2 + pw * z / 2, -h / 2 + 24 + ph * z / 2, pw * z, { crop: [x / W, y / H, pw / W, ph / H], o });
        k.fill(-w / 2, -h / 2, w, h, 0, k.alpha(color.paper, 0.6));                                 // quieter than the cards
      });
    });
    const SLID = 0.1;                                                                             // how far the papers have slid apart at the end of the first scene
    /** A paper that has slid away from the middle of the pile, by this share of its way. */
    const slid = (m, by) => { const mid = k.pick([540, 900], [1440, 590]); return { ...m, x: m.x + (m.x - mid[0]) * by, y: m.y + (m.y - mid[1]) * by, r: m.r * (1 + by * 2) }; };

    // ---- a source: its sign, its name and its number, all three cut out of the photo of the program

    /** Where the three stand: middle and size of the sign, then left edge, middle and size of name and number. On a card the number is large, as in the program: it says how much there is to search. */
    const SHAPES = {
      card: w => ({ sign: [0.215 * w, 0.215 * w, 0.25 * w], name: [0.092 * w, 0.475 * w, 0.125 * w], number: [0.092 * w, 0.665 * w, 0.215 * w] }),
      row: (w, h, long) => { const size = 20 + 0.24 * h; return { sign: [h / 2, h / 2, 0.62 * h], name: [h, h / 2, size], number: [w - 0.26 * h - long * size, h / 2, size] }; },
      tile: (w, h) => ({ sign: [w / 2, h / 2, 0.7 * Math.min(w, h)] }),
    };
    const small = 420, SHAPE = 0.9;                                                               // how wide the cards lie there at the end of the first scene, and how high a card is for its width
    /** Draws them at x, y, into a card that is as wide as `room` right now. `p` leads from one shape to another, each with its size: ['card', w]. `text`: the name is this text of the film, not a part of the photo. Both look the same, but only a text of the film counts as what the voice says. */
    const face = (i, [x, y, room = Infinity], from, to = from, p = 0, { text } = {}) => {
      const source = SOURCES[i], whole = k.put(source.photo, 0, 0, 1000, { o: 0 }), [L, T, W, H] = whole.at, z = H / PHOTO.high, box = what => (what === 'sign' ? PHOTO.sign.map((v, n) => v * z + [L, T, 0, 0][n]) : whole.box(source[what]));
      const long = box('number')[2] / z / PHOTO.number, [a, b] = [from, to].map(([shape, w, h]) => SHAPES[shape](w, h, long)), aside = k.clamp(p * 1.6), late = k.clamp((p - 0.2) / 0.6);          // name and number go sideways first, and the number up only after that, so none runs over the other
      c.save(); c.globalCompositeOperation = 'darken';                                            // only the ink counts, so the white around it covers nothing
      for (const what of text ? ['sign', 'number'] : ['sign', 'name', 'number']) {
        const [l, line, bw, high] = box(what), [u, bh] = what === 'number' ? [line + 0.12 * high, 0.76 * high] : [line, high], left = k.lerp(a[what][0], b[what][0], what === 'sign' ? p : aside), mid = k.lerp(a[what][1], b[what][1], what === 'number' ? late : p), size = k.lerp(a[what][2], b[what][2], p), wide = what === 'sign' ? size : bw / z * size / PHOTO[what];
        k.put(source.photo, x + (what === 'sign' ? left : Math.min(left, room * 0.96 - wide) + wide / 2), y + mid, wide, { crop: [(l - L) / W, (u - T) / H, bw / W, bh / H] });
      }
      c.restore();
      if (text) k.type(text, { x: x + a.name[0], y: y + a.name[1] }, { size: a.name[2], face: 'body', weight: 500, align: 'left', color: color.muted });
    };

    // ---- the headline of the first two scenes, and the lens that changes it

    const TOPIC = { size: k.pick(79, 68), weight: 500, from: 'top', align: 'left', color: color.muted }, WHERE = { size: k.pick(132, 112), from: 'top', align: 'left', color: color.ink };
    const lens = (x, y, r, wide) => { k.outline(x - r, y - r, r * 2, r * 2, r, color.accent, wide); k.line([[x + r * 0.76, y + r * 0.76], [x + r * 1.34, y + r * 1.34]], 1, wide * 1.7, color.accent); };
    const GLASS = { r: 232, text: k.pick(128, 112), zoom: 1.1 };                                  // how large the lens is over the cards and over the headline, and how much larger it shows what lies below it
    /** Where the lens rests on a card: sign, name and number lie inside of its ring. */
    const spot = m => { const a = m.r * Math.PI / 180, [x, y] = [-0.068 * small, -0.012 * small]; return [m.x + x * Math.cos(a) - y * Math.sin(a), m.y + x * Math.sin(a) + y * Math.cos(a), GLASS.r]; };
    /** The way of the lens through both scenes, in one go: to the mails, over to the contracts, up to the end of the question, back along it to its beginning, and down to its place in the field, where it is the sign of the search. Gives back its middle, its radius, how far it has run along the question (`run`), how far it has come down (`down`), and where the old words end and the new ones begin (`edge`): never far from its middle, but at both ends of the line the lens stops earlier, so that it stays in the picture. A page does not draw the headline, so there it goes from the contracts to the field at once. */
    const way = () => {
      const look = since('s01.lens'), sort = since('s02.sort'), from = rest('s01.lens'), line = rest('s01.where'), late = page ? 0 : 0.4, run = page ? 0 : k.calm(sort / 0.42), down = k.calm((sort - late) / 0.4), end = line.x + k.size('where', WHERE)[0] + GLASS.text * 0.1;
      const ends = [[look / 0.42, spot(rest('s01.far1'))], [(look - 0.82) / 0.42, spot(rest('s01.far2'))], [page ? 0 : (sort + 0.3) / 0.3, [Math.min(end, k.W - GLASS.text * 1.34 - 28), line.y + k.pick(6, 4), GLASS.text]]];
      const [x, y, r] = ends.reduce((at, [p, to]) => mix(at, to, k.calm(p)), [from.x, from.y, GLASS.r]);
      return [k.lerp(k.lerp(x, GLASS.text + 14, run), SIGN[0], k.calm((sort - late) / 0.34)), k.lerp(y, SIGN[1], down), k.lerp(r, 25, down), run, down, k.lerp(end, line.x - 4, run)];
    };
    /** What one sees through the lens. `draw` paints it once more, and this shows it larger and only inside of the ring. */
    const through = (x, y, r, draw) => { c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.clip(); k.group({ x: x * (1 - GLASS.zoom), y: y * (1 - GLASS.zoom), s: GLASS.zoom }, draw); c.restore(); };
    /** The question stands there from the first picture. Where the lens has run over it there is the way to the answer, on the same line and as large. Then this line goes up and makes room for the field. */
    const title = () => {
      const [, , , run, down, edge] = way(), from = rest('s01.where'), one = k.mo('s02.one', t), half = (left, right, draw) => { c.save(); c.beginPath(); c.rect(left, 0, right - left, k.H); c.clip(); draw(); c.restore(); };
      if (run < 1) half(0, run > 0 ? edge : k.W, () => { k.type('topic', rest('s01.topic'), TOPIC); k.type('where', from, WHERE); });
      if (run > 0) half(run < 1 ? edge : 0, k.W, () => k.type('one', { ...one, x: from.x, y: k.lerp(from.y, one.y, down) }, WHERE));
    };

    // ---- light

    /** The light around something that shines, and light only adds. It is the shadow of a shape far outside of the picture. A canvas does not make a shadow smaller with the picture, so this does it: the light is the same in the studio, on the page and in the film. */
    const shine = ([x, y, w, h], r, blur, o) => {
      if (o <= 0) return;
      const m = c.getTransform(), z = Math.hypot(m.a, m.b), far = 6000;
      c.save(); c.globalCompositeOperation = 'lighter'; c.shadowColor = k.alpha(color.accent, o); c.shadowBlur = blur * z; c.shadowOffsetX = far * z; k.fill(x - far, y, w, h, r, color.night); c.restore();
    };
    /** A pane with a lamp behind it: a tile, a window, a slot of a server. `p`: how much light it has. The light comes from above. On it can stand the sign of a source, in the middle or `at` a place of it. */
    const pane = ([x, y, w, h], r, p, { source, at = [w / 2, h / 2, Math.min(w, h) * 0.6], bright = 1, dark = true } = {}) => {
      if (dark) k.fill(x, y, w, h, r, k.alpha(color.onNight, 0.1)); if (p <= 0) return;
      if (dark) shine([x, y, w, h], r, 56, 0.8 * p * bright);
      flood([x, y, w, h], r, k.alpha(color.accent, p * bright), () => k.glow(x + w / 2, y + h * 0.05, Math.max(w, h) * 1.1, color.accent2, 0.95 * p * bright));
      if (source !== undefined) k.icon(SOURCES[source].sign, x + at[0], y + at[1], at[2], k.alpha(color.onNight, p));
    };

    // ---- the open contract: its own page. All of its words are cut out of the photo, only the marker and the line around them are drawn

    /** The yellow with which the program marks. It is a piece of the photo too, so it is exactly that yellow. y is its middle, and it comes from the left. */
    const band = (x, y, w, h, p) => {
      if (p <= 0) return;
      const long = Math.min(1100, w * 1.2); c.save(); c.beginPath(); c.roundRect(x, y - h / 2, w * k.clamp(p), h, h * 0.15); c.clip();
      c.translate(x + w / 2, y); c.scale(1, h * long / w * 0.6); k.put('page', 0, 0, w, { crop: [210 / PAGE[0], 1322 / PAGE[1], long / PAGE[0], 2 / PAGE[1]] }); c.restore();
    };
    /** How the contract is laid out on its sheet: width, left margin, height of the head, how far the first row stands below the upper edge, from row to row, and how large the words are. In the wide picture the head names the paragraph as well (`about`: where it stands and how large). */
    const LAID = tall ? { w: 950, pad: 48, top: 100, first: 134, step: 70, z: 0.8 } : page ? { w: 840, pad: 50, top: 104, first: 205, step: 87, z: 0.84 } : { w: 840, pad: 50, top: 206, first: 293, step: 87, z: 0.84, about: [146, 0.72] };
    /** Draws it into a box. If that is not as wide as it is laid out, everything in it is smaller. `mark`: how far the marker has come. `named`: with the name of the document. `plain`: only with the heading that stands on the page itself. `ends`: the sheet ends in the picture, so its last rows get paler and paler, because the page goes on. Gives back the box of the line around the marked words. */
    const contract = ([x, y, w, h], { w: wide, pad, top, first, step, z, about, plain, ends }, { mark = 1, named = 1, o = 1 } = {}) => {
      const s = w / wide, low = Math.min(h, page ? h : k.H - y) / s - 32;                         // low: only whole rows, none that the edge of the sheet or of the picture would cut
      if (o > 0) k.group({ x, y, s, o }, () => {
        const photo = k.put('page', PAGE[0] / 2, PAGE[1] / 2, PAGE[0], { o: 0 });
        const piece = (words, left, mid, size) => { const [l, u, ww, hh] = photo.box(words); return k.put('page', left + ww * size / 2, mid, (ww + 6) * size, { crop: [(l - 3) / PAGE[0], (u - 3) / PAGE[1], (ww + 6) / PAGE[0], (hh + 6) / PAGE[1]] }); };
        if (named > 0 && !plain) k.type('found', { x: pad, y: about ? 62 : top / 2, o: named }, { size: 56, face: 'body', weight: 600, align: 'left', color: color.ink });
        if (about) piece('§ 7 Laufzeit und Kündigung', pad, ...about);
        k.fill(0, top - 3, wide, 3, 0, k.alpha(color.ink, 0.12));
        CLAUSE.forEach(([line, ...words], i) => {
          const mid = first + line * step, n = MARKED.indexOf(i), come = n < 0 ? 0 : k.clamp(mark * MARKED.length - n); if (mid > low) return;
          const sizes = words.map(some => photo.box(some)[2]), all = sizes.reduce((a, b) => a + b + SPACE) + 2 * AIR; band(pad - AIR * z, mid, all * z, HIGH * z, come);
          c.save(); c.globalCompositeOperation = 'darken'; c.globalAlpha *= i > MARKED[1] + 1 ? 0.42 * (ends ? k.clamp((low + 40 - mid) / 220) : 1) : 1;          // only the ink counts, and what does not belong to the sentence steps back
          let left = 0; words.forEach((some, j) => {
            const from = pad + left * z, long = sizes[j]; left += long + SPACE; if (n < 0) return piece(some, from, mid, z);
            c.save(); c.beginPath(); c.rect(from - 1, mid - 38 * z, long * z + 2, 76 * z); c.clip(); piece(some, from, mid, z).marker(some, k.clamp((come * all - AIR - left + long + SPACE) / long)); c.restore();          // seen only a little inside of its edges, because nothing of the yellow may be left there before the marker comes
          });
          c.restore();
        });
      });
      return [x + (pad - AIR * z - 14) * s, y + (first + CLAUSE[MARKED[0]][0] * step - HIGH * z / 2 - 14) * s, ((WIDEST + 2 * AIR) * z + 28) * s, (step + HIGH * z + 28) * s];
    };
    /** The line around a box, as points: once around with the clock, from a point on its upper side (0) or on its left side (3). */
    const ring = ([x, y, w, h], point, side, r = 20) => {
      const arc = (cx, cy, from) => Array.from({ length: 7 }, (_, i) => { const a = (from + i * 15) * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; }), corners = [arc(x + w - r, y + r, -90), arc(x + w - r, y + h - r, 0), arc(x + r, y + h - r, 90), arc(x + r, y + r, 180)];
      return [point, ...[0, 1, 2, 3].flatMap(i => corners[(side + i) % 4]), point];
    };
    /** Where the contract lies in the last scene, and how it is laid out there. It comes there at the end of the scene before. In the tall picture it is the same sheet and goes on below the lower edge. There the app covers it with its own texts, so it has no words of the film on it. */
    const last = { box: around(rest('s05.source'), ...k.pick([950, 720], [710, 816])), laid: tall ? { ...LAID, plain: true, about: [50, 0.78] } : { w: 710, pad: 45, top: 100, first: 156, step: 76, z: 0.7, ends: true } };

    // ---- the list of the sources, from the moment in which the pile sorts itself until its tiles leave for the next scene

    const LIST = k.pick({ w: 950, h: [180, 180], gap: [24, 24] }, { w: 840, h: [page ? 127 : 134, 170], gap: [24, 29.33] }), UP = rest('s03.open').y, grown = page ? 0 : k.calm(since('s02.grow') / 0.45);          // when the headline has left, the list of the wide picture grows into its place, like the card beside it
    const rowAt = n => { const m = rest('s02.sort'), [h, gap] = [LIST.h, LIST.gap].map(([a, b]) => k.lerp(a, b, grown)); return [m.x - LIST.w / 2, (tall ? m.y : k.lerp(m.y, UP, grown)) + n * (h + gap), LIST.w, h]; };
    const OPEN = [rowAt(0)[0], page && !tall ? rowAt(0)[1] : UP, LIST.w, page ? k.pick(910, 670) : k.H + 60 - UP];          // the sheet with the open contract. In the film it goes on below the lower edge of the picture
    /** Where the four tiles stand beside each other when the light goes out. */
    const tile = i => { const m = rest('s03.close'), size = k.pick(168, 150), step = size + k.pick(42, 36); return [m.x + (i - 1.5) * step - size / 2, m.y - size / 2, size, size]; };
    /** Where source i is now, and how far it has come: from the card to its row (`sorted`), the contracts from there to the open page (`up`), and all four to their tiles (`shut`). */
    const place = i => {
      const { row } = SOURCES[i], found = i === FOUND, far = rest(`s01.far${i + 1}`), sorted = k.calm((since('s02.sort') - row * 0.035) / 0.46), up = found ? k.calm(since('s03.open') / 0.5) : 0, shut = page ? 0 : k.clamp(found ? since('s03.close') / 0.4 : (since('s03.close') - 0.1 - i * 0.02) / 0.34);
      const now = mix(mix(around(far, small, small * SHAPE), rowAt(row), sorted), OPEN, up); if (!found && !page && since('s03.close') > 0) { now[0] += 60; now[2] -= 120; }          // below the open page they get narrower unseen, so none looks out beside it when it closes
      const [aside, line] = found ? [k.calm(shut), k.calm(shut)] : [k.calm(shut / 0.65), k.calm((shut - 0.3) / 0.7)];          // the open page gets small as a whole. Each of the others goes over its own place in the line first, and then up or down into it, so none covers another
      return { box: now.map((v, n) => k.lerp(v, tile(i)[n], n % 2 ? line : aside)), turn: far.r * (1 - sorted), sorted, up, shut };
    };
    /** Draws all four, the contracts last, so that their page covers the other rows when it opens. Below the open page nothing is left of them, not even a shadow beside it, and when it closes they come out from below it as lit tiles already. Gives back the box of the line around the marked words. */
    const sources = () => {
      const pressed = since('s02.press'), covered = part(place(FOUND).up, 0.5, 1), closes = !page && since('s03.close') > 0; let frame;
      for (const i of [0, 2, 3, FOUND]) {
        const { box, turn, sorted, up, shut } = place(i), { row } = SOURCES[i], found = i === FOUND, comes = closes && !found; if (!found && !comes && covered >= 1) continue;
        const on = pressed - 0.18 - (3 - row) * 0.14, lit = k.clamp(on / 0.06) * (found ? 1 : 1 - k.clamp((on - 0.14) / 0.1)), pale = found ? 0 : 0.55 * k.calm((on - 0.14) / 0.3);          // the light goes up from source to source and stays on the contracts. Where it has found nothing the row gets pale
        k.group({ x: 0, y: 0, o: found || comes ? 1 : 1 - covered }, () => sheet(box, { r: k.lerp(k.lerp(k.lerp(30, 26, sorted), 44, up), 34, shut), fill: comes ? color.accent : color.card, shadow: true, turn, id: 's02.sort' }, () => {
          if (up < 0.4 && !comes) k.group({ x: 0, y: 0, o: 1 - part(up, 0.05, 0.35) }, () => face(i, box, ['card', small], ['row', LIST.w, rowAt(row)[3]], sorted));
          if (up > 0.25 && shut < 0.2) frame = contract(box, LAID, { mark: k.clamp(since('s03.marked') / 0.9), o: part(up, 0.25, 0.65) * (1 - part(shut, 0, 0.2)) });          // the words leave before the blue comes, because yellow under blue is olive
          if (!comes) k.fill(...box, 0, k.alpha(color.paper, pale));
          k.group({ x: 0, y: 0, o: lit * (1 - part(up, 0.3, 0.8)) }, () => k.outline(box[0] + 4, box[1] + 4, box[2] - 8, box[3] - 8, 23, color.accent, 8));
          if (shut > 0 || comes) { const [a, b] = ['row', 'tile'].map(shape => SHAPES[shape](box[2], box[3], 0).sign), at = found ? b : mix(a, b, shut); pane(box, 0, found ? part(shut, 0.1, 0.4) : 1, { source: i, at: [at[0], at[1], at[2] * 0.86], dark: false }); }
        }));
      }
      return frame;
    };

    // ---- one card for the question and its answer. The question stands on it from the first letter to the end of the scene. The card grows once, then the blue of the pressed button grows over it with the answer, and later it draws together into the "1"

    const asks = rest('s02.typing'), still = page && !tall, seat = rest('s02.field'), field = around({ x: seat.x, y: seat.y - (still ? 14 : 0) }, ...k.pick([950, 356], [780, still ? 580 : 608])), high = still ? field[1] : rest('s02.grow').y, down = asks.y - field[1];          // still: on a wide page the words of the page stand above the card and its note below it, so there it is a little lower and does not grow, and the answer stands lower on it, below the three rows of the question. high: its upper edge when it has grown. down: how far the first row of the question stands below that edge
    const CHIP = around({ x: rest('s03.mark').x, y: rest('s03.mark').y + (still ? 74 : 0) }, 70, 70), BUTTON = around(rest('s02.press'), 340, 112), SIGN = [asks.x + 28, BUTTON[1] + 54], ASK = { size: 56, weight: 500, ...k.pick({ w: 800, leading: 1.2 }, { w: 690, leading: page ? 1.2 : 1.36 }) };
    const LARGE = k.pick(196, 156), SECOND = 0.443, BELOW = k.pick(0.71, 0.763), foot = still ? CHIP[1] + 100 : k.pick(809, 862);          // how large the number is when it has the blue for itself. Its second row is always smaller by the same share, and stands as far below it. foot: where the card ends beside the open contract
    const desk = () => {
      const open = k.calm(since('s02.field') / 0.34), leaves = page ? 0 : k.clamp(since('s03.close') / 0.12); if (open <= 0 || leaves >= 1) return;
      const press = k.clamp(since('s02.press') / 0.5), sunken = 1 - 0.06 * Math.sin(Math.PI * k.clamp((press - 0.15) / 0.5)), typed = k.clamp(since('s02.typing') / 1.25), up = k.calm(since('s02.grow') / 0.45), blue = k.calm(since('s02.answer') / 0.5);
      const less = k.calm(since('s03.room') / 0.5), gone = since('s03.mark'), sunk = k.calm(gone / 0.34), drawn = k.calm((gone - 0.18) / 0.28), top = k.lerp(field[1], high, up), box = [field[0], top, field[2], k.lerp(field[1] + field[3], foot, less) - top];
      const alone = rest('s02.answer'), second = rest('s03.quarter'), [lower, deeper] = still ? [52, 44] : [0, 0], both = k.calm((since('s03.quarter') + 0.1) / 0.4), s = k.lerp(1, rest('s03.room').s, less), low = k.lerp(second.y + deeper, CHIP[1] + 35, less), line = k.lerp(k.lerp(alone.y + lower, second.y + deeper - BELOW * LARGE, both), low - BELOW * LARGE * s, less), marked = k.clamp(since('s03.marked') / 0.9);          // low and line: where the second and the first row of the answer stand
      /** All words of the card: once in dark letters on white, and once in white ones on the blue, which shows them only where it is. The answer comes out of the button. */
      const words = on => {
        for (const [ink, o] of on ? [[color.onAccent, 0.85]] : [[color.muted, 1], [color.ink, 1 - up]]) k.group({ x: asks.x, y: top + down, o }, () => k.typed('question', typed, 0, 0, ASK.w, { ...ASK, color: ink }));
        const months = { size: LARGE, align: 'left', color: on ? color.onAccent : color.ink }, quarter = { ...months, size: LARGE * SECOND }, late = k.mo('s03.quarter', t), out = mix(BUTTON, box, blue), pad = k.lerp(26, alone.x - field[0], blue);
        if (!on) [['months', months, line, 28], ['quarter', quarter, low, 22]].forEach(([id, style, y, air], n) => band(alone.x - 12, y, k.size(id, style)[0] * s + 24, 0.7 * style.size * s + air, marked * 2 - n));
        k.group({ x: blue < 1 ? out[0] + pad : alone.x, y: k.lerp(BUTTON[1] + 56, line, blue), s: blue < 1 ? (out[2] - 2 * pad) / k.size('months', months)[0] : s, o: part(blue, 0.1, 0.3) }, () => k.type('months', { x: 0, y: 0 }, months));          // while the button grows the answer always fills its width
        k.group({ x: alone.x, y: low + late.y - second.y, s, o: late.o }, () => k.type('quarter', { x: 0, y: 0 }, quarter));
      };
      const knob = { x: BUTTON[0] + 170, y: BUTTON[1] + 56 }, [gx, gy] = way();
      // the card opens out of the lens and comes down with it, and all of it at once: at every moment it is a whole field, only smaller. And all of it leaves before it gets dark
      k.group({ x: gx - SIGN[0] * open, y: gy - SIGN[1] * open, s: open, o: 1 - leaves }, () => sheet(box, { shadow: true, id: 's02.field' }, () => {
        if (blue < 1 || sunk > 0) words(false);
        // first the button, then the whole card, and at the end the "1"
        const [x, y, w, h] = mix(around(knob, 340 * sunken, 112 * sunken), box, blue), full = [k.lerp(x, CHIP[0], drawn), k.lerp(y, CHIP[1], sunk), k.lerp(w, CHIP[2], drawn), k.lerp(h, CHIP[3], sunk)];          // the blue sinks first, so the words change row by row, and then it gets as narrow as the "1"
        flood(full, k.lerp(k.lerp(32, 44, blue), 20, sunk), color.accent, () => {
          if (blue > 0 && drawn < 1) k.glow(box[0] + box[2] * k.lerp(-0.3, 1.25, k.clamp((t - k.at('quarter') + 1.3) / 2.1)), box[1] + box[3] * 0.62, box[2] * 0.75, color.accent2, 0.6 * blue * (1 - sunk));          // a light goes slowly over the blue while one reads the answer
          k.group({ ...knob, s: sunken, o: 1 - part(blue, 0, 0.1) }, () => {
            k.type('askbutton', { x: -38, y: 0 }, { size: 62, face: 'body', weight: 600, color: color.onAccent });
            k.icon('arrow', 114, 0, 54, color.onAccent);
            k.group({ x: 114, y: 0, s: 0.6 }, () => k.tap(0, 0, press, color.onAccent));             // on the arrow, like at the end of the film: its ring stays inside of the button and runs through none of its letters
          });
          if (blue > 0 && drawn < 1) words(true);
          k.type('mark', { x: CHIP[0] + 35, y: CHIP[1] + 35, o: part(drawn, 0.6, 1) }, { size: 56, face: 'body', weight: 700, color: color.onAccent });
        });
      }));
    };

    return { SOURCES, FOUND, SHAPE, small, since, rest, part, mix, around, sheet, flood, ALL, ground, head, papers, slid, SLID, lens, way, through, title, face, shine, pane, contract, ring, last, tile, place, sources, desk, CHIP, OPEN };
  },
};

// One place: the pile sorts itself into its four sources, and then one field stands above them, with the lens as its sign. The question is typed and sent, a light goes over the sources, and the one that has the answer opens: its card becomes the page of the contract.
const CARDS = ['mails', 'contracts', 'manuals', 'tables'], WORDS = [['E-Mails', '12.480'], ['Verträge', '316'], ['Handbücher', '87'], ['Excel-Listen', '142']];
const SHAPE = 649 / 710, SIGN = [92, 92, 184, 184];                                              // of the photo of a card: the part that s01 shows of it, and in its own pixels where the sign stands
const PAPERS = [                                                                               // the papers of s01, the lowest one first, to which source each of them belongs, and how much of it is its first line
  { photo: 'list', part: [40, 604, 1460, 392], z: 0.62, w: 960, h: 520, home: 3, line: 190 },
  { photo: 'page', part: [120, 190, 1960, 1010], z: 0.58, w: 1130, h: 900, home: 1, line: 170 },
  { photo: 'mail', part: [18, 14, 1400, 226], z: 0.62, w: 900, h: 700, home: 0, line: 132 },
  { photo: 'page', part: [120, 1827, 1960, 700], z: 0.58, w: 1130, h: 900, home: 1, line: 170 },
  { photo: 'list', part: [40, 408, 1460, 588], z: 0.66, w: 1040, h: 640, home: 2, line: 190 },
];
const SIZE = { page: [2116, 3196], list: [1600, 996], mail: [1440, 248] };
const SPOT = [200, 338], ZOOM = 1.15;                                                          // where the lens rests on the contracts and how much larger it shows them, as in s01
const LOWER = [[70, 320], [0, 290]];                                                           // on a page the two upper papers lie further down, as in s01

// ---- The page of the contract. These lines are the same in s02, s03 and s05, because a scene imports nothing: it is one page, broken into lines once, and all of its words have one size.
// Every row: how far it lies under the first row of paragraph 7 (2), and which words of the photo stand in it. All in pixels of the photo
const PAGE = [
  [-593, '§ 7 Laufzeit und Kündigung'], [-460, '(1) Der Vertrag beginnt am'], [-356, '01.01.2024 und wird für eine'], [-252, 'Laufzeit von 12 Monaten'], [-148, 'geschlossen'],
  [0, '(2) Der Vertrag kann'], [104, 'von beiden Parteien'], [208, 'mit einer Frist von drei', 'Monaten#2'], [312, 'zum Ende eines Kalenderquartals'], [416, 'schriftlich gekündigt', 'werden'],
  [564, '(3) Das Recht zur'], [668, 'außerordentlichen Kündigung'], [772, 'aus wichtigem', 'Grund bleibt'], [876, 'unberührt'],
  [1065, '§ 8 Vergütung'], [1198, 'Die Vergütung richtet sich nach'], [1302, 'der Preisliste in Anlage 2 und'], [1406, 'wird quartalsweise im Voraus'],
];
const WIDEST = 885, MARKED = [208, 312], PAD = 11;                                               // the longest row, the two that are marked, and how far the marking goes over its words at both ends
/** Draws it: x is where its rows begin, y the middle of the first row of (2), z its size. `tone` says how dark a row is, `mark` how far the yellow has come. Gives back the place around the marked words. */
function contract(k, x, y, z, tone = () => 1, mark = 1) {
  const c = k.ctx, W = 2116, H = 3196, sheet = k.put('page', W / 2, H / 2, W, { o: 0 });
  for (const [down, ...words] of PAGE) {
    const o = tone(down), v = y + down * z; if (o <= 0) continue;
    let next = 0; const list = words.map(some => { const [l, t, w, h] = sheet.box(some), sign = some.startsWith('§') ? 50 : 0, to = next; next += w + sign + 16.5; return [l - sign, t, w + sign, h, to]; }), long = next - 16.5;          // a sign is no word, so box() begins after it
    const left = x - PAD * z, wide = (long + 2 * PAD) * z, high = 84 * z, come = MARKED.includes(down) ? k.clamp(mark * 2 - MARKED.indexOf(down)) : 1;
    c.save();
    if (MARKED.includes(down) && come > 0) {                                                       // the yellow of the photo itself, from above its letters, as one piece
      c.save(); c.beginPath(); c.roundRect(left, v - high / 2, wide * come, high, 12 * z); c.clip();
      c.translate(left + wide / 2, v); c.scale(1, 6); k.put('page', 0, 0, wide, { crop: [230 / W, 1322 / H, wide / z / W, 14 / H], o }); c.restore();
    }
    c.globalCompositeOperation = 'darken';                                                         // only the ink counts: the white and the yellow around the words disappear in what lies there already
    for (const [l, t, w, h, to] of list) k.put('page', x + (to + w / 2) * z, v, (w + 6) * z, { crop: [(l - 3) / W, (t - 3) / H, (w + 6) / W, (h + 6) / H], o });
    if (come < 1) for (const [mode, color] of [['multiply', 'rgb(255,0,0)'], ['color', 'rgb(128,128,128)'], ['color-dodge', 'rgb(179,179,179)'], ['screen', 'rgb(0,10,27)']]) {          // where the yellow has not come yet only the red of the photo counts, because in it the yellow is white. It becomes grey, as light as before, and gets the blue of the ink
      const m = c.getTransform(), [l, t, r, b] = [m.a * (left + wide * come) + m.e, m.d * (v - high / 2 - 2) + m.f, m.a * (left + wide + 6 * z) + m.e, m.d * (v + high / 2 + 2) + m.f].map(Math.round);          // on whole pixels, otherwise its edge would show
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = mode; k.fill(l, t, r - l, b - t, 0, color); c.restore();
    }
    c.restore();
  }
  return [x - PAD * z, y + (MARKED[0] - 42) * z, (WIDEST + 2 * PAD) * z, (MARKED[1] - MARKED[0] + 84) * z];
}

export default {
  id: 's02',
  draw(t, k) {
    const at = k.from, c = k.ctx, tall = k.format === 'tall', page = k.mode === 'page', small = k.pick(430, 400), [CW, CH] = k.pick([464, 163], [770, 117]);          // small: as in s01, because nothing jumps in the cut
    const far = CARDS.map((_, i) => k.mo(`s01.far${i + 1}`, t)), src = CARDS.map((_, i) => k.mo(`s02.src${i + 1}`, t)), go = [0.08, 0.1, 0.02, 0.04].map(late => k.spring(t - at - late, 2.4, 0.95));          // the lower cards leave first, so none goes over the words of another

    // when the question is sent, a light goes from source to source. It stays on the contracts, and for a moment they are the only ones that have it
    const press = k.pr(t, at + 2.65, at + 3.15), down = 1 - 0.06 * Math.sin(Math.PI * k.clamp((press - 0.15) / 0.5)), begin = at + 2.88, open = k.mo('s02.open', t), up = k.spring(open.age, 1.7, 0.9);
    const lit = CARDS.map((_, i) => { const on = begin + i * 0.13; return k.pr(t, on, on + 0.06) * (i === 1 ? 1 : 1 - k.pr(t, on + 0.12, on + 0.22)); }), dim = 0.45 * k.calm(k.pr(t, at + 0.75, at + 1.25)), back = k.calm(open.age / 0.22);

    k.bg(k.color.paper);
    const light = k.calm(k.pr(t, at, at + 0.8));
    k.glow(k.lerp(k.pick(540, 1440), k.pick(540, 1500), light), k.lerp(k.pick(900, 540), k.pick(1200, 540), light), k.lerp(k.pick(page ? 1040 : 1100, 1000), 1100, light), k.color.accent2, 0.24);

    // On a phone the page writes its note above the picture. So that it stands free there, the sorted things go a little down
    k.group({ x: 0, y: page && tall ? 70 * k.calm(k.pr(t, at, at + 0.5)) : 0 }, () => {
      // the papers: in the tall picture they become a tidy row of sheets that runs off the lower edge. In the wide one each of them goes into its source
      const mid = k.pick([540, 960], [1440, 540]), pushed = 0.086;                      // as far apart as at the end of s01
      const papers = () => PAPERS.forEach(({ photo, part: [x, y, pw, ph], z, w, h, home, line }, i) => {
        const p = k.calm(k.pr(t, at + 0.02 + i * 0.03, at + k.pick(0.5, 0.36) + i * 0.03)), m = k.mo(`s01.paper${i + 1}`, t), [dx, dy] = (page && !tall && LOWER[i]) || [0, 0], X = m.x + dx, Y = m.y + dy, [W, H] = SIZE[photo]; if (p >= 1 && !tall) return;
        const from = { x: X + (X - mid[0]) * pushed, y: Y + (Y - mid[1]) * pushed, r: m.r * (1 + pushed * 2) }, s = tall ? (0.9 + i * 0.025) * 950 / w : 0.1;
        const goal = tall ? { x: 540, y: 1290 + i * 112 + h * s / 2 + (page ? 1000 : 700) * k.calm(open.age / 0.36) } : { x: src[home].x - CW / 2 + 66, y: src[home].y };
        k.card({ ...m, x: k.lerp(from.x, goal.x, p), y: k.lerp(from.y, goal.y, p), r: k.lerp(from.r, 0, p), s: k.lerp(m.s, s, p), o: tall ? 1 : 1 - k.clamp((p - 0.3) / 0.4) }, { w, h, fill: k.color.card, r: 16, shadow: true }, () => {
          k.put(photo, -w / 2 + pw * z / 2, -h / 2 + 24 + ph * z / 2, pw * z, { crop: [x / W, y / H, pw / W, ph / H] });
          k.fill(-w / 2, -h / 2 + 24 + line * z, w, h, 0, k.color.card, tall ? p : 0);               // in the row every sheet shows one whole line, and nothing that is cut
          k.fill(-w / 2, -h / 2, w, h, 0, k.alpha(k.color.paper, 0.45));
        });
      });

      /** A source: sign, name and number stand one below the other as in s01, and go beside each other. All three come from the photo of its card. `left` and `top`: its corner */
      const flat = k.pick({ sign: [70, 0, 96], name: [140, -39, 0.8], number: [140, 29, 0.5] }, { sign: [65, 0, 78], name: [132, 0, 0.88], number: [0, 0, 0.5] });
      const face = (i, left, top, w, h, g, o = 1) => {
        const z0 = small / 710, sheet = k.put(CARDS[i], 582, 424, 1164, { o: 0 }), [name, number] = WORDS[i].map(x => sheet.box(x)), [nx, ny, nz] = flat.number, last = [nx || w - 40 - number[2] * nz, ny, nz];          // in the wide picture the number hangs on the right edge of its card
        const piece = ([l, t, pw, ph], [x, y, z], p, fast, show = 1) => {                            // only its ink counts, so that no pale piece of the photo shows while the card fades
          const s = k.lerp(z0, z, p); if (show > 0) k.put(CARDS[i], left + k.lerp((l - 4) * z0, x, k.clamp(p * fast)) + pw * s / 2, k.lerp(top + (t + ph / 2 - 4) * z0, top + h / 2 + y, k.clamp(p * 1.35)), pw * s, { crop: [l / 1164, t / 848, pw / 1164, ph / 848], o: o * show });
        };
        c.save(); c.globalCompositeOperation = 'darken';
        piece(SIGN, [flat.sign[0] - flat.sign[2] / 2, flat.sign[1], flat.sign[2] / 184], g, 1);
        if (tall) { piece(name, flat.name, g, 2.5); piece(number, last, g, 2); }
        else for (const [p, show] of [[0, 1 - g / 0.16], [1, (g - 0.74) / 0.2]]) { piece(name, flat.name, p, 1, k.clamp(show)); piece(number, last, p, 1, k.clamp(show)); }          // here the cards go over each other, so their words go before that and are back when they lie apart
        c.restore();
      };
      const corner = 48 * small / k.pick(700, 760), round = g => k.lerp(corner, 28, g);
      const source = i => {
        const g = go[i], w = k.lerp(small, CW, g), h = k.lerp(small * SHAPE, CH, g), z = k.lerp(small / k.pick(640, 700), 1, k.clamp(g));          // z: the scale that the card has in s01, because its shadow is as large as its scale
        const m = { x: k.lerp(far[i].x, src[i].x, g), y: k.lerp(far[i].y, src[i].y, g), r: far[i].r * (1 - g), s: z * (1 + 0.02 * lit[i]) * (i === 1 ? 1 : 1 - 0.06 * back), o: i === 1 ? 1 : 1 - back, age: 9, id: `s02.src${i + 1}` };
        k.card(m, { w: w / z, h: h / z, fill: k.color.card, r: round(g) / z, shadow: true }, () => k.group({ x: 0, y: 0, s: 1 / z }, () => {
          face(i, -w / 2, -h / 2, w, h, g);
          k.fill(-w / 2, -h / 2, w, h, 0, k.alpha(k.color.paper, dim * (1 - lit[i])));
          k.group({ x: 0, y: 0, o: lit[i] }, () => k.outline(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 24, k.color.accent, 8));
        }));
      };
      const cut = t - at < 0.1;                                                                    // right after the cut they lie on each other as in s01, then the contracts come on top
      papers(); (cut ? [0, 1, 2, 3] : [0, 2, 3]).forEach(source);

      // the source that has the answer opens: its card becomes the page itself, and what stood on it becomes the head of the page
      if (!cut && up <= 0) source(1);
      else if (!cut) {
        const to = k.pick([65, 898, 1015, page ? 1908 : 1960], [1030, 330, 1800, page ? 1010 : 1230]), [l, u, r, d] = [src[1].x - CW / 2, src[1].y - CH / 2, src[1].x + CW / 2, src[1].y + CH / 2].map((v, i) => k.lerp(v, to[i], up));
        const w = r - l, h = d - u, left = -w / 2, top = -h / 2, head = k.pick(82, 96), z = k.pick(0.7, page ? 0.483 : 0.62) * w / (to[2] - to[0]), row = k.lerp(CH, head, k.clamp(up)), paper = k.pr(up, 0.2, 0.5), first = top + row + 701 * z;          // on a page the sheet ends inside of the window, and nothing is marked until its words speak of it
        k.card({ x: (l + r) / 2, y: (u + d) / 2, s: 1, r: 0, o: 1, age: 9, id: 's02.open' }, { w, h, fill: k.color.card, r: k.lerp(28, 44, k.clamp(up)), shadow: true }, () => {
          if (paper > 0) contract(k, -WIDEST * z / 2, first, z, down => paper * (!page ? 1 : down > 416 ? 0 : k.clamp((h / 2 - 20 - first - down * z) / 24)), page ? 0 : 1);
          k.fill(left, top, w, row, 0, k.color.card);
          k.fill(left, top + row - 3, w, 3, 0, k.alpha(k.color.ink, 0.1 * paper));
          k.group({ x: 0, y: 0, o: 1 - k.pr(up, 0.05, 0.25) }, () => face(1, left, top, CW, row, 1));                     // name and number go
          const sign = k.lerp(flat.sign[2], 60, k.clamp(up)); k.put('contracts', left + k.lerp(flat.sign[0], 66, k.clamp(up)), top + row / 2, sign, { crop: [92 / 1164, 92 / 848, 184 / 1164, 184 / 848] });          // its sign stays
          k.type('found', { x: left + 112, y: top + row / 2, o: k.pr(up, 0.35, 0.65) }, { size: 56, face: 'body', weight: 600, align: 'left', color: k.color.ink });
          k.group({ x: 0, y: 0, o: 1 - k.pr(up, 0.5, 1) }, () => k.outline(left + 4, top + 4, w - 8, h - 8, k.lerp(24, 40, k.clamp(up)), k.color.accent, 8));
        });
      }

      k.type('one', k.mo('s02.one', t), { size: k.pick(87, 128), align: 'left', color: k.color.ink });
      k.type('demo', k.mo('s02.note', t), { size: 56, face: 'body', weight: 500, align: 'left', color: k.color.muted });

      // the lens of the scene before leaves the contracts and gets as small as a sign. When the cards have made room, the field comes up under it, complete: the question has it for itself, and below it stand the sign and the button
      const R = k.pick(210, 200), [w, fh] = k.pick([950, 386], [870, 540]), goal = k.mo('s02.field', t), f = { ...goal, s: k.lerp(0.95, 1, k.calm(goal.age / 0.22)), o: k.clamp(goal.age / 0.08) };
      const last = far[1], a = last.r * Math.PI / 180, dx = (SPOT[0] - 359) * small / 710, dy = (SPOT[1] - 328.5) * small / 710, lens = [last.x + dx * Math.cos(a) - dy * Math.sin(a), last.y + dx * Math.sin(a) + dy * Math.cos(a)];
      const size = k.pick(60, 64), pad = k.pick(50, 56), button = [340, 112], low = fh / 2 - k.pick(42, 52) - button[1] / 2, small2 = 25, gone = 1 - k.pr(t, k.to - 0.22, k.to - 0.08), spot = [w / 2 - pad + 6 - button[0] / 2, low], sign = [-w / 2 + pad + small2 + 6, low - 5];
      k.card(f, { w, h: fh, fill: k.color.card, r: 44, shadow: true }, () => {                     // on a page the question begins later, because its headline can only come when the one of the start has left
        k.typed('question', k.pr(t, at + (page ? 1.1 : 0.8), at + 2.15), -w / 2 + pad, -fh / 2 + k.pick(80, 96), w - pad * 2 + 6, { size, weight: 500, color: k.color.ink });
        k.card({ x: spot[0], y: spot[1], s: down, r: 0, o: gone, age: 9 }, { w: button[0], h: button[1], fill: k.color.accent, r: 32 }, () => {
          k.type('askbutton', { x: -38, y: 0 }, { size: 62, face: 'body', weight: 600, color: k.color.onAccent });
          k.icon('arrow', 114, 0, 54, k.color.onAccent);
          k.group({ x: 0, y: 0, s: 1.1 }, () => k.tap(0, 0, press, k.color.onAccent));               // inside of the button, so that its ring runs through no word of the question
        });
      });
      const p = k.calm(k.pr(t, at, at + 0.5)), r = k.lerp(R, small2, p), x = k.lerp(lens[0], f.x + sign[0] * f.s, p), y = k.lerp(lens[1], f.y + sign[1] * f.s, p);
      if (p < 0.3) {                                                                             // it still enlarges, and stops while it leaves
        const zoom = k.lerp(ZOOM, 1, p / 0.3);
        c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.clip(); k.fill(x - r, y - r, r * 2, r * 2, 0, k.color.paper); k.group({ x: x * (1 - zoom), y: y * (1 - zoom), s: zoom }, () => { papers(); [0, 1, 2, 3].forEach(source); }); c.restore();
      }
      k.outline(x - r, y - r, r * 2, r * 2, r, k.color.accent, k.lerp(14, 7, p));
      k.line([[x + r * 0.76, y + r * 0.76], [x + r * 1.4, y + r * 1.4]], 1, k.lerp(26, 8, p), k.color.accent);
    });
  },
};

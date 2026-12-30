// Who it comes from, what it does, and what to do next. The proof stays in the picture until the end: the same contract, sharp, and when the voice says "durchsuchbar" the marked words are found once more.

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
  id: 's05',
  draw(t, k) {
    const size = k.pick(116, 112), cta = k.mo('s05.cta', t), press = k.pr(t, k.from + 3.6, k.from + 4.1), down = 1 - 0.04 * Math.sin(Math.PI * k.clamp((press - 0.15) / 0.5));
    k.bg(k.color.paper);
    k.glow(k.pick(540, 1420), k.pick(1500, 620), 1100, k.color.accent2, 0.26);

    k.type('demo', k.mo('s05.note', t), { size: 56, face: 'body', weight: 500, align: 'left', color: k.color.muted });          // under the contract, which comes up in front of it

    // the contract as it stood there at the end of the answer. In the tall picture it goes on below the lower edge, in the wide one it stands beside the claim and is as high as claim and button together
    const [w, h] = k.pick([950, 800], [760, 518]), head = k.pick(82, 96), left = -w / 2, top = -h / 2, base = k.pick(0.9, 0.72), z = base * k.lerp(1, 1.03, k.pr(t, k.from, k.to)), found = k.calm(k.pr(t, k.at('search') + 0.02, k.at('search') + 0.62));
    k.card(k.mo('s05.pile', t), { w, h, fill: k.color.card, r: 44, shadow: true }, () => {
      const [x, y, long, high] = contract(k, left + k.pick(52, 52), top + head + k.pick(47, 61), z, row => (row < 0 || row > 600 ? 0 : row > 416 ? k.pick(0.4, 0) : 1));
      k.fill(left, top, w, head, 0, k.color.card);
      k.fill(left, top + head - 3, w, 3, 0, k.alpha(k.color.ink, 0.1));
      k.put('contracts', left + 66, top + head / 2, 60, { crop: [92 / 1164, 92 / 848, 184 / 1164, 184 / 848] });
      k.type('found', { x: left + 112, y: top + head / 2 }, { size: 56, face: 'body', weight: 600, align: 'left', color: k.color.ink });
      k.outline(x - 13, y - 13, long + 26, high + 26, 24, k.color.accent, 8, found);
    });

    // sender and product in one line, then the claim, in the three steps in which it is said
    const logo = k.mo('s05.logo', t), product = k.mo('s05.product', t);
    k.logo({ ...logo, o: 1 }, 96);
    k.fill(product.x - 47, product.y - 34, 3, 68, 0, k.alpha(k.color.ink, 0.18), product.o);
    k.type('product', product, { size: 56, face: 'body', weight: 600, align: 'left', color: k.color.muted });
    for (const id of ['yours', 'byask', 'search']) k.type(id, k.mo(`s05.${id}`, t), { size, align: 'left', color: k.color.ink });

    const bw = k.pick(950, 880), arrow = bw / 2 - k.pick(81, 74);
    k.card({ ...cta, s: cta.s * down }, { w: bw, h: k.pick(124, 128), fill: k.color.accent, r: 64 }, () => {
      k.type('brand.cta', { x: k.pick(-58, -42), y: 0 }, { size: k.pick(58, 56), face: 'body', weight: 600, color: k.color.onAccent });
      k.icon('arrow', arrow, 0, 56, k.color.onAccent);
      k.group({ x: arrow, y: 0, s: k.pick(0.8, 0.7) }, () => k.tap(0, 0, press, k.color.onAccent));          // a little smaller, so its ring ends before the last letter, and inside of the card, so it ends at the edge of the button
    });
    // the last thing that happens: a line under the address. That is where one goes from here
    const url = k.mo('s05.url', t), line = k.calm(k.pr(t, k.from + 4.05, k.from + 4.55));
    k.type('brand.url', url, { size: 64, face: 'body', weight: 600, align: 'left', color: k.color.ink });
    k.line([[url.x + 4, url.y + 46], [url.x + 586, url.y + 46]], line, 7, k.color.accent);
    k.bar();
  },
};

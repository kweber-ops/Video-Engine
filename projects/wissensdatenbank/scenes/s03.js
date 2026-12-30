// The contract that came up makes room for the answer. Then the camera goes nearer to it in one calm movement, until the sentence of the answer fills the page: it is the same page all the time, no word of it is set anew. Only when it rests, a line leads from the footnote to the marked words.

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

/** A rounded rectangle as points, once around with the clock, from a point on its top (0), its right side (1) or its left side (3). */
const around = (x, y, w, h, r, point, side) => {
  const arc = (cx, cy, from) => Array.from({ length: 7 }, (_, i) => { const a = (from + i * 15) * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
  const corners = [arc(x + w - r, y + r, -90), arc(x + w - r, y + h - r, 0), arc(x + r, y + h - r, 90), arc(x + r, y + r, 180)];
  return [point, ...[0, 1, 2, 3].flatMap(i => corners[(side + i) % 4]), point];
};

export default {
  id: 's03',
  draw(t, k) {
    const at = k.from, tall = k.format === 'tall', on = k.mode === 'page', turn = k.calm(k.pr(t, at + 0.04, at + 0.5)), edges = (p, q, n) => p.map((v, i) => k.lerp(v, q[i], n));

    // the field becomes the answer. In the film there is no room for the question above it in the tall picture, on a page there is
    const asked = !tall || on, a = k.mo('s03.result', t), f = k.mo('s02.field', t), field = [f.x, f.y, ...k.pick([950, 386], [870, 540])], small = k.pick([950, on ? 434 : 236], [760, 520]), rest = [a.x, on && tall ? 490 + small[1] / 2 : a.y], box = edges(field, [...rest, ...small], turn);

    // the page is still on its way up, exactly as in the scene before, and goes on to its own place while the answer makes room. In the film its sheet runs off the lower edge, on a page it ends inside of the window
    const src = k.mo('s02.src2', t), [CW, CH] = k.pick([464, 163], [770, 117]), up = k.spring(k.mo('s02.open', t).age, 1.7, 0.9), goal = k.mo('s03.page', k.to), [W, H] = k.pick([950, 1254], [880, 870]);
    const there = k.pick([65, 898, 1015, on ? 1908 : 1960], [1030, 330, 1800, on ? 1010 : 1230]), came = edges([src.x - CW / 2, src.y - CH / 2, src.x + CW / 2, src.y + CH / 2], there, up);
    const [l, u, r, d] = edges(came, on ? k.pick([65, 964, 1015, 1919], [920, 330, 1800, 1010]) : [goal.x - W / 2, goal.y - H / 2, goal.x + W / 2, goal.y + H / 2], turn), w = r - l, h = d - u, left = -w / 2, top = -h / 2, head = k.lerp(CH, k.pick(82, 96), k.clamp(up));

    // nearer to paragraph 7 (2) in one go, and then a little nearer all the time, so that the picture never stands still while one reads. On a page nobody speaks: there the answer has more time first, and the way takes longer
    const start = on ? at + 1.7 : t - k.mo('s03.page', t).age, long = on ? 1.5 : 0.95, far = on ? k.pick(0.7, 0.483) : k.pick(0.7, 0.62) * w / (there[2] - there[0]), base = k.pick(on ? 0.82 : 0.9, 0.845), near = k.calm(k.pr(t, start, start + long)), way = ((base / far) ** near - 1) / (base / far - 1);
    const z = k.lerp(far, base, way) * k.lerp(1, 1.03, k.pr(t, start + long, k.to)), x = k.lerp(-WIDEST * far / 2, left + k.pick(52, 58), way), y = k.lerp(top + head + 701 * far, top + head + k.pick(on ? 72 : 47, 101), way);

    k.bg(k.color.paper);
    const light = k.calm(k.pr(t, at, at + 0.8)), [gx, gy, gr] = on ? k.pick([540, 800, 900], [1360, 420, 680]) : k.pick([540, 1100, 1100], [1360, 640, 1100]);          // on a page the glow ends inside of the window, so that no edge shows where the next part of the page begins
    k.glow(k.lerp(k.pick(540, 1500), gx, light), k.lerp(k.pick(1200, 540), gy, light), k.lerp(1100, gr, light), k.color.accent2, 0.24);
    k.type('answer', k.mo('s03.answer', t), { size: k.pick(72, 128), align: 'left', color: k.color.ink });
    k.type('source', k.mo('s03.source', t), { size: k.pick(72, 128), align: 'left', color: k.color.ink });
    k.type('demo', k.mo('s03.note', t), { size: 56, face: 'body', weight: 500, align: 'left', color: k.color.muted });

    // on a phone everything stands a little lower on the page, as in the scene before
    k.group({ x: 0, y: on && tall ? 70 : 0 }, () => {
      let place = [0, 0, 0, 0];
      k.card({ x: (l + r) / 2, y: (u + d) / 2, s: 1, r: 0, o: 1, age: 9, id: 's03.page' }, { w, h, fill: k.color.card, r: k.lerp(28, 44, k.clamp(up)), shadow: true }, () => {
        const inside = down => (on ? k.clamp((h / 2 - 20 - y - down * z) / 24) : 1);                // on a page a row that does not fit on the sheet any more is not drawn, and the yellow comes when the words of the page speak of it
        place = contract(k, x, y, z, down => {                                                       // the sentence of the answer stays dark, what stands around it steps back, and what is under the head is not drawn
          if (down < 0) return y + (down + 45) * z < top + head ? 0 : 1 - near;
          return inside(down) * (down > 416 ? k.lerp(on ? 0 : 1, 0.4, near) : 1);
        }, on ? k.pr(t, start + 0.05, start + 0.75) : 1);
        k.fill(left, top, w, head, 0, k.color.card);
        k.fill(left, top + head - 3, w, 3, 0, k.alpha(k.color.ink, 0.1));
        k.put('contracts', left + 66, top + head / 2, 60, { crop: [92 / 1164, 92 / 848, 184 / 1164, 184 / 848] });
        k.type('found', { x: left + 112, y: top + head / 2 }, { size: 56, face: 'body', weight: 600, align: 'left', color: k.color.ink });
        k.group({ x: 0, y: 0, o: 1 - k.pr(up, 0.5, 1) }, () => k.outline(left + 4, top + 4, w - 8, h - 8, k.lerp(24, 40, k.clamp(up)), k.color.accent, 8));
      });

      // the answer lies on top, and above it, small and grey, the question that it answers
      const said = k.pick(on ? 76 : 0, 118), foot = k.pick([300, said + 51], [292, 163]), show = k.clamp((turn - 0.36) / 0.4), [FW, FH] = field.slice(2);
      k.card({ x: box[0], y: box[1], s: 1, r: 0, o: 1, age: 9, id: 's03.result' }, { w: box[2], h: box[3], fill: k.color.card, r: 44, shadow: true }, () => {
        const pad = k.pick(50, 56), size = k.pick(60, 64), first = [-box[2] / 2 + pad, -box[3] / 2 + k.pick(80, 96)], sign = 25;                                   // the question leaves from where it stood in the scene before, and its sign is drawn like there
        k.group({ x: -box[2] / 2 + pad + sign + 6, y: box[3] / 2 - k.pick(42, 52) - 61, o: 1 - turn / 0.22 }, () => {
          k.outline(-sign, -sign, sign * 2, sign * 2, sign, k.color.accent, 7);
          k.line([[sign * 0.76, sign * 0.76], [sign * 1.4, sign * 1.4]], 1, 8, k.color.accent);
        });
        if (!asked) k.group({ x: first[0], y: first[1], o: 1 - turn / 0.3 }, () => k.typed('question', 1, 0, 0, FW - pad * 2 + 6, { size, weight: 500, color: k.color.ink }));
        else for (const [color, o] of [[k.color.muted, k.clamp(turn * 4)], [k.color.ink, 1 - turn]]) if (o > 0) k.group({ x: k.lerp(first[0], -box[2] / 2 + k.pick(52, 60), turn), y: k.lerp(first[1], k.pick(-143, -186), turn), o }, () => k.typed('question', 1, 0, 0, k.lerp(FW - pad * 2 + 6, k.pick(856, 664), turn), { size: k.lerp(size, k.pick(48, 56), turn), weight: 500, leading: k.lerp(1.36, 1.25, turn), color }));
        k.group({ x: -box[2] / 2 + k.pick(52, 60), y: 0, s: k.lerp(0.9, 1, show), o: show }, () => k.type('result', { x: 0, y: said }, { size: k.pick(94, 84), align: 'left', color: k.color.ink }));
        k.group({ x: foot[0], y: foot[1], s: k.spring(t - start - long + 0.13, 3.2, 0.55) }, () => {
          k.fill(-42, -42, 84, 84, 22, k.color.accent);
          k.type('mark', { x: 0, y: 0 }, { size: 58, face: 'body', weight: 700, color: k.color.onAccent });
        });
      });

      // when the page rests: one line from the footnote to the marked words, and once around them
      const from = [rest[0] + foot[0], rest[1] + foot[1]], [ox, oy, ow, oh] = [(l + r) / 2 + place[0] - 14, (u + d) / 2 + place[1] - 14, place[2] + 28, place[3] + 28];
      const lead = tall ? [[from[0], from[1] + 42], [from[0], oy]] : [[from[0] + 42, from[1]], [ox, from[1]]], round = around(ox, oy, ow, oh, 24, lead[1], tall ? 0 : 3);
      const [one, two] = [lead, round].map(pts => pts.slice(1).reduce((sum, [u, v], i) => sum + Math.hypot(u - pts[i][0], v - pts[i][1]), 0)), go = on ? k.pr(t, start + long + 0.1, start + long + 1) : k.calm(k.pr(t, start + 0.98, start + 1.75));
      k.line([...lead, ...round], (one * Math.min(1, go / 0.3) + two * k.clamp((go - 0.3) / 0.7)) / (one + two), 8, k.color.accent);
    });
  },
};

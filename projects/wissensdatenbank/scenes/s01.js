// Too much paper, one question: the pile is larger than the picture, and a card lands on it with each word. Then the voice asks, the pile falls apart, and a lens goes looking.
const CARDS = ['mails', 'contracts', 'manuals', 'tables'];
const LEFT = [4 / 1164, 4 / 848, 710 / 1164, 649 / 848], SHAPE = 649 / 710;                     // the part of a card that says something, inside of its thin line
// The papers under the cards, the lowest one first: which photo, which part of it in its own pixels, how much larger than there it is written, and the size of the sheet
const PAPERS = [
  { photo: 'list', part: [40, 604, 1460, 392], z: 0.62, w: 960, h: 520 },
  { photo: 'page', part: [120, 190, 1960, 1010], z: 0.58, w: 1130, h: 900 },
  { photo: 'mail', part: [18, 14, 1400, 226], z: 0.62, w: 900, h: 700 },
  { photo: 'page', part: [120, 1827, 1960, 700], z: 0.58, w: 1130, h: 900 },
  { photo: 'list', part: [40, 408, 1460, 588], z: 0.66, w: 1040, h: 640 },
];
const SIZE = { page: [2116, 3196], list: [1600, 996], mail: [1440, 248] };
const LOWER = [[70, 320], [0, 290]];                                                           // on a page the menu stands above the wide picture, so there the two upper papers lie further down. The same in s02
const WAY = [3, 1];                                                                            // the lens looks at the lists and ends at the contracts, because the answer comes from there
const SPOT = [200, 338], ZOOM = 1.15;                                                          // where it rests: the middle of sign, name and number, in pixels of the photo. All three lie inside of it, so its ring cuts none of them. The same in s02
const FALL = 0.16;                                                                             // seconds from the first picture of a card until it lies on the pile

export default {
  id: 's01',
  draw(t, k) {
    const c = k.ctx, w = k.pick(640, 700), small = k.pick(430, 400), look = { crop: LEFT };
    const far = CARDS.map((_, i) => k.mo(`s01.far${i + 1}`, t)), apart = k.spring(far[0].age, 2.6, 0.8);
    // the first card lies there already. The others fall: near the viewer first, then faster and faster, and the pile gives way a little under them
    const age = CARDS.map((id, i) => (i ? k.mo(`s01.${id}`, t).age : 9)), landed = Math.min(...age.map(a => (a > FALL ? a - FALL : 9))), give = 1 - 0.014 * Math.sin(Math.PI * k.clamp(landed / 0.24));
    const cards = CARDS.map((id, i) => {
      const m = k.mo(`s01.${id}`, i ? k.to : t), f = far[i], high = i ? 1 - k.clamp(age[i] / FALL) ** 2 : 0;
      return { ...m, x: k.lerp(m.x, f.x, apart), y: k.lerp(m.y, f.y, apart) + k.pick(10, 0) * high, r: k.lerp(m.r, f.r, apart) + Math.sign(m.r) * k.pick(4, 6) * high, s: m.s * (1 + k.pick(0.13, 0.2) * high) * give * k.lerp(1, small / w, apart), o: age[i] < 0 ? 0 : 1 };
    });
    // with every card that lands the papers slide a little further apart, and once more when the pile falls apart
    const pushed = age.slice(1).reduce((n, a) => n + k.spring(a - FALL, 3, 0.9), 0) * 0.012 + 0.05 * apart, mid = k.pick([540, 960], [1440, 540]);
    const sheets = PAPERS.map((_, i) => { const m = k.mo(`s01.paper${i + 1}`, t), [dx, dy] = (k.mode === 'page' && k.format === 'wide' && LOWER[i]) || [0, 0], x = m.x + dx, y = m.y + dy; return { ...m, x: x + (x - mid[0]) * pushed, y: y + (y - mid[1]) * pushed, r: m.r * (1 + pushed * 2) }; });

    const papers = () => PAPERS.forEach(({ photo, part: [x, y, pw, ph], z, w, h }, i) => k.card(sheets[i], { w, h, fill: k.color.card, r: 16, shadow: true }, () => {
      const [W, H] = SIZE[photo];
      k.put(photo, -w / 2 + pw * z / 2, -h / 2 + 24 + ph * z / 2, pw * z, { crop: [x / W, y / H, pw / W, ph / H] });
      k.fill(-w / 2, -h / 2, w, h, 0, k.alpha(k.color.paper, 0.45));                             // quieter than the four cards
    }));
    const pile = (seen = () => true) => { papers(); CARDS.forEach((id, i) => seen(cards[i]) && k.card(cards[i], { w, h: w * SHAPE, fill: k.color.card, r: 48 * w / k.pick(700, 760), shadow: true }, () => k.put(id, 0, 0, w, look))); };

    k.bg(k.color.paper);
    k.glow(k.pick(540, 1440), k.pick(900, 540), k.pick(k.mode === 'page' ? 1040 : 1100, 1000), k.color.accent2, 0.24);          // on a page the light ends before the corners of the picture: the page takes the colour of its ground from there, and no edge may show where the picture begins. The same in s02
    pile();
    k.type('demo', k.mo('s01.note', t), { size: 56, face: 'body', weight: 500, align: 'left', color: k.color.muted });          // in the same place until the last picture of the demo

    // from the lower right, where its handle points, to the lists and up to the contracts. What is written there gets larger
    const first = k.from + 3.1;
    if (t > first) {
      let [x, y] = k.pick([1400, 1240], [2200, 1300]);
      WAY.forEach((i, n) => {
        const m = cards[i], a = m.r * Math.PI / 180, z = w / 710 * m.s, dx = (SPOT[0] - 359) * z, dy = (SPOT[1] - 328.5) * z;
        const p = k.calm(k.pr(t, first + n * 0.6, first + n * 0.6 + 0.4));
        x = k.lerp(x, m.x + dx * Math.cos(a) - dy * Math.sin(a), p); y = k.lerp(y, m.y + dx * Math.sin(a) + dy * Math.cos(a), p);
      });
      const r = k.pick(210, 200);
      c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.clip();
      k.fill(x - r, y - r, r * 2, r * 2, 0, k.color.paper);
      k.group({ x: x * (1 - ZOOM), y: y * (1 - ZOOM), s: ZOOM }, () => pile(m => Math.hypot(m.x - x, m.y - y) < w * m.s * Math.hypot(1, SHAPE) / 2 + r / ZOOM));   // only the cards that can lie under it
      c.restore();
      k.outline(x - r, y - r, r * 2, r * 2, r, k.color.accent, 14);
      k.line([[x + r * 0.76, y + r * 0.76], [x + r * 1.4, y + r * 1.4]], 1, 26, k.color.accent);
    }

    // the question is there from the start. The words change above it, in the order in which they are said, each one comes up behind an edge. When the voice asks, the question takes their place and grows
    const size = k.pick(142, 120), before = k.pick(128, 104), q = k.mo('s01.where', t), ask = k.mo('s01.ask', t), big = k.spring(ask.age, 2.2, 0.8), words = CARDS.map((_, i) => k.mo(`s01.w${i + 1}`, t));
    c.save(); c.beginPath(); c.rect(0, k.pick(345, 412), k.W, k.pick(160, 132)); c.clip();
    CARDS.forEach((id, i) => k.type(id, words[i], { size: before, align: 'left', color: k.color.accent }));
    c.restore();
    k.type('where', { ...q, y: k.lerp(q.y, ask.y, big), s: k.lerp(before / size, 1, big) }, { size, align: 'left', color: k.color.ink });
  },
};

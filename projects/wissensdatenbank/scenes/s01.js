// Too much paper, one question. The question stands there from the first picture. A card lands on the pile with each word, then the pile falls apart, the voice asks, and a lens goes looking.
const CARDS = ['mails', 'contracts', 'manuals', 'tables'], FALL = 0.16, FIRST = 0.07;             // seconds from the first picture of a card until it lies on the pile, and when the first one lies there

export default {
  id: 's01',
  draw(t, k) {
    const { ground, head, papers, slid, SLID, lens, way, through, title, face, since, rest, small, SHAPE } = k.shared, large = k.pick(600, 700);
    const apart = k.spring(since('s01.far1'), 2.6, 0.8);
    // each card falls: near the viewer first, then faster and faster, and the pile gives way a little under it. In the first picture of the film the first one is nearly there
    const age = CARDS.map((id, i) => (i ? since(`s01.${id}`) : t - k.from + FALL - FIRST)), landed = Math.min(...age.map(a => (a > FALL ? a - FALL : 9))), give = 1 - 0.014 * Math.sin(Math.PI * k.clamp(landed / 0.24)), top = age.findLastIndex(a => a >= 0);
    const cards = CARDS.map((id, i) => {
      const lies = rest(`s01.${id}`), goes = rest(`s01.far${i + 1}`), high = 1 - k.clamp(age[i] / FALL) ** 2;
      return { x: k.lerp(lies.x, goes.x, apart), y: k.lerp(lies.y, goes.y, apart), r: k.lerp(lies.r, goes.r, apart) + Math.sign(lies.r) * k.pick(4, 6) * high, w: k.lerp(large, small, apart) * give * (1 + k.pick(0.13, 0.2) * high) };
    });
    // with every card that lands the papers slide a little further apart, with the first one the most, and once more when the pile falls apart
    const pushed = SLID * age.reduce((share, a) => share + 0.12 * k.spring(a - FALL, 3, 0.9), 0.52 * apart - 0.7 * (1 - k.spring(age[0] - FALL, 3, 0.9)));
    const pile = () => {
      papers(m => slid(m, pushed));
      cards.forEach(({ w, ...m }, i) => i <= top && k.card(m, { w, h: w * SHAPE, r: w * 0.07, shadow: true }, () => {
        const read = i === top ? w > 480 : apart <= 0 && i === top - 1 && age[top] < FALL;          // the one on top, as long as it is large, and the one before it until the next has landed
        if (read || apart > 0) face(i, [-w / 2, -w * SHAPE / 2], ['card', w], undefined, 0, { text: read ? CARDS[i] : undefined });
      }));
    };

    ground();
    pile();
    head();
    title();

    // from the lower right, where its handle points, to the mails and over to the contracts, and at the end up to the question. What lies below it gets larger
    if (since('s01.lens') <= 0) return;
    const [x, y, r] = way();
    through(x, y, r, () => { ground(); pile(); if (since('s02.sort') > -0.3) title(); });
    lens(x, y, r, 14);
  },
};

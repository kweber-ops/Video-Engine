// The last scene: the benefit in one sentence, one button, the sender. Both cards of the scene before are still there, and the upper one lies down on the lower one and uncovers them, so nothing has to fly in.
// FROM is what the upper card ends with in the scene before, PAGE what the lower one goes on from there, both with the margin they have there (34 and 68). TALL and WIDE are what is seen in the end. Wide the card runs 35 px over the right edge of the picture: words that end close to the edge of the photo need a larger margin than 72. If there was no lower card, leave out the line with `page`. The note names everything that needs one.
const CLAUSE = '(2) Der Vertrag kann von beiden Parteien mit einer Frist von drei Monaten zum Ende eines Kalenderquartals schriftlich gekündigt werden.', FROM = ['§ 7 Laufzeit und Kündigung', CLAUSE, 'Grund bleibt unberührt.'], PAGE = ['Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', 'automatisch um', '12 Monate.'];
const TALL = ['§ 7 Laufzeit und Kündigung', '1#4', CLAUSE, '§ 8 Vergütung'], WIDE = ['Wartungsvertrag Halle 3#2', 'Seite 4 von 12', 'Rechnung gestellt.'], W = 950, H = 490, HIGH = 850;

export default {
  id: 's04',
  draw(t, k) {
    const card = k.mo('s04.card', t), down = k.calm(k.pr(t, k.from, k.from + 0.7)), live = k.lerp(1.03, 1.06, k.pr(t, k.from, k.to)), small = { size: 56, face: 'body', align: 'left' }, sheet = { fill: k.color.paper, r: 40, shadow: true };
    const from = k.crop('answer', FROM, W, H, 34), crop = k.zoom(from, k.crop('answer', k.pick(TALL, WIDE), W, k.pick(650, 1040), k.pick(60, 72)), down), h = H * crop[3] / crop[2] * from[2] / from[3], x = k.lerp(k.pick(540, 1325), card.x, down);
    const page = k.crop('answer', PAGE, W, H, 68), seen = k.pick(640, 690);

    k.bg(k.color.card);
    k.glow(card.x, card.y, 900, k.color.accent2, 0.22);
    k.logo(k.mo('s04.logo', t), k.pick(92, 84));
    k.type('benefit', k.mo('s04.benefit', t), { size: k.pick(120, 104), w: k.pick(950, 690), align: 'left', color: k.color.ink });
    k.card(k.mo('s04.cta', t), { w: k.pick(950, 815), h: k.pick(136, 128), fill: k.color.accent, r: 68 }, () => k.type('brand.cta', { x: 0, y: 0 }, { size: k.pick(68, 58), w: k.pick(840, 710), color: k.color.onAccent }));      // at its sides at least 0.4 of its height
    k.type('brand.url', k.mo('s04.url', t), { ...small, color: k.color.accent });
    k.type('s04.note', k.mo('s04.note', t), { ...small, color: k.color.muted });
    if (down < 1) k.card({ x, y: k.pick(1715, 1023), o: 1 - k.pr(down, 0.8, 1) }, { w: W, h: HIGH, ...sheet }, () => k.put('answer', 0, (seen - HIGH) / 2, W * 1.03, { crop: [page[0], page[1] + page[3] - 0.01, page[2], page[3] * seen / H] }));
    k.card({ ...card, x, y: k.lerp(k.pick(917, 315), card.y, down) }, { w: W, h, ...sheet }, () => k.put('answer', 0, 0, W * live, { crop, soft: 40 }));
  },
};

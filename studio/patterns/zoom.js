// The camera goes to the words that matter, and a frame marks them.
// FROM is what the scene before ends with, with the same margin (68), or the picture jumps at the cut. NEAR is what should be seen in the end, MARK what the frame goes around. '1#4' is the fourth "1" in the photo, and "(1)" counts as one.
const FROM = ['Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', 'automatisch um', '12 Monate.'], CLAUSE = '(2) Der Vertrag kann von beiden Parteien mit einer Frist von drei Monaten zum Ende eines Kalenderquartals schriftlich gekündigt werden.';
const NEAR = ['§ 7 Laufzeit und Kündigung', CLAUSE, 'Grund bleibt unberührt.'], MARK = ['1#4', CLAUSE], W = 950, H = 490, HIGH = 850;

export default {
  id: 's03',
  draw(t, k) {
    const card = k.mo('s03.card', t), low = k.mo('s03.low', t), go = k.calm(k.clamp(k.mo('s03.near', t).age / 0.9)), mark = k.calm(k.clamp(k.mo('s03.mark', t).age / 0.9));
    const live = k.lerp(1.03, 1, go) * k.lerp(1, 1.03, k.pr(t, k.from, k.to)), page = k.crop('answer', FROM, W, H, 68), seen = k.pick(640, 690), sheet = { fill: k.color.paper, r: 40, shadow: true };      // the slow approach goes on where the scene before ends

    k.bg(k.color.night);
    k.glow(card.x, card.y + 300, 1000, k.color.accent, 0.3);
    k.type('source', k.mo('s03.source', t), { size: k.pick(140, 102), w: k.pick(950, 660), align: 'left', color: k.color.onNight });
    k.card(low, { w: W, h: HIGH, ...sheet }, () => k.put('answer', 0, (seen - HIGH) / 2, W * 1.03, { crop: [page[0], page[1] + page[3] - 0.01, page[2], page[3] * seen / H] }));
    k.card(card, { w: W, h: H, ...sheet }, () => {
      const photo = k.put('answer', 0, 0, W * live, { crop: k.zoom(page, k.crop('answer', NEAR, W, H, 34), go), soft: 40 }), [l, u, w, h] = photo.box(MARK, 16);
      k.outline(l - 14, u, w + 14, h, 14, k.color.accent, 7, mark);      // more on the left, because the 1 stands on a blue square
    });
    k.type('s03.note', k.mo('s03.note', t), { size: 56, face: 'body', align: 'left', color: k.alpha(k.color.onNight, 0.7) });
  },
};

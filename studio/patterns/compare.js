// Before and after in the same place: an edge runs across once, and the word changes while it passes.
// Both photos show the same view in the same size, otherwise the eye compares the wrong thing. SHOW are the words of the photo AFTER that the upper card shows. The lower card goes on where it ends, a little higher or lower, so that it starts between two blocks: that is the number beside each photo.
const BEFORE = ['sources', 0.008], AFTER = ['answer', -0.01], SHOW = ['Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', 'automatisch um', '12 Monate.'], W = 950, H = 490, HIGH = 850;

export default {
  id: 's06',
  draw(t, k) {
    const card = k.mo('s06.card', t), low = k.mo('s06.low', t), run = k.calm(k.clamp(k.mo('s06.edge', t).age / 0.9)), live = k.lerp(0.965, 0.995, k.pr(t, k.from, k.to)), seen = k.pick(640, 690);
    const [l, u, w, h] = k.crop(AFTER[0], SHOW, W, H, 68), word = { size: k.pick(230, 170), w: k.pick(950, 660), align: 'left', color: k.color.ink };
    const show = ([photo, on], y, part) => k.put(photo, 0, y, W * live, { crop: part(on), soft: 70 });
    const both = (pose, high, y, part) => k.card(pose, { w: W, h: high, fill: k.color.paper, r: 40, shadow: true }, () => {
      show(run < 1 ? BEFORE : AFTER, y, part);
      if (run <= 0 || run >= 1) return;
      k.ctx.save(); k.ctx.beginPath(); k.ctx.rect(-W / 2, -high / 2, W * run, high); k.ctx.clip();      // everything left of the edge is the second photo
      k.fill(-W / 2, -high / 2, W, high, 0, k.color.paper); show(AFTER, y, part); k.ctx.restore();
      k.fill(W * (run - 0.5) - 5, -high / 2, 10, high, 0, k.color.accent);
    });

    k.bg(k.color.card);
    k.glow(card.x, card.y + 300, 900, k.color.accent2, 0.22);
    k.type('before', k.mo('s06.before', t), { ...word, with: 'after' });
    k.type('after', k.mo('s06.after', t), { ...word, with: 'before' });
    both(low, HIGH, (seen - HIGH) / 2, on => [l, u + h + on, w, h * seen / H]);
    both(card, H, 0, () => [l, u, w, h]);
    k.type('s06.note', k.mo('s06.note', t), { size: 56, face: 'body', align: 'left', color: k.color.muted });
  },
};

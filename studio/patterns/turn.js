// The product turns once and slows down on its best side. Needs a sequence of pictures, for example 72 renders or photos from a turntable:
// in assets.json { "id": "turn", "file": "turn/%03d.webp", "frames": 72, ... }, with the files turn/000.webp to turn/071.webp.
export default {
  id: 's08',
  draw(t, k) {
    const m = k.mo('s08.product', t), round = k.out(k.pr(t, k.from, k.from + 3)), near = k.lerp(1, 1.05, k.pr(t, k.from, k.to));

    k.bg(k.color.card);
    k.glow(m.x, m.y, k.pick(1000, 900), k.color.accent2, 0.35);
    k.frame('turn', round, m.x, m.y, k.pick(1150, 1000) * m.s * near);
    k.type('sides', k.mo('s08.sides', t), { size: k.pick(190, 150), w: k.pick(950, 660), align: 'left', color: k.color.ink });
  },
};

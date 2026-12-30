export default {
  id: 's02',
  draw(t, k) {
    const f = k.mo('s02.field', t), at = k.from;
    k.bg(k.color.night);
    k.glow(k.W * 0.6, k.H * 0.5, 900, k.color.accent, 0.3);
    k.card({ ...f, x: k.pick(540, 1300), y: k.pick(1330, 540), s: f.s * k.lerp(1, 1.04, k.pr(t, k.from, k.to)) }, { w: 940, h: k.pick(1200, 760), fill: k.color.nightCard, r: 40 });          // arrives with its field and comes nearer very slowly
    k.card(f, { w: 880, h: 200, fill: k.color.card, r: 34 }, () => {
      k.icon('search', -360, 0, 64, k.color.accent);
      k.typed('question', k.pr(t, at + 0.5, at + 1.3), -290, 0, 680, { size: 60, face: 'body', weight: 500, color: k.color.ink });
      k.outline(-440, -100, 880, 200, 34, k.color.accent2, 8 * k.calm(k.pr(t, at + 1.9, at + 2.2)));
    });
    k.pointer([[f.x, f.y + 100], [f.x, f.y + 190]], k.calm(k.pr(t, at + 2.2, at + 2.5)), 6, k.color.accent2);
    k.type('ask', k.mo('s02.ask', t), { size: k.pick(104, 96), align: k.pick('center', 'left'), color: k.color.onNight });
    k.logo({ x: k.pick(260, 1300), y: k.pick(1200, 250), s: 1, r: 0, o: 1, age: 9 }, 80, true);
  },
};

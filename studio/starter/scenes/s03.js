// The benefit in one sentence, the one next step, and who it comes from. The card of the scene before goes down and uncovers them.
const W = 950, H = 1300, BUTTON = [275, -423, 280, 96], TICK = [35, -151, 420];      // TICK: where the scene before ends with it, and how large

export default {
  id: 's03',
  draw(t, k) {
    const from = k.mo('s01.window', t), app = k.mo('s03.window', t), down = k.calm(k.pr(t, k.from, k.from + 0.7)), back = k.calm(k.pr(t, k.from, k.from + 0.6)), near = k.lerp(1, 1.03, k.pr(t, k.from, k.to)), [x, y, w, h] = BUTTON;
    const r = Math.hypot(W, H) * (1 - back), small = { size: 56, face: 'body', align: 'left' };

    k.bg(k.color.paper);
    k.glow(app.x, app.y, 900, k.color.accent2, 0.22);
    k.logo(k.mo('s03.logo', t), 104);                                                          // where the sign was. At least 300 px wide, so that people remember it
    k.type('go', k.mo('s03.go', t), { size: k.pick(150, 104), w: k.pick(950, 690), align: 'left', color: k.color.ink });
    k.card(k.mo('s03.cta', t), { w: k.pick(950, 815), h: k.pick(136, 128), fill: k.color.accent, r: 68 }, () => k.type('brand.cta', { x: 0, y: 0 }, { size: k.pick(68, 58), w: k.pick(840, 710), color: k.color.onAccent }));   // at its sides at least 0.4 of its height
    k.type('brand.url', k.mo('s03.url', t), { ...small, color: k.color.accent });
    k.type('s03.note', k.mo('s03.note', t), { ...small, color: k.color.muted });
    k.card({ ...app, x: k.lerp(from.x, app.x, down), y: k.lerp(from.y, app.y, down) }, { w: W, h: H, fill: k.color.card, r: 40, shadow: true }, () => k.group({ x: 0, y: 0, s: near }, () => {
      k.put('product', 0, 0, W, { crop: k.crop('product', [], W, H) });
      k.fill(x - r, y - r, r * 2, r * 2, r, k.color.accent);                                   // the result becomes the button again, and that has a tick now
      k.fill(x - w / 2, y - h / 2, w, h, h / 2, k.color.accent);
      k.icon('check', k.lerp(TICK[0], x, back), k.lerp(TICK[1], y, back), k.lerp(TICK[2], 56, back), k.color.onAccent);
    }));
  },
};

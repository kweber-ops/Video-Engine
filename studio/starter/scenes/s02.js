// The camera goes to the one button that matters. A tap, and the button becomes the result. Both hang on the word, so they stay together with every voice.
const W = 950, H = 1300, BUTTON = [275, -423, 280, 96];

export default {
  id: 's02',
  draw(t, k) {
    const at = k.from, app = k.mo('s01.window', t), tick = k.mo('s02.tick', t), [x, y, w, h] = BUTTON, line = { size: k.pick(150, 104), w: k.pick(950, 660), align: 'left', color: k.color.ink };
    const go = k.calm(k.pr(t, at + 0.05, at + 0.65)), z = k.lerp(1.03, 2.2, go), free = (z - 1) / 2;                                  // free: how far the camera may go before the edge of the photo shows
    const cx = k.clamp(-x * z * go, -W * free, W * free), cy = k.clamp(-y * z * go, -H * free, H * free), bx = cx + x * z, by = cy + y * z;      // where the photo stands, and where the button stands in the card
    const said = t - tick.age, press = k.pr(t, said - 0.3, said + 0.25), down = 1 - 0.08 * Math.sin(Math.PI * k.clamp((press - 0.1) / 0.5)), grow = k.calm(k.clamp(tick.age / 0.4)), r = Math.hypot(W, H) * grow;

    k.bg(k.color.paper);
    k.glow(app.x, app.y, 900, k.color.accent2, 0.22);
    k.logo(k.mo('s01.sign', t), 64, false, true);
    k.type('click', k.mo('s02.click', t), { ...line, with: 'done' });
    k.type('done', k.mo('s02.done', t), { ...line, with: 'click' });
    k.card(app, { w: W, h: H, fill: k.color.card, r: 40, shadow: true }, () => {
      k.group({ x: cx, y: cy, s: z }, () => {
        k.put('product', 0, 0, W, { crop: k.crop('product', [], W, H) });
        k.group({ x, y, s: down }, () => { k.fill(-w / 2, -h / 2, w, h, h / 2, k.color.accent); k.icon('arrow', 0, 0, 56, k.color.onAccent); });
        k.outline(x - w / 2 - 16, y - h / 2 - 16, w + 32, h + 32, h / 2 + 16, k.color.accent, 7 * (1 - go));                         // the frame from the scene before, gone when the camera is there
      });
      k.tap(bx, by, press, k.color.accent2);
      k.fill(bx - r, by - r, r * 2, r * 2, r, k.color.accent);
      k.group({ x: bx, y: by, s: tick.s, o: k.clamp((grow - 0.35) / 0.3) }, () => k.icon('check', 0, 0, 420, k.color.onAccent));
    });
  },
};

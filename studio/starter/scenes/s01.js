// The product and the first line are there from the first picture on. The second line comes with its word.
const W = 950, H = 1300, BUTTON = [275, -423, 280, 96];      // the card, which runs over the lower edge of the picture, and the button in it: its middle, its width and its height

export default {
  id: 's01',
  draw(t, k) {
    const app = k.mo('s01.window', t), near = k.lerp(1, 1.03, k.pr(t, k.from, k.to)), [x, y, w, h] = BUTTON, line = { size: k.pick(150, 104), w: k.pick(950, 660), align: 'left', color: k.color.ink };

    k.bg(k.color.paper);
    k.glow(app.x, app.y, 900, k.color.accent2, 0.22);
    k.logo(k.mo('s01.sign', t), 64, false, true);                                              // the sign of the logo: whose film this is, from the first picture on
    k.type('product', k.mo('s01.product', t), { ...line, with: 'action' });
    k.type('action', k.mo('s01.action', t), { ...line, with: 'product' });
    k.card(app, { w: W, h: H, fill: k.color.card, r: 40, shadow: true }, () => k.group({ x: 0, y: 0, s: near }, () => {
      k.put('product', 0, 0, W, { crop: k.crop('product', [], W, H) });
      k.fill(x - w / 2, y - h / 2, w, h, h / 2, k.color.accent);                               // the button that the next scene goes to
      k.icon('arrow', x, y, 56, k.color.onAccent);
      k.outline(x - w / 2 - 16, y - h / 2 - 16, w + 32, h + 32, h / 2 + 16, k.color.accent, 7, k.calm(k.pr(t, k.from + 1.9, k.from + 2.35)));   // look here
    }));
  },
};

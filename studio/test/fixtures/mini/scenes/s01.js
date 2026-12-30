export default {
  id: 's01',
  draw(t, k) {
    const m = k.mo('s01.screen', t), more = k.pick(440, 0);                       // in the tall film the card runs on down to the edge of the picture
    k.bg(k.color.paper);
    k.glow(k.W * 0.6, k.H * 0.45, 800, k.color.accent2, 0.18);
    k.card({ ...m, y: m.y + more }, { w: k.pick(880, 940), h: k.pick(560, 600) + 2 * more, fill: k.color.card, r: 28, shadow: true }, () => {
      k.put('screen', 0, -more, k.pick(840, 900));
    });
    k.card(k.mo('s01.contracts', t), { w: 400, h: 130, fill: k.color.accent, r: 65 }, () => {
      k.type('contracts', { x: 0, y: 0 }, { size: 60, color: k.color.onAccent });
    });
    k.type('place', { ...k.mo('s01.place', t), o: 1 }, { size: k.pick(92, 78), align: k.pick('center', 'left'), color: k.color.ink });          // it stands in the first picture already
  },
};

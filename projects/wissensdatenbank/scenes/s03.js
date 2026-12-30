// The answer first, as large as nothing else. Then the contract opens, still unmarked, and while the voice says where the answer stands the same words are marked in both, and one short line leads from the "1" behind the answer around them.
export default {
  id: 's03',
  draw(t, k) {
    const { ground, head, sources, desk, ring, flood, ALL, since, mix, CHIP, OPEN } = k.shared, tall = k.format === 'tall';
    // when everything stands there the picture comes a little nearer, around the marked words, and goes back while it gets dark. On a page the contract stays open
    const closing = k.mode === 'page' ? 0 : Math.max(0, since('s03.close')), night = k.calm((closing - 0.06) / 0.42), s = k.mode === 'page' ? 1 : 1 + 0.024 * k.calm((since('s03.line') - 0.4) / 1.8) * (1 - k.calm(closing / 0.4)), [x, y] = k.pick([540, 1140], [1380, 749]), nearer = draw => k.group({ x: x * (1 - s), y: y * (1 - s), s }, draw);

    ground();
    head({ sign: 76 * (1 - k.calm(closing / 0.17)), note: 1 - k.clamp(closing / 0.12) });         // the sign goes before the dark reaches it, and the name moves to the edge, where it stands until the end of the film
    nearer(desk);

    // at the end it gets dark: the open contract grows over the whole picture, and only the four sources are left on it. The next scene begins with exactly this
    if (night > 0) flood(mix(OPEN, ALL, night), 44 + 46 * night, k.color.night, () => head({ dark: true }));

    // the line: from the "1" straight to the marked words, and once around them
    nearer(() => {
      const frame = sources(), go = since('s03.line') / 0.7; if (!frame || go <= 0) return;
      const [cx, cy] = [CHIP[0] + 35, CHIP[1] + 35], [from, to] = tall ? [[cx, cy + 35], [cx, frame[1]]] : [[cx + 35, cy], [frame[0], cy]];
      k.group({ x: 0, y: 0, o: 1 - k.clamp(closing / 0.08) }, () => k.line([from, ...ring(frame, to, tall ? 0 : 3)], k.calm(go), 8, k.color.accent));
    });
  },
};

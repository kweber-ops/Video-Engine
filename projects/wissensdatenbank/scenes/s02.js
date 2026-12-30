// Just ask. The lens runs along the question, and behind it stands the way to the answer. Below it the pile sorts itself into its four sources, and the lens becomes the sign of the field in which one asks. The question is typed and sent, a light goes over the sources, and out of the button comes the answer.
export default {
  id: 's02',
  draw(t, k) {
    const { ground, head, papers, slid, SLID, sources, place, desk, lens, way, through, title, since } = k.shared, sort = since('s02.sort');
    /** The papers go into the source to which they belong. */
    const pile = () => {
      if (sort < 0.6) papers((m, home, i) => {
        const from = slid(m, SLID), to = place(home).box, p = k.calm((sort - i * 0.03) / 0.42);
        return { ...from, x: k.lerp(from.x, to[0] + to[2] / 2, p), y: k.lerp(from.y, to[1] + to[3] / 2, p), r: k.lerp(from.r, 0, p), s: k.lerp(m.s, 0.16, p), o: 1 - k.clamp((p - 0.4) / 0.4) };
      });
      sources();
    };

    ground();
    pile();
    head();
    title();
    desk();

    // it enlarges what lies below it as long as it is a lens. In the field it is only a sign, and goes when the blue of the answer comes
    const [x, y, r, , down] = way();
    if (down <= 0) through(x, y, r, () => { ground(); pile(); title(); });
    k.group({ x: 0, y: 0, o: 1 - k.clamp((since('s02.answer') + 0.1) / 0.2) }, () => lens(x, y, r, k.lerp(14, 7, down)));
  },
};

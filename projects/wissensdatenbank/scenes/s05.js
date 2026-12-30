// What stays: one question, one answer, and the place where it is written. Then what to do next, and who it comes from. The contract that came out of the server lies there as the proof, and "Mit Fundstelle." is marked like the words in it.
export default {
  id: 's05',
  draw(t, k) {
    const { ground, head, sheet, contract, ring, last } = k.shared, { color } = k;
    ground();
    head({ sign: 0 });

    sheet(last.box, { r: 44, shadow: true }, () => { const frame = contract(last.box, last.laid); k.line(ring(frame, [frame[0], frame[1] + frame[3] / 2], 3), 1, 8, color.accent); });

    const style = { size: k.pick(132, 124), align: 'left', color: color.ink };
    k.type('proven', k.mo('s05.proven', t), { ...style, marker: [k.spoken('l9', t, 'Mit Fundstelle'), k.dye('page', 'mit einer Frist von drei')] });          // first the marked row, so that the marker covers nothing of the row above it
    for (const id of ['asked', 'answered']) k.type(id, k.mo(`s05.${id}`, t), style);

    // the button: while the voice names it a light goes along its two words to the arrow, and there it is pressed once
    const m = k.mo('s05.cta', t), bw = k.pick(950, 890), press = k.pr(t, k.from + 3.9, k.from + 4.4), down = 1 - 0.03 * Math.sin(Math.PI * k.clamp((press - 0.15) / 0.5)), light = (k.pr(t, k.at('talk'), k.at('meet')) + k.pr(t, k.at('meet'), k.at('meet') + 0.7)) / 2;
    k.card({ ...m, s: k.lerp(0.94, 1, k.calm(m.age / 0.3)) * down }, { w: bw, h: 124, fill: color.accent, r: 62 }, () => {
      const arrow = bw / 2 - k.pick(84, 78);
      if (light > 0 && light < 1) k.glow(k.lerp(-bw * 0.58, bw * 0.58, light), 0, 230, color.accent2, 0.9);
      k.type('brand.cta', { x: k.pick(-52, -46), y: 0 }, { size: k.pick(58, 56), face: 'body', weight: 600, color: color.onAccent });
      k.icon('arrow', arrow, 0, 56, color.onAccent);
      k.group({ x: arrow, y: 0, s: 0.55 }, () => k.tap(0, 0, press, color.onAccent));               // inside of the button, and it ends before the last letter
    });

    // the sender: the whole logo under the left end of the button, and the address under its right end. A logo is about as wide as here in every brand, whatever its shape. The last thing that happens is a line under the address: that is where one goes from here
    const ratio = k.size('brand.logo', { size: 100 })[0] / 100, high = k.clamp(k.pick(348, 322) / ratio, 90, 124), logo = k.mo('s05.logo', t), url = k.mo('s05.url', t), sender = { size: 56, face: 'body', weight: 600, align: 'right', color: color.ink };
    k.logo({ ...logo, x: logo.x + high * ratio / 2 }, high);
    k.type('brand.url', url, sender);
    k.line([[url.x - k.size('brand.url', sender)[0] + 3, url.y + 42], [url.x - 3, url.y + 42]], k.calm(k.pr(t, k.from + 4.25, k.from + 4.65)), 7, color.accent);
  },
};

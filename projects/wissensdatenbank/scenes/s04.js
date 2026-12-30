// Where it runs. The only dark scene, and made of the same things as the others: dark cards, and on them the four signs of the sources. A company at night, and beside it a rack with servers. Both stand there dark when the scene begins. The company gets its light when it is named, and when the server is named the light goes over to it: the one or the other. The same four sources lie in both: that is the choice.
const SOURCES = ['mail', 'doc', 'book', 'table'];

export default {
  id: 's04',
  draw(t, k) {
    const c = k.ctx, tall = k.format === 'tall', on = (cue, long) => k.pr(t, k.at(cue) - 0.02, k.at(cue) + long), lamp = (p, i, n) => k.calm(k.clamp(p * (n + 4) / 4 - i / 4)), pale = o => k.alpha(k.color.onNight, o);          // lamp: one light after the other
    /** The light around something that shines, and light only adds. It is the shadow of a shape far outside of the picture. A canvas does not make a shadow smaller with the picture, so the scene does it: the light is the same in the studio, on the page and in the film. */
    const shine = (x, y, w, h, r, blur, o) => { if (o <= 0) return; const m = c.getTransform(), z = Math.hypot(m.a, m.b), far = 6000; c.save(); c.globalCompositeOperation = 'lighter'; c.shadowColor = k.alpha(k.color.accent, o); c.shadowBlur = blur * z; c.shadowOffsetX = far * z; k.fill(x - w / 2 - far, y - h / 2, w, h, r, k.color.night); c.restore(); };
    /** A window, or the sign of a source on a server: a pane with a lamp behind it. The light comes from above. */
    const pane = (x, y, w, h, r, p, { sign, bright = 1 } = {}) => {
      const l = x - w / 2, u = y - h / 2; k.fill(l, u, w, h, r, pale(0.07)); if (p <= 0) return;
      shine(x, y, w, h, r, 56, 0.8 * p * bright);
      c.save(); c.beginPath(); c.roundRect(l, u, w, h, r); c.clip(); k.fill(l, u, w, h, 0, k.color.accent, p * bright); k.glow(x, y - h * 0.45, Math.max(w, h) * 1.1, k.color.accent2, 0.95 * p * bright); c.restore();
      if (sign) k.icon(sign, x, y, Math.min(w, h) * 0.6, pale(p));
    };
    /** The body of a thing: a dark card with a fine edge, on which a little light lies at the top. */
    const body = (m, w, h, r, draw) => k.card(m, { w, h, fill: k.color.nightCard, r, shadow: true }, () => { k.glow(-w * 0.3, -h / 2, w * 0.9, k.color.onNight, 0.07); draw(-w / 2, -h / 2); k.outline(-w / 2 + 1, -h / 2 + 1, w - 2, h + 60, r, pale(0.16), 2); });
    /** The roof of a building goes a little over its walls. */
    const roof = (m, w, h, over) => k.group(m, () => { k.fill(-w / 2 - over, -h / 2 - 14, w + 2 * over, 22, 6, k.color.nightCard); k.fill(-w / 2 - over, -h / 2 - 14, w + 2 * over, 22, 6, pale(0.13)); });

    k.bg(k.color.night);
    // A page does not draw the title and has no voice. There both stand in the dark while the question is asked, and the company gets its light right after that, together with the words that name it.
    const page = k.mode === 'page', home = page ? k.pr(t, k.from + 0.6, k.from + 1.2) : on('house', 0.75), net = on('server', 0.75), kept = 1 - 0.68 * k.calm(net);          // kept: how much light the company keeps when the server has it
    const office = k.mo('s04.office', page ? k.to : t), hall = k.mo('s04.hall', page ? k.to : t), rack = k.mo('s04.rack', page ? k.to : t), near = k.lerp(1, 1.035, k.pr(t, k.from, k.to));
    const [ow, oh, cols, rows, pw, ph, gx, gy, up] = k.pick([480, 960, 3, 5, 98, 112, 40, 40, 52], [560, 620, 4, 3, 94, 98, 36, 34, 46]), [hw, hh] = [330, 480], [rw, rh, unit] = k.pick([426, 860, 92], [750, 560, 84]);
    // In a window the words of the page are smaller than those of the film, so on a phone the company gets one floor more. And a window can go on below the picture, so there all of it stands deeper.
    const more = page ? k.pick(ph + gy, 0) : 0, foot = page ? 460 : 0, deep = (m, higher = more) => ({ ...m, y: m.y + (foot - higher) / 2 });
    /** Both come a little nearer all the time, from the lower edge up. Their left edges stay under the first letters of the words that name them. */
    const nearer = (left, draw) => k.group({ x: left * (1 - near), y: k.H * (1 - near), s: near }, draw);

    // these words stand close above the two. They are drawn first, so they rise from behind a roof and not across its edge
    const size = k.pick(104, 84);
    k.type('germany', k.mo('s04.germany', t), { size, align: 'left', color: k.color.accent2 });

    nearer(k.pick(65, 120), () => {
      shine(office.x, office.y - more / 2, ow * 1.1, (oh + more) * 0.8, 60, 300, 0.5 * k.calm(home) * kept);
      // a lower wing behind the office
      if (!tall) {
        roof(deep(hall, 0), hw, hh + foot, 10);
        body(deep(hall, 0), hw, hh + foot, 8, (l, u) => { for (let row = 0; row < (page ? 7 : 4); row++) for (let i = 0; i < 2; i++) pane(-l - 78 - i * 104, u + 92 + row * 118, 68, 78, 9, kept * lamp(home, 6 + row * 2 + i, 14), { bright: 0.4 }); });
      }
      // the office: floors with windows, and a door. Behind four of the windows lie the sources
      const house = deep(office), high = oh + more + foot, floors = rows + (more ? 1 : 0);
      k.group(house, () => { k.fill(ow / 2 - k.pick(170, 210), -high / 2 - 58, k.pick(110, 130), 60, 6, k.color.nightCard); k.fill(ow / 2 - k.pick(170, 210), -high / 2 - 58, k.pick(110, 130), 60, 6, pale(0.05)); });
      roof(house, ow, high, 12);
      body(house, ow, high, 8, (l, u) => {
        const side = (ow - cols * pw - (cols - 1) * gx) / 2, at = k.pick([0, 1, 4, 5], [0, 2, 5, 7]);
        for (let row = 0; row < floors; row++) {
          const y = u + up + row * (ph + gy); if (row) k.fill(l, y - gy / 2 - 1.5, ow, 3, 0, pale(0.07));          // the floor
          for (let i = 0; i < cols; i++) { const n = row * cols + i, s = at.indexOf(n); pane(l + side + pw / 2 + i * (pw + gx), y + ph / 2, pw, ph, 14, kept * lamp(home, s < 0 ? 4 + n / 2 : s, 14), { sign: SOURCES[s], bright: s < 0 ? 0.36 : 1 }); }
        }
        const dw = 2 * pw + gx, top = u + up + floors * (ph + gy) + 6;
        k.fill(-dw / 2 - 26, top - 20, dw + 52, 12, 6, pale(0.2)); pane(-dw / 4 - 2, top + 200, dw / 2 - 8, 380, 10, kept * lamp(home, 3, 14), { bright: 0.7 }); pane(dw / 4 + 2, top + 200, dw / 2 - 8, 380, 10, kept * lamp(home, 3, 14), { bright: 0.7 });
      });
    });

    nearer(k.pick(589, 1050), () => {
      shine(rack.x, rack.y - more / 2, rw, (rh + more) * 0.8, 60, 300, 0.5 * k.calm(net));
      // the rack: one server below the other, each with its sign, its disks and its two lights
      body(deep(rack), rw, rh + more + foot, 24, (l, u) => {
        const pad = 26, w = rw - 2 * pad, n = Math.ceil((rh + more + foot) / (unit + 14)), bays = k.pick(6, 15), from = l + pad + unit + 12, step = (-l - pad - 96 - from) / bays;
        for (let i = 0; i < n; i++) {
          const top = u + pad + i * (unit + 14), m = top + unit / 2, p = lamp(net, i * 1.6, 14), sign = SOURCES[i];
          k.fill(l + pad, top, w, unit, 14, pale(0.05 + 0.05 * p));
          pane(l + pad + unit / 2, m, unit * 0.64, unit * 0.64, 12, p, { sign, bright: sign ? 1 : 0.36 });
          for (let j = 0; j < bays; j++) {                                                         // the disks work: each of them now a little brighter, now a little darker
            const beat = (t - k.from) * 1.5 + k.rnd(i * 17 + j) * 5, a = Math.floor(beat), live = k.lerp(k.rnd(a * 7 + i * 31 + j * 3), k.rnd(a * 7 + 7 + i * 31 + j * 3), k.calm(beat - a));
            k.fill(from + j * step + 3, m - unit * 0.27, step - 8, unit * 0.54, 5, pale(0.08)); k.fill(from + j * step + 3, m - unit * 0.27, step - 8, unit * 0.54, 5, k.color.accent2, p * (0.2 + 0.6 * live));
          }
          for (const [j, color] of [[0, k.color.onNight], [1, k.color.accent2]]) { const x = -l - pad - 62 + j * 32; k.fill(x - 8, m - 8, 16, 16, 8, pale(0.14)); if (p > 0) { shine(x, m, 16, 16, 8, 24, p); k.fill(x - 8, m - 8, 16, 16, 8, color, p); } }
        }
      });
    });
    // as long as it is being said, the title has the picture for itself. Then it makes room for the two places
    const title = k.mo('s04.local', t), top = k.mo('s04.top', t), rise = k.spring(top.age, 1.9, 0.85), small = k.pick(160, 150);
    k.type('local', { ...title, y: k.lerp(title.y, top.y, rise), s: k.lerp(k.pick(215, 250) / small, 1, rise) }, { size: small, align: 'left', color: k.color.onNight });
    k.type('house', k.mo('s04.athome', t), { size, align: 'left', color: k.color.onNight });
    k.type('or', k.mo('s04.or', t), { size: 62, face: 'body', weight: 500, align: 'left', color: k.color.onNight });
    k.type('server', k.mo('s04.onserver', t), { size, align: 'left', color: k.color.onNight });
  },
};

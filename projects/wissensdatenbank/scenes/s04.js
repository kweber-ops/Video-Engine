// Where it runs. The only dark scene, and made of the same things as the others: dark cards, and on them the four sources as lit tiles. They come from the scene before, move into the windows of a company, and when the server is named they move over into a rack: the one or the other. At the end the contracts come out of their slot, and it gets light again.
export default {
  id: 's04',
  draw(t, k) {
    const { FOUND, ground, head, sheet, flood, shine, pane, contract, ring, last, tile, since, rest, mix, part, ALL } = k.shared, { color } = k, tall = k.format === 'tall', page = k.mode === 'page', pale = o => k.alpha(color.onNight, o);
    const lamp = (p, i, n) => k.calm(k.clamp(p * (n + 4) / 4 - i / 4)), way = (id, late) => (page ? 0 : k.calm((since(id) - late) / 0.48)), into = i => way('s04.home', i * 0.05), over = i => way('s04.over', (3 - i) * 0.06);          // lamp: one light after the other. into and over: how far a tile has come on its way into the house, and from there to the server. On the way over the tiles on the right leave first, so none flies over another
    // A page does not draw the title and has no voice, and there nothing flies. The company gets its light together with the words that name it, and both places are deeper there, because a window can go on below the picture. On a phone the company gets one floor more, because the words of the page are smaller than those of the film
    const home = page ? k.pr(t, k.from + 0.1, k.from + 0.7) : k.clamp((since('s04.home') - 0.4) / 0.75), net = page ? k.pr(t, k.at('server') - 0.02, k.at('server') + 0.75) : k.clamp((since('s04.over') - 0.4) / 0.75), kept = 1 - 0.68 * k.calm(net);          // kept: how much light the company keeps when the server has it
    const [ow, oh, cols, rows, pw, ph, gx, gy, up] = k.pick([480, 960, 3, 5, 98, 112, 40, 40, 52], [560, 620, 4, 3, 94, 98, 36, 34, 46]), [rw, rh, unit] = k.pick([426, 860, 92], [750, 560, 84]), HOME = k.pick([0, 4, 2, 8], [0, 5, 2, 7]);
    const more = page ? k.pick(ph + gy, 0) : 0, foot = page ? 460 : 0, stands = (id, w, h, higher = 0) => { const m = rest(id), top = m.y - h / 2 - higher, rises = page ? 0 : (k.H + 90 - top) * (1 - k.spring(since(id), 1.7, 0.9)); return [m.x - w / 2, top + rises, w, h + higher + foot]; };          // both rise from below the lower edge of the picture
    const house = stands('s04.office', ow, oh, more), hall = stands('s04.hall', 330, 480), rack = stands('s04.rack', rw, rh, more), floors = rows + (more ? 1 : 0), side = (ow - cols * pw - (cols - 1) * gx) / 2;
    const windowAt = n => [house[0] + side + (n % cols) * (pw + gx), house[1] + up + Math.floor(n / cols) * (ph + gy), pw, ph], slot = i => [rack[0] + 26 + unit * 0.18, rack[1] + 26 + i * (unit + 14) + unit * 0.18, unit * 0.64, unit * 0.64];

    /** The body of a thing: a dark card with a fine edge, on which a little light lies at the top. */
    const body = (box, r, draw) => sheet(box, { r, fill: color.nightCard, shadow: true }, () => { const [x, y, w, h] = box; k.glow(x + w * 0.2, y, w * 0.9, color.onNight, 0.1); draw(x, y, w, h); k.outline(x + 1.5, y + 1.5, w - 3, h + 60, r, pale(0.26), 3); });
    /** A flat piece of a building: its roof, which goes a little over the walls, and the small house on it. */
    const flat = (x, y, w, h, o) => { k.fill(x, y, w, h, 6, color.nightCard); k.fill(x, y, w, h, 6, pale(o)); };

    k.bg(color.night);
    k.glow(k.pick(540, 960), k.H, k.pick(1100, 1200), color.accent, 0.2);
    shine([house[0] - 24, house[1] + 60, ow + 48, oh], 60, 300, 0.5 * k.calm(home) * kept);
    head({ dark: true });
    // each half of the sentence comes with its picture, in the wide film right above it. The words are drawn before the two places, so they rise from behind a roof and not across it, and they leave before it gets light
    const word = { size: 84, align: 'left', color: color.onNight };
    k.group({ x: 0, y: 0, o: page ? 1 : 1 - part(since('s04.day'), 0.06, 0.16) }, () => {
      k.type('local', k.mo('s04.local', t), { ...word, size: k.pick(160, 150), from: 'top' });
      k.type('house', k.mo('s04.athome', t), word);
      k.type('or', k.mo('s04.or', t), { ...word, size: 62, face: 'body', weight: 500 });
      k.type('server', k.mo('s04.onserver', t), word);
      k.type('germany', k.mo('s04.germany', t), { ...word, color: color.accent2 });
    });
    if (!tall) {                                                                                  // a lower wing behind the office
      flat(hall[0] - 10, hall[1] - 14, hall[2] + 20, 22, 0.2);
      body(hall, 8, (x, y, w) => { for (let row = 0; row < (page ? 7 : 4); row++) for (let i = 0; i < 2; i++) pane([x + w - 112 - i * 104, y + 53 + row * 118, 68, 78], 9, kept * lamp(home, 6 + row * 2 + i, 14), { bright: 0.4 }); });
    }
    // the office: floors with windows, and a door. Behind four of the windows lie the sources
    flat(house[0] + ow - k.pick(170, 210), house[1] - 58, k.pick(110, 130), 60, 0.1); flat(house[0] - 12, house[1] - 14, ow + 24, 22, 0.2);
    body(house, 8, x => {
      for (let n = 0; n < floors * cols; n++) {
        const at = windowAt(n), i = HOME.indexOf(n); if (n % cols === 0 && n) k.fill(x, at[1] - gy / 2 - 1.5, ow, 3, 0, pale(0.09));          // the floor
        pane(at, 14, kept * (i < 0 || page ? lamp(home, i < 0 ? 4 + n / 2 : i, 14) : +(into(i) >= 1)), { source: page && i >= 0 ? i : undefined, bright: i < 0 ? 0.36 : 1 });
      }
      const mid = x + ow / 2, dw = 2 * pw + gx, top = windowAt(floors * cols)[1] + 6;
      k.fill(mid - dw / 2 - 26, top - 20, dw + 52, 12, 6, pale(0.2)); for (const l of [mid - dw / 2 + 2, mid + 6]) pane([l, top + 10, dw / 2 - 8, 380], 10, kept * lamp(home, 3, 14), { bright: 0.7 });
    });
    // the rack: one server below the other, each with its place for a source, its disks and its two lights
    shine([rack[0], rack[1] + 60, rw, rh], 60, 300, 0.5 * k.calm(net));
    body(rack, 24, (x, y, w, h) => {
      const bays = k.pick(6, 15), from = x + 26 + unit + 12, step = (w - 26 - 96 - (from - x)) / bays;
      for (let i = 0; i < Math.ceil(h / (unit + 14)); i++) {
        const top = y + 26 + i * (unit + 14), m = top + unit / 2, p = lamp(net, i * 1.6, 14);
        k.fill(x + 26, top, w - 52, unit, 14, pale(0.07 + 0.05 * p)); pane(slot(i), 12, p, { source: page && i < 4 ? i : undefined, bright: i < 4 ? 1 : 0.36 });
        for (let j = 0; j < bays; j++) {                                                           // the disks work: each of them now a little brighter, now a little darker
          const beat = (t - k.from) * 1.5 + k.rnd(i * 17 + j) * 5, a = Math.floor(beat), live = k.lerp(k.rnd(a * 7 + i * 31 + j * 3), k.rnd(a * 7 + 7 + i * 31 + j * 3), k.calm(beat - a)), disk = [from + j * step + 3, m - unit * 0.27, step - 8, unit * 0.54, 5];
          k.fill(...disk, pale(0.1)); k.fill(...disk, color.accent2, p * (0.2 + 0.6 * live));
        }
        for (const [j, light] of [[0, color.onNight], [1, color.accent2]]) { const dot = [x + w - 96 + j * 32, m - 8, 16, 16]; k.fill(...dot, 8, pale(0.16)); if (p > 0) { shine(dot, 8, 24, p); k.fill(...dot, 8, light, p); } }
      }
    });
    // the four tiles on their way: from the list into the windows, and over into the rack
    if (!page) for (let i = 0; i < 4; i++) {
      const a = into(i), b = over(i), [x, y, w, h] = mix(mix(tile(i), windowAt(HOME[i]), a), slot(i), b), high = 60 * Math.sin(Math.PI * a) + 130 * Math.sin(Math.PI * b);
      pane([x, y - high, w, h], k.lerp(k.lerp(34, 14, a), 12, b), 1, { source: i });
    }

    // the contracts come out of their slot and open, and the daylight comes from behind them. The next scene begins with exactly this
    const day = page ? 0 : since('s04.day'), out = k.calm(day / 0.38), light = k.calm((day - 0.08) / 0.38), box = mix(slot(FOUND), last.box, out); if (day <= 0) return;
    flood(mix(box, ALL, light), k.lerp(k.lerp(12, 44, out), 90, light), color.paper, () => { ground(); head({ sign: 0 }); });
    sheet(box, { r: k.lerp(12, 44, out), shadow: true }, () => {
      const come = part(out, 0.3, 0.55), frame = contract(box, last.laid, { named: part(out, 0.94, 1), o: come }); k.group({ x: 0, y: 0, o: come }, () => k.line(ring(frame, [frame[0], frame[1] + frame[3] / 2], 3), 1, 8 * box[2] / last.box[2], color.accent));
      pane(box, 0, 1 - part(out, 0.1, 0.4), { source: FOUND, dark: false });
    });
  },
};

// Up to three parts worth pointing at. The upper card goes near to one after the other, the lower one shows the whole and lights up where we are.
// PARTS: the text, the words of the photo that belong to it, and the air around them. The first one is exactly what `ask`, `steps` and `compare` end with, the last one what `end` begins with: so it fits between them and nothing jumps. A thing without words takes numbers instead, [x, y, near]: 0.5, 0.3, 2.5 is the middle of the upper third, 2.5 times as near.
const PHOTO = 'answer', PARTS = [
  ['part1', ['Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', 'automatisch um', '12 Monate.'], 68],
  ['part2', ['FUNDSTELLEN', 'verlängert sich der Vertrag automatisch um weitere 12 Monate.'], 40],
  ['part3', ['§ 7 Laufzeit und Kündigung', 'mit einer Frist von drei Monaten#2', 'Grund bleibt unberührt.'], 34],
];
const W = 950, H = 490, HIGH = 850;

export default {
  id: 's07',
  draw(t, k) {
    const card = k.mo('s07.card', t), low = k.mo('s07.low', t), words = PARTS.map(([id]) => k.mo(`s07.${id}`, t)), sheet = { fill: k.color.paper, r: 40, shadow: true }, [, , all, high] = k.crop(PHOTO, [], W, H);
    const spots = PARTS.map(([, at, air]) => typeof at[0] === 'string' ? k.crop(PHOTO, at, W, H, air) : [at[0] - all / at[2] / 2, at[1] - high / at[2] / 2, all / at[2], high / at[2]]);
    const go = m => k.calm(k.clamp((m.age - 0.2) / 0.6)), crop = spots.reduce((from, to, i) => k.zoom(from, to, go(words[i]))), seen = k.pick(640, 690);
    const live = k.lerp(1.03, 1, go(words.at(-1))) * k.lerp(1, 1.03, k.pr(t, k.from, k.to));      // it begins and ends exactly as near as the scenes around it

    k.bg(k.color.night);
    k.glow(card.x, card.y + 300, 1000, k.color.accent, 0.3);
    PARTS.forEach(([id], i) => k.type(id, words[i], { size: k.pick(200, 140), w: k.pick(950, 660), align: 'left', color: k.color.onNight }));
    k.card(low, { w: W, h: HIGH, ...sheet }, () => {
      const page = k.pick(1, 0.94), [a, , b, c] = k.crop(PHOTO, [], W, seen), [l, u, w, h] = crop;      // wide a little smaller, so that the last part does not touch the edge of the picture
      const x = share => Math.round(((share - a) / b - 0.5) * W * page), y = share => Math.round(share / c * seen * page) - HIGH / 2;      // whole pixels, or a thin line shows between two dark areas
      const dim = (x1, y1, x2, y2) => k.fill(x1, y1, x2 - x1, y2 - y1, 0, k.alpha(k.color.night, 0.5));
      k.put(PHOTO, 0, (seen * page - HIGH) / 2, W * page, { crop: [a, 0, b, c] });
      dim(-W / 2, -HIGH, W / 2, y(u)); dim(-W / 2, y(u + h), W / 2, HIGH); dim(-W / 2, y(u), x(l), y(u + h)); dim(x(l + w), y(u), W / 2, y(u + h));
    });
    k.card(card, { w: W, h: H, ...sheet }, () => k.put(PHOTO, 0, 0, W * live, { crop, soft: 40 }));
    k.type('s07.note', k.mo('s07.note', t), { size: 56, face: 'body', align: 'left', color: k.alpha(k.color.onNight, 0.7) });
  },
};

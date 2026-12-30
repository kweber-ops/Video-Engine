// Somebody presses the button, and the answer comes: the upper card grows, because now it has something to show. Then the lower card goes on with the places where the answer stands.
// All words stand like this in the photos `question`, `answer` and `sources`. After hook.js the question is typed already, so `s02.type` lies before the scene. Without hook.js: `s02.type` at 0.1, `l3`, `s02.places` and `until` of `s02.simply` 1.8 s later, and the scene 5.5 s long.
// Something else is pressed, a file or a link? Its photo takes the place of `question`, its words are BUTTON, FLAT is as high as H, `from` is the k.crop of what one sees before, and `soft` is 90, because the camera cuts lines on its way. Then k.rows, `empty` and `s02.type` go out.
const QUESTION = 'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', BUTTON = 'Fragen', ANSWER = [QUESTION, 'automatisch um', '12 Monate.'];
const LIST = ['Ein durchsuchbarer Ort', 'Bedienungsanleitung_Presse_P200.pdf', 'Rückfrage Vertragslaufzeit'];
const W = 950, FLAT = 240, H = 490, HIGH = 850, LETTERS = 34;      // the upper card with the question and with the answer, the lower card, and how many letters are typed in a second

export default {
  id: 's02',
  draw(t, k) {
    const card = k.mo('s02.card', t), low = k.mo('s02.low', t), tap = k.mo('s02.tap', t), press = t - tap.age, typed = k.clamp(k.mo('s02.type', t).age * LETTERS / QUESTION.length);
    const go = k.calm(k.pr(t, press - 0.6, press - 0.1)), come = k.out(k.pr(t, press + 0.2, press + 0.6)), then = k.out(k.clamp(k.mo('s02.places', t).age / 0.5));      // to the button, the answer, the places
    const live = k.lerp(1, 1.03, k.pr(t, press + 0.2, k.to)), h = k.lerp(FLAT, H, come), page = k.crop('answer', ANSWER, W, H, 68), seen = k.pick(640, 690);
    const sheet = { fill: k.color.paper, r: 40, shadow: true }, large = { w: k.pick(950, 660), align: 'left', color: k.color.ink };

    k.bg(k.color.card);
    k.glow(card.x, card.y + 300, 900, k.color.accent2, 0.22);
    k.type('simply', k.mo('s02.simply', t), { ...large, size: k.pick(270, 186) });
    k.type('there', k.mo('s02.there', t), { ...large, size: k.pick(140, 102) });
    k.card({ ...low, y: low.y - k.pick(0, H - h) }, { w: W, h: HIGH, ...sheet }, () => {
      if (then < 1) k.put('sources', 0, (seen - HIGH) / 2 - HIGH * then, W * 1.03, { crop: k.crop('sources', LIST, W, seen, 60), soft: 40 });
      if (then > 0) k.put('answer', 0, (seen - HIGH) / 2 + HIGH * (1 - then), W * live, { crop: [page[0], page[1] + page[3] - 0.01, page[2], page[3] * seen / H] });      // where the upper card ends, and a little air
    });
    k.card({ ...card, y: card.y + k.pick(1, -1) * (H - h) / 2 }, { w: W, h, ...sheet }, () => {      // tall it grows upwards, wide downwards
      if (come < 1) k.group({ x: 0, y: -(FLAT + H) / 2 * come }, () => {
        const [a, b, c, d] = k.crop('question', QUESTION, W, FLAT, 80), from = [Math.max(0, a - c * k.lerp(0.063, 0, k.calm(typed))), b, c, d];      // first one sees where the field begins, then the view goes along with what is typed
        const crop = k.zoom(from, k.crop('question', BUTTON, W, FLAT, 96), go);
        const photo = k.put('question', 0, 0, W * 1.03, { crop, soft: 30, o: typed < 1 ? 0 : 1 }), words = photo.box(QUESTION), button = photo.box(BUTTON);
        if (typed < 1) { k.put('empty', 0, 0, W * 1.03, { crop, soft: 30 }); k.rows('question', QUESTION, words[0] + words[2] / 2, words[1] + words[3] / 2, words[2], words[3], typed); }
        k.tap(button[0] + button[2] / 2, button[1] + button[3] / 2, k.pr(t, press, press + 0.4), k.color.ink);
      });
      if (come > 0) k.put('answer', 0, (FLAT + H) / 2 * (1 - come), W * live, { crop: page, soft: 40 });
    });
    k.type('s02.note', k.mo('s02.note', t), { size: 56, face: 'body', align: 'left', color: k.color.muted });
  },
};

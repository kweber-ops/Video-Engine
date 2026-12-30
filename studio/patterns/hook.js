// The first scene. The question stands there in large letters from the first picture on. Each word gets strong when it is spoken, and at the same moment it is typed into the program, whose cards come up from below.
// QUESTION is the text `question`, and it stands exactly like this in the photo `question`. `empty` is the same page before anybody types. `sources` shows what the program searches, LIST are the words of it that people should see.
// A shorter question needs larger letters, so that it fills three or four lines again and leaves no hole above the card: "Welche Frist hat Halle 3?" has k.pick(170, 120) and stands at y 355 when tall. The sound `s01.keys` clicks 22 times, for as long as this question is spoken, so a shorter one needs a smaller `count`.
// Nothing is typed in your product? Then show a photo in the upper card with one k.put, and leave `empty`, k.rows and `s01.keys` out. FLAT is 490 then, here and in `ask`, and both cards stand where the next scene has them: tall y 917 and 1715, wide y 315 and 1023. Above them a tall film has room for a question of two lines, 120 px at y 355.
const QUESTION = 'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', LIST = ['Ein durchsuchbarer Ort', 'Bedienungsanleitung_Presse_P200.pdf', 'Rückfrage Vertragslaufzeit'];
const W = 950, FLAT = 240, HIGH = 850;      // the width of the cards, the height of the upper one and of the lower one. ask.js goes on with the same measures

export default {
  id: 's01',
  draw(t, k) {
    const first = k.mo('s01.question', t), last = k.mo('s01.spoken', t), card = k.mo('s01.card', t), low = k.mo('s01.low', t);
    const said = first.age / (first.age - last.age), live = k.lerp(1, 1.03, k.pr(t, k.from, k.to));      // the way from the first word to the last, and a slow approach
    const seen = k.pick(640, 690), sheet = { fill: k.color.paper, r: 40, shadow: true }, words = (p, color) => k.typed('question', p, first.x, first.y, k.pick(950, 660), { size: k.pick(116, 84), face: 'display', color });

    k.bg(k.color.card);
    k.glow(card.x, card.y + 300, 900, k.color.accent2, 0.22);
    words(1, k.alpha(k.color.ink, 0.5));
    words(said, k.color.ink);
    k.card(low, { w: W, h: HIGH, ...sheet }, () => k.put('sources', 0, (seen - HIGH) / 2, W * live, { crop: k.crop('sources', LIST, W, seen, 60), soft: 40 }));      // higher than what one sees, so that its round corners stay below the picture
    k.card(card, { w: W, h: FLAT, ...sheet }, () => {
      const [a, b, c, d] = k.crop('question', QUESTION, W, FLAT, 80), crop = [Math.max(0, a - c * k.lerp(0.063, 0, k.calm(k.clamp(said)))), b, c, d];      // first one sees where the field begins, then the view goes along with what is typed
      const [l, u, w, h] = k.put('question', 0, 0, W * live, { crop, o: 0 }).box(QUESTION);
      k.put('empty', 0, 0, W * live, { crop, soft: 30 });
      k.rows('question', QUESTION, l + w / 2, u + h / 2, w, h, said);
    });
    k.type('s01.note', k.mo('s01.note', t), { size: 56, face: 'body', align: 'left', color: k.color.muted });
  },
};

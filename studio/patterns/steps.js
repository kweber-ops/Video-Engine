// Three steps, one after the other: its word gets strong, the upper card shows what happens there, and the step before gets its tick. Use it when the order matters.
// STEPS: the text, the photo, the words of it that people should see, the air around them, and by how much the photo sits lower, because above the question there is an icon. The lower card shows LIST of the photo `sources`, and with the last step it goes on where the upper one ends.
const QUESTION = 'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', LIST = ['Ein durchsuchbarer Ort', 'Bedienungsanleitung_Presse_P200.pdf', 'Rückfrage Vertragslaufzeit'];
const STEPS = [['step1', 'sources', ['Quellen', 'Dokumente'], 54, 0], ['step2', 'question', ['Was möchten Sie wissen?', QUESTION, 'Fragen', 'Durchsucht:'], 98, 36], ['step3', 'answer', [QUESTION, 'automatisch um', '12 Monate.'], 68, 0]];
const W = 950, H = 490, HIGH = 850;

export default {
  id: 's05',
  draw(t, k) {
    const card = k.mo('s05.card', t), low = k.mo('s05.low', t), words = STEPS.map(([id]) => k.mo(`s05.${id}`, t)), live = k.lerp(0.965, 0.995, k.pr(t, k.from, k.to)), sheet = { fill: k.color.paper, r: 40, shadow: true };
    const came = words.map(m => k.out(k.clamp(m.age / 0.5))), now = came[1] + came[2], page = k.crop('answer', STEPS[2][2], W, H, 68), seen = k.pick(640, 690);      // 0, 1, 2: which step is in the picture, and the way between two of them

    k.bg(k.color.card);
    k.glow(card.x, card.y + 300, 900, k.color.accent2, 0.22);
    STEPS.forEach(([id], i) => {
      const m = words[i], next = words[i + 1], done = next ? next.age : m.age - 0.9, pop = k.spring(k.clamp(done, 0, 9), 3, 0.6), x = m.x + k.pick(890, 600);
      k.type(id, { x: m.x, y: m.y }, { size: k.pick(108, 110), w: k.pick(800, 520), align: 'left', color: k.alpha(k.color.ink, k.lerp(0.22, 1, k.clamp(m.age / 0.2))) });
      if (done > 0) k.group({ x, y: m.y, s: pop }, () => { k.fill(-44, -44, 88, 88, 44, k.color.accent); k.icon('check', 0, 0, 52, k.color.onAccent); });
    });
    k.card(low, { w: W, h: HIGH, ...sheet }, () => {
      if (came[2] < 1) k.put('sources', 0, (seen - HIGH) / 2 - HIGH * came[2], W * live, { crop: k.crop('sources', LIST, W, seen, 60), soft: 70 });
      if (came[2] > 0) k.put('answer', 0, (seen - HIGH) / 2 + HIGH * (1 - came[2]), W * live, { crop: [page[0], page[1] + page[3] - 0.01, page[2], page[3] * seen / H] });      // where the upper card ends, and a little air
    });
    k.card(card, { w: W, h: H, ...sheet }, () => STEPS.forEach(([, photo, part, air, down], i) => { if (Math.abs(i - now) < 1) k.put(photo, 0, (i - now) * H + down, W * live, { crop: k.crop(photo, part, W, H + 2 * down, air), soft: 70 }); }));
    k.type('s05.note', k.mo('s05.note', t), { size: 56, face: 'body', align: 'left', color: k.color.muted });
  },
};

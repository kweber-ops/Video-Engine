// The answer: it stands on the beat in the blue card that was the button, by far the largest thing in the film.
// Two seconds are enough for it. If the voice needs more, let the second text come later, so that something new comes every 1.2 seconds.
export default {
  id: 's02',
  draw(t, k) {
    k.shared.answer({
      line: 'l2',                              // the line that says the answer
      field: k.mo('s02.field', t),             // the question, small, above it
      card: k.mo('s02.card', t),               // the blue card
      rows: text => k.mo(`s02.${text}`, t),    // each text of the answer comes with the movement of its name
    });
  },
};

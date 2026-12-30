// The end: the blue closes into the button, one sentence, the sender, and the page with its place.
export default {
  id: 's04',
  draw(t, k) {
    k.shared.end({
      words: k.mo('s04.words', t),             // the sentence
      button: k.mo('s04.button', t),           // the blue closes into the button
      sender: k.mo('s04.sender', t),           // address and logo
      page: k.mo('s04.page', t),               // the page moves to its last place
      tap: k.mo('s04.tap', t),                 // a finger presses the button
      marker: k.mo('s04.marker', t),           // the last movement: over the end of the sentence and over the place on the page
    });
  },
};

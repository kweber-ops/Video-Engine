// The question: it is typed and read, the button leaves its field and is pressed.
export default {
  id: 's01',
  draw(t, k) {
    k.shared.ask({
      line: 'l1',                              // the line that reads the question
      field: k.mo('s01.field', t),             // the field, there from the first picture on
      button: k.mo('s01.button', t),           // 1.8 seconds before the answer the button leaves the field, half a second later it is pressed
    });
  },
};

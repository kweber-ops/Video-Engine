// The proof: the page of the product comes up, and a marker runs over the words that say the same as the answer.
export default {
  id: 's03',
  draw(t, k) {
    k.shared.proof({
      field: k.mo('s03.field', t),             // the question
      card: k.mo('s03.card', t),               // the answer gets smaller and makes room
      page: k.mo('s03.page', t),               // the page comes up
      marker: k.mo('s03.marker', t),           // the marker starts, all else on the page gets paler
      place: k.mo('s03.place', t),             // the marker has arrived, and the place where it stands gets its moment
    });
  },
};

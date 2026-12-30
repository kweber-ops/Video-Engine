# The real product in the film

The product itself is the strongest picture you have. Do not draw it again and do not take a screenshot by hand. `npx studio shoot <film>` opens the page, does the steps, photographs the part you name in high resolution, and measures where every word, every button, every field and every card stands in it. A scene can then go to a word by its name.

## The list
You write it by hand, `projects/<film>/assets/shots.json`. `studio/patterns/shots.json` is one that works.

```json
{ "version": 1, "shots": [
  { "id": "button", "url": "demo/index.html?view=ask", "size": [1600, 1000], "scale": 6, "around": "Fragen", "product": true, "fact": "none" },
  { "id": "answer", "url": "demo/index.html?view=ask", "size": [1600, 1000], "scale": 5, "around": ["Vertrag.pdf", "Kalenderquartals"], "width": 430,
    "steps": [{ "type": "Welche Frist gilt?", "into": "input" }, { "click": "text=Fragen" }, { "wait": "#result" }],
    "hide": [".cookie-note"], "product": true, "fact": "F2" }
] }
```

| | |
|---|---|
| `id` | the name for the scene: letters, digits, hyphens |
| `url` | a file or folder of this repository, also with `?…`, or a full address. If the product has a server of its own, start it first and use `http://localhost:…` |
| `size` | the window in pixels: `[1440, 900]` like on a computer, `[390, 844]` like on a phone |
| `scale` | 1 to 6, pixels of the photo for one of the page: 5 or 6 for one button, one field, one card, 2 for a whole window |
| `around` | **take this first**: words that one reads on the page. The photo is the smallest box that holds all of them, whole and with its own corners: a button, a field, a row, a card. The first and the last words of a card give you the card |
| `width` | that box gets so many pixels wide before the photo is taken, as in a narrower window, so that its rows break anew and its letters become large in the film: 360 to 430 for the tall picture |
| `select`, `clip` | instead of `around`: an element by CSS, `text=Fragen` or `xpath=//…`, or `[left, top, width, height]` in the window. Without any of them it is the whole window |
| `steps` | what is done first: `{ "click": "…" }`, `{ "type": "…", "into": "…" }`, `{ "press": "Enter" }`, `{ "wait": 1 }` in seconds, or `{ "wait": "#result" }` until that is there. Typing one space empties a field of its placeholder |
| `hide` | what does not appear in the photo. Its place stays empty |
| `product` | `true` if it shows the product, for check 1 |
| `fact` | where the words in the photo come from: `"F2"`, `["F1", "F3"]`, or `"none"` if they claim nothing |

A program that has to be bundled first (TypeScript, React) needs one more entry beside `shots`: `"build": { "entry": "demo/src/main.tsx", "out": "demo/dist/app.js" }`. `out` lies in a folder called `dist`. The studio writes only over a file that it has made itself.

## Which moment, which part
- Photograph the moment the scene talks about. If the voice says "die Antwort", the question is typed in and the answer is there.
- Whole parts, never pieces: one card, one field, one button. What the edge of a card cuts looks careless, and check 8 names it.
- The letters that matter are at least 36 px high in the tall film and 30 px in the wide one. A whole computer screen is far below that. So photograph the one card that proves it, narrow, and not the screen around it.
- Two photos of the same thing, before and after a step, have the same `around` and `width`. Then the page stays where it is and only the new thing appears.
- Pictures that nothing shows any more: delete the file and its entry in `assets/assets.json` by hand.

## What must not be in it
- The words in a photo are part of the film. If they claim something, a fact has to cover it. If not, `hide` it or take a smaller part.
- Only sample data. No real customer, no real name, no login, no key: `shots.json` and the photos are kept in git.

## A picture that you already have
A photo of the machine, a logo of a customer, a photo of the building: put the file into `projects/<film>/assets/` and name it by hand in `assets/assets.json`: `{ "id": "haus", "file": "haus.jpg", "w": 2400, "h": 1600, "source": "from the person, 2026-05-04", "fact": "none" }`. `w` and `h` are its real pixels, upright. `source` says where it comes from and that it may be used: ask the person. It is kept in git with everything a camera has written into it, also the place. Its words are not measured, so look yourself whether they claim something.

## In the scene
Set the words exactly as they stand in the photo; the answer of `shoot` lists them, and says which stand there more than once. `'Seite 4#2'` is the second time, counted as one reads. Signs do not count: `1` is found in "(1)" as well.

```js
k.card(m, { w: 950, photo: 'answer', from: 'top', shadow: true }, photo => {      // the photo, whole
  photo.marker('Frist von drei Monaten', k.spoken('l3', t));                      // the marker keeps up with the voice
});
```

| | |
|---|---|
| `photo.marker(words, p)` | a marker runs over these words, row by row, p 0 to 1. If the product has marked them already, its own marker is not there yet at 0. The same over a text of the film: `marker: [p, k.dye('answer', words)]` in its style |
| `photo.tap(words, p)` | presses the button with these words: all of it gets darker, and a ring leaves its edge |
| `photo.typed(words, p, 'empty')` | types these words, `empty` is a photo of the same part before anybody has typed |
| `photo.strong(words, p)` | makes pale words readable. Directly after the photo is drawn, once |
| `photo.frame(words, p, margin)` | a frame around these words that draws itself |
| `photo.box(words, margin)`, `photo.around(words)`, `photo.at` | where the words stand right now, the button, field or card around them, and the photo itself: `[left, top, width, height]`, for `k.fill`, `k.outline` or the end of a line |
| `k.high(photo, width)` | how high the whole photo is at this width |
| `k.rows(photo, words, x, y, w, h, p)` | exactly these words, cut out of the photo, in rows, as large as they fit into w x h around x, y. p types them. For one long row that is too small as a whole: `['Welche Frist hat', 'der Wartungsvertrag?']` |

**Going nearer.** `k.put('answer', 0, 0, w, { crop })` shows a part, and `crop` comes from the words:

| | |
|---|---|
| `k.crop(photo, words, w, h, margin)` | the part that shows these words in an area of w x h, as large as the photo is sharp. A list shows all of them. `[]` is as much of the photo as fits |
| `k.zoom(from, to, p)` | the part on the way from one to the other, p 0 to 1. It looks equally fast all the way |

Where such a part ends it cuts what stands there. Let those edges fade out with `soft: 90`, or take the whole card with `photo:` instead.

The words and their order stay as they are in the product.

# The real product in the film

The product itself is the strongest picture you have. Do not draw it again and do not take a screenshot by hand. `npx studio shoot <film>` opens the page, does the steps, photographs the part you name in high resolution, and measures where every word stands in it. A scene can then go to a word by its name.

## The list
You write it by hand, `projects/<film>/assets/shots.json`. `studio/patterns/shots.json` is one that works: an empty field, the question in it, the answer.

```json
{ "version": 1, "shots": [
  { "id": "answer", "url": "demo/index.html?view=ask", "size": [1600, 1000], "scale": 3, "clip": [298, 65, 1302, 935],
    "steps": [{ "type": "Welche Frist gilt?", "into": "input" }, { "click": "text=Fragen" }, { "wait": "#result" }],
    "hide": [".cookie-note"], "product": true, "fact": "F2" }
] }
```

| | |
|---|---|
| `id` | the name for the scene: letters, digits, hyphens |
| `url` | a file or folder of this repository, also with `?…`, or a full address. If the product has a server of its own, start it first and use `http://localhost:…` |
| `size` | the window in pixels: `[1440, 900]` like on a computer, `[390, 844]` like on a phone. A layout for phones is good for the tall film: everything in it is large |
| `scale` | 1 to 6, pixels of the photo for one of the page: 2 if it is shown as a whole, 3 or 4 if the film goes close |
| `select` | only this element: CSS, `text=Fragen`, or `xpath=//…`. Or `clip`: `[left, top, width, height]` in the window. Without both it is the whole window. `select` is best for one window or list that fills a card of the film: then nothing of its neighbours shows at the edge |
| `steps` | what is done first: `{ "click": "…" }`, `{ "type": "…", "into": "…" }`, `{ "press": "Enter" }`, `{ "wait": 1 }` in seconds, or `{ "wait": "#result" }` until that is there. Typing one space empties a field of its placeholder |
| `hide` | what does not appear in the photo. Its place stays empty |
| `product` | `true` if it shows the product, for check 1 |
| `fact` | where the words in the photo come from: `"F2"`, `["F1", "F3"]`, or `"none"` if they claim nothing |

A program that has to be bundled first (TypeScript, React) needs one more entry beside `shots`: `"build": { "entry": "demo/src/main.tsx", "out": "demo/dist/app.js" }`. `out` lies in a folder called `dist`.

## Which moment
- Photograph the moment the scene talks about. If the voice says "die Antwort", the question is typed in and the answer is there.
- Photos that follow each other have the same `size` and `clip`, one step more each time. Then the page stays where it is and only the new thing appears.
- Leave menus and everything unfinished out, but keep about 40 px of the page's own air beside its content.
- What the edge of a card cuts looks careless: half a line, half an icon, a strip of the next window. Look at every edge at full size. Another first or last word in `k.crop` helps, or a photo of only that window with `select`.
- Pictures that nothing shows any more: delete the file and its entry in `assets/assets.json` by hand.

## What must not be in it
- The words in a photo are part of the film. If they claim something, a fact has to cover it. If not, `hide` it or take a smaller part.
- Only sample data. No real customer, no real name, no login, no key: `shots.json` and the photos are kept in git.

## A picture that you already have
A photo of the machine, a logo of a customer, a photo of the building: put the file into `projects/<film>/assets/` and name it by hand in `assets/assets.json`: `{ "id": "haus", "file": "haus.jpg", "w": 2400, "h": 1600, "source": "from the person, 2026-05-04", "fact": "none" }`. `w` and `h` are its real pixels, upright. `source` says where it comes from and that it may be used: ask the person. It is kept in git with everything a camera has written into it, also the place. Its words are not measured, so look yourself whether they claim something.

## In the scene
Set the words exactly as they stand in the photo; the answer of `shoot` lists them.

```js
const WORDS = 'Frist von drei Monaten';                       // outside of draw

const whole = k.crop('answer', [], w, h), near = k.crop('answer', WORDS, w, h, 60);
k.card(m, { w, h, fill: k.color.card, r: 40, shadow: true }, () => {
  const photo = k.put('answer', 0, 0, w, { crop: k.zoom(whole, near, p), soft: 40 });
  k.outline(...photo.box(WORDS, 14), 14, k.color.accent, 8, k.out(q));
});
```

| | |
|---|---|
| `k.crop(photo, words, w, h, margin)` | the part of the photo that shows these words in an area of w x h, as large as the photo is sharp. A list shows all of them: `['Kündigungsfrist', 'Seite 4']`. `[]` is as much of the photo as fits. What comes back is `[left, top, width, height]` as shares of the photo, 0 to 1 |
| `k.zoom(from, to, p)` | the part on the way from one to the other, p 0 to 1. It looks equally fast all the way |
| `photo.box(words, margin)` | where the words stand right now, `[left, top, width, height]`, for `k.outline`, `k.fill` or the end of a line. Where other words stand close, the margin gets smaller by itself, so that no frame runs through them. A soft mark instead of a frame: `k.fill(...photo.box('Seite 4', 6), 8, k.color.accent, 0.16)` |
| `photo.strong(words, p)` | makes pale words readable, darker or lighter on the same ground. Directly after `k.put`, once. p fades it in |
| `k.rows(photo, words, x, y, w, h, p)` | exactly these words, cut out of the photo, in rows, as large as they fit into w x h around x, y. p types them |
| `'Öffnen#2'` | the second time these words stand there, counted as one reads. Signs do not count: `1` is found in "(1)" as well |

## A row that is too long
A search field, the head of a table: one row as wide as the screen is too small as a whole in a tall film, and cut off as soon as you go near. Three ways:
- Show only the words that matter: `k.crop` with these words, on a card as wide and flat as they are.
- Set the row in several rows, broken between two words, on a card of its own: `k.rows('question', ['Welche Frist hat', 'der Wartungsvertrag?'], 0, 0, w - 100, h - 80, p)`.
- Nobody has to read its end: let the edge fade out with `soft: 90`. What a frame points at needs a larger margin then.

The words and their order stay as they are in the product.

## How large
Letters below 28 px cannot be read in a tall film, below 24 px in a wide one, and comfortable is 40 px. A whole computer screen is far below that. So show it only for a moment, as a picture, and then go near to the few words that matter.

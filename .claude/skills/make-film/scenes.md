# Drawing a scene

## The ready-made films
`npx studio new <film> --from question` gives you a film whose code is finished. Every size and every place follows from your words and photos, in both formats, so there is nothing to arrange. Put yours in, in this order, and look after every step (`npx studio look <film> --sheet`):

1. **Words**, with `op`: lines, texts, cues, each with its fact. Keep their ids, the scenes draw them by these names. `say` belongs to the old line: write a new one or remove it.
2. **Photos**, in `assets/shots.json`: the button that is pressed, and the part of your product that proves the answer, as narrow as on a phone. Keep the ids, or name the new ones in step 3.
3. **`SHOW`**, the block at the top of `scenes/shared.js`: which photo is which, and the words in it that prove the answer, letter by letter as they stand there. Beside each value stands what it does and what `''` means.
4. **Times**, with `op`, after the voice is recorded: a scene is as long as its line plus the air around it. The movements hang on the start of the scene or on a spoken word, so they come along.

**Leave the code below `SHOW` alone until these four are right.** What looks wrong then is nearly always a word that is too long or a photo that shows too much. After that it is yours: another picture in a scene is a few lines in its file, with the pieces that `k.shared` gives you.

### `question`: somebody asks, the product answers and proves it

| Scene | What people see | What to put in |
|---|---|---|
| `ask`, 4 s | from the first picture on: sign and name of the product, the question large in its field. It is typed while the voice reads it, the button leaves the field and is pressed, and its blue opens over the picture | the question in the words of the viewer, one to three rows. `searched`: what the product looks through |
| `answer`, 2 s | the largest text of the film, on the beat, in the card that was the button | one number or two to three words as the first text, the rest as the second one |
| `proof`, 4 s | the answer makes room, the real page comes up, one marker runs over the proving words on it and over the answer, in step | the photo of the page, `marked`, `same`, `place`. No page that proves it: leave this scene out and set `page: ''` |
| `end`, 5 s | the blue closes into the button of your offer. Sentence, address and logo are there within half a second, the page stays | what the viewer has from it, in two short sentences and one that closes them |

What goes on from one scene into the next is the reason why it feels like one piece: the strip with sign and name stays, the pressed button becomes the card of the answer, the answer stays when the page comes, and the blue at the end is the same blue. Keep that when you change something.

### `steps` and `compare`: the same film with another third scene
Both begin and end like `question`, with the same `SHOW`. Instead of `proof` they have:

| Scene | What people see | What to put in |
|---|---|---|
| `steps`, 4 s | three words below each other. Each gets strong when its step comes, the card shows what happens there, and the step before gets its tick | the three words as texts, and `STEPS` at the top of the file: for each word its photo and the words in it that people should see |
| `compare`, 4 s | one word and one photo, then an edge runs across once and both change | two photos of the same view in the same size. `BEFORE`, `AFTER` and `SHOW` at the top of the file |

### One more scene in a film
`studio/patterns/` holds these scenes, and two more that fit between others: `callouts`, one photo and up to three parts of it, one after the other, and `turn`, a product that turns once, from a sequence of pictures.

1. Copy the `.js` into `projects/<film>/scenes/` and give it the number of the scene: change `s07` everywhere in it and in the `.json` beside it.
2. The `.json` has its texts, movements, sounds and music. Put in your words with their facts, only the languages of your film, and send it with `op`, after the scene itself.
3. Take the photos it names from `studio/patterns/shots.json` as a model for yours: the same `size` and `clip` for all of them, then nothing jumps between them.

A scene that is all your own needs its music as well, or it is silent: an entry in `music/sections` with the id of the scene.

## The file
A scene is one file, `projects/<film>/scenes/s02.js`. It says how something looks at second `t`, nothing else.

```js
// One sentence: what people see here and why.
export default {
  id: 's02',                                        // the name of the file
  draw(t, k) {                                      // t is the second of the film, k is the kit
    const title = k.mo('s02.title', t), page = k.mo('s02.page', t);      // movements from edit.json: where things are right now
    k.bg(k.color.paper);
    k.type('title', title, { w: k.pick(950, 660), h: k.pick(420, 600), from: 'top', align: 'left', color: k.color.ink });
    k.card(page, { w: 950, photo: 'answer', from: 'top', shadow: true }, photo => {      // a card that is this photo, whole
      photo.marker('mit einer Frist von drei Monaten', k.spoken('l3', t));               // the marker keeps up with the voice
    });
  },
};
```

**The one rule:** the picture depends only on `t` and `k`, because the film is drawn in any order, also backwards and on a page. So: no `import`, no `let` outside of `draw`, no clock, no `Math.random` (use `k.rnd(i)`), no timers, no page, no network, no `console`. What you set on `k.ctx` you also put back (`save`, `restore`).

- **Text** never stands in a scene, only the name of a text in `script.json`. Otherwise nobody can translate or check it.
- **Colours** come from `k.color`: paper, card, ink, muted, accent, accent2, onAccent, night, nightCard, onNight. Lighter with `k.alpha(k.color.ink, 0.1)`.
- **Places, starts, sizes** that the person may want to change are movements in `edit.json`, set with `op`. Measures inside a card may stand in the scene.
- **Seconds** count from the start of the scene: `k.from + 0.4`, never `8.9`. Then it can move in the plan.
- **What several scenes draw alike** stands once in `scenes/shared.js`, with the id `shared`: what its `draw` gives back is `k.shared` in every scene. Then nothing jumps at a change of scene, because both sides draw with the same code.

## Measures
Always in pixels of the full picture. `k.pick(tall, wide)` gives the value for the format that is drawn: two layouts of the same story, not one that is scaled.

| | Tall, 1080 x 1920 | Wide, 1920 x 1080 |
|---|---|---|
| Left edge of everything | x 65 | x 120 |
| Free for texts | y 269 to 1248, x 65 to 1015 | y 100 to 980, x 120 to 1800 |
| Cards | 950 wide, on over the lower edge | 950 wide at the right, from the top over the lower edge |

The free area is a limit for what people have to read, not a frame for the picture: photos and cards go on to the edges. `npx studio show <film>` names it for the places of your film.

## Time
| | |
|---|---|
| `k.mo(id, t)` | the movement as `{ x, y, s, r, o, age, id }`, already with its preset. `age` = seconds since its start, below 0 before it. Give the whole object on, so the studio knows what was moved |
| `k.pr(t, a, b)` | 0 to 1 on the way from second a to b |
| `k.spoken(line, t, words)` | 0 to 1: how much of a spoken line, or of these words in it, has been said. For letters and markers that keep up with the voice |
| `k.at(cue)` | the second of a cue |
| `k.from`, `k.to` | start and end of this scene |
| `k.calm(p)`, `k.out(p)` | makes a way 0 to 1 soft at both ends, or fast at first and soft at the end |
| `k.lerp(a, b, p)`, `k.clamp(x)` | between a and b, and never below 0 or above 1 |
| `k.spring(seconds, hz, damping)` | a spring from 0 to 1. 3.2 and 0.55 feel like `pop` |
| `k.rnd(i)` | looks random, always the same for the same i |

## Texts
`k.type(text, pose, style)` draws a text. `k.typed(text, p, x, y, width, style)` types it, p 0 to 1. `k.size(text, style)` tells how large it gets: `[width, height, size, width of its last row]`, for what stands below or beside it. `k.size('brand.logo', { size })` tells the same about the logo.

| In the style | |
|---|---|
| `w`, `h` | the area: the text breaks at its spaces and gets as large as it can in it. So you never guess a size, and another text or language still fits. With `w` alone it keeps its rows and only gets smaller until the longest one fits |
| `size` | the upper limit, or without `w` the size itself. A text with the role `note` needs none, it is as small as the brand allows |
| `from: 'top'` | y is the upper edge of its first letters and it grows downwards. Without it y is its middle |
| `with: ['one', 'two']` | these texts get one size, because they belong to one headline |
| `marker: [p, color]` | a marker runs over it, row by row. `k.dye(photo, words)` is the colour with which these words are marked in the photo |
| `color`, `face`, `weight`, `align`, `leading` | `face` is `display` for headlines or `body` |
| `flat` | puts line breaks into one row |
| `caret: false` | only for `k.typed`: without the line where the next letter comes, for words that nobody types |

## Pictures and shapes
| | |
|---|---|
| `k.bg(color)` | fills the picture. First line of every scene |
| `k.card(pose, { w, h, fill, r, shadow, from }, draw)` | a card, everything inside is cut at its edge, 0, 0 is its middle |
| `k.card(pose, { w, photo: 'answer', shadow, from }, photo => …)` | a card that is a photo, whole, with its own height and corners. `k.high('answer', w)` tells the height |
| `k.put(photo, x, y, width, { crop, soft, radius, o, r, s })` | a picture, x and y are its middle. `soft: 90` lets the edges at which `crop` cuts fade out over 90 px |
| `photo.marker`, `photo.tap`, `photo.typed`, `photo.frame`, `photo.box`, `photo.around`, `photo.strong`, `k.crop`, `k.zoom`, `k.rows` | everything about the words in a photo, see [photos.md](photos.md) |
| `k.frame(asset, p, x, y, width, { crop, whole })` | one picture of a sequence, p 0 to 1. Between two pictures it mixes both, and a phone page has only every second one. `whole: true` always shows one alone: take it when words, numbers or a clock are in the pictures |
| `k.group(pose, draw)` | several things moved, turned or scaled as one. Around the whole scene it is a camera |
| `k.icon(name, x, y, size, color)` | mail doc book table search house building server check cross plus arrow down lock shield chat user clock chart folder phone play gear cursor link |
| `k.fill(left, top, width, height, corner, color, opacity)` | an area. Measured from its corner, not its middle |
| `k.outline(left, top, width, height, corner, color, line, share)` | its frame. `share` 0 to 1 draws it clockwise from the top left |
| `k.line(points, p, width, color)` | a line through points, p = how much of it is drawn. `k.pointer` is the same, but left out on the product page, for lines that lead from words to things |
| `k.tap(x, y, p, color)` | a finger or a click, p 0 to 1. On a button in a photo take `photo.tap` |
| `k.glow(x, y, radius, color, opacity, [w, h, corner])` | soft light behind something. With a shape it follows the outline of a card, on dark ground |
| `k.logo(pose, size, onDark, sign)`, `k.bar()` | the logo with its name, at least 300 px wide in the last scene. `sign: true` is only its sign. The line at the bottom |
| `k.caption(t, x, y, style)` | the words that are spoken right now, three at a time |
| `k.ctx` | the canvas itself, for shapes the kit does not have. Never for text |

`k.format` is `tall` or `wide`, `k.mode` is `film` or `page`, `k.lang` is the language, `k.W` and `k.H` are the size of the picture.

What appears in time takes its share from `k.mo` or `k.pr`, not from `k.clamp((t - k.from - 1.6) / 0.4)`. Then the studio knows that something new happens there.

On the product page the same scene runs beside normal text, without free headlines, captions, logo, bar and pointer lines; text inside a card stays. Look at it with `npx studio look <film> --scene s02 --mode page`.

## Often wrong
- A movement that starts at 0 is invisible in the first picture. Take `t: -0.25` for a headline and `t: -2` for a card that was there before the cut.
- `k.fill` starts at a corner, `k.put` at the middle, `k.card` and `k.type` at the middle or, with `from: 'top'`, at their upper edge.
- The edge of a card cuts a button, a field or a row of the product: that is red. Show the whole part (`around` in shots.json, `photo:` in `k.card`), or let that edge fade out with `soft`.
- The same sentence stands there twice, once as a text of the film and once in the photo below it. One of them goes.
- A veil over the whole product hides it, whether from `k.fill` or a gradient. The shade belongs only behind the headline, or the headline gets a card. A strong icon behind words does the same to them: `k.alpha(color, 0.15)`.
- A frame around a card, or a line that leaves it, belongs behind the `k.card(…)` call. Inside, everything is cut at the edge.
- A card or a headline moves over a small text that stands in its way. Let the small text come when the way is free.
- A place in a photo is guessed in shares and lies beside the word. Use `photo.box('the word')`, it is measured.

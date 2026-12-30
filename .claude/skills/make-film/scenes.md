# Drawing a scene

## Start from a pattern
The scenes in `studio/patterns/` are green in all checks, with photos of a real program. Take one whenever it fits the thought.

| | |
|---|---|
| `hook` | first scene: the question in large letters, each word gets strong when it is spoken and is typed into the program, whose cards come up from below |
| `ask` | a finger presses the button and the answer arrives, large in words and in the program |
| `zoom` | the one dark scene: the camera goes to the place that proves it, a frame marks it |
| `steps`, `compare`, `callouts`, `turn` | three steps in order; before and after, with an edge that runs across; one picture and up to three parts of it; a sequence that turns once |
| `end` | last scene: the benefit in one sentence, one button, address and logo, while the card of the scene before goes down and stays in the picture |

1. Photograph your product like `studio/patterns/shots.json`: the same `size` and `clip` for all photos, then the cards fit together.
2. Copy the `.js` into `projects/<film>/scenes/`. At its top stand the words that you change and what else fits when your product works differently. The names of the photos stand in `k.put`, `k.crop` and `k.rows`. For another scene number change `s02` everywhere in both files.
3. The `.json` beside it has its lines, texts, cues, movements, sounds and music. Put in your words, their facts and only the languages of your film, and send it with `op`, after the scene itself.
4. Look at both formats and make it yours: another moment, another part of the photo.

A scene that is all your own needs its music as well, or it is silent: an entry in `music/sections` with the id of the scene, like the last one in `ask.json`. Only `s01` has one from the start, so leave that entry out if a pattern other than `hook` becomes your first scene.

## Fifteen seconds from four patterns
A film for a program that answers questions. With `npx studio new <film> --from empty` nothing of the example is in the way. For another product keep the order: somebody wants something, does it, gets it, sees the proof, knows where to go.

| Seconds | Scene | What people hear and see | What stays when the scene changes |
|---|---|---|---|
| 0 to 4 | `hook` | the question is asked and typed at the same time | both cards, the typed question, the note. Only the headline changes |
| 4 to 7.5 | `ask` | "Einfach fragen.", the finger, then the answer on its first word | both cards and the note. The ground gets dark |
| 7.5 to 11 | `zoom` | where it stands, and the frame around it | both cards. In `end` the upper one lies down on the lower one and uncovers button and sender |
| 11 to 15 | `end` | the benefit, then button and address rest for 3 s | |

If the question ends more than 1 s before the cut, the scene is too long: give half a second to the next one. If it began later, the first second would pass without a word. Two scenes that show the same part of a photo have its words and its margin in both files: change both, or the photo jumps at the cut.

## The file
A scene is one file, `projects/<film>/scenes/s02.js`. It says how something looks at second `t`, nothing else.

```js
// One sentence: what people see here and why.
export default {
  id: 's02',                                        // the name of the file
  draw(t, k) {                                      // t is the second of the film, k is the kit
    const card = k.mo('s02.card', t), h = k.pick(1200, 1000);      // a movement from edit.json: where the card is right now
    k.bg(k.color.paper);
    k.type('one', k.mo('s02.one', t), { size: k.pick(140, 102), w: k.pick(950, 660), align: 'left', color: k.color.ink });
    k.card(card, { w: 950, h, fill: k.color.card, r: 40, shadow: true }, () => {      // inside a card 0, 0 is its middle
      k.put('mails', 0, 0, 950 * k.lerp(1, 1.03, k.pr(t, k.from, k.to)), { crop: k.crop('mails', [], 950, h) });
    });
  },
};
```

**The one rule:** the picture depends only on `t` and `k`, because the film is drawn in any order, also backwards and on a page. So: no `import`, no `let` outside of `draw`, no clock, no `Math.random` (use `k.rnd(i)`), no timers, no page, no network, no `console`. What you set on `k.ctx` you also put back (`save`, `restore`).

- **Text** never stands in a scene, only the name of a text in `script.json`. Otherwise nobody can translate or check it.
- **Colours** come from `k.color`: paper, card, ink, muted, accent, accent2, onAccent, night, nightCard, onNight. Lighter with `k.alpha(k.color.ink, 0.1)`.
- **Places, starts, sizes** that the person may want to change are movements in `edit.json`, set with `op`. Measures inside a card may stand in the scene.
- **Seconds** count from the start of the scene: `k.from + 0.4`, never `8.9`. Then it can move in the plan.

## Measures
Always in pixels of the full picture. `k.pick(tall, wide)` gives the value for the format that is drawn: two layouts of the same story, not one that is scaled. The patterns have these, for a reel and a website:

| | Tall, 1080 x 1920 | Wide, 1920 x 1080 |
|---|---|---|
| Cards | 950 wide, middle at x 540, below the headline, the last one runs over the lower edge | 950 wide, middle at x 1325, from the top over the lower edge |
| Headline | left edge x 65, from y 269 down | left edge x 120, middle at y 480, at most 660 wide |
| Small note | left edge x 65, y 1214 | left edge x 120, y 914 |

The free area, `npx studio show <film>` names it, is a limit for texts, not a frame for the picture: cards and photos go on to the edges.

## Time
| | |
|---|---|
| `k.mo(id, t)` | the movement as `{ x, y, s, r, o, age, id }`, already with its preset. `age` = seconds since its start, below 0 before it. Give the whole object on, so the studio knows what was moved |
| `k.pr(t, a, b)` | 0 to 1 on the way from second a to b |
| `k.at(cue)` | the second of a cue |
| `k.from`, `k.to` | start and end of this scene |
| `k.calm(p)`, `k.out(p)` | makes a way 0 to 1 soft at both ends, or fast at first and soft at the end |
| `k.lerp(a, b, p)`, `k.clamp(x)` | between a and b, and never below 0 or above 1 |
| `k.spring(seconds, hz, damping)` | a spring from 0 to 1. 3.2 and 0.55 feel like `pop` |
| `k.rnd(i)` | looks random, always the same for the same i |

## Drawing
| | |
|---|---|
| `k.bg(color)` | fills the picture. First line of every scene |
| `k.glow(x, y, radius, color, opacity)` | soft light behind something |
| `k.put(photo, x, y, width, { crop, soft, radius, o, r, s })` | a picture, x and y are its middle. `soft: 90` lets the edges at which `crop` cuts fade out over 90 px |
| `k.crop`, `k.zoom`, `k.rows`, `photo.box`, `photo.strong` | everything about the words in a photo, see [photos.md](photos.md) |
| `k.frame(asset, p, x, y, width, { crop, whole })` | one picture of a sequence, p 0 to 1. Between two pictures it mixes both, and a phone page has only every second one. `whole: true` always shows one alone: take it when words, numbers or a clock are in the pictures |
| `k.card(pose, { w, h, fill, r, shadow }, draw)` | a card, everything inside is cut at its edge, 0, 0 is its middle |
| `k.group(pose, draw)` | several things moved, turned or scaled as one. Around the whole scene it is a camera |
| `k.type(text, pose, { size, w, align, color, face, weight, leading, flat, with })` | a text, y is its middle. It gets smaller by itself until it fits into the width `w`. `with: 'other'` keeps two lines of one headline at one size: each names the other, both have the same `w`. `flat` puts line breaks into one row |
| `k.typed(text, p, x, y, width, style)` | a text that is being typed, p 0 to 1, breaks at `width`. y is the middle of its first line |
| `k.caption(t, x, y, style)` | the words that are spoken right now, three at a time |
| `k.icon(name, x, y, size, color)` | mail doc book table search house server check cross plus arrow down lock shield chat user clock chart folder phone play gear cursor link |
| `k.fill(left, top, width, height, corner, color, opacity)` | an area. Measured from its corner, not its middle |
| `k.outline(left, top, width, height, corner, color, line, share)` | its frame. `share` 0 to 1 draws it clockwise from the top left |
| `k.line(points, p, width, color)` | a line through points, p = how much of it is drawn. `k.pointer` is the same, but left out on the product page, for lines that lead from words to things |
| `k.tap(x, y, p, color)` | a finger or a click, p 0 to 1 |
| `k.logo(pose, size, onDark)`, `k.bar()` | the logo with its name, the line at the bottom |
| `k.ctx` | the canvas itself, for shapes the kit does not have. Never for text |

`k.format` is `tall` or `wide`, `k.mode` is `film` or `page`, `k.lang` is the language, `k.W` and `k.H` are the size of the picture.

What appears in time takes its share from `k.mo` or `k.pr`, not from `k.clamp((t - k.from - 1.6) / 0.4)`. Then the studio knows that something new happens there.

On the product page the same scene runs beside normal text, without free headlines, captions, logo, bar and pointer lines; text inside a card stays. Look at it with `npx studio look <film> --scene s02 --mode page`.

## Often wrong
- A movement that starts at 0 is invisible in the first picture. Take `t: -0.25` for a headline and `t: -2` for a card that was there before the cut.
- `k.fill` starts at a corner, `k.put`, `k.card` and `k.rows` at the middle.
- Two things have 40 px of air between them, also where a hint asks for less, and g, p and q reach below the line.
- A frame around a card, or a line that leaves it, belongs behind the `k.card(…)` call. Inside, everything is cut at the edge.
- A card or a headline moves over a small text that stands in its way. Let the small text come when the way is free, as `s04.note` does in `end`.
- Half a line, an icon or a strip of the next window at the edge of a card, see [photos.md](photos.md).
- A place in a photo is guessed in shares and lies beside the word. Use `photo.box('the word')`, it is measured.

# What makes a film look made by somebody who cares

The checks find mistakes. They do not find boredom. These rules do. Most of them come from comparisons in which other AI models judged films about the same product without knowing who had made them.

## One idea
- Say the film in one sentence: something is one way in the first picture and another way in the last. What does not help this sentence goes out.
- **One thing carries the whole film and becomes the next one**: the button that is pressed becomes the answer, the answer is marked in the document, the same marker runs over the last sentence. That is what the best films had, and the weak ones had screens under headlines that repeat them.
- Show the act and not only its result: letters are typed, a finger presses, the answer arrives. Do not describe with icons and words what could be on screen.
- Question, answer and source name the same thing. Who asks about "Halle 3" gets the contract of "Halle 3". The answer says no more than the passage that is shown proves.

## One text in each scene
- Decide which text counts in this scene. It is the largest, at least 1.5 times as large as the next one, and it has an arrival of its own.
- Every sentence stands there only once. The headline says what the picture does not say.
- A headline arrives a moment before its word is spoken (`off: -0.08`), a picture or a tick exactly with it. The answer is in the picture when the voice says it, not half a second later.
- Hang movements on words with a cue, then they stay together when the voice changes. Fixed seconds are for what no word names.
- If a headline arrives in parts, each part makes sense alone: none ends in "und", "oder", an article or a preposition. All parts have one size (`with`).

## The first second
- The first picture already shows something large: the question or the problem in words, and the product. No title, no slow fade. By second 1 people know that it is meant for them.
- Whose film it is stands there from the first picture on: the sign of the logo and the name of the product, small, in the first row, in the same place in every scene.

## The proof
- Show the real product, sharp, with believable data, one card instead of the whole screen. No invented interface next to a real one.
- The passage that everything leads to stands whole, with 60 px of room, before the marker comes. What stands around it gets paler at that moment.
- What was asked stays in the picture until the end card, small, so that people can compare.

## Movement
| Preset | For | Not for |
|---|---|---|
| `spring` | cards, windows, the product: things with weight | text |
| `rise` | headlines and lines of text | large pictures |
| `pop` | small things: ticks, marks | more than three in a row, buttons at the edge of the free area |
| `drop` | a sheet or a card that falls on a pile | text |
| `calm` | large pictures, everything that should feel quiet | something that has to be fast |

- At most two presets in a scene, that gives the film its own handwriting.
- Things have weight: a large card moves slower than a small one, and what lands on top arrives a little later.
- After it has arrived a large picture still lives a little: `k.lerp(1, 1.03, …)` over the whole scene. If it stays in the next scene, it goes on there from 1.03, otherwise it jumps.
- What somebody presses answers within 0.3 s. What is pressed is the button itself (`photo.tap`), not a shape beside it.
- The new thing arrives before the old one has left: no empty half for a moment.
- A text keeps its rows while it changes its size. If it needs other rows, let the second one stand there already and fade the first one out.
- Nothing fades in without a reason, nothing turns by more than 5 degrees, nothing flies in from all sides or across words.
- A finished picture stands for 1.5 s at most. Then the film goes on, or something with a meaning happens in it.

## From one scene to the next
- Name what stays at every change of scene, and where it stands before and after: the same card, the same colour, a line that goes on. If there is nothing, change the scene and not the cut.
- Hard cuts come on the beat. No wipes, no cross-fades. Right after a cut something already stands there, never an empty ground that fills up.
- Change the size of what is shown: near after far, quiet after full, dark after light.

## The picture
- Tall and wide are two layouts of the same story. Begin each with its own largest thing over the full width, then place the rest. Tall: words above, the product below and on over the lower edge, what has to be read between y 269 and 1150. Wide: not simply text left and paper right.
- Texts and cards share one left edge, or two at most. The same room between all cards, more between two groups than inside of one.
- If a picture looks empty, make its largest thing larger. Do not add things.
- Paper, ink and one accent. The accent means "look here", so it is used once in a picture, and never for the ground of a whole scene. One dark scene for the most serious statement, not more.
- One soft shadow, one soft glow behind the product. No frames around everything, no gradients on text, no numbers, labels or rows of icons as decoration, no line along the lower edge: it looks like the bar of a player.
- Small notes (sample data, a voice made by a computer) are footnotes: from the first moment that needs them, in the same place in every scene, `muted`, never above a headline and never between button and address.

## Sound
- An effect belongs to something people see: `impact` on the change to an important scene, `hit` when a card lands, `pop` for a tick, `clack` for a click, `type` with `every` and `count` for typing, `bell` once, for the end or the one thing that is found.
- `whoosh` has its middle at the second you give it, `riser` ends there. So a riser to the next scene gets the second of the cut.
- At least 0.12 s between two effects, otherwise it turns to mud.
- Music builds up: `half` and `pad` at the start, then `kick`, `hat`, `bass`, the fullest part where the product shows its best side, and air again for the end.

## The end
- At most four things in groups: the benefit in one sentence, one button, address and logo beside each other, and the thing that carried the film. Everything is there within a second and stays for 3.
- The logo is at least 300 px wide, larger than any note.
- A last small movement with a meaning about a second before the end: the marker over the last words, a tap on the button.
- Nothing is offered twice: the headline does not say what the button says. Not "Jetzt mehr erfahren".

# What makes a film look made by somebody who cares

The checks find mistakes. They do not find boredom. These rules do.

## One idea
- Say the film in one sentence: something is one way in the first picture and another way in the last. What does not help this sentence goes out.
- One thing runs through the whole film and becomes something else: the question that is typed becomes the answer, the answer becomes the clause that proves it.
- Question, answer and source name the same thing. Who asks about "Halle 3" gets the contract of "Halle 3".
- Show the act and not only its result: letters are typed, a finger presses, the answer arrives. Do not describe with icons and words what could be on screen.
- One thought for each scene, one thing that leads the eye. If two things move at the same time, one of them belongs to the other.

## The first second
- The first picture already shows something large: the question or the problem in words, and the product. No logo, no title, no slow fade. By second 1 people know that it is meant for them.
- The picture under a question shows what the question is about. Under "Suchen Sie noch nach Dateien?" your finished product answers too early. Better ask what somebody types into it, as in the pattern `hook`, or show the old way.

## The words lead
- A headline arrives a moment before its word is spoken (`off: -0.08`), a picture or a tick exactly with it. This is what makes a film feel cut by hand. The answer is in the picture when the voice says it, not half a second later.
- Hang movements on words with a cue, then they stay together when the voice changes. Fixed seconds are for what no word names.
- If a headline arrives in parts, each part makes sense alone: none ends in "und", "oder", an article or a preposition. All parts have one size (`with`).

## Movement
| Preset | For | Not for |
|---|---|---|
| `spring` | cards, windows, the product: things with weight | text |
| `rise` | headlines and lines of text | large pictures |
| `pop` | small things: ticks, marks, a button | more than three in a row |
| `calm` | large pictures, everything that should feel quiet | something that has to be fast |

- At most two presets in a scene, that gives the film its own handwriting.
- Things have weight: a large card moves slower than a small one, and what lands on top arrives a little later.
- After it has arrived a large picture still lives a little: `k.lerp(1, 1.03, …)` over the whole scene. If it stays in the next scene, it goes on there from 1.03, otherwise it jumps.
- What somebody presses answers within 0.3 s.
- Nothing fades in without a reason, nothing turns by more than 5 degrees, nothing flies in from all sides or across words.

## From one scene to the next
- Hard cuts on the beat. No wipes, no cross-fades.
- Right after a cut something already stands there, never an empty ground that fills up.
- Something survives the cut: the same card in the same place, the same colour, a line that goes on, or a movement in the same direction. The two pictures (`look --cuts`) must look as if they knew each other.
- Change the size of what is shown: near after far, quiet after full, dark after light.

## The picture
- Tall and wide are two layouts of the same story. Tall: the headline above, the product below it and on over the lower edge. Wide: words on one side, the product large on the other.
- Texts and cards share one left edge, or two at most.
- The product is the largest thing. If a picture looks empty, make it larger, do not add things.
- Headlines 100 to 140 px, two or three words much larger. What should be read in a real screen is enlarged: cut out that part with `k.crop`.
- Paper, ink and one accent. The accent means "look here", so it is used once in a picture. One dark scene for the most serious statement, not more.
- One soft shadow, one soft glow behind the product. No frames around everything, no gradients on text, no numbers, labels or rows of icons as decoration, no ticks beside something that was not checked.

## Real things
- Real screens of the product, sharp and with believable data. No invented interface next to a real one.
- Small notes (sample data, a voice made by a computer) are footnotes: from the first moment that needs them, in the same place in every scene, at the lower edge of the free area, 56 px, `muted`. Never louder than the message.

## Sound
- An effect belongs to something people see: `impact` on the change to an important scene, `hit` when a card lands, `pop` for a tick, `clack` for a click, `type` with `every` and `count` for typing, `bell` once, for the end or the one thing that is found.
- `whoosh` has its middle at the second you give it, `riser` ends there. So a riser to the next scene gets the second of the cut.
- At least 0.12 s between two effects, otherwise it turns to mud.
- Music builds up: `half` and `pad` at the start, then `kick`, `hat`, `bass`, the fullest part where the product shows its best side, and air again for the end.

## The end
- First the benefit in one sentence, then one offer, then the address with the logo: groups, not an even list. The button has room at its sides, at least 0.4 of its height.
- Nothing is offered twice: the headline does not say what the button says.
- It is still about what the first picture asked, and the product stays in the picture. Not "Jetzt mehr erfahren".

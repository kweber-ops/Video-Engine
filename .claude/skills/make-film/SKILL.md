---
name: make-film
description: Make or change a product film with the studio in this repository, from the brief to the finished MP4. Use it for every film, reel, teaser or video in projects/, and for every change to a scene, text, voice, sound or movement of one.
argument-hint: "[film] [wish]"
---

# Making a film

You write, the studio measures, a person decides. `npx studio show <film>` says where the film stands and what comes next.

The finished film `wissensdatenbank` is the measure. Look at it before you plan, `npx studio look wissensdatenbank --sheet`, then make something of your own.

Read these when you get to them:
- [craft.md](craft.md): what makes a film look made by somebody who cares. Before you write the plan.
- [voice.md](voice.md): lines that sound right when they are spoken.
- [photos.md](photos.md): photographing the real product, and going close to the words that matter.
- [scenes.md](scenes.md): patterns, a film of 15 seconds made of them, every function.

## 1. Brief and facts, with the person
No film yet: `npx studio new <film> --title "…" --from empty`. Its scenes come from the patterns, see step 2. The film gets the language of the brand kit, another one with `--lang en`. Without `--from empty` you get a small example that runs at once and shows how everything works together. Do not mix the two: both call their lines `l1`, `l2`, `l3`.

Fill in `brief.md` with the person; `product` at its top is the name of the product, `new` has put the title of the film there. Ask, one question at a time, until you know: who watches it, what they should still know tomorrow, what must be visible, where the film will be shown. You propose what people see happening, which thing runs through the whole film, and what it becomes.
If the person said "ask me nothing", fill it in from what is known (their request, the brand kit, `docs/`), mark every guess with "(Annahme)" or "(assumed)", and name the three most important ones at the end.
Then write `facts.md`: one claim, one line, with the source. What has no source is not said.

## 2. The plan, then stop
Think of three ideas, each in one sentence of the form "something changes from the first to the last picture". Tell the person which one you take and why.

Read "Start from a pattern" in [scenes.md](scenes.md) now: each pattern brings its lines, texts, cues, movements, sounds and music in one list. So a plan is above all which patterns, in which order, how long, and with which words.

Write the plan with `op`: scenes with their times, lines, texts, cues. Plan with the numbers in [What the ten checks measure](#what-the-ten-checks-measure). Besides:
- 15 to 25 seconds, four to six scenes of 3 to 5 seconds. If the person names a length, it counts: 12 seconds are four scenes of 2.5, 3.5, 3 and 3, with lines of two to five words.
- Every verb of the request is seen. Somebody asks: they type. Somebody presses: a finger. Something comes: it arrives.
- In a phone feed the headline has the words of the line, because many people watch without sound.
- About 2.6 spoken words a second in German. A line needs 0.3 s of air before the next one.
- Every text has the time that check 4 wants. If its scene is too short for that, the scene beside it gives half a second: two headlines at the same time are no way out.

Then stop. Tell the person the lines with their seconds and ask them to approve the plan in the studio.

**If the person is away** and has asked you to go on without them: `voice`, `stills`, `export` and `site` need `--ahead`, everything else always works. The line below `Next:` names what can be made ahead, and at the end what waits for the person. Such a draft cannot be released. Never wait for a PIN and never ask for one.

## 3. The voice
`npx studio voice <film>` records all lines that are new or changed, so change every line first and record once. It says how long each line is and how much room is left. Less than 0.3 s left: the next line starts later, and the `t` and `until` of what belongs to it move along. Too long: make the text shorter, because with a longer scene the person has to approve the plan again. Wrong pronunciation: change only `say`.

## 4. The scenes
First photograph the real product with `npx studio shoot <film>`, in the moment each scene talks about.
Then one file for each scene, `projects/<film>/scenes/s01.js`. Start from the patterns in `studio/patterns/`: `hook`, `ask`, `zoom` and `end` are a whole film, `steps`, `compare`, `callouts` and `turn` go in between. If the film began with the example, its placeholder `product.png` goes out at the end, together with its entry in `assets/assets.json`.

Work in rounds, for every scene, tall and wide:
1. `npx studio look <film> --scene s02 --sheet`. Repair what it names, also what is only a hint: that is what people call careless.
2. The second look: open every resting picture at full size, `--at 5.6`, and one 0.15 s after every press, because the sheet often misses the finger. Write down in one sentence what is weakest in it. There is always something. Where does the eye go first? Is anything too close, too small, crooked, empty? Would you still understand it in one second?
3. Repair that, and look again. Stop when what is left is taste.

Then the changes of scene, `npx studio look <film> --cuts`: something stays in its place across the cut, so that the film feels like one piece, and nothing covers a letter of a headline. While a card moves, no check sees that: look at quick movements picture by picture, `--at 4.6-5.2`.

Then `npx studio check <film>`. It needs no export and only some seconds, and it measures everything except loudness and stills, also what no single picture shows: the pace, whether there is time to read, and what jumps at a change of scene. Repair that now: once there are stills and a draft, both have to be made again.

## 5. Stills, then stop
`npx studio stills <film>` draws one picture of each scene. The person approves them, and a check compares the film with exactly these pictures.

## 6. Sound
`npx studio sound <film>` mixes effects and music and gives you numbers and a picture of the wave, because you cannot listen. The voice has to stay clearly above the music in every line, and no scene is without music: each has its entry in `music/sections`, and `show` lists it. Ask the person to listen before the film is finished. `Next:` does not name this step, do it all the same.

## 7. Draft, checks, fresh eyes
1. `npx studio export <film>` makes the MP4 for both formats and runs the ten checks. Repair what is red, each finding names the second and the smallest change. Then look at the finished file: `npx studio look <film> --draft`, with `--at` and `--zoom` at soft light, thin lines and small words.
2. All green: `npx studio review <film> --format tall`, then the same for every other format. Start the agent `reviewer` with the folder it prints and nothing else: that it has not seen the work is the point. If your program cannot start another agent, ask the person to open a new chat for it.
3. Give its answer back with the tool `review`. Repair what is `must` and what is `sure`. If you disagree with a point, say so to the person instead of hiding it. After two rounds a person decides.

No other agent and nobody there: do what `task.md` in that folder says yourself and repair what you find. Do not enter it with `review`, and say to the person that the fresh eyes are still missing. `Next:` goes on naming the review then, and it is right: that is where the film waits.

## 8. Tell the person
Two or three sentences: what they will see, what changed, what you are not sure about. Show the sheet. End with the one thing you need from them.

## Small changes
A wish such as "the price should come later" is one `op` with a `why`, one look at that second, and the checks. Touch nothing else. Say which approvals this opens again, `show` lists them.

## What the ten checks measure
| Check | It is green when |
|---|---|
| 1 start | something is there after 0.5 s, something large (8 % of the picture) within 2 s, the product by the second in `productBy`. In a phone feed a text, not only a note, can be read from 0.2 s on |
| 2 beat | every scene starts on a beat: at 120 beats a minute every half second. What stays over the change stays exactly where it was, or it changes clearly, by a fifth of its size |
| 3 pace | something new at least every 1.2 s: it comes, goes or travels (`k.mo`), is typed (`k.typed`, `k.rows`) or drawn (`k.outline`, `k.line`), or a `k.pr` starts or ends. Where people read, mark it in `holds` with a `why`, together at most a quarter of the film. Nothing at all moves for at most 1.5 s in one piece and a third in all (a slow approach counts as movement). The last picture: at most 3 s |
| 4 read | each text rests for 0.3 s and one second more for every 17 characters, button and address for the last 2 s |
| 5 kit | only colours and fonts of the brand kit, at most 8 words in a line, every text of your own at least 56 px high, small notes too, lines of one headline in one size (`with`) |
| 6 loud | the finished film has -14 LUFS. The export sets it |
| 7 order | a second always gives the same picture, see "The one rule" in [scenes.md](scenes.md) |
| 8 safe | each text lies in the free area, whole, and not on or under anything, words of a photo included: 20 px from the sides of its card, 12 px from its top and bottom, in a round button 35 % of the height at each side, 10 px from what stands beside it. No line or word of a photo is cut off at the left or right. A frame stays 6 px away from the words around it and 4 px from those inside, and these are 28 px high (wide 24) and dark enough (4.5 to 1). On average the things in the picture take 75 % of its width and 55 % of its height (wide 65 and 60), tall around the middle; empty ends of cards do not count. In a phone feed each spoken word stands on screen from 0.5 s before to 1 s after it is heard |
| 9 still | the film looks like the approved stills. It stays open until a person has approved them |
| 10 facts | every line, every text and every photo with words names its fact, or `none` |

## How `op` writes
Every value has a path, and things in a list are found by their id. On the command line for one value:

`npx studio op <film> set moves/s01.mails/tall/x 580 --why "The card leaves room for the headline"`

As a tool for several at once. Either all of them are written or none:

```json
{ "film": "demo", "why": "The mark comes on its word", "ops": [
  { "do": "set", "at": "moves/s01.mails/tall/x", "to": 580 },
  { "do": "add", "at": "effects", "item": { "id": "s04.mark", "kind": "bell", "cue": "germany", "off": 0.3, "gain": 0.4 }, "before": "s04.up" },
  { "do": "remove", "at": "holds/s03.read" }
] }
```

`null` removes an optional field. Whenever something belongs to a word, hang it on a `cue` with `off` instead of a second `t`, then it follows a new recording by itself. The person reads the `why` in the log.

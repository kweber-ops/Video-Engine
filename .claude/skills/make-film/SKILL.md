---
name: make-film
description: Make or change a product film with the studio in this repository, from the brief to the finished MP4. Use it for every film, reel, teaser or video in projects/, and for every change to a scene, text, voice, sound or movement of one.
argument-hint: "[film] [wish]"
---

# Making a film

You write, the studio measures, a person decides. `npx studio show <film>` says where the film stands and what comes next.

The finished film `wissensdatenbank` is the measure. Look at it before you plan, `npx studio look wissensdatenbank --sheet`.

Read these when you get to them:
- [craft.md](craft.md): what makes a film look made by somebody who cares. Before you write the plan.
- [voice.md](voice.md): lines that sound right when they are spoken.
- [photos.md](photos.md): photographing the real product, and showing the words that matter.
- [scenes.md](scenes.md): the ready-made films and what you change in them, and every function for scenes of your own.

## 1. Begin with a film that works
`npx studio new <film> --title "…" --from <sequence>`. Take the one whose story is the one you have to tell:

| `--from` | The story |
|---|---|
| `question` | somebody asks the product and gets an answer with its source |
| `steps` | something is done in two to four steps |
| `compare` | the same thing before and after |

It runs at once, in both formats, with the words and photos of a sample program, and in the language of the brand kit. Another one: `--lang en`. The answer lists what you replace, in the right order. Until the last sample is gone nobody can approve or export it.

None of them fits, or the person wants something nobody has seen: `--from empty`, one empty scene for a design of your own. The rest of the way is the same.

## 2. Brief and facts, with the person
Fill in `brief.md` with the person. Ask, one question at a time, until you know: who watches it, what they should still know tomorrow, what must be visible, where the film will be shown. You propose what people see happening and what it becomes.
If the person said "ask me nothing", fill it in from what is known (their request, the brand kit, `docs/`), mark every guess with "(Annahme)" or "(assumed)", and name the three most important ones at the end.
Then write `facts.md`: one claim, one line, with the source. What has no source is not said. A number is always a claim.

## 3. The plan, then stop
Replace the words with `op`: lines, texts, cues, each with its fact. Then set the times: a scene is as long as its line plus the air around it, and starts on a beat.
- 15 to 25 seconds, four to six scenes. If the person names a length, it counts: 12 seconds are four scenes of 2.5, 3.5, 3 and 3, with lines of two to five words.
- Every verb of the request is seen. Somebody asks: they type. Somebody presses: a finger. Something comes: it arrives.
- In a phone feed the headline has the words of the line, because many people watch without sound.
- About 2.6 spoken words a second in German, 0.3 s of air before the next line.
- Every text has the time that check 4 wants. If its scene is too short for that, the scene beside it gives half a second: two headlines at the same time are no way out.

Then stop. Tell the person the lines with their seconds and ask them to approve the plan in the studio.

**If the person is away** and has asked you to go on without them: `voice`, `stills`, `export` and `site` need `--ahead`, everything else always works. The line below `Next:` names what can be made ahead, and at the end what waits for the person. Such a draft cannot be released. Never wait for a PIN and never ask for one.

## 4. The voice
`npx studio voice <film>` records all lines that are new or changed, so change every line first and record once. It says how long each line is and how much room is left. Less than 0.3 s left: the next line starts later, and the `t` and `until` of what belongs to it move along. Too long: make the text shorter, because with a longer scene the person has to approve the plan again. Wrong pronunciation: change only `say`. HARD TO UNDERSTAND in the answer: do what stands below the lines, see [voice.md](voice.md).

## 5. The pictures
1. Photograph the real product, in the moment each scene talks about: [photos.md](photos.md). One card, one field, one button, as narrow as on a phone, never the whole screen.
2. Name your photos and their words in the scenes. In a ready-made film they stand in one block at the top of `scenes/shared.js`.
3. Then in rounds, for every scene, tall and wide:
   - `npx studio look <film> --scene s02 --sheet`. Repair what it names, also what is only a hint: that is what people call careless.
   - Open every resting picture at full size, `--at 5.6`, and one 0.15 s after every press. Write down in one sentence what is weakest in it. There is always something. Where does the eye go first? Is anything too close, too small, crooked, empty? Would you still understand it in one second?
   - Repair that, and look again. Stop when what is left is taste.
4. `npx studio look <film> --cuts` shows every change of scene and names what jumps there. Something stays in its place across the cut, so that the film feels like one piece. Quick movements picture by picture: `--at 4.6-5.2`.
5. `npx studio check <film>` needs no export and only some seconds. It measures everything except loudness and stills. Repair it now: once there are stills and a draft, both have to be made again.

**A finding about a ready-made scene** almost always means that a text or a photo does not fit it: a text that is too long, a photo that shows too much. Change these first, then the values at the top of the scene, and the code only if you want another picture.

## 6. Stills, then stop
`npx studio stills <film>` draws one picture of each scene. The person approves them, and a check compares the film with exactly these pictures.

## 7. Sound
`npx studio sound <film>` mixes effects and music and gives you numbers and a picture of the wave, because you cannot listen. The voice stays clearly above the music in every line, no word gets lost under an effect, and no scene is without music: each has its entry in `music/sections`. Ask the person to listen before the film is finished.

## 8. Draft, checks, fresh eyes
1. If there will be a product page, look at every scene as it draws it, `npx studio look <film> --scene s02 --mode page`: a change that is only for the page makes a finished film old as well.
2. `npx studio export <film>` makes the MP4 for both formats and runs the ten checks. It stops before the first picture if one is red already. Then look at the finished file: `npx studio look <film> --draft`, with `--at` and `--zoom` at soft light, thin lines and small words.
3. All green: `npx studio review <film> --format tall`, then the same for every other format. Start the agent `reviewer` with the folder it prints and nothing else: that it has not seen the work is the point. If your program cannot start another agent, ask the person to open a new chat for it.
4. Give its answer back with the tool `review`. Repair what is `must` and what is `sure`. If you disagree with a point, say so to the person instead of hiding it. After two rounds a person decides.

No other agent and nobody there: do what `task.md` in that folder says yourself and repair what you find. Do not enter it with `review`, and say to the person that the fresh eyes are still missing.

## 9. Tell the person
Two or three sentences: what they will see, what changed, what you are not sure about. Show the sheet. End with the one thing you need from them.

## Small changes
A wish such as "the price should come later" is one `op` with a `why`, one look at that second, and the checks. Touch nothing else. Say which approvals this opens again, `show` lists them.

## What the ten checks measure
| Check | It is green when |
|---|---|
| 1 start | something is there after 0.5 s, something large (8 % of the picture) within 2 s, the product by the second in `productBy`. What lies under something else or under a veil does not count. In a phone feed a text, not only a note, can be read from 0.2 s on, in letters that stand out (3 to 1). Hint: within 3 s people see whose film it is |
| 2 beat | every scene starts on a beat: at 120 beats a minute every half second. What stays over the change stays exactly where it was, or it changes clearly, by a fifth of its size |
| 3 pace | something new at least every 1.2 s: it comes, goes or travels (`k.mo`), is typed (`k.typed`, `k.rows`, at least 5 letters a second) or drawn (`k.outline`, `k.line`, a marker), or a `k.pr` starts or ends. Where people read, mark it in `holds` with a `why`, together at most a quarter of the film. Nothing at all moves for at most 1.5 s in one piece and a third in all, and a slow approach counts from 2 px a second on. No empty picture for longer than 0.5 s: the sign, a note or a small icon do not fill one. The last picture: at most 3 s |
| 4 read | each text rests for 0.3 s and one second more for every 17 characters, a single word for 0.6 s, button and address for the last 2 s |
| 5 kit | only colours and fonts of the brand kit, at most 8 words in a line, every text of your own at least 56 px high, small notes too, lines of one headline in one size (`with`) |
| 6 loud | the finished film has -14 LUFS, the export sets it. The voice is on, and the music is not louder than it. Hint: a line that is less than 10 dB above the music |
| 7 order | a second always gives the same picture, see "The one rule" in [scenes.md](scenes.md) |
| 8 safe | each text lies in the free area, whole, stands out from its ground (3 to 1), nothing lies on it, and it does not lie on the logo: 20 px from the sides of its card, 12 px from its top and bottom, 10 px from what stands beside it. No word, button, field or row of a photo is cut off at the left or right. A frame stays 6 px away from the words around it. Words that the film marks in a photo are 28 px high (wide 24), better 36 (30), and dark enough (4.5 to 1). On average the things in the picture take 75 % of its width and 55 % of its height (wide 65 and 60). In a phone feed each spoken word stands on screen from 0.5 s before to 1 s after it is heard |
| 9 still | the film looks like the approved stills. It stays open until a person has approved them |
| 10 facts | every line, every text and every photo with words names its fact, or `none`. A number is always a claim, also in words ("every second company") and in a label |

A **hint** is not red, but judges who did not know who had made the films called each of them careless: repair it, or be able to say why not.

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

---
name: make-site
description: Make or change the scrolling product page that belongs to a film in this repository (page.json and the folder site of the film). Use it for every product page, landing page or website with scroll animation made from the scenes of a film, and for taking over parts from 21st.dev.
argument-hint: "[film] [wish]"
---

# Making the product page of a film

On the page the scroll position moves the scenes of the film. So the film comes first: `npx studio show <film>` says whether it is far enough.
`npx studio site <film> new` writes a first `projects/<film>/page.json`. Then, and after every change: `npx studio site <film> build --ahead` and `npx studio site <film> look`. What the build tells you is work.

## 1. What it says
- A page is a conversation: what is it, how does it work, can I trust it, what does it cost me to try. Each section answers one question of the reader, or it goes out.
- The headline says what the product does for them, in their words. One step to take, named the same everywhere.
- Every text names a fact from `facts.md`, `none`, or its place in the brand kit, `brand.cta`. A number is always a claim. What only the page says gets a line in `facts.md` too, with its source. That does not make the film old.

## 2. Its sections
Each has an `id` and a `kind`: `{ "id": "satz", "kind": "sentence", "title": T }`. `T` is a text: `{ "text": "Drei Monate.", "fact": "F2" }`. `A` is a button: `{ "label": T, "to": "https://…" }`. `P` is a piece of the film, drawn large: `{ "scene": "s02", "at": 1.6, "show": "s02.field", "describe": "Das Suchfeld" }`. Its `at` counts seconds from the beginning of the scene. `show` is a name from the scene, a list of names, or a box in pixels of the film, `{ "wide": [left, top, right, bottom], "tall": […] }`. Without it you get the largest thing. `"format": "tall"` takes the tall film in every window, if the wide one shows too much or too little. `describe` is for people who cannot see it.

| Kind | It fits | With |
|---|---|---|
| `hero` | first. `name`: product and maker, above the headline | `"name": T, "title": T, "text": T, "scene": "s01", "actions": [A]` |
| `scenes` | for how it works: two to four scenes, three to five screens | `"scenes": ["s02"], "screens": 4, "describe": "…", "beats": [{ "at": 0, "title": T, "text": T }]` |
| `closeup` | for one detail worth a whole window | `"title": T, "text": T, "picture": P, "side": "left"` |
| `sentence` | for the one thing to remember, in eight words | `"title": T` |
| `compare` | if the film shows today and the product | `"title": T, "before": { "title": T, "text": T, "picture": P }, "after": { "title": T, "picture": P }` |
| `questions` | for what real customers ask. Answers of at most 60 letters get as large as in the film | `"title": T, "items": [{ "q": T, "a": T, "source": T }]` |
| `text` | for who stands behind it | `"title": T, "paragraphs": [T]` |
| `film` | near the end, with a picture the page has not shown | `"title": T, "describe": "…", "picture": { "scene": "s02", "at": 2 }, "note": false` |
| `call` | last | `"title": T, "text": T, "picture": P, "actions": [A]` |

- A beat is one short title and at most two sentences, and changes when the picture shows it. `at` is the share of the section at which it begins, the first one at 0. A link to it stops at its last calm moment, or at `stop`.
- `"alone": true` gives the first beat the stage: the film waits at its first picture until the second one. Only quiet outlines may stand there, the rest comes in later `if (k.mode === 'page')`.
- `"note": T` is a small line, "Demo mit Beispieldaten" wherever sample data is shown, at the lower edge, on a phone right above the film. `"noteAt": "words"` puts it below the words, `"edge"` at the lower edge everywhere.
- `"place": { "wide": { "zoom": 1.1, "at": [960, 540], "to": [0.7, 0.5] } }` puts this point of the film there in the window. A window of the product as wide as the film needs the words above it, or nobody can read its letters: the middle of its upper edge as `at`, `"to": [0.5, 0.42]`.
- `"air": "little"` or `"much"` changes the distance to the neighbours, `"dark": true` the ground. Dark scenes are dark by themselves, one dark part is enough. The words of a pinned section are all dark or all light, so a light and a dark scene need sections of their own.

The film leads, large. Between its scenes and the finished film two to five sections are enough, and none looks like the one before. Not: rows of equal cards with icons, a small label above every headline, gradients as decoration, words in capitals, arrows behind every link, text that flies in. Nothing moves that the reader has not moved, except the first scene, which plays once.

## 3. Look, check, hand over
`npx studio site <film> look --calm` is the best picture of the whole page. Without `--calm` you see every beat, large and on a phone, with `--at ablauf@0.5` the middle of a section, with `--size 1024x768` another window. Write down the three weakest things and repair them.
`npx studio site <film> check` measures the rest. Repair what is red, look at what is "Not red". "links" stays open until Impressum and Datenschutz stand under `"legal"`: ask the person for the addresses, never guess.
An approval counts for exactly this build. A new recording of the voice moves the scenes: look at every beat again. Then the person looks at the page on the computer and on their phone (`npx studio phone`, needs their yes) and approves it in the studio. It is the folder `projects/<film>/site/dist/`, for any web host. You do not put it online.

## 4. Parts from 21st.dev
Only if no section fits, two for a page at most. Show the person two or three, they choose. Save the code in `projects/<film>/out/`, then `npx studio part <film> <address> --code <file>`: the answer says what to change and how it gets into the page, as the kind `part` with its texts in `props`. It runs as a program on this computer, so read all of it before you build. A photo comes in as `"asset:<name>"`, colours only as variables such as `--primary`.
Never collect parts automatically, and leave the link to the author under "Lizenzen". Before the first page with a part goes online, the person asks 21st.dev in writing whether pages for customers are covered.

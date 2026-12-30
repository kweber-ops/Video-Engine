---
name: make-site
description: Make or change the scrolling product page that belongs to a film in this repository (page.json and the folder site of the film). Use it for every product page, landing page or website with scroll animation made from the scenes of a film, and for taking over parts from 21st.dev.
argument-hint: "[film] [wish]"
---

# Making the product page of a film

The page uses the same scenes as the film. In the film the clock moves them, on the page the scroll position does. Everything people read is normal text of the page.

The film comes first: its scenes decide how the page looks. `npx studio show <film>` says whether it is far enough.

## 1. Start
`npx studio site <film> new` writes a first `projects/<film>/page.json` from the plan and the facts. Build it and look at it before you change anything:
`npx studio site <film> build --ahead`, then `npx studio site <film> look`.

## 2. The content
Everything stands in `page.json`. Every text names a fact from `facts.md` or `none`, as in the film. A text of the brand kit names its place there: `"fact": "brand.cta"`. A number is always a claim. A photo in a part (`"asset:mails"`) says something as well: its fact stands in `assets/shots.json`.

- The headline says what the product does for the reader, in their words. It is the claim of the film, not a slogan.
- A page is a conversation: what is it, how does it work, can I trust it, what does it cost me to try. Each section answers one question that a reader has at this point. If you cannot name the question, the section goes out.
- Pinned scenes: two to four scenes, three to five screens long. Each beat is one short title and at most two sentences, and it changes when the picture shows it. Write down for each beat what is in the picture at that moment.
- `"at"` is the share of the section at which a beat begins, 0 to 1. A link to a beat and its still stop at its finished picture, the last calm moment before the next beat. So every beat needs one.
- If the first words need the stage for themselves, give that beat `"alone": true`: the film waits at its first picture until the second beat. On the page this first picture has to be empty: in the scene let the things come in a little later `if (k.mode === 'page')`.
- `"note"`, a small line at the edge of the film, exists for the hero and for pinned scenes. "Demo mit Beispieldaten" belongs there wherever sample data is shown.
- A question in the list of questions is one that a real customer asks, with a straight answer: `{ "id": "fragen", "kind": "questions", "title": { "text": "…", "fact": "none" }, "items": [{ "q": { "text": "…", "fact": "none" }, "a": { "text": "…", "fact": "F3" } }] }`.
- A section of text is `{ "id": "mehr", "kind": "text", "title": { "text": "…", "fact": "none" }, "paragraphs": [{ "text": "…", "fact": "F1" }] }`.
- One step to take, named the same everywhere.

## 3. Parts from 21st.dev
Only where a normal section is not enough, and one or two for the whole page. Search with the 21st tools if your assistant has them, or let the person choose on 21st.dev. Show the person two or three, they choose.
Save the code of the chosen part in a file in `projects/<film>/out/`, then `npx studio part <film> <address> --code <file>`. The command reads the licence of this one part. MIT, MIT-0 and Apache-2.0 are allowed, everything else is refused. It then lists what you have to change by hand: fixed colours, English sample text, invented numbers and quotes, packages the page does not have.
Read the code before you build the page: a part runs as a program on this computer. One that loads something, or reaches for files outside of its folder, is refused. A picture comes in through the props, in `page.json` as `"asset:<name>"`, never as an address in a class or in the styles.
Do not collect parts automatically, the terms of 21st.dev forbid it. The link to the author stays on the page "Lizenzen". The terms do not say clearly whether finished pages for customers are covered: before the first page with such a part goes online, the person asks 21st.dev in writing.

## 4. The look
Colours, fonts, corners and logo come from the brand kit through the variables (`--background`, `--primary` …). No fixed colours.

- The film leads, large. Text stands next to it, quiet, with room around it.
- One part is dark, where the film is dark: pinned scenes do that by themselves, any other section with `"dark": true`. The words of a pinned section are either all dark or all light, so a light and a dark scene need sections of their own.
- Not: rows of equal cards with icons, a small label above every headline, gradients as decoration, words in capitals, arrows behind every link, text that flies in on every section.
- Nothing moves that the reader has not moved, except the first scene, which plays once.
- The page loads nothing from other servers: no fonts, videos, maps or counters. That keeps it fast and the data of its visitors at home.

## 5. Look and check
`npx studio site <film> look` shows every section as a large window and as a phone. `--at ablauf@0.5` shows the section "ablauf" half way through. Look at every beat in both sizes and write down the three weakest things, as with the film.
`npx studio site <film> check` measures facts, links, calm loading, order, narrow phones, covered text, access and weight. Repair what is red.
The check for links stays open until the addresses of Impressum and Datenschutz stand under `"legal"`. Only the person knows them: ask, never guess.

## 6. Hand over
An approval counts for exactly this build, with all eight checks green and only approved films on the page. So after every change of `page.json`, of a part or of the film: `npx studio site <film> build --ahead`, then `npx studio site <film> check`. "Has changed since the page was built" means just that.
A change of the film also moves the page: a new recording of the voice shifts the moments in the scenes, and then a beat can stand beside the wrong picture. Look at every beat again.

Ask the person to look at the page on the computer and on their own phone (`npx studio phone`, needs their yes) and to approve it in the studio. The finished page is the folder `projects/<film>/site/dist/`. It runs from any web host and any folder. You do not put it online yourself.

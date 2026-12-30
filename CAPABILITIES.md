# What Video Engine can do

Version 1.1.0. A test compares the names and most numbers in this file with the code, so they stay right. What is tested, and how well it works, stands in [STATUS.md](STATUS.md).

## In short

- Product films of up to 3 minutes as MP4, tall for phones and wide for screens, from one plan
- A spoken voice in German or English, music and sound effects, all made on your computer
- A scrolling product page made of the same scenes as the film
- One studio page where a person watches, listens, moves things by hand, writes notes and approves
- The same rules, commands, guard and checks for Claude Code and GitHub Copilot

## The film

| | |
|---|---|
| Formats | tall 1080 x 1920 and wide 1920 x 1080, two layouts of the same story, 30 pictures a second |
| File | MP4, H.264 (High, 4.1) with AAC sound at 48 kHz, colours in BT.709, loudness -14 LUFS, for each format and language |
| Languages | German, English or both in one film, each with its own voice. A new film gets the language of the brand kit |
| Brand | colours, fonts, logo, texts and the smallest text size come from one file, `brand/brand.json`. The logo is a sign with the name beside it, or a picture with the name in it. Films for other brands take a kit from `brands/` |
| Scenes | one small function `draw(t, k)` each: it draws second `t` with the drawing kit `k`. The same second always gives the same picture, forwards, backwards, in the studio, in the MP4 and on the page. On the page the free texts are left out of the picture, because they stand beside it as normal text |
| The same twice | the same film exported twice on one computer gives the same file, byte for byte, up to about 12 Mbit/s |

**Places it knows**, with the edges of the picture that have to stay free there: `instagram-reel`, `instagram-reel-ad`, `instagram-story`, `facebook-reel`, `tiktok`, `tiktok-ad`, `youtube-short`, `linkedin-feed-tall`, `phone-feeds` (all of them at once), `linkedin-feed-wide`, `youtube`, `youtube-ad`, `website`, `presentation`, `trade-fair`.

The edges of seven places come from pages of the platforms, those of the other eight are our own estimate: `sourceType` in `studio/places.json` says which.

### Drawing

- **Texts** that get as large as they can in the room you give them, are typed letter by letter, or follow the voice word by word. A marker can run over them while they are spoken
- **Cards, photos, sequences of pictures, icons, lines, frames, light, a finger that taps**, single or moved together like a camera
- **Real screens of your product**: the studio opens a page, clicks and types as you describe, and photographs it in high resolution: the whole window, or one card, field or button with the words that you name, as narrow as on a phone. It measures where every word and every button stands, so that a scene can move in on a word, for example "3 months", and let a marker run over it, without guessing its place
- **Movements** with five characters: `pop`, `rise`, `drop`, `spring`, `calm`. Each hangs on a word of the voice or on a second, and can be moved by hand in both formats
- **25 icons** of its own: mail doc book table search house building server check cross plus arrow down lock shield chat user clock chart folder phone play gear cursor link
- **Ready-made films**: `npx studio new <film> --from question`, `steps` or `compare` makes a whole film with finished code, for both formats. You put in your words, your photos, and which photo is which. Every size and every place follows from them
- **Ready-made scenes** of which they are made, and two more: `ask`, `answer`, `proof`, `steps`, `compare`, `end`, `callouts`, `turn`

### Voice and sound

- Voices run on the computer (Piper): Thorsten for German, LJ Speech for English. The studio keeps the second of every word, and movements can follow it
- A spelling of its own for words that the voice reads wrong, and a speed for each line. The answer of `voice` writes down the sounds that were spoken. So an assistant, who cannot hear, still finds a word that is read wrong
- An ear, if you want it (`npx studio setup --ears`, 250 MB): a speech recogniser on your computer listens to every recording, lets a line with an unclear word be spoken five more times, keeps the clearest one, and names the words that stay unclear or get lost under music and effects. It finds less than half of such words, so listen yourself
- Music is built from layers for each scene: `tick`, `kick`, `half`, `clap`, `hat`, `hat16`, `bass`, `drive`, `arp`, `pad`, `bell`, on chords and a tempo that you choose
- Effects: `hit`, `impact`, `whoosh`, `riser`, `pop`, `clack`, `shutter`, `type`, `tick`, `bell`, with loudness, side and pitch
- Music makes room for the voice by itself. `sound` says in numbers how far the voice stands above it, line by line

## The ten checks of a film

A draft with a red check cannot be approved. Each finding names the second (or the whole film), what is wrong, and the smallest change that helps.

| | Check | It measures |
|---|---|---|
| 1 | `start` | something large within 2 seconds, the product when the plan says so, uncovered. In a phone feed there are words to read from the first moment |
| 2 | `beat` | scenes change on the beat, and nothing shifts by a few pixels at a cut or changes its size a little |
| 3 | `pace` | something new at least every 1.2 seconds, except in marked reading times and on the last picture. No long standstill, no empty picture |
| 4 | `read` | every headline, note and button rests long enough to be read |
| 5 | `kit` | only colours and fonts of the brand kit, no text below its smallest size |
| 6 | `loud` | -14 LUFS, no clipping, and a voice that is on and not quieter than the music |
| 7 | `order` | the same second gives the same picture, whatever was drawn before |
| 8 | `safe` | nothing cut off, covered, too pale, too close, or under the buttons of the app, and the web address counts as much as a headline. No button, field or row of the product is cut at the side. Spoken words can be read in a silent feed |
| 9 | `still` | the film looks like the stills that a person has approved, in its main language |
| 10 | `facts` | every text, every spoken line and every photo with words names its source, or says that it claims nothing. A number is always a claim, also in words such as "every second company". An address of the sample brand is red in the film of another one |

Beside them stand hints, which are not red: what judges have called careless in films without knowing who had made them, such as a logo that is too small to be remembered, or a sentence that stands there twice. The judges were AI models, not people.

After that a second assistant gets the pictures, the texts, the brief and the facts, but not the code, and lists what a stranger would call careless.

## The product page

- A finished folder that any web host serves from any address: no server program, no requests to other hosts, no cookies, no counters
- The scenes of the film move with the scroll position. The words beside them are normal text of the page
- Kinds of sections: `hero`, `scenes`, `closeup`, `compare`, `sentence`, `film`, `text`, `questions`, `call`, `part`. Most of them can show a piece of the film, drawn large, such as one field or one card
- Parts from 21st.dev, one at a time, only with a free licence (MIT, MIT-0, Apache-2.0). Author and licence are shown on a page of their own, "Lizenzen" in German and "Licences" in English
- The whole film with sound and subtitles: the one that a person has approved, or a draft as long as you work ahead
- Calm mode for people who have switched off movement in their system, and everything can be reached with the keyboard
- Eight checks of its own: facts, links, calm loading, order, narrow windows, texts that lie on the film, access and weight

## The studio page

- Watch and hear the film in both formats, scene by scene or picture by picture
- Drag things in the picture or in the timeline, change numbers, texts, spoken lines, colours and music. Every change stands in the files and in the log at once, and can be undone
- Show over the picture what the app covers, for each place
- Read the finding of a check and jump to its second
- See who has changed what, sorted by twelve kinds of work. Or read what happens in the film second by second, and jump there with a click
- Open a line of code in VS Code with a click
- Write a note, which the assistant reads first the next time
- Approve plan, stills, film and page with a PIN. Each approval is signed, and it stops counting as soon as something that belongs to it changes
- On a phone in the same Wi-Fi: watch, listen, write notes, approve

## Commands

The same ones on the command line and as tools of the server `studio` in both assistants. `npx studio help <command>` shows every option, and with `--json` the answer is made for programs.

| Command | What it does | Tool for the assistants |
|---|---|---|
| `show` | where the films stand, and everything that can be changed in one | yes |
| `new` | make a new film that already runs | yes |
| `op` | change plan, texts, movements or sound. All changes of a call count, or none | yes |
| `note` | answer a note of the person | yes |
| `voice` | record the spoken lines | yes |
| `sound` | mix voice, music and effects, and measure them | yes |
| `look` | sheets of the whole film, single seconds, a scene, the cuts, a part of the picture pixel by pixel | yes |
| `stills` | draw one still for each scene and format | yes |
| `shoot` | photograph real screens of the product | yes |
| `check` | run the checks without an export | yes |
| `export` | make the MP4 as a draft and run the ten checks on it | yes |
| `review` | make the folder for the second pair of eyes, and keep its answer | yes |
| `site` | write, build, look at and check the product page | yes |
| `part` | take one part from 21st.dev into the page | yes |
| `doctor` | see what is installed and what is missing | yes |
| `open` | open the studio in the browser | |
| `phone` | open it also for a phone in the same Wi-Fi | |
| `setup` | install the voice, ffmpeg and the browser | |
| `mcp` | start the tools for the assistants | |
| `help` | all commands, or every option of one | |

## What keeps both assistants at the same level

- **One set of files.** Rules, two skills with their guides, one reviewer, one guard and one tool server. Both read them from the same place, and a test compares what each of them gets
- **The studio leads.** An answer ends with the next step, a refusal with the one thing that helps
- **The guard** stops changes by hand to files that only the studio writes, and lets the studio run without a question. `setup`, `phone` and a photo of a page that is not on this computer ask the person every time
- **The checks measure the film itself**, not what the assistant says about it: its pictures, drawn again from the same scenes ten times a second, and the sound of the finished file
- **Approvals belong to a person.** There is no command for them, in neither assistant

## What it does not do

- No filmed video and no AI-generated pictures: it draws, and it photographs your real product
- No voice of a real person and no cloned voice. No other languages than German and English
- No uploads to Instagram, YouTube or a web host. You do that yourself
- No 60 pictures a second, no 4K, no square format
- No editing of films that were made somewhere else
- No approval by an assistant, on purpose

# Status

**Version 1.1.0, 30 December 2026.** Usable. Built and tested on Linux. Nobody has started it on Windows or macOS yet.

This file says honestly what is proven and what is not. It is brought up to date with every change of the engine, together with [CHANGELOG.md](CHANGELOG.md).

## What works

| Part | State | Proof |
|---|---|---|
| Engine, scenes, movements | done | the same second gives the same picture in the studio, in the MP4 and on the page. Tests compare the pictures |
| Export to MP4, tall and wide | done | the example film exported twice is the same file, byte for byte |
| Voice, music, effects | done | loudness, clipping and the room for the voice are measured. **No person has listened to it yet** |
| Ear for the voice (optional) | new | in a test with difficult lines it named 7 of 16 words that another speech recogniser did not understand, and 2 of 212 that the other one did. Tried on Linux only |
| Ready-made films | new | made with `question`, `steps` and `compare`, in both formats: seven checks are green at once. Check 10 is red until your own words are in, and the other two wait for the export and for your yes |
| Ten checks for the film, eight for the page | done | each has tests with good and bad films or pages |
| Approvals with a PIN and a signature | done | tests try to get around them |
| Studio page on the computer | done | opened in a real VS Code window |
| Studio page on a phone | done | only in a browser window of the size of a phone |
| Product page | done | tested in Chromium only |
| Claude Code | connected | rules, skills, reviewer, guard and all 15 tools are found, in the extension for VS Code. A stand-in answered in place of the real model |
| GitHub Copilot | connected | the same, in the chat of VS Code. Also with a stand-in |
| Parts from 21st.dev | done | two real parts were built into a page and checked. The example page has none any more |

## Tests

On 30 December 2026, on Linux with Node 22.24.0: 1,056 tests in 25 files, all passed. `npm run typecheck` finds nothing. The 4 tests of `npm run test:way-out` passed as well: there another program draws the same scenes, and the pictures are compared.

`npm test` runs them all. Without `npx studio setup` the tests for voice and sound fail, and name this command.

The steps of a new user were run on a fresh copy in a folder with spaces and umlauts, and all 17 worked: install, set up, make the example film, build its page, make a new film, open the studio.

An AI model that had not built the studio also followed only the README, with a made-up company of its own (other colours, fonts, logo, in English). Its film of 12 seconds passed 9 of the ten checks and its page 7 of the eight. The two that stayed open wait for a person: the approval of the stills, and the legal addresses.

## How good are the films?

Judges who did not know who had made which film gave points from 1 to 10. They were AI models that looked at the pictures and measured the sound, not people. Their answers are not in this repository.

The last round had four judges, and all eight films lay side by side. The request was a short one: a film of 15 seconds in which somebody asks a question and gets the answer with its source.

| Film | Points |
|---|---|
| The example film of this version, 23 seconds, judged with another brand | 8.5 |
| The request, answered by an AI model of middle strength with the ready-made film `question` | 7.8 |
| ... by the smallest model, also with `question` | 7.1 |
| ... by the smallest model, with the studio as it was shortly before 1.0.0 | 6.7 |
| ... by the middle model, with a still earlier studio, before the first comparison | 5.3 |
| ... by the smallest model, with the same early studio | 3.8 |
| Another request, a monthly report as the product. The middle model drew scenes of its own | 6.2 |
| ... the smallest model bent `question` until it fitted | 5.1 |

A round has its own scale: the same film gets other points beside other films. The example film got 7.9 to 8.1 in the rounds before, and the strongest model 7.7 and 7.1 for the short request, with that early studio. It has not tried the ready-made films yet.

What this means for you: where a ready-made film fits, the choice of the AI model matters much less than before. Where none fits it still makes a clear difference. Take the strongest one there, and look closely yourself.

## Not tested

- Windows and macOS. The code is written for both, with their paths, line ends and programs in mind
- Claude Code and GitHub Copilot with a real account and a real model inside of VS Code
- A real phone, Safari, Firefox, QuickTime
- An upload to Instagram, TikTok, YouTube or LinkedIn. The free edges of seven places come from pages of the platforms, those of the other eight are our own estimate
- A long film from the first step to the last. The films so far are 12 to 23 seconds long, only single steps were tried with three minutes
- Node 24 and 26 in full. Tried there on Linux (24.24 and 26.15): the tests of set-up, commands, server, approvals and tools, and one short film

## Known limits

- **The first page of a new film always has the same skeleton**: headline beside a scene, scenes that scrolling moves, facts, button. Two companies would look like relatives. Change the order in `page.json`
- **It is a repository of its own**, not a plugin: open its main folder. It cannot be dropped into a folder of another project yet
- A film of three minutes needs about 2 GB of memory for its sound
- A film with very much movement everywhere, over 12 Mbit/s, does not come out byte for byte the same
- The checks do not see everything. Not found: a claim that says of itself that it is none, a logo that is cut by its own card, two turned texts that lie on each other, numbers inside a photo, words in a picture that the studio has not photographed itself, a film that never names its product, a photo that ends in a hard edge on the page
- The guard reads the commands of an assistant, not what a program then does. It stops mistakes, not intent
- Whoever opens the studio first on a computer, or deletes `key.json` there, chooses the PIN. The new key stands as one more name in `studio.keys.json`. The log is not signed
- While the studio is open, every program on this computer can change films through it, also one of another person who is logged in there. Approvals still need the PIN
- The browser comes over an encrypted connection from the makers of Playwright, in a fixed version, but without a check sum of our own. The packages of HyperFrames, which only `npm run test:way-out` loads, are not pinned
- A scene and a part from 21st.dev are small programs. Read them, or let them be read, before you open a film from somebody you do not know
- The studio page and the messages are in English, the full manual and the example film in German. The page with the licences has the address `lizenzen/` in every language
- The English voice reads German names in English, and the German voice reads English words in German. `say` helps

## In work

- The ready-made films get what the judges missed most: quieter notes, whole cards, an ending without a hole, and a longer look at the proof
- A fourth ready-made film, for one number that surprises. It is meant for a report or a dashboard, where `question` does not fit
- Hints for cards that are cut off at their top, for something that runs over the logo or a text on its way, and for sample data that nobody calls a sample. Less reading time that a film may simply mark as such

What exactly has arrived stands in [CHANGELOG.md](CHANGELOG.md).

# Status

**Version 1.0.1, 30 December 2026.** Usable. Built and tested on Linux. Nobody has started it on Windows or macOS yet.

This file says honestly what is proven and what is not. It is brought up to date with every change of the engine, together with [CHANGELOG.md](CHANGELOG.md).

## What works

| Part | State | Proof |
|---|---|---|
| Engine, scenes, movements | done | the same second gives the same picture in the studio, in the MP4 and on the page. Tests compare the pictures |
| Export to MP4, tall and wide | done | the example film exported twice is the same file, byte for byte |
| Voice, music, effects | done | loudness, clipping and the room for the voice are measured. **No person has listened to it yet** |
| Ten checks for the film, eight for the page | done | each has tests with good and bad films or pages |
| Approvals with a PIN and a signature | done | tests try to get around them |
| Studio page on the computer | done | opened in a real VS Code window |
| Studio page on a phone | done | only in a browser window of the size of a phone |
| Product page | done | tested in Chromium only |
| Claude Code | connected | rules, skills, reviewer, guard and all 15 tools are found, in the extension for VS Code. A stand-in answered in place of the real model |
| GitHub Copilot | connected | the same, in the chat of VS Code. Also with a stand-in |
| Parts from 21st.dev | done | two real parts are on the example page |

## Tests

On 30 December 2026, on Linux with Node 22.24.0: 859 tests in 24 files, all passed. `npm run typecheck` finds nothing. The 4 tests of `npm run test:way-out` passed as well: there another program draws the same scenes, and the pictures are compared.

`npm test` runs them all. Without `npx studio setup` the tests for voice and sound fail, and name this command.

The steps of a new user were run on a fresh copy in a folder with spaces and umlauts, and all 17 worked: install, set up, make the example film, build its page, make a new film, open the studio.

An AI model that had not built the studio also followed only the README, with a made-up company of its own (other colours, fonts, logo, in English). Its film of 12 seconds passed 9 of the ten checks and its page 7 of the eight. The two that stayed open wait for a person: the approval of the stills, and the legal addresses.

## How good are the films?

Judges who did not know who had made which film gave points from 1 to 10, in rounds of two to four judges. They were AI models that looked at the pictures and measured the sound, not people. Their answers are not in this repository.

| Film | Points |
|---|---|
| The example film, judged before it got the made-up brand of this repository | 8.1 and 8.0, and 7.2 in a round beside a newer version that comes with the next update (7.9) |
| One short request, answered with this studio by the strongest AI model | 7.7 and 7.1 |
| ... by one of middle strength | 6.8 and 5.7 |
| ... by the smallest one | 6.5 |

A round has its own scale: the same film gets other points beside other films. Before the last round of improvements the middle model got 5.1, and the smallest 3.6 and 4.2 for the same request.

So both assistants have the same studio, but the model that you choose in them still makes a difference. Take the strongest one. The next versions lift the weaker ones further.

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

The next update is being tested. It brings:

- ready-made films for a question, steps, a comparison and a number, which take over other words, photos and products
- new checks: covered product, empty stretches, pale text, a voice that is too quiet, numbers without a source
- a product page with sections that follow the story of the film
- an improved example film, with more helpers for scenes
- an optional ear, a speech recogniser on your computer that names words of the voice which cannot be understood

What exactly has arrived stands in [CHANGELOG.md](CHANGELOG.md).

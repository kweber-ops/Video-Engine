# Changelog

All changes that matter to people who use the engine. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the numbers follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.1.0] - 2026-12-30

A new film begins with finished scenes now, the computer can listen to the voice, and a product page has more ways to show the product. Most of it answers what judges found in comparisons of films: AI models that did not know who had made which one.

### Added

- **Ready-made films**: `npx studio new <film> --from question`, `steps` or `compare`. Each runs at once, in both formats, with the words and photos of a sample program. You exchange the words, the photos, and one block in `scenes/shared.js` that says which photo is which. Every size and place follows from them. Nobody can approve or export such a film before the last sample is gone
- **An ear, if you want it**: `npx studio setup --ears` (250 MB, on your computer) listens to every recording, lets a line with an unclear word be spoken five more times and keeps the clearest one. It names the words that stay unclear or get lost under music and effects
- **Photos by what they show**: `around` in `assets/shots.json` takes the smallest box with the words that you name, a whole button, field or card. `width` makes the page as narrow as on a phone first. The studio also measures the buttons, the fields and the round corners in a photo
- **In the drawing kit**: a photo that is a card of its own, a marker that runs over words of a photo or of a text, text that ends exactly where a photo begins to type, `k.high`, `k.size`, `k.dye`, `k.spoken` and `k.shared`, the movement `drop`, the icon `building`
- **On the product page**: the sections `closeup` (one piece of the film, drawn large), `compare` (before and after) and `sentence` (one large sentence), pieces of the film beside the last button, the name of the product above the headline, the source of an answer, and small notes where you want them
- `npx studio site <film> look --calm` shows the whole page in one picture, and `--size 1024x768` shows it in any window
- **More hints** beside the checks, for what is not wrong but looks careless: rows that break anew while a text grows, words of the product that are hardly large enough, no sender in the first seconds, a small logo at the end
- `minNotePxAt1080p` under `rules` in the brand kit, if small notes may be smaller than other texts. Without it nothing changes

### Changed

- **The checks are stricter.** A film that was green in 1.0.1 can have a red one now:
  - `start`: a product that is covered does not count, and in a phone feed there has to be a text that one can read from the first moment
  - `beat`: nothing changes its size by a little at a cut
  - `pace`: no empty picture for longer than half a second, typed text gets at least 5 letters a second, and what creeps by less than 2 px a second stands still
  - `loud`: the voice is on, and the music is not louder than it
  - `safe`: text stands out from what lies behind it (3 to 1), no button, field or row of the product is cut at the left or right, and the web address of the brand has to be as free, complete and readable as a headline
  - `facts`: every number is a claim, also a written one, and also "every second company"
- `npx studio export` runs the checks that need no MP4 first. If one of them is red, it says so before it draws anything
- The scenes `hook` and `zoom` are replaced by `answer` and `proof`, and `ask`, `steps`, `compare` and `end` are drawn anew. The films that you have made keep their own code
- The example film and its page are new. No part of the page comes from other people any more. Logo and address in its last scene find their place for every brand
- The sample brand lives at `muster.example` now, a shorter address
- The guides for the assistants begin with the ready-made films, and say how a film gets one idea instead of screens under headlines
- A program for photos (`build` in `assets/shots.json`) can be built into any folder of the repository. A file that is there already is replaced only if the studio has made it
- When both rounds with the reviewer are over and the film changes again, the studio says that nobody has looked at it since

### Fixed

- Pictures of a page could be taken before its own pictures were there
- Letters of one text that touch another one in the same colour counted as covered
- `npm run test:studio` could stop the tests of the product page on a computer that is slow or busy. It gives them three times as long now

## [1.0.1] - 2026-12-30

Two readers who had not built it went through the first version: one compared every sentence of the documents with the code, one used it as a new person with a brand of their own, up to a finished film and its page.

### Fixed

- The first page of an English film could not be built, because its texts were compared with the German ones of the brand kit
- The first page of a new film failed its check for words that go by too fast
- The example film broke as soon as somebody put a brand of their own into `brand/`. It has a kit of its own now, `brands/muster.json`
- `npx studio doctor` overlooked mistakes in the brand kit: sizes, free edges, movements or a wordmark that are missing or no numbers, and a broken kit in `brands/`. A missing smallest size also meant that check 5 let very small text pass
- In a kit for films in English the sample's English texts under `copyIn` came before your own
- A logo that is not square stood too high beside the name, and one with the name in it was drawn tiny
- On a page, fonts that are not WOFF2 were announced as WOFF2, and the check for late fonts did not test them
- "Voice made with AI" stood on the first page beside pictures in which nobody speaks. A section takes only a note that its own scenes show
- The advice for missing legal addresses led in a circle on an English page, and that for pale words could not be followed where a section goes from light to dark
- `doctor` asked for a voice for films that have no spoken lines, and ended its last line with two full stops
- With Node 24 the browser did not open in one of our tests, and `npx studio setup` could not load anything in networks that set `--use-openssl-ca`

### Changed

- A new film gets the language of the brand kit. Until now it was always German
- The scenes and movements of a new English film have English names, and so have the addresses of the sections on its page
- A new movement needs only its place: size 1, angle 0 and opacity 1 are the usual values
- `brand/brand.json` lost the fields that nothing reads. A kit that still has them keeps working
- README.md, CAPABILITIES.md, STATUS.md, the rules and the German manual say more exactly what the checks measure, where the edges of the places come from, what the reviewer gets to see, which texts of the brand kit you have to change, and that no check can see whether a claim is true
- The check mark in the small demo program has a shape of its own

### Added

- What is left of the sample brand gets named: by `doctor`, by the film and by its page. An address of the sample in the film of another brand makes check 10 red, on its page check 2
- `whole: true` for a sequence of pictures: always one picture alone. Without it a clock in the pictures could show two hours at once on a phone page
- The build of a page says when it does not name the licence of a font
- The test of the documents also compares their numbers, headlines, links and paths with the code, and finds names that the code does not have
- Tests with a bad page for the last two of the eight page checks, and for the kits that `doctor` looks at

## [1.0.0] - 2026-12-30

The first public version.

### Added

- **Engine**: scenes as functions of time, two formats from one plan, movements that hang on words of the voice, 24 icons, eight ready-made scenes
- **Studio page**: watch, listen, move things by hand, notes for the assistant, approvals with a PIN and a signature. Also for a phone in the same Wi-Fi
- **Voice, music and effects** made on the computer, mixed and set to -14 LUFS
- **Export** to MP4, tall and wide, followed by the ten checks
- **Product page** made of the scenes of the film, moved by scrolling, with eight checks of its own and parts from 21st.dev
- **Claude Code and GitHub Copilot** with the same rules, skills, reviewer, guard and 15 tools
- **Example film** `wissensdatenbank` with its product page and the small program that its photos show
- **A brand kit that can be exchanged**: the repository comes with the made-up "Muster Marke". A film whose brief names no brand takes the kit in `brand/`, whatever its name is
- `say` in the brand kit: how the voice reads the names of a brand
- This changelog, README.md, CAPABILITIES.md and STATUS.md. A test compares the lists in them with the code

### Security

- The guard asks the person before the studio photographs a page that is not on this computer, and refuses `npx studio` outside of the repository, where npx would look for a foreign package of the same name
- No package runs a program of its own during `npm ci` (`ignore-scripts`)
- All packages are at versions without known security problems on the day of the release (`npm audit`: 0)
- [SECURITY.md](SECURITY.md) says how to report a weakness

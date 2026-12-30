# Changelog

All changes that matter to people who use the engine. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the numbers follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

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

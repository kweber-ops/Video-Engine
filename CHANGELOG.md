# Changelog

All changes that matter to people who use the engine. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the numbers follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-30

The first public version.

### Added

- **Engine**: scenes as functions of time, two formats from one plan, movements that hang on words of the voice, 24 icons, eight ready-made scenes
- **Studio page**: watch, listen, move things by hand, notes for the assistant, approvals with a PIN and a signature. Also for a phone in the same Wi-Fi
- **Voice, music and effects** made on the computer, mixed and set to -14 LUFS
- **Export** to MP4, tall and wide, and the ten checks on exactly this file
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

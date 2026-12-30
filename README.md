# Video Engine

Make short product films, and the scrolling product page that belongs to each of them, by talking to **Claude Code** or **GitHub Copilot** in VS Code.

You say what the film is about. The assistant writes the plan, draws the scenes in code, records the voice, mixes the sound and exports an MP4. Ten checks measure the result. You watch it on one page beside your code, change what you like by hand, and approve it with a PIN that no assistant knows. The studio runs on your computer: no cloud, no costs per film. Only your assistant works online, as always: what you tell it, and the files and pictures that it looks at, go to its provider.

![The example film: stills in tall and wide, made with the made-up brand of this repository](docs/pictures/film.jpg)

| | |
|---|---|
| [CAPABILITIES.md](CAPABILITIES.md) | everything it can do, and what it cannot |
| [STATUS.md](STATUS.md) | what is tested, what is not, known limits |
| [CHANGELOG.md](CHANGELOG.md) | what has changed |
| [studio/README.md](studio/README.md) | the full manual, in German |

## Start

You need [Node](https://nodejs.org) 22 (22.23.4 or newer) or 24.13.1 and newer, Python 3.10 to 3.14 ([3.14](https://www.python.org/downloads/latest/python3.14/) is the best choice, on Intel Macs and macOS 13 [3.13](https://www.python.org/downloads/release/python-31317/); the large button on python.org loads a newer one that the studio does not know yet), Git, and VS Code 1.151 or newer with Claude Code or GitHub Copilot.

```bash
git clone https://github.com/kweber-ops/Video-Engine.git
cd Video-Engine
npm ci
npx studio setup
npx studio doctor
```

`setup` loads a Python environment of its own, the German voice, ffmpeg and the browser that draws the pictures: about 700 MB on your disk, once. The packages of `npm ci` need about 530 MB more. Add `--lang en` for the English voice. `doctor` says whether everything is there, and names the one command for whatever is missing.

Or leave this to your assistant: clone the folder, open it in VS Code as described below, and write *"Install what is missing."* It asks you before the big download. Then start a new chat, so that it finds its tools.

Then in VS Code:

1. **Open the main folder**, never a folder inside of it. Otherwise both assistants miss the tools and the guard.
2. **Trust it**: in the bar at the top choose *Manage*, then *Trust*.
3. **Allow automatic tasks** when VS Code asks at the lower right. From then on the studio opens as a tab with the folder. If you missed the question: `Terminal > Run Task > studio: open`.
4. **Open your assistant.** There is nothing to configure. Both find the rules, the skills, the reviewer, the guard and the 15 tools by themselves.
   - *Claude Code*: the extension or `claude` in the terminal, 2.1.345 or newer. It asks once more whether it may trust the folder: choose *Trust folder*, the Enter key alone says no.
   - *GitHub Copilot*: the chat at the right, in agent mode.
5. **Write one sentence:**

> Make a film of 15 seconds about our knowledge base, for Instagram and for the website.

If your product is a program or a website, have its address ready: the studio photographs it. If it is a thing, put a few good photos of it into the folder and say where they are. Without them the assistant can only draw it.

To see an example first, run `npx studio open wissensdatenbank`: a film of 23 seconds, in German, for a made-up company. Nobody has approved it yet, so you can try that with it as well.

### Is it connected?

Ask your assistant this, once in each:

> In the film wissensdatenbank, move the card "E-Mails" 40 pixels to the right in the tall format, and show me the picture.

It is right if it uses the tool `op`, looks at the picture with `look` and shows it to you. Exactly one number has changed in `projects/wissensdatenbank/edit.json`, and the log in the studio names the assistant. Then say: "Undo that."

### What runs by itself

Once you trust the folder, these parts of the repository run on your computer:

- **The studio page**, as soon as you allow automatic tasks: a small web server at `http://localhost:4400`, which other computers cannot reach.
- **The 15 tools of your assistant** (`.mcp.json`). Claude Code does not ask about them again, because `.claude/settings.json` already says yes.
- **The guard** (`.claude/hooks/guard.mjs`), before every command and every change of a file by your assistant. It lets the studio run without a question. It asks you before `setup`, before `phone`, and before a photo of a page that is not on your computer.

A scene and a part of a page are small programs. Read them, or let them be read, before you open a film from somebody you do not know.

## How a film is made

| Step | What you get | You approve |
|---|---|---|
| Plan | scenes with their seconds, spoken lines, texts, the source of every claim | **the plan** |
| Voice | the recording, with the second of every word | |
| Stills | one picture for each scene and format | **the stills** |
| Film | movement, music, effects, ten checks, a second pair of eyes | **the film**, after you have listened to it |
| Page | a product page from the same scenes, which scrolling moves | **the page** |

![The studio page: the plan and the next step above, layers and log at the left, code and movement in the middle, the film at the right, the timeline below](docs/pictures/studio.jpg)

You choose the PIN with your first approval, on the studio page: at least six digits or letters, better eight with letters among them. Do not type it into the chat.

`npx studio show <film>` always says where a film stands and what comes next. A finished film lies in `renders/`, a finished page in `projects/<film>/site/dist/`: a folder that any web host can serve. Git keeps the films in `renders/`, about 12 MB for each format: leave them out of your commits if you do not want that.

If you are away, say "go ahead without me". Then you get drafts, marked as not approved.

## Your own brand

The repository comes with a made-up brand, so that everything runs at once. Before your first real film, replace it. You can ask your assistant to do it with you.

1. `brand/brand.json`: change every text about the company. What you leave stays that of "Muster Marke" and ends up on buttons, in links and at the foot of a page.
   - `name`, and `legalName`: the full name for the foot of a page.
   - `colors`: written as `#1450E5`.
   - `fonts`: the files belong into `brand/fonts/`, best as WOFF2, because a page loads them. Put the text of its licence beside a font, for example as `OFL-Inter.txt`, then the page names it.
   - `logo`: as SVG in `brand/logo/`. Beside a sign the studio writes your name, in the two parts of `wordmark`. If the logo has the name in it, leave both parts empty: `""`.
   - `copy`: `language` of your films (`de-DE` or `en-GB`), `cta` on the button, `ctaDetail`, `url`, `ctaUrl` (where the button of a page leads), `claim` and `tagline`. `copyIn` holds the same texts for films in another language: write yours, or delete it.
   - `rules`: the smallest text and the free edge, as numbers without `px`.

   Leave `id` as it is, your films find the kit by it.
2. `docs/facts.md`: what you may say about your company, each claim with its source. Assistants may take claims only from there. Whether a claim really stands there no check can see: read the plan before you approve it, above all the sentences marked "no claim", and the numbers in photos. Any other number without a source makes check 10 red.
3. `"say"` in `brand.json`: how the voice should read your name, if it reads it wrong. The spelling needs as many words as the name.

`npx studio doctor` names what is not right in the kit, and which texts are still those of the sample. As long as an address of the sample is in it, check 10 of a film and check 2 of its page are red. The example film stays as it is: its brand lies in `brands/muster.json`. Films for several brands: copy `brand/brand.json` to `brands/<name>.json`, write `../brand/` before the paths of the fonts and the logo in it, change the values, and make the film with `npx studio new <film> --brand <name>`.

### Keep your copy private

As soon as your logo, your facts and your films are in it, your copy should be private, unless all of that may be seen by everybody. A fork cannot be: a fork of a public repository is always public. Make an empty private repository instead, and in your clone:

```bash
git remote rename origin engine
git remote add origin <address of your private repository>
git push -u origin main
```

Later `git pull --no-rebase engine main` brings you the newer versions of the engine. If Git then names a conflict in `brand/` or in `docs/facts.md`, keep yours: `git checkout --ours brand docs/facts.md`, `git add brand docs/facts.md`, `git commit`.

## Claude Code and GitHub Copilot

Both read the same files, use the same commands and have to pass the same checks. You can change from one to the other in the middle of a film.

| File | |
|---|---|
| `AGENTS.md`, `CLAUDE.md` | the rules. The second is an exact copy of the first |
| `.claude/skills/make-film`, `.claude/skills/make-site` | how to make a film and a page |
| `.claude/agents/reviewer.md` | the second pair of eyes: gets pictures, texts, brief and facts, and is told not to open the code |
| `.claude/hooks/guard.mjs` | stops changes by hand to the files that only the studio writes, and lets the studio itself run without a question |
| `.mcp.json` | the commands of the studio as tools |

The strength of the model matters. Take the strongest one that your plan offers, in both. [STATUS.md](STATUS.md) has the numbers.

Do not add a `.github/copilot-instructions.md`, only one of the two would read it. In a company a policy can switch off the hooks that the guard needs. An approval needs your PIN even then, because the studio itself checks it. That protects against mistakes, not against a program that means harm: whoever can delete `key.json` on your computer can choose a new PIN. The new key then stands as one more name in `studio.keys.json`, and Git shows it to you.

## Commands

You rarely need them, the assistants use them. `npx studio help <command>` shows every option.

| | |
|---|---|
| `npx studio show <film>` | where a film stands, and everything that can be changed |
| `npx studio new <film>` | make a new film that already runs |
| `npx studio op`, `npx studio note` | change something, answer a note of the person |
| `npx studio voice`, `npx studio sound` | record the lines, mix voice, music and effects |
| `npx studio look`, `npx studio stills`, `npx studio shoot` | look at the film, draw the stills, photograph your product |
| `npx studio check`, `npx studio export`, `npx studio review` | run the ten checks, make the MP4, make the folder for a second pair of eyes and keep its answer |
| `npx studio site`, `npx studio part` | make the product page, take in a part from 21st.dev |
| `npx studio open`, `npx studio phone` | open the studio, also for a phone in the same Wi-Fi |
| `npx studio doctor`, `npx studio setup`, `npx studio help` | see what is missing, install it, get help |

## Before you put a film online

- **The voice is made by a computer.** A small text such as "Voice made with AI" for three seconds, and the label of the platform, are a good idea. In the EU some films need it. This is not legal advice.
- **A page needs two addresses**, the one of your legal notice (in Germany the Impressum) and the one of your privacy notice. Without them it cannot be approved. Say them to your assistant, it may not guess them.
- **Parts from 21st.dev**: the link to the author stays visible on the page "Lizenzen" ("Licences" in English). Whether their terms cover finished pages for customers is not clear, so ask them in writing first.

## If something does not work

| | |
|---|---|
| A command says that something is missing | `npx studio doctor`, then the command that it names |
| `npx` wants to download a package called `studio` | Stop it and run `npm ci`. That package has nothing to do with this one |
| An assistant does not know the tools | Open the main folder, trust it, start a new chat |
| The studio says "Not connected" | `Terminal > Run Task > studio: open`. Your changes wait in the tab |
| Windows: scripts are disabled on this system | Write `npm.cmd` and `npx.cmd` instead of `npm` and `npx`. Or once `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, which allows local scripts everywhere on your account |
| Windows: the voice does not start | Install the "Microsoft Visual C++ Redistributable" (x64) |
| You forgot your PIN | Delete `key.json` in the folder `.video-studio` of your home folder and choose a new one. Old approvals stay valid |

More answers stand in the [German manual](studio/README.md).

## Changing the engine

```bash
npm test                 # all tests, or only some: npm test -- export mcp
npm run typecheck
npm run test:way-out     # draws the same scenes with another program and compares them
```

The code is in `studio/`. What you change gets a line in `CHANGELOG.md`, and `CAPABILITIES.md` and `STATUS.md` stay right: a test compares the names and most numbers in them with the code. What a check measures and what was tested you keep right yourself.

## Licence

[Apache-2.0](LICENSE). A few parts have another one, for example the voice program (GPL) and the fonts (OFL): [NOTICE](NOTICE) lists them. How to report a weakness stands in [SECURITY.md](SECURITY.md). The films and pages that you make are yours. The two voices may be used in advertising: Thorsten (German) is CC0, LJ Speech (English) is in the public domain.

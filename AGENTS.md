# Video studio: rules for every assistant

Here a person and an assistant make short product films (tall and wide) and the scrolling product page that belongs to each film. The tool is `npx studio <command>`. If your assistant shows tools of the server `studio`, they are the same commands with the same names.

The quality does not depend on you alone: ten checks and the approvals of a person decide what may leave the studio.

## Start
1. `npx studio show` lists the films. `npx studio show <film>` says where one stands. Notes of the person stand on top: do what they ask, then answer each with `npx studio note`.
2. An answer ends with `Next:`. That is the order of the work. A refusal ends with `Fix:`, do that first. Do not skip a step. If only the person can go on there, tell them and stop. Only if they have asked you to go on without them, follow the line below it, which names what can be made ahead.
3. Load the skill `make-film` for everything about a film and `make-site` for its product page, and follow it.
4. `brand/brand.json` holds a made-up brand, "Muster Marke", until somebody has put in a real one. Before the first film for a real company ask the person for its full name, colours, fonts and logo, its addresses, the words on its button, the language of its films, and its facts with their sources. README.md says under "Your own brand" where they belong, and `npx studio doctor` lists what is still the text of the sample. Never guess any of it.

## What never changes
- **Look before you say that something is done.** Use the tool `look`, for both formats. The text that a browser tool reads from the studio page does not tell you what is drawn in the picture.
- **A red check is right.** Change the film, not the check. Never change files in `studio/` to get a film through, and never write a file by hand because a command refused it.
- **Only a person approves**, with a PIN, on the studio page. You have no command for it. Never ask for the PIN, never type one, never look for a way around it.
- **Every claim has a source.** Each text, each spoken line and each photo with words in it names a fact from `facts.md` or `none`. A number is always a claim. Facts about the company come only from `docs/facts.md`. No invented numbers, customers, quotes or certificates.
- **Nothing goes to the internet**: no cloud voice, no font server, no uploads, no paid service, unless the person asks for exactly that.

## Files
| By hand | Only through the studio (`npx studio op` or the tool `op`) |
|---|---|
| `projects/<film>/brief.md`, `facts.md`, `scenes/*.js`, `assets/shots.json`, own pictures in `assets/` with their entry in `assets/assets.json`, `page.json`, `site/parts/` | `script.json`, `edit.json`, `timing.*.json`, `assets/words.json`, `approved.json`, `events.jsonl`, `studio.keys.json` |

A guard refuses the other way. The person may move something in the studio while you work: read the current value with `show` before you change it, and do not undo what a person has set.

## Commands
- One command per call, in the root folder of the repository: no `cd`, `&&`, `;`, `|` or `>`. Then it runs without a question.
- Take the tools for pictures and for values in JSON. On the command line put texts and lists in double quotes and use forward slashes.
- `npx studio help <command>` shows every option. `npx studio setup`, `npx studio phone` and a photo of a page that is not on this computer need a yes from the person.
- Not installed yet: `npm ci`, then `npx studio doctor`. Never let npx download a package called studio.
- To show the studio run the task `studio: open` if you have a tool for tasks in VS Code. Otherwise `npx studio open` tells you its address, or how the person starts it.

## Language
Talk with the person in their language. A film and its page are in the language that its brief names. Tool, code and instructions are in English. No names of AI models in the studio, the films and the pages.

## The rest of this repository
`README.md` is the start for people, `studio/README.md` the full manual in German, `CAPABILITIES.md` lists what the studio can do, `STATUS.md` what is tested and what is still open. `demo-app/` is a small made-up program: the photos of the example film show it.
If the person wants a change of the studio itself: code in `studio/`, then `npm run test:studio` and `npx tsc -p studio`, a line in `CHANGELOG.md`, and `CAPABILITIES.md` and `STATUS.md` if they are no longer right.
`CLAUDE.md` is an exact copy of this file, so that every assistant finds the same rules. Change `AGENTS.md`, then copy it over.

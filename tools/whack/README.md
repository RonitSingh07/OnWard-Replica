# whackiest-git

Git hooks that read your staged changes and suggest a wHACKiest commit message, and a GitHub Action that writes a README for the project you actually built. No dependencies, and no AI key needed.

## Try it in two minutes

In a repository that holds this folder at `tools/whack` (from another repository, give the full path to `bin/whack.js` instead):

```bash
node tools/whack/bin/whack.js init
```

Then stage something and run `git commit`:

```text
whack read 1 staged file, +1 -0
  unbreak     ██████████ 100%  Bug fixes
  why:
   - src/orders.js adds a missing-value check
   - src/orders.js is a small targeted edit

  suggested unbreak: handle missing order in get order
  [Enter] accept  [e] edit  [t] choose type  [q] cancel >
```

`init` turns the hooks on, adds a `git whack` shortcut, and adds the README workflow. If the tool is outside the repository it is copied into `.whack/tool`. Commit the new files and the README is kept up to date on every relevant push. Teammates run the same `init` command once after cloning, with the path shown in `.whack/README.md`.

## How it works

**Commits.** Three hooks share one job:

| Hook | What it does |
|---|---|
| `pre-commit` | Reads the staged diff, scores all nine types, and shows the evidence |
| `prepare-commit-msg` | Suggests a message. You accept it, edit it, choose another type, split the commit, or cancel |
| `commit-msg` | Refuses a message outside the convention and shows a corrected one |

Each file is scored from its path, its status and its changed lines: new functions and routes, guards, changed conditions, caching, model training, styling, moved code. Tests and docs that come with code count as part of that code.

- **Unclear changes**: there is no default. You pick one of the three likeliest types.
- **Several kinds of change**: the hook lists them, and `git whack split` commits each group separately with your approval. Unstaged work is not touched.
- **Your own words**: `git commit -m "fix login"` offers your words with the right prefix.
- **Merges, reverts, rebases, amends and fixups** are left alone. Existing hooks in `.git/hooks` still run. If the tool crashes, your commit goes through.

**README.** The action reads the problem statement, manifests, routes, models, datasets, screens and comments. It decides the kind of project (such as AI/ML or web app) and its domain (such as fintech or healthcare), then chooses sections to match.

- A section appears only when the repository holds evidence for it, with links to the files.
- What people wrote stays word for word, and topics they cover are not generated again.
- Edit a generated section and it becomes yours; the action stops touching it.
- The same project gives the same README, so there are no noise commits.

**Optional AI.** The README step uses a Gemini or OpenAI key when one is set. Commit wording uses one only with `"commit": { "useAI": true }`. Credentials are removed before anything is sent. README claims that name unknown files, code or numbers are dropped.

## Problem statement input

The action uses the first of these it finds: the `problem-statement` input, the file named in `.whackiest.json`, or a file such as `PROBLEM_STATEMENT.md`.

## Known limits

- The rules read common languages and frameworks. Unusual ones fall back to file names and sizes.
- One file holding two kinds of change cannot be split automatically; use `git add -p`.
- A `GIT_EDITOR` variable, or an editor set for one repository, still opens after you approve in the terminal.
- The labelled commits in `tests/eval` were written alongside the rules, so they guard against regressions and are not an independent accuracy score.
- Windows has not been tested.

<!-- whack:begin features 6456f846 -->
## What it does

- **Sections**: Writes each README section, only where the repository holds evidence for it ([src/readme/sections.js](src/readme/sections.js))
- **Analyze**: Scores each staged file against the nine wHACKiest commit types and records the evidence ([src/commit/analyze.js](src/commit/analyze.js))
- **Scan**: Reads a repository: manifests, routes, modules, settings and the problem statement ([src/readme/scan.js](src/readme/scan.js))
- **Describe**: Turns the evidence into a short commit description, with no AI needed ([src/commit/describe.js](src/commit/describe.js))
- **Classify**: Combines the file scores into one commit type and spots changes that belong in separate commits ([src/commit/classify.js](src/commit/classify.js))
- **Hooks**: Runs the three git hooks and splits mixed changes into separate commits ([src/commit/hooks.js](src/commit/hooks.js))
- **Identity**: Works out what kind of project this is (form) and what it is for (domain), with the evidence for each ([src/readme/identity.js](src/readme/identity.js))
- **AI**: One small client for every provider with an OpenAI-style chat endpoint ([src/ai.js](src/ai.js))
<!-- whack:end features -->

<!-- whack:begin stack 5aed80ab -->
## Tech stack

| Layer | Technologies |
|---|---|
| Languages | JavaScript |
<!-- whack:end stack -->

<!-- whack:begin installation 57433165 -->
## Installation

You need Node.js >=20.

```bash
npm install -g .
```
<!-- whack:end installation -->

<!-- whack:begin commands e5afe28f -->
## Commands

| Command | What it does |
|---|---|
| `whack init` | Turn on the commit hooks in this repository |
| `whack init --private` | The same, kept inside .git so no project file changes |
| `whack uninstall` | Turn them off |
| `whack suggest [--json]` | Show what the staged changes look like |
| `whack split` | Commit mixed changes separately |
| `whack readme [--check] [--dry-run] [--explain]` | Write or update the README |
<!-- whack:end commands -->

<!-- whack:begin integrations bf8995fe -->
## Integrations

**GitHub Actions** ([action.yml](action.yml))

| Input | Meaning | Default |
|---|---|---|
| `problem-statement` | The hackathon problem statement as text. Without it, PROBLEM_STATEMENT.md is used. |   |
| `mode` | commit pushes the README, pull-request opens a pull request, check only fails when it is out of date. | commit |
| `ai-key` | Optional Gemini or OpenAI key for richer prose. Every section works without it. |   |
| `ai-provider` | Which service the key belongs to, gemini or openai. | gemini |
| `github-token` | Token used to open pull requests. | ${{ github.token }} |
<!-- whack:end integrations -->

<!-- whack:begin environment 6a2b70fe -->
## Environment variables

| Variable | Purpose | Found in |
|---|---|---|
| `WHACK_AI_URL` |   | [src/ai.js](src/ai.js) |
| `WHACK_AI_MODEL` |   | [src/ai.js](src/ai.js) |
| `GEMINI_MODEL` |   | [src/ai.js](src/ai.js) |
| `OPENAI_MODEL` |   | [src/ai.js](src/ai.js) |
| `WHACK_SKIP` |   | [src/commit/hooks.js](src/commit/hooks.js) |
| `GIT_EDITOR` |   | [src/commit/hooks.js](src/commit/hooks.js) |
| `VISUAL` |   | [src/editor.js](src/editor.js) |
| `EDITOR` |   | [src/editor.js](src/editor.js) |
| `NO_COLOR` |   | [src/terminal.js](src/terminal.js) |
| `WHACK_NO_PROMPT` |   | [src/terminal.js](src/terminal.js) |
<!-- whack:end environment -->

<!-- whack:begin testing f55b19d6 -->
## Tests

```bash
npm test
```
<!-- whack:end testing -->

<!-- whack:begin docs dc7fcb7b -->
## Documentation

- [Demo script (about four minutes)](docs/demo.md)
<!-- whack:end docs -->

<!-- whack:begin license d445a6cb -->
## License

[MIT](LICENSE)
<!-- whack:end license -->

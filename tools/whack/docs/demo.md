# Demo script (about four minutes)

Build a practice repository, then make prepared changes in it with `git demo`.

```bash
bash demo/start.sh
cd ~/whack-demo
```

1. **Bug fix.** `git demo 1`, then `git commit`. Point at the evidence and press Enter.
2. **Lazy message.** `git demo 2`, then `git commit -m "stuff"`. Press Enter to take the better message.
3. **Mixed change.** `git demo 3`, then `git commit`, press `s`, and run `git whack split`. Press Enter twice.
4. **Result.** `git log --oneline`: every message follows the convention.
5. **README.** `git whack readme --explain`, then open `README.md`.
6. **Preservation.** Edit a generated section, run `git whack readme` again, and show the edit is still there.

## The brief, point by point

| Requirement | Where |
|---|---|
| Inspect staged changes | `src/commit/diff.js` |
| Classify into the nine types | `src/commit/analyze.js`, `src/commit/classify.js` |
| Meaningful message from the change | `src/commit/describe.js` |
| Review, edit, approve | `src/commit/review.js` |
| Ambiguous or mixed changes | forced choice in `src/commit/review.js`, `git whack split` in `src/commit/hooks.js` |
| Understand purpose from problem statement and contents | `src/readme/scan.js` |
| Category, technologies, functionality | `src/readme/identity.js` |
| Sections that fit the project type | `src/readme/sections.js` |
| Preserve documentation | `src/readme/merge.js` |
| Run on relevant pushes | `action.yml`, `examples/whackiest-readme.yml` |
| Reusable across repositories | `whack init`, the Action |

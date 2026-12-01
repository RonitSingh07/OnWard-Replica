# API reference

Base URL: `http://localhost:5050/api`. All bodies are JSON. Errors use
`{ "error": { "code": string, "message": string } }`.

## Health

### `GET /health`

```json
{ "status": "ok", "ai": "openai", "storage": "mongodb" }
```

`ai` is the first configured provider (`"openai"` or `"gemini"`), or `"fallback"` when no AI key is set.
`storage` is `"mongodb"`, `"files"`, or `"unavailable"` (status 503) until the database is first reached.

### `GET /simulations`

The codebases students can be placed in, without any ticket details:
`{ "simulations": [{ "id", "name", "roleId", "description", "issueCount" }] }`.

## Sessions

### `POST /sessions`

Creates a session and its ticket.

```json
{ "studentName": "Asha Rao", "difficulty": "easy", "roleId": "frontend-developer" }
```

`difficulty` is `easy`, `medium` or `hard`. `roleId` is `frontend-developer` or `backend-developer`
(default `backend-developer`); the server picks a codebase for that role with a ticket at that
difficulty. Returns `201 { "session": Session }`.

### `GET /sessions/:sessionId`

Returns `{ "session": Session }`. `session.suggestions` lists the suggested questions for the
manager and each teammate (`manager`, `alex`, `sarah`, `daniel`).

### `POST /sessions/:sessionId/manager/messages`

```json
{ "message": "Which customers are affected?" }
```

Returns `201 { "messages": ChatMessage[] }`.

### `POST /sessions/:sessionId/workspace`

Starts work: copies the simulation into a workspace and moves the session to `in_progress`.
Returns `201 { "session": Session }`.

### `GET /sessions/:sessionId/files`

Returns `{ "files": ["README.md", "src/app.js", ...] }`.

### `GET /sessions/:sessionId/files/content?path=src/app.js`

Returns `{ "path": string, "content": string, "hash": string }`.

### `PUT /sessions/:sessionId/files/content`

```json
{ "path": "src/services/cartService.js", "content": "...", "baseHash": "..." }
```

Only `.js`, `.json` and `.md` files up to 200 KB. Returns
`{ "path": string, "hash": string, "version": number, "savedAt": string }`.

`baseHash` (optional) is the `hash` the edit started from. If the file changed since,
nothing is overwritten and the reply is `409 FILE_CHANGED_ELSEWHERE`.

### `GET /sessions/:sessionId/local-copy`

The workspace as a `.zip` for VS Code or another editor: the project with the student's changes, `ONWARD-TICKET.md`, and a note (`.onward/copy.json`) with a hash of every file. Hidden tests and solutions are not in it.

### `POST /sessions/:sessionId/local-copy/link`

For the Open in VS Code button: `{ "token", "name" }`. VS Code clones `/api/git/:token/:name`, which holds the same files as the `.zip` in one commit. The link is random, ends after 15 minutes or when a new one is made, and does not survive a restart. Nothing can be pushed to it.

### `GET /send?download=…` and `POST /send`

The same as `local-copy/state` and the import, for the OnWard extension in the student's copy (`server/vscode`), which sends changed files on every save. `Authorization: Bearer` holds the key from `.onward/send.json`.

### `GET /sessions/:sessionId/local-copy/state?download=0123456789abcdef`

What the import compares with: which ticket the copy must belong to, the current hash of every file, and what was already imported from that download.

### `POST /sessions/:sessionId/local-copy`

Takes over files from a copy: `{ "download", "files": [{ "path", "content", "baseHash" }] }`. `baseHash` is the hash of the file on OnWard that the student saw, or empty for a new file. Either every file is written or none: if one changed on OnWard in the meantime the answer is `409 FILE_CHANGED_ELSEWHERE`. Paths, file types and sizes follow the same rules as the editor. Nothing is run; the tests still only run in the server's sandbox.

### `DELETE /sessions/:sessionId/workspace`

Back to the original code. Chats, hints and test runs stay. Returns `{ "session": Session }`.

### `GET /discovery?roleId=backend-developer&language=javascript`

The latest open-source search and the repositories that passed its checks:
`{ "configured": boolean, "run": Run | null, "repositories": Repository[] }`. Every repository has `tickets`:
past fixes whose tests fail before the fix and pass after it in the sandbox. Each shows `id`, `title`, `level`, the number of
hidden checks and, when signed in, the student's own `session` on it. The pull request and commits are never returned.

### `POST /discovery`

Signed-in only. `{ "roleId", "language" }`. Starts a background search and returns `202` with the same body as above.
`409 SEARCHED_RECENTLY` within ten minutes of the last one, `409 POOL_FULL` when 15 tickets are ready, `409 DISCOVERY_NOT_CONFIGURED` without `GITHUB_DISCOVERY_TOKEN`.

### `GET /discovery/ready`

How many open-source tickets can be started now: `{ "ready": { roleId: { language: { "easy", "medium", "hard" } } } }`.

### `POST /discovery/sessions`

`{ "studentName"?, "roleId", "language", "difficulty" }`. Starts a ready ticket at that level, preferably one the student has not
had. `201 { "session": Session }`, or an error when none is ready.

### `POST /discovery/tickets/:ticketId/sessions`

Starts the ticket. Signed in, it returns the unfinished session on it when there is one: `201 { "session": Session }`. From then on it is an
ordinary session; `session.source` credits the project (`fullName`, `url`, `license`). `404 TICKET_NOT_FOUND`.

### `GET /tasks`

Signed-in only (`401 SIGN_IN_REQUIRED` for guests). `{ "tasks": Task[], "permanent": boolean }`: every ticket of the
account, the most recently worked on first. `permanent` is false when no database is connected.

### `POST /sessions/:sessionId/test-runs`

Runs project tests plus the hidden acceptance checks. Returns `201 { "testResult": TestResult }`.

```json
{
  "status": "completed",
  "allPassed": false,
  "passedCount": 11,
  "totalCount": 12,
  "acceptancePassed": 2,
  "acceptanceTotal": 3,
  "tests": [{ "name": "adds a new product to an empty cart", "kind": "project", "passed": true }],
  "syntaxErrors": [],
  "durationMs": 412
}
```

`status` is `completed`, `syntax_error`, `timed_out` or `load_error`.

### `POST /sessions/:sessionId/teammate/messages`

```json
{ "teammate": "sarah", "message": "Which edge cases should I test?", "filePath": "src/services/cartService.js", "requestHint": false }
```

`teammate` is `alex` (Senior Backend Developer, the default), `sarah` (QA Engineer) or `daniel`
(Technical Mentor). Each keeps a separate thread; messages carry a `teammate` field, and replies carry
`generatedBy: "openai" | "gemini" | "template"`. `requestHint: true` unlocks the next hint level (maximum 4),
shared by all three. Returns `201 { "messages": ChatMessage[], "hintLevel": number }`.

### `GET /sessions/:sessionId/speech?who=sarah&index=1`

One reply as `audio/mpeg`, in that colleague's ElevenLabs voice. `who` is `manager`, `alex`, `sarah` or `daniel`, and `index` counts in that conversation. Only replies of the ticket can be spoken. Without `ELEVENLABS_API_KEY` the answer is `409 VOICE_NOT_CONFIGURED`, and `/health` says `voice: false`.

### `POST /sessions/:sessionId/speech`

The body is a recording (`audio/webm`, `audio/mp4` or `audio/ogg`, at most 1 MB). The answer is `{ "text": "..." }`, what was said. Silence is `400 NOTHING_HEARD`; a refusal by ElevenLabs is `409 VOICE_UNAVAILABLE`.

### `GET /sessions/:sessionId/changes`

Files that differ from the original project. Returns `{ "changedFiles": string[] }`.

### `POST /sessions/:sessionId/reviews`

A review before the final submission: runs the tests and asks the reviewer to read the diff. The session
stays `in_progress`, so the student can improve the work and ask again. Returns
`201 { "review": { id, reviewedAt, changedFiles, testResult, review } }` and appends it to `session.reviews`.
`review.aspects` rates edge cases, reliability and maintainability (1 to 5, with a note) when live AI is
configured. Template reviews fill it from rule-based checks on the diff and say so in the summary.

### `POST /sessions/:sessionId/submission`

Runs tests, reviews the diff (reusing the last review if nothing changed since), scores the work and issues
a record. Returns `201 { "session": Session }` with `session.result = { recordId, score, review, testResult, diff }`.

## Records

### `GET /records/:recordId`

Returns `{ "record": WorkRecord, "verified": boolean }`.

### `POST /records/restore`

Body `{ "record": WorkRecord }`: a signed copy the client kept, for when the server has lost the record
(the free host wipes its disk on restart). The server re-checks the signature. A matching copy is stored
again and returned with `verified: true`; an edited copy is returned with `verified: false` and never stored.
If the server still has the record, its own copy is returned.

## Rate limits

| Endpoints | Limit per minute |
|---|---|
| Manager, teammate, reviews, submission | 20 per account, or per ticket for guests; 120 for all guests behind one address |
| Test runs | 10 per account, or per ticket for guests; 60 for all guests behind one address |
| Session creation | 20 per account; 60 for all guests behind one address |
| Sign-in | 120 per address |
| Record restore | 120 per account, or per address for guests |

# Security

## Secrets

- The Gemini key lives only in `server/.env`, which is ignored by Git. `server/.env.example` documents
  the variables with empty values.
- The client never receives the key. Its only environment variable is `VITE_API_BASE_URL`.
- The key is never logged or returned in a response. The test-runner child process gets a minimal
  environment (`PATH` and `NODE_ENV`), so student code cannot read it.

The ElevenLabs key is read only by the server. Replies, up to 700 characters each, are sent to ElevenLabs when a student listens; what students write is not. A spoken message is recorded only between two clicks, for at most 30 seconds, and sent through the server to ElevenLabs to be written down. The server keeps the text as a chat message and not the recording.

## Private evaluation data

- Issue manifests (hints) and hidden tests live in `server/private/`. They are never copied into a
  student workspace and never returned by the API.
- `toPublicIssue` defines exactly which issue fields can leave the server.
- Test results expose only test names and pass/fail. Raw test output is not returned, so student code
  cannot print hidden test source back to the browser.
- In this repository `server/private/` is public so judges and contributors can run the project. In a
  real deployment it would be stored separately from the public code.

## Running student code

Student code is never executed inside the API process. Each test run:

1. copies the workspace into a fresh directory under the OS temp folder,
2. runs `node --check` on each source file, then `node --test` in a **child process**,
3. kills the process after `TEST_RUN_TIMEOUT_SECONDS` (default 20),
4. caps captured output at 1 MB,
5. deletes the temporary directory.

## File access

Every path from the client goes through `resolveInside` (`server/src/utils/safePath.js`), which rejects
anything that resolves outside the session's workspace (for example `../../private`). Only `.js`,
`.json` and `.md` files up to 200 KB can be written.

## Work done in VS Code

A student may download the ticket as a `.zip` and import changed files. The download contains only what the editor already shows. The Open in VS Code link needs no sign-in, because git has none, so it is random, read-only and ends after 15 minutes. The copy holds a key with which the OnWard extension sends files to that one ticket. It is the ticket's id, encrypted, works for 30 days while the ticket is in progress, and opens nothing else, but whoever gets the folder can change the student's code until then. The note inside it is written on the student's computer, so it decides nothing on the server: the import goes through the same path, type and size checks as a normal save, and the hidden tests run on the server. What happens on the student's computer, including help from other AI tools, cannot be seen, so the independence score covers only help asked for on OnWard.

## Known limits and next steps

This is a hackathon prototype. Before production use:

- Run test processes in containers (or Node's permission model) with no network and a read-only file
  system outside the run directory.
- Add authentication so sessions belong to verified users.
- Rotate `RECORD_SECRET` with key IDs so old records stay verifiable.

## Open-source tickets

Code from GitHub and npm is untrusted, so it never runs in Node.js:

- Projects and packages are downloaded as archives (npm ones are checked against the registry checksum), and only plain
  files are unpacked. Nothing is installed and no package script runs.
- esbuild joins a test and the code it needs into one script. This only reads text, and an import that leads outside the
  project or the package folder is refused, also through links.
- That script runs in QuickJS compiled to WebAssembly, in a separate process without keys, with memory and time limits. It
  has no files, network, environment or Node.js modules.
- Hidden tests are added to a throw-away copy for each run. Only test names and results are returned.

Known limits: a student's code shares the engine with the tests, so a determined student could tamper with a test's result;
the reviewer still sees the change. The original fix is public on GitHub, so a student can look it up.

New tickets are prepared every few hours by a scheduled GitHub job, not by the API: checking a project can need more
memory than a free server has, and such checks are stopped at 250 MB (`services/discovery/pool.service.js`). Nothing it stores grows without end: at most
15 tickets per role and language, 5 per search and 1500 remembered repositories, and none once the database holds 300 MB. The
scheduled GitHub job reads `MONGODB_URI` from the repository's secrets, and only the step that runs the refill is given it.
Packages of checked projects are read and bundled, never installed or run.

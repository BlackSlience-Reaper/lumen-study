<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# No guessing

All design authority belongs to the human. **Never guess a design or implementation decision.** If anything is ambiguous — naming, behavior, data shapes, UX, defaults, scope boundaries, prompt wording — STOP and ask with the ask-user-question tool before proceeding. If you are "a little unsure," you are unsure: ask. A wrong guess is far more expensive than a question. Ask early, ask specific, one question per call.

Concretely: first investigate and plan rigorously (asking the user design questions along the way), get the plan approved by the user, and only then implement. Implementation should be mechanical execution of an approved plan — not interpretation.

# Several sessions share this folder

Several agent sessions often work in this checkout at the same time. Agreed between them on 2026-12-11, after parallel full test runs ran the machine out of memory (`Zone Allocation failed - process out of memory`):

- **The full `npm test` runs one at a time.** Before starting it, tell the other sessions working in this folder "开始全量测试"; when it finishes, tell them "全量测试结束".
- **Otherwise run only the tests for your own change:** `npm test -- tests/a.test.ts tests/b.test.ts`, about 8 files at most per run.
- **Leave other sessions' work alone:** no `git stash -u`, and never edit, revert or commit files another session has changed and not committed. Commit your own files by path.
- **Reinstalling the desktop app (`npm run desktop:local`): commit first, then just run it** (in the background; a build takes 5-8 minutes). It installs HEAD, never the working tree. The script schedules itself: while another session's install runs, it waits its turn, then builds HEAD as it stands at that moment, and when the installed app is already that commit it builds nothing. So don't write your own waiting loop around it, and don't pipe its output through `tail` or `grep`, which hides a failure's exit code. Its line `installed … (local build of <hash> …)` or `already installed: …` says which commit the app now runs. `npm run desktop:local -- -Force` builds and installs the same commit again (say, after antivirus removed files from the install).

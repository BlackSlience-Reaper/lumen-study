# Coding questions

A Lumen Study plugin for **teaching questions and coding practice**, with a syntax-colored
code editor, optional starter code, committed Markdown model solutions, and agent-written
tests that run automatically on submission. The agent reviews the exact code, separate
thinking, and recorded test observations. Practice allows repeated attempts; only the
native **conclude** tool assesses and closes the problem.

**Local code execution is not sandboxed.** Teacher test code and learner code run with
Lumen Study's user permissions and inherited environment: they can access files,
network, and installed programs. A temporary working directory, timeout, and output
limits are operational safeguards, not security isolation. Use only with code you trust.

## Core plugin and requirements

Enable Coding questions in **Settings → Core plugins**. Its code ships and updates
with the app; writable plugin files live under
`<learning data>/core-plugin-data/coding-questions/`. This source project is reference
material, not an installable Community copy. `coding-questions` is a reserved Core ID,
even when disabled or missing. A Community fork needs its own manifest/folder ID and
must reconsider conflicting contribution/type IDs, tool names and fence names;
changing the package ID alone does not rename `coding_question` or `coding_problem`.
Do not install this build into a Community `plugins/coding-questions/` folder.


Requires a matching Lumen Study build with the public native-question grading API
(`registerQuestionType` with `gradeAnswer`), `registerQuestionRenderer`, the practice APIs
`registerProblemType` with `processSubmission` and `registerProblemRenderer`, and
`ctx.ui.mountBadge`/`ctx.ui.mountMarkdown`. Both registrations are required for this version.
Exact placement of Test output and teaching Model solution uses the optional answered/
submitted `footerContainer` slots; compatible hosts without these slots keep a readable
body fallback. The manifest's `minAppVersion` is only a numeric baseline, not proof that a host
provides every required capability. Use matching host documentation and types.

Runtimes, compilers, shells, and any required libraries must already be installed on
the user's machine. This plugin bundles none of them. Programs resolve through the
**PATH** of the processes the plugin starts (see [Runtime detection](#runtime-detection)),
which may differ from an interactive terminal, or through an explicit executable path.
The teacher may offer to install a missing runtime with the learner-approved
[`run_command`](#run_command-teacher-only) tool; tests themselves never install anything.

The plugin-only build writes directly to this project's **`dist/`**, containing
`manifest.json`, `main.js`, `backend.cjs`, `styles.css`, `assets/` and license notices.
Cleanup replaces only `dist/` and refuses symlinked `dist/` or misplaced `dist/data/`;
sibling `data/` is preserved. Building does not install, enable or update the Core
plugin. App packaging is a separate host operation.

## Question and test contract

The plugin contributes `coding_question` only to the **teacher**, not the prober or
practice agent. Practice agents separately receive `coding_problem` (see below). The native tool receives the host's `question`, `type`
(`predict`/`check`), `nodeId`, and this payload:

```ts
{
  language: string;
  starterCode?: string;
  modelSolution: string; // Markdown with fenced solution code and optional explanation
  tests: {
    program: string;
    args: string[];
    code: string;
  };
}
```

Every **new** question requires tests and a nonblank Markdown **modelSolution**, authored
in the original question call. The solution contains fenced model code and may include
an explanation; it is preserved with the question, hidden in the pending UI, and shown
only after submission. It is not executed or automatically tested. Existing questions
without it keep their original data and have no Model solution toggle.

A missing/empty starter starts blank; the learner submits their full code, not a diff. Unchanged starter code is allowed.
Readiness requires non-whitespace code, not passing syntax checks or passing tests.
Editor line endings become LF; other whitespace is preserved.

On a valid submission, before saving and continuing the teacher, the plugin:

1. Creates a fresh `data/test-runs/<questionId>/attempt-…/` working directory.
2. Writes the exact submitted code to **`answer.txt`** as UTF-8.
3. Launches `tests.program` with the literal `tests.args`, **without an implicit shell**,
   and sends `tests.code` to its standard input. The working directory is the fresh run.
4. Records the exit status and up to **64 KiB per stream** of stdout/stderr, draining
   excess output. Text is decoded as UTF-8; truncated incomplete final characters are
   omitted. Enforces the **Test time limit** setting (10–120 seconds, default 30).
   The process gets the plugin's environment: the refreshed PATH, and no forced color
   (`FORCE_COLOR`/`CLICOLOR_FORCE`/`PYTHON_COLORS` removed, `NO_COLOR=1`), so output
   carries no terminal escape codes.
5. Removes the attempt directory, including compiler output and other files written
   inside it. Empty question directories can remain. The host saves the accepted
   answer and grading outcome and continues the ordinary teacher.

There is no language-specific execution convention to maintain. The teacher chooses
an installed interpreter or shell from the detected runtimes and writes the complete
driver/test code. For example, on a machine where Python was detected as `python`,
Python tests can be supplied in the original tool call as:

```json
{
  "language": "Python",
  "starterCode": "def square(x):\n    pass\n",
  "modelSolution": "```python\ndef square(x):\n    return x * x\n```\n\nMultiply the value by itself.",
  "tests": {
    "program": "python",
    "args": ["-"],
    "code": "from pathlib import Path\nnamespace = {}\nexec(compile(Path('answer.txt').read_text(encoding='utf-8'), 'answer.txt', 'exec'), namespace)\nassert namespace['square'](3) == 9\nassert namespace['square'](-2) == 4\nprint('Two supplied tests passed')\n"
  }
}
```

For C++, the teacher can choose the detected shell (for example `sh` or `bash`),
`args: ["-s"]` and send a shell script that writes a small test driver including
`answer.txt`, invokes the detected compiler, then runs the executable. JavaScript can
use `node` with `["-"]`; other languages use whichever detected tools can interpret or
compile the supplied driver. The teacher is responsible for genuinely checking the
answer and exiting nonzero on test failure. A shell is an explicit program choice,
never runner interpolation. Tests must not install/download runtimes, compilers, or
packages or change machine configuration; that is what the approved `run_command`
tool is for. No workspace-management step is needed.

### Results and lifecycle

The saved grading result has this product-owned JSON shape:

```ts
{
  status: "passed" | "failed" | "error";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  message?: string;
  trialRuns?: ("passed" | "failed" | "error")[]; // see Try run
}
```

Exit 0 shows a green **Tests passed** badge; nonzero shows red **Tests failed**.
Missing programs, launch errors, timeouts, or unexpected signal termination show
neutral **Could not run tests**. An unexpected grader/workspace failure is recorded by
the host as `grading.error` and also gets the neutral presentation. All these completed
outcomes accept the answer and continue the teacher; they are not validation rejections.
They describe the supplied tests, **not correct/incorrect**, and there is no score.

The badge sits immediately after **Coding question** in the host's heading, like a
native question result. The optional public `mountAnswered` `headerContainer` slot is
owned by that mount's host generation; older hosts without it retain body-position
fallback. No surrounding host DOM is queried or modified.

Inside an answered card the order is **original question → submitted code → Your thinking →
Test output → Model solution**. The original saved `input.question` is always rendered
above the code through the public host Markdown renderer, including in existing history;
no new storage, migration, or question regeneration is needed. Both disclosures start closed and use quiet, content-width text buttons
matching the native quiz's **Why** control: inherited UI font, 11px text, and text-only
hover feedback. There is no chevron, uppercase styling, or full-row background. Expanded
labels are **Hide test output** and **Hide model solution**; native button Enter/Space
activation and visible keyboard focus are retained.

Test output appears only for captured text, an error message, or a truncation notice.
Nonempty stdout/stderr use matching code-block frames and code typography, with a 16rem
scrolling cap per stream; whitespace is preserved and empty streams do not get boxes.
Output is never interpreted as HTML. Model solution uses the public host Markdown
renderer, including fenced code and explanation, mounted only while open. Both disclosures
share the optional public `footerContainer`, a generation-owned block below host thinking;
without that
slot the plugin retains readable body fallback rather than moving or querying host DOM.
Test output opens by itself on a failed or errored result while **Expand test output on
failure** is on (the default). Saved answers have no rerun control, automatic regrading,
or reference-solution execution; before submitting, the learner can use [Try run](#try-run).

The host owns submission admission, persistence, and continuation. Stop, plugin
disable, and lost submission authority cancel grading without saving an answer;
navigation alone does not cancel it. Failed-save/cancelled submissions require an
explicit learner retry, which may run tests again. Tests should therefore be retry-safe;
execution is not an exactly-once guarantee. Outside the code editor, Escape offers the
host's existing **Dismiss this question?** confirmation. Cancel/Escape keeps the draft;
confirmation skips only the captured question occurrence, without starting a teacher
turn. If tests are running, the same server request validates the target, parks its
dismissal, and stops the run before returning. A stale confirmation cannot stop or
skip a successor question. Normal overlay/dictation Escape priority remains intact.
Process-tree termination is best-effort:
POSIX process groups are killed, but a process that creates a separate session may
survive; Windows tree termination uses `taskkill`; platform behavior needs native testing. Escaped
processes cannot keep the runner waiting indefinitely on inherited output pipes after
the deadline or cancellation. Files written outside the run directory are not removed.

Historical questions without the saved grading requirement remain ungraded; they
are not retroactively executed or rewritten. New graded snapshots use the host's
protocol 2, while this plugin's compatible question contract remains version 1.
**Do not downgrade the host with graded questions pending:** an older host can cancel
an unreadable protocol-2 question rather than merely displaying it as unavailable.

## Coding practice

Practice agents receive the **coding_problem** posing tool, registered separately as
problem type `code`, label **Coding problem**, contract version 1. The plugin/package name
remains **Coding questions**. Teacher tooling and existing teaching history are unchanged.
The host supplies the common fields:

```ts
{
  statement: string;
  mode: "recall" | "discrimination" | "composition";
  target?: string[];
  modelSolution: string; // committed Markdown solution, revealed only by conclusion
  payload: {
    language: string;
    starterCode?: string;
    tests: { program: string; args: string[]; code: string };
  };
}
```

Language and tests are required. The model solution is a **host common field**, never
repeated inside the plugin payload. It is committed at pose time and never executed.
The statement remains in the host's durable problem card; it is not duplicated on every
submission. The dock uses the same editor, diagnostics and editing keys, followed by
host **Your thinking** and one **Submit** button. There is no reading/reveal stage.

Each nonblank submission runs the same recipe against `answer.txt`, with the same
limits, permissions and cleanup described above. Its fresh attempt directory is grouped
under `data/test-runs/<problemId>/`. The exact submitted code, separate thinking and
`processing: {result: CodingTestResult} | {error: string}` are saved by the host before
one ordinary practice continuation. Test failures and run errors are observations on
accepted attempts, not admission rejections or a final correctness assessment.

The learner can revise and submit repeatedly on the same active problem. Acceptance
retains the editor value/undo state for iteration; only captured thinking that has not
changed is cleared by the host. Native/plugin problems share one active-problem gate.
**Only the existing conclude tool** assesses/closes the problem and reveals the original
committed model solution in the native conclusion card. Passing tests never auto-concludes,
and individual attempts have no Model solution toggle.

Each saved attempt shows read-only code and its Tests passed/Tests failed/Could not run
tests heading badge. The order is **submitted code → Your thinking → Test output**.
Test output uses the same quiet, initially closed disclosure and hidden-empty-output
policy as teaching. It uses the public `mountSubmitted` `footerContainer` below host
images/thinking and `headerContainer` for the badge; either missing slot has body fallback.
Older attempts are never overwritten or reprocessed when a later revision is submitted.
Processing absent from a saved record does not invent a badge or run tests retroactively.

Cancellation follows the host processing signal and existing runner cleanup; no late
result may save after authority is lost. Navigation/disconnection alone does not cancel
accepted work. Explicit retry may execute tests again. Missing/disabled/incompatible
plugins keep an active problem unavailable rather than substituting a native text editor;
the learner can use native practice dismissal. Escape in code leaves for thinking;
Escape outside uses the native practice confirmation/layer precedence.

## Editor and native question behavior

The host supplies Markdown question presentation, the card, reveal/folding, thinking
and reading-thinking, microphone, model/thinking controls, Submit answer and
recovery-only Dismiss, native persistence, and teacher continuation. **Dictation always
targets host thinking, never code.** Checks retain reading-before-reveal. The host
places the learner's thinking separately from the plugin's code/result presentation.

The lean CodeMirror 6 editor includes quiet line numbers, undo/redo, bracket matching,
Tab indentation and newline auto-indentation. Indent width (2/4/8, default 4), Tab
characters instead of spaces, font size (11–20 px, default 14), live syntax marks and
automatic bracket/quote closing (off by default) follow the [settings](#settings) and
apply to open editors at once. **Enter and Shift+Enter insert
a newline inside code**; **Cmd/Ctrl+Enter submits** through the host. Host thinking
keeps Enter-to-submit and Shift+Enter-to-newline. The plugin handles editing keys only
and implements no submit action. **Escape in the active code editor moves focus to
Your thinking**, without opening the dismissal dialog or changing the draft. From
there Enter submits; Tab continues the host field cycle (reading thinking → code →
Your thinking for checks; code → Your thinking for predictions). Tab inside code
still indents. Shift+Tab keeps the host's model-thinking shortcut. This is field
navigation only, not an app-wide browser Tab-order redesign. Long lines scroll horizontally. No autocomplete,
formatter, fold controls, copy toolbar, or IDE services are included; the only editor
button is **Try run**.

### Live syntax feedback

While **Mark syntax errors while typing** is on (the default), Python, JavaScript,
TypeScript, C, C++, Java, Rust, Go, and JSON get advisory syntax feedback from bundled parsers. Catalog aliases such as `js`, `ts`, and `cpp` follow the
canonical language policy. After a 300ms typing pause, parser problems appear as red
underlines or point markers with a **“Syntax problem.”** hover message. There is no
extra gutter, problems panel, shortcut, automatic fix, or code modification. Saved
read-only answers do not show diagnostics.

This is parser feedback, not compiler validation or type checking. An unmarked answer
may still contain errors; large answers use the available parsed region without
forcing a full-document parse. Other languages retain highlighting only; in particular,
the bundled SQL parser is not a SQL validator. Diagnostics never block submission.

The full standard `@codemirror/language-data` catalog ships locally. Language aliases
load highlighting on demand; unknown languages or failed loads remain usable as plain
text. There are no highlighting downloads, language settings, or language restrictions.
CodeMirror One Dark colors sit inside a host-themed monospace frame.

Pending questions/problems and submitted answers/attempts are durable host records. Unsubmitted code
and thinking use **host in-memory drafts**: folding/remounting while the session model
lives retains drafts, but model destruction, reload, and app restart need not. The
plugin has no custom durable answer store. Its own files are the settings, the cached
runtime report and the try-run log described below.

## Settings

**Settings → Coding questions** (the page follows the app language, Chinese or English).
Values live in `core-plugin-data/coding-questions/settings.json` with a revision number;
an unreadable file falls back to the defaults instead of disabling the plugin. Changes
reach every open window. Settings that change what the agents are told re-register
their instructions only when the text actually changes, so editor-only changes keep
the prompt cache.

| Group | Setting | Default | Effect |
| --- | --- | --- | --- |
| Runtime environment | One command per language (12 languages) | empty | Empty uses the detected command; a command name or full path is checked alone |
| Runtime environment | Detect again | — | Re-reads PATH and checks every language |
| Questions | Default language | Follow the topic | Language for topics that do not fix one (algorithms, data structures) |
| Questions | Coding questions from the teacher | Medium | Off / Few / Medium / Many; practice is not affected |
| Questions | Starter code | Auto | Auto / From scratch / Function signature / Fill in key lines / Fix the bug |
| Questions | Examples in the question | On | Name the function, the input/output format, and 1–2 examples |
| Editor | Indent width, Indent with Tab, Font size, Mark syntax errors, Auto-close brackets | 4, off, 14, on, off | Applied to open editors at once |
| Running and results | Test time limit (seconds) | 30 | 10–120, for graded runs and try runs |
| Running and results | Expand test output on failure | On | Opens Test output for failed/errored results |
| Running and results | Try run | On | Shows the Try run button |
| Running commands | Run teacher commands without asking | Off | See `run_command` |

The question settings reach the teacher and practice agents' instructions; frequency
applies to the teacher only.

### Runtime detection

At activation, after **Detect again**, after an override changes and after each
`run_command`, the backend checks Python, JavaScript, TypeScript, C, C++, Java, Go,
Rust, Shell, C#, SQL and Kotlin. Each language has a short list of candidate commands
(for example `python`, `py`, `python3` on Windows), each started once to print its
version (20-second limit); the first that works is used. Commands that exist but fail are recorded as unusable
with the reason, including the Microsoft Store `python3` placeholder. On Windows the
PATH for started processes is the app's PATH plus machine/user PATH entries added
since the app started, so a runtime installed meanwhile works without a restart; the
app's own environment is never modified. Windows `.cmd`/`.bat` shims are flagged as
needing a shell. The report is cached in `runtimes.json`.

Both agents receive the result as text with no timestamp (so the prompt changes only
when the machine does): the exact command and version per language, the languages
that are not installed, and the commands not to use. When a question needs a missing
runtime, the teacher still poses it, tells the learner first, and may offer to
install it with `run_command`.

## Try run

While the **Try run** setting is on, every coding editor has a **Try run** button. It
runs the teacher's tests on the current code exactly as a submission would (same time
limit, environment and cleanup), shows "Try run N:" with the result badge and output,
and does not submit. Each result is logged per question or problem under
`core-plugin-data/coding-questions/trial-runs/`. On submission the list of results, in
order, is attached to the saved result as `trialRuns` and cleared, so the teacher sees
how many try runs came before an answer and how they went. In practice each
submission carries only the try runs since the previous submission.

## run_command (teacher only)

The teacher (not the prober or practice agent) gets a `run_command` tool with a
command string and a reason. It is meant for checking the environment and, with the
learner's agreement, installing a missing runtime. The chat shows a card with the
reason and the exact command:

- By default the command waits for the learner's **Run** or **Decline**. Declining
  never runs it and tells the teacher so. Stopping the turn while it waits rejects it.
- While it runs the card offers **Stop**. The run is limited to 10 minutes and 64 KiB
  of output per stream.
- With **Run teacher commands without asking** on, commands run at once; the card
  notes that.

Commands run in Windows PowerShell (`-EncodedCommand`, UTF-8 output, native exit codes
passed through) on Windows and `/bin/sh -c` elsewhere, in the home folder, with the
learner's permissions and the same environment as tests. **They are not sandboxed.**
After each run the runtimes are detected again and the new report is part of the
tool result.

## Development

In the extracted authoring kit, copy the shared **kit-root `types/` contents** into
this project's `.sdk/` **before dependency setup**. From `plugins/coding-questions/`:

```sh
mkdir -p .sdk
cp -R ../../types/. .sdk/
```

In a Lumen Study source checkout instead, `npm run sdk` generates `.sdk/` using
`../../scripts/build-plugin-types.mjs`. That command is **checkout-only**; the
extracted kit does not include the host generator. The SDK is type-only and is never
imported at runtime.

Set up development dependencies separately, including the SDK's declared
peer dependencies/types. Neither this source reference nor Lumen Study installs them
automatically. With dependencies already available, the build-only command is:

```sh
npm run build
```

The build bundles JavaScript dependencies, emits ESM frontend/CommonJS backend and
local `assets/` chunks, and includes third-party license notices. It needs no private
host imports or host app build.

## Tests and boundaries

After SDK/dependency setup, these are plugin-only checks:

```sh
npm run typecheck            # strict public SDK consumer, skipLibCheck=false
npm test                     # real local Node processes, including timeout cases
npm run build
npm run test:browser          # built plugin in a disposable Chrome fixture
```

Unit tests cover contracts, parser diagnostics, runner bytes/arguments/environment,
workspace cleanup, launch errors, output limits, timeout/cancellation, registration,
result parsing, settings parsing and persistence, instruction text, runtime detection
(including broken commands and Store placeholders), try-run logs and `run_command`
approval, decline, stop and exit codes. They execute real trusted test programs; they are not sandboxed.
The browser fixture covers editing keys, drafts, saved teaching/practice presentation,
badges, output/solution disclosures and cleanup. It requires local Chrome/Chromium
(`CHROME_PATH` or a supported default path) and mocks the host, including Markdown
mounts. It does not exercise actual host submission authority, Markdown rendering,
practice continuation or native conclusion. Those need checkout host integration tests,
not just this exported project.

`npm run test:native` is a checkout-oriented teaching harness. It requires built plugin
files, an already built matching host in `LH_STANDALONE`, local Chrome and the checkout's
macOS Electron Node runtime. The host must supply question grading, practice registrations
and answered header/footer slots. The harness copies the host into disposable storage
and uses faux-agent traffic and installed Node test programs; it does not cover practice
turns. Its fixture installs a Community `coding-questions` package, an admission assumption
incompatible with the reserved Core ID on a Core-packaged host. It is not a portable
Core smoke test or an instruction to install a Community duplicate.

Fixture checks do not establish real-provider correctness, microphone/IME behavior,
physical Electron-window UX, signed-installer behavior or cross-platform execution.
Use synthetic data and loopback fixtures, never real learner profiles or paid providers.

## API boundary

Only type-only `lumen-study-plugin-api` imports and public registration/UI contracts
are used. Backend execution uses Node built-ins, not private host imports. The public
`gradeAnswer`/`processSubmission` hooks supply host-owned await/save lifecycles. Optional
answered/submitted `headerContainer` and `footerContainer` supply bounded mounts beside
the heading and below host thinking. Public `mountMarkdown` renders saved questions and
teaching model solutions; native practice conclusion reveals its committed solution.
Beyond the question/problem types it registers a settings page (`registerSettings` with
public settings rows), the teacher-only `run_command` tool (`registerTools`) and its card
(`registerToolRenderer`), backend handlers reached through `ctx.call`, and
`state-changed`/`command-changed` events. The plugin adds no submission interceptor,
worker, separate agent, custom question/problem lifecycle, or conclusion tool. Answers/submissions stay strings; grading/processing remain
separate metadata. Unavailable/disabled behavior and
safe dismissal remain host-owned. If the API cannot support a required behavior, stop
and request an explicit host fix.

## Source reading route

- [`src/contract.ts`](src/contract.ts): separate teaching/practice definitions,
  schemas and model-facing instructions built from the settings and runtimes.
- [`src/backend.ts`](src/backend.ts) → [`src/runner.ts`](src/runner.ts): public
  grading/processing hooks, settings and try-run handlers, process execution,
  cancellation and cleanup.
- [`src/settings.ts`](src/settings.ts), [`src/settings-view.ts`](src/settings-view.ts)
  and [`src/client-state.ts`](src/client-state.ts): the settings model, the settings
  page and the shared frontend state.
- [`src/environment.ts`](src/environment.ts) → [`src/runtimes.ts`](src/runtimes.ts):
  the started processes' environment, executable lookup and runtime detection.
- [`src/commands.ts`](src/commands.ts) and [`src/command-card.ts`](src/command-card.ts):
  `run_command` approval, execution and its chat card.
- [`src/trial-runs.ts`](src/trial-runs.ts): the per-question try-run log.
- [`src/main.ts`](src/main.ts) → [`src/editor.ts`](src/editor.ts),
  [`src/diagnostics.ts`](src/diagnostics.ts) and [`src/question-view.ts`](src/question-view.ts):
  renderer registration, controlled editors, advisory syntax and saved prompts.
- [`src/result-view.ts`](src/result-view.ts), [`src/solution-view.ts`](src/solution-view.ts)
  and [`src/disclosure.ts`](src/disclosure.ts): bounded header/footer mounts and cleanup.
- [`scripts/build.mjs`](scripts/build.mjs) and [`tests/`](tests/): bundles, licenses and fixtures.

See the [example map](../../docs/plugin-examples.md),
[authoring guide](../../docs/plugin-authoring.md) and
[API reference](../../docs/plugin-api/README.md).

## License

AGPL-3.0-only. Built packages include `THIRD-PARTY-LICENSES.txt` for bundled
CodeMirror/Lezer and supporting libraries.

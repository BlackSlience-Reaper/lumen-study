# Antigravity

Lumen Study can use an externally installed **Antigravity CLI** (`agy`) as a model provider, the same way it uses [Claude Code](claude-code.md). This is how a Google Antigravity subscription is used: the CLI owns sign-in, model access, and quota. Lumen Study never sees a Google credential and does not guarantee which plan or quota a request draws on.

## Set up

1. [Install the Antigravity CLI](https://antigravity.google/docs/install/) on **the machine running the Lumen Study server**, under its OS user. On Windows the installer puts `agy.exe` in `%LOCALAPPDATA%\agy\bin`; elsewhere in `~/.local/bin`. Lumen Study looks on `PATH` and then in those folders, so a desktop launch that lacks the terminal's `PATH` entry still finds it.
2. Sign in by running `agy` in a terminal once (it shares the sign-in of the Antigravity desktop app when that is installed).
3. Enable **Settings → Providers → Antigravity**. This app-wide opt-in is **off by default**. **Check again** re-reads the installation, the sign-in state, the quota, and the model list.
4. Select one of the Antigravity models, for example **Gemini 4 Neon**, and choose its **Effort** level.

The minimum version is **1.5.25** ([contract](../src/core/contracts/antigravity.ts)), the version the adapter was verified against. The check runs only `agy --version`. Fresh model processes check again and refuse old or unverifiable versions. Update with `agy update`.

On Windows, Lumen Study starts the CLI with its self-update switched off (`AGY_CLI_DISABLE_AUTO_UPDATE=true`; the CLI takes only `true`, not `1`). The CLI checks for updates at most every 15 minutes, in a background process that runs `agy --version` in a console it does not hide, so a terminal window used to flash when the app opened or refreshed models. The CLI still updates itself when you run it in a terminal; if you use it only through Lumen Study, run `agy update` now and then. macOS and Linux keep the CLI's own self-update.

Disabling the opt-in blocks future requests without changing saved model selections or signing the CLI out. It does not interrupt a turn that is already running.

## Models

The model list is whatever `agy models` reports for the signed-in account, read when Settings or the model picker loads (at most once every ten minutes; **Check again** reads it immediately) and kept in the data folder so saved choices resolve after a restart. Effort variants of the same base model (such as `gemini-4-neon-low`, `gemini-4-neon-medium`, `gemini-4-neon-high`, `gemini-4-neon-xhigh`) are grouped into a single model entry (**Gemini 4 Neon**) whose **Effort** menu offers only the levels the CLI reports; requests map `(model, effort)` back to the matching CLI `--model` id.

The CLI reports no limits. Each model takes the context window and output limit of the bundled catalog model its id extends (`gemini-4-neon`, `claude-opus-5-5`). A model with no such counterpart, including the multi-agent **Orchestrator** entries, is not offered.

Antigravity models are **text-only** in Lumen Study: the CLI's headless input accepts text blocks, so they cannot fill the Vision slot, and an image already in a conversation is replayed to them as the placeholder `[image]`.

## What goes through the CLI

Lumen Study keeps control of its agent loop, tools, questions, saved history, and jobs. For each request it starts one `agy` process, without a shell, in an empty temporary folder that holds two files the CLI discovers on its own:

- `.agents/agents/lumen-study.md`, a custom agent whose body is Lumen Study's system prompt and whose empty `tools` list removes the CLI's own tools (file access, shell, browser, web search, sub-agents);
- `.agents/mcp_config.json`, which points at a token-protected loopback MCP bridge exposing Lumen Study's declared tools.

The process is started with `--agent lumen-study`, the chosen `--model`, `--disable-slash-commands`, and session-only `--settings` that pre-approve the bridge's tools and nothing else. `--dangerously-skip-permissions` is never used. The launcher removes credentials injected only by Lumen Study's key store; the CLI's own environment and sign-in are left alone.

Streamed tool intent is not enough to run a tool. The CLI announces a tool step (name and parameters) and then sends the MCP request, which carries a progress token ending in that step's number. Lumen Study runs the tool only when an authenticated request and its announced step agree on step, name, and arguments. A request without such a token, a mismatch, a tool step that ends without reaching the bridge, or any call to a tool of the CLI's own fails the turn. (The CLI keeps one internal tool, `manage_task`, for its own task notes; it has no effect outside the CLI and is ignored.)

These are integration boundaries, **not an OS sandbox or a provider-policy certification**.

### What Lumen Study cannot control

- **The CLI's base instructions stay.** The custom agent replaces the CLI's default persona and tools, but each request still carries roughly 14,000 tokens of the CLI's own instructions. The CLI may also load your global rules (`~/.gemini/GEMINI.md`); no switch to turn that off was found.
- **Tools run one at a time.** Even when a reply calls several tools, the CLI sends them one after another. Questions asked in one reply therefore reach the learner one at a time rather than as a set.
- **No thinking text.** The CLI streams the answer and token counts, not the model's reasoning.
- **Saved conversations.** The CLI writes every headless conversation to `~/.gemini/antigravity-cli`. Lumen Study deletes its own (`agy conversations clean --yes <id>`) when the process ends; a crash or forced termination can leave one behind, which `agy conversations clean` removes.

## Questions, reuse, and cancellation

The saved Lumen Study transcript, not a CLI conversation, is authoritative. While a tool waits for its result, including a question waiting for the learner, the process stays alive and continues when the result arrives, for the same session and unchanged model, prompt, tools, history, and environment. Held processes expire after **10 minutes** idle; the bridge sets no timeout of its own on the CLI side. Notes the app writes only for the model (a todo reminder, side-chat entries) that follow the results reach the waiting process inside the last result, as with Claude Code; anything else after the results, such as a learner message, starts a fresh process. Loading a mode in an auto session does not: an auto session declares every mode's tools from its start, so a load changes nothing the process was started with.

When no process can be continued (idle expiry, an app restart, a changed configuration), the next request starts a fresh one and replays the conversation as labelled user/assistant/tool text. Before a replay Lumen Study adds one sentence telling the model that the tool calls shown were already made and must not be repeated; without it these models repeat calls whose results are in front of them, including questions the learner has answered. Side chats and other requests without a session are always replayed.

Abort terminates the process. Normal exit, failure, abort, and idle expiry close the bridge and remove the temporary folder.

## Usage and troubleshooting

Tokens come from the CLI's per-step usage (input, output, cache reads). Cost is an estimate at the API rates of the model the id extends (`gemini-4-neon-high` → Google `gemini-4-neon`, `claude-opus-5-5-…` → Anthropic `claude-opus-5-5`), cache reads at the cache-read rate; the plan's quota is what is actually charged. Settings shows the quota `agy usage` reports: a weekly and a five-hour limit for each model group.

| Symptom | Check |
| --- | --- |
| Not found | Install the CLI, then **Check again**. Compare with `agy --version` in a terminal under the server's OS user. |
| Update required, or version could not be checked | Run `agy update`, then **Check again**. |
| Sign-in could not be confirmed | `agy usage` did not answer. Run `agy` in a terminal to sign in, then **Check again**. |
| No Antigravity models in the picker | Enable the opt-in and confirm the account line shows models; **Check again** re-reads `agy models`. |
| A saved model became unavailable | The account no longer lists it. Pick another model. |
| Requests fail right away | Check quota in Settings or with `agy usage`; the CLI's own error is shown. |
| MCP compatibility error | A newer CLI changed how it announces or sends tool calls. Do not bypass the check; update Lumen Study. |
| A question appears again after a long wait | The held process expired and the replayed model repeated the call. Answer again; report it if it recurs. |

## Maintainer entry points

[`src/agent/antigravity/`](../src/agent/antigravity/) contains discovery ([`binary.ts`](../src/agent/antigravity/binary.ts)), the version gate, the model list ([`catalog.ts`](../src/agent/antigravity/catalog.ts)), plan usage, and the stream adapter ([`stream.ts`](../src/agent/antigravity/stream.ts)). The adapter shares Claude Code's MCP bridge, live-process registry, and replay text. The provider is registered in [`models.ts`](../src/agent/models.ts); the opt-in and status endpoint are in [`server/antigravity-config.ts`](../src/server/antigravity-config.ts) and [`server/antigravity.ts`](../src/server/antigravity.ts) (`/api/antigravity`).

`tests/antigravity-stream.test.ts` drives the adapter with a synthetic CLI process that makes real MCP requests; `tests/antigravity-cli.test.ts` covers the supporting reads. They cover adapter contracts, not live account eligibility, quota, or lesson quality.

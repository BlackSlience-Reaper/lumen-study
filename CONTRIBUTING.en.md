# Contributing to Lumen Study

Bug reports, focused fixes, documentation, reviews and testing are welcome. Lumen Study is a maintainer-led project with a deliberate core learning experience.

[中文版](CONTRIBUTING.md)

## Project direction

Discuss meaningful changes to the project's vision, teaching methodology, agent behaviour, core architecture or major workflows with the maintainer in an issue **before implementation**. New features, integrations and storage-format changes also need discussion first.

A fix restores intended behaviour; changing what the intended behaviour should be is a design proposal. If that behaviour is unclear, discuss it first. A fix that requires major architectural or storage changes still needs agreement on the approach.

Plugins are the intended home for optional capabilities that do not belong in core. The plugin infrastructure is still under development, so discuss the use case rather than assuming a stable extension point exists.

## Before starting

Search [Issues](https://github.com/BlackSlience-Reaper/lumen-study/issues) and [Pull requests](https://github.com/BlackSlience-Reaper/lumen-study/pulls) for related work. If someone is already working on a problem, coordinate in its issue before starting a parallel implementation.

- **Bugs:** use the "Bug report" template.
- **Feature ideas and design proposals:** use the "Feature request" template. Explain the problem, the behaviour you want and the alternatives you considered. An issue opens a discussion; it is not a commitment to build it.
- **Usage questions:** use the "Question" template.
- **Security vulnerabilities:** do not report them publicly. Follow [SECURITY.md](SECURITY.md).

## Development environment

You need **Node 26** (the version CI and release builds use) and npm. Windows, macOS and Linux all work for development.

```bash
git clone https://github.com/BlackSlience-Reaper/lumen-study.git
cd lumen-study
npm ci
npm run plugins:setup   # generate local SDKs and install locked source-plugin dependencies
npm run dev             # http://localhost:3000
npm run desktop:dev     # Next dev server + Electron window
```

No key is needed to open the UI; configure connections and models in Settings before model-driven use. Work against a disposable data directory rather than your real learning data, as described under [safe local work](docs/development.md#safe-local-work).

Run the checks before you push:

```bash
npm run typecheck   # tsc --noEmit, plugin sources included
npm test            # full suite: node:test through tsx, on fixtures and fake providers
npm run lint        # ESLint, including import restrictions
```

To run only some test files:

```bash
npm test -- tests/question-set-check.test.ts tests/batch-tool.test.tsx
```

The suite needs no paid models or real sign-in. CI runs these three checks on Ubuntu and builds and smoke-tests the standalone server on Windows, macOS and Linux; a pull request needs CI to pass.

More: the [development guide](docs/development.md) (configuration, debugging, safe local work), the [architecture reference](docs/architecture.md) (runtime boundaries and the code map), and [desktop builds and releases](docs/desktop-release.md).

### Contributing with AI coding tools

[AGENTS.md](AGENTS.md) in the repository root holds the rules for coding agents: this version of Next.js has breaking changes, so read the relevant guide under `node_modules/next/dist/docs/` before writing framework-facing code; and design decisions belong to a human, so ask instead of guessing.

We judge contributions by their results, not the tools used to produce them. AI-assisted and manually written contributions follow the same standards, and disclosure of AI assistance is not required. You are responsible for the accuracy of the description, implementation, tests and documentation.

## Pull requests

**Keep each PR focused on one coherent problem.** Include the tests and documentation that change needs, and leave unrelated fixes, refactors, dependency updates and formatting changes for separate PRs. Follow the existing architecture and conventions.

Branch from `main` and open the PR against `main`. Commit messages use a `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` prefix and may be written in Chinese or English, with code identifiers left in English.

Fill in the PR template:

- The problem, with a link to the issue if one exists.
- What changed and why it addresses the problem.
- How you verified it, including important limitations and anything untested, for example whether you used a real provider or mocked responses.

Use clear, precise, concise language. Avoid unnecessary jargon, boilerplate and unsupported claims, and distinguish what you observed from what you suspect.

## Bug reports

Include the app version and relevant environment, what you did, what you expected and what happened. Add the provider and model when relevant, and a minimal example, screenshot or redacted error if possible. Say whether the problem repeats and any workaround you found. You do not need to know the root cause.

Do not publish credentials, tokens, private learning records or private course materials, and do not use them as test fixtures. Prefer synthetic or shareable examples.

## Labels

| Group | Labels | Meaning |
| --- | --- | --- |
| Type | `bug`, `enhancement`, `documentation`, `question` | Added by the issue templates |
| Area | `area: agent`, `area: ui`, `area: desktop`, `area: providers`, `area: graph`, `area: plugins`, `area: build` | The part of the project involved |
| Platform | `os: windows`, `os: macos`, `os: linux` | Appears only on that system |
| Status | `needs triage`, `needs repro`, `needs design`, `blocked` | Where the maintainer is with it |
| Other | `good first issue`, `help wanted`, `accessibility`, `security`, `dependencies`, `duplicate`, `invalid`, `wontfix` | |

## Review and credit

The maintainer decides project direction and what is accepted. Review may lead to revisions, narrower scope, further discussion, or a decision not to proceed. Passing tests does not, by itself, establish that a proposed behaviour belongs in the product.

Where suitable, we build on contributors' implementations and work through revisions with their authors. We may integrate a contribution with finishing changes while preserving authorship and appropriate credit; adopting part of a PR is not acceptance of the whole proposal.

A PR does not guarantee acceptance or inclusion in a particular release.

Lumen Study is licensed under [AGPL-3.0](LICENSE), and your contributions are released under the same license.

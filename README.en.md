<p align="center">
  <img src="build/icon.png" alt="Lumen Study" width="120">
</p>

<h1 align="center">Lumen Study</h1>

<p align="center">
  <strong>Find out what you already understand, then learn step by step from there.</strong>
</p>

<p align="center">
  <a href="https://github.com/Harukili0321/lumen-study/releases">Download</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#knowledge-graph">Knowledge graph</a> ·
  <a href="#exam-prep">Exam prep</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/Harukili0321/lumen-study/issues">Issues</a> ·
  <a href="README.md">中文</a>
</p>

Lumen Study is a desktop AI tutor for learning hard things. Tell it what you want to understand, and it diagnoses where your current understanding ends before teaching forward one reasoning step at a time—adapting to your answers and written thinking instead of handing you a static explanation.

Teaching builds understanding, practice makes it usable, and a persistent knowledge graph carries what you learn into every future session. As exams approach, a mistakes book, mastery-coloured graph, and timed mock quizzes highlight exactly what still needs work. Bring your own API keys, subscriptions, or local CLIs; your data stays on your machine.

![Lumen Study teaching session: a prediction question on eigenvectors, with confidence and written thinking before submitting](docs/assets/teaching-session.png)

<sub>Screenshots show the Chinese interface; Lumen Study supports both Chinese and English out of the box.</sub>

## How it works

1. **Measure** — Before teaching, the agent probes the prerequisites for the topic using your answers, confidence, and written reasoning to find the right starting point.
2. **Plan** — It maps a visible dependency path from your starting point to your goal, adapting the plan whenever your understanding turns out different from expected.
3. **Teach** — Every step builds on what you already grasp: predict first, read the explanation, then check understanding. Confusions are repaired on the spot until the conclusion feels obvious, not merely familiar.
4. **Practice** — Dedicated practice sessions serve varied problems without telling you which idea to apply, adjusting questions and hints to your reasoning.

### Built for active thinking

- **Think out loud**: Pick an answer, set the confidence slider, and write your reasoning or doubts in your own words (by typing or voice dictation). The agent reads how you think and automatically flags high-confidence mistakes.
- **Bring your own files**: Attach PDFs, photos, or other local files via the paperclip or drag-and-drop. The agent reads them directly from disk, and can even crop figures straight out of your PDF slides to annotate with arrows and labels.
- **Uninterrupted visual workspace**: Background research, diagrams, annotated images, and interactive demos open in floating windows so the lesson stays in view. A session index jumps straight to plan steps, mistakes, and side questions.

## Knowledge graph

What you learn accumulates as propositions and reasoning chains—concrete claims linked to the premises behind them and back to the original sessions. You can also import personal notes, Word documents, PowerPoint slides, and scanned PDFs (processed via vision models).

Future teaching sessions read the graph instead of starting from scratch, and practice sessions pull directly from it. Nodes are coloured automatically by mastery, can be filtered by status, and open straight into practice, questions, or flashcards:

| Mastery status | Based on |
| --- | --- |
| **Needs attention** | Latest answer was wrong or "I don't know" |
| **Shaky** | Open mistake, or answered right only after hints |
| **Not practiced** | Added to the graph, not yet tested |
| **Getting there** | Answered right, still consolidating |
| **Mastered** | Last two answers correct |

![Lumen Study knowledge graph coloured by mastery, with the exam overview at the top right](docs/assets/knowledge-graph.png)

## Exam prep

Set an exam date and goal on any project to surface an **exam overview** right on the home graph: days remaining, open mistakes and blind spots, weak nodes, and where you left off—each one click away.

### Mistakes book & blind spots

Every project keeps its own mistakes book, automatically collecting questions you missed, skipped with "I don't know", or solved only after hints. **High-confidence mistakes** are tagged as blind spots and pinned to the top so you fix the misconceptions most likely to cost marks first. From any item, jump back to its session, practise a variant, generate flashcards, or mark it conquered.

![Lumen Study mistakes book with blind spots pinned to the top](docs/assets/mistakes.png)

### Timed mock quizzes

Launch a mock quiz from any session with 5–10 questions and an optional countdown timer. Work straight through like a real exam—flag uncertain questions along the way and get everything graded together when you hand in. The result card breaks down your score, time spent, confident mistakes, flagged items, and weak ideas, with one-click practice on what you missed.

![Lumen Study mock quiz result: 4 of 5 right in 12:38, with the confident mistake and the flagged question called out](docs/assets/mock-quiz.png)

### Exam cram & targeted flashcards

- **Exam cram**: Switch session pace between **Deep** and **Exam cram** anytime. Cram mode jumps straight to the exam framework—key concepts, core formulas, question patterns, and common traps—then drills you with high-frequency problems.
- **Pre-exam flashcard review**: The flashcards plugin pulls shaky, recently missed, and soon-to-fade cards before your exam date into a focused review run, either as pure practice or counted toward your schedule.

## Features at a glance

### Learning & organization

- **Ask mode**: Send text, images, or a PDF for quick questions whenever you don't need a full lesson.
- **Question sets**: Answer a group of questions together, get hints along the way, and collapse graded results into a single expandable card.
- **Projects**: Organize sessions into projects, each with its own knowledge graph, mistakes book, and exam date; move and archive sessions freely.
- **Personal memory**: Keeps track of your background and goals—inspect it under `Settings → Memory` or update it with a plain instruction.

### Models & plugins

- **Flexible model connections**: Provider API keys, ChatGPT / GitHub Copilot / Grok subscription sign-in, local [Claude Code](docs/claude-code.md) and [Antigravity](docs/antigravity.md) CLIs, one-click key import from OpenCode, or any [OpenAI-compatible endpoint](docs/custom-providers.md) (including local models). The model picker groups models by vendor.
- **Built-in plugins**: Flashcards (FSRS-6 scheduling from your graph and mistakes), coding questions (tested with your local toolchain), drawing pad (work directly over reference figures), and rich code blocks (SMILES structures, ABC notation, TikZ diagrams)—enable what you need in Settings.
- **Usage & cost meters**: Expandable subscription usage bars and API session cost estimates (caching included).

### Desktop experience

- **Bilingual UI**: Full Chinese and English interface following your system language, with instant switching.
- **Native notifications & updates**: Background completions flash the taskbar and send a system notification, with in-app updates built in.

## Download & get started

**[Download the latest release from GitHub Releases](https://github.com/Harukili0321/lumen-study/releases)**

- **Windows (x64)**: Run the installer and pick your install folder (if Windows SmartScreen prompts on first launch, choose *More info → Run anyway*).
- **macOS / Linux**: [Build from source](docs/desktop-release.md).

After installing, select your models and type what you want to understand to begin. Dictation and web search use their own service keys (configure Tavily, Brave, Exa, Firecrawl, or Ollama under `Settings → Providers → Search`).

See [Getting started](docs/getting-started.md) for model setup, files, and imports, and [Context, caching, and costs](docs/compaction-accounting.md) for session accounting details.

## Local-first & BYOK

- **Bring your own keys, zero markup**: Use your own API keys, subscriptions, local CLIs, or local models—Lumen Study is free with no subscription fees.
- **Local storage**: Chats, knowledge graphs, mistakes books, and keys live on your machine; learning records are plain files you can open anytime.
- **Open & inspectable**: System prompts are visible and editable, and the entire app is open source under AGPL-3.0.
- **No account required**: Every local feature works out of the box; Lumen Hub sign-in is optional (currently in closed beta).

## Development

Requires Node 26:

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # full test suite using fixtures, no API keys needed
```

Documentation:

- [Documentation index](docs/README.md) — all user and developer guides
- [Development](docs/development.md) — setup, configuration, and checks
- [Architecture](docs/architecture.md) — runtime flows and code boundaries
- [Desktop builds and releases](docs/desktop-release.md) — packaging and release flow
- [Keyboard shortcuts](docs/keyboard.md) · [Themes and interface style](docs/themes.md)
- **Plugins**: Start with the [authoring guide](docs/plugin-authoring.md), check runnable templates in [`examples/plugins/`](examples/plugins/), and browse built-in plugin sources in [`plugins/`](plugins/)

## Contributing & feedback

- Bugs, feature ideas, and questions: [GitHub Issues](https://github.com/Harukili0321/lumen-study/issues)
- Contributing code or docs: read the [contributing guide](CONTRIBUTING.en.md)
- Security reports: see [SECURITY.md](SECURITY.md)

## License

Lumen Study is open source under the [GNU AGPL-3.0](LICENSE) license.

It is a modified version of [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist under the same license, maintained with ongoing modifications since December 2026 (see git history).

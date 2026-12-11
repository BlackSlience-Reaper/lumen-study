<p align="center">
  <img src="build/icon.png" alt="Lumen Study" width="120">
</p>

<h1 align="center">Lumen Study</h1>

<p align="center"><strong>An agent harness for learning: it finds out what you already understand, then teaches from there to your goal, one step at a time.</strong></p>

<p align="center">
  <a href="https://github.com/Harukili0321/lumen-study/releases">Download</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#exam-prep-most-useful-as-the-exam-gets-close">Exam prep</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/Harukili0321/lumen-study/issues">Issues</a> ·
  <a href="README.md">中文</a>
</p>

Lumen Study is a desktop app. You tell it what you want to understand, and AI agents plan and teach a lesson from your current understanding to that goal, one reasoning step at a time. Instead of just handing you an explanation, it uses your answers and the thinking you write down to decide what you need next.

Teaching builds understanding. Practice makes it usable. A persistent knowledge graph carries it into every later session. When an exam is coming, a mistakes book, a mastery-coloured graph and timed mock quizzes show what you have not nailed down yet. Models run on your own keys, subscriptions or local command-line tools, and your data stays on your machine.

![Lumen Study teaching session: a prediction question on eigenvectors, with confidence and written thinking before submitting](docs/assets/teaching-session.png)

<sub>The screenshots show the Chinese interface. Their lessons, answers and mistakes are demo data.</sub>

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence and thinking show it where to start.
2. **Plan.** It works out a dependency map from that starting point to your goal. You can see the plan, and it changes when your understanding turns out different from what was expected.
3. **Teach.** Each step builds on something you already understand. You predict, read an explanation, then check that you really have it. Confusions are repaired before anything is built on them. The aim is for the goal to feel obviously true, not merely familiar.
4. **Practice.** Separate practice sessions pose varied problems that need the right knowledge to come to mind without being named first. Problems and hints adapt to your reasoning.

**Think out loud.** When you answer, pick an option, set the confidence slider, then write your reasoning, doubts and reactions in your own words. That is how the agent sees how you think, not just whether an answer was right; a wrong answer given with high confidence is singled out. You can type or dictate.

**Bring your files.** In the desktop app, attach PDFs, photos or any other file with the paperclip, or drag them in. The file stays where it is: the message carries its path, and the agent reads it from there.

The agent can also research in the background, draw visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures cropped straight out of your PDFs), and build interactive demonstrations. Figures, demos and images open in floating windows, so the lesson stays in view, and the session index jumps straight to plan steps, mistakes and side questions.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the sessions it came from. You can also import your own notes, Word documents and PowerPoint slides; scanned PDFs are read by an image model once you confirm.

Later teaching sessions read the graph instead of starting from scratch, and practice sessions draw their material from it.

The graph is coloured by mastery: **Needs attention** (your latest answer was wrong or "I don't know"), **Shaky** (a mistake not yet conquered, or right only after hints), **Not practiced**, **Getting there** and **Mastered** (the last two answers were right). The colours come only from your real answers. You can filter by status, and an idea's card lets you practise it, ask about it or make flashcards from it.

![Lumen Study knowledge graph coloured by mastery, with the exam overview at the top right](docs/assets/knowledge-graph.png)

## Exam prep: most useful as the exam gets close

Give a project an exam date and a goal, and the home graph shows an exam overview: days left, mistakes still open (and how many are blind spots), weak spots on the graph, and where you left off, each one a click away.

**Mistakes book.** Each project has one. Questions you got wrong, answered "I don't know", or got right only after hints land there automatically. A wrong answer given with high confidence is a **blind spot** and is pinned to the top: mistakes you thought you would not make are the ones to fix first. From each question you can jump back to its session, practise a variant, make flashcards, and mark it conquered.

![Lumen Study mistakes book with blind spots pinned to the top](docs/assets/mistakes.png)

**Timed mock quiz.** Start a mock quiz from a session, choose 5–10 questions and a time limit (or none), and work through them like an exam: nothing is marked along the way, you can flag questions you are unsure of, and everything is marked when you hand in. The result card shows your score, time used, confident mistakes, flagged questions and weak ideas, and starts practice on the mistakes in one click.

![Lumen Study mock quiz result: 4 of 5 right in 12:38, with the confident mistake and the flagged question called out](docs/assets/mock-quiz.png)

**Exam cram.** A session's pace switches between Deep and Exam cram. In cram mode the teacher probes briefly at most, then gives the exam frame (key points, formulas, question types and traps) and checks you with exam-style questions.

**Cram before the exam.** The flashcards plugin picks the cards that are shaky, recently missed or due to fade before the exam date and runs them together. You can review them as practice only, or let them count toward your schedule.

## What Lumen Study offers

- **Ask mode.** When you do not want a full lesson, send text, images or a PDF and just ask.
- **Question sets.** Answer a group of questions together; they are checked when you submit and fold into one expandable card. Hints are available while you answer.
- **Projects.** Sessions are grouped into projects, each with its own knowledge graph, mistakes book and exam date. Sessions can be moved between projects and archived.
- **Personal memory.** The agent remembers your background and goals. Settings → Memory shows what it holds and lets you change it with a plain instruction.
- **Many ways to connect models.** Provider API keys, ChatGPT / GitHub Copilot / Grok subscription sign-in, a locally installed [Claude Code](docs/claude-code.md) or [Antigravity](docs/antigravity.md) CLI, one-click key import from OpenCode, or any [OpenAI-compatible endpoint](docs/custom-providers.md), including a local model. The model picker groups models by vendor.
- **Built-in plugins.** Flashcards (FSRS-6 scheduling, made from the graph and your mistakes), coding questions (tests run with the toolchain on your machine), a drawing pad (work over a question's reference figure), and rich code blocks (SMILES, ABC and TikZ drawn as structures, scores and technical diagrams). They are off by default; turn them on in Settings.
- **Visible usage and cost.** Subscription usage meters, and a session cost estimate at API prices, cache included. Hidden by default; show them when you want them.
- **Chinese and English interface.** The whole interface is available in both, follows the system language by default, and switches instantly.
- **Desktop behaviour.** When the app is in the background, a finished turn flashes the taskbar button and sends a system notification. Updates install from inside the app.

## Download and get started

**[Download from GitHub Releases](https://github.com/Harukili0321/lumen-study/releases)**

- **Windows (x64):** run the installer; you can choose the install folder. The installer is not code-signed yet, so Windows may show an "unknown publisher" or SmartScreen warning.
- **macOS / Linux:** no installers are published at the moment. You can [build from source](docs/desktop-release.md).

After installing, choose your models, then start a session by saying what you want to understand. Dictation and web search use their own service keys; web search takes a Tavily, Brave, Exa, Firecrawl or Ollama key under Settings → Providers → Search.

See [Getting started](docs/getting-started.md) for model setup, dictation, files and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for the session meters.

## Your keys, your data

- **Your keys and models.** Lumen Study has no subscription and adds no markup. What you pay depends on your provider, CLI configuration, subscription or local setup. Costs shown in the app are estimates at known API prices.
- **Local storage.** Chats, the graph, settings and API keys live on your machine. Learning records are plain files you can open.
- **External services.** Models run through the providers you configure, and requests carry the context the task needs. Web search and dictation also contact external services. Local storage does not mean offline processing.
- **Inspectable behaviour.** System prompts are visible and editable. The app is open source under AGPL-3.0.
- **Lumen Hub (optional).** The desktop app can sign in to a Lumen Hub account, currently in closed beta. Every local feature works without signing in.

## Development

Node 26 is required.

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # full suite on fixtures and fake providers; no keys needed
```

- [Documentation index](docs/README.md): all guides.
- [Development](docs/development.md): setup, configuration and checks.
- [Architecture](docs/architecture.md): the runtime and code boundaries.
- [Desktop builds and releases](docs/desktop-release.md).
- [Keyboard shortcuts](docs/keyboard.md) and [themes and interface style](docs/themes.md).
- Plugins: start with the [authoring guide](docs/plugin-authoring.md). [`examples/plugins/`](examples/plugins/) has small runnable templates, and [`plugins/`](plugins/) holds the source of the built-in feature plugins.

## Contributing and feedback

- Bugs, feature ideas and questions: [GitHub Issues](https://github.com/Harukili0321/lumen-study/issues).
- Before contributing code or docs, read the [contributing guide](CONTRIBUTING.en.md).
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License and origin

Lumen Study is released under the [GNU AGPL-3.0](LICENSE).

Lumen Study is a modified version of LearnHarness by Amos Blomqvist (`amosblomqvist/learnharness`), under the same license. Changes made since December 2026 are recorded in this repository's git history, and the complete source of every Lumen Study release is this repository at that release's tag.

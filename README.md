<p align="center">
  <img src="build/icon.png" alt="Lumen Study" width="120">
</p>

<h1 align="center">Lumen Study</h1>

<p align="center"><strong>一个用来学习的智能体框架：先摸清你已经懂什么，再一步一步教到你想懂的地方。</strong></p>

<p align="center">
  <a href="https://github.com/BlackSlience-Reaper/lumen-study/releases">下载</a> ·
  <a href="#它是怎么工作的">工作方式</a> ·
  <a href="docs/README.md">文档</a> ·
  <a href="https://github.com/BlackSlience-Reaper/lumen-study/issues">反馈问题</a> ·
  <a href="README.en.md">English</a>
</p>

Lumen Study 是一个桌面应用。你告诉它想弄懂什么，它用 AI 智能体规划并讲授一节课：从你现在的理解出发，一步推理一步推理地走到目标。它不只是给一段解释，而是根据你的回答和你写下的思考，判断你下一步需要什么。

教学让你理解，练习让理解变得可用，一张持久的知识图谱把学过的东西带到以后的每一次学习里。模型用你自己的密钥、订阅或本机命令行工具，数据存在你自己的电脑上。

![Lumen Study 教学会话](docs/assets/teaching-session.png)

## 它是怎么工作的

1. **测量。** 开讲之前，智能体先找出这节课依赖的每一块知识里，你的理解到哪里为止。你的答案、把握程度和思考过程告诉它该从哪里讲起。
2. **规划。** 它从这个起点到你的目标排出一张依赖图。你能看到这份计划；讲的过程中发现你的理解和预想不同，计划会跟着调整。
3. **教学。** 每一步都建立在你已经懂的东西上。你先预测，再看解释，然后检验自己是否真的懂了。有困惑先修好，再往上搭。目标是让结论变得显然，而不只是眼熟。
4. **练习。** 独立的练习会话给出各种变式题，要求你在没人提示该用哪条知识的情况下自己想起来。题目和提示会根据你的推理调整。

**把思考写出来。** 回答问题时可以在思考栏里用自己的话写下推理、拿不准的地方和当下的反应。智能体靠这些看到你是怎么想的，而不只是答对还是答错。可以打字，也可以语音听写。

**带上你的文件。** 在桌面端用回形针按钮或直接拖拽，附上 PDF、照片或其他文件。文件留在原处，消息里只带路径，智能体从那里读取。

智能体还可以在后台查资料、画示意图、把你自己的图片放进课里并加上箭头和标注（包括直接从 PDF 讲义里裁出的图），以及搭建可交互的演示。

## 会积累下来的知识

学过的内容以命题和推理链的形式沉淀下来：一条条具体的论断，以及推出它们的前提。图谱展示这个结构，并能链接回当初的会话。也可以导入自己的笔记。

之后的教学会话可以直接读图谱，不必从零开始；练习会话可以从图谱里取材。图谱保存的是想法和它们之间的联系，不是对你能力的打分。

![Lumen Study 知识图谱](docs/assets/knowledge-graph.png)

## Lumen Study 的特点

- **提问模式。** 不想上完整的一节课时，直接发文字、图片或 PDF 提问。
- **题组。** 一组题一起作答，提交后统一判题，答完合并成一张可展开的卡片；作答时可以要提示。
- **项目。** 会话按项目归类，每个项目有自己的知识图谱；会话可以在项目间移动、归档。
- **个人记忆。** 智能体记住你的背景和目标，在 设置 → 记忆 里可以查看，也可以直接用一句话让它修改。
- **多种模型接入。** 各家 API 密钥、ChatGPT / GitHub Copilot / Grok 订阅登录、本机的 [Claude Code](docs/claude-code.md) 和 [Antigravity](docs/antigravity.md) 命令行、从 OpenCode 一键导入密钥，或任意 [OpenAI 兼容端点](docs/custom-providers.md)（包括本地模型）。模型选择器按厂商分组。
- **用量和费用看得见。** 订阅用量条、按 API 价格（含缓存）估算的会话费用。
- **中文界面。** 设置等界面支持中文和英文，默认跟随系统；其余界面的中文化还在进行中。
- **桌面体验。** 应用在后台时，一轮回答结束会闪烁任务栏并发系统通知；应用内更新。

## 下载和上手

**[从 GitHub Releases 下载](https://github.com/BlackSlience-Reaper/lumen-study/releases)**

- **Windows（x64）：** 运行安装程序，可以选择安装位置。安装包目前没有代码签名，Windows 可能会提示「未知发布者」或弹出 SmartScreen 警告。
- **macOS / Linux：** 目前不提供安装包，可以[从源码构建](docs/desktop-release.md)。

装好后先选模型，再用一句话说出想弄懂的东西，开始一个会话。语音听写和联网搜索使用各自独立的服务密钥；联网搜索可以在 设置 → 提供方 → 搜索 里配置 Tavily、Brave、Exa、Firecrawl 或 Ollama 的密钥。

模型配置、听写、文件和笔记导入见[上手指南](docs/getting-started.md)；上下文、缓存和费用见[上下文、缓存与费用](docs/compaction-accounting.md)。文档目前是英文。

## 你的密钥，你的数据

- **用你自己的密钥和模型。** Lumen Study 不收订阅费，也不加价。费用取决于你的模型提供方、命令行配置、订阅或本地环境。界面上的费用是按已知 API 价格做的估算。
- **本地存储。** 会话、图谱、设置和密钥都在你的电脑上。学习记录是可以直接打开看的普通文件。
- **外部服务。** 模型通过你配置的提供方运行，请求里会带上完成任务所需的上下文；联网搜索和听写也会访问外部服务。本地存储不等于离线处理。
- **行为可检查。** 系统提示词可以查看和修改。应用以 AGPL-3.0 许可证开源。
- **Lumen Hub（可选）。** 桌面端可以登录 Lumen Hub 账号，目前在内测；不登录也能使用全部本地功能。

## 开发

需要 Node 26。

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # 全量测试，使用 fixture 和假的模型提供方，不需要任何密钥
```

- [文档索引](docs/README.md)：全部指南。
- [开发指南](docs/development.md)：环境、配置和检查命令。
- [架构](docs/architecture.md)：运行时结构和代码边界。
- [桌面构建与发布](docs/desktop-release.md)。
- [键盘快捷键](docs/keyboard.md)、[主题与界面风格](docs/themes.md)。
- 插件：从[编写指南](docs/plugin-authoring.md)开始，[`examples/plugins/`](examples/plugins/) 里有可运行的小模板，[`plugins/`](plugins/) 是内置功能插件的源码。

## 参与和反馈

- Bug、功能建议和使用问题：[GitHub Issues](https://github.com/BlackSlience-Reaper/lumen-study/issues)。
- 想贡献代码或文档，先读[贡献指南](CONTRIBUTING.md)。
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要发在公开 issue 里。

## 许可证与来源

Lumen Study 以 [GNU AGPL-3.0](LICENSE) 许可证发布。

Lumen Study 是 LearnHarness（作者 Amos Blomqvist，`amosblomqvist/learnharness`）的修改版，沿用同一许可证。自 2026 年 12 月起的改动记录在本仓库的 git 历史里；每个 Lumen Study 发行版的完整源码就是本仓库对应 tag 处的内容。

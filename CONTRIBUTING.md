# 参与贡献 Lumen Study

欢迎提交 bug 报告、针对性的修复、文档、评审和测试。Lumen Study 由维护者主导，核心学习体验是有意设计的。

[English version](CONTRIBUTING.en.md)

## 项目方向

对项目愿景、教学方法、智能体行为、核心架构或主要流程的实质性改动，请在**动手实现之前**先开 issue 和维护者讨论。新功能、新的集成和存储格式改动同样需要先讨论。

修复是恢复原本设计的行为；改变「原本设计的行为应该是什么」属于设计提案。如果原本的设计意图不清楚，先讨论。需要大幅改动架构或存储的修复，也要先就方案达成一致。

不属于核心的可选能力应当做成插件。插件基础设施还在开发中，请先讨论使用场景，不要假设已有稳定的扩展点。

## 开始之前

先在 [Issues](https://github.com/BlackSlience-Reaper/lumen-study/issues) 和 [Pull requests](https://github.com/BlackSlience-Reaper/lumen-study/pulls) 里搜一下有没有相关的工作。已经有人在做的问题，请先在对应 issue 里沟通，避免重复实现。

- **Bug：** 用「Bug 报告」模板。
- **功能想法和设计提案：** 用「功能建议」模板，说明要解决的问题、期望的行为和考虑过的其他方案。开 issue 是开启讨论，不代表一定会实现。
- **使用问题：** 用「使用问题」模板。
- **安全漏洞：** 不要公开提交，按 [SECURITY.md](SECURITY.md) 私下报告。

## 开发环境

需要 **Node 26**（CI 和发布构建用的版本）和 npm。Windows、macOS、Linux 都可以开发。

```bash
git clone https://github.com/BlackSlience-Reaper/lumen-study.git
cd lumen-study
npm ci
npm run plugins:setup   # 生成本地 SDK，安装各源码插件锁定的依赖
npm run dev             # http://localhost:3000
npm run desktop:dev     # Next 开发服务器 + Electron 窗口
```

打开界面不需要任何密钥；要让模型真正工作，在设置里配置连接和模型。开发时建议用一次性的数据目录，不要对着自己的真实学习数据调试，做法见[开发指南](docs/development.md#safe-local-work)。

提交前在本地跑检查：

```bash
npm run typecheck   # tsc --noEmit，包含插件源码
npm test            # 全量测试：node:test + tsx，使用 fixture 和假的模型提供方
npm run lint        # ESLint，包含导入边界限制
```

只跑部分测试文件：

```bash
npm test -- tests/question-set-check.test.ts tests/batch-tool.test.tsx
```

测试不需要付费模型或真实登录。CI 在 Ubuntu 上运行这三项检查，并在 Windows、macOS、Linux 上构建并冒烟测试独立服务端；PR 需要 CI 通过。

更多内容：[开发指南](docs/development.md)（配置、调试、安全的本地工作方式）、[架构](docs/architecture.md)（运行时边界和代码地图）、[桌面构建与发布](docs/desktop-release.md)。

### 用 AI 编程工具贡献

仓库根目录的 [AGENTS.md](AGENTS.md) 是给编程智能体的规则：这个版本的 Next.js 有破坏性变更，写框架相关代码前先读 `node_modules/next/dist/docs/` 里对应的指南；设计决定属于人，拿不准就问，不要猜。

我们按结果评判贡献，不看用什么工具写的。AI 辅助和手写的贡献标准相同，不要求声明是否使用了 AI。描述、实现、测试和文档的准确性由你负责。

## Pull request

**每个 PR 只解决一个连贯的问题。** 带上这个改动需要的测试和文档；无关的修复、重构、依赖升级和格式调整请另开 PR。遵循现有的架构和约定。

从 `main` 拉分支，向 `main` 提 PR。提交信息用 `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` 前缀，中文或英文都可以，代码标识符保持英文。

PR 描述按模板写清楚：

- 要解决的问题，有相关 issue 就链接上。
- 改了什么，为什么这样能解决问题。
- 你是怎么验证的，包括重要的局限和没有测到的部分。例如用的是真实模型提供方还是模拟的响应。

用清楚、准确、简洁的语言。不要堆砌术语和套话，不要写没有依据的结论，把观察到的现象和推测分开。

## Bug 报告

写明应用版本和相关环境、你做了什么、期望发生什么、实际发生了什么。相关时附上模型提供方和模型，以及最小示例、截图或脱敏后的报错。说明问题是否能稳定复现，以及你找到的临时办法。不需要知道根因。

不要公开凭据、令牌、私人学习记录或私人课程资料，也不要拿它们当测试 fixture。请用合成的或可以公开的示例。

## 标签

| 分组 | 标签 | 含义 |
| --- | --- | --- |
| 类型 | `bug`、`enhancement`、`documentation`、`question` | 由 issue 模板自动加上 |
| 范围 | `area: agent`、`area: ui`、`area: desktop`、`area: providers`、`area: graph`、`area: plugins`、`area: build` | 问题所在的部分 |
| 平台 | `os: windows`、`os: macos`、`os: linux` | 只在特定系统上出现 |
| 状态 | `needs triage`、`needs repro`、`needs design`、`blocked` | 维护者处理进度 |
| 其他 | `good first issue`、`help wanted`、`accessibility`、`security`、`dependencies`、`duplicate`、`invalid`、`wontfix` | |

## 评审和署名

项目方向和接受哪些改动由维护者决定。评审可能要求修改、缩小范围、进一步讨论，或者决定不采纳。测试通过本身不能说明某个行为应该进入产品。

合适的时候，我们会在贡献者的实现上继续完善，并和作者一起修改。我们可能在保留作者署名的前提下合入并做收尾修改；采纳 PR 的一部分不代表接受整个提案。

提交 PR 不保证被接受，也不保证进入某个特定版本。

Lumen Study 以 [AGPL-3.0](LICENSE) 许可证发布，你的贡献将以同一许可证发布。

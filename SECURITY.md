# Security policy · 安全策略

Lumen Study stores API keys, sign-in tokens, chats, and learning records on your machine, and its agent reads files and fetches web content on your behalf. If you find a way to abuse any of that, please report it privately so a fix can ship before the details are public.

Lumen Study 把 API 密钥、登录令牌、会话和学习记录存在你的电脑上，它的智能体会替你读取文件、抓取网页内容。如果你发现了可以滥用这些能力的方法，请私下报告，让修复先于细节公开。

## Reporting a vulnerability · 报告漏洞

**Do not open a public issue or pull request for a security problem.**
**不要为安全问题开公开的 issue 或 pull request。**

Report it through GitHub's private vulnerability reporting:
[Security → Report a vulnerability](https://github.com/BlackSlience-Reaper/lumen-study/security/advisories/new).

请通过 GitHub 的私密漏洞报告提交：[Security → Report a vulnerability](https://github.com/BlackSlience-Reaper/lumen-study/security/advisories/new)。

If that page is unavailable, open an issue that only asks the maintainer for a private contact channel. Do not include any details in it.

如果该页面不可用，请开一个只请求私下联系方式的 issue，不要在里面写任何细节。

A useful report includes:

- the Lumen Study version and your OS;
- what an attacker can do and what they need first (a web page the agent reads, a file the learner opens, network access, and so on);
- steps to reproduce, or a proof of concept;
- any fix or mitigation you have in mind.

## Security contact · 安全联系人

- [@BlackSlience-Reaper](https://github.com/BlackSlience-Reaper)

Use the private reporting process above for vulnerability reports. Do not report security details through public mentions.

## What to expect

These are targets, not guarantees:

| Step | Target |
| --- | --- |
| Acknowledge your report | within 7 days |
| Initial assessment (confirmed or not, severity) | within 14 days |
| Fix released and advisory published | within 90 days of the report |

The fix is developed privately in a GitHub security advisory. We will keep you updated, agree on a disclosure date with you, and credit you in the published advisory unless you prefer to stay anonymous. A CVE can be requested through GitHub when one is warranted.

## Supported versions

Only the latest release receives security fixes. The desktop app updates itself, so fixes reach users through a new release. If you run from source, update to the latest `main` or the latest release tag.

## Scope

In scope:

- the desktop app (Electron shell, window, and IPC);
- the local API server, whether started by the desktop app or run from source;
- the agent and its tools, including prompt injection from web pages, PDFs, or other content that leads to reading, changing, or sending your data;
- rendered content such as demos, figures, and markdown;
- the update and release pipeline.

Out of scope:

- attacks that already require running code as your OS user;
- bugs in third-party model or service providers themselves (report those to the provider);
- automated scanner output without a demonstrated impact on Lumen Study.

A vulnerability that also exists in upstream LearnHarness can additionally be reported to that project; reporting it here does not notify them.

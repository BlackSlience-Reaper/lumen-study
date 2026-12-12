/**
 * The last English surfaces in Chinese: figure and image chrome, plugin
 * lines, citations, the teacher's folded work groups, the model menu's
 * hover text and the sessions-moved notice. Components render under a
 * Chinese AppLocaleProvider; the helpers built outside React stay English
 * unless given a language (there is no page here). Static render, no DOM.
 */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import type { ReactNode } from "react";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { MarkdownTable } from "../components/md-blocks.tsx";
import { SubmittedImages } from "../components/submitted-images.tsx";
import { DraftImageStrip } from "../components/draft-images.tsx";
import { draftImage } from "../components/pasted-images.ts";
import { PluginProblemSubmittedContent } from "../components/plugin-problem-submitted.tsx";
import { CitationCommentEditor, CITATION_COMMENT_COPY } from "../components/citation-comment-editor.tsx";
import { createCiteAction } from "../components/citation-actions.ts";
import { ToolRunGroup } from "../components/tool-run-group.tsx";
import { formatElapsed, liveActionText, runSummary, runSummaryText, type RunItem } from "../components/tool-run-groups.ts";
import { batchMoveNotice } from "../components/batch-move.ts";
import { EFFORT_HEADER, effortHeader, effortHints, fastModeHint, modelFamilyHint, modelRouteDetail } from "../components/model-hints.ts";
import type { LhViewPart } from "../src/core/index.ts";

const zh = (node: ReactNode) => renderToStaticMarkup(<AppLocaleProvider initialLanguage="zh">{node}</AppLocaleProvider>);
const en = (node: ReactNode) => renderToStaticMarkup(<AppLocaleProvider initialLanguage="en">{node}</AppLocaleProvider>);
/** The text React writes (its text-node separators are comments, so they drop out). */
const text = (html: string) => parseHTML(`<main>${html}</main>`).document.querySelector("main")!.textContent ?? "";

const PNG = { type: "image" as const, data: "iVBORw0KGgo=", mimeType: "image/png" };

describe("figure and image chrome in Chinese", () => {
	it("a table's corner copy", () => {
		const table = <MarkdownTable><tbody><tr><td>x</td></tr></tbody></MarkdownTable>;
		assert.match(zh(table), /aria-label="复制表格"/);
		assert.match(en(table), /aria-label="Copy table"/);
	});
	it("submitted and pasted images", () => {
		assert.match(zh(<SubmittedImages images={[PNG]} />), /alt="提交的图片"/);
		const strip = zh(<DraftImageStrip images={[draftImage({ ...PNG })]} onRemove={() => {}} />);
		assert.match(strip, /aria-label="待发送的图片"/);
		assert.match(strip, /alt="粘贴的图片 1"/);
		assert.match(strip, /aria-label="移除粘贴的图片 1"/);
		assert.match(en(<SubmittedImages images={[PNG]} />), /alt="Submitted image"/);
	});
});

describe("plugin lines in Chinese", () => {
	it("an unreadable problem submission", () => {
		assert.match(zh(<PluginProblemSubmittedContent data={null} chatId="c" />), />题目无法显示</);
		assert.match(en(<PluginProblemSubmittedContent data={null} chatId="c" />), />Problem unavailable</);
	});
});

describe("citations in Chinese", () => {
	it("the comment editor's default words", () => {
		const html = zh(<CitationCommentEditor initial={undefined} onDraftChange={() => {}} onSave={() => {}} onCancel={() => {}} />);
		assert.match(html, /placeholder="添加评论（可选）…"/);
		assert.match(html, />取消</);
		assert.match(html, />保存</);
		assert.equal(CITATION_COMMENT_COPY.placeholder, "Add an optional comment...");
	});
	it("Cite follows the language it is given, else English without a page", () => {
		const options = { chatId: "c", composer: () => null, openEditor: () => {} };
		const cite = createCiteAction({ ...options, locale: "zh" });
		assert.equal(cite.label, "引用");
		assert.equal(cite.ariaLabel, "把选中的内容引用到输入框");
		assert.equal(createCiteAction(options).label, "Cite");
	});
});

const part = (type: string, extra: Partial<LhViewPart> = {}) => ({ type, state: "output-available", ...extra }) as LhViewPart;
const ITEMS: RunItem[] = [
	{ role: "thinking", part: part("reasoning", { text: "hmm" }) },
	{ role: "tool", part: part("tool-read", { input: { path: "notes.md" } }) },
	{ role: "tool", part: part("tool-grep", { input: { pattern: "ripple" } }) },
	{ role: "question", part: part("tool-quiz", { output: { kind: "quiz", correct: true } }) },
];

describe("the teacher's work groups in Chinese", () => {
	it("the summary, the live action and the times", () => {
		assert.equal(runSummaryText(runSummary(ITEMS, false, "zh"), "zh"), "思考、读取、搜索、提问（1 题正确），共 3 步");
		assert.equal(runSummaryText(runSummary(ITEMS)), "Thought, read, searched, asked (1 correct) in 3 steps");
		const reading = [ITEMS[0]!, { ...ITEMS[1]!, part: { ...ITEMS[1]!.part!, state: "input-available" } as LhViewPart }].map((item, index) => ({ ...item, index }));
		assert.equal(liveActionText(reading, "zh"), "正在读取 notes.md");
		assert.equal(liveActionText(reading), "Reading notes.md");
		const returned = ITEMS.slice(0, 2).map((item, index) => ({ ...item, index }));
		assert.equal(liveActionText(returned, "zh"), "思考中", "the read returned: the model is on its next step");
		assert.equal(formatElapsed(154_000, "zh"), "2分34秒");
		assert.equal(formatElapsed(154_000), "2m 34s");
	});
	it("the group header", () => {
		const html = zh(<ToolRunGroup summary={runSummary(ITEMS, false, "zh")} live={false} durationMs={5_000}><div /></ToolRunGroup>);
		assert.ok(text(html).includes("思考、读取、搜索、提问（1 题正确），共 3 步"));
		assert.ok(text(html).includes("5秒"));
	});
});

describe("helpers outside React", () => {
	const result = { moved: ["a", "b", "c"], skipped: [{ id: "d", reason: "busy" as const }, { id: "e", reason: "failed" as const }] };
	it("the sessions-moved notice", () => {
		assert.equal(batchMoveNotice(result, "Physics", "zh"), "已将 3 个会话移到“Physics”；跳过 2 个（1 个正忙，1 个失败）。");
		assert.equal(batchMoveNotice(result, "Physics"), "Moved 3 sessions to Physics; 2 skipped (1 busy, 1 failed).");
	});
	it("the model menu's hover text", () => {
		assert.equal(fastModeHint(undefined, undefined, undefined, undefined, "zh"), "请先选择模型。");
		assert.equal(fastModeHint(undefined, undefined), "Pick a model first.");
		assert.equal(modelFamilyHint("claude-haiku-4-5", undefined, "zh"), "速度最快，适合简单问题和轻量任务。");
		assert.equal(modelFamilyHint("claude-haiku-4-5", undefined), "Fastest, for quick questions and light tasks.");
		assert.equal(modelFamilyHint("gpt-5", undefined, "zh"), undefined);
		assert.equal(effortHeader(), EFFORT_HEADER);
		assert.equal(effortHeader("zh"), "思考强度越高，回答越周全，但耗时更长，也会更快用完你的额度。");
		assert.equal(effortHints("zh").high, "遇到难题时想得更久。");
		assert.equal(modelRouteDetail({ provider: "groq", id: "llama-4" }, "zh"), "groq:llama-4");
		assert.equal(modelRouteDetail({ provider: "openai", id: "gpt-6.2-astra", route: "openai" }, "zh"), "gpt-6.2-astra · OpenAI API 密钥");
		assert.equal(modelRouteDetail({ provider: "openai", id: "gpt-6.2-astra", route: "chatgpt" }, "zh"), "gpt-6.2-astra · 通过 ChatGPT（你的 ChatGPT 订阅）");
		assert.equal(fastModeHint("openai", "gpt-6.2-astra", "chatgpt", true, "zh"), "订阅默认不开快速模式，可在 设置 → AI 服务 里打开。");
	});
});

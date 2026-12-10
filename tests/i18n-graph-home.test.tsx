/**
 * The graph, chain table, home composer, coverage, model control and
 * dictation surfaces speak the app's language (components/app-locale.tsx):
 * English by default, Chinese when Settings → General → Language says so.
 * The English copy stays the pinned copy of the other suites; these pins
 * check that Chinese reaches the screen and that the shared English
 * constants and the string tables agree.
 */

import React, { createElement, type ReactNode } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { KnowledgeSummary } from "../components/minimal-home.tsx";
import { DeleteNodeBody, EXTRACTION_RETRY_LINE } from "../components/delete-node-dialog.tsx";
import { DeleteSourceBody } from "../components/delete-source-dialog.tsx";
import { NodePickerControl } from "../components/composer-actions.tsx";
import { ZeroKeysPill } from "../components/setup-cta.tsx";
import { CoverageRingDetail } from "../components/extraction-coverage.tsx";
import { OPENING_PROMPT_FAILURE } from "../components/opening-prompt.ts";
import { DICTATION_KEYLESS } from "../components/dictation.tsx";
import { graphStrings } from "../components/i18n/graph.ts";
import { homeStrings } from "../components/i18n/home.ts";
import { dictationStrings } from "../components/i18n/dictation.ts";
import { modelPickerStrings } from "../components/i18n/model-picker.ts";
import { chainTableStrings } from "../components/i18n/chain-table.ts";

const zh = (node: ReactNode) => renderToStaticMarkup(createElement(AppLocaleProvider, { initialLanguage: "zh", children: node }));
const plain = (node: ReactNode) => renderToStaticMarkup(createElement(AppLocaleProvider, { initialLanguage: undefined, children: node }));

const COUNTS = { propositions: 12, chains: 5, teachSessions: 3, practiceSessions: 2, importedNotes: 1 };

describe("the minimal home's summary", () => {
	it("is English by default and Chinese when the app language is Chinese", () => {
		assert.ok(plain(<KnowledgeSummary {...COUNTS} />).includes("12 propositions"));
		const html = zh(<KnowledgeSummary {...COUNTS} />);
		for (const line of ["12 个命题", "5 条推理链", "3 次讲解会话", "2 次练习会话", "1 份导入的笔记"]) assert.ok(html.includes(line), line);
		assert.ok(!html.includes("propositions"));
	});

	it("an explicit locale wins over the app's", () => {
		assert.ok(renderToStaticMarkup(<KnowledgeSummary {...COUNTS} locale="zh" />).includes("12 个命题"));
		assert.ok(zh(<KnowledgeSummary {...COUNTS} locale="en" />).includes("5 chains"));
	});

	it("the empty summary's two lines follow the language", () => {
		const html = zh(<KnowledgeSummary propositions={0} chains={0} teachSessions={0} practiceSessions={0} importedNotes={0} />);
		assert.ok(html.includes("新建一个会话，开始学习。"));
		assert.ok(html.includes("用回形针附上你的资料，或直接拖放进来。"));
	});
});

describe("the deletion dialogs", () => {
	it("node deletion speaks Chinese", () => {
		const html = zh(<DeleteNodeBody nodes={[{ id: "a", name: "Bayes" }, { id: "b", name: "Prior" }]} busy={false} failure={{ code: "extraction_running", error: "x" }} onClose={() => {}} onRun={() => {}} />);
		assert.ok(html.includes("删除 2 个节点？"));
		assert.ok(html.includes("这会永久删除全部 2 个节点，无法撤销。"));
		assert.ok(html.includes(graphStrings("zh").extractionRunning));
		assert.ok(html.includes(">取消<") && html.includes(">删除<") && html.includes(">重试<"));
	});

	it("source deletion speaks Chinese", () => {
		const html = zh(<DeleteSourceBody sources={[{ id: "c1", kind: "chat", label: "Lecture 1" } as never]} folders={[]} deleteSessions={false}
			onDeleteSessions={() => {}} busy={false} failure="" onClose={() => {}} onRun={() => {}} />);
		assert.ok(html.includes("删除选中的来源和文件夹？"));
		assert.ok(html.includes("同时删除选中的 1 个会话"));
	});
});

describe("the composer row and the coverage popover", () => {
	it("the pick chip and the provider-key pill", () => {
		assert.ok(zh(<NodePickerControl count={0} />).includes("选择节点"));
		assert.ok(zh(<NodePickerControl count={3} />).includes("已选 3 个节点"));
		assert.ok(zh(<ZeroKeysPill onOpen={() => {}} />).includes("添加服务商密钥"));
		assert.ok(plain(<ZeroKeysPill onOpen={() => {}} />).includes("Add a provider key"));
	});

	it("the coverage popover", () => {
		const coverage = { totalMessages: 4, coveredCount: 2, uncoveredCount: 2, coveredTokens: 3000, uncoveredTokens: 2000, running: false, lastFoldedAt: null };
		const html = zh(<CoverageRingDetail coverage={coverage} chunkTokens={4096} extracting={false} onExtract={() => {}} />);
		assert.ok(html.includes("提取覆盖"));
		assert.ok(html.includes("立即提取"));
	});
});

describe("the string tables", () => {
	it("English reuses the shared constants byte for byte", () => {
		assert.equal(graphStrings("en").extractionRunning, EXTRACTION_RETRY_LINE);
		assert.equal(homeStrings("en").openingFailure, OPENING_PROMPT_FAILURE);
	});

	it("dictation errors keep English in the hook and get Chinese words on screen", () => {
		const t = dictationStrings("zh");
		assert.equal(t.error(DICTATION_KEYLESS), "语音输入需要 Deepgram 密钥");
		assert.equal(t.error("Deepgram connection lost (1006)"), "Deepgram 连接中断（1006）");
		assert.equal(t.error("a server's own message"), "a server's own message");
		assert.equal(dictationStrings("en").error(DICTATION_KEYLESS), DICTATION_KEYLESS);
	});

	it("plurals and thinking levels", () => {
		assert.equal(chainTableStrings("en").counts(1, 2), "1 chain · 2 nodes");
		assert.equal(chainTableStrings("zh").counts(1, 2), "1 条推理链 · 2 个节点");
		assert.equal(modelPickerStrings("en").thinkingLevel("xhigh"), "Extra high");
		assert.equal(modelPickerStrings("zh").thinkingLevel("xhigh"), "超高");
		assert.equal(modelPickerStrings("zh").thinkingLevel("unknown"), "unknown");
	});
});

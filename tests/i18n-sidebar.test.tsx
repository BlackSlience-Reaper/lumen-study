/**
 * The sidebar area in Chinese: the session rows, the delete dialog, the
 * project menu and the pure wording helpers follow the app's language
 * (components/app-locale.tsx), and stay English by default.
 */
import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { SessionRow, timeAgo } from "../components/sidebar.tsx";
import { DeleteSessionBody, folderDeleteCopy } from "../components/delete-session-dialog.tsx";
import { ProjectMenuBody } from "../components/project-switcher.tsx";
import { projectDeleteBlock, projectDeleteConfirmation } from "../components/project-dialogs.tsx";
import { formatElapsed, toBlobs } from "../components/activity-dock.tsx";
import { sidebarStrings } from "../components/i18n/sidebar.ts";
import type { AppLanguage, ChatListItem } from "../src/core/index.ts";

const chat: ChatListItem = {
	id: "c1", title: "Test session", kind: "practice", projectId: "default",
	createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z", messageCount: 4, phase: "probe",
	pendingQuestion: true, pendingProblem: false, pendingPlan: false, pendingPluginQuestion: false,
	failed: false, busy: false, compacting: false,
};
const zh = (node: React.ReactNode, language: AppLanguage = "zh") =>
	renderToStaticMarkup(<AppLocaleProvider initialLanguage={language}>{node}</AppLocaleProvider>);

describe("sidebar in Chinese", () => {
	it("a session row's meta line and icon label follow the language", () => {
		const html = zh(<SessionRow chat={chat} active={false} onOpen={() => {}} />);
		assert.match(html, /等你回答 · /);
		assert.match(html, /aria-label="练习会话"/);
		const english = zh(<SessionRow chat={chat} active={false} onOpen={() => {}} />, "en");
		assert.match(english, /Waiting for input · /);
		assert.match(english, /aria-label="Practice session"/);
	});

	it("relative times are Chinese only when asked for", () => {
		const now = new Date("2026-01-02T12:00:00.000Z");
		assert.equal(timeAgo("2026-01-02T11:55:00.000Z", now, "zh"), "5 分钟前");
		assert.equal(timeAgo("2026-01-02T11:55:00.000Z", now), "5m ago");
		assert.equal(sidebarStrings("zh").filter.archived, "已归档");
	});

	it("the delete dialog's default wording and buttons are Chinese", () => {
		const html = zh(<DeleteSessionBody chat={{ id: "c1", title: "Test session" }} traces={false} busy={false} failure={null}
			onTraces={() => {}} onClose={() => {}} onRun={() => {}} />);
		assert.match(html, /删除会话？/);
		assert.match(html, />取消</);
		assert.match(folderDeleteCopy({ sessions: 2, subfolders: 1, notes: 0, parentName: null }, "zh").body, /2 个会话和 1 个子文件夹/);
	});

	it("the project menu and delete rules speak Chinese", () => {
		const html = zh(<ProjectMenuBody projects={[{ id: "default", name: "Default", instructions: "", sessionCount: 0 }]} current="default"
			onSelect={() => {}} onNew={() => {}} onSettings={() => {}} />);
		assert.match(html, /新建项目/);
		assert.match(html, /项目设置/);
		assert.equal(projectDeleteBlock("p1", { sessionCount: 2, importedNotes: 0, memoryTopics: 0 }, "zh"), "这个项目里还有 2 个会话。请先把它们移到其他项目或删除。");
		assert.match(projectDeleteConfirmation("物理", { importedNotes: 1, memoryTopics: 0 }, "zh"), /^删除“物理”？/);
	});

	it("background agents: elapsed and refusal lines", () => {
		assert.equal(formatElapsed(184_000, "zh"), "3分04秒");
		assert.equal(formatElapsed(184_000), "3m 04s");
		const blobs = toBlobs({ jobs: [], pluginWorkers: [{
			id: "w1", taskId: "t1", pluginId: "p", definitionId: "d", status: "queued", title: "Worker",
			createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", model: { provider: "x", id: "y" }, costUsd: null, contextLimit: null,
		}], extractions: [] }, "zh");
		assert.equal(blobs[0]!.activity, "排队中");
	});
});

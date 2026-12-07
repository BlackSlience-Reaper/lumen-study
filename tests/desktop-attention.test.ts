import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { attentionKindOf, chatStatusOf, type ChatStatus } from "../src/core/chat-status.ts";
import { sanitizeUserSettings } from "../src/core/settings.ts";
import { parseGeneralSettingsBody } from "../src/server/settings-body.ts";
import { attentionMessageFor } from "../src/server/desktop-attention.ts";
import type { ChatRecord } from "../src/core/contracts.ts";

const { createAttention, attentionSettings, BODIES } = createRequire(import.meta.url)("../electron/attention.cjs");

const idle: ChatStatus = { phase: "probe" as ChatStatus["phase"], pendingQuestion: false, pendingProblem: false, pendingPlan: false, pendingPluginQuestion: false, failed: false };

describe("attentionKindOf", () => {
	it("is a finished reply when nothing waits", () => assert.equal(attentionKindOf(idle), "reply"));
	it("ranks error > question > problem > plan > reply", () => {
		const all = { ...idle, pendingQuestion: true, pendingProblem: true, pendingPlan: true, failed: true };
		assert.equal(attentionKindOf(all), "error");
		assert.equal(attentionKindOf({ ...all, failed: false }), "question");
		assert.equal(attentionKindOf({ ...all, failed: false, pendingQuestion: false }), "problem");
		assert.equal(attentionKindOf({ ...idle, pendingPlan: true }), "plan");
	});
	it("counts a plugin question as a question and a remembered turn failure as an error", () => {
		assert.equal(attentionKindOf({ ...idle, pendingPluginQuestion: true }), "question");
		assert.equal(attentionKindOf({ ...idle, pendingQuestion: true }, true), "error");
	});
	it("an empty record is a finished reply", () => {
		assert.equal(attentionKindOf(chatStatusOf({ messages: [] })), "reply");
	});
});

describe("attentionMessageFor", () => {
	it("carries the session id, title and kind", () => {
		const record = { id: "chat_a1", title: "Limits", messages: [] } as unknown as ChatRecord;
		assert.deepEqual(attentionMessageFor(record, false), { channel: "lh:attention", chatId: "chat_a1", title: "Limits", kind: "reply" });
		assert.equal(attentionMessageFor(record, true)?.kind, "error");
	});
	it("sends nothing for a deleted session", () => assert.equal(attentionMessageFor(null, false), null));
});

describe("general settings toggles", () => {
	it("keep booleans and drop anything else", () => {
		assert.deepEqual(sanitizeUserSettings({ general: { taskbarHighlight: false, systemNotifications: "no" } })?.general, { taskbarHighlight: false });
	});
	it("the settings route accepts booleans and rejects other values", () => {
		assert.deepEqual(parseGeneralSettingsBody({ taskbarHighlight: false, systemNotifications: true }), { ok: true, settings: { taskbarHighlight: false, systemNotifications: true } });
		assert.equal(parseGeneralSettingsBody({ systemNotifications: 1 }).ok, false);
	});
});

describe("attentionSettings (main process)", () => {
	it("defaults both signals on and follows the system language", () => {
		assert.deepEqual(attentionSettings(null, "zh-CN"), { highlight: true, notify: true, language: "zh" });
		assert.deepEqual(attentionSettings({}, "en-US"), { highlight: true, notify: true, language: "en" });
	});
	it("only an explicit false turns a signal off; a saved language wins", () => {
		assert.deepEqual(attentionSettings({ taskbarHighlight: false, systemNotifications: "x", language: "en" }, "zh-CN"), { highlight: false, notify: true, language: "en" });
	});
});

function fixture({ focused = false, general = {} as Record<string, unknown> | null, locale = "en-US" } = {}) {
	const flashes: boolean[] = [];
	const shown: { title: string; body: string; handlers: Record<string, (...args: unknown[]) => void> }[] = [];
	const opened: string[] = [];
	const logs: string[] = [];
	const win = {
		destroyed: false,
		focused,
		isDestroyed() { return this.destroyed; },
		isFocused() { return this.focused; },
		flashFrame: (on: boolean) => flashes.push(on),
	};
	class FakeNotification {
		static isSupported() { return true; }
		handlers: Record<string, (...args: unknown[]) => void> = {};
		constructor(public options: { title: string; body: string }) {}
		on(name: string, fn: (...args: unknown[]) => void) { this.handlers[name] = fn; return this; }
		show() { shown.push({ ...this.options, handlers: this.handlers }); }
	}
	const attention = createAttention({
		getWindow: () => win,
		readGeneral: () => general,
		systemLocale: () => locale,
		Notification: FakeNotification,
		openChat: (_win: unknown, chatId: string) => opened.push(chatId),
		log: (line: string) => logs.push(line),
	});
	return { attention, win, flashes, shown, opened, logs };
}

const question = { channel: "lh:attention", chatId: "chat_a1", title: "Limits", kind: "question" };

describe("createAttention", () => {
	it("does nothing while the window has focus", () => {
		const f = fixture({ focused: true });
		f.attention.handle(question);
		assert.deepEqual(f.flashes, []);
		assert.deepEqual(f.shown, []);
	});
	it("in the background: a highlighted taskbar button and a notification titled with the session", () => {
		const f = fixture();
		f.attention.handle(question);
		assert.deepEqual(f.flashes, [true]);
		assert.equal(BODIES.en.question, "The tutor is waiting for your answer");
		assert.deepEqual(f.shown.map(({ title, body }) => ({ title, body })), [{ title: "Limits", body: "The tutor is waiting for your answer" }]);
	});
	it("writes Chinese text when the app language is Chinese", () => {
		const f = fixture({ general: { language: "zh" } });
		f.attention.handle({ ...question, kind: "error" });
		assert.equal(f.shown[0]!.body, "回复出错了");
	});
	it("clicking the notification opens its session", () => {
		const f = fixture();
		f.attention.handle(question);
		f.shown[0]!.handlers.click!();
		assert.deepEqual(f.opened, ["chat_a1"]);
	});
	it("focus clears the highlight", () => {
		const f = fixture();
		f.attention.handle(question);
		f.attention.clear(f.win);
		assert.deepEqual(f.flashes, [true, false]);
	});
	it("each toggle switches its own signal off", () => {
		const noHighlight = fixture({ general: { taskbarHighlight: false } });
		noHighlight.attention.handle(question);
		assert.deepEqual(noHighlight.flashes, []);
		assert.equal(noHighlight.shown.length, 1);
		const noNotify = fixture({ general: { systemNotifications: false } });
		noNotify.attention.handle(question);
		assert.deepEqual(noNotify.flashes, [true]);
		assert.deepEqual(noNotify.shown, []);
	});
	it("ignores malformed messages", () => {
		const f = fixture();
		for (const bad of [null, { ...question, channel: "x" }, { ...question, kind: "other" }, { ...question, chatId: "../x" }, { ...question, title: 3 }]) f.attention.handle(bad);
		assert.deepEqual(f.flashes, []);
		assert.deepEqual(f.shown, []);
	});
});

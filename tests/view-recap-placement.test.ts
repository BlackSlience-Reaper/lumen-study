/**
 * A recap is ordinary text the teacher wrote after its prose was already delivered through
 * send_to_user; the transcript folds it into a collapsed thinking row. Written in a LATER
 * message, the row renders above the prose it repeats, not in a trailing step of its own.
 * Display only: the stored messages never change.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LhMessage } from "../src/core/native-messages.ts";
import { projectView, type LiveTurnState } from "../src/core/view.ts";

function teacher(id: string, content: unknown[]): LhMessage {
	return { id, role: "assistant", content, stopReason: "stop", timestamp: 0, provider: "anthropic", model: "claude-fable-5-2" } as LhMessage;
}
function result(id: string, toolCallId: string, toolName: string): LhMessage {
	return { id, role: "toolResult", toolCallId, toolName, content: [{ type: "text", text: "ok" }], isError: false, timestamp: 0 } as LhMessage;
}
const text = (value: string) => ({ type: "text", text: value });
const thinking = (value: string) => ({ type: "thinking", thinking: value, thinkingSignature: "sig" });
const deliver = (id: string, message: string) => ({ type: "toolCall", id, name: "send_to_user", arguments: { message } });
const call = (id: string, name: string) => ({ type: "toolCall", id, name, arguments: {} });
const rows = (messages: LhMessage[], live?: LiveTurnState) =>
	projectView(messages, live).map((message) => message.parts.map((part) => (part.type === "step-start" ? "|" : `${part.type}:${part.text ?? ""}`)));

/** Delivered prose, a practice card, then the recap alone in the last message. */
const lesson = (...last: unknown[]): LhMessage[] => [
	teacher("m1", [deliver("c1", "Lesson.")]),
	result("r1", "c1", "send_to_user"),
	teacher("m2", [call("c2", "offer_practice")]),
	result("r2", "c2", "offer_practice"),
	teacher("m3", last),
];

describe("a recap written in a later message", () => {
	it("renders above the prose it repeats, and its emptied step leaves no separator", () => {
		assert.deepEqual(rows(lesson(text("Recap."))), [["|", "reasoning:Recap.", "text:Lesson.", "|", "tool-offer_practice:"]]);
	});

	it("keeps its own id and stays a collapsed recap row", () => {
		const row = projectView(lesson(text("Recap.")))[0]!.parts[1]!;
		assert.deepEqual([row.id, row.recap], ["m3-r0", true]);
	});

	it("several recaps of one delivery stay in the order they were written", () => {
		const messages = [...lesson(text("First.")), teacher("m4", [text("Second.")])];
		assert.deepEqual(rows(messages)[0]!.slice(0, 4), ["|", "reasoning:First.", "reasoning:Second.", "text:Lesson."]);
	});

	it("sits below the delivering step's own thinking, like a recap written in that message", () => {
		const messages = [
			teacher("m1", [thinking("plan"), deliver("c1", "Lesson."), text("Same-message recap.")]),
			result("r1", "c1", "send_to_user"),
			teacher("m2", [text("Later recap.")]),
		];
		assert.deepEqual(rows(messages), [["|", "reasoning:plan", "reasoning:Same-message recap.", "reasoning:Later recap.", "text:Lesson."]]);
	});

	it("joins the LATEST delivery when the turn delivered twice", () => {
		const messages = [
			teacher("m1", [deliver("c1", "One.")]),
			result("r1", "c1", "send_to_user"),
			teacher("m2", [deliver("c2", "Two.")]),
			result("r2", "c2", "send_to_user"),
			teacher("m3", [text("Recap.")]),
		];
		assert.deepEqual(rows(messages), [["|", "text:One.", "|", "reasoning:Recap.", "text:Two."]]);
	});

	it("the real thinking of the recap's closing step joins it above the prose, in written order (owner, 2026-12-11)", () => {
		assert.deepEqual(rows(lesson(thinking("hm"), text("Recap."))), [["|", "reasoning:hm", "reasoning:Recap.", "text:Lesson.", "|", "tool-offer_practice:"]]);
	});

	it("while it streams, the working row stays at the bottom and takes the next id", () => {
		const live: LiveTurnState = { executions: new Map(), inFlight: true, streamingIds: new Set(["m3"]) };
		const view = projectView(lesson(text("Rec")), live);
		assert.deepEqual(rows(lesson(text("Rec")), live), [["|", "reasoning:Rec", "text:Lesson.", "|", "tool-offer_practice:", "|", "reasoning:"]]);
		assert.equal(view[0]!.parts.at(-1)!.id, "m3-r1");
	});
});

describe("recaps that do not move", () => {
	it("a recap in the delivering message itself already sits above the prose", () => {
		assert.deepEqual(rows([teacher("m1", [deliver("c1", "Lesson."), text("Recap.")])]), [["|", "reasoning:Recap.", "text:Lesson."]]);
	});

	it("text after the learner spoke is prose, not a recap", () => {
		const messages = [
			teacher("m1", [deliver("c1", "Lesson.")]),
			result("r1", "c1", "send_to_user"),
			{ id: "u1", role: "user", content: "ok", timestamp: 0 } as LhMessage,
			teacher("m2", [text("Next.")]),
		];
		assert.deepEqual(rows(messages), [["|", "text:Lesson."], ["text:ok"], ["|", "text:Next."]]);
	});
});

describe("the thinking of a closing step (owner, 2026-12-11)", () => {
	const closing = (...last: unknown[]): LhMessage[] => [
		teacher("m1", [thinking("plan"), deliver("c1", "Lesson.")]),
		result("r1", "c1", "send_to_user"),
		teacher("m2", last),
	];

	it("renders above the delivered prose, below the delivering step's own thinking, and leaves no trailing step", () => {
		assert.deepEqual(rows(closing(thinking("I'm ending the turn here."))), [["|", "reasoning:plan", "reasoning:I'm ending the turn here.", "text:Lesson."]]);
	});

	it("keeps its own id and is not marked a recap", () => {
		const row = projectView(closing(thinking("Done.")))[0]!.parts[2]!;
		assert.deepEqual([row.id, row.recap], ["m2-r0", undefined]);
	});

	it("stays at the bottom while it streams: a tool call may still arrive", () => {
		const live: LiveTurnState = { executions: new Map(), inFlight: true, streamingIds: new Set(["m2"]) };
		assert.deepEqual(rows(closing(thinking("Still")), live), [["|", "reasoning:plan", "text:Lesson.", "|", "reasoning:Still"]]);
	});

	it("a step after the delivery that calls a tool keeps its thinking", () => {
		assert.deepEqual(rows(closing(thinking("One more figure."), call("c2", "visual"))), [["|", "reasoning:plan", "text:Lesson.", "|", "reasoning:One more figure.", "tool-visual:"]]);
	});

	it("thinking after the learner spoke stays where it is", () => {
		const messages = [
			teacher("m1", [deliver("c1", "Lesson.")]),
			result("r1", "c1", "send_to_user"),
			{ id: "u1", role: "user", content: "ok", timestamp: 0 } as LhMessage,
			teacher("m2", [thinking("Their reply.")]),
		];
		assert.deepEqual(rows(messages), [["|", "text:Lesson."], ["text:ok"], ["|", "reasoning:Their reply."]]);
	});

	it("a failed closing step keeps its thinking in its own step", () => {
		const failed = { ...closing(thinking("Partial."))[2]!, stopReason: "error", errorMessage: "overloaded" } as LhMessage;
		const messages = [...closing().slice(0, 2), failed];
		assert.deepEqual(rows(messages), [["|", "reasoning:plan", "text:Lesson.", "|", "reasoning:Partial."]]);
	});
});

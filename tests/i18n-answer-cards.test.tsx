/**
 * The question cards in Chinese: the dock, its collapsed bars, a question
 * set's held view, the answered card, the task list and the side question,
 * rendered under a Chinese AppLocaleProvider; the English strings stay the
 * sentences other modules compare against. Static render, no DOM.
 */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import type { ReactNode } from "react";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { AnsweredCard } from "../components/answered-card.tsx";
import { QuestionDock, QuestionDockBar, questionCardLabel } from "../components/question-dock.tsx";
import { QuestionSetHeldView } from "../components/question-set-nav.tsx";
import { TodoRail } from "../components/todo-panel.tsx";
import { ASK_BOX_PLACEHOLDER } from "../components/question-ask-box.tsx";
import { ASK_BROKEN_QUESTION_FIRST, ASK_WAIT_FOR_TEACHER } from "../components/ask-teacher-popover.tsx";
import { CHALLENGE_HINT_UNAVAILABLE, CHECK_UNAVAILABLE } from "../components/use-answer-assist.ts";
import { ANSWER_TOO_LONG, HINT_REQUEST_TOO_LONG, HINT_UNAVAILABLE } from "../components/use-question-assist.ts";
import { askReasonText, questionDockStrings } from "../components/i18n/question-dock.ts";
import { answerCardStrings } from "../components/i18n/answer-cards.ts";
import { sideThreadStrings } from "../components/i18n/side-thread.ts";
import { HINT_REQUEST_MAX, HINT_WORKING_MAX } from "../src/core/index.ts";
import { applyAssist, buildAnswer, dismissedAnswer, type QuestionData } from "../src/core/index.ts";

const zh = (node: ReactNode) => renderToStaticMarkup(<AppLocaleProvider initialLanguage="zh">{node}</AppLocaleProvider>);

const QUIZ = {
	question: "Which planet is closest to the sun?",
	options: [{ label: "Venus" }, { label: "Mercury" }, { label: "Mars" }],
	correctAnswer: "Mercury",
	explanation: "Mercury is the innermost planet.",
};
const CHALLENGE = { type: "challenge", nodeId: "n1", question: "Why does it settle?", correctAnswer: "Damping removes energy each cycle." };
const explainData = (input: Record<string, unknown>): QuestionData => ({
	id: "q1", kind: "explain", questionType: input.type as never, question: String(input.question), mode: "text", options: [],
	committedAnswer: String(input.correctAnswer), createdAt: "x",
});

describe("the question dock in Chinese", () => {
	it("labels the card, the confidence row, the fields and the buttons", () => {
		const html = zh(<QuestionDock toolName="quiz" toolCallId="q1" input={QUIZ} expanded onExpand={() => {}} onSubmit={() => {}} />);
		assert.match(html, />检验</);
		assert.match(html, />把握</);
		assert.match(html, /我不知道/);
		assert.match(html, />我的思路</);
		assert.match(html, /placeholder="为什么选这个？想到什么写什么。"/);
		assert.match(html, />公式</);
		assert.match(html, />提交答案</);
		assert.equal(html.includes("Confidence"), false);
		assert.equal(html.includes("Submit answer"), false);
	});
	it("the collapsed bars: the reveal invitation and the scroll strip", () => {
		const reveal = zh(<QuestionDockBar toolName="quiz" question="Q?" onExpand={() => {}} variant="reveal" />);
		assert.match(reveal, /检验一下理解/);
		assert.match(reveal, /打开/);
		const strip = zh(<QuestionDockBar toolName="explain" question="Q?" onExpand={() => {}} />);
		assert.match(strip, /解释/);
		assert.match(strip, /作答/);
	});
	it("a skipped question in a set", () => {
		const html = zh(<QuestionSetHeldView state="skipped" last othersReady busy={false} onPrimary={() => {}} onUnskip={() => {}} />);
		assert.match(html, /你跳过了这道题。/);
		assert.match(html, /回答这题/);
		assert.match(html, /全部提交/);
	});
	it("the card label helper takes a locale and stays English without one", () => {
		assert.equal(questionCardLabel("quiz", "quiz", "challenge", undefined, "zh"), "挑战");
		assert.equal(questionCardLabel("recall", "explain", undefined, undefined, "zh"), "回忆");
		assert.equal(questionCardLabel("quiz", "quiz", "challenge"), "Challenge");
	});
});

describe("the answered card in Chinese", () => {
	it("a challenge answered with a hint: badge, attempts and the answer", () => {
		const answer = applyAssist(buildAnswer(explainData(CHALLENGE), { text: "It loses energy every swing." }, "explain"), {
			attempts: [{ answer: { text: "Friction." }, feedback: "Name what friction does.", hint: "Where does the energy go?", at: "t" }],
			grade: { correct: true, feedback: "Right." },
		});
		const html = zh(<AnsweredCard answer={answer} input={CHALLENGE} toolCallId="q1" />);
		assert.match(html, /挑战/);
		assert.match(html, /正确 · 用了 1 个提示/);
		assert.match(html, /第 1 次尝试/);
		assert.match(html, /— 不对/);
		assert.match(html, /提示：/);
		assert.match(html, /答案：/);
		assert.equal(/correct|Attempt|The answer/.test(parseHTML(`<main>${html}</main>`).document.querySelector("main")!.textContent ?? ""), false, "no English words left in the text");
	});
	it("a skipped question in a set", () => {
		const answer = dismissedAnswer("explain", CHALLENGE.question);
		const html = zh(<AnsweredCard answer={answer} input={CHALLENGE} toolCallId="q1" setPosition={{ index: 2, total: 3 }} />);
		assert.match(html, /第 2 题，共 3 题/);
		assert.match(html, / — 已跳过/);
	});
});

describe("the task list and the side question in Chinese", () => {
	it("the list's name and its fold buttons", () => {
		const items = [{ content: "One", status: "completed" as const }, { content: "Two", status: "in_progress" as const }];
		const open = zh(<TodoRail items={items} folded={false} onFold={() => {}} />);
		assert.match(open, /aria-label="老师的任务清单"/);
		assert.match(open, /aria-label="收起任务列表"/);
		const folded = zh(<TodoRail items={items} folded onFold={() => {}} />);
		assert.match(folded, /aria-label="展开任务列表"/);
		assert.match(folded, /aria-label="进行中: Two"/);
	});
	it("a fork's button, label and reply count", () => {
		const zhStrings = sideThreadStrings("zh");
		assert.equal(zhStrings.fork, "分叉提问");
		assert.equal(`${zhStrings.forkLabel}为什么？`, "分叉：为什么？");
		assert.equal(zhStrings.forkReplies(2), "2 条回复");
		assert.equal(sideThreadStrings("en").forkReplies(1), "1 reply");
	});
});

describe("the English strings are the sentences other modules compare against", () => {
	it("helper failures, ask reasons and placeholders", () => {
		const dock = questionDockStrings("en");
		assert.equal(dock.challengeHintUnavailable, CHALLENGE_HINT_UNAVAILABLE);
		assert.equal(dock.checkUnavailable, CHECK_UNAVAILABLE);
		assert.equal(dock.answerTooLong(HINT_WORKING_MAX.toLocaleString("en-US")), ANSWER_TOO_LONG);
		assert.equal(dock.hints.unavailable, HINT_UNAVAILABLE);
		assert.equal(dock.hints.requestTooLong(HINT_REQUEST_MAX.toLocaleString("en-US")), HINT_REQUEST_TOO_LONG);
		assert.equal(dock.askBox.placeholder, ASK_BOX_PLACEHOLDER);
		assert.equal(dock.askReasons.brokenQuestionFirst, ASK_BROKEN_QUESTION_FIRST);
		assert.equal(dock.askReasons.waitForTeacher, ASK_WAIT_FOR_TEACHER);
	});
	it("an ask reason shows in Chinese; unknown text as it is", () => {
		assert.equal(askReasonText(ASK_WAIT_FOR_TEACHER, questionDockStrings("zh")), "请等导师说完");
		assert.equal(askReasonText("syncing…", questionDockStrings("zh")), "正在同步…");
		assert.equal(askReasonText("Something else", questionDockStrings("zh")), "Something else");
		assert.equal(askReasonText(ASK_WAIT_FOR_TEACHER, questionDockStrings("en")), ASK_WAIT_FOR_TEACHER);
	});
	it("every Chinese table has the English keys", () => {
		const keys = (value: unknown, path = ""): string[] => value && typeof value === "object"
			? Object.entries(value).flatMap(([key, inner]) => [`${path}${key}`, ...keys(inner, `${path}${key}.`)])
			: [];
		assert.deepEqual(keys(questionDockStrings("zh")).sort(), keys(questionDockStrings("en")).sort());
		assert.deepEqual(keys(answerCardStrings("zh")).sort(), keys(answerCardStrings("en")).sort());
		assert.deepEqual(keys(sideThreadStrings("zh")).sort(), keys(sideThreadStrings("en")).sort());
	});
});

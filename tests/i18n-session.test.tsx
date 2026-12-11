/**
 * The session page in Chinese (components/i18n/session.ts and plan.ts): with
 * the app language set to zh the chrome renders the Chinese text; without a
 * provider it stays English (the language every other render test pins).
 */
import React, { type ReactNode } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { PhaseChip, PhaseDivider } from "../components/phase-divider.tsx";
import { CompactionCutDivider } from "../components/compaction-divider.tsx";
import { AbortTurnBody } from "../components/abort-turn-dialog.tsx";
import { QueuedSteersBody } from "../components/queued-steers.tsx";
import { Composer } from "../components/composer.tsx";
import { PlanApprovalCard } from "../components/plan-approval-card.tsx";
import { sessionStrings } from "../components/i18n/session.ts";
import { planStrings } from "../components/i18n/plan.ts";

const zh = (node: ReactNode) => renderToStaticMarkup(<AppLocaleProvider initialLanguage="zh">{node}</AppLocaleProvider>);
const en = (node: ReactNode) => renderToStaticMarkup(node);

describe("session page strings in Chinese", () => {
	it("the phase chip and the plan divider", () => {
		assert.ok(zh(<PhaseChip phase="teach" />).includes("讲解"));
		assert.ok(zh(<PhaseDivider phase="plan" nodeCount={4} />).includes("计划 · 4 个节点"));
		assert.ok(en(<PhaseDivider phase="plan" nodeCount={1} />).includes("Plan · 1 node<"));
	});

	it("the compaction seam keeps its token count", () => {
		const html = zh(<CompactionCutDivider data={{ content: "", details: { tokensBefore: 12_000 } as never }} />);
		assert.ok(html.includes("历史已压缩 · 12k tok"));
	});

	it("the Esc confirm", () => {
		const html = zh(<AbortTurnBody mode="question" busy onClose={() => {}} onConfirm={() => {}} />);
		assert.ok(html.includes("跳过这道题？"));
		assert.ok(html.includes("正在进行的回复也会停止。"));
		assert.ok(html.includes(">取消<"));
		assert.ok(!html.includes("Dismiss"));
	});

	it("the queued steer's actions", () => {
		const html = zh(<QueuedSteersBody steers={[{ id: "s1", text: "wait" }]} onEdit={() => {}} onSendNow={() => {}} />);
		assert.ok(html.includes('aria-label="编辑"'));
		assert.ok(html.includes('aria-label="立即发送"'));
	});

	it("the composer's default placeholder and send button", () => {
		const props = { busy: false, value: "", onChange: () => {}, onSend: () => {}, onStop: () => {}, canSend: true };
		const html = zh(<Composer {...props} />);
		assert.ok(html.includes("提问、作答，或引导课程方向…"));
		assert.ok(html.includes('aria-label="发送"'));
		assert.ok(en(<Composer {...props} />).includes("Ask, answer, or steer the lesson…"));
	});

	it("the plan approval card", () => {
		const html = zh(<PlanApprovalCard value="" revision={0} onChange={() => {}} comments={[]} onOpenPlan={() => {}} onOpenComment={() => {}}
			onRemoveComment={() => {}} onStart={() => {}} onRevise={() => {}} onCancel={() => {}} sendAllowed />);
		for (const text of ["导师提出了一个计划", "查看计划", "取消计划", "修改", "开始讲解"]) assert.ok(html.includes(text), text);
	});

	it("every key has a Chinese entry of the same shape", () => {
		const shape = (value: unknown): unknown => typeof value === "object" && value !== null
			? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]))
			: typeof value;
		assert.deepEqual(shape(sessionStrings("zh")), shape(sessionStrings("en")));
		assert.deepEqual(shape(planStrings("zh")), shape(planStrings("en")));
	});
});

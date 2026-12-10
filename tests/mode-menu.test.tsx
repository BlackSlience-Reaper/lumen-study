import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { ModeMenu, MENU_MODES } from "../components/mode-menu.tsx";
import { modeStrings } from "../components/i18n/modes.ts";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import { draftGreeting } from "../components/new-session.tsx";
import type { SessionMode } from "../components/session-modes.ts";
import { installModalDom } from "./modal-dom.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement,
	CustomEvent: dom.window.CustomEvent,
	IS_REACT_ACT_ENVIRONMENT: true,
	requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 0),
	cancelAnimationFrame: (id: number) => clearTimeout(id),
});
installModalDom(dom);

// Finals-week plan #8: home's five mode buttons became one menu right of the
// model control (Auto / Teach / Practice / Ask); Intake left home.
test("the mode menu offers the four modes, ticks the current one, and switches", async () => {
	assert.deepEqual([...MENU_MODES], ["auto", "teach", "practice", "ask"]);
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	const changes: SessionMode[] = [];
	try {
		await act(async () => root.render(<InteractionLayersProvider><ModeMenu mode="auto" onChange={(m) => changes.push(m)} preferredSide="up" testid="home-mode" size="xs" /></InteractionLayersProvider>));
		const trigger = document.querySelector<HTMLButtonElement>('[data-testid="home-mode"]')!;
		assert.match(trigger.textContent!, /Auto/);
		await act(async () => trigger.click());
		const menu = document.querySelector('[data-testid="home-mode-menu"]');
		assert.ok(menu, "the menu opens");
		assert.equal(document.querySelector('[data-testid="home-mode-intake"]'), null, "no Intake");
		assert.equal(document.querySelector('[data-testid="home-mode-auto"]')!.getAttribute("aria-checked"), "true");
		await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="home-mode-practice"]')!.click());
		assert.deepEqual(changes, ["practice"]);
		assert.equal(document.querySelector('[data-testid="home-mode-menu"]'), null, "picking closes it");
	} finally { await act(async () => root.unmount()); host.remove(); }
});

test("mode text in both languages; the draft greeting keeps its English default", () => {
	assert.equal(modeStrings("zh").label.practice, "练习");
	assert.equal(modeStrings("zh").placeholder.ask, "你想问什么？");
	assert.equal(draftGreeting("practice", "Ada"), "What shall we practice, Ada?");
	assert.equal(draftGreeting("teach", undefined, "zh"), "今天想学点什么？");
});

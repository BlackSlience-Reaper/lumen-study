import React, { act } from "react";
import assert from "node:assert/strict";
import { it } from "node:test";
import { NewSession } from "../components/new-session.tsx";
import { INSERT_TEXT_EVENT } from "../components/path-input.tsx";
import { SettingsDialogProvider } from "../components/settings/settings-dialog.tsx";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

/**
 * The draft page's send reads the pace picked AFTER the page mounted
 * (finals-week plan #13). Its send callback once left `pacing` out of its
 * dependencies, so a session started with "Exam cram" chosen still opened as
 * "Deep": the callback kept the pace the page mounted with.
 */
it("the draft page starts the session with the pace picked after mount", async () => {
	const bodies: Record<string, unknown>[] = [];
	const fetchStub = (async (url: string | URL | Request, init?: RequestInit) => {
		const path = String(url).split("?")[0];
		if (path === "/api/chats" && init?.method === "POST") {
			bodies.push(JSON.parse(String(init.body)));
			return Response.json({ id: "c_pace" });
		}
		if (path === "/api/graph/sources") return Response.json({ sources: [], organization: { version: 1, folders: [], placements: {} } });
		return new Response("{}", { status: 404 });
	}) as typeof fetch;
	const f = await mountPluginChrome({ activate() {} }, <SettingsDialogProvider><NewSession initialConfigured mode="auto" /></SettingsDialogProvider>, { pathname: "/chat/new", fetch: fetchStub });
	try {
		const doc = f.document as unknown as Document;
		await f.click(doc.querySelector<HTMLElement>('[data-testid="draft-pacing"]')!);
		await f.click(doc.querySelector<HTMLElement>('[data-testid="draft-pacing-cram"]')!);
		assert.equal(doc.querySelector<HTMLElement>('[data-testid="draft-pacing"]')!.dataset.pacing, "cram");
		const box = doc.querySelector<HTMLElement>('[data-testid="composer"] [role="textbox"]')!;
		await act(async () => {
			box.dispatchEvent(new window.CustomEvent(INSERT_TEXT_EVENT, { detail: { text: "thin-film interference" } }));
		});
		await act(async () => {
			doc.querySelector('[data-testid="composer"]')!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
		});
		await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
		assert.equal(bodies.length, 1, "one session is created");
		assert.equal(bodies[0]!.pacing, "cram");
		assert.equal(bodies[0]!.kind, "auto");
	} finally {
		await f.close();
	}
});

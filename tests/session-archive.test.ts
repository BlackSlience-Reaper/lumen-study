/**
 * Archiving from the sidebar: archiving the session open in this window takes
 * the window to the new-session page; archiving any other session (or
 * unarchiving) leaves the current page as it is.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { archiveRedirect, NEW_SESSION_PATH } from "../components/session-archive.ts";

describe("archiveRedirect", () => {
	it("goes to the new-session page when the open session is archived", () => {
		assert.equal(NEW_SESSION_PATH, "/chat/new");
		assert.equal(archiveRedirect("/chat/abc", ["abc"], true), "/chat/new");
		// A batch archive that includes the open session.
		assert.equal(archiveRedirect("/chat/abc", ["x", "abc", "y"], true), "/chat/new");
	});

	it("stays when another session is archived", () => {
		assert.equal(archiveRedirect("/chat/abc", ["other"], true), null);
		assert.equal(archiveRedirect("/chat/abc", ["x", "y"], true), null);
		assert.equal(archiveRedirect("/", ["abc"], true), null);
		assert.equal(archiveRedirect("/chat/new", ["abc"], true), null);
		assert.equal(archiveRedirect("/settings", ["abc"], true), null);
	});

	it("stays when the archive of the open session failed", () => {
		assert.equal(archiveRedirect("/chat/abc", [], true), null);
	});

	it("stays when the open session is unarchived", () => {
		assert.equal(archiveRedirect("/chat/abc", ["abc"], false), null);
	});

	it("is what the sidebar's archive action navigates by", () => {
		const sidebar = readFileSync(new URL("../components/sidebar.tsx", import.meta.url), "utf8");
		const action = sidebar.slice(sidebar.indexOf("const archiveSessions"), sidebar.indexOf("// Delete success"));
		assert.match(action, /const redirect = archiveRedirect\(pathnameRef\.current, done\.keys\(\), archived\);\s*if \(redirect\) router\.push\(redirect\);/);
	});
});

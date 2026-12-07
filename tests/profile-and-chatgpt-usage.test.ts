import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { newestCodexReading, readCodexUsage, readingFromUsageBody } from "../src/agent/chatgpt-usage.ts";
import { parseSubscriptionUsage } from "../src/core/subscription-usage.ts";
import { sanitizeUserSettings } from "../src/core/settings.ts";
import { parsePluginManifest, pluginDisplayDescription, pluginDisplayName } from "../src/core/plugins.ts";
import { parseProfileSettingsBody } from "../src/server/settings-body.ts";
import { isWebp } from "../src/server/profile-avatar.ts";

test("the usage endpoint body becomes session and week meters with the plan", () => {
	const now = Date.parse("2026-12-06T00:00:00Z");
	const reading = readingFromUsageBody({
		plan_type: "plus",
		rate_limit: {
			primary_window: { used_percent: 23, limit_window_seconds: 18000, reset_after_seconds: 60, reset_at: 1796458206 },
			secondary_window: { used_percent: 4, limit_window_seconds: 604800, reset_after_seconds: 120 },
		},
	}, now);
	assert.ok(reading);
	assert.equal(reading.source, "chatgpt");
	assert.equal(reading.plan, "plus");
	assert.deepEqual(reading.windows.map((w) => [w.kind, w.utilization]), [["session", 23], ["week", 4]]);
	assert.equal(reading.windows[0]!.resetsAt, new Date(1796458206 * 1000).toISOString());
	assert.equal(reading.windows[1]!.resetsAt, new Date(now + 120_000).toISOString());
	// The parser used by HTTP and IPC keeps kind, source and plan.
	assert.deepEqual(parseSubscriptionUsage(JSON.parse(JSON.stringify(reading))), reading);
});

test("an endpoint body without windows is no reading", () => {
	assert.equal(readingFromUsageBody({ plan_type: "plus", rate_limit: null }), null);
	assert.equal(readingFromUsageBody({ detail: "Unauthorized" }), null);
	assert.equal(readingFromUsageBody(null), null);
});

const line = (timestamp: string, limits: unknown) => JSON.stringify({ timestamp, type: "event_msg", payload: { type: "token_count", info: null, rate_limits: limits } });
const limits = (used: number, id: string | null = "codex") => ({
	limit_id: id, primary: { used_percent: used, window_minutes: 300, resets_at: 1796458206 },
	secondary: { used_percent: 4, window_minutes: 10080, resets_at: 1797045006 }, plan_type: "plus",
});

test("the newest Codex record in a log is read from its end, skipping model-specific limits", () => {
	const text = [
		line("2026-12-05T03:00:00.000Z", limits(10)),
		line("2026-12-05T03:17:39.246Z", limits(23)),
		line("2026-12-05T03:18:00.000Z", limits(90, "codex_other")),
		JSON.stringify({ timestamp: "2026-12-05T03:19:00.000Z", payload: { type: "token_count", rate_limits: null } }),
		"not json",
	].join("\n");
	const reading = newestCodexReading(text);
	assert.ok(reading);
	assert.equal(reading.source, "codex");
	assert.equal(reading.observedAt, "2026-12-05T03:17:39.246Z");
	assert.deepEqual(reading.windows.map((w) => [w.kind, w.utilization]), [["session", 23], ["week", 4]]);
	assert.equal(reading.plan, "plus");
});

test("readCodexUsage finds the newest reading across dated session folders", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sessions-"));
	try {
		const older = path.join(root, "2026", "12", "04");
		const newer = path.join(root, "2026", "12", "05");
		fs.mkdirSync(older, { recursive: true });
		fs.mkdirSync(newer, { recursive: true });
		fs.writeFileSync(path.join(older, "rollout-a.jsonl"), line("2026-12-04T10:00:00.000Z", limits(50)) + "\n");
		fs.writeFileSync(path.join(newer, "rollout-b.jsonl"), line("2026-12-05T10:00:00.000Z", limits(7)) + "\n");
		fs.writeFileSync(path.join(newer, "rollout-c.jsonl"), line("2026-12-05T11:00:00.000Z", null) + "\n");
		const reading = readCodexUsage(root);
		assert.equal(reading?.windows[0]?.utilization, 7);
		assert.equal(readCodexUsage(path.join(root, "missing")), null);
	} finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("profile: the section parser cleans the name and never takes the avatar stamp", () => {
	assert.deepEqual(parseProfileSettingsBody({ name: "  Haru   kili " }), { ok: true, settings: { name: "Haru kili" } });
	assert.deepEqual(parseProfileSettingsBody({ name: "   " }), { ok: true, settings: {} });
	assert.deepEqual(parseProfileSettingsBody({ name: "x", avatar: 5 }), { ok: true, settings: { name: "x" } });
	assert.equal(parseProfileSettingsBody({ name: 3 }).ok, false);
	assert.equal(parseProfileSettingsBody({ name: "a".repeat(61) }).ok, false);
	assert.equal(parseProfileSettingsBody([]).ok, false);
});

test("profile: the record keeps a valid avatar stamp and drops a bad one", () => {
	assert.deepEqual(sanitizeUserSettings({ version: 1, profile: { name: "A", avatar: 1765000000000 } })?.profile, { name: "A", avatar: 1765000000000 });
	assert.deepEqual(sanitizeUserSettings({ version: 1, profile: { avatar: -1 } })?.profile, {});
	assert.deepEqual(sanitizeUserSettings({ version: 1, profile: { avatar: "x", name: "B" } })?.profile, { name: "B" });
});

test("profile: only WebP bytes are accepted as an avatar", () => {
	const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56]);
	assert.equal(isWebp(webp), true);
	assert.equal(isWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0])), false);
	assert.equal(isWebp(new Uint8Array(4)), false);
});

const manifest = { apiVersion: 1, id: "demo", name: "Demo", version: "1.0.0", minAppVersion: "0.1.0", description: "A demo.", main: "main.js" };

test("plugin manifests carry an optional Chinese name and description", () => {
	const parsed = parsePluginManifest({ ...manifest, i18n: { zh: { name: "演示", description: "一个演示。" } } }, "demo", "1.0.0");
	assert.equal(pluginDisplayName(parsed, "zh"), "演示");
	assert.equal(pluginDisplayName(parsed, "en"), "Demo");
	assert.equal(pluginDisplayDescription(parsed, "zh"), "一个演示。");
	const partial = parsePluginManifest({ ...manifest, i18n: { zh: { name: "演示" } } }, "demo", "1.0.0");
	assert.equal(pluginDisplayDescription(partial, "zh"), "A demo.");
	assert.equal(pluginDisplayName(parsePluginManifest(manifest, "demo", "1.0.0"), "zh"), "Demo");
	assert.throws(() => parsePluginManifest({ ...manifest, i18n: { fr: { name: "x" } } }, "demo", "1.0.0"), /only "zh"/);
	assert.throws(() => parsePluginManifest({ ...manifest, i18n: { zh: { name: "" } } }, "demo", "1.0.0"), /nonempty/);
	assert.throws(() => parsePluginManifest({ ...manifest, i18n: [] }, "demo", "1.0.0"), /must be an object/);
});

test("every built-in plugin manifest parses with its Chinese text", () => {
	for (const id of ["coding-questions", "drawing-pad", "flashcards", "rich-code-blocks"]) {
		const raw = JSON.parse(fs.readFileSync(path.join("plugins", id, "manifest.json"), "utf8"));
		const parsed = parsePluginManifest(raw, id, "99.0.0");
		assert.notEqual(pluginDisplayName(parsed, "zh"), parsed.name, id);
		assert.ok(pluginDisplayDescription(parsed, "zh"), id);
	}
});

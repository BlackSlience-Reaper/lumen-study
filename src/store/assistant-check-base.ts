/**
 * The teaching assistant's last prompt per session, on disk
 * (core/assistant-check.ts AssistantCheckBaseStore). A check continues the
 * previous check's prompt to read it from the provider's prompt cache; kept
 * here, the first check after an app restart can still do that instead of
 * writing a fresh prompt.
 *
 *   <dir>/<chatId>.json   { "version": 1, "text", "lastId", "sentAt", "lifetimeMs" }
 *
 * Not a record: a missing, unreadable or malformed file reads as nothing
 * kept. Whether a kept prompt may still be continued (cache lifetime, the
 * message it ended at) is decided where it is used, never here.
 */

import fs from "node:fs";
import path from "node:path";
import { ASSISTANT_CHECK_BASE_DIR } from "../../config.ts";
import type { AssistantCheckBaseStore, AssistantPromptBase } from "../core/assistant-check.ts";
import { removeLeftoverTemps, writeFileAtomicSync } from "./atomic-write.ts";

const VERSION = 1;

function parseBase(text: string): AssistantPromptBase | undefined {
	const parsed = JSON.parse(text) as Partial<AssistantPromptBase> & { version?: unknown } | null;
	if (!parsed || parsed.version !== VERSION) return undefined;
	const { text: prompt, lastId, sentAt, lifetimeMs } = parsed;
	if (typeof prompt !== "string" || !prompt || typeof lastId !== "string" || !lastId) return undefined;
	if (typeof sentAt !== "number" || !Number.isFinite(sentAt) || typeof lifetimeMs !== "number" || !Number.isFinite(lifetimeMs) || lifetimeMs <= 0) return undefined;
	return { text: prompt, lastId, sentAt, lifetimeMs };
}

export function createAssistantCheckBaseStore(dir: string): AssistantCheckBaseStore {
	const fileOf = (chatId: string): string => {
		if (!/^[A-Za-z0-9_-]+$/.test(chatId)) throw new Error(`Invalid chat id: ${chatId}`);
		return path.join(/* turbopackIgnore: true */ dir, `${chatId}.json`);
	};
	return {
		read(chatId) {
			let text: string;
			try {
				text = fs.readFileSync(/* turbopackIgnore: true */ fileOf(chatId), "utf-8");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
				throw error;
			}
			try { return parseBase(text); }
			catch { return undefined; } // not JSON: nothing kept
		},
		write(chatId, base) {
			const file = fileOf(chatId);
			fs.mkdirSync(dir, { recursive: true });
			writeFileAtomicSync(file, JSON.stringify({ version: VERSION, ...base }));
		},
		remove(chatId) {
			try {
				const file = fileOf(chatId);
				fs.rmSync(file, { force: true });
				removeLeftoverTemps(file);
			} catch (error) {
				console.warn(`[store] could not remove the teaching assistant's kept prompt for ${chatId}:`, error);
			}
		},
	};
}

export const assistantCheckBaseStore = createAssistantCheckBaseStore(ASSISTANT_CHECK_BASE_DIR);

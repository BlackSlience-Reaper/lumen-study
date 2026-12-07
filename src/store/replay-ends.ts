/**
 * Claude Code replay ends on disk (core/ports.ts ReplayEndsStorage), so the
 * first replay after an app restart still reads what the session's earlier
 * replays wrote to the prompt cache. One small file for every session:
 *
 *   { "version": 1, "sessions": [["chat_a", [56, 81]], ["chat_b", [12]]] }
 *
 * Sessions are listed longest-idle first (the order the ends are dropped in).
 * A missing file, another version or a malformed entry reads as nothing
 * remembered; a file that is not JSON throws, for the caller to report.
 */

import fs from "node:fs";
import path from "node:path";
import type { ReplayEndsEntries, ReplayEndsStorage } from "../core/ports.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

const VERSION = 1;

function isEnd(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function replayEndsFileStorage(file: string): ReplayEndsStorage {
	return {
		load(): ReplayEndsEntries {
			let text: string;
			try {
				text = fs.readFileSync(/* turbopackIgnore: true */ file, "utf-8");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
				throw error;
			}
			const parsed = JSON.parse(text) as { version?: unknown; sessions?: unknown } | null;
			if (!parsed || parsed.version !== VERSION || !Array.isArray(parsed.sessions)) return [];
			return parsed.sessions.flatMap((entry: unknown): Array<[string, number[]]> => {
				if (!Array.isArray(entry) || entry.length !== 2) return [];
				const [sessionId, ends] = entry as [unknown, unknown];
				return typeof sessionId === "string" && sessionId && Array.isArray(ends) && ends.length > 0 && ends.every(isEnd) ? [[sessionId, ends]] : [];
			});
		},
		save(entries) {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			writeFileAtomicSync(file, JSON.stringify({ version: VERSION, sessions: entries }));
		},
	};
}

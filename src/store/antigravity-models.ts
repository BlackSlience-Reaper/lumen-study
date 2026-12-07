/**
 * The Antigravity CLI's last model list on disk (agent/antigravity/catalog.ts
 * AgyModelStorage), so saved model choices resolve after a restart before the
 * CLI has been run again. `[{ "id": "gemini-4-neon-high", "name": "Gemini 4
 * Neon (High)" }, …]`: ids and display names only, never secrets. A missing or
 * unreadable file reads as no list.
 */

import fs from "node:fs";
import path from "node:path";
import { writeFileAtomicSync } from "./atomic-write.ts";

type Row = { id: string; name: string };

export function antigravityModelsFileStorage(file: string): { load(): Row[]; save(rows: readonly Row[]): void } {
	return {
		load() {
			try {
				const value: unknown = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf-8"));
				if (!Array.isArray(value)) return [];
				return value.flatMap((row: unknown): Row[] => {
					const { id, name } = (row && typeof row === "object" ? row : {}) as { id?: unknown; name?: unknown };
					return typeof id === "string" && typeof name === "string" ? [{ id, name }] : [];
				});
			} catch {
				return [];
			}
		},
		save(rows) {
			fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
			writeFileAtomicSync(file, JSON.stringify(rows, null, "\t"));
		},
	};
}

import fs from "node:fs";

/**
 * How the usage readings (claude-code/usage.ts, subscription-usage.ts) replace
 * their files. The composition root (src/server/stores.ts) provides the store's
 * crash-safe writer, so this layer never imports a store. Without one (owner,
 * 2026-12-08) a reading is still saved, with a plain write.
 */
export type UsageFileWriter = (file: string, text: string) => void;

const WRITER_KEY = Symbol.for("lh.usage-file-writer");
type State = { write?: UsageFileWriter };
/** On globalThis: Next compiles each route entry separately, and they must share one copy. */
const state = (): State => ((globalThis as typeof globalThis & { [WRITER_KEY]?: State })[WRITER_KEY] ??= {});

/** The first call decides; later ones change nothing. */
export function configureUsageFileWriter(write: UsageFileWriter): void {
	state().write ??= write;
}

export function writeUsageFile(file: string, text: string): void {
	const write = state().write;
	if (write) write(file, text);
	else fs.writeFileSync(/* turbopackIgnore: true */ file, text);
}

/**
 * One-click import of an OpenCode Zen / Go key that the OpenCode CLI already
 * holds (owner decision, 2026-12-07): `opencode auth export <integration>`
 * prints the stored credential, and the key is copied into Lumen Study's
 * own key store as OPENCODE_API_KEY — from then on it is an ordinary saved
 * key. The plaintext never leaves the server.
 *
 * Desktop app only: the CLI and its credentials belong to the server's
 * machine and OS user, which a web/dev server may share with other visitors.
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { externalCliEnv } from "../core/auth-env.ts";
import type { AuthKeyStatus } from "../core/auth-keys.ts";
import { AuthStorageError } from "../store/auth.ts";
import { browserOnlyMode } from "./desktop-access.ts";
import { initAuthEnv, saveKey } from "./keys.ts";

export const OPENCODE_KEY_VAR = "OPENCODE_API_KEY";
/** OpenCode's integration IDs for Zen and Go, in lookup order. */
export const OPENCODE_INTEGRATIONS = ["opencode", "opencode-go"] as const;

export type OpenCodeImportCode = "desktop-only" | "not-found" | "no-credential" | "failed" | "storage";

type BinaryLookup = {
	env: Record<string, string | undefined>;
	platform: NodeJS.Platform;
	homeDir: string;
	isExecutable: (path: string) => boolean;
};

/** PATH first, then the CLI bundled with the OpenCode desktop app (Windows)
 * and OpenCode's own install directory. Direct spawn uses no shell, so a
 * `.cmd` shim does not count. */
export function resolveOpenCodeBinary({ env, platform, homeDir, isExecutable }: BinaryLookup): string | null {
	const paths = platform === "win32" ? path.win32 : path.posix;
	const candidates: string[] = [];
	const name = platform === "win32" ? "opencode.exe" : "opencode";
	for (const dir of (env.PATH ?? "").split(paths.delimiter).filter(Boolean)) candidates.push(paths.join(dir, name));
	candidates.push(paths.join(homeDir, ".opencode", "bin", name));
	if (platform === "win32") {
		// LOCALAPPDATA can be redirected for the server process; the home path is the fallback.
		const roots = new Set([env.LOCALAPPDATA, paths.join(homeDir, "AppData", "Local")].filter((dir): dir is string => !!dir));
		for (const root of roots) candidates.push(paths.join(root, "Programs", "@opencodedesktop", "resources", "opencode-cli.exe"));
	} else {
		candidates.push(paths.join(homeDir, ".local", "bin", name), "/opt/homebrew/bin/opencode", "/usr/local/bin/opencode");
	}
	return candidates.find((candidate) => paths.isAbsolute(candidate) && isExecutable(candidate)) ?? null;
}

function isExecutableFile(filePath: string): boolean {
	try {
		fs.accessSync(filePath, fs.constants.X_OK);
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

export function getOpenCodeBinary(): string | null {
	return resolveOpenCodeBinary({ env: process.env, platform: process.platform, homeDir: os.homedir(), isExecutable: isExecutableFile });
}

/** Whether Settings should offer the import: desktop app with a runnable CLI. */
export function openCodeImportAvailable(desktop = () => !browserOnlyMode(), binary = getOpenCodeBinary): boolean {
	return desktop() && binary() !== null;
}

/** The key in one `opencode auth export` output: an API-key credential of the
 * asked integration, the active one first. Anything else is "no key". */
export function pickOpenCodeKey(stdout: string, integrationID: string): string | undefined {
	let value: unknown;
	try { value = JSON.parse(stdout); } catch { return undefined; }
	if (!Array.isArray(value)) return undefined;
	const keys: { key: string; active: boolean }[] = [];
	for (const entry of value) {
		if (!entry || typeof entry !== "object") continue;
		const { integrationID: id, active, value: credential } = entry as Record<string, unknown>;
		if (id !== integrationID || !credential || typeof credential !== "object") continue;
		const { type, key } = credential as Record<string, unknown>;
		if (type === "key" && typeof key === "string" && key.trim()) keys.push({ key: key.trim(), active: active === true });
	}
	return (keys.find((entry) => entry.active) ?? keys[0])?.key;
}

export type OpenCodeExport = (binary: string, integrationID: string) => Promise<string | undefined>;

/** Runs the export for one integration. A normal non-zero exit means the CLI
 * has nothing to export for it; a timeout or spawn failure rejects. */
const runExport: OpenCodeExport = (binary, integrationID) => new Promise((resolve, reject) => {
	execFile(binary, ["auth", "export", integrationID], {
		cwd: os.tmpdir(), env: externalCliEnv(), windowsHide: true, timeout: 20_000, killSignal: "SIGKILL", maxBuffer: 262_144,
	}, (error, stdout) => {
		if (!error) resolve(stdout);
		else if (typeof error.code === "number" && !error.killed) resolve(undefined);
		else reject(error);
	});
});

export type OpenCodeImportResult = { ok: true; status: AuthKeyStatus } | { ok: false; code: OpenCodeImportCode; error: string };

const MESSAGES: Record<OpenCodeImportCode, string> = {
	"desktop-only": "Import from the Lumen Study desktop app, or paste the key.",
	"not-found": "OpenCode was not found on this machine.",
	"no-credential": "OpenCode has no saved Zen or Go key. Sign in to Zen or Go in OpenCode first.",
	failed: "The key could not be read from OpenCode. Try again, or paste the key.",
	storage: "Authorization storage is unavailable. No changes were saved.",
};
const refused = (code: OpenCodeImportCode, error = MESSAGES[code]): OpenCodeImportResult => ({ ok: false, code, error });

export async function importOpenCodeKey(
	binary: () => string | null = getOpenCodeBinary,
	exportCredential: OpenCodeExport = runExport,
	save: typeof saveKey = saveKey,
): Promise<OpenCodeImportResult> {
	const executable = binary();
	if (!executable) return refused("not-found");
	// Provenance first: the child must not receive keys injected by this store.
	initAuthEnv();
	let key: string | undefined;
	try {
		for (const integrationID of OPENCODE_INTEGRATIONS) {
			const stdout = await exportCredential(executable, integrationID);
			key = stdout === undefined ? undefined : pickOpenCodeKey(stdout, integrationID);
			if (key) break;
		}
	} catch {
		return refused("failed");
	}
	if (!key) return refused("no-credential");
	try {
		const result = save(OPENCODE_KEY_VAR, key);
		return result.ok ? result : refused("failed", result.error);
	} catch (error) {
		if (!(error instanceof AuthStorageError)) throw error;
		return refused("storage");
	}
}

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const STATUS: Record<OpenCodeImportCode, number> = { "desktop-only": 403, "not-found": 404, "no-credential": 404, failed: 502, storage: 500 };

/** POST /api/keys/opencode-import. The response carries the masked status row only. */
export async function openCodeImportResponse(
	request: Request,
	desktop = () => !browserOnlyMode(),
	run: () => Promise<OpenCodeImportResult> = importOpenCodeKey,
): Promise<Response> {
	if (request.method !== "POST") return Response.json({ error: "Unsupported method." }, { status: 405, headers: HEADERS });
	const result = desktop() ? await run() : refused("desktop-only");
	if (!result.ok) return Response.json({ error: result.error, code: result.code }, { status: STATUS[result.code], headers: HEADERS });
	return Response.json({ status: result.status }, { headers: HEADERS });
}

import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { externalCliEnv } from "../../core/auth-env.ts";
import { ANTIGRAVITY_MINIMUM_VERSION, type AntigravityStatus } from "../../core/contracts/antigravity.ts";
import { getAgyBinary } from "./binary.ts";

export type RunAgy = (binary: string, args: string[], timeout: number, maxBuffer?: number) => Promise<string>;

/** The environment of every agy process Lumen Study starts. External CLIs own
 * their authentication: Lumen Study's saved keys are never passed.
 *
 * On Windows the CLI's own self-update is switched off (owner's choice,
 * 2026-12-12). Its first run after its 15-minute update interval starts a
 * detached `agy --bg-updater`, which runs `agy --version` in a console it does
 * not hide, so a terminal window flashed whenever the app opened or refreshed
 * models. `windowsHide` cannot reach that grandchild. A terminal `agy` still
 * updates itself, and `agy update` updates by hand. The CLI takes only the
 * exact value "true": "1" leaves its self-update on (checked in agy 1.5.30). */
export function agyCliEnv(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = externalCliEnv()): NodeJS.ProcessEnv {
	return platform === "win32" ? { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" } : env;
}

/** One bounded, shell-less CLI command in an empty-ish directory. */
export const runAgy: RunAgy = (binary, args, timeout, maxBuffer = 65_536) => new Promise((resolve, reject) => {
	execFile(binary, args, { cwd: tmpdir(), env: agyCliEnv(), windowsHide: true, timeout, killSignal: "SIGKILL", maxBuffer },
		(error, stdout) => error ? reject(error) : resolve(stdout));
});

export async function inspectAgyInstallation(findBinary: () => string | null = getAgyBinary, run: RunAgy = runAgy): Promise<AntigravityStatus> {
	const base = { version: null, minimumVersion: ANTIGRAVITY_MINIMUM_VERSION };
	const binary = findBinary();
	if (!binary) return { ...base, state: "not-found" };
	try {
		// Expose only a version, never arbitrary CLI output or an absolute path.
		const match = /^(\d+)\.(\d+)\.(\d+)$/.exec((await run(binary, ["--version"], 5_000, 4_096)).trim());
		if (!match) return { ...base, state: "version-unchecked" };
		const parts = match.slice(1).map(Number);
		if (!parts.every(Number.isSafeInteger)) return { ...base, state: "version-unchecked" };
		const minimum = ANTIGRAVITY_MINIMUM_VERSION.split(".").map(Number);
		const differing = parts.findIndex((part, index) => part !== minimum[index]);
		const meetsMinimum = differing === -1 || parts[differing]! > minimum[differing]!;
		return { ...base, version: parts.join("."), state: meetsMinimum ? "meets-minimum" : "update-required" };
	} catch {
		return { ...base, state: "version-unchecked" };
	}
}

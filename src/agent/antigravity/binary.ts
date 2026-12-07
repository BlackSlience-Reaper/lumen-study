import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

type BinaryLookup = {
	env: Record<string, string | undefined>;
	platform: NodeJS.Platform;
	homeDir: string;
	cwd?: string;
	isExecutable: (path: string) => boolean;
};

/** PATH first, then where Google's installer puts the CLI: `%LOCALAPPDATA%\agy\bin`
 * on Windows, `~/.local/bin` elsewhere. Desktop launch environments often lack
 * the PATH entry the installer adds for terminals. Direct spawn uses no shell. */
export function resolveAgyBinary({ env, platform, homeDir, cwd = process.cwd(), isExecutable }: BinaryLookup): string | null {
	const paths = platform === "win32" ? path.win32 : path.posix;
	const name = platform === "win32" ? "agy.exe" : "agy";
	const knownDirs = platform === "win32"
		// LOCALAPPDATA can be redirected for the server process; the home path is the fallback.
		? [...new Set([env.LOCALAPPDATA, paths.join(homeDir, "AppData", "Local")].filter((dir): dir is string => !!dir))].map((dir) => paths.join(dir, "agy", "bin"))
		: [paths.join(homeDir, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
	const pathDirs = (env.PATH ?? "").split(paths.delimiter).filter(Boolean);
	for (const dir of [...pathDirs, ...knownDirs]) {
		// Discovery is relative to the server cwd; every later spawn must receive the same absolute identity.
		const candidate = paths.resolve(cwd, dir, name);
		if (isExecutable(candidate)) return candidate;
	}
	return null;
}

function isExecutableFile(filePath: string): boolean {
	try {
		fs.accessSync(filePath, fs.constants.X_OK);
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

export function getAgyBinary(): string | null {
	return resolveAgyBinary({ env: process.env, platform: process.platform, homeDir: os.homedir(), isExecutable: isExecutableFile });
}

/**
 * precheck-plugin-package.ts — the registry's pre-signing check for a
 * community plugin package (docs/lumen-hub-spec-v2.md §3.2).
 *
 * The build repo's `stage` job checks out this repo at a pinned tag and runs
 * this on the already-extracted package (the contents that become
 * `<plugins>/<id>/dist/`). It runs the host's own package check
 * (src/server/plugin-package.ts, the code snapshot() uses), then a stricter
 * layer that rejects what the host would silently ignore, so the signed
 * package is exactly what the host loads:
 *   - any directory other than assets/ at the root, and a root `data` entry;
 *   - any name the host's safe-segment rule skips (e.g. `.env`);
 *   - any symlink or non-regular file anywhere;
 *   - a reserved core plugin id (core-plugins.json);
 *   - a missing root LICENSE or README.md;
 *   - with --previous-version, a manifest version not strictly greater.
 * The host check uses id = manifest.json `id` and
 * appVersion = package.json `lhUpstreamVersion ?? version`.
 *
 * CLI (cwd anywhere; paths resolve from this file):
 *   tsx scripts/precheck-plugin-package.ts <package-dir> [--previous-version x.y.z]
 *     → one JSON report on stdout: {ok, errors, manifest, files:[{path,size,sha256}], revision};
 *       exit 0 when ok, 1 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readPluginPackage, safeSegment } from "../src/server/plugin-package.ts";
import type { PluginManifest } from "../src/core/plugins.ts";

export interface PrecheckFile { path: string; size: number; sha256: string }
export interface PrecheckReport {
	ok: boolean;
	errors: string[];
	/** The manifest as the host parsed it; null when the host check failed. */
	manifest: PluginManifest | null;
	/** Regular files at the root and under assets/, sorted by path; when ok,
	 * exactly the files the host loads. Rejected entries are not listed. */
	files: PrecheckFile[];
	/** The host's package revision; null when the host check failed. */
	revision: string | null;
}
export interface PrecheckOptions {
	appVersion: string;
	reservedIds: readonly string[];
	previousVersion?: string;
}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Positive when a > b; both must match x.y.z. */
function compareVersions(a: string, b: string): number {
	const x = a.split(".").map(Number), y = b.split(".").map(Number);
	for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
	return 0;
}

/** Walk the tree without following links; one error per entry the host would
 * ignore or refuse. Rejected directories are reported once, not descended. */
function strictWalk(directory: string, errors: string[], files: PrecheckFile[]): void {
	function walk(relative: string): void {
		let names: string[];
		try { names = fs.readdirSync(path.join(directory, relative)).sort(); }
		catch (e) { errors.push(`Cannot read directory ${relative || "."}: ${errorText(e)}`); return; }
		for (const name of names) {
			const file = relative ? `${relative}/${name}` : name;
			const stat = fs.lstatSync(path.join(directory, file));
			if (stat.isSymbolicLink()) errors.push(`Symlinks are not allowed: ${file}`);
			else if (!safeSegment(name)) errors.push(`Unsafe file name (the host would skip it): ${file}`);
			else if (!relative && name === "data") errors.push("A root data entry is not allowed (the host would skip it)");
			else if (stat.isDirectory()) {
				if (!relative && name !== "assets") errors.push(`Only the assets/ directory is allowed (the host would skip it): ${file}/`);
				else walk(file);
			} else if (stat.isFile()) {
				const bytes = fs.readFileSync(path.join(directory, file));
				files.push({ path: file, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
			} else errors.push(`Not a regular file: ${file}`);
		}
	}
	walk("");
}

export function precheckPluginPackage(directory: string, options: PrecheckOptions): PrecheckReport {
	const errors: string[] = [];
	const files: PrecheckFile[] = [];
	let manifest: PluginManifest | null = null, revision: string | null = null;
	// The id comes from manifest.json itself; unreadable or invalid JSON is
	// reported once, by the host check below.
	let raw: Record<string, unknown> = {};
	try {
		const value: unknown = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
		if (value && typeof value === "object" && !Array.isArray(value)) raw = value as Record<string, unknown>;
	} catch { /* host check reports it */ }
	const id = typeof raw.id === "string" ? raw.id : "";
	try {
		const contents = readPluginPackage(directory, id, options.appVersion);
		manifest = contents.manifest; revision = contents.revision;
	} catch (e) { errors.push(errorText(e)); }
	let root: fs.Stats | undefined;
	try { root = fs.lstatSync(directory); } catch { /* host check reports it */ }
	if (root?.isDirectory() && !root.isSymbolicLink()) {
		strictWalk(directory, errors, files);
		for (const required of ["LICENSE", "README.md"]) if (!files.some(f => f.path === required)) errors.push(`Missing required root file: ${required}`);
	}
	if (options.reservedIds.includes(id)) errors.push(`Plugin id ${id} is reserved for a core plugin`);
	if (options.previousVersion !== undefined && typeof raw.version === "string" && VERSION.test(raw.version) && compareVersions(raw.version, options.previousVersion) <= 0) {
		errors.push(`Version ${raw.version} must be greater than the previous version ${options.previousVersion}`);
	}
	files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	return { ok: errors.length === 0, errors, manifest, files, revision };
}

// ---------------------------------------------------------------------------
// CLI (thin: parse args, read the repo's own config, run the check, print)
// ---------------------------------------------------------------------------

const USAGE = "usage: precheck-plugin-package.ts <package-dir> [--previous-version x.y.z]";

export function main(argv: string[]): number {
	const print = (report: PrecheckReport) => { process.stdout.write(`${JSON.stringify(report, null, "\t")}\n`); return report.ok ? 0 : 1; };
	const usage = (error: string) => print({ ok: false, errors: [error, USAGE], manifest: null, files: [], revision: null });
	const positional: string[] = [];
	let previousVersion: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--previous-version") {
			previousVersion = argv[++i];
			if (previousVersion === undefined || !VERSION.test(previousVersion)) return usage("--previous-version needs an x.y.z version");
		} else if (argv[i]!.startsWith("--")) return usage(`Unknown option: ${argv[i]}`);
		else positional.push(argv[i]!);
	}
	if (positional.length !== 1) return usage("Expected exactly one package directory");
	const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
	const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { version: string; lhUpstreamVersion?: string };
	const reservedIds = JSON.parse(fs.readFileSync(path.join(repoRoot, "core-plugins.json"), "utf8")) as string[];
	return print(precheckPluginPackage(path.resolve(positional[0]!), {
		appVersion: pkg.lhUpstreamVersion ?? pkg.version, reservedIds, ...(previousVersion !== undefined ? { previousVersion } : {}),
	}));
}

const invokedAsCli = process.argv[1] != null && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedAsCli) process.exitCode = main(process.argv.slice(2));

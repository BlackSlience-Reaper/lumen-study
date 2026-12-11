/**
 * The registry precheck (scripts/precheck-plugin-package.ts) and the package
 * reader it shares with the host (src/server/plugin-package.ts).
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createPluginHost } from "../src/server/plugin-host.ts";
import { readPluginPackage } from "../src/server/plugin-package.ts";
import { precheckPluginPackage, type PrecheckReport } from "../scripts/precheck-plugin-package.ts";

const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const script = path.join(repoRoot, "scripts", "precheck-plugin-package.ts");
const reservedIds = JSON.parse(fs.readFileSync(path.join(repoRoot, "core-plugins.json"), "utf8")) as string[];
const options = { appVersion: "0.7.0", reservedIds };
// Keep the resolved file URL: node --import reads a raw "D:\..." path as a URL scheme on Windows.
const tsxImport = import.meta.resolve("tsx");

function temp(t: TestContext): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-precheck-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	return root;
}
function write(directory: string, files: Record<string, string>): string {
	fs.mkdirSync(directory, { recursive: true });
	for (const [file, content] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
		fs.writeFileSync(path.join(directory, file), content);
	}
	return directory;
}
const manifest = (extra: Record<string, unknown> = {}) => JSON.stringify({ apiVersion: 1, id: "example", name: "Example", version: "1.2.0", minAppVersion: "0.3.0", main: "main.js", ...extra });
const valid = (extra: Record<string, unknown> = {}) => ({
	"manifest.json": manifest(extra), "main.js": "export const v = 1;", "LICENSE": "MIT", "README.md": "# Example",
	"assets/icon.svg": "<svg/>", "assets/sub/x.txt": "x",
});
/** A package with every kind of entry the host silently ignores. */
const withIgnoredExtras = { ...valid(), ".env": "SECRET", "data/private.json": "{}", "src/index.ts": "source" };
// Captured from the host before snapshot() was split; the hash must never change.
const GOLDEN_REVISION = "fd28b75b26eb11c1879763c668ea15d70b4cff170238eb9897f6d5ed95c8d445";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function run(args: string[]) {
	const result = spawnSync(process.execPath, ["--import", tsxImport, script, ...args], { cwd: repoRoot, encoding: "utf8", timeout: 60_000 });
	return { status: result.status, report: JSON.parse(result.stdout) as PrecheckReport, stderr: result.stderr };
}
/** Exactly one error, matching the pattern. */
function rejects(report: PrecheckReport, pattern: RegExp): void {
	assert.equal(report.ok, false);
	assert.equal(report.errors.length, 1, report.errors.join("\n"));
	assert.match(report.errors[0]!, pattern);
}

test("host snapshot of a package with ignored extras is unchanged by the split", async t => {
	const root = temp(t);
	const plugins = path.join(root, "plugins");
	const dist = write(path.join(plugins, "example", "dist"), withIgnoredExtras);
	const host = createPluginHost({ directory: plugins, appVersion: "0.7.0", createServices() { throw new Error("no services"); } });
	t.after(() => host.dispose());
	await host.initialize();
	const [info] = host.list();
	assert.equal(info!.status, "disabled");
	assert.equal(info!.error, undefined);
	assert.equal(info!.manifest!.version, "1.2.0");
	assert.equal(info!.revision, GOLDEN_REVISION);
	const contents = readPluginPackage(dist, "example", "0.7.0");
	assert.equal(contents.revision, GOLDEN_REVISION);
	assert.deepEqual([...contents.files.keys()], ["LICENSE", "README.md", "assets/icon.svg", "assets/sub/x.txt", "main.js", "manifest.json"]);
	assert.ok(Object.isFrozen(contents.manifest));
});

test("shared reader keeps the host's errors", t => {
	const root = temp(t);
	const missingEntry = write(path.join(root, "a"), { ...valid(), "main.js": "" });
	fs.unlinkSync(path.join(missingEntry, "main.js"));
	assert.throws(() => readPluginPackage(missingEntry, "example", "0.7.0"), /^Error: Missing plugin entry: main\.js$/);
	assert.throws(() => readPluginPackage(write(path.join(root, "b"), valid()), "other", "0.7.0"), /Plugin id must match its lowercase-hyphen folder name/);
	assert.throws(() => readPluginPackage(write(path.join(root, "c"), valid({ minAppVersion: "0.8.0" })), "example", "0.7.0"), /Requires Lumen Study 0\.8\.0 or newer/);
	assert.throws(() => readPluginPackage(path.join(root, "absent"), "example", "0.7.0"), /ENOENT/);
});

test("a valid package passes with manifest, sorted file hashes and the host revision", t => {
	const dir = write(path.join(temp(t), "pkg"), valid());
	const report = precheckPluginPackage(dir, options);
	assert.deepEqual(report.errors, []);
	assert.equal(report.ok, true);
	assert.equal(report.manifest!.id, "example");
	assert.equal(report.revision, readPluginPackage(dir, "example", "0.7.0").revision);
	assert.deepEqual(report.files.map(f => f.path), ["LICENSE", "README.md", "assets/icon.svg", "assets/sub/x.txt", "main.js", "manifest.json"]);
	assert.deepEqual(report.files.find(f => f.path === "main.js"), { path: "main.js", size: 19, sha256: sha256("export const v = 1;") });
});

test("strict layer rejects what the host would silently ignore", t => {
	const root = temp(t);
	const cases: [Record<string, string>, RegExp][] = [
		[{ "src/index.ts": "source" }, /^Only the assets\/ directory is allowed .*: src\/$/],
		[{ "data/private.json": "{}" }, /root data entry/],
		[{ "data": "file" }, /root data entry/],
		[{ ".env": "SECRET" }, /^Unsafe file name .*: \.env$/],
		[{ "assets/.hidden": "x" }, /^Unsafe file name .*: assets\/\.hidden$/],
		[{ "assets/-dir/x.txt": "x" }, /^Unsafe file name .*: assets\/-dir$/],
	];
	for (const [index, [extra, pattern]] of cases.entries()) {
		const dir = write(path.join(root, String(index)), { ...valid(), ...extra });
		assert.doesNotThrow(() => readPluginPackage(dir, "example", "0.7.0"), "the host itself accepts it");
		const report = precheckPluginPackage(dir, options);
		rejects(report, pattern);
		assert.ok(report.revision, "the host check still ran and passed");
	}
});

test("strict layer rejects symlinks anywhere, even where the host never looks", t => {
	const root = temp(t);
	const outside = write(path.join(root, "outside"), { "x.txt": "x" });
	for (const where of ["assets/linked", "src/linked", "linked"]) {
		const dir = write(path.join(root, where.replace(/\//g, "-")), valid());
		fs.mkdirSync(path.dirname(path.join(dir, where)), { recursive: true });
		try { fs.symlinkSync(outside, path.join(dir, where), "junction"); }
		catch (e) { t.skip(`cannot create links here: ${(e as Error).message}`); return; }
		const report = precheckPluginPackage(dir, options);
		assert.equal(report.ok, false);
		if (where === "src/linked") rejects(report, /^Only the assets\/ directory is allowed/);
		else assert.ok(report.errors.some(e => e === `Symlinks are not allowed: ${where}`), report.errors.join("\n"));
	}
});

test("strict layer rejects non-regular files", { skip: process.platform === "win32" && "no FIFOs on Windows" }, t => {
	const dir = write(path.join(temp(t), "pkg"), valid());
	execFileSync("mkfifo", [path.join(dir, "assets", "pipe")]);
	const report = precheckPluginPackage(dir, options);
	assert.equal(report.ok, false);
	assert.ok(report.errors.includes("Not a regular file: assets/pipe"), report.errors.join("\n"));
});

test("reserved core ids, missing LICENSE/README and a too-new minAppVersion are rejected; all errors are listed", t => {
	const root = temp(t);
	for (const id of reservedIds) rejects(precheckPluginPackage(write(path.join(root, id), valid({ id })), options), new RegExp(`^Plugin id ${id} is reserved`));
	for (const file of ["LICENSE", "README.md"]) {
		const dir = write(path.join(root, `no-${file}`), valid());
		fs.unlinkSync(path.join(dir, file));
		rejects(precheckPluginPackage(dir, options), new RegExp(`^Missing required root file: ${file}$`));
	}
	const newer = precheckPluginPackage(write(path.join(root, "newer"), valid({ minAppVersion: "0.7.1" })), options);
	rejects(newer, /^Requires Lumen Study 0\.7\.1 or newer$/);
	assert.equal(newer.manifest, null);
	assert.equal(newer.revision, null);
	assert.equal(precheckPluginPackage(write(path.join(root, "same"), valid({ minAppVersion: "0.7.0" })), options).ok, true);
	const many = write(path.join(root, "many"), { ...valid({ id: "flashcards" }), ".env": "x", "src/a.ts": "a" });
	fs.unlinkSync(path.join(many, "LICENSE"));
	assert.equal(precheckPluginPackage(many, options).errors.length, 4);
});

test("CLI prints only the JSON report, uses package.json's compat version and checks --previous-version", t => {
	const root = temp(t);
	const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { version: string; lhUpstreamVersion?: string };
	const appVersion = pkg.lhUpstreamVersion ?? pkg.version;
	const dir = write(path.join(root, "pkg"), valid({ minAppVersion: appVersion }));
	const ok = run([dir]);
	assert.equal(ok.status, 0, ok.stderr);
	assert.equal(ok.report.ok, true);
	assert.equal(ok.report.revision, readPluginPackage(dir, "example", appVersion).revision);
	const [major, minor, patch] = appVersion.split(".").map(Number);
	const tooNew = run([write(path.join(root, "too-new"), valid({ minAppVersion: `${major}.${minor}.${patch! + 1}` }))]);
	assert.equal(tooNew.status, 1);
	rejects(tooNew.report, /^Requires Lumen Study/);
	assert.equal(run([dir, "--previous-version", "1.1.9"]).status, 0);
	for (const previous of ["1.2.0", "1.10.0", "2.0.0"]) {
		const result = run([dir, "--previous-version", previous]);
		assert.equal(result.status, 1);
		rejects(result.report, new RegExp(`^Version 1\\.2\\.0 must be greater than the previous version ${previous.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
	}
	for (const args of [[], [dir, dir], [dir, "--previous-version"], [dir, "--previous-version", "1.2"], [dir, "--bogus"]]) {
		const result = run(args);
		assert.equal(result.status, 1, args.join(" "));
		assert.equal(result.report.ok, false);
		assert.match(result.report.errors.at(-1)!, /^usage:/);
	}
});

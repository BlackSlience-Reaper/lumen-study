/**
 * The final release gate (scripts/verify-release.ts) — pure-function tests
 * plus CLI end-to-end runs, all offline against fixtures. The expected asset
 * names asserted here are the GitHub asset names verified against the INSTALLED
 * app-builder-lib 26.16.1 (see the script header for the derivation):
 * 3 assets — the Windows NSIS installer, its blockmap, and the latest.yml
 * feed. A tag release is Windows-only; macOS/Linux installers are manual
 * rehearsal artifacts and must never appear on the draft.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import {
	checkVersion, expectedAssets, feedExpectations, isPlainAssetName, normalizeReleasePages,
	parseReleases, selectDraft, verifyAssets, verifyConfigAssumptions, verifyMetadataFiles,
	type ReleaseAsset, type ReleaseRecord,
} from "../scripts/verify-release.ts";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const script = path.join(repoRoot, "scripts", "verify-release.ts");
const VERSION = "0.2.0";
const TAG = `v${VERSION}`;

/** A base64-looking sha512 (the gate checks shape, not the actual digest). */
const sha512 = (seed: string) => Buffer.from(seed.padEnd(64, "0")).toString("base64");

function asset(id: number, name: string, overrides: Partial<ReleaseAsset> = {}): ReleaseAsset {
	return { id, name, size: 5000, state: "uploaded", ...overrides };
}

/** What a three-platform release used to upload besides the Windows set.
 *  None of these may be on a draft any more. */
const formerMacLinuxAssets = (version: string) => [
	`Lumen-Study-${version}-arm64.dmg`,
	`Lumen-Study-${version}-arm64.dmg.blockmap`,
	`Lumen-Study-${version}-arm64-mac.zip`,
	`Lumen.Study-${version}-arm64-mac.zip.blockmap`,
	`Lumen-Study-${version}-x86_64.AppImage`,
	`Lumen-Study-${version}-amd64.deb`,
	"latest-mac.yml",
	"latest-linux.yml",
];

/** The complete, healthy 3-asset Windows draft for a version. */
function healthyRelease(version: string, tagForm: "v" | "bare" = "v"): ReleaseRecord {
	const e = expectedAssets(version);
	return {
		id: 42,
		tag_name: tagForm === "v" ? `v${version}` : version,
		draft: true,
		assets: e.files.map((name, index) => asset(1000 + index, name)),
	};
}

/** The update feed (latest.yml) exactly as app-builder-lib writes it. */
function healthyFeeds(version: string, release: ReleaseRecord): Record<string, string> {
	const byName = new Map(release.assets.map((entry) => [entry.name, entry]));
	const feeds: Record<string, string> = {};
	for (const expectation of feedExpectations(expectedAssets(version))) {
		const files = expectation.urls.map((url) => {
			const found = byName.get(url);
			assert.ok(found, `fixture needs ${url}`);
			return `  - url: ${url}\n    sha512: ${sha512(url)}\n    size: ${found.size}\n`;
		});
		const first = expectation.urls[0]!;
		feeds[expectation.file] =
			`version: ${version}\nfiles:\n${files.join("")}` +
			`path: ${first}\nsha512: ${sha512(first)}\nreleaseDate: '2026-10-13T09:37:13.265Z'\n`;
	}
	return feeds;
}

describe("release gate — expected asset inventory", () => {
	it("is exactly the 3 verified Windows builder outputs for the version", () => {
		const expected = expectedAssets(VERSION);
		assert.deepEqual(expected.files, [
			"Lumen-Study-0.2.0-x64-setup.exe",
			"Lumen-Study-0.2.0-x64-setup.exe.blockmap",
			"latest.yml",
		]);
		assert.deepEqual(expected.win, { exe: "Lumen-Study-0.2.0-x64-setup.exe", feed: "latest.yml" });
		// A tag release is Windows-only: there is no mac/linux expectation left
		// to satisfy, optional or otherwise.
		assert.deepEqual(Object.keys(expected).sort(), ["files", "version", "win"]);
		for (const name of formerMacLinuxAssets(VERSION)) {
			assert.equal(expected.files.includes(name), false, name);
		}
	});

	it("expects exactly one update feed, latest.yml, referencing only the installer", () => {
		assert.deepEqual(feedExpectations(expectedAssets(VERSION)), [
			{ file: "latest.yml", urls: ["Lumen-Study-0.2.0-x64-setup.exe"] },
		]);
	});

	it("accepts plain semver versions and nothing else", () => {
		assert.ok(checkVersion("1.2.3").ok);
		assert.ok(checkVersion("1.2.3-beta.1").ok);
		assert.ok(!checkVersion("1.2").ok);
		assert.ok(!checkVersion("0.2.0 ; rm -rf").ok);
		assert.ok(!checkVersion(undefined).ok);
	});
});

describe("release gate — release-list parsing", () => {
	it("flattens gh --paginate --slurp pages and accepts a plain array", () => {
		const release = healthyRelease(VERSION);
		const paged = normalizeReleasePages([[release], [], [release]]);
		assert.ok(paged.ok);
		assert.deepEqual(paged.releases, [release, release]);
		const plain = normalizeReleasePages([release]);
		assert.ok(plain.ok);
		assert.deepEqual(plain.releases, [release]);
	});

	it("fails closed on a non-array document", () => {
		assert.ok(!normalizeReleasePages({ message: "Bad credentials" }).ok);
	});

	it("rejects malformed release entries and assets", () => {
		const bad = [{ id: 1, tag_name: "v0.2.0", draft: "yes", assets: [] }];
		assert.ok(!parseReleases(bad).ok);
		const badAssets = [{ id: 1, tag_name: "v0.2.0", draft: true, assets: [{ id: 1, name: "x", size: 1, state: "" }] }];
		assert.ok(!parseReleases(badAssets).ok);
		assert.ok(parseReleases([healthyRelease(VERSION)]).ok);
	});
});

describe("release gate — draft selection (fail-closed, existing tag matching)", () => {
	it("selects the single draft carrying the v-tag", () => {
		const selection = selectDraft([healthyRelease(VERSION)], TAG, VERSION);
		assert.ok(selection.ok && selection.release.id === 42 && selection.warnings.length === 0);
	});

	it("still matches the legacy unprefixed tag form but reports the hazard", () => {
		const selection = selectDraft([healthyRelease(VERSION, "bare")], TAG, VERSION);
		assert.ok(selection.ok);
		assert.equal(selection.warnings.length, 1);
		assert.match(selection.warnings[0]!, /unprefixed tag "0.2.0"/);
		assert.match(selection.warnings[0]!, /SECOND draft/);
	});

	it("fails when nothing matches", () => {
		const selection = selectDraft([healthyRelease("0.1.0")], TAG, VERSION);
		assert.ok(!selection.ok);
		assert.match(selection.errors.join("\n"), /no release matches/);
	});

	it("fails when the match is already published — never modifies it", () => {
		const published = { ...healthyRelease(VERSION), draft: false };
		const selection = selectDraft([published], TAG, VERSION);
		assert.ok(!selection.ok);
		assert.match(selection.errors.join("\n"), /already published/);
	});

	it("fails on ambiguous v-tag + bare-version drafts", () => {
		const selection = selectDraft([healthyRelease(VERSION), healthyRelease(VERSION, "bare")], TAG, VERSION);
		assert.ok(!selection.ok);
		assert.match(selection.errors.join("\n"), /2 releases match/);
	});
});

describe("release gate — packaging-config drift guard", () => {
	const yaml = require("js-yaml") as { load(source: string): unknown };
	const realConfig = yaml.load(fs.readFileSync(path.join(repoRoot, "electron-builder.yml"), "utf8"));
	const realPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));

	it("accepts the repository's real configuration", () => {
		const verdict = verifyConfigAssumptions(realConfig, realPkg);
		assert.ok(verdict.ok, JSON.stringify(verdict, null, 2));
	});

	const drifts: Array<[string, (config: Record<string, unknown>) => void]> = [
		["win artifactName", (config) => { (config.win as Record<string, unknown>).artifactName = "${productName}-${version}-setup.${ext}"; }],
		["top-level artifactName", (config) => { config.artifactName = "${name}-${version}.${ext}"; }],
		["productName", (config) => { config.productName = "LearnHarness"; }],
		["win target", (config) => { (config.win as Record<string, unknown>).target = [{ target: "appx", arch: ["x64"] }]; }],
		["win target architecture", (config) => { (config.win as Record<string, unknown>).target = [{ target: "nsis", arch: ["x64", "arm64"] }]; }],
		["a missing win section", (config) => { delete config.win; }],
		["publish provider", (config) => { config.publish = [{ provider: "github", releaseType: "prerelease" }]; }],
		["a missing publish block", (config) => { delete config.publish; }],
		["package name", () => { /* pkg checked below */ }],
	];
	for (const [label, mutate] of drifts) {
		it(`fails when ${label} drifts (expectations must be re-derived)`, () => {
			const config = structuredClone(realConfig) as Record<string, unknown>;
			mutate(config);
			const pkg = label === "package name" ? { ...realPkg, name: "other" } : realPkg;
			const verdict = verifyConfigAssumptions(config, pkg);
			assert.ok(!verdict.ok);
			assert.match(verdict.errors.join("\n"), /expected names no longer hold|would not land in the draft|no longer "lumen-study"|productName is |win section missing/);
		});
	}

	// The mac/linux sections only feed manual rehearsal and local builds; no
	// asset name on a release derives from them, so they cannot fail the gate.
	const unrelated: Array<[string, (config: Record<string, unknown>) => void]> = [
		["mac artifactName", (config) => { (config.mac as Record<string, unknown>).artifactName = "${productName}-${version}.${ext}"; }],
		["mac targets", (config) => { (config.mac as Record<string, unknown>).target = [{ target: "dmg", arch: ["arm64"] }]; }],
		["linux artifactName", (config) => { (config.linux as Record<string, unknown>).artifactName = "${name}-${version}-${arch}.${ext}"; }],
		["linux targets", (config) => { (config.linux as Record<string, unknown>).target = [{ target: "AppImage", arch: ["x64"] }]; }],
		["a removed mac section", (config) => { delete config.mac; }],
		["a removed linux section", (config) => { delete config.linux; }],
	];
	for (const [label, mutate] of unrelated) {
		it(`is unaffected by ${label} (rehearsal-only config shapes no release asset)`, () => {
			const config = structuredClone(realConfig) as Record<string, unknown>;
			mutate(config);
			const verdict = verifyConfigAssumptions(config, realPkg);
			assert.ok(verdict.ok, JSON.stringify(verdict, null, 2));
		});
	}
});

describe("release gate — asset inventory", () => {
	it("passes a complete draft and names every deviation", () => {
		assert.ok(verifyAssets(healthyRelease(VERSION), expectedAssets(VERSION)).ok);
		const release = healthyRelease(VERSION);
		release.assets = release.assets.filter((entry) => entry.name !== "Lumen-Study-0.2.0-x64-setup.exe.blockmap");
		release.assets.push(asset(9999, "Lumen-Study-0.2.0-x64.exe"));
		release.assets.push(asset(9998, "Lumen-Study-0.1.0-x64-setup.exe"));
		release.assets.push(asset(9997, "Lumen-Study-0.2.0-x64-setup.exe", { size: 0 }));
		release.assets.push(asset(9996, "Lumen-Study-0.2.0-x64-setup.exe", { state: "starter" }));
		// The dist/ file name with its space is never an asset name.
		release.assets.push(asset(9995, "Lumen Study-0.2.0-x64-setup.exe"));
		const verdict = verifyAssets(release, expectedAssets(VERSION));
		assert.ok(!verdict.ok);
		const joined = verdict.errors.join("\n");
		assert.match(joined, /x64-setup\.exe\.blockmap: missing/);
		assert.match(joined, /0\.2\.0-x64\.exe: unexpected/);
		assert.match(joined, /0\.1\.0-x64-setup\.exe: unexpected/);
		assert.match(joined, /duplicate asset name/);
		assert.match(joined, /zero-size/);
		assert.match(joined, /state is "starter"/);
		assert.match(joined, /Lumen Study-0\.2\.0-x64-setup\.exe: unexpected/);
	});

	it("requires each of the 3 Windows assets — dropping any one fails by name", () => {
		for (const missing of expectedAssets(VERSION).files) {
			const release = healthyRelease(VERSION);
			release.assets = release.assets.filter((entry) => entry.name !== missing);
			const verdict = verifyAssets(release, expectedAssets(VERSION));
			assert.ok(!verdict.ok, missing);
			assert.deepEqual(verdict.errors, [`${missing}: missing from the release`]);
		}
	});

	it("rejects every macOS/Linux asset: a tag release is Windows-only", () => {
		for (const extra of formerMacLinuxAssets(VERSION)) {
			const release = healthyRelease(VERSION);
			release.assets.push(asset(9000, extra));
			const verdict = verifyAssets(release, expectedAssets(VERSION));
			assert.ok(!verdict.ok, extra);
			assert.equal(verdict.errors.length, 1, extra);
			assert.ok(verdict.errors[0]!.startsWith(`${extra}: unexpected asset`), verdict.errors[0]);
		}
	});
});

describe("release gate — updater reference hygiene", () => {
	it("accepts bare asset names only", () => {
		assert.ok(isPlainAssetName("Lumen-Study-0.2.0-x64-setup.exe"));
		for (const bad of ["", ".", "..", "../Lumen-Study.zip", "dist/Lumen-Study.zip", "https://evil.example/app.zip",
			"http://evil.example/app.zip", "file:///etc/passwd", "C:\\app.zip", "~x/app.zip", "app.zip?q=1", "app.zip#x"]) {
			assert.equal(isPlainAssetName(bad), false, bad);
		}
	});
});

describe("release gate — update feeds", () => {
	it("accepts the healthy feed for the complete draft", () => {
		const release = healthyRelease(VERSION);
		const feeds = healthyFeeds(VERSION, release);
		assert.deepEqual(Object.keys(feeds), ["latest.yml"]);
		const verdict = verifyMetadataFiles(feeds, release, expectedAssets(VERSION));
		assert.ok(verdict.ok, JSON.stringify(verdict, null, 2));
	});

	it("needs latest.yml only — no macOS or Linux feed is read or required", () => {
		const release = healthyRelease(VERSION);
		const feeds = healthyFeeds(VERSION, release);
		// Garbage under the old feed names is never looked at.
		feeds["latest-mac.yml"] = "\tversion: [unclosed";
		feeds["latest-linux.yml"] = "- not\n- a feed\n";
		const verdict = verifyMetadataFiles(feeds, release, expectedAssets(VERSION));
		assert.ok(verdict.ok, JSON.stringify(verdict, null, 2));
	});

	type Mutation = (feeds: Record<string, string>, release: ReleaseRecord) => void;
	const mutations: Array<[string, Mutation, RegExp]> = [
		["wrong version in latest.yml", (feeds) => { feeds["latest.yml"] = feeds["latest.yml"]!.replace(`version: ${VERSION}`, "version: 0.3.0"); }, /latest\.yml: version is "0\.3\.0"/],
		["path traversal in a reference", (feeds, release) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`url: ${e.win.exe}`, "url: ../../dist/app.exe");
			void release;
		}, /latest\.yml: files\[0\]\.url is not a bare asset name/],
		["absolute-URL reference", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`url: ${e.win.exe}`, "url: https://evil.example/app.exe");
		}, /is not a bare asset name/],
		["reference to an asset the release does not hold", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`url: ${e.win.exe}`, "url: Lumen-Study-0.1.0-x64-setup.exe");
		}, /references "Lumen-Study-0\.1\.0-x64-setup\.exe" which is not an asset/],
		["size disagreeing with the uploaded asset", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace("size: 5000", "size: 4999");
			void e;
		}, /size 4999 ≠ release asset size 5000/],
		["legacy path pointing away from files[0]", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`path: ${e.win.exe}`, `path: ${e.win.exe}.blockmap`);
		}, /latest\.yml: top-level path is/],
		["legacy sha512 not matching files[0]", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`sha512: ${sha512(e.win.exe)}\nreleaseDate`, `sha512: ${sha512("tampered")}\nreleaseDate`);
		}, /latest\.yml: top-level sha512 does not match/],
		["a feed with no file entries", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(
				`files:\n  - url: ${e.win.exe}\n    sha512: ${sha512(e.win.exe)}\n    size: 5000\n`, "files: []\n",
			);
		}, /latest\.yml: no files\[\] entries/],
		["extra entry in latest.yml (an asset the release holds, but not the installer)", (feeds) => {
			const e = expectedAssets(VERSION);
			const extra = `${e.win.exe}.blockmap`;
			feeds["latest.yml"] = feeds["latest.yml"]!.replace("path:", `  - url: ${extra}\n    sha512: ${sha512(extra)}\n    size: 5000\npath:`);
		}, /latest\.yml: references \[.*\] but must reference exactly \[Lumen-Study-0\.2\.0-x64-setup\.exe\]/],
		["the installer listed twice", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace("path:", `  - url: ${e.win.exe}\n    sha512: ${sha512(e.win.exe)}\n    size: 5000\npath:`);
		}, /must reference exactly/],
		["a macOS feed's contents uploaded as latest.yml", (feeds, release) => {
			// Even with the ZIP present on the release, latest.yml may only name the installer.
			const zip = "Lumen-Study-0.2.0-arm64-mac.zip";
			release.assets.push(asset(9000, zip));
			feeds["latest.yml"] =
				`version: ${VERSION}\nfiles:\n  - url: ${zip}\n    sha512: ${sha512(zip)}\n    size: 5000\n` +
				`path: ${zip}\nsha512: ${sha512(zip)}\nreleaseDate: '2026-10-13T09:37:13.265Z'\n`;
		}, /must reference exactly \[Lumen-Study-0\.2\.0-x64-setup\.exe\]/],
		["garbage sha512", (feeds) => {
			const e = expectedAssets(VERSION);
			feeds["latest.yml"] = feeds["latest.yml"]!.replace(`sha512: ${sha512(e.win.exe)}`, "sha512: deadbeef");
		}, /sha512 is not a base64 digest/],
		["unparseable feed", (feeds) => { feeds["latest.yml"] = "\tversion: [unclosed"; }, /does not parse as YAML/],
		["non-mapping feed", (feeds) => { feeds["latest.yml"] = "- just\n- a\n- list\n"; }, /top level is not a mapping/],
		["feed not downloaded", (feeds) => { delete feeds["latest.yml"]; }, /latest\.yml: not downloaded/],
	];
	for (const [label, mutate, pattern] of mutations) {
		it(`fails on ${label}`, () => {
			const release = healthyRelease(VERSION);
			const feeds = healthyFeeds(VERSION, release);
			mutate(feeds, release);
			const verdict = verifyMetadataFiles(feeds, release, expectedAssets(VERSION));
			assert.ok(!verdict.ok, `expected failure for: ${label}`);
			assert.match(verdict.errors.join("\n"), pattern);
		});
	}
});

describe("release gate — workflow wiring", () => {
	const yaml = require("js-yaml") as { load(source: string): any };
	const workflow = yaml.load(fs.readFileSync(path.join(repoRoot, ".github", "workflows", "release.yml"), "utf8"));
	const verify = workflow.jobs.verify;

	it("can see drafts after the Windows packaging job, on tag pushes and publishing runs only", () => {
		assert.ok(verify);
		// The one job that uploads to the draft. It runs on every event, so
		// waiting for it never leaves this gate skipped on a release; the
		// gates give it the release tag.
		assert.deepEqual(verify.needs, ["quality", "package"]);
		assert.equal(workflow.jobs.package["runs-on"], "windows-2025");
		assert.equal(workflow.jobs.package.if, undefined);
		assert.equal(workflow.jobs.package.strategy, undefined);
		assert.equal(verify.if, "github.event_name == 'push' || inputs.publish");
		// GitHub's release-list API hides drafts from read-only tokens.
		assert.deepEqual(verify.permissions, { contents: "write" });
		assert.equal(verify.env?.GH_TOKEN, undefined);
	});

	it("only the publish job waits on it, and only a publishing run reaches that job", () => {
		const waiting = Object.entries<any>(workflow.jobs).filter(([, job]) => [job.needs ?? []].flat().includes("verify")).map(([name]) => name);
		assert.deepEqual(waiting, ["publish"]);
		assert.equal(workflow.jobs.publish.if, "github.event_name == 'workflow_dispatch' && inputs.publish");
	});

	it("exposes the elevated token only to the two API-reading steps", () => {
		const readers = ["List every release, drafts included", "Download the Windows update feed"];
		for (const step of verify.steps) {
			if (readers.includes(step.name)) assert.equal(step.env?.GH_TOKEN, "${{ github.token }}");
			else assert.equal(step.env?.GH_TOKEN, undefined, String(step.name ?? step.uses));
		}
		assert.equal(verify.steps.filter((step: any) => step.env?.GH_TOKEN).length, 2);
	});

	it("uses only implicit GET requests, never release-mutating commands", () => {
		const calls: string[] = verify.steps.flatMap((step: any) =>
			(step.run ?? "").split("\n").filter((line: string) => /^\s*gh\s/.test(line)),
		);
		assert.equal(calls.length, 2);
		for (const call of calls) {
			assert.match(call, /^\s*gh api /);
			assert.doesNotMatch(call, /(?:\s|^)(?:--(?:method|input|field|raw-field)(?:[=\s]|$)|-[XfF])/);
		}
	});

	it("checks out the tagged revision and runs select + verify", () => {
		const checkout = verify.steps.find((step: any) => step.uses?.startsWith("actions/checkout"));
		assert.deepEqual(checkout.with, { ref: "${{ github.sha }}", "persist-credentials": false });
		const select = verify.steps.find((step: any) => step.run?.includes("verify-release.ts select"));
		const final = verify.steps.find((step: any) => step.run?.includes("verify-release.ts verify"));
		assert.ok(select && final);
		for (const step of [select, final]) {
			assert.match(step.run, /--tag "\$RELEASE_TAG"/);
			assert.deepEqual(step.env, { RELEASE_TAG: "${{ needs.quality.outputs.tag }}" });
		}
		// The gate's own job: nothing here may create, edit, publish, or delete.
		for (const step of verify.steps) {
			assert.equal(step.run?.includes("create") ?? false, false, String(step.name));
		}
	});

	it("download step fetches exactly the Windows update feed from the selected draft", () => {
		const download = verify.steps.find((step: any) => step.name === "Download the Windows update feed");
		assert.ok(download);
		// The feed the gate reads is the one the workflow downloads, under the same name.
		const feeds = feedExpectations(expectedAssets(VERSION)).map((expectation) => expectation.file);
		assert.deepEqual(feeds, ["latest.yml"]);
		assert.match(download.run, /^\s*name=latest\.yml$/m);
		assert.deepEqual([...download.run.matchAll(/latest[\w-]*\.yml/g)].map((match) => match[0]), ["latest.yml"]);
		assert.match(download.run, /releases\/assets\/\$id/);
		assert.match(download.run, /> "\$RUNNER_TEMP\/metadata\/\$name"/);
		// No step of the gate mentions a macOS or Linux feed any more.
		for (const step of verify.steps) {
			assert.doesNotMatch(step.run ?? "", /latest-(?:mac|linux)\.yml/, String(step.name));
		}
	});
});

describe("release gate — CLI (offline, repo config)", () => {
	// CLI fixtures follow the real package version; pure-core fixtures above
	// intentionally stay at 0.2.0. A release version bump must not break tests.
	const VERSION = (JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { version: string }).version;
	const TAG = `v${VERSION}`;
	// Keep the resolved file URL: node --import reads a raw "D:\..." path as a URL scheme on Windows.
	const tsxImport = import.meta.resolve("tsx");
	function run(args: string[], cwd = repoRoot) {
		return spawnSync(process.execPath, ["--import", tsxImport, script, ...args], {
			cwd, encoding: "utf8", timeout: 60_000,
		});
	}

	function workspace(tagForm: "v" | "bare" = "v", version = VERSION) {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-release-gate-"));
		const release = healthyRelease(version, tagForm);
		fs.writeFileSync(path.join(root, "releases.json"), JSON.stringify([release]));
		fs.mkdirSync(path.join(root, "metadata"));
		for (const [name, content] of Object.entries(healthyFeeds(version, release))) {
			fs.writeFileSync(path.join(root, "metadata", name), content);
		}
		return { root, release };
	}

	it("select emits machine JSON for the workflow's download step", () => {
		const { root, release } = workspace();
		try {
			const result = run(["select", path.join(root, "releases.json"), "--tag", TAG]);
			assert.equal(result.status, 0, String(result.stderr));
			const report = JSON.parse(result.stdout) as {
				releaseId: number; tag: string; matchedTagName: string; warnings: string[];
				assets: Array<{ id: number; name: string; size: number; state: string }>;
			};
			assert.equal(report.releaseId, release.id);
			assert.equal(report.matchedTagName, TAG);
			assert.deepEqual(report.warnings, []);
			assert.deepEqual(report.assets.map((entry) => entry.name), expectedAssets(VERSION).files);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify passes the complete draft and exits 0", () => {
		const { root } = workspace();
		try {
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", TAG]);
			assert.equal(result.status, 0, String(result.stderr));
			assert.match(result.stdout, /3\/3 expected files present/);
			assert.match(result.stdout, /feed: latest\.yml parses/);
			assert.ok(result.stdout.includes(`OK: draft for ${TAG} is complete`));
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify fails a draft with a missing blockmap and a stale asset", () => {
		const { root } = workspace();
		try {
			const release = healthyRelease(VERSION);
			release.assets = release.assets.filter((entry) => entry.name !== `Lumen-Study-${VERSION}-x64-setup.exe.blockmap`);
			release.assets.push(asset(9999, "Lumen-Study-0.1.0-x64-setup.exe"));
			fs.writeFileSync(path.join(root, "releases.json"), JSON.stringify([release]));
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", TAG]);
			assert.equal(result.status, 1);
			assert.match(result.stderr, /x64-setup\.exe\.blockmap: missing from the release/);
			assert.match(result.stderr, /0\.1\.0-x64-setup\.exe: unexpected asset/);
			assert.match(result.stderr, /do not publish/);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify fails an otherwise complete draft that also carries macOS/Linux assets", () => {
		const { root } = workspace();
		try {
			const release = healthyRelease(VERSION);
			formerMacLinuxAssets(VERSION).forEach((name, index) => release.assets.push(asset(9000 + index, name)));
			fs.writeFileSync(path.join(root, "releases.json"), JSON.stringify([release]));
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", TAG]);
			assert.equal(result.status, 1);
			for (const name of formerMacLinuxAssets(VERSION)) {
				assert.ok(result.stderr.includes(`ERROR: ${name}: unexpected asset`), name);
			}
			assert.match(result.stderr, /do not publish/);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify fails when the draft has no latest.yml to download", () => {
		const { root } = workspace();
		try {
			fs.rmSync(path.join(root, "metadata", "latest.yml"));
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", TAG]);
			assert.equal(result.status, 1);
			assert.match(result.stderr, /latest\.yml: not downloaded/);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify fails closed when the tag disagrees with package.json", () => {
		const { root } = workspace();
		try {
			const wrongTag = TAG === "v0.3.0" ? "v0.2.0" : "v0.3.0";
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", wrongTag]);
			assert.equal(result.status, 1);
			assert.match(result.stderr, /does not equal "v" \+ package\.json version/);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("verify works after a package version bump without changing the tests", () => {
		const futureVersion = "12.3.4";
		const { root } = workspace("v", futureVersion);
		try {
			const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
			fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ ...pkg, version: futureVersion }));
			fs.copyFileSync(path.join(repoRoot, "electron-builder.yml"), path.join(root, "electron-builder.yml"));
			const result = run(["verify", path.join(root, "releases.json"), path.join(root, "metadata"), "--tag", `v${futureVersion}`], root);
			assert.equal(result.status, 0, String(result.stderr));
			assert.ok(result.stdout.includes(`OK: draft for v${futureVersion} is complete`));
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("select warns loudly for the legacy unprefixed draft tag", () => {
		const { root } = workspace("bare");
		try {
			const result = run(["select", path.join(root, "releases.json"), "--tag", TAG]);
			assert.equal(result.status, 0, String(result.stdout));
			assert.ok(result.stderr.includes("WARNING:"));
			assert.ok(result.stderr.includes(`unprefixed tag "${VERSION}"`));
			const report = JSON.parse(result.stdout) as { warnings: string[] };
			assert.equal(report.warnings.length, 1);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});

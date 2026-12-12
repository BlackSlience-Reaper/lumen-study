/** Platform window chrome + packaging policy, without launching Electron. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const mainFile = fileURLToPath(new URL("../electron/main.cjs", import.meta.url));
const mainSource = readFileSync(mainFile, "utf8");
const mainRequire = createRequire(mainFile);

/** Decline the single-instance lock so normal boot never spawns a server.
 * Then call the REAL createWindow with a stub Electron API and inspect its
 * constructor options. No rewritten copy of the production logic. */
function windowOptions(platform: string, env: Record<string, string> = {}, reported?: { mode: string; background?: string }) {
	class FakeWindow {
		constructor(readonly options: unknown) {}
		webContents = { on() {}, setWindowOpenHandler() {} };
		loadURL() {}
		once() {}
		on() {}
	}
	const electron = {
		app: { setName() {}, getPath: () => "/fixture/LearnHarness", setPath() {}, requestSingleInstanceLock: () => false, quit() {} },
		BrowserWindow: FakeWindow,
		nativeTheme: { shouldUseDarkColors: true, themeSource: "system", on() {} },
		session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
	};
	const context = {
		require: (id: string) => id === "electron" ? electron : mainRequire(id),
		process: { platform, argv: [], env, on() {} },
		__dirname: dirname(mainFile),
	};
	runInNewContext(mainSource, context, { filename: mainFile });
	// What the renderer reports over lh:appearance (the active theme).
	if (reported) runInNewContext(`appearance = normalizeAppearance(${JSON.stringify(reported)})`, context);
	const win = runInNewContext('createWindow("http://127.0.0.1:9000")', context) as FakeWindow;
	// The options originate in a VM realm; normalize prototypes for assertions.
	return JSON.parse(JSON.stringify(win.options));
}

describe("desktop development startup", () => {
	it("does not open the window until the development server responds", async () => {
		const devUrl = "http://localhost:3000";
		const loaded: string[] = [];
		let respond: (() => void) | undefined;
		class FakeWindow {
			static getAllWindows() { return []; }
			webContents = { on() {}, setWindowOpenHandler() {} };
			loadURL(url: string) { loaded.push(url); }
			once() {}
			on() {}
		}
		const electron = {
			app: {
				setName() {}, getPath: () => "/fixture/LearnHarness", setPath() {},
				requestSingleInstanceLock: () => false, quit() {}, on() {}, once() {}, removeListener() {}, whenReady: async () => {},
			},
			BrowserWindow: FakeWindow,
			nativeTheme: { themeSource: "system" },
			Menu: { buildFromTemplate() {}, setApplicationMenu() {} },
			ipcMain: { handle() {}, on() {} },
			session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
		};
		const context = {
			require: (id: string) => {
				if (id === "electron") return electron;
				if (id === "node:fs") return { mkdirSync() {}, appendFileSync() {} };
				if (id === "./dev-server-readiness.cjs") return { waitForDevServer: (url: string, options: { signal: AbortSignal }) => {
					assert.equal(url, devUrl);
					assert.equal(options.signal.aborted, false);
					return new Promise<void>(resolve => { respond = resolve; });
				} };
				return mainRequire(id);
			},
			process: { platform: "linux", argv: [], env: { LH_DEV_URL: devUrl }, on() {} },
			AbortController,
			__dirname: dirname(mainFile),
		};
		runInNewContext(mainSource, context, { filename: mainFile });
		const boot = runInNewContext("main()", context) as Promise<void>;
		await new Promise<void>(resolve => setImmediate(resolve));
		assert.deepEqual(loaded, [], "a slow server must not leave a failed navigation in the window");
		assert.ok(respond, "startup probes the configured development server");
		respond();
		await boot;
		assert.deepEqual(loaded, [devUrl], "the window navigates once the server responds");
	});
});

describe("desktop appearance boot and IPC", () => {
	it("constructs light native chrome before renderer reporting and accepts appearance only from its exact main-frame origin", async () => {
		const origin = "http://127.0.0.1:9000";
		const handlers = new Map<string, (event: unknown, value: unknown) => void>();
		const windows: FakeWindow[] = [];
		class FakeWindow {
			static getAllWindows() { return windows; }
			static fromWebContents(sender: unknown) { return windows.find(win => win.webContents === sender); }
			webContents = { on() {}, setWindowOpenHandler() {}, mainFrame: { url: origin } };
			background: string | undefined;
			overlay: unknown;
			constructor(readonly options: { backgroundColor: string; titleBarOverlay: unknown }) { windows.push(this); }
			loadURL() {} once() {} on() {} isDestroyed() { return false; }
			setBackgroundColor(color: string) { this.background = color; }
			setTitleBarOverlay(colors: unknown) { this.overlay = colors; }
		}
		const nativeTheme = { themeSource: "system" };
		const chrome = mainRequire("./appearance-chrome.cjs");
		let bootDirectory: string | undefined;
		const context = {
			require: (id: string) => {
				if (id === "electron") return {
					app: { setName() {}, getPath: () => "/fixture/shell", setPath() {}, requestSingleInstanceLock: () => false,
						quit() {}, on() {}, once() {}, removeListener() {}, whenReady: async () => {} },
					BrowserWindow: FakeWindow, nativeTheme,
					Menu: { buildFromTemplate() {}, setApplicationMenu() {} },
					ipcMain: { handle() {}, on: (name: string, fn: (event: unknown, value: unknown) => void) => handlers.set(name, fn) },
					session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
				};
				if (id === "node:fs") return { mkdirSync() {}, appendFileSync() {} };
				if (id === "./appearance-chrome.cjs") return { ...chrome, readAppearance: (directory: string) => {
					bootDirectory = directory; return { mode: "light", background: "#faf9f5" };
				} };
				if (id === "./dev-server-readiness.cjs") return { waitForDevServer: async () => {} };
				return mainRequire(id);
			},
			process: { platform: "win32", argv: [], env: { LH_DEV_URL: origin, LH_DATA_DIR: "/fixture/server-data" }, on() {} },
			AbortController, URL, __dirname: dirname(mainFile),
		};
		runInNewContext(mainSource, context, { filename: mainFile });
		await runInNewContext("main()", context);
		assert.equal(bootDirectory, "/fixture/server-data");
		assert.equal(nativeTheme.themeSource, "light");
		const win = windows[0]!;
		assert.equal(win.options.backgroundColor, "#faf9f5");
		assert.deepEqual(JSON.parse(JSON.stringify(win.options.titleBarOverlay)), { color: "#faf9f5", symbolColor: "#1a1a1a" });
		const report = handlers.get("lh:appearance")!;
		const next = { mode: "dark", background: "#101010" };
		report({ sender: win.webContents, senderFrame: { url: origin } }, next);
		assert.equal(win.background, undefined, "subframes cannot repaint the window");
		win.webContents.mainFrame.url = "https://untrusted.example";
		report({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, next);
		assert.equal(win.background, undefined, "a navigated trusted window is not enough");
		win.webContents.mainFrame.url = origin;
		report({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, next);
		assert.equal(win.background, "#101010");
		assert.equal(nativeTheme.themeSource, "system");
		assert.deepEqual(win.overlay, { color: "#101010", symbolColor: "#e5e5e5" });
	});
});

describe("desktop window chrome", () => {
	it("macOS keeps the proven traffic lights and does not enable WCO", () => {
		const options = windowOptions("darwin");
		assert.equal(options.titleBarStyle, "hiddenInset");
		assert.deepEqual(options.trafficLightPosition, { x: 16, y: 22.5 });
		assert.equal(options.titleBarOverlay, undefined);
		assert.equal(options.autoHideMenuBar, undefined);
	});

	for (const platform of ["win32", "linux"]) {
		it(`${platform} uses native-height right-side controls with an Alt-accessible menu`, () => {
			const options = windowOptions(platform);
			assert.equal(options.titleBarStyle, "hidden");
			assert.deepEqual(options.titleBarOverlay, { color: "#262624", symbolColor: "#e5e5e5" });
			assert.equal(Object.hasOwn(options.titleBarOverlay, "height"), false, "omit height so the OS selects its native default");
			assert.equal(options.trafficLightPosition, undefined);
			assert.equal(options.autoHideMenuBar, true);
			assert.equal(options.webPreferences.contextIsolation, true);
			assert.equal(options.webPreferences.sandbox, true);
			assert.equal(options.webPreferences.nodeIntegration, false);
		});
	}

	it("the native chrome paints the active theme: Claude Dark until the renderer reports, then its mode and background", () => {
		const dark = windowOptions("win32");
		assert.equal(dark.backgroundColor, "#262624");
		const light = windowOptions("win32", {}, { mode: "light", background: "#faf4ed" });
		assert.deepEqual(light.titleBarOverlay, { color: "#faf4ed", symbolColor: "#1a1a1a" });
		assert.equal(light.backgroundColor, "#faf4ed");
		assert.equal(windowOptions("darwin", {}, { mode: "light" }).backgroundColor, "#faf9f5");
	});

	it("only the external dev shell receives the web subscription transport marker", () => {
		assert.equal(windowOptions("darwin").webPreferences.additionalArguments, undefined);
		assert.deepEqual(windowOptions("darwin", { LH_DEV_URL: "http://localhost:3000" }).webPreferences.additionalArguments, ["--lh-web-subscriptions"]);
	});

	it("dev preload routes opaque sign-in actions through its narrow external-browser channel", async () => {
		let bridge!: { subscriptionTransport: string; openSubscriptionBrowser(action: string): Promise<void> };
		const invoked: unknown[][] = [];
		runInNewContext(readFileSync(new URL("../electron/preload.cjs", import.meta.url), "utf8"), {
			process: { platform: "darwin", argv: ["--lh-web-subscriptions"] },
			require: () => ({ contextBridge: { exposeInMainWorld: (_: string, value: typeof bridge) => { bridge = value; } }, ipcRenderer: { on() {}, invoke: async (...args: unknown[]) => { invoked.push(args); } } }),
		});
		assert.equal(bridge.subscriptionTransport, "web");
		const action = "/api/subscriptions/browser?id=00000000-0000-4000-8000-000000000001";
		await bridge.openSubscriptionBrowser(action);
		assert.deepEqual(invoked, [["lh:subscriptions:web-browser", action]]);
	});

	it("preload exposes OS identity without exposing Node/Electron to the renderer", () => {
		let bridge: Record<string, unknown> = {};
		const sent: unknown[][] = [];
		const context = {
			process: { platform: "win32" },
			require: () => ({
				contextBridge: {
					exposeInMainWorld(name: string, api: Record<string, unknown>) {
						assert.equal(name, "lh");
						bridge = api;
					},
				},
				ipcRenderer: { on() {}, send: (...args: unknown[]) => sent.push(args) },
			}),
		};
		runInNewContext(readFileSync(new URL("../electron/preload.cjs", import.meta.url), "utf8"), context);
		assert.equal(bridge.platform, "win32");
		assert.deepEqual(Object.keys(bridge).sort(), [
			"chatgpt", "checkForUpdates", "chooseAttachmentFolder", "dismissStartupMessage", "expandWindow", "getPathForFile", "getUpdateState", "getZoom", "hubAccount", "installUpdate", "onOpenChat", "onOpenSettings", "onUpdateStatus", "onZoom", "platform", "setAppearance", "subscriptions", "takeStartupMessage",
		]);
		const appearance = { mode: "light", background: "#eeeeee" };
		(bridge.setAppearance as (a: unknown) => void)(appearance);
		assert.deepEqual(sent, [["lh:appearance", appearance]]);
		assert.deepEqual(Object.keys(bridge.subscriptions as object).sort(), ["cancel", "consent", "disconnect", "login", "onChange", "open", "respond", "retry", "status", "usage"]);
	});
});

describe("update preload bridge", () => {
	it("buffers the menu request, unsubscribes safely, and uses the matching snapshot/check channels", async () => {
		let bridge!: {
			onOpenSettings: (cb: (section: string) => void) => () => void;
			getUpdateState: () => Promise<unknown>;
			checkForUpdates: () => Promise<void>;
		};
		const handlers = new Map<string, (event: unknown, value: string) => void>();
		const invoked: string[] = [];
		runInNewContext(readFileSync(new URL("../electron/preload.cjs", import.meta.url), "utf8"), {
			process: { platform: "darwin" },
			require: () => ({
				contextBridge: { exposeInMainWorld: (_: string, value: typeof bridge) => { bridge = value; } },
				ipcRenderer: {
					on: (channel: string, listener: (event: unknown, value: string) => void) => handlers.set(channel, listener),
					invoke: async (channel: string) => { invoked.push(channel); },
				},
			}),
		});
		const send = () => handlers.get("lh:open-settings")!({}, "general");
		const seen: string[] = [];
		send(); const off = bridge.onOpenSettings(section => seen.push(section));
		assert.deepEqual(seen, ["general"], "pre-subscription request is delivered once");
		send(); assert.deepEqual(seen, ["general", "general"]);
		off(); send(); assert.equal(seen.length, 2);
		const next: string[] = []; const offNext = bridge.onOpenSettings(section => next.push(section));
		assert.deepEqual(next, ["general"]);
		off(); send(); assert.equal(next.length, 2, "old cleanup cannot remove a newer subscriber");
		offNext();
		await bridge.getUpdateState(); await bridge.checkForUpdates();
		assert.deepEqual(invoked, ["lh:update:get", "lh:update:check"]);
	});
});

describe("desktop packaging policy", () => {
	const yaml = require("js-yaml") as { load(source: string): Record<string, any> };
	const config = yaml.load(readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8"));

	it("configuration is accepted by the INSTALLED electron-builder schema", async () => {
		const { validateConfiguration } = require("app-builder-lib/out/util/config/config.js");
		await validateConfiguration(config, { isEnabled: false });
	});

	it("ships Mac arm64, Windows NSIS x64, and both Linux x64 channels", () => {
		assert.deepEqual(config.mac.target, [
			{ target: "dmg", arch: ["arm64"] }, { target: "zip", arch: ["arm64"] },
		]);
		assert.deepEqual(config.win.target, [{ target: "nsis", arch: ["x64"] }]);
		assert.equal(config.win.signExecutable, false);
		assert.equal(config.win.verifyUpdateCodeSignature, false);
		assert.deepEqual(config.linux.target, [
			{ target: "AppImage", arch: ["x64"] }, { target: "deb", arch: ["x64"] },
		]);
		assert.equal(config.linux.syncDesktopName, true);
		assert.equal(config.publish[0].releaseType, "draft");
		// The renamed account: the old name is free for anyone to register.
		assert.equal(config.publish[0].owner, "Harukili0321");
		assert.equal(config.publish[0].repo, "lumen-study");
	});

	it("deb has public maintainer metadata and a matching desktop identity", () => {
		const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
		assert.equal(pkg.author.name, "BlackSlience-Reaper");
		// The renamed account: the old name is free for anyone to register.
		assert.equal(pkg.homepage, "https://github.com/Harukili0321/lumen-study");
		assert.equal(pkg.desktopName, "lumen-study.desktop");
		// fpm refuses a deb without a maintainer, and author has no email.
		assert.equal(config.linux.maintainer, "Harukili0321 <228295432+Harukili0321@users.noreply.github.com>");
		assert.match(config.linux.maintainer, /^[^<>]+ <[^<>@\s]+@[^<>@\s]+>$/);
	});
});

describe("workflow action versions", () => {
	type Step = { uses?: string; with?: Record<string, unknown> };
	type Workflow = { jobs: Record<string, { steps: Step[] }> };
	const yaml = require("js-yaml") as { load(source: string): Workflow };

	// Every Action each workflow may reference, pinned to its major version.
	const allowed: Record<string, string[]> = {
		"ci.yml": ["actions/checkout@v7", "actions/setup-node@v7"],
		"release.yml": [
			"actions/checkout@v7", "actions/setup-node@v7",
			"actions/github-script@v9", "actions/upload-artifact@v7", "maxim-lobanov/setup-xcode@v1",
		],
		"codeql.yml": ["actions/checkout@v7", "github/codeql-action/init@v4", "github/codeql-action/analyze@v4"],
	};

	it("the workflow directory holds exactly the pinned workflows", () => {
		// The upstream-only notifiers (discord-progress.yml, notify-website.yml)
		// are gone; a new workflow must be added to the allow-list above.
		const files = readdirSync(new URL("../.github/workflows/", import.meta.url)).sort();
		assert.equal(files.includes("discord-progress.yml"), false);
		assert.equal(files.includes("notify-website.yml"), false);
		assert.deepEqual(files, Object.keys(allowed).sort(), "list a new workflow and its Actions in `allowed`");
	});

	it("no workflow acts for another repository or reads a configured secret", () => {
		for (const filename of Object.keys(allowed)) {
			const source = readFileSync(new URL(`../.github/workflows/${filename}`, import.meta.url), "utf8");
			assert.doesNotMatch(source, /amosblomqvist|learnharness-web|discord|webhook|repository_dispatch|\/dispatches/i, filename);
			// The built-in token is the only credential any workflow may name.
			const secrets = [...source.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map(match => match[1]);
			assert.deepEqual(secrets, filename === "release.yml" ? ["GITHUB_TOKEN"] : [], filename);
		}
	});

	for (const filename of Object.keys(allowed)) {
		it(`${filename} uses supported Action runtimes without changing the app's Node 26`, () => {
			const workflow = yaml.load(readFileSync(new URL(`../.github/workflows/${filename}`, import.meta.url), "utf8"));
			const expected = [...allowed[filename]!];
			const observed = new Set<string>();
			for (const job of Object.values(workflow.jobs)) {
				for (const step of job.steps) {
					if (!step.uses) continue;
					assert.ok(expected.includes(step.uses), `unexpected Action reference: ${step.uses}`);
					observed.add(step.uses);
					if (step.uses === "actions/setup-node@v7") {
						assert.equal(step.with?.["node-version"], "26");
						assert.equal(step.with?.cache, "npm");
					}
					if (step.uses === "actions/upload-artifact@v7") {
						assert.equal(step.with?.archive ?? true, true, "multi-file installers remain zipped artifacts");
					}
				}
			}
			assert.deepEqual([...observed].sort(), expected.sort());
		});
	}
});

describe("desktop release workflow", () => {
	type Step = {
		id?: string; name?: string; if?: string; run?: string; uses?: string; env?: Record<string, string>;
		with?: {
			script?: string; "xcode-version"?: string; name?: string; path?: string;
			"retention-days"?: number; "if-no-files-found"?: string;
		};
	};
	type Job = {
		name?: string; if?: string; needs?: string | string[]; steps: Step[]; "runs-on"?: string;
		permissions?: Record<string, string>; "timeout-minutes"?: number; outputs?: Record<string, string>;
		strategy?: { "fail-fast"?: boolean; matrix: { include: { os: string; platform: string; builder_args?: string }[] } };
	};
	type Workflow = {
		on: Record<string, unknown>;
		permissions: Record<string, string>;
		concurrency: { group: string; "cancel-in-progress": boolean };
		jobs: Record<string, Job>;
	};
	const yaml = require("js-yaml") as { load(source: string): Workflow };
	const source = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
	const workflow = yaml.load(source);
	const quality = workflow.jobs.quality;
	const draft = workflow.jobs.draft;
	const packaging = workflow.jobs.package;
	const rehearsal = workflow.jobs.rehearsal;
	const publish = workflow.jobs.publish;
	assert.ok(quality && draft && packaging && rehearsal && publish);
	const builderSteps = (job: Job) => job.steps.filter(step => step.run?.includes("electron-builder"));
	const stepIndex = (job: Job, start: string) => job.steps.findIndex(step => step.name?.startsWith(start));
	const prepare = draft.steps[0];
	assert.ok(prepare?.with);
	const script = prepare.with.script;
	assert.ok(script);
	type Release = { id: number; tag_name: string; draft: boolean };

	// The three kinds of run, and whether a job's or step's `if` lets it run in
	// one. The conditions here use only ==, &&, || and ! on the event name and
	// the publish input, which mean the same in JavaScript.
	const RUNS = {
		tag: { event_name: "push", inputs: {} },
		rehearsal: { event_name: "workflow_dispatch", inputs: { publish: false } },
		publishing: { event_name: "workflow_dispatch", inputs: { publish: true } },
	} as const;
	type RunKind = keyof typeof RUNS;
	const runsIn = (condition: string | undefined, kind: RunKind) => {
		if (condition === undefined) return true;
		assert.match(condition, /^[\w.' =&|!]+$/, `outside the evaluated subset: ${condition}`);
		return Boolean(runInNewContext(condition, { github: { event_name: RUNS[kind].event_name }, inputs: RUNS[kind].inputs }));
	};
	const jobsIn = (kind: RunKind) => Object.entries(workflow.jobs).filter(([, job]) => runsIn(job.if, kind)).map(([name]) => name);

	/** Execute the REAL action script with an in-memory GitHub API. */
	async function prepareDraft(releases: Release[]) {
		const created: Record<string, unknown>[] = [];
		const listReleases = () => {};
		await runInNewContext(`(async () => { ${script} })()`, {
			context: { repo: { owner: "test-owner", repo: "test-repo" }, ref: "refs/tags/v0.3.0" },
			core: { info() {} },
			github: {
				paginate: async (method: unknown, options: unknown) => {
					assert.equal(method, listReleases);
					assert.deepEqual(JSON.parse(JSON.stringify(options)), {
						owner: "test-owner", repo: "test-repo", per_page: 100,
					});
					return releases;
				},
				rest: { repos: {
					listReleases,
					createRelease: async (options: Record<string, unknown>) => {
						created.push(JSON.parse(JSON.stringify(options)));
						return { data: { id: 123 } };
					},
				} },
			},
		});
		return created;
	}

	it("prepares once after gates, never on rehearsals, before packaging", () => {
		assert.equal(draft.needs, "quality");
		assert.equal(draft.if, undefined, "the draft job always completes, so packaging is never skipped behind it");
		assert.equal(prepare.if, "github.event_name == 'push'");
		assert.equal(draft.steps[1]?.if, "github.event_name == 'workflow_dispatch' && inputs.publish");
		assert.equal(draft.steps.length, 2);
		assert.deepEqual(packaging.needs, ["quality", "draft"]);
		assert.equal(workflow.concurrency.group, "release-${{ github.ref }}");
		assert.equal(workflow.concurrency["cancel-in-progress"], false);
		const ci = yaml.load(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
		for (const job of [ci.jobs.standalone, packaging, rehearsal]) {
			assert.ok(job);
			const steps = job.steps;
			const native = steps.find(step => step.run?.includes("pdf-native-render.test.ts"));
			assert.ok(native);
			assert.ok(native.run?.startsWith("npx electron --import tsx --test "));
			assert.equal(native.env?.ELECTRON_RUN_AS_NODE, "1");
			assert.ok(steps.some(step => step.run === "node scripts/smoke-server.mjs --electron"));
		}
	});

	it("runs on v* tag pushes and manual dispatch only, with a read-only default token", () => {
		assert.deepEqual(workflow.on, {
			push: { tags: ["v*"] },
			workflow_dispatch: { inputs: {
				publish: { description: "Publish v<package.json version> from main as the latest release (unticked: rehearsal installers only)", type: "boolean", default: false },
				title: { description: "Release title, when publishing (empty: LumenStudy <version>)", type: "string", default: "" },
				notes: { description: "Release notes, when publishing (empty: generated from the pull requests merged since the last release)", type: "string", default: "" },
			} },
		});
		assert.deepEqual(workflow.permissions, { contents: "read" });
		assert.deepEqual(Object.keys(workflow.jobs), ["quality", "draft", "package", "rehearsal", "verify", "publish"]);
		// Only the jobs that touch the draft are elevated.
		for (const [name, job] of Object.entries(workflow.jobs)) {
			const elevated = ["draft", "package", "verify", "publish"].includes(name);
			assert.deepEqual(job.permissions, elevated ? { contents: "write" } : undefined, name);
		}
	});

	it("a tag push packages Windows only: one unsigned x64 NSIS build published to the draft", () => {
		// Of the jobs a tag push runs, only `package` may invoke the packager.
		assert.deepEqual(jobsIn("tag"), ["quality", "draft", "package", "verify"]);
		assert.deepEqual(jobsIn("tag").filter(name => builderSteps(workflow.jobs[name]!).length > 0), ["package"]);

		assert.equal(packaging["runs-on"], "windows-2025");
		assert.equal(packaging.strategy, undefined, "no matrix: a tag cannot fan out to another OS");
		assert.equal(packaging.if, undefined, "also the manual Windows rehearsal, and what verify waits for");
		assert.equal(packaging.name, "Package (windows-x64)");

		const [release, manual, ...others] = builderSteps(packaging);
		assert.deepEqual(others, []);
		assert.equal(release?.if, "github.event_name == 'push' || inputs.publish");
		assert.equal(release?.run, "npx electron-builder --win --x64 --publish always");
		assert.deepEqual(release?.env, { GH_TOKEN: "${{ secrets.GITHUB_TOKEN }}" });
		assert.equal(manual?.if, "github.event_name == 'workflow_dispatch' && !inputs.publish");
		// Each kind of run packages Windows exactly once: a release uploads, a rehearsal does not.
		for (const kind of Object.keys(RUNS) as RunKind[]) {
			assert.deepEqual(builderSteps(packaging).filter(step => runsIn(step.if, kind)), [kind === "rehearsal" ? manual : release], kind);
		}
		assert.equal(manual?.run, "npx electron-builder --win --x64 --publish never");
		assert.equal(manual?.env, undefined, "the manual Windows build gets no token");

		// The release token reaches that one step and nothing else in the job.
		assert.deepEqual(packaging.steps.filter(step => step.env?.GH_TOKEN), [release]);
		// Exactly one uploading packager invocation exists in the whole workflow.
		const publishing = Object.values(workflow.jobs).flatMap(builderSteps).filter(step => !step.run?.includes("--publish never"));
		assert.deepEqual(publishing, [release]);
		assert.doesNotMatch(source, /--(?:mac|linux)\b[^\n]*--publish always/);
	});

	it("only a publishing run publishes: one step, after verification, never on a tag push or a rehearsal", () => {
		assert.deepEqual(jobsIn("rehearsal"), ["quality", "draft", "package", "rehearsal"]);
		assert.deepEqual(jobsIn("publishing"), ["quality", "draft", "package", "verify", "publish"]);
		assert.equal(publish.if, "github.event_name == 'workflow_dispatch' && inputs.publish");
		assert.deepEqual(publish.needs, ["quality", "verify"]);
		assert.equal(publish.name, "Publish the release");
		assert.equal(publish.steps.length, 1);
		// The one step anywhere that turns a draft into a release.
		const publishing = Object.values(workflow.jobs).flatMap(job => job.steps).filter(step => /draft:\s*false/.test(step.with?.script ?? step.run ?? ""));
		assert.deepEqual(publishing, [publish.steps[0]]);
		assert.doesNotMatch(source, /gh release|publishRelease/);
		// Release edits run only in publishing runs (the draft job's second step moves a reused draft).
		for (const [name, job] of Object.entries(workflow.jobs)) {
			for (const step of job.steps) {
				if (!/updateRelease/.test(step.with?.script ?? "")) continue;
				for (const kind of ["tag", "rehearsal"] as const) assert.equal(runsIn(job.if, kind) && runsIn(step.if, kind), false, `${name}: ${step.name} (${kind})`);
			}
		}
	});

	it("a publishing run starts from main only, and stops early when its tag exists", () => {
		const [guard] = quality.steps;
		assert.equal(guard?.name, "Publish only from main");
		assert.equal(guard?.if, "github.event_name == 'workflow_dispatch' && inputs.publish");
		assert.match(guard?.run ?? "", /"\$GITHUB_REF" != "refs\/heads\/main"/);
		assert.match(guard?.run ?? "", /exit 1/);
		// Every later job takes the tag from the gates.
		const tag = quality.steps.find(step => step.id === "tag");
		assert.deepEqual(quality.outputs, { tag: "${{ steps.tag.outputs.tag }}" });
		assert.equal(tag?.if, undefined);
		assert.ok(quality.steps.indexOf(tag!) < quality.steps.findIndex(step => step.run === "npm ci"), "before the long gates");
		assert.match(tag?.run ?? "", /require\("\.\/package\.json"\)\.version/);
		assert.match(tag?.run ?? "", /"\$GITHUB_REF_NAME" != "\$tag"/);
		assert.match(tag?.run ?? "", /git ls-remote --exit-code --tags origin "refs\/tags\/\$tag"/);
		assert.deepEqual(tag?.env, { PUBLISH: "${{ github.event_name == 'workflow_dispatch' && inputs.publish }}" });
		for (const step of [draft.steps[1], publish.steps[0]]) assert.equal(step?.env?.RELEASE_TAG, "${{ needs.quality.outputs.tag }}");
	});

	it("macOS and Linux build only as manual, artifact-only rehearsals that cannot run on a push", () => {
		assert.equal(rehearsal.if, "github.event_name == 'workflow_dispatch' && !inputs.publish");
		// A job-level `if` cannot read the matrix: the gate is on the event alone.
		assert.doesNotMatch(rehearsal.if ?? "", /matrix\./);
		assert.equal(rehearsal.needs, "quality");
		assert.equal(rehearsal.permissions, undefined, "inherits the workflow's read-only token");
		assert.equal(rehearsal.strategy?.["fail-fast"], false);
		assert.deepEqual(rehearsal.strategy?.matrix.include, [
			{ os: "macos-26", platform: "mac-arm64", builder_args: "--mac --arm64" },
			{ os: "ubuntu-24.04", platform: "linux-x64", builder_args: "--linux --x64" },
		]);
		assert.equal(rehearsal["runs-on"], "${{ matrix.os }}");

		const [mac, linux, ...others] = builderSteps(rehearsal);
		assert.deepEqual(others, []);
		assert.equal(mac?.if, "runner.os == 'macOS'");
		assert.equal(mac?.run, "npx electron-builder ${{ matrix.builder_args }} --publish never -c.mac.notarize=false");
		assert.deepEqual(mac?.env, { CSC_IDENTITY_AUTO_DISCOVERY: "false" });
		assert.equal(linux?.if, "runner.os == 'Linux'");
		assert.equal(linux?.run, "npx electron-builder ${{ matrix.builder_args }} --publish never");
		assert.equal(linux?.env, undefined);

		// No token, secret, or release access anywhere in the job.
		for (const step of rehearsal.steps) {
			assert.doesNotMatch(JSON.stringify(step), /secrets\.|github\.token|GH_TOKEN|GITHUB_TOKEN/, String(step.name));
			assert.notEqual(step.uses, "actions/github-script@v9", "a rehearsal never touches a release");
		}
		// Nothing downstream waits for a job that is skipped on every tag push.
		for (const [name, job] of Object.entries(workflow.jobs)) {
			assert.equal([job.needs ?? []].flat().includes("rehearsal"), false, name);
		}
	});

	it("no step references Apple signing or notarization secrets", () => {
		assert.doesNotMatch(source, /APPLE_|MAC_CSC|CSC_LINK|CSC_KEY_PASSWORD|forceCodeSigning|notarytool|KEYCHAIN/);
		for (const [name, job] of Object.entries(workflow.jobs)) {
			for (const step of job.steps) {
				const keys = Object.keys(step.env ?? {});
				const permitted = ["GH_TOKEN", "NODE_ENV", "ELECTRON_RUN_AS_NODE", "CSC_IDENTITY_AUTO_DISCOVERY", "PUBLISH", "RELEASE_TAG", "RELEASE_TITLE", "RELEASE_NOTES"];
				assert.deepEqual(keys.filter(key => !permitted.includes(key)), [], `${name}: ${step.name}`);
				assert.doesNotMatch(step.name ?? "", /\bsigned\b|notarized/i, name);
			}
		}
		// The only credential in the file is the built-in token, used once to upload.
		assert.deepEqual([...source.matchAll(/secrets\.\w+/g)].map(match => match[0]), ["secrets.GITHUB_TOKEN"]);
	});

	it("smokes the packaged payload on every OS that packages, then keeps the installers for 7 days", () => {
		for (const [job, artifact, paths] of [
			[packaging, "lumen-study-windows-x64", ["dist/*.exe", "dist/*.blockmap", "dist/latest*.yml"]],
			[rehearsal, "lumen-study-${{ matrix.platform }}", ["dist/*.dmg", "dist/*.zip", "dist/*.AppImage", "dist/*.deb", "dist/*.blockmap", "dist/latest*.yml"]],
		] as const) {
			const lastBuild = job.steps.lastIndexOf(builderSteps(job).at(-1)!);
			const providers = stepIndex(job, "Initialize packaged providers offline");
			const demo = stepIndex(job, "Exercise packaged demo runtime");
			const upload = job.steps.findIndex(step => step.uses === "actions/upload-artifact@v7");
			assert.ok(lastBuild >= 0 && lastBuild < providers && providers < demo && demo < upload, artifact);
			assert.equal(upload, job.steps.length - 1);
			for (const index of [providers, demo, upload]) {
				assert.equal(job.steps[index]?.if, undefined, "runs on every event and OS the job runs for");
			}
			const providerRun = job.steps[providers]?.run ?? "";
			assert.ok(providerRun.includes('node scripts/smoke-provider-runtime.mjs --standalone "$payload"\n'));
			assert.ok(providerRun.includes('node scripts/smoke-provider-runtime.mjs --standalone "$payload" --runtime "$runtime"'));
			assert.match(job.steps[demo]?.run ?? "", /node scripts\/smoke-demo-runtime\.mjs --standalone .+ --runtime .+ --browser/);
			const save = job.steps[upload]?.with;
			assert.equal(save?.name, artifact);
			assert.equal(save?.["retention-days"], 7);
			assert.equal(save?.["if-no-files-found"], "error");
			assert.deepEqual(save?.path?.trim().split("\n"), paths);
		}
		// Windows: the unpacked NSIS payload and its own Electron.
		const windowsRuns = [stepIndex(packaging, "Initialize packaged"), stepIndex(packaging, "Exercise packaged")].map(index => packaging.steps[index]?.run ?? "");
		for (const run of windowsRuns) {
			assert.ok(run.includes("dist/win-unpacked/resources/server/standalone"));
			assert.ok(run.includes("dist/win-unpacked/Lumen Study.exe"));
			assert.doesNotMatch(run, /mac-arm64|linux-unpacked/);
		}
		// Rehearsals: one case per OS in the matrix, and no Windows branch.
		const rehearsalRuns = [stepIndex(rehearsal, "Initialize packaged"), stepIndex(rehearsal, "Exercise packaged")].map(index => rehearsal.steps[index]?.run ?? "");
		for (const run of rehearsalRuns) {
			assert.deepEqual([...run.matchAll(/^\s*(\w+)\)$/gm)].map(match => match[1]), ["macOS", "Linux"]);
			assert.ok(run.includes("dist/mac-arm64/Lumen Study.app/Contents"));
			assert.ok(run.includes("dist/linux-unpacked/"));
			assert.doesNotMatch(run, /win-unpacked/);
		}
		assert.match(rehearsalRuns[1]!, /xvfb-run -a node scripts\/smoke-demo-runtime\.mjs/);
	});

	it("pairs Icon Composer packaging with macOS 26 and Xcode selection, retaining macOS 15 CI", () => {
		const mac = rehearsal.strategy?.matrix.include.find(entry => entry.platform === "mac-arm64");
		assert.equal(mac?.os, "macos-26", "actool's .icon compiler needs macOS 26 host frameworks, not just newer Xcode");
		assert.equal(mac?.builder_args, "--mac --arm64");
		assert.equal(rehearsal["runs-on"], "${{ matrix.os }}");
		const xcodeIndex = rehearsal.steps.findIndex(step => step.uses === "maxim-lobanov/setup-xcode@v1");
		assert.ok(xcodeIndex >= 0);
		const xcode = rehearsal.steps[xcodeIndex];
		assert.equal(xcode?.if, "runner.os == 'macOS'");
		assert.equal(xcode?.with?.["xcode-version"], "latest-stable");
		const buildIndex = rehearsal.steps.findIndex(step => step.run?.includes("electron-builder"));
		assert.ok(buildIndex > xcodeIndex, "select Xcode before packaging compiles the icon");
		// The Windows-only release job has no use for Xcode.
		assert.equal(packaging.steps.some(step => step.uses === "maxim-lobanov/setup-xcode@v1"), false);

		const ci = yaml.load(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
		const ciMac = ci.jobs.standalone?.strategy?.matrix.include.find(entry => entry.platform === "mac-arm64");
		assert.equal(ciMac?.os, "macos-15", "ordinary CI keeps older macOS build/boot coverage");
	});

	it("creates exactly one unpublished draft when none matches", async () => {
		assert.deepEqual(await prepareDraft([{ id: 9, tag_name: "v0.2.0", draft: false }]), [{
			owner: "test-owner", repo: "test-repo", tag_name: "v0.3.0", name: "0.3.0", draft: true,
		}]);
	});

	it("reuses an existing draft without creating another", async () => {
		assert.deepEqual(await prepareDraft([{ id: 10, tag_name: "v0.3.0", draft: true }]), []);
		// Match the publisher's support for legacy unprefixed tags too.
		assert.deepEqual(await prepareDraft([{ id: 10, tag_name: "0.3.0", draft: true }]), []);
	});

	it("refuses to modify an already-published release", async () => {
		await assert.rejects(prepareDraft([{ id: 10, tag_name: "v0.3.0", draft: false }]), /already published/);
	});

	it("refuses an ambiguous set of drafts instead of splitting assets", async () => {
		await assert.rejects(prepareDraft([
			{ id: 10, tag_name: "v0.3.0", draft: true },
			{ id: 11, tag_name: "v0.3.0", draft: true },
		]), /Multiple releases match/);
	});

	/** Execute a publishing run's REAL script (the draft job's second step or
	 *  the publish step) with an in-memory GitHub API. `tagShas` answers the
	 *  tag lookups in order: null is "no such tag", the last answer repeats. */
	const SHA = "0123456789abcdef0123456789abcdef01234567";
	async function runPublishingScript(step: Step | undefined, { releases, tagShas = [null], env = {} }: {
		releases: (Release & { name?: string })[]; tagShas?: (string | null)[]; env?: Record<string, string>;
	}) {
		const stepScript = step?.with?.script;
		assert.ok(stepScript);
		const calls: [string, Record<string, unknown>][] = [];
		const record = (name: string, options: unknown) => { calls.push([name, JSON.parse(JSON.stringify(options))]); };
		const listReleases = () => {};
		let lookups = 0;
		await runInNewContext(`(async () => { ${stepScript} })()`, {
			context: { repo: { owner: "test-owner", repo: "test-repo" }, sha: SHA, ref: "refs/heads/main" },
			core: { info() {} },
			process: { env: { RELEASE_TAG: "v0.3.0", RELEASE_TITLE: "", RELEASE_NOTES: "", ...env } },
			github: {
				paginate: async (method: unknown) => { assert.equal(method, listReleases); return releases; },
				rest: {
					repos: {
						listReleases,
						createRelease: async (options: unknown) => { record("createRelease", options); return { data: { id: 123 } }; },
						updateRelease: async (options: Record<string, unknown>) => {
							record("updateRelease", options);
							const release = releases.find(entry => entry.id === options.release_id);
							if (release && options.draft === false) release.draft = false;
							return { data: {} };
						},
						getRelease: async ({ release_id }: { release_id: number }) => ({ data: { ...releases.find(entry => entry.id === release_id), html_url: "https://example.test/release" } }),
						generateReleaseNotes: async (options: unknown) => { record("generateReleaseNotes", options); return { data: { name: "v0.3.0", body: "## What's Changed\n* generated" } }; },
					},
					git: {
						getRef: async (options: unknown) => {
							record("getRef", options);
							const sha = tagShas[Math.min(lookups++, tagShas.length - 1)];
							if (sha === null || sha === undefined) throw Object.assign(new Error("Not Found"), { status: 404 });
							return { data: { object: { type: "commit", sha } } };
						},
					},
				},
			},
		});
		return calls;
	}

	describe("a publishing run's draft", () => {
		const prepareOnCommit = (releases: Release[], tagShas?: (string | null)[]) => runPublishingScript(draft.steps[1], { releases, tagShas });

		it("creates one draft on the run's commit when neither tag nor release exists", async () => {
			assert.deepEqual(await prepareOnCommit([{ id: 9, tag_name: "v0.2.0", draft: false }]), [
				["getRef", { owner: "test-owner", repo: "test-repo", ref: "tags/v0.3.0" }],
				["createRelease", { owner: "test-owner", repo: "test-repo", tag_name: "v0.3.0", target_commitish: SHA, name: "0.3.0", draft: true }],
			]);
		});

		it("reuses an earlier run's draft and moves it to this commit, naming the tag", async () => {
			const calls = await prepareOnCommit([{ id: 10, tag_name: "v0.3.0", draft: true }]);
			assert.deepEqual(calls.at(-1), ["updateRelease", { owner: "test-owner", repo: "test-repo", release_id: 10, tag_name: "v0.3.0", target_commitish: SHA }]);
			assert.equal(calls.some(([name]) => name === "createRelease"), false);
		});

		it("refuses an existing tag, a published release, and an ambiguous set", async () => {
			await assert.rejects(prepareOnCommit([], ["fedcba"]), /v0\.3\.0 already exists/);
			await assert.rejects(prepareOnCommit([{ id: 10, tag_name: "v0.3.0", draft: false }]), /already published/);
			await assert.rejects(prepareOnCommit([
				{ id: 10, tag_name: "v0.3.0", draft: true },
				{ id: 11, tag_name: "0.3.0", draft: true },
			]), /Multiple releases match/);
		});
	});

	describe("the publish step", () => {
		const drafted = () => [{ id: 9, tag_name: "v0.2.0", draft: false }, { id: 10, tag_name: "v0.3.0", draft: true }];

		it("publishes the verified draft as the latest release with the given title and notes, then reads it back", async () => {
			const calls = await runPublishingScript(publish.steps[0], {
				releases: drafted(), tagShas: [null, SHA], env: { RELEASE_TITLE: "  LumenStudy 0.3.0 Beta ", RELEASE_NOTES: "Fixes.\nMore fixes." },
			});
			assert.deepEqual(calls.map(([name]) => name), ["getRef", "updateRelease", "getRef"]);
			assert.deepEqual(calls[1], ["updateRelease", {
				owner: "test-owner", repo: "test-repo", release_id: 10, tag_name: "v0.3.0", target_commitish: SHA,
				name: "LumenStudy 0.3.0 Beta", body: "Fixes.\nMore fixes.", draft: false, make_latest: "true",
			}]);
		});

		it("empty title and notes: LumenStudy <version> and GitHub's generated notes up to this commit", async () => {
			const calls = await runPublishingScript(publish.steps[0], { releases: drafted(), tagShas: [null, SHA], env: { RELEASE_TITLE: " ", RELEASE_NOTES: "" } });
			assert.deepEqual(calls.find(([name]) => name === "generateReleaseNotes"), ["generateReleaseNotes", { owner: "test-owner", repo: "test-repo", tag_name: "v0.3.0", target_commitish: SHA }]);
			const update = calls.find(([name]) => name === "updateRelease")?.[1];
			assert.equal(update?.name, "LumenStudy 0.3.0");
			assert.equal(update?.body, "## What's Changed\n* generated");
		});

		it("refuses when the tag appeared during the run, or there is no single draft", async () => {
			for (const [releases, tagShas, pattern] of [
				[drafted(), ["fedcba"], /appeared while this run was building/],
				[[{ id: 10, tag_name: "v0.3.0", draft: false }], [null], /exactly one draft/],
				[[...drafted(), { id: 11, tag_name: "0.3.0", draft: true }], [null], /exactly one draft/],
				[[{ id: 10, tag_name: "0.3.0", draft: true }], [null], /exactly one draft/],
			] as const) {
				await assert.rejects(runPublishingScript(publish.steps[0], { releases: [...releases], tagShas: [...tagShas] }), pattern);
			}
		});

		it("fails the run when the published tag does not point at the run's commit", async () => {
			await assert.rejects(runPublishingScript(publish.steps[0], { releases: drafted(), tagShas: [null, "fedcba"] }), /does not point at/);
		});
	});
});

describe("daily CI workflow", () => {
	type Step = { id?: string; name?: string; if?: string; run?: string; uses?: string; "continue-on-error"?: unknown };
	type Job = {
		"runs-on"?: string; steps: Step[]; permissions?: unknown; "continue-on-error"?: unknown;
		strategy?: { "fail-fast"?: boolean; matrix: { include: { os: string; platform: string }[] } };
	};
	type Workflow = {
		on: Record<string, unknown>; permissions: Record<string, string>;
		concurrency: { group: string; "cancel-in-progress": boolean }; jobs: Record<string, Job>;
	};
	const yaml = require("js-yaml") as { load(source: string): Workflow };
	const workflow = yaml.load(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
	const quality = workflow.jobs.quality;
	const standalone = workflow.jobs.standalone;
	assert.ok(quality && standalone);

	it("keeps its shape: a quality job on Ubuntu and a three-OS standalone matrix", () => {
		assert.deepEqual(workflow.on, { push: { branches: ["main"] }, pull_request: null, workflow_dispatch: null });
		assert.deepEqual(workflow.permissions, { contents: "read" });
		assert.deepEqual(workflow.concurrency, { group: "ci-${{ github.ref }}", "cancel-in-progress": true });
		assert.deepEqual(Object.keys(workflow.jobs), ["quality", "standalone"]);
		assert.equal(quality["runs-on"], "ubuntu-24.04");
		assert.equal(standalone["runs-on"], "${{ matrix.os }}");
		assert.equal(standalone.strategy?.["fail-fast"], false);
		assert.deepEqual(standalone.strategy?.matrix.include, [
			{ os: "macos-15", platform: "mac-arm64" },
			{ os: "windows-2025", platform: "windows-x64" },
			{ os: "ubuntu-24.04", platform: "linux-x64" },
		]);
		// Least privilege: no job widens the read-only token.
		for (const job of Object.values(workflow.jobs)) assert.equal(job.permissions, undefined);
	});

	it("every step has a readable name", () => {
		for (const [name, job] of Object.entries(workflow.jobs)) {
			for (const step of job.steps) {
				assert.ok(step.name && step.name.trim().length > 3, `${name}: ${step.run ?? step.uses}`);
			}
			const names = job.steps.map(step => step.name);
			assert.equal(new Set(names).size, names.length, `${name}: step names are distinct`);
		}
	});

	it("typecheck, tests and lint each run and report even when an earlier one failed", () => {
		const index = (run: string) => quality.steps.findIndex(step => step.run === run);
		const install = index("npm ci");
		const setup = index("npm run plugins:setup");
		const checks = ["npm run typecheck", "npm test", "npm run lint"].map(index);
		assert.ok(install >= 0 && install < setup, "install, then plugin setup");
		assert.deepEqual(checks, [setup + 1, setup + 2, setup + 3], "the three checks follow setup, in order, and end the job");
		assert.equal(checks.at(-1), quality.steps.length - 1);

		// Setup keeps the default condition: it runs only after a successful install.
		assert.equal(quality.steps[install]?.if, undefined);
		assert.equal(quality.steps[setup]?.if, undefined);
		const id = quality.steps[setup]?.id;
		assert.ok(id, "the checks need the setup step's outcome");
		assert.equal(quality.steps.filter(step => step.id === id).length, 1);

		for (const check of checks) {
			const step: (typeof quality.steps)[number] = quality.steps[check]!;
			// Not the implicit success(): an earlier failed check must not skip this one…
			assert.equal(step.if, `\${{ !cancelled() && steps.${id}.outcome == 'success' }}`, step.name);
			// …and not always(): a cancelled run or a failed install/setup still skips it.
			assert.doesNotMatch(step.if ?? "", /always\(\)|failure\(\)/, step.name);
		}
		// A failed check still fails the job: nothing is allowed to fail quietly.
		assert.equal(quality["continue-on-error"], undefined);
		for (const step of quality.steps) assert.equal(step["continue-on-error"], undefined, step.name);
	});
});

describe("CodeQL workflow", () => {
	type Step = { name?: string; run?: string; uses?: string; with?: Record<string, unknown> };
	type Workflow = {
		on: { push?: unknown; pull_request?: unknown; schedule?: { cron: string }[] };
		permissions: Record<string, string>;
		jobs: Record<string, { "runs-on"?: string; "timeout-minutes"?: number; permissions?: Record<string, string>; steps: Step[] }>;
	};
	const yaml = require("js-yaml") as { load(source: string): Workflow };
	const workflow = yaml.load(readFileSync(new URL("../.github/workflows/codeql.yml", import.meta.url), "utf8"));

	it("scans main pushes, pull requests to main, and weekly", () => {
		assert.deepEqual(Object.keys(workflow.on).sort(), ["pull_request", "push", "schedule"]);
		assert.deepEqual(workflow.on.push, { branches: ["main"] });
		assert.deepEqual(workflow.on.pull_request, { branches: ["main"] });
		assert.equal(workflow.on.schedule?.length, 1);
		// minute hour * * weekday — once a week.
		assert.match(workflow.on.schedule![0]!.cron, /^[0-5]?\d (?:[01]?\d|2[0-3]) \* \* [0-6]$/);
	});

	it("grants security-events: write to the analysis job only", () => {
		assert.deepEqual(workflow.permissions, { contents: "read" });
		assert.deepEqual(Object.keys(workflow.jobs), ["analyze"]);
		const job = workflow.jobs.analyze!;
		assert.deepEqual(job.permissions, { contents: "read", "security-events": "write" });
		assert.equal(job["runs-on"], "ubuntu-24.04");
		assert.ok(typeof job["timeout-minutes"] === "number");
	});

	it("analyses javascript-typescript from source, with no build step", () => {
		const steps = workflow.jobs.analyze!.steps;
		assert.deepEqual(steps.map(step => step.uses), [
			"actions/checkout@v7", "github/codeql-action/init@v4", "github/codeql-action/analyze@v4",
		]);
		assert.deepEqual(steps[1]?.with, { languages: "javascript-typescript", "build-mode": "none" });
		assert.deepEqual(steps[2]?.with, { category: "/language:javascript-typescript" });
		// Nothing is installed, built or executed from the repository.
		for (const step of steps) assert.equal(step.run, undefined, step.name);
	});
});

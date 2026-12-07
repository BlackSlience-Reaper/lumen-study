/** The Lumen Hub gate window controller (electron/hub-gate.cjs) with fake
 * Electron objects, and main.cjs's wiring of it: the real main() in the dev
 * shell with LH_HUB_GATE=1 against the local mock Hub. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { after, before, describe, it } from "node:test";
import { startMockHub } from "../scripts/mock-lumen-hub.mjs";

const require = createRequire(import.meta.url);
const { createHubGate, callbackPage, CHECK_INTERVAL_MS, RESUME_RECHECK_MS, PARTITION } = require("../electron/hub-gate.cjs");
const { decide, DAY_MS } = require("../electron/hub-auth.cjs");

class FakeContents extends EventEmitter {
	sent: { channel: string; value: unknown }[] = [];
	mainFrame = { url: "file:///gate/index.html" };
	openHandler: ((details: unknown) => unknown) | null = null;
	send(channel: string, value: unknown) { this.sent.push({ channel, value: JSON.parse(JSON.stringify(value)) }); }
	setWindowOpenHandler(fn: (details: unknown) => unknown) { this.openHandler = fn; }
	lastState() { return [...this.sent].reverse().find((m) => m.channel === "lh:hub-gate:state")?.value as Record<string, unknown> | undefined; }
}

function harness({ signedIn = true, lastAdmittedAt = 0 as number | null } = {}) {
	let clock = 10 * DAY_MS;
	const windows: FakeWindow[] = [];
	class FakeWindow extends EventEmitter {
		webContents = new FakeContents();
		destroyed = false;
		shown = 0;
		loaded: string | null = null;
		constructor(readonly options: Record<string, any>) { super(); windows.push(this); }
		loadFile(file: string) { this.loaded = file; return Promise.resolve(); }
		isDestroyed() { return this.destroyed; }
		isMinimized() { return false; }
		restore() {}
		show() { this.shown++; }
		focus() {}
		close() { this.destroyed = true; this.emit("closed"); }
	}
	const handlers = new Map<string, (event: unknown, message: unknown) => unknown>();
	const permission = { request: null as any, check: null as any };
	const calls: string[] = [];
	const intervals: { fn: () => void; delay: number }[] = [];
	const power = new EventEmitter();
	let dialogResponse = 0;
	const session = { tokens: signedIn ? {} : null, lastAdmittedAt, graceDays: 7 };
	const outcomes: unknown[] = [];
	const client = {
		session: () => session,
		load: async () => { calls.push("load"); },
		signedIn: () => !!session.tokens,
		account: () => session.tokens ? { name: "Amy", email: null } : null,
		check: async () => { calls.push("check"); return outcomes.shift() ?? { kind: "admission", admission: { status: "active" } }; },
		signIn: async ({ signal }: { signal: AbortSignal }) => {
			calls.push("signIn");
			if (signInBlocks) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("c"), { code: "cancelled" }))));
			session.tokens = {};
			return outcomes.shift() ?? { kind: "admission", admission: { status: "active" } };
		},
		signOut: async () => { calls.push("signOut"); session.tokens = null; },
		decide: (outcome: unknown) => decide(outcome, session, clock),
	};
	let signInBlocks = false;
	const gate = createHubGate({
		client, hubUrl: "https://hub.example.test", productName: "Lumen Study", platform: "win32",
		BrowserWindow: FakeWindow,
		ipcMain: { handle: (channel: string, fn: (event: unknown, message: unknown) => unknown) => handlers.set(channel, fn) },
		session: { fromPartition: (name: string) => ({ name, setPermissionRequestHandler: (fn: unknown) => { permission.request = fn; }, setPermissionCheckHandler: (fn: unknown) => { permission.check = fn; } }) },
		powerMonitor: power,
		dialog: { showMessageBox: async () => ({ response: dialogResponse }) },
		openExternal: (url: string) => calls.push(`open ${url}`),
		language: () => "zh",
		appearance: () => ({ mode: "light", background: "#faf9f5" }),
		chromeColors: () => ({ color: "#faf9f5", symbolColor: "#1a1a1a" }),
		log: () => {},
		quit: () => calls.push("quit"),
		reopenMain: () => calls.push("reopenMain"),
		closeMainWindows: () => calls.push(`closeMain(gate open: ${windows.some((w) => !w.destroyed)})`),
		setInterval: (fn: () => void, delay: number) => { intervals.push({ fn, delay }); return { unref() {} }; },
		now: () => clock,
	});
	const gateWindow = () => windows.filter((w) => !w.destroyed).at(-1);
	const act = (op: string, win = gateWindow()!) => handlers.get("lh:hub-gate:action")!({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, { op });
	const settle = () => new Promise((resolve) => setImmediate(resolve));
	return {
		gate, windows, calls, intervals, power, outcomes, session, permission, act, settle, gateWindow, handlers,
		setClock: (value: number) => { clock = value; }, clock: () => clock,
		setDialog: (value: number) => { dialogResponse = value; },
		blockSignIn: () => { signInBlocks = true; },
	};
}

describe("hub gate at launch", () => {
	it("no stored sign-in: the gate opens on the sign-in screen and launch waits for it", async () => {
		const h = harness({ signedIn: false });
		await h.gate.ready();
		let admitted = false;
		const admit = h.gate.admit().then(() => { admitted = true; });
		await h.settle();
		const win = h.gateWindow()!;
		assert.ok(win, "the gate window is open");
		assert.match(win.loaded!, /hub-gate[\\/]index\.html$/);
		assert.equal(admitted, false);
		win.webContents.emit("did-finish-load");
		assert.equal(win.webContents.lastState()!.screen, "signin");
		assert.equal(win.webContents.lastState()!.language, "zh");
		h.act("sign-in");
		await admit;
		assert.equal(admitted, true);
		assert.equal(h.gate.locked(), false);
		h.gate.dismiss();
		assert.equal(win.destroyed, true);
		assert.ok(!h.calls.includes("quit"), "closing an admitted gate does not quit");
	});

	it("a stored, active sign-in opens without showing the gate", async () => {
		const h = harness();
		await h.gate.ready();
		await h.gate.admit();
		assert.equal(h.windows.length, 0);
		assert.deepEqual(h.calls, ["check"]);
	});

	it("unreachable within grace opens silently; beyond grace asks to connect, and retry admits", async () => {
		const inGrace = harness({ lastAdmittedAt: 10 * DAY_MS - 3 * DAY_MS });
		inGrace.outcomes.push({ kind: "unreachable" });
		await inGrace.gate.admit();
		assert.equal(inGrace.windows.length, 0);

		const h = harness({ lastAdmittedAt: 1 });
		h.outcomes.push({ kind: "unreachable" }, { kind: "unreachable" });
		let admitted = false;
		const admit = h.gate.admit().then(() => { admitted = true; });
		await h.settle();
		const win = h.gateWindow()!;
		win.webContents.emit("did-finish-load");
		assert.equal(win.webContents.lastState()!.screen, "offline");
		await h.act("retry"); await h.settle();
		assert.equal(win.webContents.lastState()!.screen, "offline");
		assert.equal(win.webContents.lastState()!.error, "unreachable");
		assert.equal(admitted, false);
		await h.act("retry");
		await admit;
		assert.equal(admitted, true);
	});

	it("banned shows the reason and expiry; sign-out goes back to the sign-in screen", async () => {
		const h = harness();
		h.outcomes.push({ kind: "admission", admission: { status: "banned", reason: { zh: "滥用", en: "Abuse" }, banExpiresAt: "2027-01-01T00:00:00.000Z" } });
		void h.gate.admit();
		await h.settle();
		const win = h.gateWindow()!;
		win.webContents.emit("did-finish-load");
		const state = win.webContents.lastState()!;
		assert.equal(state.screen, "banned");
		assert.deepEqual(state.ban, { reason: { zh: "滥用", en: "Abuse" }, expiresAt: "2027-01-01T00:00:00.000Z" });
		assert.equal(state.account, "Amy");
		await h.act("sign-out"); await h.settle();
		assert.ok(h.calls.includes("signOut"));
		assert.equal(win.webContents.lastState()!.screen, "signin");
	});

	it("closing the gate before admission quits and cancels a waiting sign-in", async () => {
		const h = harness({ signedIn: false });
		h.blockSignIn();
		void h.gate.admit();
		await h.settle();
		h.act("sign-in");
		await h.settle();
		h.gateWindow()!.webContents.emit("did-finish-load");
		assert.equal(h.gateWindow()!.webContents.lastState()!.screen, "waiting");
		h.gateWindow()!.close();
		await h.settle();
		assert.ok(h.calls.includes("quit"));
	});

	it("cancel returns to the sign-in screen without an error", async () => {
		const h = harness({ signedIn: false });
		h.blockSignIn();
		void h.gate.admit();
		await h.settle();
		const win = h.gateWindow()!;
		h.act("sign-in"); await h.settle();
		h.act("cancel"); await h.settle();
		win.webContents.emit("did-finish-load");
		assert.equal(win.webContents.lastState()!.screen, "signin");
		assert.equal(win.webContents.lastState()!.error, null);
	});

	it("privacy opens the Hub page in the current language", async () => {
		const h = harness({ signedIn: false });
		void h.gate.admit();
		await h.settle();
		h.act("privacy");
		assert.ok(h.calls.includes("open https://hub.example.test/zh/privacy"));
	});

	it("actions from any other sender or frame are ignored", async () => {
		const h = harness({ signedIn: false });
		void h.gate.admit();
		await h.settle();
		const win = h.gateWindow()!;
		const action = h.handlers.get("lh:hub-gate:action")!;
		action({ sender: new FakeContents(), senderFrame: win.webContents.mainFrame }, { op: "privacy" });
		action({ sender: win.webContents, senderFrame: { url: "file:///gate/index.html" } }, { op: "privacy" });
		assert.ok(!h.calls.some((c) => c.startsWith("open")));
	});

	it("the gate window is sandboxed, isolated, permissionless and cannot navigate", async () => {
		const h = harness({ signedIn: false });
		void h.gate.admit();
		await h.settle();
		const win = h.gateWindow()!;
		const prefs = win.options.webPreferences;
		assert.equal(prefs.sandbox, true);
		assert.equal(prefs.contextIsolation, true);
		assert.equal(prefs.nodeIntegration, false);
		assert.equal(prefs.partition, PARTITION);
		assert.match(prefs.preload, /hub-gate-preload\.cjs$/);
		assert.equal(win.options.backgroundColor, "#faf9f5");
		let prevented = false;
		win.webContents.emit("will-navigate", { preventDefault: () => { prevented = true; } }, "https://evil.example.test");
		assert.equal(prevented, true);
		assert.deepEqual(win.webContents.openHandler!({ url: "https://x" }), { action: "deny" });
		let granted: boolean | undefined;
		h.permission.request(null, "media", (value: boolean) => { granted = value; });
		assert.equal(granted, false);
		assert.equal(h.permission.check(), false);
	});
});

describe("hub gate while running", () => {
	async function running(options = {}) {
		const h = harness(options);
		await h.gate.admit();
		h.gate.startPeriodic();
		return h;
	}

	it("re-checks every 24 h; a ban opens the gate first, then closes the main windows", async () => {
		const h = await running();
		assert.equal(h.intervals.length, 1);
		assert.equal(h.intervals[0]!.delay, CHECK_INTERVAL_MS);
		h.outcomes.push({ kind: "admission", admission: { status: "banned", reason: null, banExpiresAt: null } });
		h.intervals[0]!.fn(); await h.settle();
		assert.ok(h.gateWindow());
		assert.ok(h.calls.includes("closeMain(gate open: true)"));
		assert.equal(h.gate.locked(), true);
		// Lifted ban: retry re-admits, reopens the main window and closes the gate.
		await h.act("retry");
		assert.ok(h.calls.includes("reopenMain"));
		assert.equal(h.gateWindow(), undefined);
		assert.ok(!h.calls.includes("quit"));
	});

	it("network failures within grace never interrupt; a successful check does not reopen anything", async () => {
		const h = await running({ lastAdmittedAt: 10 * DAY_MS });
		h.outcomes.push({ kind: "unreachable" });
		await h.gate.periodicCheck();
		await h.gate.periodicCheck();
		assert.equal(h.windows.length, 0);
		assert.ok(!h.calls.some((c) => c.startsWith("closeMain") || c === "reopenMain"));
	});

	it("revoked while running shows sign-in", async () => {
		const h = await running();
		h.outcomes.push({ kind: "admission", admission: { status: "revoked" } });
		await h.gate.periodicCheck();
		const win = h.gateWindow()!;
		win.webContents.emit("did-finish-load");
		assert.equal(win.webContents.lastState()!.screen, "signin");
	});

	it("wake from sleep re-checks only when the last check is over an hour old", async () => {
		const h = await running();
		const checks = () => h.calls.filter((c) => c === "check").length;
		const start = checks();
		h.power.emit("resume"); await h.settle();
		assert.equal(checks(), start);
		h.setClock(h.clock() + RESUME_RECHECK_MS);
		h.power.emit("resume"); await h.settle();
		assert.equal(checks(), start + 1);
	});

	it("sign-out from the app asks first; confirming revokes and locks", async () => {
		const h = await running();
		h.setDialog(1);
		assert.equal(await h.gate.signOutFromApp(null), false);
		assert.ok(!h.calls.includes("signOut"));
		h.setDialog(0);
		assert.equal(await h.gate.signOutFromApp(null), true);
		assert.ok(h.calls.includes("signOut"));
		assert.ok(h.calls.includes("closeMain(gate open: true)"));
		assert.equal(h.gate.locked(), true);
	});
});

describe("loopback callback page", () => {
	it("is static text in the chosen language", () => {
		assert.match(callbackPage("zh", "done"), /已登录/);
		assert.match(callbackPage("en", "failed"), /not completed/);
		assert.match(callbackPage("en", "unknown"), /not completed/);
		assert.ok(!callbackPage("en", "done").includes("<script"));
	});
});

// ─── main.cjs wiring ────────────────────────────────────────────────────────

const mainFile = fileURLToPath(new URL("../electron/main.cjs", import.meta.url));
const mainSource = readFileSync(mainFile, "utf8");
const mainRequire = createRequire(mainFile);

describe("main.cjs: which builds get the gate", () => {
	function gateFor({ packaged, localBuild = false, env = {} }: { packaged: boolean; localBuild?: boolean; env?: Record<string, string> }) {
		const electron = {
			app: { setName() {}, getPath: () => path.join(tmpdir(), "lh-hub-wiring"), setPath() {}, requestSingleInstanceLock: () => false, quit() {}, isPackaged: packaged, getVersion: () => "1.0.0", getLocale: () => "en-US" },
			BrowserWindow: class {}, ipcMain: { handle() {}, on() {} },
			nativeTheme: { themeSource: "system" },
			session: { defaultSession: {} },
		};
		const logs: string[] = [];
		const context = createContext({
			require: (id: string) => {
				if (id === "electron") return electron;
				if (id === "../package.json" && localBuild) return { ...mainRequire(id), lhLocalBuild: true };
				if (id === "node:fs") return { ...mainRequire("node:fs"), appendFileSync: (_f: string, line: string) => logs.push(line), mkdirSync() {} };
				return mainRequire(id);
			},
			process: { argv: [], env, platform: "win32", on() {} },
			__dirname: path.dirname(mainFile), URL, AbortController, console: { log() {} },
		});
		runInContext(mainSource, context, { filename: mainFile });
		const gate = runInContext(`createHubGateIfApplies(${JSON.stringify(env.LH_DEV_URL)})`, context);
		return { gate, logs };
	}
	it("official packaged release without LH_HUB_GATE: off (sign-in optional, no Hub calls)", () => {
		const { gate, logs } = gateFor({ packaged: true });
		assert.equal(gate, null);
		assert.equal(logs.some((l) => l.includes("hub: admission gate on")), false);
	});
	it("official packaged release with LH_HUB_GATE=1: on, with the Hub URL from package.json", () => {
		const { gate, logs } = gateFor({ packaged: true, env: { LH_HUB_GATE: "1" } });
		assert.ok(gate);
		assert.ok(logs.some((l) => l.includes("hub: admission gate on (https://hub.lumenstudy.dpdns.org)")));
	});
	it("local fork builds, unpackaged runs and the dev shell: off", () => {
		assert.equal(gateFor({ packaged: true, localBuild: true }).gate, null);
		assert.equal(gateFor({ packaged: false }).gate, null);
		assert.equal(gateFor({ packaged: false, env: { LH_DEV_URL: "http://localhost:3000" } }).gate, null);
	});
	it("LH_HUB_GATE=1 forces it on; LH_HUB_URL picks the Hub; a bad override falls back to the built-in Hub", () => {
		const forced = gateFor({ packaged: false, env: { LH_DEV_URL: "http://localhost:3000", LH_HUB_GATE: "1", LH_HUB_URL: "http://127.0.0.1:4020" } });
		assert.ok(forced.gate);
		assert.ok(forced.logs.some((l) => l.includes("(http://127.0.0.1:4020)")));
		const bad = gateFor({ packaged: true, env: { LH_HUB_GATE: "1", LH_HUB_URL: "http://hub.example.test" } });
		assert.ok(bad.logs.some((l) => l.includes("(https://hub.lumenstudy.dpdns.org)")));
	});
	it("package.json carries the Hub URL", () => {
		assert.equal(mainRequire("../package.json").lumenHubUrl, "https://hub.lumenstudy.dpdns.org");
	});
});

describe("main.cjs: the real boot with the gate forced on (mock Hub)", () => {
	let hub: Awaited<ReturnType<typeof startMockHub>>;
	let userData: string;
	before(async () => { hub = await startMockHub(); userData = await mkdtemp(path.join(tmpdir(), "lh-hub-boot-")); });
	after(async () => { await hub.close(); await rm(`${userData}-dev`, { recursive: true, force: true }); await rm(userData, { recursive: true, force: true }); });

	it("shows only the gate until sign-in, then opens the main window, closes the gate and serves the account row", async () => {
		const devUrl = "http://127.0.0.1:9000";
		const windows: BootWindow[] = [];
		const handlers = new Map<string, (event: unknown, value?: unknown) => unknown>();
		class BootContents extends FakeContents {
			id = windows.length;
			getZoomFactor() { return 1; }
			isLoadingMainFrame() { return false; }
		}
		class BootWindow extends EventEmitter {
			webContents = new BootContents();
			destroyed = false;
			url: string | null = null;
			file: string | null = null;
			constructor(readonly options: Record<string, any>) { super(); windows.push(this); }
			static getAllWindows() { return windows.filter((w) => !w.destroyed); }
			static fromWebContents(contents: unknown) { return windows.find((w) => w.webContents === contents); }
			loadURL(url: string) { this.url = url; this.webContents.mainFrame = { url: `${url}/` }; return Promise.resolve(); }
			loadFile(file: string) { this.file = file; return Promise.resolve(); }
			isDestroyed() { return this.destroyed; }
			isMinimized() { return false; }
			show() {} focus() {} restore() {}
			close() { this.destroyed = true; this.emit("closed"); }
			setBackgroundColor() {} setTitleBarOverlay() {}
		}
		const opened: string[] = [];
		const app = Object.assign(new EventEmitter(), {
			setName() {}, getPath: () => userData, setPath: (_: string, value: string) => { userData = value; },
			requestSingleInstanceLock: () => false, quit: () => opened.push("quit"), whenReady: async () => {},
			isPackaged: false, getVersion: () => "1.0.0", getLocale: () => "en-US",
		});
		const electron = {
			app, BrowserWindow: BootWindow,
			Menu: { buildFromTemplate: (v: unknown) => v, setApplicationMenu() {} },
			ipcMain: { handle: (name: string, fn: (event: unknown, value?: unknown) => unknown) => handlers.set(name, fn), on() {} },
			nativeTheme: { themeSource: "system" },
			session: {
				defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} },
				fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }),
			},
			net: { fetch: (url: string, init: RequestInit) => fetch(url, init) },
			powerMonitor: new EventEmitter(),
			shell: {
				openExternal: async (target: string) => {
					opened.push(new URL(target).pathname);
					const answer = await fetch(target, { redirect: "manual" });
					await (await fetch(answer.headers.get("location")!)).text();
				},
			},
			dialog: { showMessageBox: async () => ({ response: 0 }) },
		};
		const context = createContext({
			require: (id: string) => {
				if (id === "electron") return electron;
				if (id === "./dev-server-readiness.cjs") return { waitForDevServer: async () => {} };
				return mainRequire(id);
			},
			process: { argv: [], env: { LH_DEV_URL: devUrl, LH_HUB_GATE: "1", LH_HUB_URL: hub.url }, platform: "win32", on() {} },
			__dirname: path.dirname(mainFile), URL, AbortController, console: { log() {} },
			setInterval, setTimeout,
		});
		runInContext(mainSource, context, { filename: mainFile });
		opened.length = 0; // the declined single-instance lock's quit, which keeps main() for this test to call
		let booted = false;
		const boot = (runInContext("main()", context) as Promise<void>).then(() => { booted = true; });
		for (let i = 0; i < 50 && !windows.length; i++) await new Promise((r) => setTimeout(r, 10));
		assert.equal(windows.length, 1, "only the gate window exists");
		const gate = windows[0]!;
		assert.match(gate.file!, /hub-gate[\\/]index\.html$/);
		assert.equal(gate.url, null);
		assert.equal(booted, false);
		assert.equal(handlers.has("lh:chatgpt:control"), false, "no app IPC is registered before admission");

		await handlers.get("lh:hub-gate:action")!({ sender: gate.webContents, senderFrame: gate.webContents.mainFrame }, { op: "sign-in" });
		await boot;
		assert.deepEqual(opened, ["/oauth2/authorize"]);
		const main = windows.find((w) => w.url === devUrl)!;
		assert.ok(main, "the main window opened after admission");
		assert.equal(gate.destroyed, true, "the gate closed");
		assert.ok(!opened.includes("quit"));

		const event = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
		assert.deepEqual(JSON.parse(JSON.stringify(await handlers.get("lh:hub:account")!(event))), { name: "Mock Learner", email: "learner@example.test" });
		await assert.rejects(async () => handlers.get("lh:hub:account")!({ sender: gate.webContents, senderFrame: gate.webContents.mainFrame }), /Untrusted/);

		const session = JSON.parse(await readFile(path.join(userData, "hub-session.json"), "utf8"));
		assert.equal(session.hubUrl, hub.url);
		assert.ok(session.lastAdmittedAt);
		const log = await readFile(path.join(userData, "logs", "main.log"), "utf8");
		assert.ok(!log.includes(session.tokens.accessToken) && !log.includes(session.tokens.refreshToken), "main.log carries no tokens");

		// Sign-out from the account row: the gate comes back, the main window goes.
		assert.equal(await handlers.get("lh:hub:sign-out")!(event), true);
		assert.equal(main.destroyed, true);
		const again = BootWindow.getAllWindows();
		assert.equal(again.length, 1);
		assert.ok(again[0]!.file);
		assert.ok(!opened.includes("quit"));
		assert.equal(JSON.parse(await readFile(path.join(userData, "hub-session.json"), "utf8")).tokens, null);
	});
});

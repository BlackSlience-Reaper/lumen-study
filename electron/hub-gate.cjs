"use strict";
/**
 * The Lumen Hub gate window (spec v2 §2.6, owner 2026-12-07): a small local
 * page (electron/hub-gate/) shown before the main window when the gate is
 * on (LH_HUB_GATE=1 only, while sign-in is optional), and again whenever a running app loses its admission
 * (banned, revoked, signed out, or offline beyond the grace period).
 *
 * The page is bundled with the app — no remote content — and runs
 * sandboxed in its own in-memory session with no permissions and no
 * navigation. Its preload exposes one state channel and one action channel;
 * actions are accepted only from this window's own main frame.
 *
 * No Electron imports: main.cjs injects BrowserWindow, ipcMain, session,
 * powerMonitor and the rest, so tests can drive the controller with fakes.
 */
const path = require("node:path");

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** A wake from sleep re-checks only when the last check is this old. */
const RESUME_RECHECK_MS = 60 * 60 * 1000;
const STATE_CHANNEL = "lh:hub-gate:state";
const ACTION_CHANNEL = "lh:hub-gate:action";
const PARTITION = "lh-hub-gate";

const CALLBACK_PAGES = {
	en: {
		done: ["Signed in", "You can close this tab and return to Lumen Study."],
		failed: ["Sign-in was not completed", "Return to Lumen Study to try again."],
		notFound: ["Not found", ""],
	},
	zh: {
		done: ["已登录", "可以关闭此页面，回到 Lumen Study。"],
		failed: ["登录没有完成", "请回到 Lumen Study 重试。"],
		notFound: ["页面不存在", ""],
	},
};

const SIGN_OUT_CONFIRM = {
	en: { message: "Sign out of Lumen Hub?", detail: "Lumen Study closes its window and asks you to sign in again. Your learning data stays on this computer.", ok: "Sign Out", cancel: "Cancel" },
	zh: { message: "退出 Lumen Hub 登录？", detail: "Lumen Study 会关闭主窗口并要求重新登录。学习数据仍保留在这台电脑上。", ok: "退出登录", cancel: "取消" },
};

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The page the browser shows after the loopback redirect. Static text only. */
function callbackPage(language, kind) {
	const [title, body] = (CALLBACK_PAGES[language] ?? CALLBACK_PAGES.en)[kind] ?? CALLBACK_PAGES.en.failed;
	return `<!doctype html><html lang="${language === "zh" ? "zh-CN" : "en"}"><head><meta charset="utf-8"><title>Lumen Study</title>`
		+ `<meta name="viewport" content="width=device-width,initial-scale=1"><style>`
		+ `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf9f5;color:#3d3d3a;font:15px/1.6 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif}`
		+ `@media (prefers-color-scheme:dark){body{background:#262624;color:#faf9f5}}main{max-width:360px;padding:24px;text-align:center}`
		+ `h1{font:600 20px/1.3 Georgia,"Source Serif 4",serif;margin:0 0 8px}p{margin:0;opacity:.75}</style></head>`
		+ `<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p></main></body></html>`;
}

/** What the page renders for a decision from hub-auth.decide(). */
function viewFor(decision) {
	if (decision.screen === "banned") return { screen: "banned", ban: decision.ban ?? null };
	if (decision.screen === "offline") return { screen: "offline" };
	return { screen: "signin" };
}

/**
 * deps: client (hub-auth createHubClient), hubUrl, productName, platform,
 * BrowserWindow, ipcMain, session, powerMonitor?, dialog?, openExternal(url),
 * language() → "zh" | "en", appearance() → { mode, background },
 * chromeColors(appearance), log(line), quit(), reopenMain() → opens the main
 * window after a re-admission while running, closeMainWindows(),
 * setInterval?, now?.
 */
function createHubGate(deps) {
	const now = deps.now ?? (() => Date.now());
	let win = null;
	let admitted = false;
	let running = false;
	let view = { screen: "checking" };
	let busy = false;
	let signInAbort = null;
	let lastCheckAt = 0;
	let waiters = [];
	let closingAfterAdmission = false;
	let partitionReady = false;

	function state() {
		const account = deps.client.account();
		return {
			...view,
			busy,
			language: deps.language(),
			theme: deps.appearance(),
			platform: deps.platform,
			productName: deps.productName,
			account: account ? account.name ?? account.email ?? null : null,
		};
	}

	function push() {
		if (!win || win.isDestroyed()) return;
		try { win.webContents.send(STATE_CHANNEL, state()); } catch { /* window mid-teardown */ }
	}

	function setView(next) {
		view = next;
		push();
	}

	function setBusy(value) {
		busy = value;
		push();
	}

	function fromGate(event) {
		return !!win && !win.isDestroyed() && event?.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
	}

	function lockDownPartition() {
		if (partitionReady || !deps.session) return;
		partitionReady = true;
		const gateSession = deps.session.fromPartition(PARTITION);
		gateSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
		gateSession.setPermissionCheckHandler(() => false);
	}

	function openWindow() {
		if (win && !win.isDestroyed()) {
			push();
			if (win.isMinimized()) win.restore();
			win.show();
			win.focus();
			return win;
		}
		lockDownPartition();
		const colors = deps.chromeColors(deps.appearance());
		const gate = new deps.BrowserWindow({
			width: 460,
			height: 620,
			resizable: false,
			maximizable: false,
			fullscreenable: false,
			title: deps.productName,
			backgroundColor: colors.color,
			show: false,
			...(deps.platform === "darwin"
				? { titleBarStyle: "hiddenInset" }
				: { titleBarStyle: "hidden", titleBarOverlay: colors, autoHideMenuBar: true }),
			webPreferences: {
				contextIsolation: true,
				sandbox: true,
				nodeIntegration: false,
				spellcheck: false,
				partition: PARTITION,
				preload: path.join(__dirname, "hub-gate-preload.cjs"),
			},
		});
		win = gate;
		gate.webContents.on("will-navigate", (event) => event.preventDefault());
		gate.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
		gate.webContents.on("did-finish-load", push);
		gate.once("ready-to-show", () => { gate.show(); gate.focus(); });
		gate.on("closed", () => {
			if (win === gate) win = null;
			// Closing the gate before admission is leaving the app.
			if (!closingAfterAdmission && !admitted) {
				signInAbort?.abort();
				deps.quit();
			}
		});
		void gate.loadFile(path.join(__dirname, "hub-gate", "index.html"));
		return gate;
	}

	function closeWindow() {
		if (!win || win.isDestroyed()) return;
		closingAfterAdmission = true;
		try { win.close(); } finally { closingAfterAdmission = false; }
	}

	function admitNow() {
		admitted = true;
		view = { screen: "checking" };
		const pending = waiters;
		waiters = [];
		if (pending.length) {
			// Launch: main() opens the main window, then calls dismiss().
			for (const resolve of pending) resolve();
			return;
		}
		if (running) {
			deps.reopenMain();
			closeWindow();
		}
	}

	/** Show the gate over a running app: the gate first, so closing the
	 * main windows never leaves the app without a window. */
	function lock(next) {
		admitted = false;
		setView(next);
		openWindow();
		deps.closeMainWindows();
	}

	function apply(outcome, { retry = false } = {}) {
		lastCheckAt = now();
		const decision = deps.client.decide(outcome);
		if (decision.action === "open") {
			if (!admitted) admitNow();
			return;
		}
		const next = viewFor(decision);
		if (retry && next.screen === "offline") next.error = "unreachable";
		if (admitted) lock(next);
		else setView(next);
	}

	async function signIn() {
		if (busy) return;
		signInAbort = new AbortController();
		const { signal } = signInAbort;
		setView({ screen: "waiting" });
		try {
			const outcome = await deps.client.signIn({ signal });
			apply(outcome);
		} catch (error) {
			const code = error?.code ?? "failed";
			deps.log(`hub: sign-in ended (${code})`);
			setView({ screen: "signin", error: code === "cancelled" ? null : code });
		} finally {
			if (signInAbort?.signal === signal) signInAbort = null;
		}
		// The browser had the focus; bring the result forward.
		if (win && !win.isDestroyed()) { win.show(); win.focus(); }
	}

	async function retry() {
		if (busy) return;
		setBusy(true);
		try { apply(await deps.client.check(), { retry: true }); }
		finally { setBusy(false); }
	}

	async function signOutHere() {
		if (busy) return;
		setBusy(true);
		try {
			await deps.client.signOut();
			setView({ screen: "signin" });
		} finally { setBusy(false); }
	}

	async function onAction(event, message) {
		if (!fromGate(event)) {
			deps.log("hub: ignored a gate action from an untrusted sender");
			return null;
		}
		const op = message?.op;
		if (op === "state") return state();
		if (op === "sign-in") void signIn();
		else if (op === "cancel") signInAbort?.abort();
		else if (op === "retry") void retry();
		else if (op === "sign-out") void signOutHere();
		else if (op === "privacy") deps.openExternal(`${deps.hubUrl}/${deps.language()}/privacy`);
		return null;
	}

	deps.ipcMain.handle(ACTION_CHANNEL, onAction);

	/** Launch: resolves once this install may open the main window. A stored
	 * session is checked silently; the gate appears only when needed. */
	async function admit() {
		if (!deps.client.session()) await deps.client.load();
		if (!deps.client.signedIn()) {
			setView({ screen: "signin" });
			openWindow();
		} else {
			const outcome = await deps.client.check();
			lastCheckAt = now();
			const decision = deps.client.decide(outcome);
			if (decision.action === "open") {
				admitted = true;
				return;
			}
			setView(viewFor(decision));
			openWindow();
		}
		await new Promise((resolve) => waiters.push(resolve));
	}

	async function periodicCheck() {
		if (!admitted || busy) return;
		try {
			const outcome = await deps.client.check();
			// Admission may have been lost meanwhile (sign-out); never reopen from here.
			if (admitted) apply(outcome);
		} catch (error) {
			deps.log(`hub: periodic check failed (${error?.message ?? error})`);
		}
	}

	/** After the main window opened: re-check every 24 h and on wake. */
	function startPeriodic() {
		running = true;
		const timer = (deps.setInterval ?? setInterval)(() => void periodicCheck(), CHECK_INTERVAL_MS);
		timer?.unref?.();
		deps.powerMonitor?.on("resume", () => {
			if (now() - lastCheckAt >= RESUME_RECHECK_MS) void periodicCheck();
		});
	}

	/** Sign-out from the main window's account menu. */
	async function signOutFromApp(parent) {
		const language = deps.language();
		const text = SIGN_OUT_CONFIRM[language] ?? SIGN_OUT_CONFIRM.en;
		if (deps.dialog) {
			const { response } = await deps.dialog.showMessageBox(parent ?? undefined, {
				type: "question", buttons: [text.ok, text.cancel], defaultId: 0, cancelId: 1,
				message: text.message, detail: text.detail, noLink: true,
			});
			if (response !== 0) return false;
		}
		await deps.client.signOut();
		lock({ screen: "signin" });
		return true;
	}

	return {
		/** Read the stored session; call before admit(). */
		ready: () => deps.client.session() ? Promise.resolve() : deps.client.load(),
		/** Whether a sign-in was stored when the app started. */
		signedInAtLaunch: () => deps.client.signedIn(),
		admit,
		startPeriodic,
		signOutFromApp,
		/** Close the gate after main() opened the first main window. */
		dismiss: closeWindow,
		locked: () => !admitted,
		show: openWindow,
		account: () => deps.client.account(),
		callbackPage: (kind) => callbackPage(deps.language(), kind),
		// Test seams.
		periodicCheck,
		state,
		window: () => win,
	};
}

module.exports = { createHubGate, callbackPage, viewFor, STATE_CHANNEL, ACTION_CHANNEL, PARTITION, CHECK_INTERVAL_MS, RESUME_RECHECK_MS };

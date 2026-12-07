"use strict";
/**
 * Desktop attention (owner, 2026-12-06): the server child reports every
 * settled turn over its IPC channel ({ channel: "lh:attention", chatId,
 * title, kind } — src/server/desktop-attention.ts). While the app window is
 * in the background (not focused: minimized or behind another program):
 *   - the taskbar button flashes and stays highlighted, like Claude's
 *     (owner, 2026-12-06: BrowserWindow.flashFrame), until the window gets
 *     focus;
 *   - a system notification titled with the session's name and saying what
 *     the turn left; clicking it brings the window forward and opens that
 *     session.
 * Each has its own Settings → General toggle (general.taskbarHighlight,
 * general.systemNotifications; absent = on). Windows has no permission
 * prompt for desktop apps: notifications work through the Start Menu
 * shortcut's AppUserModelID (set in main.cjs) and are switched off in the
 * system's notification settings.
 */

const KINDS = ["error", "question", "problem", "plan", "reply"];

const BODIES = {
	en: {
		question: "The tutor is waiting for your answer",
		problem: "A practice problem is waiting for you",
		plan: "The teaching plan needs your approval",
		reply: "The tutor finished replying",
		error: "The reply failed",
	},
	zh: {
		question: "导师在等你回答",
		problem: "练习题在等你作答",
		plan: "教学计划等你确认",
		reply: "导师回复完了",
		error: "回复出错了",
	},
};

/** The settings.json general section as the shell reads it: only an explicit
 * false turns a signal off; the language falls back to the system's, the
 * same rule as the renderer (zh-* reads as Chinese). */
function attentionSettings(general, systemLocale) {
	const g = general && typeof general === "object" ? general : {};
	const language = g.language === "zh" || g.language === "en"
		? g.language
		: String(systemLocale || "").toLowerCase().startsWith("zh") ? "zh" : "en";
	return { highlight: g.taskbarHighlight !== false, notify: g.systemNotifications !== false, language };
}

function validMessage(message) {
	return !!message && message.channel === "lh:attention"
		&& typeof message.chatId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(message.chatId)
		&& typeof message.title === "string" && KINDS.includes(message.kind);
}

/**
 * deps: getWindow() → the app window or null; readGeneral() → settings.json's
 * general section (or null); systemLocale() → app.getLocale();
 * Notification — Electron's; openChat(win, chatId);
 * log(line).
 */
function createAttention(deps) {
	// Live notifications stay referenced so their click handler survives
	// garbage collection while they sit in the notification center.
	const live = new Set();
	const LIVE_MAX = 20;

	function handle(message) {
		if (!validMessage(message)) return;
		const win = deps.getWindow();
		if (!win || win.isDestroyed() || win.isFocused()) return;
		const settings = attentionSettings(deps.readGeneral(), deps.systemLocale());
		const body = BODIES[settings.language][message.kind];
		try {
			if (settings.highlight) win.flashFrame(true);
		} catch (err) {
			deps.log(`attention: taskbar highlight failed: ${err?.message ?? err}`);
		}
		try {
			if (settings.notify && deps.Notification.isSupported()) {
				const n = new deps.Notification({ title: message.title || "Lumen Study", body });
				const drop = () => live.delete(n);
				n.on("click", () => {
					drop();
					const target = deps.getWindow();
					if (target && !target.isDestroyed()) deps.openChat(target, message.chatId);
				});
				n.on("close", drop);
				n.on("failed", (_event, error) => {
					drop();
					deps.log(`attention: notification failed: ${error}`);
				});
				live.add(n);
				if (live.size > LIVE_MAX) live.delete(live.values().next().value);
				n.show();
			}
		} catch (err) {
			deps.log(`attention: notification failed: ${err?.message ?? err}`);
		}
	}

	/** The window got focus: the highlight goes. */
	function clear(win) {
		try {
			if (win && !win.isDestroyed()) win.flashFrame(false);
		} catch (err) {
			deps.log(`attention: clearing the taskbar highlight failed: ${err?.message ?? err}`);
		}
	}

	return { handle, clear };
}

module.exports = { createAttention, attentionSettings, BODIES };

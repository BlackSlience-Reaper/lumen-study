/* The Lumen Hub gate page. State comes from main (electron/hub-gate.cjs)
 * through window.lumenGate; all text is set with textContent. */
"use strict";

const STRINGS = {
	en: {
		reason: "To keep accounts secure, Lumen Study needs you to sign in with a Lumen Hub account.",
		checking: "Verifying your account…",
		signIn: "Sign in in browser",
		providers: "Google and GitHub may need a proxy on mainland China networks; Linux.do works directly.",
		waitingTitle: "Continue in your browser",
		waitingBody: "Finish signing in on the page that just opened, then come back here.",
		cancel: "Cancel",
		offlineTitle: "Connect to verify",
		offlineBody: "Lumen Study can't reach Lumen Hub, and this device was last verified more than 7 days ago. Connect to the internet, then try again.",
		retry: "Try again",
		bannedTitle: "This account is suspended",
		signedInAs: "Signed in as {name}",
		reasonLabel: "Reason",
		noReason: "No reason was given.",
		until: "Suspended until {date}.",
		noEnd: "This suspension has no end date.",
		appeal: "If you think this is a mistake, contact the Lumen Hub administrators through the Hub website to appeal. Your learning data stays on this computer.",
		checkAgain: "Check again",
		signOut: "Sign out",
		privacyText: "Signing in records this device's name, system and app version to protect accounts.",
		privacy: "Privacy",
		errors: {
			unreachable: "Can't reach Lumen Hub. Check your network or proxy, then try again.",
			timeout: "Sign-in timed out. Try again.",
			denied: "Sign-in was declined in the browser.",
			failed: "Sign-in failed. Try again.",
			stillOffline: "Still can't reach Lumen Hub.",
		},
	},
	zh: {
		reason: "为保障账号安全，使用 Lumen Study 需要登录 Lumen Hub 账号。",
		checking: "正在验证账号…",
		signIn: "在浏览器中登录",
		providers: "国内网络下 Google、GitHub 可能需要代理；Linux.do 可直接使用。",
		waitingTitle: "请在浏览器中继续",
		waitingBody: "在刚打开的页面完成登录后，回到这里。",
		cancel: "取消",
		offlineTitle: "需要联网验证",
		offlineBody: "无法连接 Lumen Hub，且这台设备上次验证已超过 7 天。请联网后重试。",
		retry: "重试",
		bannedTitle: "账号已被封禁",
		signedInAs: "当前账号：{name}",
		reasonLabel: "原因",
		noReason: "未提供原因。",
		until: "封禁到 {date}。",
		noEnd: "此封禁没有到期时间。",
		appeal: "如有异议，请通过 Lumen Hub 网站联系管理员申诉。学习数据仍保留在这台电脑上。",
		checkAgain: "重新检查",
		signOut: "退出登录",
		privacyText: "登录会记录本设备的名称、系统和客户端版本，用于账号安全。",
		privacy: "隐私说明",
		errors: {
			unreachable: "无法连接 Lumen Hub，请检查网络或代理后重试。",
			timeout: "登录超时，请重试。",
			denied: "已在浏览器中拒绝授权。",
			failed: "登录失败，请重试。",
			stillOffline: "仍然无法连接 Lumen Hub。",
		},
	},
};

const $ = (id) => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;

function errorText(t, code) {
	if (!code) return null;
	if (code === "unreachable" || code === "discovery" || code === "loopback") return t.errors.unreachable;
	return t.errors[code] ?? t.errors.failed;
}

function render(state) {
	if (!state) return;
	const language = state.language === "zh" ? "zh" : "en";
	const t = STRINGS[language];
	const root = document.documentElement;
	root.lang = language === "zh" ? "zh-CN" : "en";
	root.dataset.mode = state.theme?.mode === "light" ? "light" : "dark";
	if (typeof state.theme?.background === "string" && HEX.test(state.theme.background)) root.style.setProperty("--background", state.theme.background);
	else root.style.removeProperty("--background");
	root.dataset.platform = state.platform ?? "";

	text("product", state.productName || "Lumen Study");
	text("reason", t.reason);
	text("checking-text", t.checking);
	text("sign-in", t.signIn);
	text("providers", t.providers);
	text("waiting-title", t.waitingTitle);
	text("waiting-body", t.waitingBody);
	text("cancel", t.cancel);
	text("offline-title", t.offlineTitle);
	text("offline-body", t.offlineBody);
	text("retry-offline", t.retry);
	text("banned-title", t.bannedTitle);
	text("banned-reason-label", t.reasonLabel);
	text("banned-appeal", t.appeal);
	text("retry-banned", t.checkAgain);
	text("sign-out", t.signOut);
	text("privacy-text", t.privacyText);
	text("privacy", t.privacy);

	const screen = ["checking", "signin", "waiting", "offline", "banned"].includes(state.screen) ? state.screen : "checking";
	for (const section of document.querySelectorAll("section[data-screen]")) section.hidden = section.dataset.screen !== screen;

	const signinError = screen === "signin" ? errorText(t, state.error) : null;
	$("signin-error").hidden = !signinError;
	text("signin-error", signinError ?? "");
	const offlineError = screen === "offline" && state.error ? t.errors.stillOffline : null;
	$("offline-error").hidden = !offlineError;
	text("offline-error", offlineError ?? "");

	if (screen === "banned") {
		const reason = state.ban?.reason?.[language];
		text("banned-reason", reason || t.noReason);
		const expires = state.ban?.expiresAt ? new Date(state.ban.expiresAt) : null;
		text("banned-expiry", expires && !Number.isNaN(expires.getTime())
			? fill(t.until, { date: expires.toLocaleString(language === "zh" ? "zh-CN" : "en-US", { dateStyle: "long", timeStyle: "short" }) })
			: t.noEnd);
		$("banned-account").hidden = !state.account;
		text("banned-account", state.account ? fill(t.signedInAs, { name: state.account }) : "");
	}

	for (const id of ["sign-in", "retry-offline", "retry-banned", "sign-out"]) $(id).disabled = !!state.busy;
	document.title = state.productName || "Lumen Study";
}

const gate = window.lumenGate;
const bind = (id, op) => $(id).addEventListener("click", () => gate?.act(op));
bind("sign-in", "sign-in");
bind("cancel", "cancel");
bind("retry-offline", "retry");
bind("retry-banned", "retry");
bind("sign-out", "sign-out");
bind("privacy", "privacy");
gate?.onState(render);
void gate?.state().then(render);

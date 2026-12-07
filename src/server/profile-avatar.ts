import fs from "node:fs";
import path from "node:path";
import { PROFILE_AVATAR_FILE } from "../../config.ts";
import { emit } from "../core/events.ts";
import { CURRENT_SETTINGS_VERSION } from "../core/settings.ts";
import { stores } from "./stores.ts";

/**
 * THE LEARNER'S AVATAR (owner 2026-12-06): one picture beside the settings
 * record, data/profile/avatar.webp. The client crops it to a square and
 * scales it to 256×256 WebP before upload; the server only checks that it
 * is a small WebP. settings profile.avatar holds the version stamp, which
 * the client appends to the image URL so a replaced picture is never a
 * cached one.
 */

/** Larger than any 256×256 WebP the client writes. */
export const AVATAR_MAX_BYTES = 512 * 1024;

/** RIFF....WEBP — the only format accepted. */
export function isWebp(bytes: Uint8Array): boolean {
	return bytes.length > 12
		&& bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
		&& bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
}

export function readAvatar(): Buffer | null {
	try { return fs.readFileSync(/* turbopackIgnore: true */ PROFILE_AVATAR_FILE); }
	catch { return null; }
}

function writeStamp(avatar: number | undefined): void {
	const current = stores.settingsStore.readSettings();
	const { avatar: _old, ...profile } = current?.profile ?? {};
	stores.settingsStore.writeSettings({ ...(current ?? { version: CURRENT_SETTINGS_VERSION }), profile: { ...profile, ...(avatar ? { avatar } : {}) } });
	emit("profile-changed", {});
}

/** Saves the picture and stamps the record; returns the new stamp. */
export function saveAvatar(bytes: Uint8Array): number {
	fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(PROFILE_AVATAR_FILE), { recursive: true });
	const temp = `${PROFILE_AVATAR_FILE}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(/* turbopackIgnore: true */ temp, bytes);
	try { fs.renameSync(/* turbopackIgnore: true */ temp, PROFILE_AVATAR_FILE); }
	catch (error) { fs.rmSync(/* turbopackIgnore: true */ temp, { force: true }); throw error; }
	// A stamp never repeats, even for two saves in one millisecond.
	const previous = stores.settingsStore.readSettings()?.profile?.avatar ?? 0;
	const stamp = Math.max(Date.now(), previous + 1);
	writeStamp(stamp);
	return stamp;
}

export function deleteAvatar(): void {
	fs.rmSync(/* turbopackIgnore: true */ PROFILE_AVATAR_FILE, { force: true });
	writeStamp(undefined);
}

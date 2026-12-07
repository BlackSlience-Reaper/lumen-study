"use client";

/**
 * THE LEARNER'S PROFILE ON THE CLIENT (owner 2026-12-06): the name and
 * avatar the sidebar's account row shows. Name: settings profile.name (the
 * identity check's name screen, Settings → General → Profile). Avatar:
 * data/profile/avatar.webp behind /api/profile/avatar, versioned by
 * settings profile.avatar; without one the name's first letter shows on a
 * colored circle.
 *
 * The root layout seeds the stored profile; the provider re-reads it when
 * the server says it changed (profile-changed), on every channel resync,
 * and after a Settings write.
 */

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { UserRoundIcon } from "lucide-react";
import type { ProfileSettings } from "@/src/core";
import { useServerEvent, useServerResync } from "@/components/server-events";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { cn } from "@/lib/utils";

interface ProfileValue {
	profile: ProfileSettings;
	refresh: () => void;
}

const ProfileContext = createContext<ProfileValue>({ profile: {}, refresh: () => {} });

export function ProfileProvider({ initial, children }: { initial: ProfileSettings | undefined; children: ReactNode }) {
	const [profile, setProfile] = useState<ProfileSettings>(initial ?? {});
	const refresh = useCallback(() => {
		void fetch("/api/settings", { cache: "no-store" })
			.then((res) => res.ok ? res.json() : null)
			.then((body: { settings?: { profile?: ProfileSettings } | null } | null) => {
				if (body) setProfile(body.settings?.profile ?? {});
			})
			.catch(() => {});
	}, []);
	useServerEvent("profile-changed", refresh);
	useServerResync(refresh);
	useSettingsSaved((section) => { if (section === "profile") refresh(); });
	const value = useMemo(() => ({ profile, refresh }), [profile, refresh]);
	return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileValue {
	return useContext(ProfileContext);
}

export function avatarUrl(stamp: number): string {
	return `/api/profile/avatar?v=${stamp}`;
}

/** The first letter (or CJK character) of a name, upper-cased. */
export function nameInitial(name: string | undefined): string | null {
	const first = name?.trim() ? Array.from(name.trim())[0]! : null;
	return first ? first.toLocaleUpperCase() : null;
}

/** A stable hue per name, so a letter avatar keeps its color. */
export function nameHue(name: string): number {
	let hash = 0;
	for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
	return hash % 360;
}

/** The round avatar: the picture, else the initial, else a person glyph. */
export function ProfileAvatar({ name, avatar, preview, size = 24, className }: {
	name?: string;
	avatar?: number;
	/** An object URL shown instead of the stored picture (an unsaved pick). */
	preview?: string | null;
	size?: number;
	className?: string;
}) {
	const style = { width: size, height: size };
	const src = preview ?? (avatar ? avatarUrl(avatar) : null);
	if (src) {
		// eslint-disable-next-line @next/next/no-img-element -- a local, already-scaled picture
		return <img src={src} alt="" aria-hidden="true" data-testid="profile-avatar-image" style={style} className={cn("shrink-0 rounded-full object-cover", className)} />;
	}
	const initial = nameInitial(name);
	if (!initial) {
		return <span aria-hidden="true" data-testid="profile-avatar-empty" style={style}
			className={cn("flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground", className)}>
			<UserRoundIcon style={{ width: size * 0.6, height: size * 0.6 }} />
		</span>;
	}
	return <span aria-hidden="true" data-testid="profile-avatar-initial" style={{ ...style, fontSize: size * 0.45, backgroundColor: `hsl(${nameHue(name!.trim())} 45% 45%)` }}
		className={cn("flex shrink-0 select-none items-center justify-center rounded-full font-medium text-white", className)}>
		{initial}
	</span>;
}

/** The size every saved avatar has. */
export const AVATAR_SIZE = 256;

/** Center-crops an image file to a square and scales it to 256×256 WebP. */
export async function prepareAvatar(file: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	try {
		const side = Math.min(bitmap.width, bitmap.height);
		if (side < 1) throw new Error("empty image");
		const canvas = document.createElement("canvas");
		canvas.width = AVATAR_SIZE;
		canvas.height = AVATAR_SIZE;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("no canvas");
		context.imageSmoothingQuality = "high";
		context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
		if (!blob || blob.type !== "image/webp") throw new Error("webp encoding unavailable");
		return blob;
	} finally {
		bitmap.close();
	}
}

/** Uploads a prepared picture; resolves to the new stamp. */
export async function uploadAvatar(picture: Blob): Promise<number> {
	const res = await fetch("/api/profile/avatar", { method: "PUT", headers: { "content-type": "image/webp" }, body: picture });
	const body = await res.json().catch(() => null) as { avatar?: unknown; error?: unknown } | null;
	if (!res.ok || typeof body?.avatar !== "number") throw new Error(typeof body?.error === "string" ? body.error : `HTTP ${res.status}`);
	notifySettingsSaved("profile");
	return body.avatar;
}

export async function removeAvatar(): Promise<void> {
	const res = await fetch("/api/profile/avatar", { method: "DELETE" });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	notifySettingsSaved("profile");
}

/** Saves the display name (blank clears it); resolves to the stored profile. */
export async function saveProfileName(name: string): Promise<ProfileSettings> {
	const res = await fetch("/api/settings/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
	const body = await res.json().catch(() => null) as { settings?: { profile?: ProfileSettings }; error?: unknown } | null;
	if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `HTTP ${res.status}`);
	notifySettingsSaved("profile");
	return body?.settings?.profile ?? {};
}

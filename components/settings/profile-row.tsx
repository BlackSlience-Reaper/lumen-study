"use client";

/**
 * Settings → General → Profile (owner 2026-12-06): the avatar and name the
 * sidebar's account row shows, first set on the identity check's name
 * screen. The avatar: pick a picture (cropped to a square, 256px WebP) or
 * remove it; the name commits on blur / Enter.
 */

import { useEffect, useRef, useState } from "react";
import { PROFILE_NAME_MAX } from "@/src/core";
import { Button } from "@/components/ui/button";
import { ProfileAvatar, prepareAvatar, removeAvatar, saveProfileName, uploadAvatar, useProfile } from "@/components/profile";
import { CommitInput, SettingsRow } from "./controls";
import { useSettingsStrings } from "./strings";

export function ProfileRows({ focus }: { focus?: boolean }) {
	const s = useSettingsStrings();
	const { profile, refresh } = useProfile();
	const fileRef = useRef<HTMLInputElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// "Edit profile" in the account menu lands here: bring the rows into view.
	useEffect(() => {
		if (!focus) return;
		rootRef.current?.scrollIntoView({ block: "nearest" });
		rootRef.current?.querySelector<HTMLInputElement>('[data-testid="profile-name-input"]')?.focus();
	}, [focus]);

	const pick = async (file: File | undefined) => {
		if (!file) return;
		setBusy(true);
		setError(null);
		try {
			await uploadAvatar(await prepareAvatar(file));
			refresh();
		} catch { setError(s.profileAvatarFailed); }
		finally { setBusy(false); }
	};
	const remove = async () => {
		setBusy(true);
		setError(null);
		try { await removeAvatar(); refresh(); }
		catch { setError(s.profileAvatarFailed); }
		finally { setBusy(false); }
	};

	return <div ref={rootRef} data-testid="row-profile" className="flex flex-col gap-1">
		<SettingsRow label={s.profileAvatar} hint={s.profileAvatarHint} testid="row-profile-avatar">
			<div className="flex shrink-0 items-center gap-2">
				<ProfileAvatar name={profile.name} avatar={profile.avatar} size={36} />
				<Button type="button" size="xs" variant="outline" disabled={busy} data-testid="profile-avatar-choose" onClick={() => fileRef.current?.click()}>
					{profile.avatar ? s.profileAvatarChange : s.profileAvatarChoose}
				</Button>
				{profile.avatar && <Button type="button" size="xs" variant="ghost" disabled={busy} data-testid="profile-avatar-remove" onClick={() => void remove()}>{s.remove}</Button>}
				<input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-testid="profile-avatar-file"
					onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void pick(file); }} />
			</div>
		</SettingsRow>
		<SettingsRow label={s.profileName} hint={s.profileNameHint} testid="row-profile-name">
			<div className="w-48 shrink-0">
				<CommitInput ariaLabel={s.profileName} testid="profile-name-input" value={profile.name ?? ""} placeholder={s.profileNamePlaceholder}
					onCommit={async (next) => {
						if (next.length > PROFILE_NAME_MAX) { setError(s.profileNameTooLong(PROFILE_NAME_MAX)); return false; }
						setError(null);
						try { await saveProfileName(next); refresh(); return true; }
						catch { setError(s.profileNameFailed); return false; }
					}} />
			</div>
		</SettingsRow>
		{error && <p role="alert" className="text-xs text-error">{error}</p>}
	</div>;
}
